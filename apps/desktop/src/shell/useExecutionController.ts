import { usesLocalComputer } from "@mivlet/protocol";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { LocalComputerSnapshot } from "@mivlet/protocol";
import { useHostedBrowserController } from "../hooks/useHostedBrowserController";
import { useHostedComputer } from "../hooks/useHostedComputer";
import { useLocalComputer } from "../hooks/useLocalComputer";
import {
  useNativeAgent,
  type UseNativeAgentOptions,
} from "../hooks/useNativeAgent";
import {
  createDesktopDurableRunWriter,
  loadDesktopConversation,
} from "../hooks/useDurableConversation";
import { isCollaborationTool } from "@mivlet/connectors/native-api/tools";
import {
  createDesktopToolExecutor,
  type DesktopToolExecutorOptions,
} from "../lib/desktop-tool-runtime";
import { chatConnectorIds, chatConnectorTools } from "../lib/connector-chat";
import { isLocalComputerTool, sameComputer } from "../lib/computer-tools";
import { resolveHostedComputerScope } from "../lib/hosted-computer-scope";
import { modelsForProvider } from "../lib/provider-models";
import { cancelRuntimeLocalComputer } from "../runtime/domains/local-computer";

function authority(node: LocalComputerSnapshot) {
  const { workspaceId, agentId, computerId, generation, controller, lifecycle } = node;
  return { workspaceId, agentId, computerId, generation, controller, ready: lifecycle === "ready" };
}

export function useExecutionController({
  runtime,
  approvalGate,
  wrapExecutor,
  onApproval,
  attributeHistory,
  threadId,
  executionAgentId,
  executionProviderId,
}: {
  runtime: import("../hooks/useShellRuntime").ShellRuntime;
  approvalGate: import("@mivlet/connectors/native-api/tool-executor").ToolApprovalGate;
  wrapExecutor: (
    executor: import("@mivlet/connectors").ToolExecutor,
  ) => import("@mivlet/connectors").ToolExecutor;
  onApproval: (id: string) => void;
  attributeHistory: NonNullable<UseNativeAgentOptions["attributeHistory"]>;
  threadId?: string;
  executionAgentId?: string;
  executionProviderId?: string;
}) {
  const executionActivityRef = useRef<
    (approvalId: string, tool: string) => void
  >(() => {});
  const cancelRequestedRef = useRef(false);
  const resolvedWorkspaceRef = useRef(false);
  if (!runtime.accountWorkspacePending) resolvedWorkspaceRef.current = true;
  const activeWorkspaceId =
    resolvedWorkspaceRef.current &&
    runtime.accountWorkspaceStatus.accountBound &&
    (runtime.accountWorkspaceStatus.state === "ready" ||
      runtime.accountWorkspaceStatus.state === "offline") &&
    runtime.accountWorkspaceStatus.activeWorkspace.source === "local"
      ? runtime.accountWorkspaceStatus.activeWorkspace.localWorkspaceId
      : undefined;
  const requestedAgentId = executionAgentId ?? runtime.activeAgentId;
  const activeProfile = runtime.agents.find(
    (profile) => profile.id === requestedAgentId,
  );
  const activeAgentId = activeProfile?.id;
  const localRoute = useRef(false);
  localRoute.current = !!activeProfile && usesLocalComputer(activeProfile);
  const scope = { workspaceId: activeWorkspaceId, agentId: activeAgentId };
  const sameScope = (target: { workspaceId?: string; agentId?: string }) =>
    target.workspaceId === activeWorkspaceId && target.agentId === activeAgentId;
  const accounts = (manifests: typeof runtime.connectorManifests) =>
    Object.fromEntries(manifests.flatMap(({ id, account }) => account?.id ? [[id, account.id]] : []));
  const connectorAccessRef = useRef({
    ...scope,
    ids: [] as string[],
    accounts: {} as Record<string, string>,
  });
  const turnConnectorsRef = useRef({
    ...scope,
    ids: [] as string[],
    routes: {} as Record<string, string>,
  });
  const turn = turnConnectorsRef.current;
  connectorAccessRef.current = {
    ...scope,
    ids:
      sameScope(turn)
        ? chatConnectorIds([], runtime.connectorManifests).filter(
            (id) =>
              turn.ids.includes(id) &&
              turn.routes[id] ===
                (runtime.connectorManifests.find(
                  (manifest) => manifest.id === id,
                )?.connectionRoute ?? "native"),
          )
        : [],
    accounts: accounts(runtime.connectorManifests),
  };
  const hostedScope = resolveHostedComputerScope(runtime.accountWorkspaceStatus);
  const hostedWorkspaceId = hostedScope?.workspaceId ?? null;
  const activeHostedDeviceId = hostedScope?.deviceId ?? null;

  const localComputer = useLocalComputer({
    workspaceId: activeWorkspaceId,
    agentId: activeAgentId ?? "agent-unavailable",
  });
  const localComputerRef =
    useRef<DesktopToolExecutorOptions["localComputer"]>(undefined);
  const computerTurnRef = useRef<LocalComputerSnapshot | null>(null);
  const node = localComputer.node;
  localComputerRef.current = activeWorkspaceId && activeAgentId
    ? node && sameScope(node) ? authority(node)
      : { workspaceId: activeWorkspaceId, agentId: activeAgentId, ready: false }
    : undefined;
  const hostedComputer = useHostedComputer({
    workspaceId: hostedWorkspaceId,
    agentId: activeAgentId ?? "agent-unavailable",
    deviceId: activeHostedDeviceId,
  });

  useEffect(() => {
    // Display-only: session/rule grants never auto-satisfy the execution gate.
    approvalGate.replaceStandingGrants([
      ...runtime.sessionApprovalGrants,
      ...runtime.approvalRules,
    ]);
  }, [approvalGate, runtime.sessionApprovalGrants, runtime.approvalRules]);

  const queueToolApproval = useCallback(
    (event: Parameters<typeof runtime.recordBackendToolCall>[0]) => {
      if (isCollaborationTool(event.tool) || event.tool === "workspace-inspect") return;
      if (
        ["connector-call", "connector-action"].includes(
          event.approval.action.split(/\s+/)[0],
        ) ||
        isLocalComputerTool(event.tool, event.arguments)
      )
        return;
      if (approvalGate.register(event.approval)) {
        onApproval(event.approval.id);
        runtime.recordBackendToolCall(event);
      }
    },
    [approvalGate, runtime.recordBackendToolCall],
  );

  const hostedBrowser = useHostedBrowserController({
    hostedWorkspaceId,
    activeHostedDeviceId,
    activeAgentId,
    hostedComputer,
    approvalGate,
    queueToolApproval,
  });
  const setHostedBrowserSnapshot = hostedBrowser.setSnapshot;

  const executor = useMemo(
    () =>
      createDesktopToolExecutor(approvalGate, {
        connectorIds: connectorAccessRef.current.ids,
        connectorAccessCurrent: (connectorId) =>
          sameScope(connectorAccessRef.current) &&
          connectorAccessRef.current.ids.includes(connectorId),
        connectorAccountCurrent: (connectorId) =>
          sameScope(connectorAccessRef.current)
            ? connectorAccessRef.current.accounts[connectorId]
            : undefined,
        workspaceId: activeWorkspaceId,
        localComputer: localComputerRef.current,
        localComputerCurrent: () => localComputerRef.current,
        prepareLocalComputer: async (tool) => {
          const saved = localComputerRef.current;
          if (!saved || !sameScope(saved)) throw new Error("The active agent changed.");
          const node = await localComputer.prepareForTool(tool);
          const current = localComputerRef.current;
          if (
            !current ||
            current.workspaceId !== node.workspaceId ||
            current.agentId !== node.agentId ||
            cancelRequestedRef.current
          )
            throw new Error(
              "Computer startup was interrupted.",
            );
          localComputerRef.current = authority(node);
        },
        shouldCancel: () => {
          const turn = computerTurnRef.current;
          return !localRoute.current || cancelRequestedRef.current ||
            !!turn && !sameComputer(turn, localComputerRef.current);
        },
        onExecuting: (approval, tool) =>
          executionActivityRef.current(approval.id, tool),
        ...(hostedWorkspaceId && activeHostedDeviceId && activeAgentId
          ? {
              hostedComputer: {
                workspaceId: hostedWorkspaceId,
                agentId: activeAgentId,
                deviceId: activeHostedDeviceId,
                ready:
                  hostedComputer.node?.status === "ready" &&
                  hostedComputer.node.keepAlive,
              },
            }
          : {}),
        onHostedBrowserSnapshot: setHostedBrowserSnapshot,
        queueApproval: (approval, tool, argumentsJson) => {
          if (approvalGate.register(approval)) {
            onApproval(approval.id);
            runtime.recordBackendToolCall({
              callId: approval.id,
              tool,
              arguments: argumentsJson,
              approval,
            });
          }
        },
      }),
    [
      approvalGate,
      activeWorkspaceId,
      activeAgentId,
      runtime.agents,
      localComputer.node?.lifecycle,
      hostedWorkspaceId,
      activeHostedDeviceId,
      hostedComputer.node?.status,
      hostedComputer.node?.keepAlive,
      queueToolApproval,
    ],
  );

  const cancelApprovals = useCallback(() => {
    approvalGate.cancelPending();
  }, [approvalGate, runtime.clearBackendToolApprovals]);
  const agent = useNativeAgent({
    computer:
      activeWorkspaceId && activeAgentId
        ? { workspaceId: activeWorkspaceId, agentId: activeAgentId }
        : undefined,
    contextOwner: runtime.accountWorkspaceStatus.activeContextOwner,
    providers: runtime.backendProviders,
    activeProviderId: executionProviderId ?? runtime.connectedAgentBackend?.id,
    models: executionProviderId
      ? modelsForProvider(runtime.modelOptions, executionProviderId)
      : runtime.selectableModels,
    threadId,
    createDurableRunWriter: createDesktopDurableRunWriter,
    loadConversation: loadDesktopConversation,
    execute: wrapExecutor(executor),
    recover: false,
    attributeHistory,
    authorize: async (approval) => {
      if ((await approvalGate.waitForDecision(approval)) !== "granted") {
        throw new Error("Antigravity permission was denied.");
      }
    },
    shouldCancel: () => !localRoute.current || cancelRequestedRef.current,
    onCancel: () => {
      cancelRequestedRef.current = true;
      cancelApprovals();
    },
    onToolCall: queueToolApproval,
  });
  executionActivityRef.current = agent.markToolExecuting;

  return {
    runtime,
    agent,
    localComputer,
    hostedComputer,
    hostedBrowser,
    stopCurrentWork: async (
      includePendingSubmission = false,
      computerOverride?: LocalComputerSnapshot,
    ) => {
      const hasActiveAttempt = Boolean(agent.getActiveAttemptId());
      if (!hasActiveAttempt && !includePendingSubmission) return false;
      cancelRequestedRef.current = true;
      const computer = computerOverride ? authority(computerOverride) : localComputerRef.current;
      // Native cancellation revokes admitted computer operations even while the
      // provider is stopping or waiting for a tool result.
      const cancellation =
        computer?.ready &&
        computer.generation !== undefined &&
        computer.controller === "agent"
          ? cancelRuntimeLocalComputer({
              workspaceId: computer.workspaceId,
              agentId: computer.agentId,
              expectedGeneration: computer.generation,
            })
          : Promise.resolve(null);
      const results = await Promise.allSettled([
        hasActiveAttempt ? agent.cancel() : Promise.resolve(),
        cancellation,
      ]);
      await localComputer.refresh().catch(() => undefined);
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
      return hasActiveAttempt || includePendingSubmission;
    },
    resetCancellation: () => {
      cancelRequestedRef.current = false;
    },
    beginConnectorTurn: async () => {
      computerTurnRef.current = await localComputer.refresh() ?? null;
      const latest = await runtime.refreshConnectorStatuses();
      if (!sameScope(connectorAccessRef.current))
        throw new Error(
          "The active conversation changed. Send your message again.",
        );
      const manifests = latest ?? [];
      const ids = chatConnectorIds([], manifests);
      turnConnectorsRef.current = {
        ...scope,
        ids,
        routes: Object.fromEntries(
          manifests.map((manifest) => [
            manifest.id,
            manifest.connectionRoute ?? "native",
          ]),
        ),
      };
      connectorAccessRef.current = {
        ...scope,
        ids,
        accounts: accounts(manifests),
      };
      return { ids, tools: chatConnectorTools(ids, manifests) };
    },
    endConnectorTurn: () => {
      if (sameScope(turnConnectorsRef.current)) {
        turnConnectorsRef.current.ids = [];
      }
      if (sameScope(connectorAccessRef.current)) {
        connectorAccessRef.current.ids = [];
        connectorAccessRef.current.accounts = {};
      }
    },
  };
}
