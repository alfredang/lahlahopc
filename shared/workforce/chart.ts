// The org chart's boxes (spec section 80): members, and departments worked out under a manager. Pure.
import type { TeamOp } from "./ops";
import type { Member } from "./types";

export const DEPARTMENT_BOX = "dept:";
export interface ChartBox {
  id: string;
  /** Left out for a department box. */
  memberId?: string;
  department?: string;
  /** For a department box: whom its people report to. */
  managerId?: string;
  children: ChartBox[];
}

/** The departments a person is in, the main one first, each once. */
export function departmentsOf(member: Pick<Member, "department" | "alsoIn">): string[] {
  const seen = new Set<string>();
  return [member.department ?? "", ...(member.alsoIn ?? [])].map((d) => d.trim()).filter((d) => !!d && !seen.has(d.toLowerCase()) && !!seen.add(d.toLowerCase()));
}

export function chartOf(members: Member[]): ChartBox[] {
  const ids = new Set(members.map((m) => m.id));
  const reportsOf = (id: string) => members.filter((m) => m.managerId === id);
  const seen = new Set<string>();
  // A file with a loop in it still draws: nobody is a box twice.
  const box = (member: Member): ChartBox[] => {
    if (seen.has(member.id)) return [];
    seen.add(member.id);
    const reports = reportsOf(member.id);
    const people = reports.filter((r) => r.kind === "human" && !reportsOf(r.id).length);
    const names = new Map<string, string>();
    for (const name of [...people.flatMap((p) => departmentsOf(p).slice(0, 1)), ...people.flatMap((p) => departmentsOf(p).slice(1))]) {
      if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    const children: ChartBox[] = [], grouped = new Set<string>();
    if (names.size >= 2) {
      for (const [key, name] of names) {
        const id = `${DEPARTMENT_BOX}${member.id}:${key}`;
        const inIt = people.filter((p) => departmentsOf(p).some((d) => d.toLowerCase() === key));
        for (const p of inIt) grouped.add(p.id);
        children.push({ id, department: name, managerId: member.id, children: inIt.map((p) => ({ id: `${id}/${p.id}`, memberId: p.id, children: [] })) });
      }
    }
    children.push(...reports.filter((r) => !grouped.has(r.id)).flatMap(box));
    return [{ id: member.id, memberId: member.id, children }];
  };
  return members.filter((m) => !m.managerId || !ids.has(m.managerId)).flatMap(box);
}

export const countText = (box: ChartBox) => (box.children.length === 1 ? "1 person" : `${box.children.length} people`);

/** What is open, as one piece of text kept on the device. Empty: as a chart starts, the top open. */
const openSet = (folds: string) => (folds ? new Set(folds.split("\n").slice(1)) : null);
const write = (ids: Iterable<string>) => ["open", ...[...ids].sort()].join("\n");
const topOpen = (chart: ChartBox[]) => chart.filter((b) => b.children.length).map((b) => b.id);

export const isOpen = (folds: string, box: ChartBox, top: boolean) => box.children.length > 0 && (openSet(folds)?.has(box.id) ?? top);
export function toggleBox(folds: string, box: ChartBox, chart: ChartBox[]): string {
  const ids = openSet(folds) ?? new Set(topOpen(chart));
  if (!ids.delete(box.id)) ids.add(box.id);
  return write(ids);
}
export const openBox = (folds: string, id: string, chart: ChartBox[]) => write(new Set([...(openSet(folds) ?? topOpen(chart)), id]));
export const parentIds = (chart: ChartBox[]): string[] => chart.flatMap((b) => [...(b.children.length ? [b.id] : []), ...parentIds(b.children)]);
export const expandAll = (chart: ChartBox[]) => write(parentIds(chart));
export const collapseAll = () => write([]);
export const visibleBoxes = (chart: ChartBox[], folds: string, top = true): ChartBox[] =>
  chart.flatMap((b) => [b, ...(isOpen(folds, b, top) ? visibleBoxes(b.children, folds, false) : [])]);

/**
 * What a drop on a department box does: a person who can join it is saved into it under its manager ("save"),
 * a new person starts in it ("new"), and anything else lands on the manager ("manager").
 */
export function onDepartment(members: Member[], boxId: string, what: { type: string; id?: string; kind?: Member["kind"] }):
  { type: "save"; op: TeamOp | null } | { type: "new"; managerId: string; department: string } | { type: "manager"; managerId: string } {
  const rest = boxId.slice(DEPARTMENT_BOX.length), colon = rest.indexOf(":");
  const managerId = rest.slice(0, colon), key = rest.slice(colon + 1);
  const department = members.flatMap(departmentsOf).find((d) => d.toLowerCase() === key) ?? key;
  if (what.type === "new" && what.kind === "human") return { type: "new", managerId, department };
  const member = what.type === "member" ? members.find((m) => m.id === what.id) : undefined;
  if (!member || member.kind !== "human" || member.id === managerId) return { type: "manager", managerId };
  if (member.managerId === managerId && (member.department ?? "").toLowerCase() === key) return { type: "save", op: null };
  const alsoIn = (member.alsoIn ?? []).filter((d) => d.trim().toLowerCase() !== key);
  return { type: "save", op: { type: "member.save", member: { ...member, managerId, department, alsoIn } } };
}
