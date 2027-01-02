// Tokens of the runs on this device, for the charts of an agent's page (spec section 61). Pure.
import type { Member, Run } from "./types";

export const USAGE_DAYS = 14, USAGE_SLICES = 5, OTHERS = "Others";
export interface UsageDay { day: string; tokens: number }
export interface UsageSlice { id: string; name: string; tokens: number }

export const tokensOf = (run: Pick<Run, "tokensIn" | "tokensOut">) => (run.tokensIn ?? 0) + (run.tokensOut ?? 0);

const pad = (n: number) => String(n).padStart(2, "0");
/** The local day as `2026-12-31`. */
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysBack = (now: Date, back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);

/** The tokens of each of the last 14 days, today last. A run counts on the day it started. No member counts every agent. */
export function byDay(runs: Run[], member: string | null = null, now: Date = new Date()): UsageDay[] {
  const sums = new Map<string, number>();
  for (const run of runs) {
    if (member !== null && run.memberId !== member) continue;
    const key = dayKey(new Date(run.startedAt));
    sums.set(key, (sums.get(key) ?? 0) + tokensOf(run));
  }
  return Array.from({ length: USAGE_DAYS }, (_, i) => dayKey(daysBack(now, USAGE_DAYS - 1 - i))).map((day) => ({ day, tokens: sums.get(day) ?? 0 }));
}

/** The tokens of the last 14 days by agent, the largest first: the first five, and the rest as `Others`. */
export function byAgent(runs: Run[], nameOf: (memberId: string) => string, now: Date = new Date()): UsageSlice[] {
  const first = daysBack(now, USAGE_DAYS - 1).getTime();
  const sums = new Map<string, number>();
  for (const run of runs) if (new Date(run.startedAt).getTime() >= first && tokensOf(run) > 0) sums.set(run.memberId, (sums.get(run.memberId) ?? 0) + tokensOf(run));
  const sorted = [...sums].map(([id, tokens]) => ({ id, name: nameOf(id), tokens })).sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
  if (sorted.length <= USAGE_SLICES) return sorted;
  return [...sorted.slice(0, USAGE_SLICES), { id: "", name: OTHERS, tokens: sorted.slice(USAGE_SLICES).reduce((sum, s) => sum + s.tokens, 0) }];
}

/** `999`, `1.2k`, `15k`, `1.2M`: one decimal below 10, none from 10 up, never rounded up. */
export function shortTokens(tokens: number): string {
  const cut = (value: number, unit: string) => (value < 10 ? (Math.floor(value * 10) / 10).toFixed(1) : String(Math.floor(value))) + unit;
  if (tokens < 1000) return String(Math.max(0, Math.floor(tokens)));
  return tokens < 1_000_000 ? cut(tokens / 1000, "k") : cut(tokens / 1_000_000, "M");
}

/** The line under the charts. */
export function usageTotal(days: UsageDay[]): string {
  const sum = days.reduce((total, d) => total + d.tokens, 0);
  return sum === 0 ? "No tokens counted yet." : `${shortTokens(sum)} tokens in ${USAGE_DAYS} days`;
}

/** What one provider reported over the calls of a run. */
export class UsageCount {
  tokensIn = 0;
  tokensOut = 0;
  reported = false;

  add(input: unknown, output: unknown): void {
    const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
    this.tokensIn += whole(input);
    this.tokensOut += whole(output);
    this.reported = true;
  }
  /** Claude's `usage`: what was written to and read from the cache is input too. */
  addClaude(usage: unknown): void {
    if (!usage || typeof usage !== "object") return;
    const u = usage as Record<string, unknown>, n = (key: string) => (typeof u[key] === "number" ? (u[key] as number) : 0);
    this.add(n("input_tokens") + n("cache_creation_input_tokens") + n("cache_read_input_tokens"), n("output_tokens"));
  }
  /** The `usage` of an OpenAI-style answer. Codex names the two as Claude does. */
  addOpenAI(usage: unknown): void {
    if (!usage || typeof usage !== "object") return;
    const u = usage as Record<string, unknown>;
    this.add(u.prompt_tokens ?? u.input_tokens, u.completion_tokens ?? u.output_tokens);
  }
  /** A run that reported nothing keeps neither. */
  keep(run: Pick<Run, "tokensIn" | "tokensOut">): void {
    if (!this.reported) return;
    run.tokensIn = this.tokensIn;
    run.tokensOut = this.tokensOut;
  }
}

// ---- Tokens and API cost (spec section 81) ----

/** US dollars for a million tokens in and out. */
export interface Price { input: number; output: number }
export const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 }, "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-opus-5-6": { input: 4, output: 20 }, "claude-fable-5-2": { input: 8, output: 40 },
  "gpt-6-luna": { input: 0.1, output: 0.5 }, "gpt-6.1-terra": { input: 1, output: 5 },
  "gpt-6.2-sol": { input: 2, output: 10 }, "gpt-6.3-astra": { input: 8, output: 40 },
  "deepseek-flash": { input: 0.3, output: 1.2 }, "deepseek-v4-pro": { input: 1.32, output: 3.96 },
  "MiniMax-M4": { input: 0.8, output: 3.1 },
};
export const costOf = (price: Price, tokensIn: number, tokensOut: number) => (tokensIn * price.input + tokensOut * price.output) / 1_000_000;
export const priceText = (dollars: number) => (dollars > 0 && dollars < 0.01 ? "under US$0.01" : `US$${dollars.toFixed(2)}`);

/** The tokens by day and by what they ran on, kept on the device apart from the runs, which are cut short. */
export interface UsageBook {
  /** Day ("2027-01-02") → "runner|provider|model" → tokens. */
  days: Record<string, Record<string, { tokensIn: number; tokensOut: number }>>;
  prices: Record<string, Price>;
}
export const USAGE_KEPT_DAYS = 400;
export const emptyBook = (): UsageBook => ({ days: {}, prices: {} });
export const usageDay = (date: Date) => dayKey(date);

export type Counted = { tokensIn: number; tokensOut: number };
/** Adds what `run` has more than `before`, so a run saved many times counts once. True when something was added. */
export function addUsage(book: UsageBook, run: Run, before: Counted | undefined, member: Member | undefined): boolean {
  const tokensIn = Math.max(0, (run.tokensIn ?? 0) - (before?.tokensIn ?? 0)), tokensOut = Math.max(0, (run.tokensOut ?? 0) - (before?.tokensOut ?? 0));
  if (!tokensIn && !tokensOut) return false;
  const runner = run.runner ?? member?.runner ?? "api";
  const provider = runner === "api" ? run.provider ?? member?.model.provider ?? "" : "";
  const day = usageDay(new Date(run.startedAt)), key = `${runner}|${provider}|${run.model ?? member?.model.model ?? ""}`;
  const count = ((book.days[day] ??= {})[key] ??= { tokensIn: 0, tokensOut: 0 });
  count.tokensIn += tokensIn;
  count.tokensOut += tokensOut;
  for (const old of Object.keys(book.days).sort().slice(0, -USAGE_KEPT_DAYS)) delete book.days[old];
  return true;
}
export const priceOf = (book: UsageBook, model: string): Price | undefined => book.prices[model] ?? PRICES[model];

export interface CostRow { id: string; runner: string; provider: string; model: string; tokensIn: number; tokensOut: number; onPlan: boolean; cost: number | null }
/** Since `first` (a day as `usageDay` writes it): the keys first, dearest first, then the subscriptions. */
export function costRows(book: UsageBook, first: string): CostRow[] {
  const sums = new Map<string, Counted>();
  for (const [day, counts] of Object.entries(book.days)) {
    if (day < first) continue;
    for (const [key, count] of Object.entries(counts)) {
      const sum = sums.get(key) ?? { tokensIn: 0, tokensOut: 0 };
      sums.set(key, { tokensIn: sum.tokensIn + count.tokensIn, tokensOut: sum.tokensOut + count.tokensOut });
    }
  }
  return [...sums].map(([id, count]) => {
    const [runner, provider = "", ...rest] = id.split("|"), model = rest.join("|"), price = priceOf(book, model), onPlan = runner !== "api";
    return { id, runner, provider, model, ...count, onPlan, cost: !onPlan && price ? costOf(price, count.tokensIn, count.tokensOut) : null };
  }).sort((a, b) => Number(a.onPlan) - Number(b.onPlan) || (b.cost ?? 0) - (a.cost ?? 0) || a.id.localeCompare(b.id));
}
