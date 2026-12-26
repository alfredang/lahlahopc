import SwiftUI

/// The Workforce area: give the team work, see the team and its org chart, read past runs, and
/// set up connectors, skills and model providers. Shared by the iPhone, iPad and Mac apps.
/// On the iPhone and iPad it is the app's home page and opens on Home, which holds the org chart.
struct WorkforceHomeView: View {
    enum Area: String, CaseIterable, Identifiable {
        case home, work, team, chart, runs, setup
        var id: String { rawValue }
        var title: String {
            switch self {
            case .home: return "Home"
            case .work: return "Work"
            case .team: return "Team"
            case .chart: return "Org chart"
            case .runs: return "Runs"
            case .setup: return "Settings"
            }
        }

        /// The areas in the picker. Home carries the org chart on the phone and iPad; the Mac keeps
        /// Org chart as its own area.
        static var shown: [Area] {
            #if os(iOS)
            [.home, .work, .team, .runs, .setup]
            #else
            [.work, .team, .chart, .runs, .setup]
            #endif
        }
    }

    @State private var workforce = Workforce.shared
    @State private var area: Area

    init() {
        var start = Area.shown[0]
        #if DEBUG
        for candidate in Area.allCases where CommandLine.arguments.contains("-workforce\(candidate.rawValue.capitalized)") {
            // An area this device does not show opens the first one (the chart is on Home).
            start = Area.shown.contains(candidate) ? candidate : Area.shown[0]
        }
        #endif
        _area = State(initialValue: start)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Area", selection: $area) {
                    ForEach(Area.shown) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .accessibilityIdentifier("workforce.areas")
                Divider()
                switch area {
                case .home:
                    #if os(iOS)
                    WFHomeView(showTeam: { area = .team })
                    #else
                    WFWorkView()
                    #endif
                case .work: WFWorkView()
                case .team: WFTeamView()
                case .chart: WFOrgChartView()
                case .runs: WFRunsView()
                case .setup: WFSetupView()
                }
            }
            .background(Theme.bg)
            .navigationTitle("Workforce")
            .navigationDestination(for: WFRunLink.self) { WFRunDetailView(runID: $0.id) }
            #if os(iOS)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { AppMoreMenu() }
            }
            #endif
        }
        .environment(workforce)
    }
}

struct WFRunLink: Hashable { var id: String }

// MARK: Small shared pieces

struct WFHeader: View {
    var title: String
    init(_ title: String) { self.title = title }
    var body: some View {
        Text(title.uppercased())
            .font(.ll(.caption, .semibold))
            .foregroundStyle(Theme.secondaryText)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension View {
    /// Sheets need a size of their own on the Mac.
    func wfSheetSize(width: CGFloat = 520, height: CGFloat = 600) -> some View {
        #if os(macOS)
        frame(minWidth: width, idealWidth: width, minHeight: height, idealHeight: height)
        #else
        self
        #endif
    }

    /// Text boxes for names, ids and addresses: no capitals, no autocorrect.
    func wfPlainInput() -> some View {
        #if os(iOS)
        textInputAutocapitalization(.never).autocorrectionDisabled()
        #else
        autocorrectionDisabled()
        #endif
    }
}

struct WFAvatar: View {
    var member: WFMember
    var size: CGFloat = 34

    var body: some View {
        ZStack {
            Circle().fill(member.isAgent ? Theme.accent.opacity(0.18) : Theme.secondaryText.opacity(0.16))
            if member.isAgent {
                Text(member.initials).font(.ll(size: size * 0.38, weight: .bold)).foregroundStyle(Theme.accent)
            } else {
                Image(systemName: "person.fill").font(.system(size: size * 0.42)).foregroundStyle(Theme.secondaryText)
            }
        }
        .frame(width: size, height: size)
        .opacity(member.enabled ? 1 : 0.45)
        .accessibilityHidden(true)
    }
}

extension WFCardStatus {
    var color: Color {
        switch self {
        case .triage: return Theme.secondaryText
        case .todo: return .blue
        case .running: return Theme.accent
        case .blocked: return Theme.calendarMissed
        case .review: return .purple
        case .done: return .green
        }
    }
}

/// The one-time notice before any task is sent to a model provider.
struct WFConsentSheet: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    var onAgree: () -> Void = {}

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Label("Before your agents start", systemImage: "hand.raised.fill")
                .font(.ll(.title3, .bold))
            Text(WorkforceEngine.consentText)
                .foregroundStyle(Theme.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
            Text("The provider's own terms and privacy policy apply to what you send. You can withdraw this in Workforce ▸ Settings.")
                .font(.ll(.footnote))
                .foregroundStyle(Theme.faintText)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            HStack {
                Button("Not now") { dismiss() }.llButton()
                Spacer()
                Button("Agree") {
                    workforce.store.settings.consented = true
                    dismiss()
                    onAgree()
                }
                .llButton(prominent: true)
                .accessibilityIdentifier("workforce.consent.agree")
            }
        }
        .padding(24)
        .presentationDetents([.medium])
        .wfSheetSize(width: 440, height: 300)
    }
}

// MARK: Work

struct WFWorkView: View {
    @Environment(Workforce.self) private var workforce
    @State private var task = ""
    @State private var target = ""
    @State private var showingConsent = false
    @State private var editingCard: WFCard?
    @State private var openRun: WFRunLink?
    @FocusState private var composing: Bool

    private var doc: WorkforceDoc { workforce.store.doc }
    private var agents: [WFMember] { doc.members.filter { $0.isAgent && $0.enabled } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if doc.members.isEmpty {
                    WFEmptyTeam()
                } else {
                    modePicker
                    composer
                    if doc.mode == .kanban { board } else { latestRuns }
                }
            }
            .padding(18)
        }
        .sheet(isPresented: $showingConsent) { WFConsentSheet(onAgree: send) }
        .sheet(item: $editingCard) { WFCardEditor(card: $0) }
        .navigationDestination(item: $openRun) { WFRunDetailView(runID: $0.id) }
    }

    private var modePicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            WFHeader("How the team works")
            Picker("Mode", selection: Binding(get: { doc.mode }, set: { mode in workforce.store.setMeta { $0.mode = mode } })) {
                ForEach(WFMode.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .accessibilityIdentifier("workforce.mode")
            Text(doc.mode.blurb)
                .font(.ll(.footnote))
                .foregroundStyle(Theme.secondaryText)
        }
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField("What should the team do?", text: $task, axis: .vertical)
                .lineLimit(2...8)
                .textFieldStyle(.plain)
                .focused($composing)
                .accessibilityIdentifier("workforce.composer")
            HStack(spacing: 10) {
                switch doc.mode {
                case .hub:
                    Label(doc.coordinator.map { "Goes to \($0.displayName)" } ?? "Add an AI agent first", systemImage: "arrow.turn.down.right")
                        .font(.ll(.footnote))
                        .foregroundStyle(Theme.secondaryText)
                case .a2a:
                    Picker("To", selection: $target) {
                        Text(doc.coordinator.map { "\($0.displayName) (coordinator)" } ?? "Coordinator").tag("")
                        ForEach(agents.filter { $0.id != doc.coordinator?.id }) { Text($0.displayName).tag($0.id) }
                    }
                    .fixedSize()
                case .kanban:
                    Picker("Assign to", selection: $target) {
                        Text("Triage (coordinator decides)").tag("")
                        ForEach(doc.members.filter(\.enabled)) { Text($0.displayName).tag($0.id) }
                    }
                    .fixedSize()
                }
                Spacer(minLength: 0)
                Button(action: send) {
                    Label(doc.mode == .kanban ? "Add card" : "Send", systemImage: doc.mode == .kanban ? "plus" : "paperplane.fill")
                }
                .llButton(prominent: true)
                .disabled(task.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || (doc.mode != .kanban && doc.coordinator == nil))
                .accessibilityIdentifier("workforce.send")
            }
        }
        .cardSurface()
    }

    private func send() {
        let text = task.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        // A card can wait on the board; a run needs the notice agreed first.
        if doc.mode != .kanban, !workforce.store.settings.consented {
            showingConsent = true
            return
        }
        let runID = workforce.engine.submit(text, to: target.isEmpty ? nil : target)
        task = ""
        composing = false
        if let runID { openRun = WFRunLink(id: runID) }
    }

    private var latestRuns: some View {
        VStack(alignment: .leading, spacing: 8) {
            WFHeader("Latest runs")
            let runs = Array(workforce.store.topLevelRuns.prefix(8))
            if runs.isEmpty {
                Text("Nothing has run yet. Give the team a task above.")
                    .font(.ll(.callout))
                    .foregroundStyle(Theme.secondaryText)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .cardSurface()
            } else {
                VStack(spacing: 0) {
                    ForEach(runs) { run in
                        NavigationLink(value: WFRunLink(id: run.id)) { WFRunRow(run: run) }
                            .buttonStyle(.plain)
                        if run.id != runs.last?.id { Divider() }
                    }
                }
                .padding(.horizontal, 14)
                .background(Theme.card, in: Theme.cardShape)
            }
        }
    }

    private var board: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                WFHeader("Board")
                if !workforce.store.settings.runsAgentsHere {
                    Text("Agents run on your Mac")
                        .font(.ll(.caption))
                        .foregroundStyle(Theme.faintText)
                        .fixedSize()
                }
            }
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    ForEach(WFCardStatus.allCases) { status in
                        let cards = doc.cards.filter { $0.status == status }.sorted { $0.updatedAt > $1.updatedAt }
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(spacing: 6) {
                                Circle().fill(status.color).frame(width: 8, height: 8)
                                Text(status.title).font(.ll(.subheadline, .semibold))
                                Text("\(cards.count)").font(.ll(.caption)).foregroundStyle(Theme.faintText)
                                Spacer(minLength: 0)
                            }
                            ForEach(cards) { card in
                                Button { editingCard = card } label: { WFCardTile(card: card, doc: doc) }
                                    .buttonStyle(.plain)
                            }
                            if cards.isEmpty {
                                Text("No cards")
                                    .font(.ll(.caption))
                                    .foregroundStyle(Theme.faintText)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .padding(.vertical, 6)
                            }
                        }
                        .frame(width: 230, alignment: .topLeading)
                        .padding(12)
                        .background(Theme.card.opacity(0.6), in: Theme.rowShape)
                        .accessibilityIdentifier("workforce.column.\(status.rawValue)")
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
    }
}

struct WFEmptyTeam: View {
    @Environment(Workforce.self) private var workforce

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("Build your team", systemImage: "person.3.fill")
                .font(.ll(.title3, .bold))
            Text("A team is AI agents, with or without people, each with a role, a soul, instructions, a model, tools and a manager. Start with a company team (a chief of staff with strategy, market research, product and customer service) and change it to fit your company.")
                .foregroundStyle(Theme.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
            Button {
                workforce.store.createStarterTeam(withOwner: true)
            } label: {
                Label("People and AI agents", systemImage: "sparkles")
            }
            .llButton(prominent: true)
            .accessibilityIdentifier("workforce.starter")
            Button {
                workforce.store.createStarterTeam(withOwner: false)
            } label: {
                Label("AI agents only", systemImage: "cpu")
            }
            .llButton()
            .accessibilityIdentifier("workforce.starter.ai")
            Button {
                workforce.loadSampleCompany()
            } label: {
                Label("Load a sample company", systemImage: "birthday.cake")
            }
            .llButton()
            .accessibilityIdentifier("workforce.starter.sample")
            Text("The sample is Sunrise Bakes, a home bakery: a team, a skill, a connector, a board and a few planner items to learn with. To start from scratch, add members yourself with Add agent and Add person.")
                .font(.ll(.footnote))
                .foregroundStyle(Theme.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardSurface()
    }
}

struct WFCardTile: View {
    var card: WFCard
    var doc: WorkforceDoc

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(card.title.isEmpty ? "Untitled" : card.title)
                .font(.ll(.callout, .medium))
                .multilineTextAlignment(.leading)
                .lineLimit(3)
            HStack(spacing: 6) {
                if let assignee = doc.member(card.assigneeId) {
                    WFAvatar(member: assignee, size: 18)
                    Text(assignee.displayName).font(.ll(.caption)).foregroundStyle(Theme.secondaryText)
                } else {
                    Text("Unassigned").font(.ll(.caption)).foregroundStyle(Theme.faintText)
                }
                Spacer(minLength: 0)
                if card.status == .running { ProgressView().controlSize(.mini) }
                if !card.comments.isEmpty {
                    Label("\(card.comments.count)", systemImage: "bubble.left").font(.ll(.caption2)).foregroundStyle(Theme.faintText)
                }
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.bg, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .contentShape(Rectangle())
    }
}

/// A board card: read the result, move it, reassign it, comment, or delete it.
struct WFCardEditor: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    @State var card: WFCard
    @State private var comment = ""
    @State private var confirmingDelete = false

    private var doc: WorkforceDoc { workforce.store.doc }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section("Card") {
                        TextField("Title", text: $card.title)
                        TextField("What needs doing", text: $card.detail, axis: .vertical).lineLimit(2...10)
                        Picker("Status", selection: $card.status) {
                            ForEach(WFCardStatus.allCases) { Text($0.title).tag($0) }
                        }
                        Picker("Assigned to", selection: Binding(get: { card.assigneeId ?? "" }, set: { card.assigneeId = $0.isEmpty ? nil : $0 })) {
                            Text("No one").tag("")
                            ForEach(doc.members) { Text(WorkforceEngine.label($0)).tag($0.id) }
                        }
                    }
                    if !card.result.isEmpty {
                        Section("Result") {
                            Text(card.result).textSelection(.enabled)
                            if card.status == .review {
                                Button {
                                    card.status = .done
                                    save()
                                } label: { Label("Approve and mark done", systemImage: "checkmark.circle.fill") }
                            }
                        }
                    }
                    Section("Comments") {
                        ForEach(Array(card.comments.enumerated()), id: \.offset) { _, entry in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(entry.by == "admin" ? "You" : (doc.member(entry.by)?.displayName ?? "Someone"))
                                    .font(.ll(.caption, .semibold))
                                    .foregroundStyle(Theme.secondaryText)
                                Text(entry.text).textSelection(.enabled)
                            }
                        }
                        HStack {
                            TextField("Add a comment", text: $comment, axis: .vertical)
                            Button("Post") {
                                card.comments.append(WFComment(text: comment.trimmingCharacters(in: .whitespacesAndNewlines)))
                                comment = ""
                            }
                            .disabled(comment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        }
                    }
                    Section {
                        Button("Delete card", role: .destructive) { confirmingDelete = true }
                    }
                }
                .listRowBackground(Theme.card)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .formStyle(.grouped)
            .navigationTitle("Card \(card.id8)")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save) }
            }
            .confirmationDialog("Delete this card?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                Button("Delete", role: .destructive) {
                    workforce.store.deleteCard(card.id)
                    dismiss()
                }
            }
        }
        .wfSheetSize()
    }

    private func save() {
        if card.status != .running { card.runningOn = "" }
        workforce.store.save(card)
        dismiss()
    }
}

// MARK: Runs

struct WFRunRow: View {
    var run: WFRun

    var body: some View {
        HStack(spacing: 10) {
            Group {
                switch run.status {
                case .running: ProgressView().controlSize(.small)
                case .succeeded: Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                case .failed: Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.calendarMissed)
                }
            }
            .frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text(run.input.split(separator: "\n").first.map(String.init) ?? "Run")
                    .font(.ll(.callout, .medium))
                    .lineLimit(1)
                Text("\(run.memberName) · \(run.origin) · \(run.startedAt.formatted(date: .abbreviated, time: .shortened))")
                    .font(.ll(.caption))
                    .foregroundStyle(Theme.secondaryText)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.faintText)
        }
        .padding(.vertical, 10)
        .contentShape(Rectangle())
    }
}

struct WFRunsView: View {
    @Environment(Workforce.self) private var workforce
    @State private var confirmingClear = false

    var body: some View {
        let runs = workforce.store.topLevelRuns
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if runs.isEmpty {
                    Text("Runs appear here: every task, scheduled job, webhook and board card an agent has worked on, with each step it took.")
                        .foregroundStyle(Theme.secondaryText)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .cardSurface()
                } else {
                    HStack {
                        WFHeader("History on this device")
                        Button("Clear") { confirmingClear = true }.font(.ll(.caption))
                    }
                    VStack(spacing: 0) {
                        ForEach(runs) { run in
                            NavigationLink(value: WFRunLink(id: run.id)) { WFRunRow(run: run) }.buttonStyle(.plain)
                            if run.id != runs.last?.id { Divider() }
                        }
                    }
                    .padding(.horizontal, 14)
                    .background(Theme.card, in: Theme.cardShape)
                }
            }
            .padding(18)
        }
        .confirmationDialog("Clear the run history on this device?", isPresented: $confirmingClear, titleVisibility: .visible) {
            Button("Clear history", role: .destructive) { workforce.store.clearRuns() }
        }
    }
}

struct WFRunDetailView: View {
    @Environment(Workforce.self) private var workforce
    var runID: String
    @State private var reporting = false

    var body: some View {
        ScrollView {
            if let run = workforce.store.run(runID) {
                VStack(alignment: .leading, spacing: 16) {
                    WFRunBody(run: run, depth: 0)
                    if run.status != .running {
                        Button { reporting = true } label: {
                            Label("Report a problem with this answer", systemImage: "flag")
                        }
                        .llButton()
                        .accessibilityIdentifier("workforce.report")
                    } else if workforce.engine.isActive(run.id) {
                        Button(role: .destructive) { workforce.engine.stop(run.id) } label: { Label("Stop", systemImage: "stop.fill") }
                            .llButton()
                    }
                }
                .padding(18)
                .sheet(isPresented: $reporting) {
                    FeedbackView(title: "Problem with an AI answer (run \(run.id8))",
                                 message: "Agent: \(run.memberName)\nWhat was wrong: ")
                        .wfSheetSize()
                }
            } else {
                Text("This run is no longer in the history.").foregroundStyle(Theme.secondaryText).padding(18)
            }
        }
        .background(Theme.bg)
        .navigationTitle("Run")
    }
}

/// One run with its steps, and the runs it handed work to nested under it.
struct WFRunBody: View {
    @Environment(Workforce.self) private var workforce
    var run: WFRun
    var depth: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                switch run.status {
                case .running: ProgressView().controlSize(.small)
                case .succeeded: Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                case .failed: Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.calendarMissed)
                }
                Text(run.memberName).font(.ll(.headline))
                Text(run.origin).font(.ll(.caption)).foregroundStyle(Theme.secondaryText)
                Spacer(minLength: 0)
                Text(run.startedAt.formatted(date: .omitted, time: .shortened)).font(.ll(.caption)).foregroundStyle(Theme.faintText)
            }
            block("Task", run.input)
            if run.status == .failed {
                block("Could not finish", run.error, tint: Theme.calendarMissed)
            }
            if !run.output.isEmpty { block(run.status == .running ? "So far" : "Answer", run.output) }
            if !run.steps.isEmpty {
                DisclosureGroup("Steps (\(run.steps.count))") {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(run.steps.enumerated()), id: \.offset) { _, step in
                            VStack(alignment: .leading, spacing: 2) {
                                Label(step.title, systemImage: step.kind == .tool ? "wrench.and.screwdriver" : step.kind == .handoff ? "arrowshape.turn.up.right" : "info.circle")
                                    .font(.ll(.footnote, .semibold))
                                Text(step.detail).font(.ll(.caption)).foregroundStyle(Theme.secondaryText).lineLimit(8).textSelection(.enabled)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 6)
                }
                .font(.ll(.footnote))
            }
            ForEach(workforce.store.children(of: run.id)) { child in
                WFRunBody(run: child, depth: depth + 1)
                    .padding(.leading, 12)
                    .overlay(alignment: .leading) { Rectangle().fill(Theme.accent.opacity(0.35)).frame(width: 2) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(depth == 0 ? 16 : 0)
        .background(depth == 0 ? Theme.card : .clear, in: Theme.cardShape)
    }

    private func block(_ title: String, _ text: String, tint: Color = Theme.secondaryText) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title.uppercased()).font(.ll(.caption2, .semibold)).foregroundStyle(tint)
            Text(text).font(.ll(.callout)).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
        }
    }
}
