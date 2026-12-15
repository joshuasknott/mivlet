# Verification

Choose checks by the final diff. Documentation-only edits need link/command validation and `git diff --check`; they do not require compiling every application. Implementation changes need the relevant package tests, types, build, and any affected security or quality gates. Run the broad gate for cross-package work and release readiness, or when explicitly requested.

Account onboarding regressions run with `pnpm --filter @mivlet/accounts test`
and `pnpm --filter @mivlet/accounts build`. They cover one-document form
navigation, authenticated OAuth continuation, retries and rejected handoffs.
`node --test apps/desktop/scripts/dev-session.node-test.mjs` exercises real
subprocess relaunches, normal closes and failures without provider credentials.
Focused native coverage is in `clerk_identity::tests`, `account_session::tests`
and `background_worker::windows::tests` (including busy-pipe and readiness
fences). These checks do not establish live third-party login or packaged-app
acceptance.

Keep each pull request focused on one behavior or cleanup, with its reason and
actual validation results. Use a separate branch and worktree per concurrent
change; agree ownership before editing shared protocol, runtime, or lockfiles.
Open draft pull requests early to expose overlap, and merge prerequisite changes
before dependent ones. Update affected documentation in the same pull request;
delete superseded instructions and obsolete tests with the behavior they describe.
Retain tests for observable behavior, authorization, persistence, and regressions.

Runtime calls live in `apps/desktop/src/runtime/domains/`; import their owning
domain directly. Provider setup and model discovery belong to
`hooks/shell-runtime/useProviderConnections.ts`. Keep account transitions,
snapshot persistence and execution ownership explicit when separating shell code.

Provider startup publishes each native API provider only after its own credential
check succeeds; pending secondary providers do not delay an already verified
connection. The account-scoped request owner coalesces overlapping checks and
model discovery, bounds renderer waits to 20 seconds, and rejects results after
account changes, disconnects or credential replacement. A renderer timeout does
not cancel native IPC or establish provider failure; the saved key remains
available for an explicit Check connection retry. Native network deadlines and
credential custody remain authoritative. Focused regression coverage is in
`hooks/shell-runtime/useProviderConnections.test.tsx`, including a simulated
80 ms primary check with a 5,000 ms secondary. That timing demonstrates gating
behavior under controlled responses, not measured live startup latency.

Subscription usage opens from the account menu and reuses that shell's provider
inventory. Provider discovery and cached usage reads run off the native window
thread; renderer reads time out after ten seconds with an explicit retry. A timeout
does not cancel native IPC. Tests cover stalled reads, late replies and equivalent
provider inventories without restarting a pending read. The composer performs no
usage polling. Absent and stale allowances refresh on opening, with independent
cached results, coalesced native probes and a five-minute completed-check
cooldown, including failures. The complete Usage destination is deferred from
Settings; its styles stay separate from the conversation reset control. Focused
usage tests cover additive cache writes, unknown versus measured
zero (including chart inspection), date/source queries, late replies, pricing,
overrides and scoped requests. Native tests cover exact-model/category/context
pricing, imported snapshot deduplication, encryption and receipt/UTC/DST dates.
File-picker import, authenticated limits and packaged UI still need their own
native acceptance; browser fixtures cannot establish those capabilities.
Verified account-owned Codex sessions reconcile missing legacy
connection metadata without invalidating existing measurements on each discovery.

`useAccountWorkspace` owns account requests and scope transitions;
`useWorkspaceSnapshot` owns hydration and identity-bound snapshot writes;
`useWorkspaceApprovals` owns the queue, audit and decision bridge.
`useMemoryControls` owns the scope-fenced memory operations while the shell
retains hydration state. `workspace-context.ts` prepares the current account's
bounded retrieval/context through the existing native boundaries.
`useConversationBranches` owns branch selection and submission guards;
`useConversationOutputRequests` owns source-bound draft/revision staging and
preserves a newer selection when an older submission completes.
`conversation-submission.ts` keeps composer admission, attachment staging and
request fences together. Connector operations in `useConnectorOperations`
discard account and sync results after workspace transitions. The conversation
feed delegates individual turns to `ConversationTurn`; artifact selection is a
single pass over successful receipts. Provider catalogue data, connection state
and connection forms live beside the catalogue in separate modules.
`shell/TeammateWorkspace.tsx` remains the public shell entry (account, theme,
and onboarding). `shell/ActiveWorkspace.tsx` owns live workspace composition
and `WorkspaceExecution` service wiring. Conversation chrome and overlay
dialogs live beside it; `workspace-presentation.ts` owns
indicator, preview, and new-action parity. Lazy route islands stay in
`workspace-lazy.tsx`. `shell/useWorkspaceNavigation.ts` owns view restoration
and navigation, while `WorkspaceExecution` retains execution ownership. Native-agent regressions are
split into context, persistence, recovery, cancellation and provider suites;
their shared `native-agent-test-harness.ts` supplies deterministic native transport.
The hook implementation lives in `hooks/native-agent/` behind the stable
`hooks/useNativeAgent.ts` facade (`useNativeAgent`, `NativeAgentState`,
`UseNativeAgentOptions`, `NativeAgentRunControl`).

Native connector authentication separates account metadata, deployment
configuration, OAuth flow, refresh and secret storage under `connector_auth/`.
Tool approval policy, bounded file operations and SSRF-protected fetches live
under `tools/`; their existing regression suites remain alongside those modules.

Sidebar preferences are account-owned snapshot data. Only projects and agents
can be pinned; recent activity determines the default order without showing
timestamps. Project member icons use current team membership. `sidebar-data`,
`sidebar-preferences`, and `AgentSidebar` tests cover these boundaries.

Fast mode is an explicit per-agent speed preference, independent of reasoning
effort. It requires an advertised tier from the connected model catalogue;
unsupported requests fail before inference. Codex receives the advertised tier
when enabled and an explicit default tier when disabled. Model picker, agent
editor, snapshot, adapter, and native request tests cover this path; these checks
do not establish live provider latency or paid usage.

Generated logs, screenshots, reports and build comparisons belong under the
ignored `output/` directory or the system temporary directory, not the repository
root. They can be regenerated. Do not put the only copy of source changes or
recovery bundles there. Dead-code checks include test entry points, so trace
production callers before retaining or deleting a module used only by tests.

CI runs on pull requests to `main`, or manually. New revisions cancel older runs
of the same pull request. There is no duplicate full run on pushes to `main`.
The required `check` job aggregates affected jobs and fails if any required job
fails, is cancelled, or unexpectedly skips. Documentation-only PRs skip compilation.

TypeScript changes run types, quality and package tests on Linux. Rust/Tauri,
embedded host, protocol/connectors, dependency, release and workflow changes also
run Windows host acceptance, Rust tests, Clippy and formatting with Cargo caching.
The Windows Bun dependency is optional on other operating systems; Windows host
builds still fail if it is absent. Linux daily loops use `pnpm test:pr`. Host
executable tests remain `pnpm test:host` on Windows. These tests never substitute a Linux host.

Full validation (`pnpm check`, Rust tests, Clippy and formatting) runs manually or
nightly at 03:17 UTC. Installer generation remains manual in the Windows
preview artifact workflow. Its artifacts are accessible to repository readers;
the channel label does not make an artifact private. Cargo and cargo-audit are cached.

For a bundle-only investigation, dispatch Full validation with `bundle_profile`
set to true. Its separately named `bundle-profile` job installs frozen dependencies
and observes the production Vite build without changing its graph, minifier, or
budget accounting. It uploads `output/bundle-profile/report.json` even when the
unchanged budget gate fails. The report records the checkout, lockfile hash,
Node/zlib versions, final asset sizes, imports, and module contributions before
minification. Module lengths are diagnostic, not additive gzip estimates. This
mode does not produce the required `check` result or replace full validation.
Locally, the matching command is `pnpm --filter @mivlet/desktop exec vite build
--config ../../scripts/perf/profile.vite.config.mjs --configLoader runner`.

An optional `baseline_commit` must be a full ancestor SHA with the same lockfile.
Both profiles run sequentially on the same runner and frozen install. The graph
comparison rejects module loss, budget-category moves and changed startup
closures; byte savings still have to pass the unchanged performance ceilings.
This remote path avoids overlapping local builds when desktop memory is limited.

With `native_preview` enabled, a successful renderer profile also builds an
unsigned debug executable from that exact commit. Its artifact includes the
commit, executable SHA-256, Cargo lockfile SHA-256 and toolchain versions. Verify
those against the intended checkout before running native acceptance locally.
The artifact is accessible to repository readers and is for acceptance only;
it is neither an installer nor a signed release. The debug-only
`--check-preview-network` probe additionally requires
`MIVLET_PREVIEW_NETWORK_ACCEPTANCE=1`; record its actual exit status and output.

The October 16 integration keeps `assistant-stream` with the deferred
assistant-ui graph and separates the generated-interface schema engine from
eager vendor code. The schema chunk still counts against the common budget.
Budget ceilings and asset accounting remain unchanged.

The October 28 scheduled full run failed only the common gzip budget after the
required Zod 4.6.6 security update. Compared with the October 23 passing full run,
`interface-schema` grew from approximately 67.5 to 87.9 kB raw; common gzip grew from
385,034 to 392,640 bytes. Entry and vendor raw sizes were unchanged. The
October 29 same-lockfile local profile reproduced 392,646 common gzip bytes.
Budget version 10's `securityDependencyBaseline` records both CI runs
and an explicit 8 KiB common gzip allowance for this dependency change. The
patched dependency, common accounting, raw/startup/feature/aggregate ceilings
and deferred-loading checks remain intact. This allowance leaves about 0.6 KiB
common gzip headroom; further growth still requires attribution and review.

The assistant-ui build transform converts the pinned package's generated
primitive getter barrels into native ESM namespace imports. This removes unused
controls while preserving the used implementations and live bindings; package
entry changes fail the build for review. Its bundle regression checks both retained
controls and omitted rendering/viewport/dictation modules. Session controls share
one deferred conversation chunk. Provider instruction loading and live tool
updates remain independent of saved-history and generated-response parsing.

Generated-response regressions exercise the shipped provider-prompt example
through extraction, the production AST guard, rendering, saved state and a
deliberate follow-up. `ui:check` regenerates actual component signatures while
applying Mivlet's supported language profile; generic upstream capabilities must
not leak into provider instructions. HTML and saved-state limits use native
UTF-8 byte bounds. Preview registration and guest loading have bounded recovery,
and stale native registrations are released. Artifact preview tests cover saved
output restoration and late editor results after the source changes. These
mocked-native checks do not establish live provider or native guest rendering;
capture and inspect the actual result at desktop and narrow widths when doing
browser/native acceptance, and record console failures alongside screenshots.

While editing a renderer, run desktop typecheck and focused tests; for a package,
run its build and tests. Run native checks for native changes. Use `pnpm check`
for release candidates and broad integration work, not every intermediate edit.
Require the aggregate CI check before merging and rerun affected checks after conflicts.

| Scope | Commands |
| --- | --- |
| Repository types and tests | `pnpm typecheck`, `pnpm test:pr` (Linux PR package tests; excludes `@mivlet/agent-host`), `pnpm test` (full workspace, including host; fixture tests skip unless Windows + bundled executable) |
| Linux PR loop (matches CI) | `pnpm check:pr` |
| Linux package tests without agent-host | `pnpm test:pr` (`test:ci` is an alias) |
| Code quality | `pnpm quality` (`lint` is security-subset ESLint via `lint:security` plus the explicit-any ratchet, not typed/React lint; `format:check` is an allowlisted ratchet, not repository-wide Prettier) |
| Linux PR job | `pnpm check:pr` (`typecheck` + `quality` + `test:pr`) |
| Mock Clerk deploy guard | `node scripts/ci/refuse-mock-clerk.mjs` (required CI `changes` step; refuses `MIVLET_CLERK_ALLOW_MOCK=1` + mock issuer on production/non-local configs) |
| Production build validation | `pnpm verify:build` (includes hosted-runner `tsc` emit) |
| Performance budgets | `pnpm perf:check`, `pnpm perf:test`, `pnpm perf:runtime` |
| Release manifest | `pnpm release:test` |
| Rust compile | `pnpm tauri:check` |
| Embedded Windows agent host | `pnpm test:host` (also `pnpm --filter @mivlet/agent-host typecheck` / `build`) |
| Hosted runner | `pnpm --filter @mivlet/hosted-runner test`, `pnpm --filter @mivlet/hosted-runner build`, `pnpm --filter @mivlet/hosted-runner worker:deploy:dry-run` |
| Full repository gate | `pnpm check` |

The PDF viewer is an optional island. Performance accounting includes its
`.mjs` worker and applies separate ceilings to ordinary workspace code and
PDF code, as well as the total. The Vite manifest must place both viewer and
renderer outside every static startup dependency; worker assets cannot appear
on that graph. The October allowance records the measured pre-PDF `main`
baseline and preserves the original baseline for comparison. Font and character
map assets are packaged locally and loaded as needed; they are not JS/CSS.

Production ESM is normalized with Uglify before Terser, then repeated string
constants are shared only when both raw UTF-8 and gzip measurements improve.
The final standard minifier pass is also retained only when both encodings
improve. Public property and wire names retain their exact values. Static cycle
participants, direct-eval chunks and source-map builds skip constant sharing.
The optimizer regressions execute native field, DOM property and prototype
fixtures, and an actual emitted ESM cycle. Deferred settings, marketplace,
usage and inspector views share the common-accounted `workspace-tools` request;
their eager owners remain outside it. Build changes require the production
renderer budget check and native inspection as well as source tests. Neither
the ceilings nor the asset accounting categories change for this optimization.

`pnpm test` still runs every workspace test, including `@mivlet/agent-host`. Host
fixture tests skip unless they are on Windows with the bundled executable present,
so the chain no longer aborts on Linux.
`pnpm test:pr` matches PR CI, which excludes that package entirely.
`pnpm check:pr` is the Linux TypeScript job (`typecheck`, `quality`, `test:pr`).
`pnpm check` / `verify:build` compile the Windows Bun host even on Linux.
Changing root `package.json` is a native path and schedules the 35-minute
Windows job.

For Rust changes, use the affected tests plus:

`cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check`

`cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets --all-features -- -D warnings`

`cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`

Changes to the pinned WebView2 wait also require
`cargo test --manifest-path vendor/webview2-com/Cargo.toml --lib --locked --target-dir apps/desktop/src-tauri/target`
on Windows. Test native creation-failure, blank-renderer deadline and fatal-renderer
recovery dialogs separately from successful workspace startup, including explicit
restart and close. Retain invalid or obstructed performance observations.

UI changes need browser/native inspection of affected flows and relevant viewport sizes. Packaging, native Windows control, authentication, deployment, and live smoke tests are separate evidence. Wrangler dry-runs establish packaging and bindings only. Report skipped checks and missing prerequisites without describing them as passes.

Native command lifecycle checks use the same prepared, verified Windows runtime
as ordinary execution. Run focused `command_jobs` tests and
`native_command_lifecycle_permits` in the desktop crate, and the executor's
`output::tests`. Opt-in actual-process checks are
`native_live_persistent_server_acceptance`, `native_live_persistent_process_acceptance`,
`native_live_build_and_test_acceptance`,
and `native_successful_persistent_job_never_imports` in
`packages/windows-executor/Cargo.toml`, plus
`native_persistent_repository_job_lifecycle_acceptance` in the desktop crate.
Use `-- --ignored --nocapture --test-threads=1` and serialize these with the other
native custody acceptances. They run disposable LPAC commands; they do not prove
signed-installer, live-provider or host-browser access. Never add a loopback
exemption or host-shell fallback to make a development-server check pass.
The process check verifies live redaction, Stop and pinned descendant termination
without networking; the server check separately requires loopback support.

Claude SDK initialization has a separate opt-in check:
`cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml native_claude_sdk_initialization_acceptance -- --ignored --nocapture`.
Set `MIVLET_CLAUDE_SDK_ACCEPTANCE_EXE` to an independently verified official
executable and `MIVLET_CLAUDE_SDK_ACCEPTANCE_SHA256` to its release SHA256.
The check clears inherited credentials, creates a disposable profile, requires
signed-out status, sends only SDK/MCP initialization, and closes the supervised
process. It sends no user prompt and verifies no paid model execution. Windows
CLI 2.1.289 passed on October 4 after its official release checksum and Anthropic
Authenticode signature were independently verified. This is startup evidence;
authenticated shared tool calls, images and packaged account acceptance remain
separate checks.

Use `pnpm tauri:dev` for interactive desktop work. Its launcher owns the Vite
server so account-driven native restarts cannot tear down the UI server. The
server stays available after the native process exits; stop the development
session with Ctrl+C when finished. A debug executable launched alone still
requires that development server. For reproducible process-tree memory and
native-window startup measurements, follow [native performance observation](native-performance.md).

`verify:build` builds the embedded host before the test gate runs its actual
Windows executable. That compile runs on Linux as part of `pnpm check`; it is
not a substitute for `pnpm test:host` on Windows. The fixture tests use the
same cleared environment and stdio framing as native custody, with
deterministic OpenAI-compatible,
DeepSeek and Anthropic SSE. They verify tool results, denial, ordering, Stop,
replay rejection, provider failures and absence of plaintext prompt/tool
canaries on disk. These tests do not establish live provider or signed-installer
acceptance. Native computer authority and screenshot hydration retain their
existing Rust tests.

Production builds prune unused Phosphor icon weights with `apps/desktop/scripts/icon-weights.ts`.
It reads the desktop and shared package sources, keeps the original SVG artwork,
and retains all variants for indirect uses or unknown props. Context, re-exports,
and dynamic icon imports disable pruning. Package-format changes keep the original
definitions; the bundle gate still checks the resulting size. The desktop suite
tests the analysis and retained artwork against the installed icon package.

The version-pinned Marked patch isolates its HTML API initialization so tokenizer-only
imports can omit the unused renderer. `apps/desktop/scripts/marked-bundle.test.ts`
checks the emitted tokenizer against the package's tokens and exercises the public
APIs. Review or remove the patch when updating Marked; it does not change Markdown rules.

The conversation upgrade is a separately measured deferred graph. `vite.config.ts`
keeps assistant-ui, OpenUI, MCP Apps, conversation rendering, output preview and
history chunks behind the lazy conversation boundary, and `cssCodeSplit` keeps its
ConversationPane and WorkspaceHistory styles out of the base stylesheet. The perf
summary reports that graph under `conversationUpgrade` and subtracts it from
`commonJsCss`; the existing common and initial-entry ceilings therefore remain
unchanged. The initial 2026-10-08 feature measurement was 672,598 raw / 202,723
gzip, with caps of 688,982 raw / 210,915 gzip. Final integration measured 687,888
raw / 208,345 gzip after deferring the CSV parser, grid and styles until a CSV
output opens, and loading browser branch helpers only when history is requested.
Base CSS measured 152,801 raw, common JS/CSS 1,177,945 raw /
340,780 gzip, and the startup entry 435,768 raw. The original common and feature
ceilings were retained; the feature raw limit has 1,094 bytes of headroom. The manifest check rejects any
feature chunk that becomes reachable through the entry's static imports. PDF assets
remain independently classified and capped.

The 2026-10-09 recovery integration adds repository commands/copy management,
provider usage and continuation, protected requests, event automations, PR review,
background ownership and inbound MCP access. The profile of `4876a5ec` records
1,307,435 raw / 380,994 gzip bytes of common JS/CSS, 692,307 raw / 209,624 gzip
for the deferred conversation graph, and 3,845,162 raw / 1,150,304 gzip overall.
The Settings chunk is 63,767 raw bytes. See the
[recorded profile run](https://github.com/joshuasknott/mivlet/actions/runs/37932681194).

The growth is attributable to those feature modules: command status in the deferred
library, separate lazy PR-review/copy-management/continuation chunks, usage controls,
and MCP/background controls in deferred Settings. Startup is 441,390 raw bytes,
below its unchanged 485,165-byte ceiling. No new framework or compression layer
was introduced to offset these additions.

Budget version 9 records that combined baseline and provides 10 KiB raw / 4 KiB
gzip common headroom, 4 KiB raw conversation headroom, 4 KiB Settings headroom,
and 16 KiB aggregate raw headroom. Initial-entry, CSS, PDF, conversation gzip and
aggregate gzip ceilings are unchanged; static-graph deferral checks still apply.
This is an explicit feature-integration allowance, not a waiver of functional
checks or evidence of packaged/authenticated acceptance. Further growth still
requires attribution and review rather than automatically resetting the baseline.

Inspect production assets as well as the development renderer. Native inspection
found that the style compactor ran before Vite expanded CSS imports, leaving
imported selectors inconsistent with their JSX. The shared style fix is integrated
here: compaction follows import expansion and precedes emission/content hashing.
Real Vite regressions cover nested imports, Windows source aliases, generated
class/custom-property agreement, lazy CSS isolation and content hashes. The
corrected production assets were then inspected in the actual native window.

Inspect the actual application entry point when verifying UI. Use the native app
for account-owned storage, conversation navigation, provider setup, approvals and
computer control; the browser entry is a runtime-limited rendering of that same
application. There is no separate design-preview shell to maintain.

Cover relevant desktop and narrow layouts, focus/keyboard behavior, loading and
error states. Avatar and voice state regressions remain in their focused component
tests; speaking must come from confirmed audio playback, and reduced motion must
retain static expressions. Conversation tests cover ordered durable segments,
call/result pairing, redaction, scrolling and safe Markdown. Native tests cover
bounded previews, public-summary persistence and external link schemes.

## Conversational UI acceptance

Use a separate harmless test conversation with an existing connected provider.
Do not bypass onboarding or insert synthetic successful provider results into
the native store. Browser/component fixtures and SDK protocol examples are
separate evidence from a signed-in native/provider run.

| Journey | Acceptance evidence |
| --- | --- |
| Generated response | Ask the provider for an OpenUI comparison, clarification form, table and plan. Change an answer, review it in the composer, restart, and verify the saved answer/source without another model call. Exercise incomplete/invalid output and Stop. |
| Branches | Edit an earlier user turn, regenerate an alternative, switch back, then restart. Original IDs/attribution and completed external-effect records must remain; switching must not invoke a provider or replay tools. |
| Outputs | Open beside chat, save a direct edit, request a targeted agent revision, compare/restore, reopen, and export. A stale revision response must conflict rather than overwrite a newer edit. |
| Context | Inspect the draft retrieval, exclude a source/memory/history, then compare the admitted native capture and actual request receipt. A sibling private conversation must never appear. |
| MCP Apps | The SDK 1.7.5 lifecycle peer covers initialize, host messages, approval-gated tool calls and teardown. The unmodified official quickstart was discovered and rendered through the signed-in Windows production host, including denial, approval, docking and close/reopen without tool replay. A separate controlled native probe verified parent DOM, storage and navigation isolation. Read-only IPC response probes timed out; the pinned Wry/Tauri source establishes remote ACL rejection, which is distinct from a live response observation. |
| Coordination | Follow owner and handoff context through approval, Stop and restart. Recovery must describe uncertain effects and require explicit continuation. |

Inspect wide and narrow native windows, a large table, open output, long response
and pending approval. Check keyboard actions, labels, focus, scrolling and reduced
motion. Save screenshots under `output/`; record any unavailable provider/app or
authentication prerequisite without presenting fixture evidence as live success.

The October 8 local acceptance run used the ordinary signed-in Windows app,
its encrypted account store, and an existing GPT-6-Luna provider connection in
a separate harmless Side Chat. It did not bypass onboarding or seed successful
responses. The provider generated the OpenUI comparison, required clarification,
table, chart, checklist and draft. Selecting Tea and entering “Afternoon reading”
staged a reviewable reply; restarting restored both values without a model call.
Editing and regenerating the original prompt preserved three alternatives, which
remained switchable after restart. A pinned Markdown output was edited directly,
revised by that provider, compared and restored as a new fourth revision. Native
Save As exported the fourth revision with matching file contents; Files reopened
that revision after restart with the immutable earlier revisions intact.

The same run inspected native context snapshots: excluding history produced zero
messages and a provider answer saying the earlier discussion was unavailable;
including history produced four canonical message texts and the provider correctly
recovered the earlier drinks and recommendation. The native context reader and
summary-cache regression tests also cover the production string-shaped message
envelope, legacy object envelopes, and selected-branch isolation. Screenshots and
the harmless export are under the ignored `output/conversation-upgrade/` directory.
These are native development/provider observations, not installer or hosted
deployment evidence. MCP sandbox acceptance and final gates are recorded
separately below rather than inferred from these results.

The same native run exercised interruption recovery for the harmless official
`get-time` example. Restart retained the interrupted attempt; continuation stayed
disabled until its effects were explicitly reviewed, and then created a fresh
attempt. No previous tool action was replayed. The narrow 753-pixel window kept
the approval details readable and Stop accessible. A notification positioning
defect that covered Stop in that layout was corrected and inspected again.

A further live run delegated one harmless sentence from Chief of Staff to
Acceptance Reviewer. The reviewer completed its own assignment and the parent
resumed; Activity grouped both owners and retained the exact shared assignment.
Stop at the parent's pending `get-time` approval removed that proposal and
cancelled the effort. Restart retained the reviewer result and cancelled effort
without a provider call or tool replay. This run caught two production issues:
children previously received the root prompt instead of their scoped assignment,
and stale branch-head snapshots accumulated false alternatives. Both fixes have
focused regressions. A deliberate `user-stop` notice now renders as Cancelled;
missing terminal results and unexpected restart notices remain Interrupted.

The provider also generated a 30-row, six-column OpenUI table. Its multiline
literal arrays exposed a validator defect; the bounded parser now accepts those
arrays and canonicalizes a sole unambiguous display component to `root`. Invalid
or incomplete interfaces retain readable source and actionable recovery text.
The saved response rendered after the fix without another provider call. Native
filtering found three Herbal tea rows and numeric Minutes sorting ordered them
19, 23, 25. Large tables use a bounded keyboard-focusable scrolling region and
sticky headers; they do not widen the conversation or hide the composer.

Office package regressions cover plain paragraph/cell edits, immutable revisions,
formula and unrelated-entry preservation, stale edits, owner/agent assignment and
selection references. These native tests do not establish a live provider-created
Office document journey. Keep that evidence distinct from the Markdown output
journey above.

The final October 9 automated integration run (`final-full-check-v36.log` under
the ignored evidence directory) passed `pnpm check`: quality/dead-code/cycle
checks, production builds, 1,426 desktop tests across 201 files, 500 connector tests, 342 knowledge
tests, 135 broker tests, 83 hosted-runner tests, 21 account tests, the Windows
embedded-host fixtures (56 passed, 3 platform/capability skips), CI/release tests,
bundle/runtime budgets, native checking and dependency audits. The separate
native pass recorded 906 passed and 16 explicitly ignored opt-in tests, plus
`cargo fmt --check` and all-target/all-feature Clippy with warnings denied.
Two pnpm advisories are source-verified local patches; Cargo reports two reviewed
notification-only quick-xml findings expiring October 31 and nine informational
maintenance/unsoundness warnings. Those findings remain part of the October 9
record. The October 12 notification dependency update removes quick-xml 0.37.5
and both vulnerability exceptions; the current audit gate rejects every
vulnerability and retains visible informational warning counts.

That final gate includes the shared production-CSS compaction fix and the
responsive pane-lifetime regression. GitHub TypeScript and Windows validation
also passed for implementation commit `7b084f65`. Native inspection of its
production renderer covered dark appearance, compact resource approval, app
docking/return/close, and resize across the compact breakpoint. The browser entry
was separately checked and truthfully required the desktop provider route.

The image-led refinement retains the catalogue's real data and established app
assets. Its final native visual comparison is tracked in `design-qa.md`. Neither
that comparison nor native MCP iframe acceptance is inferred from the automated
gate. Native docking retained the original official timestamp; app approvals
followed the exact owner into the visible drawer. A controlled sandbox probe
could not read the parent DOM or local storage and could not navigate to the
renderer through either host requests or direct frame navigation. Its two
read-only native IPC calls timed out, so they remain inconclusive. Pinned
Wry/Tauri source review independently established the remote ACL dispatch
boundary; see `docs/architecture/mcp-apps.md` for that evidence and supported
capabilities. The unmodified official resource was restored after the probe.

The existing Gmail connection did not advertise an MCP App resource. It is
therefore evidence for ordinary connector fallback, not third-party MCP App
interoperability. Windows is the supported interactive host; nested app frames,
external navigation, sampling and ungranted browser permissions fail closed.
Changing an MCP action requires denial and a fresh proposal because native
modification of that proposal is not supported. Office package regression
coverage and the live Markdown journey remain distinct. No signed installer,
hosted deployment or additional provider route acceptance is implied.
