import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShellRuntime } from "../hooks/useShellRuntime";
import { ExecutionApprovalRouter } from "../lib/execution-approvals";
import { StrictMode, useRef } from "react";

const welcome = vi.hoisted(() => ({ command: vi.fn(), open: vi.fn(), report: vi.fn() }));

const snapshot = vi.hoisted(() => ({
  data: {
    conversations: [],
    authors: [],
    teams: [],
    work: [],
    facts: [],
    layout: null,
  },
  sessions: [{ key: "session-1", work: { id: "work-1", agentId: "mira" }, approvalIds: new Set<string>() }],
  histories: {},
  loading: false,
  error: null,
  revision: 1,
}));

vi.mock("../lib/workspace-execution", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/workspace-execution")>();
  class WorkspaceExecution {
    subscribe = (listener: () => void) => {
      void listener;
      return () => undefined;
    };
    getSnapshot = () => snapshot;
    refresh = vi.fn(async () => undefined);
    report = welcome.report;
    admit = vi.fn();
    canSchedule = vi.fn(() => true);
    registerScheduled = vi.fn();
    command = welcome.command;
    stop = vi.fn();
    steer = vi.fn();
    clearError = vi.fn();
  }
  return { ...actual, WorkspaceExecution };
});

vi.mock("../hooks/useLocalProjects", () => ({
  useLocalProjects: () => ({
    projects: [],
    loading: false,
    error: "",
    refresh: vi.fn(),
    setProjects: vi.fn(),
  }),
}));

vi.mock("./useWorkspaceNavigation", () => ({
  useWorkspaceNavigation: () => ({
    layout: { views: [], panes: [[]], active: [null], activePane: 0, closed: [] },
    narrow: false,
    phone: false,
    contextOpen: false,
    setContextOpen: vi.fn(),
    mode: "chat",
    setMode: vi.fn(),
    projectDetailsId: null,
    setProjectDetailsId: vi.fn(),
    panelFocused: false,
    setPanelFocused: vi.fn(),
    panelRequest: null,
    setPanelRequest: vi.fn(),
    navigationCollapsed: false,
    setNavigationCollapsed: vi.fn(),
    mobileNavigation: false,
    setMobileNavigation: vi.fn(),
    computer: null,
    setComputer: vi.fn(),
    activeView: undefined,
    activeRoom: undefined,
    showWorkspaceNavigation: false,
    activeProfile: undefined,
    activeProject: undefined,
    selectedWork: null,
    navContext: null,
    navAgent: undefined,
    navProject: undefined,
    navTeam: undefined,
    navWork: [],
    navApprovals: [],
    actLayout: vi.fn(),
    open: welcome.open,
    onConversationPointerDown: vi.fn(),
    selectNavWork: vi.fn(),
    openPanelWeb: vi.fn(),
    openPanelArtifact: vi.fn(),
    openPanelChat: vi.fn(),
  }),
}));

vi.mock("../hooks/useLocalScheduleDispatcher", () => ({
  useLocalScheduleDispatcher: vi.fn(),
  useLocalScheduleDispatchStatus: () => ({
    phase: "idle",
    updatedAt: "",
  }),
}));

vi.mock("../runtime/adapters/select", () => ({
  hasNativeRuntimeAdapter: () => false,
}));

vi.mock("../runtime/domains/workspace", () => ({
  recoverRuntimeExecutionAttempts: vi.fn(async () => undefined),
  listRuntimeExecutionAttempts: vi.fn(async () => []),
}));

vi.mock("./WorkspaceConversationChrome", () => ({
  WorkspaceConversationChrome: () => <div data-testid="conversation-chrome" />,
  buildConversationRenderer: () => () => null,
}));

vi.mock("./WorkspaceContextPanel", () => ({
  WorkspaceContextPanel: () => <div data-testid="context-panel" />,
}));

vi.mock("./workspace-dialogs", () => ({
  WorkspaceDialogs: () => <div data-testid="workspace-dialogs" />,
}));

vi.mock("./workspace-lazy", () => ({
  ExecutionWorker: ({ session }: { session: { key: string } }) => (
    <div data-testid="execution-worker">{session.key}</div>
  ),
}));

vi.mock("../components/agents/AgentSidebar", () => ({
  AgentSidebar: () => <div data-testid="agent-sidebar" />,
}));

import { ActiveWorkspace } from "./ActiveWorkspace";

function Harness({ patch = {} }: { patch?: Partial<ShellRuntime> }) {
  const priorClose = useRef(Promise.resolve());
  const runtime = {
    agents: [],
    modelOptions: [{ id: "fixture::model", modelId: "model", providerId: "fixture", available: true }],
    backendProviders: [],
    permissionMode: "trusted-scope",
    runtimeSnapshotReady: true,
    runtimeSnapshotError: null,
    openApprovals: [],
    connectorManifests: [],
    identityStatus: {
      enabled: false,
      state: "disabled",
      message: "",
      scopes: [],
    },
    accountWorkspaceStatus: {
      activeWorkspace: { localWorkspaceId: "ws", name: "Local", source: "local" },
    },
    memoryState: {},
    flushSnapshot: vi.fn(async () => undefined),
    pendingAgentWelcomeId: null,
    acknowledgeAgentWelcome: vi.fn(),
    ...patch,
  } as unknown as ShellRuntime;
  return (
    <ActiveWorkspace
      runtime={runtime}
      approvals={new ExecutionApprovalRouter()}
      theme="light"
      onTheme={vi.fn()}
      priorClose={priorClose}
      onService={vi.fn()}
    />
  );
}

describe("ActiveWorkspace composition", () => {
  beforeEach(() => {
    welcome.command.mockReset();
    welcome.open.mockReset();
    welcome.report.mockReset();
  });

  it("opens and acknowledges the creation welcome exactly once under StrictMode", async () => {
    const acknowledgeAgentWelcome = vi.fn();
    welcome.command.mockResolvedValue({
      ...snapshot.data,
      conversations: [{ id: "main-mira", chat: { role: "main", ownerKind: "agent", ownerId: "mira" } }],
    });
    render(<StrictMode><Harness patch={{ pendingAgentWelcomeId: "mira", agents: [{ id: "mira", modelId: "fixture::model" } as never], acknowledgeAgentWelcome }} /></StrictMode>);
    await waitFor(() => expect(welcome.open).toHaveBeenCalledWith("main-mira"));
    expect(welcome.command).toHaveBeenCalledExactlyOnceWith({ action: "welcome-agent", agentId: "mira" });
    expect(acknowledgeAgentWelcome).toHaveBeenCalledExactlyOnceWith("mira");
  });

  it("opens the first Chat for an already-created agent in an otherwise empty workspace", async () => {
    welcome.command.mockResolvedValue({
      ...snapshot.data,
      conversations: [{ id: "first-main", chat: { role: "main", ownerKind: "agent", ownerId: "chief-of-staff" } }],
    });
    render(<Harness patch={{ agents: [{ id: "chief-of-staff", modelId: "fixture::model" } as never] }} />);
    await waitFor(() => expect(welcome.open).toHaveBeenCalledWith("first-main"));
    expect(welcome.command).toHaveBeenCalledExactlyOnceWith({ action: "welcome-agent", agentId: "chief-of-staff" });
  });

  it("resolves Automatic and waits for the saved profile before requesting the welcome", async () => {
    const updateAgent = vi.fn();
    welcome.command.mockResolvedValue({
      ...snapshot.data,
      conversations: [{ id: "main-mira", chat: { role: "main", ownerKind: "agent", ownerId: "mira" } }],
    });
    const { rerender } = render(<Harness patch={{ pendingAgentWelcomeId: "mira", agents: [{ id: "mira", modelId: "" } as never], updateAgent }} />);
    expect(updateAgent).toHaveBeenCalledExactlyOnceWith("mira", { modelId: "fixture::model" });
    expect(welcome.command).not.toHaveBeenCalled();
    rerender(<Harness patch={{ pendingAgentWelcomeId: "mira", agents: [{ id: "mira", modelId: "fixture::model" } as never], updateAgent }} />);
    await waitFor(() => expect(welcome.open).toHaveBeenCalledWith("main-mira"));
  });

  it("keeps an unavailable explicit model from silently using another provider", () => {
    const updateAgent = vi.fn();
    render(<Harness patch={{ pendingAgentWelcomeId: "mira", agents: [{ id: "mira", modelId: "disconnected::saved-model" } as never], updateAgent }} />);
    expect(updateAgent).not.toHaveBeenCalled();
    expect(welcome.command).not.toHaveBeenCalled();
    expect(welcome.report).toHaveBeenCalledWith(expect.objectContaining({ message: "Choose an available connected model for this agent's welcome." }));
  });

  it("keeps sidebar, conversation chrome, execution workers, context, and dialogs composed", () => {
    render(<Harness />);
    expect(screen.getByTestId("agent-sidebar")).toBeInTheDocument();
    expect(screen.getByTestId("conversation-chrome")).toBeInTheDocument();
    expect(screen.getByTestId("execution-worker")).toHaveTextContent("session-1");
    expect(screen.getByTestId("context-panel")).toBeInTheDocument();
    expect(screen.getByTestId("workspace-dialogs")).toBeInTheDocument();
    expect(document.querySelector("main.teammates-workspace")).toHaveAttribute(
      "data-theme",
      "light",
    );
  });
});
