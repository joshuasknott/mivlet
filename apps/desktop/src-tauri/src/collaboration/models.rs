use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum WorkStatus {
    Queued,
    Running,
    Waiting,
    Blocked,
    AwaitingApproval,
    AwaitingUser,
    Completed,
    Failed,
    Cancelled,
}

impl WorkStatus {
    pub fn active(&self) -> bool {
        matches!(
            self,
            Self::Queued | Self::Running | Self::Waiting | Self::AwaitingApproval
        )
    }
    pub fn executing(&self) -> bool {
        matches!(self, Self::Running | Self::AwaitingApproval)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Participant {
    pub agent_id: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatBinding {
    pub role: String,
    pub owner_kind: String,
    pub owner_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat: Option<ChatBinding>,
    /// Side Chats may be archived without losing history, drafts or attachments.
    #[serde(default)]
    pub archived: bool,
    pub id: String,
    pub workspace_id: String,
    pub kind: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub facilitator_id: Option<String>,
    pub participants: Vec<Participant>,
    pub revision: u32,
    pub generation: u32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub run_id: String,
    pub conversation_id: String,
    pub agent_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub work_id: Option<String>,
    #[serde(default)]
    pub generation: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Team {
    pub project_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lead_agent_id: Option<String>,
    pub participant_ids: Vec<String>,
    pub revision: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    pub run_id: String,
    pub conversation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_revision_id: Option<String>,
    pub text: String,
    pub evidence: String,
    pub created_at: String,
}

/// Durable reference for one file or input attached to a request. Transient
/// and image inputs existed only in memory and cannot be restored after a
/// restart; workspace and knowledge refs resolve again on each deliberate use.
/// Workspace refs carry the staged path and its content hash so native code can
/// verify the exact bytes before an attempt is dispatched.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkAttachment {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub availability: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relative_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hosted_task: Option<crate::hosted_tasks::models::Execution>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repository_binding: Option<crate::local_computer::coding::RepositoryWorkBinding>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub queue: Option<WorkQueue>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome_goal: Option<OutcomeGoal>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub live_steering: Vec<LiveWorkSteering>,
    /// Native custody is persisted with the canonical Work, never in a second queue.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub execution_owner: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_continuation: Option<ResetContinuation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub continuation: Option<super::provider_continuation::Continuation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_client: Option<crate::mcp_server::ExternalWorkContext>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schedule: Option<ScheduledWorkContext>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub captured_context: Option<CapturedWorkContext>,
    #[serde(default)]
    pub steering: Vec<WorkSteering>,
    /// Task-scoped agent traffic is separate from user steering and therefore
    /// can never be interpreted as new user authority.
    #[serde(default)]
    pub messages: Vec<TaskMessage>,
    #[serde(default)]
    pub delivered_message_count: u32,
    #[serde(default)]
    pub delivered_steering_count: u32,
    #[serde(default = "default_permission")]
    pub permission_mode: String,
    #[serde(default)]
    pub attachments: Vec<WorkAttachment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    pub id: String,
    pub workspace_id: String,
    pub conversation_id: String,
    /// Canonical user message that owns an edited or regenerated branch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_message_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    pub root_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub agent_id: String,
    pub agent_name: String,
    /// True when this assignment was addressed explicitly by stable workspace
    /// agent ID. Explicit recipients do not become conversation members; the
    /// originating conversation remains the only context boundary.
    #[serde(default)]
    pub workspace_recipient: bool,
    /// Shared-resource claims are durable and scoped to this effort. They are
    /// deliberately opaque strings; the resource owner decides the namespace.
    #[serde(default)]
    pub resource_claims: Vec<String>,
    /// Stable explicit recipients captured on the effort root. This makes
    /// retry admission compare the complete recipient set rather than infer
    /// it from mutable dependency rows.
    #[serde(default)]
    pub recipient_ids: Vec<String>,
    pub prompt: String,
    pub user_request: String,
    pub status: WorkStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub waiting_for: Vec<String>,
    #[serde(default)]
    pub prerequisites: Vec<String>,
    #[serde(default)]
    pub awaiting_user: bool,
    pub generation: u32,
    pub conversation_generation: u32,
    pub context_revision: u32,
    pub depth: u32,
    pub turn_count: u32,
    pub token_usage: u64,
    pub max_turns: u32,
    pub max_tokens: u64,
    pub run_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_run_id: Option<String>,
    pub model_option_id: String,
    /// Concrete route pinned at the first bind; the saved selection may be Automatic.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_model_option_id: Option<String>,
    pub outputs: Vec<Output>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScheduledWorkContext {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event: Option<crate::local_schedules::events::models::EventWorkOrigin>,
    pub occurrence_id: String,
    pub reasoning_effort: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ObjectReference {
    pub workspace_id: String,
    pub kind: String,
    pub id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CapturedWorkContext {
    pub mode: String,
    pub source: ObjectReference,
    pub source_revision: String,
    pub version: u32,
    pub captured_at: String,
    pub text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkSteering {
    pub id: String,
    pub text: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkQueue {
    pub held: bool,
    pub order: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OutcomeGoal {
    pub objective: String,
    pub success_criteria: String,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub report: Option<GoalReport>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OutcomeGoalInput {
    pub objective: String,
    pub success_criteria: String,
    pub max_turns: u32,
    pub max_tokens: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GoalReport {
    pub status: String,
    pub text: String,
    pub run_id: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LiveWorkSteering {
    pub id: String,
    pub text: String,
    pub run_id: String,
    pub delivery: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResetContinuation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connection_revision: Option<String>,
    pub opportunity_id: String,
    pub resets_at: String,
    pub provider_id: String,
    pub identity: String,
    pub generation: u32,
    pub run_id: String,
    pub state: String,
    pub reason: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TaskMessage {
    pub id: String,
    pub from_work_id: String,
    pub from_agent_id: String,
    pub to_work_id: String,
    pub text: String,
    pub question: bool,
    pub created_at: String,
}

fn default_permission() -> String {
    "read-only".into()
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Fact {
    pub id: String,
    pub project_id: String,
    pub kind: String,
    pub text: String,
    pub confidence: String,
    pub status: String,
    pub conversation_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_revision_id: Option<String>,
    #[serde(default)]
    pub pinned: bool,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supersedes_id: Option<String>,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub id: String,
    pub conversation_id: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LayoutNode {
    Pane {
        pane: usize,
    },
    Split {
        axis: String,
        ratio: f64,
        children: [Box<LayoutNode>; 2],
    },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub version: u32,
    pub panes: Vec<Vec<String>>,
    pub views: Vec<View>,
    pub active: Vec<Option<String>>,
    pub active_pane: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tree: Option<LayoutNode>,
    pub closed: Vec<View>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub conversations: Vec<Conversation>,
    pub authors: Vec<Author>,
    pub teams: Vec<Team>,
    pub work: Vec<Work>,
    pub facts: Vec<Fact>,
    pub layout: Option<Layout>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum AgentCommand {
    GoalReport {
        status: String,
        text: String,
    },
    Delegate {
        agent_id: String,
        prompt: String,
        title: String,
        dependencies: Vec<String>,
        focused: bool,
    },
    /// Send a bounded question or follow-up to a task-scoped assignment. The
    /// recipient sees the original frozen request and this message only.
    Message {
        assignment_id: String,
        message: String,
        question: bool,
    },
    /// Reserve a shared workspace resource for this effort. Claims never add
    /// provider or filesystem authority; they only prevent silent overwrite.
    ClaimResource {
        resource: String,
    },
    RecordFact {
        text: String,
        fact_kind: String,
        source: String,
        confidence: String,
        supersedes_id: Option<String>,
    },
    AwaitUser {
        reason: String,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "action",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Command {
    LiveSteerWork {
        id: String,
        expected_generation: u32,
        event_id: String,
        text: String,
    },
    EditQueuedWork {
        id: String,
        expected_generation: u32,
        prompt: String,
    },
    SetWorkHeld {
        id: String,
        expected_generation: u32,
        held: bool,
    },
    MoveQueuedWork {
        id: String,
        expected_generation: u32,
        before_id: Option<String>,
    },
    SetOutcomeGoal {
        id: String,
        expected_generation: u32,
        objective: String,
        success_criteria: String,
        max_turns: u32,
        max_tokens: u64,
    },
    SetGoalPaused {
        id: String,
        expected_generation: u32,
        paused: bool,
    },
    StartProviderContinuation {
        id: String,
        input: super::provider_continuation::Input,
        fingerprint: String,
        reconcile: bool,
    },
    SteerWork {
        id: String,
        expected_generation: u32,
        event_id: String,
        text: String,
    },
    ReplyWork {
        id: String,
        expected_generation: u32,
        event_id: String,
        text: String,
    },
    OpenMainChat {
        agent_id: String,
    },
    WelcomeAgent {
        agent_id: String,
    },
    CreateConversation {
        id: String,
        title: String,
        kind: String,
        participant_ids: Vec<String>,
        #[serde(default)]
        facilitator_id: Option<String>,
        project_id: Option<String>,
    },
    RenameConversation {
        id: String,
        expected_revision: u32,
        title: String,
    },
    SetConversationArchived {
        id: String,
        expected_revision: u32,
        archived: bool,
    },
    DeleteConversation {
        id: String,
        expected_revision: u32,
    },
    UpdateConversation {
        id: String,
        expected_revision: u32,
        title: String,
        participant_ids: Vec<String>,
        #[serde(default)]
        facilitator_id: Option<String>,
        share_history: bool,
    },
    PlaceConversation {
        id: String,
        expected_revision: u32,
        project_id: String,
        share_history: bool,
    },
    UpdateTeam {
        project_id: String,
        expected_revision: u32,
        lead_agent_id: Option<String>,
        participant_ids: Vec<String>,
        share_history: bool,
    },
    StartWork {
        #[serde(default)]
        outcome_goal: Option<OutcomeGoalInput>,
        id: String,
        conversation_id: String,
        agent_id: String,
        prompt: String,
        discussion: bool,
        #[serde(default)]
        parent_message_id: Option<String>,
        /// Stable workspace agent IDs explicitly addressed by this request.
        /// When present, each ID receives an isolated assignment in the same
        /// effort while conversation membership remains unchanged.
        #[serde(default)]
        recipient_ids: Option<Vec<String>>,
        #[serde(default)]
        attachments: Option<Vec<WorkAttachment>>,
    },
    BindWork {
        id: String,
        generation: u32,
        run_id: String,
        #[serde(default)]
        attachments: Option<Vec<WorkAttachment>>,
    },
    CheckWork {
        id: String,
        generation: u32,
        run_id: String,
    },
    FinishWork {
        id: String,
        generation: u32,
        run_id: String,
        status: WorkStatus,
        reason: Option<String>,
    },
    StopWork {
        id: String,
        /// When set, Stop is a compare-and-set against this generation.
        /// Dispose uses it so a remount fence or Continue cannot be cancelled
        /// by a late `stop-work` from the previous owner.
        #[serde(default)]
        expected_generation: Option<u32>,
    },
    StopProject {
        project_id: String,
    },
    ContinueWork {
        id: String,
        expected_generation: u32,
        reconcile: bool,
    },
    ArmProviderReset {
        id: String,
        expected_generation: u32,
        opportunity_id: String,
        reconcile: bool,
    },
    CancelProviderReset {
        id: String,
        expected_generation: u32,
    },
    DispatchProviderResets,
    WorkStatus {
        id: String,
        generation: u32,
        status: WorkStatus,
        reason: Option<String>,
    },
    #[serde(rename = "agent-command")]
    AgentAction {
        id: String,
        generation: u32,
        run_id: String,
        call_id: String,
        command: AgentCommand,
    },
    SaveFact {
        project_id: String,
        conversation_id: String,
        id: String,
        kind: String,
        text: String,
        source: String,
        supersedes_id: Option<String>,
    },
    ChangeFact {
        id: String,
        project_id: String,
        status: String,
    },
    PinFact {
        id: String,
        project_id: String,
        pinned: bool,
    },
    SaveLayout {
        layout: Layout,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub workspace_id: String,
    pub command: Command,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LoadRequest {
    pub workspace_id: String,
}
