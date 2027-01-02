// The Human and Agent pages: everyone of one kind, sorted into the groups the owner makes (Staff, Trainers…).
import { runsOn } from "../../shared/workforce/subscriptions";
import { Avatar } from "./Avatar";
import { Copy, MessageCircle, Pencil, Plus, Search, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import type { WorkforceState } from "../../shared/bridge";
import { providerInfo } from "../../shared/workforce/providers";
import { duplicateMember, groupOf, groupsOf, newGroup, newMember } from "../../shared/workforce/team";
import type { TeamOp } from "../../shared/workforce/ops";
import { findsMember } from "../../shared/workforce/teamPicture";
import { departmentOf } from "../../shared/workforce/teams";
import { ROLE_TEMPLATES } from "../../shared/workforce/templates";
import { modelName, newAgentModel, type Group, type Member } from "../../shared/workforce/types";
import { ConfirmButton } from "./ConfirmButton";
import { OnboardingPill, StatusPill } from "./Onboarding";
import { RetrainingPill } from "./Retraining";
import { chatWith } from "./Assistant";
import { LAYOUTS, Modal, Seg, StartTeam, Switch, attempt, isCoordinator, nameOf, useLayout, useShell } from "./ui";

/** What the agent runs on: its provider and model, or the subscription (spec section 15). */
export const modelLabel = (m: Member) => runsOn(m);

const WORDS = {
  human: { one: "human", all: "Humans", about: "The people on your team, such as staff and trainers. Agents know their name and role, not their contact.", example: "Group name, e.g. Staff or Trainers" },
  agent: { one: "agent", all: "Agents", about: "The AI agents on your team. Set one to Stopped to pause it without losing its setup.", example: "Group name, e.g. Marketing or Finance" },
} as const;

/** `group` is the id of the one group to show, or null for everyone of this kind. */
export function Members({ state, kind, group }: { state: WorkforceState; kind: Member["kind"]; group: string | null }) {
  const { team } = state;
  const words = WORDS[kind];
  const shell = useShell();
  const [error, setError] = useState("");
  // Cards first; one choice for the Human and the Agent page (spec section 44).
  const [layout, setLayout] = useLayout("members.layout");
  const cards = layout === "cards";
  // The group being named: a new one, or one being renamed.
  const [naming, setNaming] = useState<Group | null>(null);
  /** The agent the CEO is about to terminate. */
  const [leaving, setLeaving] = useState<Member | null>(null);
  const edit = (op: Parameters<typeof window.workforce.edit>[0]) => attempt(window.workforce.edit(op), setError);
  // A new agent's draft starts on this computer's default model.
  const add = (groupId?: string) => shell.editMember(newMember(kind, { model: newAgentModel(state.device.defaultModel), runner: state.device.defaultRunner, ...(groupId ? { groupId } : {}) }), true);
  const groups = groupsOf(team, kind);
  const only = groups.find((g) => g.id === group) ?? null;
  const members = team.members.filter((m) => m.kind === kind);
  // What is typed in the search field (spec section 83). Not kept.
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const found = members.filter((m) => findsMember(team, m, query) && (!only || groupOf(team, m)?.id === only.id));
  const loose = found.filter((m) => !groupOf(team, m));

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    if (naming && (await edit({ type: "group.save", group: naming }))) setNaming(null);
  };
  const nameForm = naming && (
    <form className="group-name" onSubmit={(e) => void saveName(e)}>
      <input className="field" autoFocus aria-label="Group name" placeholder={words.example} maxLength={80} value={naming.name}
        onChange={(e) => setNaming({ ...naming, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setNaming(null); }} />
      <button className="btn primary" disabled={!naming.name.trim()}>Save group</button>
      <button type="button" className="btn" onClick={() => setNaming(null)}>Cancel</button>
    </form>
  );

  const row = (m: Member) => (
    <li key={m.id} className={`row member${m.enabled ? "" : " off"}`} data-member={m.name}>
      <Avatar team={team} member={m} size={cards ? 56 : 32} />
      <button type="button" className="body" onClick={() => shell.editMember(m)}>
        <span className="title">{m.name}{isCoordinator(team, m) && <span className="tag">Coordinator</span>}{kind === "agent" && <><StatusPill member={m} /><OnboardingPill member={m} team={team} runs={state.runs} /><RetrainingPill member={m} team={team} runs={state.runs} flag /></>}</span>
        <span className="meta">
          {m.badge && <span data-badge={m.badge}>{m.badge}</span>}
          <span>{m.role || "No role"}</span>
          {departmentOf(team, m) && <span className="clip">{departmentOf(team, m)}</span>}
          {kind === "agent" && <span className="clip">{modelLabel(m)}</span>}
          <span className="clip">{m.managerId ? `Reports to ${nameOf(team, m.managerId)}` : "Top of the chart"}</span>
        </span>
      </button>
      {groups.length > 0 && (
        <select className="field pick" aria-label={`Group of ${m.name}`} title="Move to another group" value={groupOf(team, m)?.id ?? ""} onChange={(e) => void edit({ type: "member.group", id: m.id, groupId: e.target.value || null })}>
          <option value="">No group</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      )}
      {kind === "agent" && <button type="button" className="btn slim chat" aria-label={`Chat with ${m.name}`} title={m.enabled ? `Chat with ${m.name}` : `${m.name} is stopped`} disabled={!m.enabled} onClick={() => chatWith(m.id)}><MessageCircle size={13} />Chat</button>}
      <Switch label={`${m.name} enabled`} title={kind === "agent" ? (m.enabled ? "Active. Switch off to stop it." : "Stopped. Switch on to make it active.") : undefined} checked={m.enabled} onChange={(enabled) => void edit({ type: "member.save", member: { ...m, enabled } })} />
      <button type="button" className="icon" aria-label={`Edit ${m.name}`} title="Edit" onClick={() => shell.editMember(m)}><Pencil size={15} /></button>
      <button type="button" className="icon" aria-label={`Duplicate ${m.name}`} title="Duplicate" onClick={() => void edit({ type: "member.save", member: duplicateMember(m) })}><Copy size={15} /></button>
      {kind === "agent"
        ? <button type="button" className="btn danger" onClick={() => setLeaving(m)}>Terminate</button>
        : <ConfirmButton label="Remove" onConfirm={() => void edit({ type: "member.delete", id: m.id })} />}
    </li>
  );
  const list = (title: string, shown: Member[], head?: ReactNode) => (
    <section className="group" key={title} data-group={title}>
      {head}
      {shown.length > 0 && <ul className={`rows members${cards ? " cards" : ""}`} aria-label={title}>{shown.map(row)}</ul>}
    </section>
  );

  return (
    <div className="wf">
      <div className="wf-bar">
        <p>{words.about}</p>
        {team.members.length === 0 && <StartTeam onError={setError} />}
        {kind === "agent" && !only && (
          <select className="field pick" aria-label="Add from a template" value="" title="Add an agent with its role, soul and instructions filled in"
            onChange={(e) => { if (e.target.value) void edit({ type: "member.template", template: e.target.value }); }}>
            <option value="">Add from a template…</option>
            {ROLE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        )}
        {members.length > 0 && (
          <label className="search">
            <Search size={15} />
            <input aria-label={`Search ${words.one}s`} placeholder={`Search ${words.one}s`} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }} />
            {query && <button type="button" className="icon" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}
          </label>
        )}
        {members.length > 0 && <Seg label="Show as" value={layout} options={LAYOUTS} onPick={setLayout} />}
        {!only && <button className="btn" onClick={() => setNaming(newGroup(kind))}>New group</button>}
        <button className="btn primary" onClick={() => add(only?.id)}>Add {words.one}</button>
      </div>
      {error && <p className="run-error" role="alert">{error}</p>}
      {naming && !groups.some((g) => g.id === naming.id) && nameForm}
      {(only ? [only] : groups).map((g) => {
        const inside = found.filter((m) => groupOf(team, m)?.id === g.id);
        if (searching && inside.length === 0) return null;
        return list(g.name, inside, naming?.id === g.id ? nameForm : (
          <div className="group-head">
            <h2>{g.name}</h2><span className="tag">{inside.length}</span>
            <span className="spacer" />
            {!only && <button type="button" className="icon" aria-label={`Add ${words.one} to ${g.name}`} title={`Add ${words.one}`} onClick={() => add(g.id)}><Plus size={15} /></button>}
            <button type="button" className="icon" aria-label={`Rename ${g.name}`} title="Rename" onClick={() => setNaming(g)}><Pencil size={15} /></button>
            <ConfirmButton label="Delete group" onConfirm={() => void edit({ type: "group.delete", id: g.id })} />
            {inside.length === 0 && <p className="group-empty">Empty. Add {kind === "agent" ? "an agent" : "a human"} here, or pick this group on someone's row.</p>}
          </div>
        ));
      })}
      {!only && loose.length > 0 && list(words.all, loose, groups.length > 0 && <div className="group-head"><h2>No group</h2><span className="tag">{loose.length}</span></div>)}
      {searching && found.length === 0 && <p className="empty" data-search-none>No {words.one} matches "{query.trim()}".</p>}
      {members.length === 0 && !naming && groups.length === 0 && <p className="empty">No {words.one}s yet.</p>}
      {leaving && <Terminate agent={leaving} onEdit={(op) => void edit(op)} onClose={() => setLeaving(null)} />}
    </div>
  );
}

/** Asks before an agent is terminated. The Agent page and the org chart ask the same way. */
export function Terminate({ agent, onEdit, onClose }: { agent: Member; onEdit(op: TeamOp): void; onClose(): void }) {
  const act = (op: TeamOp) => { onEdit(op); onClose(); };
  return (
    <Modal title={`Terminate ${agent.name}?`} onClose={onClose}>
      <p data-terminate>{agent.name}'s memory, scheduled jobs and onboarding go with it. This cannot be undone.</p>
      <p className="hint">To pause it and keep everything, stop it instead.</p>
      <footer className="buttons">
        <button type="button" className="btn danger" onClick={() => act({ type: "member.delete", id: agent.id })}>Terminate</button>
        {agent.enabled && <button type="button" className="btn" onClick={() => act({ type: "member.save", member: { ...agent, enabled: false } })}>Stop it instead</button>}
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </footer>
    </Modal>
  );
}
