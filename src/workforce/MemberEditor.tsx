// The member editor. An agent's is in five groups, as tabs (spec section 61): identity, persona, system prompt, style and voice; model, tools, skills, knowledge base, the agent's own memory and skills, schedules, webhooks and contact. On the CEO: the handbook.
import { isAccount } from "../../shared/workforce/accounts";
import { takesAccount } from "../../shared/workforce/agentAccounts";
import { placeOf, put, type ListName, type Place } from "../../shared/workforce/allowList";
import { readyToAdd, type GalleryItem } from "../../shared/workforce/gallery";
import { LIBRARY } from "../../shared/workforce/library";
import { SUBSCRIPTIONS, SUBSCRIPTION_KINDS, notReady, runnerOf, subscriptionOf, type RunnerKind } from "../../shared/workforce/subscriptions";
import { AgentChannels, GroupTabs, Providers, SharedMemory, Usage } from "./AgentPage";
import { AvatarPick } from "./AvatarPick";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { WorkforceState } from "../../shared/bridge";
import { PROVIDERS, providerInfo } from "../../shared/workforce/providers";
import { isProgram } from "../../shared/workforce/program";
import { learntLine } from "../../shared/workforce/memoryTidy";
import { MEMORY_SWITCH, MEMORY_SWITCH_HINT } from "../../shared/workforce/agentsFile";
import { NO_VOICE, STYLES, VOICES, styleOf, type AgentGroup } from "../../shared/workforce/style";
import { ceoOf, groupOf, groupsOf, isOutside, memberProblem, newConnector, newKnowledge, newSchedule, newSkill, newWebhook } from "../../shared/workforce/team";
import { departmentOf, departments } from "../../shared/workforce/teams";
import { KNOWLEDGE_MAX, KNOWLEDGE_TEXT_MAX, KNOWLEDGE_TITLE_MAX } from "../../shared/workforce/knowledge";
import { EFFORTS, RESPONSIBILITIES_MAX, defaultModel, iso, modelChoices, type Connector, type Knowledge, type Member, type ProviderId, type Schedule, type Webhook } from "../../shared/workforce/types";
import { AgentAccount } from "./AgentAccount";
import { AddRow, AllowRow } from "./AllowRow";
import { ACCOUNT_CONNECTORS_HINT, ACCOUNT_CONNECTORS_SWITCH, DEFAULT_TAG, isDefault } from "../../shared/workforce/defaults";
import { LearnedSkills, Memory } from "./Memory";
import { AgentMemoryRules } from "./MemoryRules";
import { ScheduleFields, toggled } from "./ScheduleFields";
import { thisComputer } from "../platform";
import { ConfirmButton } from "./ConfirmButton";
import { OutsideFields } from "./A2A";
import { OnboardingPill, beingOnboarded } from "./Onboarding";
import { MissedBanner, RetrainingField } from "./Retraining";
import { Modal, SecretInput, Seg, Toggle, attempt, isCoordinator, randomSecret, useShell } from "./ui";

const EVENTS: [string, string][] = [["run.succeeded", "A run succeeds"], ["run.failed", "A run fails"]];

export function MemberEditor({ member, isNew, state, group: first = "who", onClose }: { member: Member; isNew: boolean; state: WorkforceState; /** The group an agent's page opens on. */ group?: AgentGroup; onClose(): void }) {
  const { team, device } = state;
  const shell = useShell();
  // An agent is never at the top of the chart: a new one starts under the CEO (spec section 16).
  const ceo = ceoOf(team);
  const [draft, setDraft] = useState(() => (member.kind === "agent" && member.managerId === null && ceo ? { ...member, managerId: ceo.id } : member));
  const [lead, setLead] = useState(isCoordinator(team, member) && team.coordinatorId === member.id);
  const [models, setModels] = useState<string[]>([]);
  const [modelNote, setModelNote] = useState("");
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [dropped, setDropped] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [soulNote, setSoulNote] = useState("");
  const [textNote, setTextNote] = useState("");
  const [promptNote, setPromptNote] = useState("");
  const [group, setGroup] = useState<AgentGroup>(first);
  const choices = modelChoices(draft.model.provider);
  const importSoul = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 64_000) return setSoulNote("That file is over 64 KB. A soul.md is a page or two of text.");
    try {
      set({ soul: (await file.text()).slice(0, 8000) });
      setSoulNote(`Loaded ${file.name}. Save to keep it.`);
    } catch {
      setSoulNote("That file could not be read.");
    }
  };
  const exportSoul = async () => {
    const file = await attempt(window.workforce.exportSoul(draft.name, draft.soul ?? ""), setSoulNote);
    if (typeof file === "string") setSoulNote(`Saved ${file}`);
  };
  const importPrompt = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 64_000) return setPromptNote("That file is over 64 KB. An instruction.md is a page or two of text.");
    try {
      set({ systemPrompt: (await file.text()).slice(0, 20000) });
      setPromptNote(`Loaded ${file.name}. Save to keep it.`);
    } catch {
      setPromptNote("That file could not be read.");
    }
  };
  const exportPrompt = async () => {
    const file = await attempt(window.workforce.exportInstruction(draft.name, draft.systemPrompt), setPromptNote);
    if (typeof file === "string") setPromptNote(`Saved ${file}`);
  };
  const knowledge = draft.knowledge ?? [];
  const setText = (id: string, patch: Partial<Knowledge>) => set({ knowledge: knowledge.map((k) => (k.id === id ? { ...k, ...patch, updatedAt: iso() } : k)) });
  const addFiles = async (files: File[]) => {
    const added: Knowledge[] = [], notes: string[] = [];
    for (const file of files.slice(0, KNOWLEDGE_MAX - knowledge.length)) {
      const text = file.size > 2_000_000 ? null : await file.text().catch(() => null);
      if (text === null || text.includes("\0")) notes.push(`${file.name} is not a text file, or is too large.`);
      else if (!text.trim()) notes.push(`${file.name} is empty.`);
      else {
        added.push(newKnowledge(file.name.replace(/\.(txt|md|markdown)$/i, ""), text.slice(0, KNOWLEDGE_TEXT_MAX)));
        if (text.length > KNOWLEDGE_TEXT_MAX) notes.push(`${file.name} is long: only its first ${KNOWLEDGE_TEXT_MAX.toLocaleString()} characters were added.`);
      }
    }
    if (files.length > KNOWLEDGE_MAX - knowledge.length) notes.push(`An agent can have ${KNOWLEDGE_MAX} texts.`);
    setDraft((d) => ({ ...d, knowledge: [...(d.knowledge ?? []), ...added] }));
    setTextNote([...(added.length ? [`Added ${added.map((k) => k.title).join(", ")}. Save to keep it.`] : []), ...notes].join(" "));
  };
  const set = (patch: Partial<Member>) => setDraft((d) => ({ ...d, ...patch }));
  const agent = draft.kind === "agent";
  /** Whether a part of the page is out of sight: an agent's page shows one group at a time. A person's shows everything. */
  const away = (g: AgentGroup) => agent && group !== g;
  const claude = draft.model.provider === "anthropic";
  const runner = runnerOf(draft.runner), onSub = subscriptionOf(runner);
  const groups = groupsOf(team, draft.kind);
  /** The department it gets from its managers when it has none of its own. */
  const boss = team.members.find((m) => m.id === draft.managerId);
  const above = boss && departmentOf(team, { ...draft, department: "" });
  const others = team.members.filter((m) => m.id !== draft.id);
  const setSchedule = (id: string, patch: Partial<Schedule>) => set({ schedules: draft.schedules.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const setWebhook = (id: string, patch: Partial<Webhook>) => set({ webhooks: draft.webhooks.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
  const hasSecret = (id: string) => state.secrets.includes(`webhook:${id}`) && !dropped.includes(id);

  // Spec section 54: everything there is to choose stands here, not only what the company already added.
  const [adding, setAdding] = useState(false);
  const ready = readyToAdd(team.connectors);
  const library = LIBRARY.filter((l) => !team.skills.some((s) => s.source === "library" && s.name === l.name));
  /** Adds a ready-made connector to the company at once, and gives it to this agent. */
  const addConnector = async (item: GalleryItem) => {
    setAdding(true);
    try {
      const connector = { ...newConnector(), name: item.name, url: item.url };
      if (!(await attempt(window.workforce.edit({ type: "connector.save", connector }), setError))) return;
      // A ready-made program comes with its command, as on the Connectors page.
      if (item.connect === "program" && item.command) await attempt(window.workforce.setProgram(connector.id, item.command), setError);
      setDraft((d) => ({ ...d, ...put(d, "connectorIds", connector.id, "on") }));
    } finally {
      setAdding(false);
    }
  };
  /** Adds a skill of the library to the company at once, and gives it to this agent. */
  const addSkill = async ({ id: _id, ...text }: (typeof LIBRARY)[number]) => {
    setAdding(true);
    try {
      const skill = { ...newSkill(), ...text, source: "library" as const };
      if (await attempt(window.workforce.edit({ type: "skill.save", skill }), setError)) setDraft((d) => ({ ...d, ...put(d, "skillIds", skill.id, "on") }));
    } finally {
      setAdding(false);
    }
  };
  // Spec section 56: the allow list, each entry switched on or off, and what is not on it.
  const move = (list: ListName, id: string, to: Place) => setDraft((d) => ({ ...d, ...put(d, list, id, to) }));
  const tools: { list: ListName; id: string; label: string; hint: string; place: Place; connector?: Connector }[] = [
    ...([["planner", "Planner", "Read the planner and add tasks and appointments."], ["board", "Board", "Read, add and update Kanban cards."]] as const).map(([id, label, hint]) => ({ list: "builtinTools" as const, id, label, hint, place: placeOf(draft, "builtinTools", id) })),
    ...team.connectors.map((c) => ({
      list: "connectorIds" as const, id: c.id, label: c.name, place: placeOf(draft, "connectorIds", c.id), connector: c,
      hint: c.enabled ? (isProgram(c.url) ? `A program on ${thisComputer}.` : isAccount(c.url) ? "From an AI account: for agents on a Claude or OpenAI subscription." : c.url) : "This connector is switched off for the whole company.",
    })),
  ];
  const skills = team.skills.map((skill) => ({ skill, place: placeOf(draft, "skillIds", skill.id) })).filter(({ skill, place }) => place !== "gone" || !skill.learnedBy);
  const setAccount = (connectorId: string, name: string | undefined) => setDraft((d) => {
    const { [connectorId]: _old, ...rest } = d.accounts ?? {};
    return { ...d, accounts: name === undefined ? rest : { ...rest, [connectorId]: name } };
  });

  const loadModels = async () => {
    setModelNote("Loading…");
    const list = await attempt(window.workforce.loadModels(draft.model.provider), setModelNote);
    if (list) {
      setModels(list);
      setModelNote(`${list.length} models loaded. Pick one from the list or type an id.`);
    }
  };

  /** The agent as saved: its onboarding works on this one, not on the draft (spec section 29). */
  const stored = isNew ? undefined : team.members.find((m) => m.id === member.id && m.kind === "agent" && !isOutside(m));
  const onboard = async () => {
    if (await shell.consent()) await attempt(window.workforce.onboard(member.id), setError);
  };

  const retrain = async () => {
    if (await shell.consent()) await attempt(window.workforce.retrain(member.id), setError);
  };

  const save = async () => {
    const problem = memberProblem(draft);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      if (!(await attempt(window.workforce.edit({ type: "member.save", member: draft }), setError))) return;
      const wasLead = team.coordinatorId === draft.id;
      if (agent && lead !== wasLead && !(await attempt(window.workforce.edit({ type: "settings", patch: { coordinatorId: lead ? draft.id : null } }), setError))) return;
      // Secrets go in after the member, so each one belongs to a webhook that exists.
      for (const w of draft.webhooks) {
        const value = secrets[w.id]?.trim();
        if (value) {
          if (!(await attempt(window.workforce.setSecret(`webhook:${w.id}`, value), setError))) return;
        } else if (dropped.includes(w.id)) await attempt(window.workforce.setSecret(`webhook:${w.id}`, ""), setError);
      }
      const token = draft.a2a ? secrets.a2a?.trim() : undefined;
      if (token || ((dropped.includes("a2a") || !draft.a2a) && state.secrets.includes(`a2a:${draft.id}`))) {
        if (!(await attempt(window.workforce.setSecret(`a2a:${draft.id}`, token ?? ""), setError))) return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={isNew ? (agent ? "New agent" : "New human") : `Edit ${member.name}`} wide onClose={onClose}>
      <form className="editor" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {agent && stored && <MissedBanner member={stored} team={team} runs={state.runs} onRetrain={() => void retrain()} />}
        {agent && <GroupTabs group={group} onPick={setGroup} />}
        <fieldset hidden={away("who")}>
          <legend>Identity</legend>
          <div className="pair">
            <label>Name<input className="field" autoFocus maxLength={80} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>Role<input className="field" maxLength={120} placeholder="e.g. Researcher" value={draft.role} onChange={(e) => set({ role: e.target.value })} /></label>
          </div>
          {agent && draft.badge && <div className="setting" data-badge={draft.badge}><span>Badge ID<small>The number of this agent in the company. It is never given to another agent.</small></span><b>{draft.badge}</b></div>}
          <AvatarPick team={team} member={draft} onPick={set} />
          <label>Responsibilities<textarea className="field" rows={3} maxLength={RESPONSIBILITIES_MAX} placeholder={agent ? "What this agent answers for, one per line." : "What this person answers for, one per line."} value={draft.responsibilities ?? ""} onChange={(e) => set({ responsibilities: e.target.value })} /></label>
          <div className="pair">
            <label>Kind<Seg label="Kind" value={draft.kind} options={[["agent", "AI agent"], ["human", "Human"]]} onPick={(kind) => set({ kind, groupId: undefined, avatar: undefined, photo: undefined })} /></label>
            <label>Reports to
              <select className="field" value={draft.managerId ?? ""} onChange={(e) => set({ managerId: e.target.value || null })}>
                {(!agent || !team.members.some((m) => m.kind === "human" && m.id !== draft.id)) && <option value="">{agent ? "The CEO" : "No one (top of the chart)"}</option>}
                {others.map((m) => <option key={m.id} value={m.id}>{m.name}{m.role ? `, ${m.role}` : ""}</option>)}
              </select>
            </label>
          </div>
          <div className="pair">
            <label>Department
              <input className="field" list="departments" maxLength={80} placeholder={above ? `${above}, as the manager` : "e.g. Marketing"} value={draft.department ?? ""} onChange={(e) => set({ department: e.target.value })} />
              <datalist id="departments">{departments(team).map((d) => <option key={d} value={d} />)}</datalist>
              <small>Everyone in a department is a team. Left empty, it is the manager's.</small>
            </label>
            {!agent && (
              <label>Also in
                <input className="field" maxLength={200} placeholder="Other departments, with commas" value={(draft.alsoIn ?? []).join(",")} onChange={(e) => set({ alsoIn: e.target.value ? e.target.value.split(",") : [] })} />
              </label>
            )}
            {groups.length > 0 && (
              <label>Group
                <select className="field" value={groupOf(team, draft)?.id ?? ""} onChange={(e) => set({ groupId: e.target.value || undefined })}>
                  <option value="">No group</option>
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <Toggle label="Enabled" hint="A member that is off takes no tasks and runs no schedules." checked={draft.enabled} onChange={(enabled) => set({ enabled })} />
          {agent && <Toggle label="Coordinator" hint="Takes tasks in Hub & Spoke and triages the Kanban board." checked={lead} onChange={setLead} />}
          {agent && stored && (
            <div className="buttons" data-editor-onboarding>
              <button type="button" className="btn" disabled={!stored.enabled || beingOnboarded(state.runs, stored.id)} title={stored.enabled ? "It reads the company, then confirms" : "A stopped agent takes no work"} onClick={() => void onboard()}>{stored.onboardedAt ? "Onboard again" : "Start onboarding"}</button>
              <OnboardingPill member={stored} team={team} runs={state.runs} />
            </div>
          )}
          {agent && stored && <RetrainingField member={stored} team={team} runs={state.runs} onRetrain={() => void retrain()} />}
        </fieldset>

        {agent && (
          <>
            <fieldset data-soul hidden={away("who")}>
              <legend>Persona</legend>
              <label>soul.md<textarea className="field" rows={6} maxLength={8000} aria-label="Soul" placeholder={"# " + (draft.name || "Agent") + "\n\nWho I am, what I value, how I speak, what I will not do."} value={draft.soul ?? ""} onChange={(e) => set({ soul: e.target.value })} />
                <small>Who this agent is: its character, values and voice. Kept as its soul.md.</small>
              </label>
              <div className="buttons">
                <label className="btn">Import soul.md…<input type="file" accept=".md,.txt,text/markdown,text/plain" hidden onChange={(e) => { void importSoul(e.target.files?.[0]); e.target.value = ""; }} /></label>
                <button type="button" className="btn" disabled={!draft.soul?.trim()} onClick={() => void exportSoul()}>Export soul.md…</button>
              </div>
              {soulNote && <p role="status">{soulNote}</p>}
            </fieldset>

            <fieldset data-system-prompt hidden={away("who")}>
              <legend>System prompt</legend>
              <label>instruction.md<textarea className="field" rows={5} maxLength={20000} aria-label="System prompt" placeholder="What this agent does and how it should work." value={draft.systemPrompt} onChange={(e) => set({ systemPrompt: e.target.value })} /></label>
              <div className="buttons">
                <label className="btn">Import instruction.md…<input type="file" accept=".md,.txt,text/markdown,text/plain" hidden onChange={(e) => { void importPrompt(e.target.files?.[0]); e.target.value = ""; }} /></label>
                <button type="button" className="btn" disabled={!draft.systemPrompt.trim()} onClick={() => void exportPrompt()}>Export instruction.md…</button>
              </div>
              {promptNote && <p role="status">{promptNote}</p>}
            </fieldset>

            <fieldset data-manner hidden={away("who")}>
              <legend>Conversational style and voice</legend>
              <div className="pair">
                <label>Conversational style
                  <select className="field" aria-label="Conversational style" value={styleOf(draft.style)} onChange={(e) => set({ style: e.target.value === "default" ? undefined : e.target.value })}>
                    {STYLES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                  </select>
                </label>
                <label>Voice
                  <select className="field" aria-label="Voice" value={draft.voice ?? ""} onChange={(e) => set({ voice: e.target.value || undefined })}>
                    <option value="">{NO_VOICE}</option>
                    {VOICES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                    {draft.voice && !VOICES.some(([id]) => id === draft.voice) && <option value={draft.voice}>{draft.voice}</option>}
                  </select>
                </label>
              </div>
              <small>The style changes the agent's wording only: facts, figures and what a task asks it to write stay exact. The voice is saved with the agent; it changes nothing in a task.</small>
            </fieldset>

            <fieldset data-model-choice hidden={away("think")}>
              <legend>Model</legend>
              <label>Powered by
                <select className="field" aria-label="Powered by" value={draft.a2a ? "a2a" : runner} onChange={(e) => {
                  if (e.target.value === "a2a") return set({ runner: "api", a2a: { url: "" } });
                  const to = e.target.value as RunnerKind, info = subscriptionOf(to);
                  setModels([]);
                  setModelNote("");
                  // A subscription knows the models of its own provider only.
                  set({ runner: to, a2a: undefined, ...(info && draft.model.provider !== info.provider ? { model: { provider: info.provider, model: defaultModel(info.provider), effort: "" } } : {}) });
                }}>
                  <option value="api">API key</option>
                  {SUBSCRIPTION_KINDS.map((kind) => {
                    const why = notReady(kind, state.subscriptions[kind]);
                    return <option key={kind} value={kind} disabled={!!why && kind !== runner}>{SUBSCRIPTIONS[kind].title}{why ? ` (not ready on ${thisComputer})` : ""}</option>;
                  })}
                  <option value="a2a">Outside agent (A2A)</option>
                </select>
                {draft.a2a ? null : onSub
                  ? <small data-runs-on-note>{notReady(onSub.kind, state.subscriptions[onSub.kind]) || `${draft.name.trim() || "This agent"} works through ${onSub.app} on ${thisComputer}, on your ${onSub.title.toLowerCase()}: no API key is needed, and its work counts towards that plan's limits.`} On a phone it runs on the model below with an API key.</small>
                  : SUBSCRIPTION_KINDS.every((kind) => notReady(kind, state.subscriptions[kind])) && <small data-runs-on-note>To use a Claude or OpenAI subscription instead, set it up in AI Providers.</small>}
              </label>
              {draft.a2a && <OutsideFields draft={draft} onUrl={(url) => set({ a2a: { ...draft.a2a, url } })} isSet={state.secrets.includes(`a2a:${draft.id}`) && !dropped.includes("a2a")}
                token={secrets.a2a ?? ""} onToken={(v) => setSecrets({ ...secrets, a2a: v })} onRemove={() => setDropped([...dropped, "a2a"])} />}
              <div className="pair" hidden={!!draft.a2a}>
                {!onSub && <label>Provider
                  <select className="field" value={draft.model.provider} onChange={(e) => {
                    const provider = e.target.value as ProviderId;
                    setModels([]);
                    setModelNote("");
                    // Keep an id the new provider also lists; else its default (empty when it has no built-in choices).
                    const keep = modelChoices(provider).some((c) => c.id === draft.model.model);
                    set({ model: { provider, model: keep ? draft.model.model : defaultModel(provider), effort: "" } });
                  }}>
                    {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    {!providerInfo(draft.model.provider) && <option value={draft.model.provider}>{draft.model.provider} (not supported here)</option>}
                  </select>
                </label>}
                <label>Model
                  <span className="secret">
                    <input className="field" list="model-ids" spellCheck={false} maxLength={200} placeholder={defaultModel(draft.model.provider) || "Type a model id or load the list"}
                      value={draft.model.model} onChange={(e) => set({ model: { ...draft.model, model: e.target.value.trim() } })} />
                    {!onSub && <button type="button" className="btn" onClick={() => void loadModels()}>Load models</button>}
                  </span>
                  <datalist id="model-ids">
                    {[...new Set([...choices.map((c) => c.id), ...models])].map((id) => <option key={id} value={id} />)}
                  </datalist>
                </label>
              </div>
              {!draft.a2a && choices.length > 0 && (
                <div className="days" role="group" aria-label="Model choices">
                  {choices.map((c) => <button key={c.id} type="button" title={c.id} aria-pressed={draft.model.model === c.id} onClick={() => set({ model: { ...draft.model, model: c.id } })}>{c.label}</button>)}
                </div>
              )}
              {modelNote && <p role="status">{modelNote}</p>}
              {claude && !draft.a2a && (
                <label>Effort
                  <select className="field narrow" value={draft.model.effort} onChange={(e) => set({ model: { ...draft.model, effort: e.target.value } })}>
                    {EFFORTS.map((x) => <option key={x} value={x}>{x || "Default (not sent)"}</option>)}
                  </select>
                </label>
              )}
            </fieldset>

            <fieldset data-account-connectors hidden={away("capabilities")}>
              <Toggle label={ACCOUNT_CONNECTORS_SWITCH} hint={ACCOUNT_CONNECTORS_HINT} checked={draft.accountConnectorsOff !== true} onChange={(on) => set({ accountConnectorsOff: on ? undefined : true })} />
            </fieldset>

            <fieldset data-tools hidden={away("capabilities")}>
              <legend>Connected tools</legend>
              <p>The allow list of this agent. It has the tools that are on this list and switched on, and no others. A tool that is switched off keeps its place and its account.</p>
              {tools.filter((t) => t.place !== "gone").map((t) => (
                <AllowRow key={t.id} label={t.label} hint={t.hint} on={t.place === "on"} onSwitch={(on) => move(t.list, t.id, on ? "on" : "off")}
                  tag={isDefault(team, t.list, t.id) ? DEFAULT_TAG : undefined} onRemove={isDefault(team, t.list, t.id) ? undefined : () => { move(t.list, t.id, "gone"); setAccount(t.id, undefined); }}>
                  {t.connector && t.place === "on" && takesAccount(t.connector) && (
                    <AgentAccount state={state} connector={t.connector} memberId={draft.id} saved={!isNew} account={draft.accounts?.[t.id]} onAccount={(name) => setAccount(t.id, name)} />
                  )}
                </AllowRow>
              ))}
              {tools.every((t) => t.place === "gone") && <p className="hint">No tools on the list. This agent can only use its memory and hand work over.</p>}
              <details className="sub" data-add-tools>
                <summary><b>Add to the list</b> <small>{tools.filter((t) => t.place === "gone").length + ready.length} more</small></summary>
                {tools.filter((t) => t.place === "gone").map((t) => <AddRow key={t.id} label={t.label} hint={t.hint} onAdd={() => move(t.list, t.id, "on")} />)}
                {ready.length > 0 && (
                  <>
                    <h3>Ready to add</h3>
                    <p>Adding one gives it to the company at once, and to this agent.</p>
                    {ready.map((item) => <AddRow key={item.id} label={item.name} hint={item.about} disabled={adding} onAdd={() => void addConnector(item)} />)}
                  </>
                )}
                <p>Any other MCP server or program is added under Plugins ▸ Connectors.</p>
              </details>
            </fieldset>

            <fieldset data-skills hidden={away("capabilities")}>
              <legend>Skills</legend>
              <p>The allow list of this agent's skills. It has the ones that are on this list and switched on.</p>
              {skills.filter((s) => s.place !== "gone").map(({ skill, place }) => (
                <AllowRow key={skill.id} label={skill.name} hint={skill.learnedBy === draft.id ? `It learned this one itself. ${skill.description}` : skill.description} on={place === "on"}
                  onSwitch={(on) => move("skillIds", skill.id, on ? "on" : "off")} tag={isDefault(team, "skillIds", skill.id) ? DEFAULT_TAG : undefined}
                  onRemove={skill.learnedBy === draft.id || isDefault(team, "skillIds", skill.id) ? undefined : () => move("skillIds", skill.id, "gone")} />
              ))}
              {skills.every((s) => s.place === "gone") && <p className="hint">No skills on the list.</p>}
              <details className="sub" data-add-skills>
                <summary><b>Add to the list</b> <small>{skills.filter((s) => s.place === "gone").length + library.length} more</small></summary>
                {skills.filter((s) => s.place === "gone").map(({ skill }) => <AddRow key={skill.id} label={skill.name} hint={skill.description} onAdd={() => move("skillIds", skill.id, "on")} />)}
                {library.length > 0 && (
                  <>
                    <h3>From the library</h3>
                    <p>Adding one gives it to the company at once, and to this agent.</p>
                    {library.map((l) => <AddRow key={l.id} label={l.name} hint={l.description} disabled={adding} onAdd={() => void addSkill(l)} />)}
                  </>
                )}
                <p>Write a skill of your own, or import a skill folder, under Plugins ▸ Skills.</p>
              </details>
            </fieldset>

            <fieldset data-memory-switch hidden={away("memory")}>
              <legend>Memory</legend>
              <Toggle label={MEMORY_SWITCH} hint={MEMORY_SWITCH_HINT} checked={draft.memoryOff !== true} onChange={(on) => set({ memoryOff: on ? undefined : true })} />
            </fieldset>

            <fieldset data-learns hidden={away("memory")}>
              <legend>Learns from its work</legend>
              <Toggle label="Learns from its work" hint="After a task it looks back once and improves its memory and skills. That is one more model call." checked={draft.learns !== false} onChange={(on) => set({ learns: on ? undefined : false })} />
              <p data-learnt>{learntLine(team, team.members.find((m) => m.id === member.id) ?? member)}</p>
              {!isNew && <LearnedSkills team={team} member={member} />}
            </fieldset>

            <fieldset data-memory data-own hidden={away("memory")}>
              <legend>Agent memory</legend>
              <p>What belongs to this agent alone: what it remembers from its work and from what you told it.</p>
              {isNew ? <p>Save this agent first. Then it keeps its memory here between tasks, and you can add to it.</p> : (
                <>
                  <Memory team={team} keeper={member.id} />
                  <AgentMemoryRules team={team} member={team.members.find((m) => m.id === member.id) ?? member} />
                </>
              )}
            </fieldset>

            <div className="group" hidden={away("memory")}><SharedMemory team={team} member={draft} /></div>

            <fieldset data-knowledge hidden={away("think")}>
              <legend>Knowledge base</legend>
              <p>Texts you give this agent to look things up in, such as a price list or a policy. It sees the titles and opens or searches a text when it needs it. Agent memory, under Memory, is what the agent noted itself.</p>
              {knowledge.map((k) => (
                <details key={k.id} className="sub" open={!k.text} data-text={k.title}>
                  <summary><b className="clip">{k.title || "New note"}</b>{" "}<small>{k.text.length.toLocaleString()} characters</small></summary>
                  <label>Title<input className="field" maxLength={KNOWLEDGE_TITLE_MAX} value={k.title} onChange={(e) => setText(k.id, { title: e.target.value })} /></label>
                  <label>Text<textarea className="field" rows={6} maxLength={KNOWLEDGE_TEXT_MAX} value={k.text} onChange={(e) => setText(k.id, { text: e.target.value })} /></label>
                  <div className="buttons"><button type="button" className="btn" onClick={() => set({ knowledge: knowledge.filter((x) => x.id !== k.id) })}>Remove</button></div>
                </details>
              ))}
              {knowledge.length < KNOWLEDGE_MAX && (
                <div className="buttons">
                  <button type="button" className="btn" onClick={() => set({ knowledge: [...knowledge, newKnowledge()] })}>Add note</button>
                  <label className="btn">Add a text file…<input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} /></label>
                </div>
              )}
              {textNote && <p role="status">{textNote}</p>}
            </fieldset>

            <div className="group" hidden={away("think")}>
              {!isNew && <Usage state={state} member={member} />}
              <Providers state={state} />
            </div>

            <div className="group" hidden={away("channels")}><AgentChannels state={state} member={member} /></div>

            <fieldset data-schedules hidden={away("routines")}>
              <legend>Schedules</legend>
              <p>What this agent does on its own, and when. All of them are in one list under Routines ▸ Scheduled Jobs.</p>
              {draft.schedules.map((s) => (
                <ScheduleFields key={s.id} schedule={s} team={team} onChange={(patch) => setSchedule(s.id, patch)} onRemove={() => set({ schedules: draft.schedules.filter((x) => x.id !== s.id) })} />
              ))}
              <button type="button" className="btn" onClick={() => set({ schedules: [...draft.schedules, newSchedule()] })}>Add schedule</button>
            </fieldset>

            <fieldset data-webhooks hidden={away("channels")}>
              <legend>Webhooks</legend>
              {draft.webhooks.map((w) => (
                <div key={w.id} className="sub" data-webhook={w.direction}>
                  <div className="sub-head">
                    <span className="tag">{w.direction === "out" ? "Outgoing" : "Incoming"}</span>
                    <input className="field" aria-label="Webhook name" placeholder={w.direction === "out" ? "Name, e.g. Tell Slack" : "Name, e.g. From my form"} maxLength={80} value={w.name} onChange={(e) => setWebhook(w.id, { name: e.target.value })} />
                    <Toggle label="On" checked={w.enabled} onChange={(enabled) => setWebhook(w.id, { enabled })} />
                    <button type="button" className="icon" aria-label="Remove webhook" title="Remove" onClick={() => set({ webhooks: draft.webhooks.filter((x) => x.id !== w.id) })}><Trash2 size={15} /></button>
                  </div>
                  {w.direction === "out" ? (
                    <>
                      <label>Send to<input className="field" type="url" spellCheck={false} placeholder="https://…" value={w.url} onChange={(e) => setWebhook(w.id, { url: e.target.value.trim() })} /></label>
                      <div className="days" role="group" aria-label="Events">
                        {EVENTS.map(([id, name]) => <button key={id} type="button" aria-pressed={w.events.includes(id)} onClick={() => setWebhook(w.id, { events: toggled(w.events, id, !w.events.includes(id)) })}>{name}</button>)}
                      </div>
                    </>
                  ) : (
                    <>
                      <label>Instructions put before the incoming text<textarea className="field" rows={2} maxLength={8000} value={w.prompt} onChange={(e) => setWebhook(w.id, { prompt: e.target.value })} /></label>
                      <label>Address ({thisComputer} only)
                        <span className="secret">
                          <input className="field" readOnly aria-label="Incoming webhook address" value={`http://127.0.0.1:${device.incoming.port}/hooks/${w.id}`} onFocus={(e) => e.target.select()} />
                          <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(`http://127.0.0.1:${device.incoming.port}/hooks/${w.id}`)}>Copy</button>
                        </span>
                        <small>POST to it with the header “Authorization: Bearer” and the secret. {state.listener.running ? "The listener is on." : "The listener is off: turn it on in Company Setting ▸ Agents."}</small>
                      </label>
                    </>
                  )}
                  <SecretInput label={w.direction === "out" ? "Signing secret (optional)" : "Secret (required)"} isSet={hasSecret(w.id)} value={secrets[w.id] ?? ""}
                    onChange={(v) => setSecrets({ ...secrets, [w.id]: v })} onGenerate={() => setSecrets({ ...secrets, [w.id]: randomSecret() })}
                    onRemove={() => setDropped([...dropped, w.id])} />
                  {secrets[w.id] && <small>Copy this secret now. After you save it cannot be shown again.</small>}
                </div>
              ))}
              <div className="buttons">
                <button type="button" className="btn" onClick={() => set({ webhooks: [...draft.webhooks, newWebhook("out")] })}>Add outgoing webhook</button>
                <button type="button" className="btn" onClick={() => set({ webhooks: [...draft.webhooks, newWebhook("in")] })}>Add incoming webhook</button>
              </div>
            </fieldset>
          </>
        )}

        {!agent && !isNew && ceo?.id === member.id && (
          <fieldset data-memory data-handbook>
            <legend>Handbook</legend>
            <p>What holds for every agent. Each agent reads it at the start of every task, before its own instructions. What you say in a task still wins.</p>
            <Memory team={team} keeper={member.id} of="handbook" />
          </fieldset>
        )}

        {!agent && (
          <fieldset>
            <legend>Contact</legend>
            <label>Email or phone<input className="field" maxLength={200} value={draft.contact} onChange={(e) => set({ contact: e.target.value })} /></label>
            <p>Agents see a human's name and role, not this contact.</p>
          </fieldset>
        )}

        <footer>
          <span className="problem" role="alert">{error}</span>
          {/* Also here, because a box on the org chart opens this editor and the chart has no other place to remove someone. */}
          {!isNew && ceo?.id !== member.id && (
            <span data-editor-delete title={agent ? `${member.name}'s memory, scheduled jobs and onboarding go with it. To pause it and keep everything, switch it off instead.` : undefined}>
              <ConfirmButton label={agent ? "Terminate" : "Remove"} onConfirm={async () => { if (await attempt(window.workforce.edit({ type: "member.delete", id: member.id }), setError)) onClose(); }} />
            </span>
          )}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>Save</button>
        </footer>
      </form>
    </Modal>
  );
}
