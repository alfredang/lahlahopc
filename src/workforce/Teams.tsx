// The Teams page: the whole company, the teams of the org chart, and the ones you make. Each has a lead and
// a structure of its own, which a task can change for itself.
import { Avatar } from "./Avatar";
import { ArrowLeft, ChevronRight, MessageCircle, Pencil } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import type { WorkforceState } from "../../shared/bridge";
import { enabledAgent } from "../../shared/workforce/team";
import { EVERYONE, allCrews, firstPerson, type Crew } from "../../shared/workforce/teams";
import type { Member, Team, TeamRecord } from "../../shared/workforce/types";
import { chatWithTeam } from "./Assistant";
import { ConfirmButton } from "./ConfirmButton";
import { toggled } from "./ScheduleFields";
import { TeamPictureView } from "./TeamPicture";
import { Modal, STRUCTURES, Seg, StartTeam, attempt } from "./ui";

const KIND: Record<Crew["kind"], string> = { everyone: "The whole company", department: "From the org chart", branch: "From the org chart", own: "Your team" };

export function Teams({ state }: { state: WorkforceState }) {
  const { team } = state;
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<TeamRecord | null>(null);
  const edit = (op: Parameters<typeof window.workforce.edit>[0]) => void attempt(window.workforce.edit(op), setError);
  const record = (id: string) => team.teams?.find((r) => r.id === id);
  // The team whose page is open (spec section 82). Everyone's id is empty, so null is none.
  const [openId, setOpenId] = useState<string | null>(null);
  const crews = allCrews(team), open = crews.find((c) => c.id === openId);

  /** Chat, and Edit and Delete for an own team: on the card and on the team's page. */
  const buttons = (c: Crew) => (
    <>
      {c.lead && <button type="button" className="btn slim" aria-label={`Chat with ${c.name}`} title={`Chat with the ${c.name} team: ${c.lead.name} answers`} onClick={() => chatWithTeam(c.id)}><MessageCircle size={13} />Chat</button>}
      {c.kind === "own" && <button type="button" className="icon" aria-label={`Edit ${c.name}`} title="Edit" onClick={() => setEditing(record(c.id)!)}><Pencil size={15} /></button>}
      {c.kind === "own" && <ConfirmButton label="Delete" onConfirm={() => edit({ type: "teams.delete", id: c.id })} />}
    </>
  );
  const controls = (c: Crew) => (
    <div className="team-foot">
      <Seg label={`Structure of ${c.name}`} value={c.mode} options={STRUCTURES} onPick={(mode) => edit({ type: "teams.set", id: c.id, patch: { mode } })} />
      <LeadPick team={team} label={`Lead of ${c.name}`} members={c.members} lead={c.lead} chosen={c.id === EVERYONE ? team.coordinatorId : record(c.id)?.leadId}
        onPick={(leadId) => edit({ type: "teams.set", id: c.id, patch: { leadId } })} />
    </div>
  );
  // A click anywhere on the card that is not on a control opens the team.
  const press = (e: MouseEvent, id: string) => { if (!(e.target as Element).closest("button, select, input, label, a, [role=radiogroup]")) setOpenId(id); };
  const back = () => setOpenId(null);
  useEffect(() => {
    if (!open || editing) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open], [role=dialog]")) back(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open?.id, editing]);

  if (open) {
    return (
      <div className="wf team-page" data-team-page={open.name}>
        <div className="wf-bar"><button type="button" className="btn slim" onClick={back}><ArrowLeft size={13} />Teams</button></div>
        {error && <p className="run-error" role="alert">{error}</p>}
        <div className="group-head">
          <h2>{open.name}</h2><span className="tag">{KIND[open.kind]}</span><span className="meta" data-team-size>{open.members.length} member{open.members.length === 1 ? "" : "s"}</span>
          <span className="spacer" />
          {buttons(open)}
        </div>
        {controls(open)}
        <TeamPictureView key={open.id} state={state} crew={open} onOpen={setOpenId} />
        {editing && <TeamEditor key={editing.id} team={team} record={editing} onClose={() => setEditing(null)} />}
      </div>
    );
  }

  return (
    <div className="wf">
      <div className="wf-bar">
        <p>A team works on a task together, in its own structure. Teams from the org chart follow it: they are its departments, or a manager with everyone below.</p>
        {team.members.length === 0 ? <StartTeam onError={setError} />
          : <button className="btn primary" onClick={() => setEditing({ id: crypto.randomUUID(), name: "", memberIds: [], mode: "hub" })}>Create team</button>}
      </div>
      {error && <p className="run-error" role="alert">{error}</p>}
      {team.members.length > 0 && (
        <div className="team-grid">
          {crews.map((c) => (
            <section key={c.id} className="card team-card" data-team={c.name} aria-label={c.name} onClick={(e) => press(e, c.id)}>
              <div className="group-head">
                <h2><button type="button" className="team-open" title={`See how ${c.name} works`} onClick={() => setOpenId(c.id)}>{c.name}<ChevronRight size={15} /></button></h2><span className="tag">{KIND[c.kind]}</span>
                <span className="spacer" />
                {buttons(c)}
              </div>
              <ul className="crew" aria-label={`Members of ${c.name}`}>
                {c.members.map((m) => <li key={m.id} className={m.enabled ? undefined : "off"} title={m.enabled ? m.role : `${m.role} (switched off)`}><Avatar team={team} member={m} size={18} />{m.name}</li>)}
              </ul>
              {controls(c)}
              {!c.lead && c.id !== EVERYONE && <small>No AI agent is on this team, so its tasks go on the board{firstPerson(team, c) ? ` for ${firstPerson(team, c)!.name}` : ""}.</small>}
            </section>
          ))}
        </div>
      )}
      {editing && <TeamEditor key={editing.id} team={team} record={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Only an agent that is on and in the team can lead. Without a choice it is the highest in the chart. */
function LeadPick({ team, label, members, lead, chosen, onPick }: { team: Team; label: string; members: Member[]; lead: Member | null; chosen?: string | null; onPick(id: string | null): void }) {
  const agents = members.filter(enabledAgent);
  const own = agents.some((m) => m.id === chosen) ? chosen! : "";
  if (!agents.length) return null;
  return (
    <label className="to">Lead
      <select className="field" aria-label={label} title="Gets the team's tasks. Without a choice it is the agent highest in the org chart." value={own} onChange={(e) => onPick(e.target.value || null)}>
        <option value="">{own || !lead ? "Highest in the chart" : `${lead.name} (highest)`}</option>
        {agents.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </label>
  );
}

function TeamEditor({ team, record, onClose }: { team: Team; record: TeamRecord; onClose(): void }) {
  const [draft, setDraft] = useState(record);
  const [error, setError] = useState("");
  const isNew = !team.teams?.some((r) => r.id === record.id);
  const set = (patch: Partial<TeamRecord>) => setDraft({ ...draft, ...patch });
  const members = team.members.filter((m) => draft.memberIds.includes(m.id));
  const save = async () => {
    if (await attempt(window.workforce.edit({ type: "teams.save", team: draft }), setError)) onClose();
  };
  return (
    <Modal title={isNew ? "New team" : `Edit ${record.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label>Name<input className="field" autoFocus maxLength={80} placeholder="e.g. Launch crew" value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <fieldset className="crew-pick">
          <legend>Members</legend>
          {team.members.map((m) => (
            <label key={m.id}><input type="checkbox" checked={draft.memberIds.includes(m.id)} onChange={(e) => set({ memberIds: toggled(draft.memberIds, m.id, e.target.checked) })} /><Avatar team={team} member={m} size={18} /><span className="clip">{m.name}{m.role && <small>{m.role}</small>}</span></label>
          ))}
        </fieldset>
        <Seg label="Structure" value={draft.mode} options={STRUCTURES} onPick={(mode) => set({ mode })} />
        <LeadPick team={team} label="Lead" members={members} lead={null} chosen={draft.leadId} onPick={(id) => set({ leadId: id ?? undefined })} />
        <footer>
          <span className="problem" role="status">{error}</span>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary">Save</button>
        </footer>
      </form>
    </Modal>
  );
}
