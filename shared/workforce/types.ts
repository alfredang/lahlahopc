// The team file (docs/WORKFORCE-SPEC.md section 1) and the device-local records around it.
//
// Every object read from a team file keeps the fields this app does not know, so a newer app's file
// survives an older app: `readTeam` copies each object with `{ ...raw, <known fields> }` and nothing
// in the app rebuilds these objects from scratch.
import type { ChannelLink } from "./channels";

export const SCHEMA = "lahlah.workforce/1";
export const CLAUDE_MODELS = ["claude-haiku-5-5", "claude-opus-5-6", "claude-sonnet-5-6", "claude-fable-5-2"] as const;
/** The one-click model choices of spec section 11, default first. A typed id always wins. */
export const MODEL_CHOICES: Partial<Record<string, { id: string; label: string }[]>> = {
  anthropic: [
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    { id: "claude-opus-5-6", label: "Claude Opus 5.6" },
    { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
    { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  ],
  openai: [
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
    { id: "gpt-6-luna", label: "GPT-6 Luna" },
  ],
  deepseek: [
    { id: "deepseek-flash", label: "DeepSeek V4.1 Flash (1214)" },
    { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
  ],
  minimax: [
    { id: "MiniMax-M4", label: "MiniMax M4" },
    { id: "MiniMax-M4-Highspeed", label: "MiniMax M4 Highspeed" },
    { id: "MiniMax-M3.1-Flash", label: "MiniMax M3.1 Flash" },
  ],
};
export const modelChoices = (provider: string) => MODEL_CHOICES[provider] ?? [];
export const defaultModel = (provider: string) => modelChoices(provider)[0]?.id ?? "";
/** "GPT-6.2 Sol" for a built-in choice, else the id as typed. */
export const modelName = (provider: string, id: string) => modelChoices(provider).find((c) => c.id === id)?.label ?? id;
export const SOUL_MAX = 8000;
export const RESPONSIBILITIES_MAX = 4000;
export const ABOUT_MAX = 8000;
export const VISION_MAX = 2000;
export const REVENUE_MAX = 2000;
export const MEMORY_MAX_NOTES = 100;
export const MEMORY_NOTE_MAX = 500;
/** Of the 100 entries, at most this many are standing instructions (spec section 17). They are never dropped to make room. */
export const INSTRUCTION_MAX = 40;
/** What a prompt carries of the notes of one level of memory (spec section 20): the newest few, each cut short. The rest is opened with memory_read. */
export const PROMPT_NOTES = 5;
export const PROMPT_NOTE_MAX = 160;
export const PROJECT_ABOUT_MAX = 2000;
/** Company goals and the CEO's own notes (spec section 24). */
export const GOAL_NAME_MAX = 200, GOALS_MAX = 50, CEO_NOTE_MAX = 4000, CEO_NOTES_MAX = 500;
/** Skills one agent may have learned, and the length of each. */
export const LEARNED_MAX = 15;
export const LEARNED_TEXT_MAX = 4000;
/** Finished tasks kept in an agent's diary on this device. */
export const DIARY_MAX = 2000;
export const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"] as const;
export const MODES = ["hub", "kanban", "a2a"] as const;
export const STATUSES = ["triage", "todo", "running", "blocked", "review", "done"] as const;
export const ORIGINS = ["chat", "task", "schedule", "jobnow", "webhook", "card", "delegate", "message", "telegram", "whatsapp", "discord", "slack", "matrix", "mattermost", "signal", "review", "tidy", "onboarding", "retraining", "goal", "ontology-scan", "a2a"] as const;
/** A run the owner started in their own words (spec section 17). Only these can give an agent an instruction, a handbook entry or a skill. */
/** The error of a task the CEO stopped. */
export const STOPPED = "You stopped this task.";
export const OWNER_ORIGINS: readonly string[] = ["task", "jobnow", "chat", "telegram", "whatsapp", "discord", "slack", "matrix", "mattermost", "signal"];
/** An agent looking back at a task it finished. It is kept under that task and is not a task itself. */
export const REVIEW = "review";
export const isReview = (run: { origin: string }) => run.origin === REVIEW;
/** The daily tidy of a memory (spec section 67). Like a look back it is not a task. */
export const TIDY = "tidy";
export const isTidy = (run: { origin: string }) => run.origin === TIDY;

export type Mode = (typeof MODES)[number];
export type CardStatus = (typeof STATUSES)[number];
export type Origin = (typeof ORIGINS)[number];
export const PROVIDER_IDS = ["anthropic", "openai", "deepseek", "glm", "kimi", "minimax", "openrouter"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export type BuiltinTool = "planner" | "board";

export interface ModelChoice {
  provider: ProviderId;
  model: string;
  effort: string;
}

export interface Schedule {
  id: string;
  name: string;
  prompt: string;
  enabled: boolean;
  kind: "interval" | "daily" | "weekly" | "cron";
  everyMinutes: number;
  time: string;
  weekdays: number[];
  cron: string;
  lastRunAt: string | null;
  /** The project its runs are for. Left out when there is none. */
  projectId?: string;
  /** When its instructions or its times last changed. Left out until they do. */
  changedAt?: string;
  /** What it tells the CEO, a `Telling` (spec section 23). Left out for everything. */
  tells?: string;
  /** Why the app switched it off, shown under it (spec section 74). Left out when there is nothing to say. */
  note?: string;
}

export interface Webhook {
  id: string;
  name: string;
  enabled: boolean;
  direction: "out" | "in";
  url: string;
  events: string[];
  prompt: string;
}

export interface MemoryNote {
  at: string;
  text: string;
  /** A standing instruction of the owner. Left out for a note. */
  kind?: "instruction";
  /** The reason behind it. Left out when empty. */
  why?: string;
  /** The name of the agent that saved it. Left out when the owner wrote it. */
  by?: string;
  /** Where a note belongs (spec section 48): "preference" or "commitment". Left out for a fact; another value is kept and counts as a fact. */
  section?: string;
  /** The CEO keeps it (spec section 56): it is not deleted by age, not dropped to make room, and no agent changes it. Left out when not kept. */
  keep?: true;
}
/** How long facts, preferences and commitments are kept, in months (0 is never), and the CEO's own rules for the memory (spec section 56). Each is left out when not set. */
/** `tidy: false` switches the daily tidy off (spec section 67); it is left out when on. */
export interface MemoryRules { months?: number; text?: string; tidy?: false }
/** What is on an agent's allow list and switched off (spec section 56). Each list is left out when empty. */
export interface SwitchedOff { connectorIds?: string[]; builtinTools?: BuiltinTool[]; skillIds?: string[] }
/** An agent that was deleted: it resigned, and its badge stays its own (spec section 70). `role` is left out when it had none. */
export interface Resigned { badge: string; name: string; role?: string; at: string }
/** The four parts of a memory. The last three are all notes. */
export const PARTS = ["instruction", "fact", "preference", "commitment"] as const;
export type Part = (typeof PARTS)[number];
export const partOf = (n: MemoryNote): Part => (n.kind === "instruction" ? "instruction" : n.section === "preference" || n.section === "commitment" ? n.section : "fact");

/** A piece of work across teams, with a memory of its own (spec section 20). Only a person makes, renames, archives or deletes one. */
export interface Project {
  id: string;
  name: string;
  /** The name of the company goal it serves (spec section 24). Left out when there is none. */
  goal?: string;
  /** One paragraph on what it is. Left out when empty. */
  about?: string;
  /** Left out when empty. */
  memory?: MemoryNote[];
  /** Not offered for new work. Left out when not archived. */
  archived?: true;
  /** The team it is assigned to (spec section 34). Left out when there is none, and never with `memberId`. */
  teamId?: string;
  /** The one agent or person it is assigned to. Left out when there is none. */
  memberId?: string;
}
/** Where an entry of memory is kept: a member (the id as text; the CEO's is the handbook), a project or a team. */
export type Keeper = string | { project: string } | { team: string };
export const LEVELS = ["me", "team", "project", "everyone"] as const;
export type Level = (typeof LEVELS)[number];

/** One finished task in an agent's diary. It stays on the device that did it, and is never in the team file. */
export interface DiaryEntry { at: string; origin: string; asked: string; answer: string }

/** A group the owner puts members in, such as Staff or Trainers (spec section 15). It holds only members of its own kind. */
export interface Group {
  id: string;
  name: string;
  kind: "agent" | "human";
}

/** A team in the file (spec section 18): one a person made, or their lead and structure for one of the org chart's. */
export interface TeamRecord {
  id: string;
  name: string;
  /** Empty for a team of the org chart: who is on it follows the chart. */
  memberIds: string[];
  leadId?: string;
  mode: Mode;
}

/** One text of an agent's knowledge base. */
export interface Knowledge { id: string; title: string; text: string; updatedAt: string }

export interface Member {
  id: string;
  kind: "agent" | "human";
  name: string;
  role: string;
  /** The face it chose (spec section 21): `robot-1` to `robot-12` for an agent, `person-1` to `person-8` or `photo` for a person. Left out when empty. */
  avatar?: string;
  /** A person's own picture, as a `data:image/jpeg;base64,` URL of 160 by 160 pixels. Left out when there is none. */
  photo?: string;
  managerId: string | null;
  enabled: boolean;
  systemPrompt: string;
  model: ModelChoice;
  runner: string;
  connectorIds: string[];
  builtinTools: BuiltinTool[];
  skillIds: string[];
  schedules: Schedule[];
  webhooks: Webhook[];
  contact: string;
  /** The other departments a person is in (spec section 80). Left out when empty. */
  alsoIn?: string[];
  updatedAt: string;
  /** The agent's soul.md (spec section 11). Left out of the file when empty. */
  soul?: string;
  /** How the agent words what it says (spec section 61). `default` is left out; an id the app does not know is kept. */
  style?: string;
  /** The voice it speaks with: `gpt-live`, or left out for none. An id the app does not know is kept. */
  voice?: string;
  /** What the agent keeps between tasks, oldest first: standing instructions and notes. The CEO's is the handbook, which holds for every agent. Left out of the file when empty. */
  memory?: MemoryNote[];
  /** `false` switches off looking back at finished work for this agent. Left out when on. */
  learns?: false;
  /** `true` switches the agent's own memory off (spec section 68): it reads nothing from it and saves nothing to it. Left out when on. */
  memoryOff?: true;
  /** `true`: the agent does not reach a connector through its AI account (spec section 69). Left out when on. */
  accountConnectorsOff?: true;
  /** An agent's badge ID (spec section 70): `A0001`. The company gives it once; it cannot be changed in the app. */
  badge?: string;
  /** When the agent confirmed its onboarding (spec section 29), and what it said after the word. Left out until then. */
  onboardedAt?: string;
  onboardingNote?: string;
  /** When the agent last confirmed a re-training on the ontology (spec section 79), and what it said. Left out until then. */
  trainedAt?: string;
  trainingNote?: string;
  /** The names an agent had before, newest first (spec section 51). Left out of the file when empty. */
  formerly?: string[];
  /** The Claude Code agent file a Mac made this agent from. Kept as it is. */
  claudeAgent?: string;
  /** What the member answers for, a person or an agent. Left out of the file when empty. */
  responsibilities?: string;
  /** Texts a person gave the agent to look things up in. Left out of the file when empty. */
  knowledge?: Knowledge[];
  /** The group this member is in. Left out of the file when there is none. */
  groupId?: string;
  /** Left out of the file when empty: the member is then in its manager's. */
  department?: string;
  /** An agent's own account for a connector, by connector id: the name the CEO typed, such as an email address (spec section 54). Its sign-in or key stays on the device. Left out when empty. */
  accounts?: Record<string, string>;
  /** On this agent's allow list, and switched off. What is on is in `connectorIds`, `builtinTools` and `skillIds`. Left out when empty. */
  switchedOff?: SwitchedOff;
  /** An agent that answers on another A2A server (spec section 76): the address of its card. Its token is on the device. Left out when empty. */
  a2a?: { url: string };
  /** An agent's own rules for its memory. Without `months` the company's time holds. Left out when empty. */
  memoryRules?: MemoryRules;
}

export interface Connector {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  updatedAt: string;
}

/** A file that came with a skill from skills.sh, as text: a reference, a template. Never run. */
export interface SkillFile { path: string; text: string }
export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  updatedAt: string;
  /** Where it came from. Left out when it was written in the app. */
  source?: "library" | "imported";
  /** The text files that came with it (spec section 59). Left out when it has none. */
  files?: SkillFile[];
  /** The id of the agent that wrote it from its own work. Left out for one the owner wrote. */
  learnedBy?: string;
  /** Agents may read it and not change it. Left out when not locked. */
  locked?: true;
}

export interface CardComment {
  by: string;
  at: string;
  text: string;
}

export interface Card {
  id: string;
  title: string;
  detail: string;
  status: CardStatus;
  assigneeId: string | null;
  createdBy: string;
  parentId: string | null;
  comments: CardComment[];
  result: string;
  runningOn: string;
  createdAt: string;
  updatedAt: string;
  /** Left out for the whole company. */
  teamId?: string;
  /** The to-do it was made from. Its runs carry the same id. Left out when there is none. */
  itemId?: string;
  /** The project it is for. Left out when there is none. */
  projectId?: string;
}

/** What the company wants to reach. `achieved` is left out until it is. */
export interface Goal { id: string; name: string; achieved?: true }
/** A note in the CEO's own notebook. Never part of a prompt, and no agent tool reads or writes it. */
export type NoteColor = "yellow" | "pink" | "blue" | "green" | "orange" | "purple";
/** A sticky note (spec section 25). `color` is left out for yellow; `x` and `y`, its top left corner on the board, until it is moved. */
export interface CeoNote { id: string; text: string; at: string; color?: NoteColor; x?: number; y?: number }
/** A goal that runs as a loop (spec section 36): an agent works on it in rounds, and the CEO decides after every round. */
export const GOAL_STATES = ["evaluating", "plan", "acting", "review", "problem", "reached", "stopped"] as const;
export type GoalState = (typeof GOAL_STATES)[number];
export type GoalPhase = "evaluate" | "act";
export const GOAL_STEP_KINDS = ["plan", "approval", "report", "comment", "problem", "reached", "stopped"] as const;
export type GoalStepKind = (typeof GOAL_STEP_KINDS)[number];
/** `run` is the id of the run that wrote a plan, a report or a problem. Left out otherwise. */
export interface GoalStep { id: string; kind: GoalStepKind; at: string; text: string; run?: string }
/** `goal` is the goal's id, `name` its name when the loop last started a run, `agent` the id of the agent that works on it. `phase` is left out before the first run. */
export interface GoalLoop { goal: string; name: string; agent: string; state: GoalState; phase?: GoalPhase; steps: GoalStep[] }
/** A page of the Company Ontology (spec section 26). `text` is plain text. */
export interface OntologyPage { id: string; title: string; text: string; updatedAt: string }

export interface Team {
  schema: typeof SCHEMA;
  /** `vision` and `about` (the business profile) are left out of the file when empty. */
  company: { name: string; mission: string; vision?: string; /** How the company earns (spec section 41). */ revenueModel?: string; about?: string };
  mode: Mode;
  coordinatorId: string | null;
  reviewBeforeDone: boolean;
  members: Member[];
  /** In the order they are shown. Left out of the file when there are none. */
  groups?: Group[];
  /** Left out of the file when there are none. */
  teams?: TeamRecord[];
  /** Left out of the file when there are none. */
  projects?: Project[];
  /** How each team works, by the id of the team (spec section 18). Left out of the file when empty. */
  teamMemory?: Record<string, MemoryNote[]>;
  /** The rules for the whole company's memory. Left out of the file when none is set: 6 months. */
  memoryRules?: MemoryRules;
  /** When the last daily tidy of the memories started (spec section 67). Left out before the first one. */
  memoryTidiedAt?: string;
  /** The company's default tools and skills (spec section 69): every agent has them. Left out until the first set-up, then written, also as `{}`. */
  defaults?: SwitchedOff;
  /** The highest badge number given so far (spec section 70). Left out while it is 0. */
  lastBadge?: number;
  /** The agents that resigned, the newest last; the newest 500 are kept. Left out when empty. */
  resigned?: Resigned[];
  /** Left out of the file when there are none. */
  goals?: Goal[];
  /** Newest first. Left out of the file when there are none. */
  ceoNotes?: CeoNote[];
  /** The Prompt Library (spec section 75): the CEO's templates, in the order they were added. Left out when empty. */
  prompts?: import("./prompts").Prompt[];
  /** True once the library has had the starter templates. Left out until then. */
  promptStarters?: true;
  /** The scans of email and files for the Company Ontology (spec section 74), the newest first. Left out when empty. */
  ontologyScans?: import("./ontologyScan").ScanRecord[];
  /** The CEO's standing authorisation for scans on a timetable. Left out when there is none. */
  ontologyScanStanding?: import("./ontologyScan").ScanStanding;
  /** The monthly re-training of the agents (spec section 79). Left out until the desktop app first wrote it. */
  ontologyTraining?: import("./retraining").OntologyTraining;
  /** The loops of the goals, oldest step first in each. Left out of the file when there are none. */
  goalLoops?: GoalLoop[];
  /** The Company Ontology. Left out of the file when there are no pages. */
  ontology?: OntologyPage[];
  /** The id of the sample company that is loaded (spec section 37). Left out of the file when none is. */
  sample?: string;
  connectors: Connector[];
  skills: Skill[];
  cards: Card[];
}

export interface RunStep {
  at: string;
  kind: "tool" | "handoff" | "note";
  title: string;
  detail: string;
}

/** One step of a workflow as its agent reported it during a run (spec section 40). */
export interface FlowState { title: string; state: "waiting" | "running" | "done" | "skipped" | "failed"; startedAt: string | null; endedAt: string | null; note: string }

/** What a run keeps of the A2A message that started it (spec section 76). */
export interface RunA2A {
  /** The conversation: the id of the top-level run, or the contextId of a caller from outside. */
  context: string;
  /** The id of the first run of the A2A task. */
  task: string;
  message: string;
  /** The member who wrote it. Left out when it came from outside the company. */
  from?: string;
  refs?: string[];
  /** The ids an outside agent's own server gave. */
  remote?: { task: string; context: string };
}

export interface Run {
  id: string;
  parentRunId: string | null;
  memberId: string;
  origin: Origin;
  input: string;
  output: string;
  status: "running" | "succeeded" | "failed";
  error: string;
  steps: RunStep[];
  startedAt: string;
  endedAt: string | null;
  /** The to-do this task was given from, itself or by its card. Only on a top-level run. */
  itemId?: string;
  /** The team it is for. Left out for the whole company. */
  teamId?: string;
  /** The project it is for. A run that a run starts keeps it. Left out when there is none. */
  projectId?: string;
  /** The id of the scheduled job it belongs to (spec section 27). Kept on the device with the run. */
  job?: string;
  /** The name that job had when the run started, for when the job is gone. */
  jobName?: string;
  /** What the provider reported over this run's own model calls (spec section 61). Left out when it reported nothing. */
  tokensIn?: number;
  tokensOut?: number;
  /** What it ran on when it started (spec section 81). Left out in older records. */
  runner?: string;
  provider?: string;
  model?: string;
  /** The files its agents saved in the folders attached to the chat, by their names there (spec section 57). */
  saved?: string[];
  /** The steps of that job as they were when it started, and what the agent reported. Kept on the device with the run. */
  flow?: FlowState[];
  /** The id of the company goal whose loop started it (spec section 36), and the goal's name then. Kept on the device with the run. */
  goal?: string;
  goalName?: string;
  /** The structure it was given in, when one was named. Only on a top-level run; without it the team's own structure holds. */
  mode?: Mode;
  /** It was given to this agent, not to a team. */
  direct?: boolean;
  /** The A2A message that started it (spec section 76). Left out for every other run. */
  a2a?: RunA2A;
  /** The task is in the log files. Only on a top-level run. */
  logged?: boolean;
}

/** Settings that stay on this PC (spec section 6). Secrets are not here: see electron/workforceStore.ts. */
export interface DeviceSettings {
  baseUrls: Partial<Record<ProviderId, string>>;
  consent: boolean;
  consentAt: string | null;
  runOnThisDevice: boolean;
  keepInBackground: boolean;
  incoming: { enabled: boolean; port: number };
  /** Other A2A agents on this computer may reach the agents of the A2A teams (spec section 76). Same listener and port as the webhooks. */
  a2aServer: boolean;
  /** When this PC first saw each schedule, so a new schedule does not fire for a time before it existed. */
  firstSeen: Record<string, string>;
  /** The model a new AI agent starts with on this PC (spec section 12). Null until the admin picks one. */
  defaultModel: DefaultModel | null;
  /** What a new AI agent runs on, on this PC (spec section 15): "api", "claude-code" or "codex". */
  defaultRunner: string;
  /** The command line of each connector that is a program, by connector id: chosen or typed on this device. */
  programs: Record<string, string>;
  /** Tools the person let agents run without asking, by connector id. */
  allowedTools: Record<string, string[]>;
  /** Cards of the whole company that go through the board although its structure is another one. */
  boardCards: string[];
  /** The agents' bots in chat apps, by "<kind>:<member id>". Their tokens are in the secret store. */
  channels: Record<string, ChannelLink>;
  /** Agents look back at finished work and improve their memory and skills (spec section 17). On unless switched off here. */
  agentsLearn: boolean;
  /** Agents on a subscription may run commands and change files on this computer (spec section 15). Off unless switched on here. */
  subscriptionFullAccess: boolean;
  /** The app downloads a newer version by itself (spec section 45). On unless switched off here. */
  autoUpdate: boolean;
}

/** A tool call that may change something, waiting for the person's yes. */
export interface Ask { id: string; /** The run that waits. */ runId: string; agent: string; connectorId: string; connector: string; tool: string; details: { name: string; value: string }[]; at: string; /** The file it would replace (spec section 57). There is no "always" for that. */ replaces?: string; /** The skill it would add from skills.sh (spec section 59). No "always" either. */ installs?: string; /** The web page it would open in the browser (spec section 58). No "always" either. */ visits?: string }

export interface DefaultModel {
  provider: ProviderId;
  model: string;
}
/** The model new agents get when no default is set on this device. */
export const BUILTIN_MODEL: DefaultModel = { provider: "anthropic", model: "claude-haiku-5-5" };
/** A stored or received default, checked: a known provider and a model id of 1 to 200 characters. Anything else is null. */
export function readDefaultModel(raw: unknown): DefaultModel | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { provider, model } = raw as Record<string, unknown>;
  const id = typeof model === "string" ? model.trim() : "";
  if (!PROVIDER_IDS.includes(provider as ProviderId) || !id || id.length > 200) return null;
  return { provider: provider as ProviderId, model: id };
}
/** What a new AI agent's `model` is: the device default when one is set, else the built-in. Effort is never preset. */
export const newAgentModel = (device: DefaultModel | null | undefined): ModelChoice => ({ ...(readDefaultModel(device) ?? BUILTIN_MODEL), effort: "" });

export const defaultDevice = (): DeviceSettings => ({
  baseUrls: {},
  consent: false,
  consentAt: null,
  runOnThisDevice: true,
  keepInBackground: true,
  incoming: { enabled: false, port: 8765 },
  a2aServer: false,
  firstSeen: {},
  defaultModel: null,
  defaultRunner: "api",
  programs: {},
  allowedTools: {},
  boardCards: [],
  channels: {},
  agentsLearn: true,
  subscriptionFullAccess: false,
  autoUpdate: true,
});

/** ISO-8601 UTC with seconds, no milliseconds: 2026-12-24T09:30:00Z. */
export const iso = (d: Date | number = new Date()) => new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
export const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);
export const id8 = (id: string) => id.slice(0, 8);
