// A team's page (spec section 82): what is drawn for a team, and where each card stands. Only numbers; the page draws.
// Also the search of the Agent and Human pages (section 83).
import { ceoOf, groupOf } from "./team";
import { runsOn } from "./subscriptions";
import { EVERYONE, allCrews, crewById, departmentOf, firstPerson, type Crew } from "./teams";
import { STATUSES, type CardStatus, type Member, type Mode, type Team } from "./types";

export interface Point { x: number; y: number }
export interface Box extends Point { w: number; h: number }
export type Shape = "company" | "people" | "hub" | "line" | "circle";
/** How a shape is drawn on a page of this width. */
export type Drawn = "ring" | "circle" | "tree" | "line" | "grid";
/** `both`: work goes out and an answer comes back. */
export interface Edge { points: Point[]; both: boolean }
export interface TeamPicture { shape: Shape; lead: Member | null; /** The one on top or first, then the others in member order. */ active: Member[]; stopped: Member[] }

export const RING_PAGE = 528, LINE_CARD = 152, LINE_GAP = 40, ROW_GAP = 24, ROW_DROP = 44, RING_GAP = 8, RING_DROP = 32;

export function teamPicture(team: Team, crew: Crew): TeamPicture {
  const on = crew.members.filter((m) => m.enabled), all = crew.id === EVERYONE, ceo = ceoOf(team);
  const first = all ? (ceo?.enabled ? ceo : crew.lead) : crew.lead ?? firstPerson(team, { ...crew, members: on });
  const shape: Shape = all ? "company" : !crew.lead ? "people" : crew.mode === "hub" ? "hub" : crew.mode === "kanban" ? "line" : "circle";
  return { shape, lead: crew.lead, active: [...on.filter((m) => m.id === first?.id), ...on.filter((m) => m.id !== first?.id)], stopped: crew.members.filter((m) => !m.enabled) };
}

const fitsRing = (n: number) => n >= 3 && n <= 8;
export function drawnAs(p: Pick<TeamPicture, "shape" | "active">, width: number): Drawn {
  if (p.shape === "line") return "line";
  if (p.shape === "hub") return fitsRing(p.active.length - 1) && width >= RING_PAGE ? "ring" : "tree";
  if (p.shape === "circle") return fitsRing(p.active.length) && width >= RING_PAGE ? "circle" : "grid";
  return "tree";
}

export const ringCard = (width: number) => Math.min(168, Math.max(132, width / 4));
/** How many places fit in a row. */
export const columns = (width: number, w: number, gap: number) => { const n = Math.floor((width + gap) / (w + gap)); return Number.isFinite(n) ? Math.max(1, n) : 1; };
/** The place of the nth stop of a line that turns back at the end of each row. */
export function stop(index: number, cols: number): { row: number; column: number } {
  const row = Math.floor(index / cols), step = index % cols;
  return { row, column: row % 2 === 0 ? step : cols - 1 - step };
}

function around(n: number, centre: boolean, rx: number, ry: number): Point[] {
  const ring = Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / Math.max(1, n) - Math.PI / 2; return { x: Math.cos(a) * rx, y: Math.sin(a) * ry }; });
  return centre ? [{ x: 0, y: 0 }, ...ring] : ring;
}
/** The smallest height of the ring at which no two cards touch. */
export function ringY(n: number, centre: boolean, rx: number, w: number, h: number): number {
  let ry = 120;
  for (; ry < 2000; ry += 10) {
    const at = around(n, centre, rx, ry);
    if (!at.some((a, i) => at.some((b, j) => j > i && Math.abs(a.x - b.x) < w + RING_GAP && Math.abs(a.y - b.y) < h + RING_DROP))) break;
  }
  return ry;
}

/** The box of every card, in order, and the height of the whole drawing. In a tree the first card is the one on top. */
export function placed(drawn: Drawn, width: number, w: number, heights: number[]): { boxes: Box[]; height: number } {
  if (!heights.length) return { boxes: [], height: 0 };
  if (drawn === "ring" || drawn === "circle") {
    const centre = drawn === "ring", h = Math.max(...heights), n = heights.length - (centre ? 1 : 0), rx = Math.min((width - w) / 2, 2.2 * w);
    const at = around(n, centre, rx, ringY(n, centre, rx, w, h)), top = Math.min(...at.map((p) => p.y)), bottom = Math.max(...at.map((p) => p.y));
    return { boxes: at.map((p) => ({ x: width / 2 + p.x - w / 2, y: p.y - top, w, h })), height: bottom - top + h };
  }
  const boxes: Box[] = [];
  let y = 0;
  if (drawn === "line") {
    const cols = columns(width, w, LINE_GAP), used = Math.min(cols, heights.length), left = (width - used * w - (used - 1) * LINE_GAP) / 2;
    for (let start = 0; start < heights.length; start += cols) {
      const row = heights.slice(start, start + cols), h = Math.max(...row);
      row.forEach((_, i) => boxes.push({ x: left + stop(start + i, cols).column * (w + LINE_GAP), y, w, h }));
      y += h + LINE_GAP;
    }
    return { boxes, height: y - LINE_GAP };
  }
  const cols = columns(width, w, ROW_GAP);
  const row = (hs: number[]) => {
    const h = Math.max(...hs), left = (width - hs.length * w - (hs.length - 1) * ROW_GAP) / 2;
    hs.forEach((_, i) => boxes.push({ x: left + i * (w + ROW_GAP), y, w, h }));
    y += h + ROW_DROP;
  };
  let rest = heights;
  if (drawn === "tree") { row(rest.slice(0, 1)); rest = rest.slice(1); }
  for (; rest.length; rest = rest.slice(cols)) row(rest.slice(0, cols));
  return { boxes, height: y - ROW_DROP };
}

/** The lines between the cards. They run from middle to middle, and the cards lie over them. */
export function edges(drawn: Drawn, boxes: Box[]): Edge[] {
  const mid = boxes.map((b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }));
  if (drawn === "ring") return mid.slice(1).map((m) => ({ points: [mid[0], m], both: true }));
  if (drawn === "circle") return mid.flatMap((a, i) => mid.slice(i + 1).map((b) => ({ points: [a, b], both: true })));
  if (drawn === "line") return mid.slice(1).map((m, i) => ({ points: [mid[i], m], both: false }));
  if (drawn === "tree") {
    return boxes.slice(1).map((b, i) => {
      const bus = b.y - ROW_DROP / 2, x = mid[0].x;
      return { points: [{ x, y: boxes[0].y + boxes[0].h }, { x, y: bus }, { x: mid[i + 1].x, y: bus }, { x: mid[i + 1].x, y: b.y }], both: true };
    });
  }
  return boxes.flatMap((b, i) => {
    const out: Edge[] = [];
    if (i > 0 && boxes[i - 1].y === b.y) out.push({ points: [mid[i - 1], mid[i]], both: true });
    // The nearest card of the row above.
    const above = mid.filter((_, j) => Math.abs(boxes[j].y + boxes[j].h + ROW_DROP - b.y) < 0.5).sort((p, q) => Math.abs(p.x - mid[i].x) - Math.abs(q.x - mid[i].x))[0];
    if (above) out.push({ points: [above, mid[i]], both: true });
    return out;
  });
}

/** The part of a line that no card covers: from the border of the card it starts in to the border of the card it ends in. */
export function seen(points: Point[], boxes: Box[]): Point[] {
  if (points.length !== 2) return points;
  const cut = (from: Point, to: Point): Point => {
    const box = boxes.find((b) => from.x >= b.x && from.x <= b.x + b.w && from.y >= b.y && from.y <= b.y + b.h);
    if (!box) return from;
    const dx = to.x - from.x, dy = to.y - from.y;
    const out = Math.min(dx === 0 ? 1 : ((dx > 0 ? box.x + box.w : box.x) - from.x) / dx, dy === 0 ? 1 : ((dy > 0 ? box.y + box.h : box.y) - from.y) / dy, 1);
    return { x: from.x + dx * out, y: from.y + dy * out };
  };
  return [cut(points[0], points[1]), cut(points[1], points[0])];
}

/** How the team works, in three steps. */
export function teamSteps(shape: Shape, mode: Mode, lead: string, review: boolean): string[] {
  if (shape === "people") return ["A task becomes a card on the board.", `${lead} gets the card.`, "It is moved by hand until it is Done."];
  if (mode === "hub") return [`${lead} gets the task.`, `${lead} hands parts to the members.`, `The answers come back, and ${lead} gives you one answer.`];
  if (mode === "a2a") return [`${lead} gets the task.`, "The members write to each other directly.", `${lead} gives you the answer.`];
  return ["The task becomes a card on the board.", `${lead} gives each new card to a member.`, review ? "You review a finished card before it is Done." : "The card moves to Done when its work is finished."];
}

/** Under the CEO on Everyone's page: the teams of the org chart, and whoever is in none of them. */
export function companyBoxes(team: Team): { crews: Crew[]; others: Member[] } {
  const crews = allCrews(team).filter((c) => c.kind === "department" || c.kind === "branch"), taken = new Set(crews.flatMap((c) => c.members.map((m) => m.id)));
  const top = teamPicture(team, crewById(team, EVERYONE)).active[0];
  return { crews, others: team.members.filter((m) => !taken.has(m.id) && m.id !== top?.id) };
}

/** The number of a team's cards in each column of the board. */
export const cardCounts = (team: Team, crew: Crew): [CardStatus, number][] => {
  const mine = team.cards.filter((c) => crewById(team, c.teamId).id === crew.id);
  return STATUSES.map((s) => [s, mine.filter((c) => c.status === s).length]);
};

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
/** Whether the search of the Agent and Human pages finds this member: every word, in any of its facts. */
export function findsMember(team: Team, m: Member, query: string): boolean {
  const facts = plain([m.name, ...(m.formerly ?? []), m.role, departmentOf(team, m), m.badge, ...(m.kind === "agent" ? [runsOn(m), m.model.model] : []),
    groupOf(team, m)?.name, team.members.find((x) => x.id === m.managerId)?.name].filter(Boolean).join("\n"));
  return plain(query).split(/\s+/).filter(Boolean).every((w) => facts.includes(w));
}
