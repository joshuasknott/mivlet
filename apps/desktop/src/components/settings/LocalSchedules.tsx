import { useId, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SettingsRuntime } from "./settings-runtime";
import { EventAutomations } from "./EventAutomations";
import { resolveProviderModelOption } from "../../lib/provider-models";
import { permissionModeFor } from "../../lib/agent-run";
import { supportsSharedComputerTools } from "@mivlet/connectors/native-api/computer-vision";
import {
  createLocalSchedule, listLocalSchedules, listLocalScheduleOccurrences,
  setLocalScheduleStatus, updateLocalSchedule, previewLocalSchedule,
  type LocalSchedule, type LocalScheduleTrigger,
} from "../../runtime/domains/local-schedules";

const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const errorText = (error: unknown) => error instanceof Error ? error.message : "The schedule could not be saved.";

export function LocalSchedules({ runtime, onOpenResult, initialAgentId, project }: { runtime: SettingsRuntime; project?: { id: string; name: string; participantIds: string[] }; initialAgentId?: string; onOpenResult?: (agentId: string, threadId: string) => Promise<void> }) {
  const workspaceId = runtime.accountWorkspaceStatus.activeWorkspace.localWorkspaceId;
  return <SchedulesWorkspace key={workspaceId} workspaceId={workspaceId} runtime={runtime} project={project} initialAgentId={initialAgentId} onOpenResult={onOpenResult} />;
}

function SchedulesWorkspace({ workspaceId, runtime, onOpenResult, initialAgentId, project }: { workspaceId: string; runtime: SettingsRuntime; project?: { id: string; name: string; participantIds: string[] }; initialAgentId?: string; onOpenResult?: (agentId: string, threadId: string) => Promise<void> }) {
  const queryClient = useQueryClient();
  const queryKey = ["local-schedules", workspaceId];
  const schedules = useQuery({ queryKey, queryFn: () => listLocalSchedules(workspaceId), retry: false, refetchInterval: 30_000 });
  const [filterAgentId, setFilterAgentId] = useState(initialAgentId ?? "");
  const [editing, setEditing] = useState<LocalSchedule | null>(null);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const refresh = async () => { await queryClient.invalidateQueries({ queryKey }); };
  const filterAgents = project ? runtime.agents.filter((agent) => project.participantIds.includes(agent.id)) : runtime.agents;
  const effectiveFilterAgentId = filterAgents.some((agent) => agent.id === filterAgentId) ? filterAgentId : "";
  const showAgentFilter = filterAgents.length > 1;
  const visibleSchedules = schedules.data?.filter((schedule) => schedule.trigger.kind !== "event" && schedule.status !== "cancelled" && (!project || schedule.projectId === project.id) && (!effectiveFilterAgentId || schedule.agentId === effectiveFilterAgentId)) ?? [];
  const act = async (operation: () => Promise<unknown>, success: string) => {
    setPending(true);
    setStatus("");
    try { await operation(); await refresh(); setStatus(success); }
    catch (error) { setStatus(errorText(error)); }
    finally { setPending(false); }
  };
  return <div className="settings-page__body schedule-list">
    <div className="schedule-list__intro">
      <p className="schedule-list__description">Run a named agent on a schedule while Mivlet stays open.</p>
      {project ? <p className="schedule-list__scope">Tasks for <strong>{project.name}</strong> become shared project conversations.</p> : null}
      <details className="schedule-limits"><summary>Schedule limits</summary><p>Keep Mivlet and this PC awake. Saved permissions cap access; approvals appear in Activity. Missed recurring times merge into one run when you reopen Mivlet.</p></details>
    </div>
    <div className="schedules-toolbar">{showAgentFilter ? <label className="settings-field"><span>Agent</span><select aria-label="Filter schedules by agent" value={effectiveFilterAgentId} onChange={(event) => { setFilterAgentId(event.target.value); setCreating(false); setEditing(null); }}><option value="">All agents</option>{filterAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label> : null}
    <button type="button" className="button button-primary" disabled={pending || schedules.isPending || !!schedules.error} onClick={() => { setEditing(null); setCreating(true); }}>New schedule</button></div>
    {schedules.isPending ? <p role="status">Loading schedules…</p> : null}
    {schedules.error ? <p role="alert">{errorText(schedules.error)}</p> : null}
    {creating || editing ? <ScheduleEditor key={editing?.id ?? "new"} runtime={project ? { ...runtime, agents: runtime.agents.filter(agent => project.participantIds.includes(agent.id)) } : runtime} initialAgentId={effectiveFilterAgentId} schedule={editing} pending={pending}
      onCancel={() => { setEditing(null); setCreating(false); }}
      onSave={(input) => void act(async () => {
        if (editing) await updateLocalSchedule({ ...input, projectId: editing.projectId, workspaceId, id: editing.id, expectedRevision: editing.revision });
        else await createLocalSchedule({ ...input, projectId: project?.id, workspaceId, id: crypto.randomUUID(), status: "enabled" });
        setEditing(null); setCreating(false);
      }, editing ? "Schedule updated." : "Schedule created.")} /> : null}
    {visibleSchedules.map((schedule) => <article className="schedule-row" key={schedule.id}>
      <div className="schedule-row__heading"><strong>{runtime.agents.find((agent) => agent.id === schedule.agentId)?.name ?? "Unavailable agent"}</strong><span className={`schedule-row__status schedule-row__status--${schedule.status}`}>{schedule.status === "paused" ? "Paused" : "Enabled"}</span></div>
      <p className="local-schedules__prompt">{schedule.prompt}</p>
      <p className="schedule-row__next"><span>{describeTrigger(schedule.trigger)}</span><span>{schedule.status === "paused" ? "Paused" : schedule.nextRunAt ? `Next: ${new Date(schedule.nextRunAt).toLocaleString()}` : "No future run"}</span><span>{schedule.timezone}</span></p>
      <details className="schedule-row__details"><summary>Details</summary><small>{schedule.providerId} · {schedule.model} · Reasoning: {schedule.reasoningEffort ?? "provider default"}</small><small>{schedule.executionKind === "agent" ? "Agent workflow" : "Research only"}</small></details>
      <div className="profile-action-row">
        <button type="button" className="button button-secondary" disabled={pending} onClick={() => { setCreating(false); setEditing(schedule); }}>Edit</button>
        <button type="button" className="button button-secondary" disabled={pending} onClick={() => void act(() => setLocalScheduleStatus({ workspaceId, id: schedule.id, expectedRevision: schedule.revision, status: schedule.status === "paused" ? "enabled" : "paused" }), schedule.status === "paused" ? "Schedule resumed." : "Schedule paused.")}>{schedule.status === "paused" ? "Resume" : "Pause"}</button>
        <button type="button" className="button button-secondary" disabled={pending} aria-label="Cancel schedule" onClick={() => void act(() => setLocalScheduleStatus({ workspaceId, id: schedule.id, expectedRevision: schedule.revision, status: "cancelled" }), "Schedule cancelled.")}>Cancel</button>
      </div>
      <ScheduleResults workspaceId={workspaceId} scheduleId={schedule.id} onOpenResult={onOpenResult ? (threadId) => onOpenResult(schedule.agentId, threadId) : undefined} />
    </article>)}
    {schedules.data && !visibleSchedules.length ? <div className="schedule-list__empty"><strong>Make room for a routine</strong><p>Try a morning planning prompt or a weekly project review. Choose New schedule to set the time and instructions.</p></div> : null}
    {status ? <p role="status">{status}</p> : null}
    {!project ? <EventAutomations runtime={runtime} workspaceId={workspaceId} schedules={schedules.data ?? []} initialAgentId={effectiveFilterAgentId} onOpenResult={onOpenResult} /> : null}
  </div>;
}

function ScheduleResults({ workspaceId, scheduleId, onOpenResult }: { workspaceId: string; scheduleId: string; onOpenResult?: (threadId: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const results = useQuery({ queryKey: ["local-schedule-results", workspaceId, scheduleId], queryFn: () => listLocalScheduleOccurrences(workspaceId, scheduleId), enabled: open, retry: false, refetchInterval: open ? 15_000 : false });
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}><summary>Recent runs</summary>
    {results.isFetching && !results.data ? <p>Loading results…</p> : null}
    {results.error ? <p role="alert">{errorText(results.error)}</p> : null}
    {results.data?.length === 0 ? <p>No runs yet.</p> : null}
    {results.data?.map((run) => <div key={run.id}><p>{new Date(run.scheduledFor).toLocaleString()} · {run.state}{run.detail ? ` — ${run.detail}` : ""}</p>{run.threadId && onOpenResult ? <button type="button" className="button button-secondary" onClick={() => void onOpenResult(run.threadId!).catch((failure) => setError(errorText(failure)))}>Open conversation</button> : null}</div>)}
    {error ? <p role="alert">{error}</p> : null}
  </details>;
}

type EditorInput = Pick<LocalSchedule, "agentId" | "providerId" | "model" | "reasoningEffort" | "prompt" | "timezone" | "trigger" | "executionKind" | "permissionMode">;
function ScheduleEditor({ runtime, schedule, pending, onSave, onCancel, initialAgentId }: { runtime: SettingsRuntime; project?: { id: string; name: string; participantIds: string[] }; initialAgentId?: string; schedule: LocalSchedule | null; pending: boolean; onSave: (input: EditorInput) => void; onCancel: () => void }) {
  const [agentId, setAgentId] = useState(schedule?.agentId ?? initialAgentId ?? "");
  const [executionKind, setExecutionKind] = useState<"research" | "agent">(schedule ? schedule.executionKind ?? "research" : "agent");
  const [prompt, setPrompt] = useState(schedule?.prompt ?? "");
  const [kind, setKind] = useState<Exclude<LocalScheduleTrigger["kind"], "event">>(schedule?.trigger.kind !== "event" ? schedule?.trigger.kind ?? "daily" : "daily");
  const [time, setTime] = useState(schedule?.trigger.kind === "daily" || schedule?.trigger.kind === "weekly" ? schedule.trigger.localTime : "09:00");
  const [dateTime, setDateTime] = useState(schedule?.trigger.kind === "once" ? schedule.trigger.localDateTime : "");
  const [weekday, setWeekday] = useState(schedule?.trigger.kind === "weekly" ? schedule.trigger.weekday : "monday");
  const [timezone, setTimezone] = useState(schedule?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const timezoneListId = useId();
  const timezones = useMemo(() => [...new Set(["UTC", Intl.DateTimeFormat().resolvedOptions().timeZone, ...Intl.supportedValuesOf("timeZone")])], []);
  const [effort, setEffort] = useState<string | undefined>(schedule?.reasoningEffort);
  const agent = runtime.agents.find((item) => item.id === agentId);
  const route = schedule && agentId === schedule.agentId
    ? runtime.allModelOptions.find((model) => model.providerId === schedule.providerId && model.modelId === schedule.model && model.available)
    : agent ? resolveProviderModelOption(runtime.allModelOptions, agent.modelId) : undefined;
  const provider = runtime.backendProviders.find((item) => item.id === route?.providerId);
  const supported = route && route.capabilities?.streaming !== false && provider?.authState === "connected" && (executionKind === "agent" ? supportsSharedComputerTools(provider) && route.capabilities?.tools !== false : provider.backendType === "codex-app-server");
  const levels = route?.reasoning?.supportedEfforts ?? [];
  const reasoningEffort = effort ?? (schedule && agentId === schedule.agentId ? undefined : levels.includes(agent?.reasoningEffort ?? "") ? agent?.reasoningEffort : route?.reasoning?.defaultEffort);
  const effortValid = !reasoningEffort || levels.includes(reasoningEffort);
  const trigger = useMemo<LocalScheduleTrigger>(() => kind === "once" ? { kind, localDateTime: dateTime } : kind === "daily" ? { kind, localTime: time } : { kind, weekday, localTime: time }, [kind, dateTime, time, weekday]);
  const preview = useQuery({ queryKey: ["local-schedule-preview", timezone, trigger], queryFn: () => previewLocalSchedule({ timezone, trigger }), retry: false, refetchInterval: 30_000, enabled: Boolean(timezone && (kind === "once" ? dateTime : time)) });
  const [invalid, setInvalid] = useState("");
  return <form className="profile-section local-schedules__editor" onSubmit={(event) => {
    event.preventDefault();
    if (!route || !supported || !agent || !effortValid || !preview.data || preview.error) return;
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(); } catch { setInvalid("Enter a valid time zone, such as Europe/London."); return; }
    onSave({ agentId, providerId: route.providerId, model: route.modelId, reasoningEffort: reasoningEffort || undefined, prompt: prompt.trim(), timezone, trigger,
      executionKind, permissionMode: executionKind === "research" ? "read-only" : schedule && agentId === schedule.agentId && schedule.executionKind === "agent" ? schedule.permissionMode ?? "read-only" : permissionModeFor(agent.permissionLabel) });
  }}>
    <label>Agent<select className="input" required value={agentId} onChange={(event) => { setAgentId(event.target.value); setEffort(undefined); }}><option value="">Choose an agent</option>{runtime.agents.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Workflow<select className="input" value={executionKind} onChange={event => setExecutionKind(event.target.value as "research" | "agent")}><option value="agent">Agent workflow</option><option value="research">Research only</option></select></label>
    {agent ? <small>{supported ? `Uses ${provider.label} · ${route.modelId}` : executionKind === "research" ? "Research only needs an available Codex model." : "Choose a connected model that supports Mivlet tools."}</small> : null}
    {executionKind === "agent" && agent ? <small>Uses this agent's connections and enabled tools. {schedule?.executionKind === "agent" ? "Keeps the saved permission ceiling." : `Permission level: ${agent.permissionLabel}.`} Any required approval waits in Activity.</small> : null}
    {supported ? <><label>Reasoning effort<select className="input" value={reasoningEffort ?? ""} onChange={(event) => setEffort(event.target.value)}><option value="">Provider default</option>{levels.map(level => <option key={level} value={level}>{level.charAt(0).toUpperCase() + level.slice(1)}</option>)}{!effortValid ? <option value={reasoningEffort}>{reasoningEffort} — unavailable</option> : null}</select></label><small>Saved with this schedule. Later agent settings do not change it.</small></> : null}
    <label>Task<textarea className="input" required maxLength={32000} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="What should the agent do?" /></label>
    <label>Repeat<select className="input" value={kind} onChange={(event) => setKind(event.target.value as Exclude<LocalScheduleTrigger["kind"], "event">)}><option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
    {kind === "weekly" ? <label>Day<select className="input" value={weekday} onChange={(event) => setWeekday(event.target.value)}>{weekdays.map((day) => <option key={day} value={day}>{day}</option>)}</select></label> : null}
    {kind === "once" ? <label>Date and time<input className="input" type="datetime-local" required value={dateTime} onChange={(event) => setDateTime(event.target.value)} /></label> : <label>Time<input className="input" type="time" required value={time} onChange={(event) => setTime(event.target.value)} /></label>}
    <label>Time zone<input className="input" required list={timezoneListId} value={timezone} placeholder="Search by city, such as London" onChange={(event) => { setTimezone(event.target.value); setInvalid(""); }} /></label><datalist id={timezoneListId}>{timezones.map(zone => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}</datalist>
    {preview.error ? <p role="alert">{errorText(preview.error)}</p> : preview.data ? <p role="status">Next run: <time dateTime={preview.data}>{new Date(preview.data).toLocaleString([], { timeZone: timezone, dateStyle: "full", timeStyle: "short" })}</time> · {timezone}</p> : <p role="status">{preview.isFetching ? "Calculating next run…" : "Choose a date and time to preview the next run."}</p>}
    {invalid ? <p role="alert">{invalid}</p> : null}
    <div className="profile-action-row"><button type="submit" className="button button-primary" disabled={pending || !supported || !effortValid || !prompt.trim() || !preview.data || !!preview.error}>{pending ? "Saving…" : "Save schedule"}</button><button type="button" className="button button-secondary" disabled={pending} onClick={onCancel}>Close</button></div>
  </form>;
}

function describeTrigger(trigger: LocalScheduleTrigger) {
  if (trigger.kind === "event") return "On authenticated event";
  return trigger.kind === "once" ? trigger.localDateTime.replace("T", " ") : trigger.kind === "daily" ? `Daily at ${trigger.localTime}` : `${trigger.weekday} at ${trigger.localTime}`;
}
