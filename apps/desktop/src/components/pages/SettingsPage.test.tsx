import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { BackendProvider } from "@mivlet/protocol";
import type { ShellRuntime } from "../../hooks/useShellRuntime";
import { SettingsPage } from "./SettingsPage";
import { getMcpServerStatus, startMcpServer } from "../../runtime/domains/mcp-server";

vi.mock("../../runtime/domains/mcp-server", () => ({
  getMcpServerStatus: vi.fn(),
  startMcpServer: vi.fn(),
  stopMcpServer: vi.fn(),
  decideMcpClient: vi.fn(),
  revokeMcpClient: vi.fn()
}));

function stubRuntime(overrides: Partial<ShellRuntime> = {}): ShellRuntime {
  return {
    memoryDisabled: false,
    toggleMemoryDisabled: vi.fn(),
    exportMemory: vi.fn().mockResolvedValue(undefined),
    voiceEnabled: false,
    setVoiceEnabled: vi.fn(),
    connectorManifests: [],
    connectorAccounts: {},
    useConnector: vi.fn(),
    connectConnector: vi.fn().mockResolvedValue(undefined),
    disconnectConnector: vi.fn().mockResolvedValue(undefined),
    refreshConnector: vi.fn().mockResolvedValue(undefined),
    loadConnectorAccounts: vi.fn().mockResolvedValue(undefined),
    switchConnectorAccount: vi.fn().mockResolvedValue(undefined),
    backendProviders: [],
    connectedBackendIds: [],
    connectBackendWithVerify: vi.fn(async (providerId: string) => ({
      providerId,
      outcome: "ready" as const
    })),
    checkBackendConnection: vi.fn(async (providerId: string) => ({
      providerId,
      outcome: "ready" as const
    })),
    startBackendBrowserLogin: vi.fn(async (providerId: string) => ({
      providerId,
      outcome: "ready" as const
    })),
    disconnectBackend: vi.fn().mockResolvedValue(undefined),
    refreshModels: vi.fn().mockResolvedValue(undefined),
    identityStatus: {
      enabled: false,
      state: "disabled",
      message: "Account features are not configured.",
      scopes: []
    },
    identityPending: false,
    accountWorkspaceStatus: {
      configured: false,
      state: "disabled",
      message: "Account features are not configured.",
      accountBound: false,
      workspaces: [],
      activeWorkspace: {
        localWorkspaceId: "local-default",
        name: "Local workspace",
        source: "local"
      },
      devices: []
    },
    accountWorkspacePending: false,
    signInIdentity: vi.fn().mockResolvedValue(undefined),
    recoverIdentity: vi.fn().mockResolvedValue(undefined),
    refreshIdentity: vi.fn().mockResolvedValue(undefined),
    signOutIdentity: vi.fn().mockResolvedValue(undefined),
    permissionLabel: "Ask Me",
    selectPermissionLabel: vi.fn(),
    customApprovalSettings: {
      allowSmallLocalEdits: false,
      allowPowerfulCommands: false
    },
    updateCustomApprovalSetting: vi.fn(),
    ...overrides
  } as unknown as ShellRuntime;
}

function renderTab(activeTab: React.ComponentProps<typeof SettingsPage>["activeTab"], runtime = stubRuntime()) {
  return render(
    <SettingsPage
      runtime={runtime}
      theme="dark"
      onThemeChange={() => {}}
      activeTab={activeTab}
      workspaceName="Joshua's workspace"
    />
  );
}

describe("SettingsPage", () => {
  it("opens a new section at the top while preserving scroll during same-section updates", () => {
    const props = {
      runtime: stubRuntime(),
      theme: "light" as const,
      onThemeChange: vi.fn(),
      activeTab: "general" as const,
      workspaceName: "Local workspace"
    };
    const view = render(<SettingsPage {...props} />);
    const scroller = view.container.querySelector<HTMLElement>(".settings-page__content")!;
    scroller.scrollTop = 600;

    view.rerender(<SettingsPage {...props} theme="dark" />);
    expect(view.container.querySelector(".settings-page__content")?.scrollTop).toBe(600);

    view.rerender(<SettingsPage {...props} activeTab="models" />);
    expect(screen.getByRole("heading", { name: "Models" })).toBeVisible();
    expect(view.container.querySelector(".settings-page__content")?.scrollTop).toBe(0);
  });

  it("polls external access only while its disclosure is open without starting the server", async () => {
    vi.useFakeTimers();
    vi.mocked(getMcpServerStatus).mockResolvedValue({
      endpoint: "http://127.0.0.1:39440/mcp",
      pending: [], grants: [], history: [], shareableWork: []
    });
    const view = renderTab("general", stubRuntime({ agents: [] }));
    try {
      const disclosure = screen.getByText("Manage MCP server and client access").closest("details")!;
      expect(getMcpServerStatus).not.toHaveBeenCalled();
      await act(async () => {
        disclosure.open = true;
        fireEvent(disclosure, new Event("toggle"));
        await import("../settings/McpServerSettings");
      });
      fireEvent.click(screen.getByText("Advanced: manual MCP and external assistants"));
      expect(screen.getByText("Running")).toBeVisible();
      expect(getMcpServerStatus).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(getMcpServerStatus).toHaveBeenCalledTimes(2);
      await act(async () => {
        disclosure.open = false;
        fireEvent(disclosure, new Event("toggle"));
      });
      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(screen.queryByRole("button", { name: "Stop server" })).toBeNull();
      expect(getMcpServerStatus).toHaveBeenCalledTimes(2);
      expect(startMcpServer).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      vi.useRealTimers();
      vi.clearAllMocks();
    }
  });

  it("keeps local workspace storage separate from account administration", async () => {
    const view = renderTab("general");
    await screen.findByText("Requires the installed Windows app");

    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();
    expect(screen.getByText("Joshua's workspace")).toBeInTheDocument();
    expect(screen.getByText(/saved on this computer/i)).toBeInTheDocument();
    expect(screen.queryByText("Mivlet account")).not.toBeInTheDocument();
    expect(view.container.textContent).not.toMatch(/member|invitation|run history/i);
  });

  it("shows account controls only when the account boundary is configured", async () => {
    const signIn = vi.fn().mockResolvedValue(undefined);
    renderTab(
      "general",
      stubRuntime({
        identityStatus: {
          enabled: true,
          state: "signed-out",
          message: "Sign in when hosted features are needed.",
          scopes: []
        },
        accountWorkspaceStatus: {
          configured: true,
          state: "signed-out",
          message: "Account is signed out.",
          accountBound: false,
          workspaces: [],
          activeWorkspace: {
            localWorkspaceId: "local-default",
            name: "Local workspace",
            source: "local"
          },
          devices: []
        },
        signInIdentity: signIn
      })
    );

    expect(screen.getByText("Mivlet account")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Sign-in opened in your browser.")).toBeInTheDocument();
  });

  it("renders the provider catalogue as a first-class settings area", () => {
    const provider: BackendProvider = {
      id: "openai",
      backendType: "native-api",
      label: "OpenAI",
      description: "OpenAI API",
      authState: "needs-auth",
      capabilities: [],
      models: []
    };
    renderTab("providers", stubRuntime({ backendProviders: [provider] }));

    expect(screen.getByRole("heading", { name: "Providers" })).toBeInTheDocument();
    expect(screen.getByText(/Connect the AI you want to work with/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ChatGPT/ })).toBeInTheDocument();
    expect(screen.getByText(/Your credentials stay on this device/i)).toBeInTheDocument();
  });

  it("gives models their own page and keeps them out of Providers", () => {
    const view = renderTab("models");
    expect(screen.getByRole("heading", { name: "Models" })).toBeVisible();
    expect(screen.getByRole("searchbox", { name: "Search models" })).toBeVisible();
    view.rerender(<SettingsPage runtime={stubRuntime()} theme="light" onThemeChange={() => {}} activeTab="providers" workspaceName="Workspace" />);
    expect(screen.queryByRole("searchbox", { name: "Search models" })).toBeNull();
  });
  it("keeps memory focused on saved facts without backup or privacy information", () => {
    renderTab("privacy");
    expect(screen.getByRole("heading", { name: "Memory", level: 1 })).toBeVisible();
    expect(screen.getByText("Personal memory")).toBeVisible();
    expect(screen.getByRole("button", { name: "Export memory" })).toBeVisible();
    expect(screen.queryByText(/backup|recovery|how your data is used/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Dictation/ })).toBeNull();
  });

  it("keeps action feedback in the settings section that produced it", () => {
    const runtime = stubRuntime();
    const view = renderTab("general", runtime);
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(screen.getByRole("status", { name: "Settings update" })).toHaveTextContent("Light theme applied.");
    expect(screen.getByRole("status", { name: "Background execution" })).toBeVisible();
    view.rerender(<SettingsPage runtime={runtime} theme="light" onThemeChange={() => {}} activeTab="providers" workspaceName="Joshua's workspace" />);
    expect(screen.queryByText("Light theme applied.")).not.toBeInTheDocument();
  });
});

it("keeps the existing custom policy until a preset is explicitly selected", async () => {
  const runtime = stubRuntime({ permissionLabel: "Custom" });
  renderTab("general", runtime);
  await screen.findByText("Requires the installed Windows app");
  const select = screen.getByRole("combobox", { name: "Approvals" });
  expect(select).toHaveValue("Custom");
  expect(runtime.selectPermissionLabel).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: "Ask Me" } });
  expect(runtime.selectPermissionLabel).toHaveBeenCalledWith("Ask Me");
});
