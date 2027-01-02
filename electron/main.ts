// LahLah OPC for Windows and Mac (Electron main process). One code base; the Mac build is the training
// edition learners download (scripts/build-mac.sh).
//
// The window's code is served from app://lahlah/ (the built dist/ folder), runs sandboxed with no Node
// access and no network access of its own, and reaches this process only through the calls in
// preload.ts. Everything that touches a secret or the network happens here: model calls, MCP
// connectors, webhooks, schedules and the Kanban dispatcher (electron/workforceHost.ts).
// The app stays in the tray when its window is closed so that work keeps running.
import { NO_SAMPLE_FOLDER, SAMPLE_FOLDER_HOME, sampleFolderOf } from "../shared/workforce/sampleFolder";
import { writeSampleFolder } from "./sampleFolder";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BrowserWindow, Menu, Notification, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, net, powerMonitor, protocol, safeStorage, session, shell, utilityProcess, type IpcMainInvokeEvent, systemPreferences } from "electron";
import { dueReminders, emptyData, readData } from "../shared/planner";
import type { PlannerData } from "../shared/types";
import { readSkillFile } from "../shared/workforce/library";
import { allowedUrl } from "../shared/workforce/team";
import { MAIN_COMPANY, companyLabel, profileFileName, profileFileText, readProfileFile, sampleEntry } from "../shared/workforce/companies";
import { sampleInfo } from "../shared/workforce/templates";
import { FileProblem, PICTURE_SIDE } from "../shared/workforce/files";
import { ChatFiles } from "./chatFiles";
import { Renderer } from "./render";
import { speak } from "./speech";
import { Companies } from "./companies";
import type { Fit } from "./readable";
import type { Result } from "../shared/bridge";
import electronUpdater from "electron-updater";
import { PlannerStore } from "./store";
import { AppUpdater, fakeUpdater, type UpdaterLike } from "./updater";
import { VoiceLink, fakeVoice, macVoice } from "./voice";
import { SubscriptionRunner, thisComputer } from "./subscriptionRunner";
import { WorkforceHost } from "./workforceHost";
import { WorkforceStore } from "./workforceStore";

const NAME = "LahLah OPC";
const isMac = process.platform === "darwin";
const ORIGIN = "app://lahlah/";
const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Starts the process that holds the WhatsApp link: app-dist/whatsapp.mjs, with its library inside, in a utility
 * process. The folder of the sign-in goes in its environment. Tests only: a stand-in that never reaches WhatsApp.
 */
function whatsAppLine(folder: string) {
  const script = (!app.isPackaged && process.env.LAHLAH_OPC_WHATSAPP_BRIDGE) || path.join(here, "whatsapp.mjs");
  const child = utilityProcess.fork(script, [], { env: { ...process.env, LAHLAH_OPC_WHATSAPP_DIR: folder }, stdio: ["ignore", "ignore", "pipe"], serviceName: "LahLah OPC WhatsApp" });
  let words = "", up = false, gone = false;
  const early: object[] = [];
  child.stderr?.on("data", (chunk: Buffer) => { words = (words + chunk.toString()).slice(-300); });
  child.once("spawn", () => {
    up = true;
    for (const message of early.splice(0)) child.postMessage(message);
  });
  child.once("exit", () => { gone = true; });
  return {
    post: (message: object) => {
      if (gone) return;
      if (up) child.postMessage(message);
      else early.push(message);
    },
    on: (listener: (message: unknown) => void) => void child.on("message", listener),
    onExit: (listener: (lastWords: string) => void) => void child.once("exit", () => listener(words.trim().split("\n").at(-1) ?? "")),
    kill: () => {
      if (!gone) child.kill();
    },
  };
}
const distDir = path.resolve(here, "..", "dist");

app.setName(NAME);
// Tests only: keep the data out of the real settings folder.
if (process.env.LAHLAH_OPC_USER_DATA) app.setPath("userData", process.env.LAHLAH_OPC_USER_DATA);
/** Tests only: a window nobody sees, so a test never opens over the work of whoever uses this computer. */
const QUIET = !app.isPackaged && process.env.LAHLAH_OPC_QUIET === "1";
if (QUIET && process.platform === "darwin") app.setActivationPolicy("accessory");
if (process.platform === "win32") app.setAppUserModelId("com.tertiaryinfotech.lahlahopc");

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win: BrowserWindow | null = null;
/** On disk, so the window remembers what is folded and the view last picked. It holds nothing else. */
const WINDOW_SESSION = "persist:lahlah-window";
let tray: Tray | null = null;
let quitting = false;
let toldAboutTray = false;
let data: PlannerData = emptyData();
let checkedAt = Date.now();
let workforce: WorkforceHost | null = null;
let workforceStore: WorkforceStore | null = null;
const live = new Set<Notification>(); // a notification that is garbage collected loses its click

/** The window background of the app's two themes (src/styles.css, --bg). */
const BAR = { light: { color: "#f1f1f3" }, dark: { color: "#141417" } };
/** The top bar is black in both themes (src/styles.css, .titlebar); Windows draws its three buttons on it in these colours. */
const TOP = { color: "#1c1c1e", symbolColor: "#c9c9d1" };
/** The window follows the app's own theme, not the system's: System, Light or Dark in Settings. */
function applyTheme() {
  const theme = data.settings.theme;
  const source = theme === "light" || theme === "dark" ? theme : "system";
  if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source;
  const bar = BAR[nativeTheme.shouldUseDarkColors ? "dark" : "light"];
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(bar.color);
  // Windows draws its three buttons over the app's own bar, in the bar's colours. The Mac keeps its traffic lights.
  if (!isMac) win.setTitleBarOverlay?.({ ...TOP, height: 32 });
}

/** Links leave the app only as https, opened in the default browser. */
const isHttps = (u: unknown): u is string => {
  try {
    return typeof u === "string" && new URL(u).protocol === "https:";
  } catch {
    return false;
  }
};

function createWindow() {
  const windowSession = session.fromPartition(WINDOW_SESSION);
  win = new BrowserWindow({
    width: 1240,
    height: 820 + (isMac ? 28 : 32), // the pages keep their height under the app's own top bar
    minWidth: 760,
    minHeight: 520,
    title: NAME,
    backgroundColor: BAR[nativeTheme.shouldUseDarkColors ? "dark" : "light"].color,
    // The app draws its own top bar, black, with the system's buttons on it.
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    ...(isMac ? {} : { titleBarOverlay: { ...TOP, height: 32 } }),
    icon: isMac ? undefined : path.join(here, "icon.png"),
    show: false,
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      // The platform override is for tests only: it shows the other system's wording.
      additionalArguments: [`--lahlah-version=${app.getVersion()}`, `--lahlah-platform=${process.env.LAHLAH_OPC_PLATFORM ?? process.platform}`],
      session: windowSession,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  });
  win.once("ready-to-show", () => {
    if (!QUIET) return win?.show();
    // Tests only: the window is there for the test, but nobody sees it and it never takes the keyboard.
    win?.setOpacity(0);
    win?.setIgnoreMouseEvents(true);
    win?.showInactive();
  });
  applyTheme();
  win.on("close", (e) => {
    // Closing the window keeps the app in the tray, so schedules, the board and webhooks keep working.
    if (quitting || !workforceStore?.device.keepInBackground || !tray) return;
    e.preventDefault();
    win?.hide();
    if (!toldAboutTray && Notification.isSupported()) {
      toldAboutTray = true;
      new Notification({ title: `${NAME} is still running`, body: `Agents keep working in the background. Use the ${isMac ? "menu bar" : "tray"} icon to open or quit.` }).show();
    }
  });
  win.on("closed", () => (win = null));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttps(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
  void win.loadURL(`${ORIGIN}index.html`);
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function quit() {
  quitting = true;
  app.quit();
}

/** The tray icon exists while "Keep running in the background" is on. */
function syncTray() {
  const wanted = workforceStore?.device.keepInBackground === true;
  if (wanted && !tray) {
    const image = nativeImage.createFromPath(path.join(here, isMac ? "trayTemplate.png" : process.platform === "win32" ? "icon.ico" : "icon.png"));
    tray = new Tray(isMac || process.platform === "win32" ? image : image.resize({ width: 18, height: 18 }));
    tray.setToolTip(NAME);
    tray.setContextMenu(Menu.buildFromTemplate([{ label: `Open ${NAME}`, click: showWindow }, { type: "separator" }, { label: "Quit", click: quit }]));
    // On a Mac a click opens the menu, as with every other menu bar icon.
    if (!isMac) tray.on("click", showWindow);
  } else if (!wanted && tray) {
    tray.destroy();
    tray = null;
  }
}

function checkReminders() {
  const now = Date.now();
  // After sleep, still show what came due in the last hour, but not a pile of older ones.
  const due = dueReminders(data, Math.max(checkedAt, now - 3_600_000), now);
  checkedAt = now;
  if (!Notification.isSupported()) return;
  for (const item of due) {
    const time = new Date(item.date!).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const n = new Notification({ title: item.title, body: item.kind === "appointment" ? `Starts at ${time}` : `Due ${time}` });
    live.add(n);
    n.on("click", showWindow);
    n.on("close", () => live.delete(n));
    n.show();
  }
}

/** A picture for a model: at most 1568 pixels on its longer side, and small enough to send. Null when it cannot be opened. */
const fitPicture: Fit = (bytes, mime) => {
  let image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return null;
  let { width, height } = image.getSize();
  const small = Math.max(width, height) <= PICTURE_SIDE;
  if (small && bytes.length <= 2_000_000) return { picture: { mime, data: bytes.toString("base64") }, width, height };
  if (!small) image = image.resize(width >= height ? { width: PICTURE_SIDE, quality: "best" } : { height: PICTURE_SIDE, quality: "best" });
  ({ width, height } = image.getSize());
  const png = mime === "image/png" ? image.toPNG() : null;
  return { picture: png && png.length <= 2_000_000 ? { mime: "image/png", data: png.toString("base64") } : { mime: "image/jpeg", data: image.toJPEG(85).toString("base64") }, width, height };
};

/** An IPC call is answered only for the app's own page in the app's own window. */
function handle(channel: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
    if (e.sender !== win?.webContents || !e.senderFrame?.url.startsWith(ORIGIN)) throw new Error("Not allowed.");
    return fn(...args);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.on("before-quit", () => {
    quitting = true;
    void workforce?.stop();
    session.fromPartition(WINDOW_SESSION).flushStorageData();
  });
  // No page this app shows may open another window, attach a webview, or load anything but the app itself.
  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-attach-webview", (e) => e.preventDefault());
  });

  void app.whenReady().then(async () => {
    // Several companies (spec section 42): every store reads and writes the open company's folder.
    const companies = new Companies(app.getPath("userData"));
    const userData = companies.activeDir();
    const store = new PlannerStore(userData);
    let first: { data: PlannerData; warning: string | null } | null = store.load();
    // The theme is the app's, not the company's (spec section 55).
    const withTheme = (d: PlannerData): PlannerData => ({ ...d, settings: { ...d.settings, theme: companies.theme() } });
    first = { ...first, data: withTheme(first.data) };
    data = first.data;
    applyTheme();
    nativeTheme.on("updated", applyTheme);
    const savePlanner = (next: PlannerData) => {
      const clean = readData(JSON.stringify(next));
      store.save(clean);
      data = clean;
    };

    // The window's own session: it serves the app's files and refuses every other request and permission.
    const windowSession = session.fromPartition(WINDOW_SESSION);
    windowSession.protocol.handle("app", (request) => {
      const file = path.normalize(path.join(distDir, decodeURIComponent(new URL(request.url).pathname)));
      if (!file.startsWith(distDir + path.sep) || !fs.existsSync(file)) return new Response("Not found", { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    windowSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith(ORIGIN) && !details.url.startsWith("devtools://") }));
    windowSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === "clipboard-sanitized-write"));
    windowSession.setPermissionCheckHandler((_wc, permission) => permission === "clipboard-sanitized-write");

    // Agents' requests go out through Chromium's network stack (it follows the PC's proxy and
    // certificate settings) in a separate in-memory session that keeps no cookies or cache.
    const agentSession = session.fromPartition("lahlah-agents");
    const agentFetch = ((input: RequestInfo | URL, init?: RequestInit) => agentSession.fetch(String(input instanceof Request ? input.url : input), { ...init, credentials: "omit" })) as typeof fetch;

    workforceStore = new WorkforceStore(userData, {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (bytes) => safeStorage.decryptString(bytes),
      // Tests only: a company without its first defaults, so no test reaches Gmail, Google Calendar or Firecrawl.
    }, app.isPackaged || process.env.LAHLAH_OPC_NO_FIRST_DEFAULTS !== "1");
    const warning = workforceStore.load();
    // A page an agent wrote is drawn, and a video put together, in windows nobody sees (spec section 58).
    const render = new Renderer({ encoder: () => fs.readFileSync(path.join(here, "encoder.js"), "utf8"), noH264: !app.isPackaged && process.env.LAHLAH_OPC_NO_H264 === "1" });
    // Tests never open a file on the screen of the person who works on this computer: a quiet run only notes what it would have opened.
    const noted = (what: string) => void ((globalThis as { opened?: string[] }).opened ??= []).push(what);
    const openFile = async (file: string): Promise<void> => {
      if (QUIET) return noted(file);
      if (await shell.openPath(file)) shell.showItemInFolder(file);
    };
    // Tests only: the sample folder beside the test's data, never among the documents of whoever uses this computer.
    const sampleHome = !app.isPackaged && process.env.LAHLAH_OPC_SAMPLE_FOLDERS ? process.env.LAHLAH_OPC_SAMPLE_FOLDERS : path.join(app.getPath("documents"), SAMPLE_FOLDER_HOME);
    const chatFiles: ChatFiles = new ChatFiles({ dir: userData, data: app.getPath("userData"), fit: fitPicture, changed: () => workforce?.sendAttached(), render, speak, open: openFile });
    workforce = new WorkforceHost({
      store: workforceStore,
      chatFiles,
      sampleFolder: (sample) => { const plan = sampleFolderOf(sample); return plan ? writeSampleFolder(sampleHome, plan) : null; },
      planner: {
        get: () => data,
        set: (next) => {
          savePlanner(next);
          win?.webContents.send("planner:changed", data);
        },
      },
      fetch: agentFetch,
      // Tests only: the app that people install talks to the real ones.
      chatApi: app.isPackaged ? undefined : (JSON.parse(process.env.LAHLAH_OPC_CHAT_API ?? "{}") as object),
      // A quiet run never opens a browser on the screen of the person who works on this computer.
      openLink: async (url: string) => { if (QUIET) return noted(url); if (isHttps(url)) await shell.openExternal(url); },
      skillsApi: app.isPackaged ? undefined : process.env.LAHLAH_OPC_SKILLS_API || undefined,
      signalCli: app.isPackaged || !process.env.LAHLAH_OPC_SIGNAL_CLI ? undefined : (JSON.parse(process.env.LAHLAH_OPC_SIGNAL_CLI) as string[]),
      whatsApp: whatsAppLine,
      subscriptions: new SubscriptionRunner({
        computer: () => thisComputer(app.getPath("home")),
        tmp: () => path.join(app.getPath("temp"), "lahlah-opc-runs"),
        appVersion: app.getVersion(),
        // Tests only: stand-ins for the two programs, so a test never starts the real ones.
        programs: app.isPackaged || !process.env.LAHLAH_OPC_CLI ? undefined : (JSON.parse(process.env.LAHLAH_OPC_CLI) as Record<string, string | null>),
        // Development only: what the program wrote goes to this file.
        trace: app.isPackaged || !process.env.LAHLAH_OPC_CLI_TRACE ? undefined : (kind, out, err) => fs.appendFileSync(process.env.LAHLAH_OPC_CLI_TRACE!, `==== ${kind}\n${out}\n---- stderr\n${err}\n`),
      }),
      openBrowser: async (url) => {
        if (!allowedUrl(url)) throw new Error("Not a web address.");
        await shell.openExternal(url);
      },
      notify: (title, body) => {
        if (win?.isFocused() || !Notification.isSupported()) return;
        const n = new Notification({ title, body });
        live.add(n);
        n.on("click", showWindow);
        n.on("close", () => live.delete(n));
        n.show();
      },
      appVersion: app.getVersion(),
      deviceName: os.hostname(),
      send: (patch) => {
        if (win && !win.isDestroyed()) win.webContents.send("wf:changed", patch);
        if (patch.device) syncTray();
      },
      warning,
    });
    const wf = workforce;
    // The app's own updates (spec section 45). Only an installed copy has a release to compare with.
    // Tests only: LAHLAH_OPC_UPDATE_FAKE names a version that a stand-in "finds", so no test asks the real release.
    const updater: UpdaterLike | null = app.isPackaged
      ? electronUpdater.autoUpdater
      : process.env.LAHLAH_OPC_UPDATE_FAKE !== undefined ? fakeUpdater(process.env.LAHLAH_OPC_UPDATE_FAKE) : null;
    const updates = new AppUpdater({
      updater,
      current: app.getVersion(),
      auto: () => workforceStore?.device.autoUpdate !== false,
      changed: (state) => { if (win && !win.isDestroyed()) win.webContents.send("update:changed", state); },
      beforeInstall: () => { quitting = true; },
    });
    /** The list of companies follows the open one's team file: its name and the sample it holds. */
    const syncCompany = () => companies.sync(workforceStore!.team.company.name, workforceStore!.team.sample);
    // A company chosen under Sample companies in the menu is filled when it first opens, and a company added in the
    // Companies window starts with the name it was given there (spec section 42).
    {
      const entry = () => companies.list.companies.find((c) => c.id === companies.list.active);
      const sample = entry()?.sample;
      if (sample && !workforceStore.team.members.length && !workforceStore.team.sample) {
        const filled = wf.edit({ type: "team.sample", sample });
        if (!filled.ok) console.error("The sample company could not be loaded:", filled.error);
        first = { ...first!, data };
      }
      syncCompany();
      const listed = entry()?.name ?? "";
      if (listed && !workforceStore.team.company.name.trim()) wf.edit({ type: "settings", patch: { company: { ...workforceStore.team.company, name: listed } } });
    }
    // No Lists (spec section 36): the lists of an older planner become projects, once. The team is saved first.
    const withoutLists = (next: PlannerData): PlannerData => {
      const moved = wf.adoptLists(next);
      return moved;
    };
    {
      const moved = withoutLists(data);
      if (moved !== data) {
        try {
          savePlanner(moved);
          if (first) first = { ...first, data };
        } catch {
          // The lists stay in the file and are turned into projects when the app opens next.
        }
      }
    }

    handle("load", () => {
      const w = first?.warning ?? null;
      first = null;
      return { data, warning: w };
    });
    handle("save", (next: PlannerData) => { companies.setTheme(next?.settings?.theme); savePlanner(withoutLists(readData(JSON.stringify(next)))); applyTheme(); });
    handle("export", async () => {
      const day = new Date().toLocaleDateString("en-CA");
      const r = await dialog.showSaveDialog(win!, { defaultPath: `LahLah OPC planner ${day}.json`, filters: [{ name: "Planner backup", extensions: ["json"] }] });
      if (r.canceled || !r.filePath) return null;
      fs.writeFileSync(r.filePath, JSON.stringify(data, null, 1));
      return r.filePath;
    });
    handle("import", async () => {
      const r = await dialog.showOpenDialog(win!, { properties: ["openFile"], filters: [{ name: "Planner backup", extensions: ["json"] }] });
      // A backup of an older app may still have lists: they become projects before the window gets it.
      return r.canceled || !r.filePaths[0] ? null : withTheme(withoutLists(readData(fs.readFileSync(r.filePaths[0], "utf8"))));
    });
    handle("open-link", (url: unknown) => (isHttps(url) ? shell.openExternal(url) : undefined));

    handle("wf:state", () => wf.state());
    handle("wf:edit", (op) => wf.edit(op));
    handle("wf:device", async (patch) => {
      const result = await wf.setDevice(patch);
      updates.autoChanged();
      return result;
    });
    // Dictation is on a Mac only; the tests use a stand-in, so they never start the real one.
    const voiceFake = process.env.LAHLAH_OPC_VOICE_FAKE;
    const voice = voiceFake || process.platform === "darwin"
      ? new VoiceLink(voiceFake ? fakeVoice(voiceFake) : macVoice(systemPreferences), (state) => { if (win && !win.isDestroyed()) win.webContents.send("voice:changed", state); })
      : null;
    handle("voice:toggle", () => voice?.toggle() ?? "idle");
    handle("update:state", () => updates.state);
    handle("update:check", () => updates.check());
    handle("update:download", () => updates.download());
    handle("update:install", () => updates.install());
    handle("wf:secret", (name, value) => wf.setSecret(name, value));
    handle("wf:agent-card", (url) => wf.readAgentCard(url));
    handle("wf:price", (model, price) => wf.setPrice(model, price));
    handle("wf:models", (provider) => wf.loadModels(provider));
    handle("wf:subscriptions", () => wf.checkSubscriptions());
    handle("wf:tidy", () => wf.tidyNow());
    handle("wf:agents-file", (memberId) => {
      const found = wf.agentsFile(memberId);
      if (!found.ok) return found;
      if (QUIET) noted(`folder of ${found.value}`);
      else shell.showItemInFolder(found.value);
      return { ok: true, value: found.value };
    });
    // A file changed by hand while the app was behind is taken in when its window comes to the front.
    app.on("browser-window-focus", () => wf.agentsFiles());
    handle("wf:sub-sign-in", (kind) => wf.subscriptionSignIn(kind));
    handle("wf:sub-sign-in-code", (code) => wf.subscriptionCode(code));
    handle("wf:sub-sign-in-cancel", () => wf.cancelSubscriptionSignIn());
    handle("wf:accounts", () => wf.checkAccounts());
    handle("wf:test-connector", (input) => wf.testConnector(input));
    handle("wf:sign-in", (id, memberId) => wf.signIn(id, memberId));
    handle("wf:sign-in-cancel", () => wf.cancelSignIn());
    handle("wf:sign-out", (id, memberId) => wf.signOut(id, memberId));
    handle("wf:program-sign-in", (id, memberId) => wf.programSignIn(id, memberId));
    handle("wf:program-check", (id, memberId) => wf.programCheck(id, memberId));
    handle("wf:program", (id, command) => wf.setProgram(id, command));
    handle("wf:answer-ask", (id, answer) => wf.answerAsk(id, answer));
    handle("wf:ask-again", (id) => wf.askAgain(id));
    handle("wf:run", (memberId, input, scheduleId) => wf.run(memberId, input, scheduleId));
    handle("wf:give-task", (task) => wf.giveTask(task));
    handle("wf:chat", (memberId, input) => wf.chat(memberId, input));
    // Files and folders for the chat (spec section 57).
    const attach = async (work: () => void | Promise<void>): Promise<Result> => {
      try {
        await work();
        return { ok: true, value: undefined };
      } catch (e) {
        return { ok: false, error: e instanceof FileProblem ? e.message : "This could not be attached." };
      }
    };
    handle("wf:attach-pick", (kind: unknown) => attach(async () => {
      const r = await dialog.showOpenDialog(win!, kind === "folder"
        ? { title: "Choose a folder for the chat", buttonLabel: "Attach", properties: ["openDirectory", "createDirectory"] }
        : { title: "Choose files for the chat", buttonLabel: "Attach", properties: ["openFile", "multiSelections"] });
      if (!r.canceled) chatFiles.add(r.filePaths);
    }));
    // The folder of the loaded sample company, made when it is not there and attached (spec section 71).
    handle("wf:attach-sample", () => attach(() => {
      const plan = sampleFolderOf(workforceStore!.team.sample);
      if (!plan) throw new FileProblem(NO_SAMPLE_FOLDER);
      chatFiles.add([writeSampleFolder(sampleHome, plan)]);
    }));
    handle("wf:attach-drop", (paths: unknown) => attach(() => chatFiles.add(Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string" && path.isAbsolute(p)) : [])));
    handle("wf:attach-paste", (picture: unknown) => attach(() => { if (picture instanceof ArrayBuffer) chatFiles.paste(Buffer.from(picture)); }));
    handle("wf:attach-remove", (id: unknown) => attach(() => chatFiles.remove(String(id))));
    handle("wf:attach-clear", () => attach(() => chatFiles.clear()));
    handle("wf:attach-open", (name: unknown) => attach(async () => {
      const { file, open } = await chatFiles.saved(String(name));
      if (!open) return QUIET ? noted(`folder of ${file}`) : shell.showItemInFolder(file);
      await openFile(file);
    }));
    // A saved picture as a small one, for under the answer (spec section 58). Null when it is gone or not a picture.
    handle("wf:attach-thumb", async (name: unknown): Promise<Result<string | null>> => {
      try {
        const { file } = await chatFiles.saved(String(name));
        if (path.extname(file).toLowerCase() !== ".png" || fs.statSync(file).size > 10 * 1024 * 1024) return { ok: true, value: null };
        const image = nativeImage.createFromPath(file);
        return { ok: true, value: image.isEmpty() ? null : image.resize({ height: Math.min(192, image.getSize().height), quality: "good" }).toDataURL() };
      } catch {
        return { ok: true, value: null };
      }
    });
    handle("wf:skills-find", (source: unknown) => wf.findSkills(source));
    handle("wf:stop-run", (runId) => wf.stopRun(runId));
    // A scan for the Company Ontology (spec section 74). These are the only ways in: the window's own calls, on the CEO's press.
    handle("wf:scan-sheet", () => wf.scanSheet());
    handle("wf:scan-pick", async (kind: unknown) => {
      // macOS offers folders and files in one dialog; Windows and Linux offer one kind at a time.
      const both = process.platform === "darwin" && kind !== "folder" && kind !== "file";
      const r = await dialog.showOpenDialog(win!, {
        title: "Choose what the scan may read", buttonLabel: "Choose",
        properties: both ? ["openFile", "openDirectory", "multiSelections"] : kind === "file" ? ["openFile", "multiSelections"] : ["openDirectory", "multiSelections"],
      });
      return wf.scanPick(r.canceled ? [] : r.filePaths);
    });
    handle("wf:scan-remove", (id: unknown) => wf.scanRemove(id));
    handle("wf:scan-authorise", (input: unknown) => wf.scanAuthorise(input));
    handle("wf:scan-stop", () => wf.scanStop());
    handle("wf:scan-withdraw", () => wf.scanWithdraw());
    handle("wf:scan-decide", (decision: unknown) => wf.scanDecide(decision));
    handle("wf:scan-accept-all", () => wf.scanAcceptAll());
    handle("wf:onboard", (memberId) => wf.onboard(memberId));
    handle("wf:retrain", (memberId) => wf.retrain(memberId));
    handle("wf:retrain-all", () => wf.retrainAll());
    handle("wf:goal", (action) => wf.goal(action));
    handle("wf:clear-sample", () => wf.clearSample());
    handle("wf:ontology-save", async () => {
      const files = wf.ontologyFiles();
      if (files.length === 0) return { ok: false, error: "There is no page to save yet." };
      const r = await dialog.showOpenDialog(win!, { title: "Choose a folder for the pages", buttonLabel: "Save here", properties: ["openDirectory", "createDirectory"] });
      if (r.canceled || !r.filePaths[0]) return { ok: true, value: null };
      try {
        for (const f of files) fs.writeFileSync(path.join(r.filePaths[0], f.name), f.text);
        return { ok: true, value: files.length };
      } catch {
        return { ok: false, error: "The pages could not be saved there." };
      }
    });
    handle("wf:open-log-folder", async () => {
      const dir = workforceStore!.logDir;
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const problem = await shell.openPath(dir);
      return problem ? { ok: false, error: "The log folder could not be opened." } : { ok: true, value: undefined };
    });
    handle("wf:clear-runs", () => wf.clearRuns());
    handle("wf:export", async () => {
      const r = await dialog.showSaveDialog(win!, { defaultPath: "workforce.json", filters: [{ name: "Team file", extensions: ["json"] }] });
      if (r.canceled || !r.filePath) return { ok: true, value: null };
      try {
        fs.writeFileSync(r.filePath, wf.exportText());
        return { ok: true, value: r.filePath };
      } catch {
        return { ok: false, error: "The team file could not be saved there." };
      }
    });
    handle("wf:import-pick", async () => {
      const r = await dialog.showOpenDialog(win!, { properties: ["openFile"], filters: [{ name: "Team file", extensions: ["json"] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: true, value: null };
      try {
        if (fs.statSync(r.filePaths[0]).size > 20_000_000) return { ok: false, error: "This file is too large to be a team file." };
        return wf.importCheck(path.basename(r.filePaths[0]), fs.readFileSync(r.filePaths[0], "utf8"));
      } catch {
        return { ok: false, error: "This file could not be read." };
      }
    });
    handle("wf:import-apply", (token) => wf.importApply(token));
    // ---- companies (spec section 42) and the company profile file (section 43) ----
    const companyList = () => {
      syncCompany();
      return { active: companies.list.active, companies: companies.list.companies.map((c) => ({ id: c.id, name: companyLabel(c), createdAt: c.createdAt, ...(c.sample ? { sample: c.sample } : {}) })) };
    };
    handle("companies:list", () => companyList());
    handle("companies:add", (name: unknown, keepSetup: unknown) => {
      syncCompany();
      return companies.add(name, keepSetup === true);
    });
    handle("companies:remove", (id: unknown) => companies.remove(String(id)));
    const WORKING = "An agent is working. Wait until it has finished or stop it, then open the other company.";
    const openOther = (id: string, then?: () => void): Result => {
      if (id === companies.list.active) return { ok: true, value: undefined };
      if (wf.busy()) return { ok: false, error: WORKING };
      const r = companies.open(id);
      if (!r.ok) return r;
      // The app starts again on the other company: its agents, schedules and channels are the only ones that run.
      setTimeout(() => {
        quitting = true;
        void wf.stop().finally(() => {
          session.fromPartition(WINDOW_SESSION).flushStorageData();
          then?.();
          if (app.isPackaged || !process.env.LAHLAH_OPC_NO_RELAUNCH) app.relaunch();
          app.exit(0);
        });
      }, 150);
      return { ok: true, value: undefined };
    };
    // Remove company on Company Profile (spec section 64): the open one. Its folder moves only once nothing writes in it.
    handle("companies:remove-open", () => {
      const id = companies.list.active;
      if (id === MAIN_COMPANY) return { ok: false, error: "The first company cannot be removed." };
      return openOther(MAIN_COMPANY, () => {
        const r = companies.remove(id);
        if (!r.ok) console.error("The company could not be removed:", r.error);
      });
    });
    // A company that was just chosen starts on Company Profile.
    const onProfile = companies.takeProfile();
    handle("companies:start-on-profile", () => onProfile);
    handle("companies:open", (id: unknown) => {
      syncCompany();
      return openOther(String(id));
    });
    // A sample from the menu: the company that holds it, or a new one that is filled when it opens.
    handle("companies:sample", (id: unknown) => {
      syncCompany();
      const sample = sampleInfo(id);
      if (!sample) return { ok: false, error: "That sample company is not known." };
      const there = sampleEntry(companies.list.companies, sample.id);
      if (there) return openOther(there.id);
      if (wf.busy()) return { ok: false, error: WORKING };
      const added = companies.add(sample.company.name, true, sample.id);
      return added.ok ? openOther(added.value) : added;
    });
    handle("company:export-profile", async () => {
      const company = workforceStore!.team.company;
      const r = await dialog.showSaveDialog(win!, { defaultPath: profileFileName(company), filters: [{ name: "Company profile", extensions: ["json"] }] });
      if (r.canceled || !r.filePath) return { ok: true, value: null };
      try {
        fs.writeFileSync(r.filePath, profileFileText(company, new Date().toISOString(), `LahLah OPC ${app.getVersion()}`));
        return { ok: true, value: r.filePath };
      } catch {
        return { ok: false, error: "The company profile could not be saved there." };
      }
    });
    handle("company:import-profile", async () => {
      const r = await dialog.showOpenDialog(win!, { properties: ["openFile"], filters: [{ name: "Company profile", extensions: ["json"] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: true, value: null };
      try {
        if (fs.statSync(r.filePaths[0]).size > 20_000_000) return { ok: false, error: "This file is too large to be a company profile." };
        const read = readProfileFile(fs.readFileSync(r.filePaths[0], "utf8"));
        return read.ok ? { ok: true, value: { file: path.basename(r.filePaths[0]), company: read.value } } : read;
      } catch {
        return { ok: false, error: "This file could not be read." };
      }
    });
    handle("wf:channel-connect", (channel, tokens) => wf.connectChannel(channel, tokens));
    handle("wf:channel-pair", (channel) => wf.pairChannel(channel));
    handle("wf:channel-set", (channel, patch) => wf.setChannel(channel, patch));
    handle("wf:channel-disconnect", (channel) => wf.disconnectChannel(channel));
    handle("wf:skill-import", async () => {
      const r = await dialog.showOpenDialog(win!, { title: "Choose the folder of a skill", properties: ["openDirectory"] });
      if (r.canceled || !r.filePaths[0]) return { ok: true, value: null };
      const file = path.join(r.filePaths[0], "SKILL.md");
      if (!fs.existsSync(file)) return { ok: false, error: "This folder has no SKILL.md. Choose the folder of one skill." };
      try {
        if (fs.statSync(file).size > 1_000_000) return { ok: false, error: "This SKILL.md is too large." };
        return { ok: true, value: readSkillFile(fs.readFileSync(file, "utf8"), path.basename(r.filePaths[0])) };
      } catch (e) {
        return { ok: false, error: (e as NodeJS.ErrnoException).code ? "This SKILL.md could not be read." : (e as Error).message };
      }
    });
    /** Save dialog → `<agent name>-<what>.md`. */
    const exportText = (what: "soul" | "memory" | "instruction", max: number) => async (name: unknown, text: unknown): Promise<Result<string | null>> => {
      if (typeof text !== "string" || text.length > max) return { ok: false, error: `This ${what} is too long to save.` };
      const safe = String(typeof name === "string" ? name : "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "agent";
      const to = await dialog.showSaveDialog(win!, { defaultPath: `${safe}-${what}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] });
      if (to.canceled || !to.filePath) return { ok: true, value: null };
      try {
        fs.writeFileSync(to.filePath, text.endsWith("\n") ? text : `${text}\n`);
        return { ok: true, value: to.filePath };
      } catch {
        return { ok: false, error: "The file could not be saved there." };
      }
    };
    handle("wf:soul-export", exportText("soul", 64_000));
    handle("wf:memory-export", exportText("memory", 200_000));
    handle("wf:instruction-export", exportText("instruction", 64_000));

    // The app draws its own controls; keep only the editing shortcuts.
    Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null);
    syncTray();
    createWindow();
    setInterval(checkReminders, 20_000);
    updates.start();
    powerMonitor.on("resume", () => wf.wake());
    await wf.start();
  });
  app.on("window-all-closed", () => {
    if (quitting || !workforceStore?.device.keepInBackground) quit();
  });
  app.on("activate", showWindow);
}
