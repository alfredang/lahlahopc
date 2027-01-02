// Spec sections 80 and 81: the departments of the org chart, and tokens and API cost.
import { describe, expect, it } from "vitest";
import { chartOf, collapseAll, expandAll, onDepartment, parentIds, visibleBoxes } from "../shared/workforce/chart";
import { newMember, tidyMember } from "../shared/workforce/team";
import type { Member, Run } from "../shared/workforce/types";
import { PRICES, addUsage, costOf, costRows, emptyBook, priceText, type Counted } from "../shared/workforce/usage";

const person = (id: string, department: string, managerId: string | null, alsoIn?: string[]) =>
  newMember("human", { id, name: id, department, managerId, ...(alsoIn ? { alsoIn } : {}) });
const team = (): Member[] => [
  person("ana", "", null), person("dev", "", "ana"), person("fay", "Finance", "dev"), person("tom", "Training", "dev"),
  person("deb", "Finance", "dev", ["training", "Support"]), newMember("agent", { id: "bo", name: "Bo", managerId: "dev" }),
];

describe("org chart", () => {
  it("groups by department under a manager whose people are in two or more", () => {
    const chart = chartOf(team());
    expect(chart.map((b) => b.id)).toEqual(["ana"]);
    expect(chart[0].children.map((b) => b.id)).toEqual(["dev"]);
    const under = chart[0].children[0].children;
    expect(under.map((b) => b.department ?? b.memberId)).toEqual(["Finance", "Training", "Support", "bo"]);
    expect(under[0].children.map((b) => b.memberId)).toEqual(["fay", "deb"]);
    expect(under[2].children.map((b) => b.id)).toEqual(["dept:dev:support/deb"]);
  });
  it("draws no box for one department", () => {
    const one = team().map((m) => (m.managerId === "dev" && m.kind === "human" ? { ...m, department: "Finance", alsoIn: [] } : m));
    expect(chartOf(one)[0].children[0].children.every((b) => !b.department)).toBe(true);
  });
  it("opens on the top, and opens or closes all", () => {
    const chart = chartOf(team());
    expect(visibleBoxes(chart, "").map((b) => b.id)).toEqual(["ana", "dev"]);
    expect(visibleBoxes(chart, collapseAll()).map((b) => b.id)).toEqual(["ana"]);
    expect(parentIds(chart)).toHaveLength(5);
    expect(visibleBoxes(chart, expandAll(chart))).toHaveLength(2 + 3 + 5 + 1);
  });
  it("leaves alsoIn out when empty", () => {
    expect("alsoIn" in tidyMember(person("x", "Finance", null, []))).toBe(false);
  });
  it("moves a person dropped on a department", () => {
    const members = team();
    const tom = onDepartment(members, "dept:dev:finance", { type: "member", id: "tom" });
    expect(tom.type === "save" && tom.op?.type === "member.save" && tom.op.member.department).toBe("Finance");
    const deb = onDepartment(members, "dept:dev:support", { type: "member", id: "deb" });
    expect(deb.type === "save" && deb.op?.type === "member.save" && [deb.op.member.department, deb.op.member.alsoIn]).toEqual(["Support", ["training"]]);
  });
});

describe("tokens and cost", () => {
  it("prices tokens", () => {
    expect(priceText(costOf(PRICES["claude-sonnet-5-6"], 1_000_000, 100_000))).toBe("US$3.00");
    expect(priceText(costOf(PRICES["claude-sonnet-5-6"], 100, 0))).toBe("under US$0.01");
    expect(priceText(0)).toBe("US$0.00");
  });
  it("counts a run once, and what it gained", () => {
    const book = emptyBook(), counted = new Map<string, Counted>();
    const record = (run: Run) => { addUsage(book, run, counted.get(run.id), undefined); counted.set(run.id, { tokensIn: run.tokensIn ?? 0, tokensOut: run.tokensOut ?? 0 }); };
    const run = { id: "a", startedAt: "2027-01-02T03:00:00Z", runner: "api", provider: "openai", model: "new-model", tokensIn: 10, tokensOut: 0 } as Run;
    record(run);
    record(run);
    record({ ...run, tokensIn: 25 });
    record({ ...run, id: "b", runner: "claude-code", provider: undefined, model: "claude-opus-5-6", tokensIn: 5, tokensOut: 5 });
    record({ id: "c", startedAt: run.startedAt } as Run);
    let rows = costRows(book, "0000");
    expect(rows.map((r) => r.tokensIn)).toEqual([25, 5]);
    expect(rows.map((r) => [r.onPlan, r.cost])).toEqual([[false, null], [true, null]]);
    record({ ...run, tokensIn: 1_000_000, tokensOut: 1_000_000 });
    book.prices["new-model"] = { input: 1, output: 2 };
    rows = costRows(book, "0000");
    expect(priceText(rows[0].cost!)).toBe("US$3.00");
  });
});
