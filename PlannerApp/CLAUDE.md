# LahLah OPC for iPhone/iPad (PlannerApp target)

LahLah OPC (One Person Company; before that LahLah Plan and Tertiary Planner) is a planner plus an
AI workforce: a team of agents and people, an org chart, and three ways to give work.

Product purpose (goals and strategy for revenue and ROI, in-house and client projects, clients; visuals and HTML content): see "What this app is for" in `../PlannerAppMac/CLAUDE.md`.

On the App Store (app id **6785397240**, bundle id
`com.tertiaryinfotech.plannerapp`, team `GU9WTSTX9M`, iOS 17+, iPhone + iPad). SwiftData +
CloudKit sync with the Mac edition; Mac notes are in `../PlannerAppMac/CLAUDE.md`.

## Project layout and code sharing

- XcodeGen: `project.yml` is the source of truth; `PlannerApp.xcodeproj/` is generated and
  gitignored. Run `xcodegen generate` after adding/removing files or changing settings.
- Everything under `PlannerApp/` builds into the iOS target. The Mac target **also** compiles
  all of `Models/`, `Services/`, `Theme/`, `Workforce/`, `Assets.xcassets` and these views: `ItemRow`,
  `FollowUpActionsView`, `AddItemView`, `ListsManagerView`, `ArchiveView`, `FeedbackView`,
  `AboutView`, `RemindersSettingsView`. Changes there must still build for macOS: keep
  UIKit-only code behind `#if os(iOS)` and check the Mac build too.
- `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` live in `project.yml` `settings.base`
  (currently 4.0 / 52; build 51 is the one submitted to App Review on 24 Dec 2026). The Mac target overrides its own build number. iOS 3.0 actually shipped
  as build **2611121139** (the upload script's old timestamp default), so any further 3.0 upload
  needs a higher number; later versions went back to small numbers (3.1 = 49, 3.2 = 50, 4.0 = 51). The project's `upload_binary.sh` now defaults to
  the `project.yml` number.

## Architecture

- `App/PlannerApp.swift` — `@main`; schema `[PlannerItem, PlannerList, AgentReport,
  ReportReply]` with `cloudKitDatabase: .automatic` (local fallback). Saves the context on
  `.background` so edits reach iCloud before suspension; re-arms alerts on `.active`.
- Models: `PlannerItem` (task | appointment | page | goal | idea via `kindRaw` — `page` = HTML content such as a
  client overview: no checkbox/priority/date, never archived as done, `makePage()`; `goal` =
  business goal (Mac Sidebar ▸ Goals), date = target, achieved goals stay listed, kept out of
  work views and reminders via `isWork`; `idea` = Mac Sidebar ▸ Ideas, content like a page, not
  offered in the iPhone form; the Mac researches goals and ideas into pages; a String
  raw value, so new kinds need no CloudKit schema change and old builds read them as tasks; `date`, `isDone`, `isArchived`,
  `sortOrder`, `isPinned`, `assignedTo`, `priorityRaw`, `calendarEventID`), `PlannerList`
  (`parent`/`children` sub-lists, `sortOrder`, `isPinned`), `AgentReport` + `ReportReply`
  (Digital Workforce reports uploaded by the Mac, replies from either device).
  Helpers: `ManualOrder` (drag order; `sortOrder` 0 = never placed, sorts last),
  `ListHierarchy` (sub-list outline + drag-to-nest), `DaySections`, `MeetingLink` and
  `AppointmentComments` (both stored inside `notes`, no extra CloudKit fields),
  `FollowUpActions`, `SingaporeHolidays`.
- Services: `PlannerCommand` (capture-bar command router — add vs. reschedule/rename/etc.;
  `keywordFallback` when no Apple Intelligence), `IntentAssistant` (FoundationModels, iOS 26+),
  `AppointmentExtractor` (pasted invite / screenshot text → `AppointmentDraft`; the model picks
  date phrases that must appear verbatim, `SmartParser` makes the date; end time, location and
  meeting link ride in `notes`),
  `SmartParser` (deterministic dates), `ReminderScheduler` + `TodayAlerts` (local
  notifications), `CalendarSync` (two-way EventKit sync with every ticked calendar, e.g. Google angchewhoe@ + angch@: each appointment is copied to all of them, events from any come into Planner; `CalendarAutoSync` runs it at launch, on `EKEventStoreChanged` and every 2 min; links by `calendarItemExternalIdentifier` in `calendarEventID` + a `Planner id:` line in each copy's notes + per-device `calendar.links`; per-device agreed-state in UserDefaults decides push vs pull; same-marker duplicate copies are removed; **classes are read-only**: `ClassEvent.isClass` (Models/ClassEvent.swift — mode tag, `WSQ - `, TGS code, Course Run ID, `Class:` line, TMS organiser) makes `write` refuse them, since classes, their events and Meets come only from AI-LMS-TMS / AI-MMS / Apps Script; keep it in step with `is_class` in Hermes `calendar-sync/dual_sync.py`), `CloudSyncStatus` (`syncNow`, last sync),
  `DuplicateAudit`, `ModelUndoSupport`, `SpeechRecognizer`, `WeekStart`.
- UI (`Views/MainTabView.swift`): exactly four bottom tabs, **Workforce | Projects | Tasks |
  Schedule** (`AppNavigator.Tab`; Workforce is the home page). Archive, Settings, Feedback and
  About are sheets opened from `AppMoreMenu` (the ⋯ button on Workforce and Projects;
  `AppNavigator.more`), each with a Done button. On iOS the Workforce areas are **Home | Work |
  Team | Runs | Settings** (`WorkforceHomeView.Area.shown`; the Mac keeps Work, Team, Org chart,
  Runs, Settings). Home is `WFHomeView` (`Views/WorkforceHomeDashboard.swift`, iOS only): three
  KPI tiles (enabled AI agents, projects, open to-dos; they open Team, Projects, Tasks), the org
  chart (`WFOrgChartCard`), **Key reminders** (`KeyReminders.build`, on device, at most five
  lines, the owner's own items only) and **Key opportunities** (the newest synced report whose
  title contains "opportunit", up to 14 days old, and the latest run whose task starts with
  `WFOpportunityScan.marker`; the button starts `WFOpportunityScan.task` on the coordinator after
  the consent sheet). `ProjectsView` lists `ProjectCatalog.projects`: the leaf folders under the
  top-level list named "Projects" (the Mac's `isProjectFolder` rule), so a project needs no
  schema change; adding the first project creates that list. `TodoListView` (Tasks) has top tabs
  **Tasks | Appointments | Updates**, opens on Tasks (Updates is `UpdatesView`), and shows the
  chatbot capture bar (type or dictate) on Tasks and
  Appointments. `CalendarView` (Schedule) is month grid + list with a refresh button and pull-to-refresh
  (`CloudSyncStatus.syncNow`); both modes are a `List`, so an appointment row swipes left to
  Delete (`context.delete`, calendar events untouched and not re-imported); Planner and Updates are `.refreshable` too.
  **+ on Appointments and on the Calendar opens `AppointmentChatView`** (iOS-only, not in the
  Mac target): paste/pick a screenshot (Vision OCR on-device), dictate or type → draft card →
  Add / Edit (the form, prefilled via `ParsedEntry.notes`/`meetingLink`). "add this to
  appointment" (`AppointmentExtractor.isConfirmation`) adds it; said before the paste, it adds
  as soon as the draft is ready. To-do + still opens `AddItemView`.
  `AssistantChatView` is not currently shown.
- AppStorage keys worth knowing: `ownerName` (who "me" is for smart views), `iosAppearance`,
  `accentTheme` (changing it rebuilds tabs via `.id`), `calendar.weekStart`, `calendar.mode`,
  `calendar.syncEnabled`, `calendar.syncCalendarIDs` (legacy `calendar.targetCalendarID`), `calendar.importEvents`, `collapsedLists` (device-local).

## Workforce (`Workforce/`, shared with the Mac)

- One team file, `workforce.json` (schema `lahlah.workforce/1`, spec in `../docs/WORKFORCE-SPEC.md`;
  the Windows and Android apps implement the same spec). Not SwiftData: `WorkforceStore` keeps it
  in Application Support and syncs it through the iCloud key-value store (key `workforce.v1`, zlib,
  per-record merge by `updatedAt` with tombstones), so it needs no CloudKit schema change.
- `WorkforceEngine` runs agents against the chosen provider (`WorkforceProviders`: anthropic,
  openai, deepseek, glm, kimi, openrouter) with the user's own API key from the Keychain. Modes:
  Hub and Spoke, Kanban (dispatcher every 15 s), A2A. Tools: planner, board, delegation, MCP
  connectors (`WorkforceMCP`, streamable HTTP).
- Coordinator rule (same in every app): `coordinatorId` if that member is an enabled agent; else
  the first enabled agent with no manager; else the first enabled agent whose manager is not an
  agent; else the first enabled agent.
- Schedules and the Kanban dispatcher only run while the app is open on a device with "Run agents
  on this device" on (off by default on phones and tablets). Two such devices can both pick up
  the same card or schedule.
- Nothing is sent before the consent sheet is accepted. The settings area is titled "Settings"
  (enum case `.setup`); error hints say "… in Settings ▸ AI models" (4.2; it was "Model providers").
- Settings ▸ AI models (4.2): Claude, OpenAI, DeepSeek first (`WFProvider.mainProviders`), the rest
  under "More providers". The default model for new agents is per device
  (`WFDeviceSettings.defaultProvider/defaultModel` in UserDefaults, never in the team file);
  `settings.newAgentModel` resolves it with a fallback to the app default, and a blank agent, a
  template, the starter teams and the sample company use it. "Use this model for all AI agents" is
  `WorkforceStore.useModelForAllAgents` (agents only, effort reset, each through `save`).
- Mirrored members (`WorkforceRoster.swift`): a Mac adds its Claude Code staff agents and the
  people in its HR roster to the team (reader and schedule in `../PlannerAppMac/CLAUDE.md`). An
  agent keeps `claudeAgent` and a copy of its file in `claudeProfile` (instructions, summary,
  model, tools, works-with, skills); a person keeps `hrSlug`, `department`, `employment`. These
  live in `extra`, so they survive the team file. The member editor shows them read-only, and a
  run uses the member's own instructions, else the agent file (Mac), else `claudeProfile.prompt`.
  The phone never writes them. Org chart: reports without reports stack in a column from three
  up and fold from eight up (`WFOrgNode`).
- Tests: `scripts/test-workforce.swift` (run line at its top, 308 checks, no simulator),
  `PlannerAppUITests/WorkforceTests.swift` and `HomeNavigationTests.swift` (tabs, Home, Projects,
  More menu; it saves screenshots to `$SHOT_DIR` when run with `TEST_RUNNER_SHOT_DIR=<dir>`).
- About has the Privacy Policy and Terms of Use links (company pages; never host app-specific ones).

## Build / run / test

```bash
xcodegen generate && open PlannerApp.xcodeproj      # iPhone 17 Pro simulator
xcodebuild test -project PlannerApp.xcodeproj -scheme PlannerApp \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro'   # PlannerAppUITests
```

- Standalone regression tests (no simulator): the run line is at the top of
  `scripts/test-capture-edits.swift`, `scripts/test-follow-up-actions.swift` and
  `scripts/test-appointment-extractor.swift` (the last runs the deterministic path unless the
  binary can reach Apple Intelligence).
- DEBUG launch args: `-seedSampleData` (in-memory store, demo data, no permission prompts —
  used by UI tests/screenshots), `-openProjects`, `-openTasks` (or `-openPlanner`),
  `-openUpdates`, `-openUpcoming`, `-openAppointments`, `-openCalendar` (or `-openSchedule`),
  and for the More sheets `-openSettings`, `-openAbout`, `-openArchive`, `-openFeedback`;
  `-dumpReminders`, `-dumpTodayAlerts`. With no `-open…` argument the app opens on Workforce ▸
  Home. With `-seedSampleData`: `-workforceDemo` seeds a demo team (company, board cards, a
  finished run and a finished opportunity scan), `-workforceRosterDemo` a made-up team shaped like
  one mirrored from a Mac (an owner, eleven people, five Claude Code agents with `claudeProfile`), and `-workforceHome|Work|Team|Runs|Setup` opens
  that Workforce area (`-workforceChart` opens Home on iOS; store screenshots use these).
- Device install (phone must be **unlocked**; get the id from `xcrun devicectl list devices`):
  ```bash
  xcodebuild -project PlannerApp.xcodeproj -scheme PlannerApp -configuration Debug \
    -destination 'id=<device UDID>' -derivedDataPath build/device -allowProvisioningUpdates build
  xcrun devicectl device install app --device <id> build/device/Build/Products/Debug-iphoneos/PlannerApp.app
  ```
  Install is an upgrade and keeps the data container. Shortcut:
  `bash ~/.claude/skills/ios-auto-release/scripts/install_on_device.sh`.

## Release (App Store)

- Use the ASC API skills, not the browser: `asc-api-submit` (attach build, submit, verify
  WAITING_FOR_REVIEW) and `app-store-submission` (screenshots/metadata/privacy). The
  project-local `.claude/skills/ios-auto-release` has `upload_binary.sh` + `ci_submit.py`
  (run them with `zsh`; macOS bash 3.2 fails to parse `upload_binary.sh`).
- Build numbers: bump `CURRENT_PROJECT_VERSION` in `project.yml` by one for every upload
  (single integer across versions: 2.2 → 34, 2.3 → 35, 2.4 → 36/37). ASC only enforces
  uniqueness. Commit as `chore: vX.Y build N — submitted for App Store review`.
- Add a `## [X.Y] — date` section at the top of `CHANGELOG.md` first; it becomes What's New.
- Check the version state before uploading: error 90062/90186 ("train closed") means that
  version is already approved, so bump `MARKETING_VERSION`.
- If `xcrun altool` hangs or fails, upload with `xcodebuild -exportArchive` (destination
  upload, manual signing, profile "PlannerApp App Store", `-authenticationKeyPath` …).
  After swapping builds, re-check that the version's attached build is the new one.

## Gotchas

- **Dev builds hit LIVE data.** `PlannerApp.entitlements` pins
  `icloud-container-environment = Production`, so simulator/device Debug builds sync with
  real user data, the same CloudKit env as the App Store app and the Mac.
- **SwiftData model change ⇒ CloudKit schema first.** A field missing from Production makes
  exports fail with CKError partialFailure and wedges the export queue permanently
  (iPhone↔Mac stop syncing). Initialize the Development schema with the **Mac** Debug build
  (`-initCloudKitSchema`, recipe in `../PlannerAppMac/CLAUDE.md`; the simulator path in
  `PlannerApp.swift` fails without an iCloud account), then deploy Dev → Production in the
  CloudKit Console **before shipping** (or add the `CD_<field>` by hand there). All
  properties need defaults or must be optional; relationships optional. Prefer storing small
  extras in `notes` like `MeetingLink`/`AppointmentComments` to avoid schema changes.
- **Diagnose sync** on the Mac store (same cloud data):
  `sqlite3 ~/Library/Application\ Support/default.store "SELECT ZCLOUDKITEVENTTYPE, ZSUCCEEDED, ZERRORCODE FROM ANSCKEVENT ORDER BY ZSTARTEDAT DESC LIMIT 10;"`
  (0 setup, 1 import, 2 export). Cloud is the source of truth: a wedged iPhone mirror is fixed by
  `xcrun devicectl device uninstall app --device <id> com.tertiaryinfotech.plannerapp`, then
  reinstall (a plain install keeps the stale container).
- `ItemRow`'s `detailsRow` is `.accessibilityElement(children: .combine)` with a tap that opens
  the edit form. Buttons or fields inside it get swallowed, so interactive controls go
  outside it (as the "Did this happen?" block does).
- Ordering: always sort through `ManualOrder` (`sortedPinnedFirst` for pinned-first). To-dos
  sort pinned → priority → manual; `setPriority` auto-pins High/Critical.
- Capture-bar edits must go through `PlannerCommand.handle` + `commit` (explicit save for an
  immediate CloudKit export). Add-only drafting created duplicates before v2.2.
