import Foundation
import Observation
import Security
import SwiftData
#if os(iOS)
import UIKit
#endif

/// Provider keys, connector tokens and webhook secrets, in this device's Keychain. They are not
/// synced and never leave the device except in the request they authorize.
final class WFKeychainSecrets: WFSecretStore {
    private let service = "com.tertiaryinfotech.plannerapp.workforce"
    private var cache: [String: String] = [:]

    private func query(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key]
    }

    func secret(_ key: String) -> String {
        if let cached = cache[key] { return cached }
        var lookup = query(key)
        lookup[kSecReturnData as String] = true
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        let value = SecItemCopyMatching(lookup as CFDictionary, &found) == errSecSuccess
            ? String(decoding: found as? Data ?? Data(), as: UTF8.self) : ""
        cache[key] = value
        return value
    }

    func setSecret(_ value: String, for key: String) {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        cache[key] = trimmed
        SecItemDelete(query(key) as CFDictionary)
        guard !trimmed.isEmpty else { return }
        var item = query(key)
        item[kSecValueData as String] = Data(trimmed.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }
}

/// The team's shared copy in iCloud's key-value store, compressed. It needs no CloudKit schema,
/// so a new field here can never stall the planner's own sync.
final class WFUbiquitousCloud: WFCloud {
    private static let key = "workforce.v1"
    private let store = NSUbiquitousKeyValueStore.default
    private var observer: NSObjectProtocol?

    func read() -> Data? {
        guard let stored = store.data(forKey: WFUbiquitousCloud.key) else { return nil }
        return (try? (stored as NSData).decompressed(using: .zlib)) as Data? ?? stored
    }

    func write(_ data: Data) {
        let packed = (try? (data as NSData).compressed(using: .zlib)) as Data? ?? data
        store.set(packed, forKey: WFUbiquitousCloud.key)
        store.synchronize()
    }

    func observe(_ changed: @escaping @MainActor () -> Void) {
        observer = NotificationCenter.default.addObserver(forName: NSUbiquitousKeyValueStore.didChangeExternallyNotification,
                                                          object: store, queue: .main) { _ in
            MainActor.assumeIsolated { changed() }
        }
        store.synchronize()
    }
}

/// The planner's to-dos and appointments, for agents that have the planner tool.
@MainActor
final class WFSwiftDataPlanner: WFPlannerBridge {
    private let container: ModelContainer

    init(container: ModelContainer) { self.container = container }

    private static let stamp: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_GB")
        formatter.dateFormat = "EEE d MMM yyyy HH:mm"
        return formatter
    }()

    func list(days: Int) -> String {
        let items = (try? container.mainContext.fetch(FetchDescriptor<PlannerItem>(predicate: #Predicate { !$0.isArchived }))) ?? []
        let now = Date()
        let end = Calendar.current.date(byAdding: .day, value: days, to: now) ?? now
        let todos = items.filter { $0.kind == .task && !$0.isDone }.sorted { ($0.date ?? .distantFuture) < ($1.date ?? .distantFuture) }
            .prefix(60).map { item -> JSONValue in
                var row: JSONValue = ["title": .string(item.title)]
                if let date = item.date { row["due"] = .string(WFSwiftDataPlanner.stamp.string(from: date)) }
                if !item.assignedTo.isEmpty { row["assignedTo"] = .string(item.assignedTo) }
                return row
            }
        let appointments = items.filter { item in
            guard item.kind == .appointment, let date = item.date else { return false }
            return date >= Calendar.current.startOfDay(for: now) && date <= end
        }.sorted { ($0.date ?? now) < ($1.date ?? now) }.prefix(80).map { item -> JSONValue in
            ["title": .string(item.title), "at": .string(WFSwiftDataPlanner.stamp.string(from: item.date ?? now))]
        }
        return (["todos": .array(Array(todos)), "appointments": .array(Array(appointments))] as JSONValue).text()
    }

    func add(title: String, isAppointment: Bool, date: Date?) throws -> String {
        let item = PlannerItem(title: title, kind: isAppointment ? .appointment : .task, date: date)
        container.mainContext.insert(item)
        try container.mainContext.save()
        let when = date.map { " for \(WFSwiftDataPlanner.stamp.string(from: $0))" } ?? ""
        return "Added the \(isAppointment ? "appointment" : "to-do") \"\(title)\"\(when)."
    }

    /// The sample company's projects, to-dos and appointment (spec section 11). Added only when the
    /// planner has no items at all, archived ones included, so a planner in use is never touched.
    /// Returns whether anything was added.
    @discardableResult
    func addSampleIfEmpty(now: Date = Date(), calendar: Calendar = .current) -> Bool {
        let context = container.mainContext
        guard let count = try? context.fetchCount(FetchDescriptor<PlannerItem>()), count == 0 else { return false }
        let lists = (try? context.fetch(FetchDescriptor<PlannerList>())) ?? []
        // A project is a list under the top-level "Projects" list, on iPhone, iPad and Mac alike.
        let root: PlannerList = lists.first { $0.parent == nil && $0.name.caseInsensitiveCompare("Projects") == .orderedSame } ?? {
            let made = PlannerList(name: "Projects")
            context.insert(made)
            return made
        }()
        func project(_ name: String) -> PlannerList {
            if let found = (root.children ?? []).first(where: { $0.name.caseInsensitiveCompare(name) == .orderedSame }) { return found }
            let made = PlannerList(name: name, parent: root)
            context.insert(made)
            return made
        }
        let website = project("Website launch"), newYear = project("Chinese New Year orders")
        let today = calendar.startOfDay(for: now)
        func day(_ offset: Int, hour: Int = 9) -> Date? {
            calendar.date(byAdding: .day, value: offset, to: today).flatMap { calendar.date(bySettingHour: hour, minute: 0, second: 0, of: $0) }
        }
        let rows: [(String, PlannerKind, Date?, PlannerList)] = [
            ("Choose a payment provider", .task, day(3), website),
            ("Write the product pages", .task, nil, website),
            ("Order gift boxes and ribbons", .task, day(7), newYear),
            ("Meet the packaging supplier", .appointment, day(2, hour: 10), newYear),
        ]
        for (title, kind, date, list) in rows {
            let item = PlannerItem(title: title, kind: kind, date: date)
            item.list = list
            context.insert(item)
        }
        try? context.save()
        return true
    }
}

/// The Home page's "Key opportunities" request. Every platform sends the same task, and finds
/// the answer again by the marker at the start of a run's task.
enum WFOpportunityScan {
    static let marker = "Opportunity scan:"
    static let task = "Opportunity scan: look at my to-dos, appointments, projects and the team's recent work, then list up to five business opportunities I should act on this week. One line each, most valuable first, each with the next step."
}

/// The app's one team: its store and its engine. Created on first use.
@MainActor
@Observable
final class Workforce {
    static let shared = Workforce()

    let store: WorkforceStore
    let engine: WorkforceEngine
    /// A run the Work screen should open, set when one starts.
    var openRunID: String?
    @ObservationIgnored private var planner: WFSwiftDataPlanner?

    /// Screenshot and test runs keep everything in memory: no iCloud, no Keychain, no saved files.
    static var isDemo: Bool {
        #if DEBUG
        return CommandLine.arguments.contains("-seedSampleData")
        #else
        return false
        #endif
    }

    private init() {
        if Workforce.isDemo {
            let directory = FileManager.default.temporaryDirectory.appendingPathComponent("workforce-demo-\(UUID().uuidString)")
            let defaults = UserDefaults(suiteName: "workforce-demo-\(UUID().uuidString)") ?? .standard
            store = WorkforceStore(directory: directory, secrets: WFMemorySecrets(), defaults: defaults, cloud: nil)
        } else {
            let support = (try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true))
                ?? FileManager.default.temporaryDirectory
            store = WorkforceStore(directory: support.appendingPathComponent("Workforce", isDirectory: true),
                                   secrets: WFKeychainSecrets(), cloud: WFUbiquitousCloud())
        }
        engine = WorkforceEngine(store: store)
        #if DEBUG
        if CommandLine.arguments.contains("-workforceDemo") { Workforce.seedDemo(store) }
        if CommandLine.arguments.contains("-workforceRosterDemo") {
            var seen = Set<String>()
            store.mirror(Workforce.demoRoster, seen: &seen)
        }
        #endif
        #if os(iOS)
        engine.deviceName = UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"
        #else
        engine.deviceName = Host.current().localizedName ?? "Mac"
        #endif
    }

    #if DEBUG
    /// A made-up roster (`-seedSampleData -workforceRosterDemo`), shaped like what a Mac mirrors
    /// from its Claude Code agents and HR roster: an owner, eleven people and five linked agents.
    static var demoRoster: WFRoster {
        var roster = WFRoster()
        roster.companyName = "Kopi Studio"
        roster.owner = WFRoster.Person(slug: "mei-tan", name: "Mei Tan", role: "Founder", department: "Management", employment: "Full-time")
        let people: [(String, String, String, String, String?)] = [
            ("Arun Pillai", "Operations Manager", "Operations", "Full-time", nil),
            ("Grace Wong", "Sales Executive", "Sales", "Full-time", "arun-pillai"),
            ("Daniel Koh", "Account Manager", "Sales", "Full-time", "arun-pillai"),
            ("Nur Aisyah", "Marketing Executive", "Marketing", "Full-time", "arun-pillai"),
            ("Ben Carter", "Designer", "Marketing", "Part-time", "arun-pillai"),
            ("Priya Nair", "Finance Executive", "Finance", "Full-time", "arun-pillai"),
            ("Lucas Ong", "Developer", "Technology", "Full-time", "arun-pillai"),
            ("Hannah Lee", "Trainer", "Training", "Part-time", "arun-pillai"),
            ("Sam Rivera", "Trainer", "Training", "Part-time", "arun-pillai"),
            ("Ivy Chua", "Marketing Intern", "Marketing", "Intern", "arun-pillai"),
            ("Omar Farid", "", "Technology", "Intern", "arun-pillai"),
        ]
        roster.people = people.map { WFRoster.Person(slug: WFRoster.slug($0.0), name: $0.0, role: $0.1, department: $0.2, employment: $0.3, manager: $0.4) }
        func agent(_ id: String, _ name: String, _ role: String, _ manager: String?, _ model: String, tools: [String] = [],
                   connectors: [String], skills: [String], _ summary: String, _ prompt: String) -> WFRoster.Agent {
            var profile = WFClaudeProfile()
            profile.prompt = prompt
            profile.summary = summary
            profile.model = model
            profile.tools = tools
            profile.connectors = connectors
            profile.skills = skills
            return WFRoster.Agent(id: id, name: name, role: role, manager: manager, profile: profile)
        }
        roster.agents = [
            agent("atlas", "Atlas", "Chief of Staff", nil, "claude-opus-5-5", connectors: ["Planner", "Google Calendar", "Gmail"],
                  skills: ["calendar-sync", "morning-brief"], "Owns the schedule and the morning brief.",
                  "## Mission\nKeep the owner's week clear.\n\n## How you work\n- Check the calendar for clashes every morning.\n- Write the morning brief by 7 am.\n- Ask before you move a meeting.\n\n## Never\n- Never send an email on your own."),
            agent("nova", "Nova", "Chief Growth Officer", nil, "claude-opus-5-5", connectors: ["Web Search", "Gmail"],
                  skills: ["opportunity-scan"], "Finds and sizes growth.",
                  "## Mission\nFind where the next customers come from and say how big each chance is."),
            agent("muse", "Muse", "Marketing Director", "atlas", "claude-sonnet-5-5", tools: ["Read", "Write", "WebSearch"], connectors: ["LinkedIn"],
                  skills: ["linkedin-posts", "blog-pipeline"], "Posts, campaigns and the content calendar.",
                  "## Mission\nWrite the week's posts and keep the content calendar full."),
            agent("ledger", "Ledger", "Finance Officer", "atlas", "claude-sonnet-5-5", connectors: ["Xero"],
                  skills: ["invoice-chase"], "Cash flow, invoices and claims.",
                  "## Mission\nKnow what is owed, chase it politely, and report cash each Monday."),
            agent("mercury", "Mercury", "Sales Director", "nova", "claude-sonnet-5-5", connectors: ["Gmail"],
                  skills: ["proposal-builder"], "Leads, proposals and follow-ups.",
                  "## Mission\nTurn Nova's leads into proposals and follow each one up."),
        ]
        roster.coordinator = "atlas"
        return roster
    }

    /// Screenshot and UI-test data (`-seedSampleData -workforceDemo`): the company team with work
    /// on the board and one finished run. Nothing here is sent anywhere.
    private static func seedDemo(_ store: WorkforceStore) {
        store.createStarterTeam()
        store.setMeta { doc in
            doc.companyName = "Kopi Studio"
            doc.mission = "Help small cafes sell more with simple marketing."
            doc.about = "Kopi Studio sells a monthly marketing kit to independent cafes: one offer, one email and one counter card, ready to use. Customers are owner-run cafes with no marketing staff."
        }
        let agents = store.doc.members.filter(\.isAgent)
        func id(_ name: String) -> String? { agents.first { $0.name == name }?.id }
        let board: [(String, String, WFCardStatus, String?, String)] = [
            ("Plan the January promotion", "Three offers a cafe can run with no extra staff.", .triage, nil, ""),
            ("List ten cafes to contact", "Independent cafes in the east, with an owner contact.", .todo, id("Nova"), ""),
            ("Compare loyalty card apps", "Price, setup time and what the customer sees.", .running, id("Nova"), ""),
            ("Write the welcome email", "For new subscribers. Friendly, under 120 words.", .review, id("Echo"),
             "Subject: Welcome to Kopi Studio\n\nThanks for joining. Each week you get one idea you can try in your cafe the same day."),
            ("Summarise last month's feedback", "Group the comments and name the top three themes.", .done, id("Atlas"),
             "Top themes: faster replies, clearer pricing, more examples.")
        ]
        for (index, entry) in board.enumerated() {
            var card = WFCard()
            card.title = entry.0
            card.detail = entry.1
            card.status = entry.2
            card.assigneeId = entry.3
            card.result = entry.4
            card.createdAt = Date().addingTimeInterval(Double(-3600 * (index + 1)))
            card.updatedAt = card.createdAt
            if entry.2 == .running { card.runningOn = "Mac" }
            store.save(card)
        }
        // Recorded first so the newer run stays on top of the list.
        if let atlas = agents.first(where: { $0.name == "Atlas" }) {
            var scan = WFRun()
            scan.memberId = atlas.id
            scan.memberName = atlas.nameAndRole
            scan.input = WFOpportunityScan.task
            scan.output = "1. Three cafes asked about loyalty cards last month. Next step: send them the comparison Nova is finishing.\n2. The January offer can run as a paid pilot. Next step: price it and offer it to two cafes this week.\n3. The welcome email is ready for review. Next step: approve it so new subscribers get it from Monday.\n4. A site visit is booked this week. Next step: bring the counter card sample and ask for a referral."
            scan.status = .succeeded
            scan.startedAt = Date().addingTimeInterval(-5400)
            scan.endedAt = Date().addingTimeInterval(-5340)
            store.record(scan)
        }
        if let atlas = agents.first(where: { $0.name == "Atlas" }) {
            var run = WFRun()
            run.memberId = atlas.id
            run.memberName = atlas.nameAndRole
            run.input = "Draft a one-page plan for the January promotion."
            run.output = "January plan\n\n1. Offer: a second coffee at half price before 10 am.\n2. Nova lists ten cafes to contact this week.\n3. Echo writes the welcome email and the counter card.\n\nNext step for you: approve the offer."
            run.status = .succeeded
            run.steps = [WFRunStep(kind: .handoff, title: "Asked Nova (Market Researcher)", detail: "Which morning offers work for small cafes?"),
                         WFRunStep(kind: .handoff, title: "Asked Echo (Customer Service Lead)", detail: "Write the offer in two lines for a counter card."),
                         WFRunStep(kind: .tool, title: "board_add", detail: "List ten cafes to contact")]
            run.startedAt = Date().addingTimeInterval(-900)
            run.endedAt = Date().addingTimeInterval(-840)
            store.record(run)
        }
        var settings = store.settings
        settings.consented = true
        store.settings = settings
    }
    #endif

    /// The third start: the sample company, and its sample planner rows when the planner is empty.
    /// Refused when the team has members. Nothing runs and no model is called.
    @discardableResult
    func loadSampleCompany() -> Bool {
        guard store.loadSampleCompany() else { return false }
        planner?.addSampleIfEmpty()
        return true
    }

    /// Gives agents the planner and starts the loop that moves the board and fires schedules.
    func attach(container: ModelContainer) {
        guard planner == nil else { return }
        let planner = WFSwiftDataPlanner(container: container)
        self.planner = planner
        engine.planner = planner
        guard !Workforce.isDemo else { return }
        engine.startLoop()
    }
}
