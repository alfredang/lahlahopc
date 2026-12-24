# LahLah OPC: shared spec (v1)

OPC = One Person Company: one owner running a company with a team of AI agents.

One app on four platforms (iPhone/iPad + Mac in Swift, Android in Kotlin, Windows in Electron/TypeScript).
It is a planner (to-dos, appointments, calendar) plus a **workforce**: an admin defines a team of AI
agents and humans, an org chart, and how the agents collaborate, and then gives them work.

Every platform implements this spec so a team file exported on one imports on any other.
Where this spec and a platform's convenience disagree, the spec wins. If something here turns out to be
wrong or impossible on your platform, say so in your report instead of quietly doing something else.

## 1. Team file

File name `workforce.json`. UTF-8 JSON. Unknown fields must be kept on import and written back on export
(read into a generic map, or keep an `extra` bag), so a newer app's file survives an older app.

```jsonc
{
  "schema": "lahlah.workforce/1",
  "company": { "name": "", "mission": "" },
  "mode": "hub",              // "hub" | "kanban" | "a2a"
  "coordinatorId": null,      // member id; null = see "Coordinator" below
  "reviewBeforeDone": true,   // kanban: finished cards stop in "review" for a human
  "members":    [ Member ],
  "connectors": [ Connector ],
  "skills":     [ Skill ],
  "cards":      [ Card ]
}
```

All ids are lowercase UUID strings. All times are ISO-8601 UTC with seconds (`2026-12-24T09:30:00Z`).

**Coordinator.** The member that gets new work in Hub & Spoke and sorts new cards in Kanban is
`coordinatorId` when that member is an enabled agent. Otherwise, in member order: the first enabled
agent with no manager; else the first enabled agent whose manager is not an agent (a team led by a
person, like the starter team); else the first enabled agent; else none.

### Member
```jsonc
{
  "id": "…", "kind": "agent",        // "agent" | "human"
  "name": "Atlas", "role": "Chief of Staff",
  "managerId": null,                 // another member's id, or null for the top of the chart
  "enabled": true,
  "systemPrompt": "",                // the agent's instructions (agents only)
  "model": { "provider": "anthropic", "model": "claude-opus-5-6", "effort": "" },
  "runner": "api",                   // "api" everywhere; the Mac also offers "claude-code"
  "connectorIds": [],                // MCP connectors this agent may use
  "builtinTools": ["planner", "board"],   // subset of: "planner", "board"
  "skillIds": [],
  "schedules": [ Schedule ],
  "webhooks":  [ Webhook ],
  "contact": "",                     // humans: email or phone, free text
  "updatedAt": "…"
}
```
A member cannot be its own manager, directly or through a chain. Reject the edit and say why.
Deleting a member moves its direct reports to its manager and clears it from cards (`assigneeId: null`).

### Schedule
```jsonc
{ "id": "…", "name": "Morning brief", "prompt": "…", "enabled": true,
  "kind": "daily",            // "interval" | "daily" | "weekly" | "cron"
  "everyMinutes": 60,         // interval: 5…10080
  "time": "07:00",            // daily / weekly, local time, 24 h
  "weekdays": [1,2,3,4,5],    // weekly: ISO weekday numbers, Monday = 1 … Sunday = 7
  "cron": "",                 // cron: five fields "m h dom mon dow" (dow 0 or 7 = Sunday)
  "lastRunAt": null }
```
Cron supports `*`, numbers, lists `a,b`, ranges `a-b`, steps `*/n` and `a-b/n`. No names, no `?`/`L`/`#`.
When both day-of-month and day-of-week are restricted (neither is `*`), a time matches if either does.

`nextRun(schedule, after)` → the first time strictly after `after`:
- interval: `(lastRunAt ?? after) + everyMinutes`, but never earlier than `after`.
- daily: next local `time`. weekly: next local `time` on a listed weekday. cron: next matching minute.
A schedule is **due** when it is enabled, its member is an enabled agent, and
`nextRun(schedule, lastRunAt ?? appFirstSeenIt) <= now`. On firing set `lastRunAt = now` **before** the
run starts. A schedule that was due while the app was closed fires once on next launch, not once per miss.

### Webhook
```jsonc
{ "id": "…", "name": "Tell Slack", "enabled": true,
  "direction": "out",                       // "out" | "in"
  "url": "https://…",                       // out only
  "events": ["run.succeeded","run.failed"], // out only
  "prompt": "" }                            // in only: instructions put before the incoming body
```
The secret for a webhook is device-local (section 6), never in the team file.

**Outgoing:** when a top-level run of that member ends, POST
`{"event","at","agent":{"id","name"},"runId","origin","input","output"}` as JSON (output cut to 20 000
characters). If the webhook has a secret add `X-LahLah-Signature: sha256=<hex HMAC-SHA256 of the exact
body bytes, keyed with the secret>`. 15 s timeout, no retries, failure is logged on the run and never
fails the run. Only `https://` URLs, plus `http://localhost` / `http://127.0.0.1` for testing.

**Incoming:** desktop only (Mac, Windows). The app listens on `127.0.0.1` only, port from settings
(default 8765, off until the admin turns it on). `POST /hooks/<webhookId>` with
`Authorization: Bearer <secret>` (a webhook with no secret is refused) → start a run of the member with
input `<prompt>\n\n<request body as text, cut to 20 000 characters>` → answer `202 {"runId":"…"}`.
Wrong id or secret → 404 with no detail. Phones show the webhook and say it runs on the desktop apps.

### Connector (MCP server the agents can use as tools)
```jsonc
{ "id": "…", "name": "DeepWiki", "url": "https://mcp.deepwiki.com/mcp", "enabled": true, "updatedAt": "…" }
```
Remote MCP over **Streamable HTTP** only. An optional bearer token is device-local (section 6) and is
sent as `Authorization: Bearer <token>`. Section 4 has the protocol.

### Skill
```jsonc
{ "id": "…", "name": "House style", "description": "one line", "instructions": "markdown", "updatedAt": "…" }
```
A skill is reusable instructions. An agent's skills are added to its system prompt.

### Card (the Kanban board)
```jsonc
{ "id": "…", "title": "", "detail": "",
  "status": "todo",          // "triage" | "todo" | "running" | "blocked" | "review" | "done"
  "assigneeId": null, "createdBy": "admin",   // "admin" or a member id
  "parentId": null,
  "comments": [ { "by": "admin", "at": "…", "text": "" } ],
  "result": "",              // the agent's final answer, cut to 8 000 characters
  "runningOn": "",           // device name while status is "running"
  "createdAt": "…", "updatedAt": "…" }
```
Keep at most 300 cards: when over, drop the oldest `done` cards first.

## 2. Model providers

| id | Shown as | Wire format | Default base URL |
|---|---|---|---|
| `anthropic` | Claude | Anthropic Messages | `https://api.anthropic.com` |
| `openai` | OpenAI | OpenAI chat completions | `https://api.openai.com/v1` |
| `deepseek` | DeepSeek | OpenAI chat completions | `https://api.deepseek.com/v1` |
| `glm` | GLM | OpenAI chat completions | `https://api.z.ai/api/paas/v4` |
| `kimi` | Kimi | OpenAI chat completions | `https://api.moonshot.ai/v1` |
| `openrouter` | OpenRouter | OpenAI chat completions | `https://openrouter.ai/api/v1` |

Per provider, per device: an API key (secure storage) and a base URL override (plain setting; GLM and Kimi
also have China endpoints `https://open.bigmodel.cn/api/paas/v4` and `https://api.moonshot.cn/v1`, offer
them as a one-tap choice). Never log a key, never put one in the team file or an export.

**Model ids.** Claude's built-in choices are exactly `claude-opus-5-6` (default), `claude-sonnet-5-6`,
`claude-haiku-5-5`, `claude-fable-5-2`. Do not append date suffixes and do not invent other ids. For
every other provider ship **no** hard-coded model list: a "Load models" button calls `GET <base>/models`
with the key and lists `data[].id` sorted, and a text field always accepts a typed id. (Model ids change
faster than app releases.) Claude also has "Load models" (`GET /v1/models`, same headers as below).

`effort` is optional and applies to Claude only: `""` (do not send), `low`, `medium`, `high`, `xhigh`, `max`.

### OpenAI-compatible wire format
`POST <base>/chat/completions`, `Authorization: Bearer <key>`, JSON body
`{"model", "messages", "tools"?}` where tools are
`{"type":"function","function":{"name","description","parameters":<JSON Schema>}}`.
Do not send `temperature`, `max_tokens` or `tool_choice`. Messages: `{"role":"system","content"}` first,
then `user` / `assistant` / `tool` (`{"role":"tool","tool_call_id","content"}`).
Read `choices[0].message`. If it has `tool_calls`, run each (`function.arguments` is a JSON **string**:
parse it; on a parse error return the error text as that tool's result), append the assistant message
**exactly as received** (keep unknown fields such as `reasoning_content`), append one `tool` message per
call, and call again. Otherwise `content` is the answer. If a call returns HTTP 400 and its body mentions
`reasoning_content`, retry once with that field removed from earlier assistant messages.

### Anthropic wire format
`POST https://api.anthropic.com/v1/messages` with headers `x-api-key: <key>`,
`anthropic-version: 2026-10-21`, `content-type: application/json`. Body:
`{"model","max_tokens":16000,"system":"…","messages":[…],"tools":[{"name","description","input_schema"}]}`
plus `"output_config":{"effort":…}` only when the member's effort is set. Never send `temperature`,
`top_p`, `top_k`, `thinking` or `tool_choice`.
For the models `claude-fable-5-2`, `claude-fable-5-1`, `claude-opus-5-6`, `claude-opus-5-5`,
`claude-opus-5`, `claude-sonnet-5-6`, `claude-sonnet-5-5` also send header
`anthropic-beta: server-side-fallback-2026-07-01` and body field `"fallbacks":"default"`.
Read `stop_reason`:
- `tool_use`: append `{"role":"assistant","content":<the response's content array, unchanged>}`
  (thinking blocks included), run every `tool_use` block, then append ONE user message whose content is
  one `{"type":"tool_result","tool_use_id","content":"…","is_error":true|false}` per call. Call again.
- `end_turn` / `stop_sequence`: the answer is the `text` blocks joined with blank lines.
- `refusal`: stop. The run fails with "The model declined this request."
- `max_tokens`: the answer so far, plus the note "(cut off at the length limit)".
- anything else: treat like `end_turn`.
Android: use the official Anthropic Java SDK if it works on Android with R8; Windows: use
`@anthropic-ai/sdk`. Load the `claude-api` skill first and follow it for exact SDK calls. If the SDK
cannot be made to work on the platform, fall back to raw HTTP as above and say so in your report.

### Errors
A non-2xx answer fails the run with `"<Provider> <status>: <the API's error message>"` (never the key).
401/403 adds "Check the API key in Settings ▸ Model providers." No key at all fails before any request
with "Add a <Provider> API key in Settings ▸ Model providers."

## 3. Running an agent

`run(member, input, origin, depth)` where origin is `chat`, `task`, `schedule`, `webhook`, `card`,
`delegate` or `message`.

**System prompt**, in this order, blank line between parts, empty parts left out:
1. `You are <name>, <role> at <company.name>.` (drop the `at …` when the company name is empty; drop
   `, <role>` when the role is empty)
2. `Company mission: <mission>`
3. the member's `systemPrompt`
4. for each skill of the member: `## Skill: <name>\n<instructions>`
5. `## Your team` then one line each: `You report to <name> (<role>).` or `You are at the top of the org chart.`;
   `Your direct reports: <name> (<role>), …` when there are any (list humans with ` [human]` after the name).
6. the collaboration text for the current mode (below).
7. `Today is <local date, e.g. Thursday 24 December 2026>.`

**Tools offered** (names and JSON Schemas are fixed):

| Tool | When | Input | What it does |
|---|---|---|---|
| `delegate_task` | mode `hub`, member has ≥1 enabled direct report | `{"to": string, "task": string}` | `to` is a direct report's name (case-insensitive) or id. Agent → runs it (`origin: delegate`, depth+1) and returns its answer. Human → adds a `todo` card assigned to them, returns `Asked <name>. They will answer on the board (card <id8>).` |
| `send_message` | mode `a2a` | `{"to": string, "message": string}` | Same as above but `to` may be **any** other enabled member (`origin: message`). |
| `board_list` | mode `kanban`, or member has builtin `board` | `{"status"?: string}` | Returns the cards as compact JSON: id8 (first 8 chars of id), title, status, assignee name, last comment. |
| `board_add` | same | `{"title": string, "detail"?: string, "assignee"?: string}` | New card, status `todo` when it has an assignee, else `triage`. Returns its id8. |
| `board_update` | same | `{"card": string, "status"?: string, "assignee"?: string, "comment"?: string}` | `card` is an id or id8. Agents may set `todo`, `blocked`, `review`; they may **not** set `done` when `reviewBeforeDone` is true (return an error string saying a human approves). |
| `planner_list` | member has builtin `planner` | `{"days"?: integer}` | Open to-dos and the next `days` (default 7, max 60) of appointments from the planner, as compact JSON. |
| `planner_add` | same | `{"title": string, "kind": "task"\|"appointment", "date"?: string}` | Adds a to-do or appointment. `date` is `yyyy-MM-dd` or `yyyy-MM-dd HH:mm` local; an appointment needs one. Returns a confirmation line. |
| MCP tools | each enabled connector in `connectorIds` | the server's schema | Named `<slug>__<tool>`: slug = connector name lowercased, runs of non `[a-z0-9]` → `_`, trimmed; whole name cut to 64 characters. |

A tool that fails returns its error as the result text (Claude: `is_error: true`). It never fails the run.
An unknown `to` returns `No member called "<x>". You can reach: <names>.`

**Collaboration text**
- hub, with direct reports: `Work as the hub. Split the work, hand each part to the right direct report with delegate_task, then combine their answers into one result. Do small things yourself.`
- hub, without: `Do the task you are given and reply with the result. You cannot contact other team members.`
- kanban: `Work happens on the team board. Use board_list to see it. Add cards for follow-up work with board_add, and report progress with board_update (comment, or status blocked/review). Reply with the result of your own card.`
- a2a: `You can talk to any team member directly with send_message. Ask the member best placed to help, and answer messages you receive. Reply with the final result.`

**Limits**: at most 12 model calls per run; depth at most 3 (a `delegate_task`/`send_message` at depth 3
returns `Too many hand-offs in a row. Answer with what you have.`); at most 20 runs under one top-level
run; a member never calls itself. Hitting the 12-call limit ends the run with the last text plus
`(stopped after 12 steps)`.

**Consent.** Before the first model call on a device, show once: "Agents send the task, their
instructions and tool results to the model provider you choose (Claude, OpenAI, DeepSeek, GLM, Kimi or
OpenRouter) using your own API key. Nothing is sent to Tertiary Infotech." with **Agree** / **Not now**.
No calls until agreed. Settings shows the state and lets the admin withdraw it.

**Run record** (device-local history, newest first, keep 200):
`{id, parentRunId, memberId, origin, input, output, status: "running"|"succeeded"|"failed", error,
steps: [{at, kind: "tool"|"handoff"|"note", title, detail}], startedAt, endedAt}`. Detail text cut to 4 000
characters. The UI shows a run with its steps and its child runs nested.

## 4. MCP client (Streamable HTTP)

JSON-RPC 2.0 over `POST <connector url>`. Headers on every request: `Content-Type: application/json`,
`Accept: application/json, text/event-stream`, the bearer token if set, and after initialize
`Mcp-Session-Id: <value from the initialize response header>` (if the server sent one) and
`MCP-Protocol-Version: <negotiated version>`.

1. `initialize` with `{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"LahLah OPC","version":"<app version>"}}`.
   Use the `protocolVersion` the server answers with.
2. notification `notifications/initialized` (no `id`; expect 202 or 200, ignore the body).
3. `tools/list` (follow `nextCursor` until absent, cap at 200 tools) → `name`, `description`, `inputSchema`.
4. `tools/call` with `{"name","arguments"}` → join the `text` items of `result.content` with newlines;
   non-text items become `[<type> content]`; `isError: true` → return as an error result.

A response is either `application/json` (one JSON-RPC object) or `text/event-stream`: read events, each
`data:` payload (multi-line data joined with `\n`) is a JSON-RPC message; take the one whose `id` matches
and ignore the rest. Timeouts: 20 s to connect, 120 s per call. A 404 on a request that carried a session
id means the session ended: initialize again once and retry. Cache the tool list per connector for the
length of one top-level run. "Test" in the connector editor runs steps 1–3 and shows the tool names.

## 5. Collaboration modes: giving the team work

The Work screen has the mode switch (Hub & Spoke | Kanban | A2A) and a composer ("What should the team do?").

- **Hub & Spoke**: the task runs on the coordinator (`origin: task`). Its reports are reachable only
  through it. The result shows as a run with the hand-offs nested.
- **A2A**: the admin picks which agent gets the task (default the coordinator); every agent can message
  any other.
- **Kanban**: the task becomes a card (`triage`, no assignee, or `todo` if the admin picked one).
  The **dispatcher** runs every 15 s on devices with "Run agents on this device" on:
  1. A `running` card whose `updatedAt` is over 30 minutes old goes back to `todo` with the comment
     `Run timed out; queued again.`
  2. One `triage` card at a time: run the coordinator (`origin: card`) with
     `Triage this card. Either assign it to the right team member with board_update, or split it into smaller cards with board_add and say so in a comment.\n\n<card as text>`.
     Afterwards, if the card is still `triage`: with an assignee → `todo`; without → `blocked` plus the
     comment `Needs a human: no one was assigned.`
  3. `todo` cards whose assignee is an enabled agent, oldest first, at most 2 running at once per device:
     set `running` + `runningOn`, run the assignee (`origin: card`) with the card as text (title, detail,
     comments). When the run ends, if the status is still `running`: success → `review` (or `done` when
     `reviewBeforeDone` is false) with `result` set; failure → `blocked` with the error as a comment.
  Cards assigned to humans wait for the human. The board UI lets the admin add, edit, move (any status),
  reassign, comment and delete cards.

Schedules and incoming webhooks call `run` directly whatever the mode; that agent gets the mode's tools.

## 6. Device-local state (never in the team file)

- Provider API keys, connector tokens, webhook secrets → the platform's secure store
  (Keychain / Android Keystore-backed EncryptedSharedPreferences or equivalent / Electron `safeStorage`).
- Provider base URL overrides, consent, "Run agents on this device" (default: on for Mac and Windows,
  off for phones and tablets), incoming webhook port and on/off, run history.

## 7. Sync, import, export

- Apple devices share the team through iCloud. Android and Windows keep it in the app's own storage.
- Every platform has **Export team file** (share/save `workforce.json`) and **Import team file**
  (replace after a confirmation that names how many members and cards will be replaced; the import is
  validated first: right `schema`, ids unique, managers exist, no manager cycles; a bad file changes nothing).
- **Starter team**: when there are no members, offer "Create a starter team": a human "You" (role Owner)
  at the top; agent "Atlas" (role "Coordinator", reports to You, coordinator); agents "Nova" (role
  "Researcher") and "Quill" (role "Writer") reporting to Atlas. All on `anthropic` / `claude-opus-5-6`,
  builtin tools `planner` + `board`, each with a two-sentence system prompt you write to fit the role.

## 8. Screens

Workforce area (a tab on phones, a sidebar group on desktop) with:
1. **Team**: members (agents then humans), add / edit / duplicate / delete, enabled switch.
2. **Org chart**: the tree by manager (roots at the top), each node shows name, role, agent/human, and
   for agents the model. Tap a node to edit; "Reports to" is changed in the editor (and by drag on desktop
   if cheap). Members disabled are dimmed.
3. **Work**: mode switch + composer + (Kanban) the board by column, (Hub, A2A) the latest runs.
4. **Runs**: history with steps and nested child runs; a failed run shows its error.
5. **Connectors**, **Skills**: list + editor (+ Test for a connector).
6. **Settings**: model providers (key, base URL, test = load models), run on this device, review before
   done, consent, incoming webhooks (desktop), import / export, starter team.

Member editor sections: Identity (name, role, agent/human, reports to, enabled), Instructions (system
prompt, multi-line), Model (provider, model with Load models, effort for Claude), Tools (connectors and the
two built-ins as switches), Skills (switches), Schedules (list + editor), Webhooks (list + editor, with the
incoming URL shown for copy on desktop), Contact (humans).

## 9. App identity

- Name **LahLah OPC** (OPC = One Person Company), also the short label under the icon. Say "One Person Company" once on the About screen and in store text. The feature area inside the app is still called "Workforce".
- Icon: `icon-1024.png` beside this file (org chart in the LahLah ember ring). Derive every size from it.
- About screen links, required in every app: Privacy `https://www.tertiaryinfotech.com/privacy`, Terms
  `https://www.tertiaryinfotech.com/terms`, developer Tertiary Infotech Academy Pte Ltd
  `https://www.tertiaryinfotech.com`.
- Colours: paper `#FBF9F4`, ink `#1C1B19`, ember accent `#E8743B`. Keep the platform's existing theme files.
- Any screen that shows AI output has a "Report a problem with this answer" action that opens the app's
  existing Feedback screen/flow with the run id filled in (Google Play requires it for AI apps).

## 10. Test vectors (every platform must pass these in its unit tests)

Schedules, all in a fixed zone `Asia/Singapore`:
- daily `07:00`, after `2026-12-24T06:59:00+08:00` → `2026-12-24T07:00:00+08:00`; after `…07:00:00+08:00` → next day 07:00.
- weekly `09:30` weekdays `[1,3]`, after Thu `2026-12-24T10:00+08:00` → Mon `2026-12-28T09:30+08:00`.
- cron `*/15 9-17 * * 1-5`, after Fri `2026-12-25T17:45+08:00` → Mon `2026-12-28T09:00+08:00`.
- cron `0 0 1 * 0`, after `2026-12-24T00:00+08:00` → Sun `2026-12-27T00:00+08:00` (dom OR dow).
- cron `61 * * * *` and `* * *` are rejected as invalid.
- interval 60, lastRunAt `2026-12-24T01:00:00Z`, after `2026-12-24T01:10:00Z` → `2026-12-24T02:00:00Z`.

Org chart: setting A.manager = B when B's chain already leads to A is rejected; deleting a middle manager
re-parents its reports to its manager.

MCP tool name: connector `My  Notion!` + tool `search` → `my_notion__search`.

HMAC: body `{"a":1}` with secret `s3cret` →
`X-LahLah-Signature: sha256=` + lowercase hex HMAC-SHA256 (compute it in the test with a second, independent
implementation or a known tool, do not paste a value you did not compute).

Engine, against a fake provider (a local stub that scripts model answers): (a) a hub run where the
coordinator calls `delegate_task` to a report and then answers; (b) the same call to an unknown name gets
the "No member called" result and the run still succeeds; (c) a 13th model call is never made;
(d) `board_update` to `done` is refused when `reviewBeforeDone` is true; (e) the dispatcher moves a `todo`
card to `running` then `review`; (f) a provider 401 fails the run with the Settings hint and no key in
the message; (g) an OpenAI-format assistant message with `reasoning_content` is sent back unchanged.

Import: a file with a manager cycle, a duplicate id, or the wrong `schema` is rejected and changes nothing;
a file with an unknown top-level field and an unknown member field exports with both still present.
