/** A saved choice never conveys a lease, approval, or device authority. */
export type AgentComputerPreference =
  | { kind: "local" }
  | { kind: "instabox"; machineId: string; connectionRevision: number }
  | { kind: "invalid" };

/** Omission is the legacy local format. Never repair a broken selection to local. */
export function normalizeAgentComputerPreference(
  value: unknown,
): AgentComputerPreference | undefined {
  if (value === undefined) return undefined;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const { kind, machineId, connectionRevision } = value as Record<string, unknown>;
    const size = Object.keys(value).length;
    if (kind === "local" && size === 1) return { kind };
    if (
      kind === "instabox" && size === 3 &&
      typeof machineId === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(machineId) &&
      typeof connectionRevision === "number" &&
      Number.isSafeInteger(connectionRevision) && connectionRevision > 0
    ) return { kind, machineId, connectionRevision };
  }
  return { kind: "invalid" };
}

export function usesLocalComputer(record: {
  computer?: AgentComputerPreference;
  computerPreferenceError?: "invalid";
}): boolean {
  return record.computerPreferenceError === undefined &&
    (record.computer === undefined ||
      normalizeAgentComputerPreference(record.computer)?.kind === "local");
}
