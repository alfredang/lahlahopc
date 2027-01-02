// A team's structure, drawn with every member (spec section 82): the hub with its spokes, the line of a Kanban team,
// the circle of an A2A team, or the whole company by team. Where everything stands is worked out in teamPicture.ts.
import { Check, ChevronRight, Inbox, UserCheck } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { WorkforceState } from "../../shared/bridge";
import { botStatus } from "../../shared/workforce/live";
import { runsOn } from "../../shared/workforce/subscriptions";
import { LINE_CARD, RING_PAGE, ROW_GAP, cardCounts, columns, companyBoxes, drawnAs, edges, placed, ringCard, seen, teamPicture, teamSteps, type Box } from "../../shared/workforce/teamPicture";
import { firstPerson, type Crew } from "../../shared/workforce/teams";
import type { Member, Mode } from "../../shared/workforce/types";
import { Avatar, Figure } from "./Avatar";
import { STATUS_NAME } from "./Board";
import { STRUCTURES, useShell } from "./ui";

const BLURB: Record<Mode, string> = {
  hub: "One coordinator splits the work and hands it to its direct reports.",
  kanban: "Work goes on a board. Each agent picks up the cards assigned to it.",
  a2a: "Agents talk to each other directly and work it out between them.",
};
const titleOf = (mode: Mode) => STRUCTURES.find(([id]) => id === mode)![1];

function useStill() {
  const ask = () => window.matchMedia("(prefers-reduced-motion: reduce)");
  const [still, setStill] = useState(() => ask().matches);
  useEffect(() => { const q = ask(), on = () => setStill(q.matches); q.addEventListener("change", on); return () => q.removeEventListener("change", on); }, []);
  return still;
}

/** The model an agent runs on, in two lines: the model, and through what. A person says Human. */
function ModelTag({ member }: { member: Member }) {
  if (member.kind !== "agent") return <span className="tp-model person">Human</span>;
  const parts = runsOn(member).split(" · ");
  return <span className="tp-model"><b>{parts.at(-1)}</b>{parts.length > 1 && <small>{parts.slice(0, -1).join(" · ")}</small>}</span>;
}

interface Cell { key: string; round?: boolean; node: ReactNode }

export function TeamPictureView({ state, crew, onOpen }: { state: WorkforceState; crew: Crew; onOpen(id: string): void }) {
  const { team, runs } = state, shell = useShell(), still = useStill();
  const picture = teamPicture(team, crew), { shape, lead, active, stopped } = picture;
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [heights, setHeights] = useState<number[]>([]);

  useLayoutEffect(() => {
    const el = host.current!;
    const read = () => setWidth(Math.floor(el.clientWidth));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const row = (m: Member, leads: boolean) => (
    <li key={m.id}>
      <button type="button" className={`tp-row${m.enabled ? "" : " off"}`} data-team-row={m.name} title={`Open ${m.name}`} onClick={() => shell.editMember(m)}>
        <Avatar team={team} member={m} size={30} />
        <span><b>{m.name}{leads && <em>Lead</em>}</b><small>{[m.role, m.kind === "agent" ? runsOn(m) : ""].filter(Boolean).join(" · ")}</small></span>
      </button>
    </li>
  );
  const card = (m: Member, number?: number): Cell => {
    const leads = shape !== "company" && m.id === lead?.id, gets = shape === "people" && m === active[0];
    const busy = m.kind === "agent" && ["thinking", "waiting"].includes(botStatus(m.id, [], runs).state);
    const tag = busy ? (leads ? "Lead · Working" : "Working") : leads ? "Lead" : gets ? "Gets the cards" : "";
    return { key: m.id, node: (
      <button type="button" className={`tp-card${busy ? " busy" : leads || gets ? " lead" : ""}`} data-team-member={m.name} title={`Open ${m.name}`} onClick={() => shell.editMember(m)}>
        {number !== undefined && <span className="tp-number">{number}</span>}
        {tag && <span className="tp-tag">{tag}</span>}
        <span className={`bot tp-figure ${busy ? "thinking" : "resting"}`}><span className="figure"><Figure team={team} member={m} /></span></span>
        <b className="tp-name">{m.name}</b>
        <span className="tp-role">{m.role || (m.kind === "agent" ? "AI agent" : "No role")}</span>
        <ModelTag member={m} />
      </button>
    ) };
  };
  const cap = (key: string, title: string, icon: ReactNode): Cell => ({ key, round: true, node: <div className={`tp-cap ${key}`}><i>{icon}</i><span>{title}</span></div> });
  const box = (key: string, head: ReactNode, members: Member[], leadId?: string): Cell => ({ key, node: <section className="tp-box" data-team-box={key}>{head}<ul>{members.map((m) => row(m, m.id === leadId))}</ul></section> });

  let cells: Cell[];
  if (shape === "line") {
    cells = [cap("start", "New task", <Inbox size={22} />), ...active.map((m, i) => card(m, i + 1)), ...(team.reviewBeforeDone ? [cap("review", "Your review", <UserCheck size={22} />)] : []), cap("done", "Done", <Check size={24} />)];
  } else if (shape === "company") {
    const { crews, others } = companyBoxes(team);
    cells = [...active.slice(0, 1).map((m) => card(m)), ...crews.map((c) => box(c.name, (
      <button type="button" className="tp-box-head" onClick={() => onOpen(c.id)}><span><b>{c.name}</b><small>{c.lead ? titleOf(c.mode) : "On the board"}</small></span><ChevronRight size={15} /></button>
    ), c.members, c.lead?.id)), ...(others.length ? [box("No team", <div className="tp-box-head"><b>No team</b></div>, others)] : [])];
  } else cells = active.map((m) => card(m));

  const drawn = drawnAs(picture, width);
  const cols = columns(width, 240, ROW_GAP);
  const w = shape === "company" ? Math.min(340, (width - (cols - 1) * ROW_GAP) / cols) : drawn === "ring" || drawn === "circle" ? ringCard(width) : Math.min(width, LINE_CARD);

  // The cards' own heights, read after every drawing that could change them; the same numbers change nothing.
  useLayoutEffect(() => {
    const all = [...host.current!.querySelectorAll<HTMLElement>(":scope > .tp-cell")];
    const old = all.map((el) => el.style.height);
    all.forEach((el) => { el.style.height = "auto"; });
    const now = all.map((el) => Math.ceil(el.getBoundingClientRect().height));
    all.forEach((el, i) => { el.style.height = old[i]; });
    setHeights((was) => (was.length === now.length && was.every((h, i) => h === now[i]) ? was : now));
  });

  const ready = width > 0 && heights.length === cells.length;
  const { boxes, height } = ready ? placed(drawn, width, w, heights) : { boxes: [] as Box[], height: 0 };
  const lines = edges(drawn, boxes);
  // A round stop is smaller than its place: the line is seen up to its circle.
  const solid = boxes.map((b, i) => (cells[i].round ? { x: b.x + b.w / 2 - 33, y: b.y + b.h / 2 - 33, w: 66, h: 66 } : b));
  const leadName = (shape === "company" ? lead : lead ?? firstPerson(team, crew) ?? active[0])?.name ?? "The lead";
  const note = shape === "company" ? "Every team with its structure. Open a team to see how it works." : shape === "people" ? "No AI agent is on this team, so its tasks go on the board."
    : shape === "line" ? `The numbers follow the member list. ${leadName} decides who gets each card.` : BLURB[crew.mode];
  const turn = shape === "line" ? 1.8 : 3.2;

  return (
    <>
      <section className="tp" data-team-shape={shape} data-team-drawn={drawn}>
        <h3>{shape === "company" ? "The whole company" : shape === "people" ? "People on the board" : titleOf(crew.mode)}</h3>
        <p>{note}</p>
        <div className="tp-floor" ref={host} style={{ height }}>
          {ready && (
            <svg className="tp-lines" width={width} height={height} aria-hidden="true">
              {lines.map((e, i) => <polyline key={i} className={lines.length > 12 ? "thin" : undefined} points={e.points.map((p) => `${p.x},${p.y}`).join(" ")} />)}
              {drawn === "line" && lines.map(({ points: [a, b] }, i) => <polygon key={`a${i}`} points="9,0 -7,-9 -7,9" transform={`translate(${(a.x + b.x) / 2} ${(a.y + b.y) / 2}) rotate(${(Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI})`} />)}
              {!still && shape !== "people" && lines.map((e, i) => {
                const path = `M${seen(e.points, solid).map((p) => `${p.x} ${p.y}`).join("L")}`, begin = `${-((lines.length - i) * 0.17 * turn) % turn}s`;
                const move = { path, dur: `${turn}s`, begin, repeatCount: "indefinite" as const, calcMode: "linear" as const };
                return (
                  <g key={`${i}${path}`}>
                    <circle r="5" className="out"><animateMotion {...move} {...(e.both ? { keyPoints: "0;1;1", keyTimes: "0;0.5;1" } : {})} />{e.both && <animate attributeName="opacity" values="1;0" calcMode="discrete" dur={`${turn}s`} begin={begin} repeatCount="indefinite" />}</circle>
                    {e.both && <circle r="5" className="back"><animateMotion {...move} keyPoints="1;1;0" keyTimes="0;0.5;1" /><animate attributeName="opacity" values="0;1" calcMode="discrete" dur={`${turn}s`} begin={begin} repeatCount="indefinite" /></circle>}
                  </g>
                );
              })}
            </svg>
          )}
          {width > 0 && cells.map((c, i) => <div key={c.key} className="tp-cell" style={{ width: w, height: boxes[i]?.h, left: boxes[i]?.x ?? 0, top: boxes[i]?.y ?? 0 }}>{c.node}</div>)}
        </div>
        {active.length === 0 && <p className="empty">No member of this team is switched on.</p>}
        {stopped.length > 0 && shape !== "company" && <div className="tp-stopped" data-team-stopped><h4>Stopped</h4><ul>{stopped.map((m) => row(m, false))}</ul></div>}
      </section>
      <ol className={`tp-steps${width >= RING_PAGE ? " wide" : ""}`} aria-label="How it works">{teamSteps(shape, crew.mode, leadName, team.reviewBeforeDone).map((s, i) => <li key={s}><i>{i + 1}</i>{s}</li>)}</ol>
      {(shape === "line" || shape === "people") && (
        <section className="tp-board" aria-label="On the board now">
          <h3>On the board now</h3>
          <ul className={width >= RING_PAGE ? "wide" : undefined}>{cardCounts(team, crew).map(([s, n]) => <li key={s} className={`${s}${n ? "" : " none"}`} data-team-count={s}><b>{n}</b><span>{STATUS_NAME[s]}</span></li>)}</ul>
        </section>
      )}
    </>
  );
}
