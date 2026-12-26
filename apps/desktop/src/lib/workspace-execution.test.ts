import { buildToolApproval } from "@mivlet/connectors/native-api/approvals";
import { describe, expect, it, vi } from "vitest";
import type {
  BackendProvider,
  CollaborationCommand,
  CollaborationSnapshot,
  CollaborationWorkItem,
  MivletAgentProfile,
} from "@mivlet/protocol";
import {
  WorkspaceExecution,
  restrictedPermission,
  enqueueWorkspaceDispose,
  assignmentAttachments,
} from "./workspace-execution";
import { providerModelOptions } from "./provider-models";

const reads = vi.hoisted(() => ({
  load: vi.fn(async () => null),
  loadPage: vi.fn(async (_threadId: string, _request: { limit?: number; beforeSequence?: number } = {}) => null as any),
}));
vi.mock("../hooks/useDurableConversation", () => ({
  loadDesktopConversation: reads.load,
  loadDesktopConversationPage: reads.loadPage,
}));

const fixtureWork = (
  id: string,
  agentId = id,
  patch: Partial<CollaborationWorkItem> = {},
): CollaborationWorkItem => ({
  id,
  agentId,
  agentName: agentId,
  workspaceId: "fixture",
  conversationId: `conversation-${id}`,
  rootId: id,
  permissionMode: "trusted-scope",
  prompt: "Fixture assignment",
  userRequest: "Fixture user request",
  status: "queued",
  dependencies: [],
  waitingFor: [],
  prerequisites: [],
  awaitingUser: false,
  generation: 1,
  conversationGeneration: 1,
  contextRevision: 0,
  depth: 0,
  turnCount: 0,
  tokenUsage: 0,
  maxTurns: 12,
  maxTokens: 64000,
  runIds: [],
  modelOptionId: "fixture::model",
  outputs: [],
  createdAt: "2026-09-12T00:00:00Z",
  updatedAt: "2026-09-12T00:00:00Z",
  ...patch,
});
const provider: BackendProvider = {
  id: "fixture",
  label: "Fixture",
  backendType: "native-api",
  authState: "connected",
  capabilities: ["streaming", "tool-requests"],
  models: [{ id: "model", label: "Fixture model", available: true }],
} as BackendProvider;
const models = providerModelOptions([{ provider, models: provider.models }]);
const agents = ["a", "b", "c", "d"].map(
  (id) =>
    ({
      id,
      name: id,
      modelId: models[0].id,
      instructions: "Fixture",
      permissionLabel: "Ask Me",
    }) as MivletAgentProfile,
);

function fixture(work: CollaborationWorkItem[]) {
  let data: CollaborationSnapshot = {
    conversations: [],
    authors: [],
    teams: [],
    facts: [],
    work,
    layout: null,
  };
  const command = vi.fn(
    async (_workspace: string, input: { action: string }) => {
      if (input.action === "stop-work") {
        const id = (input as { id?: string }).id;
        data = {
          ...data,
          work: data.work.map((work) =>
            work.id === id || work.rootId === id
              ? {
                  ...work,
                  status: "cancelled",
                  generation: work.generation + 1,
                }
              : work,
          ),
        };
      }
      return data;
    },
  );
  const service = new WorkspaceExecution("fixture", {
    load: async () => data,
    command,
  });
  return {
    service,
    command,
    update: (next: CollaborationWorkItem[]) => {
      data = { ...data, work: next };
    },
  };
}

describe("native background custody", () => {
  it("shares deliberate original pixels while dropping another agent's file receipt", () => {
    const original = { id: "image", name: "image.png", type: "image/png", sizeBytes: 68,
      imageInput: { id: "image", name: "image.png", mediaType: "image/png" as const, sizeBytes: 68, width: 1, height: 1, dataUrl: "data:image/png;base64,pixels" },
      workspaceFile: { computerId: "primary-computer", batchId: "batch", attachmentId: "image", originalName: "image.png", mimeType: "image/png", relativePath: "Attachments/primary/image.png", sizeBytes: 68, sha256: "a".repeat(64), stagedAt: "2026-10-17T00:00:00Z" } };
    const child = fixtureWork("child", "b", { rootId: "root", parentId: "root" });
    expect(assignmentAttachments(child, [original])[0]).toMatchObject({ imageInput: original.imageInput, workspaceFile: undefined, durableRef: undefined });
    expect(assignmentAttachments(fixtureWork("root"), [original])[0].workspaceFile).toBe(original.workspaceFile);
    expect(original.workspaceFile.computerId).toBe("primary-computer");
  });
  it("honors canonical queue order and held roots before creating sessions", async () => {
    const { service } = fixture([
      fixtureWork("held", "a", { queue: { held: true, order: 1 } }),
      fixtureWork("later", "b", { queue: { held: false, order: 3 } }),
      fixtureWork("first", "b", { queue: { held: false, order: 2 } }),
    ]);
    await service.refresh();
    service.admit(agents, models, [provider], "full-access");
    expect(service.getSnapshot().sessions.map(session => session.work.id)).toEqual(["first"]);
  });
  it("submits a goal atomically with its original request and exact attachment references", async () => {
    const { service, command } = fixture([]);
    const goal = { objective: "Finish report", successCriteria: "Citations checked", maxTurns: 4, maxTokens: 32000 };
    await service.submit("room", "a", "Write the report", false, [], undefined, undefined, "goal-request", goal);
    expect(command).toHaveBeenCalledWith("fixture", expect.objectContaining({ action: "start-work", id: "goal-request", prompt: "Write the report", outcomeGoal: goal, attachments: [] }));
  });
  it("never admits native Work into a renderer provider session", async () => {
    const { service } = fixture([fixtureWork("background", "a", { executionOwner: "native-background" })]);
    await service.refresh();
    service.admit(agents, models, [provider], "full-access");
    expect(service.getSnapshot().sessions).toEqual([]);
    await service.dispose();
  });
  it("keeps hosted custody outside renderer dispatch and app-close cancellation while explicit Stop still fences it", async () => {
    const { service, command, update } = fixture([fixtureWork("cloud", "a", { executionOwner: "hosted" })]);
    await service.refresh(); service.admit(agents, models, [provider], "full-access");
    expect(service.getSnapshot().sessions).toEqual([]);
    update([fixtureWork("cloud", "a", { executionOwner: "hosted", status: "running" })]); await service.refresh();
    await service.dispose(); expect(command).not.toHaveBeenCalled();
    const next = fixture([fixtureWork("cloud", "a", { executionOwner: "hosted", status: "running" })]);
    await next.service.refresh(); await next.service.stop("cloud");
    expect(next.command).toHaveBeenCalledWith("fixture", { action: "stop-work", id: "cloud" });
    expect(next.service.getSnapshot().data.work[0].status).toBe("cancelled"); await next.service.dispose();
  });
  it("window disposal preserves native work while stopping renderer-owned work", async () => {
    const { service, command } = fixture([
      fixtureWork("background", "a", { executionOwner: "native-background", status: "running" }),
      fixtureWork("foreground", "b", { status: "running" }),
    ]);
    await service.refresh();
    await service.dispose();
    expect(command.mock.calls.filter(([, input]) => input.action === "stop-work")).toEqual([
      ["fixture", { action: "stop-work", id: "foreground", expectedGeneration: 1 }],
    ]);
  });
  it("explicit Stop still fences native Work after reconnect", async () => {
    const { service, command } = fixture([fixtureWork("background", "a", { executionOwner: "native-background", status: "running" })]);
    await service.refresh();
    await service.stop("background");
    expect(command).toHaveBeenCalledWith("fixture", expect.objectContaining({ action: "stop-work", id: "background" }));
    expect(service.getSnapshot().data.work[0].status).toBe("cancelled");
    await service.dispose();
  });
});

describe("workspace execution (deterministic fixtures, no live provider)", () => {
  it("admits only a claimed automation, preserves its effort and waits across fresh turns", async () => {
    const work = fixtureWork("automation", "a", { schedule: { occurrenceId: "occurrence", reasoningEffort: "low" } });
    const { service, update } = fixture([work]);
    await service.refresh();
    service.admit(agents, models, [provider], "full-access");
    expect(service.getSnapshot().sessions).toEqual([]);
    const bind = vi.fn(async () => undefined);
    const onReady = vi.fn();
    const result = service.runScheduledWork(work.id, work.conversationId, bind, onReady);
    await service.refresh();
    service.admit(agents, models, [provider], "full-access");
    const first = service.getSnapshot().sessions[0];
    expect(first.profile.reasoningEffort).toBe("low");
    expect(first.permissionMode).toBe("trusted-scope");
    await service.bindScheduledWork(first, "first-run");
    expect(bind).toHaveBeenCalledWith("first-run");
    update([{ ...work, status: "waiting", runIds: ["first-run"] }]);
    await service.refresh(); await service.released(first);
    expect(service.getSnapshot().sessions).toEqual([]);
    update([{ ...work, runIds: ["first-run"] }]);
    await service.refresh(); service.admit(agents, models, [provider], "full-access");
    const second = service.getSnapshot().sessions[0];
    await service.bindScheduledWork(second, "final-run");
    update([{ ...work, status: "completed", runIds: ["first-run", "final-run"] }]);
    await service.refresh();
    expect(await result).toEqual(expect.objectContaining({ terminal: "completed", threadId: work.conversationId }));
    await service.dispose();
  });

  it("stops scheduled Work while waiting for approval and rejects later binding", async () => {
    const work = fixtureWork("automation", "a", { schedule: { occurrenceId: "occurrence" } });
    const { service, update } = fixture([work]);
    let cancel!: () => Promise<void>;
    const result = service.runScheduledWork(work.id, work.conversationId, async () => undefined, next => { cancel = next; });
    await service.refresh(); service.admit(agents, models, [provider], "trusted-scope");
    const session = service.getSnapshot().sessions[0];
    session.cancel = vi.fn(async () => undefined);
    update([{ ...work, status: "awaiting-approval" }]); await service.refresh();
    await cancel();
    expect(session.cancel).toHaveBeenCalled();
    expect((await result).terminal).toBe("interrupted");
    await expect(service.bindScheduledWork(session, "late-run")).rejects.toThrow("claim");
    await service.dispose();
  });
  it("persists explicit recipient IDs and shares request attachments only within their effort", async () => {
    const { service, command, update } = fixture([]);
    await service.refresh();
    const attachment = { id: "brief", name: "brief.txt", type: "text/plain", sizeBytes: 4, transientBytes: new Uint8Array([1, 2, 3, 4]) };
    const rootId = await service.submit("ordinary", "a", "Review this", false, [attachment], ["a", "b"]);
    expect(command).toHaveBeenCalledWith("fixture", expect.objectContaining({ action: "start-work", conversationId: "ordinary", recipientIds: ["a", "b"] }));
    update([
      fixtureWork(rootId, "a", { status: "waiting", conversationId: "ordinary" }),
      fixtureWork("child", "b", { rootId, parentId: rootId, conversationId: "ordinary" }),
      fixtureWork("other", "c", { conversationId: "ordinary" }),
    ]);
    await service.refresh();
    service.admit(agents, models, [provider], "trusted-scope");
    expect(service.getSnapshot().sessions.find(session => session.work.id === "child")?.attachments).toEqual([attachment]);
    expect(service.getSnapshot().sessions.find(session => session.work.id === "other")?.attachments).toEqual([]);
    await service.dispose();
  });
  it("sends an edited request with its durable branch parent", async () => {
    const { service, command } = fixture([]);
    await service.refresh();
    await service.submit("ordinary", "a", "Updated request", false, [], undefined, "message-original");
    expect(command).toHaveBeenCalledWith("fixture", expect.objectContaining({
      action: "start-work",
      conversationId: "ordinary",
      parentMessageId: "message-original",
    }));
    await service.dispose();
  });
  it("serializes the same agent across efforts while other participants work independently", async () => {
    const first = fixtureWork("first", "a");
    const second = fixtureWork("second", "a");
    const peer = fixtureWork("peer", "b");
    const { service, update } = fixture([first, second, peer]);
    await service.refresh();
    service.admit(agents, models, [provider], "trusted-scope");
    expect(service.getSnapshot().sessions.map(session => session.work.id)).toEqual(["first", "peer"]);
    const original = service.getSnapshot().sessions[0];
    update([{ ...first, status: "completed", runIds: ["first-run"] }, second, peer]);
    await service.refresh();
    await service.released(original);
    service.admit(agents, models, [provider], "trusted-scope");
    expect(service.getSnapshot().sessions.map(session => session.work.id)).toEqual(["peer", "second"]);
    expect(service.current(original)).toBe(false);
    await service.dispose();
  });
  it("keeps attachments for an unstarted retry and releases them after a durable run", async () => {
    const { service, update } = fixture([]);
    await service.refresh();
    const attachment = { id: "file", name: "brief.txt", type: "text/plain", sizeBytes: 4, transientBytes: new Uint8Array([116, 101, 115, 116]) };
    const id = await service.submit("conversation-a", "a", "Read the brief", false, [attachment]);
    let work = fixtureWork(id, "a", { conversationId: "conversation-a" });
    update([work]); await service.refresh(); service.admit(agents, models, [provider], "trusted-scope");
    const first = service.getSnapshot().sessions[0];
    expect(first.attachments).toEqual([attachment]);
    update([{ ...work, status: "failed" }]); await service.refresh(); await service.released(first);
    work = { ...work, generation: 2 }; update([work]); await service.refresh(); service.admit(agents, models, [provider], "trusted-scope");
    const retry = service.getSnapshot().sessions[0];
    expect(retry.attachments).toEqual([attachment]);
    update([{ ...work, status: "failed", runIds: ["durable-run"] }]); await service.refresh(); await service.released(retry);
    update([{ ...work, generation: 3, runIds: ["durable-run"] }]); await service.refresh(); service.admit(agents, models, [provider], "trusted-scope");
    expect(service.getSnapshot().sessions[0].attachments).toEqual([]);
    service.dispose();
  });
  it("captures durable attachment references with the handoff request", async () => {
    const { service, command } = fixture([]);
    await service.refresh();
    const attachment = {
      id: "file",
      name: "brief.txt",
      type: "text/plain",
      sizeBytes: 4,
      transientBytes: new Uint8Array([116, 101, 115, 116]),
    };
    await service.submit("conversation-a", "a", "Read the brief", false, [
      attachment,
      {
        id: "source",
        name: "catalog.pdf",
        type: "application/pdf",
        sizeBytes: 9,
        sourceId: "knowledge-1",
      },
    ]);
    expect(command).toHaveBeenCalledWith("fixture", {
      action: "start-work",
      id: expect.any(String),
      conversationId: "conversation-a",
      agentId: "a",
      prompt: "Read the brief",
      discussion: false,
      attachments: [
        { id: "file", name: "brief.txt", mimeType: "text/plain", sizeBytes: 4, availability: "transient" },
        { id: "source", name: "catalog.pdf", mimeType: "application/pdf", sizeBytes: 9, availability: "knowledge-context", sourceId: "knowledge-1" },
      ],
    });
    service.dispose();
  });
  it("keeps two same-agent conversations distinct and queues only that agent", async () => {
    const { service } = fixture([
      fixtureWork("one", "a"),
      fixtureWork("two", "a"),
      fixtureWork("three", "b"),
    ]);
    await service.refresh();
    service.admit(agents, models, [provider], "full-access");
    expect(
      service
        .getSnapshot()
        .sessions.map((session) => session.work.conversationId),
    ).toEqual(["conversation-one", "conversation-three"]);
    expect(service.getSnapshot().sessions[0].permissionMode).toBe(
      "trusted-scope",
    );
    const first = service.getSnapshot().sessions[0];
    await service.stop("one");
    await service.released(first);
    service.admit(agents, models, [provider], "full-access");
    expect(
      service.getSnapshot().sessions.map((session) => session.work.id),
    ).toEqual(["three", "two"]);
    service.dispose();
  });
  it("limits native provider concurrency and serializes unsupported providers", async () => {
    const { service } = fixture([
      fixtureWork("one", "a"),
      fixtureWork("two", "b"),
      fixtureWork("three", "c"),
    ]);
    await service.refresh();
    service.admit(
      agents,
      models,
      [{ ...provider, backendType: "claude-agent" } as BackendProvider],
      "read-only",
    );
    expect(service.getSnapshot().sessions).toHaveLength(1);
    service.dispose();
    const parallel = fixture([
      fixtureWork("one", "a"),
      fixtureWork("two", "b"),
      fixtureWork("three", "c"),
    ]).service;
    await parallel.refresh();
    parallel.admit(agents, models, [provider], "full-access");
    expect(parallel.getSnapshot().sessions).toHaveLength(2);
    parallel.dispose();
  });
  it("freezes descendants before awaiting cancellation and leaves unrelated work current", async () => {
    const { service, command } = fixture([
      fixtureWork("root", "a"),
      fixtureWork("child", "b", { rootId: "root", parentId: "root" }),
      fixtureWork("other", "c", { modelOptionId: "other::model" }),
    ]);
    const other = { ...provider, id: "other" };
    await service.refresh();
    service.admit(
      agents,
      [
        ...models,
        ...providerModelOptions([{ provider: other, models: other.models }]),
      ],
      [provider, other],
      "trusted-scope",
    );
    const sessions = new Map(service.getSnapshot().sessions.map(session => [session.work.id, session]));
    const root = sessions.get("root")!;
    const child = sessions.get("child")!;
    const unrelated = sessions.get("other")!;
    let finish!: () => void;
    root.cancel = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    child.cancel = vi.fn(async () => {});
    unrelated.cancel = vi.fn(async () => {});
    const stopped = service.stop("root");
    expect(service.current(root)).toBe(false);
    expect(service.current(child)).toBe(false);
    expect(service.current(unrelated)).toBe(true);
    expect(unrelated.cancel).not.toHaveBeenCalled();
    expect(command).not.toHaveBeenCalled();
    finish();
    await stopped;
    expect(command).toHaveBeenCalledWith("fixture", {
      action: "stop-work",
      id: "root",
    });
    root.cancel = vi.fn(async () => {});
    service.dispose();
  });
  it("dispose freezes like Stop then issues generation-fenced stop-work for executing work", async () => {
    const { service, command } = fixture([
      fixtureWork("run", "a", { status: "running", generation: 4 }),
      fixtureWork("queued", "b"),
    ]);
    await service.refresh();
    service.admit(agents, models, [provider], "trusted-scope");
    const session = service.getSnapshot().sessions.find((item) => item.work.id === "queued")!;
    let finish!: () => void;
    session.cancel = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const closed = service.dispose();
    expect(service.current(session)).toBe(false);
    expect(service.canSchedule("c", "fixture")).toBe(false);
    await expect(service.refresh()).rejects.toThrow("This workspace has closed.");
    await Promise.resolve();
    expect(command).toHaveBeenCalledWith("fixture", {
      action: "stop-work",
      id: "run",
      expectedGeneration: 4,
    });
    expect(session.cancel).toHaveBeenCalledOnce();
    finish();
    await closed;
    expect(command).not.toHaveBeenCalledWith("fixture", {
      action: "stop-work",
      id: "queued",
    });
    expect(command).not.toHaveBeenCalledWith("fixture", {
      action: "stop-work",
      id: "run",
    });
  });
  it("dispose issues generation-fenced stop-work for executing orphans with no session", async () => {
    const { service, command } = fixture([
      fixtureWork("orphan-run", "a", { status: "running", generation: 3 }),
      fixtureWork("orphan-approval", "b", {
        status: "awaiting-approval",
        generation: 2,
      }),
      fixtureWork("queued", "c"),
    ]);
    await service.refresh();
    expect(service.getSnapshot().sessions).toEqual([]);
    await service.dispose();
    expect(command).toHaveBeenCalledWith("fixture", {
      action: "stop-work",
      id: "orphan-run",
      expectedGeneration: 3,
    });
    expect(command).toHaveBeenCalledWith("fixture", {
      action: "stop-work",
      id: "orphan-approval",
      expectedGeneration: 2,
    });
    expect(command).not.toHaveBeenCalledWith("fixture", {
      action: "stop-work",
      id: "queued",
    });
    expect(command.mock.calls).toHaveLength(2);
  });
  it("rejects stale published streams after a membership generation changes", async () => {
    const { service, update } = fixture([fixtureWork("one", "a")]);
    await service.refresh();
    service.admit(agents, models, [provider], "read-only");
    const session = service.getSnapshot().sessions[0];
    session.cancel = vi.fn(async () => {});
    update([
      fixtureWork("one", "a", { generation: 2, status: "awaiting-user" }),
    ]);
    await service.refresh();
    const revision = service.getSnapshot().revision;
    service.publish(session, { transcript: "late output" } as NonNullable<
      typeof session.state
    >);
    expect(service.getSnapshot().revision).toBe(revision);
    expect(session.cancel).toHaveBeenCalledOnce();
    service.dispose();
  });
  it("does not dispatch restored waiting, failed, or uncertain work", async () => {
    const { service } = fixture([
      fixtureWork("one", "a", { status: "awaiting-user" }),
      fixtureWork("two", "b", { status: "waiting", waitingFor: ["one"] }),
      fixtureWork("three", "c", { status: "failed" }),
    ]);
    await service.refresh();
    service.admit(agents, models, [provider], "full-access");
    expect(service.getSnapshot().sessions).toEqual([]);
    service.dispose();
  });
  it("counts scheduled research against provider capacity and cancels its exact owner", async () => {
    const { service } = fixture([
      fixtureWork("scheduled", "a", { status: "running" }),
      fixtureWork("interactive", "b"),
      fixtureWork("queued", "c"),
    ]);
    const cancel = vi.fn(async () => {});
    service.registerScheduled("scheduled", cancel);
    await service.refresh();
    service.admit(agents, models, [provider], "read-only");
    expect(
      service.getSnapshot().sessions.map((session) => session.work.id),
    ).toEqual(["interactive"]);
    expect(service.canSchedule("a", "fixture")).toBe(false);
    await service.stop("scheduled");
    expect(cancel).toHaveBeenCalled();
    service.dispose();
  });
  it("shares one history read between duplicate views without starting work", async () => {
    const { service, command } = fixture([]);
    reads.load.mockClear();
    reads.loadPage.mockClear();
    await Promise.all([
      service.loadHistory("room"),
      service.loadHistory("room"),
    ]);
    await service.loadHistory("room");
    expect(reads.loadPage).toHaveBeenCalledTimes(1);
    expect(command).not.toHaveBeenCalled();
    expect(service.getSnapshot().sessions).toEqual([]);
    service.dispose();
  });
  it("merges an older history page by message id without replacing the current tail", async () => {
    const { service } = fixture([]);
    const view = (id: string, sequence: number) => ({
      message: { id, threadId: "room", sequence },
      currentRevision: { threadId: "room" },
    });
    const thread = {
      id: "room",
      messageHead: { lastSequence: 3, lastMessageId: "m3" },
    };
    reads.loadPage.mockImplementation(async (_id: string, request: { limit?: number; beforeSequence?: number } = {}) =>
      request.beforeSequence
        ? { thread: { id: "room", messageHead: { lastSequence: 2, lastMessageId: "m2" } }, messages: [view("m1", 1), view("m2", 2)] as never[], hasOlderMessages: false }
        : { thread, messages: [view("m3", 3)] as never[], olderCursor: "3", hasOlderMessages: true },
    );
    await service.loadHistory("room");
    expect(service.getSnapshot().histories.room?.messages.map((item) => item.message.id)).toEqual(["m3"]);
    await service.loadOlderHistory("room");
    expect(service.getSnapshot().histories.room?.messages.map((item) => item.message.id)).toEqual(["m1", "m2", "m3"]);
    expect(service.getSnapshot().histories.room?.hasOlderMessages).toBe(false);
    expect(service.getSnapshot().histories.room?.thread.messageHead.lastMessageId).toBe("m3");
    service.dispose();
  });
  it("replaces stale branch-head metadata when refreshing a conversation tail", async () => {
    const { service } = fixture([]);
    const view = (id: string, sequence: number) => ({
      message: { id, threadId: "room", sequence },
      currentRevision: { threadId: "room" },
    });
    const thread = {
      id: "room",
      messageHead: { lastSequence: 2, lastMessageId: "m2" },
    };
    reads.loadPage.mockImplementationOnce(async () => ({
      thread,
      messages: [view("m1", 1)] as never[],
      branchHeads: ["old-head"],
      olderCursor: "1",
      hasOlderMessages: true,
    }));
    reads.loadPage.mockImplementationOnce(async () => ({
      thread: { ...thread, messageHead: { lastSequence: 2, lastMessageId: "m2" } },
      messages: [view("m2", 2)] as never[],
      branchHeads: ["new-head"],
      olderCursor: "1",
      hasOlderMessages: true,
    }));

    await service.loadHistory("room");
    await service.loadHistory("room", true);

    expect(service.getSnapshot().histories.room?.branchHeads).toEqual(["new-head"]);
    expect(service.getSnapshot().histories.room?.messages.map((item) => item.message.id)).toEqual([
      "m1",
      "m2",
    ]);
    service.dispose();
  });
  it("preserves a completed older range when a refreshed bounded tail reports older rows", async () => {
    const { service } = fixture([]);
    const view = (id: string, sequence: number) => ({
      message: { id, threadId: "room", sequence },
      currentRevision: { threadId: "room" },
    });
    const allMessages = Array.from({ length: 100 }, (_, index) =>
      view(`m${index + 1}`, index + 1),
    );
    const thread = {
      id: "room",
      messageHead: { lastSequence: 100, lastMessageId: "m100" },
    };
    reads.loadPage.mockImplementationOnce(async () => ({
      thread,
      messages: allMessages as never[],
      hasOlderMessages: false,
    }));
    reads.loadPage.mockImplementationOnce(async () => ({
      thread,
      messages: allMessages.slice(20) as never[],
      olderCursor: "20",
      hasOlderMessages: true,
    }));

    await service.loadHistory("room");
    await service.loadHistory("room", true);

    const history = service.getSnapshot().histories.room;
    expect(history?.messages).toHaveLength(100);
    expect(history?.hasOlderMessages).toBe(false);
    expect(history?.olderCursor).toBeUndefined();
    service.dispose();
  });
  it("keeps refreshed branch-head metadata when an older page resolves afterward", async () => {
    const { service } = fixture([]);
    const view = (id: string, sequence: number) => ({
      message: { id, threadId: "room", sequence },
      currentRevision: { threadId: "room" },
    });
    const thread = {
      id: "room",
      messageHead: { lastSequence: 3, lastMessageId: "m3" },
    };
    reads.loadPage.mockImplementationOnce(async () => ({
      thread,
      messages: [view("m3", 3)] as never[],
      branchHeads: ["initial-head"],
      olderCursor: "3",
      hasOlderMessages: true,
    }));
    await service.loadHistory("room");

    let resolveOlder!: (value: unknown) => void;
    reads.loadPage.mockImplementationOnce(
      () => new Promise((resolve) => { resolveOlder = resolve; }),
    );
    const olderPending = service.loadOlderHistory("room");
    reads.loadPage.mockImplementationOnce(async () => ({
      thread: { ...thread, messageHead: { lastSequence: 4, lastMessageId: "m4" } },
      messages: [view("m4", 4)] as never[],
      branchHeads: ["fresh-head"],
      olderCursor: "3",
      hasOlderMessages: true,
    }));
    await service.loadHistory("room", true);

    resolveOlder({
      thread: { id: "room", messageHead: { lastSequence: 2, lastMessageId: "m2" } },
      messages: [view("m1", 1), view("m2", 2)] as never[],
      branchHeads: ["stale-head"],
      hasOlderMessages: false,
    });
    await expect(olderPending).resolves.toBe(true);
    expect(service.getSnapshot().histories.room?.branchHeads).toEqual(["fresh-head"]);
    service.dispose();
  });
  it("rejects an older page from another conversation scope", async () => {
    const { service } = fixture([]);
    const view = (id: string, sequence: number) => ({
      message: { id, threadId: "room", sequence },
      currentRevision: { threadId: "room" },
    });
    const thread = { id: "room", messageHead: { lastSequence: 2, lastMessageId: "m2" } };
    reads.loadPage.mockResolvedValueOnce({
      thread,
      messages: [view("m2", 2)] as never[],
      olderCursor: "2",
      hasOlderMessages: true,
    });
    await service.loadHistory("room");
    reads.loadPage.mockResolvedValueOnce({
      thread: { id: "other", messageHead: { lastSequence: 1 } },
      messages: [],
      hasOlderMessages: false,
    });
    await expect(service.loadOlderHistory("room")).rejects.toThrow(
      "Conversation history scope mismatch.",
    );
    service.dispose();
  });

  it("drops an older page that resolves after the execution owner is disposed", async () => {
    const { service } = fixture([]);
    const view = (id: string, sequence: number) => ({
      message: { id, threadId: "room", sequence },
      currentRevision: { threadId: "room" },
    });
    const thread = { id: "room", messageHead: { lastSequence: 2, lastMessageId: "m2" } };
    reads.loadPage.mockResolvedValueOnce({
      thread,
      messages: [view("m2", 2)] as never[],
      olderCursor: "2",
      hasOlderMessages: true,
    });
    await service.loadHistory("room");
    let resolvePage!: (value: unknown) => void;
    reads.loadPage.mockImplementationOnce(
      () => new Promise((resolve) => { resolvePage = resolve; }),
    );
    const pending = service.loadOlderHistory("room");
    await service.dispose();
    resolvePage({
      thread,
      messages: [view("m1", 1)] as never[],
      hasOlderMessages: false,
    });
    await expect(pending).resolves.toBe(false);
    expect(service.getSnapshot().histories.room?.messages).toHaveLength(1);
  });

  it("caps queued work by the recipient's current permissions", async () => {
    const { service } = fixture([fixtureWork("a", "a", { permissionMode: "full-access" })]);
    await service.refresh();
    service.admit([{ ...agents[0], permissionLabel: "Read Only" }], models, [provider], "full-access");
    expect(service.getSnapshot().sessions[0].permissionMode).toBe("read-only");
  });

  it("delegation can only narrow the effective permission mode", () => {
    expect(
      restrictedPermission("full-access", "read-only", "trusted-scope"),
    ).toBe("read-only");
    expect(restrictedPermission("full-access", "trusted-scope")).toBe(
      "trusted-scope",
    );
  });
  it("enqueueWorkspaceDispose waits for the previous owner before the next dispose", async () => {
    let released = false;
    const first = {
      dispose: () =>
        new Promise<void>((resolve) => {
          queueMicrotask(() => {
            released = true;
            resolve();
          });
        }),
    };
    const second = {
      dispose: vi.fn(async () => {
        expect(released).toBe(true);
      }),
    };
    const gate = enqueueWorkspaceDispose(Promise.resolve(), first);
    await enqueueWorkspaceDispose(gate, second);
    expect(second.dispose).toHaveBeenCalledOnce();
  });
  it("enqueueWorkspaceDispose ignores a missing owner and a rejected previous close", async () => {
    await expect(
      enqueueWorkspaceDispose(Promise.reject(new Error("prior")), null),
    ).resolves.toBeUndefined();
    const service = { dispose: vi.fn(async () => {}) };
    await enqueueWorkspaceDispose(Promise.reject(new Error("prior")), service);
    expect(service.dispose).toHaveBeenCalledOnce();
  });

  function queuedSteeringFixture(options: {
    delivery?: "accepted" | "rejected" | "pending" | "uncertain";
    failDelivery?: boolean;
    failHold?: boolean;
    failStopOnce?: boolean;
    missingReceipt?: boolean;
    targetGenerationRace?: boolean;
    sourcePatch?: Partial<CollaborationWorkItem>;
    targetPatch?: Partial<CollaborationWorkItem>;
  } = {}) {
    const source = fixtureWork("queued-source", "a", {
      conversationId: "conversation-steering",
      queue: { held: false, order: 1 },
      userRequest: "Ship the release notes",
      prompt: "Ship the release notes",
      ...options.sourcePatch,
    });
    const target = fixtureWork("foreground-target", "a", {
      conversationId: "conversation-steering",
      status: "running",
      modelOptionId: "codex::model",
      currentRunId: "foreground-run",
      generation: 7,
      ...options.targetPatch,
    });
    let data: CollaborationSnapshot = {
      conversations: [],
      authors: [],
      teams: [],
      facts: [],
      work: [source, target],
      layout: null,
    };
    let stopAttempts = 0;
    const command = vi.fn(async (_workspace: string, input: CollaborationCommand) => {
      if (input.action === "set-work-held") {
        if (options.failHold) throw new Error("native hold failed");
        data = { ...data, work: data.work.map((work) => work.id === input.id ? { ...work, generation: work.generation + 1, queue: { ...(work.queue ?? { order: 1 }), held: input.held } } : work) };
        if (options.targetGenerationRace) {
          data = { ...data, work: data.work.map((work) => work.id === "foreground-target" ? { ...work, generation: work.generation + 1 } : work) };
        }
      } else if (input.action === "live-steer-work") {
        if (options.failDelivery) throw new Error("native delivery failed");
        const currentTarget = data.work.find((work) => work.id === input.id);
        if (currentTarget?.generation !== input.expectedGeneration) throw new Error("target generation changed");
        if (options.missingReceipt) return data;
        data = { ...data, work: data.work.map((work) => work.id === input.id ? { ...work, liveSteering: [{ id: input.eventId, text: input.text, runId: work.currentRunId ?? "foreground-run", delivery: options.delivery ?? "accepted", createdAt: "2026-10-19T00:00:00Z" }] } : work) };
      } else if (input.action === "stop-work") {
        stopAttempts += 1;
        if (options.failStopOnce && stopAttempts === 1) throw new Error("native stop failed");
        data = { ...data, work: data.work.map((work) => work.id === input.id ? { ...work, status: "cancelled", generation: work.generation + 1 } : work) };
      }
      return data;
    });
    return {
      service: new WorkspaceExecution("fixture", { load: async () => data, command }),
      command,
      snapshot: () => data,
    };
  }

  it("holds a queued text request, delivers it once to the exact Codex turn, then removes it", async () => {
    const { service, command, snapshot } = queuedSteeringFixture();
    await expect(service.steerQueued("queued-source", 1)).resolves.toMatchObject({ work: expect.arrayContaining([expect.objectContaining({ id: "queued-source", status: "cancelled" })]) });
    expect(command.mock.calls.map(([, input]) => input)).toEqual([
      { action: "set-work-held", id: "queued-source", expectedGeneration: 1, held: true },
      { action: "live-steer-work", id: "foreground-target", expectedGeneration: 7, eventId: "queued-steer:queued-source", text: "Ship the release notes" },
      { action: "stop-work", id: "queued-source", expectedGeneration: 2 },
    ]);
    expect(snapshot().work.find((work) => work.id === "queued-source")?.status).toBe("cancelled");
  });

  it.each(["rejected", "pending", "uncertain"] as const)("keeps the source held for a %s live-steering receipt", async (delivery) => {
    const { service, command, snapshot } = queuedSteeringFixture({ delivery });
    await expect(service.steerQueued("queued-source", 1)).rejects.toThrow(`Live guidance delivery was ${delivery}`);
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual(["set-work-held", "live-steer-work"]);
    expect(snapshot().work.find((work) => work.id === "queued-source")?.queue?.held).toBe(true);
    await expect(service.steerQueued("queued-source", 2)).rejects.toThrow(`delivery is ${delivery}`);
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual(["set-work-held", "live-steer-work"]);
  });

  it("keeps the source held when native live delivery fails", async () => {
    const { service, command, snapshot } = queuedSteeringFixture({ failDelivery: true });
    await expect(service.steerQueued("queued-source", 1)).rejects.toThrow("native delivery failed");
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual(["set-work-held", "live-steer-work"]);
    expect(snapshot().work.find((work) => work.id === "queued-source")?.queue?.held).toBe(true);
  });

  it("keeps the held source when the target generation changes before delivery", async () => {
    const { service, command, snapshot } = queuedSteeringFixture({ targetGenerationRace: true });
    await expect(service.steerQueued("queued-source", 1)).rejects.toThrow("target generation changed");
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual(["set-work-held", "live-steer-work"]);
    expect(snapshot().work.find((work) => work.id === "queued-source")?.queue?.held).toBe(true);
  });

  it("does not deliver or remove when the native hold fails", async () => {
    const { service, command, snapshot } = queuedSteeringFixture({ failHold: true });
    await expect(service.steerQueued("queued-source", 1)).rejects.toThrow("native hold failed");
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual(["set-work-held"]);
    expect(snapshot().work.find((work) => work.id === "queued-source")?.queue?.held).toBe(false);
  });

  it("keeps the source held when the live command returns no receipt", async () => {
    const { service, command, snapshot } = queuedSteeringFixture({ missingReceipt: true });
    await expect(service.steerQueued("queued-source", 1)).rejects.toThrow("delivery is unclear");
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual(["set-work-held", "live-steer-work"]);
    expect(snapshot().work.find((work) => work.id === "queued-source")?.queue?.held).toBe(true);
    await expect(service.steerQueued("queued-source", 2)).rejects.toThrow("already held without a delivery receipt");
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual(["set-work-held", "live-steer-work"]);
  });

  it("rejects a stale queue generation before changing or delivering anything", async () => {
    const { service, command } = queuedSteeringFixture();
    await expect(service.steerQueued("queued-source", 2)).rejects.toThrow("changed");
    expect(command).not.toHaveBeenCalled();
  });

  it("guards attachments, outcome goals, and a missing foreground target", async () => {
    const cases: Array<[string, Partial<CollaborationWorkItem>, string]> = [
      ["remote", { computer: { kind: "instabox", machineId: "vm-123", connectionRevision: 2 } }, "changed"],
      ["attachments", { attachments: [{ id: "file", name: "brief.txt", mimeType: "text/plain", sizeBytes: 4, availability: "transient" }] }, "without attachments"],
      ["outcome goal", { outcomeGoal: { objective: "Ship", successCriteria: "Published", status: "active" } }, "outcome goal"],
    ];
    for (const [, sourcePatch, expected] of cases) {
      const { service, command } = queuedSteeringFixture({ sourcePatch });
      await expect(service.steerQueued("queued-source", 1)).rejects.toThrow(expected);
      expect(command).not.toHaveBeenCalled();
    }
    const missingTarget = queuedSteeringFixture({ targetPatch: { status: "completed", currentRunId: undefined } });
    await expect(missingTarget.service.steerQueued("queued-source", 1)).rejects.toThrow("matching foreground Codex turn");
    expect(missingTarget.command).not.toHaveBeenCalled();
  });

  it("retries accepted removal without replaying live delivery after stop fails", async () => {
    const { service, command } = queuedSteeringFixture({ failStopOnce: true });
    await expect(service.steerQueued("queued-source", 1)).rejects.toThrow("native stop failed");
    await expect(service.steerQueued("queued-source", 2)).resolves.toMatchObject({ work: expect.arrayContaining([expect.objectContaining({ id: "queued-source", status: "cancelled" })]) });
    expect(command.mock.calls.map(([, input]) => input.action)).toEqual([
      "set-work-held", "live-steer-work", "stop-work", "stop-work",
    ]);
    expect(command.mock.calls.filter(([, input]) => input.action === "live-steer-work")).toHaveLength(1);
  });
});

describe("Instabox Work isolation", () => {
  const computer = { kind: "instabox", machineId: "vm-123", connectionRevision: 4 } as const;
  it.each(["work", "profile", "draft-error", "parent"])(
    "refuses %s on another device before any worker can start", async source => {
      const work = fixtureWork("a", "a", source === "work" ? { computer }
        : source === "parent" ? { rootId: "b", parentId: "b" } : {});
      const { service, command } = fixture(source === "parent"
        ? [fixtureWork("b", "b", { computer, status: "waiting" }), work] : [work]);
      await service.refresh();
      const profile: MivletAgentProfile = { ...agents[0],
        ...(source === "profile" ? { computer } : {}),
        ...(source === "draft-error" ? { computerPreferenceError: "invalid" } : {}),
      };
      service.admit([profile], models, [provider], "full-access");
      expect(service.getSnapshot().sessions).toHaveLength(0);
      await vi.waitFor(() => expect(command).toHaveBeenCalledWith("fixture",
        expect.objectContaining({ action: "work-status", id: "a", status: "failed" })));
    },
  );

  it("drops a pending local write on selection change and transfers no grant to a second installation", async () => {
    const work = fixtureWork("a");
    const first = fixture([work]);
    await first.service.refresh();
    first.service.admit(agents, models, [provider], "full-access");
    const [session] = first.service.getSnapshot().sessions;
    const gate = first.service.approvals.acquire(session.key);
    const approval = buildToolApproval("Codex", "write-file", '{"path":"test.txt","content":"fixture"}');
    expect(gate.register(approval)).toBe(true);
    const pending = gate.waitForDecision(approval);
    first.service.reconcileProfiles([{ ...agents[0], computer }]);
    first.service.approvals.resolveGrant(approval.id);
    await expect(pending).rejects.toThrow("cancelled");
    const second = fixture([JSON.parse(JSON.stringify(work))]);
    await second.service.refresh();
    second.service.admit(agents, models, [provider], "full-access");
    const [local] = second.service.getSnapshot().sessions;
    expect(second.service.current(local)).toBe(true);
    const fresh = second.service.approvals.acquire(local.key);
    expect(fresh.hasPending(approval.id)).toBe(false);
    expect(fresh.register(approval)).toBe(true);
    const decision = fresh.waitForDecision(approval);
    first.service.approvals.resolveGrant(approval.id);
    expect(fresh.hasPending(approval.id)).toBe(true);
    second.service.approvals.resolveDeny(approval.id);
    await expect(decision).resolves.toBe("denied");
  });

  it.each(["stop", "dispose"])("cancels pending approvals synchronously on %s", async action => {
    const { service } = fixture([fixtureWork("a")]);
    await service.refresh();
    service.admit(agents, models, [provider], "trusted-scope");
    const [session] = service.getSnapshot().sessions;
    const cancel = vi.spyOn(service.approvals.acquire(session.key), "cancelPending");
    const done = action === "stop" ? service.stop("a") : service.dispose();
    expect(cancel).toHaveBeenCalledOnce();
    expect(service.current(session)).toBe(false);
    await done;
    expect(service.current(session)).toBe(false);
  });

  it.each(["profile", "computer", "workspace", "agent", "generation"])(
    "revokes a live session once on %s change and rejects late results", async change => {
      const work = fixtureWork("a", "a", { computer: { kind: "local" } });
      const { service, update } = fixture([work]);
      await service.refresh();
      service.admit(agents, models, [provider], "full-access");
      const [session] = service.getSnapshot().sessions;
      expect(service.current(session)).toBe(true);
      session.cancel = vi.fn(async () => undefined);
      const gate = service.approvals.acquire(session.key);
      const cancel = vi.spyOn(gate, "cancelPending");
      if (change === "profile") {
        service.reconcileProfiles([{ ...agents[0], computer }]);
      } else {
        update([{ ...work, ...(change === "computer" ? { computer }
          : change === "workspace" ? { workspaceId: "elsewhere" }
          : change === "agent" ? { agentId: "same-name-other-id" } : { generation: 2 }) }]);
        await service.refresh();
      }
      expect(cancel).toHaveBeenCalledOnce();
      expect(session.cancel).toHaveBeenCalledOnce();
      update([work]);
      await service.refresh();
      service.admit(agents, models, [provider], "full-access");
      expect(service.current(session)).toBe(false);
      expect(service.approvals.acquire(session.key)).not.toBe(gate);
    },
  );
});
