import { withPromiseTimeout } from "../../lib/promise-timeout";
import type { ApprovalRequest, ApprovalResolutionRequest, ApprovalResolutionResponse, HostedTextProviderId } from "@mivlet/protocol";
import { getActiveRuntimeDataScope } from "../../runtime-scope";

export const hostedProviderLabels: Record<HostedTextProviderId, string> = {
  openai: "OpenAI", anthropic: "Anthropic", gemini: "Gemini", xai: "xAI", deepseek: "DeepSeek",
};

export function hostedDecision(request: ApprovalRequest, confirmationText: string): ApprovalResolutionRequest {
  return { request, decision: "once", decidedAt: new Date().toISOString(), ...(confirmationText ? { confirmationText } : {}) };
}

/** Both cloud admission and local import require this exact one-time record. */
export function matchesHostedApproval(request: ApprovalRequest, recorded: ApprovalResolutionResponse | null): boolean {
  return Boolean(recorded?.persisted && recorded.auditEntry.requestId === request.id && recorded.auditEntry.decision === "once"
    && (!recorded.grant || recorded.grant.requestId === request.id)
    && Object.entries(request).every(([key, value]) => JSON.stringify(recorded.effectiveRequest[key as keyof typeof recorded.effectiveRequest]) === JSON.stringify(value)));
}

const scopeKeys = new WeakMap<object, number>();
let nextScopeKey = 0;
/** Account/workspace tokens can change while public Work/agent IDs stay equal. */
export function hostedScopeKey() {
  const scope = getActiveRuntimeDataScope();
  if (!scope) return "unavailable";
  const existing = scopeKeys.get(scope);
  if (existing !== undefined) return existing;
  const key = ++nextScopeKey;
  scopeKeys.set(scope, key);
  return key;
}

/** A lost reply requires an authoritative reread, never an automatic mutation retry. */
export function boundedHostedRequest<T>(request: Promise<T>) {
  return withPromiseTimeout(request, 15_000, "The cloud service did not respond. Refresh status before trying another action.");
}
