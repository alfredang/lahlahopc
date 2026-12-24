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
        #endif
        #if os(iOS)
        engine.deviceName = UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"
        #else
        engine.deviceName = Host.current().localizedName ?? "Mac"
        #endif
    }

    #if DEBUG
    /// Screenshot and UI-test data (`-seedSampleData -workforceDemo`): the starter team with work
    /// on the board and one finished run. Nothing here is sent anywhere.
    private static func seedDemo(_ store: WorkforceStore) {
        store.createStarterTeam()
        store.setMeta { doc in
            doc.companyName = "Kopi Studio"
            doc.mission = "Help small cafes sell more with simple marketing."
        }
        let agents = store.doc.members.filter(\.isAgent)
        func id(_ name: String) -> String? { agents.first { $0.name == name }?.id }
        let board: [(String, String, WFCardStatus, String?, String)] = [
            ("Plan the January promotion", "Three offers a cafe can run with no extra staff.", .triage, nil, ""),
            ("List ten cafes to contact", "Independent cafes in the east, with an owner contact.", .todo, id("Nova"), ""),
            ("Compare loyalty card apps", "Price, setup time and what the customer sees.", .running, id("Nova"), ""),
            ("Write the welcome email", "For new subscribers. Friendly, under 120 words.", .review, id("Quill"),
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
        if let atlas = agents.first(where: { $0.name == "Atlas" }) {
            var run = WFRun()
            run.memberId = atlas.id
            run.memberName = atlas.nameAndRole
            run.input = "Draft a one-page plan for the January promotion."
            run.output = "January plan\n\n1. Offer: a second coffee at half price before 10 am.\n2. Nova lists ten cafes to contact this week.\n3. Quill writes the welcome email and the counter card.\n\nNext step for you: approve the offer."
            run.status = .succeeded
            run.steps = [WFRunStep(kind: .handoff, title: "Asked Nova (Researcher)", detail: "Which morning offers work for small cafes?"),
                         WFRunStep(kind: .handoff, title: "Asked Quill (Writer)", detail: "Write the offer in two lines for a counter card."),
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
