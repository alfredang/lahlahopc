// End-to-end run of the real app (unpackaged Electron) driven by Playwright, with its own data
// folder and a mock keychain, so the user's planner, team and stored secrets are never touched.
// Model calls go to a stub server started here; no real provider is called and no real key is used.
//   npm run e2e            (screenshots go to $LAHLAH_OPC_E2E_OUT or a temp folder)
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { DISCORD_TOKEN, TELEGRAM_TOKEN, chatServer } from "./chatStub.ts";
import { signInServer } from "./signInStub.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "lahlah-opc-e2e-"));
const shots = process.env.LAHLAH_OPC_E2E_OUT || path.join(work, "shots");
const dataDir = path.join(work, "data");
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until `probe` returns something truthy, or returns its last value after the timeout. */
const until = async (probe, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    let value;
    try {
      value = await probe();
    } catch {
      value = undefined;
    }
    if (value || Date.now() > end) return value;
    await sleep(150);
  }
};

// ---- The stub provider: OpenAI format under /v1, Anthropic format under /anthropic/v1 ----
const OPENAI_KEY = "e2e-dummy-key-openai-0123456789";
const CLAUDE_KEY = "e2e-dummy-key-claude-0123456789";
const seen = [];
let callNo = 0;
/** How long the stub takes over an answer, so the live view can be seen at work. */
let delay = 0;
const say = (content) => ({ choices: [{ message: { role: "assistant", content } }] });
const call = (name, args) => ({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: `call_${++callNo}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] });
function answer(req) {
  if (req.method === "GET" && req.path === "/v1/models") return { data: [{ id: "stub-small" }, { id: "stub-large" }] };
  if (req.method === "POST" && req.path === "/v1/chat/completions") {
    const messages = req.body.messages;
    const system = messages[0].content;
    const user = messages.find((m) => m.role === "user").content;
    const results = messages.filter((m) => m.role === "tool");
    // The daily tidy of a memory (spec section 67): one entry is removed and two are merged.
    if (user.startsWith("This is the daily tidy of a memory")) {
      const n = (text) => Number(user.match(new RegExp(`^(\\d+)\\. .*: ${text}$`, "m"))?.[1] ?? 0);
      if (!n("Tidy fact 1")) return say('{"remove": [], "merge": []}');
      return say(`Here it is. ${JSON.stringify({ remove: [{ n: n("Tidy fact 1"), why: "too small to matter" }], merge: [{ n: [n("Tidy fact 2"), n("Tidy fact 3")], note: "Tidy facts two and three" }] })}`);
    }
    // Looking back at a finished task (spec section 17): one task teaches something, every other one nothing.
    if (user.startsWith("This is a review")) {
      if (!user.includes("I prefer three lines")) return say("Nothing to save.");
      if (!results.length) return call("remember", { note: "Keep summaries to three lines.", kind: "instruction", why: "The CEO said a summary was too long" });
      if (results.length === 1) return call("skill_save", { name: "Short summary", description: "How to write a summary the CEO likes", steps: "1. Lead with the answer.\n2. Three lines at most." });
      return say("Saved one instruction and one skill.");
    }
    // Onboarding (spec section 29): Nova confirms, Atlas answers without the word.
    if (user.startsWith("This is your onboarding")) return say(system.startsWith("You are Nova") ? "CONFIRMED\n- I say where each fact comes from.\n- I never guess a number." : "I have read everything.");
    if (user.startsWith("Paint the room")) return results.length ? say(`The room said: ${results.at(-1).content}`) : call("my_room__change", { colour: "warm white", note: "Two coats, please." });
    // A goal that runs as a loop (spec section 36): a plan first, a report after the CEO's approval.
    if (user.startsWith("GOAL LOOP — EVALUATE AND PLAN")) return say("## Evaluation\nThe goal is clear, but it has no date.\n\n## Recommended plan\n1. Nova lists three sites by Friday.\n2. The CEO picks one.");
    if (user.startsWith("GOAL LOOP — ACT AND REPORT")) return say("## What I did\nNova listed three sites.\n\n## Is the goal reached\nNo: the CEO has not picked one.");
    // The AI assistant (spec section 38): an answer in Markdown, then one that needs what was said before.
    if (user.startsWith("Plan a new product")) return say("## Pandan latte\n\n- **Price**: $4.20\n- Launch in March");
    if (user.startsWith("And the price?")) return say("It stays at $4.20.");
    if (user.startsWith("What needs me today?")) return say("Nothing today.");
    if (system.startsWith("You are Atlas")) {
      if (user.startsWith("Triage this card")) {
        if (results.length) return say("Assigned to Nova.");
        return call("board_update", { card: /Card ([0-9a-f]{8}):/.exec(user)[1], assignee: "Nova", comment: "Nova should research this." });
      }
      if (!results.length) return call("delegate_task", { to: "Nova", task: "Find one fact about sea otters." });
      return say(`Summary from the team: ${results.at(-1).content}`);
    }
    // A workflow (spec section 40): the agent says which step it is at.
    if (user.startsWith("Write the otter report") && results.length < 2) return call("workflow_step", { step: results.length + 1, ...(results.length ? { note: "Holding hands won." } : {}) });
    if (system.startsWith("You are Nova")) return say((system.includes("## Your report") && /otters/.test(user) ? "CEO: opportunity: An aquarium asks for otter facts; answer by Friday.\n\n" : "") + "Sea otters hold hands while they sleep so they do not drift apart.");
    return say("Done.");
  }
  if (req.method === "GET" && req.path.startsWith("/anthropic/v1/models")) {
    return { data: [{ type: "model", id: "claude-opus-5-6", display_name: "Stub", created_at: "2026-01-01T00:00:00Z" }], has_more: false, first_id: "claude-opus-5-6", last_id: "claude-opus-5-6" };
  }
  if (req.method === "POST" && req.path.startsWith("/anthropic/v1/messages")) {
    return { id: "msg_stub", type: "message", role: "assistant", model: req.body.model, content: [{ type: "text", text: "Whiskers on the tide." }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
  }
  return null;
}
const stub = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString("utf8");
    const entry = { method: req.method, path: req.url, headers: req.headers, body: text ? JSON.parse(text) : undefined };
    seen.push(entry);
    let reply = null;
    try {
      reply = answer(entry);
    } catch (e) {
      console.log("stub error", e);
    }
    setTimeout(() => {
      res.writeHead(reply ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply ?? { error: { message: "not found" } }));
    }, delay);
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const stubUrl = `http://127.0.0.1:${stub.address().port}`;
const freePort = await new Promise((resolve) => {
  const s = http.createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

// ---- The app ----
const chats = await chatServer();
const env = { ...process.env, LAHLAH_OPC_USER_DATA: dataDir, LAHLAH_OPC_NO_FIRST_DEFAULTS: "1", LAHLAH_OPC_SAMPLE_FOLDERS: path.join(work, "samples"), LAHLAH_OPC_NO_RELAUNCH: "1", LAHLAH_OPC_CHAT_API: JSON.stringify(chats.api), LAHLAH_OPC_WHATSAPP_BRIDGE: path.join(path.dirname(fileURLToPath(import.meta.url)), "whatsappProcessStub.mjs"),
  // Neither Claude Code nor Codex is on this "computer": this run never starts the real ones. tests/e2e-subscriptions.mjs runs agents on stand-ins.
  LAHLAH_OPC_CLI: JSON.stringify({ "claude-code": null, codex: null }),
  // A stand-in for the app's own updates (spec section 45): it "finds" this version, so the real release is never asked.
  LAHLAH_OPC_UPDATE_FAKE: "9.9.9",
  // A stand-in for LahLah Voice (spec section 44): the real one is never opened and no microphone is used.
  LAHLAH_OPC_VOICE_FAKE: "1" };
delete env.ELECTRON_RUN_AS_NODE;
for (const name of Object.keys(env)) if (/^(ANTHROPIC|OPENAI|DEEPSEEK|OPENROUTER)_/.test(name)) delete env[name];
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), "utf8"));
const team = () => readJson("workforce.json");
const member = (name) => team().members.find((m) => m.name === name);
const planner = () => readJson("planner.json");
const problems = [];
let output = "";
const links = [];
const start = async () => {
  const app = await electron.launch({ args: [root, "--use-mock-keychain"], cwd: root, env });
  app.process().stdout?.on("data", (d) => (output += d));
  app.process().stderr?.on("data", (d) => (output += d));
  const page = await app.firstWindow();
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(String(e)));
  page.setDefaultTimeout(20000);
  await page.locator("nav").getByRole("button", { name: /^Tasks/ }).waitFor();
  // Nothing in this run may open a browser, show a system dialog or post a notification.
  await app.evaluate(({ shell, Notification }) => {
    globalThis.__links = [];
    shell.openExternal = async (url) => void globalThis.__links.push(url);
    globalThis.__folders = [];
    shell.openPath = async (dir) => { globalThis.__folders.push(dir); return ""; };
    Notification.prototype.show = () => {};
  });
  return { app, page };
};

let { app, page } = await start();
// A row of the sidebar, not the heading above it: Company is the name of both. CEO Update may carry a count.
const nav = (name) => page.locator("nav button.nav:not(.nav-child)").filter({ hasText: new RegExp(`^\\s*${name}\\s*\\d*\\s*$`) }).first().click();
/** Opens Tasks on one of its views. Its button in the sidebar also carries the count of open to-dos. */
const tasks = async (view) => {
  await page.locator("nav").getByRole("button", { name: /^Tasks/ }).click();
  await page.getByRole("radiogroup", { name: "View" }).getByRole("radio", { name: view }).click();
};
const dialog = page.locator("dialog[open]");
const shot = (name) => page.screenshot({ path: path.join(shots, name), scale: "css" });
/** Opens one of the five groups of an agent's page (spec section 61). */
const tab = async (name) => { const t = dialog.getByRole("tab", { name, exact: true }); if (await t.count()) await t.click(); };
/** Opens Settings on one of its tabs (spec section 50). */
/** AI Providers without a tab; else a tab of Company Setting (spec section 65). */
const settings = async (tab) => {
  if (!tab) return nav("AI Providers");
  await nav("Company Setting");
  await page.locator(".settings [role=tab]").filter({ hasText: new RegExp(`^${tab}`) }).click();
};
/** Opens one of the choices of AI Providers and gives its panel. */
const choice = async (id) => {
  await page.locator(`[data-ai-option="${id}"]`).click();
  const open = page.locator(`[data-ai-open="${id}"]`);
  await open.waitFor();
  return open;
};
/** Connects an API key: its address first, then the key; Connect saves and tries it in one go. */
const provider = async (id, key, baseUrl) => {
  const box = await choice(id);
  await box.locator("details[data-advanced] > summary").click();
  await box.locator('input[type="url"]').fill(baseUrl);
  await box.getByRole("button", { name: "Save address" }).click();
  await box.locator("[data-provider-note]", { hasText: "Address saved." }).waitFor();
  await box.locator('input[type="password"]').fill(key);
  await box.locator("[data-connect]").click();
  await box.locator("[data-key-status]", { hasText: "Key set" }).waitFor();
  return until(async () => /It works/.test(await box.locator("[data-provider-note]").innerText()) && box.locator("[data-provider-note]").innerText());
};
const drag = async (from, to) => {
  await from.dragTo(to);
  await sleep(300);
};

// 1. Starter team
check((await page.locator("title").innerText()) === "LahLah OPC" && (await page.locator(".wordmark").innerText()).trim() === "LahLah OPC", "the window and the wordmark say LahLah OPC");
const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const system = process.platform === "darwin" ? "Mac" : "Windows";
check(await page.locator(".side .version").isVisible() && (await page.locator(".side .version").innerText()) === `Version ${version} for ${system}`, "the version is always shown at the bottom of the sidebar");
check((await page.locator("h1").innerText()) === "Tasks" && (await page.getByRole("radio", { name: "Tasks", exact: true }).getAttribute("aria-checked")) === "true" && await page.getByLabel("Add a task").isVisible()
  && (await page.locator(".pill").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")).join("|") === "All tasks 0|Due today 0|Pinned tasks 0|Done 0", "the app opens on Tasks, on the to-dos");
await shot("1-start.png");
check((await page.getByRole("button", { name: /AI agents only/ }).count()) === 0, "a team of AI agents only is no longer offered");
await page.getByRole("button", { name: "Start with people and AI agents" }).click();
await page.getByRole("button", { name: "Start with people and AI agents" }).waitFor({ state: "detached" });
await tasks("Live team");
await page.getByLabel("What should the team do?").waitFor();
const first = team();
const byName = Object.fromEntries(first.members.map((m) => [m.name, m]));
check(first.schema === "lahlah.workforce/1" && first.members.length === 6 && byName.You.kind === "human" && byName.Atlas.managerId === byName.You.id
  && ["Oracle", "Nova", "Forge", "Echo"].every((n) => byName[n].managerId === byName.Atlas.id && byName[n].soul.startsWith(`# ${n}`)) && first.coordinatorId === byName.Atlas.id
  && first.members.filter((m) => m.kind === "agent").every((m) => m.model.provider === "anthropic" && m.model.model === "claude-haiku-5-5"),
  "the company team is You (CEO), Atlas (coordinator) and Oracle, Nova, Forge and Echo on Claude, each with a soul");

await nav("Org Chart");
await page.locator("[data-expand-all]").click();
await page.locator('[data-node="Echo"]').waitFor();
// The app draws its own top bar inside the window, so the pages keep the 800 they always had under it.
await app.evaluate(({ BrowserWindow }, bar) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800 + bar), process.platform === "darwin" ? 28 : 32);
await sleep(400);
check((await page.locator(".node").count()) === 6 && (await page.locator(".tree > ul > li").count()) === 1, "the org chart shows six members under one root");
await shot("screenshot.png");

// 2. AI Providers (spec section 50): the ways to power the agents as cards; the one that is picked shows its steps and models
await settings();
const ai = page.locator("[data-ai-models]");
// Spec section 65: AI Providers is a page of its own, and Company Setting has the four tabs that are left.
check((await page.locator("[data-ai-providers]").count()) === 1 && (await page.locator(".settings [role=tab]").count()) === 0 && (await page.locator("header h1, .topbar h1, h1").first().innerText()).trim() === "AI Providers"
  && (await page.locator('.side .nav .tab-dot[data-ai-dot][aria-label="not connected yet"]').count()) === 1, "AI Providers is a page of its own, without tabs, and its row has a dot while nothing is connected");
await nav("Company Setting");
const tabNames = await page.locator(".settings [role=tab]").allInnerTexts();
check(tabNames.map((t) => t.trim()).join("|") === "Agents|General|Data|About" && (await page.locator('.settings [role=tab][aria-selected="true"]').innerText()).trim() === "Agents"
  && (await page.locator("[data-ai-models]").count()) === 0, `Company Setting has four tabs and opens on Agents: ${tabNames.join("|")}`);
await settings();
check((await ai.locator("[data-ai-option] b").allInnerTexts()).join("|") === "Claude subscription|Claude API key|OpenAI subscription|OpenAI API key|DeepSeek API key|Kimi API key|GLM API key|MiniMax API key|OpenRouter API key"
  && (await ai.locator("[data-ai-state]").allInnerTexts()).join("|") === "Not installed|No key|Not installed|No key|No key|No key|No key|No key|No key", "the nine ways to power the agents are cards, each with where it stands");
const nowCard = ai.locator("[data-default-model]");
check((await ai.locator("[data-ai-open]").getAttribute("data-ai-open")) === "anthropic" && (await nowCard.getAttribute("data-works")) === "false" && (await nowCard.innerText()).includes("Not connected yet.")
  && (await ai.locator("[data-default-note]").innerText()) === "Claude · Claude Haiku 5.5" && (await ai.locator("[data-use-for-all]").count()) === 0 && !(fs.existsSync(path.join(dataDir, "device.json")) && readJson("device.json").defaultModel),
  "with nothing chosen, new agents run on Claude Haiku 5.5, which is not connected yet, and the Claude API key is open");
check((await ai.locator("[data-model]").count()) === 4 && (await ai.locator("[data-model]:disabled").count()) === 4 && (await ai.locator("[data-more-models]").count()) === 0, "its models are shown already, and can be pressed once it is connected");
check(!(await ai.locator('input[type="url"]').isVisible()) && await ai.locator("[data-connect]").isDisabled(), "the address of the API is under Advanced, and Connect waits for a key");
const keyPages = {};
for (const [id, name] of [["anthropic", "Claude"], ["openai", "OpenAI"], ["deepseek", "DeepSeek"], ["kimi", "Kimi"], ["glm", "GLM"], ["minimax", "MiniMax"], ["openrouter", "OpenRouter"]]) {
  const box = await choice(id);
  await box.getByRole("button", { name: `Get a ${name} API key` }).click();
  keyPages[id] = await until(async () => { const all = await app.evaluate(() => globalThis.__links); return all.length > Object.keys(keyPages).length && all.at(-1); }, 4000);
}
check(Object.values(keyPages).slice(0, 3).join(" ") === "https://platform.claude.com/settings/keys https://platform.openai.com/api-keys https://platform.deepseek.com/api_keys" && Object.values(keyPages).every((u) => /^https:/.test(u || "")) && new Set(Object.values(keyPages)).size === 7,
  `“Get a key” opens each provider's own key page in the browser: ${Object.values(keyPages).join(" ")}`);
const plan = await choice("claude-code");
check((await plan.locator("[data-subscription-status]").innerText()).startsWith("Not installed on this ") && (await plan.locator("ol li").count()) === 3 && /Install Claude Code\. In (Terminal|PowerShell), run/.test(await plan.locator("ol").innerText())
  && (await plan.locator("[data-model]:not(:disabled)").count()) === 0, "a subscription that is not on this computer shows the steps to install it and sign in");
await shot("2-settings-subscription.png");
// The arrow keys go through the cards.
await page.locator('[data-ai-option="claude-code"]').focus();
await page.keyboard.press("ArrowRight");
check((await ai.locator("[data-ai-open]").getAttribute("data-ai-open")) === "anthropic" && await page.evaluate(() => document.activeElement?.getAttribute("data-ai-option") === "anthropic"), "the arrow keys move through the choices");
const loadedClaude = await provider("anthropic", CLAUDE_KEY, `${stubUrl}/anthropic`);
check(/1 model /.test(loadedClaude || ""), `Connect saves the Claude key and tries it through the Anthropic SDK: ${loadedClaude}`);
check((await nowCard.getAttribute("data-works")) === "true" && (await page.locator('[data-ai-option="anthropic"] [data-ai-state]').innerText()) === "In use" && (await page.locator('.settings [role=tab] .tab-dot[aria-label="not connected yet"]').count()) === 0
  && (await ai.locator('[data-model][aria-checked="true"]').getAttribute("data-model")) === "claude-haiku-5-5" && !readJson("device.json").defaultModel, "connected, Claude is in use on Claude Haiku 5.5 with nothing else to press, and the dot is gone");
const loaded = await provider("openai", OPENAI_KEY, `${stubUrl}/v1`);
check(/2 models/.test(loaded || ""), `Connect reads OpenAI's models through the saved key: ${loaded}`);
check(!readJson("device.json").defaultModel && (await page.locator('[data-ai-option="openai"] [data-ai-state]').innerText()) === "Key set", "connecting a second one leaves the first in use");
check(seen.some((r) => r.path === "/v1/models" && r.headers.authorization === `Bearer ${OPENAI_KEY}`), "the stub received the OpenAI key as a bearer token");
const html = await page.content();
const inputs = await page.locator("input").evaluateAll((all) => all.map((i) => i.value).join("\n"));
check(!html.includes(OPENAI_KEY) && !inputs.includes(OPENAI_KEY) && !inputs.includes(CLAUDE_KEY), "after saving, the key is nowhere in the window");
const state = await page.evaluate(() => window.workforce.state());
check(!JSON.stringify(state).includes(OPENAI_KEY) && state.secrets.includes("provider:openai") && state.secrets.includes("provider:anthropic"), "the window is told only which keys are set");
check(await page.evaluate(() => typeof window.require === "undefined" && typeof window.process === "undefined" && Object.keys(window.workforce).length === 66), "the window has no Node access, only the bridge");

// 2a. The model for new agents: a press puts it in use. Kept on this PC, not in the team file
check((await ai.locator(".ai-models [data-model] b").allInnerTexts()).join("|") === "GPT-6.2 Sol|GPT-6.3 Astra|GPT-6.1 Terra|GPT-6 Luna", "OpenAI's four models are cards");
await ai.locator('[data-model="gpt-6.3-astra"]').click();
check(await until(() => JSON.stringify(readJson("device.json").defaultModel) === JSON.stringify({ provider: "openai", model: "gpt-6.3-astra" }), 4000) && await until(async () => (await nowCard.getAttribute("data-default-model")) === "openai/gpt-6.3-astra", 4000)
  && (await ai.locator("[data-ai-note]").innerText()) === "New agents now run on OpenAI · GPT-6.3 Astra." && (await page.locator('[data-ai-option="openai"] [data-ai-state]').innerText()) === "In use" && (await page.locator('[data-ai-option="anthropic"] [data-ai-state]').innerText()) === "Key set",
  "pressing a model puts it and its key in use for new agents");
await ai.locator("details[data-more-models] > summary").click();
const others = await ai.locator(".ai-list [data-model]").allInnerTexts();
check([...others].sort().join("|") === "stub-large|stub-small", `the models read from the provider are under Another model: ${others.join("|")}`);
await ai.getByLabel("Search or type a model id").fill("my-own-model");
check((await ai.locator(".ai-list [data-model]").count()) === 0 && (await ai.locator("[data-model-typed]").innerText()) === "Use “my-own-model”", "typing filters them, and an id that is not listed can be used as typed");
await ai.locator("[data-model-typed]").click();
check(await until(() => readJson("device.json").defaultModel.model === "my-own-model", 4000) && await until(async () => (await ai.locator('.ai-models [data-model][aria-checked="true"]').innerText()).includes("my-own-model"), 4000), "a typed model is in use and has its own card");
await ai.locator('[data-model="gpt-6.3-astra"]').click();
await until(() => readJson("device.json").defaultModel.model === "gpt-6.3-astra", 4000);
check(!fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8").includes("defaultModel") && team().members.filter((m) => m.kind === "agent").every((m) => m.model.model === "claude-haiku-5-5"),
  "the choice is not in the team file, and changes no existing agent");
await shot("2-settings.png");
await settings("General");
// The top bar is the app's own: black with the title in light grey, in both themes. The window follows the theme chosen here.
const barLook = () => page.evaluate(() => { const b = getComputedStyle(document.querySelector("[data-titlebar]")); return { bar: b.backgroundColor, window: getComputedStyle(document.body).backgroundColor, ink: b.color, muted: getComputedStyle(document.documentElement).getPropertyValue("--muted").trim(), text: document.querySelector("[data-titlebar]").firstChild.textContent }; });
const lightBar = await barLook();
check(lightBar.text === "LahLah OPC" && lightBar.window === "rgb(241, 241, 243)" && lightBar.bar === "rgb(28, 28, 30)" && lightBar.ink === "rgb(201, 201, 209)" && (await page.locator("[data-titlebar]").boundingBox()).y === 0,
  "the top bar is black with the title in light grey");
await page.locator(".settings").getByRole("radio", { name: "Dark" }).click();
check(await until(async () => (await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)) === "dark", 4000) && (await barLook()).bar === "rgb(28, 28, 30)" && (await barLook()).window === "rgb(20, 20, 23)"
  && (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor())).toLowerCase() === "#141417", "with Dark chosen in Settings the window is dark, whatever the system says, and the top bar stays black");
await shot("29-top-bar-dark.png");
await page.locator(".settings").getByRole("radio", { name: "Light" }).click();
check(await until(async () => (await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)) === "light", 4000) && (await barLook()).window === "rgb(241, 241, 243)" && (await barLook()).bar === "rgb(28, 28, 30)", "and with Light the window is light under the black bar");
// The switch in the top bar sets the same setting (spec section 55).
const themeButton = () => page.locator("[data-theme-button]");
const themeNow = () => page.locator('.settings [role="radiogroup"][aria-label="Theme"] [aria-checked="true"]').innerText();
check((await themeButton().getAttribute("aria-label")) === "Switch to the dark theme" && (await themeButton().boundingBox()).x < (await page.locator("[data-assistant-button]").boundingBox()).x, "the top bar has the theme switch left of the AI assistant");
await themeButton().click();
check(await until(async () => (await barLook()).window === "rgb(20, 20, 23)" && readJson("companies.json").theme === "dark", 4000) && (await themeNow()) === "Dark" && (await themeButton().getAttribute("aria-label")) === "Switch to the light theme",
  "a press makes the app dark, and Settings shows Dark");
await shot("55-theme-switch.png");
await themeButton().click();
check(await until(async () => (await barLook()).window === "rgb(241, 241, 243)" && readJson("companies.json").theme === "light", 4000) && (await themeNow()) === "Light", "and another press light again");
await page.locator(".settings").getByRole("radio", { name: "System" }).click();
await until(async () => (await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)) === "system", 4000);

// 2b. Company: the business profile every agent reads
check((await page.locator(".settings h2").allInnerTexts()).join("|") === "Appearance|Reminders" && (await page.locator(".settings").getByLabel("Mission").count()) === 0, "General has the theme and the reminders, and Settings does not hold the company");
await settings("Agents");
check((await page.locator(".settings h2").allInnerTexts()).map((t) => t.replace(/this (Mac|PC)/, "this computer")).join("|") === "Agents on this computer|Default tools and skills|Incoming webhooks|A2A", "Agents has what runs here, the defaults, the webhooks and A2A");
// Spec section 69: the company's default tools and skills.
const defaultsBox = page.locator("[data-defaults]");
check(/No defaults\. Each agent has only what is on its own list\./.test(await defaultsBox.innerText()) && (await page.locator("[data-resigned]").count()) === 0, "a company without defaults says so, and no agent has resigned");
await defaultsBox.locator("[data-add-defaults] > summary").click();
await defaultsBox.locator('[data-add="Planner"]').getByRole("button", { name: "Add Planner" }).click();
check(await until(() => team().defaults?.builtinTools?.join() === "planner", 4000) && (await defaultsBox.locator('[data-default="Planner"]').count()) === 1, "Add to the defaults puts Planner on the defaults");
await defaultsBox.getByRole("button", { name: "Remove Planner from the defaults" }).click();
check(await until(() => JSON.stringify(team().defaults) === "{}", 4000), "Remove takes it off, and the team file keeps the empty defaults");
await shot("2-settings-agents.png");
await settings("Data");
check((await page.locator(".settings h2").allInnerTexts()).join("|") === "Team file|Planner data", "Data has the team file and the planner's backup");
await nav("CEO Update");
await nav("Company Setting");
check((await page.locator('.settings [role=tab][aria-selected="true"]').innerText()).trim() === "Data", "Settings comes back on the tab that was open last");
await settings("About");
// Spec section 45: the version, the switch and the update that was found, downloaded and waits for a restart.
{
  const card = page.locator("[data-updates]");
  const version = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8")).version;
  const h2 = await page.locator(".settings h2").allInnerTexts();
  check(h2.join("|") === "Updates|About" && (await card.locator("[data-version]").innerText()).startsWith(`Version ${version} for `) && (await page.locator("nav .version").innerText()).startsWith(`Version ${version} for `),
    `the About tab has Updates before About, and the version is there and at the foot of the side bar: ${h2.join("|")}`);
  check(await card.getByRole("switch", { name: "Update LahLah OPC automatically" }).isChecked(), "the app updates itself unless that is switched off");
  const check2 = card.getByRole("button", { name: "Check for updates" });
  if (await check2.count()) await check2.click().catch(() => {});
  const ready = await until(async () => (await card.locator("[data-update-status]").innerText()) === "New version 9.9.9 is available. Restart to update.");
  check(ready && await card.getByRole("button", { name: "Restart to update" }).isVisible() && await page.locator("nav [data-update-ready]").isVisible() && (await page.locator("nav [data-update-note]").innerText()) === "New version 9.9.9 is available." && (await card.getByRole("button", { name: "Check for updates" }).count()) === 0,
    `a newer version is downloaded by itself and waits behind Restart to update, in Settings and under the version: ${await card.locator("[data-update-status]").innerText()}`);
}
check((await page.locator(".side .side-head").allInnerTexts()).map((t) => t.trim()).join("|") === "Company|CEO|Workforce|Work|Routines|Workflows|Plugins", "the sidebar has Company, CEO, Workforce, Work, Routines, Workflows and Plugins, and no Lists (spec sections 36 and 65)");
check((await page.locator(".side-scroll .nav").nth(3).innerText()).trim().split("\n")[0] === "AI Providers" && (await page.locator(".side-scroll .nav").nth(4).innerText()).trim().split("\n")[0] === "Company Setting" && (await page.locator(".side [data-settings-row] .tab-dot[aria-label=\"a new version\"]").count()) === 1 && (await page.locator(".side .version").count()) === 1 && (await page.locator(".side > .nav, .side-foot .nav").count()) === 0
  && (await page.getByRole("button", { name: "New list" }).count()) === 0, "AI Providers and Company Setting are the last rows of Company, Company Setting has a dot when a new version is there, and the foot of the sidebar has only the version line");
await nav("Company Profile");
for (const [label, text] of [["Company name", "Kite Works"], ["Mission", "Kites for every school."], ["Vision", "A kite in every school."], ["Revenue model", "Class sets sold to schools each term."], ["About the business", "We sell kites to schools in Singapore."]]) await page.getByLabel(label, { exact: true }).fill(text);
await page.getByLabel("Company name").click();
check(await until(() => JSON.stringify(team().company) === JSON.stringify({ name: "Kite Works", mission: "Kites for every school.", vision: "A kite in every school.", revenueModel: "Class sets sold to schools each term.", about: "We sell kites to schools in Singapore." }), 4000), "the company name, mission, vision, revenue model and business are saved to the team file");
await shot("2b-company.png");
// Spec section 50: the companies and the samples are cards on the page, and the page uses the width there is.
{
  const actions = page.locator("[data-company-actions]");
  check((await page.locator("[data-company-row]").count()) === 0 && (await actions.locator("button").allInnerTexts()).map((t) => t.trim()).join("|") === "New company|Remove company"
    && await actions.locator("[data-company-remove]").isDisabled() && (await actions.locator("[data-company-remove]").locator("..").getAttribute("title")) === "The first company cannot be removed.",
    "Company Profile has New company and Remove company side by side and no list of companies; the first company cannot be removed");
  await page.locator("[data-company-new]").click();
  check(await page.getByLabel("New company", { exact: true }).isVisible() && await page.getByRole("button", { name: "Add company" }).isDisabled(), "New company opens its form right there");
  await page.locator("[data-company-new]").click();
  const samples = page.locator("[data-sample-card]");
  const shown = (await samples.allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  check(shown.length === 2 && /^Kopi Kaki Co\..*AI agents.*people.*projects.*tasks.*Open Kopi Kaki Co\. Replace this company…/.test(shown[0]) && /^Drama Mama.*AI agents/.test(shown[1]), `the samples are cards that say what is in them, and can open beside your own company: ${shown.join(" / ")}`);
  const width = async () => { const main = await page.locator("[data-company]").boundingBox(), card = await page.locator("[data-company-file] > .card").boundingBox(); return { page: main.width, card: card.width }; };
  const shut = await width();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+j" : "Control+j");
  await page.locator("aside[data-assistant]").waitFor();
  await sleep(500);
  const beside = await width();
  await shot("2b-company-assistant.png");
  await page.keyboard.press(process.platform === "darwin" ? "Meta+j" : "Control+j");
  await sleep(500);
  const again = await width();
  check(shut.card > 900 && beside.card < shut.card - 200 && Math.abs(again.card - shut.card) < 2, `the page is as wide as the window lets it be, narrower beside the assistant, and wide again when that is closed: ${JSON.stringify({ shut, beside, again })}`);
}
// The company profile file (spec section 43): out as JSON, and back in after the CEO says so.
{
  const file = path.join(dataDir, "kite-profile.json");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, file);
  await page.getByRole("button", { name: "Export company profile…" }).click();
  await page.locator("[data-company-file-message]", { hasText: "Saved to" }).waitFor();
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  check(saved.schema === "lahlah.company/1" && Object.keys(saved).join() === "schema,exportedAt,app,company"
    && JSON.stringify(saved.company) === JSON.stringify({ name: "Kite Works", mission: "Kites for every school.", vision: "A kite in every school.", revenueModel: "Class sets sold to schools each term.", about: "We sell kites to schools in Singapore." }),
    "Export company profile writes the five fields as JSON, and nothing else of the company");
  fs.writeFileSync(file, JSON.stringify({ schema: "lahlah.company/1", company: { name: "Sunrise Bakes", mission: "Bread before sunrise.", revenueModel: "Loaves sold each morning." } }));
  await page.getByRole("button", { name: "Import company profile…" }).click();
  await page.locator("[data-profile-incoming]", { hasText: "Sunrise Bakes" }).waitFor();
  check(team().company.name === "Kite Works", "an imported profile changes nothing until Replace profile is pressed");
  await page.getByRole("button", { name: "Replace profile" }).click();
  check(await until(() => JSON.stringify(team().company) === JSON.stringify({ name: "Sunrise Bakes", mission: "Bread before sunrise.", revenueModel: "Loaves sold each morning." }), 4000)
    && (await until(async () => (await page.getByLabel("Company name").inputValue()) === "Sunrise Bakes", 4000)) && (await page.getByLabel("Vision").inputValue()) === "",
    `Replace profile puts the file's profile on the page and in the team file, and a field the file lacks is emptied: ${JSON.stringify(team().company)} | ${await page.getByLabel("Company name").inputValue()} | ${await page.getByLabel("Vision").inputValue()}`);
  check((await page.locator("[data-company-switch]").innerText()).trim() === "Sunrise Bakes", "the company's name is under the wordmark of the sidebar");
  fs.writeFileSync(file, "{ not json");
  await page.getByRole("button", { name: "Import company profile…" }).click();
  await page.locator("[data-company-file-message]", { hasText: "This file is not valid JSON." }).waitFor();
  check(team().company.name === "Sunrise Bakes", "a file that is not a profile is refused with the reason");
  fs.writeFileSync(file, JSON.stringify(saved));
  await page.getByRole("button", { name: "Import company profile…" }).click();
  await page.getByRole("button", { name: "Replace profile" }).click();
  await until(() => team().company.name === "Kite Works", 4000);
  check(team().company.vision === "A kite in every school.", "the exported file brings the whole profile back");
}
await nav("Agent");
await nav("Company Profile");
check((await page.getByLabel("Vision").inputValue()) === "A kite in every school.", "the company profile is still there after leaving the screen");

// 3. Edit members: Atlas and Nova move to the stub's OpenAI-format models
const edit = async (name, change) => {
  await nav("Agent");
  await page.locator(`[data-member="${name}"] .body`).click();
  await dialog.waitFor();
  await change();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
};
await edit("Atlas", async () => {
  await dialog.getByLabel("Role").fill("Chief of Staff");
  await tab("AI Model");
  await dialog.getByLabel("Provider").selectOption("openai");
  await dialog.getByRole("button", { name: "Load models" }).click();
  await dialog.getByText("2 models loaded").waitFor();
  const offered = await dialog.locator("#model-ids option").evaluateAll((all) => all.map((o) => o.value));
  const picks = await dialog.locator('[aria-label="Model choices"] button').allInnerTexts();
  check(picks.join("|") === "GPT-6.2 Sol|GPT-6.3 Astra|GPT-6.1 Terra|GPT-6 Luna" && (await dialog.locator('input[list="model-ids"]').inputValue()) === "gpt-6.2-sol", `choosing OpenAI offers its four models and picks GPT-6.2 Sol: ${picks.join("|")}`);
  check(offered.includes("stub-small") && offered.includes("stub-large") && offered.includes("gpt-6.3-astra"), "Load models in the editor adds the provider's models to the choices");
  await dialog.getByLabel("Provider").selectOption("deepseek");
  check((await dialog.locator('[aria-label="Model choices"] button').allInnerTexts()).join("|") === "DeepSeek V4.1 Flash (1214)|DeepSeek V4 Pro" && (await dialog.locator('input[list="model-ids"]').inputValue()) === "deepseek-flash", "DeepSeek offers V4.1 Flash (deepseek-flash) first");
  await dialog.getByLabel("Provider").selectOption("openai");
  await dialog.locator('input[list="model-ids"]').fill("stub-large");
  await shot("3-member-editor.png");
});
await edit("Nova", async () => {
  await tab("AI Model");
  await dialog.getByLabel("Provider").selectOption("openai");
  await dialog.locator('input[list="model-ids"]').fill("stub-small");
});
check(member("Atlas").role === "Chief of Staff" && member("Atlas").model.provider === "openai" && member("Atlas").model.model === "stub-large" && member("Nova").model.model === "stub-small",
  "editing a member saves its role, provider and model to the team file");
await edit("Echo", async () => dialog.getByLabel("Reports to").selectOption({ label: "Nova, Market Researcher" }));
check(member("Echo").managerId === member("Nova").id, "“Reports to” in the editor changes the manager");

// 3b. Soul and memory in the editor, and an agent from a role template
await edit("Nova", async () => {
  check((await dialog.getByRole("textbox", { name: "Soul", exact: true }).inputValue()).startsWith("# Nova"), "the editor shows the agent's soul.md");
  await dialog.getByRole("textbox", { name: "Soul", exact: true }).fill("# Nova\n\nI check every number twice.");
  await tab("Memory");
  await dialog.locator("[data-memory]").getByRole("tab", { name: /^Facts/ }).click();
  await dialog.getByLabel("New memory note").fill("  The owner   prefers short reports ");
  await dialog.locator("[data-memory]").getByRole("button", { name: "Add fact" }).click();
  await dialog.locator(".memory li", { hasText: "The owner prefers short reports" }).waitFor();
});
check(member("Nova").soul === "# Nova\n\nI check every number twice." && member("Nova").memory.length === 1 && member("Nova").memory[0].text === "The owner prefers short reports",
  "the soul and a hand-written memory note are saved, and saving the editor keeps the note");
await nav("Agent");
await page.getByLabel("Add from a template").selectOption("finance");
check(await until(() => member("Ledger")?.role === "Finance Lead" && member("Ledger").managerId === member("Atlas").id && member("Ledger").soul.startsWith("# Ledger"), 4000), "“Add from a template” adds Ledger (Finance) under the coordinator");
check(JSON.stringify(member("Ledger").model) === JSON.stringify({ provider: "openai", model: "gpt-6.3-astra", effort: "" }), "an agent from a template starts on the default model");
await page.getByRole("button", { name: "Add agent" }).click();
await dialog.waitFor();
await tab("AI Model");
check((await dialog.getByLabel("Provider").inputValue()) === "openai" && (await dialog.locator('input[list="model-ids"]').inputValue()) === "gpt-6.3-astra"
  && (await dialog.locator('[aria-label="Model choices"] button[aria-pressed="true"]').innerText()) === "GPT-6.3 Astra", "a blank new agent starts on the default model");
await dialog.getByRole("button", { name: "Cancel" }).click();
await dialog.waitFor({ state: "detached" });
await page.locator('[data-member="Ledger"]').getByRole("button", { name: "Terminate" }).click();
await dialog.getByRole("button", { name: "Terminate", exact: true }).click();
await until(() => !member("Ledger"), 4000);

// 3c. Human and Agent: groups the owner makes, shown as sections and in the sidebar
check((await page.locator(".side .nav").allInnerTexts()).map((t) => t.trim().split("\n")[0]).slice(0, 23).join("|") === "Company Profile|Company Ontology|Company Memory|AI Providers|Company Setting|CEO Update|CEO Goals|CEO Appointments|CEO Calendar|CEO Notes|Prompt Library|Org Chart|Teams|Human|Agent|Projects|Tasks|Archive|Scheduled Jobs|Agentic Workflows|Connectors|Skills|Channels", "the sidebar follows the order of spec sections 65, 72 and 75: Company with AI Providers and Company Setting last, the CEO's rows with the diary, then Prompt Library, then CEO Notes, and no row Today, Workforce, Work with Archive, Routines, Workflows, Plugins");
await nav("Human");
check((await page.locator(".member").count()) === 1 && (await page.locator('[data-member="You"]').count()) === 1 && (await page.getByLabel("Group of You").count()) === 0, "Human shows only people");
const newGroup = async (name) => {
  await page.getByRole("button", { name: "New group" }).click();
  await page.getByLabel("Group name").fill(name);
  await page.getByRole("button", { name: "Save group" }).click();
  await page.locator(`[data-group="${name}"]`).waitFor();
};
await newGroup("Staff");
await newGroup("Trainers");
await page.getByLabel("Group of You").selectOption({ label: "Staff" });
check(await until(() => member("You").groupId === team().groups.find((g) => g.name === "Staff").id, 4000) && team().groups.every((g) => g.kind === "human"), "two groups are made for humans, and a person is moved into one on their row");
await page.getByRole("button", { name: "Add human to Trainers" }).click();
await dialog.getByLabel("Name").fill("Tan Wei");
await dialog.getByLabel("Role").fill("Python trainer");
check((await dialog.getByLabel("Group").locator("option:checked").innerText()) === "Trainers", "adding someone from a group starts in that group");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await page.locator('[data-group="Trainers"] [data-member="Tan Wei"]').waitFor();
await shot("3c-human.png");
await page.getByRole("button", { name: "Human groups" }).click();
check((await page.locator(".side [data-side-group]").count()) === 0 && (await page.locator("h1").innerText()) === "Human", "Human folds in the sidebar and its page stays open");
await page.reload();
await page.getByRole("button", { name: "Human groups" }).waitFor();
check((await page.locator(".side [data-side-group]").count()) === 0, "Human stays folded after a restart");
await page.getByRole("button", { name: "Human groups" }).click();
await nav("Human");
// Each heading folds with the mouse or the keyboard, and stays that way.
const headButton = (name) => page.locator(".side-head").getByRole("button", { name, exact: true });
const rows = () => page.locator(".side-scroll .nav").allInnerTexts().then((all) => all.map((t) => t.trim().split("\n")[0]));
await headButton("Routines").click();
await headButton("Company").focus();
await page.keyboard.press("Enter");
check(!(await rows()).some((t) => ["Company Setting", "AI Providers", "Company Memory", "Scheduled Jobs"].includes(t)) && (await rows()).includes("Org Chart") && (await rows()).includes("CEO Notes") && (await headButton("Routines").getAttribute("aria-expanded")) === "false" && (await headButton("Workforce").getAttribute("aria-expanded")) === "true", "a heading in the sidebar folds its rows, with the mouse and with the keyboard");
await page.waitForTimeout(250); // the arrows turn
await shot("3d-folded.png");
await page.reload();
await headButton("Company").waitFor();
check((await headButton("Company").getAttribute("aria-expanded")) === "false" && !(await rows()).includes("Scheduled Jobs") && !(await rows()).includes("Company Setting"), "folded headings stay folded after a restart");
await headButton("Company").click();
await headButton("Routines").click();
await nav("Human");
check(await page.evaluate(() => {
  const head = document.querySelector(".side-name"), icon = document.querySelector(".side-scroll .nav svg"), font = getComputedStyle(head);
  const text = document.createRange();
  text.selectNodeContents(head.firstChild);
  return font.fontSize === "15px" && font.fontWeight === "700" && Math.abs(text.getBoundingClientRect().x - icon.getBoundingClientRect().x) < 1;
}), "the headings are 15px bold and line up with the icons of the rows");
await page.locator('.side [data-side-group="Trainers"]').click();
check((await page.locator("h1").innerText()) === "Trainers" && (await page.locator(".member").count()) === 1 && (await page.locator('.nav[aria-current="page"]').innerText()) === "Trainers", "a group in the sidebar opens on its own");
await page.locator('[data-member="Tan Wei"]').getByRole("button", { name: "Remove" }).click();
await page.locator('[data-member="Tan Wei"]').getByRole("button", { name: "Press again to confirm" }).click();
await until(() => !member("Tan Wei"), 4000);
await page.locator('[data-group="Trainers"]').getByRole("button", { name: "Delete group" }).click();
await page.locator('[data-group="Trainers"]').getByRole("button", { name: "Press again to confirm" }).click();
check(await until(() => team().groups.length === 1, 4000) && (await until(async () => (await page.locator("h1").innerText()) === "Human", 4000)) && member("You").groupId, "deleting a group keeps the other one and its people");
await nav("Agent");
check((await page.locator(".member").count()) === 5 && (await page.getByLabel("Group of Atlas").count()) === 0, "Agent shows only AI agents, and human groups are not offered there");

// 3d. Scheduled Jobs: made for an agent without opening it
await nav("Scheduled Jobs");
await page.getByRole("button", { name: "New scheduled job" }).click();
await dialog.getByRole("combobox", { name: /^Agent/ }).selectOption({ label: "Nova, Market Researcher" });
await dialog.getByRole("button", { name: "Save", exact: true }).click();
check(await until(async () => /say what the agent should do/.test(await dialog.locator(".problem").innerText()), 4000), "a job with nothing to do is refused with the reason");
await dialog.getByLabel("Schedule name").fill("Morning brief");
await dialog.getByLabel("What the agent should do").fill("List today's appointments.");
await dialog.getByRole("radio", { name: "Weekly" }).click();
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
const job = page.locator('[data-job="Morning brief"]');
await job.waitFor();
check(member("Nova").schedules.length === 1 && /Nova/.test(await job.innerText()) && /Mon, Tue, Wed, Thu, Fri at 07:00/.test(await job.innerText()) && /Next run/.test(await job.innerText()), "a scheduled job is made for Nova and says when it runs next");
await shot("3d-jobs.png");
await job.getByRole("switch").click();
check(await until(() => member("Nova").schedules[0].enabled === false, 4000) && (await until(async () => /Off/.test(await job.innerText()), 4000)), "a job can be switched off from the list");
await job.getByRole("button", { name: "Edit Morning brief" }).click();
await dialog.getByRole("combobox", { name: /^Agent/ }).selectOption({ label: "Oracle, Strategy Advisor" });
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(member("Nova").schedules.length === 0 && member("Oracle").schedules.length === 1, "a job can be given to another agent");
await job.getByRole("button", { name: "Delete" }).click();
await job.getByRole("button", { name: "Press again to confirm" }).click();
check(await until(() => member("Oracle").schedules.length === 0, 4000), "a job can be deleted");

// 4. Org chart: drag to change the manager; a loop is refused
await nav("Org Chart");
await page.locator("[data-expand-all]").click();
await drag(page.locator('[data-node="Echo"]'), page.locator('[data-node="Atlas"]'));
check(await until(() => member("Echo").managerId === member("Atlas").id, 4000), "dragging Echo onto Atlas makes Echo report to Atlas");
await drag(page.locator('[data-node="Atlas"]'), page.locator('[data-node="Nova"]'));
const refusal = await until(() => page.getByRole("alert").first().innerText(), 4000);
check(/Atlas cannot report to Nova/.test(refusal || "") && member("Atlas").managerId === member("You").id, `a drag that would make a loop is refused with the reason: ${refusal}`);
await shot("4-org-chart.png");
await page.getByRole("button", { name: "Edit Echo" }).click();
await dialog.waitFor();
check(await dialog.isVisible(), "the pencil on an agent's box opens the agent");
await page.keyboard.press("Escape");
await dialog.waitFor({ state: "detached" });
await page.getByRole("button", { name: "Delete Echo" }).click();
await dialog.getByRole("button", { name: "Cancel" }).click();
check(!!member("Echo") && (await page.getByRole("button", { name: "Delete You" }).count()) === 0, "the bin on an agent's box asks first, Cancel keeps the agent, and a person's box has no bin");

// 4b. The chart is built by dragging, with as many layers as wanted
const box = (name) => page.locator(`[data-node="${name}"]`);
const plus = (name) => page.locator(`[data-add="${name}"]`);
const chip = (id) => page.locator(`[data-chip="${id}"]`);
const reportsTo = (name, manager) => until(() => member(name).managerId === (manager ? member(manager).id : null), 4000);
const layers = () => page.locator(".node").evaluateAll((all) => Math.max(...all.map((n) => { let d = 0; for (let e = n.closest("li"); e; e = e.parentElement.closest("li")) d++; return d; })));
await drag(box("Echo"), box("Nova"));
check(await reportsTo("Echo", "Nova") && (await layers()) === 4, "dropping Echo on Nova makes a fourth layer");
// Draw a line by hand, with the pointer half way, to see it on screen
const a = await plus("Echo").boundingBox(), b = await box("Forge").boundingBox();
await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
await page.mouse.down();
await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2 + 20, { steps: 8 });
await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
check(await until(() => page.locator(".draw-line line").isVisible(), 3000), "a line follows the pointer while it is dragged from the +");
await shot("4b-draw-line.png");
await page.mouse.up();
check(await reportsTo("Forge", "Echo") && (await layers()) === 5 && (await page.locator(".draw-line").count()) === 0, "drawing a line from Echo's + to Forge makes Forge report to Echo: a fifth layer");
await drag(chip("marketing"), box("Forge"));
check(await until(() => member("Muse")?.managerId === member("Forge").id, 4000) && await until(async () => (await layers()) === 6, 4000), "dropping the Marketing role on Forge adds Muse below: a sixth layer");
await drag(plus("Muse"), box("Atlas"));
const loopLine = await until(async () => { const t = await page.getByRole("alert").first().innerText().catch(() => ""); return /Atlas cannot report to Muse/.test(t) && t; }, 4000);
check(!!loopLine, `a line that would make a loop is refused with the reason: ${await page.getByRole("alert").allInnerTexts()}`);
await drag(chip("agent"), box("Muse"));
await dialog.waitFor();
check((await dialog.getByLabel("Reports to").inputValue()) === member("Muse").id, "dropping “AI agent” on Muse opens a new agent that reports to Muse");
await dialog.getByLabel("Name", { exact: true }).fill("Quill");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(await reportsTo("Quill", "Muse") && (await layers()) === 7, "saving it makes a seventh layer");
await shot("4c-seven-layers.png");
await plus("Oracle").click();
await dialog.waitFor();
const movers = await dialog.getByLabel("Someone already on the team").locator("option").allInnerTexts();
check(!movers.some((t) => /^(You|Atlas|Oracle)\b/.test(t)) && movers.some((t) => t.startsWith("Quill")), "+ offers only people who can move there");
await shot("4d-add-under.png");
await dialog.getByLabel("Someone already on the team").selectOption(member("Quill").id);
check(await reportsTo("Quill", "Oracle"), "choosing someone in the + list moves them, without dragging");
await drag(box("Quill"), page.locator(".top-drop"));
check(await reportsTo("Quill", "You") && (await page.locator(".tree > ul > li").count()) === 1, "an agent dropped on the strip reports to the CEO, who stays alone at the top");
await nav("Agent");
for (const name of ["Muse", "Quill"]) {
  await page.locator(`[data-member="${name}"]`).getByRole("button", { name: "Terminate" }).click();
  await dialog.getByRole("button", { name: "Terminate", exact: true }).click();
  await until(() => !member(name), 4000);
}
await nav("Org Chart");
await page.locator("[data-expand-all]").click();
await drag(box("Forge"), box("Atlas"));
await drag(box("Echo"), box("Atlas"));
check(await reportsTo("Forge", "Atlas") && await reportsTo("Echo", "Atlas"), "the chart is put back as it was");

// 5. Tasks: the three modes
await tasks("Live team");
await page.getByRole("radio", { name: "Kanban" }).click();
await page.locator(".board").waitFor();
check(team().mode === "hub" && (await page.locator(".column").count()) === 6 && (await page.getByLabel("Assign to").locator("option").allInnerTexts()).map((t) => t.split(",")[0]).join("|") === "Everyone|Atlas's team|Atlas|Oracle|Nova|Forge|Echo|You", "Kanban shows the board with six columns, for this task only; the picker has Everyone, the team of the org chart, every agent and every person");
const makeDefault = () => page.getByRole("button", { name: "Make this the team's default" }).click();
await makeDefault();
check(await until(() => team().mode === "kanban", 4000) && (await until(async () => (await page.getByRole("button", { name: "Make this the team's default" }).count()) === 0, 4000)), "“Make this the team's default” keeps it");
await page.getByRole("radio", { name: "A2A" }).click();
await page.getByLabel("Agent").waitFor();
await makeDefault();
check(await until(() => team().mode === "a2a", 4000) && (await page.getByLabel("Agent").locator("option").count()) === 5, "A2A mode lets the admin pick any of the five agents");
await page.getByRole("radio", { name: "Hub & Spoke" }).click();
await page.getByText("Goes to Atlas").waitFor();
await makeDefault();
check(await until(() => team().mode === "hub", 4000), "Hub & Spoke sends tasks to the coordinator");

// 6. A hub task against the stub: consent first, then the hand-off shows nested
const before = seen.length;
await page.getByLabel("What should the team do?").fill("Tell me something about sea otters");
await page.getByRole("button", { name: "Send", exact: true }).click();
const consentText = await dialog.locator("[data-consent-text]").innerText();
check(consentText === "Agents send the task, their instructions and tool results to the model provider you choose (Claude, OpenAI, DeepSeek, GLM, Kimi, MiniMax or OpenRouter) using your own API key. Nothing is sent to Tertiary Infotech."
  && seen.length === before && readJson("device.json").consent === false, "the consent question is shown before any model call");
await dialog.getByRole("button", { name: "Not now" }).click();
await page.getByText("Nothing was sent").waitFor();
check(seen.length === before && (await page.locator(".run").count()) === 0, "“Not now” sends nothing");
const bot = (name) => page.locator(`[data-bot="${name}"]`);
const bots = (name, state) => until(async () => (await bot(name).getAttribute("data-state")) === state, 8000);
check((await page.locator(".bot").count()) === 6 && (await bot("Atlas").getAttribute("data-state")) === "idle" && /Ready/.test(await page.locator("[data-headline]").innerText()), "the live team shows all six members, idle, before any task");
await shot("6a-live-ready.png");
check((await page.getByRole("radiogroup", { name: "View" }).getByRole("radio").allInnerTexts()).join("|") === "Tasks|Live team|Board|Execution|History", "Tasks has the views Tasks, Live team, Board, Execution and History");
await page.getByRole("radio", { name: "Execution" }).click();
check(await page.getByText("Nothing has run yet. Give the team a task above, and every step will show here.").isVisible(), "Execution says that nothing has run yet");
await page.getByRole("radio", { name: "Live team" }).click();
delay = 1500;
await page.getByRole("button", { name: "Send", exact: true }).click();
await dialog.getByRole("button", { name: "Agree" }).click();
check(await bots("Atlas", "thinking"), "Atlas is shown working as soon as the task is sent");
check(await bots("Nova", "thinking") && await bots("Atlas", "waiting") && /Waiting for Nova/.test(await bot("Atlas").innerText()) && (await page.locator(".wires polyline.on").count()) === 1, "Nova works, Atlas waits for Nova, and the line between them is lit");
check(await until(() => page.locator(".packet").count(), 1000) >= 1, "a note flies along the line with the task");
await shot("6b-live-working.png");
check(await bots("Atlas", "done") && await bots("Nova", "done") && /^Finished in/.test(await page.locator("[data-headline]").innerText()), "both are shown done at the end");
delay = 0;
const flowLines = async (where = page.locator(".live")) => (await where.locator(".flow b").allInnerTexts()).join("|");
check((await flowLines()) === "1. You give Atlas the task|2. Atlas asks Nova|3. Nova reports back to Atlas|4. Atlas gives you the answer" && (await page.locator('.flow[data-step="done"]').count()) === 4 && (await page.locator(".arrow.to-right").count()) === 2 && (await page.locator(".arrow.to-left").count()) === 2, `the flow shows the task going out and each answer coming back: ${await flowLines()}`);
check((await page.locator(".wires polyline.back").count()) === 1, "the line to Nova now points back to Atlas");
check(/Summary from the team/.test(await page.locator("[data-answer] .output").innerText()), "the steps are all completed and the answer is shown");
await sleep(1300);
await shot("6c-live-done.png");
await bot("Nova").click();
check(/^Sea otters hold hands/.test(await page.locator("[data-answer] .output").innerText()), "clicking Nova shows what Nova wrote");
check((await page.locator(".log li").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").replace(/^[\d:]+( [AP]M)? /i, "")).join("|") === "You gave the task to Atlas|Atlas asked Nova: Find one fact about sea otters.|Nova reported back to Atlas|Atlas gave you the answer", `the activity tells the story in order: ${(await page.locator(".log li").allInnerTexts()).join("|").replace(/\s+/g, " ")}`);
await page.getByRole("radio", { name: "History" }).click();
const top = page.locator(".runs > .run").first();
await top.locator("> .run-body > [data-output]").waitFor();
const hubOutput = await top.locator("> .run-body > [data-output]").innerText();
check(hubOutput === "Summary from the team: Sea otters hold hands while they sleep so they do not drift apart.", `the coordinator's answer uses its report's result: ${hubOutput}`);
check(/3\. Nova reports back to Atlas/.test(await flowLines(top)), "History shows the same flow for a past task");
check(await top.locator(".flow").evaluateAll((all) => all.length === 4 && all.every((f, i) => getComputedStyle(f).position !== "fixed" && (i === 0 || f.getBoundingClientRect().y > all[i - 1].getBoundingClientRect().y))), "the four steps of the flow are under each other");
await shot("6-history.png");
await top.getByText("Every step in detail").click();
const child = top.locator("> .run-body > .raw > .run-body > .children > .run");
check((await child.count()) === 1 && /Nova/.test(await child.locator("summary").innerText()) && /Hand-off/.test(await child.locator("summary").innerText())
  && /Sea otters hold hands/.test(await child.locator("[data-output]").innerText()), "Nova's run is nested under Atlas's run as a hand-off");
check(/Delegated to Nova/.test(await top.locator("> .run-body > .raw > .run-body > .steps").innerText()), "the hand-off is listed as a step");
const chat = seen.filter((r) => r.path === "/v1/chat/completions");
check(chat.length === 3 && chat.every((r) => r.headers.authorization === `Bearer ${OPENAI_KEY}`) && chat[0].body.model === "stub-large" && chat[1].body.model === "stub-small"
  && chat[0].body.tools.some((t) => t.function.name === "delegate_task") && !chat[1].body.tools.some((t) => t.function.name === "delegate_task"),
  "the stub saw three model calls with the dummy key: Atlas, Nova, Atlas");
check(chat[0].body.messages[0].content.includes("Your direct reports: Oracle (Strategy Advisor), Nova (Market Researcher), Forge (Product Developer), Echo (Customer Service Lead)"), "the system prompt lists the coordinator's direct reports");
const novaPrompt = chat[1].body.messages[0].content;
check(novaPrompt.includes("## About the company\nWe sell kites to schools in Singapore.") && novaPrompt.includes("## Your soul\n# Nova\n\nI check every number twice.") && /## Your memory\n[^\n]+\n- \d{4}-\d\d-\d\d: The owner prefers short reports/.test(novaPrompt)
  && chat[1].body.tools.some((t) => t.function.name === "remember"), "an agent's prompt carries the business profile, its soul and its memory, and it has the remember tool");
await shot("6-hub-run.png");
await top.getByRole("button", { name: "Report a problem with this answer" }).last().click();
const reported = await until(async () => (await app.evaluate(() => globalThis.__links)).at(-1), 4000);
const runs = (await until(() => readJson("runs.json").length === 2 && readJson("runs.json"), 5000)) || [];
check(typeof reported === "string" && reported.startsWith("https://www.tertiaryinfotech.com/contact-us?") && runs.some((r) => reported.includes(r.id)), `“Report a problem” opens the feedback page with the run id: ${reported}`);

// 7. Kanban: a card is triaged by the coordinator, done by its assignee, and moved by drag
await page.getByRole("radio", { name: "Kanban" }).click();
await page.getByLabel("What should the team do?").fill("Research the otter market");
await page.getByRole("button", { name: "Add card" }).click();
await page.locator(".kcard", { hasText: "Research the otter market" }).waitFor();
check(await page.locator(".board").isVisible(), "Kanban still opens on its board");
check(team().cards.length === 1 && team().cards[0].createdBy === "admin" && team().mode === "hub", "the task became a card, and the company stays in Hub & Spoke");
const reviewed = await until(() => team().cards[0].status === "review" && team().cards[0], 45000);
check(reviewed && reviewed.assigneeId === member("Nova").id && /Sea otters hold hands/.test(reviewed.result) && reviewed.comments.some((c) => c.text === "Nova should research this."),
  `the dispatcher triaged the card to Nova, ran it and left it in Review (status ${team().cards[0].status})`);
await page.locator('[data-status="review"] .kcard').waitFor();
await shot("7-kanban.png");
await drag(page.locator('[data-status="review"] .kcard'), page.locator('[data-status="done"]'));
check(await until(() => team().cards[0].status === "done", 4000), "dragging the card to Done moves it");
await page.locator('[data-status="done"] .kcard').click();
await dialog.getByRole("button", { name: "Report a problem with this answer" }).click();
const cardReport = await until(async () => { const last = (await app.evaluate(() => globalThis.__links)).at(-1); return last !== reported && last; }, 4000) || "";
check(readJson("runs.json").some((r) => r.origin === "card" && r.memberId === member("Nova").id && cardReport.endsWith(`run=${r.id}`)), "a card's result can be reported with the id of the run that wrote it");
await dialog.getByLabel("Add a comment").fill("Thanks, filed.");
await dialog.getByRole("button", { name: "Comment", exact: true }).click();
await dialog.getByText("Thanks, filed.").waitFor();
await dialog.getByLabel("Status").selectOption("blocked");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(team().cards[0].status === "blocked" && team().cards[0].comments.at(-1).by === "admin", "the card editor comments on a card and changes its status");

// 8. A2A: Echo is still on Claude, which goes through the Anthropic SDK to the stub
await page.getByRole("radio", { name: "A2A" }).click();
await page.getByLabel("Agent").selectOption({ label: "Echo, Customer Service Lead" });
await page.getByLabel("What should the team do?").fill("Write a line about otters");
delay = 2000;
await page.getByRole("button", { name: "Send", exact: true }).click();
check(await page.locator(".live").waitFor().then(() => true), "sending a task goes to the live team");
await page.getByRole("radio", { name: "Execution" }).click();
await page.getByRole("radio", { name: "Running" }).click();
const logLines = async () => (await page.locator(".ex-line").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
const live = (await until(async () => (await logLines()).length && logLines(), 1500)) || [];
check(live.length === 1 && /^\d\d:\d\d:\d\d Echo Started Assigned to Everyone · Write a line about otters$/.test(live[0]), `Execution shows a running task: ${live.join("|")}`);
const faceIn = (where) => where.locator("[data-avatar]").first().getAttribute("data-avatar");
const autoRobot = (name) => `robot-${(team().members.findIndex((m) => m.name === name) % 12) + 1}`;
/** A row of the Executions table, read as History writes a task's facts. */
const exFacts = async (row) => {
  const cell = async (k) => (await row.locator(`[data-${k}]`).innerText()).trim();
  const ended = await cell("ended");
  return `Assigned to ${(await cell("who")).split(" · ")[0]} · Started ${await cell("started")} · ${/^Waiting/.test(ended) ? ended : ended && ended !== "…" ? `Ended ${ended}` : await cell("pill")} · ${await cell("duration")}`;
};
const facts = async (box) => (await box.locator("[data-facts]").innerText()).replace(/\s+/g, " ").trim();
check(/^Assigned to Everyone · Started \d\d:\d\d · Running · \d+ s$/.test(await exFacts(page.locator(".ex-task"))), "with who it was assigned to, its start and the time so far");
await shot("9-execution-running.png");
await page.getByRole("radio", { name: /^All/ }).click();
check(await until(async () => /Echo Finished Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s · Whiskers on the tide\.$/.test((await logLines())[0]), 8000), "and follows it live, newest first");
delay = 0;
await page.getByRole("radio", { name: "History" }).click();
const a2a = page.locator(".runs > .run", { hasText: "Write a line about otters" });
await a2a.locator("> .run-body > [data-output]").waitFor();
const claudeCall = seen.find((r) => r.method === "POST" && r.path.startsWith("/anthropic/v1/messages"));
check((await a2a.locator("> .run-body > [data-output]").innerText()) === "Whiskers on the tide." && claudeCall?.body.model === "claude-haiku-5-5" && !("fallbacks" in claudeCall.body)
  && claudeCall.body.tools.some((t) => t.name === "send_message")
  && [claudeCall.headers.authorization, claudeCall.headers["x-api-key"]].some((h) => h?.includes(CLAUDE_KEY)),
  "an A2A task to Echo reaches the Claude-format stub on Claude Haiku 5.5, without the fallback fields Haiku does not take, and with the message tool");

// 9. History of every task, and back to the live team on a past one
check((await page.locator("nav").getByRole("button", { name: "Runs" }).count()) === 0, "Runs is part of Tasks, not a page of its own");
await until(async () => (await page.locator(".runs > .run").count()) === 4, 5000);
const listed = await page.locator(".runs > .run").count();
check(listed === 4, `History lists the four top-level runs (hub, triage, card, A2A): ${listed}`);
await page.locator(".runs > .run").last().locator("> summary").click();
await page.locator(".runs > .run").last().getByRole("button", { name: "Show on the live team" }).click();
check(await until(async () => /Atlas asks Nova/.test(await flowLines()), 4000), "a past task can be shown on the live team");

// 9a. The execution log
await page.getByRole("radio", { name: "History" }).click();
await page.locator(".runs > .run").last().locator("> summary").click();
await page.locator(".runs > .run").last().getByRole("button", { name: "Show its log" }).click();
const story = (await logLines()).map((t) => t.slice(9));
check(/Research|otter/i.test(await page.getByLabel("Task").locator("option:checked").innerText()) && story.map((t) => t.split(" ").slice(0, 2).join(" ")).join("|") === "Atlas Finished|Atlas Hand-off|Nova Finished|Nova Started|Atlas Started", `“Show its log” opens one task's log, the hand-off's run included: ${story.join("|")}`);
check(/^Assigned to Everyone · Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s$/.test(await exFacts(page.locator(".ex-task.open"))), "above it are who the task was assigned to, its start, end and duration");
check((await page.locator(".ex-day h2").allInnerTexts()).join("|") === "Today", "the log has a heading for the day");
// The task as a row of the table, opened to its steps (spec section 22).
const exRow = page.locator(".ex-task.open");
const boxes = page.locator(".ex-detail .ex-box");
check((await page.locator(".ex-table thead th").allInnerTexts()).join("|") === "Status|Task|Started|Ended|Duration|Steps" && (await exRow.locator("[data-pill]").innerText()) === "Completed" && (await exRow.locator("[data-step-line]").innerText()) === "All steps done"
  && (await exRow.locator(".ex-marks i").count()) === 4 && (await exRow.locator(".ex-marks i.done").count()) === 4 && (await faceIn(exRow)) === autoRobot("Atlas"), "Executions is a table: the status as a pill, who took the task with its avatar, and its steps as marks with one line under them");
check((await boxes.evaluateAll((all) => all.map((b) => `${b.querySelector(".ex-n").textContent} ${b.dataset.step} ${b.dataset.state}`).join("|"))) === "1 Task comes in done|2 Asked Nova done|3 Nova answered done|4 Final answer done"
  && (await page.locator(".ex-detail .ex-arrow").count()) === 3 && /Completed[\s\S]*\d\d:\d\d/.test(await boxes.nth(2).innerText()) && /No tools/.test(await boxes.nth(2).innerText())
  && (await faceIn(boxes.nth(2))) === autoRobot("Nova"), `the open row shows its steps as numbered boxes joined by arrows, each with who did it, its state, its time and its tools: ${(await boxes.nth(3).innerText()).replace(/\s+/g, " ")}`);
await boxes.nth(2).click();
check(/Nova was asked\s+Find one fact about sea otters\.\s+and answered\s+Sea otters hold hands/.test(await page.locator("[data-said]").innerText()), "a click on a box shows what that agent was asked and what it answered");
await shot("25-execution-steps.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("25-execution-steps-dark.png");
await page.emulateMedia({ colorScheme: "light" });
const showCount = async (id) => Number((await page.locator(`[role="radiogroup"][aria-label="Show"] [data-show="${id}"] .count`).innerText()).replace(/[()]/g, ""));
check((await showCount("all")) === (await page.locator(".ex-task").count()) && (await showCount("all")) === (await showCount("running")) + (await showCount("completed")) + (await showCount("failed")), "above the table are All, Running, Completed and Failed with their counts");
await page.getByLabel("Search executions").fill("zebra crossing");
check(await until(async () => (await page.locator(".ex-task").count()) === 1 && (await page.locator(".ex-task.open").count()) === 1, 4000), "the search narrows the table, and keeps the task that is open");
await page.getByLabel("Search executions").fill("");
await page.locator(".ex-line").first().focus();
await page.keyboard.press("Enter");
check((await page.locator(".ex-line").first().getAttribute("aria-expanded")) === "true" && /Summary from the team: Sea otters hold hands/.test(await page.locator(".ex-full").innerText()), "Enter on a line opens its full text");
await shot("9-execution-task.png");
await page.getByLabel("Who").selectOption({ label: "Nova" });
check((await logLines()).length === 2, "the log can show one agent");
await page.evaluate(() => { navigator.clipboard.writeText = async (t) => void (window.__copied = t); });
await page.getByRole("button", { name: "Copy log" }).click();
check(await until(() => page.evaluate(() => window.__copied), 3000).then((t) => /^\d{4}-\d\d-\d\d [\d:]{8}  Nova  Finished  Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s · Sea otters hold hands.*\n[\d :-]{19}  Nova  Started  /.test(t)), "Copy log copies the lines shown as plain text");
await page.getByRole("radio", { name: "Failed" }).click();
check(await page.getByText("Nothing matches.").isVisible() && await page.getByRole("button", { name: "Copy log" }).isDisabled(), "the log says when nothing matches");
await page.getByRole("radio", { name: /^All/ }).click();
await page.getByLabel("Task").selectOption({ label: "All tasks" });
await page.getByLabel("Who").selectOption({ label: "Everyone" });
check((await page.getByLabel("Task").locator("option").count()) === 5 && (await logLines()).length > 9, "All tasks and Everyone show every event");
await page.locator(".ex-line").nth(3).click();
await shot("9-execution.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("9-execution-dark.png");
await page.emulateMedia({ colorScheme: "light" });

// 10. Connectors: Test against a local MCP server that needs no sign-in
const notes = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const send = (status, result, headers = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(result === undefined ? "" : JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
    };
    if (body.method === "initialize") return send(200, { protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "notes", version: "1" } }, { "Mcp-Session-Id": "notes-1" });
    if (body.method === "tools/list") return send(200, { tools: [{ name: "search", description: "Search the notes", inputSchema: { type: "object", properties: { q: { type: "string" } } } }] });
    if (body.method === "tools/call") return send(200, { content: [{ type: "text", text: "nothing found" }] });
    return send(202);
  });
});
await new Promise((r) => notes.listen(0, "127.0.0.1", r));
const notesUrl = `http://127.0.0.1:${notes.address().port}/mcp`;
await nav("Connectors");
check(await page.evaluate(() => { const top = [...document.querySelectorAll(".gallery.cards > li")].slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().top)); return top.length === 4 && top[0] === top[1] && top[1] === top[2] && top[3] > top[2]; }), "connectors ready to connect are cards, three in a row");
const gallery = (name) => page.locator(`[data-gallery="${name}"]`);
check((await page.locator("[data-gallery]").evaluateAll((all) => all.map((x) => x.dataset.gallery).join("|"))) === "Gmail|Google Calendar|Google Drive|Microsoft 365|Microsoft Outlook|Microsoft SharePoint|Resend|LahLah Post|LahLah Card|LahLah Voice|Linear|Jira|ClickUp|Asana|Todoist|Notion|Airtable|Confluence|Box|Dropbox|PandaDoc|Canva|Higgsfield|LahLah Drama|LahLah Video|Stripe|Shopify|Plaid|Firecrawl|Exa|Tavily|Apify|Context7|Hugging Face|GitHub|Neon|Supabase|REA|Notion with a token|own"
  && (await page.locator("[data-gallery-group] h3").allInnerTexts()).join("|") === "Google|Microsoft|Communication|Productivity|Documents and files|Design|Payments|Research and web|Developer and data|Other" && (await page.locator('[data-gallery="LahLah Voice"] button').innerText()) === "Download"
  && await page.getByRole("button", { name: "Add connector" }).isVisible() && await page.getByRole("button", { name: "Add your own" }).isVisible(), "an empty Connectors page offers the ready-made connectors, Add connector and Add your own");
await shot("10-connectors-empty.png");
await gallery("Apify").scrollIntoViewIfNeeded();
check(/^Connect$/m.test(await gallery("Neon").innerText()) && /Works without a key/.test(await gallery("Exa").innerText()), "the five connectors TIA LahLah OPC also offers are ready to connect: Exa, LahLah Post, Neon, Supabase, Apify");
await shot("10-connectors-more.png");
await gallery("Gmail").scrollIntoViewIfNeeded();
await page.getByRole("button", { name: "Add your own" }).click();
await dialog.getByLabel("Name").fill("Shop notes");
await dialog.getByLabel("Server URL").fill(notesUrl);
await dialog.getByRole("button", { name: "Test", exact: true }).click();
const tested = await until(async () => {
  const text = await dialog.locator("[data-test-result]").innerText();
  return text !== "Connecting…" && text;
}, 40000);
console.log(`      connector test said: ${tested}`);
check(/^Connected\. 1 tool/.test(tested || ""), "Test connects to a server that needs no sign-in and lists its tools");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(team().connectors.length === 1 && team().connectors[0].url === notesUrl, "the connector is saved in the team file");
await shot("10-connectors.png");

// 10a. A connector that needs a sign-in, against a local service. The browser is this script, following the recorded link.
const service = await signInServer();
const lastLink = () => app.evaluate(() => globalThis.__links.at(-1) ?? "");
const testResult = (text) => until(async () => (await dialog.locator("[data-test-result]").innerText()).includes(text), 8000);
await page.getByRole("button", { name: "Add connector" }).click();
await dialog.getByLabel("Name").fill("Team notes");
await dialog.getByLabel("Server URL").fill(`${service.url}/mcp`);
await dialog.getByRole("button", { name: "Test", exact: true }).click();
check(await testResult("This service needs you to sign in.") && await dialog.getByRole("button", { name: "Sign in", exact: true }).isVisible(), "Test says in plain words that the service needs a sign-in, and offers it");
await shot("10c-needs-sign-in.png");
await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
check(await testResult("Waiting for your browser…") && await until(async () => (await lastLink()).startsWith(`${service.url}/authorize?`), 8000), "Sign in opens the service's page in the browser and waits");
await shot("10d-waiting.png");
await dialog.getByRole("button", { name: "Cancel sign-in" }).click();
check(await testResult("The sign-in was cancelled."), "the wait can be cancelled");
await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
await dialog.waitFor({ state: "detached" });
const notesRow = page.locator('[data-connector="Team notes"]');
const oldLink = await lastLink();
await notesRow.getByRole("button", { name: "Sign in", exact: true }).click();
await until(async () => (await lastLink()) !== oldLink, 8000);
const back = await fetch(await lastLink());
check(back.ok && /You can close this tab/.test(await back.text()), "the browser comes back to a short page that says the tab can be closed");
check(await until(async () => /Connected\. 1 tool: search/.test(await notesRow.innerText()) && /Signed in/.test(await notesRow.locator(".title").innerText()), 8000), "the row says Signed in, and the tools are read with the sign-in");
await shot("10e-signed-in.png");
service.expire();
await notesRow.getByRole("button", { name: "Test", exact: true }).click();
check(await until(() => service.seen.filter((x) => x.form.grant_type === "refresh_token").length === 1, 8000) && await until(async () => /Connected/.test(await notesRow.innerText()), 8000), "a sign-in that ran out is renewed without asking");
const grantText = service.seen.map((x) => x.authorization.replace("Bearer ", "")).filter(Boolean).concat(service.seen.map((x) => x.form.refresh_token).filter(Boolean));
const seenByWindow = JSON.stringify(await page.evaluate(() => window.workforce.state())) + (await page.content());
const dataFiles = fs.readdirSync(dataDir).filter((f) => f.endsWith(".json")).map((f) => fs.readFileSync(path.join(dataDir, f), "utf8")).join("\n");
check(grantText.length > 3 && !grantText.some((t) => seenByWindow.includes(t) || dataFiles.includes(t) || output.includes(t)), "no part of the sign-in reaches the window, a data file in plain text, or the log");
await notesRow.getByRole("button", { name: "Edit Team notes" }).click();
check(await dialog.locator(".tag", { hasText: "Signed in" }).isVisible(), "the editor shows the sign-in too");
await shot("10f-editor-signed-in.png");
await dialog.getByRole("button", { name: "Sign out" }).click();
check(await until(async () => !(await page.evaluate(() => window.workforce.state())).secrets.some((n) => n.startsWith("signin:")), 4000), "Sign out forgets the sign-in");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await notesRow.getByRole("button", { name: "Delete" }).click();
await notesRow.getByRole("button").last().click();
check(await until(() => team().connectors.length === 1, 4000), "the connector is deleted again");
await service.close();

// 10b. The gallery's other kinds. Nothing here reaches Google, GitHub or a real program.
await page.getByRole("button", { name: "Connect Gmail" }).click();
check(/Desktop app[^]*AI-powered agent/.test(await dialog.innerText()) && await dialog.getByLabel("Client ID").isVisible() && (await dialog.getByLabel("Bearer token").count()) === 0, "Gmail explains the Google client and asks for its ID and secret");
await dialog.getByRole("button", { name: "Test", exact: true }).click();
check(await testResult("This service needs you to sign in."), "Gmail does not say Connected before a sign-in");
await shot("10g-google.png");
await dialog.getByLabel("Client ID").fill("not-a-client");
await dialog.getByLabel("Client secret").fill("x");
await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
check(await until(async () => /client ID ends in/.test(await dialog.locator("footer").innerText()), 4000), "a wrong client ID is refused with the reason");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(/Finish/.test(await gallery("Gmail").innerText()), "one that is added but not signed in says Finish, not Connected");
const deleteRow = async (name) => {
  const row = page.locator(`[data-connector="${name}"]`);
  await row.getByRole("button", { name: "Delete" }).click();
  await row.getByRole("button").last().click();
  await row.waitFor({ state: "detached" });
};
await deleteRow("Gmail");
// A connected card of Ready to connect can be pressed again: to change the key, or to disconnect.
{
  await page.getByRole("button", { name: "Connect Firecrawl" }).click();
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  const card = gallery("Firecrawl");
  await card.getByText("Connected", { exact: true }).waitFor();
  await card.getByRole("button", { name: "Change Firecrawl" }).click();
  await dialog.waitFor();
  check((await dialog.getByLabel("Name", { exact: true }).inputValue()) === "Firecrawl", "a connected card has Change…, which opens the connector again for a new API key");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  await card.getByRole("button", { name: "Disconnect" }).click();
  await card.getByRole("button", { name: "Press again to confirm" }).click();
  await page.getByRole("button", { name: "Connect Firecrawl" }).waitFor();
  check(!team().connectors.some((c) => c.name === "Firecrawl"), "and Disconnect, which removes it after a second press");
}
await page.getByRole("button", { name: "Connect GitHub" }).click();
await dialog.getByRole("button", { name: "Create a token on GitHub" }).click();
check(await until(async () => (await lastLink()) === "https://github.com/settings/personal-access-tokens/new", 4000) && await dialog.getByLabel("Token", { exact: true }).last().isVisible(), "GitHub asks for a token and links to the page that makes one");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });
// A service that works without a key takes an optional one, and one that needs a sign-in offers it. Neither is called here.
await page.getByRole("button", { name: "Connect Firecrawl" }).click();
await dialog.getByRole("button", { name: "Get a Firecrawl API key" }).click();
check(await until(async () => (await lastLink()) === "https://www.firecrawl.dev/app/api-keys", 4000) && (await dialog.getByLabel("Server URL").inputValue()) === "https://mcp.firecrawl.dev/v2/mcp"
  && await dialog.getByLabel("Bearer token (optional)").last().isVisible() && (await dialog.getByRole("button", { name: "Sign in", exact: true }).count()) === 0, "Firecrawl needs no key: a token is optional, with a link to the page that makes one");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await page.getByRole("button", { name: "Connect Notion", exact: true }).click();
check((await dialog.getByLabel("Server URL").inputValue()) === "https://mcp.notion.com/mcp" && await dialog.getByRole("button", { name: "Sign in", exact: true }).isVisible() && team().connectors.length === 1, "Notion offers the sign-in in the browser, and nothing is saved before it");
await shot("10h-sign-in.png");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await page.getByRole("button", { name: "Connect REA" }).click();
check((await dialog.getByLabel("Command").inputValue()) === "REA_GHIDRA_STARTUP_TIMEOUT_MS=900000 npx -y rea-agents@6.7.0 mcp" && team().connectors.length === 1, "a program shows its command before anything is saved or started");
await shot("10h-program.png");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await page.getByRole("button", { name: "Connect Notion with a token" }).click();
check((await dialog.getByLabel("Command").inputValue()) === "npx -y @notionhq/notion-mcp-server" && (await dialog.getByLabel(/^Keys and settings/).inputValue()) === "NOTION_TOKEN="
  && /Make an internal integration in Notion/.test(await dialog.locator("[data-connector-note]").innerText()) && team().connectors.length === 1, "Notion with a token shows its command, the key to fill in and how to make the token, and saves nothing yet");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });

// 10c. A program of one's own, and a change that waits for a yes
await page.getByRole("button", { name: "Add your own" }).click();
await dialog.getByRole("radio", { name: /^On this (PC|Mac)$/ }).click();
await dialog.getByLabel("Name").fill("My room");
await dialog.getByLabel("Command").fill(`"${process.execPath}" "${path.join(root, "tests", "programStub.mjs")}"`);
await dialog.getByRole("button", { name: "Test", exact: true }).click();
check(await testResult("Connected. 2 tools: look, change"), "Test starts a program on this computer and lists its tools");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(!fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8").includes("programStub") && Object.values(readJson("device.json").programs)[0].includes("programStub"), "the command is kept on this computer, not in the team file");
/** Puts something on the open agent's allow list (spec section 56). `what` is "tools" or "skills". */
const allow = async (what, name) => {
  const add = dialog.locator(`[data-add-${what}]`);
  if ((await add.getAttribute("open")) === null) await add.locator("> summary").click();
  await add.locator(`[data-add="${name}"]`).getByRole("button").click();
};
await edit("Nova", async () => { await tab("Tools & Skills"); await allow("tools", "My room"); });
await nav("CEO Appointments");
const paint = async () => (await page.evaluate((id) => window.workforce.run(id, "Paint the room"), member("Nova").id)).value;
const runOf = async (id) => (await page.evaluate(() => window.workforce.state())).runs.find((x) => x.id === id);
let painted = await paint();
const question = page.locator("[data-ask]");
await question.waitFor();
check(/Nova wants to use My room/.test(await question.innerText()) && /warm white/.test(await question.innerText()) && (await runOf(painted)).status === "running", "a change waits for a yes on any page, and shows exactly what would be sent");
await shot("10i-ask.png");
await question.getByRole("button", { name: "No", exact: true }).click();
check(await until(async () => /said no/.test((await runOf(painted)).output) && (await question.count()) === 0, 8000), "No: nothing is done, and the agent is told");
painted = await paint();
await question.getByRole("button", { name: "Always allow this tool" }).click();
check(await until(async () => /change done/.test((await runOf(painted)).output), 8000), "Always allow: it is done");
painted = await paint();
check(await until(async () => /change done/.test((await runOf(painted)).output), 8000) && (await question.count()) === 0, "and it is not asked again");
await nav("Connectors");
await page.getByRole("button", { name: "Edit My room" }).click();
check(/Runs without asking you: change/.test(await dialog.locator("[data-allowed]").innerText()), "the connector shows what runs without asking");
await shot("10j-allowed.png");
await dialog.getByRole("button", { name: "Ask me again" }).click();
check(await until(() => Object.keys(readJson("device.json").allowedTools).length === 0, 4000), "and it can be taken back");
await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await deleteRow("My room");
check(await until(() => Object.keys(readJson("device.json").programs).length === 0 && team().connectors.length === 1, 4000), "deleting it forgets the command");

// 10d. Each agent has its own tools, and its own account (spec section 54). The Microsoft program is the stand-in of
// tests/programStub.mjs: the real one is never started, and nobody signs in anywhere.
await nav("Agent");
await page.locator('[data-member="Nova"] .body').click();
await dialog.waitFor();
// Spec section 70: the badge on the card and in Profile.
const novaBadge = team().members.find((m) => m.name === "Nova").badge;
check(/^A\d{4}$/.test(novaBadge) && (await page.locator(`[data-member="Nova"] [data-badge="${novaBadge}"]`).count()) === 1 && (await dialog.locator(`[data-badge="${novaBadge}"]`).innerText()).includes("Badge ID"), `Nova's badge ${novaBadge} is on its card and in its Profile`);
await tab("Tools & Skills");
check(await dialog.getByRole("switch", { name: "Use the connectors of its AI account" }).isChecked(), "the switch for the AI account's connectors is on");
const toolsBox = dialog.locator("[data-tools]"), skillsBox = dialog.locator("[data-skills]");
await toolsBox.locator("[data-add-tools] > summary").click();
check((await toolsBox.locator("[data-add]").evaluateAll((all) => { const names = all.map((x) => x.dataset.add); return names.slice(names.indexOf("Gmail")).slice(0, 4).join("|"); })) === "Gmail|Resend|Microsoft Outlook|Google Calendar"
  && /Ready to add/.test(await toolsBox.innerText()), "the member editor offers every ready-made connector the company does not have yet, email first");
await allow("tools", "Microsoft Outlook");
const outlook = await until(() => team().connectors.find((c) => c.name === "Microsoft Outlook"), 6000);
const outlookTool = toolsBox.locator('[data-allowed="Microsoft Outlook"]');
check(outlook?.url === "mac://outlook" && /ms-365-mcp-server@0\.209\.1 --preset outlook$/.test(readJson("device.json").programs[outlook.id]) && await outlookTool.getByRole("switch").first().isChecked()
  && (await toolsBox.locator('[data-add="Microsoft Outlook"]').count()) === 0, "adding one gives it to the company's connectors at once, with its command, and to this agent, switched on");
await page.evaluate(([id, command]) => window.workforce.setProgram(id, command), [outlook.id, `"${process.execPath}" "${path.join(root, "tests", "programStub.mjs")}" signin`]);
const ownAccount = outlookTool.locator("[data-account]");
check(/Not connected yet\. Connect it under Plugins ▸ Connectors, or choose Its own\./.test(await ownAccount.innerText()) && await ownAccount.getByRole("radio", { name: "The company's" }).isChecked(), "under a connector that is on stands its account: the company's, which is not connected yet");
await ownAccount.getByRole("radio", { name: "Its own" }).click();
await ownAccount.getByRole("button", { name: "Sign in", exact: true }).click();
const ownNote = (text) => until(async () => (await ownAccount.locator("[data-account-note]").innerText()).includes(text), 20000);
check(await ownNote("Type the account's name first"), "an account of its own needs a name before a sign-in");
await ownAccount.getByLabel("Microsoft Outlook account").fill("sales@kopi.example");
await ownAccount.getByRole("button", { name: "Sign in", exact: true }).click();
check(await ownNote("Open https://login.microsoft.com/device and type the code C3DMCHRKJ. Then press Check.") && (await app.evaluate(() => globalThis.__links)).includes("https://login.microsoft.com/device"),
  "Sign in shows the link and the code the program gave, and opens the link");
const novaId = member("Nova").id;
check(member("Nova").accounts?.[outlook.id] === "sales@kopi.example" && member("Nova").connectorIds.includes(outlook.id), "the account's name is saved with the sign-in, in the team file");
await ownAccount.getByRole("button", { name: "Check", exact: true }).click();
check(await ownNote("Nobody is signed in yet."), "Check says when nobody is signed in yet");
// As the Microsoft page does once the code is typed. First somebody else signs in.
const cacheFile = path.join(dataDir, "connector-accounts", outlook.id, novaId, "token-cache.json");
fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
fs.writeFileSync(cacheFile, JSON.stringify({ user: "finance@kopi.example" }));
await ownAccount.getByRole("button", { name: "Check", exact: true }).click();
check(await ownNote("Signed in as finance@kopi.example, but this account is sales@kopi.example.") && !fs.existsSync(cacheFile), "a sign-in as another address is not kept");
fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
fs.writeFileSync(cacheFile, JSON.stringify({ user: "sales@kopi.example" }));
await ownAccount.getByRole("button", { name: "Check", exact: true }).click();
check(await ownNote("Signed in as sales@kopi.example.") && await until(async () => (await ownAccount.locator("[data-account-state]").innerText()) === "Signed in", 6000), "the right address is kept, and the account says Signed in");
check((await page.evaluate(() => window.workforce.state())).secrets.includes(`signin:${outlook.id}:${novaId}`) && !/token-cache|C3DMCHRKJ/.test(fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8")), "the sign-in is kept on this computer for this agent and this connector, not in the team file");
await ownAccount.scrollIntoViewIfNeeded();
await shot("10k-own-account.png");
// Skills: everything in the library stands here too.
await skillsBox.locator("[data-add-skills] > summary").click();
const librarySkill = await skillsBox.locator("h3 ~ [data-add]").first().getAttribute("data-add");
check(/From the library/.test(await skillsBox.innerText()) && !!librarySkill, "Skills offers the skills of the library the company does not have yet");
await allow("skills", librarySkill);
check(await until(() => team().skills.some((x) => x.name === librarySkill && x.source === "library"), 6000) && await until(() => skillsBox.getByRole("switch", { name: librarySkill, exact: true }).isChecked(), 6000),
  "adding one gives it to the company's skills at once and gives it to this agent");
await skillsBox.scrollIntoViewIfNeeded();
await shot("10l-skills-from-library.png");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
const added = team().skills.find((x) => x.name === librarySkill);
check(member("Nova").skillIds.includes(added.id) && member("Nova").accounts?.[outlook.id] === "sales@kopi.example", "saving the agent keeps its skills, its tools and its account");
await nav("Connectors");
const outlookRow = page.locator('[data-connector="Microsoft Outlook"]');
check(/1 agent with its own account/.test(await outlookRow.locator("[data-own-accounts]").innerText()) && await outlookRow.getByRole("button", { name: "Sign in", exact: true }).isVisible() && !/Signed in/.test(await outlookRow.locator(".title").innerText()),
  "the Connectors page says how many agents have their own account, and the company itself is still not signed in");
// The company's account again: the entry, its sign-in and its files go.
// Switched off, it keeps its place and its account; taken off the list, the account would go.
await edit("Nova", async () => { await tab("Tools & Skills"); await dialog.getByRole("switch", { name: "Microsoft Outlook" }).click(); });
check(await until(() => member("Nova").switchedOff?.connectorIds?.[0] === outlook.id, 4000) && !member("Nova").connectorIds.includes(outlook.id) && member("Nova").accounts?.[outlook.id] === "sales@kopi.example" && fs.existsSync(cacheFile),
  "a tool switched off stays on the agent's allow list with its account, and the agent does not have it");
await edit("Nova", async () => {
  await tab("Tools & Skills");
  check((await dialog.locator('[data-allowed="Microsoft Outlook"] [data-account]').count()) === 0 && !(await dialog.getByRole("switch", { name: "Microsoft Outlook" }).isChecked()), "and its row says it is off");
  await dialog.locator("[data-tools]").scrollIntoViewIfNeeded();
  await shot("10m-allow-list.png");
  await dialog.getByRole("switch", { name: "Microsoft Outlook" }).click();
});
check(await until(() => member("Nova").connectorIds.includes(outlook.id), 4000) && !("switchedOff" in member("Nova")), "switched on again, nothing about the list is left in the file");
await edit("Nova", async () => {
  await tab("Tools & Skills");
  await dialog.locator('[data-allowed="Microsoft Outlook"] [data-account]').getByRole("radio", { name: "The company's" }).click();
});
check(await until(() => !member("Nova").accounts && !fs.existsSync(path.dirname(cacheFile)), 6000) && !(await page.evaluate(() => window.workforce.state())).secrets.some((x) => x.startsWith(`signin:${outlook.id}`)),
  "The company's takes the account away again, with its sign-in on this computer");
await nav("Connectors");
await deleteRow("Microsoft Outlook");
await page.evaluate((id) => window.workforce.edit({ type: "skill.delete", id }), added.id);
check(await until(() => team().connectors.length === 1 && !team().skills.some((x) => x.id === added.id) && !fs.existsSync(path.join(dataDir, "connector-accounts", outlook.id)), 6000), "and everything goes with the connector");
await nav("Org Chart");
await page.locator("[data-expand-all]").click();
await drag(chip("Shop notes"), box("You"));
check(/Drop it on an agent/.test(await until(() => page.getByRole("alert").first().innerText(), 4000) || "") && member("You").connectorIds.length === 0, "a connector dropped on a human is refused with the reason");
await drag(chip("Shop notes"), box("Oracle"));
check(await until(() => member("Oracle").connectorIds[0] === team().connectors[0].id, 4000) && /Shop notes/.test(await box("Oracle").locator("[data-tools]").innerText()), "dropping a connector on an agent gives it that connector, shown on its box");
await shot("10b-connector-on-chart.png");

// 11. Skills
await nav("Skills");
await page.getByRole("button", { name: "Add skill" }).click();
await dialog.getByLabel("Name").fill("House style");
await dialog.getByLabel("Description").fill("Plain words, short sentences");
await dialog.getByLabel("Instructions").fill("Write in plain English.");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await edit("Echo", async () => {
  await tab("Tools & Skills");
  await allow("skills", "House style");
  await allow("tools", "Shop notes");
});
check(member("Echo").skillIds.length === 1 && member("Echo").connectorIds.length === 1, "a skill and a connector can be put on an agent's allow list");
// The library and a skill folder, on a copy of the skills that is put back after.
await nav("Skills");
await page.getByRole("button", { name: "Add from library" }).click();
check((await dialog.locator("[data-library]").count()) === 20, "the library has 20 skills");
await shot("11-skills-library.png");
await dialog.getByRole("button", { name: "Add Meeting notes" }).click();
await dialog.locator('[data-library="Meeting notes"]', { hasText: "Added" }).waitFor();
await dialog.getByRole("button", { name: "Done" }).click();
const skillDir = path.join(work, "kite-care");
fs.mkdirSync(skillDir);
const pickFolder = (dir) => app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }); }, dir);
await pickFolder(skillDir);
await page.getByRole("button", { name: "Import a skill folder…" }).click();
check(await until(() => page.getByText("This folder has no SKILL.md.").isVisible(), 4000), "a folder without a SKILL.md is refused with the reason");
fs.writeFileSync(path.join(skillDir, "SKILL.md"), '---\nname: "Kite care"\ndescription: How to look after a kite\nversion: 1.0\n---\n\n# Kite care\nDry it before you fold it.\n');
await page.getByRole("button", { name: "Import a skill folder…" }).click();
await dialog.waitFor();
check((await dialog.getByLabel("Name").inputValue()) === "Kite care" && (await dialog.getByLabel("Instructions").inputValue()) === "# Kite care\nDry it before you fold it.", "an imported skill is shown before it is saved");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(team().skills.map((s) => s.source ?? "own").join("|") === "own|library|imported" && !("version" in team().skills[2]), "the team file says where each skill came from");
await shot("11b-skills.png");
for (const name of ["Meeting notes", "Kite care"]) {
  const row = page.locator(`[data-skill="${name}"]`);
  await row.getByRole("button", { name: "Delete" }).click();
  await row.getByRole("button").last().click();
  await row.waitFor({ state: "detached" });
}

// 12. Incoming webhook: listener on 127.0.0.1, bearer secret, 404 without it
await settings("Agents");
await page.getByLabel("Port").fill(String(freePort));
await page.getByRole("button", { name: "Set", exact: true }).click();
await page.getByRole("switch", { name: "Listen for incoming webhooks" }).click();
await page.getByText(`Listening on http://127.0.0.1:${freePort}`).waitFor();
let hookSecret = "";
await edit("Nova", async () => {
  await tab("Channels");
  await dialog.getByRole("button", { name: "Add incoming webhook" }).click();
  const box = dialog.locator('[data-webhook="in"]');
  await box.getByLabel("Webhook name").fill("From my form");
  await box.getByRole("button", { name: "Generate" }).click();
  hookSecret = await box.getByLabel("Secret (required)").inputValue();
});
const hook = member("Nova").webhooks[0];
const post = (secret) => fetch(`http://127.0.0.1:${freePort}/hooks/${hook.id}`, { method: "POST", headers: secret ? { Authorization: `Bearer ${secret}` } : {}, body: "New signup: Sam" });
const refused = await post("wrong-secret");
const noSecret = await post("");
const accepted = await post(hookSecret);
const acceptedBody = await accepted.json().catch(() => ({}));
check(hookSecret.length === 48 && refused.status === 404 && (await refused.text()) === "" && noSecret.status === 404, "the listener answers 404 with no detail for a wrong or missing secret");
const hookRun = await until(() => readJson("runs.json").find((r) => r.id === acceptedBody.runId && r.status === "succeeded"), 15000);
check(accepted.status === 202 && hookRun?.origin === "webhook" && hookRun.memberId === member("Nova").id && hookRun.input.endsWith("New signup: Sam"), "a POST with the secret answers 202 with a run id and runs the agent");
const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
if (lan) {
  const outside = await fetch(`http://${lan}:${freePort}/hooks/${hook.id}`, { method: "POST", signal: AbortSignal.timeout(3000) }).then((r) => r.status, () => "refused");
  check(outside === "refused", `the listener is not reachable on this machine's network address (${outside})`);
}

// 12b. A2A (spec section 76): off until it is switched on, a card without a token, a task with it, and an outside agent's card read in the editor
const a2aBase = `http://127.0.0.1:${freePort}`, cardPath = "/.well-known/agent-card.json";
await settings("Agents");
const a2aBox = page.locator("[data-a2a]");
check((await fetch(`${a2aBase}${cardPath}`)).status === 404 && readJson("device.json").a2aServer !== true, "no other agent reaches the company before the CEO switches A2A on");
const modeBefore = team().mode;
await page.evaluate(() => window.workforce.edit({ type: "settings", patch: { mode: "a2a" } }));
await a2aBox.getByRole("switch", { name: "Let other A2A agents on this computer reach your A2A teams" }).click();
const a2aToken = await a2aBox.getByLabel("Access token for A2A").inputValue();
check(await until(() => readJson("device.json").a2aServer === true, 4000) && a2aToken.length === 48, "the switch makes an access token and shows it once");
if (team().mode === "a2a") {
  const rowNova = a2aBox.locator('[data-a2a-agent="Nova"]');
  await rowNova.waitFor();
  const novaUrl = `${a2aBase}/a2a/${member("Nova").id}`, novaCard = await (await fetch(`${novaUrl}${cardPath}`)).json();
  check((await rowNova.innerText()).includes(`${novaUrl}${cardPath}`) && novaCard.name === "Nova" && novaCard.supportedInterfaces[0].url === novaUrl && novaCard.supportedInterfaces[0].protocolVersion === "1.0", "the page shows each card's address, and the card is there");
  const rpc = (method, params, token = a2aToken) => fetch(novaUrl, { method: "POST", headers: { "Content-Type": "application/json", "A2A-Version": "1.0", Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  check((await rpc("ListTasks", {}, "wrong")).status === 401, "a wrong access token is refused");
  const sent = (await (await rpc("SendMessage", { message: { messageId: "e2e-1", role: "ROLE_USER", parts: [{ text: "Say hello" }] } })).json()).result?.task;
  const a2aRun = readJson("runs.json").find((r) => r.a2a?.task === sent?.id);
  check(sent?.status.state === "TASK_STATE_COMPLETED" && sent.artifacts[0].parts[0].text.length > 0 && a2aRun?.origin === "a2a" && a2aRun.memberId === member("Nova").id, "a task from another program runs the agent and comes back with its answer");
  await shot("12b-settings-a2a.png");
  await nav("Agent");
  await page.locator('[data-member="Echo"] .body').click();
  await dialog.waitFor();
  await dialog.getByRole("tab", { name: "AI Model", exact: true }).click();
  await dialog.getByLabel("Powered by").selectOption("a2a");
  await dialog.getByLabel("Address of the outside agent").fill(novaUrl);
  await dialog.getByRole("button", { name: "Read Its Card" }).click();
  await dialog.locator('[data-agent-card="Nova"]').waitFor();
  check((await dialog.getByRole("button", { name: "Load models" }).count()) === 0 || !(await dialog.getByRole("button", { name: "Load models" }).isVisible()), "an outside agent has an address and a token, and no model to choose");
  await shot("12b-outside-agent.png");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await settings("Agents");
} else check(false, `the team could not be given the type A2A: ${team().mode}`);
await a2aBox.getByRole("switch", { name: "Let other A2A agents on this computer reach your A2A teams" }).click();
check(await until(async () => (await fetch(`${a2aBase}${cardPath}`)).status === 404, 4000), "switched off, the cards are gone while the webhooks still listen");
await page.evaluate((mode) => window.workforce.edit({ type: "settings", patch: { mode } }), modeBefore);

// 13. Export, then import: the confirmation names what is replaced
await settings("Data");
const exported = path.join(work, "workforce.json");
await app.evaluate(({ dialog }, file) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
}, exported);
await page.getByRole("button", { name: "Export team file" }).click();
await page.locator("[data-team-message]", { hasText: "Saved " }).waitFor();
const file = fs.readFileSync(exported, "utf8");
const exportedTeam = JSON.parse(file);
check(exportedTeam.schema === "lahlah.workforce/1" && exportedTeam.members.length === 6 && exportedTeam.cards.length === 1 && exportedTeam.connectors.length === 1 && exportedTeam.skills.length === 1,
  "the exported team file has the members, card, connector and skill");
check(![OPENAI_KEY, CLAUDE_KEY, hookSecret].some((s) => file.includes(s)), "no key or secret is in the exported file");
await nav("Agent");
await page.locator('[data-member="Echo"]').getByRole("button", { name: "Terminate" }).click();
await dialog.getByRole("button", { name: "Terminate", exact: true }).click();
check(await until(() => team().members.length === 5, 4000), "terminating an agent asks first, then removes it");
await settings("Data");
await page.getByRole("button", { name: "Import team file" }).click();
const previewText = await dialog.locator("[data-import-preview]").innerText();
check(/replaces your 5 members and 1 card with the 6 members and 1 card in workforce\.json/.test(previewText) && team().members.length === 5, `the import confirmation names what is replaced, and nothing changes before it: ${previewText}`);
await dialog.getByRole("button", { name: "Replace team" }).click();
await page.locator("[data-team-message]", { hasText: "Imported 6 members" }).waitFor();
check(team().members.length === 6 && member("Echo").skillIds.length === 1, "importing brings the exported team back");
fs.writeFileSync(exported, JSON.stringify({ ...exportedTeam, members: exportedTeam.members.map((m) => (m.name === "You" ? { ...m, managerId: exportedTeam.members.find((x) => x.name === "Nova").id } : m)) }));
await page.getByRole("button", { name: "Import team file" }).click();
const rejected = await until(async () => /not imported/.test(await page.locator("[data-team-message]").innerText()) && page.locator("[data-team-message]").innerText(), 5000);
check(/not imported/.test(rejected || "") && member("You").managerId === null, `a team file with a manager loop is rejected and changes nothing: ${rejected}`);

// 13b. “Use for all AI agents”: nothing changes before the confirmation, and the human is never touched
await settings();
await choice("openai");
await ai.locator('[data-model="gpt-6.2-sol"]').click();
await until(async () => readJson("device.json").defaultModel.model === "gpt-6.2-sol" && (await nowCard.getAttribute("data-default-model")) === "openai/gpt-6.2-sol", 4000);
const modelsNow = () => team().members.filter((m) => m.kind === "agent").map((m) => `${m.name}:${m.model.provider}/${m.model.model}`).join(" ");
const beforeAll = modelsNow();
const youBefore = JSON.stringify(member("You"));
await ai.locator("[data-use-for-all]").click();
const applyText = await dialog.locator("[data-apply-all-preview]").innerText();
check(applyText === "This changes 5 AI agents to OpenAI · GPT-6.2 Sol. Now: 1 on OpenAI · stub-large, 3 on Claude · Claude Haiku 5.5, 1 on OpenAI · stub-small. Each changed agent's effort goes back to the default. Humans are not changed."
  && modelsNow() === beforeAll, `the confirmation says how many agents change, from what and to what: ${applyText}`);
await dialog.getByRole("button", { name: "Cancel" }).click();
await dialog.waitFor({ state: "detached" });
await sleep(300);
check(modelsNow() === beforeAll, "Cancel changes no agent");
await ai.locator("[data-use-for-all]").click();
await dialog.getByRole("button", { name: "Change 5 agents" }).click();
await dialog.waitFor({ state: "detached" });
check(await until(() => team().members.filter((m) => m.kind === "agent").every((m) => m.model.provider === "openai" && m.model.model === "gpt-6.2-sol" && m.model.effort === ""), 4000)
  && JSON.stringify(member("You")) === youBefore && (await ai.locator("[data-ai-note]").innerText()) === "5 AI agents now use OpenAI · GPT-6.2 Sol.", "after confirming, all five AI agents use the default model and the human is unchanged");
check((await ai.locator("[data-use-for-all]").count()) === 0, "when every agent is already on it, there is nothing to press");
await dialog.waitFor({ state: "detached" });
await shot("13-ai-models.png");

// 14. About: the three required links, https only
await settings("About");
for (const name of ["Privacy", "Terms", "Tertiary Infotech Academy"]) await page.getByRole("button", { name, exact: true }).click();
await page.evaluate(() => Promise.all([window.planner.openLink("file:///etc/hosts"), window.planner.openLink("http://example.com"), window.planner.openLink("javascript:alert(1)")]));
links.push(...(await app.evaluate(() => globalThis.__links)).slice(-3));
check(links.join(" ") === "https://www.tertiaryinfotech.com/privacy https://www.tertiaryinfotech.com/terms https://www.tertiaryinfotech.com", `About opens the Privacy, Terms and developer links, and nothing that is not https: ${links.join(" ")}`);
check((await page.locator(".settings").innerText()).split("One Person Company").length === 2, "About says “One Person Company” once");

// 15. The planner still works
await tasks("Tasks");
await page.getByLabel("Add a task").fill("Buy printer paper");
await page.getByLabel("Add a task").press("Enter");
await page.getByLabel("Add a task").fill("Lunch with Sam tomorrow at 1pm");
check((await page.locator(".preview").innerText()).startsWith("Task Lunch with Sam · Tomorrow"), "on Tasks a typed line is always a task, also with a time (spec section 31)");
await page.getByLabel("Add a task").fill("");
await page.locator(".row", { hasText: "Buy printer paper" }).getByRole("button", { name: "Executions of Buy printer paper" }).click();
check(/has not been run yet/.test(await page.locator(".row-exec").innerText()), "a task that was never given says it has no executions");
const paperRow = page.locator(".row", { hasText: "Buy printer paper" });
check((await paperRow.locator("[data-task-status]").innerText()) === "To do" && (await paperRow.locator("[data-task-assignee]").innerText()).trim() === "Not assigned" && (await paperRow.locator("[data-project]").innerText()) === "No project",
  "a task's row shows its status, its assignee and its project (spec section 33)");
await paperRow.locator(".body").click();
const taskPage = page.locator("[data-task-page]");
check((await taskPage.getAttribute("data-task-page")) === "Buy printer paper" && (await taskPage.locator(".task-head [data-task-status]").innerText()) === "To do" && (await taskPage.locator("dd[data-task-assignee]").innerText()) === "Not assigned"
  && (await taskPage.locator("[data-task-project]").innerText()) === "No project" && (await taskPage.locator("[data-no-one]").count()) === 1 && (await taskPage.locator("[data-no-executions]").count()) === 1,
  "a click on a task opens its own page: the task as given, no one on it yet, and no execution");
await taskPage.getByRole("button", { name: "Edit", exact: true }).click();
check((await dialog.locator("h2").innerText()) === "Edit task" && (await dialog.getByRole("radiogroup").count()) === 0, "the form of a task is for a task only: it cannot become an appointment");
await dialog.getByRole("button", { name: "Cancel" }).click();
await dialog.waitFor({ state: "detached" });
await taskPage.getByRole("button", { name: "Tasks", exact: true }).click();
await paperRow.getByRole("button", { name: "Edit: Buy printer paper" }).click();
check((await dialog.locator("h2").innerText()) === "Edit task", "editing a task is a button on its row");
await dialog.getByRole("button", { name: "Cancel" }).click();
await dialog.waitFor({ state: "detached" });
await page.locator(".row", { hasText: "Buy printer paper" }).getByRole("checkbox").click();
await page.locator('[data-task-show="done"]').click();
check((await page.locator(".row", { hasText: "Buy printer paper" }).count()) === 1, "a task ticked off is under Done on Tasks");
await page.getByRole("button", { name: /^All tasks/ }).click();
// Spec section 72: CEO Appointments with Today and Upcoming, and CEO Calendar. Both show what one rule says a day holds.
await page.locator("nav").getByRole("button", { name: /^CEO Appointments/ }).click();
const diary = page.locator("[data-diary]"), diaryTabs = () => diary.getByRole("tab").allInnerTexts().then((t) => t.join("|"));
check((await page.locator("main h1").innerText()) === "CEO Appointments" && (await diary.getByRole("tab", { selected: true }).innerText()).startsWith("Today") && (await page.locator("nav button.nav", { hasText: /^\s*Today\s*\d*\s*$/ }).count()) === 0, "CEO Appointments opens on the tab Today, and the sidebar has no row Today");
const diaryBefore = await diaryTabs();
await page.getByLabel("Add an appointment").fill("Lunch with Sam tomorrow at 1pm");
check((await page.locator(".preview").innerText()).startsWith("Appointment Lunch with Sam · Tomorrow"), "on CEO Appointments a typed line is an appointment");
await page.getByLabel("Add an appointment").press("Enter");
await diary.getByRole("tab", { name: /^Upcoming/ }).click();
check((await diary.locator(".row", { hasText: "Lunch with Sam" }).count()) === 1 && /^Tomorrow · \w+day, \d{1,2} \w+$/.test(await diary.locator("[data-diary-day] h2").first().innerText()), `the new appointment shows on the tab of its day, under Tomorrow · the date: ${await diary.locator("[data-diary-day] h2").first().innerText()}`);
// A task of the CEO's own with a date is in the diary; one without a date is not.
await page.evaluate(async () => {
  const { data } = await window.planner.load(), day = new Date(); day.setHours(0, 0, 0, 0);
  const one = (id, kind, title, date) => ({ id, title, notes: "", kind, date, done: false, pinned: false, priority: "none", listId: null, createdAt: Date.now(), doneAt: null });
  await window.planner.save({ ...data, items: [...data.items, one("d-t1", "task", "Sign the lease", day.getTime()), one("d-a1", "appointment", "Board call", day.getTime() + 23 * 3_600_000 + 58 * 60_000), one("d-t2", "task", "Some day", null), one("d-t3", "task", "Pay the invoice", day.getTime() + 3 * 86_400_000)] });
});
await page.reload();
await page.locator("nav").getByRole("button", { name: /^CEO Appointments/ }).click();
const todayRows = () => diary.locator(".row .title").allInnerTexts();
const tabsNow = await diaryTabs(), rowsNow = await todayRows();
const at = (title) => rowsNow.indexOf(title);
check(at("Board call") >= 0 && at("Sign the lease") > at("Board call") && !rowsNow.includes("Some day") && !rowsNow.includes("Pay the invoice") && tabsNow.startsWith(`Today ${rowsNow.length}|Upcoming `), `Today lists today's appointments, then the CEO's tasks dated today, and each tab shows its count: ${tabsNow} (before: ${diaryBefore})`);
check((await diary.locator(".row", { hasText: "Sign the lease" }).locator("[data-row-tag]").innerText()) === "Task" && (await diary.locator(".row", { hasText: "Board call" }).locator("[data-row-tag]").count()) === 0 && /^Today · \w+day, \d{1,2} \w+$/.test(await diary.locator("[data-diary-day] h2").innerText()), "a task is marked Task, an appointment has no mark, and the day's heading is Today · the date");
check((await page.locator('[data-diary-row="appointments"] .count').innerText()) === String(rowsNow.length), "the number on the row CEO Appointments is what is still to follow today");
await diary.getByRole("tab", { name: /^Upcoming/ }).click();
const laterDays = await diary.locator("[data-diary-day] h2").allInnerTexts(), laterRows = await todayRows();
check(laterRows.includes("Lunch with Sam") && laterRows.includes("Pay the invoice") && laterRows.indexOf("Lunch with Sam") < laterRows.indexOf("Pay the invoice") && laterDays.length >= 2 && laterDays[0].startsWith("Tomorrow · ") && (await diaryTabs()).endsWith(`Upcoming ${laterRows.length}`), `Upcoming lists each later day under its own heading, the soonest first: ${laterDays.join(" / ")}`);
await shot("72-ceo-appointments.png");
// CEO Calendar shows the same day.
await page.locator("nav").getByRole("button", { name: /^CEO Calendar/ }).click();
const cell = page.locator(".calendar .day.today"), agenda = page.locator(".calendar .rows .title");
check((await page.locator("main h1").innerText()) === "CEO Calendar" && (await cell.locator('[data-chip="task"]').count()) + (await cell.locator(".more").count()) > 0 && (await agenda.allInnerTexts()).join("|") === rowsNow.join("|"), `CEO Calendar shows for today what the Today tab lists, in the same order: ${(await agenda.allInnerTexts()).join("|")}`);
await shot("72-ceo-calendar.png");
// Ticking the task takes it off both pages.
await page.locator(".calendar .row", { hasText: "Sign the lease" }).getByRole("checkbox").click();
check(await until(async () => !(await agenda.allInnerTexts()).includes("Sign the lease")), "a task ticked on CEO Calendar leaves the day");
await page.locator("nav").getByRole("button", { name: /^CEO Appointments/ }).click();
check(!(await todayRows()).includes("Sign the lease") && (await diaryTabs()).startsWith(`Today ${rowsNow.length - 1}|`) && (await diary.getByRole("tab", { selected: true }).innerText()).startsWith("Today"), "and it has left the Today tab, whose count is one less; the page opened on Today again");
// Deleting a task asks first.
await page.locator('[data-diary-row="appointments"]').click();
await diary.getByRole("tab", { name: /^Upcoming/ }).click();
await diary.locator(".row", { hasText: "Pay the invoice" }).getByRole("button", { name: "Edit: Pay the invoice" }).click();
await dialog.locator("[data-delete]").click();
check((await dialog.locator("[data-delete]").innerText()) === "Delete this task?", "deleting a task asks Delete this task?");
await dialog.locator("[data-delete]").click();
check(await until(async () => !(await todayRows()).includes("Pay the invoice")), "the second press deletes it");
// A done appointment stays on its day, struck through.
await page.locator('[data-diary-row="appointments"]').click();
await diary.locator(".row", { hasText: "Board call" }).getByRole("checkbox").click();
check(await until(async () => (await diary.locator(".row.done", { hasText: "Board call" }).count()) === 1) && (await page.locator('[data-diary-row="appointments"] .count').count()) === 0, "a done appointment stays on Today, struck through, and the row's number counts only what is still to follow");
// What this part added is taken out again.
await page.evaluate(async () => { const { data } = await window.planner.load(); await window.planner.save({ ...data, items: data.items.filter((i) => !i.id.startsWith("d-")) }); });
await page.reload();
await page.locator('[data-diary-row="appointments"]').click();
await diary.getByRole("tab", { name: /^Upcoming/ }).click();
check((await diary.locator(".row").count()) === 1 && (await diary.locator(".row", { hasText: "Lunch with Sam" }).count()) === 1, "CEO Appointments lists the appointment that is left");
await page.getByRole("button", { name: "New appointment" }).click();
check((await dialog.locator("h2").innerText()) === "New appointment" && (await dialog.getByRole("radiogroup").count()) === 0, "New appointment opens the form for one");
await dialog.getByRole("button", { name: "Cancel" }).click();
await dialog.waitFor({ state: "detached" });
await shot("15-appointments.png");
await nav("Archive");
check((await page.locator(".row").count()) === 0 && planner().items.length === 2 && planner().items.find((i) => i.title === "Buy printer paper").done, "Archive keeps appointments only; the finished task is not in it");

// 15a. Tasks ▸ To-do: pin one, and give one to the team
await tasks("Live team");
await page.getByRole("radio", { name: "Hub & Spoke" }).click();
await tasks("Tasks");
for (const text of ["Ask about sea otters", "Look into the otter market"]) {
  await page.getByLabel("Add a task").fill(text);
  await page.getByLabel("Add a task").press("Enter");
}
const todoRow = (text) => page.locator(".row", { hasText: text });
await todoRow("Look into").getByRole("button", { name: "Pin", exact: true }).click();
await page.getByRole("button", { name: /^Pinned tasks/ }).click();
check((await page.locator(".row").count()) === 1 && (await page.locator(".pill").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")).join("|") === "All tasks 2|Due today 0|Pinned tasks 1|Done 1"
  && (await page.locator("nav").getByRole("button", { name: /^Tasks/ }).innerText()).replace(/\s+/g, " ") === "Tasks 2", "the chips and the sidebar count the open to-dos, and Pinned tasks lists the pinned one");
await page.getByRole("button", { name: /^All tasks/ }).click();
delay = 1500;
await todoRow("Ask about").getByLabel("Assign to a team, an agent or a person").selectOption({ label: "Everyone" });
const given = async (text) => (await todoRow(text).locator("[data-given]").innerText()).trim();
check(await until(async () => (await given("Ask about")) === "Atlas is working", 5000), "a to-do given to the team says who is working on it");
await shot("15-todo.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("15-todo-dark.png");
await page.emulateMedia({ colorScheme: "light" });
delay = 0;
check(await until(async () => (await given("Ask about")) === "Done by Atlas", 15000) && !planner().items.find((i) => i.title === "Ask about sea otters").done, "then who did it, and the to-do stays open for you to tick off");
const askedItem = planner().items.find((i) => i.title === "Ask about sea otters").id;
check(readJson("runs.json").filter((r) => r.itemId === askedItem).length === 1, "the run carries the id of its to-do");
const execs = todoRow("Ask about").locator("[data-executions]");
check((await execs.innerText()).replace(/\s+/g, " ") === "Executions 1", "the task row counts its executions");
await execs.click();
const execTable = page.locator('[data-executions-of="Ask about sea otters"]');
check((await execTable.locator("tr[data-task]").count()) === 1 && (await execTable.locator("tr[data-task]").getAttribute("data-status")) === "completed"
  && (await execTable.locator("thead").innerText()).replace(/\s+/g, " ").trim() === "Status Execution Start time End time Duration Steps", "open, it shows the executions of the task in the same table as a workflow");
await shot("15-task-executions.png");
await execs.click();
check((await todoRow("Ask about").locator("[data-task-status]").innerText()) === "To review" && (await todoRow("Ask about").locator("[data-task-assignee]").innerText()).trim() === "Atlas"
  && (await page.locator(".row .title").allInnerTexts()).join("|") === "Look into the otter market|Ask about sea otters", "run by the team, the task is To review with the agent who took it; the list is newest first");
await todoRow("Ask about").locator(".body").click();
check((await taskPage.locator(".live").getAttribute("data-live")) === "succeeded" && (await taskPage.getByLabel("Task shown").count()) === 0 && (await taskPage.locator(".live [data-bot]").count()) > 0
  && (await taskPage.locator("table.ex-table tr[data-task]").count()) === 1 && (await taskPage.locator("dd[data-task-assignee]").innerText()) === "Atlas",
  "its page draws the team that worked on it and lists its executions");
await shot("15-task-page.png");
await taskPage.getByRole("button", { name: "Tasks", exact: true }).click();
await todoRow("Ask about").locator("[data-given]").click();
check((await page.getByRole("radio", { name: "Execution" }).getAttribute("aria-checked")) === "true" && /^Ask about sea otters/.test(await page.getByLabel("Task").locator("option:checked").innerText()) && (await logLines()).length === 5, "a click on it opens the log of that task");
await page.getByRole("radio", { name: "Kanban" }).click();
await makeDefault();
await tasks("Tasks");
await todoRow("Look into").getByLabel("Assign to a team, an agent or a person").selectOption({ label: "Everyone" });
check(await until(async () => (await given("Look into")) === "Done by Nova", 45000) && team().cards.some((c) => c.title === "Look into the otter market" && c.status === "review"), "in Kanban it becomes a card, and the row follows the card");
const boardItem = planner().items.find((i) => i.title === "Look into the otter market").id;
check(team().cards.filter((c) => c.itemId === boardItem).length === 1 && readJson("runs.json").filter((r) => r.itemId === boardItem && !r.parentRunId && r.origin === "card").length === 2, "the card and the runs made from it carry the id of the to-do");
await sleep(300); // the runs reach the window a moment after the card
await todoRow("Look into").locator("[data-given]").click();
check(/Look into the otter market/.test(await page.getByLabel("Task").locator("option:checked").innerText()) && (await logLines()).length > 0, "and a click on the row opens the card's latest run");
await tasks("Tasks");
await page.getByLabel("Search").fill("printer");
check((await page.locator(".row").count()) === 1 && (await page.locator(".row", { hasText: "Buy printer paper" }).count()) === 1, "search on To-do finds every item");
await page.getByRole("button", { name: "Clear search" }).click();
await tasks("Execution");
await headButton("Plugins").click();

// 15b. Teams: those of the org chart, one of your own, and a task for it
await nav("Teams");
const crew = (name) => page.locator(`[data-team="${name}"]`);
const crewNames = () => page.locator("[data-team]").evaluateAll((all) => all.map((e) => e.dataset.team).join("|"));
check((await crewNames()) === "Everyone|Atlas's team", `the teams come from the org chart: ${await crewNames()}`);
await edit("Nova", async () => {
  await dialog.getByLabel("Department").fill("Research");
});
await nav("Teams");
check(await until(async () => (await crewNames()) === "Everyone|Atlas's team|Research", 4000) && member("Nova").department === "Research" && !("teams" in team()), "a department makes a team at once, and nothing about it is stored but the department");
await crew("Research").getByRole("radio", { name: "A2A" }).click();
check(await until(() => JSON.stringify(team().teams) === '[{"id":"dept:research","name":"Research","memberIds":[],"mode":"a2a"}]', 4000) && team().mode === "kanban", "a team's structure is its own default");
await page.getByRole("button", { name: "Create team" }).click();
await dialog.getByLabel("Name").fill("Launch crew");
await dialog.getByLabel("Nova").check();
await dialog.getByLabel("Echo").check();
await shot("15b-create.png");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
const own = await until(() => team().teams.find((t) => t.name === "Launch crew"), 4000);
check(own?.mode === "hub" && own.memberIds.length === 2 && /Your team/.test(await crew("Launch crew").innerText()) && (await crew("Launch crew").getByLabel("Lead of Launch crew").locator("option:checked").innerText()) === "Nova (highest)", "you can make a team of your own, led by its highest agent");
await tasks("Live team");
await page.getByLabel("Assign to").selectOption({ label: "Launch crew" });
await page.getByText("Goes to Nova").waitFor();
check((await page.getByRole("radiogroup", { name: "Structure" }).getByRole("radio", { checked: true }).innerText()) === "Hub & Spoke", "the switch shows the structure of the team picked");
await page.getByLabel("What should the team do?").fill("Plan the otter launch");
await shot("15b-assign.png");
await page.getByRole("radiogroup", { name: "Structure" }).getByRole("radio", { name: "Kanban" }).click();
await page.getByLabel("Member").selectOption({ label: "Echo, Customer Service Lead" });
await shot("15b-once.png");
check(team().teams.find((t) => t.name === "Launch crew").mode === "hub" && (await page.getByLabel("Member").locator("option").allInnerTexts()).join("|") === "Let Nova assign it|Nova, Market Researcher|Echo, Customer Service Lead", "a structure picked here is for this task only, and offers the team's members");
await page.getByRole("radiogroup", { name: "Structure" }).getByRole("radio", { name: "Hub & Spoke" }).click();
const teamCalls = seen.length;
await page.getByRole("button", { name: "Send", exact: true }).click();
const teamRun = await until(() => { const r = readJson("runs.json")[0]; return r.input === "Plan the otter launch" && r.status === "succeeded" && r; }, 8000);
const teamCall = seen.slice(teamCalls).find((r) => r.body?.messages);
check(teamRun?.memberId === member("Nova").id && teamRun.teamId === own?.id && teamCall.body.messages[0].content.includes("This task is for the Launch crew team: Nova (Market Researcher), Echo (Customer Service Lead). Nova leads it.")
  && /You can reach: Echo\.$/.test(teamCall.body.tools.find((t) => t.function.name === "delegate_task")?.function.description), "a task for the team goes to its lead, who may hand work to that team only");
const centreOf = async (loc) => { const b = await loc.boundingBox(); return b.x + b.width / 2; };
// A card that an agent picks up in the same second can take the floor: show the team's task.
await until(async () => { await page.getByLabel("Task shown").selectOption(teamRun.id).catch(() => {}); return (await page.locator(".stage").getAttribute("data-layout")) === "hub"; }, 4000);
check((await page.locator(".stage").getAttribute("data-layout")) === "hub" && (await page.locator(".bot").evaluateAll((all) => all.map((b) => b.dataset.bot).join("|"))) === "Nova|Echo"
  && Math.abs((await centreOf(bot("Nova"))) - (await centreOf(page.locator(".floor")))) < 3 && (await page.locator(".wires polyline").count()) === 1 && (await bot("Nova").getAttribute("data-state")) === "done" && (await bot("Nova").locator(".mark.good").count()) === 1,
  "the live view draws a hub team as its lead in the middle with the others around it, a spoke to each, and a tick on who finished");
await shot("15b-live-hub.png");
await page.emulateMedia({ reducedMotion: "reduce" });
check((await bot("Nova").locator(".r-body").evaluate((e) => getComputedStyle(e).animationName)) === "none" && (await bot("Nova").getAttribute("data-state")) === "done", "with reduce motion on nothing moves, and the states still show");
await page.emulateMedia({ reducedMotion: "no-preference" });
await tasks("History");
check(await until(async () => /^Assigned to Launch crew · Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s$/.test(await facts(page.locator(".runs > .run").first().locator("> summary"))), 4000), "History has the team, the start, the end and the duration");
await tasks("Execution");

// 15b2. The Prompt Library (spec section 75): templates with blanks, filled in and sent as a task
{
  check(team().prompts === undefined && team().promptStarters === undefined, "a team file that never had the starter templates holds no templates");
  await nav("Prompt Library");
  check(await until(() => team().promptStarters === true && team().prompts?.length === 15, 4000) && (await page.locator("h1").innerText()) === "Prompt Library"
    && await until(async () => (await page.locator("[data-prompts-count]").innerText()) === "15 templates", 4000), "opening the Prompt Library adds the 15 starter templates once, and the title says 15 templates");
  const groupsShown = () => page.locator("[data-prompt-group]").evaluateAll((all) => all.map((g) => `${g.dataset.promptGroup} ${g.querySelector(".tag").textContent} ${g.querySelectorAll("li").length}`).join("|"));
  check((await groupsShown()) === "Company 1 1|Content 3 3|Courses 1 1|Daily 3 3|Growth 2 2|Reports 1 1|Research 2 2|Sales 2 2"
    && (await page.locator(".prompts .wf-bar p").innerText()) === "Prompts you use again and again. Write a blank as {{name}} and fill it in when you use the template.", "the starters stand under their groups, each with its number");
  const tops = await page.locator('[data-prompt-group="Content"] li').evaluateAll((all) => all.map((li) => Math.round(li.getBoundingClientRect().top)));
  const alerts = page.locator('[data-prompt="Daily Alerts From Email and Calendar"]');
  check(tops.length === 3 && new Set(tops).size === 1 && (await alerts.locator("[data-prompt-blanks]").innerText()) === "2 blanks" && (await alerts.locator("[data-prompt-to]").count()) === 0
    && (await alerts.getByRole("button").allInnerTexts()).filter(Boolean).join("|") === "Use|Delete" && (await alerts.getByRole("button").count()) === 4, "the templates are cards, three in a row, with the blanks as a tag and Use, Edit, Duplicate and Delete");
  await page.getByLabel("Search templates").fill(" REPORT weekly ");
  const foundOne = (await page.locator("[data-prompt]").evaluateAll((all) => all.map((c) => c.dataset.prompt).join("|"))) === "Weekly Report";
  await page.getByLabel("Search templates").fill("no such otter");
  check(foundOne && (await page.locator("[data-prompt]").count()) === 0 && await page.getByText("No template matches your search.").isVisible(), "the search must find each word typed, and says so when it finds none");
  await page.getByLabel("Search templates").fill("");
  // The editor.
  await page.locator("[data-prompts-add]").click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  const refused = (await dialog.getByRole("alert").innerText()) === "Give the template a title.";
  await dialog.getByLabel("Title").fill("  Otter   Note ");
  await dialog.getByLabel("Prompt", { exact: true }).fill("Write {{words|20}} words about {{topic}} for {{company}}.\nSign as {{agent}}. {{a.b}}\n");
  check(refused && (await dialog.getByRole("heading").innerText()) === "New Template" && (await dialog.locator("[data-prompt-blanks-line]").innerText()) === "Blanks you fill in: words, topic. Filled in by the app: company, agent."
    && (await dialog.locator(".prompt-chars").innerText()) === "85 of 8,000 characters" && (await dialog.getByLabel("Usually Sent To").locator("option").first().innerText()) === "Nobody in particular", "the editor refuses a template without a title and lists the blanks as they are typed");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  const made = team().prompts.at(-1);
  check(/^[0-9a-f-]{36}$/.test(made.id) && made.title === "Otter Note" && made.text === "Write {{words|20}} words about {{topic}} for {{company}}.\nSign as {{agent}}. {{a.b}}" && Object.keys(made).join() === "id,title,text,updatedAt"
    && (await page.locator("[data-prompts-count]").innerText()) === "16 templates" && (await page.locator('[data-prompt-group="No Group"] [data-prompt="Otter Note"] [data-prompt-blanks]').innerText()) === "2 blanks", "a saved template is tidied in the team file and stands last, under No Group");
  // Use: the blanks, the finished prompt, who gets it, and Send by the route of the task box.
  const note = page.locator('[data-prompt="Otter Note"]');
  await note.getByRole("button", { name: "Use Otter Note" }).click();
  const preview = dialog.locator("[data-prompt-preview]"), company = team().company.name.trim() || "the company";
  const runsBefore = readJson("runs.json").length;
  check((await dialog.getByLabel("Words").inputValue()) === "20" && (await dialog.getByLabel("Topic").getAttribute("placeholder")) === "Needed" && (await dialog.locator("[data-prompt-send-to]").inputValue()) === ""
    && (await preview.innerText()) === `Write 20 words about {{topic}} for ${company}.\nSign as the agent. {{a.b}}`, "Use shows a field for each blank, with its ready answer or Needed, and the finished prompt");
  await dialog.locator("[data-prompt-send]").click();
  const missing = await dialog.getByRole("alert").innerText();
  await dialog.getByLabel("Topic").fill(" sea otters ");
  await dialog.locator("[data-prompt-send]").click();
  const nobody = await dialog.getByRole("alert").innerText();
  check(missing === "Fill in: topic." && nobody === "Choose who gets it." && readJson("runs.json").length === runsBefore, "with a blank missing, or nobody chosen, nothing is sent and the form says why");
  await dialog.locator("[data-prompt-send-to]").selectOption({ label: "Atlas" });
  const finished = `Write 20 words about sea otters for ${company}.\nSign as Atlas. {{a.b}}`;
  check((await preview.innerText()) === finished && (await dialog.locator("[data-prompt-send-to] optgroup").evaluateAll((all) => all.map((g) => g.label).join("|"))) === "Teams|Agents"
    && (await dialog.locator("[data-prompt-send-to] optgroup").first().locator("option").first().innerText()) === "Everyone", "the finished prompt changes as the fields are filled in, and Send To lists the teams, Everyone first, then the agents");
  await dialog.locator("[data-prompt-send]").click();
  const sent = await until(() => { const r = readJson("runs.json")[0]; return r.input === finished && r.status !== "running" && r; }, 8000);
  check(sent?.memberId === member("Atlas").id && sent.direct && !sent.teamId && (await dialog.count()) === 0
    && (await page.getByRole("radiogroup", { name: "View" }).getByRole("radio", { checked: true }).innerText()).trim() === "Live team" && JSON.stringify(team().prompts.at(-1)) === JSON.stringify(made),
    "Send gives the finished prompt to that agent as a task, opens Tasks ▸ Live team, and leaves the template as it was");
  // Duplicate and Delete.
  await nav("Prompt Library");
  await note.getByRole("button", { name: "Duplicate Otter Note" }).click();
  const copyCard = page.locator('[data-prompt="Otter Note copy"]');
  await copyCard.waitFor();
  const order = team().prompts.slice(-2).map((p) => p.title).join("|");
  await copyCard.getByRole("button", { name: "Delete Otter Note copy" }).click();
  const question = (await dialog.getByRole("heading").innerText()) + " " + (await dialog.locator("p").innerText());
  await dialog.locator("[data-prompt-delete]").click();
  check(order === "Otter Note|Otter Note copy" && question === "Delete Otter Note copy? It is taken out of the library on all your devices."
    && await until(() => team().prompts.length === 16 && !team().prompts.some((p) => p.title === "Otter Note copy"), 4000), "Duplicate makes a copy directly after the template, and Delete asks first");
  // More: the starters again, and the scheduled jobs.
  await page.locator('[data-prompt="Social Post"]').getByRole("button", { name: "Delete Social Post" }).click();
  await dialog.locator("[data-prompt-delete]").click();
  await until(() => team().prompts.length === 15, 4000);
  await nav("CEO Notes");
  await nav("Prompt Library");
  await sleep(400);
  const stayedAway = team().prompts.length === 15;
  await page.locator("[data-prompts-more]").click();
  await page.getByRole("menuitem", { name: "Add the Starter Templates Again" }).click();
  check(stayedAway && await until(() => team().prompts.length === 16 && team().prompts.at(-1).id === "starter-social-post", 4000) && (await page.locator("[data-prompts-said]").innerText()) === "Added 1 starter template.",
    "a deleted starter stays away when the page is opened again, and comes back with Add the Starter Templates Again");
  const jobs = team().members.filter((m) => m.kind === "agent").flatMap((m) => m.schedules.filter((j) => j.prompt.trim()).map((j) => ({ id: `job-${j.id}`, to: m.id })));
  const membersBefore = JSON.stringify(team().members);
  await page.locator("[data-prompts-more]").click();
  await page.getByRole("menuitem", { name: "Bring In From Scheduled Jobs…" }).click();
  const asks = (await dialog.getByRole("heading").innerText()) === "Bring in the instructions of your scheduled jobs?";
  await dialog.locator("[data-prompts-bring]").click();
  const saidLine = jobs.length ? `Added ${jobs.length} template${jobs.length === 1 ? "" : "s"} to the group Scheduled Jobs.` : "No scheduled job has an agent and instructions.";
  check(asks && await until(async () => (await page.locator("[data-prompts-said]").innerText()) === saidLine, 4000) && jobs.every((j) => team().prompts.some((p) => p.id === j.id && p.to === j.to && p.group === "Scheduled Jobs"))
    && JSON.stringify(team().members) === membersBefore, `Bring In From Scheduled Jobs makes one template from each job an agent does (${jobs.length} here) and changes no job`);
  await shot("15b2-prompt-library.png");
}

// 15c. One agent alone, from the composer and from a to-do
await tasks("Board");
await page.getByLabel("Assign to").selectOption({ label: "Atlas, Chief of Staff" });
check((await page.getByRole("radiogroup", { name: "Structure" }).count()) === 0 && await page.getByText("Goes to Atlas alone.").isVisible() && await page.locator(".live").isVisible(), "a task for one agent has no structure and no board, and says it goes to that agent alone");
await page.getByLabel("What should Atlas do?").fill("Name one otter");
await shot("15c-agent.png");
const aloneCalls = seen.length;
await page.getByRole("button", { name: "Send", exact: true }).click();
const aloneRun = await until(() => { const r = readJson("runs.json")[0]; return r.input === "Name one otter" && r.status !== "running" && r; }, 8000);
const aloneCall = seen.slice(aloneCalls).find((r) => r.body?.messages);
check(aloneRun?.memberId === member("Atlas").id && aloneRun.direct && !aloneRun.teamId && aloneCall.body.messages[0].content.includes("You cannot contact other team members.") && !aloneCall.body.tools.some((t) => /delegate_task|send_message/.test(t.function.name)), "it runs as that agent, who can hand nothing on");
await page.getByRole("radio", { name: "History" }).click();
check(await until(async () => /^Assigned to Atlas · Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s$/.test(await facts(page.locator(".runs > .run").first().locator("> summary"))), 4000), "History says it was assigned to that agent");
check(await page.evaluate(() => { const c = document.querySelector(".content"); return c.scrollWidth <= c.clientWidth && [...document.querySelectorAll(".run")].every((r) => r.scrollWidth <= r.clientWidth + 1); }), "a long task does not widen History");
await shot("15c-history.png");
await page.getByLabel("Assign to").selectOption({ label: "Everyone" });
await tasks("Tasks");
await page.getByLabel("Add a task").fill("Count the otters");
await page.getByLabel("Add a task").press("Enter");
await todoRow("Count the").getByLabel("Assign to a team, an agent or a person").selectOption({ label: "Nova, Market Researcher" });
check(await until(async () => (await given("Count the")) === "Done by Nova", 8000), "a to-do can go to one agent alone too");

// 15d. The CEO's handbook, and what an agent keeps and learns from its work (spec section 17)
const ceo = () => team().members.find((m) => m.kind === "human" && m.managerId === null);
const editAt = async (section, name, change) => {
  await nav(section);
  await page.locator(`[data-member="${name}"] .body`).click();
  await dialog.waitFor();
  await change();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
};
await editAt("Human", ceo().name, async () => {
  const book = dialog.locator("fieldset[data-handbook]");
  check((await book.locator("legend").innerText()).trim() === "Handbook" && (await dialog.locator("fieldset[data-own]").count()) === 0, "the CEO has a handbook, and no memory or skills of an agent");
  await book.getByLabel("New memory note").fill("We answer within a day");
  await book.getByLabel("Why (optional)").fill("Customers were kept waiting");
  await book.getByRole("button", { name: "Add instruction" }).click();
  await book.locator('[data-panel="instruction"] li', { hasText: "We answer within a day" }).waitFor();
  await shot("21-handbook.png");
});
check(ceo().memory?.length === 1 && ceo().memory[0].text === "We answer within a day" && ceo().memory[0].kind === "instruction" && ceo().memory[0].why === "Customers were kept waiting" && !("by" in ceo().memory[0]),
  "an instruction written in the handbook is saved on the CEO, with its reason");
const TOO_LONG = "This summary is too long. I prefer three lines.";
const learnFrom = async (text) => {
  await tasks("Board");
  await page.getByLabel("Assign to").selectOption({ label: "Nova, Market Researcher" });
  await page.getByLabel("What should Nova do?").fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  return until(() => { const r = readJson("runs.json").find((x) => x.input === text && !x.parentRunId); return r && r.status === "succeeded" && r; }, 8000);
};
const reviewsOf = (id) => readJson("runs.json").filter((r) => r.origin === "review" && r.parentRunId === id);
const lookBacks = () => seen.filter((r) => r.body?.messages?.[1]?.content?.startsWith("This is a review"));
const lookedBefore = lookBacks().length;
const taught = await learnFrom(TOO_LONG);
const review = await until(() => taught && reviewsOf(taught.id).find((r) => r.status === "succeeded"), 8000);
const taughtCall = seen.findLast((r) => r.body?.messages?.[1]?.content === TOO_LONG);
check(new RegExp(`## Working for ${ceo().name === "You" ? "the CEO" : ceo().name}\n[^]+### What [^\n]+ wants from everyone\n[^]*We answer within a day \\(Why: Customers were kept waiting\\)`).test(taughtCall?.body.messages[0].content ?? ""),
  "every agent reads who it works for and the handbook, with the reason");
check(review?.output === "Saved one instruction and one skill." && review.memberId === member("Nova").id && Date.parse(review.startedAt) >= Date.parse(taught.endedAt), "after a task in which the CEO said how they like things, the agent looks back at it, once the answer is there");
check(lookBacks().slice(lookedBefore)[0]?.body.tools.map((t) => t.function.name).join("|") === "remember|forget|recall|memory_read|skill_read|skill_save", "looking back, it has only its memory and skill tools");
const lesson = member("Nova").memory.find((n) => n.text === "Keep summaries to three lines.");
const learnt = () => team().skills.find((x) => x.name === "Short summary");
check(lesson?.kind === "instruction" && lesson.why === "The CEO said a summary was too long" && lesson.by === "Nova", "what it learned is a standing instruction, with the reason and who saved it");
check(learnt()?.learnedBy === member("Nova").id && member("Nova").skillIds.includes(learnt().id) && !learnt().locked, "and a skill of its own");
const diaryFile = path.join(dataDir, "diary", `${member("Nova").id}.json`);
check(fs.existsSync(diaryFile) && JSON.parse(fs.readFileSync(diaryFile, "utf8")).at(-1).asked === TOO_LONG && !/"diary"|"asked"/.test(fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8")),
  "the task is in the agent's diary on this device, and not in the team file");
await page.getByRole("radio", { name: "History" }).click();
const taughtRun = page.locator(".runs > .run", { hasText: TOO_LONG }).first();
const lookBack = taughtRun.locator('.run[data-origin="review"]');
check(await until(async () => (await lookBack.count()) === 1, 4000) && /Looking back at this task/.test(await lookBack.locator("> summary").innerText()) && !(await lookBack.evaluate((e) => e.open))
  && (await page.locator(".runs > .run > summary", { hasText: "Looking back at this task" }).count()) === 0, "History shows the look back under its task, folded, and not as a task of its own");
await lookBack.locator("> summary").click();
check(/Saved to memory/.test(await lookBack.innerText()) && /Learned a skill/.test(await lookBack.innerText()) && /This is not a task of yours\./.test(await lookBack.innerText()), "and what the agent saved in it");
await shot("21-looking-back.png");
await page.getByRole("radio", { name: "Execution" }).click();
await page.getByRole("radio", { name: /^All/ }).click();
await page.getByLabel("Task").selectOption(taught.id);
const backLines = await until(async () => { const l = await logLines(); return l.some((x) => /Nova Started Looking back at this task/.test(x)) && l; }, 4000) || [];
check(backLines.length > 0 && backLines.findIndex((x) => /Looking back at this task/.test(x)) < backLines.findIndex((x) => /Nova Finished .*Sea otters hold hands/.test(x)) && /^Assigned to Nova · Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s$/.test(await exFacts(page.locator(".ex-task.open"))),
  `Execution lists the look back after the task's own lines (newest first): ${backLines.length}`);
await page.getByLabel("Task").selectOption({ index: 0 });

// The agent's own memory and skills in its editor: the owner reads, changes, locks and deletes them.
await editAt("Agent", "Nova", async () => {
  await tab("Memory");
  const own = dialog.locator("fieldset[data-own]");
  const learns = dialog.locator("fieldset[data-learns]");
  check((await own.locator("legend").innerText()).trim() === "Agent memory" && (await learns.locator("legend").innerText()).trim() === "Learns from its work" && (await learns.getByRole("switch", { name: "Learns from its work" }).getAttribute("aria-checked")) === "true", "an agent's editor has a section for its own memory and one for what it learns, and it learns from its work unless switched off");
  // Spec section 66: the six groups, what it learnt by itself, and one line in place of the company's memory.
  check((await dialog.locator("[role=tab][data-group]").allInnerTexts()).map((t) => t.trim()).join("|") === "Profile|AI Model|Memory|Tools & Skills|Channels|Routines", "an agent's page has the six groups of spec section 66");
  check(/^Learnt by itself: \d+ entr(y|ies) and 1 skill\.$/.test(await learns.locator("[data-learnt]").innerText()), `under the switch stands what it learnt by itself: ${await learns.locator("[data-learnt]").innerText()}`);
  check((await dialog.locator("[data-company-memory-line]").innerText()) === "The company's memory is shared by every agent. It is in Company ▸ Company Memory." && (await dialog.locator("fieldset[data-company-memory]").count()) === 0, "the company's memory is not in an agent's editor: one line says where it is");
  // Spec section 68: the switch, Delete all memory, and the agent's own AGENTS.md.
  {
    const use = dialog.locator("fieldset[data-memory-switch]");
    check((await use.getByRole("switch", { name: "Use its own memory" }).getAttribute("aria-checked")) === "true" && /Off: this agent reads nothing from its own memory and saves nothing to it\. The entries stay\./.test(await use.innerText())
      && (await dialog.locator("fieldset[data-memory-switch], fieldset[data-learns], fieldset[data-own]").first().getAttribute("data-memory-switch")) !== null, "the Memory group starts with the switch Use its own memory, on");
    check(await own.locator("[data-memory-delete-all]").isEnabled() && /Kept in AGENTS\.md on this computer\. Change the file and the memory follows\./.test(await own.locator("[data-agents-file]").innerText()), "Agent memory has Delete all memory and says where its AGENTS.md is");
    const file = path.join(dataDir, "agents", member("Nova").id, "AGENTS.md");
    const text = await until(() => fs.existsSync(file) && fs.readFileSync(file, "utf8"), 4000) || "";
    check(text.startsWith("# Memory of Nova\n") && /## Instructions\n- Keep summaries to three lines\. \(Why: The CEO said a summary was too long\)/.test(text), "the agent's own memory is in its own AGENTS.md, as a memory.md writes it");
    check(!fs.existsSync(path.join(dataDir, "agents", ceo().id)), "a person has no AGENTS.md");
    // A change of the file by hand is taken in, and so is taking the line out again.
    fs.writeFileSync(file, text.replace("## Facts", "## Facts\n- The aquarium opens at nine"));
    await own.getByRole("button", { name: "Show AGENTS.md" }).click();
    const taken = await until(() => member("Nova").memory.find((n) => n.text === "The aquarium opens at nine"), 4000);
    check(taken && !("by" in taken) && !("kind" in taken), "a line added to the file by hand becomes an entry of the memory, as the CEO's own");
    fs.writeFileSync(file, text);
    await own.getByRole("button", { name: "Show AGENTS.md" }).click();
    check(await until(() => !member("Nova").memory.some((n) => n.text === "The aquarium opens at nine"), 4000) && member("Nova").memory.some((n) => n.text === "Keep summaries to three lines."), "and a line taken out of the file leaves the memory, while the rest stays");
  }
  const told = own.locator('[data-panel="instruction"] li', { hasText: "Keep summaries to three lines." });
  check(/Saved by Nova/.test(await told.innerText()) && (await told.locator("[data-why]").innerText()) === "Why: The CEO said a summary was too long" && /1 of 40/.test(await own.locator("[data-panel] [data-room]").innerText()),
    "a standing instruction shows who saved it and why, apart from the notes");
  await own.getByRole("tab", { name: /^Facts/ }).click();
  await own.getByLabel("New memory note").fill("Otter facts come from the aquarium");
  await own.getByRole("button", { name: "Add fact" }).click();
  const fact = own.locator('[data-panel="fact"] li', { hasText: "Otter facts come from the aquarium" });
  await fact.waitFor();
  check(/You · \d+ \w+ \d{4}/.test(await fact.innerText()) && (await own.locator('[data-panel="instruction"]').count()) === 0, "a fact written by hand is listed under Facts, as written by you");
  await fact.getByRole("button", { name: "Edit note" }).click();
  await own.getByLabel("Entry", { exact: true }).fill("Otter facts come from the city aquarium");
  await own.getByLabel("Why", { exact: true }).fill("Their keeper checks them");
  await own.locator(".memory-edit").getByLabel("Part of the memory").selectOption("instruction");
  await own.getByRole("button", { name: "Save entry" }).click();
  await own.getByRole("tab", { name: /^Instructions/ }).click();
  await own.locator('[data-panel="instruction"] li', { hasText: "Otter facts come from the city aquarium" }).waitFor();
  check(/2 of 40/.test(await own.locator("[data-panel] [data-room]").innerText()) && (await own.locator('[data-panel="instruction"] li', { hasText: "city aquarium" }).locator("[data-why]").innerText()) === "Why: Their keeper checks them", "an entry can be changed, given a reason and made a standing instruction");
  await own.locator('[data-panel="instruction"] li', { hasText: "city aquarium" }).getByRole("button", { name: "Delete note" }).click();
  await own.locator('[data-panel="instruction"] li', { hasText: "city aquarium" }).waitFor({ state: "detached" });
  const skill = learns.locator('[data-learned="Short summary"]');
  // Its switch is on the allow list, under Tools & Skills.
  await tab("Tools & Skills");
  const onList = await dialog.locator("[data-skills]").getByRole("switch", { name: "Short summary" }).isChecked() && (await dialog.locator("[data-skills]").getByRole("button", { name: "Remove Short summary from the list" }).count()) === 0;
  await tab("Memory");
  check((await learns.locator("[data-learned-skills] [data-learned]").count()) === 1 && /1 of 15/.test(await learns.locator("[data-learned-skills] h3").innerText()) && onList,
    "the skills it learned are listed with its own things, and each has its switch on the allow list");
  await skill.locator("> summary").click();
  check((await skill.getByLabel("Steps").inputValue()) === "1. Lead with the answer.\n2. Three lines at most.", "a learned skill opens with its steps");
  await skill.getByLabel("Steps").fill("1. Lead with the answer.\n2. Three lines at most.\n3. No greeting.");
  await skill.getByRole("button", { name: "Save skill" }).click();
  await until(() => learnt().instructions.endsWith("3. No greeting."), 4000);
  await learns.locator('[data-learned="Short summary"]').getByRole("button", { name: "Lock", exact: true }).click();
  await until(() => learnt().locked === true, 4000);
  await shot("21-own-memory.png");
  await dialog.locator("fieldset[data-own]").scrollIntoViewIfNeeded();
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("21-own-memory-dark.png");
  await page.emulateMedia({ colorScheme: "light" });
});
check(learnt().instructions.endsWith("3. No greeting.") && learnt().locked === true && learnt().learnedBy === member("Nova").id && !member("Nova").memory.some((n) => /aquarium/.test(n.text)) && member("Nova").memory.some((n) => n.text === "Keep summaries to three lines."),
  "the owner's changes to a learned skill, its lock and a deleted entry are saved, and saving the editor keeps the rest");
// A locked skill: the agent looks back again and cannot change it.
const again = await learnFrom(`Still not right. ${TOO_LONG}`);
check(await until(() => again && reviewsOf(again.id).some((r) => r.status === "succeeded"), 8000) && lookBacks().at(-1).body.messages.some((m) => m.role === "tool" && m.content === "The CEO wrote or locked Short summary. Suggest the change in your answer instead.")
  && learnt().instructions.endsWith("3. No greeting.") && member("Nova").memory.filter((n) => n.text === "Keep summaries to three lines.").length === 1, "an agent cannot change a skill the CEO locked, and the same instruction is not kept twice");
await headButton("Plugins").click();
await nav("Skills");
const learnedRow = page.locator('[data-skill="Short summary"]', { has: page.locator("[data-learned-by]") });
check((await page.locator("[data-learned-by]").innerText()) === "Learned by Nova" && (await page.locator("[data-locked]").count()) === 1 && (await learnedRow.count()) === 1, "the Skills page tags a learned skill with its agent and its lock");
await shot("21-skills-learned.png");
await page.getByRole("button", { name: "Unlock Short summary" }).click();
check(await until(() => !("locked" in learnt()), 4000) && await page.getByRole("button", { name: "Lock Short summary" }).isVisible() && (await page.locator("[data-locked]").count()) === 0, "and the lock can be taken off there");
await headButton("Plugins").click();
// Learning switched off, for one agent and for all.
await editAt("Agent", "Nova", async () => { await tab("Memory"); await dialog.getByRole("switch", { name: "Learns from its work" }).click(); });
check(member("Nova").learns === false, "“Learns from its work” off is saved on the agent");
const quiet = await learnFrom(`Once more. ${TOO_LONG}`);
await sleep(700);
check(quiet && reviewsOf(quiet.id).length === 0, "an agent with learning switched off does not look back");
await editAt("Agent", "Nova", async () => { await tab("Memory"); await dialog.getByRole("switch", { name: "Learns from its work" }).click(); });
check(!("learns" in member("Nova")), "and switched on again, nothing about it is stored");
// Spec section 68: the agent's own memory switched off and on, and Delete all memory.
await editAt("Agent", "Nova", async () => { await tab("Memory"); await dialog.getByRole("switch", { name: "Use its own memory" }).click(); });
check(member("Nova").memoryOff === true && member("Nova").memory.some((n) => n.text === "Keep summaries to three lines."), "“Use its own memory” off is saved on the agent as memoryOff, and the entries stay");
await editAt("Agent", "Nova", async () => { await tab("Memory"); await dialog.getByRole("switch", { name: "Use its own memory" }).click(); });
check(!("memoryOff" in member("Nova")), "and switched on again, nothing about it is stored");
await editAt("Agent", "Atlas", async () => {
  await tab("Memory");
  const own = dialog.locator("fieldset[data-own]");
  check((await own.locator("[data-memory-delete-all]").isDisabled()) === ((member("Atlas").memory ?? []).length === 0), "Delete all memory is disabled while the memory is empty");
  await own.getByRole("tab", { name: /^Facts/ }).click();
  await own.getByLabel("New memory note").fill("A fact to delete");
  await own.getByRole("button", { name: "Add fact" }).click();
  const fact = own.locator('[data-panel="fact"] li', { hasText: "A fact to delete" });
  await fact.waitFor();
  await fact.getByRole("button", { name: /Keep/ }).click();
  await until(() => member("Atlas").memory.some((n) => n.text === "A fact to delete" && n.keep), 4000);
  const count = member("Atlas").memory.length, kept = member("Atlas").memory.filter((n) => n.keep).length;
  await own.locator("[data-memory-delete-all]").click();
  const ask = own.locator("[data-memory-delete-ask]");
  const wanted = `Delete all of Atlas's memory? ${count === 1 ? "1 entry" : `${count} entries`}${count === 1 ? ", the kept one too" : kept ? ", the kept ones too" : ""}. This cannot be undone.`;
  check((await ask.locator("p").innerText()).replace(/\s+/g, " ").trim() === wanted, `Delete all memory asks first: ${(await ask.locator("p").innerText()).replace(/\s+/g, " ").trim()}`);
  await ask.getByRole("button", { name: "Cancel" }).click();
  check(member("Atlas").memory.length === count, "Cancel deletes nothing");
  await own.locator("[data-memory-delete-all]").click();
  await own.locator("[data-memory-delete-ask]").getByRole("button", { name: "Delete", exact: true }).click();
  check(await until(() => !("memory" in member("Atlas")), 4000), "Delete removes every entry of the agent's own memory, the kept one too");
  check(await until(() => /## Facts\n\n## Preferences/.test(fs.readFileSync(path.join(dataDir, "agents", member("Atlas").id, "AGENTS.md"), "utf8")), 4000), "and its AGENTS.md is empty of entries");
});
await settings("Agents");
check((await page.getByRole("switch", { name: "Agents learn from their work" }).getAttribute("aria-checked")) === "true", "Settings has the switch for all agents, on by default");
await page.getByRole("switch", { name: "Agents learn from their work" }).click();
check(await until(() => readJson("device.json").agentsLearn === false, 4000) && !/agentsLearn/.test(fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8")), "switching it off is kept on this device, not in the team file");
await shot("21-settings-learn.png");
const off = await learnFrom(`And again. ${TOO_LONG}`);
await sleep(700);
check(off && reviewsOf(off.id).length === 0 && readJson("runs.json").filter((r) => r.origin === "review").length === 2, "with it off no agent looks back");
await page.getByLabel("Assign to").selectOption({ label: "Everyone" });
await tasks("Tasks");

// 15e. Memory in four levels (spec section 20): the Memory page, a project and a team that keep their own, and the Project menus
await tasks("Live team");
check((await page.getByLabel("Project", { exact: true }).count()) === 0 && !("projects" in team()) && !("teamMemory" in team()), "without a project there is no Project menu, and the team file has nothing about projects or team memory");
await nav("Company Memory");
const level = (id) => page.locator(`[data-level="${id}"]`);
check((await page.locator("[data-level] > h2").allInnerTexts()).map((t) => t.replace(/\s*\d+$/, "")).join("|") === "Memory rules|Company|Projects|Teams|Agents" && await level("company").locator('[data-panel="instruction"] li', { hasText: "We answer within a day" }).isVisible(),
  "the Memory page has the rules and the four levels, and the company's is the handbook");
// Spec section 67: the daily tidy on the Company Memory page: the switch, Tidy now, what went, and Put back.
{
  const tidy = level("rules").locator("[data-memory-tidy]");
  const daily = tidy.getByRole("switch", { name: "Tidy the memories every day" });
  check((await daily.getAttribute("aria-checked")) === "true" && /Once a day an agent reads each memory and takes out what is out of date, repeated or too small to matter\. Instructions and kept entries are never touched\./.test(await tidy.innerText())
    && (await tidy.locator("[data-tidied]").innerText()) === "Not tidied yet." && !("memoryTidiedAt" in team()), `the daily tidy is on, with its sentence, and nothing was tidied yet: ${await tidy.locator("[data-tidied]").innerText()}`);
  await daily.click();
  const off = await until(() => team().memoryRules?.tidy === false, 4000);
  await daily.click();
  check(off && await until(() => team().memoryRules?.tidy === undefined, 4000), "the switch writes memoryRules.tidy: false, and leaves it out when it is on");
  const novaId = member("Nova").id, before = member("Nova").memory.length, asked = seen.length;
  for (let i = 1; i <= 8; i += 1) await page.evaluate(([id, text]) => window.workforce.edit({ type: "memory.add", id, text }), [novaId, `Tidy fact ${i}`]);
  await tidy.getByRole("button", { name: "Tidy now" }).click();
  const tidied = await until(async () => /^Last tidied \d+ \w+ \d{4}, \d\d:\d\d: 1 removed, 1 merged\.$/.test(await tidy.locator("[data-tidied]").innerText()), 15000);
  const texts = () => member("Nova").memory.map((n) => n.text);
  const tidyCalls = seen.slice(asked).filter((r) => r.body?.messages?.some((m) => m.role === "user" && String(m.content).startsWith("This is the daily tidy of a memory")));
  check(tidied && member("Nova").memory.length === before + 6 && !texts().includes("Tidy fact 1") && !texts().includes("Tidy fact 3") && texts().includes("Tidy facts two and three") && texts().includes("Tidy fact 4") && typeof team().memoryTidiedAt === "string",
    `Tidy now removes one entry and merges two, and says so: ${await tidy.locator("[data-tidied]").innerText()}`);
  check(tidyCalls.length >= 1 && tidyCalls.every((r) => !(r.body.tools?.length)) && tidyCalls.some((r) => /The memory: your own memory\nToday is \d{4}-\d\d-\d\d\./.test(r.body.messages.find((m) => m.role === "user").content)), "the tidy is one call to the agent without any tool");
  const went = tidy.locator("[data-tidy-went]");
  await went.locator("> summary").click();
  const gone = went.locator('[data-went="Tidy fact 1"]');
  check((await went.locator("[data-went]").count()) === 3 && /Nova/.test(await gone.innerText()) && /Removed: too small to matter/.test(await gone.innerText()) && /Merged into: Tidy facts two and three/.test(await went.locator('[data-went="Tidy fact 3"]').innerText()),
    "What the tidy took out lists each entry that went, its memory, and why or what it was merged into");
  await gone.getByRole("button", { name: "Put back" }).click();
  check(await until(() => texts().includes("Tidy fact 1"), 4000) && await until(async () => (await gone.getByRole("button", { name: "Put back" }).count()) === 0, 4000) && texts().filter((t) => t === "Tidy fact 1").length === 1, "Put back adds the entry again, once");
  await shot("21b-memory-tidy.png");
  // The tidy is not a task: it is in no list of executions.
  check(await until(() => readJson("runs.json").some((r) => r.origin === "tidy" && r.status === "succeeded" && !r.parentRunId), 6000), "the tidy is a run with the origin tidy");
  for (const n of member("Nova").memory.filter((x) => /^Tidy fact/.test(x.text))) await page.evaluate(([id, note]) => window.workforce.edit({ type: "memory.drop", id, note }), [novaId, n]);
  await until(() => !texts().some((t) => /^Tidy fact/.test(t)), 4000);
}
await level("project").getByLabel("New project").fill("  Otter   launch ");
await level("project").getByRole("button", { name: "Add project" }).click();
const launch = page.locator('[data-project="Otter launch"]');
await launch.locator("> summary").click();
await launch.getByLabel("About the project").fill("The otter exhibit opens in March.");
await launch.getByLabel("Project name").focus();
await launch.getByLabel("New memory note").fill("Every poster names the date");
await launch.getByRole("button", { name: "Add instruction" }).click();
await launch.locator('[data-panel="instruction"] li', { hasText: "Every poster names the date" }).waitFor();
const project = () => team().projects?.[0];
check(await until(() => project()?.about === "The otter exhibit opens in March.", 4000) && project().name === "Otter launch" && JSON.stringify(project().memory.map((n) => [n.text, n.kind])) === '[["Every poster names the date","instruction"]]'
  && /1 entry/.test(await launch.locator("> summary").innerText()), "a project is added with what it is about and an instruction of its own, in the team file");
const research = page.locator('[data-team-memory="Research"]');
check((await page.locator("[data-team-memory]").evaluateAll((all) => all.map((e) => e.dataset.teamMemory).join("|"))) === "Atlas's team|Research|Launch crew", "every team but Everyone has a memory");
await research.locator("> summary").click();
await research.getByRole("tab", { name: /^Facts/ }).click();
await research.getByLabel("New memory note").fill("Otter counts come from the aquarium");
await research.getByRole("button", { name: "Add fact" }).click();
await research.locator('[data-panel="fact"] li', { hasText: "Otter counts come from the aquarium" }).waitFor();
check(JSON.stringify(Object.keys(team().teamMemory)) === '["dept:research"]' && team().teamMemory["dept:research"][0].text === "Otter counts come from the aquarium" && !("kind" in team().teamMemory["dept:research"][0]), "a team's note is saved under the team's id");
await shot("22-memory-page.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("22-memory-page-dark.png");
await page.emulateMedia({ colorScheme: "light" });
const novaMemory = page.locator('[data-agent-memory="Nova"]');
await novaMemory.locator("> summary").click();
check(await novaMemory.locator('[data-panel="instruction"] li', { hasText: "Keep summaries to three lines." }).isVisible(), "an agent's own memory opens in place on the page");
// 15e2. The rules for the memory (spec section 56): a time, what the CEO keeps, and the rules agents read.
const oldNote = (text, months, more = {}) => ({ at: new Date(Date.now() - months * 31 * 86_400_000).toISOString(), text, ...more });
check(!("memoryRules" in team()) && (await level("rules").getByLabel("Delete old entries after").inputValue()) === "6", "old entries go after 6 months unless the CEO chooses another time");
// An old entry as an import brings it: the app has no way to write one with an old date.
const aged = structuredClone(team());
aged.teamMemory["dept:research"] = [oldNote("Otters were at the old zoo", 4), oldNote("The aquarium's number is on the wall", 4), ...aged.teamMemory["dept:research"]];
const agedFile = path.join(work, "aged.json");
fs.writeFileSync(agedFile, JSON.stringify(aged));
await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, agedFile);
const picked = await page.evaluate(() => window.workforce.importPick());
await page.evaluate((token) => window.workforce.importApply(token), picked.value.token);
check(await until(() => team().teamMemory["dept:research"].length === 3, 6000), "a team file with older entries opens");
if (!(await research.getAttribute("open") !== null)) await research.locator("> summary").click();
await research.getByRole("tab", { name: /^Facts/ }).click();
const keepRow = research.locator("li", { hasText: "on the wall" });
await keepRow.getByRole("button", { name: "Keep", exact: true }).click();
check(await until(() => team().teamMemory["dept:research"].some((n) => n.keep === true && /on the wall/.test(n.text)), 4000) && await keepRow.getByRole("button", { name: "Delete note" }).isDisabled() && await keepRow.getByRole("button", { name: "Kept" }).isVisible(), "Keep marks an entry in the team file, and it cannot be deleted while it is kept");
check(await keepRow.evaluate((li) => li.offsetWidth > li.parentElement.offsetWidth - 2 && li.parentElement.offsetWidth > 500 && li.firstElementChild.offsetWidth > li.offsetWidth / 2), "an entry has the whole width of the page, its text first");
await level("rules").getByLabel("Delete old entries after").selectOption({ label: "3 months" });
const rulesWarning = level("rules").locator("[data-rules-warning]");
check(/^1 entry is older than 3 months\. It is deleted now, and this cannot be undone\./.test(await rulesWarning.innerText()) && team().teamMemory["dept:research"].length === 3 && !("memoryRules" in team()), "a shorter time that deletes entries asks first");
await shot("22b-memory-rules-ask.png");
await rulesWarning.getByRole("button", { name: "Delete 1 entry" }).click();
check(await until(() => team().memoryRules?.months === 3, 4000) && team().teamMemory["dept:research"].map((n) => n.text).join("|") === "The aquarium's number is on the wall|Otter counts come from the aquarium", "after the yes the old entry is gone and the kept one is there");
await level("rules").getByLabel("Your own rules for the memory").fill("Save a decision with its reason.");
await level("rules").getByRole("button", { name: "Save rules" }).click();
await novaMemory.locator("[data-agent-rules] > summary").click();
await novaMemory.getByLabel("Delete old entries after").selectOption({ label: "Never" });
await novaMemory.getByLabel("Rules for this agent's memory").fill("Only otter facts.");
await novaMemory.getByRole("button", { name: "Save rules" }).click();
check(await until(() => team().memoryRules?.text === "Save a decision with its reason." && JSON.stringify(member("Nova").memoryRules) === '{"months":0,"text":"Only otter facts."}', 4000), "the CEO's rules, and an agent's own, are in the team file");
await shot("22c-memory-rules.png");
// A task of the project: the agent reads the project and its team.
await tasks("Live team");
await page.getByLabel("Assign to").selectOption({ label: "Nova, Market Researcher" });
await page.getByLabel("Project", { exact: true }).selectOption({ label: "Otter launch" });
await page.getByLabel("What should Nova do?").fill("Draft the launch poster");
const posterCalls = seen.length;
await page.getByRole("button", { name: "Send", exact: true }).click();
const poster = await until(() => { const r = readJson("runs.json").find((x) => x.input === "Draft the launch poster"); return r?.status === "succeeded" && r; }, 8000);
const posterPrompt = seen.slice(posterCalls).find((r) => r.body?.messages)?.body.messages[0].content ?? "";
check(poster?.projectId === project().id && /## The Otter launch project\nThe otter exhibit opens in March\.\n\n### What [^\n]+ wants in this project\n[^\n]+\n- \d{4}-\d\d-\d\d: Every poster names the date/.test(posterPrompt)
  && /## The Research team\n\n### Team notes\n[^\n]+\n(?:- [^\n]+\n)*- \d{4}-\d\d-\d\d: Otter counts come from the aquarium/.test(posterPrompt) && posterPrompt.indexOf("## The Otter launch project") < posterPrompt.indexOf("## The Research team") && posterPrompt.indexOf("## The Research team") < posterPrompt.indexOf("## Your memory"),
  "a task with a project carries it on the run, and the agent reads the project, then its team, then its own memory");
check(seen.slice(posterCalls).find((r) => r.body?.messages).body.tools.some((t) => t.function.name === "memory_read"), "and it has the memory_read tool");
check(/- Your own facts, preferences and commitments are not deleted because of their age\. Those of a project, a team and the company are deleted after 3 months\./.test(posterPrompt) && posterPrompt.includes("### The CEO's rules for the memory\nSave a decision with its reason.") && posterPrompt.includes("These win over the rules above.\nOnly otter facts."), "and it reads the rules for the memory");
// A card of the project, from the composer and in the card editor.
await page.getByLabel("Assign to").selectOption({ label: "You, CEO" });
await page.getByLabel("What should You do?").fill("Book the otter venue");
await page.getByRole("button", { name: "Add card", exact: true }).click();
const venue = () => team().cards.find((c) => c.title === "Book the otter venue");
const venueCard = page.locator(".kcard", { hasText: "Book the otter venue" });
check(await until(() => venue()?.projectId === project().id, 4000) && (await venueCard.locator("[data-card-project]").innerText()) === "Otter launch", "a card made with a project keeps it and shows it on the board");
await venueCard.click();
check((await dialog.getByLabel("Project", { exact: true }).locator("option:checked").innerText()) === "Otter launch", "the card editor has the Project menu");
await dialog.getByLabel("Project", { exact: true }).selectOption({ label: "No project" });
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(await until(() => venue() && !("projectId" in venue()), 4000), "and taking the project off a card leaves nothing about it");
await page.evaluate((id) => window.workforce.edit({ type: "card.delete", id }), venue().id);
// A scheduled job of the project.
await nav("Scheduled Jobs");
await page.getByRole("button", { name: "New scheduled job" }).click();
await dialog.getByRole("combobox", { name: /^Agent/ }).selectOption({ label: "Nova, Market Researcher" });
await dialog.getByLabel("Schedule name").fill("Launch report");
await dialog.getByLabel("What the agent should do").fill("Say how the launch is going.");
await dialog.getByLabel("Project", { exact: true }).selectOption({ label: "Otter launch" });
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(await until(() => member("Nova").schedules[0]?.projectId === project().id, 4000) && (await page.locator('[data-job="Launch report"] [data-job-project]').innerText()) === "Project Otter launch", "a scheduled job can name a project");
await page.evaluate((id) => window.workforce.edit({ type: "schedule.delete", id }), member("Nova").schedules[0].id);
// Archived, a project keeps its memory and is off the menus.
await nav("Company Memory");
await launch.locator("> summary").click();
await launch.getByRole("button", { name: "Archive" }).click();
check(await until(() => project().archived === true, 4000) && await until(async () => /Archived/.test(await launch.locator("> summary").innerText()), 4000) && project().memory.length === 1, `an archived project keeps its memory: ${project().archived} ${project().memory.length} ${await launch.locator("> summary").innerText()}`);
await tasks("Live team");
check((await page.getByLabel("Project", { exact: true }).count()) === 0, "and is no longer offered for new work");
await page.getByLabel("Assign to").selectOption({ label: "Everyone" });
await tasks("Tasks");

// 15f. Avatars (spec section 21): a face for every member, chosen in the editor
await nav("Agent");
check((await faceIn(page.locator('[data-member="Nova"]'))) === autoRobot("Nova") && (await faceIn(page.locator('[data-member="Atlas"]'))) === autoRobot("Atlas") && autoRobot("Nova") !== autoRobot("Atlas") && !("avatar" in member("Nova")),
  `an agent without a choice has the robot of its place in the team: ${autoRobot("Nova")}`);
await editAt("Agent", "Nova", async () => {
  const pick = dialog.locator("[data-avatar-pick]");
  check((await pick.getByRole("radio").count()) === 13 && (await pick.getByRole("radio", { name: "Automatic" }).getAttribute("aria-checked")) === "true", "the agent's editor offers Automatic and the twelve robots");
  await pick.getByRole("radio", { name: "Robot 7", exact: true }).click();
  await shot("23-avatar-agent.png");
});
check(member("Nova").avatar === "robot-7" && (await faceIn(page.locator('[data-member="Nova"]'))) === "robot-7", "a robot picked in the editor is saved and shown in the list");
await nav("Org Chart");
await page.locator("[data-expand-all]").click();
check((await faceIn(box("Nova"))) === "robot-7" && (await faceIn(box("You"))) === "person-1", "the org chart draws the same faces, and a person without a choice is the first drawing");
await nav("Teams");
check((await faceIn(crew("Research"))) === "robot-7", "and so do the teams");
await editAt("Agent", "Nova", async () => dialog.locator("[data-avatar-pick]").getByRole("radio", { name: "Automatic" }).click());
check(!("avatar" in member("Nova")), "back on Automatic nothing about it is stored");
const picture = path.join(work, "picture.png");
fs.writeFileSync(picture, Buffer.from((await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 640; c.height = 420;
  const pen = c.getContext("2d"), bits = pen.createImageData(640, 420);
  for (let i = 0; i < bits.data.length; i++) bits.data[i] = i % 4 === 3 ? 255 : (i * 2654435761) >>> 24;
  pen.putImageData(bits, 0, 0);
  return c.toDataURL("image/png");
})).split(",")[1], "base64"));
await editAt("Human", "You", async () => {
  const pick = dialog.locator("[data-avatar-pick]");
  check((await pick.getByRole("radio").evaluateAll((all) => all.map((e) => e.getAttribute("aria-label")).join("|"))) === "Man 1|Woman 1|Man 2|Woman 2|Man 3|Woman 3|Man 4|Woman 4"
    && /travels with an export/.test(await pick.innerText()) && (await pick.getByRole("button", { name: "Remove photo" }).count()) === 0, "a person's editor offers the eight drawings and a photo, and says the photo travels with an export");
  await pick.getByRole("radio", { name: "Woman 2" }).click();
});
check(member("You").avatar === "person-4" && (await faceIn(page.locator('[data-member="You"]'))) === "person-4", "a drawing picked for a person is saved and shown");
await editAt("Human", "You", async () => {
  const pick = dialog.locator("[data-avatar-pick]");
  await pick.getByLabel("Photo file").setInputFiles(picture);
  await pick.getByRole("radio", { name: "Your photo" }).waitFor();
  await shot("23-avatar-person.png");
});
const photo = member("You").photo ?? "";
const photoSize = await page.evaluate((src) => new Promise((done) => { const i = new Image(); i.onload = () => done(`${i.naturalWidth}x${i.naturalHeight}`); i.onerror = () => done("broken"); i.src = src; }), photo);
check(member("You").avatar === "photo" && photo.startsWith("data:image/jpeg;base64,") && Buffer.from(photo.split(",")[1], "base64").length <= 30000 && photoSize === "160x160",
  `a picture of one's own is cut square, scaled to 160 by 160 and saved as a JPEG of at most 30 000 bytes: ${photoSize}, ${Buffer.from(photo.split(",")[1] ?? "", "base64").length} bytes`);
check((await faceIn(page.locator('[data-member="You"]'))) === "photo" && await page.locator('[data-member="You"] [data-avatar] img').evaluate((i) => i.complete && i.naturalWidth === 160), "and the photo is their face in the list");
await editAt("Human", "You", async () => dialog.locator("[data-avatar-pick]").getByRole("button", { name: "Remove photo" }).click());
check(!("photo" in member("You")) && !("avatar" in member("You")) && (await faceIn(page.locator('[data-member="You"]'))) === "person-1", "removing the photo removes it from the team file");
await tasks("Tasks");

// 15g. CEO Update (spec section 23): what the agents report, with filters, a search and the count of what was not opened
await nav("Scheduled Jobs");
await page.getByRole("button", { name: "New scheduled job" }).click();
await dialog.getByRole("combobox", { name: /^Agent/ }).selectOption({ label: "Nova, Market Researcher" });
await dialog.getByLabel("Schedule name").fill("Otter brief");
check((await dialog.getByLabel("What it tells me").locator("option").allInnerTexts()).join("|") === "Everything it reports|Only what I must act on|On my phone only, when I must act|Only problems|Nothing: Execution only", "a job says what it tells the CEO");
await dialog.getByLabel("What it tells me").selectOption("act");
await dialog.getByLabel("What the agent should do").fill("Say one thing about otters.");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await page.getByRole("button", { name: "Run Otter brief now" }).click();
const brief = await until(() => { const r = readJson("runs.json").find((x) => x.jobName === "Otter brief"); return r?.status === "succeeded" && r; }, 8000);
check(brief?.input === "Say one thing about otters." && brief.memberId === member("Nova").id && brief.job === member("Nova").schedules.find((x) => x.name === "Otter brief").id, "a scheduled job run by hand records the id of its job, and its name");
await page.evaluate((id) => window.workforce.edit({ type: "schedule.delete", id }), member("Nova").schedules[0].id);
const unopened = async () => Number((await page.locator("nav [data-unopened]").innerText().catch(() => "0")).trim());
const pillCount = async (id) => Number((await page.locator(`[data-ceo-update] [data-show="${id}"] .count`).innerText()).trim());
await nav("CEO Update");
const updates = page.locator("[data-update]");
// The run reaches the window a moment after it reaches the file.
await until(async () => (await updates.first().getAttribute("data-update")) === "An aquarium asks for otter facts; answer by Friday." && (await unopened()) === await page.locator('[data-update][data-new="true"]').count(), 4000);
const unopenedBefore = await unopened();
check(unopenedBefore > 0 && unopenedBefore === await page.locator('[data-update][data-new="true"]').count() && (await pillCount("all")) === await updates.count() && (await page.locator("[data-day]").first().locator("> summary h2").innerText()) === "Today"
  && await page.locator("[data-day]").first().evaluate((d) => d.open), `CEO Update lists what the agents reported, today open, and the sidebar counts what was not opened: ${unopenedBefore}`);
check((await updates.first().getAttribute("data-update")) === "An aquarium asks for otter facts; answer by Friday." && (await updates.first().getAttribute("data-kind")) === "report" && /Nova · Otter brief/.test(await updates.first().innerText()) && (await faceIn(updates.first())) === autoRobot("Nova")
  && (await updates.first().locator("[data-topic]").innerText()) === "Opportunity" && (await updates.first().locator(".up-preview").count()) === 0, "the newest is first: what the report found as its title, with its topic, the agent with its avatar and the name of the job");
check((await page.locator("[data-update]", { hasText: "Looking back at this task" }).count()) === 0 && (await pillCount("all")) === (await pillCount("tasks")) + 1, "a look back is not an entry, and every entry but the report is a task");
await page.locator('[data-show="opportunity"]').click();
check((await updates.count()) === 1 && (await pillCount("opportunity")) === 1 && (await pillCount("schedule")) === 0, "Opportunities shows what a report said is one");
await updates.first().locator(".up-head").click();
check(/^Sea otters hold hands/.test(await page.locator("aside[data-update-panel] .output").innerText()) && !/CEO:/.test(await page.locator("aside[data-update-panel]").innerText()), "it opens to the report without its lines for CEO Update");
await page.getByRole("button", { name: "Close the update" }).click();
await page.locator('[data-show="risk"]').click();
check((await updates.count()) === (await pillCount("risk")) && (await page.locator("[data-update]:not(.problem)").count()) === 0, `Risks shows the tasks that failed: ${await pillCount("risk")}`);
await page.locator('[data-show="all"]').click();
await page.getByLabel("Search CEO Update").fill("launch poster");
check(await until(async () => (await updates.count()) === 1, 4000) && (await updates.first().getAttribute("data-update")) === "Draft the launch poster", "the search finds an entry by its words");
await updates.first().locator(".up-head").click();
const panel = page.locator("aside[data-update-panel]");
check((await panel.getAttribute("data-update-panel")) === "Draft the launch poster" && (await updates.count()) === 1 && (await page.locator("dialog[open]").count()) === 0
  && (await panel.boundingBox()).x > (await updates.first().boundingBox()).x + 100, "an update opens in a panel docked beside the list, not in a window of its own (spec section 32)");
check((await panel.locator(".output").innerText()) === poster.output && (await unopened()) === unopenedBefore - 2 && (await updates.first().getAttribute("data-new")) === null
  && !/opened/.test(fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8")), "an entry opens to the whole answer, and is then no longer counted, on this computer only");
await shot("24-ceo-update.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("24-ceo-update-dark.png");
await page.emulateMedia({ colorScheme: "light" });
await panel.getByRole("button", { name: "Close the update" }).click();
check((await panel.count()) === 0, "the panel closes");
await updates.first().locator(".up-head").click();
await panel.getByRole("button", { name: "Open the task in Tasks" }).click();
check(await until(async () => (await page.getByRole("radio", { name: "Execution" }).getAttribute("aria-checked")) === "true", 4000), "and its link opens the task in Tasks");
await tasks("Tasks");

// 15h. The two ladders (spec section 24): goals on CEO Goals (spec section 36), Projects under Work, and the CEO's own notes
check(!("goals" in team()) && !("ceoNotes" in team()), "before a goal or a note is added, the team file has nothing about them");
await nav("Company Profile");
check((await page.locator("[data-goals]").count()) === 0 && (await page.getByLabel("New goal").count()) === 0, "the Company Profile page no longer holds the goals");
await nav("CEO Goals");
const goalsBox = page.locator("[data-goals]");
// The loop picture (spec section 36): with no loop to follow it plays the example, and can be paused and hidden.
{
  const picture = page.locator("[data-goal-picture]");
  const at = () => picture.evaluate((e) => `${e.dataset.goalPicture} ${e.dataset.stop}`);
  const first = await at();
  check((await picture.locator("[data-picture-stop]").evaluateAll((all) => all.map((e) => e.dataset.pictureStop).join("|"))) === "Goal|Evaluate and plan|Approve|Act|Review|Goal reached" && first.startsWith("example")
    && await until(async () => (await at()) !== first, 6000), "CEO Goals shows the loop picture with its six stops, and the example moves on by itself");
  await picture.getByRole("button", { name: "Pause" }).click();
  const held = await at();
  await sleep(4200);
  check((await at()) === held && (await picture.getByRole("button", { name: "Play" }).count()) === 1, "Pause holds the picture");
  await picture.getByRole("button", { name: "Play" }).click();
  await picture.getByRole("button", { name: "Hide" }).click();
  check((await picture.locator("[data-picture-stop]").count()) === 0 && (await page.evaluate(() => localStorage.getItem("goal.picture"))) === "hidden", "Hide folds the picture, and the choice is kept on this device");
  await picture.getByRole("button", { name: "Show" }).click();
}
for (const g of ["Open a second shop", "Sell online"]) {
  await goalsBox.getByLabel("New goal").fill(g);
  await goalsBox.getByRole("button", { name: "Add goal" }).click();
  await goalsBox.locator(`[data-goal="${g}"]`).waitFor();
}
await goalsBox.getByLabel("New goal").fill("sell ONLINE");
await goalsBox.getByRole("button", { name: "Add goal" }).click();
check(await goalsBox.getByRole("alert").filter({ hasText: "That goal is already there." }).waitFor({ timeout: 4000 }).then(() => true, () => false) && team().goals.map((g) => g.name).join("|") === "Open a second shop|Sell online", "goals are added on the CEO Goals page, and the same goal twice is refused");
await goalsBox.getByLabel("New goal").fill("");
await goalsBox.getByLabel("Reached: Sell online").click();
check(await until(() => team().goals[1].achieved === true && !("achieved" in team().goals[0]), 4000) && !("goalLoops" in team())
  && (await goalsBox.locator("[data-goal-state]").allInnerTexts()).join("|") === "Not started|Not started", "a goal is ticked as reached, and a goal without a loop says Not started");
await shot("26-goals.png");
await nav("Projects");
check((await page.locator('[data-projects-page] .rows.cards > li').count()) >= 1 && (await page.locator('[data-projects-page] [role="radio"][aria-checked="true"]').innerText()) === "Cards" && (await page.locator("[data-projects-page] details[data-project]").count()) === 0, "projects are cards first, and none is open");
await page.locator("[data-projects-page]").getByRole("radio", { name: "List" }).click();
check(await until(async () => (await page.locator("[data-projects-page] details[data-project]").count()) >= 1 && (await page.locator("[data-projects-page] .rows.cards").count()) === 0, 4000) && (await page.evaluate(() => localStorage.getItem("projects.layout"))) === "list", "the switch shows the projects as a list, and the choice is kept on this device");
await page.locator("[data-projects-page]").getByRole("radio", { name: "Cards" }).click();
const proj = page.locator('[data-projects-page] [data-project="Otter launch"]');
await page.locator('[data-project-card="Otter launch"]').getByRole("button", { name: "Details" }).click();
await proj.getByRole("button", { name: "Open again" }).click();
await until(() => !project().archived, 4000);
check(!("goal" in project()) && (await proj.getByLabel("Goal", { exact: true }).locator("option").allInnerTexts()).join("|") === "No goal|Open a second shop|Sell online (reached)", "the Projects page is under Work, and a project has a menu of the company's goals");
await proj.getByLabel("Goal", { exact: true }).selectOption({ label: "Open a second shop" });
check(await until(() => project().goal === "Open a second shop", 4000) && (await proj.locator("[data-project-goal]").innerText()) === "Open a second shop", "a project says which goal it serves");
check((await proj.locator("[data-project-task]").first().getAttribute("data-project-task")) === "Draft the launch poster" && (await proj.locator("[data-project-task]").first().locator("[data-task-state]").innerText()) === "Completed", "and lists its tasks, newest first, each with its state");
// Renamed, a goal is renamed on its projects too.
await nav("CEO Goals");
await goalsBox.locator('[data-goal="Open a second shop"]').getByLabel("Goal", { exact: true }).fill("Open a second kite shop");
await goalsBox.getByLabel("New goal").focus();
check(await until(() => team().goals[0].name === "Open a second kite shop" && project().goal === "Open a second kite shop", 4000), "renaming a goal renames it on its projects");
await goalsBox.getByRole("button", { name: "Remove goal: Sell online" }).click();
check(await until(() => team().goals.length === 1, 4000), "a goal is removed");
// New task on a project: the composer opens with the project chosen, and the agent is told the goal.
await nav("Projects");
await page.locator('[data-project-card="Otter launch"]').getByRole("button", { name: "Details" }).click();
await proj.getByRole("button", { name: "New task" }).click();
check(await until(async () => (await page.getByLabel("Project", { exact: true }).locator("option:checked").innerText().catch(() => "")) === "Otter launch", 4000), "New task on a project opens the new-task box with the project chosen");
await page.getByLabel("Assign to").selectOption({ label: "Nova, Market Researcher" });
await page.getByLabel("What should Nova do?").fill("Name the otter mascot");
const goalCalls = seen.length;
await page.getByRole("button", { name: "Send", exact: true }).click();
const mascot = await until(() => { const r = readJson("runs.json").find((x) => x.input === "Name the otter mascot"); return r?.status === "succeeded" && r; }, 8000);
const goalPrompt = seen.slice(goalCalls).find((r) => r.body?.messages)?.body.messages[0].content ?? "";
check(mascot?.projectId === project().id && goalPrompt.includes("## The Otter launch project\nIt serves the goal: Open a second kite shop.\nThe otter exhibit opens in March."), "and the project's part of the prompt starts with the goal it serves");
await page.getByLabel("Assign to").selectOption({ label: "Everyone" });
await nav("Projects");
await page.locator('[data-project-card="Otter launch"]').getByRole("button", { name: "Details" }).click();
check(await until(async () => (await proj.locator("[data-project-task]").first().getAttribute("data-project-task")) === "Name the otter mascot", 4000) && /2 tasks/.test(await proj.locator("> summary").innerText()), `the new task is first on the project's list: ${await proj.locator("[data-project-task]").evaluateAll((a) => a.map((e) => e.dataset.projectTask).join("|"))} ${await proj.locator("> summary").innerText()}`);
// A project has an assignee, and its tasks go to its members (spec section 34).
check((await proj.locator("[data-project-assignee]").innerText()) === "Not assigned", "a project with no assignee says so");
await proj.getByLabel("Assigned to").selectOption({ label: "Nova, Market Researcher" });
check(await until(async () => project().memberId === member("Nova").id && !("teamId" in project()) && (await proj.locator("[data-project-assignee]").innerText()) === "Nova", 4000), "a project is assigned to one agent");
await shot("27-project-assignee.png");
await proj.getByRole("button", { name: "New task" }).click();
check(await until(async () => (await page.getByLabel("Assign to").locator("option").allInnerTexts()).join("|") === "Nova, Market Researcher", 4000) && (await page.getByLabel("What should Nova do?").count()) === 1, "a new task of that project can only go to its member");
const outsider = await page.evaluate(([projectId, to]) => window.workforce.giveTask({ text: "Count the kites", projectId, to }), [project().id, member("Atlas").id]);
check(outsider.ok === false && outsider.error === "This task belongs to the project Otter launch. Give it to one of the project's members.", "given to someone outside the project, the app refuses with the project's name");
await nav("Projects");
await page.locator('[data-project-card="Otter launch"]').getByRole("button", { name: "Details" }).click();
await proj.getByLabel("Assigned to").selectOption({ index: 0 });
check(await until(() => !("memberId" in project()) && !("teamId" in project()), 4000), "and to no one again");
await shot("27-projects.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("27-projects-dark.png");
await page.emulateMedia({ colorScheme: "light" });
// CEO Notes (spec section 25): sticky notes on a board, which no agent reads.
await nav("CEO Notes");
const notesPage = page.locator("[data-ceo-notes]");
const sticky = (text) => notesPage.locator(`[data-note^="${text}"]`);
const placeOf = (loc) => loc.evaluate((e) => [parseInt(e.style.left, 10), parseInt(e.style.top, 10)].join(","));
check(await notesPage.getByText("No notes yet.").isVisible(), "CEO Notes starts as an empty board");
for (const n of ["Ask the zoo about a joint ticket", "Zebra kites for the kite festival", "Call the printer"]) {
  await notesPage.getByRole("button", { name: "Add note" }).click();
  const box = notesPage.locator('[data-note=""] textarea');
  await box.waitFor();
  if (n.startsWith("Ask")) check(await box.evaluate((e) => e === document.activeElement) && (await notesPage.locator('[data-note=""]').getAttribute("data-color")) === "yellow", "Add note makes a yellow note and puts the cursor in it");
  await box.fill(n);
  await notesPage.getByLabel("Search notes").focus();
  await sticky(n).waitFor();
}
const noteOf = (text) => team().ceoNotes.find((n) => n.text.startsWith(text));
check(team().ceoNotes.map((n) => n.text[0]).join("") === "CZA" && team().ceoNotes.every((n) => JSON.stringify(Object.keys(n)) === '["id","text","at","x","y"]')
  && [await placeOf(sticky("Ask")), await placeOf(sticky("Zebra")), await placeOf(sticky("Call"))].join(" ") === "20,20 240,20 460,20",
  "a new note goes first in the list and is given the first free place on the grid, so the older notes stay where they are");
const paper = await sticky("Zebra").evaluate((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.width, c.height, c.boxShadow !== "none"].join(" "); });
check(paper === "rgb(255, 241, 118) 200px 170px true", "a note is a yellow paper square of 200 by 170 with a shadow");
await sticky("Zebra").hover();
await sticky("Zebra").getByRole("radio", { name: "Pink" }).click();
check(await until(() => noteOf("Zebra").color === "pink", 4000) && (await sticky("Zebra").evaluate((e) => getComputedStyle(e).backgroundColor)) === "rgb(255, 158, 199)" && (await sticky("Zebra").getByRole("radio").count()) === 6, "a note takes one of the six colours");
await sticky("Zebra").locator("textarea").fill("Zebra kites for the school festival");
await notesPage.getByLabel("Search notes").focus();
check(await until(() => !!noteOf("Zebra kites for the school"), 4000) && team().ceoNotes.length === 3, "a note is edited where it is");
// Dragged, a note is where it was dropped, and above the others.
const from = await sticky("Ask").boundingBox();
await page.mouse.move(from.x + 100, from.y + 6);
await page.mouse.down();
await page.mouse.move(from.x + 160, from.y + 150, { steps: 6 });
await page.mouse.move(from.x + 330, from.y + 206, { steps: 6 });
await page.mouse.up();
check(await until(() => noteOf("Ask").x === 250 && noteOf("Ask").y === 220, 4000) && (await placeOf(sticky("Ask"))) === "250,220"
  && (await sticky("Ask").evaluate((e) => Number(e.style.zIndex))) > (await sticky("Zebra").evaluate((e) => Number(e.style.zIndex))), "dragging a note moves it, saves its place, and leaves it above the others");
await notesPage.getByLabel("Search notes").fill("zebra");
check(await until(async () => (await notesPage.locator(".sticky.dim").count()) === 2, 4000) && !(await sticky("Zebra").evaluate((e) => e.classList.contains("dim"))) && (await notesPage.locator(".sticky").count()) === 3, "the search dims the notes that do not match");
await notesPage.getByLabel("Search notes").fill("");
await shot("28-ceo-notes.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("28-ceo-notes-dark.png");
await page.emulateMedia({ colorScheme: "light" });
const noteCalls = seen.length;
await sticky("Zebra").hover();
await sticky("Zebra").getByRole("button", { name: "Make it a task" }).click();
check(await until(async () => (await page.locator(".composer textarea").first().inputValue().catch(() => "")) === "Zebra kites for the school festival", 4000) && team().ceoNotes.length === 3, "Make it a task opens the new-task box with the note as its text, and the note stays");
await page.locator(".composer textarea").first().fill("");
await nav("CEO Notes");
await sticky("Call").hover();
await sticky("Call").getByRole("button", { name: "Delete note" }).click();
check(await until(async () => team().ceoNotes.length === 2 && (await notesPage.getByRole("button", { name: "Undo" }).isVisible()), 4000), "a note is deleted without a question, with Undo");
await notesPage.getByRole("button", { name: "Undo" }).click();
check(await until(() => team().ceoNotes.length === 3 && team().ceoNotes[0].text === "Call the printer", 4000) && (await placeOf(sticky("Call"))) === "460,20" && (await notesPage.getByRole("button", { name: "Undo" }).count()) === 0, "Undo puts it back where it was, once");
check(seen.length === noteCalls && !seen.some((r) => JSON.stringify(r.body ?? "").includes("Ask the zoo about a joint ticket")), "no CEO note was ever sent to a model");

// 15i. Company Ontology (spec section 26): the company in pages, which every agent can open
check(!("ontology" in team()), "before a page is added, the team file has nothing about the ontology");
await nav("Company Ontology");
const onto = page.locator("[data-ontology]");
const DEFAULTS = "Business|Customers|Suppliers|Products and Services|Processes|Rules|Policies|Systems|People and Roles|Glossary";
const defaults = async () => (await onto.locator("[data-default] b").allInnerTexts()).join("|");
check((await defaults()) === DEFAULTS && await onto.locator('[data-default-open="Business"]').isVisible() && /0 of 40 pages/.test(await onto.innerText()), "a new company sees the ten default pages, the first one open");
await shot("30-ontology-default.png");
// Spec section 74: an agent reads email and files and proposes pages. Here only the sheet: nothing is authorised, so nothing is read.
{
  const runsBefore = readJson("runs.json").length, sheet = page.locator("dialog[open]");
  check((await onto.locator("[data-scan-button]").innerText()).trim() === "Update from Sources…", "the Company Ontology page has the button Update from Sources… beside Add page");
  check((await onto.locator("[data-proposals] small").innerText()) === "Nothing waits for you" && (await onto.locator("[data-scans] small").innerText()) === "0 so far", "under About the CEO are the rows Proposals and Scans, with their counts");
  await onto.locator("[data-scan-button]").click();
  await sheet.waitFor();
  check((await sheet.getAttribute("aria-label")) === "Update the Company Ontology from sources" && (await sheet.locator("h3").allInnerTexts()).join("|") === "What to read|Who reads it|What will happen", "the sheet opens with What to read, Who reads it and What will happen");
  check((await sheet.locator("[data-scan-lead]").innerText()) === "An agent reads what you choose here and proposes pages. You decide on each proposal. Nothing is read until you press the button below."
    && (await sheet.locator("[data-scan-statement] li").count()) === 5 && (await sheet.locator("[data-scan-statement] li").first().innerText()) === "Read only. The agent gets tools that read and no others, and the app checks each call."
    && (await sheet.locator("[data-scan-repeat-note]").innerText()) === "Off: this one scan only.", "the sheet says what will happen in five lines, and that this is one scan only");
  check((await sheet.locator("[data-scan-no-email]").count()) === 1 ? (await sheet.getByRole("switch", { name: "Email" }).isDisabled()) : (await sheet.getByRole("switch", { name: "Email" }).getAttribute("aria-checked")) === "false", "Email is off at first, and dimmed while no email connector is connected in the app");
  check((await sheet.locator("[data-scan-authorise]").innerText()) === "Authorise This Scan" && await sheet.locator("[data-scan-authorise]").isDisabled() && await sheet.locator("[data-scan-pick]").isVisible(), "Authorise This Scan is dimmed until something to read and an agent are chosen");
  await sheet.getByRole("switch", { name: "Repeat on a schedule" }).click();
  check((await sheet.locator("[data-scan-authorise]").innerText()) === "Authorise and Schedule" && /^A standing authorisation: the job Ontology scan runs the same read-only scan every day at 9:00 until the day you pick, at most 365 days from today\./.test(await sheet.locator("[data-scan-repeat-note]").innerText())
    && (await sheet.getByLabel("How often").inputValue()) === "daily", "with Repeat on a schedule the button is Authorise and Schedule, every day at first");
  await shot("30b-ontology-scan-sheet.png");
  await sheet.locator("[data-scan-cancel]").click();
  await sheet.waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  check(readJson("runs.json").length === runsBefore && !("ontologyScans" in team()) && !("ontologyScanStanding" in team()) && !team().members.some((m) => m.schedules.some((s) => s.id === "ontology-scan")), "Cancel reads nothing: no run, no record of a scan, no standing authorisation and no job");
  await onto.locator("[data-proposals]").click();
  check((await onto.locator("[data-proposals-open] [data-no-proposals]").innerText()) === "No proposals wait for you." && await onto.locator("[data-accept-all]").isDisabled(), "Proposals says that none wait, and Accept All is dimmed");
  await onto.locator("[data-scans]").click();
  check(/None\. No scan runs by itself\./.test(await onto.locator("[data-standing]").innerText()) && (await onto.locator("[data-no-scans]").innerText()) === "No scan yet.", "Scans shows no standing authorisation and no scan yet");
  await onto.locator('[data-default="Business"]').click();
}
await onto.locator('[data-default="Systems"]').click();
check((await onto.locator('[data-default-open="Systems"] .onto-plain h3').allInnerTexts()).join("|") === "WHAT WE USE|WHAT EACH ONE HOLDS|WHO MAY USE IT|WHICH ONE IS RIGHT WHEN TWO DIFFER" && !("ontology" in team()), "a default page shows its headings, and is not in the team file");
await onto.getByRole("button", { name: "Fill in this page" }).click();
check((await onto.getByLabel("Page title").inputValue()) === "Systems" && !("ontology" in team()), "Fill in this page opens the editor, and nothing is saved yet");
await onto.getByRole("button", { name: "Cancel" }).click();
await onto.getByRole("button", { name: "Add page" }).click();
check((await onto.getByRole("menuitem").allInnerTexts()).join("|") === `${DEFAULTS}|Empty page`, "Add page offers the ten default pages and an empty page");
await onto.getByRole("menuitem", { name: "Customers" }).click();
await onto.getByLabel("Page text").waitFor();
check(/^[^\n#]+\.\n\nWHO THEY ARE\n/.test(await onto.getByLabel("Page text").inputValue()), "a starter comes with a few headings to fill in");
await onto.getByLabel("Page text").fill("Cafes and offices in the east.\n\nWHAT THEY NEED\n\n- Fresh kites every week\n    Colour: red\n");
await onto.getByRole("button", { name: "Save page" }).click();
const openPage = onto.locator('[data-page-open="Customers"]');
await openPage.waitFor();
check(await until(() => team().ontology?.[0]?.text.includes("Cafes and offices in the east."), 4000) && JSON.stringify(Object.keys(team().ontology[0])) === '["id","title","text","updatedAt"]'
  && /Cafes and offices in the east\./.test(await onto.locator('[data-page="Customers"]').innerText()) && (await openPage.locator(".onto-plain h3").innerText()) === "WHAT THEY NEED" && (await openPage.locator(".onto-plain").innerText()).includes("- Fresh kites every week\n    Colour: red"),
  "a page is saved as plain text in the team file, listed with its first line, and read as it is written with its headings");
check((await defaults()) === DEFAULTS.replace("Customers|", ""), "a page that is saved is no longer among the defaults");
await onto.getByRole("button", { name: "Add page" }).click();
check(!(await onto.getByRole("menuitem").allInnerTexts()).includes("Customers"), "a starter that is there is no longer offered");
await onto.getByRole("menuitem", { name: "Empty page" }).click();
await onto.getByLabel("Page title").fill("customers");
await onto.getByLabel("Page text").fill("Twice.");
await onto.getByRole("button", { name: "Save page" }).click();
check(await onto.getByRole("alert").filter({ hasText: "A page with that title is already there." }).waitFor({ timeout: 4000 }).then(() => true, () => false), "two pages cannot have the same title");
await onto.getByLabel("Page title").fill("Refund policy");
await onto.getByLabel("Page text").fill("We refund within 14 days of delivery.");
await onto.getByRole("button", { name: "Save page" }).click();
await onto.locator('[data-page-open="Refund policy"]').waitFor();
// Text files, and Markdown files as before, become pages, by their names; a page that is there is replaced after a yes.
await onto.getByLabel("Text files").setInputFiles([{ name: "Glossary.txt", mimeType: "text/plain", buffer: Buffer.from("Kite: what we sell.\n") }, { name: "Customers.md", mimeType: "text/markdown", buffer: Buffer.from("# Customers\n\nSchools in the east.\n") }]);
check(await until(() => team().ontology.map((p) => p.title).join("|") === "Customers|Refund policy|Glossary", 4000) && /already a page “Customers”/.test(await onto.getByRole("alertdialog").innerText()) && team().ontology[0].text.includes("Cafes"),
  "a text or Markdown file becomes a page named after it, and a page that is there waits for a yes");
await onto.getByRole("alertdialog").getByRole("button", { name: "Replace" }).click();
check(await until(() => team().ontology[0].text === "# Customers\n\nSchools in the east.\n", 4000) && team().ontology.length === 3, "after the yes the page is replaced");
await onto.locator('[data-page="Customers"]').click();
check(await openPage.locator(".md").waitFor({ timeout: 4000 }).then(() => true, () => false), "a page written in Markdown is still drawn as Markdown");
const pagesDir = path.join(work, "pages");
fs.mkdirSync(pagesDir);
await app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }); }, pagesDir);
await onto.getByRole("button", { name: "Save all as files…" }).click();
check(await until(() => fs.readdirSync(pagesDir).sort().join("|") === "Customers.txt|Glossary.txt|Refund policy.txt", 4000) && fs.readFileSync(path.join(pagesDir, "Customers.txt"), "utf8") === "# Customers\n\nSchools in the east.\n", "every page is saved as a text file in the folder chosen");
await shot("30-ontology.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("30-ontology-dark.png");
await page.emulateMedia({ colorScheme: "light" });
// Every agent knows the pages and can open them.
await tasks("Live team");
await page.getByLabel("Assign to").selectOption({ label: "Nova, Market Researcher" });
await page.getByLabel("What should Nova do?").fill("Say who our customers are");
const ontoCalls = seen.length;
await page.getByRole("button", { name: "Send", exact: true }).click();
await until(() => readJson("runs.json").find((x) => x.input === "Say who our customers are")?.status === "succeeded", 8000);
const ontoCall = seen.slice(ontoCalls).find((r) => r.body?.messages);
check(ontoCall.body.messages[0].content.includes("## Company ontology\nThe company in pages. Open one with ontology_read, or look through all of them with ontology_search, when the task touches it.\n- Customers: Schools in the east.\n- Refund policy: We refund within 14 days of delivery.\n- Glossary: Kite: what we sell.")
  && ["ontology_read", "ontology_search"].every((n) => ontoCall.body.tools.some((t) => t.function.name === n)) && !ontoCall.body.tools.some((t) => /ontology_(save|write|add)/.test(t.function.name)),
  "an agent reads the list of pages in its prompt and has ontology_read and ontology_search, and no tool to write them");
await page.getByLabel("Assign to").selectOption({ label: "Everyone" });
await nav("Company Ontology");
for (const title of ["Glossary", "Refund policy", "Customers"]) {
  await onto.locator(`[data-page="${title}"]`).click();
  await onto.getByRole("button", { name: "Delete page" }).click();
  await onto.getByRole("button", { name: "Press again to confirm" }).click();
  await onto.locator(`[data-page="${title}"]`).waitFor({ state: "detached" });
}
check(await until(() => !("ontology" in team()), 4000), "with the last page deleted, nothing about the ontology is left in the team file");
check((await defaults()) === DEFAULTS, "and the ten default pages are back");

// 15j. Agentic Workflows (spec section 27): a scheduled job as a flow, and its executions
await nav("Agentic Workflows");
{
  const list = page.locator('ul[aria-label="Agentic Workflows"]');
  check((await list.getAttribute("data-layout")) === "cards" && await page.evaluate(() => getComputedStyle(document.querySelector('ul[aria-label="Agentic Workflows"]')).display === "grid"), "agentic workflows are cards first");
  await page.getByRole("radiogroup", { name: "Show as" }).getByRole("radio", { name: "List" }).click();
  check(await until(async () => (await list.getAttribute("data-layout")) === "list", 4000) && (await page.evaluate(() => localStorage.getItem("workflows.layout"))) === "list", "the switch shows the workflows as a list, and the choice is kept");
  await page.getByRole("radiogroup", { name: "Show as" }).getByRole("radio", { name: "Cards" }).click();
  check((await page.getByRole("button", { name: "New scheduled job" }).count()) === 0, "a job is made under Schedules, not on Agentic Workflows");
}
await nav("Scheduled Jobs");
check((await page.locator("h1").innerText()) === "Scheduled Jobs" && (await page.locator('[data-job="Agent onboarding"]').count()) === 0 && (await page.getByRole("list", { name: "Agentic Workflows" }).count()) === 0, "Scheduled Jobs is the page where jobs are made, without Agent onboarding");
await page.getByRole("button", { name: "New scheduled job" }).click();
await dialog.getByRole("combobox", { name: /^Agent/ }).selectOption({ label: "Nova, Market Researcher" });
await dialog.getByLabel("Schedule name").fill("Otter report");
await dialog.getByLabel("What the agent should do").fill("Write the otter report.\n\nSteps:\n1. Read the notes. Use the handbook.\n   - Not the web.\n   If nobody wrote, use the web.\n2) Pick one fact: the best one.\n");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
await page.getByRole("button", { name: "Open the workflow of Otter report" }).click();
check(await page.locator('[data-workflow="Otter report"]').waitFor({ timeout: 4000 }).then(() => true, () => false) && (await page.locator("h1").innerText()) === "Agentic Workflows", "a scheduled job opens its workflow under Workflows");
await page.locator('[data-workflow="Otter report"]').getByRole("button", { name: "All workflows" }).click();
// Every workflow's executions in one list (spec section 39).
await page.getByRole("radio", { name: "Execution" }).click();
const every = page.locator("[data-all-runs]");
check((await every.locator(".ex-task").count()) > 0 && /Otter brief/.test(await every.innerText()) && !(await every.locator("tbody").innerText()).includes("CEO:"), "Execution beside the list has the runs of every workflow");
await page.getByRole("radio", { name: "Workflows" }).click();
check((await page.locator('[data-job="Otter report"] [data-job-status]').innerText()) === "Active" && (await page.getByRole("list", { name: "Agentic Workflows" }).locator('[data-job="Otter report"]').count()) === 1 && /^Agentic Workflows/.test(await page.locator(".page-intro p, .lede, p").filter({ hasText: "Agentic Workflows" }).first().innerText()), "the scheduled jobs are listed as agentic workflows");
// Spec section 47: how each workflow is doing, without opening it.
const standing = page.locator('[data-job="Otter report"] [data-standing]');
check((await standing.getAttribute("data-standing")) === "never" && (await standing.innerText()).trim() === "Not run yet" && (await standing.locator(".job-marks i").count()) === 0 && /^\d+ workflows?: .*not run yet/.test(await page.locator("[data-job-summary]").innerText()), "a workflow that has not run says so, and the line above the list counts them all");
const otterBrief = page.locator(`[data-job="Otter brief"] [data-standing]`);
if (await otterBrief.count()) {
  check(["completed", "failed", "running", "stopped"].includes(await otterBrief.getAttribute("data-standing")) && (await otterBrief.locator(".job-marks i").count()) > 0, "a workflow that ran shows its status and its last executions");
  await otterBrief.click();
  check((await page.locator('[data-workflow="Otter brief"]').getByRole("radio", { name: "Execution" }).getAttribute("aria-checked")) === "true" && (await page.locator('[data-workflow="Otter brief"] .ex-task').count()) > 0, "its status opens its executions");
  await page.locator('[data-workflow="Otter brief"]').getByRole("button", { name: "All workflows" }).click();
}
await page.locator('[data-job="Otter report"] .body').click();
const flow = page.locator('[data-workflow="Otter report"]');
const flowBoxes = () => flow.locator("[data-box]").evaluateAll((all) => all.map((b) => `${b.dataset.box}${b.dataset.kind === "decision" ? "" : ` [${b.querySelector("[data-tag]").textContent}]`} ${b.dataset.mark}`).join("|"));
check((await flowBoxes()) === "Trigger [Schedule] none|Ready to start? none|Read the notes [Nova] none|Nobody wrote? none|Pick one fact [Nova] none|Finished? none|Anything to tell? none|Report to the CEO [CEO Update] none" && (await flow.locator("[data-flow-summary]").innerText()) === "Write the otter report."
  && (await flow.locator(".fc-join").count()) === 7, `a workflow is drawn as a flowchart: the trigger, the numbered steps with the agent as their tag, the decisions and the report: ${await flowBoxes()}`);
const ways = () => flow.locator("[data-way]").evaluateAll((all) => all.map((w) => `${w.querySelector(".fc-no")?.textContent ?? "-"} ${w.dataset.way} ${w.dataset.taken}`).join("|"));
check((await ways()) === "E1 It does not start false|- Use the web. false|E2 The run failed false|- It ends quietly false", `the other ways out are cards, the alerts numbered from the top: ${await ways()}`);
check((await flow.locator('[data-box="Read the notes"] li').allInnerTexts()).join("|") === "Use the handbook.|Not the web." && /Every day at 7:00/.test(await flow.locator('[data-box="Trigger"]').innerText()) && /Next run/.test(await flow.locator('[data-box="Trigger"]').innerText())
  && (await faceIn(flow.locator('[data-box="Pick one fact"]'))) === autoRobot("Nova") && (await flow.locator('[data-box="Report to the CEO"] li').innerText()) === "The answer appears in CEO Update",
  "each box has its points: the times and the next run, the rest of each step, and where the answer appears");
check((await flow.locator("[data-flow-status]").innerText()) === "Active" && /^Workflow updated: /.test(await flow.locator("[data-flow-updated]").innerText()), "above the boxes are the status and when the workflow was last changed");
await flow.getByRole("button", { name: "Run now" }).click();
const otterJob = () => member("Nova").schedules.find((x) => x.name === "Otter report");
const flowRun = await until(() => { const x = readJson("runs.json").find((x) => x.job === otterJob().id); return x?.status === "succeeded" && x; }, 8000);
check(!!flowRun && await until(async () => (await flowBoxes()) === "Trigger [Schedule] done|Ready to start? done|Read the notes [Nova] done|Nobody wrote? done|Pick one fact [Nova] done|Finished? done|Anything to tell? done|Report to the CEO [CEO Update] done", 4000), "after Run now every box carries the tick of the last run");
await shot("31-workflow.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("31-workflow-dark.png");
await page.emulateMedia({ colorScheme: "light" });
// Beside the assistant the page is narrow: each card is under its diamond, and nothing is cut off.
const cardBelow = () => flow.locator(".fc-decide").evaluateAll((all) => all.every((d) => d.querySelector(".fc-card").getBoundingClientRect().top >= d.querySelector("svg").getBoundingClientRect().bottom));
check(!(await cardBelow()), "on a wide page the other ways stand at the right of the flow");
await page.getByRole("button", { name: "AI assistant" }).first().click();
check(await until(cardBelow, 4000) && await flow.evaluate((e) => e.scrollWidth <= e.clientWidth), "on a narrow page each other way is under its diamond, inside the page");
await flow.locator("[data-box=\"Finished?\"]").scrollIntoViewIfNeeded();
await shot("31-workflow-narrow.png");
await page.getByRole("button", { name: "AI assistant" }).first().click();
await until(async () => !(await cardBelow()), 4000);
await flow.getByRole("button", { name: "Pause" }).click();
await until(async () => otterJob().enabled === false && (await flow.locator("[data-flow-status]").innerText()) === "Paused", 8000);
check(await until(() => otterJob().enabled === false, 4000) && (await flow.locator("[data-flow-status]").innerText()) === "Paused" && await flow.getByRole("button", { name: "Resume" }).isVisible(), `Pause stops its times, and the status says Paused: ${JSON.stringify(otterJob())} ${await flow.locator("[data-flow-status]").innerText()}`);
await flow.getByRole("button", { name: "Resume" }).click();
await until(() => otterJob().enabled === true, 4000);
await flow.getByRole("radio", { name: "Execution" }).click();
const jobCount = async (id) => Number((await flow.locator(`[data-show="${id}"] .count`).innerText()).replace(/[()]/g, ""));
check((await flow.locator(".ex-table thead th").allInnerTexts()).join("|") === "Status|Execution|Start time|End time|Duration|Steps" && (await flow.locator(".ex-task").count()) === 1 && (await jobCount("all")) === 1 && (await jobCount("completed")) === 1 && (await jobCount("processing")) === 0
  && (await flow.locator("[data-show]").allInnerTexts()).map((t) => t.replace(/\s*\(\d+\)$/, "")).join("|") === "All|Completed|Processing|Failed|Stopped",
  "the Execution tab lists this job's runs alone, with the counts of each state");
const jobRow = flow.locator(".ex-task").first();
check(/^RUN-[0-9A-F]{6}$/.test(await jobRow.locator("[data-run]").innerText()) && /^Sea otters hold hands/.test(await jobRow.locator("[data-words]").innerText()) && /^\d{1,2} [A-Z][a-z]{2} \d{4}\s+\d\d:\d\d:\d\d$/.test(await jobRow.locator("[data-started]").innerText()) && (await jobRow.locator("[data-who]").innerText()) === "Nova · Started by: Run now" && (await jobRow.locator("[data-pill]").innerText()) === "Completed" && (await jobRow.locator("[data-step-line]").innerText()) === "All steps done",
  "an execution has a name, what it said, the agent, how it was started and the full times");
await jobRow.locator(".ex-open").click();
check((await flow.locator(".ex-box").evaluateAll((all) => all.map((b) => b.dataset.step).join("|"))) === "Trigger|Read the notes|Pick one fact|Report to the CEO" && /Holding hands won/.test(await flow.locator('.ex-box[data-step="Pick one fact"]').innerText()), "and it opens to the steps of the workflow, with what the agent said of them");
await shot("31-execution.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("31-execution-dark.png");
await page.emulateMedia({ colorScheme: "light" });
// A running execution can be stopped.
delay = 4000;
await flow.getByRole("radio", { name: "Workflow", exact: true }).click();
await flow.getByRole("button", { name: "Run now" }).click();
check(await until(async () => /Read the notes \[Nova\] running\|Nobody wrote\? none\|Pick one fact \[Nova\] none/.test(await flowBoxes()), 4000), "while it runs, the step the agent is at shows three dots");
await shot("31-workflow-running.png");
await flow.getByRole("radio", { name: "Execution" }).click();
check((await flow.locator(".ex-task").first().locator("[data-pill]").innerText()) === "Processing" && (await flow.locator(".ex-task").first().locator("[data-ended]").innerText()) === "In progress" && /so far/.test(await flow.locator(".ex-task").first().locator("[data-duration]").innerText())
  && (await flow.locator(".ex-task").first().locator("[data-step-line]").innerText()) === "Now at: Read the notes", "a running execution says how long it has run and where it is");
await flow.getByRole("button", { name: "Stop this execution" }).click();
check((await until(async () => (await flow.locator(".ex-task").first().locator("[data-step-line]").innerText()) === "Stopped at: Read the notes", 6000)), "a stopped execution says at which step");
check(await until(async () => (await flow.locator(".ex-task").first().locator("[data-pill]").innerText()) === "Stopped", 6000) && (await jobCount("stopped")) === 1 && (await jobCount("failed")) === 0 && (await flow.getByRole("button", { name: "Stop this execution" }).count()) === 0,
  "Stop ends a running execution, and it is listed as Stopped");
delay = 0;
await flow.getByLabel("Search executions").fill("run now completed-nothing");
check(await until(async () => (await flow.locator(".ex-task").count()) === 0, 4000), "the search narrows the executions");
await flow.getByLabel("Search executions").fill("");
await flow.getByRole("button", { name: "Refresh" }).click();
check((await flow.locator(".ex-task").count()) === 2, "and Refresh shows them again");
await flow.getByRole("button", { name: "All workflows" }).click();
await page.evaluate((id) => window.workforce.edit({ type: "schedule.delete", id }), otterJob().id);

// 15k. Agent onboarding, and an agent that is Active or Stopped (spec section 29)
const flowList = page.getByRole("list", { name: "Agentic Workflows" });
const activeAgents = () => team().members.filter((m) => m.kind === "agent" && m.enabled).length;
check((await flowList.locator("[data-job]").first().getAttribute("data-job")) === "Agent onboarding" && (await flowList.locator("[data-onboarding-count]").innerText()) === `0 of ${activeAgents()} active agents onboarded`
  && (await flowList.locator("[data-built-in]").allInnerTexts()).join("|") === "Built in|Built in" && (await flowList.locator("[data-job]").nth(1).getAttribute("data-job")) === "Ontology re-training" && (await flowList.locator('[data-job="Agent onboarding"] [data-standing]').innerText()).trim() === "Not run yet",
  "Agent onboarding is the first row of the agentic workflows and Ontology re-training the second, both built in, with how many active agents are onboarded");
await flowList.locator('[data-job="Agent onboarding"] .body').click();
const onb = page.locator('[data-workflow="Agent onboarding"]');
check((await onb.locator("[data-box]").evaluateAll((all) => all.map((b) => b.dataset.box).join("|"))) === "Company Profile|Company Ontology|What the CEO told all agents|Role and team|Confirmation"
  && (await onb.locator('[data-agent="Nova"] [data-status]').innerText()) === "Active" && (await onb.locator('[data-agent="Nova"] [data-onboarding]').innerText()) === "Not onboarded", "it opens on the five boxes and the agents with their status");
const onbCalls = seen.length;
await onb.getByRole("button", { name: "Onboard Nova" }).click();
check(await until(() => !!member("Nova").onboardedAt, 8000) && member("Nova").onboardingNote === "- I say where each fact comes from.\n- I never guess a number."
  && await until(async () => (await onb.locator('[data-agent="Nova"] [data-onboarding]').innerText()) === "Onboarded", 4000) && /I never guess a number/.test(await onb.locator('[data-agent="Nova"] [data-note]').innerText()),
  "an agent that answers CONFIRMED gets the badge Onboarded, with what it said");
const onbTask = seen.slice(onbCalls).find((r) => r.body?.messages)?.body.messages.find((m) => m.role === "user").content ?? "";
check(onbTask.startsWith("This is your onboarding at ") && /4\. Read your role/.test(onbTask) && readJson("runs.json").find((r) => r.origin === "onboarding")?.memberId === member("Nova").id, "the onboarding is one run with the origin onboarding, and its task says what to read");
await onb.getByRole("button", { name: "Onboard Atlas" }).click();
check(await until(() => readJson("runs.json").filter((r) => r.origin === "onboarding" && r.status === "succeeded").length === 2, 8000) && !("onboardedAt" in member("Atlas"))
  && await until(async () => (await onb.locator('[data-agent="Atlas"] [data-onboarding]').innerText()) === "Not onboarded", 4000), "an answer without the word confirms nothing");
await shot("32-onboarding.png");
await page.emulateMedia({ colorScheme: "dark" });
await shot("32-onboarding-dark.png");
await page.emulateMedia({ colorScheme: "light" });
// A page of the ontology changed after the confirmation: Pages changed. Without the page, Onboarded again.
await sleep(1100);
await page.evaluate(() => window.workforce.edit({ type: "ontology.save", page: { id: "onb-page", title: "Policies", text: "We answer within a day." } }));
check(await until(async () => (await onb.locator('[data-agent="Nova"] [data-onboarding]').innerText()) === "Pages changed", 4000) && /Onboard all that are owed/.test(await onb.getByRole("button", { name: /owed/ }).innerText()), "when a page changes after it confirmed, the agent stands at Pages changed");
await page.evaluate(() => window.workforce.edit({ type: "ontology.delete", id: "onb-page" }));
await until(async () => (await onb.locator('[data-agent="Nova"] [data-onboarding]').innerText()) === "Onboarded", 4000);
await onb.getByRole("radio", { name: "Execution" }).click();
check((await onb.locator(".ex-task").count()) === 2 && /Atlas · Onboarding/.test(await onb.locator(".ex-task").first().locator("[data-who]").innerText()), "its Execution tab lists the onboarding runs");
await onb.getByRole("button", { name: "All workflows" }).click();
check((await flowList.locator("[data-onboarding-count]").innerText()) === `1 of ${activeAgents()} active agents onboarded`, "and the row counts the onboarded agent");
const onbStanding = flowList.locator('[data-job="Agent onboarding"] [data-standing]');
check((await onbStanding.getAttribute("data-standing")) === "completed" && (await onbStanding.locator(".job-marks i").count()) === 2, "the row shows the status and the last executions of the onboarding");
check(await flowList.locator('[data-job="Agent onboarding"] .body').evaluate((e) => e.getBoundingClientRect().width > 250 && e.scrollWidth <= e.clientWidth + 1), "its card has room for its text");
await shot("32-onboarding-row.png");
await onbStanding.click();
check((await onb.locator(".ex-task").count()) === 2, "a press on them opens the Execution tab");
await onb.getByRole("button", { name: "All workflows" }).click();
await page.getByRole("radio", { name: "Execution" }).click();
check((await page.locator("[data-all-runs]").innerText()).split("Agent onboarding").length === 3, "the executions of all workflows have the onboarding runs too");
await shot("32-onboarding-all-runs.png");
await page.getByRole("radio", { name: "Workflows" }).click();
await nav("CEO Update");
check(!/onboarding/i.test(await page.locator("[data-ceo-update], .wf").first().innerText()), "an onboarding run is not a CEO Update");
// The Agent page: Active or Stopped, where it stands, and Terminate.
await nav("Agent");
const novaRow = page.locator('[data-member="Nova"]');
check((await novaRow.locator("[data-status]").innerText()) === "Active" && (await novaRow.locator("[data-onboarding]").innerText()) === "Onboarded"
  && (await novaRow.locator("[data-status]").evaluate((e) => getComputedStyle(e).color)) === "rgb(31, 107, 63)", "an agent's row says Active in green, and where its onboarding stands");
// The agent's own page starts the same onboarding, and a save there keeps the confirmation.
await novaRow.getByRole("button", { name: "Edit Nova" }).click();
const edOnb = dialog.locator("[data-editor-onboarding]"), novaBefore = member("Nova").onboardedAt;
check(await edOnb.getByRole("button", { name: "Onboard again" }).isVisible() && (await edOnb.locator("[data-onboarding]").innerText()) === "Onboarded", "an agent's page has a button for its onboarding, with where it stands");
await edOnb.scrollIntoViewIfNeeded();
await shot("33-agent-onboard-button.png");
await edOnb.getByRole("button", { name: "Onboard again" }).click();
check(await until(() => member("Nova").onboardedAt > novaBefore, 8000), "the button onboards the agent again");
const novaAgain = member("Nova").onboardedAt;
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "hidden" });
check(member("Nova").onboardedAt === novaAgain, "saving the page keeps the confirmation it got while the page was open");
await novaRow.getByRole("button", { name: "Duplicate Nova" }).click();
const copyRow = page.locator('[data-member="Nova copy"]');
await copyRow.waitFor();
check(!("onboardedAt" in member("Nova copy")) && !("onboardingNote" in member("Nova copy")) && (await copyRow.locator("[data-onboarding]").innerText()) === "Not onboarded", "a copy of an agent starts without its onboarding");
await copyRow.getByRole("button", { name: "Terminate" }).click();
check(/Nova copy's memory, scheduled jobs and onboarding go with it\. This cannot be undone\./.test(await dialog.locator("[data-terminate]").innerText()) && await dialog.getByRole("button", { name: "Stop it instead" }).isVisible(),
  "Terminate asks first, says what goes with the agent, and offers to stop it instead");
await dialog.getByRole("button", { name: "Stop it instead" }).click();
check(await until(() => member("Nova copy")?.enabled === false, 4000) && (await copyRow.locator("[data-status]").innerText()) === "Stopped"
  && (await copyRow.locator("[data-status]").evaluate((e) => getComputedStyle(e).color)) !== "rgb(31, 107, 63)", "Stop it instead keeps the agent, shown as Stopped in red");
await shot("33-agent-status.png");
const noWork = await page.evaluate((id) => window.workforce.onboard(id), member("Nova copy").id);
check(noWork.ok === false && noWork.error === "Nova copy is stopped. Set it to Active on the Agent page to give it work.", "a stopped agent takes no work, and the app says how to give it some");
await copyRow.getByRole("button", { name: "Terminate" }).click();
await dialog.getByRole("button", { name: "Terminate", exact: true }).click();
check(await until(() => !member("Nova copy"), 4000), "Terminate removes the agent");
// What the agents know about the CEO is the first row of the Company Ontology.
await nav("Company Ontology");
check((await page.locator('[data-ontology] [aria-label="Pages"] button').first().innerText()).includes("About the CEO"), "About the CEO is the first row of the Company Ontology");
await page.locator("[data-about-ceo]").click();
check(await page.locator("[data-about-ceo-open]").getByText("What your agents know about you").isVisible() && (await page.locator("[data-about-ceo-open]").getByRole("tab", { name: /^Instructions/ }).count()) > 0, "it opens what the CEO told all agents, to read and edit");
await shot("34-about-the-ceo.png");
await tasks("Tasks");

// 15c. A person: a card on their list, which waits for them until it is done
await tasks("Live team");
await page.getByLabel("Assign to").selectOption({ label: "You, CEO" });
check(await page.getByText("Goes on You's list").isVisible() && (await page.getByRole("radiogroup", { name: "Structure" }).count()) === 0, "a task for a person says it goes on their list");
await page.getByLabel("What should You do?").fill("Sign the otter permit");
const personCalls = seen.length;
await page.getByRole("button", { name: "Add card", exact: true }).click();
const permit = await until(() => team().cards.find((c) => c.title === "Sign the otter permit"), 4000);
check(permit?.status === "todo" && permit.assigneeId === member("You").id && await page.locator('[data-status="todo"]', { hasText: "Sign the otter permit" }).isVisible(), "it is a card on the board, to do, assigned to them");
await page.getByRole("radio", { name: "Execution" }).click();
check(await until(async () => /^Assigned to You · Started \d\d:\d\d · Waiting for You · \d+ s$/.test(await exFacts(page.locator(".ex-task", { hasText: "Sign the otter permit" }))), 4000), "Execution says who it waits for");
await shot("15c-person.png");
await page.evaluate((id) => window.workforce.edit({ type: "card.move", id, status: "done" }), permit.id);
await page.getByRole("radio", { name: "History" }).click();
check(await until(async () => /^Assigned to You · Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s$/.test(await facts(page.locator(".runs > .run", { hasText: "Sign the otter permit" }).locator("> summary"))), 4000) && !seen.slice(personCalls).some((r) => r.body?.messages), "once done, it has its end and duration, and no model was asked");
await page.getByLabel("Assign to").selectOption({ label: "Everyone" });

// 15c. Responsibilities and the knowledge base
await edit("Nova", async () => {
  await dialog.getByLabel("Responsibilities").fill("- Every number has a source");
  await tab("AI Model");
  const base = dialog.locator("[data-knowledge]");
  await base.locator('input[type="file"]').setInputFiles([{ name: "Otter facts.md", mimeType: "text/markdown", buffer: Buffer.from("Otters sleep in rafts.") }, { name: "photo.txt", mimeType: "text/plain", buffer: Buffer.from([0, 1, 2]) }]);
  await base.getByText("Added Otter facts. Save to keep it. photo.txt is not a text file").waitFor();
  await base.getByRole("button", { name: "Add note" }).click();
  await base.getByLabel("Title").last().fill("Prices");
  await base.getByLabel("Text", { exact: true }).last().fill("Kite S$20");
  await base.scrollIntoViewIfNeeded();
  await shot("15c-knowledge.png");
});
check(member("Nova").responsibilities === "- Every number has a source" && member("Nova").knowledge?.map((k) => `${k.title}=${k.text}`).join("|") === "Otter facts=Otters sleep in rafts.|Prices=Kite S$20" && !("knowledge" in member("Atlas")), "an agent gets responsibilities and a knowledge base, from a file and a note");
await tasks("Live team");

// 15d. The log files: every finished task as text, and the button that shows them
await tasks("Execution");
await page.getByRole("button", { name: "Open log folder" }).click();
const logDir = path.join(dataDir, "execution-log");
check(await until(async () => (await app.evaluate(() => globalThis.__folders)).join() === logDir, 4000), "“Open log folder” opens the folder with the log files");
const logFiles = () => fs.readdirSync(logDir).map((f) => fs.readFileSync(path.join(logDir, f), "utf8")).join("\n");
const everyTop = readJson("runs.json").filter((r) => !r.parentRunId && r.origin !== "tidy"); // the daily tidy is in no log (spec section 67)
check(fs.readdirSync(logDir).every((f) => /^\d{4}-\d\d-\d\d\.txt$/.test(f)) && everyTop.every((r) => r.logged) && logFiles().trim().split("\n\n").length === everyTop.length + 1 && /You {2}Finished/.test(logFiles()) && /Nova {2}Finished {2}Started \d\d:\d\d · Ended \d\d:\d\d · \d+ s · Sea otters hold hands/.test(logFiles()) && /Atlas {2}Started {2}Assigned to Atlas · Name one otter/.test(logFiles()), `the log files have each of the ${everyTop.length} finished tasks once, and that of a person`);
check(![OPENAI_KEY, CLAUDE_KEY, hookSecret].some((s) => logFiles().includes(s)), "no key or secret is in the log files");
await shot("9-execution-files.png");

// 16. Secrets on disk, and what the app printed
const onDisk = fs.readdirSync(dataDir).filter((f) => f.endsWith(".json")).map((f) => fs.readFileSync(path.join(dataDir, f), "utf8")).join("\n");
check(fs.existsSync(path.join(dataDir, "secrets.json")) && ![OPENAI_KEY, CLAUDE_KEY, hookSecret].some((s) => onDisk.includes(s)), "keys and the webhook secret are not in plain text in any data file");
check(![OPENAI_KEY, CLAUDE_KEY, hookSecret].some((s) => output.includes(s)), "the app printed no key or secret");

// 17. Closing the window keeps the app in the tray; a restart keeps everything
const hidden = await app.evaluate(async ({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.close();
  await new Promise((r) => setTimeout(r, 500));
  const all = BrowserWindow.getAllWindows();
  const result = all.length === 1 && !all[0].isVisible();
  all[0]?.show();
  return result;
});
check(hidden, "closing the window hides it and the app keeps running");
await app.close();
// One task with a long log, for the next start.
const longLog = readJson("runs.json");
longLog[0].steps.push(...Array.from({ length: 250 }, (_, i) => ({ at: longLog[0].startedAt, kind: "tool", title: `step ${i}`, detail: "" })));
fs.writeFileSync(path.join(dataDir, "runs.json"), JSON.stringify(longLog));
// A planner file from before 4.12, with two lists (spec section 36, "No Lists").
const oldPlanner = planner();
const oldItem = (id, title, more) => ({ ...oldPlanner.items.find((i) => i.kind === "task"), id, title, done: false, doneAt: null, pinned: false, date: null, projectId: undefined, ...more });
oldPlanner.lists = [{ id: "l-shop", name: "Kite stall" }, { id: "l-otter", name: "otter LAUNCH" }];
oldPlanner.items.push(oldItem("old-1", "Order the stall banner", { listId: "l-shop" }), oldItem("old-2", "Print the otter flyers", { listId: "l-otter" }), oldItem("old-3", "Stall rota meeting", { listId: "l-shop", kind: "appointment", date: Date.now() + 86_400_000 }));
fs.writeFileSync(path.join(dataDir, "planner.json"), JSON.stringify(oldPlanner));
const projectsBefore = team().projects.map((p) => p.name);

({ app, page } = await start());
{
  const made = await until(() => planner().lists.length === 0 && team().projects.some((p) => p.name === "Kite stall"), 6000);
  const idOf = (name) => team().projects.find((p) => p.name === name)?.id;
  const old = (id) => planner().items.find((i) => i.id === id);
  check(made && team().projects.map((p) => p.name).join("|") === [...projectsBefore, "Kite stall"].join("|") && old("old-1").projectId === idOf("Kite stall") && old("old-2").projectId === idOf("Otter launch")
    && old("old-3").listId === null && !old("old-3").projectId && planner().items.every((i) => i.listId === null),
    `a list in an old data file comes up as a project: a new one for “Kite stall”, the one that is there for “otter LAUNCH”, and the appointment just leaves its list: ${team().projects.map((p) => p.name).join("|")}`);
  await nav("Projects");
  check(await until(async () => (await page.locator("main").innerText()).includes("Kite stall"), 4000) && (await page.locator(".side-head").allInnerTexts()).every((t) => t.trim() !== "Lists"), "the project made from the list is on the Projects page, and the sidebar has no Lists part");
}
await nav("Agent");
const agentsAfter = await page.locator(".member").count();
await nav("Human");
check(agentsAfter === 5 && (await page.locator(".member").count()) === 1 && (await page.locator('[data-group="Staff"] [data-member="You"]').count()) === 1, "the team and its groups are still there after a restart");
await page.locator("nav").getByRole("button", { name: /^Tasks/ }).click();
check((await page.getByRole("radio", { name: "Execution" }).getAttribute("aria-checked")) === "true", "Tasks opens on the view last picked, after a restart too");
check((await page.locator(".side-head").getByRole("button", { name: "Plugins" }).getAttribute("aria-expanded")) === "false", "a heading stays folded after a real restart");
await page.getByRole("radio", { name: "Hub & Spoke" }).click();
await page.getByRole("radio", { name: "History" }).click();
check((await page.locator(".runs > .run").count()) === 30 && readJson("runs.json").filter((r) => r.origin === "review").length === 2, `run history is still there after a restart, and the two look backs are not tasks in it: ${await page.locator(".runs > .run").count()}`);
await page.getByRole("radio", { name: "Execution" }).click();
const firstLines = await page.locator(".ex-line").count();
const allLines = readJson("runs.json").filter((r) => r.origin !== "tidy").reduce((n, x) => n + 2 + x.steps.length, 0) + 2; // and the start and end of the task of a person
check((await page.locator("[data-log-count]").innerText()) === `${allLines} lines` && (await page.getByRole("button", { name: "Show more" }).innerText()) === `Show more (${allLines - 200} not shown)`, `the log counts every line it has, and says how many are not shown: ${allLines}`);
await page.getByRole("button", { name: "Show more" }).click();
check(firstLines === 200 && (await page.locator(".ex-line").count()) === allLines && (await page.getByRole("button", { name: "Show more" }).count()) === 0, "the log shows 200 lines, and Show more shows the rest");

// 17b. A goal that runs as a loop (spec section 36): plan, approval, report, review
{
  const goalName = "Open a second kite shop";
  const loop = () => team().goalLoops?.[0];
  const waitingCount = page.locator(".side [data-goals-waiting]");
  await nav("CEO Goals");
  const card = page.locator(`[data-goals] [data-goal="${goalName}"]`);
  const words = () => card.locator("[data-goal-state]").innerText();
  const marks = () => card.locator("[data-loop] [data-box]").evaluateAll((all) => all.map((b) => `${b.dataset.box}:${b.dataset.mark}`).join("|"));
  await card.getByRole("button", { name: `Open the loop of ${goalName}` }).click();
  check((await words()) === "Not started" && (await marks()) === "Goal:none|Evaluate and plan:none|Approve:none|Act:none|Review:none" && (await waitingCount.count()) === 0
    && (await card.getByLabel("Agent for this goal").locator("option:checked").innerText()).startsWith("Atlas"), "a goal opens to its loop: five boxes, none marked, and the coordinator as its agent");
  const before = seen.length;
  await card.getByRole("button", { name: "Start the loop" }).click();
  check(await until(async () => (await words()) === "Plan waits for your approval", 15000) && loop().state === "plan" && loop().phase === "evaluate" && loop().agent === member("Atlas").id && loop().name === goalName
    && loop().steps.length === 1 && loop().steps[0].kind === "plan" && /Recommended plan/.test(loop().steps[0].text) && !!loop().steps[0].run, `started, the agent evaluates and the plan waits for approval: ${await words()}`);
  const planTask = seen.slice(before).find((r) => r.body?.messages?.some((m) => m.role === "user" && m.content.startsWith("GOAL LOOP — EVALUATE AND PLAN")))?.body.messages.find((m) => m.role === "user").content ?? "";
  check(planTask.endsWith(`Goal: ${goalName}`) && !planTask.includes("History of this goal"), "the first task is the instruction and the goal, with no history");
  check((await marks()).includes("Approve:present") && (await waitingCount.innerText()) === "1" && (await card.locator('[data-step="plan"]').count()) === 1
    && (await card.getByRole("button", { name: "Ask for changes" }).isDisabled()), "the third box is marked, the sidebar counts one goal that waits, and asking for changes needs a comment");
  const picture = () => page.locator("[data-goal-picture]").evaluate((e) => `${e.dataset.goalPicture} ${e.dataset.stop} ${e.dataset.round}`);
  check((await picture()) === "live 2 1", `the loop picture follows the open goal to Approve: ${await picture()}`);
  await shot("27-goal-plan.png");
  await card.getByLabel("Comment for the agent").fill("Keep it under $20,000.");
  const beforeAct = seen.length;
  await card.getByRole("button", { name: "Approve the plan" }).click();
  check(await until(async () => (await words()) === "Report waits for your review", 15000) && loop().state === "review" && loop().phase === "act"
    && loop().steps.map((x) => x.kind).join("|") === "plan|approval|report" && loop().steps[1].text === "Keep it under $20,000." && !("run" in loop().steps[1]) && /What I did/.test(loop().steps[2].text),
    `approved, the agent acts and its report waits for review: ${await words()}`);
  const actTask = seen.slice(beforeAct).find((r) => r.body?.messages?.some((m) => m.role === "user" && m.content.startsWith("GOAL LOOP — ACT AND REPORT")))?.body.messages.find((m) => m.role === "user").content ?? "";
  check(actTask.includes("History of this goal, oldest first:") && actTask.includes("[plan] ## Evaluation") && actTask.endsWith("[approval] Keep it under $20,000."), "the second task carries the plan and the CEO's approval");
  check((await marks()).includes("Review:present") && (await card.locator("[data-step]").evaluateAll((all) => all.map((x) => x.dataset.step).join("|"))) === "report|approval|plan"
    && (await waitingCount.innerText()) === "1", "the fifth box is marked and the steps are newest first");
  check((await picture()) === "live 4 1", `and to Review in round 1: ${await picture()}`);
  const goalRuns = readJson("runs.json").filter((r) => r.origin === "goal");
  check(goalRuns.length === 2 && goalRuns.every((r) => r.goalName === goalName && r.status === "succeeded" && r.memberId === member("Atlas").id), "each round is one run with the origin goal");
  await nav("CEO Update");
  check(await until(async () => (await page.locator(`[data-update="Goal: ${goalName}"]`).count()) === 2, 4000), "both runs are entries of CEO Update titled Goal: <name>");
  await nav("CEO Goals");
  await card.getByRole("button", { name: `Open the loop of ${goalName}` }).click();
  await shot("27-goal-review.png");
  await card.getByRole("button", { name: "Goal reached" }).click();
  await until(async () => loop().state === "reached" && (await words()) === "Reached" && (await card.getByRole("button", { name: "Start again" }).count()) === 1 && (await waitingCount.count()) === 0, 8000);
  check(await until(() => loop().state === "reached" && team().goals[0].achieved === true, 4000) && (await words()) === "Reached" && (await marks()).split("|").every((m) => m.endsWith(":done"))
    && (await card.getByLabel(`Reached: ${goalName}`).isChecked()) && (await waitingCount.count()) === 0 && (await card.getByRole("button", { name: "Start again" }).count()) === 1,
    "Goal reached ticks the goal, marks all five boxes done and offers Start again");
  await shot("27-goal-reached.png");
}

// 17c. The AI assistant (spec section 38): a button in the top bar and a chat with an agent beside the pages
const assistantButton = () => page.locator("[data-assistant-button]");
const assistantPanel = () => page.locator("aside[data-assistant]");
const chatKey = process.platform === "darwin" ? "Meta+j" : "Control+j";
{
  const button = assistantButton(), panel = assistantPanel();
  const box = panel.getByRole("textbox");
  const chatRuns = () => readJson("runs.json").filter((r) => r.origin === "chat");
  const place = await button.evaluate((b) => { const r = b.getBoundingClientRect(), bar = document.querySelector("[data-titlebar]").getBoundingClientRect(), look = getComputedStyle(b);
    return { right: innerWidth - r.right, inBar: r.top >= bar.top && r.bottom <= bar.bottom, drag: look.getPropertyValue("-webkit-app-region") || look.getPropertyValue("app-region"), barDrag: getComputedStyle(document.querySelector("[data-titlebar]")).getPropertyValue("-webkit-app-region") || getComputedStyle(document.querySelector("[data-titlebar]")).getPropertyValue("app-region"), icon: !!b.querySelector("svg") }; });
  check((await button.getAttribute("aria-label")) === "AI assistant" && (await button.getAttribute("aria-pressed")) === "false" && (await button.getAttribute("aria-expanded")) === "false" && (await panel.count()) === 0
    && place.inBar && place.icon && place.drag === "no-drag" && place.barDrag === "drag" && (process.platform === "darwin" ? place.right < 20 : place.right >= 140),
    `the top bar has the AI assistant button at its right, clear of the window's own buttons, and it does not drag the window: ${JSON.stringify(place)}`);
  const mainBefore = (await page.locator("main").boundingBox()).width;
  await button.click();
  await panel.waitFor();
  const size = await panel.boundingBox(), wide = await page.evaluate(() => innerWidth);
  check((await button.getAttribute("aria-pressed")) === "true" && (await button.getAttribute("aria-expanded")) === "true" && (await button.getAttribute("aria-controls")) === (await panel.getAttribute("id"))
    && (await page.getByRole("complementary", { name: "AI assistant" }).count()) === 1 && Math.round(size.width) === 380 && Math.round(size.x + size.width) === wide
    // The closed strip is 34 wide, so the pages give up the rest of the panel's 380.
    && Math.round(mainBefore - (await page.locator("main").boundingBox()).width) === 346 && (await page.evaluate(() => localStorage.getItem("assistant.open"))) === "1"
    && await page.evaluate(() => document.activeElement?.tagName === "TEXTAREA" && !!document.activeElement.closest("[data-assistant]")),
    `the button opens a panel 380 wide at the right, the pages take the rest, and the box has the focus: ${Math.round(size.width)}`);
  check((await panel.getByLabel("Agent that answers").locator("option").first().innerText()).startsWith("Atlas") && (await panel.getByLabel("Agent that answers").inputValue()) === member("Atlas").id
    && (await panel.getByLabel("Agent that answers").locator("> option").count()) === team().members.filter((m) => m.kind === "agent" && m.enabled).length, "the menu holds the active agents, the coordinator first and chosen");
  check((await panel.locator("[data-assistant-empty] h2").innerText()) === "What should the team work on?" && (await panel.locator("[data-assistant-empty] > p").innerText()) === "Ask for advice on the business, or about your plan. Atlas answers with its tools and can ask its team."
    && (await panel.locator("[data-assistant-empty] h3").allInnerTexts()).join("|") === "RUN THE COMPANY|MANAGE THE TEAM|PLAN MY DAY" && (await panel.locator("[data-starter]").count()) === 9, "an empty chat shows the question, who answers, and nine starters in three groups");
  await shot("38-assistant-empty.png");
  {
    // The left edge is dragged to make the panel wider or narrower, and the width is remembered (spec section 38).
    const edge = panel.locator("[data-assistant-edge]"), mainNow = async () => Math.round((await page.locator("main").boundingBox()).width);
    const widthNow = async () => Math.round((await panel.boundingBox()).width);
    const drag = async (by) => { const b = await edge.boundingBox(), x = b.x + b.width / 2, y = b.y + 200; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + by / 2, y, { steps: 4 }); await page.mouse.move(x + by, y, { steps: 4 }); await page.mouse.up(); await sleep(100); };
    const most = Math.round(Math.min((wide - 212) * 0.55, wide - 612)), by = Math.min(100, most - 380), main0 = await mainNow();
    await drag(-by);
    const wider = await widthNow(), mainWider = await mainNow();
    await shot("38-assistant-wider.png");
    check(by > 0 && wider === 380 + by && main0 - mainWider === by && (await page.evaluate(() => localStorage.getItem("assistant.width"))) === String(wider), `dragging the left edge ${by} to the left makes the panel ${by} wider and the pages ${by} narrower: ${wider}`);
    await page.mouse.move(400, 300, { steps: 3 });
    check((await widthNow()) === wider, "the panel stays as it is once the button is let go");
    await drag(-2000);
    const widest = await widthNow();
    await drag(2000);
    const narrowest = await widthNow();
    check(widest === most && narrowest === 280 && await panel.evaluate((p) => p.scrollWidth <= p.clientWidth && [...p.querySelectorAll(".as-head, .as-box, .as-scroll")].every((e) => e.scrollWidth <= e.clientWidth && [...e.children].every((c) => c.getBoundingClientRect().right <= p.getBoundingClientRect().right))), `it goes from 280 to what the window has room for, and nothing in it overflows: ${narrowest} to ${widest} of ${most}`);
    await shot("38-assistant-narrowest.png");
    await edge.focus();
    await page.keyboard.press("ArrowLeft");
    check((await widthNow()) === 300 && (await edge.getAttribute("aria-valuenow")) === "300", "the arrow keys move the edge too");
    await assistantButton().click();
    await panel.waitFor({ state: "detached" });
    await assistantButton().click();
    await panel.waitFor();
    check((await widthNow()) === 300, "closed and opened again, the panel has the width it had");
    await drag(-80);
  }
  await page.keyboard.press(chatKey);
  const closedByKey = await until(async () => (await panel.count()) === 0 && (await button.getAttribute("aria-pressed")) === "false", 4000);
  await nav("Projects");
  await page.keyboard.press(chatKey);
  check(closedByKey && await panel.waitFor({ timeout: 4000 }).then(() => true, () => false) && (await page.locator("h1").innerText()) === "Projects", `${chatKey} closes the panel and opens it again, from another page`);
  // A template of the Prompt Library goes in the box and is not sent (spec section 75).
  {
    const form = page.locator("dialog[open]");
    const calls = seen.length, runsThen = readJson("runs.json").length;
    const libraryButton = panel.locator("[data-assistant-prompts]");
    const help = await libraryButton.getAttribute("title");
    await libraryButton.click();
    const inGroups = (await panel.locator('.prompt-menu [role="group"]').count()) > 1;
    await panel.locator('[data-chat-prompt="Otter Note"]').click();
    const noSendTo = (await form.locator("[data-prompt-send-to]").count()) === 0 && (await form.locator("[data-prompt-send]").count()) === 0;
    await form.getByLabel("Topic").fill("river otters");
    await form.locator("[data-prompt-put]").click();
    await form.waitFor({ state: "detached" });
    const put = await box.inputValue();
    check(help === "Use a template from the Prompt Library" && inGroups && noSendTo && /^Write 20 words about river otters for .+\.\nSign as (?!the agent).+\. \{\{a\.b\}\}$/.test(put)
      && seen.length === calls && readJson("runs.json").length === runsThen && (await panel.locator("[data-turn]").count()) === 0, "the chat box's library button puts a filled template in the box, with the chat's agent as {{agent}}, and sends nothing");
    await box.fill("");
  }
  // A starter fills the box and sends nothing.
  const callsBefore = seen.length, runsBefore = readJson("runs.json").length;
  await panel.locator("[data-starter]", { hasText: "Plan a new product" }).click();
  await sleep(400);
  check((await box.inputValue()) === "Plan a new product" && seen.length === callsBefore && readJson("runs.json").length === runsBefore && (await panel.locator("[data-turn]").count()) === 0
    && await page.evaluate(() => document.activeElement?.tagName === "TEXTAREA"), "a click on a starter puts its text in the box and sends nothing");
  await box.press("Shift+Enter");
  check((await box.inputValue()) === "Plan a new product\n" && readJson("runs.json").length === runsBefore, "Shift+Enter makes a new line");
  await box.press("Backspace");
  await box.press("Enter");
  check(await until(async () => (await panel.locator('[data-turn="agent"]').count()) === 1, 15000) && (await panel.locator('[data-turn="owner"]').innerText()) === "Plan a new product"
    && (await panel.locator('[data-turn="agent"] h3').innerText()) === "Pandan latte" && (await panel.locator('[data-turn="agent"] li strong').innerText()) === "Price" && !/[#*]/.test(await panel.locator('[data-turn="agent"]').innerText())
    && (await box.inputValue()) === "", "Enter sends the message, and the answer is drawn as Markdown");
  check(chatRuns().length === 1 && chatRuns()[0].memberId === member("Atlas").id && chatRuns()[0].input === "Plan a new product" && chatRuns()[0].status === "succeeded", "a message is one run of the chosen agent with the origin chat");
  const beforeSecond = seen.length;
  await box.fill("And the price?");
  await box.press("Enter");
  check(await until(async () => (await panel.locator('[data-turn="agent"]').count()) === 2, 15000) && (await panel.locator('[data-turn="agent"]').last().innerText()) === "It stays at $4.20.", "a second message is answered in the same chat");
  const second = seen.slice(beforeSecond).find((r) => r.body?.messages?.some((m) => m.role === "user" && m.content.startsWith("And the price?")))?.body.messages.find((m) => m.role === "user").content ?? "";
  check(second === "And the price?\n\n---\nEarlier in this chat, for context:\n\nOwner: Plan a new product\n\nYou: ## Pandan latte\n\n- **Price**: $4.20\n- Launch in March", `its input carries what was said before, as a chat app's messages do: ${JSON.stringify(second.slice(0, 80))}`);
  // While it runs: the newest step, Stop, and no second message.
  delay = 2500;
  await box.fill("What needs me today?");
  await box.press("Enter");
  const working = panel.locator("[data-assistant-working]");
  await working.waitFor();
  await box.fill("Another one");
  await box.press("Enter");
  check((await working.locator("[data-assistant-step]").innerText()).length > 0 && await panel.getByRole("button", { name: "Send" }).isDisabled() && (await box.inputValue()) === "Another one"
    && await panel.getByLabel("Agent that answers").isDisabled() && await panel.getByRole("button", { name: "New chat" }).isDisabled(), "while the agent works the panel shows the step it is at, and the box takes no second message");
  await shot("38-assistant-working.png");
  await working.getByRole("button", { name: "Stop" }).click();
  check(await until(async () => (await panel.locator('[data-turn="error"]').count()) === 1, 8000) && (await panel.locator('[data-turn="error"]').innerText()) === "You stopped this task."
    && await panel.locator('[data-turn="error"] .run-error').evaluate((e) => getComputedStyle(e).color === getComputedStyle(document.documentElement).getPropertyValue("--danger").trim() || /rgb\(15[0-9], 1[0-9], [0-9]+\)/.test(getComputedStyle(e).color)),
    "Stop ends the run, and a run that fails shows its error in red");
  check(await until(() => chatRuns().length === 3 && chatRuns().every((r) => r.status !== "running"), 4000) && (await panel.locator("[data-assistant-working]").count()) === 0, "the message that could not be sent started no run: three messages, three runs");
  delay = 0;
  await box.fill("");
  await sleep(600);
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("assistant.turns")));
  check(kept.length === 6 && kept.map((t) => t.owner).join() === "true,false,true,false,true,false" && kept[5].failed === true && !fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8").includes("Pandan latte"),
    "the turns of the chat are kept on this computer, and not in the team file");
  await nav("CEO Update");
  check((await page.locator("[data-update]").evaluateAll((all) => all.filter((e) => /Plan a new product|And the price/.test(e.dataset.update)).length)) === 0, "a chat run is not an entry of CEO Update");
  await tasks("History");
  const inHistory = () => page.locator(".runs > .run > summary").evaluateAll((all) => all.filter((x) => x.querySelector(".run-input")?.textContent.startsWith("And the price?")).map((x) => x.querySelector(".run-meta")?.textContent.trim()));
  check(await until(async () => (await inHistory()).length === 1, 4000) && (await inHistory())[0] === "Chat", `and it shows under Tasks ▸ History like every run: ${await inHistory()}`);
  await shot("38-assistant.png");
}
await settings();
check((await page.locator('[data-ai-open="openai"] [data-key-status]').innerText()).startsWith("Key set.") && (await page.locator('[data-ai-option="openai"] [data-ai-state]').innerText()) === "In use" && readJson("device.json").consent === true
  && (await page.locator("[data-default-model]").getAttribute("data-default-model")) === "openai/gpt-6.2-sol", "the saved key, the consent and the default model are still there after a restart");
await settings("Agents");
await page.getByRole("switch", { name: "Keep running when the window is closed" }).click();
await until(() => readJson("device.json").keepInBackground === false, 4000);
await page.getByRole("button", { name: "Withdraw agreement to send data to model providers" }).click();
check(await until(() => readJson("device.json").consent === false, 4000), "consent can be withdrawn in Settings");
{
  // Spec section 38: nothing is sent before the AI data notice is accepted.
  const panel = assistantPanel(), box = panel.getByRole("textbox"), notice = page.locator("dialog[open]");
  const runsBefore = readJson("runs.json").length, callsBefore = seen.length, turnsBefore = await panel.locator("[data-turn]").count();
  await box.fill("What is overdue?");
  await box.press("Enter");
  const asked = await notice.locator("[data-consent-text]").waitFor({ timeout: 4000 }).then(() => true, () => false);
  await notice.getByRole("button", { name: "Not now" }).click();
  await notice.waitFor({ state: "detached" });
  await sleep(400);
  check(asked && readJson("runs.json").length === runsBefore && seen.length === callsBefore && (await panel.locator("[data-turn]").count()) === turnsBefore && (await box.inputValue()) === "What is overdue?" && readJson("device.json").consent === false,
    "with the notice not accepted, sending opens the notice and starts no run");
  await box.fill("");
}
// 18. A sample company fills every page, can be cleared, and the other one loads on the new team (spec sections 30 and 37)
// A sample's tasks and finished work go in only when the planner and the history are empty: start with both empty.
await app.close();
fs.writeFileSync(path.join(dataDir, "planner.json"), JSON.stringify({ ...planner(), items: [] }));
fs.writeFileSync(path.join(dataDir, "runs.json"), "[]");
({ app, page } = await start());
await page.locator(".side-head").getByRole("button", { name: "Plugins" }).click();
{
  // Spec section 38: after the app was closed, the panel is open as it was left and the chat is still there.
  const panel = assistantPanel();
  check(await panel.waitFor({ timeout: 4000 }).then(() => true, () => false) && (await panel.locator("[data-turn]").count()) === 6 && (await panel.locator('[data-turn="agent"] h3').first().innerText()) === "Pandan latte"
    && (await assistantButton().getAttribute("aria-pressed")) === "true", "after a restart the panel is open as it was left, and the turns of the chat are still there");
  await panel.getByRole("button", { name: "New chat" }).click();
  check(await until(async () => (await panel.locator("[data-turn]").count()) === 0 && (await panel.locator("[data-assistant-empty]").count()) === 1, 4000) && (await page.evaluate(() => localStorage.getItem("assistant.turns"))) === "[]"
    && await panel.getByRole("button", { name: "New chat" }).isDisabled(), "New chat empties it");
  await panel.getByRole("button", { name: "Close the AI assistant" }).click();
  check((await panel.count()) === 0 && (await assistantButton().getAttribute("aria-pressed")) === "false" && await page.evaluate(() => document.activeElement?.hasAttribute("data-assistant-button") && localStorage.getItem("assistant.open") === "0"),
    "the panel's own button closes it, and the focus goes back to the button in the top bar");
  // The strip at the right edge opens it as well (spec section 38).
  const strip = page.locator("[data-assistant-strip]");
  const stripBox = await strip.boundingBox();
  check(!!stripBox && Math.round(stripBox.x + stripBox.width) === await page.evaluate(() => innerWidth) && Math.round(stripBox.width) === 34 && /AI assistant/.test(await strip.innerText()),
    "with the panel closed, a strip with “AI assistant” stands at the right edge of the window");
  await strip.click();
  check((await panel.count()) === 1 && (await strip.count()) === 0 && (await assistantButton().getAttribute("aria-pressed")) === "true", "a press on the strip opens the panel, and the strip goes");
  await panel.getByRole("button", { name: "Close the AI assistant" }).click();
  await strip.waitFor();
}
{
  // Spec section 44: the Agent page as cards, Chat with one agent and with a team, and the microphone.
  const panel = assistantPanel();
  await nav("Agent");
  const list = page.locator("main ul.members").first();
  await list.waitFor();
  const first = list.locator("> li").first(), name = await first.getAttribute("data-member");
  const face = await first.locator("> .avatar").boundingBox();
  check((await page.locator('main [role="radiogroup"][aria-label="Show as"] [aria-checked="true"]').innerText()) === "Cards" && /\bcards\b/.test(await list.getAttribute("class"))
    && Math.round(face.width) === 56 && (await first.getByRole("button", { name: `Chat with ${name}` }).count()) === 1, `the Agent page opens as cards, each with the avatar at 56 and a Chat button: ${JSON.stringify(face)}`);
  await shot("44-agent-cards.png");
  await page.locator('main [role="radiogroup"][aria-label="Show as"]').getByRole("radio", { name: "List" }).click();
  const small = await page.locator("main ul.members > li > .avatar").first().boundingBox();
  check(!/\bcards\b/.test(await page.locator("main ul.members").first().getAttribute("class")) && Math.round(small.width) === 32 && (await page.evaluate(() => localStorage.getItem("members.layout"))) === "list",
    "as a list, each row starts with the avatar at 32, and the choice is remembered");
  await shot("44-agent-list.png");
  await nav("Human");
  check((await page.locator('main [role="radiogroup"][aria-label="Show as"] [aria-checked="true"]').innerText()) === "List" && (await page.getByRole("button", { name: /^Chat with/ }).count()) === 0, "the Human page has the same choice, and a person has no Chat button");
  await page.locator('main [role="radiogroup"][aria-label="Show as"]').getByRole("radio", { name: "Cards" }).click();
  await nav("Agent");
  // Chat with the last agent of the page: the panel opens on it with an empty chat.
  const names = await page.locator("main ul.members > li").evaluateAll((els) => els.filter((e) => !e.classList.contains("off")).map((e) => e.getAttribute("data-member")));
  const other = names.at(-1);
  await page.getByRole("button", { name: `Chat with ${other}`, exact: true }).click();
  await panel.waitFor();
  const menu = panel.getByLabel("Agent that answers");
  check((await menu.locator("option:checked").innerText()).startsWith(other) && (await panel.locator("[data-assistant-empty]").count()) === 1 && (await panel.locator("[data-assistant-hint]").innerText()).includes(`${other} answers`)
    && await until(() => page.evaluate(() => document.activeElement?.tagName === "TEXTAREA"), 2000), `Chat on ${other}'s card opens the panel on ${other}, with an empty chat and the keyboard in the box`);
  const teamsInMenu = await menu.locator('optgroup[label="Teams"] option').allInnerTexts();
  check(teamsInMenu[0] === "Team: Everyone" && teamsInMenu.every((t) => t.startsWith("Team: ")), `the menu lists the teams after the agents: ${teamsInMenu.join(", ")}`);
  // The microphone. On a Mac it starts and stops LahLah Voice (a stand-in here); on Windows it says which keys to hold.
  const mic = panel.locator("[data-assistant-mic]");
  await mic.click();
  const speaking = panel.locator("[data-assistant-speak]");
  await speaking.waitFor();
  const said = await speaking.innerText();
  if (process.platform === "darwin") {
    await until(async () => (await mic.getAttribute("data-voice")) === "listening", 4000);
    check((await speaking.innerText()).trim() === "LahLah Voice is listening. Press the microphone again when you have finished." && (await mic.getAttribute("aria-pressed")) === "true"
      && await page.evaluate(() => document.activeElement?.tagName === "TEXTAREA"), "one press on the microphone starts LahLah Voice, and the keyboard stays in the box for what it types");
    await mic.click();
    check(await until(async () => (await mic.getAttribute("data-voice")) === "idle", 4000) && (await mic.getAttribute("aria-pressed")) === "false", "a second press ends the dictation");
  } else {
    check(/^Hold Alt\+1 and speak with LahLah Voice, or press Windows \+ H/.test(said) && /Get LahLah Voice/.test(said) && (await mic.getAttribute("aria-pressed")) === "true", `the microphone says how to speak into the box: ${said}`);
    await mic.click();
  }
  check((await panel.locator("[data-assistant-speak]").count()) === 0, "and then nothing is said under the box");
  // A team: its Chat button turns the panel to the team.
  await nav("Teams");
  const crewName = teamsInMenu.at(-1).slice("Team: ".length);
  await page.getByRole("button", { name: `Chat with ${crewName}`, exact: true }).click();
  check(await until(async () => (await menu.locator("option:checked").innerText()) === `Team: ${crewName}`, 3000) && (await panel.locator("[data-assistant-hint]").innerText()).startsWith(`Ask the ${crewName} team. `)
    && (await panel.locator("textarea").getAttribute("placeholder")).startsWith(`Ask the ${crewName} team.`) && (await page.evaluate(() => localStorage.getItem("assistant.agent"))).startsWith("team:"),
    `Chat on the ${crewName} team turns the panel to the team`);
  await shot("44-team-chat.png");
  await panel.locator("textarea").fill("Which of you does what this week?");
  await panel.getByRole("button", { name: "Send" }).click();
  if ((await page.evaluate(() => window.workforce.state())).device.consent) {
    const answered = await until(async () => (await panel.locator('[data-turn="agent"], [data-turn="error"]').count()) === 1, 15000);
    const run = (await page.evaluate(() => window.workforce.state())).runs[0] ?? {};
    check(answered && run.origin === "chat" && run.input?.startsWith("Which of you does what this week?") && (crewName === "Everyone" ? !run.teamId : !!run.teamId) && run.mode !== "kanban",
      `a message to the team is one chat run of its lead with the team and its structure: ${JSON.stringify({ origin: run.origin, teamId: run.teamId, mode: run.mode, status: run.status })}`);
  } else {
    // The AI data notice was not accepted in this company: the message opens it and starts no run (the run itself is checked in tests/given.test.ts).
    const notice = page.locator("dialog[open]");
    check(await notice.waitFor({ timeout: 4000 }).then(() => true, () => false) && (await page.evaluate(() => window.workforce.state())).runs.every((r) => r.origin !== "chat" || !r.input.startsWith("Which of you")),
      "a message to a team opens the AI data notice first when it was not accepted, and starts no run");
    await page.keyboard.press("Escape");
    await notice.waitFor({ state: "detached", timeout: 4000 }).catch(() => {});
  }
  // Back to the coordinator, as the checks after this expect.
  await menu.selectOption({ index: 0 });
  await panel.getByRole("button", { name: "Close the AI assistant" }).click();
}
{
  const box2 = page.locator("dialog[open]"); // the window is a new one since the restart
  const mainText = () => page.locator("main").innerText();
  /** Opens each page the spec names and says which ones show nothing of the sample. */
  const emptyPages = async (texts) => {
    const empty = [];
    for (const [pageName, text] of Object.entries(texts)) {
      if (pageName === "Tasks") await tasks("Tasks"); else await nav(pageName);
      if (pageName === "Org Chart") await page.locator("[data-expand-all]").click();
      if (!(await until(async () => (text.startsWith("[") ? (await page.locator(`main ${text}`).count()) > 0 : (await mainText()).includes(text)), 4000))) empty.push(pageName);
    }
    return empty;
  };
  const pictures = async (file, members) => {
    for (const [pageName, tag] of [["Company Ontology", "ontology"], ["Company Memory", "memory"], ["CEO Notes", "notes"], ["Projects", "projects"], ["CEO Goals", "goals"]]) {
      await nav(pageName);
      if (tag === "ontology") {
        await page.getByRole("button", { name: /^Suppliers/ }).click();
        check(/\n- .+\n    What we buy: /.test(await page.locator(".onto-plain").innerText()) && (await page.locator(".onto-plain h3").allInnerTexts()).join("|") === "RULES", `${team().company.name}'s Suppliers page is plain text: a list with what each one sells, and its heading`);
      }
      if (tag === "goals") await page.locator("[data-goal]").first().getByRole("button", { name: /^Open the loop of/ }).click();
      await sleep(250);
      await shot(file.replace(".png", `-${tag}.png`));
    }
    await nav("Agent");
    await shot(file.replace(".png", "-agent.png"));
    await nav("Teams");
    await page.locator('[data-team="Everyone"]').waitFor();
    const all = (await page.locator("[data-team]").evaluateAll((e) => e.map((x) => x.dataset.team))).join("|");
    check(all === (members === 17 ? "Everyone|Production|Commercial|Creative|Quality|Episode crew" : "Everyone|Social media marketing|Video production|Business development|Kopi Social Team"), `${team().company.name} has its teams from the start: ${all}`);
    await shot(file.replace(".png", "-teams.png"));
    await page.emulateMedia({ colorScheme: "dark" });
    await shot(file.replace(".png", "-teams-dark.png"));
    await page.emulateMedia({ colorScheme: "light" });
    await tasks("Live team");
    await page.getByRole("radio", { name: "Hub & Spoke" }).click();
    await sleep(300);
    await shot(file);
  };
  // A list of models that Settings asked for costs nothing and sends nothing: only a POST is a call of a model.
  const since = (from) => seen.slice(from).filter((r) => r.method !== "GET").map((r) => ` ${r.method} ${r.path}`).join(",");
  /** What both samples must show (spec sections 30 and 37). */
  const filled = async (name, members, texts, projects = 3) => {
    check(team().ontology.slice(0, 4).map((p) => p.title).join("|") === "Customers|Suppliers|Processes|Policies" && team().ontology.length === 6
      && new Set(team().ceoNotes.map((n) => n.color)).size === 6 && team().projects.length === projects && team().goals.length === 3, `${name} comes with ontology pages, six CEO notes, ${projects} projects and three goals`);
    check(team().goalLoops.map((l) => `${l.state}:${l.steps.map((x) => x.kind).join(",")}`).join("|") === "review:plan,approval,report|plan:plan" && team().goalLoops.every((l) => l.agent === team().coordinatorId && l.steps.every((x) => !("run" in x)))
      && (await page.locator(".side [data-goals-waiting]").innerText()) === "2", `${name} has two goal loops, one that waits for review and one for approval, and the sidebar counts 2`);
    const items = planner().items;
    check(items.length >= 15 && items.every((i) => i.sample === team().sample && i.listId === null) && planner().lists.length === 0 && items.filter((i) => i.kind === "task").every((i) => team().projects.some((p) => p.id === i.projectId))
      && items.filter((i) => i.kind === "task" && team().projects[0].id === i.projectId).length >= 4, `every task and appointment of ${name} carries the sample's mark, and its tasks belong to its projects: ${items.length}`);
    check(team().skills.length >= 3 && team().connectors.length >= 2 && team().connectors.every((c) => c.enabled === false && /\.example\/mcp$/.test(c.url) && team().members.some((m) => m.connectorIds?.includes(c.id))),
      `${name} has ${team().skills.length} skills and ${team().connectors.length} connectors, switched off, at made-up addresses`);
    const empty = await emptyPages(texts);
    check(empty.length === 0, `every page of ${name} shows data (Projects, Tasks, Human, Agent, Teams, Org Chart, Scheduled Jobs, CEO Update, CEO Goals, CEO Notes, Connectors, Skills)${empty.length ? `, but not: ${empty.join(", ")}` : ""}`);
    await nav("CEO Goals");
    check((await page.locator("[data-goal]").count()) === 3 && (await page.locator("[data-goal-state]").allInnerTexts()).join("|") === "Report waits for your review|Plan waits for your approval|Not started", `${name}'s CEO Goals page shows the three goals and where each loop stands`);
    await page.locator("[data-goal]").first().getByRole("button", { name: /^Open the loop of/ }).click();
    check((await page.locator("[data-loop] [data-step]").evaluateAll((all) => all.map((x) => x.dataset.step).join("|"))) === "report|approval|plan" && (await page.locator('[data-loop] [data-box="Review"]').getAttribute("data-mark")) === "present"
      && (await page.locator("[data-loop]").getByRole("button", { name: "Open the run in Tasks" }).count()) === 0, "its first loop opens on the review box, with a plan, an approval and a report that no run wrote");
    await nav("CEO Update");
    await page.locator(".up-day").evaluateAll((days) => days.forEach((d) => { d.open = true; }));
    await shot(`${team().sample}-ceo-update.png`);
    check((await page.locator("[data-update]").count()) === 5, `${name}'s finished work is in CEO Update: ${await page.locator("[data-update]").count()}`);
    await nav("Channels");
    check(await page.getByText("No chats yet.").isVisible(), "Channels stay empty: a chat link needs the user's own account");
    // Workflows of a sample.
    await nav("Agentic Workflows");
    const flows = page.getByRole("list", { name: "Agentic Workflows" });
    const names = await flows.locator("[data-job]").evaluateAll((all) => all.map((x) => x.dataset.job));
    check(names[0] === "Agent onboarding" && names[1] === "Ontology re-training" && names.length >= 5 && (await flows.locator("[data-job-status]").allInnerTexts()).every((t) => t === "Paused") && (await flows.locator("[data-job-status]").count()) === names.length - 2,
      `Agentic Workflows lists Agent onboarding, Ontology re-training and ${name}'s jobs, all Paused: ${names.join("|")}`);
    await flows.locator(`[data-job="${names[2]}"] .body`).click();
    const flow = page.locator(`[data-workflow="${names[2]}"]`);
    const boxes = await flow.locator("[data-box]").evaluateAll((all) => all.map((b) => [b.dataset.box, b.dataset.kind, b.dataset.mark]));
    check(boxes[0][0] === "Trigger" && boxes.at(-1)[0] === "Report to the CEO" && boxes.filter((b) => b[1] === "step").length >= 3 && boxes.every((b) => b[2] === "done") && (await flow.locator("[data-flow-status]").innerText()) === "Paused",
      `the first job's Workflow tab shows Trigger, ${boxes.filter((b) => b[1] === "step").length} step boxes and Report to the CEO, all ticked: ${boxes.map((b) => b[0]).join("|")}`);
    await shot(`${team().sample}-workflow.png`);
    await flow.getByRole("radio", { name: "Execution" }).click();
    check((await flow.locator(".ex-task").count()) === 1, "and its Execution tab has one row");
    await flow.getByRole("button", { name: "All workflows" }).click();
    await nav("Scheduled Jobs");
    check((await page.getByRole("list", { name: "Scheduled Jobs" }).locator("[data-job]").count()) === names.length - 2 && (await page.getByRole("list", { name: "Scheduled Jobs" }).getByRole("switch", { checked: true }).count()) === 0, "Scheduled Jobs lists the same jobs, all switched off");
    check(!since(calls), `loading and looking at a sample calls no model${since(calls)}`);
  };
  const calls = seen.length;

  // Kopi Kaki Co. takes the place of a team that is in use, after a clear warning.
  await settings("Data");
  await page.getByRole("button", { name: "Load a sample company…" }).click();
  await box2.getByRole("radio", { name: "Kopi Kaki Co." }).click();
  check(/This replaces your company profile/.test(await box2.locator("[data-sample-warning]").innerText()), "loading Kopi Kaki Co. over a team says what it replaces");
  await box2.getByRole("button", { name: "Replace team" }).click();
  check(await until(() => team().company.name === "Kopi Kaki Co." && team().members.length === 19 && team().sample === "kopi-kakis" && planner().items.length > 0, 4000), "Kopi Kaki Co. is loaded with 19 members, and the team file says which sample is loaded");
  await filled("Kopi Kaki Co.", 19, { Projects: "Tiong Bahru flagship opening", Tasks: "Approve the SHIOK20 terms shown in the app", Human: "Hui Min", Agent: "Mia", Teams: "Video production", "Org Chart": "Faizal", "Scheduled Jobs": "Weekly social posts", "CEO Update": '[data-update^="Approve the"]',
    "CEO Goals": '[data-goal="Open the Tiong Bahru flagship on 1 February 2027"]', "CEO Notes": "[data-note]", Connectors: "Pre-order app", Skills: "brand-compliance-audit" }, 7);
  await pictures("19-kopi.png", 19);

  // The course's case: two baristas under the CEO, and three teams that each work in their own structure (spec sections 24 and 30).
  {
    const who = (id) => team().members.find((m) => m.id === id)?.name;
    const boss = (name) => who(team().members.find((m) => m.name === name).managerId);
    await nav("Org Chart");
await page.locator("[data-expand-all]").click();
    await page.locator('[data-node="Hui Min"]').waitFor();
    check((await page.locator("[data-node]").count()) === 19 && ["Hui Min", "Faizal", "Mia"].every((n) => boss(n) === "You") && ["Sasha", "Paco", "Bella"].every((n) => boss(n) === "Mia")
      && (await page.locator('[data-node].human').evaluateAll((all) => all.map((n) => n.dataset.node).sort().join("|"))) === "Faizal|Hui Min|You" && /Head Barista/.test(await page.locator('[data-node="Hui Min"]').innerText()) && /Pop-up Barista/.test(await page.locator('[data-node="Faizal"]').innerText()),
      "the org chart of Kopi Kaki Co. has the CEO on top, the two baristas and Mia under the CEO, and the three team leads under Mia");
    // The chart of 19 is wider than the window: for the picture only, it is drawn smaller so that all of it shows.
    const fit = await page.locator(".tree").evaluate((t) => { const z = Math.min(1, (t.clientWidth - 8) / t.scrollWidth); t.style.zoom = String(z); t.scrollTop = 0; t.scrollLeft = 0; return z; });
    await sleep(250);
    await shot("19-kopi-orgchart.png");
    await page.locator(".tree").evaluate((t) => { t.style.zoom = ""; });
    check(fit > 0.2, `the picture of the org chart shows the whole chart, drawn at ${Math.round(fit * 100)}%`);

    await nav("Teams");
    const structure = async (name) => `${await page.getByRole("radiogroup", { name: `Structure of ${name}` }).locator('[aria-checked="true"]').innerText()}, ${await page.locator(`[data-team="${name}"]`).getByLabel(`Members of ${name}`).locator("li").count()} members`;
    const structures = [await structure("Social media marketing"), await structure("Video production"), await structure("Business development")].join("|");
    check(structures === "Hub & Spoke, 6 members|Kanban, 6 members|A2A, 5 members", `the Teams page shows the structure of each team: ${structures}`);
    check((await page.locator('[data-team="Video production"]').innerText()).includes("Hui Min") && (await page.locator('[data-team="Business development"]').innerText()).includes("Faizal"), "each barista is on a team");
    await page.locator('[data-team="Social media marketing"]').scrollIntoViewIfNeeded();
    await shot("19-kopi-teams-three.png");

    // A team's own page (spec section 82): its structure drawn with every member, their role and model.
    const editor = page.locator("dialog[open]");
    const openTeam = async (name) => { await page.locator(`[data-team="${name}"]`).getByRole("button", { name, exact: true }).click(); await page.locator(`[data-team-page="${name}"] .tp-card`).first().waitFor(); };
    const drawnNow = () => page.locator("[data-team-drawn]").evaluate((e) => `${e.dataset.teamShape}:${e.dataset.teamDrawn}`);
    const cardsNow = () => page.locator("[data-team-member]").evaluateAll((all) => all.map((e) => e.dataset.teamMember).join("|"));
    const apart = () => page.locator(".tp-cell").evaluateAll((all) => { const r = all.map((e) => e.getBoundingClientRect()); return !r.some((a, i) => r.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)); });
    await openTeam("Video production");
    const vik = await page.locator('[data-team-member="Vik"]').innerText();
    check((await drawnNow()) === "line:line" && (await cardsNow()) === "Paco|Vik|Sam|Vera|Remy|Hui Min" && /Video Researcher/.test(vik) && /GPT-6.2 Sol/.test(vik) && /Human/.test(await page.locator('[data-team-member="Hui Min"]').innerText())
      && (await page.locator(".tp-number").allInnerTexts()).join("") === "123456" && (await page.locator(".tp-cap").allInnerTexts()).map((x) => x.trim()).join("|") === "New task|Your review|Done" && (await page.locator(".tp-lines polygon").count()) === 8 && (await apart()),
      `a Kanban team is drawn as one line from a new task to done, with each member's role and model: ${await cardsNow()}`);
    check((await page.locator("[data-team-count]").evaluateAll((all) => all.map((e) => e.querySelector("b").textContent).join("|"))) === "0|1|0|1|1|2" && (await page.locator(".tp-steps li").count()) === 3, "under the line stand the steps and the cards on the board");
    await shot("19-kopi-team-kanban.png");
    await page.getByRole("radiogroup", { name: "Structure of Video production" }).getByRole("radio", { name: "A2A" }).click();
    check(await until(async () => /^circle:/.test(await drawnNow()), 4000) && (await apart()), "another structure is drawn at once");
    await page.getByRole("radiogroup", { name: "Structure of Video production" }).getByRole("radio", { name: "Kanban" }).click();
    await until(async () => (await drawnNow()) === "line:line", 4000);
    await page.locator('[data-team-member="Vik"]').click();
    await editor.waitFor();
    check((await editor.innerText()).includes("Vik") || (await editor.getByLabel("Name").first().inputValue()) === "Vik", "a click on a member opens their editor");
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "detached" });
    check((await page.locator("[data-team-page]").count()) === 1, "closing the editor leaves the team's page open");
    await page.locator("[data-team-page]").getByRole("button", { name: "Teams", exact: true }).click();
    // A click on the card itself, not on a control.
    await page.locator('[data-team="Social media marketing"] .crew').click({ position: { x: 2, y: 2 } });
    check(await until(async () => (await page.locator("[data-team-page]").getAttribute("data-team-page").catch(() => "")) === "Social media marketing", 4000) && /^hub:/.test(await drawnNow()) && (await cardsNow()).startsWith("Sasha|") && (await page.locator('[data-team-member="Sasha"] .tp-tag').innerText()) === "Lead" && (await page.locator(".tp-lines polyline").count()) === 5 && (await apart()), "a hub has its lead with a line to each of the five others");
    await shot("19-kopi-team-hub.png");
    await page.emulateMedia({ reducedMotion: "reduce" });
    check(await until(async () => (await page.locator(".tp-lines circle").count()) === 0, 2000), "with reduce motion on no dot moves");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.keyboard.press("Escape");
    await openTeam("Everyone");
    check((await drawnNow()) === "company:tree" && (await page.locator("[data-team-box]").evaluateAll((all) => all.map((e) => e.dataset.teamBox).join("|"))) === "Social media marketing|Video production|Business development|No team" && (await apart()), "Everyone is the CEO with a box for each team");
    await shot("19-kopi-team-everyone.png");
    await page.locator('[data-team-box="Business development"] .tp-box-head').click();
    check(await until(async () => (await page.locator("[data-team-page]").getAttribute("data-team-page")) === "Business development", 4000) && /^circle:/.test(await drawnNow()), "a team's box opens that team");
    await shot("19-kopi-team-a2a.png");
    await page.locator("[data-team-page]").getByRole("button", { name: "Teams", exact: true }).click();

    // The search of the Agent page (spec section 83).
    await nav("Agent");
    const shownAgents = () => page.locator("[data-member]").evaluateAll((all) => all.map((e) => e.dataset.member).sort().join("|"));
    await page.getByLabel("Search agents").fill("VIDEO paco");
    check(await until(async () => (await shownAgents()) === "Paco|Remy|Sam|Vera|Vik", 3000), `the search finds agents by department and manager: ${await shownAgents()}`);
    await shot("19-kopi-agent-search.png");
    await page.getByLabel("Search agents").fill("nobody here");
    check(await until(async () => (await shownAgents()) === "" && (await page.locator("[data-search-none]").innerText()) === 'No agent matches "nobody here".', 3000), "and says when it finds no one");
    await page.getByRole("button", { name: "Clear search" }).click();
    check((await page.locator("[data-member]").count()) === 16, "a cleared search shows every agent again");
    await nav("Teams");

    // Tasks ▸ Live team: "Task shown" picks the finished task of each team.
    const tops = readJson("runs.json").filter((r) => r.parentRunId === null && r.teamId);
    const of = (id) => tops.find((r) => r.teamId === id);
    const hub = of("dept:social media marketing"), board = of("dept:video production"), ring = of("dept:business development");
    check(tops.length === 3 && hub?.mode === "hub" && board?.origin === "card" && ring?.mode === "a2a", "each of the three teams has one finished task in the history");
    const centre = async (loc) => { const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const bots = () => page.locator(".stage .bot").evaluateAll((all) => all.map((b) => `${b.dataset.bot}:${b.dataset.state}`).join("|"));
    const show = async (run, layout) => {
      await tasks("Live team");
      return until(async () => { await page.getByLabel("Task shown").selectOption(run.id).catch(() => {}); return (await page.locator(".stage").getAttribute("data-layout")) === layout; }, 4000);
    };
    // Hub and spoke: the lead in the middle, a spoke to each of the five others, and each line answered.
    check(await show(hub, "hub"), "Live team draws the social media task as a hub");
    const [mx, my] = await centre(page.locator('.stage [data-bot="Sasha"]')), ringY = await Promise.all(["Rafi", "Lin", "Farah", "Ivy", "Pixel"].map(async (n) => (await centre(page.locator(`.stage [data-bot="${n}"]`)))[1]));
    check((await bots()) === "Sasha:done|Rafi:done|Lin:done|Farah:done|Ivy:done|Pixel:done" && Math.abs(mx - (await centre(page.locator(".stage .floor")))[0]) < 3 && Math.min(...ringY) < my && Math.max(...ringY) > my
      && (await page.locator(".stage .wires polyline").count()) === 5 && (await page.locator(".stage .wires polyline.back").count()) === 5,
      `Social media marketing is a ring: Sasha in the middle, five spokes, and every member has answered: ${await bots()}`);
    await shot("19-kopi-shape-hub.png");
    // Kanban: the board of the team with its five cards, and the card of this task marked.
    check(await show(board, "kanban"), "Live team draws the video task as a board");
    const cols = await page.locator(".stage [data-kan-status]").evaluateAll((all) => all.map((c) => `${c.dataset.kanStatus}:${c.querySelectorAll("[data-kan-card]").length}`).join("|"));
    check(cols === "triage:0|todo:1|running:0|blocked:1|review:1|done:2" && (await page.locator(".stage .kan-card.shown").getAttribute("data-kan-card")) === "Record the voice-over for the launch video" && (await page.locator(".stage .bot").count()) === 0
      && (await page.locator('.stage [data-kan-card="Film the pour and the first sip at the counter"]').innerText()).includes("Hui Min"), `Video production is a board with its five cards in their columns, the barista's card in To do: ${cols}`);
    await shot("19-kopi-shape-kanban.png");
    // The cards stay inside their columns when the page is scrolled and the board is drawn again (they used to slide out of sight).
    const inside = () => page.locator(".stage [data-kan-status]").evaluateAll((all) => all.every((col) => { const c = col.getBoundingClientRect();
      return [...col.querySelectorAll("[data-kan-card]")].every((card) => { const r = card.getBoundingClientRect(); return r.width > 20 && r.height > 10 && r.left >= c.left - 2 && r.right <= c.right + 2 && r.top >= c.top - 2 && r.bottom <= c.bottom + 2; }); }));
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, i % 2 ? -160 : 160); await tasks("Board"); await show(board, "kanban"); await page.waitForTimeout(120); }
    await page.waitForTimeout(800);
    const wide = await page.locator(".stage").evaluate((el) => { const k = el.querySelector(".kan-stage"); return k ? el.scrollWidth - Math.max(el.clientWidth, k.offsetWidth + 2 * k.offsetLeft) : 9999; });
    check((await inside()) && (await page.locator(".stage [data-kan-card]").count()) === 5 && wide <= 2, `after scrolling and drawing the board again every card is still inside its column, and the board is no wider than its columns: ${await inside()} ${wide}`);
    // A2A: everyone on the circle, no one in the middle, a line between each two who talked.
    check(await show(ring, "a2a"), "Live team draws the business development task as a circle");
    const spots = await Promise.all(["Bella", "Cory", "Poppy", "Cara", "Faizal"].map((n) => centre(page.locator(`.stage [data-bot="${n}"]`)))), [fx, fy] = await centre(page.locator(".stage .floor"));
    check((await bots()) === "Bella:done|Cory:done|Poppy:done|Cara:done|Faizal:idle" && spots.every(([x, y]) => Math.hypot(x - fx, y - fy) > 100) && (await page.locator(".stage .wires polyline").count()) === 3,
      `Business development is a circle with no one in the middle, and a line between each two who talked (Bella and Cory, Cory and Cara, Bella and Poppy): ${await bots()}`);
    await shot("19-kopi-shape-a2a.png");

    // A task's own page draws the same shape under "Who works on it".
    const taskPage = page.locator("[data-task-page]");
    for (const [title, layout] of [["Draft the week 1 teaser posts for four channels", "hub"], ["Record the voice-over for the launch video", "kanban"], ["Prepare the office order offer for offices near Tiong Bahru", "a2a"]]) {
      await tasks("Tasks");
      await page.locator(".row", { hasText: title }).locator(".body").click();
      check(await until(async () => (await taskPage.getAttribute("data-task-page")) === title && (await taskPage.locator(".stage").getAttribute("data-layout")) === layout, 4000) && (await taskPage.getByLabel("Task shown").count()) === 0,
        `the page of the task "${title}" draws its team as ${layout}`);
      await shot(`19-kopi-task-${layout}.png`);
      await taskPage.getByRole("button", { name: "Tasks", exact: true }).click();
    }
    check(!since(calls), `looking at the three teams calls no model${since(calls)}`);
  }

  // A task of the user's own, then Clear sample data.
  await tasks("Tasks");
  await page.getByLabel("Add a task").fill("Call my own bank");
  await page.getByLabel("Add a task").press("Enter");
  await until(() => planner().items.some((i) => i.title === "Call my own bank"), 4000);
  check(!("sample" in planner().items.find((i) => i.title === "Call my own bank")), "a task the user adds while a sample is loaded carries no mark");
  await settings("Data");
  check((await page.locator("[data-sample-loaded]").innerText()).startsWith("Sample company loaded: Kopi Kaki Co."), "Settings says which sample company is loaded");
  await page.locator("[data-sample-loaded]").getByRole("button", { name: "Clear sample data" }).click();
  check((await box2.locator("[data-clear-warning]").innerText()) === "This removes the sample company: its profile, goals and their loops, projects, pages, memory, CEO notes, teams, members, cards, skills, connectors, scheduled jobs, the finished work and the sample's tasks and appointments. Your settings, API keys and default model stay.",
    "Clear sample data asks first and says what goes, in the spec's words");
  const deviceBefore = JSON.stringify(readJson("device.json"));
  await shot("19-kopi-clear.png");
  await box2.getByRole("button", { name: "Clear sample data" }).click();
  check(await until(() => team().members.length === 1 && !("sample" in team()), 4000) && team().members[0].kind === "human" && ["goals", "goalLoops", "projects", "ontology", "ceoNotes", "teams"].every((k) => !(k in team()))
    && team().skills.length === 0 && team().connectors.length === 0 && team().cards.length === 0 && !team().company.name, "cleared, the team is a new, empty one: the CEO and nothing else");
  check(await until(() => readJson("runs.json").length === 0 && planner().items.length === 1, 4000) && planner().items[0].title === "Call my own bank" && JSON.stringify(readJson("device.json")) === deviceBefore,
    `the run history is empty, the user's own task is still there and the sample's are gone, and the device settings are as they were: ${planner().items.map((i) => i.title).join("|")}`);
  await assistantButton().click();
  check((await assistantPanel().locator("[data-assistant-none]").innerText()) === "Add an AI agent first (Workforce ▸ Agent)." && (await assistantPanel().getByRole("textbox").count()) === 0, "with no active agent the assistant says to add one, and has no box");
  await page.keyboard.press(chatKey);
  await assistantPanel().waitFor({ state: "detached" });
  check((await page.locator("[data-sample-loaded]").count()) === 0 && (await page.locator(".side [data-goals-waiting]").count()) === 0 && (await page.getByRole("button", { name: "Sample company: Drama Mama" }).count()) === 1, "the line and the button go, and the sample companies are offered as on a new team");
  await tasks("Tasks");
  check(await until(async () => (await page.locator(".row .title").allInnerTexts()).join("|") === "Call my own bank", 4000), "Tasks shows only the user's own task");

  // The other sample loads on the new team with no warning about replacing a team. With the planner empty it brings its tasks.
  await page.locator(".row", { hasText: "Call my own bank" }).getByRole("button", { name: "Edit: Call my own bank" }).click();
  // Deleting a task asks first (spec section 72): the second press deletes it.
  await box2.getByRole("button", { name: "Delete", exact: true }).click();
  await box2.getByRole("button", { name: "Delete this task?" }).click();
  await until(() => planner().items.length === 0, 4000);
  await settings("Data");
  await page.getByRole("button", { name: "Sample company: Drama Mama" }).click();
  check(await until(() => team().company.name === "Drama Mama" && team().members.length === 17 && team().sample === "drama-mama" && planner().items.length > 0, 4000) && (await page.locator("[data-sample-warning]").count()) === 0 && (await box2.count()) === 0,
    "after clearing, Drama Mama loads with its 17 members without a warning about replacing a team");
  await filled("Drama Mama", 17, { Projects: "Series 1: The New Teller", Tasks: "Pick the two lead characters", Human: "You", Agent: "Ah Long", Teams: "Episode crew", "Org Chart": "Ah Long", "Scheduled Jobs": "Quality round", "CEO Update": '[data-update^="Approve the"]',
    "CEO Goals": '[data-goal="Reach 1 million views across platforms by 30 September"]', "CEO Notes": "[data-note]", Connectors: "Platform numbers", Skills: "Cliffhanger check" });
  await pictures("18-drama.png", 17);
}

// 19. Channels: an agent in Telegram, and the agents' shared bot in Discord, both stand-ins on this computer.
// Matrix, Mattermost and Signal are tried in tests/channels.test.ts; nothing here or there reaches a live service.
{
  const box = page.locator("dialog[open]");
  await nav("Channels");
  await page.getByText("No chats yet.").waitFor();
  check(/only while LahLah OPC is open/.test(await page.locator(".wf-bar").innerText()) , "the page says that it works only while the app is open");
  check((await page.locator("[data-chat-app] > .body > b, [data-chat-app] b").evaluateAll((all) => [...new Set(all.map((x) => x.textContent))].join("|"))) === "Telegram|WhatsApp|Discord|Slack|Matrix|Mattermost|Signal"
    && (await page.locator("[data-chat-app]").evaluateAll((all) => all.map((x) => x.dataset.chatApp).join("|"))) === "telegram|whatsapp|discord|slack|matrix|mattermost|signal"
    && /^One linked number that the agents you choose share\./m.test(await page.locator('[data-chat-app="whatsapp"]').innerText()), "Channels offers Telegram, WhatsApp second, and the five shared bots of spec section 28");
  check(await page.evaluate(() => { const top = [...document.querySelectorAll(".gallery.cards > li")].map((e) => Math.round(e.getBoundingClientRect().top)); return top.length === 7 && top[0] === top[2] && top[3] === top[5] && top[3] > top[0] && top[6] > top[5]; }), "the seven chat apps are cards, three in a row in a wide window");
  check((await page.locator("[data-not-possible]").innerText()).replace(/\s+/g, " ").trim() === `Not possible from a desk computer LINE, Microsoft Teams, Google Chat, Messenger, WeCom, Feishu, Zalo, SMS deliver messages only to a public web address, which ${process.platform === "darwin" ? "this Mac" : "this PC"} does not have. They would need a server of your own on the internet.`,
    "a box names the services a desk computer cannot listen to, and why");
  await shot("20-channels-empty.png");
  await page.getByRole("button", { name: "Connect Telegram" }).click();
  await box.getByRole("button", { name: "Agree" }).click();
  await box.getByLabel("Agent").waitFor();
  const agent = (await box.getByLabel("Agent").locator("option:checked").innerText()).split(",")[0];
  await shot("20-channel-connect.png");
  await box.getByLabel("Token").fill("123:wrong");
  await box.getByRole("button", { name: "Connect", exact: true }).click();
  check(await until(async () => /does not know this token/.test(await box.locator(".problem").innerText()), 4000), "a wrong token is refused with the reason");
  await box.getByLabel("Token").fill(TELEGRAM_TOKEN);
  await box.getByRole("button", { name: "Connect", exact: true }).click();
  await box.waitFor({ state: "detached" });
  const row = page.locator(`[data-channel="${agent} Telegram"]`);
  await row.getByText("Waiting for you").waitFor();
  const code = await row.locator("[data-pairing] code").innerText();
  await shot("20-channel-pairing.png");
  await row.getByRole("button", { name: /^Open in Telegram/ }).click();
  check(await until(async () => (await app.evaluate(() => globalThis.__links)).at(-1) === `https://t.me/nova_test_bot?start=${code}`, 4000), "the link opens the bot with the code");
  chats.telegram("let me in", 8);
  chats.telegram(`/start ${code}`);
  await row.getByText("Connected", { exact: true }).waitFor();
  {
    const card = page.locator('[data-chat-app="telegram"]');
    check((await card.locator("[data-chat-count]").innerText()) === "1 connected" && (await card.locator("[data-chat-agents]").innerText()) === `Connected: ${agent}`, "a chat app's card says which agents are connected");
    await card.getByRole("button", { name: "Hide details of Telegram" }).click();
    const hidden = await until(async () => (await row.count()) === 0, 4000);
    await card.getByRole("button", { name: "Details of Telegram", exact: true }).click();
    check(hidden && await until(() => row.isVisible(), 4000), "Details opens the agents connected to that app, and closes them");
  }
  chats.telegram("Write a haiku");
  const told = await until(() => chats.sent("telegram")[1]);
  check(await until(() => { const r = readJson("runs.json").find((x) => x.origin === "telegram"); return r?.status === "succeeded" && r.output === told; }), "a message from the phone is a task, and its answer goes back to the chat");
  check(chats.calls.filter((c) => c.method === "sendMessage").every((c) => String(c.body.chat_id) === "7"), "nobody but the owner gets an answer");
  await page.getByRole("button", { name: "Connect Discord" }).click();
  check((await box.getByLabel("Agent").count()) === 0 && /^Make an application at discord\.com\/developers/.test(await box.locator("[data-channel-setup]").innerText()), "a shared bot is connected for the team, not for one agent, and the window says how to make the bot");
  await shot("20-channel-discord.png");
  await box.getByLabel("Bot token").fill(DISCORD_TOKEN);
  await box.getByRole("button", { name: "Connect", exact: true }).click();
  await box.waitFor({ state: "detached" });
  const second = page.locator('[data-channel="Discord"]');
  await second.getByText("Waiting for you").waitFor();
  const everyone = await second.locator(".reach-list label").allInnerTexts();
  check(/Send this code to the bot in a direct message:/.test(await second.locator("[data-pairing]").innerText()) && /The code works once, for 15 minutes\./.test(await second.locator("[data-pairing]").innerText())
    && everyone.length >= 2 && (await second.locator(".reach-list input:checked").count()) === everyone.length, `the shared bot shows its code, and every agent can be reached at first: ${everyone.length}`);
  chats.discord("MESSAGE_CREATE", { channel_id: "55", author: { id: "8", username: "eve" }, content: "Hello?" });
  chats.discord("MESSAGE_CREATE", { channel_id: "55", author: { id: "7", username: "sam" }, content: await second.locator("[data-pairing] code").innerText() });
  await second.getByText("Connected", { exact: true }).waitFor();
  check(await until(() => /^Connected\. Start a message with a name to choose the agent/.test(chats.sent("discord").at(-1) ?? "")) && chats.sent("discord").length === 1, "Discord works over the app's own socket, and only the one who sent the code is answered");
  {
    // The name at the start chooses the agent, and the answer starts with that name in bold.
    const name = everyone.at(-1).trim(), before = chats.sent("discord").length;
    chats.discord("MESSAGE_CREATE", { channel_id: "55", author: { id: "7", username: "sam" }, content: `${name}, write a haiku` });
    const said = await until(() => chats.sent("discord")[before], 15000);
    const run = readJson("runs.json").find((x) => x.origin === "discord");
    check(typeof said === "string" && said.startsWith(`**${name}**\n`) && run?.status === "succeeded" && readJson("workforce.json").members.find((m) => m.id === run.memberId)?.name === name, `a message that starts with an agent's name is that agent's task, and the answer starts with its name: ${name}`);
    const card = page.locator('[data-chat-app="discord"]');
    check((await card.locator("[data-chat-count]").innerText()) === "Connected" && /^(Connected: |\d+ agents connected\.)/.test(await card.locator("[data-chat-agents]").innerText()), "the card of a shared bot says that it is connected, and who");
    await second.locator(".reach-list input").first().click(); // not uncheck(): the box changes when the app answers, which a busy computer does a moment later
    check(await until(() => readJson("device.json").channels["discord:shared"].agents.length === everyone.length - 1, 4000), "switching an agent off under “Who can be reached there” takes it off the bot");
    await second.getByRole("switch", { name: "Send the results of their scheduled jobs here" }).click();
    check(await until(() => readJson("device.json").channels["discord:shared"].sendsScheduled === true, 4000), "scheduled reports go to a shared bot only when the CEO switches them on");
  }
  // WhatsApp: the process that holds the link is a stand-in here. No number is linked and WhatsApp is never contacted.
  const waDir = path.join(dataDir, "whatsapp"), waOut = () => (fs.existsSync(path.join(waDir, "out.jsonl")) ? fs.readFileSync(path.join(waDir, "out.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const waSay = (event) => fs.appendFileSync(path.join(waDir, "in.jsonl"), `${JSON.stringify(event)}\n`);
  const wa = page.locator('[data-channel="WhatsApp"]'), waCard = page.locator('[data-chat-app="whatsapp"]');
  {
    await page.getByRole("button", { name: "Connect WhatsApp" }).click();
    const risk = (await box.locator("[data-whatsapp-risk]").innerText()).replace(/\s+/g, " ");
    check(/linked device, like WhatsApp Web, through an unofficial library/.test(risk) && /WhatsApp may restrict or block a number that uses one/.test(risk) && /A spare number is safer than your main one/.test(risk)
      && await box.getByRole("button", { name: "Show the code" }).isDisabled() && (await box.locator("[data-qr]").count()) === 0 && !fs.existsSync(waDir), "the WhatsApp window says in plain words that the library is unofficial, that the number may be restricted and that a spare number is safer, before anything is linked");
    await shot("20-channel-whatsapp.png");
    await box.getByRole("radio", { name: "Another number, to the linked number" }).check();
    await box.getByRole("checkbox", { name: /I have read this/ }).check();
    check(await box.getByRole("button", { name: "Show the code" }).isDisabled() && await box.getByLabel("Your number").isVisible(), "writing from another number needs that number first");
    await box.getByRole("radio", { name: "My own chat with myself, on the linked number" }).check();
    await box.getByRole("button", { name: "Show the code" }).click();
    await box.locator("[data-qr]").waitFor();
    const drawn = await box.locator("[data-qr]").evaluate((svg) => ({ size: Number(svg.dataset.qr), box: Math.round(svg.getBoundingClientRect().width), dark: svg.querySelector("path").getAttribute("d").split("M").length - 1, white: getComputedStyle(svg.querySelector("rect")).fill }));
    check(drawn.size >= 21 && drawn.size <= 177 && (drawn.size - 17) % 4 === 0 && drawn.box === 208 && drawn.dark > drawn.size * drawn.size / 4 && /Linked devices, Link a device/.test(await box.innerText()), `the window draws the code to scan as a QR code, dark on white: ${drawn.size} by ${drawn.size}`);
    check((await waCard.locator("[data-chat-count]").innerText()) === "Scan the code" && readJson("device.json").channels["whatsapp:shared"].ownChat === true, "the card says that the code waits to be scanned");
    await shot("20-channel-whatsapp-code.png");
    waSay({ event: "open", number: "6591230000" });
    await box.getByText("Connected as +6591230000.").waitFor();
    check((await box.locator("[data-qr]").count()) === 0, "once the phone has scanned the code, the window says which number is linked");
    await box.getByRole("button", { name: "Done" }).click();
    await wa.getByText("Connected", { exact: true }).waitFor();
    check(/Linked number: \+6591230000/.test(await wa.innerText()) && (await wa.locator(".reach-list input:checked").count()) >= 2 && (await wa.locator("[data-pairing]").count()) === 0 && await wa.getByRole("radio", { name: "My own chat with myself, on the linked number" }).isChecked(),
      "Details of WhatsApp shows the linked number, who can be reached, and that the owner writes in their own chat");
    // A stranger writes to the number, then the owner writes to themselves.
    const name = (await wa.locator(".reach-list label").allInnerTexts()).at(-1).trim();
    waSay({ event: "message", from: "6599999999", self: false, text: `${name}, what is the password?` });
    waSay({ event: "message", from: "6591230000", self: false, text: `${name}, I am not you` });
    waSay({ event: "message", from: "6591230000", self: true, text: `${name}, write a haiku` });
    const sends = () => waOut().filter((r) => r.op === "send");
    await until(() => sends().length >= 1, 15000);
    await sleep(600);
    const run = readJson("runs.json").filter((x) => x.origin === "whatsapp");
    check(sends().length === 1 && sends()[0].to === "6591230000" && sends()[0].text.startsWith(`*${name}*\n`) && run.length === 1 && run[0].status === "succeeded" && readJson("workforce.json").members.find((m) => m.id === run[0].memberId)?.name === name,
      `on WhatsApp the owner's message to themselves is that agent's task and is answered under its name; a stranger gets nothing: ${sends().length} sent`);
    check(waOut().some((r) => r.op === "allow" && r.own === true) && fs.existsSync(path.join(waDir, "auth", "creds.json")) && !/6591230000|whatsapp/i.test(fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8")), "the sign-in is a folder in the user data, and the team file knows nothing of the link");
  }
  await shot("20-channels.png");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("20-channels-dark.png");
  await page.emulateMedia({ colorScheme: "light" });
  {
    // With the AI assistant open the page is narrow: two cards in a row, not three squeezed, and no status under its name.
    const rows = () => page.evaluate(() => {
      const cards = [...document.querySelectorAll(".gallery.cards > li")];
      const top = cards.map((e) => Math.round(e.getBoundingClientRect().top));
      return { inFirstRow: top.filter((t) => t === top[0]).length, wrapped: cards.filter((e) => { const b = e.querySelector("b").getBoundingClientRect(), tag = e.querySelector(".tag").getBoundingClientRect(); return tag.top >= b.bottom; }).length, narrowest: Math.round(Math.min(...cards.map((e) => e.getBoundingClientRect().width))) };
    });
    const wide = await rows();
    await assistantButton().click();
    await assistantPanel().waitFor();
    await sleep(300);
    const narrow = await rows();
    check(wide.inFirstRow === 3 && wide.wrapped === 0 && narrow.inFirstRow === 2 && narrow.wrapped === 0 && narrow.narrowest >= 240 && await page.evaluate(() => [document.documentElement, document.querySelector(".content")].every((e) => e.scrollWidth <= e.clientWidth)),
      `with the AI assistant open the chat apps are two in a row, each status beside its name: ${narrow.inFirstRow} in a row, ${narrow.narrowest} wide`);
    await shot("20-channels-assistant.png");
    await assistantPanel().getByRole("button", { name: "Close the AI assistant" }).click();
    await assistantPanel().waitFor({ state: "detached" });
  }
  {
    await wa.getByRole("button", { name: "Disconnect" }).click();
    await wa.getByRole("button", { name: "Press again to confirm" }).click();
    await wa.waitFor({ state: "detached" });
    check(await until(() => waOut().some((r) => r.op === "logout") && !fs.existsSync(path.join(waDir, "auth")), 6000) && readJson("device.json").channels["whatsapp:shared"] === undefined
      && (await waCard.locator("[data-chat-count]").innerText()) === "Not connected", "Disconnect takes this computer off the WhatsApp account and removes the sign-in from the disk");
  }
  await page.getByRole("button", { name: "Connect Slack" }).click();
  await shot("20-channel-slack.png");
  await box.getByRole("button", { name: "Cancel" }).click();
  for (const [app, fields, picture] of [["Matrix", ["Homeserver address", "Access token"], "20-channel-matrix.png"], ["Mattermost", ["Server address", "Bot access token"], "20-channel-mattermost.png"], ["Signal", ["The bot's phone number"], "20-channel-signal.png"]]) {
    await page.getByRole("button", { name: `Connect ${app}` }).click();
    await box.locator("[data-channel-setup]").waitFor();
    const there = [];
    for (const f of fields) there.push(await box.getByLabel(f).isVisible());
    check(there.every(Boolean) && await box.getByRole("button", { name: "Connect", exact: true }).isDisabled(), `${app} asks for ${fields.join(" and ").toLowerCase()}, and connects only with all of it`);
    await shot(picture);
    await box.getByRole("button", { name: "Cancel" }).click();
  }
  await page.getByRole("button", { name: "Details of Discord", exact: true }).click().catch(() => {});
  check(Object.keys(readJson("device.json").channels).length === 2 && !fs.readdirSync(dataDir, { recursive: true }).some((f) => /\.(json|txt)$/.test(f) && [TELEGRAM_TOKEN, DISCORD_TOKEN].some((t) => fs.readFileSync(path.join(dataDir, String(f)), "utf8").includes(t))) && !/nova_test_bot/.test(fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8")),
    "the settings are on this device, the tokens are in no file in the clear, and the team file knows nothing of it");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 520));
  await sleep(400);
  check(await page.evaluate(() => [document.documentElement, document.querySelector(".content")].every((e) => e.scrollWidth <= e.clientWidth)), "the channels fit the smallest window");
  await shot("20-channels-small.png");
  await second.getByRole("button", { name: "Disconnect" }).click();
  await second.getByRole("button", { name: "Press again to confirm" }).click();
  await second.waitFor({ state: "detached" });
  await tasks("Live team");
}
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 520));
await sleep(500);
{
  // Spec section 38: in a window narrower than 1 000 the panel lies over the pages.
  const mainWidth = (await page.locator("main").boundingBox()).width;
  await assistantButton().click();
  await assistantPanel().waitFor();
  const over = await assistantPanel().boundingBox(), wide = await page.evaluate(() => innerWidth);
  check(Math.round(over.width) === 380 && Math.round(over.x + over.width) === wide && (await page.locator("main").boundingBox()).width === mainWidth && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    && await assistantPanel().evaluate((p) => getComputedStyle(p).position === "absolute" && p.scrollWidth <= p.clientWidth) && await assistantPanel().getByRole("textbox").isVisible() && (await assistantPanel().locator("[data-starter]").count()) === 9,
    `at the smallest window the panel lies over the pages, which keep their width, and nothing overflows: ${Math.round(over.width)} of ${wide}`);
  await shot("38-assistant-small.png");
  await assistantPanel().getByRole("button", { name: "Close the AI assistant" }).click();
}
check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".content").scrollWidth <= document.querySelector(".content").clientWidth), "the live team fits the smallest window");
await shot("13-live-small.png");
await page.getByRole("radio", { name: "Kanban" }).click();
await page.getByRole("radio", { name: "Execution" }).click();
await sleep(300);
check(await page.evaluate(() => [document.documentElement, document.querySelector(".content")].every((e) => e.scrollWidth <= e.clientWidth)), "the execution log fits the smallest window");
check(await page.evaluate(() => { const box = document.querySelector(".composer"); return box.scrollWidth <= box.clientWidth; }), "and so does the composer");
await page.locator(".ex-line").first().click();
await page.locator(".ex-bar").first().scrollIntoViewIfNeeded();
await shot("9-execution-small.png");
await page.getByRole("radio", { name: "Tasks", exact: true }).click();
await sleep(300);
check(await page.evaluate(() => [document.documentElement, document.querySelector(".content"), document.querySelector("header")].every((e) => e.scrollWidth <= e.clientWidth)), "the to-dos and the five views fit the smallest window");
await shot("15-todo-small.png");
await nav("Teams");
await sleep(300);
check(await page.evaluate(() => [document.documentElement, document.querySelector(".content")].every((e) => e.scrollWidth <= e.clientWidth)), "the teams fit the smallest window");
await shot("19-teams-small.png");
await tasks("Board");
await sleep(300);
check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing overflows at the smallest window size");
await shot("17-small.png");
// ---- Several companies (spec section 42): each has its own CEO, workforce and files; the app starts again on the one that is opened ----
{
  const membersBefore = team().members.length;
  const companyName = team().company.name;
  const openCompanies = async () => {
    await page.locator("[data-company-switch]").click();
    await page.getByRole("menuitem", { name: "Add or manage companies…" }).click();
    await page.locator("[data-companies] li").first().waitFor();
  };
  const leave = async (row) => {
    const gone = new Promise((r) => app.process().once("exit", r));
    await page.locator("[data-companies] li", { hasText: row }).getByRole("button", { name: "Open" }).click();
    const from = Date.now(), ok = await Promise.race([gone.then(() => true), sleep(60000).then(() => false)]);
    console.log(`      the app closed after ${((Date.now() - from) / 1000).toFixed(1)} s`);
    await app.close().catch(() => {});
    return ok;
  };
  await openCompanies();
  check((await page.locator("[data-companies] li").count()) === 1 && (await page.locator("[data-companies] li").innerText()).includes(companyName) && (await page.locator("[data-companies] li").innerText()).includes("Open now"),
    "Companies lists the open company alone at first, under the name on its Company Profile");
  await page.locator("[data-companies]").getByLabel("New company").fill(companyName.toLowerCase());
  await page.getByRole("button", { name: "Add company" }).click();
  await page.locator("[data-companies-message]", { hasText: "A company with this name is already here." }).waitFor();
  await page.locator("[data-companies]").getByLabel("New company").fill("Second Co");
  await page.getByRole("button", { name: "Add company" }).click();
  await page.locator("[data-companies] li", { hasText: "Second Co" }).waitFor();
  const list = () => readJson("companies.json");
  const second = list().companies.find((c) => c.name === "Second Co");
  check(list().active === "main" && !!second && fs.existsSync(path.join(dataDir, "companies", second.id)) && !fs.existsSync(path.join(dataDir, "companies", second.id, "workforce.json")),
    "Add company makes an empty folder for it and leaves the open company open");
  check(await leave("Second Co"), "Open closes the app so that it starts again on the other company");
  check(list().active === second.id, "and the company that was opened is remembered");
  ({ app, page } = await start());
  check(await until(async () => (await page.locator("main header h1").innerText()) === "Company Profile", 6000), "a company that was chosen starts on its Company Profile");
  const secondTeam = () => JSON.parse(fs.readFileSync(path.join(dataDir, "companies", second.id, "workforce.json"), "utf8"));
  check((await page.locator("[data-company-switch]").innerText()).trim() === "Second Co" && (await until(() => fs.existsSync(path.join(dataDir, "companies", second.id, "workforce.json")) && secondTeam().company.name === "Second Co", 4000))
    && secondTeam().members.length === 0 && team().members.length === membersBefore && team().company.name === companyName,
    "the second company starts with its name and no workforce, and the first company's team file is untouched");
  await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
  await shot("42-second-company.png");
  await openCompanies();
  check((await page.locator("[data-companies] li", { hasText: "Second Co" }).innerText()).includes("Open now") && (await page.locator("[data-companies] li", { hasText: "Second Co" }).getByRole("button", { name: "Remove" }).count()) === 0,
    "the open company has no Remove button");
  await shot("42-companies.png");
  check(await leave(companyName), "the first company opens again the same way");
  ({ app, page } = await start());
  check((await page.locator("[data-company-switch]").innerText()).trim() === companyName && team().members.length === membersBefore, "and it has its own workforce as it was left");
  await openCompanies();
  const remove = page.locator("[data-companies] li", { hasText: "Second Co" }).getByRole("button", { name: /Remove|Press again/ });
  await remove.click();
  await remove.click();
  await page.locator("[data-companies-message]", { hasText: "Removed Second Co" }).waitFor();
  check(list().companies.length === 1 && !fs.existsSync(path.join(dataDir, "companies", second.id)) && fs.readdirSync(path.join(dataDir, "removed companies")).length === 1,
    "Remove takes a company off the list and keeps its files in “removed companies”");
  await page.locator("dialog[open]").getByRole("button", { name: "Close", exact: true }).last().click();

  // A sample company from the menu under the company's name: one choice opens it, filled, beside the own company.
  /** The app starts again on each company, so the menu is looked up in the window of now. */
  const menu = () => page.getByRole("menu", { name: "Companies" });
  const pick = async (name) => {
    const gone = new Promise((r) => app.process().once("exit", r));
    await page.locator("[data-company-switch]").click();
    await page.getByRole("menuitemradio", { name }).click();
    const from = Date.now(), ok = await Promise.race([gone.then(() => true), sleep(60000).then(() => false)]);
    console.log(`      the app closed after ${((Date.now() - from) / 1000).toFixed(1)} s`);
    await app.close().catch(() => {});
    if (ok) ({ app, page } = await start());
    return ok;
  };
  // The own company held a sample until here. Without the mark it is a company like any other.
  const heldSample = team().sample;
  await page.locator("[data-company-switch]").click();
  await menu().waitFor();
  check((await menu().getByRole("group", { name: "Sample companies" }).getByRole("menuitemradio").allInnerTexts()).map((x) => x.trim()).join("|") === "Kopi Kaki Co.|Drama Mama", "the menu under the company's name lists both sample companies");
  check((await menu().locator('[aria-checked="true"]').innerText()).trim() === companyName, "and the open company has the tick");
  await shot("42-company-menu.png");
  await page.keyboard.press("Escape");
  check((await menu().count()) === 0, "Escape closes the menu");
  const other = heldSample === "kopi-kakis" ? { id: "drama-mama", name: "Drama Mama", members: 17 } : { id: "kopi-kakis", name: "Kopi Kaki Co.", members: 19 };
  // Spec section 55: the theme chosen here holds in the sample too, and one chosen there holds here.
  await page.locator("[data-theme-button]").evaluate((b) => { if (b.dataset.themeButton === "light") b.click(); });
  await page.locator('[data-theme-button="dark"]').click();
  await until(() => readJson("companies.json").theme === "dark", 4000);
  const darkNow = async () => (await barLook()).window === "rgb(20, 20, 23)" && (await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)) === "dark";
  const mainFile = fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8"), mainPlanner = fs.readFileSync(path.join(dataDir, "planner.json"), "utf8");
  check(await pick(other.name), `choosing ${other.name} opens it with nothing to confirm`);
  const entry = list().companies.find((c) => c.sample === other.id && c.id !== "main");
  const inside = (file) => JSON.parse(fs.readFileSync(path.join(dataDir, "companies", entry.id, file), "utf8"));
  check(!!entry && list().active === entry.id && (await until(() => inside("workforce.json").members.length === other.members && inside("runs.json").length > 0, 6000)) && inside("workforce.json").sample === other.id && inside("planner.json").items.length > 0
    && (await page.locator("[data-company-switch]").innerText()).trim() === other.name, `it has its ${other.members} members, its tasks and its finished work`);
  check(JSON.stringify(JSON.parse(fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8")).members) === JSON.stringify(JSON.parse(mainFile).members) && fs.readFileSync(path.join(dataDir, "planner.json"), "utf8") === mainPlanner, "and the own company is as it was");
  await page.locator("[data-company-switch]").click();
  await menu().waitFor();
  check((await menu().locator('[aria-checked="true"]').innerText()).trim() === other.name, "the tick is at the sample");
  await shot("42-sample-from-menu.png");
  await page.keyboard.press("Escape");
  check(await until(darkNow, 4000), "the sample opens in the theme of the app, not in one of its own");
  await page.locator('[data-theme-button="light"]').click();
  await until(() => list().theme === "light", 4000);
  check(await pick(companyName) && list().active === "main" && team().members.length === membersBefore, "the own company opens from the same menu");
  check(await until(async () => (await barLook()).window === "rgb(241, 241, 243)", 4000), "in the theme that was chosen while the sample was open");
  const count = list().companies.length;
  check(await pick(other.name) && list().companies.length === count && list().active === entry.id, "choosing the sample again opens the same one, not another copy");
  // Spec section 64: a company that was chosen starts on its profile, and New company and Remove company are there.
  check(await until(async () => (await page.locator("main header h1").innerText()) === "Company Profile" && (await page.locator(`[data-sample-card="${other.id}"]`).innerText().catch(() => "")).includes("Loaded here"), 6000), "the sample starts on its Company Profile, and its card says it is loaded here");
  await shot("50-sample-company.png");
  const pressed = async (button) => {
    const gone = new Promise((r) => app.process().once("exit", r));
    await button.click();
    const from = Date.now(), ok = await Promise.race([gone.then(() => true), sleep(60000).then(() => false)]);
    console.log(`      the app closed after ${((Date.now() - from) / 1000).toFixed(1)} s`);
    await app.close().catch(() => {});
    if (ok) ({ app, page } = await start());
    return ok;
  };
  await page.locator("[data-company-new]").click();
  await page.locator("[data-company-actions]").getByLabel("New company").fill("Third Co");
  check(await pressed(page.getByRole("button", { name: "Add company" })) && list().companies.find((c) => c.id === list().active)?.name === "Third Co", "New company on the profile adds the company and opens it");
  const third = list().active;
  await page.locator("[data-company-remove]").click();
  check(/Remove Third Co\?/.test(await page.locator("[data-company-removing]").innerText()), "Remove company asks first");
  await shot("64-remove-company.png");
  check(await pressed(page.locator("[data-company-remove-yes]")) && list().active === "main" && !list().companies.some((c) => c.id === third) && !fs.existsSync(path.join(dataDir, "companies", third))
    && fs.readdirSync(path.join(dataDir, "removed companies")).some((n) => n.startsWith(`${third}-`)), "it opens the first company and moves the removed one to “removed companies”");
  check(await pick(other.name) && list().active === entry.id, "the sample opens from the menu again");
  check(await pick(companyName), "and back");
}
const exited = new Promise((r) => app.process().once("exit", r));
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
const closing = Date.now(), closed = await Promise.race([exited.then(() => true), sleep(60000).then(() => false)]);
console.log(`      the app closed after ${((Date.now() - closing) / 1000).toFixed(1)} s`);
check(closed, "with “Keep running in the background” off, closing the window quits the app");
await app.close().catch(() => {});

check(problems.length === 0, `no errors in the window${problems.length ? `: ${problems.join(" | ")}` : ""}`);
stub.closeAllConnections();
stub.close();
void chats.close();
fs.rmSync(dataDir, { recursive: true, force: true });
console.log(failures ? `${failures} failed` : "all passed", "· screenshots in", shots);
process.exit(failures ? 1 : 0);
