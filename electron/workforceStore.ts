// Where the workforce lives on this PC (all under the app's own data folder):
//   workforce.json  the team file, exactly what Export writes (workforce.bak.json is the previous save)
//   device.json     settings that never leave this PC: base URLs, consent, listener port, default model…
//   secrets.json    API keys, connector tokens and sign-ins, and webhook secrets, each encrypted by the OS
//                   (Electron safeStorage: DPAPI on Windows, the Keychain on a Mac). Never written anywhere else.
//   connector-accounts/  for a program that signs in by itself, a folder per connector and per account
//                   (<connector id>/company, <connector id>/<member id>): the program keeps its own sign-in there.
//   channels/       the last messages of each chat with an agent, in Telegram or through a shared bot.
//   diary/          what each agent did, a file per agent (<member id>.json): the newest 2 000 finished tasks.
//                   Never in the team file or an export.
//   runs.json       run history, newest first.
//   execution-log/  every finished task as text, a file per day (yyyy-MM-dd.txt). The app never shortens it.
// This file has no Electron import, so it can be tested with a stand-in cipher.
import { addUsage, emptyBook, type Counted, type Price, type UsageBook } from "../shared/workforce/usage";
import fs from "node:fs";
import path from "node:path";
import { SHARED, SHARED_KINDS, channelKey, readChannelKey, readChannels } from "../shared/workforce/channels";
import { readGrant } from "../shared/workforce/mcpAuth";
import { ownSecret, readMark } from "../shared/workforce/agentAccounts";
import { galleryItem } from "../shared/workforce/gallery";
import { runnerOf } from "../shared/workforce/subscriptions";
import { assignedTo, executionLog, logText, personalTask, personalTasks, withoutKeys } from "../shared/workforce/log";
import { isProgram, parseEnv } from "../shared/workforce/program";
import { keepTidyLog, type TidyRecord } from "../shared/workforce/memoryTidy";
import { AGENTS_FILE, agentsDecide, agentsFileText, takeIn } from "../shared/workforce/agentsFile";
import { emptyTeam, keepPersonOnTop, memberName, newId, parseTeam, readTeam, serializeTeam, tidyMember, TeamFileError } from "../shared/workforce/team";
import { firstDefaults, settleTeam } from "../shared/workforce/defaults";
import { DIARY_MAX, defaultDevice, isTidy, iso, readDefaultModel, type DeviceSettings, type DiaryEntry, type ProviderId, type Run, type Team } from "../shared/workforce/types";
import { readJson, writeAtomic } from "./files";

export interface Cipher {
  available(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

export const MAX_RUNS = 500;
export const secretName = {
  provider: (id: ProviderId | string) => `provider:${id}`,
  connector: (id: string) => `connector:${id}`,
  /** A browser sign-in (a Grant as JSON), good for one connector at one address. */
  signIn: (id: string) => `signin:${id}`,
  /** Keys and settings of a connector that is a program. */
  env: (id: string) => `env:${id}`,
  webhook: (id: string) => `webhook:${id}`,
  /** The access token of an agent on another A2A server, by member id, or `server`: the one other programs need here (spec section 76). */
  a2a: (id: string) => `a2a:${id}`,
  /** The tokens of an agent's bot in a chat app, as JSON. */
  channel: (key: string) => `channel:${key}`,
};

/** Finds the top-level run a run belongs to. */
function rootsOf(runs: Run[]): (r: Run) => string {
  const byId = new Map(runs.map((r) => [r.id, r]));
  return (r) => {
    let at = r;
    for (let i = 0; i < 10 && at.parentRunId && byId.has(at.parentRunId); i++) at = byId.get(at.parentRunId)!;
    return at.id;
  };
}

/** Keeps whole runs (a top-level run with everything under it), newest first, within the limit. One that still runs always stays. */
export function trimRuns(runs: Run[], max = MAX_RUNS): Run[] {
  if (runs.length <= max) return runs;
  const rootOf = rootsOf(runs);
  const keep = new Set(runs.filter((r) => r.status === "running").map(rootOf));
  let count = runs.filter((r) => keep.has(rootOf(r))).length;
  for (const root of runs.filter((r) => rootOf(r) === r.id && !keep.has(r.id))) {
    const size = runs.filter((r) => rootOf(r) === root.id).length;
    if (count > 0 && count + size > max) break;
    keep.add(root.id);
    count += size;
  }
  return runs.filter((r) => keep.has(rootOf(r)));
}

export class WorkforceStore {
  private teamFile: string;
  private teamBackup: string;
  private deviceFile: string;
  private secretsFile: string;
  private runsFile: string;
  private usageFile: string;
  readonly logDir: string;
  readonly channelDir: string;
  private accountsDir: string;
  private diaryDir: string;
  private tidyFile: string;
  /** Each agent's own memory as a file (spec section 68), and what this device wrote or took in last for each. */
  readonly agentsDir: string;
  private agentsSeenFile: string;
  private agentsSeen: Record<string, string> = {};
  /** On once the team file was read well: a team that could not be read must not empty the files. */
  agentsFilesOn = false;
  private agentsBusy = false;
  /** What the daily tidy took out in the last 30 days, oldest first (spec section 67). On this device only. */
  tidyLog: TidyRecord[] = [];
  private diaries = new Map<string, DiaryEntry[]>();
  private secrets = new Map<string, string>();
  private runsTimer: NodeJS.Timeout | null = null;
  team: Team = emptyTeam();
  device: DeviceSettings = defaultDevice();
  runs: Run[] = [];
  /** Tokens and cost (spec section 81). */
  usage: UsageBook = emptyBook();
  /** What of each run is in the book already. */
  private counted = new Map<string, Counted>();

  /** `firstSetUp`: the desktop app gives a company without defaults its first ones (spec section 69). */
  constructor(private dir: string, private cipher: Cipher, private firstSetUp = false) {
    this.teamFile = path.join(dir, "workforce.json");
    this.teamBackup = path.join(dir, "workforce.bak.json");
    this.deviceFile = path.join(dir, "device.json");
    this.secretsFile = path.join(dir, "secrets.json");
    this.runsFile = path.join(dir, "runs.json");
    this.usageFile = path.join(dir, "usage.json");
    this.logDir = path.join(dir, "execution-log");
    this.channelDir = path.join(dir, "channels");
    this.accountsDir = path.join(dir, "connector-accounts");
    this.diaryDir = path.join(dir, "diary");
    this.tidyFile = path.join(dir, "memory-tidy.json");
    this.agentsDir = path.join(dir, "agents");
    this.agentsSeenFile = path.join(dir, "agents-files.json");
  }

  /** Reads everything. Returns a warning for the admin when the team file had to be recovered. */
  load(): string | null {
    let warning: string | null = null;
    const main = readJson(this.teamFile);
    try {
      if (main.exists) this.team = readTeam(main.value);
    } catch {
      try {
        this.team = readTeam(readJson(this.teamBackup).value);
        warning = "The team file could not be read, so the previous save was opened. The last change may be missing.";
      } catch {
        this.team = emptyTeam();
        warning = `The team file could not be read. It was kept as workforce.unreadable.json in ${this.dir}.`;
      }
      try {
        fs.copyFileSync(this.teamFile, path.join(this.dir, "workforce.unreadable.json"));
      } catch {
        // Keeping a copy is best effort.
      }
    }

    const d = readJson(this.deviceFile).value as Partial<DeviceSettings> | undefined;
    const base = defaultDevice();
    if (d && typeof d === "object") {
      const port = Number(d.incoming?.port);
      this.device = {
        baseUrls: d.baseUrls && typeof d.baseUrls === "object" ? Object.fromEntries(Object.entries(d.baseUrls).filter(([, v]) => typeof v === "string" && v)) : {},
        consent: d.consent === true,
        consentAt: typeof d.consentAt === "string" ? d.consentAt : null,
        runOnThisDevice: d.runOnThisDevice !== false,
        keepInBackground: d.keepInBackground !== false,
        incoming: { enabled: d.incoming?.enabled === true, port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : base.incoming.port },
        a2aServer: d.a2aServer === true,
        firstSeen: d.firstSeen && typeof d.firstSeen === "object" ? (d.firstSeen as Record<string, string>) : {},
        defaultModel: readDefaultModel(d.defaultModel),
        defaultRunner: runnerOf(d.defaultRunner),
        programs: Object.fromEntries(Object.entries(d.programs ?? {}).filter(([, v]) => typeof v === "string" && v)),
        allowedTools: Object.fromEntries(Object.entries(d.allowedTools ?? {}).filter(([, v]) => Array.isArray(v) && v.every((t) => typeof t === "string"))),
        boardCards: Array.isArray(d.boardCards) ? d.boardCards.filter((id) => typeof id === "string") : [],
        channels: readChannels(d.channels),
        agentsLearn: d.agentsLearn !== false,
        subscriptionFullAccess: d.subscriptionFullAccess === true,
        autoUpdate: d.autoUpdate !== false,
      };
      this.moveLinks((d as { givenCards?: unknown }).givenCards, warning === null);
    }
    // A team from an older version may have an agent at the top: a person goes there (spec section 16).
    const repaired = keepPersonOnTop(this.team);
    if (repaired !== this.team) {
      this.team = repaired;
      try {
        // Not over a team file that could not be read: the next change saves it.
        if (warning === null) this.setTeam(repaired);
      } catch {
        // The repair is in memory, and the next change saves it.
      }
    }

    const s = readJson(this.secretsFile).value as { items?: Record<string, string> } | undefined;
    if (s?.items && this.cipher.available()) {
      for (const [name, data] of Object.entries(s.items)) {
        try {
          this.secrets.set(name, this.cipher.decrypt(Buffer.from(data, "base64")));
        } catch {
          // A secret this user account cannot decrypt (a copied profile) is dropped; the admin enters it again.
        }
      }
    }

    this.shareBots();

    const tidied = readJson(this.tidyFile).value;
    this.tidyLog = keepTidyLog(Array.isArray(tidied) ? (tidied as TidyRecord[]).filter((t) => t && typeof t.at === "string" && typeof t.pass === "string" && Array.isArray(t.went)) : [], Date.now());

    const r = readJson(this.runsFile).value;
    if (Array.isArray(r)) {
      this.runs = (r as Run[]).filter((x) => x && typeof x.id === "string" && Array.isArray(x.steps));
      // A run that was still going when the app closed did not finish.
      for (const run of this.runs) {
        if (run.status === "running") Object.assign(run, { status: "failed", error: "The app was closed before this run finished.", endedAt: run.endedAt ?? run.startedAt });
      }
      // Those, and tasks from before there was a log, oldest first.
      const rootOf = rootsOf(this.runs);
      this.log(this.runs.filter((x) => rootOf(x) === x.id).reverse());
    }
    // A team file from before the defaults and the badges gets them when it is opened (spec sections 69 and 70).
    const now = new Date().toISOString();
    const settled = settleTeam(this.firstSetUp ? firstDefaults(this.team, newId, now) : this.team, now);
    if (settled !== this.team) {
      this.team = settled;
      try {
        // Not over a team file that could not be read: the next change saves it.
        if (!warning) this.setTeam(settled);
      } catch {
        // It is in memory, and the next change saves it.
      }
    }
    this.loadUsage();
    return warning;
  }

  /** Early builds of 4.7 kept the to-do of a card in device.json. It belongs on the card. */
  private moveLinks(old: unknown, save: boolean) {
    if (!old || typeof old !== "object") return;
    const links = new Map(Object.entries(old).filter(([, v]) => typeof v === "string" && v));
    if (!this.team.cards.some((c) => !c.itemId && links.has(c.id))) return;
    this.team = { ...this.team, cards: this.team.cards.map((c) => (!c.itemId && links.has(c.id) ? { ...c, itemId: links.get(c.id) } : c)) };
    try {
      // Not over a team file that could not be read: the next change saves it.
      if (save) this.setTeam(this.team);
    } catch {
      // The links are in memory, and the next change saves them.
    }
  }

  /** Saves a team. It is checked again here, so nothing invalid reaches the disk. */
  setTeam(team: Team) {
    // Each time the team file changes: the first set-up of the defaults once, the defaults for every agent, a badge for every agent (spec sections 69 and 70).
    const now = new Date().toISOString();
    const read = readTeam(JSON.parse(JSON.stringify(team)));
    const clean = keepPersonOnTop(settleTeam(this.firstSetUp ? firstDefaults(read, newId, now) : read, now));
    writeAtomic(this.teamFile, serializeTeam(clean), this.teamBackup);
    const before = this.team.connectors;
    // What a person has just finished goes in the log files too.
    const open = new Set(this.team.cards.filter((c) => c.status !== "done").map((c) => personalTask(c).id));
    this.team = clean;
    const finished = personalTasks(clean).filter((t) => t.status === "succeeded" && open.has(t.id));
    if (finished.length) this.log(finished, finished);
    // A bot goes with its agent. A shared bot stays, without the agents that are gone.
    const { channels } = this.device;
    const agents = new Set(clean.members.filter((m) => m.kind === "agent").map((m) => m.id));
    const linked = Object.entries(channels).filter(([key]) => readChannelKey(key)!.memberId === SHARED || agents.has(readChannelKey(key)!.memberId))
      .map(([key, link]): [string, typeof link] => [key, link.agents?.some((id) => !agents.has(id)) ? { ...link, agents: link.agents.filter((id) => agents.has(id)) } : link]);
    if (linked.length < Object.keys(channels).length || linked.some(([key, link]) => link !== channels[key])) this.setDevice({ channels: Object.fromEntries(linked) });
    this.pruneSecrets();
    // A command, and what may run without asking, belong to one connector at one address.
    const kept = new Set(clean.connectors.filter((c) => before.some((b) => b.id === c.id && b.url === c.url)).map((c) => c.id));
    const { programs, allowedTools } = this.device;
    if ([...Object.keys(programs), ...Object.keys(allowedTools)].some((id) => !kept.has(id))) {
      const only = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([id]) => kept.has(id)));
      this.setDevice({ programs: only(programs), allowedTools: only(allowedTools) });
    }
    const { boardCards } = this.device;
    const cards = new Set(clean.cards.map((c) => c.id));
    if (boardCards.some((id) => !cards.has(id))) this.setDevice({ boardCards: boardCards.filter((id) => cards.has(id)) });
    this.pruneDiaries();
    this.syncAgentsFiles();
  }

  // ---- AGENTS.md: each agent's own memory as its own file (spec section 68) ----
  private agentId = (memberId: string) => memberId.replace(/[^0-9A-Za-z-]/g, "");
  /** Where an agent's file is. */
  agentsFile = (memberId: string) => path.join(this.agentsDir, this.agentId(memberId), AGENTS_FILE);

  /**
   * Makes each agent's file and its memory the same: a file changed by hand is taken in, any other difference is
   * written from the memory, and the folder of an agent that is gone is removed. True when a memory changed.
   */
  syncAgentsFiles(now = iso()): boolean {
    if (!this.agentsFilesOn || this.agentsBusy) return false;
    this.agentsBusy = true;
    try {
      if (!Object.keys(this.agentsSeen).length) {
        const seen = readJson(this.agentsSeenFile);
        if (seen.exists && seen.value && typeof seen.value === "object" && !Array.isArray(seen.value)) this.agentsSeen = Object.fromEntries(Object.entries(seen.value as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"));
      }
      const read = (file: string) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
      const agents = this.team.members.filter((m) => m.kind === "agent" && this.agentId(m.id));
      // First what was changed by hand, as one change of the team.
      let team = this.team, took = false;
      for (const m of agents) {
        const file = read(this.agentsFile(m.id));
        if (file === null || agentsDecide(file, agentsFileText(m), this.agentsSeen[m.id] ?? null) !== "take") continue;
        const memory = takeIn(file, m.memory ?? [], now, this.agentsSeen[m.id]);
        if (!memory) continue;
        team = { ...team, members: team.members.map((x) => (x.id === m.id ? tidyMember({ ...x, memory, updatedAt: now }) : x)) };
        took = true;
      }
      if (took) this.setTeam(team);
      // Then every file that differs is written from the memory.
      const seen: Record<string, string> = {};
      for (const m of this.team.members.filter((x) => x.kind === "agent" && this.agentId(x.id))) {
        const text = agentsFileText(m), file = this.agentsFile(m.id);
        try {
          if (read(file) !== text) writeAtomic(file, text);
          seen[m.id] = text;
        } catch {
          // A file that cannot be written now is tried again at the next change.
          if (this.agentsSeen[m.id] !== undefined) seen[m.id] = this.agentsSeen[m.id];
        }
      }
      // The folder of an agent that is no longer in the team file goes: its file, and the folder when nothing else is in it.
      const kept = new Set(Object.keys(seen).map(this.agentId));
      let folders: string[] = [];
      try { folders = fs.readdirSync(this.agentsDir); } catch { /* none yet */ }
      for (const name of folders.filter((f) => !kept.has(f))) {
        try {
          fs.rmSync(path.join(this.agentsDir, name, AGENTS_FILE), { force: true });
          fs.rmdirSync(path.join(this.agentsDir, name));
        } catch {
          // Something else is in it, or it is no folder: it stays.
        }
      }
      if (JSON.stringify(seen) !== JSON.stringify(this.agentsSeen)) {
        this.agentsSeen = seen;
        try { writeAtomic(this.agentsSeenFile, JSON.stringify(seen)); } catch { /* kept in memory */ }
      }
      return took;
    } finally {
      this.agentsBusy = false;
    }
  }

  /** Keeps one tidy of one memory, and drops what is older than 30 days. */
  addTidy(record: TidyRecord) {
    this.tidyLog = keepTidyLog([...this.tidyLog, record], Date.now());
    writeAtomic(this.tidyFile, JSON.stringify(this.tidyLog));
  }

  // ---- the diary: what each agent did, on this device ----
  private diaryFile = (memberId: string) => path.join(this.diaryDir, `${memberId.replace(/[^0-9A-Za-z-]/g, "")}.json`);

  /** Oldest first. */
  diary(memberId: string): DiaryEntry[] {
    let entries = this.diaries.get(memberId);
    if (!entries) {
      const saved = readJson(this.diaryFile(memberId)).value;
      entries = Array.isArray(saved) ? (saved as DiaryEntry[]).filter((e) => e && typeof e.at === "string" && typeof e.asked === "string" && typeof e.answer === "string").slice(-DIARY_MAX) : [];
      this.diaries.set(memberId, entries);
    }
    return entries;
  }

  addDiary(memberId: string, entry: DiaryEntry) {
    const entries = [...this.diary(memberId), entry].slice(-DIARY_MAX);
    this.diaries.set(memberId, entries);
    fs.mkdirSync(this.diaryDir, { recursive: true, mode: 0o700 });
    writeAtomic(this.diaryFile(memberId), JSON.stringify(entries));
  }

  /** A diary goes with its agent. */
  private pruneDiaries() {
    const alive = new Set(this.team.members.map((m) => `${m.id.replace(/[^0-9A-Za-z-]/g, "")}.json`));
    try {
      for (const file of fs.readdirSync(this.diaryDir)) if (!alive.has(file)) fs.rmSync(path.join(this.diaryDir, file), { force: true });
    } catch {
      // No diary yet.
    }
    for (const id of [...this.diaries.keys()]) if (!this.team.members.some((m) => m.id === id)) this.diaries.delete(id);
  }

  /** Parses and checks a file to import. Throws TeamFileError with the reason; changes nothing. */
  checkImport(json: string): Team {
    return keepPersonOnTop(parseTeam(json));
  }

  exportText(): string {
    return serializeTeam(this.team);
  }

  setDevice(patch: Partial<DeviceSettings>) {
    this.device = { ...this.device, ...patch };
    writeAtomic(this.deviceFile, JSON.stringify(this.device, null, 1));
  }

  // ---- secrets ----
  hasSecret = (name: string) => this.secrets.has(name);
  getSecret = (name: string) => this.secrets.get(name) ?? null;
  secretNames = () => [...this.secrets.keys()].sort();

  /** Stores a secret encrypted, or removes it when the value is empty. */
  setSecret(name: string, value: string) {
    if (!value) this.secrets.delete(name);
    else {
      if (!this.cipher.available()) throw new Error(`${process.platform === "darwin" ? "The Mac Keychain" : "Windows"} could not provide secure storage, so the secret was not saved.`);
      this.secrets.set(name, value);
    }
    this.saveSecrets();
  }

  private saveSecrets() {
    const items: Record<string, string> = {};
    for (const [name, value] of this.secrets) items[name] = this.cipher.encrypt(value).toString("base64");
    writeAtomic(this.secretsFile, JSON.stringify({ v: 1, items }, null, 1));
  }

  /**
   * Before version 4.13 every agent had a bot of its own in Discord and in Slack. Now the agents share one (spec
   * section 28): the first of those bots becomes the shared one, with its owner and every agent that had a bot there.
   * The other bots are no longer listened to, and their tokens are forgotten.
   */
  private shareBots() {
    const channels = { ...this.device.channels };
    let changed = false;
    for (const kind of SHARED_KINDS) {
      const old = Object.keys(channels).filter((key) => readChannelKey(key)!.kind === kind && readChannelKey(key)!.memberId !== SHARED);
      if (!old.length) continue;
      const shared = channelKey(kind, SHARED), first = old.find((key) => channels[key].user) ?? old[0];
      if (!channels[shared]) {
        const tokens = this.getSecret(secretName.channel(first));
        channels[shared] = { ...channels[first], sendsScheduled: old.some((key) => channels[key].sendsScheduled), agents: old.map((key) => readChannelKey(key)!.memberId), last: readChannelKey(first)!.memberId };
        try {
          if (tokens) this.setSecret(secretName.channel(shared), tokens);
        } catch {
          // Without the token the page says "Connect the bot again".
        }
        const turns = path.join(this.channelDir, `${first.replace(":", "-")}.json`);
        try {
          if (fs.existsSync(turns)) fs.renameSync(turns, path.join(this.channelDir, `${shared.replace(":", "-")}-${readChannelKey(first)!.memberId}.json`));
        } catch {
          // The chat starts anew.
        }
      }
      for (const key of old) delete channels[key];
      changed = true;
    }
    if (!changed) return;
    try {
      this.setDevice({ channels });
      this.pruneSecrets();
    } catch {
      this.device = { ...this.device, channels };
    }
  }

  /**
   * The folder a program keeps its own sign-in in (spec section 54): one for the company's account of a connector,
   * and one for each agent's own. The ids are the app's own; anything else in them is dropped before it is a path.
   */
  accountDir(connectorId: string, memberId?: string): string {
    const dir = this.accountPath(connectorId, memberId);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  private accountPath(connectorId: string, memberId?: string) {
    const part = (id: string) => id.replace(/[^0-9A-Za-z-]/g, "") || "_";
    return path.join(this.accountsDir, part(connectorId), memberId ? part(memberId) : "company");
  }

  /** Forgets what a program kept for one account. */
  dropAccountDir(connectorId: string, memberId?: string) {
    try {
      fs.rmSync(this.accountPath(connectorId, memberId), { recursive: true, force: true });
    } catch {
      // Nothing was kept, or the program still holds a file: the next save tries again.
    }
  }

  /** A program's folder goes with its connector, or when that gets another address, and an agent's with its account there. */
  private pruneAccountDirs() {
    const kept = new Map(this.team.connectors.filter((c) => galleryItem(c.url)?.signIn).map((c) => [c.id, new Set(["company", ...this.team.members.filter((m) => m.accounts?.[c.id]).map((m) => m.id)])]));
    try {
      for (const connector of fs.readdirSync(this.accountsDir)) {
        const accounts = kept.get(connector);
        if (!accounts) fs.rmSync(path.join(this.accountsDir, connector), { recursive: true, force: true });
        else for (const account of fs.readdirSync(path.join(this.accountsDir, connector))) if (!accounts.has(account)) fs.rmSync(path.join(this.accountsDir, connector, account), { recursive: true, force: true });
      }
    } catch {
      // No such folder yet.
    }
  }

  /** Forgets tokens and secrets whose connector, webhook or account is gone, and a sign-in whose connector has a new address. */
  private pruneSecrets() {
    this.pruneAccountDirs();
    // A sign-in is good for one address: a browser sign-in (a grant) or a program's own (a mark).
    const signedIn = (name: string, url: string) => (readGrant(this.getSecret(name)) ?? readMark(this.getSecret(name)))?.url === url;
    // An agent's own account for a connector (spec section 54): its key, sign-in and settings stay while the entry does.
    const own = this.team.members.flatMap((m) => Object.keys(m.accounts ?? {}).flatMap((id) => {
      const c = this.team.connectors.find((x) => x.id === id);
      return c ? [ownSecret.key(id, m.id), ...(signedIn(ownSecret.signIn(id, m.id), c.url) ? [ownSecret.signIn(id, m.id)] : []), ...(isProgram(c.url) ? [ownSecret.env(id, m.id)] : [])] : [];
    }));
    const alive = new Set<string>([
      ...own,
      ...this.team.connectors.map((c) => secretName.connector(c.id)),
      ...this.team.connectors.filter((c) => signedIn(secretName.signIn(c.id), c.url)).map((c) => secretName.signIn(c.id)),
      ...this.team.connectors.filter((c) => isProgram(c.url)).map((c) => secretName.env(c.id)),
      ...Object.keys(this.device.channels).map(secretName.channel),
      ...this.team.members.flatMap((m) => m.webhooks.map((w) => secretName.webhook(w.id))),
      secretName.a2a("server"), ...this.team.members.map((m) => secretName.a2a(m.id)),
    ]);
    let changed = false;
    for (const name of [...this.secrets.keys()]) {
      if (!/^(provider|client):/.test(name) && !alive.has(name)) {
        this.secrets.delete(name);
        changed = true;
      }
    }
    if (changed) this.saveSecrets();
  }

  // ---- runs ----
  /** The first time, the book is made from the runs that are still there. */
  private loadUsage() {
    const saved = readJson(this.usageFile);
    const book = saved.exists ? (saved.value as Partial<UsageBook> | null) : null;
    this.usage = { days: book?.days ?? {}, prices: book?.prices ?? {} };
    this.counted.clear();
    for (const run of this.runs) {
      if (book) this.counted.set(run.id, { tokensIn: run.tokensIn ?? 0, tokensOut: run.tokensOut ?? 0 });
      else this.countUsage(run);
    }
    if (!book) this.saveUsage();
  }

  private countUsage(run: Run) {
    const added = addUsage(this.usage, run, this.counted.get(run.id), this.team.members.find((m) => m.id === run.memberId));
    this.counted.set(run.id, { tokensIn: run.tokensIn ?? 0, tokensOut: run.tokensOut ?? 0 });
    if (added) this.saveUsage();
  }

  private saveUsage() {
    try {
      writeAtomic(this.usageFile, JSON.stringify(this.usage));
    } catch {
      // A count is a convenience; a full disk must not stop the app.
    }
  }

  /** The owner's price for a model; null goes back to the app's own. */
  setPrice(model: string, price: Price | null) {
    if (price) this.usage.prices[model] = price;
    else delete this.usage.prices[model];
    this.saveUsage();
  }

  addRun(run: Run) {
    this.countUsage(run);
    this.keepOnly(trimRuns([run, ...this.runs]));
    this.saveRunsSoon();
  }

  updateRun(run: Run) {
    const i = this.runs.findIndex((r) => r.id === run.id);
    if (i >= 0) this.runs[i] = run;
    this.countUsage(run);
    this.saveRunsSoon();
  }

  clearRuns() {
    // A task that still runs keeps everything under it.
    const rootOf = rootsOf(this.runs);
    const live = new Set(this.runs.filter((r) => r.status === "running").map(rootOf));
    this.keepOnly(this.runs.filter((r) => live.has(rootOf(r))));
    this.saveRunsSoon();
  }

  /** Nothing leaves the history before it is in the log. */
  private keepOnly(next: Run[]) {
    const kept = new Set(next.map((r) => r.id)), rootOf = rootsOf(this.runs);
    this.log(this.runs.filter((r) => !kept.has(r.id) && rootOf(r) === r.id).reverse());
    this.runs = next;
  }

  /** Adds finished tasks to the file of the day they ended, each once: the lines of Execution, oldest first, without keys. */
  log(tasks: Run[], runs = this.runs) {
    // The daily tidy of a memory is not a task: it is in no log (spec section 67).
    const waiting = tasks.filter((r) => r.status !== "running" && !r.logged && !isTidy(r));
    if (!waiting.length) return;
    const secrets = this.secretValues();
    const name = (id: string) => memberName(this.team, id) || "A removed member";
    try {
      fs.mkdirSync(this.logDir, { recursive: true, mode: 0o700 });
      for (const task of waiting) {
        const lines = executionLog(runs, { task: task.id, to: (r) => assignedTo(this.team, r) });
        if (!lines.length) continue;
        const text = lines.reverse().map((l) => withoutKeys(logText([l], name), secrets)).join("\n");
        fs.appendFileSync(path.join(this.logDir, `${new Date(lines.at(-1)!.at).toLocaleDateString("en-CA")}.txt`), `${text}\n\n`, { mode: 0o600 });
        task.logged = true;
      }
    } catch {
      // A full disk must not stop the app. What is not marked is tried again at the next start.
    }
    // At once, so a crash cannot make the next start write them a second time.
    this.saveRunsSoon();
    this.flush();
  }

  /** Every key, token and password the app holds, longest first. */
  private secretValues(): string[] {
    const all: string[] = [];
    for (const [name, value] of this.secrets) {
      if (name.startsWith("env:")) all.push(...Object.values(parseEnv(value)).filter((v) => v.length >= 8));
      else if (value.startsWith("{")) {
        try {
          all.push(...Object.entries(JSON.parse(value)).flatMap(([key, v]) => (/token$|secret/i.test(key) && typeof v === "string" ? [v] : [])));
        } catch {
          all.push(value);
        }
      } else all.push(value);
    }
    return all.filter((v) => v.length >= 4).sort((a, b) => b.length - a.length);
  }

  private saveRunsSoon() {
    this.runsTimer ??= setTimeout(() => this.flush(), 800);
  }

  /** Writes pending run history now (also called when the app quits). */
  flush() {
    if (!this.runsTimer) return;
    clearTimeout(this.runsTimer);
    this.runsTimer = null;
    try {
      writeAtomic(this.runsFile, JSON.stringify(this.runs));
    } catch {
      // History is a convenience; a full disk must not stop the app.
    }
  }
}

export { TeamFileError };
