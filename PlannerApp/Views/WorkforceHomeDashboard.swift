import SwiftUI
import SwiftData

/// One line of the Home page's "Key reminders" card.
struct KeyReminder: Identifiable {
    enum Tone { case overdue, today, priority, upcoming }
    let id: Int
    var tone: Tone
    var text: String
    /// The tab that shows what the line is about.
    var target: AppNavigator.Tab
}

/// Builds the reminders on the device from the planner's own items. No model is asked.
enum KeyReminders {
    static func build(from items: [PlannerItem], owner: String, now: Date = Date(),
                      calendar: Calendar = .current, limit: Int = 5) -> [KeyReminder] {
        // The owner's own open work: delegated items belong to someone else's queue.
        let mine = items.filter {
            $0.isWork && !$0.isDone && !$0.isArchived && !$0.isCancelled && $0.isMine(ownerName: owner)
        }
        var lines: [KeyReminder] = []
        var used = Set<UUID>()
        func add(_ tone: KeyReminder.Tone, _ text: String, _ target: AppNavigator.Tab) {
            guard lines.count < limit else { return }
            lines.append(KeyReminder(id: lines.count, tone: tone, text: text, target: target))
        }
        func byDate(_ a: PlannerItem, _ b: PlannerItem) -> Bool { (a.date ?? .distantFuture) < (b.date ?? .distantFuture) }

        let overdue = mine.filter { isOverdue($0, now: now, calendar: calendar) }.sorted { byDate($1, $0) }
        if !overdue.isEmpty {
            add(.overdue, "\(overdue.count) overdue: \(names(overdue.map(\.title)))",
                overdue.contains { $0.kind == .task } ? .tasks : .schedule)
            used.formUnion(overdue.map(\.id))
        }

        let today = mine.filter { item in
            guard !used.contains(item.id), let date = item.date else { return false }
            return calendar.isDate(date, inSameDayAs: now)
        }.sorted(by: byDate)
        let appointments = today.filter(\.isAppointment)
        if let next = appointments.first {
            add(.today, "Today\(time(next.date, calendar: calendar)): \(next.title)", .schedule)
            if appointments.count > 1 {
                add(.today, "\(appointments.count - 1) more today: \(names(appointments.dropFirst().map(\.title)))", .schedule)
            }
        }
        let dueToday = today.filter { $0.kind == .task }
        if !dueToday.isEmpty { add(.today, "Due today: \(names(dueToday.map(\.title)))", .tasks) }
        used.formUnion(today.map(\.id))

        let urgent = mine.filter { !used.contains($0.id) && $0.kind == .task && $0.priority >= .high }
        let top = urgent.sorted { (a: PlannerItem, b: PlannerItem) -> Bool in
            if a.priority != b.priority { return a.priority > b.priority }
            return byDate(a, b)
        }
        if !top.isEmpty {
            // Critical first, then high; a due date is said in the line.
            let titles: [String] = top.map { item in
                guard let date = item.date else { return item.title }
                return "\(item.title) (due \(day(date, now: now, calendar: calendar).lowercasedFirst))"
            }
            add(.priority, "Top priority: \(names(titles))", .tasks)
            used.formUnion(top.map(\.id))
        }

        // What is coming in the next seven days.
        let horizon = calendar.date(byAdding: .day, value: 8, to: calendar.startOfDay(for: now)) ?? now
        let upcoming = mine.filter { item in
            guard !used.contains(item.id), let date = item.date else { return false }
            return date > now && date < horizon
        }.sorted(by: byDate)
        for item in upcoming {
            guard let date = item.date else { continue }
            add(.upcoming, "\(day(date, now: now, calendar: calendar))\(time(date, calendar: calendar)): \(item.title)",
                item.isAppointment ? .schedule : .tasks)
        }
        return lines
    }

    /// A to-do past its date, or an appointment that is over and was never ticked.
    private static func isOverdue(_ item: PlannerItem, now: Date, calendar: Calendar) -> Bool {
        if item.isAppointment { return item.isMissed }
        guard let date = item.date else { return false }
        // A date with no time is due by the end of that day.
        return isDateOnly(date, calendar: calendar) ? calendar.startOfDay(for: date) < calendar.startOfDay(for: now) : date < now
    }

    private static func isDateOnly(_ date: Date, calendar: Calendar) -> Bool {
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        return parts.hour == 0 && parts.minute == 0
    }

    /// " 1:00 PM", or nothing for a date with no time.
    private static func time(_ date: Date?, calendar: Calendar) -> String {
        guard let date, !isDateOnly(date, calendar: calendar) else { return "" }
        return " " + date.formatted(date: .omitted, time: .shortened)
    }

    private static func day(_ date: Date, now: Date, calendar: Calendar) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return "today" }
        if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now), calendar.isDate(date, inSameDayAs: tomorrow) { return "Tomorrow" }
        return date.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
    }

    /// "A", "A, B" or "A, B and 2 more".
    private static func names(_ titles: [String]) -> String {
        let shown = titles.prefix(2).joined(separator: ", ")
        return titles.count > 2 ? "\(shown) and \(titles.count - 2) more" : shown
    }
}

private extension String {
    /// "Tomorrow" inside a sentence reads "tomorrow"; "Sat, 26 Dec" stays as it is.
    var lowercasedFirst: String { self == "Tomorrow" ? "tomorrow" : self }
}

/// The app's home page on the iPhone and iPad: the company in numbers, the org chart, what needs
/// attention now and where the next business is.
struct WFHomeView: View {
    var showTeam: () -> Void

    @Environment(Workforce.self) private var workforce
    @Environment(AppNavigator.self) private var navigator: AppNavigator?
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Query(filter: #Predicate<PlannerItem> { !$0.isArchived }) private var items: [PlannerItem]
    @Query(sort: \PlannerList.createdAt) private var lists: [PlannerList]
    @Query(WFHomeView.opportunityReports) private var reports: [AgentReport]
    @AppStorage("ownerName") private var ownerName = "Alfred"
    @State private var showingConsent = false
    @State private var openRun: WFRunLink?

    /// The newest report page whose title names opportunities (the Mac's agents publish one).
    private static var opportunityReports: FetchDescriptor<AgentReport> {
        var descriptor = FetchDescriptor<AgentReport>(
            predicate: #Predicate { $0.title.localizedStandardContains("opportunit") },
            sortBy: [SortDescriptor(\.dateKey, order: .reverse), SortDescriptor(\.modifiedAt, order: .reverse)])
        descriptor.fetchLimit = 1
        return descriptor
    }

    private var doc: WorkforceDoc { workforce.store.doc }
    private var agentCount: Int { doc.members.filter { $0.isAgent && $0.enabled }.count }
    private var projectCount: Int { ProjectCatalog.projects(in: lists).count }
    private var pendingCount: Int { items.filter { $0.kind == .task && !$0.isDone }.count }
    private var reminders: [KeyReminder] { KeyReminders.build(from: items, owner: ownerName) }

    /// The team's latest answer to the opportunity scan, whatever its state.
    private var latestScan: WFRun? {
        workforce.store.topLevelRuns
            .filter { $0.input.hasPrefix(WFOpportunityScan.marker) }
            .max { $0.startedAt < $1.startedAt }
    }

    /// A report older than two weeks is no longer news.
    private var opportunityReport: AgentReport? {
        guard let report = reports.first,
              let cutoff = Calendar.current.date(byAdding: .day, value: -14, to: Date()),
              report.dateKey >= ReportPresentation.dayKey(cutoff) else { return nil }
        return report
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                kpis
                chart
                if sizeClass == .regular {
                    HStack(alignment: .top, spacing: 18) {
                        remindersCard
                        opportunitiesCard
                    }
                } else {
                    remindersCard
                    opportunitiesCard
                }
            }
            .padding(18)
        }
        .sheet(isPresented: $showingConsent) { WFConsentSheet(onAgree: scan) }
        .navigationDestination(item: $openRun) { WFRunDetailView(runID: $0.id) }
    }

    // MARK: KPIs

    private var kpis: some View {
        HStack(spacing: 10) {
            kpi("AI agents", agentCount, symbol: "sparkles", id: "home.kpi.agents", action: showTeam)
            kpi("Projects", projectCount, symbol: "folder.fill", id: "home.kpi.projects") { navigator?.tab = .projects }
            kpi("Pending tasks", pendingCount, symbol: "checklist", id: "home.kpi.tasks") { navigator?.tab = .tasks }
        }
    }

    private func kpi(_ title: String, _ value: Int, symbol: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: symbol)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                Text("\(value)")
                    .font(.ll(.title, .bold))
                    .monospacedDigit()
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(title)
                    .font(.ll(.caption))
                    .foregroundStyle(Theme.secondaryText)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(14)
            .background(Theme.card, in: Theme.cardShape)
            .contentShape(Theme.cardShape)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(title): \(value)")
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier(id)
    }

    // MARK: Org chart

    private var chart: some View {
        VStack(alignment: .leading, spacing: 8) {
            WFHeader("Organisation chart")
            if doc.members.isEmpty {
                WFEmptyTeam()
            } else {
                VStack(spacing: 10) {
                    WFOrgChartCard()
                    Text("Tap a member to edit them or change who they report to.")
                        .font(.ll(.caption))
                        .foregroundStyle(Theme.faintText)
                }
                .frame(maxWidth: .infinity)
                .cardSurface()
            }
        }
    }

    // MARK: Key reminders

    private var remindersCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            WFHeader("Key reminders")
            VStack(alignment: .leading, spacing: 0) {
                let lines = reminders
                if lines.isEmpty {
                    Text("Nothing urgent. You are up to date.")
                        .font(.ll(.callout))
                        .foregroundStyle(Theme.secondaryText)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.vertical, 10)
                } else {
                    ForEach(lines) { line in
                        Button { navigator?.tab = line.target } label: { reminderRow(line) }
                            .buttonStyle(.plain)
                        if line.id != lines.last?.id { Divider() }
                    }
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 4)
            .background(Theme.card, in: Theme.cardShape)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func reminderRow(_ line: KeyReminder) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: symbol(line.tone))
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(tint(line.tone))
                .frame(width: 22)
            Text(line.text)
                .font(.ll(.callout))
                .lineLimit(2)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.right")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(Theme.faintText)
        }
        .padding(.vertical, 11)
        .contentShape(Rectangle())
    }

    private func symbol(_ tone: KeyReminder.Tone) -> String {
        switch tone {
        case .overdue: return "exclamationmark.circle.fill"
        case .today: return "clock.fill"
        case .priority: return "flag.fill"
        case .upcoming: return "calendar"
        }
    }

    private func tint(_ tone: KeyReminder.Tone) -> Color {
        switch tone {
        case .overdue: return Theme.calendarMissed
        case .today: return Theme.accent
        case .priority: return .orange
        case .upcoming: return Theme.secondaryText
        }
    }

    // MARK: Key opportunities

    private var opportunitiesCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            WFHeader("Key opportunities")
            VStack(alignment: .leading, spacing: 14) {
                let scan = latestScan
                let report = opportunityReport
                if let report {
                    NavigationLink { ReportPageView(report: report) } label: { reportBlock(report) }
                        .buttonStyle(.plain)
                }
                if report != nil, scan != nil { Divider() }
                if let scan { scanBlock(scan) }
                if scan == nil, report == nil {
                    Text("No opportunities yet. Ask your team to scan for them.")
                        .font(.ll(.callout))
                        .foregroundStyle(Theme.secondaryText)
                        .fixedSize(horizontal: false, vertical: true)
                }
                scanButton(scan)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .cardSurface()
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func reportBlock(_ report: AgentReport) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text(report.displayTitle).font(.ll(.callout, .semibold)).lineLimit(1)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.faintText)
            }
            if !report.summary.isEmpty {
                Text(report.summary)
                    .font(.ll(.callout))
                    .foregroundStyle(Theme.secondaryText)
                    .lineLimit(4)
                    .multilineTextAlignment(.leading)
            }
            Text(report.agent.isEmpty ? report.dateKey : "\(report.agent) · \(report.dateKey)")
                .font(.ll(.caption))
                .foregroundStyle(Theme.faintText)
        }
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func scanBlock(_ scan: WFRun) -> some View {
        switch scan.status {
        case .running:
            HStack(spacing: 10) {
                ProgressView().controlSize(.small)
                Text("\(scan.memberName) is scanning…").font(.ll(.callout)).foregroundStyle(Theme.secondaryText)
            }
            runLink(scan, "Watch the run")
        case .succeeded:
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(lines(of: scan.output).enumerated()), id: \.offset) { _, line in
                    Text(line)
                        .font(.ll(.callout))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Text("\(scan.memberName) · \((scan.endedAt ?? scan.startedAt).formatted(date: .abbreviated, time: .shortened))")
                .font(.ll(.caption))
                .foregroundStyle(Theme.faintText)
            runLink(scan, "Open the full answer")
        case .failed:
            Label(scan.error.split(separator: "\n").first.map(String.init) ?? "The scan did not finish.",
                  systemImage: "exclamationmark.triangle.fill")
                .font(.ll(.callout))
                .foregroundStyle(Theme.calendarMissed)
                .fixedSize(horizontal: false, vertical: true)
            runLink(scan, "See what went wrong")
        }
    }

    private func runLink(_ scan: WFRun, _ title: String) -> some View {
        NavigationLink(value: WFRunLink(id: scan.id)) {
            Text(title).font(.ll(.footnote, .semibold)).foregroundStyle(Theme.accent)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("home.scan.open")
    }

    @ViewBuilder
    private func scanButton(_ scan: WFRun?) -> some View {
        if let coordinator = doc.coordinator {
            Button(action: self.scan) {
                Label(scan == nil ? "Ask \(coordinator.displayName) to scan" : "Scan again", systemImage: "sparkle.magnifyingglass")
            }
            .llButton(prominent: scan == nil)
            .disabled(scan?.status == .running)
            .accessibilityIdentifier("home.scan")
        } else {
            Text("Add an AI agent and it can scan your work for opportunities.")
                .font(.ll(.footnote))
                .foregroundStyle(Theme.faintText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// The first lines of an answer, with simple Markdown (bold, links) shown as written.
    private func lines(of output: String) -> [AttributedString] {
        output.split(separator: "\n")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
            .prefix(6)
            .map { line in
                (try? AttributedString(markdown: line, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
                    ?? AttributedString(line)
            }
    }

    /// Sends the scan the way the Work screen sends any task: the notice first, then a run.
    private func scan() {
        guard let coordinator = doc.coordinator else { return }
        if !workforce.store.settings.consented {
            showingConsent = true
            return
        }
        openRun = WFRunLink(id: workforce.engine.start(coordinator, input: WFOpportunityScan.task, origin: "task"))
    }
}
