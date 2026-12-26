# LahLah OPC — AI Workforce, Planner & Calendar for iOS, macOS, Windows & Android

**OPC = One Person Company.** LahLah OPC lets one person run a company with a team of **AI agents
and people**: build the team, draw the org chart, set up each agent (name, role, instructions,
manager, tools, skills, model, schedules, webhooks) and hand out work in three ways — **Hub and
Spoke**, **Kanban** or **A2A**. The same app keeps your **to-dos, appointments, calendar and
projects**, by voice or touch, synced across your iPhone, iPad and Mac through your private iCloud.

Formerly LahLah OPC and Tertiary Planner. Your tasks, appointments and lists are unchanged.

<a href="https://apps.apple.com/app/id6785397240">
  <img src="https://toolbox.marketingtools.apple.com/api/badges/download-on-the-app-store/black/en-us?releaseDate=1751500800" alt="Download on the App Store" height="54">
</a>
&nbsp;
<a href="https://github.com/alfredang/lahlahopc/releases/latest/download/LahLah-OPC.dmg">
  <img src="https://img.shields.io/badge/%EF%A3%BF%20Download%20for%20Mac-DMG-2C2C2C?style=for-the-badge" alt="Download for Mac (DMG)" height="54">
</a>
&nbsp;
<a href="https://github.com/alfredang/lahlahopc_windows/releases/latest/download/LahLah-OPC-Setup.exe">
  <img src="https://img.shields.io/badge/Download%20for%20Windows-EXE-0078D4?style=for-the-badge" alt="Download for Windows (EXE)" height="54">
</a>
&nbsp;
<a href="https://play.google.com/store/apps/details?id=com.tertiaryinfotech.tertiaryplannerapp">
  <img src="https://img.shields.io/badge/Get%20it%20on-Google%20Play-34A853?style=for-the-badge&logo=googleplay&logoColor=white" alt="Get it on Google Play" height="54">
</a>

| Platform | Get it | Source |
|---|---|---|
| iPhone / iPad | [App Store](https://apps.apple.com/app/id6785397240) (version 4.0; 4.2 is in App Review since 27 Dec 2026) | this repo (`PlannerApp/`) |
| Mac | [LahLah-OPC.dmg](https://github.com/alfredang/lahlahopc/releases/latest/download/LahLah-OPC.dmg): open it and drag the app onto **Applications** (signed and notarized, no App Store needed) | this repo (`PlannerAppMac/`) |
| Windows | [LahLah-OPC-Setup.exe](https://github.com/alfredang/lahlahopc_windows/releases/latest/download/LahLah-OPC-Setup.exe) (unsigned: Windows SmartScreen asks you to confirm) | [lahlahopc_windows](https://github.com/alfredang/lahlahopc_windows) |
| Android | [Google Play](https://play.google.com/store/apps/details?id=com.tertiaryinfotech.tertiaryplannerapp) | [lahlahopc_android](https://github.com/alfredang/lahlahopc_android) |

The iPhone, iPad and Mac apps share one private iCloud database. A team moves to Windows or
Android as a file (**Workforce ▸ Settings ▸ Export**): all four apps read the same
`workforce.json` ([format](docs/WORKFORCE-SPEC.md)).

## Key features (Mac and Windows 4.2)

- **Org chart**: add members, set who reports to whom and pick the coordinator.
- **People and AI agents, or AI agents only**: start a company with you as the CEO at the top, or
  with an AI Chief of Staff at the top.
- **Projects and tasks**: to-dos, appointments and pages grouped by project, which agents can read
  and add to.
- **Schedules, webhooks and calendar**: run an agent every day, week or hour, or when another
  system calls its webhook; see everything with a date on the calendar.
- **Multi-agent orchestration**: Hub and Spoke, Kanban or A2A.
- **Each agent has its own role, soul and memory**: a role and instructions, a soul (who the agent
  is, imported from or exported to a `soul.md` file) and notes it saves with the `remember` tool
  and reads on its next run.
- **Model choices**: OpenAI GPT-6.2 Sol, GPT-6.3 Astra, GPT-6.1 Terra and GPT-6 Luna; Claude
  Opus 5.6, Sonnet 5.6, Haiku 5.5 and Fable 5.2; DeepSeek Flash (DeepSeek-V4.1-Flash-1214) and
  V4 Pro. You use your own API key, kept in the Mac Keychain or encrypted on Windows.
- **AI models in one minute (4.2)**: Settings ▸ AI models lists Claude, OpenAI and DeepSeek with
  the key status, **Enter key**, **Remove key**, **Test key** and a **Get a key** link; other
  providers are under **More providers**. Pick a **default model for new agents** (kept per
  device) and, if you want, **use this model for all AI agents** after a confirmation.
- **Skills and tools**: attach skills (instructions) and connectors (MCP servers) to an agent.
- **About the business**: describe the company once and every agent reads it.

### Start a company in five minutes

1. Install the app (Mac DMG or Windows EXE above) and open **Team & Agents** (Mac) or
   **Workforce** (Windows).
2. Choose a start: **people and AI agents**, **AI agents only**, or **Load a sample company**
   (Sunrise Bakes, a made-up home bakery with a team, a skill, a connector, a schedule and three
   board cards). The sample is only offered while the team is empty, and it adds planner items
   only when the planner is empty.
3. In **Settings**, write a few lines about the business. Under **AI models**, add an API key
   for Claude, OpenAI or DeepSeek (**Get a key** opens the provider's page), press **Test key**,
   and choose the default model for new agents.
4. Add agents from a role template (Chief of Staff, Strategy, Market Research, Product
   Development, Customer Service, Marketing, Sales, Finance), then edit each one's role, soul and
   model.
5. Give the coordinator a task, or add cards to the board.

![LahLah OPC — org chart, team and work on iPhone](docs/workforce.png)

![LahLah OPC for Mac — month calendar with appointments written into each day](screenshot.png)

## AI Workforce

- 🏠 **Home page (iPhone and iPad)** — the app opens on **Workforce ▸ Home**: three numbers
  (AI agents, projects, pending tasks; tap one to open it), your organisation chart, **Key
  reminders** (overdue items, today's appointments, critical and high-priority to-dos and the
  next seven days, worked out on your device) and **Key opportunities** (your team's latest
  opportunity scan, with a button to ask the coordinator for a new one).
- 🧭 **Four bottom tabs (iPhone and iPad)** — **Workforce**, **Projects**, **Tasks** and
  **Schedule**. Archive, Settings, Feedback and About are in the ⋯ menu at the top of Workforce
  and Projects.
- 🧑‍🤝‍🧑 **Team of agents and people** — the **Workforce** tab (Team & Agents on Mac) lists your AI
  agents and your people. On first use you choose how to start: people and AI agents, AI agents
  only, or a sample company.
- ⚙️ **Every agent is configurable** — name, role, system prompt (instructions), manager, tools,
  skills, model, schedules and webhooks, plus which built-in tools (planner, board) it may use.
- 🌳 **Org chart you can edit** — see who reports to whom, tap a member to move them under
  another manager, and pick the coordinator.
- 🤝 **Three ways to work together**
  - **Hub and Spoke** — give one task to the coordinator; it splits the work and hands the parts
    to its direct reports, then puts the answers together.
  - **Kanban** — put cards on a board (Triage, To do, Running, Blocked, Review, Done). The
    coordinator triages new cards and each agent works through the ones assigned to it.
  - **A2A** — agents message each other directly to finish a job.
- 🧠 **Your choice of model** — Claude, OpenAI, DeepSeek, GLM, Kimi or OpenRouter, with **your own
  API key** kept in the Keychain on your device. On the Mac an agent can also run on **Claude
  Code** with no key.
- 🔌 **Tools through MCP** — connect MCP servers (HTTP) and choose which agents may use them.
  Built-in tools let agents read and add your to-dos and appointments, add Kanban cards and hand
  work to each other.
- 📚 **Skills** — write a skill once (instructions for a kind of job) and share it between agents.
- ⏱️ **Schedules and webhooks** — run an agent on an interval, daily, weekly or by cron, and
  call a URL when a run finishes. On Mac and Windows another app can also start an agent through a local webhook.
  Schedules run while the app is open on a device with **Run agents on this device** on.
- 🧾 **Runs you can inspect** — every run is kept on your device with the steps it took, and each
  answer has a **Report a problem** button.
- 🔒 **Nothing is sent before you agree** — the first task shows what goes to which provider and
  asks. Requests go from your device straight to the provider you chose; there is no LahLah
  server in between.
- ☁️ **One team everywhere** — the team syncs between iPhone, iPad and Mac through iCloud, and
  exports to a file for Windows and Android.
- 📥 **Your Claude Code agents, on your phone (Mac)** — the Mac adds its staff agents in
  `~/.claude/agents` to the team and keeps a copy of each one's role, model, tools, skills and
  instructions there, so the iPhone and iPad show the same org chart and each agent's
  configuration. Other agent files are one step to import. If the Mac keeps an HR roster, its
  people join the chart too (name, job title, department and manager only). Switch it off in
  Team & Agents ▸ Settings.

## Planner, calendar and projects

- 📁 **Projects tab (iPhone and iPad)** — every project with its pending tasks and next date.
  Tap a project for its to-dos, appointments and pages; add, rename or delete one from the tab.
  A project is a list under **Projects**, so the Mac shows the same ones in its Projects section.
- 🗓️ **One Tasks page, three tabs** — **Tasks** (All Tasks · Pinned Tasks), **Appointments**
  (Today · Upcoming) and **Updates** sit as top tabs on a single page, so a list never mixes the
  two kinds. The month calendar is the **Schedule** tab.
- ⏭️ **Upcoming, by date** — everything with a date, broken down into **Today**, **Tomorrow**
  and each day after, with anything overdue gathered on top. On the Mac, **Appointments**
  groups by day the same way.
- 📅 **Month calendar** — each day's appointments are written right into the grid (with times
  on iPad and Mac), the selected day's agenda sits underneath, and a **List** view shows every
  appointment grouped by day, opened at today. Swipe (iPhone) or use the arrows to change
  month; long-press (iPhone) or double-click (Mac) a day to add an appointment there.
  Past appointments are coloured by outcome: **blue** when completed, **red** when missed.
- 🇸🇬 **Singapore public holidays** — marked on the calendar with their names in purple on a
  yellow day,
  including the observed Monday when a holiday falls on a Sunday. Dates come from the
  [Ministry of Manpower list](https://www.mom.gov.sg/employment-practices/public-holidays)
  (2025–2027), bundled so the calendar works offline. Days you've booked as a holiday (an
  appointment titled "Holiday …") are shaded light green on iPhone, iPad and Mac.
- 🎥 **Meeting links** — paste a Google Meet, Zoom or Teams link into an appointment's
  *Meeting link* field and a **Join meeting** button appears on it (calendar too); links
  already in the notes are picked up automatically. The link is kept in the notes, so it
  syncs everywhere, and it's included in the alerts and WhatsApp digests.
- ⏰ **Today's appointments alert (iPhone)** — a morning summary of the day's appointments
  (8 am by default, adjustable; quiet days stay quiet) plus an alert just before each of your
  own appointments (15 minutes by default, or at start / 5 / 30 / 60 minutes / off).
- 🔔 **Advance reminders** — a heads-up before anything with a date is due: 3 days ahead by
  default, or 1 day / 1 week. All alerts are local notifications, re-armed whenever items
  change (including iCloud edits from another device) and shown even while the app is open.
- 🎨 **Choose your look (iPhone)** — Light, Dark or System appearance, and nine accent
  colours (Ember by default, Indigo, Red, Blue, Green, Orange, Purple, Pink, Teal) in Settings ▸ Appearance.
  The Mac has its own Light/Dark toggle (⇧⌘D) and default in Settings.
- 📸 **Add appointments by chat (iPhone)** — tap **+** on Appointments or the Calendar and
  paste a screenshot of an email or invite, pick one from Photos, or say or type it. The text
  is read on-device (Vision) and Apple Intelligence drafts the title, date and time, end time,
  place and meeting link as a card to check — say *"add this to appointment"* (with the
  screenshot or after it) or tap **Add**. Follow-ups like *"make it 4pm"* change the draft; the
  classic form is one tap away. Added appointments go to your ticked calendars and the Mac.
- 💬 **Capture bar** — a chatbot-style bar at the bottom of the Tasks tab: type or dictate what
  you need and the assistant drafts a nicely worded entry and saves it instantly; the new row
  is the feedback, and the toolbar Undo takes it back.
- 🍎 **Apple Intelligence on-device** — on iOS/macOS 26+ devices with the system model, the
  assistant uses Apple's FoundationModels framework to classify and word entries; everywhere
  else it falls back to the deterministic parser. Both paths are fully local. Dates always
  come from the deterministic parser, and a date on a to-do is a deadline, not a promotion
  to appointment.
- ✍️ **Typo-tolerant titles** — the assistant fixes spelling as it writes an item
  ("sumit ato" → "Submit ATO"), but never adds words you didn't type.
- 🔁 **Change appointments by voice or text** — say or type *"move the Claude exam to 8pm"*
  or *"postpone UOB training to Friday"* and the existing appointment is changed instead of a
  new one being added. A time alone keeps the day; a day alone keeps the time.
- 🎙️ **Voice capture** — tap the mic, speak, and native speech-to-text transcribes it.
- ✏️ **Tap to edit** — tap any item to change its title, notes, type, date, list or assignee
  in the same form used to create it.
- 🔎 **Search** — find anything active by keyword across titles, notes, assignee and list
  name; words match in any order. Archived items are never searched.
- 👯 **Duplicate check** — spots the same title on the same day and offers to archive the
  extra copies, keeping the original. Multi-day courses (same title, different days) are
  left alone.
- 🎯 **Goals and Ideas are researched pages (Mac)** — say or type a goal or an idea in
  **Strategy ▸ Goals** or **Ideas** and the Nova agent reviews it, researches the web and writes it
  up with sources: review, market research, competitor analysis, features, recommendations,
  strategy, steps to implement, caveats. Each one shows in the pane as its rendered page, with a
  tab per goal or idea and a Reply box on every card, not as a to-do row. Goals are kept out of
  To-Do and reminders, and "by 2027" sets the target date. Pages reach the iPhone through Updates, and a list's pages (a client overview, the All
  Client Projects board) are shown first when you open it on iPhone or iPad; tap one to read it.
  Needs the Digital Workforce agents on the Mac.
- 🗂️ **Project boards (Mac)** — open a project folder under **Projects** and it shows an animated
  board instead of a list: where the project stands (health, who it's waiting on, the next date),
  a stage stepper, a Gantt timeline with today marked, a kanban of the work (Next, Waiting on
  others, To confirm, Done), the important client emails with links to the threads, and buttons
  for the project folders and pages. **Items** is one click away. It's built from the folder's own
  to-dos, appointments and pages, plus what the project agent knows; that stays on the Mac.
- 📁 **ATO folders show their status (Mac)** — folders under **ATO PROJECTS** are green for a
  successful application, brown for ongoing and red for rejected. Change one from its menu.
- 🗂 **Your own lists and sub-lists** — create, rename, nest and delete lists ("Clients" ▸
  each client); a parent list shows its own items plus everything in its sub-lists. Move an
  item to another list from its menu (iPhone) or by dragging it onto the sidebar (Mac).
- 🔽 **Collapse & expand** — fold a group shut with its chevron, or collapse/expand every
  list at once from the Mac sidebar or the Manage Lists toolbar on iPhone.
- ↕️ **Drag to rearrange** — hold and drag to-dos, appointments and lists into any order; the
  custom order syncs across devices.
- 🚩 **To-Do priorities** — mark a to-do **Critical, High, Medium or Low** from the flag on
  its row, the edit form or its menu; to-dos sort by priority, and Critical and High are **pinned automatically**
  (lowering them unpins). Each level has its colour — **Critical red, High orange, Medium
  blue, Low green** — on the flag, the badge and every priority menu. The Hermes agent can set
  it too.
- 📌 **Pin to top** — tap the pin on a row (or swipe right on iPhone); pinned entries float
  above the rest, and the **Pinned** view collects them.
- 🗑️ **Delete from the Calendar** — on iPhone, swipe an appointment left in the month view or
  the list and tap **Delete**; on Mac, click the trash icon at the top right of the appointment
  (or right-click ▸ Delete…) and confirm. It leaves LahLah OPC on every device; the event in your
  Google or Apple calendar is left as it is.
- 👤 **Delegate with Assign to** — put someone's name on an item and it leaves your queue:
  the smart views show only your own work (unassigned, or assigned to you), while that
  person's list shows theirs. Set who "you" are in Settings ▸ Me.
- 📆 **Two-way Calendar sync** — keep appointments in step with the calendars you tick (for
  example a personal and a work Google account added in iOS Settings): each appointment is
  copied to all of them, and events from any of them come into LahLah OPC. Classes are read-only:
  LahLah OPC shows them but never creates, copies or edits a class event (classes and their Meet
  links come only from the training system). Google Meet links are kept exactly as they are; a
  copy never gets a new Meet. EventKit only, off until enabled.
- ❓ **"Did this happen?"** — an appointment that's over but never ticked asks instead of
  judging, with **Yes, it happened**, **Cancelled**, **Rescheduled** and **Reply / comment**.
  Cancelled crosses it out (with Undo); Rescheduled picks a new date and time, moves the
  appointment and its calendar event, and notes where it moved from. A comment opens right under the
  row, is saved in the appointment's notes and syncs to every device. On the Mac, **Atlas**
  (the Digital Workforce schedule agent) answers each comment on the spot: it checks Gmail,
  Calendar and LahLah OPC, says what to do next and saves any message as an unsent Gmail draft.
  Its answer appears under your comment on the iPhone too.
- ✅ **Follow-up actions** — add follow-up to-dos straight from an appointment; they show
  under it and in your To-Do queue.
- 📥 **Auto-archive** — checking off an item moves it to the Archive; uncheck to restore.
- ↩️ **Undo everywhere** — ⌘Z on the Mac, the Undo toolbar button on iPhone.
- ☁️ **iCloud sync** — SwiftData + CloudKit mirrors your data to your private iCloud database
  across iPhone, iPad and Mac, with a live sync status, last-sync time and **Sync Now** in
  Settings, plus a refresh button on the iPhone Calendar and report pages and pull-to-refresh
  on the Tasks, Schedule and Updates pages. The Schedule tab shows when the phone last synced, so stale data is easy to spot.
- 🖥 **macOS desktop edition** — a two-column Mac app that opens on the **Calendar**. The sidebar is grouped
  into sections: **Strategy** (Updates, Goals, Ideas), **Workforce** (Team & Agents, Human Workforce, Trainers,
  Agent Workforce, Agent Jobs, Hermes Agent), **Schedule** (Today, Appointments, Calendar),
  **Projects** (each project folder), **Tasks** (To-Do, Pinned), **Content**
  (Pages), **Logs**, then your own lists; the item list with the capture bar is on the right. Distributed as a
  [DMG](https://github.com/alfredang/lahlahopc/releases/latest/download/LahLah-OPC.dmg); build it
  yourself with `./scripts/build-macos-dmg.sh`.
- 💚 **WhatsApp digests (Mac)** — today's appointments at 8 am and tomorrow's at 3 pm (times
  adjustable), sent automatically through the Hermes WhatsApp bridge or opened in WhatsApp
  for you to send. Set the recipient number in Settings — none is built in.
- 🤖 **Agent panel (Mac)** — a collapsible right-hand panel (⌥⌘T), laid out like LahLah Video's,
  with a switch for **Claude Code and Codex**. They are chats: activity ticks as they work,
  **New chat** and earlier chats, **Full access** or **Ask only**, a model menu and a mic. A
  header button switches them to their terminal interface
  ([SwiftTerm](https://github.com/migueldeicaza/SwiftTerm)). Ask in plain language —
  *"add buy milk tomorrow"*, *"move the n8n task to AI-LMS-TMS"*, *"mark it done"* — and the agent
  edits your plan through a local command bridge (a file inbox the open window answers), reading
  live state from an auto-maintained JSON snapshot. **The agent cannot delete your data by
  default:** `delete` archives instead and deleting a list is refused; opt in via
  Settings ▸ Agent safety. Speak with LahLah Voice, or hold right ⌥.
- 📰 **Updates and Logs (iPhone + Mac)** — **Updates** holds only the briefs and weekly updates
  you act on (Morning Brief, Business Brief, and the weekly strategy, project, HR and AI-news
  updates); every other agent report is in **Logs** so it doesn't distract. On iPhone these are the
  Morning Brief | Updates | Logs tabs. Reports are newest first and grouped by day. Reply
  under any card, from either device; on the Mac the agent that wrote the report answers right
  away, and every reply is handed to the agents' next run. Replies synced in from the other
  device appear under their card, and a brief re-published on the Mac reloads on the iPhone;
  pull down (or tap ↻) on a report to fetch the latest from iCloud.
- 🧑‍💼 **Digital Workforce (Mac)** — each agent's profile, an org chart laid out like the Human
  Workforce chart (one column per lead, compact cards that expand to show what the agent owns, its
  schedule and model and a chat button; full-screen window; a who-owns-what table below), a chat with any agent, and an **Agent Jobs** view of every background job on the Mac
  (the Digital Workforce scheduler, Hermes and OpenClaw cron, WhatsApp reminders). Each agent shows
  with its role, e.g. **Atlas CSO**, **Muse CMO**. Reports, item pages and claude.ai artifacts open
  in LahLah OPC's own page window, where report Reply boxes work.
- 👥 **Human Workforce and Trainers (Mac only)** — opening **Human Workforce** shows a horizontal
  staff and intern org chart, and **Trainers** a concise trainer directory (sorted by recent
  classes, with certification and skill tags and search). Every staff member, intern and trainer has
  their own folder, which opens straight to their overview page, the way an agent's folder opens its
  profile. Links open the matching HR record in your browser, and a trainer's evidence folder, CV or
  certificates in Finder and Preview. The pages are built on the Mac by the HR agent from your HRMS
  and LMS/TMS and **stay on the Mac**: they are never synced to iCloud or published, because they
  hold personal details.
- 📊 **Hermes Desktop (Mac)** — the sidebar button switches to the Hermes desktop app (sessions,
  bots and scheduled jobs).
- 💬 **Feedback & About** — WhatsApp feedback, developer info and version; in the ⋯ menu on iPhone and iPad.

## Tech Stack

![Swift](https://img.shields.io/badge/Swift-5-FA7343?logo=swift&logoColor=white)
![SwiftUI](https://img.shields.io/badge/SwiftUI-iOS%2017+-0071E3?logo=apple&logoColor=white)
![SwiftData](https://img.shields.io/badge/SwiftData-CloudKit-1B72E8?logo=icloud&logoColor=white)
![Speech](https://img.shields.io/badge/Speech-on--device-5856D6?logo=apple&logoColor=white)
![XcodeGen](https://img.shields.io/badge/XcodeGen-project.yml-2C2C2C)

- **UI:** SwiftUI, Human Interface Guidelines, SF Symbols, Dynamic Type; user-selectable
  Light/Dark/System appearance and accent colour. The Mac app follows the LahLah family design
  and sets its type in [Inter](https://rsms.me/inter/); the iPhone app uses the system font.
- **Persistence & sync:** SwiftData with automatic CloudKit mirroring (private database).
- **Voice:** `SFSpeechRecognizer` + `AVAudioEngine` (prefers on-device recognition); the audio
  engine is created lazily so no microphone prompt appears until dictation is actually used.
- **Intelligence:** `IntentAssistant` uses Apple's on-device **FoundationModels** (Apple
  Intelligence, iOS 26+) for intent classification and title wording, falling back to
  `SmartParser` (`NSDataDetector` + `NaturalLanguage`). Dates always come from the
  deterministic parser so clock math never hallucinates. `AppointmentExtractor` does the same
  for pasted invites and screenshots: the model picks the date *phrases*, each must appear
  verbatim in the source, and `SmartParser` turns them into the date (send stamps like
  "5:52 PM (4 hours ago)" are skipped).
- **Notifications:** `UserNotifications` local alerts only — advance reminders, the morning
  summary and per-appointment alerts, kept under iOS's 64-pending-request limit.
- **Project:** generated from `project.yml` via [XcodeGen](https://github.com/yonaskolb/XcodeGen).
  The app icons are drawn by `scripts/icon/make_icon.swift`.

## Architecture

```
PlannerApp/                             — iOS app + code shared with the Mac target
├── CLAUDE.md                           — notes for AI coding agents (build, release, gotchas)
├── App/        PlannerApp.swift        — @main, SwiftData + CloudKit container,
│                                         foreground notification presenter
├── Models/     PlannerItem.swift       — CloudKit-safe model (task | appointment)
│               PlannerList.swift       — user-created list (items kept on delete)
│               PlannerCategory.swift   — smart views (To-Do, Pinned, Today, Upcoming…)
│               DaySections.swift       — Upcoming's by-date grouping (Overdue first)
│               SingaporeHolidays.swift — MOM public-holiday table for the calendars
│               MeetingLink.swift       — find/set an appointment's video-meeting link
│               ManualOrder.swift       — synced drag-rearrange ordering helper
│               AppointmentComments.swift — "Reply / comment" lines + agent answers in notes
│               FollowUpActions.swift   — follow-up to-dos linked to an appointment
│               AgentUpdates.swift      — synced agent reports (AgentReport) + replies
│               ReportPresentation.swift — report titles and ordering
│               ListHierarchy.swift     — nested sub-list outline + drag-to-nest logic
│               ChatMessage.swift       — assistant conversation turn
├── Services/   IntentAssistant.swift   — on-device Apple Intelligence drafting (26+)
│               SmartParser.swift       — deterministic date/time + intent parsing
│               SpeechRecognizer.swift  — native speech-to-text (cross-platform)
│               ReminderScheduler.swift — advance "N days before" alerts; rebuilds all alerts
│               TodayAlerts.swift       — morning summary + alert before each appointment
│               CalendarSync.swift      — mirrors appointments into the system Calendar
│               CloudSyncStatus.swift   — iCloud account + last-sync status, Sync Now
│               PlannerCommand.swift    — assistant command router (15 verbs, on-device)
│               DuplicateAudit.swift    — same-list, same-title, same-day duplicate detection
│               ModelUndoSupport.swift  — system undo/redo for all SwiftData changes
├── Theme/      Theme.swift             — colour tokens, accent themes, appearance choice
├── Workforce/  WorkforceModels.swift   — team file (workforce.json): members, skills, MCP
│                                         servers, schedules, webhooks, board, coordinator rule
│               WorkforceEngine.swift   — runs agents: Hub and Spoke, Kanban, A2A, tool loop
│               WorkforceProviders.swift — Claude, OpenAI, DeepSeek, GLM, Kimi, OpenRouter
│               WorkforceMCP.swift      — MCP client (streamable HTTP)
│               WorkforceStore.swift    — load/save, iCloud key-value sync and merge, export
│               WorkforceSchedule.swift — when a schedule is due
│               WorkforcePlatform.swift — Keychain keys, planner tools, device settings
│               WorkforceRoster.swift   — members mirrored from a Mac's Claude Code agents and
│                                         HR roster (claudeProfile), merged into the team
│               WorkforceHomeView, WorkforceTeamViews, WorkforceSetupViews — the Workforce UI
└── Views/      MainTabView (tabs: Workforce, Projects, Tasks, Schedule; More menu),
                WorkforceHomeDashboard (Home: KPIs, org chart, key reminders, key opportunities),
                ProjectsView, TodoListView (Tasks: Tasks | Appointments | Updates), CalendarView
                (Schedule: month grid + list), ArchiveView, AddItemView, ListsManagerView
                (+ ListDetailView), RemindersSettingsView (Settings), ItemRow,
                FollowUpActionsView, UpdatesView,
                VoiceCaptureView, AssistantChatView (not currently shown), FeedbackView,
                AboutView

PlannerAppMac/                          — macOS desktop edition (DMG)
├── CLAUDE.md                           — notes for AI coding agents (build, release, gotchas)
├── App/        PlannerMacApp.swift     — @main, same schema + iCloud container
├── Services/   WorkforceMac.swift      — Claude Code runner, local webhook listener,
│                                         import of Claude Code agents
│               WorkforceRosterReader.swift — reads the staff agents and the HR roster for
│                                         the team mirror
│               HermesBridge.swift      — command bridge (file inbox/outbox) + JSON state
│                                         snapshot + Hermes skill/AGENTS.md workspace
│               WhatsAppReminders.swift — daily WhatsApp digests of appointments
│               AppearanceController.swift — Light/Dark/System for the Mac app
│               UpdatesSync.swift       — agent reports → iCloud; replies → the agents
│               AppointmentAgent.swift  — Atlas answers appointment comments
│               ItemResearcher.swift    — Nova researches goals and ideas into pages
│               ATOStatus.swift         — ATO folder status: green, brown or red
│               ProjectBoard.swift      — a project's board file (projects/*.json) and loader
│               MeetingOpener.swift     — Join meeting opens a new browser window
│               AgentRoster.swift       — the agents in ~/.claude/agents and what each owns
│               FollowUpDigest.swift    — Critical and overdue to-dos for the follow-up digest
│               ListNames.swift         — list-name rules for the agent bridge
│               AgentChat.swift         — chat sessions with an agent
│               PowerSettings.swift     — daily wake / power-on schedule
└── Views/      MacRootView.swift       — sidebar: smart views + user lists + sync badge
                MacPlannerPane.swift    — item list (Appointments by day) + capture bar
                MacResearchPagesView.swift — Goals and Ideas shown as their rendered pages
                ProjectBoardView.swift  — project board: stages, Gantt, kanban, emails
                MacCalendarPane.swift   — month grid / list calendar with holidays
                MacTerminalPanel.swift  — agent panel: Claude Code / Codex tabs,
                                          one agent active at a time
                VoiceNote.swift         — voice-note bar under the agent terminal
                MacBrowserPanel.swift   — page window (reports, replies, sign-in popups)
                MacUpdatesPane.swift    — Updates and Logs feeds, grouped by day
                MacSchedulePane.swift   — every scheduled background job on this Mac
                MacAgentProfileView.swift, MacAgentChatView.swift,
                DigitalWorkforceArtifactView.swift — agent profiles, org chart, chat
                HumanWorkforceChartView.swift — Human Workforce and Trainers charts
                LahLahVoiceLink.swift   — mic button: dictate to the agent with LahLah Voice
                MacSettingsPane.swift   — owner, appearance, WhatsApp, agent safety

PlannerAppUITests/                      — iOS UI tests (tabs, Home, Projects, More menu, appointment edits,
                                          calendar swipe-to-delete, Workforce team, org chart, Kanban, runs, About links)

scripts/build-macos-dmg.sh              — Release build → signed, notarized DMG
scripts/test-*.swift                    — standalone regression tests (capture-bar edits,
                                          follow-up actions, goal and idea research,
                                          project boards, the Workforce engine)
scripts/icon/make_icon.swift            — draws the iOS + Mac app icons
docs/WORKFORCE-SPEC.md                  — the workforce.json format shared by all four apps
```

## Getting Started

```bash
# Requirements: Xcode 16+ (iOS 17 SDK), XcodeGen (brew install xcodegen)
xcodegen generate
open PlannerApp.xcodeproj
```

Build & run on the **iPhone 17 Pro** simulator, or select your device.

### Tests

```bash
# UI tests (iOS simulator)
xcodebuild test -project PlannerApp.xcodeproj -scheme PlannerApp \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro'

# Standalone regression tests (no simulator) — the run line is at the top of each file
head -6 scripts/test-capture-edits.swift scripts/test-follow-up-actions.swift scripts/test-item-researcher.swift \
  scripts/test-project-board.swift scripts/test-workforce.swift
```

### Enabling iCloud sync on a device

The default device build installs with **local storage**. To turn on iCloud sync:

1. In Xcode → **Settings → Accounts**, add your Apple ID (Apple Developer Program team).
2. Select the **PlannerApp** target → **Signing & Capabilities**; Xcode registers the
   **iCloud** + **Push Notifications** capabilities declared in `PlannerApp.entitlements`
   and creates the `iCloud.com.tertiaryinfotech.plannerapp` container.
3. Ensure `CODE_SIGN_ENTITLEMENTS` points at `PlannerApp/PlannerApp.entitlements` in `project.yml`,
   then rebuild.

## Permissions

The app requests **Microphone** and **Speech Recognition** access only when you first use voice
capture (transcription prefers Apple's on-device engine), **Notifications** for the reminders
and today's-appointment alerts, and **Calendar** access only if you turn on calendar mirroring.

## Privacy

Planner data stays on your device and in your private iCloud. Planner intelligence runs on
device. AI agents are different: when you give an agent work, the task and what it needs are sent
from your device to the AI provider you chose, with your own API key, after you agree. Nothing
passes through a LahLah server. [Privacy Policy](https://www.tertiaryinfotech.com/privacy) ·
[Terms of Use](https://www.tertiaryinfotech.com/terms) (both linked from the About page).

## Acknowledgements

- [Inter](https://github.com/rsms/inter) typeface (SIL Open Font License, in `PlannerAppMac/Fonts`)

Developed by **Tertiary Infotech Academy Pte Ltd** — [tertiaryinfotech.com](https://www.tertiaryinfotech.com)

---

🤖 Built with [Claude Code](https://claude.com/claude-code)
