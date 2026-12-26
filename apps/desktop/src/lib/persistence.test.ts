import { usesLocalComputer, type AgentComputerPreference } from "@mivlet/protocol";
import { beforeEach, describe, expect, it } from "vitest";
import { defaultShellState } from "../hooks/shell-runtime/defaults";
import { STORAGE_KEY } from "./constants";
import { avatarVariant, createAvatarSeed } from "./blob-avatar";
import {
  persistShellState,
  readPersistedShellState,
  shellStateFromRuntimeSnapshot,
  shellStateToRuntimeSnapshot
} from "./persistence";

describe("conversation shell persistence", () => {
  it("persists per-agent notification preferences and enables old profiles by default", () => {
    for (const enabled of [true, false, undefined]) {
      const profile = { ...defaultShellState.agents![0], notificationsEnabled: enabled };
      const restored = shellStateFromRuntimeSnapshot(shellStateToRuntimeSnapshot({ ...defaultShellState, agents: [profile] }), defaultShellState);
      expect(restored.agents![0].notificationsEnabled).toBe(enabled !== false);
    }
  });
  it("retains ambiguous browser data without importing or mirroring it into a native account", () => {
    const legacy = JSON.stringify({ ...defaultShellState, composerValue: "OTHER_ACCOUNT_DRAFT" });
    localStorage.setItem(STORAGE_KEY, legacy);
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    try {
      expect(readPersistedShellState(defaultShellState)).toBe(defaultShellState);
      persistShellState({ ...defaultShellState, composerValue: "NEW_ACCOUNT_DRAFT" });
      expect(localStorage.getItem(STORAGE_KEY)).toBe(legacy);
    } finally { Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); }
  });

  it("preserves explicit OpenAI dictation selection and defaults old snapshots to browser speech", () => {
    const snapshot = shellStateToRuntimeSnapshot({ ...defaultShellState, voiceProvider: "openai" });
    expect(shellStateFromRuntimeSnapshot(snapshot, defaultShellState).voiceProvider).toBe("openai");
    delete snapshot.voiceProvider;
    expect(shellStateFromRuntimeSnapshot(snapshot, defaultShellState).voiceProvider).toBe("browser");
  });
  beforeEach(() => window.localStorage.clear());

  it.each(["robot-v3", "rounded-v2", "organic-v1"])("preserves %s seeds and deterministically maps them to the six ink characters", (version) => {
    for (let variant = 0; variant < 8; variant++) {
      const avatarSeed = `${version}:${variant}:saved-agent`;
      const profile = { ...defaultShellState.agents![0], avatarSeed };
      const restored = shellStateFromRuntimeSnapshot(shellStateToRuntimeSnapshot({ ...defaultShellState, agents: [profile] }), defaultShellState);
      expect(restored.agents![0].avatarSeed).toBe(avatarSeed);
      expect(avatarVariant(restored.agents![0].avatarSeed!)).toBe(variant % 6);
    }
  });

  it("preserves newly generated portraits through local storage", () => {
    const avatarSeed = createAvatarSeed();
    persistShellState({ ...defaultShellState, agents: [{ ...defaultShellState.agents![0], avatarSeed }] });
    expect(readPersistedShellState(defaultShellState).agents![0].avatarSeed).toBe(avatarSeed);
  });

  it.each(["robot-v3:8:invalid", "robot-v3:missing", "unknown:3:invalid", `robot-v3:2:${"a".repeat(160)}`])("replaces invalid saved avatar seed %s", (avatarSeed) => {
    const profile = { ...defaultShellState.agents![0], avatarSeed };
    const restored = shellStateFromRuntimeSnapshot(shellStateToRuntimeSnapshot({ ...defaultShellState, agents: [profile] }), defaultShellState);
    expect(restored.agents![0].avatarSeed).toBe(`blob-v1:${profile.id}`);
  });

  it("keeps agent skills, reasoning and previous conversations across snapshots", () => {
    const profile = { ...defaultShellState.agents![0], avatarSeed: "blob-v1:stable-avatar", reasoningEffort: "high", fastMode: true, threadId: "current", threadIds: ["earlier", "earlier"], learnedTasks: [{ id: "weekly", title: "Plan", instruction: "Ask about priorities", createdAt: "2026-09-04", updatedAt: "2026-09-04" }] };
    const restored = shellStateFromRuntimeSnapshot(shellStateToRuntimeSnapshot({ ...defaultShellState, agents: [profile] }), defaultShellState);
    expect(restored.agents![0]).toMatchObject({ avatarSeed: profile.avatarSeed, reasoningEffort: "high", threadIds: ["earlier", "current"], learnedTasks: profile.learnedTasks });
    expect(restored.agents![0].fastMode).toBe(true);
  });

  it("round-trips the supported local state without orchestration collections", () => {
    const snapshot = shellStateToRuntimeSnapshot({
      ...defaultShellState,
      hiddenModelIds: ["codex::hidden-model"],
      composerValue: "Continue this conversation",
      connectedBackendIds: ["xai"]
    });

    expect(snapshot).not.toHaveProperty("schedules");
    expect(snapshot).not.toHaveProperty("goals");
    expect(snapshot).not.toHaveProperty("plans");
    expect(snapshot).not.toHaveProperty("workflows");
    expect(snapshot).not.toHaveProperty("missions");
    expect(shellStateFromRuntimeSnapshot(snapshot, defaultShellState)).toMatchObject({
      composerValue: "Continue this conversation",
      connectedBackendIds: ["xai"]
    });
  });

  it("normalizes retired navigation into Settings while preserving the draft", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...defaultShellState,
      activeItem: "Schedules",
      composerValue: "Keep this draft"
    }));

    expect(readPersistedShellState(defaultShellState)).toMatchObject({
      activeItem: "Settings",
      composerValue: "Keep this draft"
    });
  });

  it("stores only documented non-secret shell state", () => {
    persistShellState({
      ...defaultShellState,
      connectedBackendIds: ["xai"]
    });
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");

    expect(stored.connectedBackendIds).toEqual(["xai"]);
    expect(JSON.stringify(stored)).not.toMatch(/apiKey|secret|credential/i);
    expect(stored).not.toHaveProperty("schedules");
  });

  it("keeps legacy browser state out of the first-agent setup journey", () => {
    const legacy = { ...defaultShellState } as Record<string, unknown>;
    delete legacy.onboardingVersion;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(legacy));
    expect(readPersistedShellState(defaultShellState).onboardingVersion).toBe(0);
  });

  it("treats a missing native onboarding version as a legacy snapshot", () => {
    const snapshot = shellStateToRuntimeSnapshot(defaultShellState);
    delete snapshot.onboardingVersion;
    expect(
      shellStateFromRuntimeSnapshot(snapshot, defaultShellState).onboardingVersion,
    ).toBe(0);
  });
});

describe("computer preference portability", () => {
  const remote = { kind: "instabox", machineId: "vm-123", connectionRevision: 7 } as const;
  it.each([null, {}, { kind: "unknown" }, { kind: "local", hostId: "other" },
    { ...remote, connectionRevision: 0 }, { ...remote, connectionRevision: 1.5 },
    { ...remote, machineId: "same name" }, { ...remote, grant: "foreign" },
  ])("quarantines malformed or device-bound data on both write paths %#", raw => {
    const profile = { ...defaultShellState.agents![0], computer: raw as AgentComputerPreference };
    const state = { ...defaultShellState, agents: [profile] };
    persistShellState(state);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).agents[0].computer).toEqual({ kind: "invalid" });
    const snapshot = shellStateToRuntimeSnapshot(state);
    expect(snapshot.agents![0].computer).toEqual({ kind: "invalid" });
    expect(usesLocalComputer(shellStateFromRuntimeSnapshot(snapshot, defaultShellState).agents![0])).toBe(false);
  });

  it("copies exact identifiers without granting access on restore", () => {
    const profile = { ...defaultShellState.agents![0], computer: remote };
    const snapshot = shellStateToRuntimeSnapshot({ ...defaultShellState, agents: [profile] });
    const restored = shellStateFromRuntimeSnapshot(snapshot, defaultShellState).agents![0];
    expect(restored.computer).toEqual(remote);
    expect(restored.computer).not.toBe(remote);
    expect(usesLocalComputer(restored)).toBe(false);
    expect(usesLocalComputer({})).toBe(true);
    expect(usesLocalComputer({ computer: { kind: "local" } })).toBe(true);
  });
});
