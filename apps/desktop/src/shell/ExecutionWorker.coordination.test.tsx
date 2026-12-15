import { act, cleanup, render, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ApprovalRequest,
  BackendProvider,
  CollaborationSnapshot,
  CollaborationWorkItem,
  LocalProject,
  MivletAgentProfile,
  NativeImageInput,
} from "@mivlet/protocol";
import type { ShellRuntime } from "../hooks/useShellRuntime";

const harness = vi.hoisted(() => {
  const run = vi.fn(async (_request: unknown, _context: unknown, _mode: unknown, _unused: unknown, control: { afterAttemptQueued?: (context: { attemptId: string; threadId: string }) => Promise<void> }) => {
    await control.afterAttemptQueued?.({ attemptId: "attempt-lead", threadId: "conversation-direct" });
    return { status: "completed" };
  });
  const controller = {
    agent: {
      state: { status: "idle", running: false, lastError: null },
      run,
    },
    localComputer: {
      refreshFiles: vi.fn(async () => ({ entries: [] })),
    },
    resetCancellation: vi.fn(),
    beginConnectorTurn: vi.fn(async () => ({ ids: [], tools: [] })),
    endConnectorTurn: vi.fn(),
    stopCurrentWork: vi.fn(async () => true),
  };
  return {
    composerImageInputs: vi.fn((_attachments?: unknown[]) => ({ ok: true, images: [] as NativeImageInput[] })),
    controller,
    run,
    prepareExecutionAttachments: vi.fn(async (attachments: unknown[]) => ({
      attachments,
      batch: undefined,
      node: undefined,
    })),
    resolveWorkAttachments: vi.fn(
      (_sessionAttachments?: unknown[], _work?: unknown): { attachments: unknown[] } => ({
        attachments: [],
      }),
    ),
    options: undefined as { wrapExecutor: (base: (approval: ApprovalRequest, args: string) => Promise<string>) => (approval: ApprovalRequest, args: string) => Promise<string> } | undefined,
  };
});

vi.mock("./useExecutionController", () => ({
  useExecutionController: (options: typeof harness.options) => {
    harness.options = options;
    return harness.controller;
  },
}));

vi.mock("../lib/attachment-previews", () => ({
  retainAttachmentPreviews: vi.fn(),
}));

vi.mock("../lib/collaboration-context", () => ({
  attributeConversation: (history: unknown) => history,
  collaborationContext: (work: CollaborationWorkItem) =>
    `Configured agent ${work.agentName} instructions are scoped to this request.`,
}));

vi.mock("../lib/agent-run", () => ({
  buildAgentRequest: (input: unknown) => input,
  validateModelSelection: () => ({ ok: true, maxTokens: 4096 }),
}));

vi.mock("../lib/agent-learning", () => ({
  agentExecutionInstructions: (profile: MivletAgentProfile) =>
    `Profile instructions: ${profile.instructions ?? ""}`,
}));

vi.mock("../lib/conversation-presentation", () => ({
  CONVERSATION_STYLE_INSTRUCTIONS: "Keep the response concise.",
}));

vi.mock("../lib/computer-tools", () => ({
  computerToolsReady: () => false,
  conversationToolsForModel: () => [],
  COMPUTER_WORK_INSTRUCTIONS: "Computer tools are unavailable.",
}));

vi.mock("../lib/builtin-plugins", () => ({
  builtinPluginInstructions: () => "",
}));

vi.mock("../lib/composer-images", () => ({
  composerImageInputs: (attachments: unknown[]) => harness.composerImageInputs(attachments),
}));

vi.mock("../lib/execution-attachments", () => ({
  prepareExecutionAttachments: (attachments: unknown[]) => harness.prepareExecutionAttachments(attachments),
  attachmentMessageMetadata: () => [],
  attachmentRunInstructions: () => "",
  missingRestagedPaths: () => [],
  resolveWorkAttachments: (sessionAttachments: unknown[], work: unknown) =>
    harness.resolveWorkAttachments(sessionAttachments, work),
}));

vi.mock("../runtime/domains/local-computer", () => ({
  discardRuntimeLocalComputerAttachmentBatch: vi.fn(async () => undefined),
}));

import { collaborationToolSpecs } from "@mivlet/connectors/native-api/tools";
import { createApprovalGate } from "@mivlet/connectors";
import { providerModelOptions, type ProviderModelOption } from "../lib/provider-models";
import { ExecutionWorker } from "./ExecutionWorker";

const provider: BackendProvider = {
  id: "fixture",
  label: "Fixture Provider",
  description: "A provider used by the coordination harness.",
  backendType: "native-api",
  authState: "connected",
  capabilities: ["streaming", "tool-requests", "approvals"],
  models: [
    { id: "lead-model", label: "Lead model", available: true, capabilities: { tools: true } },
    { id: "review-model", label: "Review model", available: true, capabilities: { tools: true } },
  ],
};
const modelOptions = providerModelOptions([{ provider, models: provider.models }]);
const invalidateHarnessOwners: Array<() => void> = [];

function profile(id: string, name: string, instructions: string, modelId: string): MivletAgentProfile {
  return {
    id,
    name,
    instructions,
    modelId: `fixture::${modelId}`,
    permissionLabel: "Ask Me",
    learnedTasks: [],
    icon: "agent",
    iconColor: "#64748b",
    connectorIds: [],
    knowledgeSourceIds: [],
  } as unknown as MivletAgentProfile;
}

function work(
  projectId?: string,
  agentId = "lead",
  agentName = "Lead",
  modelId = "lead-model",
): CollaborationWorkItem {
  return {
    id: "work-lead",
    rootId: "work-lead",
    workspaceId: "workspace-local",
    conversationId: "conversation-direct",
    projectId,
    agentId,
    agentName,
    prompt: "Review the implementation",
    userRequest: "Review the implementation",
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
    maxTurns: 6,
    maxTokens: 4096,
    runIds: [],
    modelOptionId: `fixture::${modelId}`,
    outputs: [],
    permissionMode: "trusted-scope",
    createdAt: "2026-09-17T00:00:00.000Z",
    updatedAt: "2026-09-17T00:00:00.000Z",
  };
}

function runtime(activeProvider: BackendProvider = provider): ShellRuntime {
  const activeModelOptions = providerModelOptions([{ provider: activeProvider, models: activeProvider.models }]);
  return {
    accountWorkspacePending: false,
    backendProviders: [activeProvider],
    modelOptions: activeModelOptions,
    agents: [
      profile("lead", "Lead", "LEAD_PRIVATE_INSTRUCTIONS", "lead-model"),
      profile("reviewer", "Reviewer", "REVIEWER_PRIVATE_INSTRUCTIONS", "review-model"),
    ],
    openApprovals: [],
    clearBackendToolApprovals: vi.fn(),
    accountWorkspaceStatus: { state: "ready", accountBound: true, activeWorkspace: { source: "local", localWorkspaceId: "workspace-local" } },
    assembleConversationContext: vi.fn(async () => ({ messages: [{ role: "user", content: "CURRENT_REQUEST_ONLY" }] })),
    recordBackendToolCall: vi.fn(),
    manageWorkspaceFromChat: vi.fn(),
  } as unknown as ShellRuntime;
}

function makeHarness(options: {
  projectId?: string;
  projectMembers?: string[];
  agentId?: string;
} = {}) {
  const agentId = options.agentId ?? "lead";
  const agentName = agentId === "reviewer" ? "Reviewer" : "Lead";
  const modelId = agentId === "reviewer" ? "review-model" : "lead-model";
  let current = true;
  invalidateHarnessOwners.push(() => { current = false; });
  const snapshot: { data: CollaborationSnapshot } = {
    data: {
      conversations: [{
        id: "conversation-direct",
        workspaceId: "workspace-local",
        kind: "direct",
        title: "Direct conversation",
        projectId: options.projectId,
        participants: [{ agentId: "lead", name: "Lead" }],
        revision: 1,
        generation: 1,
        createdAt: "2026-09-17T00:00:00.000Z",
        updatedAt: "2026-09-17T00:00:00.000Z",
      }],
      authors: [],
      teams: options.projectId ? [{ projectId: options.projectId, leadAgentId: "lead", participantIds: options.projectMembers ?? ["lead"], revision: 1 }] : [],
      work: [work(options.projectId, agentId, agentName, modelId)],
      facts: [],
      layout: null,
    },
  };
  const commands: unknown[] = [];
  const gate = createApprovalGate();
  const service = {
    workspaceId: "workspace-local",
    approvals: { acquire: vi.fn(() => gate) },
    current: vi.fn(() => current),
    getSnapshot: vi.fn(() => snapshot),
    command: vi.fn(async (command: unknown) => {
      commands.push(command);
      return snapshot.data;
    }),
    publish: vi.fn(),
    approval: vi.fn(),
    released: vi.fn(async () => undefined),
    report: vi.fn(),
    refresh: vi.fn(async () => undefined),
  };
  const session = {
    key: "work-lead:1:0",
    work: work(options.projectId, agentId, agentName, modelId),
    profile: profile(agentId, agentName, agentId === "reviewer" ? "REVIEWER_PRIVATE_INSTRUCTIONS" : "LEAD_PRIVATE_INSTRUCTIONS", modelId),
    model: modelOptions.find((option) => option.id === `fixture::${modelId}`) as ProviderModelOption,
    permissionMode: "trusted-scope",
    attachments: [],
    cancelled: false,
    started: false,
    approvalIds: new Set<string>(),
  };
  return { service, session, commands, gate, setCurrent: (value: boolean) => { current = value; } };
}

async function renderWorker(options: {
  projectId?: string;
  projectMembers?: string[];
  agentId?: string;
  activeProvider?: BackendProvider;
  projects?: LocalProject[];
} = {}) {
  const setup = makeHarness(options);
  const activeRuntime = runtime(options.activeProvider);
  const previousRuns = harness.run.mock.calls.length;
  await act(async () => {
    render(
      <ExecutionWorker
        session={setup.session as never}
        service={setup.service as never}
        runtime={activeRuntime}
        projects={options.projects ?? []}
      />,
    );
  });
  await waitFor(() => expect(harness.run).toHaveBeenCalledTimes(previousRuns + 1));
  await waitFor(() => expect(setup.service.released).toHaveBeenCalledWith(setup.session));
  return { ...setup, runtime: activeRuntime };
}

function approval(tool: string, id = "call-1"): ApprovalRequest {
  return {
    id,
    service: "fixture",
    action: `${tool} call`,
    mode: "read-only",
    riskLevel: "low",
    dataUsed: [],
    consequence: `Execute ${tool}`,
    requestedAt: new Date(0).toISOString(),
    decisions: ["once", "deny"],
  };
}

describe("ExecutionWorker coordination reachability", () => {
  it("generates a brief role-aware welcome as an assistant-only turn with no tools", async () => {
    const setup = makeHarness();
    setup.session.work.origin = "agent-welcome";
    setup.session.work.prompt = "Send your first welcome message.";
    setup.session.work.agentName = "Finance";
    setup.session.profile.name = "Finance";
    setup.session.profile.instructions = "Help with household budgets and cash flow. Keep explanations simple.";
    setup.session.work.capturedContext = { mode: "snapshot", source: { workspaceId: "workspace-local", kind: "conversation", id: "conversation-direct" }, sourceRevision: "1", version: 1, capturedAt: "2026-11-01T12:00:00Z", text: JSON.stringify({ preferences: "User prefers monthly budgets." }) };
    const activeRuntime = runtime();
    const preparations = harness.prepareExecutionAttachments.mock.calls.length;
    const connections = harness.controller.beginConnectorTurn.mock.calls.length;
    await act(async () => {
      render(<ExecutionWorker session={setup.session as never} service={setup.service as never} runtime={activeRuntime} projects={[]} />);
    });
    await waitFor(() => expect(setup.service.released).toHaveBeenCalled());
    expect(harness.run).toHaveBeenCalledOnce();
    const [request, , , , control] = harness.run.mock.calls[0]!;
    expect(request).toMatchObject({
      prompt: "Send your first welcome message.",
      tools: [],
      maxTokens: 4096,
      instructions: expect.stringContaining("household budgets and cash flow"),
    });
    const instructions = (request as { instructions: string }).instructions;
    expect(instructions).toContain("Finance");
    expect(instructions).toContain("User prefers monthly budgets.");
    expect(instructions).toContain("ask what the user would like to start with");
    expect(control).toMatchObject({ canonicalUserMessage: "suppress", maxTurns: 1 });
    expect(harness.prepareExecutionAttachments).toHaveBeenCalledTimes(preparations);
    expect(harness.controller.beginConnectorTurn).toHaveBeenCalledTimes(connections);
    const execute = harness.options!.wrapExecutor(async () => "unexpected");
    await expect(execute(approval("workspace-inspect"), "{}")).rejects.toThrow("welcome message cannot use tools");
  });

  it("waits for approval before creating an agent and returns only public saved data", async () => {
    const setup = await renderWorker();
    const saved = { agents: setup.runtime.agents, agentRevision: 1, activeAgentId: "lead",
      collaboration: setup.service.getSnapshot().data, projects: [],
      receipt: { id: "saved", operation: "create-agent" as const, summary: "Created researcher", replayed: false } };
    vi.mocked(setup.runtime.manageWorkspaceFromChat).mockResolvedValue(saved);
    const execute = harness.options!.wrapExecutor(async () => "base");
    const args = JSON.stringify({ name: "Researcher", instructions: "Research" });
    const pending = execute(approval("agent-create"), args);
    await waitFor(() => expect(setup.gate.hasPending("call-1")).toBe(true));
    expect(setup.runtime.manageWorkspaceFromChat).not.toHaveBeenCalled();
    setup.gate.resolveGrant("call-1");
    const output = await pending;
    expect(setup.runtime.manageWorkspaceFromChat).toHaveBeenCalledWith(expect.objectContaining({
      workId: "work-lead", generation: 1, runId: "attempt-lead", callId: "call-1", tool: "agent-create", arguments: args,
    }));
    expect(output).toContain("Created researcher");
    expect(output).not.toContain("PRIVATE_INSTRUCTIONS");
    expect(setup.service.refresh).toHaveBeenCalledOnce();
  });

  it("does not send a denied workspace deletion to native execution", async () => {
    const setup = await renderWorker();
    const execute = harness.options!.wrapExecutor(async () => "base");
    const pending = execute(approval("agent-delete"), '{"agentId":"reviewer"}');
    const rejected = expect(pending).rejects.toThrow(/declined/i);
    await waitFor(() => expect(setup.gate.hasPending("call-1")).toBe(true));
    setup.gate.resolveDeny("call-1");
    await rejected;
    expect(setup.runtime.manageWorkspaceFromChat).not.toHaveBeenCalled();
  });

  it("rechecks Stop after approval and before a workspace mutation", async () => {
    const setup = await renderWorker();
    const execute = harness.options!.wrapExecutor(async () => "base");
    const pending = execute(approval("agent-update"), '{"agentId":"reviewer","name":"Scout"}');
    const rejected = expect(pending).rejects.toThrow(/stopped/i);
    await waitFor(() => expect(setup.gate.hasPending("call-1")).toBe(true));
    setup.setCurrent(false);
    setup.gate.resolveGrant("call-1");
    await rejected;
    expect(setup.runtime.manageWorkspaceFromChat).not.toHaveBeenCalled();
  });

  it("inspects the workspace without queuing a mutation approval", async () => {
    const setup = await renderWorker();
    vi.mocked(setup.runtime.manageWorkspaceFromChat).mockResolvedValue({ agents: setup.runtime.agents, agentRevision: 0,
      collaboration: setup.service.getSnapshot().data, projects: [],
      receipt: { id: "read", operation: "inspect", summary: "Inspected", replayed: false } });
    const execute = harness.options!.wrapExecutor(async () => "base");
    await expect(execute(approval("workspace-inspect"), "{}")).resolves.toContain("Inspected");
    expect(setup.gate.pendingCount()).toBe(0);
  });

  beforeEach(() => {
    harness.run.mockClear();
    harness.options = undefined;
    harness.resolveWorkAttachments.mockReset();
    harness.resolveWorkAttachments.mockReturnValue({ attachments: [] });
    harness.composerImageInputs.mockReturnValue({ ok: true, images: [] });
  });
  afterEach(async () => {
    // Real WorkspaceExecution.dispose invalidates canonical ownership before
    // workers unmount. A React view is never independent execution authority.
    for (const invalidate of invalidateHarnessOwners.splice(0)) invalidate();
    await act(async () => { cleanup(); });
  });

  it("does not dispatch a provider after canonical ownership ends while context preparation is pending", async () => {
    const setup = makeHarness();
    const selectedRuntime = runtime();
    type PreparedContext = Awaited<ReturnType<ShellRuntime["assembleConversationContext"]>>;
    let finish!: (context: PreparedContext) => void;
    vi.mocked(selectedRuntime.assembleConversationContext).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<ExecutionWorker session={setup.session as never} service={setup.service as never} runtime={selectedRuntime} projects={[]} />);
    await waitFor(() => expect(selectedRuntime.assembleConversationContext).toHaveBeenCalled());
    setup.setCurrent(false);
    view.unmount();
    await act(async () => finish({ systemPrefix: "prepared too late", receipt: {
      version: 1, attemptId: "attempt-lead", assembledAt: "2026-10-17T00:00:00.000Z",
      scope: { level: "thread", threadId: "conversation-direct" }, citations: [], contributions: [],
    } }));
    await waitFor(() => expect(setup.service.released).toHaveBeenCalled());
    expect(harness.run).not.toHaveBeenCalled();
    expect(setup.commands).not.toContainEqual(expect.objectContaining({ action: "bind-work" }));
  });

  it.each([true, false])("admits current images only when the executing managed route supports them (%s)", async supported => {
    const setup = makeHarness();
    const selected = { ...provider, id: "claude", backendType: "claude-agent", driverKind: "claude-agent",
      models: [{ id: supported ? "sonnet" : "unknown", label: "Claude", available: true }] } as BackendProvider;
    setup.session.model = providerModelOptions([{ provider: selected, models: selected.models }])[0]!;
    const image: NativeImageInput = { id: "image-1", name: "pixel.png", mediaType: "image/png",
      sizeBytes: 68, width: 1, height: 1, dataUrl: "data:image/png;base64,current-pixels" };
    harness.composerImageInputs.mockReturnValue({ ok: true, images: [image] });
    await act(async () => {
      render(<ExecutionWorker session={setup.session as never} service={setup.service as never}
        runtime={runtime(selected)} projects={[]} />);
    });
    if (supported) {
      await waitFor(() => expect(harness.run).toHaveBeenCalled());
      expect(harness.run.mock.calls[0]![0]).toMatchObject({ model: "sonnet", images: [image] });
    } else {
      await waitFor(() => expect(setup.service.released).toHaveBeenCalled());
      expect(harness.run).not.toHaveBeenCalled();
      expect(setup.commands).toContainEqual(expect.objectContaining({ action: "work-status", status: "failed",
        reason: expect.stringContaining("supported image-capable model") }));
    }
  });

  it("hydrates a durable image before selecting the model image inputs", async () => {
    const selected = { ...provider, id: "claude", backendType: "claude-agent", driverKind: "claude-agent",
      models: [{ id: "sonnet", label: "Claude", available: true }] } as BackendProvider;
    const setup = makeHarness();
    setup.session.model = providerModelOptions([{ provider: selected, models: selected.models }])[0]!;
    const image: NativeImageInput = { id: "saved-image", name: "saved.png", mediaType: "image/png",
      sizeBytes: 68, width: 1, height: 1, dataUrl: "data:image/png;base64,saved-pixels" };
    const restored = { id: image.id, name: image.name, type: image.mediaType, sizeBytes: image.sizeBytes,
      durableRef: { id: image.id, name: image.name, mimeType: image.mediaType, sizeBytes: image.sizeBytes,
        availability: "workspace-file", relativePath: "Attachments/batch/saved.png", sha256: "a".repeat(64) } };
    harness.resolveWorkAttachments.mockReturnValueOnce({ attachments: [restored] });
    const hydrated = { ...restored, imageInput: image };
    harness.prepareExecutionAttachments.mockResolvedValueOnce({ attachments: [hydrated], batch: undefined, node: undefined });
    harness.composerImageInputs.mockReturnValue({ ok: true, images: [image] });
    await act(async () => render(<ExecutionWorker session={setup.session as never} service={setup.service as never}
      runtime={runtime(selected)} projects={[]} />));
    await waitFor(() => expect(harness.run).toHaveBeenCalled());
    expect(harness.composerImageInputs).toHaveBeenLastCalledWith([hydrated]);
    expect(harness.run.mock.calls[0]![0]).toMatchObject({ images: [image] });
  });

  it("fails closed before Work binding when the automation occurrence claim is rejected", async () => {
    const setup = makeHarness();
    setup.session.work.schedule = { occurrenceId: "occurrence", reasoningEffort: "low" };
    const gated = { ...setup.service, bindScheduledWork: vi.fn(async () => { throw new Error("This occurrence expired."); }) };
    await act(async () => {
      render(<ExecutionWorker session={setup.session as never} service={gated as never} runtime={runtime()} projects={[]} />);
    });
    await waitFor(() => expect(gated.released).toHaveBeenCalled());
    expect(gated.bindScheduledWork).toHaveBeenCalledWith(setup.session, "attempt-lead");
    expect(setup.commands).not.toContainEqual(expect.objectContaining({ action: "bind-work" }));
    expect(setup.commands).toContainEqual(expect.objectContaining({ action: "work-status", status: "failed", reason: "This occurrence expired." }));
  });

  it("advertises collaboration tools in an ordinary direct conversation and scopes the recipient run", async () => {
    const setup = await renderWorker();
    const request = harness.run.mock.calls[0]?.[0] as { model: string; instructions: string; tools: Array<{ name: string }> };
    expect(request.model).toBe("lead-model");
    expect(request.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(collaborationToolSpecs(false).map((tool) => tool.name)),
    );
    expect(request.instructions).toContain("LEAD_PRIVATE_INSTRUCTIONS");
    expect(request.instructions).not.toContain("REVIEWER_PRIVATE_INSTRUCTIONS");
    expect(setup.service.command).toHaveBeenCalledWith(expect.objectContaining({ action: "bind-work" }));
    expect(setup.runtime.assembleConversationContext).toHaveBeenCalledWith(
      "Review the implementation",
      expect.objectContaining({ threadId: "conversation-direct" }),
    );
    const context = harness.run.mock.calls[0]?.[1] as { messages?: Array<{ content?: string }> };
    expect(context.messages?.map((message) => message.content)).toEqual(["CURRENT_REQUEST_ONLY"]);
    expect(JSON.stringify(context)).not.toContain("UNRELATED");
  });

  it("sends the current assignment prompt instead of root request provenance", async () => {
    const setup = makeHarness();
    setup.session.work.prompt = "Verify the reviewer handoff and report concrete gaps.";
    await act(async () => {
      render(<ExecutionWorker session={setup.session as never} service={setup.service as never} runtime={runtime()} projects={[]} />);
    });
    await waitFor(() => expect(harness.run).toHaveBeenCalled());
    expect(harness.run.mock.calls[0]?.[0]).toMatchObject({
      prompt: "Verify the reviewer handoff and report concrete gaps.",
    });
    expect(harness.run.mock.calls[0]?.[0]).not.toMatchObject({
      prompt: "Review the implementation",
    });
  });

  it("maps teammate-message to the durable task-scoped native command", async () => {
    const setup = await renderWorker();
    const execute = harness.options!.wrapExecutor(async () => "base");
    await execute(
      approval("teammate-message"),
      JSON.stringify({ assignmentId: "work-reviewer", message: "Please clarify the failing test.", question: true }),
    );
    expect(setup.commands).toContainEqual(expect.objectContaining({
      action: "agent-command",
      command: {
        kind: "message",
        assignmentId: "work-reviewer",
        message: "Please clarify the failing test.",
        question: true,
      },
    }));
  });

  it("returns safe workspace-agent metadata without private profile material", async () => {
    const setup = await renderWorker();
    const execute = harness.options!.wrapExecutor(async () => "base");
    const output = JSON.parse(await execute(approval("workspace-agents"), "{}")) as {
      instructionAuthority: string;
      agents: Array<Record<string, unknown>>;
    };
    expect(output.instructionAuthority).toBe("none");
    expect(output.agents).toEqual(expect.arrayContaining([
      expect.objectContaining({ agentId: "reviewer", name: "Reviewer", available: true }),
    ]));
    expect(JSON.stringify(output)).not.toContain("PRIVATE_INSTRUCTIONS");
    expect(setup.commands).toContainEqual(expect.objectContaining({
      action: "check-work",
      id: "work-lead",
      generation: 1,
      runId: "attempt-lead",
    }));
  });

  it("refuses a stale or cancelled turn before dispatching collaboration work", async () => {
    const setup = await renderWorker();
    const execute = harness.options!.wrapExecutor(async () => "base");
    setup.setCurrent(false);
    await expect(execute(
      approval("teammate-message", "stale-call"),
      JSON.stringify({ assignmentId: "work-reviewer", message: "late", question: false }),
    )).rejects.toThrow(/stopped before the tool could run/i);
    expect(setup.commands).not.toContainEqual(expect.objectContaining({
      action: "agent-command",
      callId: "stale-call",
    }));
  });

  it("reserves a file resource before the write executor and rechecks the native assignment", async () => {
    const setup = await renderWorker();
    const order: string[] = [];
    const base = vi.fn(async () => {
      order.push("write-executor");
      return "saved";
    });
    const execute = harness.options!.wrapExecutor(base);
    await execute(
      approval("write-file", "write-call"),
      JSON.stringify({ path: "reports/output.md", content: "result" }),
    );
    const resourceIndex = setup.commands.findIndex((command) =>
      JSON.stringify(command).includes('"callId":"write-call:resource"'),
    );
    expect(resourceIndex).toBeGreaterThanOrEqual(0);
    expect(base).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["write-executor"]);
    expect(setup.commands.slice(resourceIndex + 1)).toContainEqual(
      expect.objectContaining({ action: "check-work", id: "work-lead", runId: "attempt-lead" }),
    );
  });

  it("keeps project knowledge sources for members and only explicit attachments for workspace outsiders", async () => {
    const project: LocalProject = {
      id: "project-1",
      workspaceId: "workspace-local",
      name: "Project",
      instructions: "Project instructions",
      knowledgeSourceIds: ["project-source"],
      shares: [],
      threadId: "conversation-direct",
      revision: 1,
      createdAt: "2026-09-17T00:00:00.000Z",
      updatedAt: "2026-09-17T00:00:00.000Z",
    };
    const selectedAttachment = {
      id: "attachment-brief",
      name: "brief.md",
      type: "text/markdown",
      sizeBytes: 128,
      sourceId: "explicit-source",
    };
    harness.resolveWorkAttachments.mockReturnValue({ attachments: [selectedAttachment] });
    const outsider = await renderWorker({
      projectId: project.id,
      projectMembers: ["lead"],
      agentId: "reviewer",
      projects: [project],
    });
    const outsiderContext = (outsider.runtime.assembleConversationContext as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[1] as {
      allowedKnowledgeSourceIds: string[];
    };
    expect(outsiderContext.allowedKnowledgeSourceIds).toEqual(["explicit-source"]);
    expect((harness.run.mock.calls.at(-1)?.[0] as { tools: Array<{ name: string }> }).tools.map(tool => tool.name)).not.toContain("project-record");
    cleanup();

    harness.resolveWorkAttachments.mockReturnValue({ attachments: [selectedAttachment] });
    const member = await renderWorker({
      projectId: project.id,
      projectMembers: ["lead"],
      agentId: "lead",
      projects: [project],
    });
    const memberContext = (member.runtime.assembleConversationContext as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[1] as {
      allowedKnowledgeSourceIds: string[];
    };
    expect(memberContext.allowedKnowledgeSourceIds).toEqual(["project-source", "explicit-source"]);
    expect((harness.run.mock.calls.at(-1)?.[0] as { tools: Array<{ name: string }> }).tools.map(tool => tool.name)).toContain("project-record");
  });

  it("does not advertise collaboration when the provider lacks approval support", async () => {
    const noApprovals = {
      ...provider,
      capabilities: provider.capabilities.filter((capability) => capability !== "approvals"),
    } satisfies BackendProvider;
    await renderWorker({ activeProvider: noApprovals });
    const request = harness.run.mock.calls[0]?.[0] as { tools: Array<{ name: string }> };
    expect(request.tools.map((tool) => tool.name)).not.toContain("workspace-agents");
    expect(request.tools.map((tool) => tool.name)).not.toContain("teammate-message");
  });
});
