// Org chart: the tree by manager, built by dragging. There is no limit on the number of layers.
//  - drag a box onto another box: it reports to that box
//  - drag the + under a box to another box: draws the line, and that box reports to the first one
//  - drag a chip (AI agent, Human, a role, a connector) onto a box to add it there
//  - click the + under a box: the same choices as a list, for people who do not drag
import { Avatar } from "./Avatar";
import { Bot, Cable, ChevronDown, ChevronUp, Pencil, Plus, Trash2, User } from "lucide-react";
import { useRef, useState } from "react";
import { DEPARTMENT_BOX, chartOf, collapseAll, countText, expandAll, isOpen, onDepartment, openBox, toggleBox, type ChartBox } from "../../shared/workforce/chart";
import type { WorkforceState } from "../../shared/bridge";
import type { TeamOp } from "../../shared/workforce/ops";
import { managersAbove, newMember } from "../../shared/workforce/team";
import { ROLE_TEMPLATES } from "../../shared/workforce/templates";
import { newAgentModel, type Member } from "../../shared/workforce/types";
import { Terminate, modelLabel } from "./Members";
import { Modal, attempt, isCoordinator, useShell } from "./ui";

/** What is being dragged. `line` starts at a manager's +; `connector` is an MCP connector for an agent. */
type Drag = { type: "member" | "line" | "template" | "connector"; id: string } | { type: "new"; kind: Member["kind"] };
const TOP = "top";
const FOLDS_KEY = "workforce.chart.open";
/** From this many members with nothing under them, they stack in a column. */
const STACK_FROM = 4;

export function OrgChart({ state }: { state: WorkforceState }) {
  const { team } = state;
  const shell = useShell();
  const [error, setError] = useState("");
  const [over, setOver] = useState<string | null>(null);
  const [line, setLine] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [addUnder, setAddUnder] = useState<Member | null>(null);
  const [leaving, setLeaving] = useState<Member | null>(null);
  const drag = useRef<{ what: Drag; from: HTMLElement } | null>(null);
  const chart = chartOf(team.members);
  const [folds, setFoldText] = useState(() => localStorage.getItem(FOLDS_KEY) ?? "");
  const setFolds = (text: string) => { localStorage.setItem(FOLDS_KEY, text); setFoldText(text); };

  const edit = (op: TeamOp) => void attempt(window.workforce.edit(op), setError);
  const setManager = (id: string, managerId: string | null) => {
    const m = team.members.find((x) => x.id === id);
    if (m && id !== managerId && m.managerId !== managerId) edit({ type: "member.manager", id, managerId });
  };
  const create = (kind: Member["kind"], managerId: string | null) => shell.editMember(newMember(kind, { managerId, model: newAgentModel(state.device.defaultModel), runner: state.device.defaultRunner }), true);

  /** What is put under a box is not left hidden in a closed one. */
  const reveal = (id: string) => setFolds(openBox(folds, id, chart));
  /** `target` is the box dropped on, or null for the strip at the top. */
  const dropped = (what: Drag, target: Member | null) => {
    const managerId = target?.id ?? null;
    if (managerId) reveal(what.type === "line" ? what.id : managerId);
    // On the top strip a person goes to the top, and an agent reports to the CEO.
    if (what.type === "member") target ? setManager(what.id, managerId) : edit({ type: "member.top", id: what.id });
    else if (what.type === "new") create(what.kind, managerId);
    else if (what.type === "template") edit({ type: "member.template", template: what.id, managerId });
    else if (what.type === "line") {
      if (target) setManager(target.id, what.id);
      else setError("Drop the line on the box of the person or agent who should report here.");
    } else if (target?.kind !== "agent") setError("A connector gives tools to an AI agent. Drop it on an agent's box.");
    else if (!target.connectorIds.includes(what.id)) edit({ type: "member.save", member: { ...target, connectorIds: [...target.connectorIds, what.id] } });
  };
  /** A drop on a department box, or on a person inside one. */
  const droppedInBox = (what: Drag, box: ChartBox) => {
    if (box.memberId) dropped(what, team.members.find((m) => m.id === box.memberId) ?? null);
    else {
      const result = onDepartment(team.members, box.id, what);
      if (result.type === "save") { if (result.op) edit(result.op); }
      else if (result.type === "new") shell.editMember(newMember("human", { managerId: result.managerId, department: result.department, model: newAgentModel(state.device.defaultModel), runner: state.device.defaultRunner }), true);
      else dropped(what, team.members.find((m) => m.id === result.managerId) ?? null);
    }
    // A department box that took someone stays open.
    if (!box.memberId) reveal(box.id);
  };
  const end = () => { drag.current = null; setOver(null); setLine(null); };
  const source = (what: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent<HTMLElement>) => {
      e.stopPropagation();
      e.dataTransfer.setData("text/plain", "lahlah-opc");
      e.dataTransfer.effectAllowed = "move";
      // Nothing on the page may move here: an error that disappeared now would shift the chart under the pointer.
      drag.current = { what, from: e.currentTarget };
    },
    onDragEnd: end,
  });
  /** `box` is the box dropped on, or null for the strip at the top. */
  const target = (box: ChartBox | null) => ({
    onDragOver: (e: React.DragEvent) => { if (drag.current) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(box?.id ?? TOP); } },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const what = drag.current?.what;
      end();
      setError("");
      if (what) box ? droppedInBox(what, box) : dropped(what, null);
    },
  });
  /** The line being drawn follows the pointer, and keeps its start on the + while the chart scrolls. */
  const follow = (e: React.DragEvent) => {
    if (drag.current?.what.type !== "line") return;
    const r = drag.current.from.getBoundingClientRect();
    setLine({ x1: r.x + r.width / 2, y1: r.y + r.height / 2, x2: e.clientX, y2: e.clientY });
  };

  const fold = (box: ChartBox, open: boolean) => box.children.length > 0 && (
    <button type="button" className="node-fold" data-fold={box.department ?? team.members.find((x) => x.id === box.memberId)?.name} aria-expanded={open}
      onClick={() => setFolds(toggleBox(folds, box, chart))}>{open ? <ChevronUp size={11} /> : <ChevronDown size={11} />}{open ? "Hide" : `Show ${box.children.length}`}</button>
  );
  const below = (box: ChartBox, open: boolean) =>
    open && <ul className={box.department || (box.children.length >= STACK_FROM && box.children.every((c) => c.memberId && !c.children.length)) ? "column" : undefined}>{box.children.map((c) => node(c, false))}</ul>;
  const node = (box: ChartBox, top: boolean): React.ReactNode => {
    const open = isOpen(folds, box, top);
    const m = team.members.find((x) => x.id === box.memberId);
    if (!m) {
      return (
        <li key={box.id}>
          <div className="node-box" {...target(box)}>
            <button type="button" className={`node department${over === box.id ? " over" : ""}`} data-department={box.department} onClick={() => setFolds(toggleBox(folds, box, chart))}>
              <span className="node-name">{box.department}</span>
              <span className="node-kind">{countText(box)}</span>
            </button>
            {fold(box, open)}
          </div>
          {below(box, open)}
        </li>
      );
    }
    const tools = team.connectors.filter((c) => m.connectorIds.includes(c.id));
    return (
      <li key={box.id}>
        <div className="node-box" {...target(box)}>
          <button type="button" data-node={m.name} className={`node ${m.kind}${m.enabled ? "" : " off"}${over === box.id ? " over" : ""}`}
            {...source({ type: "member", id: m.id })} onClick={() => shell.editMember(m)}>
            <span className="node-name"><Avatar team={team} member={m} size={22} />{m.name}</span>
            <span className="node-role">{m.role || "No role"}</span>
            <span className="node-kind">{m.kind === "agent" ? modelLabel(m) : "Human"}{isCoordinator(team, m) ? " · Coordinator" : ""}{m.enabled ? "" : " · Off"}</span>
            {tools.length > 0 && <span className="node-tools" data-tools><Cable size={12} />{tools.map((c) => c.name).join(", ")}</span>}
          </button>
          <button type="button" className="node-add" data-add={m.name} aria-label={`Add someone under ${m.name}`} title="Click to add someone here, or drag to a box to connect it"
            {...source({ type: "line", id: m.id })} onClick={() => { setError(""); setAddUnder(m); }}><Plus size={13} /></button>
          {fold(box, open)}
          {m.kind === "agent" && (
            <span className="node-acts">
              <button type="button" className="icon" aria-label={`Edit ${m.name}`} title="Edit" onClick={() => shell.editMember(m)}><Pencil size={13} /></button>
              <button type="button" className="icon" aria-label={`Delete ${m.name}`} title="Delete" onClick={() => { setError(""); setLeaving(m); }}><Trash2 size={13} /></button>
            </span>
          )}
        </div>
        {below(box, open)}
      </li>
    );
  };

  if (!team.members.length) {
    return <div className="wf"><p className="empty">No members yet. Start a team on the Tasks page, or add members on the Human and Agent pages.</p></div>;
  }
  return (
    <div className="wf org" onDragOver={follow}>
      <p>Drag a box onto another to make it report there, as many layers deep as you like. Click + under a box to add someone below it, or drag the + to another box to connect them. Click a box to edit it.</p>
      <div className="palette" aria-label="Drag onto the chart">
        <span className="palette-title">Drag onto a box</span>
        <button type="button" className="pchip" data-chip="agent" {...source({ type: "new", kind: "agent" })} onClick={() => create("agent", null)}><Bot size={13} />AI agent</button>
        <button type="button" className="pchip" data-chip="human" {...source({ type: "new", kind: "human" })} onClick={() => create("human", null)}><User size={13} />Human</button>
        {ROLE_TEMPLATES.map((t) => (
          <span key={t.id} className="pchip" data-chip={t.id} title={t.summary} {...source({ type: "template", id: t.id })}><Bot size={13} />{t.title}</span>
        ))}
      </div>
      <div className="palette" aria-label="Connectors">
        <span className="palette-title">Connectors</span>
        {team.connectors.map((c) => (
          <span key={c.id} className="pchip" data-chip={c.name} title={`Drag onto an agent to let it use ${c.name}`} {...source({ type: "connector", id: c.id })}><Cable size={13} />{c.name}</span>
        ))}
        <button type="button" className="link" onClick={() => shell.go("connectors")}>{team.connectors.length ? "Manage connectors" : "Add a connector"}</button>
      </div>
      <div className="top-row">
        <div className={`top-drop${over === TOP ? " over" : ""}`} {...target(null)}>Drop here to put a person at the top of the chart. An agent dropped here reports to the CEO.</div>
        <button type="button" className="btn" data-expand-all onClick={() => setFolds(expandAll(chart))}>Expand All</button>
        <button type="button" className="btn" data-collapse-all onClick={() => setFolds(collapseAll())}>Collapse All</button>
      </div>
      {error && <p className="run-error" role="alert">{error}</p>}
      <div className="tree" aria-label="Org chart"><ul>{chart.map((b) => node(b, true))}</ul></div>
      {line && <svg className="draw-line" aria-hidden="true"><line {...line} /><circle cx={line.x2} cy={line.y2} r={4} /></svg>}
      {leaving && <Terminate agent={leaving} onEdit={edit} onClose={() => setLeaving(null)} />}
      {addUnder && (
        <AddUnder manager={addUnder} state={state} onClose={() => setAddUnder(null)}
          onNew={(kind) => { setAddUnder(null); reveal(addUnder.id); create(kind, addUnder.id); }}
          onTemplate={(template) => { setAddUnder(null); reveal(addUnder.id); edit({ type: "member.template", template, managerId: addUnder.id }); }}
          onMove={(id) => { setAddUnder(null); reveal(addUnder.id); setManager(id, addUnder.id); }} />
      )}
    </div>
  );
}

function AddUnder({ manager, state, onClose, onNew, onTemplate, onMove }: {
  manager: Member; state: WorkforceState; onClose(): void; onNew(kind: Member["kind"]): void; onTemplate(id: string): void; onMove(id: string): void;
}) {
  // Someone already above this member cannot also be below it.
  const above = managersAbove(state.team.members, manager.id);
  const movable = state.team.members.filter((m) => m.id !== manager.id && m.managerId !== manager.id && !above.has(m.id));
  return (
    <Modal title={`Add under ${manager.name}`} onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="buttons">
          <button type="button" className="btn" autoFocus onClick={() => onNew("agent")}><Bot size={14} />New AI agent</button>
          <button type="button" className="btn" onClick={() => onNew("human")}><User size={14} />New human</button>
        </div>
        <label>Ready-made role
          <select className="field" value="" onChange={(e) => e.target.value && onTemplate(e.target.value)}>
            <option value="">Choose a role…</option>
            {ROLE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        </label>
        {movable.length > 0 && (
          <label>Someone already on the team
            <select className="field" value="" onChange={(e) => e.target.value && onMove(e.target.value)}>
              <option value="">Choose who moves here…</option>
              {movable.map((m) => <option key={m.id} value={m.id}>{m.name}{m.role ? `, ${m.role}` : ""}</option>)}
            </select>
          </label>
        )}
      </form>
    </Modal>
  );
}
