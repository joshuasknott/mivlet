/** Account-private coordination. These records grant no tool authority. */
export type WorkStatus =
  | "queued"
  | "running"
  | "waiting"
  | "blocked"
  | "awaiting-approval"
  | "awaiting-user"
  | "completed"
  | "failed"
  | "cancelled";

export interface ConversationParticipant {
  agentId: string;
  /** Name retained when the profile is later removed or renamed. */
  name: string;
}

export type ObjectReference = { workspaceId: string; kind: "agent" | "project" | "conversation" | "work" | "decision" | "memory" | "file" | "message"; id: string };
export interface ChatBinding { role: "main" | "side"; ownerKind: "agent" | "project"; ownerId: string }
/** Explicit sharing never conveys authority. Snapshots retain selected bytes;
 * live references resolve again under the current account on each deliberate use. */
export type ContextShare =
  | { mode: "snapshot"; source: ObjectReference; sourceRevision: string; text: string; capturedAt: string }
  | { mode: "live-reference"; source: ObjectReference };

export interface ConversationRoom {
  /** Missing only for unclassified legacy conversations; never guess a main Chat. */
  chat?: ChatBinding;
  /** True for archived Side Chats. Main Chats are never archived. */
  archived?: boolean;
  id: string;
  workspaceId: string;
  kind: "direct" | "group";
  title: string;
  projectId?: string;
  facilitatorId?: string;
  participants: ConversationParticipant[];
  revision: number;
  generation: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationAuthor extends ConversationParticipant {
  runId: string;
  conversationId: string;
}

export interface ProjectTeam {
  projectId: string;
  /** Optional coordinator. Without one, the submitter chooses a current participant. */
  leadAgentId?: string;
  participantIds: string[];
  revision: number;
}

export interface WorkOutput {
  runId: string;
  conversationId: string;
  /** Exact saved assistant source used when reopening this result. */
  branchId?: string;
  messageId?: string;
  sourceRevisionId?: string;
  text: string;
  /** An agent report is evidence of the report, not a verified external outcome. */
  evidence: "agent-report";
  createdAt: string;
}

export interface CapturedWorkContext extends Extract<ContextShare, { mode: "snapshot" }> { version: 1 }
export interface WorkSteering { id: string; text: string; createdAt: string }
/** Scheduling metadata only. Holding or ordering a request never grants execution authority. */
export interface WorkQueue { held: boolean; order: number }
export interface OutcomeGoal {
  objective: string;
  successCriteria: string;
  status: "active" | "paused" | "completed" | "blocked" | "budget-exhausted";
  /** Completion is an attributed agent report, not independent verification. */
  report?: { status: "completed" | "continue" | "blocked"; text: string; runId: string; createdAt: string };
}
export interface OutcomeGoalInput { objective: string; successCriteria: string; maxTurns: number; maxTokens: number }
export interface LiveWorkSteering { id: string; text: string; runId: string; delivery: "pending" | "accepted" | "rejected" | "uncertain"; createdAt: string }
/** Agent-authored data, never user steering or additional permission. */
export interface TaskMessage {
  id: string;
  fromWorkId: string;
  fromAgentId: string;
  toWorkId: string;
  text: string;
  question: boolean;
  createdAt: string;
}
/** Durable reference for one file or input attached to a request. */
export interface WorkAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  /** New root requests require durable workspace/source refs. Legacy transient
   * inputs need originals; native child inputs may reference an exact durable
   * ancestor input which is verified and copied into the recipient workspace. */
  availability: "image-input" | "transient" | "knowledge-context" | "workspace-file";
  /** Workspace-file refs carry the staged path under the account root's Attachments/. */
  relativePath?: string;
  /** Knowledge refs carry the exact source identity resolved on each deliberate use. */
  sourceId?: string;
  /** Workspace-file refs carry the staged content hash; native code re-verifies the exact bytes before dispatch. */
  sha256?: string;
}
export interface CollaborationWorkItem {
  repositoryBinding?: import("./coding").RepositoryWorkBinding;
  queue?: WorkQueue;
  outcomeGoal?: OutcomeGoal;
  liveSteering?: LiveWorkSteering[];
  executionOwner?: "native-background" | "hosted";
  hostedTask?: import("./hosted-tasks").HostedWorkExecution;
  continuation?: import("./provider-continuation").ProviderContinuation;
  /** Frozen occurrence metadata; carries no claim token or execution authority. */
  schedule?: {
    occurrenceId: string;
    reasoningEffort?: string;
    event?: {
      deliveryId: string;
      source: import("./event-automations.js").AutomationEventSource;
      receivedAt: string;
      expiresAt: string;
      selectedFields: Record<string, string | number | boolean>;
    };
  };
  /** Frozen native context captured at admission. Absent legacy Work requires outcome review. */
  capturedContext?: CapturedWorkContext;
  resetContinuation?: import("./provider-usage").ProviderResetContinuation;
  steering?: WorkSteering[];
  messages?: TaskMessage[];
  deliveredMessageCount?: number;
  deliveredSteeringCount?: number;
  /** Durable attachment references recorded at submission and refreshed at dispatch. */
  attachments?: WorkAttachment[];
  /** Where the request came from. Absent legacy Work predates origins (chat). */
  origin?: "chat" | "schedule" | "external-client" | "agent-welcome";
  /** Native client grant identity; never an OAuth credential or approval. */
  externalClient?: { grantId: string; clientName: string };
  permissionMode: import("./approvals").PermissionMode;
  id: string;
  workspaceId: string;
  conversationId: string;
  /** Canonical user message that owns an edited or regenerated branch. */
  parentMessageId?: string;
  projectId?: string;
  rootId: string;
  parentId?: string;
  agentId: string;
  agentName: string;
  /** Task-scoped workspace participation never grants conversation membership. */
  workspaceRecipient?: boolean;
  /** Immutable explicit recipients used to compare retries of the submission. */
  recipientIds?: string[];
  /** Native durable reservations; these convey no resource access. */
  resourceClaims?: string[];
  prompt: string;
  /** Original user instruction retained separately from delegated contributions. */
  userRequest: string;
  status: WorkStatus;
  reason?: string;
  dependencies: string[];
  waitingFor: string[];
  prerequisites: string[];
  awaitingUser: boolean;
  generation: number;
  conversationGeneration: number;
  contextRevision: number;
  depth: number;
  turnCount: number;
  tokenUsage: number;
  maxTurns: number;
  maxTokens: number;
  runIds: string[];
  currentRunId?: string;
  /** Captured agent selection; an empty value means Automatic. */
  modelOptionId: string;
  /** Concrete provider/model pinned by native binding for this generation. */
  resolvedModelOptionId?: string;
  outputs: WorkOutput[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFact {
  id: string;
  projectId: string;
  kind: "fact" | "decision";
  text: string;
  confidence: "confirmed" | "inference" | "external-observation";
  status: "current" | "superseded" | "stale" | "forgotten";
  conversationId: string;
  runId?: string;
  /** Exact conversation source for deep navigation; absent on legacy records. */
  branchId?: string;
  messageId?: string;
  sourceRevisionId?: string;
  /** User-pinned decisions remain discoverable without changing context authority. */
  pinned?: boolean;
  source: string;
  supersedesId?: string;
  createdAt: string;
}

export type WorkspaceView =
  | {
      id: string;
      conversationId: string;
      kind: "conversation";
    }
  | {
      id: string;
      conversationId: string;
      kind: "artifact";
      agentId: string;
      output: string;
      title: string;
      /** Exact tool-message source for provenance and output editing. */
      messageId?: string;
      sourceRevisionId?: string;
    };

export type ConversationLayoutNode =
  | { kind: "pane"; pane: number }
  | {
      kind: "split";
      axis: "row" | "column";
      ratio: number;
      children: [ConversationLayoutNode, ConversationLayoutNode];
    };

export interface ConversationLayout {
  version: 2;
  panes: string[][];
  views: WorkspaceView[];
  active: (string | null)[];
  activePane: number;
  tree: ConversationLayoutNode;
  closed: WorkspaceView[];
}

export interface CollaborationSnapshot {
  conversations: ConversationRoom[];
  authors: ConversationAuthor[];
  teams: ProjectTeam[];
  work: CollaborationWorkItem[];
  facts: ProjectFact[];
  layout: ConversationLayout | null;
}

/** Exact native operation inputs. Agent operations additionally require a live bound attempt. */
export type CollaborationCommand =
  | { action: "live-steer-work"; id: string; expectedGeneration: number; eventId: string; text: string }
  | { action: "edit-queued-work"; id: string; expectedGeneration: number; prompt: string }
  | { action: "set-work-held"; id: string; expectedGeneration: number; held: boolean }
  | { action: "move-queued-work"; id: string; expectedGeneration: number; beforeId?: string }
  | { action: "set-outcome-goal"; id: string; expectedGeneration: number; objective: string; successCriteria: string; maxTurns: number; maxTokens: number }
  | { action: "set-goal-paused"; id: string; expectedGeneration: number; paused: boolean }
  | { action: "start-provider-continuation"; id: string; input: import("./provider-continuation").ProviderContinuationInput; fingerprint: string; reconcile: true }
  | { action: "steer-work"; id: string; expectedGeneration: number; eventId: string; text: string }
  | { action: "reply-work"; id: string; expectedGeneration: number; eventId: string; text: string }
  | { action: "open-main-chat"; agentId: string }
  | { action: "welcome-agent"; agentId: string }
  | {
      action: "create-conversation";
      id: string;
      title: string;
      kind: ConversationRoom["kind"];
      participantIds: string[];
      /** Omitted when a Project Team has no designated coordinator. */
      facilitatorId?: string;
      projectId?: string;
    }
  | {
      action: "rename-conversation";
      id: string;
      expectedRevision: number;
      title: string;
    }
  | {
      action: "set-conversation-archived";
      id: string;
      expectedRevision: number;
      archived: boolean;
    }
  | {
      action: "delete-conversation";
      id: string;
      expectedRevision: number;
    }
  | {
      action: "update-conversation";
      id: string;
      expectedRevision: number;
      title: string;
      participantIds: string[];
      /** Omitted when the Project Team has no designated coordinator. */
      facilitatorId?: string;
      shareHistory: boolean;
    }
  | {
      action: "place-conversation";
      id: string;
      expectedRevision: number;
      projectId: string;
      shareHistory: true;
    }
  | {
      action: "update-team";
      projectId: string;
      expectedRevision: number;
      leadAgentId?: string;
      participantIds: string[];
      shareHistory: boolean;
    }
  | {
      action: "start-work";
      outcomeGoal?: OutcomeGoalInput;
      id: string;
      conversationId: string;
      agentId: string;
      prompt: string;
      discussion: boolean;
      /** Optional canonical message that owns an edited or regenerated branch. */
      parentMessageId?: string;
      /** Explicit workspace recipients; IDs come from the composer, never model text. */
      recipientIds?: string[];
      /** Composer-level attachment references captured with the request. */
      attachments?: WorkAttachment[];
    }
  | { action: "bind-work"; id: string; generation: number; runId: string; attachments?: WorkAttachment[] }
  | { action: "check-work"; id: string; generation: number; runId: string }
  | {
      action: "finish-work";
      id: string;
      generation: number;
      runId: string;
      status: "completed" | "failed" | "cancelled" | "awaiting-user";
      reason?: string;
    }
  | { action: "stop-work"; id: string; expectedGeneration?: number }
  | { action: "stop-project"; projectId: string }
  | {
      action: "continue-work";
      id: string;
      expectedGeneration: number;
      reconcile: true;
    }
  | { action: "arm-provider-reset"; id: string; expectedGeneration: number; opportunityId: string; reconcile: true }
  | { action: "cancel-provider-reset"; id: string; expectedGeneration: number }
  | { action: "dispatch-provider-resets" }
  | {
      action: "work-status";
      id: string;
      generation: number;
      status: "awaiting-approval" | "running" | "failed";
      reason?: string;
    }
  | {
      action: "agent-command";
      id: string;
      generation: number;
      runId: string;
      callId: string;
      command: CollaborationAgentCommand;
    }
  | {
      action: "save-fact";
      projectId: string;
      conversationId: string;
      id: string;
      kind: ProjectFact["kind"];
      text: string;
      source: string;
      supersedesId?: string;
    }
  | {
      action: "change-fact";
      id: string;
      projectId: string;
      status: "stale" | "forgotten";
    }
  | {
      action: "pin-fact";
      id: string;
      projectId: string;
      pinned: boolean;
    }
  | { action: "save-layout"; layout: ConversationLayout };

export type CollaborationAgentCommand =
  | { kind: "goal-report"; status: "completed" | "continue" | "blocked"; text: string }
  | { kind: "message"; assignmentId: string; message: string; question: boolean }
  | { kind: "claim-resource"; resource: string }
  | {
      kind: "delegate";
      agentId: string;
      prompt: string;
      title: string;
      dependencies: string[];
      focused: boolean;
    }
  | {
      kind: "record-fact";
      text: string;
      factKind: ProjectFact["kind"];
      source: string;
      confidence: "inference" | "external-observation";
      supersedesId?: string;
    }
  | { kind: "await-user"; reason: string };
