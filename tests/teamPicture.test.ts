// A team's page (spec section 82) and the search of the Agent and Human pages (section 83).
import { describe, expect, it } from "vitest";
import { cardCounts, columns, companyBoxes, drawnAs, edges, findsMember, placed, ringCard, ringY, seen, stop, teamPicture, teamSteps, type Box, type Drawn } from "../shared/workforce/teamPicture";
import { emptyTeam, newMember } from "../shared/workforce/team";
import { EVERYONE, crewById, setTeam } from "../shared/workforce/teams";
import type { Member, Team, TeamRecord } from "../shared/workforce/types";

const person = (id: string, managerId: string | null, department = "", patch: Partial<Member> = {}): Member => ({ ...newMember("agent"), id, name: id[0].toUpperCase() + id.slice(1), managerId, department, ...patch });
const company = (...more: Member[]): Team => ({ ...emptyTeam(), members: [person("ceo", null, "Management", { kind: "human" }), person("mia", "ceo", "Marketing"), person("leo", "mia"), person("finn", "ceo", "Finance"), ...more] });
const MARKETING = "dept:marketing";
const extra = (n: number) => Array.from({ length: n }, (_, i) => person(`a${i + 1}`, "mia"));
const set = (team: Team, patch: Parameters<typeof setTeam>[2]) => { const r = setTeam(team, MARKETING, patch); if (!r.ok) throw new Error(r.error); return r.team; };
const look = (team: Team, id = MARKETING) => { const p = teamPicture(team, crewById(team, id)); return { shape: p.shape, lead: p.lead?.id ?? null, active: p.active.map((m) => m.id), stopped: p.stopped.map((m) => m.id) }; };
const drawn = (team: Team, width: number) => drawnAs(teamPicture(team, crewById(team, MARKETING)), width);

describe("what a team's page draws", () => {
  it("puts the lead first, and follows the structure", () => {
    expect(look(company())).toEqual({ shape: "hub", lead: "mia", active: ["mia", "leo"], stopped: [] });
    expect(look(set(company(), { leadId: "leo" })).active).toEqual(["leo", "mia"]);
    expect(look(set(company(), { mode: "kanban" })).shape).toBe("line");
    expect(look(set(company(), { mode: "a2a" })).shape).toBe("circle");
  });
  it("is a ring for three to eight around the lead on a page that is wide enough, else a tree", () => {
    expect(drawn(company(), 800)).toBe("tree");
    expect([drawn(company(...extra(4)), 800), drawn(company(...extra(4)), 500)]).toEqual(["ring", "tree"]);
    expect(drawn(company(...extra(8)), 800)).toBe("tree");
    expect([drawn(set(company(...extra(6)), { mode: "a2a" }), 800), drawn(set(company(...extra(8)), { mode: "a2a" }), 800)]).toEqual(["circle", "grid"]);
  });
  it("keeps a stopped member apart", () => {
    const team = company();
    team.members[2] = { ...team.members[2], enabled: false };
    expect(look(team)).toMatchObject({ active: ["mia"], stopped: ["leo"] });
  });
  it("draws Everyone as the company, with a box for each team and one for who is in none", () => {
    expect(look(company(), EVERYONE)).toMatchObject({ shape: "company" });
    expect(look(company(), EVERYONE).active[0]).toBe("ceo");
    const { crews, others } = companyBoxes(company(person("bo", "ceo", "", { kind: "human" })));
    expect([crews.map((c) => c.name), others.map((m) => m.id)]).toEqual([["Marketing", "Finance"], ["bo"]]);
  });
  it("draws a team of people only as people, whatever its structure", () => {
    const own: TeamRecord = { id: "t", name: "People", memberIds: ["bo", "ceo"], mode: "a2a" };
    expect(look({ ...company(person("bo", "ceo", "", { kind: "human" })), teams: [own] }, "t")).toEqual({ shape: "people", lead: null, active: ["ceo", "bo"], stopped: [] });
  });
  it("counts the team's own cards in the six columns", () => {
    const card = { id: "c", title: "x", notes: "", status: "done", assigneeId: null, teamId: MARKETING } as unknown as Team["cards"][number];
    const team = { ...company(), cards: [card, { ...card, id: "d", teamId: undefined }] };
    expect(cardCounts(team, crewById(team, MARKETING)).map(([, n]) => n)).toEqual([0, 0, 0, 0, 0, 1]);
  });
  it("says how the team works in three steps", () => {
    expect(teamSteps("line", "kanban", "Mia", true)).toEqual(["The task becomes a card on the board.", "Mia gives each new card to a member.", "You review a finished card before it is Done."]);
    expect(teamSteps("people", "hub", "Bo", false)[1]).toBe("Bo gets the card.");
  });
});

describe("where the cards stand", () => {
  it("has the columns and turns of the spec", () => {
    expect([columns(1200, 152, 40), columns(576, 152, 40), columns(340, 152, 40), columns(576, 152, 24), columns(340, 152, 24), columns(Infinity, 152, 24)]).toEqual([6, 3, 1, 3, 2, 1]);
    expect([stop(5, 6), stop(6, 6), stop(8, 6)]).toEqual([{ row: 0, column: 5 }, { row: 1, column: 5 }, { row: 1, column: 3 }]);
    expect([ringY(5, true, 316, 168, 150), ringY(8, false, 316, 168, 150)]).toEqual([190, 260]);
  });
  it("keeps every card on the page, and no two touch", () => {
    for (const width of [528, 576, 700, 900, 1400]) {
      const all: [Drawn, number][] = [["tree", 9], ["grid", 9], ["line", 9], ...[3, 4, 5, 6, 7, 8].flatMap((n): [Drawn, number][] => [["ring", n + 1], ["circle", n]])];
      for (const [how, n] of all) {
        const { boxes, height } = placed(how, width, ringCard(width), Array(n).fill(190));
        expect(boxes).toHaveLength(n);
        for (const [i, a] of boxes.entries()) {
          expect(a.x >= -0.5 && a.x + a.w <= width + 0.5 && a.y >= -0.5 && a.y + a.h <= height + 0.5, `${how} ${n} at ${width}`).toBe(true);
          for (const b of boxes.slice(i + 1)) expect(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1, `${how} ${n} at ${width}`).toBe(true);
        }
      }
    }
  });
  it("joins the cards, and moves a dot only between them", () => {
    const { boxes } = placed("line", 576, 152, [100, 120, 90, 80]);
    expect(boxes.map((b) => [b.x, b.y, b.h])).toEqual([[20, 0, 120], [212, 0, 120], [404, 0, 120], [404, 160, 80]]);
    expect([edges("line", boxes).length, edges("circle", boxes).length, edges("ring", boxes).length]).toEqual([3, 6, 3]);
    const two: Box[] = [{ x: 0, y: 0, w: 100, h: 100 }, { x: 200, y: 0, w: 100, h: 100 }];
    expect(seen([{ x: 50, y: 50 }, { x: 250, y: 50 }], two)).toEqual([{ x: 100, y: 50 }, { x: 200, y: 50 }]);
  });
});

describe("the search of the Agent and Human pages", () => {
  const boss = person("boss", null, "", { kind: "human", name: "Zoë Tan" });
  const agent = person("v", "boss", "Video Creation", { name: "映辉 Yinghui", formerly: ["Reel"], role: "Video Producer", badge: "A0012", runner: "codex", model: { ...newMember("agent").model, provider: "openai", model: "gpt-6.2-sol" } });
  const team = { ...emptyTeam(), members: [boss, agent] };
  it.each(["yinghui", "映辉", "reel", "video PROD", "sol creation", "a0012", "zoe", "  ", ""])("finds by %j", (word) => expect(findsMember(team, agent, word)).toBe(true));
  it.each(["video finance", "claude"])("does not find by %j", (word) => expect(findsMember(team, agent, word)).toBe(false));
});
