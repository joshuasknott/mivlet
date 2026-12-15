import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsModal } from "../settings/SettingsModal";
import type { SettingsTab } from "../pages/settings-tabs";
import { AccountDialog } from "./AccountDialog";
import { AccountMenu } from "./AccountMenu";
import { ProviderUsageDetails } from "../pages/SettingsPage";
import { readProviderUsage } from "../../runtime/domains/provider-usage";
vi.mock("../../runtime/domains/provider-usage", async importOriginal => ({ ...await importOriginal<typeof import("../../runtime/domains/provider-usage")>(), readProviderUsage: vi.fn() }));

function AccountSettingsHarness() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<SettingsTab>("general");
  return <>
    <AccountMenu name="Joshua" onUsage={() => {}} onSignOut={() => {}} onSettings={() => setOpen(true)} />
    {open ? <SettingsModal activeTab={tab} onSelectTab={setTab} onClose={() => setOpen(false)}>
      <h1 id="settings-modal-title">{tab}</h1>
      <button type="button">Last setting</button>
      <details><summary>Advanced settings</summary><button type="button">Hidden setting</button></details>
    </SettingsModal> : null}
  </>;
}

describe("account controls", () => {
  it("shows only the four requested account actions and supports the Help submenu by keyboard", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn(), onSingleView = vi.fn(), onSignOut = vi.fn();
    render(<AccountMenu name="Joshua" onUsage={vi.fn()} onSettings={vi.fn()} onSignOut={onSignOut} onSearch={onSearch} onSingleView={onSingleView} />);
    const trigger = screen.getByRole("button", { name: "Account for Joshua" });
    await user.click(trigger);
    expect(screen.getAllByRole("menuitem").map(item => item.textContent)).toEqual(["Usage", "Settings", "Help", "Log out"]);
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}");
    expect(screen.getByRole("menu", { name: "Help" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Back to account" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("menuitem", { name: "Help" })).toHaveFocus();
    await user.keyboard("{Enter}{ArrowDown}{Enter}");
    expect(onSearch).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Log out" })).toHaveFocus();
    expect(onSignOut).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
  });

  it("routes Usage and Log out through the existing account actions", async () => {
    const user = userEvent.setup();
    const onUsage = vi.fn(), onSignOut = vi.fn();
    render(<AccountMenu name="Joshua" onUsage={onUsage} onSettings={vi.fn()} onSignOut={onSignOut} />);
    await user.click(screen.getByRole("button", { name: "Account for Joshua" }));
    await user.click(screen.getByRole("menuitem", { name: "Usage" }));
    expect(onUsage).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Account for Joshua" }));
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));
    expect(onSignOut).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens the menu before settings, keeps keyboard focus in settings, and restores the profile trigger", async () => {
    const user = userEvent.setup();
    render(<AccountSettingsHarness />);
    const trigger = screen.getByRole("button", { name: "Account for Joshua" });
    await user.click(trigger);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Usage" })).toHaveFocus();
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(screen.getByRole("button", { name: "General" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Providers" }));
    expect(screen.getByRole("heading", { name: "providers" })).toBeInTheDocument();
    // jsdom does not model the native summary tab order; exercise the trap boundary directly.
    act(() => screen.getByText("Advanced settings").focus());
    await user.tab();
    expect(screen.getByRole("button", { name: "General" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("waits for sign out, prevents repeat submissions, and keeps failures visible", async () => {
    const user = userEvent.setup();
    let rejectSignOut!: (error: Error) => void;
    const onSignOut = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectSignOut = reject; }));
    const onClose = vi.fn();
    render(<AccountDialog kind="sign-out" name="Joshua" onSignOut={onSignOut} onClose={onClose} />);
    expect(onSignOut).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByRole("button", { name: "Signing out…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => rejectSignOut(new Error("Account service is unavailable.")));
    expect(screen.getByRole("alert")).toHaveTextContent("Account service is unavailable.");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(onSignOut).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not present unreported costs as free usage or invent subscription limits", async () => {
    vi.mocked(readProviderUsage).mockResolvedValue({ checkedAt: "2026-10-08T12:00:00Z", since: "2026-09-08T12:00:00Z", coverage: "saved-mivlet-attempts", allowances: [], prices: [], models: [{ providerId: "openai", model: "fixture", attempts: 1, inputTokens: 100, outputTokens: 50, reportedCostUsd: 0, reportedCostAttempts: 0, estimatedCostUsd: 0, estimatedCostAttempts: 0, unpricedAttempts: 1, latestObservedAt: "2026-10-08T12:00:00Z" }] });
    render(<ProviderUsageDetails />);
    await waitFor(() => expect(screen.getAllByText("Unavailable")).toHaveLength(2));
    expect(screen.getByRole("button", { name: /fixture/ })).toHaveTextContent("150");
    expect(screen.queryByText(/\$0/)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
