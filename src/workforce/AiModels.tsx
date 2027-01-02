// AI Providers (spec section 50): choose what powers the agents (a subscription or an API key), connect it,
// and pick its model. Picking a choice opens its own steps and its models; picking a model puts it in use.
import { UsageCost } from "./UsageCost";
import { Check, ExternalLink, KeyRound, BadgeCheck, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { WorkforceState } from "../../shared/bridge";
import { AI_OPTIONS, aiOption, modelsFor, optionInUse, optionState, optionToOpen, connectDefault, type AiOption, type AiSetup } from "../../shared/workforce/aiChoice";
import { providerInfo } from "../../shared/workforce/providers";
import { SUBSCRIPTIONS, runnerOf, runsOn, statusText, type SignInState, type RunnerKind, type SubscriptionKind } from "../../shared/workforce/subscriptions";
import { agentsOffModel } from "../../shared/workforce/team";
import { newAgentModel, type DefaultModel } from "../../shared/workforce/types";
import { isMac, secureStorage, thisComputer } from "../platform";
import { Modal, attempt, clock } from "./ui";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const modelLabel = (m: { provider: string; model: string }, runner = "api") => runsOn({ runner, model: m });
const terminal = isMac ? "Terminal" : "PowerShell";

/** "Use for all AI agents": every agent goes on the device's default model and on what new agents are powered by, after a yes. */
function ApplyAll({ state, onNote, onClose }: { state: WorkforceState; onNote(text: string): void; onClose(): void }) {
  const { team, device } = state;
  const model = newAgentModel(device.defaultModel), runner = runnerOf(device.defaultRunner);
  const label = modelLabel(model, runner);
  const agents = team.members.filter((m) => m.kind === "agent");
  const moving = agentsOffModel(team, model, runner);
  const from = [...moving.reduce((seen, m) => {
    const was = `${runsOn(m)}${m.model.effort ? ` (effort ${m.model.effort})` : ""}`;
    return seen.set(was, (seen.get(was) ?? 0) + 1);
  }, new Map<string, number>())].map(([was, n]) => `${n} on ${was}`).join(", ");
  return (
    <Modal title="Use this for all AI agents?" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const done = await attempt(window.workforce.edit({ type: "members.model", model: { provider: model.provider, model: model.model }, runner }), onNote);
        if (done) onNote(`${plural(moving.length, "AI agent")} now ${moving.length === 1 ? "uses" : "use"} ${label}.`);
        onClose();
      }}>
        <p data-apply-all-preview>
          {moving.length
            ? `This changes ${plural(moving.length, "AI agent")} to ${label}. Now: ${from}.${agents.length > moving.length ? ` ${agents.length - moving.length} already on it.` : ""} Each changed agent's effort goes back to the default. Humans are not changed.`
            : `All ${plural(agents.length, "AI agent")} already use ${label}. Nothing will change.`}
        </p>
        <footer>
          <span className="problem" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!moving.length}>Change {plural(moving.length, "agent")}</button>
        </footer>
      </form>
    </Modal>
  );
}

/** The program's own sign-in (spec section 64): its link, Codex's one-time code, or a box for the code of Claude's page. */
function SignIn({ kind, live, onClose }: { kind: SubscriptionKind; live: SignInState | null; onClose(): void }) {
  const info = SUBSCRIPTIONS[kind];
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const failed = live?.phase === "failed";
  const again = () => { setCode(""); setNote(""); setSent(false); void attempt(window.workforce.signInToSubscription(kind), setNote); };
  return (
    <Modal title={`Sign in with ${info.title}`} onClose={onClose}>
      <div className="sign-in" data-sign-in={kind} data-phase={live?.phase ?? "starting"}>
        {failed ? (
          <p className="problem" role="alert" data-sign-in-error>{live!.error}</p>
        ) : kind === "codex" ? (
          <>
            <p>Open the page and enter this code:</p>
            {live?.code ? (
              <div className="sign-in-code" data-sign-in-code={live.code} role="text" aria-label={`Code ${live.code.split("").join(" ")}`}>
                {[...live.code].map((c, i) => (c === "-" ? <i key={i} aria-hidden>–</i> : <b key={i} aria-hidden>{c}</b>))}
              </div>
            ) : <p role="status">Asking for a code…</p>}
          </>
        ) : (
          <p>{live?.url ? "Sign in in the browser window that opened." : "Opening the sign-in page…"}</p>
        )}
        {!failed && (
          <div className="buttons">
            <button type="button" className="btn" data-sign-in-open disabled={!live?.url} onClick={() => void window.planner.openLink(live!.url)}><ExternalLink size={14} />Open the sign-in page</button>
            {kind === "codex" && <button type="button" className="btn" disabled={!live?.code} onClick={() => void navigator.clipboard.writeText(live!.code).then(() => setNote("Code copied."))}>Copy code</button>}
          </div>
        )}
        {!failed && kind === "claude-code" && live?.url && (
          <form onSubmit={async (e) => {
            e.preventDefault();
            setNote("");
            if (await attempt(window.workforce.signInCodeForSubscription(code), setNote)) setSent(true);
          }}>
            <label className="stack">Paste the code, if the page shows one
              <span className="secret">
                <input className="field" autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
                <button className="btn primary" disabled={!code.trim() || sent}>Submit</button>
              </span>
            </label>
          </form>
        )}
        {note && <p role="status" data-sign-in-note>{note}</p>}
        {!failed && <p role="status">Waiting for you to authorize…</p>}
        {kind === "codex" && <small>If ChatGPT refuses the code, switch on device code sign-in in ChatGPT ▸ Settings ▸ Security, then try again.</small>}
        <footer>
          <span className="problem" />
          <button type="button" className="btn" onClick={onClose}>{failed ? "Close" : "Cancel"}</button>
          {failed && <button type="button" className="btn primary" onClick={again}>Try again</button>}
        </footer>
      </div>
    </Modal>
  );
}

/** Step 1 of a subscription: is the program there and signed in, and if not, the lines to run. */
function ConnectSubscription({ kind, state, onConnected }: { kind: SubscriptionKind; state: WorkforceState; onConnected(): void }) {
  const info = SUBSCRIPTIONS[kind], status = state.subscriptions[kind];
  const install = isMac ? info.install.mac : info.install.windows;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [signing, setSigning] = useState(false);
  const live = state.signIn?.kind === kind ? state.signIn : null;
  const signedIn = status.state === "ready" && !status.note;
  const start = () => { setSigning(true); setNote(""); void attempt(window.workforce.signInToSubscription(kind), setNote); };
  const stop = () => { setSigning(false); void window.workforce.cancelSignInToSubscription(); };
  useEffect(() => {
    if (!signing || live?.phase !== "done") return;
    stop();
    setNote("Signed in.");
    onConnected();
  }, [signing, live?.phase]);
  // Leaving the card ends a sign-in that is waiting.
  useEffect(() => () => void window.workforce.cancelSignInToSubscription(), []);
  const check = async () => {
    setBusy(true);
    setNote("Checking…");
    const now = await attempt(window.workforce.checkSubscriptions(), setNote);
    setBusy(false);
    if (!now) return;
    setNote(`Checked at ${clock(new Date().toISOString())}.`);
    if (now[kind].state === "ready" && status.state !== "ready") onConnected();
  };
  return (
    <div className="ai-connect" data-subscription={kind} data-state={status.state}>
      <p className={status.state === "ready" ? "ai-ok" : undefined} data-subscription-status>
        {status.state === "ready" && <Check size={15} />}{statusText(kind, status)}{status.state === "ready" ? `, through ${info.app} on ${thisComputer}. No API key is needed.` : ` on ${thisComputer}.`}
      </p>
      {status.note && <p>{status.note}</p>}
      {status.state !== "ready" && (
        <ol className="setup-steps">
          {status.state === "missing" && <li>Install {info.app}. In {terminal}, run <code>{install}</code>{kind === "codex" ? " (this needs Node.js)" : ""}, then open a new {terminal} window.</li>}
          <li>Sign in. In {terminal}, run <code>{info.signIn}</code> and sign in with the account that has your {kind === "codex" ? "ChatGPT plan" : "Claude plan"}.</li>
          <li>Press Check again.</li>
        </ol>
      )}
      <div className="buttons">
        {status.state !== "missing" && <button type="button" className={signedIn ? "btn" : "btn primary"} data-subscription-sign-in onClick={start}>{signedIn ? "Sign in again" : `Sign in with ${kind === "codex" ? "ChatGPT" : "Claude"}`}</button>}
        <button type="button" className="btn" data-check-subscriptions disabled={busy} onClick={() => void check()}><RefreshCw size={14} />Check again</button>
        <button type="button" className="link" aria-label={`About ${info.app}`} onClick={() => void window.planner.openLink(info.page)}>About {info.app}<ExternalLink size={13} /></button>
      </div>
      {note && <p role="status" data-subscriptions-note>{note}</p>}
      {signing && <SignIn kind={kind} live={live} onClose={stop} />}
      <p data-subscriptions-about>The agents' work counts towards the plan's usage limits. LahLah OPC only starts {info.app}: it never reads, stores or shows your sign-in. A phone runs the same agents with an API key.</p>
    </div>
  );
}

/** Step 1 of an API key: paste it and press Connect, which saves it and tries it in one go. */
function ConnectKey({ option, state, onModels, onConnected }: { option: AiOption; state: WorkforceState; onModels(ids: string[]): void; onConnected(): void }) {
  const info = providerInfo(option.provider)!;
  const saved = state.device.baseUrls[info.id] ?? "";
  const isSet = state.secrets.includes(`provider:${info.id}`);
  const [key, setKey] = useState("");
  const [changing, setChanging] = useState(false);
  const [url, setUrl] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [bad, setBad] = useState(false);
  const say = (text: string, wrong = false) => { setNote(text); setBad(wrong); };
  const saveUrl = async (value: string) => {
    setUrl(value);
    const ok = await attempt(window.workforce.setDevice({ baseUrls: { ...state.device.baseUrls, [info.id]: value } }), (m) => say(m, true));
    if (ok) say(value ? "Address saved." : "Using the default address.");
    return !!ok;
  };
  const test = async () => {
    setBusy(true);
    say("Testing the key…");
    const models = await attempt(window.workforce.loadModels(info.id), (m) => say(m, true));
    setBusy(false);
    if (!models) return false;
    onModels(models);
    say(`It works: ${plural(models.length, "model")} available.`);
    return true;
  };
  const connect = async () => {
    if (url !== saved && !(await saveUrl(url))) return;
    if (key.trim()) {
      if (!(await attempt(window.workforce.setSecret(`provider:${info.id}`, key.trim()), (m) => say(m, true)))) return;
      setKey("");
      setChanging(false);
    }
    if (await test()) onConnected();
  };
  const remove = async () => {
    if (await attempt(window.workforce.setSecret(`provider:${info.id}`, ""), (m) => say(m, true))) {
      setChanging(false);
      onModels([]);
      say("Key removed.");
    }
  };
  return (
    <form className="ai-connect" data-provider={info.id} onSubmit={(e) => { e.preventDefault(); void connect(); }}>
      {isSet && !changing ? (
        <>
          <p className="ai-ok" data-key-status><Check size={15} />Key set. It is in {secureStorage} and cannot be shown again.</p>
          <div className="buttons">
            <button type="button" className="btn" data-test-key disabled={busy} onClick={() => void test()}><RefreshCw size={14} />Test key</button>
            <button type="button" className="btn" onClick={() => setChanging(true)}>Change key</button>
            <button type="button" className="btn danger" onClick={() => void remove()}>Remove key</button>
          </div>
        </>
      ) : (
        <>
          <label className="stack">{info.label} API key
            <span className="secret">
              <input className="field" type="password" autoComplete="off" spellCheck={false} aria-label={`${info.label} API key`} placeholder="Paste your key" value={key} onChange={(e) => setKey(e.target.value)} />
              <button className="btn primary" data-connect disabled={busy || !key.trim()}>{busy ? "Connecting…" : "Connect"}</button>
              {changing && <button type="button" className="btn" onClick={() => { setChanging(false); setKey(""); }}>Cancel</button>}
            </span>
          </label>
          <p>
            {info.keyUrl && <button type="button" className="link" data-get-key aria-label={`Get a ${info.label} API key`} onClick={() => void window.planner.openLink(info.keyUrl!)}>Get a key<ExternalLink size={13} /></button>}
            {" "}The key is encrypted with {secureStorage} on {thisComputer}. It is never shown again, exported or put in the team file.
          </p>
        </>
      )}
      {note && <p role="status" className={bad ? "problem" : undefined} data-provider-note>{note}</p>}
      <details data-advanced>
        <summary>Advanced: address of the API{saved ? " (changed)" : ""}</summary>
        <label className="stack">Base URL
          <span className="secret">
            <input className="field" type="url" spellCheck={false} aria-label={`${info.label} base URL`} placeholder={info.baseUrl} value={url} onChange={(e) => setUrl(e.target.value.trim())} />
            <button type="button" className="btn" disabled={url === saved} onClick={() => void saveUrl(url)}>Save address</button>
            {info.alternatives?.map((a) => <button key={a.url} type="button" className="btn" onClick={() => void saveUrl(a.url)}>Use {a.label}</button>)}
            {saved && <button type="button" className="btn" onClick={() => void saveUrl("")}>Default</button>}
          </span>
          <small>Leave empty for {info.baseUrl}.</small>
        </label>
      </details>
    </form>
  );
}

/** Step 2: the models of the open choice. The built-in ones are cards; the rest are searched, or an id is typed. */
function ModelStep({ option, ready, loaded, loading, current, onPick }: { option: AiOption; ready: boolean; loaded: string[]; loading: boolean; current: string; onPick(id: string): void }) {
  const [typed, setTyped] = useState("");
  const { choices, more, own } = modelsFor(option.provider, loaded, typed);
  const known = choices.some((c) => c.id === current);
  const card = (id: string, label: string) => (
    <button key={id} type="button" role="radio" className="ai-model" data-model={id} aria-checked={current === id} disabled={!ready} onClick={() => onPick(id)}>
      <b>{label}</b>{label !== id && <small>{id}</small>}{current === id && <span className="ai-using"><Check size={13} />{ready ? "In use" : "Chosen"}</span>}
    </button>
  );
  return (
    <>
      <div className="ai-models" role="radiogroup" aria-label="Models">
        {choices.map((c) => card(c.id, c.label))}
        {current && !known && card(current, current)}
      </div>
      {ready && (
        <details className="ai-more" data-more-models open={choices.length === 0 || undefined}>
          <summary>{choices.length ? "Another model" : "Models"}{loaded.length ? ` (${more.length} more)` : ""}</summary>
          <input className="field" spellCheck={false} maxLength={200} aria-label="Search or type a model id" placeholder="Search, or type a model id" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {loading && <p role="status">Loading the models…</p>}
          <div className="ai-list">
            {own && <button type="button" data-model-typed onClick={() => { onPick(own); setTyped(""); }}>Use “{own}”</button>}
            {more.filter((id) => id !== current).slice(0, 60).map((id) => <button key={id} type="button" data-model={id} onClick={() => onPick(id)}>{id}</button>)}
          </div>
          {more.length > 60 && <p>Showing 60 of {more.length}. Type a part of the name to find the others.</p>}
        </details>
      )}
    </>
  );
}

export function AiModels({ state }: { state: WorkforceState }) {
  const { team, device, secrets, subscriptions } = state;
  const setup: AiSetup = { defaultRunner: device.defaultRunner, defaultModel: device.defaultModel, secrets, subscriptions };
  const inUse = optionInUse(setup), works = optionState(inUse, setup).ready;
  const [openId, setOpenId] = useState("");
  const option = openId ? aiOption(openId) : optionToOpen(setup);
  const { ready } = optionState(option, setup);
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState("");
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const cards = useRef<HTMLDivElement>(null);
  const model = newAgentModel(device.defaultModel), runner = runnerOf(device.defaultRunner);
  const label = modelLabel(model, runner);
  const agents = team.members.filter((m) => m.kind === "agent");
  const others = agentsOffModel(team, model, runner).length;

  const store = async (next: { defaultRunner: RunnerKind; defaultModel: DefaultModel }) => {
    if (await attempt(window.workforce.setDevice(next), setNote)) setNote(`New agents now run on ${modelLabel(next.defaultModel, next.defaultRunner)}.`);
  };
  const connected = () => {
    const now = option.runner === "api" ? setup : { ...setup, subscriptions: { ...subscriptions, [option.runner]: { state: "ready" as const } } };
    const next = connectDefault(option, now);
    if (next) void store(next);
  };
  const pick = (id: string) => { setOpenId(id); setNote(""); };
  // A key that is set brings its models by itself, once for each time the page is open.
  const wanted = option.runner === "api" && ready && !models[option.provider] ? option.provider : "";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    setLoading(wanted);
    void window.workforce.loadModels(wanted).then((r) => {
      if (!alive) return;
      setModels((m) => (m[wanted] ? m : { ...m, [wanted]: r.ok && r.value ? r.value : [] }));
      setLoading("");
    }, () => alive && setLoading(""));
    return () => { alive = false; setLoading(""); };
  }, [wanted]);
  const move = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (AI_OPTIONS.indexOf(option) + step + AI_OPTIONS.length) % AI_OPTIONS.length;
    pick(AI_OPTIONS[next].id);
    cards.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
  };

  return (
    <div className="ai" data-ai-models>
      <div className="card ai-now" data-default-model={`${model.provider}/${model.model}`} data-default-runner={runner} data-works={works}>
        <div>
          <small>New agents run on</small>
          <b data-default-note>{label}</b>
          <p>{works ? "Ready to work." : `Not connected yet. ${optionState(option, setup).ready && option !== inUse ? `${option.title} is ready on ${thisComputer}: choose its model below.` : "Choose one below and connect it."}`}</p>
        </div>
        <span className={works ? "ai-dot on" : "ai-dot"} aria-hidden />
        {works && others > 0 && <button type="button" className="btn" data-use-for-all onClick={() => setAsking(true)}>Use for all {plural(agents.length, "AI agent")}…</button>}
      </div>
      {note && <p role="status" className="ai-note" data-ai-note>{note}</p>}
      <UsageCost usage={state.usage} />

      <h2 id="ai-power">What powers your agents?</h2>
      <div className="ai-options" role="radiogroup" aria-labelledby="ai-power" ref={cards} onKeyDown={move}>
        {AI_OPTIONS.map((o) => {
          const s = optionState(o, setup);
          return (
            <button key={o.id} type="button" role="radio" className="ai-option" data-ai-option={o.id} data-ready={s.ready} aria-checked={o === option} tabIndex={o === option ? 0 : -1} onClick={() => pick(o.id)}>
              <span className="ai-mark" aria-hidden>{o.mark}<i>{o.runner === "api" ? <KeyRound size={10} /> : <BadgeCheck size={11} />}</i></span>
              <span className="ai-words"><b>{o.title}</b><small>{o.about}</small></span>
              <span className={s.ready ? "ai-state on" : "ai-state"} data-ai-state>{o === inUse && s.ready ? "In use" : s.text}</span>
            </button>
          );
        })}
      </div>

      <div className="card ai-open" data-ai-open={option.id} key={option.id}>
        <section aria-label="Connect">
          <h3><span className={ready ? "ai-step done" : "ai-step"}>{ready ? <Check size={13} /> : 1}</span>Connect your {option.title}</h3>
          {option.runner === "api"
            ? <ConnectKey option={option} state={state} onModels={(ids) => setModels((m) => ({ ...m, [option.provider]: ids }))} onConnected={connected} />
            : <ConnectSubscription kind={option.runner} state={state} onConnected={connected} />}
        </section>
        <section aria-label="Choose a model" data-model-step>
          <h3><span className={option === inUse && ready ? "ai-step done" : "ai-step"}>{option === inUse && ready ? <Check size={13} /> : 2}</span>Choose a model</h3>
          <p>{ready ? "Press a model to use it for new agents. Each agent can have its own in its editor." : `Connect your ${option.title} first, then press the model you want.`}</p>
          <ModelStep option={option} ready={ready} loaded={models[option.provider] ?? []} loading={loading === option.provider} current={option === inUse ? model.model : ""}
            onPick={(id) => void store({ defaultRunner: option.runner, defaultModel: { provider: option.provider, model: id } })} />
        </section>
      </div>
      {asking && <ApplyAll state={state} onNote={setNote} onClose={() => setAsking(false)} />}
    </div>
  );
}
