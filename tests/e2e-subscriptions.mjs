// End-to-end run of the real app with agents on a Claude and an OpenAI subscription (spec sections 15 and 50). The two
// programs are stand-ins (tests/fakeCli.mjs) that never reach a model or the internet, and the app has its own
// data folder and a mock keychain. No API key is set anywhere in this run.
//   npm run e2e   (runs after tests/e2e.mjs; screenshots go to $LAHLAH_OPC_E2E_OUT or a temp folder)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { installFakeCli } from "./fakeCliSetup.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "lahlah-opc-e2e-sub-"));
const shots = process.env.LAHLAH_OPC_E2E_OUT || path.join(work, "shots");
const dataDir = path.join(work, "data");
fs.mkdirSync(shots, { recursive: true });
fs.mkdirSync(dataDir, { recursive: true });
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const fake = installFakeCli(work);
fake.script({ codex: { signedOut: true } });
// The owner agreed before: the consent question has its own test in e2e.mjs.
fs.writeFileSync(path.join(dataDir, "device.json"), JSON.stringify({ consent: true, consentAt: "2026-12-30T00:00:00Z" }));

const env = { ...process.env, LAHLAH_OPC_USER_DATA: dataDir, LAHLAH_OPC_NO_FIRST_DEFAULTS: "1", LAHLAH_OPC_SAMPLE_FOLDERS: path.join(work, "samples"), LAHLAH_OPC_CLI: JSON.stringify(fake.programs), ANTHROPIC_API_KEY: "sk-ant-made-up-must-not-reach-the-program" };
delete env.ELECTRON_RUN_AS_NODE;
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), "utf8"));
const team = () => readJson("workforce.json");
const member = (name) => team().members.find((m) => m.name === name);
const problems = [];

const app = await electron.launch({ args: [root, "--use-mock-keychain"], cwd: root, env });
const page = await app.firstWindow();
page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
page.on("pageerror", (e) => problems.push(String(e)));
page.setDefaultTimeout(20000);
await page.locator("nav").getByRole("button", { name: /^Tasks/ }).waitFor();
await app.evaluate(({ shell, Notification }) => {
  shell.openExternal = async () => {};
  Notification.prototype.show = () => {};
});
const nav = (name) => page.locator("nav button.nav:not(.nav-child)").filter({ hasText: new RegExp(`^\\s*${name}\\s*\\d*\\s*$`) }).first().click();
const dialog = page.locator("dialog[open]");
const shot = (name) => page.screenshot({ path: path.join(shots, name), scale: "css" });
const state = () => page.evaluate(() => window.workforce.state());
const runOf = async (id) => (await state()).runs.find((r) => r.id === id);
const finished = (id) => until(async () => {
  const run = await runOf(id);
  return run && run.status !== "running" && run;
}, 30000);
const thisComputer = process.platform === "darwin" ? "this Mac" : "this PC";

// 1. AI Providers: the subscription that is signed in is ready, with its models
/** AI Providers without a tab; else a tab of Company Setting (spec section 65). */
const settings = async (tab) => {
  if (!tab) return nav("AI Providers");
  await nav("Company Setting");
  await page.locator(".settings [role=tab]").filter({ hasText: new RegExp(`^${tab}`) }).click();
};
const ai = page.locator("[data-ai-models]");
const card = (id) => ai.locator(`[data-ai-option="${id}"]`);
const open = (id) => ai.locator(`[data-ai-open="${id}"]`);
await settings();
await card("claude-code").locator("[data-ai-state]", { hasText: "Signed in, Max plan" }).waitFor();
check((await card("codex").locator("[data-ai-state]").innerText()) === "Not signed in" && await open("claude-code").isVisible(), "the subscription that is signed in is ready and open by itself, and the other says Not signed in");
check((await open("claude-code").locator("[data-subscription-status]").innerText()).trim() === `Signed in, Max plan, through Claude Code on ${thisComputer}. No API key is needed.` && (await open("claude-code").locator("ol li").count()) === 0
  && (await open("claude-code").locator("[data-model]:not(:disabled)").count()) === 4 && (await ai.locator("[data-default-model]").getAttribute("data-works")) === "false" && /Claude subscription is ready on/.test(await ai.locator("[data-default-model]").innerText()),
  "it shows no steps, its models can be pressed, and the top says it is ready to be chosen");
const first = await state();
check(!/owner@example\.test|Made-up Org/.test(await page.content()) && !/owner@example\.test|Made-up Org|claude\.ai/.test(JSON.stringify(first.subscriptions)) && JSON.stringify(first.subscriptions) === '{"claude-code":{"state":"ready","plan":"Max"},"codex":{"state":"signedOut"}}',
  "the window is told only ready or not and the plan's name: nothing else of the sign-in");
const about = await open("claude-code").locator("[data-subscriptions-about]").innerText();
check(/never reads, stores or shows your sign-in/.test(about) && /counts towards the plan's usage limits/.test(about.replace("count towards", "counts towards")), "it says the app never reads the sign-in, and that the work counts towards the plan");
await shot("sub-1-settings.png");
await card("codex").click();
const codexSteps = (await open("codex").locator("ol li").allInnerTexts()).join(" | ");
check(/run codex login and sign in/.test(codexSteps) && /Press Check again/.test(codexSteps) && !/Install Codex/.test(codexSteps) && /(Terminal|PowerShell)/.test(codexSteps) && (await open("codex").locator("[data-model]:not(:disabled)").count()) === 0,
  `a program that is not signed in shows how to sign in, and its models wait: ${codexSteps}`);
// Signing in from the app (spec section 64): the code window, cancelled, then finished.
fake.script({ codex: { signedOut: true, signInWaits: true } });
await open("codex").getByRole("button", { name: "Sign in with ChatGPT" }).click();
await dialog.locator('[data-sign-in-code="X8OU-OVZAQ"]').waitFor();
check((await dialog.locator(".sign-in-code b").count()) === 9 && /Waiting for you to authorize/.test(await dialog.innerText()), "Sign in with ChatGPT shows the one-time code, a box for each character, and waits");
await shot("sub-signin-codex.png");
await dialog.getByRole("button", { name: "Cancel" }).click();
check((await dialog.count()) === 0 && (await card("codex").locator("[data-ai-state]").innerText()) === "Not signed in", "Cancel closes it and nothing is signed in");
fake.script({ codex: { signedOut: true } });
await open("codex").getByRole("button", { name: "Sign in with ChatGPT" }).click();
check(await until(async () => (await dialog.count()) === 0 && /^(Signed in with ChatGPT|In use)$/.test(await card("codex").locator("[data-ai-state]").innerText()), 15000), "when the sign-in finishes the window closes and Codex is signed in");
fake.script({});
await open("codex").getByRole("button", { name: "Check again" }).click();
check(await until(async () => /^Checked at /.test(await open("codex").locator("[data-subscriptions-note]").innerText()), 8000) && (await open("codex").getByRole("button", { name: "Sign in again" }).count()) === 1, "Check again still works, and a signed-in subscription offers Sign in again");
check(await until(() => readJson("device.json").defaultRunner === "codex" && readJson("device.json").defaultModel?.model === "gpt-6.2-sol", 4000) && (await ai.locator('[data-model][aria-checked="true"]').getAttribute("data-model")) === "gpt-6.2-sol",
  "nothing worked before, so new agents now run on the one that was just connected, on its first model");
await card("claude-code").click();
await open("claude-code").locator('[data-model="claude-haiku-5-5"]').click();
check(await until(() => readJson("device.json").defaultRunner === "claude-code", 4000) && await until(async () => (await ai.locator("[data-default-note]").innerText()) === "Claude subscription · Claude Haiku 5.5", 4000) && (await card("claude-code").locator("[data-ai-state]").innerText()) === "In use",
  "pressing a model of the Claude subscription puts it in use for new agents, kept on this computer");
await shot("sub-2-default.png");

// 2. A new team starts on the subscription; cards say so
await page.locator("nav").getByRole("button", { name: /^Tasks/ }).click();
await page.getByRole("button", { name: "Start with people and AI agents" }).click();
await page.getByRole("button", { name: "Start with people and AI agents" }).waitFor({ state: "detached" });
check(team().members.filter((m) => m.kind === "agent").every((m) => m.runner === "claude-code") && team().members.filter((m) => m.kind === "human").every((m) => m.runner === "api")
  && !fs.readFileSync(path.join(dataDir, "workforce.json"), "utf8").includes("defaultRunner"), "the starter team's agents run on the Claude subscription, and the device's choice is not in the team file");
await nav("Org Chart");
await page.locator("[data-expand-all]").click();
await page.locator('[data-node="Echo"]').waitFor();
check((await page.locator('[data-node="Atlas"] .node-kind').innerText()).startsWith("Claude subscription · Claude Haiku 5.5"), "the org chart says what an agent really runs on");

// 3. The agent editor: Powered by
await nav("Agent");
check((await page.locator('[data-member="Nova"] .clip').first().innerText()) === "Claude subscription · Claude Haiku 5.5", "and so does the list of agents");
await page.locator('[data-member="Nova"] .body').click();
await dialog.waitFor();
await dialog.getByRole("tab", { name: "AI Model", exact: true }).click();
const pick = dialog.getByLabel("Powered by");
check((await pick.inputValue()) === "claude-code" && (await pick.locator("option").allInnerTexts()).join("|") === "API key|Claude subscription|OpenAI subscription|Outside agent (A2A)"
  && (await dialog.getByRole("button", { name: "Load models" }).count()) === 0 && /works through Claude Code on this (Mac|PC), on your claude subscription: no API key is needed/.test(await dialog.locator("[data-runs-on-note]").innerText()),
  "the editor has Powered by, with its choices, and says no API key is needed");
await pick.selectOption("codex");
check((await dialog.locator('[aria-label="Model choices"] button[aria-pressed="true"]').innerText()) === "GPT-6.2 Sol" && /works through Codex/.test(await dialog.locator("[data-runs-on-note]").innerText()), "choosing the OpenAI subscription offers its own models");
await shot("sub-3-editor.png");
await dialog.getByRole("button", { name: "Save", exact: true }).click();
await dialog.waitFor({ state: "detached" });
check(member("Nova").runner === "codex" && member("Nova").model.provider === "openai" && (await page.locator('[data-member="Nova"] .clip').first().innerText()) === "OpenAI subscription · GPT-6.2 Sol", "Nova now runs on the OpenAI subscription");

// 4. A task: Atlas (Claude Code) hands a part to Nova (Codex); no API key exists
fake.script({ claude: { calls: [{ name: "delegate_task", input: { to: "Nova", task: "Find three facts about kites." } }, { name: "board_add", input: { title: "Order kite string" } }], answer: "Atlas: {results}" }, codex: { answer: "Nova on Codex read “{task}”." } });
const given = await page.evaluate(() => window.workforce.giveTask({ text: "Tell me about kites.\nKeep it short." }));
const run = given.ok && await finished(given.value);
check(run && run.status === "succeeded" && run.output.startsWith("Atlas: Nova on Codex read “Find three facts about kites.”. | ") && run.memberId === member("Atlas").id, `the task ran through the two programs: ${run && (run.output || run.error)}`);
const after = await state();
const child = after.runs.find((r) => r.parentRunId === run.id);
check(child && child.memberId === member("Nova").id && child.status === "succeeded" && run.steps.some((s) => s.kind === "handoff" && /Nova/.test(s.title)) && run.steps.filter((s) => s.kind !== "handoff").length >= 1
  && team().cards.some((c) => c.title === "Order kite string"), "the hand-off and the tool call are steps of the run, as on an API key, and the card is on the board");
check(after.secrets.filter((s) => s.startsWith("provider:")).length === 0, "no API key was set for any of it");
const seen = fake.seen();
const atlas = seen.find((s) => s.kind === "claude"), nova = seen.find((s) => s.kind === "codex");
check(atlas && nova && atlas.system.startsWith("You are Atlas,") && atlas.stdin === "Tell me about kites.\nKeep it short." && nova.system.startsWith("You are Nova,") && nova.task === "Find three facts about kites."
  && atlas.tools.includes("delegate_task") && atlas.tools.includes("planner_list") && atlas.tools.includes("remember"), "each program got the agent's own system prompt, its task and the team's tools");
check([atlas, nova].every((s) => s.hasToken && !s.tokenInArgs && s.cwdEmpty && !s.apiKeyInEnv && !/You are (Atlas|Nova)|kites/.test(s.args.join(" "))) && /^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(atlas.url) && atlas.url !== nova.url,
  "the prompt, the task and the token were not on a command line, each run had its own address on 127.0.0.1, an empty folder, and no API key from the environment");
const gone = await Promise.all([atlas.url, nova.url].map((url) => fetch(url, { method: "POST" }).then(() => false, () => true)));
check(gone.every(Boolean), "both addresses are closed once the runs have ended");
const kept = ["workforce.json", "device.json", "runs.json"].filter((f) => fs.existsSync(path.join(dataDir, f))).map((f) => fs.readFileSync(path.join(dataDir, f), "utf8")).join("\n");
check(!/Bearer |[0-9a-f]{64}|owner@example\.test|sk-ant-made-up/.test(kept), "no token and nothing of the sign-in is in the team file, the device settings or the run history");
await page.locator("nav").getByRole("button", { name: /^Tasks/ }).click();
await page.getByRole("radiogroup", { name: "View" }).getByRole("radio", { name: "Execution" }).click();
await sleep(400);
await shot("sub-4-execution.png");

// 4b. Each agent uses the connectors of its own AI account (spec section 52)
fake.script({
  claude: { mcpList: "claude.ai Gmail: https://gmail.example.test/mcp - ✔ Connected\nclaude.ai HubSpot: https://hubspot.example.test/mcp - ✔ Connected\nclaude.ai Slack: https://slack.example.test/mcp - ! Needs authentication\nplugin:notes:notes: npx notes - ✔ Connected\n" },
  codex: { apps: [{ id: "connector_gmail1", name: "Gmail", isAccessible: true, isEnabled: true }, { id: "connector_openai_pages", name: "ChatGPT Space", isAccessible: true, isEnabled: true }] },
});
await nav("Connectors");
await page.locator("[data-accounts]").getByRole("button", { name: /Check again/ }).click();
const gmailCard = page.locator('[data-gallery="Gmail"]');
check(await until(async () => (await gmailCard.locator("[data-gallery-account] .tag").innerText().catch(() => "")) === "In your Claude and ChatGPT accounts", 15000), "the Gmail card says both AI accounts have it, with no sign-in here");
check((await page.locator('[data-gallery-extra="HubSpot"] p').innerText()).startsWith("From your Claude account.") && (await page.locator('[data-gallery-extra]').count()) === 1
  && (await page.locator('[data-gallery="Google Calendar"]').getByRole("button", { name: "Connect Google Calendar" }).count()) === 1, "a connector only the Claude account has is a card of its own; one no account has still offers Connect; ChatGPT's own and a server that needs a sign-in are not listed");
await shot("sub-4b-connectors.png");
await gmailCard.getByRole("button", { name: "Add Gmail" }).click();
await page.locator('[data-gallery-extra="HubSpot"]').getByRole("button", { name: "Add HubSpot" }).click();
check(await until(() => team().connectors.length === 2, 4000) && team().connectors.some((c) => c.url === "account:HubSpot")
  && (await page.locator('[data-connector="Gmail"] [data-through-account]').innerText()) === "Through your Claude and ChatGPT accounts" && (await gmailCard.locator("[data-gallery-account] .tag").innerText()) === "Through your Claude and ChatGPT accounts"
  && (await gmailCard.getByRole("button", { name: "Use another account for Gmail" }).count()) === 1 && (await page.locator('[data-connector="Gmail"]').getByRole("button", { name: "Test" }).count()) === 1
  && (await page.locator('[data-connector="HubSpot"]').getByRole("button", { name: "Test" }).count()) === 0, "Add puts both in the company without a sign-in, and the Gmail card still offers another account");
await gmailCard.getByRole("button", { name: "Use another account for Gmail" }).click();
check(/already reach Gmail through your Claude and ChatGPT accounts/.test(await dialog.locator("[data-account-hint]").innerText()) && (await dialog.getByRole("button", { name: "Sign in" }).count()) === 1, "Use another account opens the app's own sign-in, and says what it replaces");
await dialog.getByRole("button", { name: "Cancel" }).click();
await shot("sub-4b-added.png");
const ids = team().connectors.map((c) => c.id), gmailId = team().connectors.find((c) => c.name === "Gmail").id;
await page.evaluate(async ({ names, ids }) => {
  const { team } = await window.workforce.state();
  for (const m of team.members.filter((x) => names.includes(x.name))) await window.workforce.edit({ type: "member.save", member: { ...m, connectorIds: ids } });
}, { names: ["Atlas", "Nova", "Echo"], ids });
await until(() => member("Nova").connectorIds.length === 2, 4000);
fake.script({
  claude: { mcpList: "", accountCalls: [{ name: "mcp__claude_ai_Gmail__list_labels" }, { name: "mcp__claude_ai_Slack__post_message" }, { name: "Read", input: { file_path: "/etc/passwd" } }, { name: "mcp__claude_ai_Gmail__create_draft", input: { to: "someone@example.test" } }], answer: "{results}" },
});
const mail = await page.evaluate((id) => window.workforce.giveTask({ text: "Check my mail.", to: id }), member("Atlas").id);
const ask = page.locator('[data-ask="create_draft"]');
await ask.waitFor();
check((await ask.innerText()).includes("Gmail") && (await ask.innerText()).includes("someone@example.test"), "a change through the Claude account waits for the owner's yes, with what it would send");
await ask.getByRole("button", { name: /^No/ }).click();
const mailRun = mail.ok && await finished(mail.value);
check(mailRun && mailRun.status === "succeeded" && /list_labels: allow/.test(mailRun.output) && /Slack__post_message: deny \(Atlas was not given/.test(mailRun.output) && /Read: deny/.test(mailRun.output) && /create_draft: deny \(The person said no/.test(mailRun.output),
  `reading ran, a server Atlas was not given and a file were refused, and the owner's no was passed on: ${mailRun && (mailRun.output || mailRun.error)}`);
check(mailRun.steps.some((s) => s.title === "Gmail: list_labels") && mailRun.steps.some((s) => s.title === "Waits for your yes: Gmail, create_draft") && !mailRun.steps.some((s) => /create_draft$/.test(s.title) && s.kind === "tool"), "the call through the account is a step of the run, and the refused one is not");
const atlasMail = fake.seen().filter((s) => s.kind === "claude").pop();
const flag = (a, name) => a.args.slice(a.args.indexOf(name) + 1, a.args.indexOf(name) + 3);
check(!atlasMail.args.includes("--strict-mcp-config") && flag(atlasMail, "--setting-sources")[0] === "user" && atlasMail.args.includes("--permission-prompt-tool")
  && flag(atlasMail, "--disallowedTools").join("|") === "mcp__claude_ai_Slack|mcp__plugin_notes_notes" && /Connectors of the owner's Claude account[\s\S]*Gmail, HubSpot/.test(atlasMail.system) && atlasMail.tools.includes("approve"),
  "Claude Code was started with the account's connectors of this agent only: the others are left out, and it asks the app before a tool runs");
fake.script({ claude: { mcpList: "" }, codex: { appCalls: [{ tool: "gmail.list_labels" }, { tool: "gmail.create_draft", refused: true }], answer: "Nova read the mail." } });
const novaMail = await page.evaluate((id) => window.workforce.giveTask({ text: "Check my mail.", to: id }), member("Nova").id);
const novaRun = novaMail.ok && await finished(novaMail.value);
const novaSeen = fake.seen().filter((s) => s.kind === "codex").pop();
check(novaRun && novaRun.status === "succeeded" && novaRun.steps.some((s) => s.title === "Gmail: gmail.list_labels") && novaRun.steps.some((s) => s.title === "Not done: Gmail, gmail.create_draft" && /can only read from Gmail/.test(s.detail))
  && novaRun.steps.some((s) => s.title === 'Connector "HubSpot" is not available' && /Your ChatGPT account has no connector called HubSpot/.test(s.detail)),
  `the agent on the OpenAI subscription read through the ChatGPT account, a change was not done and says why, and a Claude-only connector says it is not available`);
check(novaSeen.args.filter((a) => a.startsWith("apps.")).join("|") === "apps._default.enabled=false|apps.connector_gmail1.enabled=true|apps.connector_gmail1.default_tools_approval_mode=writes" && !novaSeen.args.join(" ").includes("--disable apps"),
  "Codex was started with this agent's app only, reading only");
// The owner's own key takes the account's place: the agent then goes the app's way.
await page.evaluate((id) => window.workforce.setSecret(`connector:${id}`, "made-up-token"), gmailId);
check(await until(async () => (await page.evaluate(() => window.workforce.state())).secrets.includes(`connector:${gmailId}`), 4000), "a key of the owner's own is kept for Gmail");
await nav("Connectors");
check((await page.locator('[data-connector="Gmail"] [data-through-account]').count()) === 0 && (await gmailCard.locator(".gallery-connected .tag").innerText()) === "Connected", "with a key of its own, Gmail is the app's own connection again, for every agent");
await page.evaluate(async (ids) => {
  const { team } = await window.workforce.state();
  for (const m of team.members.filter((x) => x.connectorIds.length)) await window.workforce.edit({ type: "member.save", member: { ...m, connectorIds: [] } });
  for (const id of ids) await window.workforce.edit({ type: "connector.delete", id });
}, ids);
await until(() => team().connectors.length === 0, 4000);
fake.script({});

// 5. Stop ends the program and what it started
fake.script({ claude: { hang: true } });
const chat = await page.evaluate((id) => window.workforce.chat(id, "Wait for me."), member("Atlas").id);
const pids = await until(() => fake.pids(), 15000);
check(chat.ok && pids && pids.length === 2 && pids.every(alive), "a run that is going has its program and that program's own child");
await page.evaluate((id) => window.workforce.stopRun(id), chat.value);
const stopped = await finished(chat.value);
check(stopped && stopped.status === "failed" && stopped.error === "You stopped this task." && await until(() => !pids.some(alive), 8000), "Stop ends the run, the program and its child");

// 6. A program that is signed out fails the run with one sentence
fake.script({ codex: { signedOut: true } });
await settings();
await card("codex").click();
await open("codex").getByRole("button", { name: "Check again" }).click();
await card("codex").locator("[data-ai-state]", { hasText: "Not signed in" }).waitFor();
const direct = await page.evaluate((id) => window.workforce.run(id, "Are you there?"), member("Nova").id);
const failed = direct.ok && await finished(direct.value);
check(failed && failed.status === "failed" && failed.error === "Codex is not signed in. In a terminal, run: codex login", `a signed-out program fails the run with what to do: ${failed && failed.error}`);
await nav("Agent");
await page.locator('[data-member="Nova"] .body').click();
await dialog.waitFor();
await dialog.getByRole("tab", { name: "AI Model", exact: true }).click();
check((await dialog.locator("[data-runs-on-note]").innerText()).startsWith("Codex is not signed in. In a terminal, run: codex login") && (await dialog.getByLabel("Powered by").inputValue()) === "codex", "and the editor says why for an agent that is on it");
await dialog.getByRole("button", { name: "Cancel" }).click();

// 6b. The switch that lets a subscription's program use the shell, off unless switched on
const shell = page.getByRole("switch", { name: "Agents on a subscription may use the shell and edit files" });
await settings("Agents");
check((await shell.getAttribute("aria-checked")) === "false" && readJson("device.json").subscriptionFullAccess !== true, "agents on a subscription may not use the shell or change files unless the owner switches it on");
await shell.click();
check(await until(() => readJson("device.json").subscriptionFullAccess === true, 4000), "the switch is kept on this computer");
await shell.click();
await until(() => readJson("device.json").subscriptionFullAccess === false, 4000);
check((await page.getByLabel("Coordinator").locator("option").count()) === 5 && (await page.locator("[data-coordinator]").getAttribute("data-coordinator")) === member("Atlas").id, "Settings names the coordinator and offers the active agents");

// 7. "Use for all AI agents…" can put everyone back on an API key
await settings();
// The address is a closed port of this computer, so the made-up key never leaves it.
await page.evaluate(async () => { await window.workforce.setDevice({ baseUrls: { anthropic: "http://127.0.0.1:9" } }); await window.workforce.setSecret("provider:anthropic", "made-up-key"); });
await card("anthropic").click();
await open("anthropic").locator('[data-model="claude-haiku-5-5"]:not(:disabled)').click();
await until(() => readJson("device.json").defaultRunner === "api", 4000);
await ai.locator("[data-use-for-all]").click();
check(/This changes 5 AI agents to Claude · /.test(await dialog.locator("[data-apply-all-preview]").innerText()) && /on Claude subscription · /.test(await dialog.locator("[data-apply-all-preview]").innerText()), "“use for all AI agents” also changes what they run on, and says from what");
await dialog.getByRole("button", { name: /^Change 5 agents/ }).click();
await dialog.waitFor({ state: "detached" });
check(await until(() => team().members.every((m) => m.runner === "api"), 4000), "every agent is back on an API key");

check(problems.length === 0, `no errors in the window${problems.length ? `: ${problems.join(" | ")}` : ""}`);
await app.close().catch(() => {});
fs.rmSync(dataDir, { recursive: true, force: true });
console.log(failures ? `${failures} failed` : "all passed", "· screenshots in", shots);
process.exit(failures ? 1 : 0);
