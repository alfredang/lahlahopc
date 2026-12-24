import SwiftUI

// MARK: Team list

struct WFTeamView: View {
    @Environment(Workforce.self) private var workforce
    @State private var editing: WFMember?
    @State private var deleting: WFMember?
    #if os(macOS)
    @State private var importingAgents = false
    #endif

    private var doc: WorkforceDoc { workforce.store.doc }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if doc.members.isEmpty { WFEmptyTeam() }
                group("AI agents", doc.members.filter(\.isAgent))
                group("People", doc.members.filter { !$0.isAgent })
                HStack(spacing: 10) {
                    Button { editing = newMember(.agent) } label: { Label("Add agent", systemImage: "plus") }
                        .llButton(prominent: true)
                        .accessibilityIdentifier("workforce.addAgent")
                    Button { editing = newMember(.human) } label: { Label("Add person", systemImage: "person.badge.plus") }
                        .llButton()
                    #if os(macOS)
                    Button { importingAgents = true } label: { Label("Import Claude Code agents", systemImage: "square.and.arrow.down") }
                        .llButton()
                    #endif
                }
            }
            .padding(18)
        }
        .sheet(item: $editing) { WFMemberEditor(member: $0) }
        #if os(macOS)
        .sheet(isPresented: $importingAgents) { WFClaudeAgentImportView() }
        #endif
        .confirmationDialog("Remove \(deleting?.displayName ?? "this member")?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            titleVisibility: .visible, presenting: deleting) { member in
            Button("Remove", role: .destructive) { workforce.store.deleteMember(member.id) }
        } message: { member in
            let reports = doc.reports(of: member.id).count
            Text(reports == 0 ? "Their cards stay on the board without an assignee."
                 : "Their \(reports) direct report\(reports == 1 ? "" : "s") move up to \(doc.member(member.managerId)?.displayName ?? "the top of the chart").")
        }
    }

    private func newMember(_ kind: WFMemberKind) -> WFMember {
        var member = WFMember()
        member.kind = kind
        member.managerId = kind == .agent ? doc.coordinator?.id : nil
        if kind == .human { member.builtinTools = [] }
        return member
    }

    @ViewBuilder
    private func group(_ title: String, _ members: [WFMember]) -> some View {
        if !members.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                WFHeader(title)
                VStack(spacing: 0) {
                    ForEach(members) { member in
                        row(member)
                        if member.id != members.last?.id { Divider() }
                    }
                }
                .padding(.horizontal, 14)
                .background(Theme.card, in: Theme.cardShape)
            }
        }
    }

    private func row(_ member: WFMember) -> some View {
        HStack(spacing: 12) {
            Button { editing = member } label: {
                HStack(spacing: 12) {
                    WFAvatar(member: member)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(member.displayName).font(.ll(.callout, .semibold))
                            if doc.coordinator?.id == member.id {
                                Text("Coordinator").font(.ll(.caption2, .semibold)).foregroundStyle(Theme.accent)
                                    .padding(.horizontal, 6).padding(.vertical, 2)
                                    .background(Theme.accent.opacity(0.14), in: Capsule())
                            }
                        }
                        Text(subtitle(member)).font(.ll(.caption)).foregroundStyle(Theme.secondaryText).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("workforce.member.\(member.displayName)")
            Toggle("Enabled", isOn: Binding(get: { member.enabled }, set: { on in
                var changed = member
                changed.enabled = on
                try? workforce.store.save(changed)
            }))
            .labelsHidden()
            Menu {
                Button("Edit") { editing = member }
                Button("Duplicate") {
                    var copy = member
                    copy.id = UUID().uuidString.lowercased()
                    copy.name = member.displayName + " copy"
                    copy.schedules = copy.schedules.map { var s = $0; s.id = UUID().uuidString.lowercased(); s.lastRunAt = nil; return s }
                    copy.webhooks = copy.webhooks.map { var w = $0; w.id = UUID().uuidString.lowercased(); return w }
                    try? workforce.store.save(copy)
                }
                if member.isAgent {
                    Button("Make coordinator") { workforce.store.setMeta { $0.coordinatorId = member.id } }
                }
                Divider()
                Button("Remove", role: .destructive) { deleting = member }
            } label: {
                Image(systemName: "ellipsis.circle").foregroundStyle(Theme.secondaryText)
            }
            .menuStyle(.borderlessButton)
            .fixedSize()
            .accessibilityLabel("More for \(member.displayName)")
        }
        .padding(.vertical, 10)
    }

    private func subtitle(_ member: WFMember) -> String {
        var parts: [String] = []
        if !member.role.isEmpty { parts.append(member.role) }
        if member.isAgent {
            parts.append(member.runner == "claude-code" ? "Claude Code" : (member.model.model.isEmpty ? "No model" : member.model.model))
            if !member.schedules.isEmpty { parts.append("\(member.schedules.count) schedule\(member.schedules.count == 1 ? "" : "s")") }
        } else if !member.contact.isEmpty {
            parts.append(member.contact)
        }
        return parts.joined(separator: " · ")
    }
}

// MARK: Org chart

struct WFOrgChartView: View {
    @Environment(Workforce.self) private var workforce
    @State private var editing: WFMember?

    private var doc: WorkforceDoc { workforce.store.doc }

    var body: some View {
        Group {
            if doc.members.isEmpty {
                ScrollView { WFEmptyTeam().padding(18) }
            } else {
                ScrollView([.horizontal, .vertical]) {
                    HStack(alignment: .top, spacing: 28) {
                        ForEach(doc.roots) { WFOrgNode(member: $0, doc: doc, edit: { editing = $0 }) }
                    }
                    .padding(24)
                }
            }
        }
        .safeAreaInset(edge: .bottom) {
            Text("Tap a member to change who they report to.")
                .font(.ll(.caption))
                .foregroundStyle(Theme.faintText)
                .padding(8)
        }
        .sheet(item: $editing) { WFMemberEditor(member: $0) }
    }
}

/// A member's box with its reports laid out beneath it, joined by lines.
private struct WFOrgNode: View {
    var member: WFMember
    var doc: WorkforceDoc
    var edit: (WFMember) -> Void

    private let line = Theme.faintText.opacity(0.55)

    var body: some View {
        let reports = doc.reports(of: member.id)
        VStack(spacing: 0) {
            Button { edit(member) } label: { box }
                .buttonStyle(.plain)
                .accessibilityIdentifier("workforce.chart.\(member.displayName)")
            if !reports.isEmpty {
                Rectangle().fill(line).frame(width: 1.5, height: 16)
                HStack(alignment: .top, spacing: 0) {
                    ForEach(Array(reports.enumerated()), id: \.element.id) { index, report in
                        VStack(spacing: 0) {
                            // The bar across the top reaches from the first report's middle to the last one's.
                            HStack(spacing: 0) {
                                Rectangle().fill(index == 0 ? .clear : line).frame(height: 1.5)
                                Rectangle().fill(index == reports.count - 1 ? .clear : line).frame(height: 1.5)
                            }
                            Rectangle().fill(line).frame(width: 1.5, height: 16)
                            WFOrgNode(member: report, doc: doc, edit: edit).padding(.horizontal, 8)
                        }
                    }
                }
            }
        }
        .fixedSize()
    }

    private var box: some View {
        VStack(spacing: 4) {
            WFAvatar(member: member, size: 30)
            Text(member.displayName).font(.ll(.callout, .semibold)).lineLimit(1)
            if !member.role.isEmpty {
                Text(member.role).font(.ll(.caption)).foregroundStyle(Theme.secondaryText).lineLimit(1)
            }
            Text(member.isAgent ? (member.runner == "claude-code" ? "Claude Code" : member.model.model) : "Human")
                .font(.ll(.caption2))
                .foregroundStyle(Theme.faintText)
                .lineLimit(1)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(minWidth: 118, maxWidth: 170)
        .background(Theme.card, in: Theme.rowShape)
        .overlay(Theme.rowShape.strokeBorder(doc.coordinator?.id == member.id ? Theme.accent : Theme.faintText.opacity(0.25),
                                             lineWidth: doc.coordinator?.id == member.id ? 1.5 : 1))
        .opacity(member.enabled ? 1 : 0.5)
        .contentShape(Rectangle())
    }
}

// MARK: Member editor

struct WFMemberEditor: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    @State var member: WFMember
    @State private var problem = ""
    @State private var models: [String] = []
    @State private var loadingModels = false
    @State private var modelNote = ""
    @State private var editingSchedule: WFSchedule?
    @State private var editingWebhook: WFWebhook?
    @State private var asking = false

    private var doc: WorkforceDoc { workforce.store.doc }
    private var isNew: Bool { doc.member(member.id) == nil }
    private var provider: WFProvider { WFProvider(rawValue: member.model.provider) ?? .anthropic }

    var body: some View {
        NavigationStack {
            Form {
                identity
                if member.isAgent {
                    instructions
                    model
                    tools
                    skills
                    schedules
                    webhooks
                } else {
                    Section("Contact") {
                        TextField("Email or phone", text: $member.contact).wfPlainInput()
                    }
                }
                if !problem.isEmpty {
                    Section { Text(problem).foregroundStyle(Theme.calendarMissed) }
                }
            }
            .formStyle(.grouped)
            .navigationTitle(isNew ? (member.isAgent ? "New agent" : "New person") : member.displayName)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save)
                        .disabled(member.name.trimmingCharacters(in: .whitespaces).isEmpty)
                        .accessibilityIdentifier("workforce.member.save")
                }
            }
            .sheet(item: $editingSchedule) { schedule in
                WFScheduleEditor(schedule: schedule) { saved in
                    if let saved {
                        if let index = member.schedules.firstIndex(where: { $0.id == saved.id }) { member.schedules[index] = saved }
                        else { member.schedules.append(saved) }
                    } else {
                        member.schedules.removeAll { $0.id == schedule.id }
                    }
                }
            }
            .sheet(item: $editingWebhook) { hook in
                WFWebhookEditor(hook: hook) { saved in
                    if let saved {
                        if let index = member.webhooks.firstIndex(where: { $0.id == saved.id }) { member.webhooks[index] = saved }
                        else { member.webhooks.append(saved) }
                    } else {
                        member.webhooks.removeAll { $0.id == hook.id }
                    }
                }
            }
            .sheet(isPresented: $asking) { WFAskView(member: member) }
        }
        .wfSheetSize(width: 560, height: 680)
    }

    private var identity: some View {
        Section("Identity") {
            TextField("Name", text: $member.name).accessibilityIdentifier("workforce.member.name")
            TextField("Role", text: $member.role, prompt: Text("e.g. Head of Marketing")).accessibilityIdentifier("workforce.member.role")
            Picker("Type", selection: $member.kind) {
                ForEach(WFMemberKind.allCases) { Text($0.title).tag($0) }
            }
            Picker("Reports to", selection: Binding(get: { member.managerId ?? "" }, set: { member.managerId = $0.isEmpty ? nil : $0 })) {
                Text("No one (top of the chart)").tag("")
                let below = doc.descendants(of: member.id)
                ForEach(doc.members.filter { $0.id != member.id && !below.contains($0.id) }) { Text(WorkforceEngine.label($0)).tag($0.id) }
            }
            .accessibilityIdentifier("workforce.member.manager")
            Toggle("Enabled", isOn: $member.enabled)
            if member.isAgent, !isNew {
                Button { asking = true } label: { Label("Ask \(member.displayName) something", systemImage: "bubble.left.and.text.bubble.right") }
            }
        }
    }

    private var instructions: some View {
        Section {
            TextField("What this agent does, how it should work and what it must not do.", text: $member.systemPrompt, axis: .vertical)
                .lineLimit(5...18)
                .accessibilityIdentifier("workforce.member.prompt")
            if let linked = member.extra["claudeAgent"]?.stringValue, member.systemPrompt.isEmpty {
                Label("Uses the instructions in the Claude Code agent file \(linked).md on the Mac.", systemImage: "link")
                    .font(.ll(.footnote))
                    .foregroundStyle(Theme.secondaryText)
            }
        } header: { Text("Instructions (system prompt)") }
    }

    private var model: some View {
        Section {
            #if os(macOS)
            Picker("Runs on", selection: $member.runner) {
                Text("A model API (your key)").tag("api")
                Text("Claude Code on this Mac (your Claude plan)").tag("claude-code")
            }
            #else
            if member.runner == "claude-code" {
                Label("This agent runs on Claude Code on the Mac.", systemImage: "desktopcomputer")
                    .font(.ll(.footnote))
                    .foregroundStyle(Theme.secondaryText)
            }
            #endif
            Picker("Provider", selection: Binding(get: { provider }, set: { choice in
                member.model.provider = choice.rawValue
                member.model.model = choice.builtInModels.first ?? ""
                if choice != .anthropic { member.model.effort = "" }
                models = []
                modelNote = ""
            })) {
                ForEach(WFProvider.allCases) { Text($0.title).tag($0) }
            }
            .accessibilityIdentifier("workforce.member.provider")
            let choices = Array(Set(provider.builtInModels + models)).sorted()
            if !choices.isEmpty {
                Picker("Model", selection: $member.model.model) {
                    if !choices.contains(member.model.model) { Text(member.model.model.isEmpty ? "Choose…" : member.model.model).tag(member.model.model) }
                    ForEach(choices, id: \.self) { Text($0).tag($0) }
                }
            }
            TextField("Model id", text: $member.model.model, prompt: Text("Type a model id")).wfPlainInput()
            HStack {
                Button(loadingModels ? "Loading…" : "Load models from \(provider.title)") { loadModels() }
                    .disabled(loadingModels)
                if !modelNote.isEmpty { Text(modelNote).font(.ll(.caption)).foregroundStyle(Theme.secondaryText) }
            }
            if provider == .anthropic {
                Picker("Effort", selection: $member.model.effort) {
                    ForEach(WFProvider.efforts, id: \.self) { Text($0.isEmpty ? "Model default" : $0).tag($0) }
                }
            }
        } header: { Text("Model") } footer: {
            if provider == .anthropic, member.model.model == "claude-opus-5-6" || member.model.model == "claude-fable-5-2" {
                Text("This Claude model needs 30-day data retention on your Anthropic account.")
            }
        }
    }

    private var tools: some View {
        Section {
            Toggle("Planner (read to-dos and appointments, add new ones)", isOn: builtin("planner"))
            Toggle("Team board (list, add and update cards)", isOn: builtin("board"))
            ForEach(doc.connectors) { connector in
                Toggle(isOn: Binding(get: { member.connectorIds.contains(connector.id) }, set: { on in
                    member.connectorIds.removeAll { $0 == connector.id }
                    if on { member.connectorIds.append(connector.id) }
                })) {
                    VStack(alignment: .leading) {
                        Text(connector.name)
                        Text(connector.enabled ? "MCP connector" : "MCP connector (off)").font(.ll(.caption)).foregroundStyle(Theme.secondaryText)
                    }
                }
            }
        } header: { Text("Tools") } footer: {
            Text(doc.connectors.isEmpty ? "Add MCP connectors in Settings ▸ Connectors to plug in more tools." : "Connectors are managed in Settings ▸ Connectors.")
        }
    }

    private func builtin(_ name: String) -> Binding<Bool> {
        Binding(get: { member.builtinTools.contains(name) }, set: { on in
            member.builtinTools.removeAll { $0 == name }
            if on { member.builtinTools.append(name) }
        })
    }

    private var skills: some View {
        Section {
            ForEach(doc.skills) { skill in
                Toggle(isOn: Binding(get: { member.skillIds.contains(skill.id) }, set: { on in
                    member.skillIds.removeAll { $0 == skill.id }
                    if on { member.skillIds.append(skill.id) }
                })) {
                    VStack(alignment: .leading) {
                        Text(skill.name)
                        if !skill.description.isEmpty { Text(skill.description).font(.ll(.caption)).foregroundStyle(Theme.secondaryText) }
                    }
                }
            }
            if doc.skills.isEmpty {
                Text("No skills yet. Add reusable instructions in Settings ▸ Skills.").foregroundStyle(Theme.secondaryText)
            }
        } header: { Text("Skills") }
    }

    private var schedules: some View {
        Section {
            ForEach(member.schedules) { schedule in
                Button { editingSchedule = schedule } label: {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(schedule.name.isEmpty ? "Schedule" : schedule.name).foregroundStyle(.primary)
                            Text(schedule.summary).font(.ll(.caption)).foregroundStyle(Theme.secondaryText)
                        }
                        Spacer()
                        if !schedule.enabled { Text("Off").font(.ll(.caption)).foregroundStyle(Theme.faintText) }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            Button { editingSchedule = WFSchedule() } label: { Label("Add schedule", systemImage: "plus") }
                .accessibilityIdentifier("workforce.member.addSchedule")
        } header: { Text("Schedules") } footer: {
            Text("Schedules fire on a device with “Run agents on this device” on, while the app is open.")
        }
    }

    private var webhooks: some View {
        Section {
            ForEach(member.webhooks) { hook in
                Button { editingWebhook = hook } label: {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(hook.name.isEmpty ? "Webhook" : hook.name).foregroundStyle(.primary)
                            Text(hook.direction == .out ? "Outgoing · \(hook.url)" : "Incoming · starts a run").font(.ll(.caption)).foregroundStyle(Theme.secondaryText).lineLimit(1)
                        }
                        Spacer()
                        if !hook.enabled { Text("Off").font(.ll(.caption)).foregroundStyle(Theme.faintText) }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            Button { editingWebhook = WFWebhook() } label: { Label("Add webhook", systemImage: "plus") }
        } header: { Text("Webhooks") }
    }

    private func loadModels() {
        let key = workforce.store.secrets.secret(WFSecretKey.provider(provider))
        guard !key.isEmpty else {
            modelNote = "Add a \(provider.title) API key in Settings first."
            return
        }
        loadingModels = true
        modelNote = ""
        let chosen = provider
        let base = workforce.store.settings.baseURL(chosen)
        Task {
            do {
                models = try await WFProviderClient.models(provider: chosen, baseURL: base, apiKey: key, http: workforce.engine.http)
                modelNote = "\(models.count) models"
            } catch {
                modelNote = WorkforceEngine.text(of: error)
            }
            loadingModels = false
        }
    }

    private func save() {
        member.name = member.name.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try workforce.store.save(member)
            dismiss()
        } catch {
            problem = WorkforceEngine.text(of: error)
        }
    }
}

/// Ask one agent something directly and read its answer.
struct WFAskView: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    var member: WFMember
    @State private var question = ""
    @State private var runID: String?
    @State private var showingConsent = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    TextField("Ask \(member.displayName)…", text: $question, axis: .vertical)
                        .lineLimit(2...8)
                        .textFieldStyle(.plain)
                        .cardSurface()
                    Button(action: ask) { Label("Ask", systemImage: "paperplane.fill") }
                        .llButton(prominent: true)
                        .disabled(question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    if let runID, let run = workforce.store.run(runID) { WFRunBody(run: run, depth: 0) }
                }
                .padding(18)
            }
            .background(Theme.bg)
            .navigationTitle(member.displayName)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
            .sheet(isPresented: $showingConsent) { WFConsentSheet(onAgree: ask) }
        }
        .wfSheetSize()
    }

    private func ask() {
        guard workforce.store.settings.consented else {
            showingConsent = true
            return
        }
        let current = workforce.store.doc.member(member.id) ?? member
        runID = workforce.engine.start(current, input: question.trimmingCharacters(in: .whitespacesAndNewlines), origin: "chat")
        question = ""
    }
}

// MARK: Schedule and webhook editors

struct WFScheduleEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State var schedule: WFSchedule
    /// Called with the saved schedule, or nil to delete it.
    var done: (WFSchedule?) -> Void

    private static let days = [(1, "Mon"), (2, "Tue"), (3, "Wed"), (4, "Thu"), (5, "Fri"), (6, "Sat"), (7, "Sun")]

    var body: some View {
        NavigationStack {
            Form {
                Section("Schedule") {
                    TextField("Name", text: $schedule.name, prompt: Text("e.g. Morning brief"))
                    Toggle("Enabled", isOn: $schedule.enabled)
                    Picker("Repeats", selection: $schedule.kind) {
                        ForEach(WFSchedule.Kind.allCases) { Text($0.title).tag($0) }
                    }
                    switch schedule.kind {
                    case .interval:
                        Stepper("Every \(schedule.everyMinutes) minutes", value: $schedule.everyMinutes, in: 5...10_080, step: schedule.everyMinutes < 60 ? 5 : 30)
                    case .daily:
                        TextField("Time (HH:mm)", text: $schedule.time).wfPlainInput()
                    case .weekly:
                        TextField("Time (HH:mm)", text: $schedule.time).wfPlainInput()
                        HStack(spacing: 6) {
                            ForEach(WFScheduleEditor.days, id: \.0) { day in
                                let on = schedule.weekdays.contains(day.0)
                                Button(day.1) {
                                    if on { schedule.weekdays.removeAll { $0 == day.0 } } else { schedule.weekdays.append(day.0) }
                                    schedule.weekdays.sort()
                                }
                                .buttonStyle(.plain)
                                .font(.ll(.caption, .semibold))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 6)
                                .background(on ? Theme.accent : Theme.secondaryText.opacity(0.14), in: Capsule())
                                .foregroundStyle(on ? .white : .primary)
                            }
                        }
                    case .cron:
                        TextField("Cron (minute hour day month weekday)", text: $schedule.cron, prompt: Text("0 9 * * 1-5")).wfPlainInput()
                    }
                    if let problem = WFScheduleMath.problem(schedule) {
                        Text(problem).font(.ll(.footnote)).foregroundStyle(Theme.calendarMissed)
                    } else if let next = WFScheduleMath.nextRun(schedule, after: Date()) {
                        Text("Next: \(next.formatted(date: .complete, time: .shortened))").font(.ll(.footnote)).foregroundStyle(Theme.secondaryText)
                    }
                }
                Section("What the agent is asked to do") {
                    TextField("e.g. Check my calendar for tomorrow and list anything I need to prepare.", text: $schedule.prompt, axis: .vertical)
                        .lineLimit(3...10)
                }
                Section { Button("Delete schedule", role: .destructive) { done(nil); dismiss() } }
            }
            .formStyle(.grouped)
            .navigationTitle("Schedule")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { done(schedule); dismiss() }
                        .disabled(WFScheduleMath.problem(schedule) != nil || schedule.prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .wfSheetSize(width: 480, height: 520)
    }
}

struct WFWebhookEditor: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    @State var hook: WFWebhook
    var done: (WFWebhook?) -> Void
    @State private var secret = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Webhook") {
                    TextField("Name", text: $hook.name, prompt: Text("e.g. Tell Slack"))
                    Toggle("Enabled", isOn: $hook.enabled)
                    Picker("Direction", selection: $hook.direction) {
                        ForEach(WFWebhook.Direction.allCases) { Text($0.title).tag($0) }
                    }
                }
                if hook.direction == .out {
                    Section {
                        TextField("https://…", text: $hook.url).wfPlainInput()
                        ForEach(WFWebhook.allEvents, id: \.self) { event in
                            Toggle(event == "run.succeeded" ? "When a run succeeds" : "When a run fails", isOn: Binding(get: { hook.events.contains(event) }, set: { on in
                                hook.events.removeAll { $0 == event }
                                if on { hook.events.append(event) }
                            }))
                        }
                        if !hook.url.isEmpty, !WFWebhook.isAllowedURL(hook.url) {
                            Text("The address must start with https://.").font(.ll(.footnote)).foregroundStyle(Theme.calendarMissed)
                        }
                    } header: { Text("Send to") } footer: {
                        Text("When this agent finishes a task it posts the result here as JSON. With a secret, each post is signed in the X-LahLah-Signature header (HMAC-SHA256).")
                    }
                } else {
                    Section {
                        TextField("Instructions put before the incoming message", text: $hook.prompt, axis: .vertical).lineLimit(2...8)
                        #if os(macOS)
                        let address = "http://127.0.0.1:\(workforce.store.settings.webhookPort)/hooks/\(hook.id)"
                        LabeledContent("POST to") { Text(address).font(.ll(.caption)).textSelection(.enabled) }
                        if !workforce.store.settings.webhookListenerOn {
                            Text("Turn on incoming webhooks in Settings ▸ This device.").font(.ll(.footnote)).foregroundStyle(Theme.secondaryText)
                        }
                        #else
                        Text("Incoming webhooks are received by the Mac and Windows apps. This one is kept with the team and works there.")
                            .font(.ll(.footnote))
                            .foregroundStyle(Theme.secondaryText)
                        #endif
                    } header: { Text("Start a run") } footer: {
                        Text("A request must carry the secret as “Authorization: Bearer <secret>”. A webhook without a secret is refused.")
                    }
                }
                Section {
                    SecureField("Secret", text: $secret)
                } footer: { Text("Kept in this device's Keychain. It is not part of the team file and does not sync.") }
                Section { Button("Delete webhook", role: .destructive) { workforce.store.secrets.setSecret("", for: WFSecretKey.webhook(hook.id)); done(nil); dismiss() } }
            }
            .formStyle(.grouped)
            .navigationTitle("Webhook")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        workforce.store.secrets.setSecret(secret, for: WFSecretKey.webhook(hook.id))
                        done(hook)
                        dismiss()
                    }
                    .disabled(hook.direction == .out && !WFWebhook.isAllowedURL(hook.url))
                }
            }
            .onAppear { secret = workforce.store.secrets.secret(WFSecretKey.webhook(hook.id)) }
        }
        .wfSheetSize(width: 480, height: 520)
    }
}
