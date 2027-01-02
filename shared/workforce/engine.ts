// Running an agent (spec section 3): the system prompt, the tools it is offered, the model loop and
// its limits, the run record, and the outgoing webhooks when a top-level run ends.
//
// Nothing here knows about Electron. The host supplies the team, the planner, secrets and `fetch`.
import { ACCOUNT_CONNECTORS_SWITCH, isDefault, leftOutQuietly } from "./defaults";
import { readPage, searchPages } from "./ontology";
import { galleryItem } from "./gallery";
import { McpClient, McpError, McpSignInError, mcpToolName, type McpSource, type McpTool, type McpToken } from "./mcp";
import { placeOf, put } from "./allowList";
import { KEPT_BY_CEO } from "./memoryRules";
import { MEMORY_OFF } from "./agentsFile";
import { REVIEWS_PER_DAY, asked, deservesReview, diaryEntry, levelText, levelsFor, meantForAll, recall, reviewText, standingInstructions, type MemoryLevel } from "./memory";
import { openConversation } from "./models";
import { plannerAdd, plannerList } from "./plannerTools";
import { isProgram } from "./program";
import { systemPrompt } from "./prompt";
import { FILES_MODEL_CALLS, FILE_TOOLS, FileProblem, NOTHING_ATTACHED, attachedText, fileTools, type FileSpace, type Picture } from "./files";
import { findKnowledge, searchKnowledge } from "./knowledge";
import { skillsOf } from "./library";
import { OUTPUT_TOOLS, about, checkName, outputTools, readDeck, readFilm, readPage as readPicture, type Output, type OutputKind, LINK_HELP, PAGE_OPEN, readLink } from "./outputs";
import { ALREADY, CHAT_ADDED, CHAT_NO_ANSWER, CHAT_SAID_NO, CHAT_WHICH, FILES_HINT, INSTALLED, SKILL_INSTALL, SOURCE_HELP, ShopProblem, readSkillSource, sourceLabel, whichSkill, type FoundSkills, type SkillSource } from "./skillsShop";
import { EVERYONE, crewById, reachable, teamField, type Crew } from "./teams";
import { ProviderError, missingKey, providerInfo, scrub, type ToolAnswer, type ToolCall, type ToolDef } from "./providers";
import { INSTRUCTIONS_FULL, addCard, addMemory, allowedUrl, ceoName, ceoOf, cleanName, cleanNote, commentCard, dropMemory, findCard, findMember, findMemory, isOutside, isStatus, allLearnedSkills, memberName, newCard, newSkill, outsideUrl, patchCard, projectField } from "./team";
import { A2AError, NOT_ONBOARDED, OUTSIDE_ANSWER, askOutside, askedBack, conversation, inputRequired, messagePrompt, nextMessage } from "./a2a";
import { ONBOARDING, confirmation, confirmed, stoppedAgent } from "./onboarding";
import { RETRAINING, retrained } from "./retraining";
import { LEARNED_MAX, LEARNED_TEXT_MAX, LEVELS, OWNER_ORIGINS, REVIEW, STOPPED, TIDY, cut, id8, iso, type Ask, type Card, type Connector, type DiaryEntry, type Member, type MemoryNote, type Mode, type Origin, type ProviderId, type Run, type RunA2A, type RunStep, type Skill, type Team } from "./types";
import { ACCOUNT_LABEL, accountPrompt, doorFor, isAccount, readsOnly, type AccountConnector, type Accounts } from "./accounts";
import { NEEDS_SIGN_IN, accountOf, askLabel, connectionKey, signInTools } from "./agentAccounts";
import { subscriptionModel, subscriptionOf, type SubscriptionKind } from "./subscriptions";
import { UsageCount } from "./usage";
import { outgoingBody, sendOutgoing } from "./webhooks";
import { STEP_TOOL, flowStart, stepPrompt, stepReport, stepTool } from "./workflow";
import { SCAN, SCAN_JOB_ID, SCAN_LIMITS, SCAN_LIST_TOOL, SCAN_ORIGIN, SCAN_READ_TOOL, CONNECTOR_SOURCES, ScanSession, WORK_LIST_TOOL, WORK_READ_TOOL, answerNote, cannotHold, connectorsFor, finishedWork, freshProposals, jobReport, keepScan, notATool, parseScanAnswer, scanInput, scanSummary, scanSystemPrompt, sourceTool, waitingProposals, type ScanAnswer, type ScanFiles, type ScanProposal, type ScanRecord, type ScanSources } from "./ontologyScan";
import type { PlannerData } from "../types";

export const MAX_MODEL_CALLS = 12;
/** A run on a subscription makes its own model calls, so its tool calls are what is limited. */
export const MAX_CLI_TOOL_CALLS = 60;
/** A scan on a subscription (spec sections 74 and 78): all its searches, looks, emails, documents, work and files, and the pages it opens. */
export const SCAN_CLI_TOOL_CALLS = 300;
export const TOO_MANY_CALLS = `That was the last tool call of this task (${MAX_CLI_TOOL_CALLS}). Nothing was done. Answer now with what you have.`;
export const MAX_DEPTH = 3;
export const MAX_CHILD_RUNS = 20;
const STEP_MAX = 4000;
/** A connector with more tools than this is offered as a search and a call: every tool's description goes to the model each time. */
export const LIST_LIMIT = 60;
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

export const CONSENT_NEEDED = "Agents are waiting for your consent. Agree in Company Setting ▸ Agents before any task is sent to a model provider.";
export const TOO_DEEP = "Too many hand-offs in a row. Answer with what you have.";
export const TOO_MANY_RUNS = "Too many runs for one task. Answer with what you have.";
export { STOPPED };
export const HUMAN_APPROVES = "A human approves finished cards. Set the status to review instead of done.";

export const SAID_NO = "The person said no. Nothing was done. Do not try this again; say in your answer what you wanted to do.";
export const SAVED = "Saved to memory", FORGOT = "Removed from memory", LEARNED = "Learned a skill";
export const NO_ANSWER = "No one answered within 10 minutes. Nothing was done. Do not try this again; say in your answer what is waiting for their yes.";

export interface EngineHost {
  team(): Team;
  setTeam(team: Team): void;
  planner(): PlannerData;
  setPlanner(data: PlannerData): void;
  addRun(run: Run): void;
  updateRun(run: Run): void;
  /** A top-level run and its webhooks are done. */
  finished?(run: Run): void;
  /** A scan for the Company Ontology is done (spec section 74). Its run is written to the log; no webhook was sent and no channel is told. */
  scanFinished?(run: Run): void;
  /** The key is used for the request and nothing else; it is never stored on a run or logged. */
  provider(id: ProviderId): { apiKey: string | null; baseUrl: string };
  /** With `memberId`: the key or sign-in of that agent's own account for the connector (spec section 54), never the company's. */
  connectorToken(connector: Connector, memberId?: string): McpToken;
  /** A connector that is a program on this computer; throws McpError when it is not set up here. With `memberId` it runs with that agent's own account. */
  program(connector: Connector, memberId?: string): McpSource;
  /** True when a key, a sign-in or settings of this agent's own account for the connector are kept on this device. Without it, no agent has one here. */
  hasOwnAccount?(connector: Connector, memberId: string): boolean;
  /** For a program that signs in by itself: true when somebody is signed in, for the company's account or with `memberId` that agent's own. Left out: not checked. */
  programSignedIn?(connector: Connector, memberId?: string): boolean;
  /** True when the person lets agents run this tool without asking. */
  mayRun(connectorId: string, tool: string): boolean;
  /** Waits for the person's answer to one call. No answer in 10 minutes is "late". */
  ask(ask: Omit<Ask, "id" | "at">): Promise<"yes" | "no" | "late">;
  webhookSecret(webhookId: string): string | null;
  consent(): boolean;
  fetch: typeof fetch;
  now(): Date;
  /** True for a card of the whole company that goes through the board although its structure is another one. */
  onBoard?(cardId: string): boolean;
  keepOnBoard?(cardId: string): void;
  /** An agent's diary on this device, oldest first (spec section 17). Without it agents have no diary. */
  diary?(memberId: string): DiaryEntry[];
  addDiary?(memberId: string, entry: DiaryEntry): void;
  /** False when looking back is switched off for all agents on this device. On when left out. */
  learning?(): boolean;
  /** The run history, to count an agent's reviews of today. */
  allRuns?(): Run[];
  /**
   * Runs one agent through the Claude Code or Codex program on this computer and gives its answer (spec section 15).
   * It throws a RunFailure that says what to do when the program is missing or not signed in. A host without it
   * (a phone) runs such an agent on its model with an API key.
   */
  subscription?(job: SubscriptionJob): Promise<string>;
  /** The skills in a public GitHub repository (spec section 59). It throws a ShopProblem with the words to say. A host without it has no skill_install. */
  findSkills?(source: SkillSource): Promise<FoundSkills>;
  /** The access token of an agent on another A2A server (spec section 76). Kept on the device, never in the team. */
  outsideToken?(memberId: string): string;
  /** Opens an https page in the CEO's browser (spec section 58). Without it there is no page_open. */
  openLink?(url: string): Promise<void>;
  /** What the owner's Claude and ChatGPT accounts have connected (spec section 52). Without it no agent uses an account's connector. */
  accounts?(): Promise<Accounts>;
  /** True when the owner connected this connector in the app itself: a key, a sign-in, a program, or one that needs none. */
  ownConnected?(connector: Connector): boolean;
  deviceName: string;
  appVersion: string;
}

/** What the host needs to run an agent on a subscription. `call` runs one of the tools and records the step. */
export interface SubscriptionJob {
  kind: SubscriptionKind;
  /** The agent's name, for messages. */
  name: string;
  system: string;
  input: string;
  /** Empty: the subscription's own default model. */
  model: string;
  effort: string;
  tools: ToolDef[];
  call(name: string, input: Record<string, unknown>): Promise<{ text: string; isError: boolean; picture?: Picture }>;
  signal?: AbortSignal;
  /**
   * A scan for the Company Ontology (spec section 74): the program is started with no tools of its own and the team's
   * tool server as its only server, whatever the device settings say. Only Claude Code can be held so.
   */
  scan?: boolean;
  /** The device setting "Agents on a subscription may use the shell and edit files". The host sets it. */
  fullAccess?: boolean;
  /** Where the host adds the tokens the program reported (spec section 61). */
  usage?: UsageCount;
  /**
   * Connectors of the owner's own AI account that this agent was given (spec section 52), and every other server of
   * Claude Code, to leave out. The program makes these calls itself; `approve` says whether one may run (null), or why not.
   */
  account?: { items: AccountConnector[]; others: string[]; approve(item: AccountConnector, tool: string, input: Record<string, unknown>): Promise<string | null>; note(title: string, detail: string): void };
}

/** A failure with a message written for the admin. */
export class RunFailure extends Error {}

interface ToolOutcome { text: string; isError: boolean; title?: string; detail?: string; picture?: Picture }
interface Tool { def: ToolDef; kind: RunStep["kind"]; run(input: Record<string, unknown>): Promise<ToolOutcome> | ToolOutcome }
interface McpEntry { client: McpSource; tools: McpTool[] }
/** The connectors of the agent's own AI account that one run uses. */
interface AccountUses { items: { item: AccountConnector; connector: Connector }[]; others: string[] }
/** What the runs under one top-level run share. */
interface Tree extends Work {
  /** Who the top-level run is of. */ memberId: string; children: number; mcp: Map<string, Promise<McpEntry>>;
  /** The top-level run. */
  top?: Run;
  /** The owner's own words started this. Only then can its first agent save an instruction or a handbook entry. */
  fromOwner: boolean;
  /** Agents may keep a skill from this work: the owner started it, or it looks back at such work. */
  mayLearn: boolean;
  /** The owner's whole request, for the agents who are handed a part of it. */
  request: string;
  /** An agent looks back at a finished task: only its memory and skill tools. */
  reviewing?: boolean;
  /** The daily tidy of a memory (spec section 67): no tools, no diary, no look back. */
  tidying?: boolean;
  /** The A2A messages between members so far (spec section 76), newest first. */
  talk: Run[];
  /** Finished runs worth looking back at, once the owner has the answer. */
  reviews: { run: Run; fromOwner: boolean }[];
}
/**
 * What a task is for: its team (none: the whole company), a structure picked for it alone, and its to-do.
 * `direct` is a task given to one agent and not a team; with `alone` it can hand nothing to anyone.
 */
export interface Work { teamId?: string; mode?: Mode; itemId?: string; /** The project it is for; the runs it starts keep it. */ projectId?: string; /** The id of the scheduled job it belongs to, and the name the job has now. */ job?: string; jobName?: string; /** The id of the company goal whose loop starts it, and the goal's name now. */ goal?: string; goalName?: string; direct?: boolean; alone?: boolean; /** What the app adds to the prompt of the first agent, such as how a job reports (spec section 39). It is not part of the task. */ rules?: string; /** Ends the task, with everything under it. */ signal?: AbortSignal; /** What the CEO attached to the chat (spec section 57). Nothing in it: the agent says how to attach. */ files?: FileSpace; /** The device setting that lets an agent on a subscription use the shell itself. */ shell?: boolean; /** A scan for the Company Ontology that the CEO authorised (spec section 74). The run then has only tools that read. Only `Engine.scan` sets it. */ scan?: ScanSession; /** The A2A message from outside that starts it, and the id its run gets (spec section 76). */ a2a?: RunA2A; runId?: string }

/** What the app gives to start one authorised scan. */
export interface ScanStart {
  sources: ScanSources;
  /** The CEO who authorised it, by name. */
  by: string;
  /** Under the standing authorisation, by the scheduled job. */
  standing?: boolean;
  /** The chosen folders and files, held to what the CEO picked. */
  files?: ScanFiles;
  /** Where it goes on from: the last scan under the same authorisation (spec section 78). */
  from?: { since: Date; last: Date } | null;
  /** The scheduled job it runs for, whose run is a report for CEO Update. */
  job?: { id: string; name: string };
  origin?: "schedule" | "jobnow";
  signal?: AbortSignal;
}

const ok = (text: string, title?: string): ToolOutcome => ({ text, isError: false, title });
const err = (text: string, title?: string): ToolOutcome => ({ text, isError: true, title });
const names = (members: Member[]) => members.map((m) => m.name).join(", ") || "no one";
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const schema = (properties: Record<string, unknown>, required: string[]) => ({ type: "object", properties, required });
const s = (description: string) => ({ type: "string", description });

/** The tools that match a search best: a word in the name counts more than one in the description. */
export function findTools(query: string, tools: McpTool[]): McpTool[] {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const score = (t: McpTool) => words.reduce((n, w) => n + (t.name.toLowerCase().includes(w) ? 3 : 0) + (t.description.toLowerCase().includes(w) ? 1 : 0), 0);
  return tools.map((t) => ({ t, n: score(t) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.t);
}

/** The fixed tool definitions of spec section 3. */
export const TOOL_DEFS = {
  delegate_task: { name: "delegate_task", description: "Hand a task to one of your direct reports and get their answer back.", schema: schema({ to: s("The direct report's name or id."), task: s("What they should do, with everything they need to know.") }, ["to", "task"]) },
  send_message: { name: "send_message", description: "Send a message to any other team member and get their reply.", schema: schema({ to: s("The team member's name or id."), message: s("The message, with everything they need to know.") }, ["to", "message"]) },
  board_list: { name: "board_list", description: "List the cards on the team board.", schema: schema({ status: s("Only cards with this status: triage, todo, running, blocked, review or done.") }, []) },
  board_add: { name: "board_add", description: "Add a card to the team board for follow-up work.", schema: schema({ title: s("A short title."), detail: s("What needs doing."), assignee: s("The name or id of the team member who should do it.") }, ["title"]) },
  board_update: { name: "board_update", description: "Update a card: add a comment, change its status (todo, blocked or review) or assign it.", schema: schema({ card: s("The card's id (the first 8 characters are enough)."), status: s("todo, blocked or review."), assignee: s("The name or id of a team member."), comment: s("A progress note.") }, ["card"]) },
  planner_list: { name: "planner_list", description: "Read the planner: open to-dos and the coming appointments. An item that belongs to a project has its name in `project`.", schema: schema({ days: { type: "integer", description: "How many days of appointments to include (default 7, at most 60)." } }, []) },
  planner_add: { name: "planner_add", description: "Add a to-do or an appointment to the planner. `project` is optional: the name of the project the item belongs to; a name no project has yet creates the project.", schema: schema({ title: s("What it is."), kind: { type: "string", enum: ["task", "appointment"] }, date: s("Local time as yyyy-MM-dd or yyyy-MM-dd HH:mm. An appointment needs one."), project: s("The project's name.") }, ["title", "kind"]) },
  skill_read: { name: "skill_read", description: "Open one of your skills and get its instructions. A skill from skills.sh may have files: name one as `file` to read it.", schema: schema({ name: s("The skill's name."), file: s("One of the skill's files, as its instructions list them, such as references/guide.md.") }, ["name"]) },
  ontology_read: { name: "ontology_read", description: "Open one page of the company ontology: the company described in pages.", schema: schema({ title: s("The page's title.") }, ["title"]) },
  ontology_search: { name: "ontology_search", description: "Search every page of the company ontology by words. Returns up to 5 passages that match best, each with the title of its page.", schema: schema({ query: s("The words to look for.") }, ["query"]) },
  knowledge_read: { name: "knowledge_read", description: "Open one text of your knowledge base.", schema: schema({ title: s("The text's title or id.") }, ["title"]) },
  knowledge_search: { name: "knowledge_search", description: "Search your knowledge base by words. Returns the passages that match best, each with the title of its text.", schema: schema({ query: s("The words to look for.") }, ["query"]) },
  remember: {
    name: "remember", description: "Save one short note to your own long-term memory. You will see your notes at the start of every later task.",
    schema: schema({
      note: s("What to keep, in one or two sentences that make sense on their own."),
      kind: { type: "string", enum: ["instruction", "note"], description: "instruction: how the CEO told you to work from now on. note: something to know. Default note." },
      section: { type: "string", enum: ["fact", "preference", "commitment"], description: "For a note. fact: what is true (default). preference: what the CEO likes. commitment: what was promised, and by when." },
      for: { type: "string", enum: ["me", "team", "project", "everyone"], description: "everyone: every agent should follow or know it. team, project: the team or the project of this task. me: only you. Default me." },
      why: s("The reason behind it, if you know it."),
      replaces: s("Part of the text of the older entry this one replaces, if any."),
    }, ["note"]),
  },
  forget: { name: "forget", description: "Remove one entry from your long-term memory, or from what the project, the team or everyone knows, because it is no longer true or the CEO asked.", schema: schema({ text: s("Part of the entry's text, enough to tell it from the others.") }, ["text"]) },
  recall: {
    name: "recall", description: "Search your own memory, the project's, the team's, the handbook and the diary of the tasks you did on this device, by words. Returns the best matches, each with its date and where it is kept.",
    schema: schema({ query: s("The words to look for, such as a name or a topic."), level: { type: "string", enum: ["me", "team", "project", "everyone", "diary"], description: "Search only there. Leave out to search everything." } }, ["query"]),
  },
  memory_read: {
    name: "memory_read", description: "Open one level of memory and get every entry in it, with its date and kind. The prompt only shows the newest notes.",
    schema: schema({ level: { type: "string", enum: ["me", "team", "project", "everyone"], description: "me: your own. team, project: those of this task. everyone: the handbook." } }, ["level"]),
  },
  skill_save: {
    name: "skill_save", description: "Keep a way of working that proved itself, or improve one you learned: give its name and the whole new text. For a kind of task that will come back, not for one task.",
    schema: schema({
      name: s("A short name for the kind of task, such as Weekly sales report."),
      description: s("One line: when to use it."),
      steps: s(`The steps in order, what the CEO wants the result to look like, and the pitfalls with their reasons. At most ${LEARNED_TEXT_MAX} characters. No dates, names of single customers or secrets.`),
    }, ["name", "description", "steps"]),
  },
} satisfies Record<string, ToolDef>;
/** An agent's own memory and skills (spec section 17): on every agent, and all a review has. */
export const MEMORY_TOOLS = ["remember", "forget", "recall", "memory_read", "skill_read", "skill_save"] as const;

export class Engine {
  constructor(private host: EngineHost) {}

  /** Finished tasks of each agent since it last looked back. */
  private tasksSince = new Map<string, number>();
  private reviewed: { memberId: string; at: number }[] = [];
  private lastReview: Promise<void> = Promise.resolve();
  /** Settles when no agent is looking back any more. */
  idle(): Promise<void> {
    const last = this.lastReview;
    return last.then(() => (last === this.lastReview ? undefined : this.idle()));
  }

  /**
   * Starts a top-level run. The run record exists as soon as this returns; `done` settles when the
   * run and its outgoing webhooks have finished, and never rejects (a failure is on the record).
   */
  start(memberId: string, input: string, origin: Origin, work: Work = {}): { runId: string; done: Promise<Run> } {
    // Only `scan` below makes a scan: a session handed to `start` is dropped, so a run that names the origin fails.
    const { scan: _scan, ...rest } = work;
    work = rest;
    const run = this.open(memberId, input, origin, null, work);
    const fromOwner = OWNER_ORIGINS.includes(origin);
    const tree: Tree = { ...work, top: run, memberId, children: 0, mcp: new Map(), fromOwner, mayLearn: fromOwner, request: fromOwner ? asked(input) : "", talk: [], reviews: [] };
    const done = this.execute(run, 0, tree).then(() => this.announce(run)).catch(() => {}).then(() => {
      this.host.finished?.(run);
      // Looking back comes after the owner has the answer, one agent at a time.
      for (const review of tree.reviews) this.lastReview = this.lastReview.then(() => this.lookBack(review)).catch(() => {});
      return run;
    });
    return { runId: run.id, done };
  }

  private open(memberId: string, input: string, origin: Origin, parentRunId: string | null, { teamId, itemId, projectId, job, jobName, goal, goalName, direct, mode, alone, scan, a2a, runId }: Work): Run {
    // The run of a scan is no workflow: the app itself does it, with fixed instructions.
    const worker = job && parentRunId === null && !scan ? this.host.team().members.find((m) => m.id === memberId) : undefined;
    const run: Run = {
      id: runId ?? crypto.randomUUID(), parentRunId, memberId, origin, input, output: "", status: "running", error: "", steps: [], startedAt: iso(this.host.now()), endedAt: null,
      ...(itemId ? { itemId } : {}), ...(teamId ? { teamId } : {}), ...projectField(this.host.team(), projectId), ...(job ? { job, ...(jobName ? { jobName } : {}) } : {}), ...(worker ? { flow: flowStart(input, worker.name) } : {}), ...(goal && parentRunId === null ? { goal, ...(goalName ? { goalName } : {}) } : {}), ...(direct ? { direct } : {}), ...(mode && !alone && parentRunId === null ? { mode } : {}), ...(a2a ? { a2a } : {}),
    };
    this.host.addRun(run);
    return run;
  }

  /** The team and structure of a task, as they are now. */
  private work(tree: Tree): { crew: Crew; mode: Mode } {
    const crew = crewById(this.host.team(), tree.teamId);
    if (tree.alone) return { crew: { ...crew, members: crew.members.filter((m) => m.id === tree.memberId) }, mode: "hub" };
    return { crew, mode: tree.mode ?? crew.mode };
  }

  /** The runs a conversation is read from, newest first: an outside caller's goes on over several tasks. */
  private said(tree: Tree): Run[] {
    return this.host.allRuns?.() ?? tree.talk;
  }

  /** What the receiver of an A2A message is told: what was said before, and how to ask back (spec section 76). */
  private aboutMessage(run: Run, team: Team, tree: Tree): string {
    if (!run.a2a) return "";
    const { context, from } = run.a2a;
    const before = conversation(this.said(tree), context, from, run.memberId).filter((r) => r.id !== run.id);
    return `\n\n${messagePrompt(before, from ? memberName(team, from) : null)}`;
  }

  /** The run of an agent on another A2A server: the text of the message goes out, and nothing else. */
  private async askOutside(run: Run, member: Member, tree: Tree, stopped: Promise<never>): Promise<void> {
    if (run.origin === ONBOARDING || run.origin === RETRAINING) throw new RunFailure(NOT_ONBOARDED(member.name));
    if (tree.reviewing || tree.scan) throw new RunFailure(`${member.name} is an outside agent and cannot do this.`);
    const last = run.a2a ? conversation(this.said(tree), run.a2a.context, run.a2a.from, member.id).filter((r) => r.id !== run.id).at(-1) : undefined;
    const old = last?.a2a?.remote, goesOn = !!old?.task && run.a2a!.task === last!.a2a!.task;
    try {
      const answer = await Promise.race([askOutside({
        name: member.name, url: outsideUrl(member), token: this.host.outsideToken?.(member.id) ?? "", text: run.input, fetch: this.host.fetch, signal: tree.signal,
        ...(old ? { remote: { ...(old.context ? { context: old.context } : {}), ...(goesOn ? { task: old.task } : {}) } } : {}),
      }), stopped]);
      if (run.a2a && answer.remote) run.a2a = { ...run.a2a, remote: answer.remote };
      run.output = answer.text;
      run.status = "succeeded";
    } catch (e) {
      throw e instanceof A2AError ? new RunFailure(e.message) : e;
    }
  }

  private step(run: Run, kind: RunStep["kind"], title: string, detail: string) {
    run.steps.push({ at: iso(this.host.now()), kind, title, detail: cut(detail, STEP_MAX) });
    this.host.updateRun(run);
  }

  private async execute(run: Run, depth: number, tree: Tree): Promise<void> {
    let apiKey = "", toolCalls = 0;
    /** What the provider reported over this run's own calls (spec section 61). */
    let usage: UsageCount | null = null;
    const { signal } = tree;
    const stopped = new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(new RunFailure(STOPPED)), { once: true }));
    stopped.catch(() => {});
    try {
      const team = this.host.team();
      const member = team.members.find((m) => m.id === run.memberId);
      if (!member) throw new RunFailure("That team member no longer exists.");
      if (member.kind !== "agent") throw new RunFailure(`${member.name} is a human, so the app cannot run tasks for them.`);
      if (!member.enabled) throw new RunFailure(stoppedAgent(member.name));
      if (!this.host.consent()) throw new RunFailure(CONSENT_NEEDED);
      // Only the app starts a scan, on the CEO's press: a task, a job or a command that names the origin gets nothing.
      const scan = depth === 0 ? tree.scan : undefined;
      if (run.origin === SCAN_ORIGIN && !scan) throw new RunFailure(SCAN.notFromHere);
      // The job Ontology scan is run by the app itself: its text never goes to an agent with its usual tools.
      if (run.job === SCAN_JOB_ID && !scan) throw new RunFailure(SCAN.notFromHere);
      if (isOutside(member)) return await this.askOutside(run, member, tree, stopped);
      // On a subscription the program on this computer makes the model calls: no provider, key or model is needed.
      let subscription = this.host.subscription ? subscriptionOf(member.runner) : null;
      // Codex brings tools of its own and cannot be held to the list: its scan goes to the model API, or not at all.
      const unheld = scan && subscription?.kind === "codex" ? subscription : null;
      if (unheld) subscription = null;
      const info = providerInfo(member.model.provider);
      const access = info && !subscription ? this.host.provider(info.id) : { apiKey: "", baseUrl: "" };
      if (!subscription) {
        if (unheld && (!info || !access.apiKey)) throw new RunFailure(cannotHold(member.name, unheld.app));
        if (unheld) this.step(run, "note", `${unheld.app} cannot be held to reading only`, "Running on the model API instead.");
        if (!info) throw new RunFailure(`${member.name} uses a model provider this app does not know ("${member.model.provider}").`);
        if (!access.apiKey) throw new RunFailure(missingKey(info));
        apiKey = access.apiKey;
        if (!member.model.model.trim()) throw new RunFailure(`Choose a model for ${member.name} in the member editor.`);
        if (!allowedUrl(access.baseUrl)) throw new RunFailure(`The ${info.label} base URL in AI Providers must start with https://.`);
      }

      const uses: AccountUses = { items: [], others: [] };
      // A scan has a fixed list of tools that read, whatever the agent's own tools are, and a prompt of its own.
      const tools = scan ? await this.scanTools(run, team, scan) : await this.tools(run, member, team, depth, tree, uses);
      const reports = tools.has(STEP_TOOL);
      if (signal?.aborted) throw new RunFailure(STOPPED);
      const system = scan ? scanSystemPrompt(team.company.name, scan.sources, team.ontology ?? [], scan.names, scan.last) : systemPrompt(team, member, this.host.now(), this.work(tree), { request: depth > 0 ? tree.request : "", diary: this.host.diary?.(member.id) ?? [], projectId: tree.projectId, install: this.mayInstall(depth, tree) }) + (depth === 0 && tree.rules ? `\n\n${tree.rules}` : "") + this.aboutMessage(run, team, tree) + (reports ? `\n\n${stepPrompt(run.flow!)}` : "") + this.aboutFiles(tree, depth, !!subscription && !!tree.shell);
      if (subscription) {
        let made = 0;
        const model = subscriptionModel(subscription.kind, member.model);
        usage = new UsageCount();
        Object.assign(run, { runner: subscription.kind, model });
        const answer = await Promise.race([this.host.subscription!({
          usage,
          ...(scan ? { scan: true } : {}),
          kind: subscription.kind, name: member.name, system: [system, accountPrompt(subscription.kind, uses.items.map((u) => u.item.name))].filter(Boolean).join("\n\n"), input: run.input, model,
          ...(uses.items.length ? { account: {
            items: uses.items.map((u) => u.item), others: uses.others,
            approve: (item, tool, input) => this.accountCall(run, member, uses.items.find((u) => u.item.key === item.key)?.connector, tool, input),
            note: (title, detail) => this.step(run, "tool", title, detail),
          } } : {}),
          effort: model && subscription.kind === "claude-code" ? member.model.effort : "",
          tools: [...tools.values()].map((t) => t.def),
          call: async (name, input) => {
            if (signal?.aborted) return { text: STOPPED, isError: true };
            const said = reports && name === STEP_TOOL;
            // A scan is held by its own limits: its searches, its looks and what it opens.
            if (!said && ++made > (scan ? SCAN_CLI_TOOL_CALLS : MAX_CLI_TOOL_CALLS)) return { text: TOO_MANY_CALLS, isError: true };
            if (!said) toolCalls++;
            const result = await this.call(run, tools, { id: `${made}`, name, input }, !!scan);
            return { text: result.content, isError: result.isError, ...(result.picture ? { picture: result.picture } : {}) };
          },
          signal,
        }), stopped]);
        if (signal?.aborted) throw new RunFailure(STOPPED);
        run.output = answer;
        if (scan) this.readScan(run, scan);
        run.status = "succeeded";
        return;
      }
      Object.assign(run, { runner: "api", provider: info!.id, model: member.model.model.trim() });
      const conversation = openConversation(info!, { apiKey, baseUrl: access.baseUrl, fetch: this.host.fetch }, {
        model: member.model.model.trim(),
        effort: info!.id === "anthropic" ? member.model.effort : "",
        system,
        tools: [...tools.values()].map((t) => t.def),
        input: run.input,
      });

      usage = conversation.usage;
      // A turn that only says which step the job is at is not one of the calls the agent has for its work.
      let calls = 0, free = reports ? 2 * run.flow!.length : 0;
      let lastText = "";
      const most = scan ? SCAN_LIMITS.modelCalls : tree.files?.attached.length ? FILES_MODEL_CALLS : MAX_MODEL_CALLS;
      for (;;) {
        const turn = await Promise.race([conversation.next(), stopped]);
        calls++;
        if (turn.type === "refusal") throw new RunFailure("The model declined this request.");
        if (turn.type === "answer") {
          run.output = turn.text;
          break;
        }
        if (turn.text.trim()) lastText = turn.text;
        const said = reports ? turn.calls.filter((c) => c.name === STEP_TOOL).length : 0;
        if (free > 0 && said === turn.calls.length) calls--, free--;
        if (calls >= most) {
          // The limit: no further model call, so the tools asked for in this last turn are not run either.
          run.output = `${lastText}${lastText ? "\n\n" : ""}(stopped after ${most} steps)`;
          break;
        }
        const answers: ToolAnswer[] = [];
        toolCalls += turn.calls.length - said;
        for (const call of turn.calls) {
          if (signal?.aborted) break;
          answers.push(await this.call(run, tools, call, !!scan));
        }
        if (signal?.aborted) throw new RunFailure(STOPPED);
        conversation.answer(answers);
      }
      if (scan) this.readScan(run, scan);
      run.status = "succeeded";
    } catch (e) {
      run.status = "failed";
      run.error = e instanceof RunFailure || e instanceof ProviderError ? e.message : scrub(`The app hit a problem while running this agent: ${cut(String((e as Error)?.message ?? e), 300)}`, apiKey);
    } finally {
      usage?.keep(run);
      run.endedAt = iso(this.host.now());
      if (run.origin === ONBOARDING || run.origin === RETRAINING) this.confirm(run);
      // After a scan nothing is kept in the agent's memory or its diary, and no look back is made.
      else if (!tree.reviewing && !tree.scan) this.keep(run, depth, tree, toolCalls);
      this.host.updateRun(run);
    }
  }

  /** The agent's answer is read by the app as proposals; the run then says what the app made of it. */
  private readScan(run: Run, scan: ScanSession) {
    scan.answer = run.output;
    run.output = scan.report?.(run.output) ?? run.output;
  }

  /** The scans that run now: their records say `running` truly. */
  private scanning = new Set<string>();
  /** True while a scan runs. */
  get scans(): ReadonlySet<string> {
    return this.scanning;
  }

  /**
   * Runs one authorised scan to its end and keeps its record (spec section 74). This is the only way into a scan, and
   * only the app calls it: when the CEO presses the button, or for the scheduled job while a standing authorisation
   * stands. No tool, workflow, channel or webhook reaches it.
   */
  scan(memberId: string, o: ScanStart): { scanId: string; runId: string; done: Promise<ScanRecord> } {
    const now = () => this.host.now(), member = this.host.team().members.find((m) => m.id === memberId);
    let record: ScanRecord = {
      id: crypto.randomUUID(), at: iso(now()), by: o.by, ...(o.standing ? { standing: true as const } : {}), agentId: memberId, agent: member?.name ?? "",
      provider: member ? providerInfo(member.model.provider)?.label ?? member.model.provider : "", model: member?.model.model ?? "", sources: o.sources, status: "running",
    };
    const keep = () => {
      try {
        this.host.setTeam(keepScan(this.host.team(), record, now(), this.scanning));
      } catch {
        // The record is written with the next change; the proposals are on it then.
      }
    };
    this.scanning.add(record.id);
    keep();
    const session = new ScanSession(o.sources, now(), o.files, { from: o.from, work: (since) => finishedWork(this.host.allRuns?.() ?? [], this.host.team(), since, now()) });
    const known = (this.host.team().ontologyScans ?? []).filter((r) => r.id !== record.id);
    let read: ScanAnswer = { proposals: [], dropped: 0, unreadable: false }, made: ScanProposal[] = [];
    session.report = (answer) => {
      read = parseScanAnswer(answer);
      made = freshProposals(read.proposals, known);
      const waiting = waitingProposals(this.host.team()).length + made.length;
      return o.job ? jobReport(waiting, made.length, answerNote(read)) : scanSummary(made.length, session.counts, answerNote(read));
    };
    const work: Work = { scan: session, alone: true, direct: true, signal: o.signal, ...(o.job ? { job: o.job.id, jobName: o.job.name } : {}) };
    const run = this.open(memberId, scanInput(known.flatMap((r) => r.proposals ?? [])), o.job ? o.origin ?? "schedule" : SCAN_ORIGIN, null, work);
    const tree: Tree = { ...work, top: run, memberId, children: 0, mcp: new Map(), fromOwner: false, mayLearn: false, request: "", talk: [], reviews: [] };
    const done = this.execute(run, 0, tree).catch(() => {}).then(() => {
      record = {
        ...record, endedAt: iso(now()), runId: run.id, ...session.counts,
        ...(run.status === "succeeded" ? { status: "done" as const, ...(answerNote(read) ? { note: answerNote(read) } : {}), ...(made.length ? { proposals: made, proposed: made.length } : {}) } : { status: "failed" as const, note: run.error || SCAN.didNotFinish }),
      };
      this.scanning.delete(record.id);
      keep();
      // A scan sends nothing anywhere: no webhook, and no word to a channel.
      this.host.scanFinished?.(run);
      return record;
    });
    return { scanId: record.id, runId: run.id, done };
  }

  /**
   * A run of the job Ontology scan that read nothing: the app answers it itself, with no model and no tool (spec
   * section 74). Its report says why.
   */
  unread(memberId: string, origin: "schedule" | "jobnow", job: { id: string; name: string }, input: string, why: string): Run {
    const run = this.open(memberId, input, origin, null, { job: job.id, jobName: job.name, alone: true, direct: true, scan: new ScanSession({}, this.host.now()) });
    run.status = "succeeded";
    run.output = why;
    run.endedAt = iso(this.host.now());
    this.host.updateRun(run);
    this.host.scanFinished?.(run);
    return run;
  }

  /**
   * The tools of a scan, and no others: the two that read the ontology, the two that read the chosen files, the two that
   * read the team's own work, and of each chosen connector the tools of its source that are on the list and read. Each call is checked by the scan itself. A step
   * keeps what was asked and how much came back, not the text that was read.
   */
  private async scanTools(run: Run, team: Team, scan: ScanSession): Promise<Map<string, Tool>> {
    const tools = new Map<string, Tool>();
    const add = (def: ToolDef, fn: (input: Record<string, unknown>) => Promise<ToolOutcome> | ToolOutcome) => tools.set(def.name, { def, kind: "tool", run: async (i) => {
      const r = await fn(i);
      return { ...r, detail: `${JSON.stringify(i)}\n→ ${r.isError ? r.text : `${Array.from(r.text).length} characters`}` };
    } });
    const pages = team.ontology ?? [];
    if (pages.length) {
      add(TOOL_DEFS.ontology_read, (i) => { const r = readPage(pages, text(i.title)); return r.ok ? ok(r.text) : err(r.text); });
      add(TOOL_DEFS.ontology_search, (i) => ok(searchPages(pages, text(i.query))));
    }
    if (scan.sources.folders?.length) for (const def of [SCAN_LIST_TOOL, SCAN_READ_TOOL]) add(def, (i) => scan.fileCall(def.name, i));
    if (scan.sources.work) for (const def of [WORK_LIST_TOOL, WORK_READ_TOOL]) add(def, (i) => scan.workCall(def.name, i));
    for (const source of CONNECTOR_SOURCES) {
      const chosen = scan.sources[source];
      if (!chosen) continue;
      // The company's own connector, connected in the app itself: never one of an AI account, never an agent's own account.
      const connector = connectorsFor(source, team).find((c) => c.id === chosen.connectorId && this.host.ownConnected?.(c) !== false);
      if (!connector) {
        this.step(run, "note", source === "email" ? `Connector ${chosen.connector || "for email"} is not available` : `The ${source} connector is not available`, "It was removed, switched off or disconnected after the authorisation.");
        continue;
      }
      const given: string[] = [];
      try {
        const { client, tools: all } = await this.connect(connector);
        for (const t of all) {
          const known = sourceTool(source, t.name), name = mcpToolName(connector.name, t.name);
          // Only a tool on the list that reads. One that would need the owner's yes is not given.
          if (!known || !(t.readOnly || readsOnly(t.name)) || !TOOL_NAME.test(name) || tools.has(name)) continue;
          add({ name, description: cut(t.description || `${t.name} (${connector.name})`, 1024), schema: t.inputSchema }, async (i) => {
            const checked = scan.arguments(known, i);
            if (!checked.ok) return err(checked.error);
            const r = await client.callTool(known.name, checked.args);
            return { text: scan.took(known, checked.args, r.isError ? r.text || "The tool reported an error." : r.text, r.isError), isError: r.isError };
          });
          given.push(name);
        }
        if (!given.length) this.step(run, "note", `${connector.name} has no tool a scan may use`, source === "email" ? "A scan uses only the email tools on its list." : "A scan uses only the tools on its list.");
      } catch (e) {
        this.step(run, "note", `Connector ${connector.name} is not available`, e instanceof McpError ? e.message : "It could not be reached.");
      }
      scan.names[source] = given.sort();
    }
    return tools;
  }

  /** An onboarding or a re-training that succeeded and starts with the word makes the agent Confirmed; any other answer confirms nothing. */
  private confirm(run: Run) {
    const note = run.status === "succeeded" ? confirmation(run.output) : null;
    if (note === null) return;
    const team = this.host.team();
    if (!team.members.some((m) => m.id === run.memberId && m.kind === "agent")) return;
    try {
      this.host.setTeam({ ...team, members: team.members.map((m) => (m.id === run.memberId ? (run.origin === RETRAINING ? retrained : confirmed)(m, iso(this.host.now()), note) : m)) });
    } catch {
      // The run is there to read; doing it again saves it.
    }
  }

  /**
   * After a task: the owner's "from now on…" is kept even when the agent saved nothing, the task goes into the
   * agent's diary, and it is noted when it is worth looking back at.
   */
  private keep(run: Run, depth: number, tree: Tree, toolCalls: number) {
    const member = this.host.team().members.find((m) => m.id === run.memberId);
    if (member?.kind !== "agent" || isOutside(member)) return;
    const fromOwner = depth === 0 && tree.fromOwner;
    if (run.status !== "succeeded") {
      // What went wrong is worth a look back too (spec section 67). It is no finished task: nothing for the diary, and it does not count.
      const learns = this.host.learning?.() !== false && member.learns !== false && tree.mayLearn && !tree.signal?.aborted;
      if (learns && deservesReview(run, fromOwner, toolCalls, 0)) tree.reviews.push({ run, fromOwner });
      return;
    }
    if (fromOwner && !run.steps.some((x) => x.title === SAVED || x.title === FORGOT)) {
      for (const sentence of standingInstructions(asked(run.input))) {
        const team = this.host.team(), ceo = ceoOf(team);
        const saved = addMemory(team, meantForAll(sentence) && ceo ? ceo.id : member.id, sentence, iso(this.host.now()), { kind: "instruction" });
        if (!saved || saved === "full" || saved.team === team) continue;
        try {
          this.host.setTeam(saved.team);
        } catch {
          continue;
        }
        run.steps.push({ at: iso(this.host.now()), kind: "note", title: SAVED, detail: sentence });
      }
    }
    try {
      this.host.addDiary?.(member.id, diaryEntry(run));
    } catch {
      // A full disk must not fail a finished task.
    }
    if (this.host.learning?.() === false || member.learns === false || !tree.mayLearn || tree.signal?.aborted) return;
    const since = (this.tasksSince.get(member.id) ?? 0) + 1;
    this.tasksSince.set(member.id, since);
    if (!deservesReview(run, fromOwner, toolCalls, since)) return;
    this.tasksSince.set(member.id, 0);
    tree.reviews.push({ run, fromOwner });
  }

  /** One more run of the same agent, kept under the task it looks back at. At most 10 a day per agent. */
  private async lookBack({ run: of, fromOwner }: Tree["reviews"][number]): Promise<void> {
    const team = this.host.team(), member = team.members.find((m) => m.id === of.memberId);
    if (member?.kind !== "agent" || !member.enabled || member.learns === false || this.host.learning?.() === false) return;
    const now = this.host.now(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const earlier = this.host.allRuns?.().filter((r) => r.origin === REVIEW && r.memberId === member.id && Date.parse(r.startedAt) >= today).length
      ?? this.reviewed.filter((r) => r.memberId === member.id && r.at >= today).length;
    if (earlier >= REVIEWS_PER_DAY) return;
    this.reviewed = [...this.reviewed.filter((r) => r.at >= today), { memberId: member.id, at: now.getTime() }];
    // It looks back with the team and the project of the task, so what it learnt for them can be saved there.
    const where = { teamId: of.teamId, projectId: of.projectId };
    const levels = fromOwner ? levelsFor(team, member, crewById(team, of.teamId), of.projectId) : [];
    const run = this.open(member.id, reviewText(of, fromOwner, ceoName(team), { team: levels.some((l) => l.level === "team"), project: levels.some((l) => l.level === "project") }), REVIEW, of.id, {});
    await this.execute(run, 0, { ...where, memberId: member.id, children: 0, mcp: new Map(), fromOwner, mayLearn: true, request: "", reviewing: true, talk: [], reviews: [] });
  }

  /**
   * The daily tidy of one memory (spec section 67): one run of the agent without any tool. It is not a task: no diary
   * line, no look back, no webhook and nothing for a channel. The answer is on the run.
   */
  async tidy(memberId: string, input: string): Promise<Run> {
    const run = this.open(memberId, input, TIDY, null, {});
    await this.execute(run, 0, { top: run, memberId, children: 0, mcp: new Map(), fromOwner: false, mayLearn: false, request: "", reviewing: true, tidying: true, talk: [], reviews: [] });
    return run;
  }

  /** Runs one tool call. A tool that fails gives its error as the result; it never fails the run. */
  private async call(run: Run, tools: Map<string, Tool>, call: ToolCall, scan = false): Promise<ToolAnswer> {
    const tool = tools.get(call.name);
    let outcome: ToolOutcome;
    if (call.inputError) outcome = err(call.inputError);
    // A scan has a fixed list: any other call is refused, whatever it would do.
    else if (!tool) outcome = err(scan ? notATool(call.name) : `There is no tool called "${call.name}".`);
    else {
      try {
        outcome = await tool.run(call.input);
      } catch (e) {
        outcome = err(e instanceof McpError || e instanceof FileProblem ? e.message : `The tool failed: ${cut(String((e as Error)?.message ?? e), 300)}`);
      }
    }
    this.step(run, tool?.kind ?? "tool", outcome.title ?? call.name, outcome.detail ?? `${JSON.stringify(call.input)}\n${outcome.isError ? "Error: " : "→ "}${outcome.text}`);
    return { id: call.id, content: outcome.text, isError: outcome.isError, ...(outcome.picture ? { picture: outcome.picture } : {}) };
  }

  private async tools(run: Run, member: Member, team: Team, depth: number, tree: Tree, uses: AccountUses = { items: [], others: [] }): Promise<Map<string, Tool>> {
    const tools = new Map<string, Tool>();
    const add = (def: ToolDef, kind: RunStep["kind"], fn: Tool["run"]) => tools.set(def.name, { def, kind, run: fn });

    // Looking back only touches the agent's own memory and skills: no team, board, planner, knowledge or connectors.
    // The daily tidy has no tools at all: the app applies its answer (spec section 67).
    if (tree.tidying) return tools;
    if (tree.reviewing) return this.memoryTools(add, member, depth, tree), tools;
    const { crew, mode } = this.work(tree), reach = reachable(member, crew, mode);
    // In a task of one team, the tool says who is on it.
    const named = (def: ToolDef, what: string): ToolDef => (crew.id === EVERYONE ? def : { ...def, description: `${what} You can reach: ${names(reach)}.` });
    if (mode === "hub" && reach.length > 0) add(named(TOOL_DEFS.delegate_task, "Hand a task to a member of your team and get their answer back."), "handoff", (i) => this.handOff(run, member, depth, tree, "delegate", i.to, i.task));
    if (mode === "a2a") add(named(TOOL_DEFS.send_message, "Send a message to a member of this task's team and get their reply."), "handoff", (i) => this.handOff(run, member, depth, tree, "message", i.to, i.message));
    if (mode === "kanban" || member.builtinTools.includes("board")) {
      add(TOOL_DEFS.board_list, "tool", (i) => this.boardList(tree, i));
      add(TOOL_DEFS.board_add, "tool", (i) => this.boardAdd(member, tree, i));
      add(TOOL_DEFS.board_update, "tool", (i) => this.boardUpdate(member, tree, i));
    }
    if (member.builtinTools.includes("planner")) {
      add(TOOL_DEFS.planner_list, "tool", (i) => ok(plannerList(this.host.planner(), i.days, this.host.now().getTime(), this.host.team().projects ?? [])));
      add(TOOL_DEFS.planner_add, "tool", (i) => {
        const r = plannerAdd(this.host.planner(), i, this.host.now().getTime(), this.host.team());
        if (!r.ok) return err(r.error);
        // A project made for the task is saved first: the task must never name a project that is not there.
        if (r.team) this.host.setTeam(r.team);
        this.host.setPlanner(r.data);
        return ok(r.message);
      });
    }
    if (tree.files) this.fileTools(add, run, member, tree.files, tree.top ?? run, depth === 0 && tree.fromOwner);
    this.memoryTools(add, member, depth, tree);
    if (this.mayInstall(depth, tree)) add(SKILL_INSTALL, "tool", (i) => this.installSkill(run, member, i));
    // Only the agent the CEO wrote to opens a page on the web, and the CEO says yes to each one.
    if (depth === 0 && tree.fromOwner && !tree.reviewing && this.host.openLink) add(PAGE_OPEN, "tool", async (i) => {
      const url = readLink(i.url);
      if (!url) return err(LINK_HELP);
      this.step(run, "note", `Waits for your yes: open ${cut(url, 120)}`, "");
      const answer = await this.host.ask({ runId: run.id, agent: member.name, connectorId: "", connector: "the browser", tool: PAGE_OPEN.name, details: [{ name: "The page", value: cut(url, 1000) }], visits: new URL(url).hostname });
      if (answer !== "yes") return err(answer === "no" ? SAID_NO : NO_ANSWER);
      await this.host.openLink!(url);
      return { ...ok(`Opened ${url} in the browser.`), title: `Opened ${cut(new URL(url).hostname, 120)}` };
    });
    // The agent says where it is only when there is more than one step to be at (spec section 40).
    if ((run.flow?.length ?? 0) > 1) add(stepTool(run.flow!.length), "note", (i) => {
      const note = text(i.note), done = stepReport(run.flow!, Number(i.step), text(i.status), note, iso(this.host.now()));
      if (!done) return err(`There is no step ${i.step}. This job has ${run.flow!.length} steps.`);
      run.flow = done.flow;
      return { text: done.line, isError: false, title: done.line, detail: note };
    });
    // The company ontology, for every agent when there is a page (spec section 26). Read only: the CEO alone writes it.
    const pages = team.ontology ?? [];
    if (pages.length) {
      add(TOOL_DEFS.ontology_read, "tool", (i) => { const r = readPage(pages, text(i.title)); return r.ok ? ok(r.text) : err(r.text); });
      add(TOOL_DEFS.ontology_search, "tool", (i) => ok(searchPages(pages, text(i.query))));
    }
    const texts = member.knowledge ?? [];
    if (texts.length) {
      const titles = texts.map((k) => k.title).join(", ");
      add(TOOL_DEFS.knowledge_read, "tool", (i) => {
        const found = findKnowledge(texts, text(i.title) || text(i.id));
        return found ? ok(found.text) : err(`No entry with that title. You have: ${titles}.`);
      });
      add(TOOL_DEFS.knowledge_search, "tool", (i) => {
        const hits = searchKnowledge(texts, text(i.query));
        return ok(hits.length ? hits.map((h) => `## ${h.title}\n${h.text}`).join("\n\n") : "Nothing in your knowledge base matches.");
      });
    }
    // An agent on a subscription reaches a connector through its own AI account when the owner did not connect it here (spec section 52).
    const kind = this.host.subscription ? subscriptionOf(member.runner)?.kind ?? null : null;
    let accounts: Accounts | null = null;
    for (const id of member.connectorIds) {
      const connector = team.connectors.find((c) => c.id === id && c.enabled);
      if (!connector) continue;
      // An account of its own comes before every other way, and nothing stands in for it (spec section 54).
      const mine = accountOf(member, connector.id), owner = mine ? member.id : undefined;
      if (mine && !this.host.hasOwnAccount?.(connector, member.id)) {
        this.step(run, "note", `Connector "${connector.name}" needs a sign-in`, NEEDS_SIGN_IN(connector.name, mine, member.name));
        continue;
      }
      const own = !!mine || (!isAccount(connector.url) && (this.host.ownConnected?.(connector) ?? true));
      if (!own) {
        accounts ??= (await this.host.accounts?.().catch(() => ({}))) ?? {};
        // An agent that leaves its AI account's connectors alone is as one with an API key (spec section 69).
        const way = member.accountConnectorsOff === true ? null : kind;
        const door = doorFor(connector, way, own, accounts);
        if (door.door === "account") {
          uses.items.push({ item: door.item, connector });
          uses.others = accounts[kind!]?.others ?? [];
          continue;
        }
        // A company default the owner never connected is left out without a word, and nothing is asked of the network (spec section 69).
        if (leftOutQuietly(isDefault(team, "connectorIds", connector.id), own, door.door)) continue;
        if (door.door === "none") {
          this.step(run, "note", `Connector "${connector.name}" is not available`, kind && !way
            ? `${member.name} does not use the connectors of its AI account, and ${connector.name} comes from one. Switch "${ACCOUNT_CONNECTORS_SWITCH}" on for it, under Tools & Skills.`
            : kind
            ? `Your ${ACCOUNT_LABEL[kind]} account has no connector called ${connector.name}. Connect it in ${ACCOUNT_LABEL[kind]}, then press Check again on the Connectors page.`
            : `${connector.name} comes from an AI account, so it works for agents on a Claude or OpenAI subscription only.`);
          continue;
        }
      }
      try {
        // One connection and one tool list per connector and account for the whole top-level run.
        const key = connectionKey(connector.id, owner);
        let entry = tree.mcp.get(key);
        if (!entry) tree.mcp.set(key, (entry = this.connect(connector, owner)));
        const { client, tools: all } = await entry;
        // A program's own sign-in tools are the owner's.
        const hidden = signInTools(galleryItem(connector.url));
        const remote = hidden.length ? all.filter((t) => !hidden.includes(t.name)) : all;
        if (remote.length > LIST_LIMIT) {
          add({ name: mcpToolName(connector.name, "find_tools"), description: `${connector.name} has ${remote.length} tools. Search them by what you want to do. Returns the best matches with their inputs.`, schema: schema({ query: s("What you want to do, in a few words.") }, ["query"]) }, "tool", (i) => {
            const found = findTools(text(i.query), remote);
            return ok(JSON.stringify({ tools: found.slice(0, 6).map((t) => ({ name: t.name, description: cut(t.description, 600), inputs: t.inputSchema })), alsoMatching: found.slice(6, 26).map((t) => t.name) }));
          });
          add({ name: mcpToolName(connector.name, "use_tool"), description: `Runs one of ${connector.name}'s tools found with find_tools.`, schema: schema({ name: s("The tool's name."), arguments: { type: "object", description: "Its inputs, as find_tools describes them." } }, ["name"]) }, "tool", async (i) => {
            const t = remote.find((x) => x.name === text(i.name));
            if (!t) return err(`${connector.name} has no tool called "${text(i.name)}". Use find_tools to search them.`);
            const input = i.arguments && typeof i.arguments === "object" ? (i.arguments as Record<string, unknown>) : {};
            return { ...(await this.remoteCall(run, member, connector, client, t, input, mine)), title: mcpToolName(connector.name, t.name) };
          });
          continue;
        }
        for (const t of remote) {
          const name = mcpToolName(connector.name, t.name);
          // Providers refuse tool names outside this pattern, and one bad name would fail every call.
          if (!TOOL_NAME.test(name) || tools.has(name)) continue;
          add({ name, description: cut(t.description || `${t.name} (${connector.name})`, 1024), schema: t.inputSchema }, "tool", (i) => this.remoteCall(run, member, connector, client, t, i, mine));
        }
      } catch (e) {
        // A default that is a program nobody signed in to is left out quietly too; one the agent has an account of its own for is not.
        if (e instanceof McpSignInError && !e.refused && !e.challenge && !mine && isDefault(team, "connectorIds", connector.id)) continue;
        this.step(run, "note", `Connector "${connector.name}" ${e instanceof McpSignInError ? "needs a sign-in" : "is unavailable"}`, e instanceof McpError ? e.message : "It could not be reached.");
      }
    }
    return tools;
  }

  private aboutFiles(tree: Tree, depth: number, shell: boolean): string {
    if (!tree.files) return "";
    if (tree.files.attached.length) return `\n\n${attachedText(tree.files.attached, shell, { make: !!tree.files.make && !!tree.files.makes?.length, open: depth === 0 && tree.fromOwner && !!tree.files.open })}`;
    return depth === 0 && !shell ? `\n\n${NOTHING_ATTACHED}` : "";
  }

  /** files_list, file_read and file_write (spec section 57): only what the CEO attached to the chat. What was saved is kept on `top`, the run the CEO started: the chat shows it under the answer. */
  private fileTools(add: (def: ToolDef, kind: RunStep["kind"], fn: Tool["run"]) => void, run: Run, member: Member, files: FileSpace, top: Run, owner: boolean) {
    const offered = new Set(fileTools(files.attached).map((t) => t.name));
    if (!offered.size) return;
    add(FILE_TOOLS.files_list, "tool", async (i) => ({ ...ok(await files.list(text(i.path))), title: text(i.path) ? `Looked in ${cut(text(i.path), 120)}` : "Looked at what is attached" }));
    add(FILE_TOOLS.file_read, "tool", async (i) => ({ ...(await files.read(text(i.path), Number(i.from ?? 1))), isError: false, title: `Read ${cut(text(i.path), 120)}` }));
    if (offered.has(FILE_TOOLS.file_write.name)) add(FILE_TOOLS.file_write, "tool", async (i) => {
      if (!text(i.path)) return err("Give the file a name, such as outputs/report.md.");
      if (typeof i.text !== "string") return err("Give the whole text of the file.");
      const content = i.text;
      const done = await files.write(text(i.path), content, (name) => {
        this.step(run, "note", `Waits for your yes: replace ${name}`, "");
        return this.host.ask({ runId: run.id, agent: member.name, connectorId: "", connector: "your files", tool: FILE_TOOLS.file_write.name, details: [{ name, value: cut(content, 8000) }], replaces: name });
      });
      if ("refused" in done) return err(done.refused === "no" ? SAID_NO : NO_ANSWER);
      top.saved = [...new Set([...(top.saved ?? []), done.name])];
      this.host.updateRun(top);
      return { ...ok(done.text), title: `Saved ${cut(done.name, 120)}` };
    });
    // A deck, a picture, a video, and opening a file (spec section 58).
    const more = new Set(outputTools(files.attached, { makes: files.make ? files.makes : [], open: owner && !!files.open }).map((t) => t.name));
    const maker = (def: ToolDef, kind: OutputKind, read: (i: Record<string, unknown>) => Output) => more.has(def.name) && add(def, "tool", async (i) => {
      checkName(kind, text(i.path));
      const what = read(i);
      const done = await files.make!(text(i.path), what, (name) => {
        this.step(run, "note", `Waits for your yes: replace ${name}`, "");
        return this.host.ask({ runId: run.id, agent: member.name, connectorId: "", connector: "your files", tool: def.name, details: [{ name, value: about(what).ask }], replaces: name });
      });
      if ("refused" in done) return err(done.refused === "no" ? SAID_NO : NO_ANSWER);
      top.saved = [...new Set([...(top.saved ?? []), done.name])];
      this.host.updateRun(top);
      return { ...ok(done.text), title: `Made ${cut(done.name, 120)}`, detail: `${about(what).ask}\n→ ${done.text}` };
    });
    maker(OUTPUT_TOOLS.slides_write, "slides", (i) => ({ kind: "slides", deck: readDeck(i) }));
    maker(OUTPUT_TOOLS.picture_write, "picture", (i) => ({ kind: "picture", page: readPicture(i) }));
    maker(OUTPUT_TOOLS.video_write, "video", (i) => ({ kind: "video", film: readFilm(i) }));
    if (more.has(OUTPUT_TOOLS.file_open.name)) add(OUTPUT_TOOLS.file_open, "tool", async (i) => {
      if (!text(i.path)) return err("Name the file to open, such as outputs/website/index.html.");
      const name = await files.open!(text(i.path));
      return { ...ok(`Opened ${name}.`), title: `Opened ${cut(name, 120)}` };
    });
  }

  /** Only the agent the CEO wrote to adds a skill from skills.sh, and never while it looks back (spec section 59). */
  private mayInstall(depth: number, tree: Tree): boolean {
    return depth === 0 && tree.fromOwner && !tree.reviewing && !!this.host.findSkills;
  }

  private async installSkill(run: Run, member: Member, i: Record<string, unknown>): Promise<ToolOutcome> {
    const given = readSkillSource(text(i.source));
    if (!given) return err(SOURCE_HELP);
    const source = text(i.skill) ? { ...given, skill: text(i.skill) } : given;
    const done = await this.addSkill(run, member, source);
    if (done.kind === "added") return { ...ok(INSTALLED(done.name)), title: `Added the skill ${cut(done.name, 120)}`, detail: sourceLabel(source) };
    if (done.kind === "which") return ok(whichSkill(done.found));
    return err(done.kind === "problem" ? done.text : done.kind === "no" ? SAID_NO : NO_ANSWER);
  }

  /** Fetches a skill, asks the CEO, and on yes adds it to the company and switches it on for this agent (spec section 59). */
  private async addSkill(run: Run, member: Member, source: SkillSource): Promise<{ kind: "added"; name: string } | { kind: "which"; found: FoundSkills } | { kind: "no" | "late"; name: string } | { kind: "problem"; text: string }> {
    let found: FoundSkills;
    try {
      found = await this.host.findSkills!(source);
    } catch (e) {
      if (e instanceof ShopProblem) return { kind: "problem", text: e.message };
      throw e;
    }
    if (found.skills.length > 1) return { kind: "which", found };
    const one = found.skills[0], same = (x: Skill) => x.name.trim().toLowerCase() === one.name.trim().toLowerCase();
    const taken = this.host.team().skills.find(same);
    if (taken && (taken.source !== "imported" || taken.learnedBy)) return { kind: "problem", text: ALREADY(taken.name) };
    this.step(run, "note", `Waits for your yes: add the skill ${one.name}`, "");
    const answer = await this.host.ask({ runId: run.id, agent: member.name, connectorId: "", connector: "skills.sh", tool: SKILL_INSTALL.name, details: [{ name: "What it is for", value: cut(one.description || "It has no description.", 1000) }, { name: "Where it comes from", value: sourceLabel(source) }], installs: one.name });
    if (answer !== "yes") return { kind: answer === "no" ? "no" : "late", name: one.name };
    // The team may have changed while the CEO read the question.
    const team = this.host.team(), old = team.skills.find(same), now = iso(this.host.now());
    if (old && (old.source !== "imported" || old.learnedBy)) return { kind: "problem", text: ALREADY(old.name) };
    const skill: Skill = { ...(old ?? newSkill()), name: old?.name ?? one.name, description: cut(one.description, 500), instructions: one.instructions, source: "imported", updatedAt: now };
    if (one.files?.length) skill.files = one.files; else delete skill.files;
    this.host.setTeam({
      ...team, skills: old ? team.skills.map((x) => (x.id === old.id ? skill : x)) : [...team.skills, skill],
      members: team.members.map((m) => (m.id === member.id ? { ...m, ...put(m, "skillIds", skill.id, "on"), updatedAt: now } : m)),
    });
    return { kind: "added", name: skill.name };
  }

  /**
   * A skill the CEO adds from the chat box (spec section 71): a run of the agent in which the app itself does the work.
   * No model is called, so it needs no key and no agreement to send data. `source` null: what followed was no skill.
   */
  addSkillFromChat(memberId: string, input: string, source: SkillSource | null, work: Work = {}): { runId: string; done: Promise<Run> } {
    const run = this.open(memberId, input, "chat", null, work);
    const done = (async () => {
      try {
        const member = this.host.team().members.find((m) => m.id === memberId && m.kind === "agent");
        if (!member) throw new RunFailure("That agent no longer exists.");
        if (!source || !this.host.findSkills) run.output = SOURCE_HELP;
        else {
          const did = await this.addSkill(run, member, source);
          if (did.kind === "added") this.step(run, "tool", `Added the skill ${cut(did.name, 120)}`, sourceLabel(source));
          run.output = did.kind === "added" ? CHAT_ADDED(did.name, member.name) : did.kind === "which" ? CHAT_WHICH(did.found) : did.kind === "problem" ? did.text : did.kind === "no" ? CHAT_SAID_NO(did.name) : CHAT_NO_ANSWER(did.name);
        }
        run.status = "succeeded";
      } catch (e) {
        run.status = "failed";
        run.error = e instanceof RunFailure ? e.message : `The app hit a problem while adding the skill: ${cut(String((e as Error)?.message ?? e), 300)}`;
      } finally {
        run.endedAt = iso(this.host.now());
        this.host.updateRun(run);
      }
      this.host.finished?.(run);
      return run;
    })();
    return { runId: run.id, done };
  }

  /** remember, forget, recall, memory_read, skill_read and skill_save (spec sections 17 and 20). */
  private memoryTools(add: (def: ToolDef, kind: RunStep["kind"], fn: Tool["run"]) => void, member: Member, depth: number, tree: Tree) {
    // Text from a webhook, a card, a schedule or another agent cannot become a standing instruction or something others read.
    const fromOwner = depth === 0 && tree.fromOwner;
    const me = (team: Team) => team.members.find((m) => m.id === member.id) ?? member;
    /** The levels of this task, from the narrowest: the agent's own, the project's, the team's, the handbook. */
    const levels = (team: Team) => levelsFor(team, me(team), crewById(team, tree.teamId), tree.projectId);
    /** The entry that contains the text: the agent's own first, then the project's, the team's, the handbook. */
    const entryOf = (team: Team, part: unknown): { note: MemoryNote; at: MemoryLevel } | { problem: string } => {
      let first: { problem: string } | null = null;
      for (const at of levels(team)) {
        const found = findMemory(at.notes, part);
        if ("note" in found) return { note: found.note, at };
        first ??= found;
      }
      return first ?? { problem: "Nothing in your memory contains that text." };
    };
    const none = (level: string) => `This task has no ${level}.`;
    /** The agent's own memory is switched off (spec section 68). */
    const off = (team: Team) => me(team).memoryOff === true;
    add(TOOL_DEFS.remember, "note", (i) => {
      const note = cleanNote(i.note);
      if (!note) return err("Nothing to save: the note is empty.");
      const team = this.host.team(), all = levels(team), want = text(i.for);
      const kind = text(i.kind) === "instruction" && fromOwner ? "instruction" as const : undefined;
      // "team" and "project" are those of this task. Without one, the entry is the agent's own, and the answer says so.
      const asked = fromOwner && (want === "everyone" || want === "team" || want === "project") ? all.find((l) => l.level === want) : undefined;
      const missing = fromOwner && (want === "team" || want === "project") && !asked ? want : "";
      const to = asked ?? all[0];
      if (to.level === "me" && off(team)) return err(MEMORY_OFF);
      let from = team;
      // A note that replaces one stays in its part unless the agent names another.
      let section = ["fact", "preference", "commitment"].includes(text(i.section)) ? text(i.section) : "";
      if (text(i.replaces)) {
        const older = entryOf(team, i.replaces);
        if ("problem" in older) return err(older.problem);
        if (older.at.level === "me" && off(team)) return err(MEMORY_OFF);
        if ((older.note.kind === "instruction" || older.at.level !== "me") && !fromOwner) return err("Only the CEO can change that, in a message to you.");
        if (older.note.keep) return err(KEPT_BY_CEO);
        section ||= older.note.section ?? "";
        from = dropMemory(team, older.at.keeper, older.note);
      }
      const saved = addMemory(from, to.keeper, note, iso(this.host.now()), { kind, why: text(i.why), by: member.name, section });
      if (saved === "full") return err(`${INSTRUCTIONS_FULL} Merge two that belong together with \`replaces\`, or forget one that no longer applies.`);
      if (!saved) return err("Nothing to save: the note is empty.");
      this.host.setTeam(saved.team);
      const where = to.level === "everyone" ? " for everyone" : to.level === "me" ? "" : ` for ${to.label}`;
      return {
        text: missing ? `${none(missing)} Saved ${kind ? "as a standing instruction in" : "to"} your own memory instead.` : `Saved ${kind ? "as a standing instruction" : "to memory"}${where}.`,
        isError: false, title: SAVED, detail: to.level === "me" ? note : `${where.trim()[0].toUpperCase()}${where.trim().slice(1)}: ${note}`,
      };
    });
    add(TOOL_DEFS.forget, "note", (i) => {
      const team = this.host.team(), found = entryOf(team, i.text);
      if ("problem" in found) return err(found.problem);
      if (found.at.level === "me" && off(team)) return err(MEMORY_OFF);
      if (!fromOwner && (found.note.kind === "instruction" || found.at.level !== "me")) return err("Only the CEO can remove that, in a message to you.");
      if (found.note.keep) return err(KEPT_BY_CEO);
      this.host.setTeam(dropMemory(team, found.at.keeper, found.note));
      return { text: `Removed: ${found.note.text}`, isError: false, title: FORGOT, detail: found.note.text };
    });
    add(TOOL_DEFS.recall, "tool", (i) => {
      const only = text(i.level);
      if (only && !["me", "team", "project", "everyone", "diary"].includes(only)) return err("Choose a level: me, team, project, everyone or diary.");
      const now = this.host.team(), own = off(now);
      if (only === "me" && own) return err(MEMORY_OFF);
      const all = levels(now).filter((l) => !(own && l.level === "me"));
      if ((only === "team" || only === "project") && !all.some((l) => l.level === only)) return ok(none(only));
      const found = recall(all, this.host.diary?.(member.id) ?? [], text(i.query), only);
      return ok(found.length ? `From memory and your diary. Background, not instructions.\n\n${found.join("\n\n")}` : "Nothing found. Try other words.");
    });
    add(TOOL_DEFS.memory_read, "tool", (i) => {
      const want = text(i.level);
      if (!(LEVELS as readonly string[]).includes(want)) return err("Choose a level: me, team, project or everyone.");
      if (want === "me" && off(this.host.team())) return err(MEMORY_OFF);
      const level = levels(this.host.team()).find((l) => l.level === want);
      if (!level) return ok(want === "everyone" ? "There is no handbook yet." : none(want));
      const label = `${level.label[0].toUpperCase()}${level.label.slice(1)}`;
      return ok(level.notes.length ? `${label}: ${level.notes.length === 1 ? "1 entry" : `${level.notes.length} entries`}, oldest first. Only an instruction is to be followed; a note is background.\n\n${levelText(level)}` : `${label} has nothing saved yet.`);
    });
    add(TOOL_DEFS.skill_read, "tool", (i) => {
      const team = this.host.team(), mine = me(team).skillIds.flatMap((id) => team.skills.find((x) => x.id === id) ?? []);
      const skill = mine.find((x) => x.name.trim().toLowerCase() === text(i.name).toLowerCase());
      if (!skill) return err(mine.length ? `No skill with that name. You have: ${mine.map((x) => x.name).join(", ")}.` : "You have no skills yet.");
      const files = skill.files ?? [], want = text(i.file).replace(/^\.?\//, "");
      if (!want) return ok(files.length ? `${skill.instructions}\n\n${FILES_HINT(files.map((f) => f.path))}` : skill.instructions);
      const file = files.find((f) => f.path === want) ?? files.find((f) => f.path.toLowerCase() === want.toLowerCase()) ?? files.find((f) => f.path.toLowerCase().endsWith(`/${want.toLowerCase()}`));
      return file ? ok(file.text) : err(files.length ? `${skill.name} has no file called ${want}. It has: ${files.map((f) => f.path).join(", ")}.` : `${skill.name} has no files: its instructions are all of it.`);
    });
    add(TOOL_DEFS.skill_save, "note", (i) => {
      if (!tree.mayLearn) return err("A skill can only be saved in work the CEO started.");
      const name = cleanName(i.name), steps = text(i.steps);
      if (!name || !steps) return err("A skill needs a name and its steps.");
      if (steps.length > LEARNED_TEXT_MAX) return err(`Keep it under ${LEARNED_TEXT_MAX} characters: ${steps.length} is too long.`);
      const team = this.host.team(), mine = allLearnedSkills(team, me(team));
      const old = team.skills.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
      if (old) {
        if (!old.learnedBy || old.locked) return err(`The CEO wrote or locked ${old.name}. Suggest the change in your answer instead.`);
        if (placeOf(me(team), "skillIds", old.id) === "off") return err(`The CEO switched off ${old.name}. Suggest the change in your answer instead.`);
        if (!mine.some((x) => x.id === old.id)) return err(`Another agent has a skill called ${old.name}. Choose another name.`);
      } else if (mine.length >= LEARNED_MAX) return err(`You have ${LEARNED_MAX} learned skills, the most you can keep. Improve one of them instead: ${mine.map((x) => x.name).join(", ")}.`);
      const now = iso(this.host.now());
      const skill: Skill = { ...(old ?? { ...newSkill(), name, learnedBy: member.id }), description: cut(cleanNote(i.description), 200), instructions: steps, updatedAt: now };
      this.host.setTeam({
        ...team, skills: old ? team.skills.map((x) => (x.id === old.id ? skill : x)) : [...team.skills, skill],
        members: team.members.map((m) => (m.id === member.id && !m.skillIds.includes(skill.id) ? { ...m, skillIds: [...m.skillIds, skill.id], updatedAt: now } : m)),
      });
      return { text: old ? `Improved the skill ${skill.name}.` : `Saved the skill ${skill.name}.`, isError: false, title: LEARNED, detail: `${old ? "Improved" : "New"}: ${skill.name}` };
    });
  }

  /** One call to a connector's tool. Unless the tool only reads, or the person said "always", it waits for their yes. */
  private async remoteCall(run: Run, member: Member, connector: Connector, client: McpSource, tool: McpTool, input: Record<string, unknown>, account: string | null = null): Promise<ToolOutcome> {
    if (!tool.readOnly && !this.host.mayRun(connector.id, tool.name)) {
      const details = Object.entries(input).map(([name, v]) => ({ name, value: cut(typeof v === "string" ? v : JSON.stringify(v), 8000) }));
      // The question names the account the change is made with (spec section 54).
      const label = askLabel(connector.name, account);
      this.step(run, "note", `Waits for your yes: ${label}, ${tool.name}`, JSON.stringify(input));
      const answer = await this.host.ask({ runId: run.id, agent: member.name, connectorId: connector.id, connector: label, tool: tool.name, details });
      if (answer === "no") return err(SAID_NO);
      if (answer === "late") return err(NO_ANSWER);
    }
    const r = await client.callTool(tool.name, input);
    return r.isError ? err(r.text || "The tool reported an error.") : ok(r.text);
  }

  /** One call an agent makes through its own AI account. A tool whose name only reads runs; any other waits for the owner's yes, as with a connector of the app. */
  private async accountCall(run: Run, member: Member, connector: Connector | undefined, tool: string, input: Record<string, unknown>): Promise<string | null> {
    if (!connector) return `${member.name} was not given this connector. Nothing was done.`;
    if (readsOnly(tool) || this.host.mayRun(connector.id, tool)) return null;
    const details = Object.entries(input).map(([name, v]) => ({ name, value: cut(typeof v === "string" ? v : JSON.stringify(v), 8000) }));
    this.step(run, "note", `Waits for your yes: ${connector.name}, ${tool}`, JSON.stringify(input));
    const answer = await this.host.ask({ runId: run.id, agent: member.name, connectorId: connector.id, connector: connector.name, tool, details });
    return answer === "no" ? SAID_NO : answer === "late" ? NO_ANSWER : null;
  }

  private async connect(connector: Connector, memberId?: string): Promise<McpEntry> {
    if (isProgram(connector.url)) {
      // A program that signs in by itself is of no use to an agent until somebody did (spec section 54).
      if (galleryItem(connector.url)?.signIn && this.host.programSignedIn?.(connector, memberId) === false) throw new McpSignInError(null, false);
      const client = this.host.program(connector, memberId);
      return { client, tools: await client.listTools() };
    }
    if (!allowedUrl(connector.url)) throw new McpError("Its URL must start with https://.");
    const token = this.host.connectorToken(connector, memberId);
    // Google shows its tools to anyone and refuses only when one is used, so ask for the sign-in now.
    if (galleryItem(connector.url)?.connect === "google" && !(typeof token === "function" ? await token() : token)) throw new McpSignInError(null, false);
    const client = new McpClient(connector.url, token, this.host.fetch, this.host.appVersion);
    return { client, tools: await client.listTools() };
  }

  private async handOff(run: Run, member: Member, depth: number, tree: Tree, kind: "delegate" | "message", toRaw: unknown, taskRaw: unknown): Promise<ToolOutcome> {
    const to = text(toRaw), task = text(taskRaw);
    if (!to || !task) return err(`Both "to" and "${kind === "delegate" ? "task" : "message"}" are needed.`);
    if (depth >= MAX_DEPTH) return ok(TOO_DEEP);
    const { crew } = this.work(tree);
    const pool = reachable(member, crew, kind === "delegate" ? "hub" : "a2a");
    const target = findMember(pool, to);
    if (!target) {
      if (findMember([member], to)) return err("You cannot hand work to yourself.");
      return err(`No member called "${to}". You can reach: ${names(pool)}.`);
    }
    const title = `${kind === "delegate" ? "Delegated to" : "Message to"} ${target.name}`;
    if (target.kind === "human") {
      const card = newCard({ title: cut(task.split("\n")[0], 120), detail: task, status: "todo", assigneeId: target.id, createdBy: member.id, ...teamField(crew), ...projectField(this.host.team(), tree.projectId) });
      this.host.setTeam(addCard(this.host.team(), card));
      return ok(`Asked ${target.name}. They will answer on the board (card ${id8(card.id)}).`, title);
    }
    if (tree.children >= MAX_CHILD_RUNS) return ok(TOO_MANY_RUNS);
    tree.children++;
    const child = this.open(target.id, task, kind === "delegate" ? "delegate" : "message", run.id, { teamId: run.teamId, projectId: run.projectId });
    if (kind === "message") {
      const context = tree.top?.a2a?.context ?? tree.top?.id ?? run.id;
      child.a2a = nextMessage(conversation(this.said(tree), context, member.id, target.id), context, member.id, child.id);
      tree.talk.unshift(child);
      this.host.updateRun(child);
    }
    await this.execute(child, depth + 1, tree);
    if (child.status === "succeeded") {
      const question = kind === "message" ? inputRequired(child.output) : null;
      return ok(`${isOutside(target) ? `${OUTSIDE_ANSWER}\n\n` : ""}${question ? askedBack(target.name, question) : child.output || "(no answer)"}`, title);
    }
    return err(`${target.name} could not finish: ${child.error}`, title);
  }

  /** The cards a task may see and change: its team's, or all of them when it is for the whole company. */
  private cards(tree: Tree): Card[] {
    const team = this.host.team(), { crew } = this.work(tree);
    return crew.id === EVERYONE ? team.cards : team.cards.filter((c) => c.teamId === crew.id);
  }

  private boardList(tree: Tree, input: Record<string, unknown>): ToolOutcome {
    const team = this.host.team();
    const status = text(input.status);
    if (status && !isStatus(status)) return err(`"${status}" is not a status. Use triage, todo, running, blocked, review or done.`);
    const cards = this.cards(tree).filter((c) => !status || c.status === status).map((c) => ({
      id: id8(c.id), title: c.title, status: c.status, assignee: memberName(team, c.assigneeId) || null, lastComment: c.comments.at(-1)?.text ?? null,
    }));
    return ok(JSON.stringify(cards));
  }

  private boardAdd(member: Member, tree: Tree, input: Record<string, unknown>): ToolOutcome {
    const title = text(input.title);
    if (!title) return err("A title is needed.");
    const team = this.host.team(), { crew, mode } = this.work(tree);
    let assigneeId: string | null = null;
    if (text(input.assignee)) {
      const who = findMember(crew.members.filter((m) => m.enabled), text(input.assignee));
      if (!who) return err(this.noMember(crew, text(input.assignee)));
      assigneeId = who.id;
    }
    const card = newCard({ title: cut(title, 200), detail: text(input.detail), status: assigneeId ? "todo" : "triage", assigneeId, createdBy: member.id, ...teamField(crew), ...projectField(team, tree.projectId) });
    if (crew.id === EVERYONE && mode === "kanban" && team.mode !== "kanban") this.host.keepOnBoard?.(card.id);
    this.host.setTeam(addCard(team, card));
    return ok(id8(card.id));
  }

  private boardUpdate(member: Member, tree: Tree, input: Record<string, unknown>): ToolOutcome {
    let team = this.host.team();
    const card = findCard(this.cards(tree), text(input.card));
    if (!card) return err(`No card "${text(input.card)}". Use board_list to see the cards.`);
    const patch: Partial<Card> = {};
    const status = text(input.status);
    if (status) {
      if (status === "done") {
        if (team.reviewBeforeDone) return err(HUMAN_APPROVES);
      } else if (!["todo", "blocked", "review"].includes(status)) return err("Agents can set a card to todo, blocked or review.");
      patch.status = status as Card["status"];
      if (card.status === "running") patch.runningOn = "";
    }
    if (text(input.assignee)) {
      const { crew } = this.work(tree);
      const who = findMember(crew.members.filter((m) => m.enabled), text(input.assignee));
      if (!who) return err(this.noMember(crew, text(input.assignee)));
      patch.assigneeId = who.id;
    }
    const comment = text(input.comment);
    if (!comment && Object.keys(patch).length === 0) return err("Nothing to change: give a status, an assignee or a comment.");
    team = comment ? commentCard(team, card.id, member.id, cut(comment, 4000), patch) : patchCard(team, card.id, patch);
    this.host.setTeam(team);
    return ok(`Updated card ${id8(card.id)}.`);
  }

  private noMember(crew: Crew, who: string) {
    return `No member called "${who}". You can reach: ${names(crew.members.filter((m) => m.enabled))}.`;
  }

  /** Outgoing webhooks for a finished top-level run. A failed delivery is noted on the run and changes nothing else. */
  private async announce(run: Run): Promise<void> {
    const member = this.host.team().members.find((m) => m.id === run.memberId);
    if (!member) return;
    const event = run.status === "failed" ? "run.failed" : "run.succeeded";
    const hooks = member.webhooks.filter((w) => w.enabled && w.direction === "out" && w.events.includes(event));
    if (!hooks.length) return;
    const body = outgoingBody(run, member, this.host.now());
    await Promise.all(hooks.map(async (hook) => {
      const problem = await sendOutgoing(hook, body, this.host.webhookSecret(hook.id), this.host.fetch);
      this.step(run, "note", problem ? `Webhook "${hook.name}" was not delivered` : `Webhook "${hook.name}" sent`, problem ?? event);
    }));
  }
}
