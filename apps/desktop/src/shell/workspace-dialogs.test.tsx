import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { WorkspaceDialogs } from "./workspace-dialogs";

type Props = ComponentProps<typeof WorkspaceDialogs>;

it("lists the workspace agents on opening search and handles agent selection", async () => {
  const setAgentEditor = vi.fn();
  const setSearchOpen = vi.fn();
  const runtime = {
    accountWorkspaceStatus: { activeWorkspace: { localWorkspaceId: "ws" } },
    accountWorkspacePending: false,
    workspaceKnowledgeSources: [],
    agents: [
      {
        id: "mira",
        name: "Mira",
        instructions: "Reviews changes",
        modelId: "model",
        icon: "agent",
        iconColor: "#227C70",
        connectorIds: [],
        knowledgeSourceIds: [],
        permissionLabel: "Ask Me",
      },
    ],
  } as unknown as Props["runtime"];

  render(
    <WorkspaceDialogs
      nav={
        { projectDetailsId: null, setProjectDetailsId: vi.fn() } as unknown as Props["nav"]
      }
      runtime={runtime}
      service={{ report: vi.fn() } as unknown as Props["service"]}
      state={{ data: { conversations: [] } } as unknown as Props["state"]}
      projects={{ projects: [] } as unknown as Props["projects"]}
      profileName="Preview user"
      theme="light"
      onTheme={vi.fn()}
      searchOpen
      setSearchOpen={setSearchOpen}
      setMarketplace={vi.fn()}
      conversationDialog={null}
      setConversationDialog={vi.fn()}
      agentEditor={null}
      setAgentEditor={setAgentEditor}
      setCreatedAgentId={vi.fn()}
      settings={false}
      setSettings={vi.fn()}
      settingsTab="general"
      setSettingsTab={vi.fn()}
      schedules={null}
      setSchedules={vi.fn()}
      accountDialog={null}
      setAccountDialog={vi.fn()}
      createRoom={vi.fn()}
      updateProject={vi.fn()}
      selectAgent={vi.fn()}
    />,
  );

  const agent = await screen.findByRole("option", { name: /Mira/ });
  expect(screen.queryByText("No agents yet.")).not.toBeInTheDocument();
  fireEvent.click(agent);
  expect(setSearchOpen).toHaveBeenCalledWith(false);
  expect(setAgentEditor).toHaveBeenCalledWith({ id: "mira" });
});
