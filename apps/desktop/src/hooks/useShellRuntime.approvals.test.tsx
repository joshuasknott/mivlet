import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountWorkspaceStatus, BackendProvider, RuntimeSnapshot } from "@mivlet/protocol";
import { createApprovalGate } from "@mivlet/connectors/native-api/tool-executor";
import { buildToolApproval } from "@mivlet/connectors/native-api/approvals";
import { MivletQueryProvider } from "../lib/query-client";
import { clearActiveRuntimeDataScope } from "../runtime-scope";
import { PREVIEW_ACCOUNT_WORKSPACE_STATUS } from "./shell-runtime/defaults";
import { useShellRuntime } from "./useShellRuntime";
import { defaultShellState } from "./shell-runtime/defaults";
import { shellStateToRuntimeSnapshot } from "../lib/persistence";
import { resolveApprovalFallback } from "../lib/approval-fallbacks";
import type { ApprovalResolutionRequest, ApprovalResolutionResponse } from "@mivlet/protocol";
import { resolveNativeProvider } from "@mivlet/connectors";

const mocks = vi.hoisted(() => ({ status: null as AccountWorkspaceStatus | null,
  resolveApproval: vi.fn<(request: ApprovalResolutionRequest) => Promise<ApprovalResolutionResponse>>(),
  loadSnapshot: vi.fn<() => Promise<RuntimeSnapshot | null>>(async () => null),
  saveSnapshot: vi.fn(async (_snapshot: RuntimeSnapshot, _workspaceId?: string) => null),
  listBackends: vi.fn<() => Promise<BackendProvider[] | null>>(async () => null),
  connectBackend: vi.fn(async () => "stored"),
  verifyBackend: vi.fn(async (providerId: string) => ({ providerId, outcome: "ready" as const })),
}));
vi.mock("../runtime/domains/account", async (original) => ({
...await original<typeof import("../runtime/domains/account")>(),
loadRuntimeAccountWorkspaceStatus: async () => mocks.status,
reconcileRuntimeAccountWorkspace: async () => mocks.status
}));
vi.mock("../runtime/domains/workspace", async (original) => ({
...await original<typeof import("../runtime/domains/workspace")>(),
loadRuntimeSnapshot: mocks.loadSnapshot,
saveRuntimeSnapshot: mocks.saveSnapshot
}));
vi.mock("../runtime/domains/providers", async (original) => ({
  ...await original<typeof import("../runtime/domains/providers")>(),
  listRuntimeBackends: mocks.listBackends,
  connectRuntimeBackend: mocks.connectBackend,
  verifyRuntimeBackend: mocks.verifyBackend,
}));
vi.mock("../runtime/domains/approvals", async (original) => ({
...await original<typeof import("../runtime/domains/approvals")>(),
resolveRuntimeApprovalRequest: mocks.resolveApproval
}));
vi.mock("../lib/persistence", async (original) => ({
  ...await original<typeof import("../lib/persistence")>(),
  hasTauriRuntime: () => true,
}));

function wrapper({ children }: PropsWithChildren) { return <MivletQueryProvider>{children}</MivletQueryProvider>; }

describe("approval queue workspace hydration", () => {
  it("confirms an exact pending connector action with one Approve click", async () => {
    const gate = createApprovalGate();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate }), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    act(() => result.current.selectPermissionLabel("Ask Me"));
    const approval = { ...buildToolApproval("Codex", "connector-action", "{}"), riskLevel: "critical" as const, confirmationPhrase: "Confirm exact action" };
    gate.register(approval);
    const outcome = gate.waitForDecision(approval);
    act(() => result.current.recordBackendToolCall({ callId: approval.id, tool: "connector-action", arguments: "{}", approval }));
    await act(async () => result.current.requestApprovalDecision(approval, "once"));
    await expect(outcome).resolves.toBe("granted");
    expect(mocks.resolveApproval).toHaveBeenCalledWith(expect.objectContaining({ request: approval, decision: "once" }));
    expect(mocks.resolveApproval.mock.calls[0]?.[0]?.confirmationText).toBeUndefined();
    expect(result.current.pendingApprovalConfirmation).toBeNull();
  });

  it("coalesces duplicate native approval decisions and exposes the pending state", async () => {
    const gate = createApprovalGate();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate }), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    act(() => result.current.selectPermissionLabel("Ask Me"));

    let finish!: (value: ApprovalResolutionResponse) => void;
    mocks.resolveApproval.mockImplementationOnce(
      () => new Promise((resolve) => { finish = resolve; }),
    );
    const approval = buildToolApproval("Codex", "connector-action", "{}");
    gate.register(approval);
    const outcome = gate.waitForDecision(approval);
    act(() => result.current.recordBackendToolCall({
      callId: approval.id,
      tool: "connector-action",
      arguments: "{}",
      approval,
    }));

    act(() => {
      result.current.requestApprovalDecision(approval, "once");
      result.current.requestApprovalDecision(approval, "once");
    });

    await waitFor(() => {
      expect(mocks.resolveApproval).toHaveBeenCalledTimes(1);
      expect(result.current.pendingNativeApprovalIds).toEqual(new Set([approval.id]));
    });
    finish(resolveApprovalFallback(mocks.resolveApproval.mock.calls[0]![0]!));
    await waitFor(() => expect(result.current.pendingNativeApprovalIds).toEqual(new Set()));
    await expect(outcome).resolves.toBe("granted");
  });

  it("cancels a pending native approval on Stop and rejects a late native response", async () => {
    const gate = createApprovalGate();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate }), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    act(() => result.current.selectPermissionLabel("Ask Me"));

    let finish!: (value: ApprovalResolutionResponse) => void;
    mocks.resolveApproval.mockImplementationOnce(
      () => new Promise((resolve) => { finish = resolve; }),
    );
    const approval = buildToolApproval("Codex", "connector-action", "{}");
    gate.register(approval);
    const outcome = gate.waitForDecision(approval).catch(() => "cancelled");
    act(() => result.current.recordBackendToolCall({
      callId: approval.id,
      tool: "connector-action",
      arguments: "{}",
      approval,
    }));
    act(() => result.current.requestApprovalDecision(approval, "once"));
    await waitFor(() => expect(result.current.pendingNativeApprovalIds).toEqual(new Set([approval.id])));

    act(() => result.current.clearBackendToolApprovals([approval.id]));
    await expect(outcome).resolves.toBe("denied");
    expect(result.current.openApprovals).toEqual([]);

    finish(resolveApprovalFallback(mocks.resolveApproval.mock.calls[0]![0]!));
    await waitFor(() => expect(result.current.pendingNativeApprovalIds).toEqual(new Set()));
    expect(result.current.approvalAudit).toEqual([]);
    expect(result.current.sessionApprovalGrants).toEqual([]);

    // A late native response must not seed the gate's early-settlement cache
    // for a later approval that happens to reuse the same identifier.
    expect(gate.register(approval)).toBe(true);
    let reusedSettled = false;
    const reused = gate.waitForDecision(approval).then((decision) => {
      reusedSettled = true;
      return decision;
    });
    await Promise.resolve();
    expect(reusedSettled).toBe(false);
    gate.resolveGrant(approval.id);
    await expect(reused).resolves.toBe("granted");
  });

  beforeEach(() => {
    window.localStorage.clear();
    clearActiveRuntimeDataScope();
    mocks.loadSnapshot.mockReset().mockResolvedValue(null);
    mocks.saveSnapshot.mockClear();
    mocks.listBackends.mockReset().mockResolvedValue(null);
    mocks.connectBackend.mockReset().mockResolvedValue("stored");
    mocks.verifyBackend.mockReset().mockImplementation(async (providerId: string) => ({ providerId, outcome: "ready" as const }));
    mocks.resolveApproval.mockReset().mockImplementation(async (request) => resolveApprovalFallback(request));
    mocks.status = { ...PREVIEW_ACCOUNT_WORKSPACE_STATUS, activeWorkspace: { ...PREVIEW_ACCOUNT_WORKSPACE_STATUS.activeWorkspace, localWorkspaceId: "local-default" }, activeContextOwner: { internalUserId: "owner-a" } };
  });

  it.each(["success", "failure", "downgrade", "workspace"] as const)("full access authorization: %s", async (scenario) => {
    const gate = createApprovalGate();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate }), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    act(() => result.current.selectPermissionLabel("Work Freely"));
    let finish!: (value: ApprovalResolutionResponse) => void;
    if (scenario === "failure") mocks.resolveApproval.mockRejectedValueOnce(new Error("Audit unavailable"));
    if (scenario === "downgrade" || scenario === "workspace") mocks.resolveApproval.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const approval = buildToolApproval("Codex", "local-app-select", '{"windowId":"opaque-choice"}');
    gate.register(approval);
    const outcome = gate.waitForDecision(approval).catch(() => "cancelled");
    await act(async () => result.current.recordBackendToolCall({ callId: approval.id, tool: "local-app-select", arguments: "{}", approval }));
    expect(result.current.openApprovals).toEqual([]);
    expect(mocks.resolveApproval).toHaveBeenCalledWith(expect.objectContaining({ request: approval, decision: "once" }));
    expect(mocks.resolveApproval.mock.calls[0]?.[0]?.confirmationText).toBeUndefined();
    if (scenario === "downgrade") {
      act(() => result.current.selectPermissionLabel("Ask Me"));
      await act(async () => finish(resolveApprovalFallback(mocks.resolveApproval.mock.calls[0][0])));
    }
    if (scenario === "workspace") {
      mocks.status = { ...mocks.status!, activeContextOwner: { internalUserId: "owner-b" } };
      await act(async () => { await result.current.reconcileAccountWorkspace(); });
      await act(async () => finish(resolveApprovalFallback(mocks.resolveApproval.mock.calls[0][0])));
    }
    await expect(outcome).resolves.toBe(scenario === "success" ? "granted" : scenario === "workspace" ? "cancelled" : "denied");
  });

  it("full access does not mint a high-risk permit by echoing the confirmation phrase", async () => {
    const gate = createApprovalGate();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate }), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    act(() => result.current.selectPermissionLabel("Work Freely"));
    const approval = buildToolApproval("Codex", "write-file", '{"path":"a.txt","content":"x"}');
    expect(approval.confirmationPhrase).toBe("approve write-file");
    gate.register(approval);
    const outcome = gate.waitForDecision(approval);
    await act(async () => result.current.recordBackendToolCall({ callId: approval.id, tool: "write-file", arguments: '{"path":"a.txt","content":"x"}', approval }));
    await expect(outcome).resolves.toBe("granted");
    expect(mocks.resolveApproval).toHaveBeenCalledWith(expect.objectContaining({ request: approval, decision: "once" }));
    expect(mocks.resolveApproval.mock.calls[0]?.[0]?.confirmationText).toBeUndefined();
  });

  it("keeps a pending approval and its waiter through a same-owner workspace refresh", async () => {
    const gate = createApprovalGate();
    const reset = vi.fn();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate, onScopeReset: reset }), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    const initialLoads = mocks.loadSnapshot.mock.calls.length;
    reset.mockClear();
    const approval = buildToolApproval("Codex", "local-app-select", '{"windowId":"opaque-choice"}');
    gate.register(approval);
    const decision = gate.waitForDecision(approval).catch((error: Error) => error.message);
    act(() => result.current.recordBackendToolCall({ callId: "call-a", tool: "local-app-select", arguments: "{}", approval }));
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    expect(result.current.openApprovals.map((item) => item.id)).toEqual([approval.id]);
    expect(gate.hasPending(approval.id)).toBe(true);
    expect(mocks.loadSnapshot).toHaveBeenCalledTimes(initialLoads);
    expect(reset).not.toHaveBeenCalled();
    gate.resolveGrant(approval.id);
    await expect(decision).resolves.toBe("granted");
  });

  it("rejects a pending waiter and interrupts the provider before resetting to a new owner", async () => {
    const gate = createApprovalGate();
    const reset = vi.fn();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate, onScopeReset: reset }), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    const initialLoads = mocks.loadSnapshot.mock.calls.length;
    const approval = buildToolApproval("Codex", "local-app-select", '{"windowId":"opaque-choice"}');
    gate.register(approval);
    const outcome = gate.waitForDecision(approval).catch((error: Error) => error.message);
    act(() => result.current.recordBackendToolCall({ callId: "call-a", tool: "local-app-select", arguments: "{}", approval }));
    reset.mockClear();
    mocks.status = { ...mocks.status!, activeContextOwner: { internalUserId: "owner-b" } };
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    expect(await outcome).toContain("cancelled");
    expect(reset).toHaveBeenCalled();
    expect(result.current.openApprovals).toEqual([]);
    expect(gate.pendingCount()).toBe(0);
    expect(mocks.loadSnapshot).toHaveBeenCalledTimes(initialLoads + 1);
  });

  it("does not restore a legacy global draft after a failed read and retries the same identity", async () => {
    mocks.loadSnapshot.mockRejectedValueOnce(new Error("Saved workspace temporarily unavailable."));
    const { result } = renderHook(() => useShellRuntime(), { wrapper });
    await waitFor(() => expect(result.current.runtimeSnapshotError).toContain("temporarily unavailable"));
    act(() => result.current.setVoiceEnabled(false));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
    expect(mocks.saveSnapshot).not.toHaveBeenCalled();
    mocks.loadSnapshot.mockResolvedValue({ ...shellStateToRuntimeSnapshot(defaultShellState), composerDraft: "recovered draft" });
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    await waitFor(() => expect(result.current.voiceEnabled).toBe(true));
    expect(result.current.runtimeSnapshotError).toBeNull();
    await waitFor(() => expect(mocks.saveSnapshot).toHaveBeenCalled());
    expect(mocks.saveSnapshot.mock.calls[0]).toMatchObject([{ composerDraft: "" }, "local-default"]);
  });

  it("ignores a manual approval response after its account owner changes", async () => {
    const gate = createApprovalGate();
    const { result } = renderHook(() => useShellRuntime({ approvalGate: gate }), { wrapper });
    await waitFor(() => expect(result.current.runtimeSnapshotReady).toBe(true));
    act(() => result.current.selectPermissionLabel("Ask Me"));
    let finish!: (value: ApprovalResolutionResponse) => void;
    mocks.resolveApproval.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const approval = buildToolApproval("Codex", "connector-action", "{}");
    gate.register(approval);
    const outcome = gate.waitForDecision(approval).catch(() => "cancelled");
    act(() => result.current.recordBackendToolCall({ callId: approval.id, tool: "connector-action", arguments: "{}", approval }));
    act(() => result.current.requestApprovalDecision(approval, "once"));
    mocks.status = { ...mocks.status!, activeContextOwner: { internalUserId: "owner-b" } };
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    await act(async () => finish(resolveApprovalFallback(mocks.resolveApproval.mock.calls[0][0])));
    await expect(outcome).resolves.toBe("cancelled");
    expect(result.current.approvalAudit).toEqual([]);
    expect(result.current.openApprovals).toEqual([]);
    expect(result.current.sessionApprovalGrants).toEqual([]);
  });

  it("ignores late snapshot hydration from a previous owner", async () => {
    let finish!: (value: RuntimeSnapshot) => void;
    mocks.loadSnapshot.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { result } = renderHook(() => useShellRuntime(), { wrapper });
    await waitFor(() => expect(mocks.loadSnapshot).toHaveBeenCalledTimes(1));
    mocks.status = { ...mocks.status!, activeContextOwner: { internalUserId: "owner-b" } };
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    await waitFor(() => expect(result.current.runtimeSnapshotReady).toBe(true));
    await act(async () => finish({ ...shellStateToRuntimeSnapshot(defaultShellState), activeItem: "old-owner-private-item" }));
    expect(result.current.activeItem).toBe(defaultShellState.activeItem);
    expect(result.current.runtimeSnapshotError).toBeNull();
  });

  it("rejects a delayed first-agent save when the account owner changes", async () => {
    mocks.listBackends.mockResolvedValue([resolveNativeProvider("openai", "connected")]);
    const { result } = renderHook(() => useShellRuntime(), { wrapper });
    await waitFor(() => expect(result.current.runtimeSnapshotReady).toBe(true));
    await waitFor(() => expect(result.current.connectedAgentBackends.some((provider) => provider.id === "openai")).toBe(true));
    mocks.saveSnapshot.mockClear();
    let finishSave!: () => void;
    mocks.saveSnapshot.mockImplementationOnce(
      async () => new Promise<null>((resolve) => { finishSave = () => resolve(null); }),
    );

    const completion = result.current.completeFirstAgentSetup({
      name: "Mira",
      instructions: "Keep the old workspace private.",
      avatarSeed: "ink-v1:1:mira",
      iconColor: "#2CC663",
    });
    await waitFor(() => expect(mocks.saveSnapshot).toHaveBeenCalledTimes(1));

    mocks.status = { ...mocks.status!, activeContextOwner: { internalUserId: "owner-b" } };
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    finishSave();

    await expect(completion).rejects.toThrow("workspace changed");
    expect(result.current.firstAgentSetupRequired).toBe(true);
    expect(result.current.pendingAgentWelcomeId).toBeNull();
    expect(result.current.agents).toHaveLength(1);
    expect(result.current.agents[0]).toMatchObject({ id: "chief-of-staff", name: "Chief of Staff" });
  });

  it("keeps first-agent setup pending when native persistence fails", async () => {
    mocks.listBackends.mockResolvedValue([resolveNativeProvider("openai", "connected")]);
    const { result } = renderHook(() => useShellRuntime(), { wrapper });
    await waitFor(() => expect(result.current.runtimeSnapshotReady).toBe(true));
    await waitFor(() => expect(result.current.connectedAgentBackends.some((provider) => provider.id === "openai")).toBe(true));
    mocks.saveSnapshot.mockClear().mockRejectedValueOnce(new Error("native save unavailable"));

    await expect(result.current.completeFirstAgentSetup({
      name: "Mira",
      instructions: "",
      avatarSeed: "ink-v1:0:mira",
      iconColor: "#B8CCFF",
    })).rejects.toThrow("native save unavailable");
    expect(result.current.firstAgentSetupRequired).toBe(true);
    expect(result.current.pendingAgentWelcomeId).toBeNull();
    expect(result.current.agents[0]).toMatchObject({ id: "chief-of-staff", name: "Chief of Staff" });
  });

  it.each(["owner", "workspace"] as const)("rejects a first-agent save after leaving and returning to the same %s", async (change) => {
    mocks.listBackends.mockResolvedValue([resolveNativeProvider("openai", "connected")]);
    const { result } = renderHook(() => useShellRuntime(), { wrapper });
    await waitFor(() => expect(result.current.runtimeSnapshotReady).toBe(true));
    await waitFor(() => expect(result.current.connectedAgentBackends.some(provider => provider.id === "openai")).toBe(true));
    let finishSave!: () => void;
    mocks.saveSnapshot.mockClear().mockImplementationOnce(
      async () => new Promise<null>(resolve => { finishSave = () => resolve(null); }),
    );
    const completion = result.current.completeFirstAgentSetup({
      name: "Old save", instructions: "", avatarSeed: "ink-v1:1:old", iconColor: "#2CC663",
    }).then(() => "completed", (error: Error) => error.message);
    await waitFor(() => expect(mocks.saveSnapshot).toHaveBeenCalledTimes(1));
    const originalStatus = mocks.status!;
    mocks.status = change === "owner"
      ? { ...originalStatus, activeContextOwner: { internalUserId: "owner-b" } }
      : { ...originalStatus, activeWorkspace: { ...originalStatus.activeWorkspace, localWorkspaceId: "workspace-b" } };
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    await waitFor(() => expect(result.current.runtimeSnapshotReady).toBe(true));
    mocks.loadSnapshot.mockResolvedValue(shellStateToRuntimeSnapshot({
      ...defaultShellState, agents: [{ ...defaultShellState.agents![0], name: "Current profile" }],
    }));
    mocks.status = originalStatus;
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    await waitFor(() => expect(result.current.agents[0].name).toBe("Current profile"));
    await act(async () => { finishSave(); await completion; });
    expect(await completion).toContain("workspace changed");
    expect(result.current.agents[0].name).toBe("Current profile");
    expect(result.current.firstAgentSetupRequired).toBe(true);
  });

  it("flushes the final pending settings to their workspace on unmount", async () => {
    const { result, unmount } = renderHook(() => useShellRuntime(), { wrapper });
    await waitFor(() => expect(result.current.runtimeSnapshotReady).toBe(true));
    mocks.saveSnapshot.mockClear();
    act(() => result.current.setVoiceEnabled(false));
    unmount();
    await waitFor(() => expect(mocks.saveSnapshot).toHaveBeenCalledWith(expect.objectContaining({ voiceEnabled: false }), "local-default"));
  });

  it.each(["workspace", "owner"] as const)("drops an old pending snapshot before switching %s", async (change) => {
    const { result } = renderHook(() => useShellRuntime(), { wrapper });
    await waitFor(() => expect(result.current.accountWorkspaceStatus.activeWorkspace.localWorkspaceId).toBe("local-default"));
    await act(async () => {});
    mocks.saveSnapshot.mockClear();
    act(() => result.current.updateAgent(result.current.agents[0].id, { instructions: "old private instructions" }));
    mocks.status = change === "workspace"
      ? { ...mocks.status!, activeWorkspace: { ...mocks.status!.activeWorkspace, localWorkspaceId: "workspace-b" } }
      : { ...mocks.status!, activeContextOwner: { internalUserId: "owner-b" } };
    await act(async () => { await result.current.reconcileAccountWorkspace(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
    expect(mocks.saveSnapshot.mock.calls.some(([snapshot]) => (snapshot.agents ?? []).some((agent) => agent.instructions === "old private instructions"))).toBe(false);
    expect(mocks.saveSnapshot).toHaveBeenCalled();
    expect(mocks.saveSnapshot.mock.calls.every(([, workspaceId]) => workspaceId === mocks.status!.activeWorkspace.localWorkspaceId)).toBe(true);
  });
});
