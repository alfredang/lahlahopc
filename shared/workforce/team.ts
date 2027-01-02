// Reading, checking and editing a team file. Every edit returns a new team; nothing here touches disk.
import { cleanAccounts } from "./agentAccounts";
import { STARTER_PREFIX, readPrompts, withPrompts } from "./prompts";
import { readScans, readStanding, withScans } from "./ontologyScan";
import { allowed, cleanSwitchedOff } from "./allowList";
import { noteResigned, onlyFirstConnectors, readDefaults, readLastBadge, readResigned, tidyDefaults } from "./defaults";
import { KEPT_MAX, cleanRules, withMemoryRules } from "./memoryRules";
import { runnerOf, type RunnerKind } from "./subscriptions";
import { validPhoto } from "./avatar";
import {
  ABOUT_MAX, REVENUE_MAX, BUILTIN_MODEL, CEO_NOTES_MAX, CEO_NOTE_MAX, GOALS_MAX, GOAL_NAME_MAX, INSTRUCTION_MAX, MEMORY_MAX_NOTES, MEMORY_NOTE_MAX, MODES, PROJECT_ABOUT_MAX, RESPONSIBILITIES_MAX, SCHEMA, SOUL_MAX, STATUSES, VISION_MAX, cut, id8, iso, newAgentModel,
  type Card, type CeoNote, type DefaultModel, type CardStatus, type Goal, type Connector, type Group, type Keeper, type Knowledge, type Member, type MemoryNote, type Project, type Schedule, type Skill, type Team, type TeamRecord, type Webhook,
} from "./types";
import { cleanKnowledge } from "./knowledge";
import { tidyCeoNote } from "./notes";
import { readOntology, withOntology } from "./ontology";
import { readTraining } from "./retraining";
import { readGoalLoops, withGoalLoops } from "./goalLoop";
import { scheduleProblem } from "./schedule";

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
export const newId = () => crypto.randomUUID().toLowerCase();

export class TeamFileError extends Error {}

export const emptyTeam = (): Team => ({
  schema: SCHEMA, company: { name: "", mission: "" }, mode: "hub", coordinatorId: null, reviewBeforeDone: true,
  members: [], connectors: [], skills: [], cards: [],
});

export const newSchedule = (): Schedule => ({
  id: newId(), name: "", prompt: "", enabled: true, kind: "daily", everyMinutes: 60, time: "07:00", weekdays: [1, 2, 3, 4, 5], cron: "", lastRunAt: null,
});
export const newWebhook = (direction: "out" | "in"): Webhook => ({
  id: newId(), name: "", enabled: true, direction, url: "", events: ["run.succeeded", "run.failed"], prompt: "",
});
export const newMember = (kind: "agent" | "human", patch: Partial<Member> = {}): Member => ({
  id: newId(), kind, name: "", role: "", managerId: null, enabled: true, systemPrompt: "",
  model: newAgentModel(null), runner: "api",
  connectorIds: [], builtinTools: ["planner", "board"], skillIds: [], schedules: [], webhooks: [], contact: "", updatedAt: iso(), ...patch,
});
export const newConnector = (): Connector => ({ id: newId(), name: "", url: "", enabled: true, updatedAt: iso() });
export const newGroup = (kind: Group["kind"], name = ""): Group => ({ id: newId(), name, kind });
export const newKnowledge = (title = "", text = ""): Knowledge => ({ id: newId(), title, text, updatedAt: iso() });
export const newSkill = (): Skill => ({ id: newId(), name: "", description: "", instructions: "", updatedAt: iso() });
export const newCard = (patch: Partial<Card> = {}): Card => {
  const now = iso();
  return {
    id: newId(), title: "", detail: "", status: "triage", assigneeId: null, createdBy: "admin", parentId: null,
    comments: [], result: "", runningOn: "", createdAt: now, updatedAt: now, ...patch,
  };
};

function readSchedule({ projectId, ...raw }: Obj): Schedule {
  return {
    ...raw, ...(str(projectId) ? { projectId } : {}),
    id: str(raw.id) || newId(), name: str(raw.name), prompt: str(raw.prompt), enabled: bool(raw.enabled, true),
    kind: ["interval", "daily", "weekly", "cron"].includes(raw.kind) ? raw.kind : "daily",
    everyMinutes: Number.isFinite(raw.everyMinutes) ? raw.everyMinutes : 60, time: str(raw.time, "07:00"),
    weekdays: Array.isArray(raw.weekdays) ? raw.weekdays.filter((n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 7) : [],
    cron: str(raw.cron), lastRunAt: typeof raw.lastRunAt === "string" ? raw.lastRunAt : null,
  };
}
function readWebhook(raw: Obj): Webhook {
  return {
    ...raw,
    id: str(raw.id) || newId(), name: str(raw.name), enabled: bool(raw.enabled, true), direction: raw.direction === "in" ? "in" : "out",
    url: str(raw.url), events: strings(raw.events), prompt: str(raw.prompt),
  };
}
/** One line, single spaces, at most 500 characters. */
export const cleanNote = (text: unknown) => cut(String(typeof text === "string" ? text : "").replace(/\s+/g, " ").trim(), MEMORY_NOTE_MAX);
/** At most 100 entries: the oldest notes go first, and an instruction or a kept entry is never dropped. */
function trimMemory(memory: MemoryNote[]): MemoryNote[] {
  let over = memory.length - MEMORY_MAX_NOTES;
  return over <= 0 ? memory : memory.filter((n) => n.kind === "instruction" || n.keep || over-- <= 0);
}
/** `kind`, `why` and `by` are left out when empty, so an entry without them is written exactly as before. */
const readMemory = (raw: unknown): MemoryNote[] =>
  trimMemory(objects(raw).map(({ kind, why, by, keep, ...n }) => {
    const reason = cleanNote(why), who = cleanName(by);
    return { ...n, at: str(n.at) || iso(), text: cleanNote(n.text), ...(kind === "instruction" ? { kind } : {}), ...(reason ? { why: reason } : {}), ...(who ? { by: who } : {}), ...(keep === true ? { keep } : {}) } as MemoryNote;
  }).filter((n) => n.text));

/** One entry from outside, cleaned as the file's are; null when it has no text. */
export const readNote = (raw: unknown): MemoryNote | null => readMemory([raw])[0] ?? null;
/** A name on one line, at most 80 characters. */
export const cleanName = (text: unknown) => cut(str(text).replace(/\s+/g, " ").trim(), 80);

/** Drops the 4.1 fields that are empty, so a team that does not use them is written as a 4.0 app wrote it. */
export function tidyMember(m: Member): Member {
  const { soul, style, voice, memory, groupId, department, responsibilities, knowledge, learns, memoryOff, accountConnectorsOff, badge, avatar, photo, onboardedAt, onboardingNote, trainedAt, trainingNote, formerly, claudeAgent, accounts, switchedOff, memoryRules, a2a, alsoIn, ...rest } = m;
  const out: Member = rest;
  const off = cleanSwitchedOff(switchedOff, m);
  if (off) out.switchedOff = off;
  const rules = m.kind === "agent" ? cleanRules(memoryRules) : undefined;
  if (rules) out.memoryRules = rules;
  // Only for connectors on its allow list, switched on or not. Which connectors take an account is checked where the team is known (`tidyAccounts`).
  const own = cleanAccounts(accounts, { ...m, switchedOff: off }, allowed({ ...m, switchedOff: off }, "connectorIds").map((id) => ({ id, url: "" })));
  if (own) out.accounts = own;
  if (typeof claudeAgent === "string") out.claudeAgent = claudeAgent;
  const before = m.kind === "agent" ? strings(formerly).map((n) => n.trim()).filter(Boolean).slice(0, 5) : [];
  if (before.length) out.formerly = before;
  // An unknown avatar is kept as it is, and counts as no choice when the face is drawn. A photo is a person's, and small.
  if (typeof avatar === "string" && avatar.trim()) out.avatar = cut(avatar.trim(), 40);
  if (m.kind === "human" && validPhoto(photo)) out.photo = photo;
  if (m.kind === "agent" && typeof a2a?.url === "string" && a2a.url.trim()) out.a2a = { ...a2a, url: cut(a2a.url.trim(), 2000) };
  if (learns === false && m.kind === "agent") out.learns = false;
  if (memoryOff === true && m.kind === "agent") out.memoryOff = true;
  if (accountConnectorsOff === true && m.kind === "agent") out.accountConnectorsOff = true;
  if (m.kind === "agent" && typeof badge === "string" && badge) out.badge = badge;
  if (m.kind === "agent" && typeof onboardedAt === "string" && onboardedAt.trim()) {
    out.onboardedAt = onboardedAt;
    if (typeof onboardingNote === "string" && onboardingNote.trim()) out.onboardingNote = cut(onboardingNote, 600);
  }
  if (m.kind === "agent" && typeof trainedAt === "string" && trainedAt.trim()) {
    out.trainedAt = trainedAt;
    if (typeof trainingNote === "string" && trainingNote.trim()) out.trainingNote = cut(trainingNote, 600);
  }
  if (typeof responsibilities === "string" && responsibilities.trim()) out.responsibilities = cut(responsibilities, RESPONSIBILITIES_MAX);
  const texts = cleanKnowledge(knowledge ?? []);
  if (texts.length) out.knowledge = texts;
  if (groupId) out.groupId = groupId;
  if (cleanName(department)) out.department = cleanName(department);
  const also = strings(alsoIn).map(cleanName).filter(Boolean);
  if (also.length) out.alsoIn = also;
  if (typeof soul === "string" && soul.trim()) out.soul = cut(soul, SOUL_MAX);
  if (typeof style === "string" && style.trim() && style.trim() !== "default") out.style = cut(style.trim(), 40);
  if (typeof voice === "string" && voice.trim()) out.voice = cut(voice.trim(), 40);
  if (memory?.length) out.memory = memory;
  return out;
}
/** Drops an agent's account for a connector that is gone or that takes none (spec section 54). The same team when nothing changes. */
export function tidyAccounts<T extends Pick<Team, "members" | "connectors">>(team: T): T {
  let changed = false;
  const members = team.members.map((m) => {
    if (!m.accounts) return m;
    const own = cleanAccounts(m.accounts, m, team.connectors);
    if (own && Object.keys(own).length === Object.keys(m.accounts).length) return m;
    changed = true;
    const { accounts: _accounts, ...rest } = m;
    return own ? { ...rest, accounts: own } : rest;
  });
  return changed ? { ...team, members } : team;
}
function tidyCompany(c: Team["company"]): Team["company"] {
  const { vision, revenueModel, about, ...rest } = c;
  const out: Team["company"] = rest;
  if (typeof vision === "string" && vision.trim()) out.vision = cut(vision, VISION_MAX);
  if (typeof revenueModel === "string" && revenueModel.trim()) out.revenueModel = cut(revenueModel, REVENUE_MAX);
  if (typeof about === "string" && about.trim()) out.about = cut(about, ABOUT_MAX);
  return out;
}

function readMember(raw: Obj): Member {
  const model = isObj(raw.model) ? raw.model : {};
  return tidyMember({
    ...raw,
    soul: str(raw.soul), memory: readMemory(raw.memory), groupId: str(raw.groupId), department: str(raw.department), responsibilities: str(raw.responsibilities),
    knowledge: objects(raw.knowledge).map((k) => ({ ...k, id: str(k.id) || newId(), title: str(k.title), text: str(k.text), updatedAt: str(k.updatedAt) || iso() })),
    id: raw.id, kind: raw.kind === "human" ? "human" : "agent", name: str(raw.name), role: str(raw.role),
    managerId: typeof raw.managerId === "string" ? raw.managerId : null, enabled: bool(raw.enabled, true), systemPrompt: str(raw.systemPrompt),
    model: { ...model, provider: str(model.provider, "anthropic") as Member["model"]["provider"], model: str(model.model, BUILTIN_MODEL.model), effort: str(model.effort) },
    runner: str(raw.runner, "api"), connectorIds: strings(raw.connectorIds),
    builtinTools: strings(raw.builtinTools).filter((t) => t === "planner" || t === "board") as Member["builtinTools"],
    skillIds: strings(raw.skillIds), schedules: objects(raw.schedules).map(readSchedule), webhooks: objects(raw.webhooks).map(readWebhook),
    contact: str(raw.contact), updatedAt: str(raw.updatedAt) || iso(),
  });
}
function readCard(raw: Obj): Card {
  const now = iso();
  const { teamId, itemId, projectId, ...rest } = raw;
  return {
    ...rest, ...(str(teamId) ? { teamId } : {}), ...(str(itemId) ? { itemId } : {}), ...(str(projectId) ? { projectId } : {}),
    id: raw.id, title: str(raw.title), detail: str(raw.detail), status: STATUSES.includes(raw.status) ? raw.status : "triage",
    assigneeId: typeof raw.assigneeId === "string" ? raw.assigneeId : null, createdBy: str(raw.createdBy, "admin"),
    parentId: typeof raw.parentId === "string" ? raw.parentId : null,
    comments: objects(raw.comments).map((c) => ({ ...c, by: str(c.by, "admin"), at: str(c.at) || now, text: str(c.text) })),
    result: str(raw.result), runningOn: str(raw.runningOn), createdAt: str(raw.createdAt) || now, updatedAt: str(raw.updatedAt) || now,
  };
}

/** `source`, `learnedBy` and `locked` are left out when they say nothing. */
function readSkill({ source, learnedBy, locked, files, ...s }: Obj): Skill {
  const kept = (Array.isArray(files) ? files : []).flatMap((f) => (f && typeof f === "object" && str((f as Obj).path) && typeof (f as Obj).text === "string" ? [{ path: str((f as Obj).path), text: (f as Obj).text as string }] : [])).slice(0, 40);
  return {
    ...s, id: s.id, name: str(s.name), description: str(s.description), instructions: str(s.instructions), updatedAt: str(s.updatedAt) || iso(),
    ...(source === "library" || source === "imported" ? { source } : {}), ...(str(learnedBy) ? { learnedBy } : {}), ...(locked === true ? { locked } : {}), ...(kept.length ? { files: kept } : {}),
  };
}

/** Groups are only for sorting the pages, so a bad one is skipped instead of refusing the file. */
function readGroups(raw: unknown): Group[] {
  const seen = new Set<string>();
  return objects(raw).flatMap((g) => {
    const name = str(g.name).trim();
    if (typeof g.id !== "string" || !g.id || seen.has(g.id) || !name || (g.kind !== "agent" && g.kind !== "human")) return [];
    seen.add(g.id);
    return [{ ...g, id: g.id, name, kind: g.kind } as Group];
  });
}
/** A team with no groups is written without the key, as an older app wrote it. */
export function withGroups(team: Team, groups: Group[]): Team {
  const { groups: _old, ...rest } = team;
  return groups.length ? { ...rest, groups } : rest;
}
export const groupsOf = (team: Team, kind: Group["kind"]) => (team.groups ?? []).filter((g) => g.kind === kind);
/** The group a member is shown in, or null: a group that is gone, or that holds the other kind, counts as none. */
export const groupOf = (team: Team, m: Member) => groupsOf(team, m.kind).find((g) => g.id === m.groupId) ?? null;

/** Removes a group. Its members stay on the team, in no group. */
export function deleteGroup(team: Team, id: string): Team {
  const next = withGroups(team, (team.groups ?? []).filter((g) => g.id !== id));
  return { ...next, members: team.members.map((m) => (m.groupId === id ? tidyMember({ ...m, groupId: undefined, updatedAt: iso() }) : m)) };
}

/** Teams, read like groups: a bad one is skipped. One of the org chart's that is gone is kept, and does nothing. */
function readTeams(raw: unknown): TeamRecord[] {
  const seen = new Set<string>();
  return objects(raw).flatMap(({ leadId, ...t }) => {
    const name = cleanName(t.name);
    if (typeof t.id !== "string" || !t.id || seen.has(t.id) || !name) return [];
    seen.add(t.id);
    return [{ ...t, id: t.id, name, memberIds: strings(t.memberIds), ...(str(leadId) ? { leadId } : {}), mode: MODES.includes(t.mode) ? t.mode : "hub" } as TeamRecord];
  });
}
export function withTeams(team: Team, teams: TeamRecord[]): Team {
  const { teams: _old, ...rest } = team;
  return teams.length ? { ...rest, teams } : rest;
}

export const cleanGoal = (text: unknown) => cut(str(text).replace(/\s+/g, " ").trim(), GOAL_NAME_MAX);
/** A project in the file. `goal`, `about`, `memory`, `archived` and its assignee are left out when they say nothing. Saved with a team and a member, the team is kept (spec section 34). */
export function tidyProject({ goal, about, memory, archived, teamId, memberId, ...p }: Project): Project {
  const text = cut(str(about).replace(/\s+/g, " ").trim(), PROJECT_ABOUT_MAX);
  const assigned = str(teamId) ? { teamId } : str(memberId) ? { memberId } : {};
  return { ...p, name: cleanName(p.name), ...(cleanGoal(goal) ? { goal: cleanGoal(goal) } : {}), ...(text ? { about: text } : {}), ...(memory?.length ? { memory } : {}), ...(archived === true ? { archived } : {}), ...assigned };
}
/** Projects are for sorting work and its memory, so a bad one is skipped instead of refusing the file. */
function readProjects(raw: unknown): Project[] {
  const seen = new Set<string>();
  return objects(raw).flatMap((p) => {
    if (typeof p.id !== "string" || !p.id || seen.has(p.id) || !cleanName(p.name)) return [];
    seen.add(p.id);
    return [tidyProject({ ...p, id: p.id, name: str(p.name), goal: str(p.goal), about: str(p.about), memory: readMemory(p.memory), archived: p.archived === true ? true : undefined })];
  });
}
/** A list for a team that no longer exists is kept and does nothing. An empty list is not written. */
function readTeamMemory(raw: unknown): Record<string, MemoryNote[]> {
  return Object.fromEntries(Object.entries(isObj(raw) ? raw : {}).map(([id, list]) => [id, readMemory(list)] as const).filter(([, list]) => list.length));
}
/** A team with no projects and no team memory is written without the keys, as an older app wrote it. */
export function withLevels(team: Team, projects: Project[], teamMemory: Record<string, MemoryNote[]>): Team {
  const { projects: _projects, teamMemory: _memory, ...rest } = team;
  const kept = Object.fromEntries(Object.entries(teamMemory).filter(([, list]) => list.length));
  return { ...rest, ...(projects.length ? { projects: projects.map(tidyProject) } : {}), ...(Object.keys(kept).length ? { teamMemory: kept } : {}) };
}
export const newProject = (name = ""): Project => ({ id: newId(), name });

// ---- The two ladders (spec section 24): company goals, and the CEO's own notes ----

export const tidyGoal = ({ achieved, ...g }: Goal): Goal => ({ ...g, name: cleanGoal(g.name), ...(achieved === true ? { achieved } : {}) });
/** A goal or a note that cannot be read is skipped instead of refusing the file. */
function readGoals(raw: unknown): Goal[] {
  const seen = new Set<string>();
  return objects(raw).flatMap((g) => (typeof g.id !== "string" || !g.id || seen.has(g.id) || !cleanGoal(g.name) ? [] : (seen.add(g.id), [tidyGoal({ ...g, id: g.id, name: str(g.name), achieved: g.achieved === true ? true : undefined })])));
}
function readCeoNotes(raw: unknown): CeoNote[] {
  const seen = new Set<string>();
  return objects(raw).flatMap((n) => (typeof n.id !== "string" || !n.id || seen.has(n.id) ? [] : (seen.add(n.id), [tidyCeoNote({ ...n, id: n.id, text: str(n.text), at: str(n.at) || iso() })]))).slice(0, CEO_NOTES_MAX);
}
/** A team with no goals and no CEO notes is written without the keys, as an older app wrote it. */
export function withLadders(team: Team, goals: Goal[], ceoNotes: CeoNote[]): Team {
  const { goals: _goals, ceoNotes: _notes, ...rest } = team;
  return { ...rest, ...(goals.length ? { goals: goals.slice(0, GOALS_MAX).map(tidyGoal) } : {}), ...(ceoNotes.length ? { ceoNotes: ceoNotes.slice(0, CEO_NOTES_MAX).map(tidyCeoNote) } : {}) };
}
/** Which sample company is loaded (spec section 37): its id, left out of the file when none is. */
export function withSample<T extends { sample?: string }>(team: T, sample: unknown): T {
  const { sample: _sample, ...rest } = team;
  return { ...rest, ...(typeof sample === "string" && sample.trim() ? { sample: sample.trim().slice(0, 64) } : {}) } as T;
}
/**
 * A team as it is before anything is made (spec section 37): at most one member, a person, and no company profile, goals,
 * loops, projects, pages, notes, templates of its own (the starter templates do not count), teams, groups, skills, connectors or cards. A sample or a starter team goes in without a warning.
 */
export const isNewTeam = (team: Team): boolean =>
  team.members.length <= 1 && team.members.every((m) => m.kind === "human") && !team.cards.length && !team.skills.length && onlyFirstConnectors(team)
  && !team.projects?.length && !team.goals?.length && !team.goalLoops?.length && !team.ontology?.length && !team.ceoNotes?.length && !team.prompts?.some((p) => !p.id.startsWith(STARTER_PREFIX)) && !team.teams?.length && !team.groups?.length
  && !team.company.name.trim() && !team.company.mission.trim() && !team.sample;
/** What "Clear sample data" leaves: a new, empty team with one member, the CEO. */
export const clearedTeam = (at: string = iso()): Team => ({ ...emptyTeam(), members: [newMember("human", { name: "You", role: "CEO", builtinTools: [], updatedAt: at })] });
export const newGoal = (name = ""): Goal => ({ id: newId(), name });
export const newCeoNote = (text = "", at: string = iso()): CeoNote => ({ id: newId(), text, at });
/** The project with this id. None, or one that is gone, is no project. */
export const projectById = (team: Team, id: string | null | undefined): Project | null => (id && team.projects?.find((p) => p.id === id)) || null;
/** What a run, a card or a schedule stores. */
export const projectField = (team: Team, id: string | null | undefined) => (projectById(team, id) ? { projectId: id as string } : {});

/**
 * Reads a team file (already parsed JSON). Throws TeamFileError with a plain reason when the file must
 * be refused: wrong schema, an id used twice, a manager that does not exist, or a manager cycle.
 */
export function readTeam(raw: unknown): Team {
  if (!isObj(raw)) throw new TeamFileError("This is not a workforce file.");
  if (raw.schema !== SCHEMA) throw new TeamFileError(`This file's schema is ${JSON.stringify(raw.schema ?? null)}; this app reads "${SCHEMA}".`);
  for (const key of ["members", "connectors", "skills", "cards"]) {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) throw new TeamFileError(`"${key}" must be a list.`);
  }
  const unique = (what: string, list: Obj[]) => {
    const seen = new Set<string>();
    for (const o of list) {
      if (typeof o.id !== "string" || !o.id) throw new TeamFileError(`A ${what} has no id.`);
      if (seen.has(o.id)) throw new TeamFileError(`The ${what} id ${o.id} is used twice.`);
      seen.add(o.id);
    }
  };
  const rawMembers = objects(raw.members), rawConnectors = objects(raw.connectors), rawSkills = objects(raw.skills), rawCards = objects(raw.cards);
  unique("member", rawMembers);
  unique("connector", rawConnectors);
  unique("skill", rawSkills);
  unique("card", rawCards);
  const company = isObj(raw.company) ? raw.company : {};
  const team: Team = withMemoryRules(withSample(withGoalLoops(withOntology(withLadders(withLevels(withTeams(withGroups({
    ...raw,
    schema: SCHEMA,
    company: tidyCompany({ ...company, name: str(company.name), mission: str(company.mission), vision: str(company.vision), revenueModel: str(company.revenueModel), about: str(company.about) }),
    mode: MODES.includes(raw.mode) ? raw.mode : "hub",
    coordinatorId: typeof raw.coordinatorId === "string" ? raw.coordinatorId : null,
    reviewBeforeDone: bool(raw.reviewBeforeDone, true),
    members: rawMembers.map(readMember),
    connectors: rawConnectors.map((c) => ({ ...c, id: c.id, name: str(c.name), url: str(c.url), enabled: bool(c.enabled, true), updatedAt: str(c.updatedAt) || iso() })),
    skills: rawSkills.map(readSkill),
    cards: rawCards.map(readCard),
  }, readGroups(raw.groups)), readTeams(raw.teams)), readProjects(raw.projects), readTeamMemory(raw.teamMemory)), readGoals(raw.goals), readCeoNotes(raw.ceoNotes)), readOntology(raw.ontology)), readGoalLoops(raw.goalLoops)), raw.sample), raw.memoryRules);
  // When the last daily tidy started (spec section 67): a time, or left out.
  if (typeof team.memoryTidiedAt !== "string" || !Number.isFinite(Date.parse(team.memoryTidiedAt))) delete team.memoryTidiedAt;
  // The company's defaults (spec section 69): an object once it had its first set-up. The badges (spec section 70).
  const defaults = readDefaults(raw.defaults), lastBadge = readLastBadge(raw.lastBadge), resigned = readResigned(raw.resigned);
  if (defaults) team.defaults = defaults;
  else delete team.defaults;
  if (lastBadge) team.lastBadge = lastBadge;
  else delete team.lastBadge;
  if (resigned.length) team.resigned = resigned;
  else delete team.resigned;
  // The monthly re-training (spec section 79).
  const training = readTraining(raw.ontologyTraining);
  if (training) team.ontologyTraining = training;
  else delete team.ontologyTraining;
  const problem = chartProblem(team.members);
  if (problem) throw new TeamFileError(problem);
  // The Prompt Library (spec section 75).
  // The scans for the Company Ontology and the standing authorisation (spec section 74).
  return withScans(withPrompts(tidyDefaults(tidyAccounts(team)), readPrompts(raw.prompts), raw.promptStarters === true), readScans(raw.ontologyScans), readStanding(raw.ontologyScanStanding));
}

export const parseTeam = (json: string): Team => {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new TeamFileError("This file is not valid JSON.");
  }
  return readTeam(raw);
};

/** The text of workforce.json. Secrets are never part of a team, so there is nothing to strip. */
export const serializeTeam = (team: Team) =>
  JSON.stringify({ ...withMemoryRules(withSample(withGoalLoops(withOntology(withLadders(withLevels(withTeams(withGroups(team, team.groups ?? []), team.teams ?? []), team.projects ?? [], team.teamMemory ?? {}), team.goals ?? [], team.ceoNotes ?? []), team.ontology ?? []), team.goalLoops ?? []), team.sample), team.memoryRules), company: tidyCompany(team.company), members: team.members.map(tidyMember) }, null, 2) + "\n";

export type MemoryMore = Pick<MemoryNote, "kind" | "why" | "by" | "section">;
/** The message when the 41st standing instruction is refused. */
export const INSTRUCTIONS_FULL = `There is room for ${INSTRUCTION_MAX} standing instructions, and it is full.`;

const entry = (at: string, text: string, { kind, why, by, section }: MemoryMore): MemoryNote => {
  const reason = cleanNote(why), who = cleanName(by);
  return { at, text, ...(kind === "instruction" ? { kind } : section && section !== "fact" ? { section } : {}), ...(reason ? { why: reason } : {}), ...(who ? { by: who } : {}) };
};
/** The key a team's memory is stored under: the one in the file when it differs only in upper and lower case. */
const teamKey = (team: Team, id: string) => Object.keys(team.teamMemory ?? {}).find((k) => k === id) ?? Object.keys(team.teamMemory ?? {}).find((k) => k.toLowerCase() === id.toLowerCase()) ?? id;
/** The entries one keeper has, oldest first. Null when the member or the project is gone. */
export function memoryOf(team: Team, keeper: Keeper): MemoryNote[] | null {
  if (typeof keeper === "string") { const m = team.members.find((x) => x.id === keeper); return m ? m.memory ?? [] : null; }
  if ("project" in keeper) { const p = projectById(team, keeper.project); return p ? p.memory ?? [] : null; }
  return keeper.team ? team.teamMemory?.[teamKey(team, keeper.team)] ?? [] : null;
}
/** Puts a whole memory in the place of a keeper's. */
export function withMemory(team: Team, keeper: Keeper, memory: MemoryNote[]): Team {
  if (typeof keeper === "string") return { ...team, members: team.members.map((m) => (m.id === keeper ? tidyMember({ ...m, memory }) : m)) };
  if ("project" in keeper) return withLevels(team, (team.projects ?? []).map((p) => (p.id === keeper.project ? { ...p, memory } : p)), team.teamMemory ?? {});
  return withLevels(team, team.projects ?? [], { ...team.teamMemory, [teamKey(team, keeper.team)]: memory });
}

/**
 * Adds an entry to a member's memory (spec sections 11 and 17): oldest first, at most 100, the oldest note dropped and
 * never an instruction. Null when the text is empty or the member is gone; "full" when it is the 41st instruction.
 * The same text is not kept twice: a note takes the place of the same note, and an instruction stays as it is.
 */
export function addMemory(team: Team, memberId: Keeper, text: unknown, at: string, more: MemoryMore = {}): { team: Team; note: MemoryNote } | "full" | null {
  const memory = memoryOf(team, memberId);
  const made = entry(at, cleanNote(text), more);
  if (!made.text || !memory) return null;
  const same = memory.find((n) => n.text.toLowerCase() === made.text.toLowerCase());
  // Saved again, a kept entry stays kept, with its time started again (spec section 56).
  const note: MemoryNote = same?.keep ? { ...made, keep: true } : made;
  if (same?.kind === "instruction") return { team, note: same };
  if (note.kind === "instruction" && memory.filter((n) => n.kind === "instruction").length >= INSTRUCTION_MAX) return "full";
  return { note, team: withMemory(team, memberId, trimMemory([...memory.filter((n) => n !== same), note])) };
}
const sameNote = (a: MemoryNote, b: MemoryNote) => a.at === b.at && a.text === b.text;
/** Removes one entry (matched by time and text, so an index that moved cannot delete another), or all but the kept ones when `note` is null. */
export function dropMemory(team: Team, memberId: Keeper, note: MemoryNote | null): Team {
  const memory = memoryOf(team, memberId);
  if (!memory) return team;
  const i = note ? memory.findIndex((n) => sameNote(n, note)) : -1;
  return withMemory(team, memberId, memory.filter((n, k) => (note ? k !== i : n.keep)));
}
/** Changes one entry where it is: its text, its part (instruction, or a note's section; a section not given stays), and the reason. Null when it is gone or the text is empty; "full" when there is no room for another instruction, "kept" when there is none for another kept note. */
export function editMemory(team: Team, memberId: Keeper, old: MemoryNote, to: { text: unknown; kind?: unknown; why?: unknown; section?: unknown }): Team | "full" | "kept" | null {
  const memory = memoryOf(team, memberId) ?? [];
  const i = memory.findIndex((n) => sameNote(n, old));
  const text = cleanNote(to.text);
  if (i < 0 || !text) return null;
  const { kind: _kind, why: _why, by, section, ...kept } = memory[i];
  const next: MemoryNote = { ...kept, ...entry(kept.at, text, { kind: to.kind === "instruction" ? "instruction" : undefined, why: typeof to.why === "string" ? to.why : "", by, section: typeof to.section === "string" ? to.section : section }) };
  if (next.kind === "instruction" && memory[i].kind !== "instruction" && memory.filter((n) => n.kind === "instruction").length >= INSTRUCTION_MAX) return "full";
  if (next.keep && next.kind !== "instruction" && memory[i].kind === "instruction" && keptNotes(memory) >= KEPT_MAX) return "kept";
  return withMemory(team, memberId, memory.map((n, k) => (k === i ? next : n)));
}
const keptNotes = (memory: MemoryNote[]) => memory.filter((n) => n.keep && n.kind !== "instruction").length;
/** Marks one entry as kept, or takes the mark away (spec section 56). Null when it is gone; "kept" when 40 notes are kept already. */
export function keepMemory(team: Team, memberId: Keeper, note: MemoryNote, on: boolean): Team | "kept" | null {
  const memory = memoryOf(team, memberId) ?? [];
  const i = memory.findIndex((n) => sameNote(n, note));
  if (i < 0) return null;
  if (on && !memory[i].keep && memory[i].kind !== "instruction" && keptNotes(memory) >= KEPT_MAX) return "kept";
  const { keep: _old, ...rest } = memory[i];
  return withMemory(team, memberId, memory.map((n, k) => (k === i ? { ...rest, ...(on ? { keep: true as const } : {}) } : n)));
}
/** The one entry that contains the text, or why there is not exactly one. */
export function findMemory(memory: MemoryNote[], text: unknown): { note: MemoryNote } | { problem: string } {
  const needle = cleanNote(text).toLowerCase();
  const exact = memory.find((n) => n.text.toLowerCase() === needle);
  if (exact) return { note: exact };
  const found = needle ? memory.filter((n) => n.text.toLowerCase().includes(needle)) : [];
  if (found.length === 1) return { note: found[0] };
  return { problem: found.length ? `${found.length} entries contain that text. Give more of the one you mean.` : "Nothing in your memory contains that text." };
}
export const instructionsOf = (m: Member | null | undefined) => (m?.memory ?? []).filter((n) => n.kind === "instruction");
export const notesOf = (m: Member | null | undefined) => (m?.memory ?? []).filter((n) => n.kind !== "instruction");

/** The CEO (spec section 16): the first person with no manager. Never an AI agent. */
export const ceoOf = (team: Team): Member | null => team.members.find((m) => m.kind === "human" && m.managerId === null) ?? null;
/** What to call the CEO in a prompt. */
export function ceoName(team: Team): string {
  const name = ceoOf(team)?.name.trim() ?? "";
  return name && name.toLowerCase() !== "you" ? name : "the CEO";
}
/** The skills a member has that an agent wrote from its own work: its own, or another agent's the owner gave it. */
export const learnedSkills = (team: Team, member: Member): Skill[] => member.skillIds.flatMap((id) => team.skills.find((s) => s.id === id && s.learnedBy) ?? []);
/** The same, with the ones the CEO switched off for it (spec section 56). */
export const allLearnedSkills = (team: Team, member: Member): Skill[] => learnedSkills(team, { ...member, skillIds: allowed(member, "skillIds") });

/**
 * The repair of spec section 16, after every load, import and change: a team that has agents has a person at the top.
 * With nobody at the top the first human moves there; with no human at all a member `You` (role `CEO`) is added;
 * agents without a known manager report to the CEO. A team that is already right is returned as it is.
 */
export function keepPersonOnTop(team: Team, at: string = iso()): Team {
  if (!team.members.some((m) => m.kind === "agent")) return team;
  let members = team.members;
  if (!ceoOf(team)) {
    const first = members.find((m) => m.kind === "human");
    members = first ? members.map((m) => (m === first ? { ...m, managerId: null, updatedAt: at } : m)) : [newMember("human", { name: "You", role: "CEO", builtinTools: [], updatedAt: at }), ...members];
  }
  const ceo = members.find((m) => m.kind === "human" && m.managerId === null)!;
  const ids = new Set(members.map((m) => m.id));
  const loose = (m: Member) => m.kind === "agent" && (m.managerId === null || !ids.has(m.managerId));
  if (members === team.members && !members.some(loose)) return team;
  return { ...team, members: members.map((m) => (loose(m) ? { ...m, managerId: ceo.id, updatedAt: at } : m)) };
}

const label = (m: Member) => m.name || "This member";

/** Null when every manager exists and no one reports to themselves through a chain. */
export function chartProblem(members: Member[]): string | null {
  const byId = new Map(members.map((m) => [m.id, m]));
  for (const m of members) {
    if (m.managerId !== null && !byId.has(m.managerId)) return `${label(m)} reports to a member that is not in the file.`;
  }
  for (const m of members) {
    const seen = new Set([m.id]);
    for (let up = m.managerId; up !== null; up = byId.get(up)!.managerId) {
      if (seen.has(up)) return `${label(m)} would report to themselves through a chain of managers.`;
      seen.add(up);
    }
  }
  return null;
}

export type Edit = { ok: true; team: Team } | { ok: false; error: string };

/** The ids of everyone above a member, up to the top of the chart. */
export function managersAbove(members: Member[], memberId: string): Set<string> {
  const byId = new Map(members.map((m) => [m.id, m]));
  const above = new Set<string>();
  for (let up = byId.get(memberId)?.managerId ?? null; up !== null && !above.has(up); up = byId.get(up)?.managerId ?? null) above.add(up);
  return above;
}

/** Changes who a member reports to. Refused, with the reason, when it would make a loop, put an agent at the top, or leave agents with no person there (spec section 16). */
export function setManager(team: Team, memberId: string, managerId: string | null): Edit {
  const byId = new Map(team.members.map((m) => [m.id, m]));
  const member = byId.get(memberId);
  if (!member) return { ok: false, error: "That member no longer exists." };
  if (managerId !== null) {
    const manager = byId.get(managerId);
    if (!manager) return { ok: false, error: "That manager no longer exists." };
    if (managerId === memberId) return { ok: false, error: `${label(member)} cannot report to themselves.` };
    const others = team.members.some((m) => m.kind === "human" && m.managerId === null && m.id !== memberId);
    if (member.kind === "human" && member.managerId === null && !others && team.members.some((m) => m.kind === "agent")) {
      return { ok: false, error: `${label(member)} is the CEO. Put another person at the top first.` };
    }
    for (let up = manager.managerId; up !== null; up = byId.get(up)?.managerId ?? null) {
      if (up === memberId) return { ok: false, error: `${label(member)} cannot report to ${label(manager)}, because ${label(manager)} already reports to ${label(member)} (directly or through other managers).` };
    }
  }
  if (member.kind === "agent" && managerId === null) return { ok: false, error: `The CEO is always a person. ${label(member)} is an AI agent, so it has to report to someone.` };
  return { ok: true, team: { ...team, members: team.members.map((m) => (m.id === memberId ? { ...m, managerId, updatedAt: iso() } : m)) } };
}

/** A member dropped on the top strip of the chart builder: a person goes to the top, and an agent reports to the CEO. */
export function dropOnTop(team: Team, memberId: string): Edit {
  const member = team.members.find((m) => m.id === memberId);
  if (member?.kind !== "agent") return setManager(team, memberId, null);
  const ceo = ceoOf(team);
  return ceo ? setManager(team, memberId, ceo.id) : { ok: true, team: keepPersonOnTop({ ...team, members: team.members.map((m) => (m.id === memberId ? { ...m, managerId: null } : m)) }) };
}

/** Removes a member: its direct reports move to its manager, its cards lose their assignee, and it leaves its teams. */
export function deleteMember(team: Team, memberId: string): Team {
  const gone = team.members.find((m) => m.id === memberId);
  if (!gone) return team;
  // An agent that is deleted has resigned: its badge stays its own (spec section 70).
  team = noteResigned(team, gone, iso());
  const teams = (team.teams ?? []).map(({ leadId, ...t }) => ({ ...t, memberIds: t.memberIds.filter((id) => id !== memberId), ...(leadId && leadId !== memberId ? { leadId } : {}) }));
  return {
    ...withTeams(team, teams),
    coordinatorId: team.coordinatorId === memberId ? null : team.coordinatorId,
    members: team.members.filter((m) => m.id !== memberId).map((m) => (m.managerId === memberId ? { ...m, managerId: gone.managerId, updatedAt: iso() } : m)),
    cards: team.cards.map((c) => (c.assigneeId === memberId ? { ...c, assigneeId: null, updatedAt: iso() } : c)),
  };
}

/** A copy with new ids for the member and its schedules and webhooks (webhook secrets are not copied). */
export function duplicateMember(member: Member): Member {
  // A copy starts without the onboarding and the re-training of the one it was made from (spec sections 29 and 79).
  const { onboardedAt: _at, onboardingNote: _note, trainedAt: _trained, trainingNote: _said, ...rest } = member;
  return {
    ...rest, id: newId(), name: `${member.name} copy`, updatedAt: iso(),
    schedules: member.schedules.map((s) => ({ ...s, id: newId(), lastRunAt: null })),
    webhooks: member.webhooks.map((w) => ({ ...w, id: newId() })),
  };
}

/** The AI agents `setAgentsModel` would change: each agent not already on this provider and model with no effort. Never a human. */
/** With `runner`, an agent that runs on something else is one too. */
export const agentsOffModel = (team: Team, to: DefaultModel, runner?: RunnerKind): Member[] =>
  team.members.filter((m) => m.kind === "agent" && !isOutside(m) && (m.model.provider !== to.provider || m.model.model !== to.model || m.model.effort !== "" || (runner !== undefined && runnerOf(m.runner) !== runner)));

/** Puts every AI agent on one provider and model with effort reset (spec section 12). Humans, and agents already on it, are left exactly as they are. */
export function setAgentsModel(team: Team, to: DefaultModel, at: string = iso(), runner?: RunnerKind): Team {
  const change = new Set(agentsOffModel(team, to, runner).map((m) => m.id));
  if (!change.size) return team;
  return { ...team, members: team.members.map((m) => (change.has(m.id) ? { ...m, model: { ...m.model, provider: to.provider, model: to.model, effort: "" }, ...(runner === undefined ? {} : { runner }), updatedAt: at } : m)) };
}

/** What stops a member from being saved, or null. */
export function memberProblem(m: Member): string | null {
  if (!m.name.trim()) return "Give the member a name.";
  if (m.kind === "agent" && m.a2a && !allowedUrl(m.a2a.url.trim())) return m.a2a.url.trim() ? "The address of the outside agent must start with https://." : "Type the address of the outside agent.";
  for (const s of m.schedules) {
    const p = scheduleProblem(s);
    if (p) return `Schedule "${s.name || "untitled"}": ${p}`;
  }
  for (const w of m.webhooks) {
    if (w.direction === "out" && !allowedUrl(w.url)) return `Webhook "${w.name || "untitled"}": the URL must start with https:// (http://localhost and http://127.0.0.1 are allowed for testing).`;
  }
  return null;
}

/** https:// anywhere, or plain http:// to this PC only. Used for webhooks, connectors and provider base URLs. */
export function allowedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.username || u.password) return false;
    return u.protocol === "https:" || (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1"));
  } catch {
    return false;
  }
}

/** The card address of an agent that answers on another A2A server (spec section 76), or nothing. */
export const outsideUrl = (m: Member): string => (m.kind === "agent" ? m.a2a?.url?.trim() ?? "" : "");
export const isOutside = (m: Member): boolean => !!outsideUrl(m);
/** The agents to choose a lead from: an outside agent has no tools, so it leads only when there is no other. */
export const ableToLead = (agents: Member[]): Member[] => (agents.some((m) => !isOutside(m)) ? agents.filter((m) => !isOutside(m)) : agents);

export const enabledAgent = (m: Member | undefined): m is Member => !!m && m.enabled && m.kind === "agent";

/** The member tasks go to: the chosen one, else the first enabled agent at the top of the chart. */
export function coordinator(team: Team): Member | null {
  const chosen = team.members.find((m) => m.id === team.coordinatorId);
  if (enabledAgent(chosen)) return chosen;
  const agents = ableToLead(team.members.filter(enabledAgent));
  const byId = new Map(team.members.map((m) => [m.id, m]));
  return (
    agents.find((m) => m.managerId === null) ??
    // A team whose top is a human (the starter team): the first agent that reports to no other agent.
    agents.find((m) => byId.get(m.managerId!)?.kind !== "agent") ??
    agents[0] ??
    null
  );
}

export const directReports = (team: Team, memberId: string) => team.members.filter((m) => m.managerId === memberId && m.enabled);

const HAN = /\p{Script=Han}/u;
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every name an agent answers to (spec section 51): its name, each word of a name with Chinese characters, its former names and its agent file. */
export function callNames(m: { name: string; kind?: string; formerly?: string[]; claudeAgent?: string }): string[] {
  const name = m.name.trim();
  if (m.kind === "human") return [name];
  const all = [name, ...(HAN.test(name) ? name.split(/\s+/) : []), ...(m.formerly ?? []), m.claudeAgent ?? ""];
  return all.filter((n, i) => n && all.findIndex((x) => sameName(x, n)) === i);
}

/** The former names after a save under `name`: the old name first, at most five, never the present one. */
export function formerNames(name: string, old: { name: string; formerly?: string[] } | undefined): string[] {
  const all = [old?.name.trim() ?? "", ...(old?.formerly ?? [])];
  return all.filter((n, i) => n && !sameName(n, name) && all.findIndex((x) => sameName(x, n)) === i).slice(0, 5);
}

/** Finds a member by id or by name (any case) among `pool`. A present name wins over a former one. */
export function findMember(pool: Member[], who: string): Member | undefined {
  const key = who.trim().toLowerCase();
  return pool.find((m) => m.id.toLowerCase() === key) ?? pool.find((m) => m.name.trim().toLowerCase() === key)
    ?? (key ? pool.find((m) => callNames(m).some((n) => n.toLowerCase() === key)) : undefined);
}

export function findCard(cards: Card[], ref: string): Card | undefined {
  const key = ref.trim().toLowerCase();
  return cards.find((c) => c.id.toLowerCase() === key) ?? cards.find((c) => id8(c.id).toLowerCase() === key);
}

const MAX_CARDS = 300;
/** Keeps at most 300 cards: the oldest finished cards go first, then the oldest that are not running. */
export function capCards(cards: Card[]): Card[] {
  if (cards.length <= MAX_CARDS) return cards;
  const oldest = (a: Card, b: Card) => a.createdAt.localeCompare(b.createdAt);
  const drop = new Set<string>();
  const order = [...cards.filter((c) => c.status === "done").sort(oldest), ...cards.filter((c) => c.status !== "done" && c.status !== "running").sort(oldest)];
  for (const c of order) {
    if (cards.length - drop.size <= MAX_CARDS) break;
    drop.add(c.id);
  }
  return cards.filter((c) => !drop.has(c.id));
}

export const withCards = (team: Team, cards: Card[]): Team => ({ ...team, cards: capCards(cards) });
export const addCard = (team: Team, card: Card): Team => withCards(team, [...team.cards, card]);
export const patchCard = (team: Team, id: string, patch: Partial<Card>): Team =>
  withCards(team, team.cards.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: iso() } : c)));
export const commentCard = (team: Team, id: string, by: string, text: string, patch: Partial<Card> = {}): Team =>
  withCards(team, team.cards.map((c) => (c.id === id ? { ...c, ...patch, comments: [...c.comments, { by, at: iso(), text }], updatedAt: iso() } : c)));

export const memberName = (team: Team, id: string | null) => (id === "admin" ? "Admin" : team.members.find((m) => m.id === id)?.name ?? "");

/** A card the way an agent reads it: title, detail, comments. */
export function cardText(team: Team, card: Card): string {
  const lines = [`Card ${id8(card.id)}: ${card.title}`];
  if (card.detail.trim()) lines.push(card.detail.trim());
  if (card.comments.length) {
    lines.push("", "Comments:");
    for (const c of card.comments) lines.push(`- ${memberName(team, c.by) || c.by} (${c.at}): ${c.text}`);
  }
  return lines.join("\n");
}

export const RESULT_MAX = 8000;
export const cardResult = (text: string) => cut(text, RESULT_MAX);
export const isStatus = (s: unknown): s is CardStatus => STATUSES.includes(s as CardStatus);

/** The 4.0 starter team (spec section 7). The app now offers `companyTeam` (templates.ts); the tests still build on this one. */
export function starterTeam(base: Team = emptyTeam()): Team {
  const you = newMember("human", { name: "You", role: "Owner" });
  const atlas = newMember("agent", {
    name: "Atlas", role: "Coordinator", managerId: you.id,
    systemPrompt: "You run the team's work for the owner: break each request into clear parts and give each part to the team member best suited to it. Check what comes back, fix gaps yourself, and reply with one complete, plainly written result.",
  });
  const nova = newMember("agent", {
    name: "Nova", role: "Researcher", managerId: atlas.id,
    systemPrompt: "You find and check the facts the team needs, and you say where each one came from. When something cannot be confirmed, say so plainly instead of guessing.",
  });
  const quill = newMember("agent", {
    name: "Quill", role: "Writer", managerId: atlas.id,
    systemPrompt: "You turn notes and findings into clear, well-organised writing in the tone the reader expects. Keep it short, lead with the point, and never invent facts you were not given.",
  });
  return { ...base, coordinatorId: atlas.id, members: [...base.members, you, atlas, nova, quill] };
}
