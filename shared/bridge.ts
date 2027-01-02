import type { Price, UsageBook } from "./workforce/usage";
// Everything the window can ask the main process to do (electron/preload.ts exposes exactly this).
// The window never receives a secret: it only learns which secrets are set.
import type { OutsideCard } from "./workforce/a2a";
import type { VoiceState } from "./workforce/assistant";
import type { Attached } from "./workforce/files";
import type { UpdateState } from "./appUpdate";
import type { PlannerData } from "./types";
import type { ChannelKind, ChannelStatus, ChannelTokens } from "./workforce/channels";
import type { SkillText } from "./workforce/library";
import type { FoundSkills } from "./workforce/skillsShop";
import type { GoalAction } from "./workforce/goalLoop";
import type { TeamOp } from "./workforce/ops";
import type { TidyRecord } from "./workforce/memoryTidy";
import type { Accounts } from "./workforce/accounts";
import type { ConnectorSource } from "./workforce/ontologyScan";
import type { SignInState, SubscriptionKind, SubscriptionStates } from "./workforce/subscriptions";
import type { Ask, DeviceSettings, Mode, ProviderId, Run, Team } from "./workforce/types";

export interface PlannerBridge {
  load(): Promise<{ data: PlannerData; warning: string | null }>;
  save(data: PlannerData): Promise<void>;
  exportBackup(): Promise<string | null>;
  importBackup(): Promise<PlannerData | null>;
  /** Opens an https link in the default browser. Anything else is ignored. */
  openLink(url: string): Promise<void>;
  /** The planner changed in the main process (an agent added an item). */
  onChanged(listener: (data: PlannerData) => void): () => void;
  version: string;
  /** The app's own updates (spec section 45). */
  /** Dictation with LahLah Voice, on a Mac (spec section 44). */
  voice: {
    toggle(): Promise<VoiceState>;
    onChange(listener: (state: VoiceState) => void): () => void;
  };
  update: {
    state(): Promise<UpdateState>;
    check(): Promise<UpdateState>;
    /** Fetches a version that is waiting with the switch off. */
    download(): Promise<UpdateState>;
    /** Quits, installs the version that is ready and starts the app again. */
    install(): Promise<void>;
    onChange(listener: (state: UpdateState) => void): () => void;
  };
  /** "win32" or "darwin": only the wording differs (src/platform.ts). */
  platform: string;
}

export type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: string };

export interface WorkforceState {
  team: Team;
  device: DeviceSettings;
  /** Names of the secrets that are set, e.g. "provider:openai", "connector:<id>", "signin:<id>", "env:<id>", "client:google", "webhook:<id>". Never their values. */
  secrets: string[];
  runs: Run[];
  /** Tokens by day and the owner's prices (spec section 81). */
  usage: UsageBook;
  /** Tool calls waiting for a yes, oldest first. */
  asks: Ask[];
  /** What is attached to the chat (spec section 57). Its paths stay in the main process. */
  attached: Attached[];
  /** How the agents' bots in chat apps are doing, by the keys of `device.channels`. */
  channels: Record<string, ChannelStatus>;
  /** Whether the Claude Code and Codex programs are on this computer and signed in (spec section 15). Nothing of the sign-in itself. */
  subscriptions: SubscriptionStates;
  /** A sign-in to a subscription that is open in the window (spec section 64). */
  signIn?: SignInState | null;
  /** What the owner's Claude and ChatGPT accounts have connected (spec section 52). Empty until asked. */
  accounts: Accounts;
  /** What the daily tidy of the memories took out in the last 30 days, oldest first, and whether one is going on (spec section 67). */
  tidyLog: TidyRecord[];
  tidying: boolean;
  /** A scan for the Company Ontology that the CEO started (spec section 74): whether it reads now, and why the last one did not finish. */
  scan?: ScanNow;
  deviceName: string;
  listener: { running: boolean; port: number; error: string | null };
  warning: string | null;
}

export interface ScanNow { busy: boolean; runId: string | null; problem: string }
/** What the sheet of a scan starts with: for each source the connectors that are connected in the app itself, and nothing chosen. */
export interface ScanSheet { connectors: Record<ConnectorSource, { id: string; name: string }[]>; picked: Attached[] }
/** What the CEO authorises with the press. The folders and files are the ones the main process holds for the sheet. */
export interface ScanAuthorise {
  agentId: string;
  /** One period for email, calendar, documents and work (spec section 78). */
  days: number;
  email?: { connectorId: string; phrase: string };
  calendar?: { connectorId: string };
  documents?: { connectorId: string };
  accounts?: { connectorId: string };
  work?: boolean;
  /** With it the authorisation also stands for the scheduled job. `until` is a day, `YYYY-MM-DD`. */
  standing?: { every: string; until: string };
}
/** The CEO's answer on one proposal. `edited` is what Edit Then Accept left. */
export interface ScanDecision { scanId: string; proposalId: string; accept: boolean; edited?: { page: string; find?: string; text: string } }

/** The tools a connector offers, or the reason it needs a sign-in in the browser. */
export type ConnectorTest = { tools: string[] } | { signIn: string };
/** What a program that signs in by itself answered (spec section 54): who is signed in, or the link to open and the code to type there. */
export type ProgramSignInAnswer = { who: string } | { link: string; code: string; text: string };

export type DevicePatch = Partial<Pick<DeviceSettings, "baseUrls" | "consent" | "runOnThisDevice" | "keepInBackground" | "incoming" | "defaultModel" | "defaultRunner" | "agentsLearn" | "subscriptionFullAccess" | "a2aServer" | "autoUpdate">>;
export interface ImportPreview { token: string; file: string; incoming: { members: number; cards: number }; replaces: { members: number; cards: number } }

/** What to do is `text`, or an open to-do. No team is the whole company; a structure or member is for this task only. */
/** `to` gives the task to one member: an agent runs it alone, a person gets a card. The team, structure and member do not count then. */
export interface TaskInput { to?: string; text?: string; itemId?: string; teamId?: string; mode?: Mode; memberId?: string; /** The project the task is for. */ projectId?: string }

export interface CompaniesView { active: string; companies: { id: string; name: string; createdAt: string; /** The sample it holds. */ sample?: string }[] }

export interface ChannelInput { kind: ChannelKind; memberId: string }

export interface WorkforceBridge {
  state(): Promise<WorkforceState>;
  onChange(listener: (patch: Partial<WorkforceState>) => void): () => void;
  edit(op: TeamOp): Promise<Result>;
  setDevice(patch: DevicePatch): Promise<Result>;
  /** Stores a secret (or removes it when the value is empty). It cannot be read back. */
  setSecret(name: string, value: string): Promise<Result>;
  loadModels(provider: ProviderId): Promise<Result<string[]>>;
  /** The owner's price for a model, in US dollars per million tokens; null goes back to the app's own. */
  setPrice(model: string, price: Price | null): Promise<Result>;
  /** Reads the Agent Card at the address of an agent on another A2A server (spec section 76). */
  readAgentCard(url: string): Promise<Result<OutsideCard>>;
  /** Asks the Claude Code and Codex programs again whether they are there and signed in. */
  checkSubscriptions(): Promise<Result<SubscriptionStates>>;
  /** Tidies every memory with 8 entries or more that may go, now (spec section 67). It settles when the tidy has started. */
  tidyNow(): Promise<Result>;
  /** Shows an agent's AGENTS.md in Finder or Explorer (spec section 68). The value is where it is. */
  showAgentsFile(memberId: string): Promise<Result<string>>;
  /** Starts the program's own sign-in; the link, code and end come with the state as `signIn`. */
  signInToSubscription(kind: SubscriptionKind): Promise<Result>;
  /** The code pasted from Claude's sign-in page. */
  signInCodeForSubscription(code: string): Promise<Result>;
  cancelSignInToSubscription(): Promise<Result>;
  /** Asks Claude Code and Codex again what the owner's accounts have connected. It can take a minute. */
  checkAccounts(): Promise<Result<Accounts>>;
  /** Connects to an MCP server and lists its tools. `token` is one just typed and not yet saved. */
  /** With `memberId`: with that agent's own account for the connector (spec section 54). */
  testConnector(input: { id: string; url: string; token?: string; memberId?: string }): Promise<Result<ConnectorTest>>;
  /** Signs in to a saved connector in the browser. Settles when that is done, cancelled or 5 minutes old. With `memberId` the sign-in is that agent's own account. */
  signIn(connectorId: string, memberId?: string): Promise<Result>;
  cancelSignIn(): Promise<void>;
  signOut(connectorId: string, memberId?: string): Promise<Result>;
  /** Starts the sign-in of a program that signs in by itself, and opens its link. */
  programSignIn(connectorId: string, memberId?: string): Promise<Result<ProgramSignInAnswer>>;
  /** Asks that program who is signed in, and keeps the sign-in when it is the right account. */
  programCheck(connectorId: string, memberId?: string): Promise<Result<{ who: string }>>;
  /** Keeps the command line of a saved connector that is a program on this computer. */
  setProgram(connectorId: string, command: string): Promise<Result>;
  /** "always" also lets this tool run without asking from now on. */
  answerAsk(id: string, answer: "once" | "always" | "no"): Promise<void>;
  /** Takes back every "always" given for a connector. */
  askAgain(connectorId: string): Promise<Result>;
  /** Starts a run and returns its id; progress arrives through onChange. */
  /** `scheduleId` names the scheduled job that is run now: the task then carries its name and its project. */
  run(memberId: string, input: string, scheduleId?: string): Promise<Result<string>>;
  /** A message in the AI assistant (spec section 38): starts a run of that agent with the origin `chat` and returns its id. */
  chat(memberId: string, input: string): Promise<Result<string>>;
  /** Files and folders for the chat (spec section 57). What is attached arrives through onChange. */
  attach: {
    /** The system's own dialog. */
    pick(kind: "files" | "folder"): Promise<Result>;
    /** What was dropped on the panel. */
    drop(files: File[]): Promise<Result>;
    /** A picture from the clipboard. */
    paste(picture: ArrayBuffer): Promise<Result>;
    /** Makes the loaded sample company's folder when it is not there, and attaches it (spec section 71). */
    sample(): Promise<Result>;
    remove(id: string): Promise<Result>;
    clear(): Promise<Result>;
    /** Opens a file an agent saved, or shows it in its folder. */
    open(name: string): Promise<Result>;
    /** A saved picture as a small one, to show under the answer (spec section 58). Null when it is gone or not a .png. */
    thumb(name: string): Promise<Result<string | null>>;
  };
  /** Stops a running execution of a scheduled job or of the AI assistant, with everything under it. */
  stopRun(runId: string): Promise<Result>;
  /** A scan for the Company Ontology (spec section 74). Only these calls, from the CEO's own press, start or authorise one. */
  scanSheet(): Promise<ScanSheet>;
  /** Opens the computer's own dialog. `kind` is for a computer whose dialog cannot offer folders and files at once. */
  scanPick(kind?: "folder" | "file"): Promise<Result<Attached[]>>;
  scanRemove(id: string): Promise<Result<Attached[]>>;
  /** Starts one scan now and, with `standing`, keeps the standing authorisation. The value is the run's id. */
  scanAuthorise(input: ScanAuthorise): Promise<Result<string>>;
  scanStop(): Promise<Result>;
  scanWithdraw(): Promise<Result>;
  scanDecide(decision: ScanDecision): Promise<Result>;
  /** Accepts every waiting proposal as it stands. The value says, by proposal id, why one could not be put in. */
  scanAcceptAll(): Promise<Result<Record<string, string>>>;
  /** Takes an agent through its onboarding (spec section 29). Answers with the run's id. */
  onboard(memberId: string): Promise<Result<string>>;
  /** Takes an agent through the Company Ontology again (spec section 79). Answers with the run's id; for all active agents, with how many started. */
  retrain(memberId: string): Promise<Result<string>>;
  retrainAll(): Promise<Result<number>>;
  /** What the CEO does to a goal's loop (spec section 36): start, approve, comment, try again, reached, stop, or another agent. */
  goal(action: GoalAction): Promise<Result>;
  /** Clear sample data (spec section 37): the team becomes a new, empty one, the run history is emptied and the sample's planner items go. */
  clearSample(): Promise<Result>;
  /** Asks for a folder and saves every page of the Company Ontology there as a text file. The value is how many, or null when cancelled. */
  saveOntology(): Promise<Result<number | null>>;
  /** Gives a task to a team: starts a run (the value is its id) or puts a card on the board (null). */
  giveTask(task: TaskInput): Promise<Result<string | null>>;
  /** Shows the folder with the log files, one text file per day. */
  openLogFolder(): Promise<Result>;
  /** The log files stay. */
  clearRuns(): Promise<Result>;
  /** Save dialog → workforce.json. The value is the path, or null when cancelled. */
  exportTeam(): Promise<Result<string | null>>;
  /** Open dialog → the file is checked; nothing changes until importApply. Null when cancelled. */
  importPick(): Promise<Result<ImportPreview | null>>;
  importApply(token: string): Promise<Result>;
  /** Checks the tokens of an agent's bot, keeps them and starts listening. The owner pairs with it next. */
  connectChannel(channel: ChannelInput, tokens: ChannelTokens): Promise<Result>;
  /** A new one-time code; whoever sends it to the bot first is the owner. */
  pairChannel(channel: ChannelInput): Promise<Result>;
  /** `agents` chooses who can be reached through a shared bot. */
  setChannel(channel: ChannelInput, patch: { sendsScheduled?: boolean; agents?: string[]; ownChat?: boolean; numbers?: string[] }): Promise<Result>;
  disconnectChannel(channel: ChannelInput): Promise<Result>;
  /** Folder dialog → the skill in its SKILL.md. Nothing is saved yet. Null when cancelled. */
  importSkill(): Promise<Result<SkillText | null>>;
  /** Save dialog → `<agent name>-soul.md`. The value is the path, or null when cancelled. */
  exportSoul(name: string, text: string): Promise<Result<string | null>>;
  /** Save dialog → `<agent name>-memory.md` (spec section 48). The value is the path, or null when cancelled. */
  /** Save dialog → `<name>-instruction.md` (spec section 61). */
  exportInstruction(name: string, text: string): Promise<Result<string | null>>;
  exportMemory(name: string, text: string): Promise<Result<string | null>>;
  /** The skills in a public GitHub repository, from what the CEO typed (spec section 59). Only each SKILL.md is read. */
  findSkills(source: string): Promise<Result<FoundSkills>>;
  /** The companies on this computer (spec section 42). The names are the ones on each Company Profile. */
  companies(): Promise<CompaniesView>;
  /** Adds an empty company. `keepSetup` gives it the AI model keys and default model of the open one. The value is its id. */
  addCompany(name: string, keepSetup: boolean): Promise<Result<string>>;
  /** Opens another company: the app saves, stops its agents and starts again on that company. */
  openCompany(id: string): Promise<Result>;
  /** Opens a sample company as a company of its own, already filled. Added the first time; nothing of the open company changes. */
  openSample(sample: string): Promise<Result>;
  removeCompany(id: string): Promise<Result>;
  /** Removes the open company and opens the first one (spec section 64). */
  removeOpenCompany(): Promise<Result>;
  /** True when the app started because a company was chosen: it shows Company Profile. */
  startOnProfile(): Promise<boolean>;
  /** Save dialog → the company profile file (spec section 43). The value is the path, or null when cancelled. */
  exportProfile(): Promise<Result<string | null>>;
  /** Open dialog → the profile in a file, for the page to show before it replaces anything. Null when cancelled. */
  importProfile(): Promise<Result<{ file: string; company: Team["company"] } | null>>;
}
