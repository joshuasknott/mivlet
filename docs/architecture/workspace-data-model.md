# Workspace data model

The durable local ownership root is a workspace inside the validated account's
native store. Signed-in users open that local workspace directly; provider setup
gates execution. Future synchronization must not replace local authority implicitly.

## Current relationships

- A project is optional context inside one workspace. Conversation does not
  require a project.
- A thread belongs to one workspace and may point to one project.
- Messages and their immutable revisions belong to a thread.
- Editable outputs have a stable identity linked to their source conversation
  and immutable, owner-qualified revisions. Restoring an earlier revision
  appends a new revision; it never rewrites history or replays tool effects.
- A message may point to an immutable parent message. `thread.selected_head_id`
  records the visible branch head; branch switches are durable presentation
  state and never re-execute completed work.
- Work results and project facts retain optional exact source metadata
  (`branchId`, `messageId`, `sourceRevisionId`) so saved outcomes and decisions
  can reopen the owning branch without guessing. Newly created facts capture
  the selected thread head at write time. Older encrypted records are resolved
  from their saved run/message metadata; records without those exact anchors
  remain unresolved for review rather than falling back to the current thread
  head. Project facts may be user-pinned for discoverability; pinning changes
  presentation only and never expands model context or authority.
- A named agent profile is independent of its private conversation IDs. A
  conversation record adds selected participants and a facilitator to a thread.
  A project team assigns its lead to an existing agent and owns multiple related
  conversations. Work and facts persist separately from chat history.
- View layout stores conversation and artifact references under the current
  workspace member. Closing, splitting or restoring a view does not dispatch or
  cancel work. App-lifetime execution retains its own exact conversation scope.
- A `run` row is an internal execution attempt for one provider turn. It exists
  for interruption, cancellation, approval binding, and safe retry; it is not a
  top-level product object or navigation destination.
- Tool calls and approvals bind to the exact execution attempt that proposed
  them.
- Knowledge and memory belong to one workspace and may use optional project or
  thread context where their repository supports it.
- Provider and plugin-style Connection metadata belongs to a workspace, while
  the associated credential stays behind its own secure boundary.
- Native computer permission binds an exact workspace, agent, request, selected
  window and generation. It is transient and never restored from disk. The
  agent's scoped workspace files and retired Docker metadata retain their stable
  identities outside general workspace database records.

## Isolation rules

Project creation can import source folders through the native folder picker.
Selection imports a bounded snapshot of supported text documents into the
member's encrypted knowledge library; the project stores the selected source
IDs. These imports stay unpinned outside the project. They do not retain a live
folder mount. Removing a folder from the draft excludes its sources from the
project without deleting existing library knowledge. The picker and final write
remain bound to the same account, and a full library rejects the import without
evicting other sources.

1. Every user-owned query starts with an explicit validated workspace.
2. A project scope is accepted only when that project belongs to the same
   workspace.
3. Missing or invalid scope never falls back to the active, default, or only
   workspace.
4. Writes check existing record ownership before mutation, preventing an ID
   from being claimed through another workspace.
5. Credentials, vault keys, approval permits, browser profiles, container
   identifiers, and host paths never become portable workspace records.
6. Optional remote writes remain pending until a remote boundary rechecks
   current identity, workspace authority, and device eligibility.

The `default` workspace ID is local compatibility state, not an authentication
or remote-tenancy rule.

Group context includes only its shared transcript, explicit references and
bounded project records; it excludes private general-memory retrieval. Adding
participants or placing a private conversation into a project requires explicit
history sharing. Confirmed corrections invalidate related active work. Native
work generations and immutable author records fence provider callbacks. See the
[coordination decision](../adr/2026-09-12-teammates-conversations-projects.md).

## Chat workspace management

Tool-capable desktop chat routes expose `workspace-inspect`, `agent-create`,
`agent-update`, `agent-delete`, `project-create`, and `project-team-update`.
They use the existing approval interface and workspace views. Read Only exposes
inspection only. Hosted, scheduled, and externally scoped assignments cannot
administer the local workspace. Creating a project or agent does not start work.

Agent edits cover name, instructions, and model configuration copied from an
existing agent. New agents default to Ask Me and inherit only the selected
model, reasoning effort, and fast-mode preference. Credentials, grants, private
history, connections, and knowledge selections are never copied. Deletion keeps
saved history and authorship; active work, schedules, and sole project membership
must be resolved first. The executing agent cannot delete itself.
Reassign a designated project lead before deleting that agent.

Creating an agent in desktop setup or the agent editor opens its permanent main
Chat and queues one short provider-generated welcome, tailored to its name,
instructions and scoped context. This `agent-welcome` Work has a single text
turn, no tools and no fabricated user message. Native admission is idempotent
and skips Chats with existing history or Work. Returning to the Chat does not
send another welcome; interruption requires explicit continuation. An otherwise
empty workspace also opens its already-created first agent's Chat. Chat-based
agent creation still does not start work automatically.

Native mutations bind the exact work generation, run, tool call, approval, and
argument digest. Roster writes, team changes, and their receipts commit in one
encrypted-store transaction. `agentRevision` prevents delayed renderer snapshots
from overwriting a chat roster change. Team changes use their own expected
revision and require explicit history sharing when adding participants. Saved
receipts support retry without repeating an effect; only public profile and
project summaries return to the model.
Approvals are consumed before the write transaction to avoid nested store locks.
A failed operation has no committed effect and requires a fresh approval; an
already committed call returns its saved receipt without consuming another permit.

## Repository guidance

Use the native `DataScope` and the existing ownership helpers for scoped
repositories. Workspace-only repositories must reject project scope explicitly.
Queries must include their workspace predicate or prove ownership before using a
global opaque ID. Cross-workspace delete attempts should reveal no record
existence.

When adding a record, document its authority, optional context, AAD identity,
tombstone or cascade behavior, credential treatment, backup/export behavior,
and whether it is eligible for any future remote allowlist.
