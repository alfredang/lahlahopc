// The only bridge between the sandboxed window and the main process. Each entry forwards to one named
// channel; the window gets no ipcRenderer, no Node and no secret.
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import type { PlannerBridge, WorkforceBridge } from "../shared/bridge";

const version = process.argv.find((a) => a.startsWith("--lahlah-version="))?.split("=")[1] ?? "";
const platform = process.argv.find((a) => a.startsWith("--lahlah-platform="))?.split("=")[1] ?? process.platform;
const subscribe = <T>(channel: string, listener: (value: T) => void) => {
  const handler = (_e: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => void ipcRenderer.removeListener(channel, handler);
};

const planner: PlannerBridge = {
  load: () => ipcRenderer.invoke("load"),
  save: (data) => ipcRenderer.invoke("save", data),
  exportBackup: () => ipcRenderer.invoke("export"),
  importBackup: () => ipcRenderer.invoke("import"),
  openLink: (url) => ipcRenderer.invoke("open-link", url),
  onChanged: (listener) => subscribe("planner:changed", listener),
  version,
  voice: {
    toggle: () => ipcRenderer.invoke("voice:toggle"),
    onChange: (listener) => subscribe("voice:changed", listener),
  },
  update: {
    state: () => ipcRenderer.invoke("update:state"),
    check: () => ipcRenderer.invoke("update:check"),
    download: () => ipcRenderer.invoke("update:download"),
    install: () => ipcRenderer.invoke("update:install"),
    onChange: (listener) => subscribe("update:changed", listener),
  },
  platform,
};

const workforce: WorkforceBridge = {
  state: () => ipcRenderer.invoke("wf:state"),
  onChange: (listener) => subscribe("wf:changed", listener),
  edit: (op) => ipcRenderer.invoke("wf:edit", op),
  setDevice: (patch) => ipcRenderer.invoke("wf:device", patch),
  setSecret: (name, value) => ipcRenderer.invoke("wf:secret", name, value),
  readAgentCard: (url) => ipcRenderer.invoke("wf:agent-card", url),
  loadModels: (provider) => ipcRenderer.invoke("wf:models", provider),
  setPrice: (model, price) => ipcRenderer.invoke("wf:price", model, price),
  checkSubscriptions: () => ipcRenderer.invoke("wf:subscriptions"),
  tidyNow: () => ipcRenderer.invoke("wf:tidy"),
  showAgentsFile: (memberId) => ipcRenderer.invoke("wf:agents-file", memberId),
  signInToSubscription: (kind) => ipcRenderer.invoke("wf:sub-sign-in", kind),
  signInCodeForSubscription: (code) => ipcRenderer.invoke("wf:sub-sign-in-code", code),
  cancelSignInToSubscription: () => ipcRenderer.invoke("wf:sub-sign-in-cancel"),
  checkAccounts: () => ipcRenderer.invoke("wf:accounts"),
  testConnector: (input) => ipcRenderer.invoke("wf:test-connector", input),
  signIn: (connectorId, memberId) => ipcRenderer.invoke("wf:sign-in", connectorId, memberId),
  cancelSignIn: () => ipcRenderer.invoke("wf:sign-in-cancel"),
  signOut: (connectorId, memberId) => ipcRenderer.invoke("wf:sign-out", connectorId, memberId),
  programSignIn: (connectorId, memberId) => ipcRenderer.invoke("wf:program-sign-in", connectorId, memberId),
  programCheck: (connectorId, memberId) => ipcRenderer.invoke("wf:program-check", connectorId, memberId),
  setProgram: (connectorId, command) => ipcRenderer.invoke("wf:program", connectorId, command),
  answerAsk: (id, answer) => ipcRenderer.invoke("wf:answer-ask", id, answer),
  askAgain: (connectorId) => ipcRenderer.invoke("wf:ask-again", connectorId),
  run: (memberId, input, scheduleId) => ipcRenderer.invoke("wf:run", memberId, input, scheduleId),
  chat: (memberId, input) => ipcRenderer.invoke("wf:chat", memberId, input),
  attach: {
    pick: (kind) => ipcRenderer.invoke("wf:attach-pick", kind),
    // Only a file the person really dropped has a path here: the page cannot name one itself.
    drop: (files) => ipcRenderer.invoke("wf:attach-drop", files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
    paste: (picture) => ipcRenderer.invoke("wf:attach-paste", picture),
    sample: () => ipcRenderer.invoke("wf:attach-sample"),
    remove: (id) => ipcRenderer.invoke("wf:attach-remove", id),
    clear: () => ipcRenderer.invoke("wf:attach-clear"),
    open: (name) => ipcRenderer.invoke("wf:attach-open", name),
    thumb: (name) => ipcRenderer.invoke("wf:attach-thumb", name),
  },
  stopRun: (runId) => ipcRenderer.invoke("wf:stop-run", runId),
  scanSheet: () => ipcRenderer.invoke("wf:scan-sheet"),
  scanPick: (kind) => ipcRenderer.invoke("wf:scan-pick", kind),
  scanRemove: (id) => ipcRenderer.invoke("wf:scan-remove", id),
  scanAuthorise: (input) => ipcRenderer.invoke("wf:scan-authorise", input),
  scanStop: () => ipcRenderer.invoke("wf:scan-stop"),
  scanWithdraw: () => ipcRenderer.invoke("wf:scan-withdraw"),
  scanDecide: (decision) => ipcRenderer.invoke("wf:scan-decide", decision),
  scanAcceptAll: () => ipcRenderer.invoke("wf:scan-accept-all"),
  onboard: (memberId) => ipcRenderer.invoke("wf:onboard", memberId),
  retrain: (memberId) => ipcRenderer.invoke("wf:retrain", memberId),
  retrainAll: () => ipcRenderer.invoke("wf:retrain-all"),
  goal: (action) => ipcRenderer.invoke("wf:goal", action),
  clearSample: () => ipcRenderer.invoke("wf:clear-sample"),
  saveOntology: () => ipcRenderer.invoke("wf:ontology-save"),
  giveTask: (task) => ipcRenderer.invoke("wf:give-task", task),
  openLogFolder: () => ipcRenderer.invoke("wf:open-log-folder"),
  clearRuns: () => ipcRenderer.invoke("wf:clear-runs"),
  exportTeam: () => ipcRenderer.invoke("wf:export"),
  importPick: () => ipcRenderer.invoke("wf:import-pick"),
  importApply: (token) => ipcRenderer.invoke("wf:import-apply", token),
  connectChannel: (channel, tokens) => ipcRenderer.invoke("wf:channel-connect", channel, tokens),
  pairChannel: (channel) => ipcRenderer.invoke("wf:channel-pair", channel),
  setChannel: (channel, patch) => ipcRenderer.invoke("wf:channel-set", channel, patch),
  disconnectChannel: (channel) => ipcRenderer.invoke("wf:channel-disconnect", channel),
  importSkill: () => ipcRenderer.invoke("wf:skill-import"),
  exportSoul: (name, text) => ipcRenderer.invoke("wf:soul-export", name, text),
  exportInstruction: (name, text) => ipcRenderer.invoke("wf:instruction-export", name, text),
  exportMemory: (name, text) => ipcRenderer.invoke("wf:memory-export", name, text),
  findSkills: (source) => ipcRenderer.invoke("wf:skills-find", source),
  companies: () => ipcRenderer.invoke("companies:list"),
  addCompany: (name, keepSetup) => ipcRenderer.invoke("companies:add", name, keepSetup),
  openCompany: (id) => ipcRenderer.invoke("companies:open", id),
  openSample: (sample) => ipcRenderer.invoke("companies:sample", sample),
  removeCompany: (id) => ipcRenderer.invoke("companies:remove", id),
  removeOpenCompany: () => ipcRenderer.invoke("companies:remove-open"),
  startOnProfile: () => ipcRenderer.invoke("companies:start-on-profile"),
  exportProfile: () => ipcRenderer.invoke("company:export-profile"),
  importProfile: () => ipcRenderer.invoke("company:import-profile"),
};

contextBridge.exposeInMainWorld("planner", planner);
contextBridge.exposeInMainWorld("workforce", workforce);
