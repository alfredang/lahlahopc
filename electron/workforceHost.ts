// The workforce in the main process: it owns the engine, the Kanban dispatcher, the schedule clock and
// the incoming-webhook listener, and it is the only code that touches secrets or the network.
// No Electron import here: main.ts passes in the store, a fetch function and a way to tell the window.
import type { Price } from "../shared/workforce/usage";
import { A2AError, NOT_ONBOARDED, answerA2A, fetchCard, type A2AReply, type A2ARequest, type OutsideCard } from "../shared/workforce/a2a";
import { ONBOARDING, onboardingInput, stoppedAgent } from "../shared/workforce/onboarding";
import { RETRAINING, beingRetrained, owedRetraining, retrainingInput, trainingOf } from "../shared/workforce/retraining";
import { cleanTitle, fileOfPage } from "../shared/workforce/ontology";
import {
  CONNECTOR_SOURCES, EVERY_CRON, SCAN, SCAN_EVERY, SCAN_JOB_ID, SCAN_JOB_INSTRUCTIONS, SCAN_JOB_NAME, SCAN_LIMITS, applyProposal, canScan, connectorsFor, decideProposal, endedNote, goesOnFrom, plainText, readSources, scanDay, scanLine,
  sourcesEmpty, standingState, standingUntil, tidyScans, waitingOf, waitingProposals, whyNot, withScans, type ConnectorSource, type ScanEvery, type ScanProposal, type ScanStanding, type StandingState,
} from "../shared/workforce/ontologyScan";
import type { AttachedAt } from "../shared/workforce/files";
import { GOAL, goalAction, goalRunEnded, goalTask, loopOf, loopRuns, recoverLoops, type GoalAction } from "../shared/workforce/goalLoop";
import { listsToProjects } from "../shared/workforce/lists";
import type { ChannelInput, ConnectorTest, DevicePatch, ImportPreview, ProgramSignInAnswer, Result, ScanNow, ScanSheet, TaskInput, WorkforceState } from "../shared/bridge";
import type { PlannerData } from "../shared/types";
import { channelKey, type ChannelTokens } from "../shared/workforce/channels";
import { Dispatcher, TICK_MS } from "../shared/workforce/dispatcher";
import { pruneMemory } from "../shared/workforce/memoryRules";
import { TIDY_MIN, applyTidy, readTidy, tidyDue, tidyMessage, tidyNumbered, tidyOn, tidyTargets } from "../shared/workforce/memoryTidy";
import { CONSENT_NEEDED, Engine, type EngineHost, type SubscriptionJob } from "../shared/workforce/engine";
import { ownConnection, type Accounts } from "../shared/workforce/accounts";
import { NOBODY_SIGNED_IN, TYPE_NAME_FIRST, accountOf, addressIn, connectionKey, ownSecret, readCheck, readMark, readSignIn, signInMark, signInTools, takesAccount, wrongAccount } from "../shared/workforce/agentAccounts";
import { SUBSCRIPTION_KINDS, noSubscriptions, runnerOf, type SubscriptionKind, type SubscriptionStates } from "../shared/workforce/subscriptions";
import { galleryItem, readGoogleClient, type GalleryItem, type ProgramSignIn } from "../shared/workforce/gallery";
import { McpClient, McpError, McpSignInError, type McpToken } from "../shared/workforce/mcp";
import { NEEDS_TOKEN, SignInEnded, discover, readGrant, renew, type Grant } from "../shared/workforce/mcpAuth";
import { listModels } from "../shared/workforce/models";
import { applyOp, type TeamOp } from "../shared/workforce/ops";
import { isProgram, parseCommand, parseEnv } from "../shared/workforce/program";
import { outsideProject, projectTakesMember, projectTakesTeam } from "../shared/workforce/project";
import { ProviderError, missingKey, providerInfo } from "../shared/workforce/providers";
import { isDue } from "../shared/workforce/schedule";
import { TeamFileError, allowedUrl, ceoOf, clearedTeam, isOutside, memoryOf, newCard, newId, newSchedule, projectById, withMemory } from "../shared/workforce/team";
import { TEAM_MARK, chatMode } from "../shared/workforce/assistant";
import { EVERYONE, crewById, routeTask, teamField } from "../shared/workforce/teams";
import { sampleInfo, samplePlanner, sampleRuns, withoutSampleItems } from "../shared/workforce/templates";
import { MODES, cut, iso, readDefaultModel, type Ask, type Connector, type Member, type ProviderId, type Schedule, type Team } from "../shared/workforce/types";
import { reportRules, tellingOf } from "../shared/workforce/telling";
import { jobsNow, toldBefore } from "../shared/workforce/update";
import { incoming, sameSecret } from "../shared/workforce/webhooks";
import { Channels } from "./channels";
import path from "node:path";
import type { ChatFiles } from "./chatFiles";
import { findSkills } from "./skillsShop";
import { SHOP_OFFLINE, SOURCE_HELP, ShopProblem, chatSkillLine, readSkillSource, type FoundSkills } from "../shared/workforce/skillsShop";
import { Problem, type ChatDeps, type WhatsAppLine } from "./chatApps";
import { startHookServer, type HookServer } from "./hookServer";
import { ProgramClient } from "./program";
import { signIn } from "./signIn";
import type { SubscriptionRunner } from "./subscriptionRunner";
import { secretName, type WorkforceStore } from "./workforceStore";

export const ASK_TIMEOUT = 10 * 60_000;
const SCHEDULE_CHECK_MS = 20_000;
/** How often entries of the memory whose time has ended are looked for (spec section 56). */
const MEMORY_CHECK_MS = 3_600_000;
const SECRET_NAME = /^(provider:(anthropic|openai|deepseek|glm|kimi|minimax|openrouter)|(connector|webhook|env|a2a):[0-9A-Za-z-]{1,64}|client:google)$/;
/** The key or the settings of an agent's own account for a connector (spec section 54): the connector's id, then the agent's. */
const OWN_SECRET = /^(connector|env):([0-9A-Za-z-]{1,64}):([0-9A-Za-z-]{1,64})$/;
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const done: Result = { ok: true, value: undefined };
const fail = (error: string): Result<never> => ({ ok: false, error });

export interface HostDeps {
  store: WorkforceStore;
  planner: { get(): PlannerData; set(data: PlannerData): void };
  fetch: typeof fetch;
  /** Opens an allowed web address in the default browser. */
  openBrowser(url: string): Promise<void>;
  /** Tells the person something while the window is not in front. */
  notify?(title: string, body: string): void;
  /** Other addresses for the chat apps, for tests. */
  chatApi?: ChatDeps["api"];
  /** The command that starts signal-cli, for tests. */
  signalCli?: string[];
  /** Starts the process that holds the WhatsApp link, with the folder of its sign-in. Without it WhatsApp cannot be connected. */
  whatsApp?(folder: string): WhatsAppLine;
  /** Runs agents on the owner's Claude or ChatGPT subscription. Without it such an agent runs on its model with an API key. */
  subscriptions?: SubscriptionRunner;
  /** What is attached to the chat (spec section 57). Without it a chat has no files. */
  chatFiles?: ChatFiles;
  /** Writes the folder a sample company brings and gives where it is; null when the sample has none (spec section 71). */
  sampleFolder?(sample: string | undefined): string | null;
  /** Another address for the zip of a repository (spec section 59), for tests. */
  skillsApi?: string;
  /** Opens an https page in the browser of the person at this computer. */
  openLink?: (url: string) => Promise<void>;
  appVersion: string;
  deviceName: string;
  /** Tells the window what changed. */
  send(patch: Partial<WorkforceState>): void;
  warning: string | null;
}

export class WorkforceHost {
  private engine: Engine;
  private channels: Channels;
  private dispatcher: Dispatcher;
  private hooks: HookServer | null = null;
  private listener: WorkforceState["listener"] = { running: false, port: 0, error: null };
  private timers: NodeJS.Timeout[] = [];
  private runsTimer: NodeJS.Timeout | null = null;
  private kickTimer: NodeJS.Timeout | null = null;
  private pendingImport: { token: string; team: Team } | null = null;
  private stopped = false;
  /** A tidy of the memories is going on (spec section 67). */
  private tidying = false;
  private asks = new Map<string, { ask: Ask; settle(answer: "yes" | "no" | "late"): void }>();
  private programs = new Map<string, { key: string; client: ProgramClient }>();
  private signingIn: AbortController | null = null;
  private renewing = new Map<string, Promise<string | null>>();

  constructor(private deps: HostDeps) {
    const { store } = deps;
    const host: EngineHost = {
      team: () => store.team,
      setTeam: (team) => this.saveTeam(team),
      planner: () => deps.planner.get(),
      setPlanner: (data) => deps.planner.set(data),
      addRun: (run) => {
        store.addRun(run);
        this.sendRunsSoon();
      },
      updateRun: (run) => {
        store.updateRun(run);
        this.sendRunsSoon();
      },
      finished: (run) => {
        store.log([run]);
        this.channels.finished(run);
      },
      // A scan tells nobody: its run is written to the log, and that is all (spec section 74).
      scanFinished: (run) => store.log([run]),
      provider: (id) => this.access(id),
      connectorToken: (c, memberId) => this.connectorToken(c, memberId),
      program: (c, memberId) => this.program(c, memberId),
      hasOwnAccount: (c, memberId) => this.hasOwnAccount(c, memberId),
      programSignedIn: (c, memberId) => this.programSignedIn(c, memberId),
      mayRun: (id, tool) => store.device.allowedTools[id]?.includes(tool) === true,
      ask: (ask) => this.ask(ask),
      onBoard: (cardId) => store.device.boardCards.includes(cardId),
      keepOnBoard: (cardId) => this.saveDevice({ boardCards: [...store.device.boardCards, cardId] }),
      webhookSecret: (id) => store.getSecret(secretName.webhook(id)),
      outsideToken: (id) => store.getSecret(secretName.a2a(id)) ?? "",
      consent: () => store.device.consent,
      diary: (id) => store.diary(id),
      addDiary: (id, entry) => store.addDiary(id, entry),
      learning: () => store.device.agentsLearn,
      ...(deps.subscriptions ? { subscription: (job: SubscriptionJob) => this.onSubscription(job) } : {}),
      ...(deps.subscriptions ? { accounts: () => this.accounts() } : {}),
      ownConnected: (c) => this.ownConnected(c),
      allRuns: () => store.runs,
      findSkills: (source) => findSkills(source, deps.fetch, deps.skillsApi),
      ...(deps.openLink ? { openLink: deps.openLink } : {}),
      fetch: deps.fetch,
      now: () => new Date(),
      deviceName: deps.deviceName,
      appVersion: deps.appVersion,
    };
    this.engine = new Engine(host);
    this.dispatcher = new Dispatcher(host, this.engine);
    this.channels = new Channels({
      fetch: deps.fetch,
      socket: (url) => new WebSocket(url),
      api: deps.chatApi,
      dir: store.channelDir,
      links: () => store.device.channels,
      saveLinks: (channels) => void this.saveDevice({ channels }),
      tokens: (key) => {
        try {
          return JSON.parse(store.getSecret(secretName.channel(key)) ?? "null") as ChannelTokens | null;
        } catch {
          return null;
        }
      },
      saveTokens: (key, tokens) => {
        try {
          store.setSecret(secretName.channel(key), tokens ? JSON.stringify(tokens) : "");
        } catch (e) {
          throw new Problem((e as Error).message);
        }
        this.sendSecrets();
      },
      agent: (id) => store.team.members.find((m) => m.id === id && m.kind === "agent"),
      agents: () => store.team.members.filter((m) => m.kind === "agent"),
      lead: () => store.team.coordinatorId ?? undefined,
      telling: (jobId) => tellingOf(store.team.members.flatMap((m) => m.schedules).find((s) => s.id === jobId)),
      signalCli: deps.signalCli,
      // The sign-in of the linked device: files in the user data folder, beside the chats. Never in the team file.
      whatsApp: deps.whatsApp && { dir: path.join(path.dirname(store.channelDir), "whatsapp"), start: deps.whatsApp },
      run: (memberId, input, kind, signal) => this.engine.start(memberId, input, kind, { direct: true, signal }),
      answer: (id, yes) => this.answerAsk(id, yes ? "once" : "no"),
      changed: () => deps.send({ channels: this.channels.status }),
    });
  }

  /** A run can find the program gone or signed out: the settings page then says so without a Check again. */
  private async onSubscription(job: SubscriptionJob): Promise<string> {
    const runner = this.deps.subscriptions!, before = runner.status;
    try {
      return await runner.run({ ...job, fullAccess: this.deps.store.device.subscriptionFullAccess });
    } finally {
      if (runner.status !== before) this.deps.send({ subscriptions: runner.status });
    }
  }

  async checkSubscriptions(): Promise<Result<SubscriptionStates>> {
    const runner = this.deps.subscriptions;
    if (!runner) return ok(noSubscriptions());
    const status = await runner.check();
    this.deps.send({ subscriptions: status });
    // What each account has connected is asked after it, without making this wait: it can take a minute.
    void this.accounts(true).catch(() => {});
    return ok(status);
  }

  /** "Sign in with Claude / ChatGPT" (spec section 64): the program's own sign-in, shown in the app's window. */
  async subscriptionSignIn(kind: unknown): Promise<Result> {
    const runner = this.deps.subscriptions;
    if (!runner || !SUBSCRIPTION_KINDS.includes(kind as SubscriptionKind)) return fail("That subscription cannot be signed in to here.");
    let opened = false;
    await runner.signIn(kind as SubscriptionKind, (state) => {
      this.deps.send({ signIn: state });
      // Claude Code opens the browser itself; Codex only prints its link.
      if (state.kind === "codex" && state.url && !opened) {
        opened = true;
        void this.deps.openLink?.(state.url).catch(() => {});
      }
      if (state.phase === "done") void this.checkSubscriptions().catch(() => {});
      else if (state.phase === "failed") this.deps.send({ subscriptions: runner.status });
    });
    return ok(undefined);
  }

  subscriptionCode(code: unknown): Result {
    const why = this.deps.subscriptions?.signInCode(code) ?? "That subscription cannot be signed in to here.";
    return why ? fail(why) : ok(undefined);
  }

  cancelSubscriptionSignIn(): Result {
    this.deps.subscriptions?.cancelSignIn();
    this.deps.send({ signIn: null });
    return ok(undefined);
  }

  /** What the owner's Claude and ChatGPT accounts have connected (spec section 52). A run waits for the first answer; later ones use it. */
  private async accounts(fresh = false): Promise<Accounts> {
    const runner = this.deps.subscriptions;
    if (!runner) return {};
    const before = runner.accountsKnown;
    const now = await runner.accounts(fresh);
    if (now !== before) this.deps.send({ accounts: now });
    return now;
  }

  /** "Check again" on the Connectors page. */
  async checkAccounts(): Promise<Result<Accounts>> {
    const runner = this.deps.subscriptions;
    if (!runner) return ok({});
    await runner.check().then((status) => this.deps.send({ subscriptions: status }));
    return ok(await this.accounts(true));
  }

  /** True when the owner connected this connector in the app itself: that sign-in or key is used before an AI account's. */
  private ownConnected(connector: Connector): boolean {
    const { store } = this.deps;
    return ownConnection(connector, !!store.getSecret(secretName.connector(connector.id)) || !!readGrant(store.getSecret(secretName.signIn(connector.id))));
  }

  private access(id: ProviderId) {
    const { store } = this.deps;
    return { apiKey: store.getSecret(secretName.provider(id)), baseUrl: store.device.baseUrls[id]?.trim() || providerInfo(id)!.baseUrl };
  }

  /** Starts the clocks. Schedules that came due while the app was closed fire on the first check. */
  async start() {
    // A loop whose run was going when the app closed did not get its answer (spec section 36).
    this.recoverGoals();
    // Each agent's AGENTS.md (spec section 68). A team file that could not be read leaves the files alone.
    if (!this.deps.warning) {
      this.deps.store.agentsFilesOn = true;
      this.agentsFiles();
    }
    this.tidyScans();
    this.timers.push(setInterval(() => this.dispatch(), TICK_MS), setInterval(() => this.checkSchedules(), SCHEDULE_CHECK_MS), setInterval(() => this.lookAtMemory(), MEMORY_CHECK_MS));
    this.lookAtMemory();
    this.channels.sync();
    void this.checkSubscriptions().catch(() => {});
    await this.restartListener();
    setTimeout(() => {
      this.checkSchedules();
      this.dispatch();
    }, 1500);
  }

  /** An agent is at work now: the company cannot be closed for another one (spec section 42). */
  busy = () => this.deps.store.runs.some((r) => r.status === "running");

  async stop() {
    this.stopped = true;
    this.cancelSignIn();
    this.channels.close();
    this.deps.subscriptions?.close();
    for (const { settle } of [...this.asks.values()]) settle("no");
    for (const { client } of this.programs.values()) client.stop();
    for (const t of this.timers) clearInterval(t);
    if (this.kickTimer) clearTimeout(this.kickTimer);
    if (this.runsTimer) clearTimeout(this.runsTimer);
    await this.hooks?.close().catch(() => {});
    this.hooks = null;
    this.deps.store.flush();
  }

  state(): WorkforceState {
    const { store } = this.deps;
    return { team: store.team, device: store.device, secrets: store.secretNames(), runs: store.runs, usage: store.usage, deviceName: this.deps.deviceName, asks: this.openAsks(), tidyLog: store.tidyLog, tidying: this.tidying, attached: this.deps.chatFiles?.attached ?? [], scan: this.scanState(), channels: this.channels.status, subscriptions: this.deps.subscriptions?.status ?? noSubscriptions(), accounts: this.deps.subscriptions?.accountsKnown ?? {}, listener: this.listener, warning: this.deps.warning };
  }

  private saveTeam(team: Team) {
    const { store } = this.deps;
    const device = store.device;
    // A program that runs for an agent's own account is stopped before that account goes, so that it cannot write its sign-in back.
    for (const [key, { client }] of this.programs) {
      const [id, memberId] = key.split(":");
      if (!memberId || (team.members.some((m) => m.id === memberId && m.accounts?.[id]) && team.connectors.some((c) => c.id === id))) continue;
      client.stop();
      this.programs.delete(key);
    }
    store.setTeam(team);
    this.deps.send({ team: store.team, secrets: store.secretNames(), ...(store.device === device ? {} : { device: store.device }) });
    if (store.device.channels !== device.channels) this.channels.sync();
    for (const [key, { client }] of this.programs) {
      // A program goes with its command, and one that runs for an agent's own account with that account.
      const [id, memberId] = key.split(":");
      if (store.device.programs[id] && (!memberId || store.team.members.some((m) => m.id === memberId && m.accounts?.[id]))) continue;
      client.stop();
      this.programs.delete(key);
    }
    // A new or moved card should not wait up to 15 seconds for the next pass.
    if (!this.kickTimer && !this.stopped) {
      this.kickTimer = setTimeout(() => {
        this.kickTimer = null;
        this.dispatch();
      }, 400);
    }
  }

  private sendRunsSoon() {
    this.runsTimer ??= setTimeout(() => {
      this.runsTimer = null;
      this.deps.send({ runs: this.deps.store.runs, usage: { ...this.deps.store.usage } });
    }, 120);
  }

  private dispatch() {
    if (this.stopped || !this.deps.store.device.runOnThisDevice) return;
    try {
      this.dispatcher.tick();
    } catch {
      // A pass that fails (a full disk) is tried again on the next one.
    }
  }

  /** The hourly look at the memories: what is too old goes (spec section 56), and once a day they are tidied (spec section 67). */
  private lookAtMemory() {
    this.pruneMemory();
    void this.tidyMemories(false).catch(() => {});
  }

  /** Compares each agent's AGENTS.md with its memory (spec section 68), and tells the window when a file was taken in. */
  agentsFiles() {
    const { store } = this.deps;
    try {
      if (store.syncAgentsFiles()) this.deps.send({ team: store.team });
    } catch {
      // The files are tried again at the next change.
    }
  }

  /** Where an agent's AGENTS.md is, written first when it is not there. */
  agentsFile(memberId: unknown): Result<string> {
    const { store } = this.deps;
    if (typeof memberId !== "string" || !store.team.members.some((m) => m.id === memberId && m.kind === "agent")) return { ok: false, error: "That agent no longer exists." };
    this.agentsFiles();
    return { ok: true, value: store.agentsFile(memberId) };
  }

  /** The owner's Tidy now. */
  tidyNow(): Result {
    const { store } = this.deps;
    if (this.deps.warning) return { ok: false, error: this.deps.warning };
    if (this.tidying) return { ok: true, value: undefined };
    if (!store.device.runOnThisDevice) return { ok: false, error: "Agents are switched off on this computer. Turn them on in Company Setting ▸ Agents." };
    if (!store.device.consent) return { ok: false, error: CONSENT_NEEDED };
    void this.tidyMemories(true).catch(() => {});
    return { ok: true, value: undefined };
  }

  /**
   * The daily tidy (spec section 67): an agent reads each memory that is large enough and changed, and the app applies
   * its answer. It starts only when agents run here, the owner agreed to the data notice and no agent is working; else
   * it waits for the next look. `force` is Tidy now: every memory that is large enough, at once.
   */
  private async tidyMemories(force: boolean): Promise<void> {
    const { store } = this.deps;
    if (this.stopped || this.deps.warning || this.tidying) return;
    const before = store.team;
    if (!force && (!tidyOn(before) || !tidyDue(before.memoryTidiedAt, new Date()))) return;
    if (!store.device.runOnThisDevice || !store.device.consent || (!force && this.busy())) return;
    const targets = tidyTargets(before, force ? null : before.memoryTidiedAt);
    const pass = iso();
    this.tidying = true;
    this.deps.send({ tidying: true });
    try {
      this.saveTeam({ ...store.team, memoryTidiedAt: pass });
      const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      for (const target of targets) {
        if (this.stopped) break;
        const memory = memoryOf(store.team, target.keeper) ?? [], numbered = tidyNumbered(memory);
        if (numbered.length < TIDY_MIN) continue;
        const run = await this.engine.tidy(target.readerId, tidyMessage(target.label, memory, today));
        if (this.stopped || run.status !== "succeeded") continue;
        const plan = readTidy(run.output, numbered.length);
        // The memory as it is now: an agent may have saved something while this one was read.
        const current = memoryOf(store.team, target.keeper);
        const applied = plan && current ? applyTidy(current, numbered, plan) : { memory: current ?? [], went: [], removed: 0, merged: 0 };
        if (applied.went.length) this.saveTeam(withMemory(store.team, target.keeper, applied.memory));
        store.addTidy({ at: iso(), pass, level: target.level, keeper: target.keeper, name: target.name, removed: applied.removed, merged: applied.merged, went: applied.went });
        this.deps.send({ tidyLog: store.tidyLog });
      }
    } catch {
      // A disk that is full, or a team file that could not be saved: tried again tomorrow.
    } finally {
      this.tidying = false;
      this.deps.send({ tidying: false });
    }
  }

  /** Deletes what the memory rules no longer keep (spec section 56). */
  private pruneMemory() {
    const { store } = this.deps;
    // A team file that could not be read is not written over: the owner may want it back.
    if (this.stopped || this.deps.warning) return;
    try {
      const { team, gone } = pruneMemory(store.team, Date.now());
      if (gone) this.saveTeam(team);
    } catch {
      // A disk that is full: tried again in an hour.
    }
  }

  private checkSchedules() {
    const { store } = this.deps;
    if (this.stopped) return;
    const now = new Date();
    const firstSeen = { ...store.device.firstSeen };
    const alive = new Set<string>();
    let seenChanged = false;
    for (const member of store.team.members) {
      for (const schedule of member.schedules) {
        // One that is off is forgotten, so switching it on counts from then and does not make up for the time it was off.
        if (!schedule.enabled || !member.enabled) continue;
        alive.add(schedule.id);
        if (!firstSeen[schedule.id]) {
          firstSeen[schedule.id] = iso(now);
          seenChanged = true;
        }
        if (!store.device.runOnThisDevice || !store.device.consent) continue;
        if (!isDue(schedule, member, new Date(firstSeen[schedule.id]), now)) continue;
        // The last run is recorded before the run starts, so a crash mid-run cannot make it fire twice.
        try {
          this.saveTeam({
            ...store.team,
            members: store.team.members.map((m) => (m.id === member.id ? { ...m, schedules: m.schedules.map((s) => (s.id === schedule.id ? { ...s, lastRunAt: iso(now) } : s)) } : m)),
          });
        } catch {
          continue;
        }
        // The job Ontology scan is run by the app itself, never by its text (spec section 74).
        if (schedule.id === SCAN_JOB_ID) this.scanJob(member.id, schedule, "schedule");
        else this.startJob(member.id, schedule.prompt, "schedule", schedule);
      }
    }
    this.checkRetraining(now);
    for (const id of Object.keys(firstSeen)) {
      if (!alive.has(id)) {
        delete firstSeen[id];
        seenChanged = true;
      }
    }
    if (seenChanged) {
      try {
        store.setDevice({ firstSeen });
        this.deps.send({ device: store.device });
      } catch {
        // Tried again on the next check.
      }
    }
  }

  /** The monthly re-training (spec section 79): the sessions count from the first look, and one agent goes after the other. */
  private checkRetraining(now: Date) {
    const { store } = this.deps;
    // A team file that could not be read is not written over.
    if (this.deps.warning) return;
    const training = trainingOf(store.team);
    if (!training.since) {
      try {
        this.saveTeam({ ...store.team, ontologyTraining: { ...training, since: iso(now) } });
      } catch {
        // Tried again on the next check.
      }
      return;
    }
    if (!store.device.runOnThisDevice || !store.device.consent) return;
    const agent = owedRetraining(store.team, store.runs, now);
    if (agent) this.startRetraining(agent);
  }
  private startRetraining = (member: Member) => this.engine.start(member.id, retrainingInput(member, this.deps.store.team), RETRAINING, { direct: true }).runId;

  /** A job whose times changed counts from now: a new time earlier today must not fire at once. */
  private recount(before: Team, after: Team) {
    const { store } = this.deps;
    const timing = (s: Schedule) => JSON.stringify([s.enabled, s.kind, s.everyMinutes, s.time, s.weekdays, s.cron]);
    const old = new Map(before.members.flatMap((m) => m.schedules).map((s) => [s.id, timing(s)]));
    const changed = after.members.flatMap((m) => m.schedules).filter((s) => store.device.firstSeen[s.id] && old.has(s.id) && old.get(s.id) !== timing(s));
    if (changed.length) store.setDevice({ firstSeen: { ...store.device.firstSeen, ...Object.fromEntries(changed.map((s) => [s.id, iso()])) } });
  }

  private async restartListener() {
    const { store } = this.deps;
    await this.hooks?.close().catch(() => {});
    this.hooks = null;
    const port = store.device.incoming.port;
    this.listener = { running: false, port, error: null };
    if (store.device.incoming.enabled || store.device.a2aServer) {
      try {
        this.hooks = await startHookServer(port, (req) => {
          // The webhooks and the A2A agents share the listener, and each answers only when its own switch is on.
          if (!req.path.startsWith("/hooks/")) return store.device.a2aServer ? this.answerAgents(req) : { status: 404 };
          if (!store.device.incoming.enabled) return { status: 404 };
          const result = incoming(req, store.team, (id) => store.getSecret(secretName.webhook(id)));
          if (result.status !== 202) return { status: 404 };
          const { runId } = this.engine.start(result.member.id, result.input, "webhook");
          return { status: 202, json: { runId } };
        });
        this.listener = { running: true, port: this.hooks.port, error: null };
      } catch (e) {
        const code = (e as NodeJS.ErrnoException)?.code;
        this.listener.error = code === "EADDRINUSE" ? `Port ${port} is already used by another program. Choose another port.` : `The listener could not start on port ${port}.`;
      }
    }
    this.deps.send({ listener: this.listener });
  }

  /** Another A2A agent on this computer reaches an agent of an A2A team (spec section 76). */
  private answerAgents(req: A2ARequest): Promise<A2AReply> {
    const { store } = this.deps;
    return answerA2A(req, {
      team: () => store.team, runs: () => store.runs, now: () => new Date(), same: sameSecret,
      token: () => store.getSecret(secretName.a2a("server")) ?? "", base: () => `http://127.0.0.1:${this.hooks?.port ?? store.device.incoming.port}`,
      start: ({ member, crew, input, a2a, runId }) => {
        const stop = new AbortController();
        this.stops.set(runId, stop);
        return this.engine.start(member.id, input, "a2a", { ...teamField(crew), mode: "a2a", a2a, runId, signal: stop.signal }).done.finally(() => this.stops.delete(runId));
      },
      stop: (runId) => this.stops.get(runId)?.abort(),
    });
  }

  /** Reads the card of an agent on another A2A server, for its page. Nothing is saved. */
  async readAgentCard(url: unknown): Promise<Result<OutsideCard>> {
    try {
      return ok(await fetchCard(typeof url === "string" ? url : "", this.deps.fetch));
    } catch (e) {
      return fail(e instanceof A2AError ? e.message : "The card could not be read.");
    }
  }

  // ---- what the window can ask for ----

  edit(op: TeamOp): Result {
    try {
      const before = this.deps.store.team;
      const result = applyOp(before, op, this.deps.store.device.defaultModel, this.deps.store.device.defaultRunner);
      if (!result.ok) return fail(result.error);
      this.saveTeam(result.team);
      this.recount(before, result.team);
      // A sample company also brings sample projects and to-dos, but only into an empty planner.
      if (op.type === "team.sample") {
        // The items of an earlier sample go first, by their mark (spec section 37).
        const had = this.deps.planner.get(), items = withoutSampleItems(had, before.sample);
        const next = samplePlanner(items, Date.now(), sampleInfo(op.sample), result.team);
        if (next !== had) this.deps.planner.set(next);
        // Its folder of files, so that it is there to attach (spec section 71). A disk that refuses is no reason to refuse the sample.
        try { this.deps.sampleFolder?.(result.team.sample); } catch { /* The + menu makes it again and says why it cannot. */ }
        // And its finished work, but only into an empty history.
        if (!this.deps.store.runs.length) {
          for (const run of sampleRuns(result.team, sampleInfo(op.sample)).reverse()) this.deps.store.addRun(run);
          if (this.deps.store.runs.length) this.deps.send({ runs: this.deps.store.runs, usage: { ...this.deps.store.usage } });
        }
      }
      return done;
    } catch (e) {
      if (e instanceof TeamFileError) return fail(e.message);
      // The system's own code (EPERM, ENOSPC…) tells a full disk from a file that another program holds.
      const code = (e as NodeJS.ErrnoException)?.code;
      return fail(`The change could not be saved${code ? ` (${code})` : ""}. Check that the disk is not full and that no other program has the team file open, then try again.`);
    }
  }

  async setDevice(patch: DevicePatch): Promise<Result> {
    const { store } = this.deps;
    const next: DevicePatch = {};
    if (patch.baseUrls !== undefined) {
      const urls: Partial<Record<ProviderId, string>> = {};
      for (const [id, url] of Object.entries(patch.baseUrls ?? {})) {
        const info = providerInfo(id);
        const value = String(url ?? "").trim();
        if (!info || !value) continue;
        if (!allowedUrl(value)) return fail(`The ${info.label} base URL must start with https:// (http://localhost and http://127.0.0.1 are allowed for testing).`);
        urls[info.id] = value;
      }
      next.baseUrls = urls;
    }
    if (patch.consent !== undefined) Object.assign(next, { consent: patch.consent === true, consentAt: patch.consent === true ? iso() : null });
    if (patch.defaultModel !== undefined) {
      // Null goes back to the built-in default.
      const model = patch.defaultModel === null ? null : readDefaultModel(patch.defaultModel);
      if (patch.defaultModel !== null && !model) return fail("Choose a provider and a model first.");
      next.defaultModel = model;
    }
    if (patch.defaultRunner !== undefined) next.defaultRunner = runnerOf(patch.defaultRunner);
    if (patch.runOnThisDevice !== undefined) next.runOnThisDevice = patch.runOnThisDevice === true;
    if (patch.keepInBackground !== undefined) next.keepInBackground = patch.keepInBackground === true;
    if (patch.agentsLearn !== undefined) next.agentsLearn = patch.agentsLearn === true;
    if (patch.subscriptionFullAccess !== undefined) next.subscriptionFullAccess = patch.subscriptionFullAccess === true;
    if (patch.autoUpdate !== undefined) next.autoUpdate = patch.autoUpdate === true;
    if (patch.incoming !== undefined) {
      const port = Number(patch.incoming?.port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return fail("The port must be a number from 1024 to 65535.");
      next.incoming = { enabled: patch.incoming?.enabled === true, port };
    }
    if (patch.a2aServer !== undefined) {
      if (patch.a2aServer === true && !store.getSecret(secretName.a2a("server"))) return fail("Make an access token first.");
      next.a2aServer = patch.a2aServer === true;
    }
    try {
      store.setDevice(next);
    } catch {
      return fail("The setting could not be saved. Check that the disk is not full.");
    }
    if (next.incoming || next.a2aServer !== undefined) await this.restartListener();
    this.deps.send({ device: store.device });
    if (next.consent || next.runOnThisDevice) this.dispatch();
    return done;
  }

  setSecret(name: string, value: string): Result {
    if (name === "client:google" && value && !readGoogleClient(value)) return fail("That does not look like a Google client. The client ID ends in .apps.googleusercontent.com, and the secret is next to it.");
    const own = typeof name === "string" ? OWN_SECRET.exec(name) : null;
    if (typeof name !== "string" || (!own && !SECRET_NAME.test(name)) || typeof value !== "string" || value.length > 4096) return fail("That secret could not be saved.");
    // A key of an agent's own account is kept only while the agent has that account: it would be forgotten at the next save otherwise.
    if (own && value.trim()) {
      const found = this.ownAccount(own[2], own[3]);
      if (!found.ok) return found;
      if (own[1] === "env" !== isProgram(found.value.connector.url)) return fail("That secret could not be saved.");
    }
    try {
      this.deps.store.setSecret(name, value.trim());
      // A pasted token takes the place of a sign-in, as a sign-in does of a token.
      if (value.trim() && name.startsWith("connector:")) this.deps.store.setSecret(own ? ownSecret.signIn(own[2], own[3]) : secretName.signIn(name.slice("connector:".length)), "");
    } catch (e) {
      return fail((e as Error).message);
    }
    this.deps.send({ secrets: this.deps.store.secretNames() });
    return done;
  }

  setPrice(model: string, price: Price | null): Result {
    const valid = price === null || (Number.isFinite(price?.input) && Number.isFinite(price?.output) && price.input >= 0 && price.output >= 0);
    if (typeof model !== "string" || !model || model.length > 200 || !valid) return { ok: false, error: "That price could not be saved." };
    this.deps.store.setPrice(model, price ? { input: price.input, output: price.output } : null);
    this.deps.send({ usage: { ...this.deps.store.usage } });
    return { ok: true, value: undefined };
  }

  async loadModels(provider: ProviderId): Promise<Result<string[]>> {
    const info = providerInfo(provider);
    if (!info) return fail("That provider is not known.");
    const access = this.access(info.id);
    if (!access.apiKey) return fail(missingKey(info));
    if (!allowedUrl(access.baseUrl)) return fail(`The ${info.label} base URL must start with https://.`);
    try {
      return ok(await listModels(info, { apiKey: access.apiKey, baseUrl: access.baseUrl, fetch: this.deps.fetch }));
    } catch (e) {
      return fail(e instanceof ProviderError ? e.message : `${info.label}: the model list could not be loaded.`);
    }
  }

  /** A saved agent's own account for a saved connector (spec section 54), or why there is none to sign in to. */
  private ownAccount(connectorId: unknown, memberId: unknown): Result<{ connector: Connector; member: Member; account: string }> {
    const { team } = this.deps.store;
    const connector = team.connectors.find((c) => c.id === connectorId), member = team.members.find((m) => m.id === memberId && m.kind === "agent");
    if (!member) return fail("Save the agent first.");
    if (!connector || !takesAccount(connector)) return fail("Save the connector first.");
    const account = accountOf(member, connector.id);
    return account ? ok({ connector, member, account }) : fail(TYPE_NAME_FIRST);
  }

  /** True when the key, the sign-in or the settings of this agent's own account are on this device. */
  private hasOwnAccount(connector: Connector, memberId: string): boolean {
    const { store } = this.deps;
    if (isProgram(connector.url)) return galleryItem(connector.url)?.signIn ? this.programSignedIn(connector, memberId) : store.hasSecret(ownSecret.env(connector.id, memberId));
    return store.hasSecret(ownSecret.key(connector.id, memberId)) || readGrant(store.getSecret(ownSecret.signIn(connector.id, memberId)))?.url === connector.url;
  }

  /** For a program that signs in by itself: true once a Check found somebody signed in, to the company's account or to this agent's own. */
  private programSignedIn(connector: Pick<Connector, "id" | "url">, memberId?: string): boolean {
    return readMark(this.deps.store.getSecret(memberId ? ownSecret.signIn(connector.id, memberId) : secretName.signIn(connector.id)))?.url === connector.url;
  }

  /** What a connector sends as its token: the pasted one, or the sign-in made for exactly this address. With `memberId`, those of that agent's own account and never the company's. */
  private connectorToken({ id, url }: Pick<Connector, "id" | "url">, memberId?: string): McpToken {
    const [key, signedIn] = memberId ? [ownSecret.key(id, memberId), ownSecret.signIn(id, memberId)] : [secretName.connector(id), secretName.signIn(id)];
    return this.deps.store.getSecret(key) ?? ((refused) => this.signInToken(signedIn, url, refused));
  }

  /** `name` is the secret the sign-in is kept under. */
  private async signInToken(name: string, url: string, refused?: string): Promise<string | null> {
    const grant = readGrant(this.deps.store.getSecret(name));
    if (!grant || grant.url !== url) return null;
    const stale = refused ? grant.accessToken === refused : grant.expiresAt !== null && grant.expiresAt < Date.now() + 30_000 && grant.refreshToken !== null;
    if (!stale) return grant.accessToken;
    // Agents work side by side, and a refresh token is often good for one use: renew once for all of them.
    let job = this.renewing.get(grant.accessToken);
    if (!job) {
      job = this.renewSignIn(name, grant).finally(() => this.renewing.delete(grant.accessToken));
      this.renewing.set(grant.accessToken, job);
    }
    return job;
  }

  private async renewSignIn(name: string, grant: Grant): Promise<string | null> {
    let next: Grant | null = null;
    try {
      if (grant.refreshToken) next = await renew(grant, this.deps.fetch);
    } catch (e) {
      if (!(e instanceof SignInEnded)) throw e;
    }
    // Signed out, or signed in again, while this was under way: leave that alone.
    if (readGrant(this.deps.store.getSecret(name))?.accessToken !== grant.accessToken) return null;
    try {
      this.deps.store.setSecret(name, next ? JSON.stringify(next) : "");
    } catch {
      // It still counts until the app closes.
    }
    this.sendSecrets();
    return next?.accessToken ?? null;
  }

  private sendSecrets() {
    this.deps.send({ secrets: this.deps.store.secretNames() });
  }

  /** With `memberId` the program runs for that agent's own account: its settings go over the company's, and it keeps its sign-in in a folder of its own. */
  private program(connector: Connector, memberId?: string): ProgramClient {
    const { store } = this.deps;
    const line = store.device.programs[connector.id];
    if (!line) throw new McpError(`${connector.name} is a program that is not set up on this computer. Open it on the Connectors page to set it up.`);
    const env = store.getSecret(secretName.env(connector.id)) ?? "", own = memberId ? store.getSecret(ownSecret.env(connector.id, memberId)) ?? "" : "";
    const key = JSON.stringify([connector.name, line, env, own]);
    const slot = connectionKey(connector.id, memberId);
    const known = this.programs.get(slot);
    if (known?.key === key) return known.client;
    known?.client.stop();
    const command = parseCommand(line);
    // A program that signs in by itself keeps that sign-in where the app says: one folder per connector and account, whatever the settings say.
    const signsIn = galleryItem(connector.url)?.signIn;
    const files = Object.entries(signsIn?.files ?? {});
    const dir = files.length ? store.accountDir(connector.id, memberId) : "";
    const client = new ProgramClient(connector.name, { argv: command.argv, env: { ...command.env, ...parseEnv(env), ...parseEnv(own), ...signsIn?.env, ...Object.fromEntries(files.map(([name, file]) => [name, path.join(dir, file)])) } }, this.deps.appVersion);
    this.programs.set(slot, { key, client });
    return client;
  }

  /** The saved connector that is a program with a sign-in of its own, and whose account is meant. */
  private signInProgram(id: unknown, memberId: unknown): Result<{ connector: Connector; item: GalleryItem & { signIn: ProgramSignIn }; memberId?: string; account: string | null; secret: string }> {
    const connector = this.deps.store.team.connectors.find((c) => c.id === id);
    const item = connector && galleryItem(connector.url);
    if (!connector || !item?.signIn) return fail("Save the connector first.");
    const signIn = item.signIn;
    if (memberId === undefined || memberId === null) return ok({ connector, item: { ...item, signIn }, account: null, secret: secretName.signIn(connector.id) });
    const found = this.ownAccount(connector.id, memberId);
    return found.ok ? ok({ connector, item: { ...item, signIn }, memberId: found.value.member.id, account: found.value.account, secret: ownSecret.signIn(connector.id, found.value.member.id) }) : found;
  }

  /** Starts a program's own sign-in: it answers with a link and a code, which the app shows, and the link is opened. Signed in already: who it is. */
  async programSignIn(id: string, memberId?: string): Promise<Result<ProgramSignInAnswer>> {
    const found = this.signInProgram(id, memberId);
    if (!found.ok) return found;
    const { connector, item } = found.value;
    try {
      const answer = readSignIn((await this.program(connector, found.value.memberId).callTool(item.signIn.tool, {})).text);
      if (answer.signedIn) return await this.programCheck(id, memberId);
      if (!answer.link) return fail(answer.text || `${connector.name} gave no link to sign in with.`);
      void this.deps.openBrowser(answer.link).catch(() => {});
      return ok({ link: answer.link, code: answer.code, text: answer.text });
    } catch (e) {
      return fail(e instanceof McpError ? e.message : "The program could not be started.");
    }
  }

  /** Asks the program who is signed in. The sign-in is kept only when that is the account it is for. */
  async programCheck(id: string, memberId?: string): Promise<Result<{ who: string }>> {
    const found = this.signInProgram(id, memberId);
    if (!found.ok) return found;
    const { connector, item, account, secret } = found.value, { store } = this.deps;
    try {
      const client = this.program(connector, found.value.memberId);
      const checked = readCheck((await client.callTool(item.signIn.check, {})).text);
      const wrong = checked ? wrongAccount(checked.who, account) : NOBODY_SIGNED_IN;
      if (wrong) {
        // Somebody else signed in: the program forgets them, and the app keeps nothing.
        if (checked) await this.forgetProgram(connector, item.signIn, found.value.memberId);
        store.setSecret(secret, "");
        this.sendSecrets();
        return fail(wrong);
      }
      store.setSecret(secret, signInMark(connector.url, checked!.who));
      this.sendSecrets();
      return ok({ who: checked!.who });
    } catch (e) {
      return fail(e instanceof McpError ? e.message : (e as Error)?.message || "The program could not be started.");
    }
  }

  /** Signs a program out, stops it and drops what it kept for this account. */
  private async forgetProgram(connector: Connector, signIn: ProgramSignIn, memberId?: string) {
    const slot = connectionKey(connector.id, memberId), running = this.programs.get(slot);
    try {
      // Only a program that runs or has something to forget is asked: starting one can take minutes.
      if (running || this.programSignedIn(connector, memberId)) await this.program(connector, memberId).callTool(signIn.out, {});
    } catch {
      // Its files go in any case.
    }
    this.programs.get(slot)?.client.stop();
    this.programs.delete(slot);
    this.deps.store.dropAccountDir(connector.id, memberId);
  }

  setProgram(id: string, command: string): Result {
    const { store } = this.deps;
    const line = String(command ?? "").trim();
    const connector = store.team.connectors.find((c) => c.id === id);
    if (!connector || !isProgram(connector.url)) return fail("Save the connector first.");
    if (line.length > 4000 || /[\r\n\0]/.test(line) || !parseCommand(line).argv[0]) return fail("Type the command that starts the program, for example: npx -y some-mcp-server");
    if (store.device.programs[id] === line) return done;
    const { [id]: _, ...allowedTools } = store.device.allowedTools;
    return this.saveDevice({ programs: { ...store.device.programs, [id]: line }, allowedTools });
  }

  askAgain(id: string): Result {
    const { [id]: _, ...allowedTools } = this.deps.store.device.allowedTools;
    return this.saveDevice({ allowedTools });
  }

  // ---- chats with agents on the owner's phone ----

  connectChannel = (channel: ChannelInput, tokens: ChannelTokens) => this.channels.connect({ kind: channel?.kind, memberId: String(channel?.memberId) }, tokens);
  pairChannel = ({ kind, memberId }: ChannelInput) => this.channels.newCode(channelKey(kind, memberId));
  setChannel = ({ kind, memberId }: ChannelInput, patch: { sendsScheduled?: boolean; agents?: string[]; ownChat?: boolean; numbers?: string[] }) => {
    const key = channelKey(kind, memberId);
    if (typeof patch?.ownChat === "boolean" || Array.isArray(patch?.numbers)) return this.channels.setWhatsApp(key, { ownChat: patch.ownChat, numbers: Array.isArray(patch.numbers) ? patch.numbers.filter((n) => typeof n === "string") : undefined });
    if (Array.isArray(patch?.agents)) return this.channels.setAgents(key, patch.agents.filter((id) => typeof id === "string"));
    return this.channels.setScheduled(key, patch?.sendsScheduled === true);
  };
  disconnectChannel = ({ kind, memberId }: ChannelInput) => this.channels.disconnect(channelKey(kind, memberId));
  /** The computer woke up. */
  wake() {
    this.channels.wake();
  }

  private saveDevice(patch: Parameters<WorkforceStore["setDevice"]>[0]): Result {
    try {
      this.deps.store.setDevice(patch);
    } catch {
      return fail("The setting could not be saved. Check that the disk is not full.");
    }
    this.deps.send({ device: this.deps.store.device });
    return done;
  }

  // ---- calls that wait for a yes ----

  private openAsks = () => [...this.asks.values()].map((a) => a.ask);

  /** The task a run belongs to. */
  private topRun(id: string): string {
    const parent = this.deps.store.runs.find((r) => r.id === id)?.parentRunId;
    return parent ? this.topRun(parent) : id;
  }

  private ask(input: Omit<Ask, "id" | "at">): Promise<"yes" | "no" | "late"> {
    if (this.stopped) return Promise.resolve("no");
    const ask: Ask = { ...input, id: crypto.randomUUID(), at: iso() };
    return new Promise((resolve) => {
      const settle = (answer: "yes" | "no" | "late") => {
        clearTimeout(timer);
        this.asks.delete(ask.id);
        this.deps.send({ asks: this.openAsks() });
        this.channels.answered(ask.id, answer);
        resolve(answer);
      };
      const timer = setTimeout(() => settle("late"), ASK_TIMEOUT);
      this.asks.set(ask.id, { ask, settle });
      this.deps.send({ asks: this.openAsks() });
      this.channels.ask(ask, this.topRun(ask.runId));
      this.deps.notify?.(`${ask.agent} needs your yes`, `${ask.connector}: ${ask.tool}`);
    });
  }

  /** The skills in what the CEO typed on the Skills page (spec section 59). */
  async findSkills(given: unknown): Promise<Result<FoundSkills>> {
    const source = readSkillSource(given);
    if (!source) return fail(SOURCE_HELP);
    try {
      return ok(await findSkills(source, this.deps.fetch, this.deps.skillsApi));
    } catch (e) {
      return fail(e instanceof ShopProblem ? e.message : SHOP_OFFLINE);
    }
  }

  answerAsk(id: string, answer: "once" | "always" | "no") {
    const one = this.asks.get(id);
    if (!one) return;
    // Replacing a file and adding a skill are asked each time.
    if (answer !== "always" || one.ask.replaces || one.ask.installs || one.ask.visits) return one.settle(answer === "once" ? "yes" : "no");
    const { connectorId, tool } = one.ask;
    const { allowedTools } = this.deps.store.device;
    this.saveDevice({ allowedTools: { ...allowedTools, [connectorId]: [...new Set([...(allowedTools[connectorId] ?? []), tool])] } });
    for (const { ask, settle } of [...this.asks.values()]) if (ask.connectorId === connectorId && ask.tool === tool) settle("yes");
  }

  /** `memberId` tests the connector with that agent's own account. */
  async testConnector(input: { id: string; url: string; token?: string; memberId?: string }): Promise<Result<ConnectorTest>> {
    const url = String(input?.url ?? "").trim();
    const { store } = this.deps;
    const item = galleryItem(url);
    // What an agent gets: a program's own sign-in tools are the owner's.
    const hidden = signInTools(item);
    const names = (tools: { name: string }[]) => ok({ tools: tools.map((t) => t.name).filter((name) => !hidden.includes(name)) });
    let memberId: string | undefined;
    if (input?.memberId !== undefined) {
      const found = this.ownAccount(input.id, input.memberId);
      if (!found.ok) return found;
      memberId = found.value.member.id;
    }
    if (isProgram(url)) {
      const connector = store.team.connectors.find((c) => c.id === input.id && c.url === url);
      try {
        return connector ? names(await this.program(connector, memberId).listTools(true)) : fail("Save the connector first.");
      } catch (e) {
        return fail(e instanceof McpError ? e.message : "The program could not be started.");
      }
    }
    if (!allowedUrl(url)) return fail("The connector URL must start with https:// (http://localhost and http://127.0.0.1 are allowed for testing).");
    const token = typeof input.token === "string" && input.token.trim() ? input.token.trim() : this.connectorToken({ id: String(input.id), url }, memberId);
    const google = item?.connect === "google";
    try {
      if (google && !(typeof token === "function" ? await token() : token)) return ok({ signIn: "This service needs you to sign in." });
      const client = new McpClient(url, token, this.deps.fetch, this.deps.appVersion);
      const tools = await client.listTools();
      if (item?.probe) {
        const r = await client.callTool(item.probe.tool, item.probe.input);
        if (r.isError) return fail(`You are signed in, but the service refused a test: ${cut(r.text, 400)}`);
      }
      return names(tools);
    } catch (e) {
      if (!(e instanceof McpSignInError)) return fail(e instanceof McpError ? e.message : "The server could not be reached.");
      try {
        await discover(url, e.challenge, this.deps.fetch, google);
        return ok({ signIn: e.refused ? "This service did not accept the token. Paste a new one, or sign in." : "This service needs you to sign in." });
      } catch (why) {
        const message = why instanceof McpError ? why.message : NEEDS_TOKEN;
        return fail(e.refused && message === NEEDS_TOKEN ? "This service did not accept the token. Check it, or paste a new one." : message);
      }
    }
  }

  /** With `memberId` the sign-in is that agent's own account for the connector (spec section 54): kept for it alone, and Google is opened on its address. */
  async signIn(id: string, memberId?: string): Promise<Result> {
    const { store } = this.deps;
    const url = store.team.connectors.find((c) => c.id === id)?.url;
    if (!url || !allowedUrl(url)) return fail("Save the connector first.");
    let own: { memberId: string; account: string } | null = null;
    if (memberId !== undefined && memberId !== null) {
      const found = this.ownAccount(id, memberId);
      if (!found.ok) return found;
      own = { memberId: found.value.member.id, account: found.value.account };
    }
    // The person's Google client goes to Google's own servers only, never to another service that points to Google's sign-in.
    const item = galleryItem(url);
    const client = item?.connect === "google" ? readGoogleClient(store.getSecret("client:google")) : null;
    if (item?.connect === "google" && !client) return fail("Add your Google client ID and secret first.");
    // One at a time: a new sign-in takes the place of one still waiting.
    this.cancelSignIn();
    const stop = (this.signingIn = new AbortController());
    try {
      const hint = own ? addressIn(own.account) : "";
      const google = client ? { ...client, scope: item!.scope!, ...(hint ? { hint } : {}) } : undefined;
      const grant = await signIn({ url, fetch: this.deps.fetch, appVersion: this.deps.appVersion, open: this.deps.openBrowser, signal: stop.signal, own: google });
      if (stop.signal.aborted) return fail("The sign-in was cancelled.");
      if (store.team.connectors.find((c) => c.id === id)?.url !== url) return fail("The connector was changed during the sign-in. Sign in again.");
      // The account may have been taken from the agent while the browser was open.
      if (own && !this.ownAccount(id, own.memberId).ok) return fail("The account was changed during the sign-in. Sign in again.");
      store.setSecret(own ? ownSecret.signIn(id, own.memberId) : secretName.signIn(id), JSON.stringify(grant));
      store.setSecret(own ? ownSecret.key(id, own.memberId) : secretName.connector(id), "");
      this.sendSecrets();
      return done;
    } catch (e) {
      return fail(stop.signal.aborted ? "The sign-in was cancelled." : (e as Error)?.message || "The sign-in did not work. Try again.");
    } finally {
      if (this.signingIn === stop) this.signingIn = null;
    }
  }

  cancelSignIn() {
    this.signingIn?.abort();
  }

  /** Signs out of a connector, or with `memberId` of that agent's own account for it. A program that signs in by itself is told too, and its files go. */
  async signOut(id: string, memberId?: string): Promise<Result> {
    const { store } = this.deps;
    const own = typeof memberId === "string" && /^[0-9A-Za-z-]{1,64}$/.test(memberId) ? memberId : undefined;
    const connector = store.team.connectors.find((c) => c.id === id), signIn = connector && galleryItem(connector.url)?.signIn;
    if (connector && signIn) await this.forgetProgram(connector, signIn, own);
    try {
      store.setSecret(own ? ownSecret.signIn(String(id), own) : secretName.signIn(String(id)), "");
    } catch {
      return fail("The sign-out could not be saved. Check that the disk is not full.");
    }
    this.sendSecrets();
    return done;
  }

  run(memberId: string, input: string, scheduleId?: unknown): Result<string> {
    const text = String(input ?? "").trim();
    if (!text) return fail("Say what the team should do.");
    const member = this.deps.store.team.members.find((m) => m.id === memberId);
    if (!member) return fail("That team member no longer exists.");
    // A scheduled job run by hand is still that job: its id, its name and its project go with it.
    const job = typeof scheduleId === "string" ? member.schedules.find((s) => s.id === scheduleId) : undefined;
    if (job?.id === SCAN_JOB_ID) return ok(this.scanJob(memberId, job, "jobnow"));
    return ok(job ? this.startJob(memberId, text, "jobnow", job) : this.engine.start(memberId, text, "task", { direct: true }).runId);
  }

  /** A message in the AI assistant (spec sections 38 and 44): one run of the chosen agent, or of a team's lead, with the origin `chat`, which Stop can end. */
  chat(memberId: unknown, input: unknown): Result<string> {
    const text = String(input ?? "").trim();
    if (!text) return fail("Write a message first.");
    const stop = new AbortController();
    const files = this.deps.chatFiles ? { files: this.deps.chatFiles.space(), shell: this.deps.store.device.subscriptionFullAccess } : {};
    // A team (spec section 44): one run of its lead, with the team and its structure.
    if (typeof memberId === "string" && memberId.startsWith(TEAM_MARK)) {
      const id = memberId.slice(TEAM_MARK.length), crew = crewById(this.deps.store.team, id);
      if (crew.id !== id) return fail("That team no longer exists.");
      if (!crew.lead) return fail("Add an agent to the team and switch it on before chatting with the team.");
      // A skill pasted into the chat box is added by the app itself, for the lead (spec section 71).
      const skill = chatSkillLine(text);
      if (skill) return ok(this.engine.addSkillFromChat(crew.lead.id, text, skill.source, teamField(crew)).runId);
      const started = this.engine.start(crew.lead.id, text, "chat", { ...teamField(crew), mode: chatMode(crew.mode), signal: stop.signal, ...files });
      this.stops.set(started.runId, stop);
      void started.done.finally(() => this.stops.delete(started.runId));
      return ok(started.runId);
    }
    const member = this.deps.store.team.members.find((m) => m.id === memberId && m.kind === "agent");
    if (!member) return fail("That agent no longer exists.");
    if (!member.enabled) return fail(stoppedAgent(member.name));
    const skill = chatSkillLine(text);
    if (skill) return ok(this.engine.addSkillFromChat(member.id, text, skill.source, { direct: true }).runId);
    const { runId, done: ended } = this.engine.start(member.id, text, "chat", { direct: true, signal: stop.signal, ...files });
    this.stops.set(runId, stop);
    void ended.finally(() => this.stops.delete(runId));
    return ok(runId);
  }

  /** Tells the window what is attached now. */
  sendAttached() {
    this.deps.send({ attached: this.deps.chatFiles?.attached ?? [] });
  }

  /** One onboarding run for an agent that is active and not already in one (spec section 29). */
  onboard(memberId: unknown): Result<string> {
    const { team } = this.deps.store;
    const member = team.members.find((m) => m.id === memberId && m.kind === "agent");
    if (!member) return fail("That agent no longer exists.");
    if (isOutside(member)) return fail(NOT_ONBOARDED(member.name));
    if (!member.enabled) return fail(stoppedAgent(member.name));
    if (this.deps.store.runs.some((r) => r.origin === ONBOARDING && r.memberId === member.id && r.status === "running")) return fail(`${member.name} is being onboarded now.`);
    return ok(this.engine.start(member.id, onboardingInput(team), ONBOARDING, { direct: true }).runId);
  }

  /** One re-training run for an agent that is active and not already in one (spec section 79). */
  retrain(memberId: unknown): Result<string> {
    const { team, runs } = this.deps.store;
    const member = team.members.find((m) => m.id === memberId && m.kind === "agent");
    if (!member) return fail("That agent no longer exists.");
    if (isOutside(member)) return fail(NOT_ONBOARDED(member.name));
    if (!member.enabled) return fail(stoppedAgent(member.name));
    if (beingRetrained(runs, member.id)) return fail(`${member.name} is being re-trained now.`);
    return ok(this.startRetraining(member));
  }
  /** Re-train all now: every active agent that is not at it. The value is how many started. */
  retrainAll(): Result<number> {
    const { team, runs } = this.deps.store;
    const agents = team.members.filter((m) => m.kind === "agent" && m.enabled && !isOutside(m) && !beingRetrained(runs, m.id));
    agents.forEach(this.startRetraining);
    return ok(agents.length);
  }

  // ---- a goal that runs as a loop (spec section 36) ----

  /** The newest run of each loop, by the id of its goal, while the app is open. */
  private goalRuns = new Map<string, string>();
  private goalGoing = (goalId: string) => {
    const id = this.goalRuns.get(goalId);
    return !!id && this.deps.store.runs.some((r) => r.id === id && r.status === "running");
  };
  /** A loop found in `evaluating` or `acting` with no run going becomes a problem. */
  private recoverGoals() {
    try {
      const next = recoverLoops(this.deps.store.team, this.goalGoing);
      if (next) this.saveTeam(next);
    } catch {
      // Tried again when the app opens next.
    }
  }

  /** What the CEO does on the CEO Goals page. Entering `evaluating` or `acting` starts one run of the loop's agent. */
  goal(action: GoalAction): Result {
    try {
      const result = goalAction(this.deps.store.team, action);
      if (!result.ok) return fail(result.error);
      if (result.team !== this.deps.store.team) this.saveTeam(result.team);
      if (result.run) this.startGoalRun(action.goal);
      return done;
    } catch (e) {
      return fail(e instanceof TeamFileError ? e.message : "The change could not be saved. Check that the disk is not full.");
    }
  }

  private startGoalRun(goalId: string) {
    const { team } = this.deps.store;
    const loop = loopOf(team, goalId), goal = team.goals?.find((g) => g.id === goalId);
    if (!loop || !goal || !loopRuns(loop)) return;
    const { runId, done: ended } = this.engine.start(loop.agent, goalTask(loop.phase ?? "evaluate", goal.name, loop.steps), GOAL, { direct: true, goal: goalId, goalName: goal.name });
    this.goalRuns.set(goalId, runId);
    void ended.then((run) => {
      if (this.stopped) return;
      // Thrown away when the loop was stopped meanwhile, or when this is not its newest run.
      try {
        const next = goalRunEnded(this.deps.store.team, goalId, run, this.goalRuns.get(goalId));
        if (!next) return;
        this.saveTeam(next);
        const goalName = this.deps.store.team.goals?.find((g) => g.id === goalId)?.name ?? loop.name;
        this.deps.notify?.(`Goal: ${goalName}`, run.status === "succeeded" ? (loop.phase === "act" ? "The report waits for your review." : "The plan waits for your approval.") : "The agent hit a problem.");
      } catch {
        // The run is there to read; the loop is found without a run when the app opens next.
      }
    });
  }

  // ---- planner lists become projects, and a sample is cleared ----

  /**
   * No Lists (spec section 36): the lists of an older planner become projects. The team is saved first, and the caller
   * saves the planner it gets back; when the team cannot be saved the planner is returned with its lists, for the next time.
   */
  adoptLists(data: PlannerData): PlannerData {
    try {
      const moved = listsToProjects(data, this.deps.store.team);
      if (!moved.changed) return data;
      if (moved.team !== this.deps.store.team) this.saveTeam(moved.team);
      return moved.data;
    } catch {
      return data;
    }
  }

  /** Clear sample data (spec section 37): a new, empty team, an empty run history, and a planner without the sample's items. Device settings stay. */
  clearSample(): Result {
    const { store, planner } = this.deps;
    const sample = store.team.sample;
    if (!sample) return fail("No sample company is loaded.");
    try {
      const items = planner.get(), kept = withoutSampleItems(items, sample);
      if (kept !== items) planner.set(kept);
      this.goalRuns.clear();
      this.saveTeam(clearedTeam());
      store.clearRuns();
      this.deps.send({ runs: store.runs, usage: { ...store.usage } });
      return done;
    } catch (e) {
      return fail(e instanceof TeamFileError ? e.message : "The sample could not be cleared. Check that the disk is not full.");
    }
  }

  /** The running executions of scheduled jobs and of the AI assistant, so that one can be stopped (spec sections 27 and 38). */
  private stops = new Map<string, AbortController>();
  /** A run of a scheduled job records the id of its job, and its name as it is now. */
  private startJob(memberId: string, text: string, origin: "schedule" | "jobnow", job: Schedule): string {
    const stop = new AbortController();
    const { runs, team } = this.deps.store, rules = reportRules(job, toldBefore(runs, jobsNow(team), Date.now()));
    const { runId, done } = this.engine.start(memberId, text, origin, { rules, ...(origin === "jobnow" ? { direct: true } : {}), projectId: job.projectId, job: job.id, jobName: job.name.trim() || "Untitled job", signal: stop.signal });
    this.stops.set(runId, stop);
    void done.finally(() => this.stops.delete(runId));
    return runId;
  }
  stopRun(runId: unknown): Result {
    const stop = typeof runId === "string" ? this.stops.get(runId) : undefined;
    if (!stop) return fail("That execution is no longer running.");
    stop.abort();
    return ok(undefined);
  }
  // ---- Scans for the Company Ontology (spec section 74) ----
  // Every way into a scan is here, and each is reached only from the window, on the CEO's press, or from the app's own
  // clock while a standing authorisation stands. No agent tool, channel, webhook or command calls any of it.

  /** The folders and files the open sheet holds, with their paths: here only, never in the window or the team file. */
  private scanPicked: AttachedAt[] = [];
  /** The scan the CEO started that reads now. */
  private scanRun: { runId: string; stop: AbortController } | null = null;
  private scanProblem = "";
  private scanState = (): ScanNow => ({ busy: !!this.scanRun, runId: this.scanRun?.runId ?? null, problem: this.scanProblem });
  private sendScan() {
    this.deps.send({ scan: this.scanState() });
  }
  private shown = (list: AttachedAt[]) => list.map(({ id, name, kind }) => ({ id, name, kind }));

  /** A scan whose record still says it runs, though none does, has failed: the app was closed meanwhile. */
  private tidyScans() {
    const { store } = this.deps, scans = store.team.ontologyScans ?? [];
    if (this.deps.warning || !scans.some((r) => r.status === "running" && !this.engine.scans.has(r.id))) return;
    try {
      this.saveTeam(withScans(store.team, tidyScans(scans, new Date(), this.engine.scans)));
    } catch {
      // Tried again the next time the app starts.
    }
  }

  /** The sheet opens: nothing is chosen yet. Nothing is read here. */
  scanSheet(): ScanSheet {
    this.scanPicked = [];
    const through = (source: ConnectorSource) => this.scanConnectors(source).map((c) => ({ id: c.id, name: c.name }));
    return { connectors: { email: through("email"), calendar: through("calendar"), documents: through("documents"), accounts: through("accounts") }, picked: [] };
  }
  /** The connectors a scan can read a source through: connected in the app itself. */
  private scanConnectors = (source: ConnectorSource) => connectorsFor(source, this.deps.store.team).filter((c) => this.ownConnected(c));

  /** What the CEO chose in the computer's own dialog. Nothing is opened: the places are only noted. */
  scanPick(paths: unknown): Result<ScanSheet["picked"]> {
    const files = this.deps.chatFiles;
    if (!files) return fail("This app cannot open files.");
    try {
      this.scanPicked = files.scanAdd(this.scanPicked, Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string" && path.isAbsolute(p)) : []);
      return ok(this.shown(this.scanPicked));
    } catch (e) {
      return fail(e instanceof Error && e.message ? e.message : "That could not be chosen.");
    }
  }

  scanRemove(id: unknown): Result<ScanSheet["picked"]> {
    this.scanPicked = this.scanPicked.filter((p) => p.id !== id);
    return ok(this.shown(this.scanPicked));
  }

  /** The CEO pressed Authorise This Scan, or Authorise and Schedule. One scan starts now. */
  scanAuthorise(input: unknown): Result<string> {
    const { store } = this.deps, team = store.team;
    const o = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    if (this.scanRun) return fail(SCAN.reading);
    if (!store.device.consent) return fail(CONSENT_NEEDED);
    const agent = team.members.find((m) => m.id === o.agentId && canScan(m));
    if (!agent) return fail(SCAN.noAgent);
    const chosen: Record<string, unknown> = {};
    for (const source of CONNECTOR_SOURCES) {
      const wanted = o[source] && typeof o[source] === "object" ? (o[source] as Record<string, unknown>) : null;
      if (!wanted) continue;
      const connector = this.scanConnectors(source).find((c) => c.id === wanted.connectorId);
      if (!connector) return fail(source === "email" ? SCAN.noEmail : SCAN.noConnector);
      chosen[source] = { connectorId: connector.id, connector: connector.name, days: o.days, ...(source === "email" ? { phrase: scanLine(typeof wanted.phrase === "string" ? wanted.phrase : "", SCAN_LIMITS.phrase) } : {}) };
    }
    const places = this.scanPicked;
    const sources = readSources({ ...chosen, ...(o.work === true ? { work: { days: o.days } } : {}), folders: places.map((p) => p.name) });
    if (sourcesEmpty(sources)) return fail(SCAN.nothingChosen);
    const by = ceoOf(team)?.name.trim() || "The CEO", now = new Date();
    const wanted = o.standing && typeof o.standing === "object" ? (o.standing as Record<string, unknown>) : null;
    try {
      if (wanted) {
        // The end of the chosen day, on this computer's clock; never later than 365 days from now.
        const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(wanted.until ?? ""));
        const until = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), 23, 59, 59) : null;
        if (!until || until.getTime() <= now.getTime()) return fail("Pick a day from tomorrow on.");
        const every = (SCAN_EVERY as readonly string[]).includes(String(wanted.every)) ? (wanted.every as ScanEvery) : "weekly";
        const standing: ScanStanding = { id: newId(), by, at: iso(now), until: standingUntil(iso(until), iso(now)), every, agentId: agent.id, sources, device: this.deps.deviceName };
        // The job, on this agent and on no other: switched on, at 9:00, with the fixed instructions.
        const old = team.members.flatMap((m) => m.schedules).find((s) => s.id === SCAN_JOB_ID);
        const { note: _note, ...kept } = old ?? newSchedule();
        const job: Schedule = { ...kept, id: SCAN_JOB_ID, name: SCAN_JOB_NAME, prompt: SCAN_JOB_INSTRUCTIONS, enabled: true, kind: "cron", cron: EVERY_CRON[every], changedAt: iso(now) };
        const before = store.team;
        const next = withScans({ ...team, members: team.members.map((m) => ({ ...m, schedules: [...m.schedules.filter((s) => s.id !== SCAN_JOB_ID), ...(m.id === agent.id ? [job] : [])] })) }, team.ontologyScans ?? [], standing);
        this.deps.chatFiles?.keepScanPlaces(places);
        this.saveTeam(next);
        // It counts from now: the first scan is the one the press starts.
        store.setDevice({ firstSeen: { ...store.device.firstSeen, [SCAN_JOB_ID]: iso(now) } });
        this.recount(before, next);
      }
      const stop = new AbortController();
      const { runId, done } = this.engine.scan(agent.id, { sources, by, ...(places.length && this.deps.chatFiles ? { files: this.deps.chatFiles.scanFiles(places) } : {}), signal: stop.signal });
      this.scanRun = { runId, stop };
      this.scanProblem = "";
      this.scanPicked = [];
      this.stops.set(runId, stop);
      void done.then((record) => {
        this.scanProblem = record.status === "failed" ? record.note ?? SCAN.didNotFinish : "";
      }).finally(() => {
        this.stops.delete(runId);
        this.scanRun = null;
        this.sendScan();
      });
      this.sendScan();
      return ok(runId);
    } catch (e) {
      if (e instanceof TeamFileError) return fail(e.message);
      return fail("The authorisation could not be saved. Check that the disk is not full, then try again.");
    }
  }

  /** Stops the scan the CEO started. */
  scanStop(): Result {
    if (!this.scanRun) return fail("No scan is reading now.");
    this.scanRun.stop.abort();
    return done;
  }

  /** The CEO withdrew the standing authorisation: the job and the kept places go with it. Proposals that wait stay. */
  scanWithdraw(): Result {
    const { store } = this.deps, team = store.team;
    try {
      this.saveTeam(withScans({ ...team, members: team.members.map((m) => (m.schedules.some((s) => s.id === SCAN_JOB_ID) ? { ...m, schedules: m.schedules.filter((s) => s.id !== SCAN_JOB_ID) } : m)) }, team.ontologyScans ?? [], null));
      this.deps.chatFiles?.keepScanPlaces(null);
      return done;
    } catch {
      return fail("The change could not be saved. Check that the disk is not full, then try again.");
    }
  }

  /**
   * The job Ontology scan. It checks the standing authorisation first: while it stands on this computer the app runs
   * the same scan as the button; else nothing is read and the run says why. The job's own text is never used.
   */
  private scanJob(memberId: string, job: Schedule, origin: "schedule" | "jobnow"): string {
    const { store } = this.deps, team = store.team, standing = team.ontologyScanStanding, named = { id: job.id, name: SCAN_JOB_NAME };
    const places = this.deps.chatFiles?.scanPlaces ?? [];
    let state: StandingState = standingState(standing, new Date(), this.deps.deviceName, team.members);
    // The folders are on the computer the authorisation was given on, and on no other.
    if (state.kind === "stands" && standing!.sources.folders?.length && (!places.length || !this.deps.chatFiles)) state = { kind: "elsewhere", device: standing!.device };
    // The job belongs to the agent of the authorisation: on another member it reads nothing.
    if (state.kind === "stands" && standing!.agentId !== memberId) state = { kind: "noAgent" };
    if (state.kind !== "stands" || !standing) {
      const day = state.kind === "ended" ? scanDay(state.at) : "";
      if (state.kind === "ended") {
        // It says so once, then stays off until the CEO gives a new one.
        try {
          this.saveTeam({ ...team, members: team.members.map((m) => (m.id === memberId ? { ...m, schedules: m.schedules.map((s) => (s.id === job.id ? { ...s, enabled: false, note: endedNote(day) } : s)) } : m)) });
        } catch {
          // It is switched off at the next run.
        }
      }
      return this.engine.unread(memberId, origin, named, SCAN_JOB_INSTRUCTIONS, whyNot(state, day)).id;
    }
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), SCAN_LIMITS.minutes * 60_000);
    const { runId, done } = this.engine.scan(standing.agentId, { sources: standing.sources, by: standing.by, standing: true, from: goesOnFrom(standing, team.ontologyScans ?? [], new Date()), ...(places.length && this.deps.chatFiles ? { files: this.deps.chatFiles.scanFiles(places) } : {}), job: named, origin, signal: stop.signal });
    this.stops.set(runId, stop);
    void done.finally(() => {
      clearTimeout(limit);
      this.stops.delete(runId);
    });
    return runId;
  }

  /** The CEO's yes or no on one proposal. Accept puts it into the ontology as the CEO's own change (section 26). */
  scanDecide(input: unknown): Result {
    const o = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    const edited = o.edited && typeof o.edited === "object" ? (o.edited as Record<string, unknown>) : null;
    const found = waitingProposals(this.deps.store.team).find((w) => w.scan.id === o.scanId && w.proposal.id === o.proposalId);
    if (!found) return fail(SCAN.notWaiting);
    const wanted: ScanProposal = edited
      ? { ...found.proposal, page: cleanTitle(typeof edited.page === "string" ? edited.page : ""), text: typeof edited.text === "string" ? edited.text : "", ...(found.proposal.kind === "replace" ? { find: scanLine(typeof edited.find === "string" ? edited.find : "", 100_000) } : {}) }
      : found.proposal;
    return this.decide(found.scan.id, wanted, o.accept === true);
  }

  private decide(scanId: string, proposal: ScanProposal, accept: boolean): Result {
    const { store } = this.deps;
    try {
      let team = store.team;
      const at = iso();
      if (accept) {
        const applied = applyProposal(proposal, team.ontology ?? []);
        if (!applied.ok) return fail(applied.error);
        const saved = applyOp(team, { type: "ontology.save", page: { id: applied.page.id ?? newId(), title: applied.page.title, text: applied.page.text } }, store.device.defaultModel, store.device.defaultRunner);
        if (!saved.ok) return fail(saved.error);
        team = saved.team;
      }
      const scans = decideProposal(team.ontologyScans ?? [], scanId, { ...proposal, text: accept ? plainText(proposal.text) : proposal.text, status: accept ? "accepted" : "rejected", decidedAt: at });
      if (!scans) return fail(SCAN.notWaiting);
      this.saveTeam(withScans(team, scans));
      return done;
    } catch (e) {
      if (e instanceof TeamFileError) return fail(e.message);
      return fail("The change could not be saved. Check that the disk is not full, then try again.");
    }
  }

  /** Accept All: each one as it stands. One that cannot be put in stays in the list, and the value says why. */
  scanAcceptAll(): Result<Record<string, string>> {
    const problems: Record<string, string> = {};
    // The oldest scan first, so that lines are added in the order they were found.
    for (const { scan, proposal } of waitingProposals(this.deps.store.team).reverse()) {
      const r = this.decide(scan.id, proposal, true);
      if (!r.ok) problems[proposal.id] = r.error;
    }
    return ok(problems);
  }

  /** The pages of the Company Ontology as files: a name and the text. */
  ontologyFiles(): { name: string; text: string }[] {
    const used = new Set<string>();
    return (this.deps.store.team.ontology ?? []).map((p) => {
      let name = fileOfPage(p.title);
      for (let n = 2; used.has(name.toLowerCase()); n++) name = fileOfPage(`${p.title} ${n}`);
      used.add(name.toLowerCase());
      return { name, text: p.text.endsWith("\n") ? p.text : `${p.text}\n` };
    });
  }

  /** Gives a task to one agent or person, or to a team: a card, or a run of its first member. The value is the run's id, or null for a card. */
  giveTask({ itemId, text, to: only, teamId, mode, memberId, projectId }: TaskInput): Result<string | null> {
    const { store, planner } = this.deps;
    const item = itemId ? planner.get().items.find((i) => i.id === itemId && i.kind === "task" && !i.done) : null;
    if (itemId && !item) return fail("That task is no longer open.");
    const task = item ? [item.title, item.notes.trim()].filter(Boolean).join("\n\n") : String(text ?? "").trim();
    if (!task) return fail("Say what the team should do.");
    const title = (item?.title ?? task.split("\n")[0]).slice(0, 120), detail = task === title ? "" : title === item?.title ? item.notes.trim() : task;
    // A task carries its own project (spec section 31); one that is gone or archived is left out, not an error.
    const own = projectId ? undefined : projectById(store.team, item?.projectId);
    const project = projectId ? projectById(store.team, projectId) : own && !own.archived ? own : undefined;
    if (projectId && (!project || project.archived)) return fail("That project is no longer open for new work.");
    const link = { ...(item ? { itemId: item.id } : {}), ...(project ? { projectId: project.id } : {}) };
    // A task of a project goes to the project's team or to one of its members, and to no one else (spec section 34).
    if (only) {
      const member = store.team.members.find((m) => m.id === only && m.enabled);
      if (!member) return fail("That member is no longer on the team, or is switched off.");
      if (project && !projectTakesMember(store.team, project, only)) return fail(outsideProject(project));
      if (member.kind === "agent") return ok(this.engine.start(only, task, "task", { ...link, direct: true, alone: true }).runId);
      const saved = this.edit({ type: "card.save", card: newCard({ title, detail, status: "todo", assigneeId: only, ...link }) });
      return saved.ok ? ok(null) : saved;
    }
    if (teamId && crewById(store.team, teamId).id !== teamId) return fail("That team no longer exists.");
    if (project && !projectTakesTeam(store.team, project, teamId ?? EVERYONE)) return fail(outsideProject(project));
    if (mode !== undefined && !MODES.includes(mode)) return fail("That structure is not known.");
    const { crew, board, to, problem } = routeTask(store.team, { teamId, mode, memberId });
    if (problem) return fail(problem);
    if (!board) return ok(this.engine.start(to!.id, task, "task", { ...teamField(crew), mode, ...link }).runId);
    const card = newCard({ title, detail, status: to ? "todo" : "triage", assigneeId: to?.id ?? null, ...teamField(crew), ...link });
    // The mark first: the board may start the card at once.
    if (crew.id === EVERYONE && store.team.mode !== "kanban") this.saveDevice({ boardCards: [...store.device.boardCards, card.id] });
    const saved = this.edit({ type: "card.save", card });
    return saved.ok ? ok(null) : saved;
  }

  clearRuns(): Result {
    this.deps.store.clearRuns();
    this.deps.send({ runs: this.deps.store.runs, usage: { ...this.deps.store.usage } });
    return done;
  }

  exportText() {
    return this.deps.store.exportText();
  }

  /** Checks a file chosen for import. Nothing changes until `importApply` gets the token back. */
  importCheck(file: string, json: string): Result<ImportPreview> {
    const { store } = this.deps;
    try {
      const team = store.checkImport(json);
      const token = crypto.randomUUID();
      this.pendingImport = { token, team };
      return ok({ token, file, incoming: { members: team.members.length, cards: team.cards.length }, replaces: { members: store.team.members.length, cards: store.team.cards.length } });
    } catch (e) {
      this.pendingImport = null;
      return fail(e instanceof TeamFileError ? `This file was not imported. ${e.message}` : "This file could not be read.");
    }
  }

  importApply(token: string): Result {
    const pending = this.pendingImport;
    this.pendingImport = null;
    if (!pending || pending.token !== token) return fail("Choose the file again.");
    try {
      this.saveTeam(pending.team);
      this.recoverGoals();
      return done;
    } catch {
      return fail("The team could not be saved. Check that the disk is not full.");
    }
  }
}
