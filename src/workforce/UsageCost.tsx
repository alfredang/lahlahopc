// Tokens and API cost (spec section 81), on the AI Providers page.
import { useState } from "react";
import { PRICES, costRows, priceOf, priceText, shortTokens, usageDay, type CostRow, type UsageBook } from "../../shared/workforce/usage";
import { PROVIDERS } from "../../shared/workforce/providers";
import { Modal, attempt } from "./ui";

const SUBSCRIPTIONS: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex" };
const nameOf = (row: CostRow) => (row.onPlan ? SUBSCRIPTIONS[row.runner] ?? row.runner : PROVIDERS.find((p) => p.id === row.provider)?.label ?? row.provider);

export function UsageCost({ usage }: { usage: UsageBook }) {
  const [month, setMonth] = useState(false);
  const [pricing, setPricing] = useState("");
  const now = new Date();
  const rows = costRows(usage, usageDay(month ? new Date(now.getFullYear(), now.getMonth(), 1) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)));
  const total = rows.reduce((sum, r) => sum + (r.cost ?? 0), 0);
  return (
    <section className="card usage-cost" data-usage-cost aria-label="Tokens and API cost">
      <div className="usage-head">
        <h3>Tokens and API cost</h3>
        <span className="buttons">
          <button type="button" className={month ? "btn" : "btn primary"} aria-pressed={!month} onClick={() => setMonth(false)}>Last 30 days</button>
          <button type="button" className={month ? "btn primary" : "btn"} aria-pressed={month} onClick={() => setMonth(true)}>This month</button>
        </span>
      </div>
      {!rows.length ? <p>No tokens counted yet.</p> : (
        <>
          <ul>
            {rows.map((row) => (
              <li key={row.id} data-usage-row={row.model}>
                <span><b>{nameOf(row)}</b><small>{row.model || "Default model"}</small></span>
                <span className="usage-tokens">{shortTokens(row.tokensIn)} in · {shortTokens(row.tokensOut)} out</span>
                {row.onPlan ? <span className="usage-cost-cell">On your plan</span>
                  : <button type="button" className="link usage-cost-cell" title="Change the price per million tokens" onClick={() => setPricing(row.model)}>{row.cost === null ? "Set price" : priceText(row.cost)}</button>}
              </li>
            ))}
          </ul>
          <div className="usage-total"><b>Estimated API cost</b><b data-usage-total>{priceText(total)}</b></div>
          {rows.some((r) => !r.onPlan && r.cost === null) && <p>Not counting models without a price.</p>}
        </>
      )}
      <p>Counted on this device. The cost is an estimate from the price per million tokens: cached input is counted in full, and the provider's bill is what counts.</p>
      {pricing && <PriceEditor usage={usage} model={pricing} onClose={() => setPricing("")} />}
    </section>
  );
}

function PriceEditor({ usage, model, onClose }: { usage: UsageBook; model: string; onClose(): void }) {
  const price = priceOf(usage, model);
  const [input, setInput] = useState(price ? String(price.input) : "");
  const [output, setOutput] = useState(price ? String(price.output) : "");
  const [error, setError] = useState("");
  const save = async (next: { input: number; output: number } | null) => {
    if (await attempt(window.workforce.setPrice(model, next), setError)) onClose();
  };
  return (
    <Modal title={`Price of ${model}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (input.trim() && output.trim()) void save({ input: Number(input), output: Number(output) }); }}>
        <label>In, US$ per million tokens<input className="field" type="number" min="0" step="any" required autoFocus value={input} onChange={(e) => setInput(e.target.value)} /></label>
        <label>Out, US$ per million tokens<input className="field" type="number" min="0" step="any" required value={output} onChange={(e) => setOutput(e.target.value)} /></label>
        {error && <p className="run-error" role="alert">{error}</p>}
        <div className="buttons">
          <button type="submit" className="btn primary">Save</button>
          {usage.prices[model] && PRICES[model] && <button type="button" className="btn" onClick={() => void save(null)}>Use the app's price</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
