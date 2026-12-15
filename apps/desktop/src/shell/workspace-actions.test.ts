import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationDraft } from "../components/projects/ConversationDialogs";
import type { ShellRuntime } from "../hooks/useShellRuntime";
import type { WorkspaceExecution } from "../lib/workspace-execution";
import {
  createWorkspaceRoom,
  saveWorkspaceDraft,
  selectWorkspaceAgent,
  updateWorkspaceProject,
  welcomeWorkspaceAgent,
} from "./workspace-actions";

const localProjects = vi.hoisted(() => ({
  createLocalProject: vi.fn(),
  updateLocalProject: vi.fn(),
}));
const drafts = vi.hoisted(() => ({
  saveRuntimeConversationDraft: vi.fn(),
}));

vi.mock("../runtime/domains/local-projects", () => localProjects);
vi.mock("../runtime/domains/conversations", () => drafts);

const draft: ConversationDraft = {
  kind: "direct",
  title: "Conversation with Mira",
  instructions: "",
  participantIds: ["mira"],
  facilitatorId: "mira",
  shareHistory: false,
};

function serviceStub(conversations: unknown[] = [], teams: unknown[] = []) {
  return {
    refresh: vi.fn(async () => undefined),
    getSnapshot: vi.fn(() => ({
      data: { conversations, teams, work: [], facts: [], authors: [], layout: null },
    })),
    command: vi.fn(async () => ({
      conversations,
      teams,
      work: [],
      facts: [],
      authors: [],
      layout: null,
    })),
  } as unknown as WorkspaceExecution;
}

function runtimeStub(): ShellRuntime {
  return {
    flushSnapshot: vi.fn(async () => undefined),
    accountWorkspaceStatus: {
      activeContextOwner: { internalUserId: "user", memberId: "member" },
      activeWorkspace: { localWorkspaceId: "ws" },
    },
  } as unknown as ShellRuntime;
}

describe("workspace room actions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localProjects.createLocalProject.mockReset();
    localProjects.updateLocalProject.mockReset();
    drafts.saveRuntimeConversationDraft.mockReset();
    vi.spyOn(crypto, "randomUUID").mockReturnValue(
      "11111111-1111-4111-8111-111111111111",
    );
  });

  it("opens the new agent's permanent Chat through the native one-time welcome", async () => {
    const service = serviceStub([
      { id: "main-mira", chat: { role: "main", ownerKind: "agent", ownerId: "mira" } },
      { id: "another-main", chat: { role: "main", ownerKind: "agent", ownerId: "other" } },
    ]);
    const runtime = runtimeStub();
    const open = vi.fn();
    await expect(welcomeWorkspaceAgent({ runtime, service, open }, "mira")).resolves.toBe("main-mira");
    expect(runtime.flushSnapshot).toHaveBeenCalledOnce();
    expect(service.command).toHaveBeenCalledWith({ action: "welcome-agent", agentId: "mira" });
    expect(open).toHaveBeenCalledWith("main-mira");
    expect(vi.mocked(runtime.flushSnapshot).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(service.command).mock.invocationCallOrder[0]!);
  });

  it("keeps the welcome behind successful profile persistence", async () => {
    const runtime = runtimeStub();
    vi.mocked(runtime.flushSnapshot).mockRejectedValue(new Error("Workspace changed"));
    const service = serviceStub();
    const open = vi.fn();
    await expect(welcomeWorkspaceAgent({ runtime, service, open }, "mira")).rejects.toThrow("Workspace changed");
    expect(service.command).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("creates a direct conversation, seeds the draft, and opens a new tab", async () => {
    const service = serviceStub();
    const open = vi.fn();
    const saveDraft = vi.fn(async () => undefined);
    const id = await createWorkspaceRoom(
      {
        runtime: runtimeStub(),
        service,
        workspaceId: "ws",
        projects: { projects: [], setProjects: vi.fn() },
        open,
        saveDraft,
      },
      draft,
      undefined,
      "hello",
    );
    expect(id).toBe("thread-11111111-1111-4111-8111-111111111111");
    expect(service.command).toHaveBeenCalledWith({
      action: "create-conversation",
      id,
      title: draft.title,
      kind: "direct",
      participantIds: ["mira"],
      facilitatorId: "mira",
      projectId: undefined,
    });
    expect(saveDraft).toHaveBeenCalledWith(id, "mira", "hello", undefined);
    expect(open).toHaveBeenCalledWith(id, true);
  });

  it("creates a project room with its team in one native transaction", async () => {
    const created = {
      id: "project-11111111-1111-4111-8111-111111111111",
      name: "Launch",
    };
    localProjects.createLocalProject.mockResolvedValue(created);
    const setProjects = vi.fn();
    const saveDraft = vi.fn(async () => undefined);
    const service = serviceStub([], [
      { projectId: created.id, revision: 3 },
    ]);
    const id = await createWorkspaceRoom(
      {
        runtime: runtimeStub(),
        service,
        workspaceId: "ws",
        projects: { projects: [], setProjects },
        open: vi.fn(),
        saveDraft,
      },
      {
        kind: "project",
        title: "Launch",
        instructions: "Ship it.",
        participantIds: ["mira"],
        facilitatorId: "mira",
        shareHistory: false,
        knowledgeSourceIds: ["source-1"],
      },
      undefined,
      "seed",
    );
    expect(localProjects.createLocalProject).toHaveBeenCalledWith({
      workspaceId: "ws",
      id: created.id,
      threadId: id,
      name: "Launch",
      instructions: "Ship it.",
      knowledgeSourceIds: ["source-1"],
      participantIds: ["mira"],
      leadAgentId: "mira",
    });
    expect(service.refresh).toHaveBeenCalled();
    expect(service.command).not.toHaveBeenCalled();
    expect(setProjects).toHaveBeenCalled();
    expect(saveDraft).toHaveBeenCalledWith(id, "mira", "seed", created.id);
  });

  it("does not publish or open a project when native creation rejects", async () => {
    const error = new Error("The selected team is unavailable.");
    localProjects.createLocalProject.mockRejectedValue(error);
    const setProjects = vi.fn();
    const open = vi.fn();
    const saveDraft = vi.fn(async () => undefined);
    const service = serviceStub();

    await expect(
      createWorkspaceRoom(
        {
          runtime: runtimeStub(),
          service,
          workspaceId: "ws",
          projects: { projects: [], setProjects },
          open,
          saveDraft,
        },
        {
          kind: "project",
          title: "Launch",
          instructions: "Ship it.",
          participantIds: ["missing-agent"],
          facilitatorId: "missing-agent",
          shareHistory: false,
        },
      ),
    ).rejects.toBe(error);

    expect(setProjects).not.toHaveBeenCalled();
    expect(service.refresh).not.toHaveBeenCalled();
    expect(service.command).not.toHaveBeenCalled();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("opens an existing main chat unless a new conversation is requested", async () => {
    const conversations = [
      {
        id: "main",
        chat: { role: "main", ownerKind: "agent", ownerId: "mira" },
      },
    ];
    const service = serviceStub(conversations);
    const open = vi.fn();
    const createRoom = vi.fn(async () => "new-thread");
    const runtime = runtimeStub();
    await expect(
      selectWorkspaceAgent(
        { runtime, service, open, createRoom },
        {
          id: "mira",
          name: "Mira",
        } as never,
      ),
    ).resolves.toBe("main");
    expect(service.command).toHaveBeenCalledWith({
      action: "open-main-chat",
      agentId: "mira",
    });
    expect(open).toHaveBeenCalledWith("main");
    await selectWorkspaceAgent(
      { runtime, service, open, createRoom },
      { id: "mira", name: "Mira" } as never,
      true,
      "seed",
    );
    expect(createRoom).toHaveBeenCalledWith(
      {
        kind: "direct",
        title: "Conversation with Mira",
        instructions: "",
        participantIds: ["mira"],
        facilitatorId: "mira",
        shareHistory: false,
      },
      undefined,
      "seed",
    );
  });

  it("writes composer drafts under the account-scoped key", async () => {
    drafts.saveRuntimeConversationDraft.mockResolvedValue(undefined);
    await saveWorkspaceDraft(
      { runtime: runtimeStub(), workspaceId: "ws" },
      "thread-1",
      "mira",
      "hello",
    );
    expect(drafts.saveRuntimeConversationDraft).toHaveBeenCalled();
    const [payload, workspaceId] =
      drafts.saveRuntimeConversationDraft.mock.calls[0];
    expect(workspaceId).toBe("ws");
    expect(payload.threadId).toBe("thread-1");
    expect(JSON.parse(payload.content)).toEqual({
      text: "hello",
      attachments: [],
    });
  });

  it("updates a project through the native revision fence", async () => {
    const updated = { id: "project", name: "Renamed", revision: 2 };
    localProjects.updateLocalProject.mockResolvedValue(updated);
    const setProjects = vi.fn((updater) =>
      updater([{ id: "project", name: "Launch", revision: 1 }]),
    );
    const service = serviceStub();
    await updateWorkspaceProject(
      {
        workspaceId: "ws",
        projects: { projects: [], setProjects },
        service,
      },
      {
        id: "project",
        revision: 1,
      } as never,
      { name: "Renamed", instructions: "Go", knowledgeSourceIds: [] },
    );
    expect(localProjects.updateLocalProject).toHaveBeenCalledWith({
      workspaceId: "ws",
      id: "project",
      expectedRevision: 1,
      name: "Renamed",
      instructions: "Go",
      knowledgeSourceIds: [],
    });
    expect(service.refresh).toHaveBeenCalled();
  });
});
