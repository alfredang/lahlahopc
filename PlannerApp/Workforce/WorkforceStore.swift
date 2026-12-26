import Foundation
import Observation

/// One step inside a run: a tool call, a hand-off to another member, or a note.
struct WFRunStep: Hashable, Sendable, Codable {
    enum Kind: String, Codable, Sendable { case tool, handoff, note }
    var at = Date()
    var kind = Kind.note
    var title = ""
    var detail = ""
}

/// A record of one agent run, kept on this device only.
struct WFRun: Hashable, Sendable, Codable, Identifiable {
    enum Status: String, Codable, Sendable { case running, succeeded, failed }
    var id = UUID().uuidString.lowercased()
    var parentRunId: String?
    var memberId = ""
    var memberName = ""
    var origin = "task"
    var input = ""
    var output = ""
    var status = Status.running
    var error = ""
    var steps: [WFRunStep] = []
    var startedAt = Date()
    var endedAt: Date?

    var id8: String { String(id.prefix(8)) }
}

/// Where secrets live: provider keys, connector tokens and webhook secrets. Never in the team file.
protocol WFSecretStore: AnyObject {
    func secret(_ key: String) -> String
    func setSecret(_ value: String, for key: String)
}

final class WFMemorySecrets: WFSecretStore {
    private var values: [String: String] = [:]
    init(_ values: [String: String] = [:]) { self.values = values }
    func secret(_ key: String) -> String { values[key] ?? "" }
    func setSecret(_ value: String, for key: String) { values[key] = value.isEmpty ? nil : value }
}

enum WFSecretKey {
    static func provider(_ provider: WFProvider) -> String { "provider.\(provider.rawValue)" }
    static func connector(_ id: String) -> String { "connector.\(id)" }
    static func webhook(_ id: String) -> String { "webhook.\(id)" }
}

/// The shared copy of the team that Apple devices keep in iCloud. Behind a protocol for tests.
protocol WFCloud: AnyObject {
    func read() -> Data?
    func write(_ data: Data)
    /// Calls back when another device changed the shared copy.
    func observe(_ changed: @escaping @MainActor () -> Void)
}

/// What is shared between devices: the team, what was deleted (so a deletion is not undone by an
/// older copy), and when the team-wide settings last changed.
struct WFSyncState: Equatable {
    var doc = WorkforceDoc()
    var deleted: [String: Date] = [:]
    var metaAt = Date(timeIntervalSince1970: 0)

    init(doc: WorkforceDoc = WorkforceDoc(), deleted: [String: Date] = [:], metaAt: Date = Date(timeIntervalSince1970: 0)) {
        self.doc = doc
        self.deleted = deleted
        self.metaAt = metaAt
    }

    init?(data: Data) {
        guard let json = try? JSONValue.parse(data), let doc = try? WorkforceDoc(json: json["doc"]) else { return nil }
        self.doc = doc
        deleted = (json["deleted"].objectValue ?? [:]).compactMapValues { WFTime.date($0.stringValue) }
        metaAt = WFTime.date(json["metaAt"].stringValue) ?? Date(timeIntervalSince1970: 0)
    }

    /// Serialized for iCloud, which holds about 1 MB: members, connectors and skills always go;
    /// cards go newest first until the budget is used. Older cards stay on the device that has them.
    func data(budget: Int = 700_000) -> Data {
        var shared = doc
        shared.cards = []
        var size = shared.json.data().count
        for card in doc.cards.sorted(by: { $0.updatedAt > $1.updatedAt }) {
            let cost = card.json.data().count + 1
            if size + cost > budget { break }
            size += cost
            shared.cards.append(card)
        }
        let json: JSONValue = [
            "doc": shared.json,
            "deleted": .object(deleted.mapValues { .string(WFTime.string($0)) }),
            "metaAt": .string(WFTime.string(metaAt)),
        ]
        return json.data()
    }

    /// Combines two copies. For each member, connector, skill and card the newer edit wins; a
    /// deletion wins over an edit made before it; the team-wide settings follow the newer copy.
    static func merge(_ local: WFSyncState, _ remote: WFSyncState) -> WFSyncState {
        var out = local
        if remote.metaAt > local.metaAt {
            out.metaAt = remote.metaAt
            out.doc.companyName = remote.doc.companyName
            out.doc.mission = remote.doc.mission
            out.doc.about = remote.doc.about
            out.doc.companyExtra = remote.doc.companyExtra
            out.doc.mode = remote.doc.mode
            out.doc.coordinatorId = remote.doc.coordinatorId
            out.doc.reviewBeforeDone = remote.doc.reviewBeforeDone
            out.doc.extra = remote.doc.extra
        }
        out.deleted = local.deleted.merging(remote.deleted) { max($0, $1) }
        let cutoff = Date().addingTimeInterval(-90 * 86_400)
        out.deleted = out.deleted.filter { $0.value > cutoff }

        func combine<T: Identifiable>(_ mine: [T], _ theirs: [T], updated: (T) -> Date) -> [T] where T.ID == String {
            var result = mine
            for item in theirs {
                if let index = result.firstIndex(where: { $0.id == item.id }) {
                    if updated(item) > updated(result[index]) { result[index] = item }
                } else {
                    result.append(item)
                }
            }
            return result.filter { item in out.deleted[item.id].map { $0 < updated(item) } ?? true }
        }
        out.doc.members = combine(local.doc.members, remote.doc.members) { $0.updatedAt }
        out.doc.connectors = combine(local.doc.connectors, remote.doc.connectors) { $0.updatedAt }
        out.doc.skills = combine(local.doc.skills, remote.doc.skills) { $0.updatedAt }
        out.doc.cards = combine(local.doc.cards, remote.doc.cards) { $0.updatedAt }

        // Two devices can each make a valid edit that together leave a reporting loop or a manager
        // who is gone. Break those rather than keep a chart that cannot be drawn.
        let known = Set(out.doc.members.map(\.id))
        for index in out.doc.members.indices {
            if let manager = out.doc.members[index].managerId, !known.contains(manager) {
                out.doc.members[index].managerId = nil
            }
        }
        for index in out.doc.members.indices
        where out.doc.wouldLoop(memberId: out.doc.members[index].id, managerId: out.doc.members[index].managerId) {
            out.doc.members[index].managerId = nil
        }
        return out
    }
}

/// Settings that belong to this device, not to the team.
struct WFDeviceSettings: Equatable {
    var consented = false
    var runsAgentsHere = WFDeviceSettings.defaultRunsHere
    var baseURLs: [String: String] = [:]
    var webhookListenerOn = false
    var webhookPort = 8765
    /// Mac only: Claude Code agents may also use the shell and edit files.
    var claudeCodeFullAccess = false
    /// Mac only: keep the team in step with this Mac's Claude Code agents and HR roster.
    var mirrorsRoster = true
    var firstSeen: [String: Date] = [:]
    /// The provider and model new agents start on, chosen in Settings ▸ AI models. Empty until chosen.
    var defaultProvider = ""
    var defaultModel = ""

    /// What a new agent starts on: the choice above when it is usable, else the app's default.
    var newAgentModel: WFModelRef { .newAgent(provider: defaultProvider, model: defaultModel) }

    static var defaultRunsHere: Bool {
        #if os(macOS)
        return true
        #else
        return false
        #endif
    }

    func baseURL(_ provider: WFProvider) -> String {
        let custom = (baseURLs[provider.rawValue] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return custom.isEmpty ? provider.defaultBaseURL : custom
    }
}

enum WFStoreError: LocalizedError {
    case reportingLoop(String)
    var errorDescription: String? {
        switch self {
        case .reportingLoop(let name): return "\(name) cannot report to someone who reports to them."
        }
    }
}

/// The team on this device: the file, the run history, the device's settings and iCloud sync.
@MainActor
@Observable
final class WorkforceStore {
    private(set) var doc = WorkforceDoc()
    private(set) var runs: [WFRun] = []
    var settings = WFDeviceSettings() { didSet { if settings != oldValue { saveSettings() } } }
    /// Set when the shared copy could not be written, for the Settings screen.
    private(set) var syncNote = ""

    @ObservationIgnored let secrets: WFSecretStore
    @ObservationIgnored private let directory: URL
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let cloud: WFCloud?
    @ObservationIgnored private var deleted: [String: Date] = [:]
    @ObservationIgnored private var metaAt = Date(timeIntervalSince1970: 0)
    @ObservationIgnored private var saveRunsTask: Task<Void, Never>?
    @ObservationIgnored private var pushTask: Task<Void, Never>?

    static let runLimit = 200
    private static let settingsKey = "workforce.settings"

    init(directory: URL, secrets: WFSecretStore, defaults: UserDefaults = .standard, cloud: WFCloud? = nil) {
        self.directory = directory
        self.secrets = secrets
        self.defaults = defaults
        self.cloud = cloud
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        loadSettings()
        if let data = try? Data(contentsOf: stateURL), let state = WFSyncState(data: data) {
            doc = state.doc
            deleted = state.deleted
            metaAt = state.metaAt
        }
        if let data = try? Data(contentsOf: runsURL), let saved = try? JSONDecoder.workforce.decode([WFRun].self, from: data) {
            // A run that was in flight when the app quit never finished.
            runs = saved.map { run in
                var run = run
                if run.status == .running {
                    run.status = .failed
                    run.error = "The app closed before this run finished."
                    run.endedAt = run.endedAt ?? Date()
                }
                return run
            }
        }
        rememberSchedules()
        cloud?.observe { [weak self] in self?.pull() }
        pull()
    }

    private var stateURL: URL { directory.appendingPathComponent("workforce-state.json") }
    private var runsURL: URL { directory.appendingPathComponent("runs.json") }

    // MARK: Settings

    private func loadSettings() {
        guard let stored = defaults.dictionary(forKey: WorkforceStore.settingsKey) else { return }
        var loaded = WFDeviceSettings()
        loaded.consented = stored["consented"] as? Bool ?? false
        loaded.runsAgentsHere = stored["runsAgentsHere"] as? Bool ?? WFDeviceSettings.defaultRunsHere
        loaded.baseURLs = stored["baseURLs"] as? [String: String] ?? [:]
        loaded.webhookListenerOn = stored["webhookListenerOn"] as? Bool ?? false
        loaded.webhookPort = stored["webhookPort"] as? Int ?? 8765
        loaded.claudeCodeFullAccess = stored["claudeCodeFullAccess"] as? Bool ?? false
        loaded.mirrorsRoster = stored["mirrorsRoster"] as? Bool ?? true
        loaded.firstSeen = (stored["firstSeen"] as? [String: Date]) ?? [:]
        loaded.defaultProvider = stored["defaultProvider"] as? String ?? ""
        loaded.defaultModel = stored["defaultModel"] as? String ?? ""
        settings = loaded
    }

    private func saveSettings() {
        defaults.set([
            "consented": settings.consented,
            "runsAgentsHere": settings.runsAgentsHere,
            "baseURLs": settings.baseURLs,
            "webhookListenerOn": settings.webhookListenerOn,
            "webhookPort": settings.webhookPort,
            "claudeCodeFullAccess": settings.claudeCodeFullAccess,
            "mirrorsRoster": settings.mirrorsRoster,
            "firstSeen": settings.firstSeen,
            "defaultProvider": settings.defaultProvider,
            "defaultModel": settings.defaultModel,
        ] as [String: Any], forKey: WorkforceStore.settingsKey)
    }

    /// Notes when this device first saw each schedule, so one that was never run is due from then,
    /// not from the beginning of time.
    private func rememberSchedules(now: Date = Date()) {
        var seen = settings.firstSeen
        let ids = Set(doc.members.flatMap { $0.schedules.map(\.id) })
        for id in ids where seen[id] == nil { seen[id] = now }
        seen = seen.filter { ids.contains($0.key) }
        if seen != settings.firstSeen { settings.firstSeen = seen }
    }

    // MARK: Changes

    /// Every change to the team goes through here: it is saved and sent to iCloud.
    func update(meta: Bool = false, _ change: (inout WorkforceDoc) -> Void) {
        var next = doc
        change(&next)
        next.trimCards()
        guard next != doc || meta else { return }
        if meta { metaAt = Date() }
        doc = next
        rememberSchedules()
        persist()
    }

    private func persist() {
        let state = WFSyncState(doc: doc, deleted: deleted, metaAt: metaAt)
        try? state.data(budget: .max).write(to: stateURL, options: .atomic)
        // Several changes in a row (an agent run touching a card) go to iCloud as one write.
        pushTask?.cancel()
        pushTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            self?.push()
        }
    }

    private func push() {
        guard let cloud else { return }
        let data = WFSyncState(doc: doc, deleted: deleted, metaAt: metaAt).data()
        if data.count > 950_000 {
            syncNote = "The team is too large for iCloud sync. Shorten the longest instructions or remove unused members."
            return
        }
        syncNote = ""
        cloud.write(data)
    }

    /// Takes in what another device changed.
    func pull() {
        guard let data = cloud?.read(), let remote = WFSyncState(data: data) else { return }
        let local = WFSyncState(doc: doc, deleted: deleted, metaAt: metaAt)
        let merged = WFSyncState.merge(local, remote)
        guard merged != local else { return }
        doc = merged.doc
        deleted = merged.deleted
        metaAt = merged.metaAt
        rememberSchedules()
        try? merged.data(budget: .max).write(to: stateURL, options: .atomic)
        // If this device had something the shared copy lacked, send the combined result back.
        if merged != remote { persist() }
    }

    func setMeta(_ change: (inout WorkforceDoc) -> Void) { update(meta: true, change) }

    /// Brings in the agents and people a Mac found outside this app (`WorkforceDoc.mirror`).
    /// Returns whether the team changed.
    @discardableResult
    func mirror(_ roster: WFRoster, seen: inout Set<String>, now: Date = Date()) -> Bool {
        var next = doc
        let removed = next.mirror(roster, seen: &seen, now: now)
        guard next != doc else { return false }
        for id in removed { deleted[id] = now }
        let meta = next.coordinatorId != doc.coordinatorId || next.companyName != doc.companyName
        update(meta: meta) { $0 = next }
        return true
    }

    /// `openedMemory` is the member's memory when its editor opened: with it, notes an agent saved
    /// in the meantime are kept, and only the editor's own adds and deletes are applied.
    func save(_ member: WFMember, openedMemory: [WFMemoryNote]? = nil) throws {
        if doc.wouldLoop(memberId: member.id, managerId: member.managerId) {
            throw WFStoreError.reportingLoop(member.displayName)
        }
        var member = member
        if let openedMemory, let stored = doc.member(member.id) {
            member.memory = WFMember.mergedMemory(stored: stored.memory, opened: openedMemory, edited: member.memory)
        }
        member.updatedAt = Date()
        update { doc in
            if let index = doc.members.firstIndex(where: { $0.id == member.id }) { doc.members[index] = member }
            else { doc.members.append(member) }
        }
    }

    /// "Use this model for all AI agents": puts every AI agent on one provider and model, effort
    /// back at the default, each through `save`. People are not touched. Returns how many changed.
    @discardableResult
    func useModelForAllAgents(_ ref: WFModelRef) -> Int {
        let changing = doc.agents(notOn: ref)
        for member in changing { try? save(member.switched(to: ref)) }
        return changing.count
    }

    func deleteMember(_ id: String) {
        deleted[id] = Date()
        for item in doc.member(id).map({ $0.schedules.map(\.id) + $0.webhooks.map(\.id) }) ?? [] {
            secrets.setSecret("", for: WFSecretKey.webhook(item))
        }
        update { $0.removeMember(id) }
    }

    func save(_ connector: WFConnector) {
        var connector = connector
        connector.updatedAt = Date()
        update { doc in
            if let index = doc.connectors.firstIndex(where: { $0.id == connector.id }) { doc.connectors[index] = connector }
            else { doc.connectors.append(connector) }
        }
    }

    func deleteConnector(_ id: String) {
        deleted[id] = Date()
        secrets.setSecret("", for: WFSecretKey.connector(id))
        let now = Date()
        update { doc in
            doc.connectors.removeAll { $0.id == id }
            for index in doc.members.indices where doc.members[index].connectorIds.contains(id) {
                doc.members[index].connectorIds.removeAll { $0 == id }
                doc.members[index].updatedAt = now
            }
        }
    }

    func save(_ skill: WFSkill) {
        var skill = skill
        skill.updatedAt = Date()
        update { doc in
            if let index = doc.skills.firstIndex(where: { $0.id == skill.id }) { doc.skills[index] = skill }
            else { doc.skills.append(skill) }
        }
    }

    func deleteSkill(_ id: String) {
        deleted[id] = Date()
        let now = Date()
        update { doc in
            doc.skills.removeAll { $0.id == id }
            for index in doc.members.indices where doc.members[index].skillIds.contains(id) {
                doc.members[index].skillIds.removeAll { $0 == id }
                doc.members[index].updatedAt = now
            }
        }
    }

    func save(_ card: WFCard) {
        var card = card
        card.updatedAt = Date()
        card.result = String(card.result.prefix(WFCard.resultLimit))
        update { doc in
            if let index = doc.cards.firstIndex(where: { $0.id == card.id }) { doc.cards[index] = card }
            else { doc.cards.append(card) }
        }
    }

    /// Changes one card in place, if it still exists.
    func changeCard(_ id: String, _ change: (inout WFCard) -> Void) {
        guard var card = doc.cards.first(where: { $0.id == id }) else { return }
        change(&card)
        save(card)
    }

    func deleteCard(_ id: String) {
        deleted[id] = Date()
        update { $0.cards.removeAll { $0.id == id } }
    }

    /// Loads the sample company (spec section 11). Refused, changing nothing, when the team has members.
    @discardableResult
    func loadSampleCompany(now: Date = Date()) -> Bool {
        guard doc.members.isEmpty else { return false }
        let sample = WorkforceDoc.sampleCompany(model: settings.newAgentModel, now: now)
        update(meta: true) { doc in
            doc.companyName = sample.companyName
            doc.mission = sample.mission
            doc.about = sample.about
            doc.members = sample.members
            doc.coordinatorId = sample.coordinatorId
            doc.skills += sample.skills
            doc.connectors += sample.connectors
            doc.cards += sample.cards
        }
        return true
    }

    /// Adds one agent from a role template and returns it. Its name, soul and instructions are
    /// filled in, and it starts on this device's default model.
    @discardableResult
    func add(_ template: WFRoleTemplate) -> WFMember {
        var added = WFMember()
        let model = settings.newAgentModel
        update { added = $0.add(template, model: model) }
        return added
    }

    /// Saves a note to a member's memory (the `remember` tool). False when the note is empty or the member is gone.
    @discardableResult
    func remember(_ text: String, memberId: String, at date: Date = Date()) -> Bool {
        var saved = false
        update { doc in
            guard let index = doc.members.firstIndex(where: { $0.id == memberId }) else { return }
            saved = doc.members[index].remember(text, at: date)
            if saved { doc.members[index].updatedAt = date }
        }
        return saved
    }

    func markScheduleRan(memberId: String, scheduleId: String, at date: Date) {
        update { doc in
            guard let memberIndex = doc.members.firstIndex(where: { $0.id == memberId }),
                  let index = doc.members[memberIndex].schedules.firstIndex(where: { $0.id == scheduleId }) else { return }
            doc.members[memberIndex].schedules[index].lastRunAt = date
            doc.members[memberIndex].updatedAt = date
        }
    }

    // MARK: Import and export

    func exportData() -> Data { doc.json.data(pretty: true) }

    /// Replaces the team with a file's. Throws, changing nothing, when the file is not usable.
    func importData(_ data: Data) throws {
        let incoming = try WorkforceDoc(data: data)
        let now = Date()
        // Everything the old team had and the new one lacks is a deletion, or sync brings it back.
        let kept = Set(incoming.members.map(\.id) + incoming.connectors.map(\.id) + incoming.skills.map(\.id) + incoming.cards.map(\.id))
        for id in doc.members.map(\.id) + doc.connectors.map(\.id) + doc.skills.map(\.id) + doc.cards.map(\.id)
        where !kept.contains(id) {
            deleted[id] = now
        }
        for id in kept { deleted[id] = nil }
        var stamped = incoming
        for index in stamped.members.indices { stamped.members[index].updatedAt = now }
        for index in stamped.connectors.indices { stamped.connectors[index].updatedAt = now }
        for index in stamped.skills.indices { stamped.skills[index].updatedAt = now }
        for index in stamped.cards.indices { stamped.cards[index].updatedAt = now }
        update(meta: true) { $0 = stamped }
    }

    /// The company team of spec section 11, with a person at the top or agents only, its agents on
    /// this device's default model. Does nothing when the team already has members.
    func createStarterTeam(withOwner: Bool = true) {
        guard doc.members.isEmpty else { return }
        let starter = WorkforceDoc.companyTeam(withOwner: withOwner, model: settings.newAgentModel)
        update(meta: true) { doc in
            doc.members = starter.members
            doc.coordinatorId = starter.coordinatorId
        }
    }

    // MARK: Runs

    func record(_ run: WFRun) {
        if let index = runs.firstIndex(where: { $0.id == run.id }) { runs[index] = run }
        else { runs.insert(run, at: 0) }
        if runs.count > WorkforceStore.runLimit {
            // Drop the oldest finished top-level runs with their children.
            let extra = runs.count - WorkforceStore.runLimit
            let victims = Set(runs.reversed().filter { $0.status != .running }.prefix(extra).map(\.id))
            runs.removeAll { victims.contains($0.id) }
        }
        saveRunsTask?.cancel()
        saveRunsTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1))
            guard !Task.isCancelled, let self else { return }
            try? JSONEncoder.workforce.encode(self.runs).write(to: self.runsURL, options: .atomic)
        }
    }

    func run(_ id: String?) -> WFRun? { id.flatMap { id in runs.first { $0.id == id } } }
    func children(of id: String) -> [WFRun] { runs.filter { $0.parentRunId == id }.sorted { $0.startedAt < $1.startedAt } }
    var topLevelRuns: [WFRun] { runs.filter { $0.parentRunId == nil } }

    func clearRuns() {
        runs.removeAll { $0.status != .running }
        try? JSONEncoder.workforce.encode(runs).write(to: runsURL, options: .atomic)
    }
}

extension JSONEncoder {
    static var workforce: JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        return encoder
    }
}

extension JSONDecoder {
    static var workforce: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return decoder
    }
}
