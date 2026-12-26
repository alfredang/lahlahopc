import Foundation

// The team file (`workforce.json`, schema `lahlah.workforce/1`). The same file is read and written
// by the Android and Windows apps; the format is in docs/WORKFORCE-SPEC.md. Every type keeps the
// fields it does not know in `extra` and writes them back.

enum WFMode: String, CaseIterable, Identifiable, Sendable {
    case hub, kanban, a2a
    var id: String { rawValue }
    var title: String {
        switch self {
        case .hub: return "Hub & Spoke"
        case .kanban: return "Kanban"
        case .a2a: return "A2A"
        }
    }
    var blurb: String {
        switch self {
        case .hub: return "One coordinator splits the work and hands it to its direct reports."
        case .kanban: return "Work goes on a board. Each agent picks up the cards assigned to it."
        case .a2a: return "Agents talk to each other directly and work it out between them."
        }
    }
}

enum WFMemberKind: String, CaseIterable, Identifiable, Sendable {
    case agent, human
    var id: String { rawValue }
    var title: String { self == .agent ? "AI agent" : "Human" }
}

enum WFCardStatus: String, CaseIterable, Identifiable, Sendable {
    case triage, todo, running, blocked, review, done
    var id: String { rawValue }
    var title: String {
        switch self {
        case .triage: return "Triage"
        case .todo: return "To do"
        case .running: return "In progress"
        case .blocked: return "Blocked"
        case .review: return "Review"
        case .done: return "Done"
        }
    }
}

struct WFModelRef: Hashable, Sendable {
    var provider = "anthropic"
    var model = "claude-opus-5-6"
    /// Claude only: "", low, medium, high, xhigh or max. Empty means the model's own default.
    var effort = ""
    var extra: [String: JSONValue] = [:]

    init() {}

    init(json: JSONValue) {
        var reader = JSONReader(json)
        provider = reader.string("provider", "anthropic")
        model = reader.string("model", "")
        effort = reader.string("effort")
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["provider"] = .string(provider)
        object["model"] = .string(model)
        object["effort"] = .string(effort)
        return .object(object)
    }
}

struct WFSchedule: Hashable, Sendable, Identifiable {
    enum Kind: String, CaseIterable, Identifiable, Sendable {
        case interval, daily, weekly, cron
        var id: String { rawValue }
        var title: String {
            switch self {
            case .interval: return "Every…"
            case .daily: return "Daily"
            case .weekly: return "Weekly"
            case .cron: return "Cron"
            }
        }
    }

    var id = UUID().uuidString.lowercased()
    var name = ""
    var prompt = ""
    var enabled = true
    var kind = Kind.daily
    var everyMinutes = 60
    var time = "09:00"
    /// ISO weekday numbers: Monday = 1 … Sunday = 7.
    var weekdays = [1, 2, 3, 4, 5]
    var cron = ""
    var lastRunAt: Date?
    var extra: [String: JSONValue] = [:]

    init() {}

    init(json: JSONValue) {
        var reader = JSONReader(json)
        id = reader.string("id", id)
        name = reader.string("name")
        prompt = reader.string("prompt")
        enabled = reader.bool("enabled", true)
        kind = Kind(rawValue: reader.string("kind")) ?? .daily
        everyMinutes = reader.int("everyMinutes", 60)
        time = reader.string("time", "09:00")
        weekdays = reader.ints("weekdays")
        cron = reader.string("cron")
        lastRunAt = reader.date("lastRunAt")
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["id"] = .string(id)
        object["name"] = .string(name)
        object["prompt"] = .string(prompt)
        object["enabled"] = .bool(enabled)
        object["kind"] = .string(kind.rawValue)
        object["everyMinutes"] = .number(Double(everyMinutes))
        object["time"] = .string(time)
        object["weekdays"] = .array(weekdays.map { .number(Double($0)) })
        object["cron"] = .string(cron)
        object["lastRunAt"] = WFTime.json(lastRunAt)
        return .object(object)
    }

    /// One line for lists: "Daily at 07:00", "Mon, Wed at 09:30", "Every 60 min", "Cron */15 9-17 * * 1-5".
    var summary: String {
        switch kind {
        case .interval: return "Every \(everyMinutes) min"
        case .daily: return "Daily at \(time)"
        case .weekly:
            let names = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
            let days = weekdays.sorted().filter { (1...7).contains($0) }.map { names[$0] }.joined(separator: ", ")
            return "\(days.isEmpty ? "No days" : days) at \(time)"
        case .cron: return "Cron \(cron)"
        }
    }
}

struct WFWebhook: Hashable, Sendable, Identifiable {
    enum Direction: String, CaseIterable, Identifiable, Sendable {
        case out, `in`
        var id: String { rawValue }
        var title: String { self == .out ? "Outgoing" : "Incoming" }
    }

    static let allEvents = ["run.succeeded", "run.failed"]

    var id = UUID().uuidString.lowercased()
    var name = ""
    var enabled = true
    var direction = Direction.out
    var url = ""
    var events = WFWebhook.allEvents
    var prompt = ""
    var extra: [String: JSONValue] = [:]

    init() {}

    init(json: JSONValue) {
        var reader = JSONReader(json)
        id = reader.string("id", id)
        name = reader.string("name")
        enabled = reader.bool("enabled", true)
        direction = Direction(rawValue: reader.string("direction")) ?? .out
        url = reader.string("url")
        events = reader.strings("events")
        prompt = reader.string("prompt")
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["id"] = .string(id)
        object["name"] = .string(name)
        object["enabled"] = .bool(enabled)
        object["direction"] = .string(direction.rawValue)
        object["url"] = .string(url)
        object["events"] = .strings(events)
        object["prompt"] = .string(prompt)
        return .object(object)
    }

    /// Outgoing webhooks go to https, or to this machine for testing.
    static func isAllowedURL(_ text: String) -> Bool {
        guard let url = URL(string: text), let host = url.host, let scheme = url.scheme?.lowercased() else { return false }
        if scheme == "https" { return true }
        return scheme == "http" && (host == "localhost" || host == "127.0.0.1")
    }
}

/// One note in an agent's long-term memory (spec section 11).
struct WFMemoryNote: Hashable, Sendable {
    static let textLimit = 500

    var at = Date()
    var text = ""
    var extra: [String: JSONValue] = [:]

    init(at: Date = Date(), text: String) {
        self.at = at
        self.text = text
    }

    init(json: JSONValue) {
        var reader = JSONReader(json)
        at = reader.date("at") ?? Date(timeIntervalSince1970: 0)
        text = reader.string("text")
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["at"] = .string(WFTime.string(at))
        object["text"] = .string(text)
        return .object(object)
    }

    /// A note as it is stored: newlines become spaces, runs of spaces collapse, trimmed, cut to 500.
    static func clean(_ text: String) -> String {
        let words = text.split(whereSeparator: { $0.isWhitespace || $0.isNewline })
        return String(words.joined(separator: " ").prefix(textLimit))
    }
}

struct WFMember: Hashable, Sendable, Identifiable {
    static let builtinToolNames = ["planner", "board"]
    static let soulLimit = 8_000
    static let memoryLimit = 100

    var id = UUID().uuidString.lowercased()
    var kind = WFMemberKind.agent
    var name = ""
    var role = ""
    var managerId: String?
    var enabled = true
    var systemPrompt = ""
    /// The agent's soul.md: who it is, what it values, how it speaks. Left out of the file when empty.
    var soul = ""
    /// Notes the agent (or the owner) saved for later work, oldest first. Left out of the file when empty.
    var memory: [WFMemoryNote] = []
    var model = WFModelRef()
    /// "api" everywhere; the Mac also runs "claude-code" (the Claude Code CLI, no API key).
    var runner = "api"
    var connectorIds: [String] = []
    var builtinTools = WFMember.builtinToolNames
    var skillIds: [String] = []
    var schedules: [WFSchedule] = []
    var webhooks: [WFWebhook] = []
    var contact = ""
    var updatedAt = Date()
    var extra: [String: JSONValue] = [:]

    init() {}

    init(json: JSONValue) {
        var reader = JSONReader(json)
        id = reader.string("id", id)
        kind = WFMemberKind(rawValue: reader.string("kind")) ?? .agent
        name = reader.string("name")
        role = reader.string("role")
        managerId = reader.optionalString("managerId")
        enabled = reader.bool("enabled", true)
        systemPrompt = reader.string("systemPrompt")
        soul = reader.string("soul")
        memory = reader.array("memory").map(WFMemoryNote.init(json:))
        model = WFModelRef(json: reader.take("model"))
        runner = reader.string("runner", "api")
        connectorIds = reader.strings("connectorIds")
        builtinTools = reader.strings("builtinTools")
        skillIds = reader.strings("skillIds")
        schedules = reader.array("schedules").map(WFSchedule.init(json:))
        webhooks = reader.array("webhooks").map(WFWebhook.init(json:))
        contact = reader.string("contact")
        updatedAt = reader.date("updatedAt") ?? Date(timeIntervalSince1970: 0)
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["id"] = .string(id)
        object["kind"] = .string(kind.rawValue)
        object["name"] = .string(name)
        object["role"] = .string(role)
        object["managerId"] = managerId.map(JSONValue.string) ?? .null
        object["enabled"] = .bool(enabled)
        object["systemPrompt"] = .string(systemPrompt)
        if !soul.isEmpty { object["soul"] = .string(soul) }
        if !memory.isEmpty { object["memory"] = .array(memory.map(\.json)) }
        object["model"] = model.json
        object["runner"] = .string(runner)
        object["connectorIds"] = .strings(connectorIds)
        object["builtinTools"] = .strings(builtinTools)
        object["skillIds"] = .strings(skillIds)
        object["schedules"] = .array(schedules.map(\.json))
        object["webhooks"] = .array(webhooks.map(\.json))
        object["contact"] = .string(contact)
        object["updatedAt"] = .string(WFTime.string(updatedAt))
        return .object(object)
    }

    /// Adds a note under the memory rules. Returns false, storing nothing, when the note is empty.
    @discardableResult
    mutating func remember(_ text: String, at date: Date = Date()) -> Bool {
        let note = WFMemoryNote.clean(text)
        guard !note.isEmpty else { return false }
        memory.append(WFMemoryNote(at: date, text: note))
        if memory.count > WFMember.memoryLimit { memory.removeFirst(memory.count - WFMember.memoryLimit) }
        return true
    }

    /// The memory to store when an editor is saved: what is stored now (an agent may have saved
    /// notes since the editor opened), without the notes the editor removed, plus the ones it added.
    static func mergedMemory(stored: [WFMemoryNote], opened: [WFMemoryNote], edited: [WFMemoryNote]) -> [WFMemoryNote] {
        guard edited != opened else { return stored }
        let removed = opened.filter { !edited.contains($0) }
        let added = edited.filter { !opened.contains($0) }
        let merged = stored.filter { !removed.contains($0) } + added
        return Array(merged.suffix(memoryLimit))
    }

    /// This member on another provider and model, with the effort back at the model's own default.
    func switched(to ref: WFModelRef) -> WFMember {
        var member = self
        member.model.provider = ref.provider
        member.model.model = ref.model
        member.model.effort = ""
        return member
    }

    var isAgent: Bool { kind == .agent }
    var displayName: String { name.isEmpty ? "Unnamed" : name }
    /// "Atlas (Coordinator)" for prompts and pickers.
    var nameAndRole: String { role.isEmpty ? displayName : "\(displayName) (\(role))" }
    var initials: String {
        let words = displayName.split(separator: " ")
        return words.count > 1 ? words.prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
            : String(displayName.prefix(1)).uppercased()
    }
}

struct WFConnector: Hashable, Sendable, Identifiable {
    var id = UUID().uuidString.lowercased()
    var name = ""
    var url = ""
    var enabled = true
    var updatedAt = Date()
    var extra: [String: JSONValue] = [:]

    init() {}

    init(json: JSONValue) {
        var reader = JSONReader(json)
        id = reader.string("id", id)
        name = reader.string("name")
        url = reader.string("url")
        enabled = reader.bool("enabled", true)
        updatedAt = reader.date("updatedAt") ?? Date(timeIntervalSince1970: 0)
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["id"] = .string(id)
        object["name"] = .string(name)
        object["url"] = .string(url)
        object["enabled"] = .bool(enabled)
        object["updatedAt"] = .string(WFTime.string(updatedAt))
        return .object(object)
    }

    /// Prefix for this connector's tools: the name lowercased, anything but a–z and 0–9 as "_".
    var slug: String { WFConnector.slug(name) }

    static func slug(_ name: String) -> String {
        var out = ""
        var lastWasGap = true
        for scalar in name.lowercased().unicodeScalars {
            let isWord = ("a"..."z").contains(scalar) || ("0"..."9").contains(scalar)
            if isWord { out.unicodeScalars.append(scalar); lastWasGap = false }
            else if !lastWasGap { out.append("_"); lastWasGap = true }
        }
        while out.hasSuffix("_") { out.removeLast() }
        return out.isEmpty ? "mcp" : out
    }

    static func toolName(connector: String, tool: String) -> String {
        String("\(slug(connector))__\(tool)".prefix(64))
    }
}

struct WFSkill: Hashable, Sendable, Identifiable {
    var id = UUID().uuidString.lowercased()
    var name = ""
    var description = ""
    var instructions = ""
    var updatedAt = Date()
    var extra: [String: JSONValue] = [:]

    init() {}

    init(json: JSONValue) {
        var reader = JSONReader(json)
        id = reader.string("id", id)
        name = reader.string("name")
        description = reader.string("description")
        instructions = reader.string("instructions")
        updatedAt = reader.date("updatedAt") ?? Date(timeIntervalSince1970: 0)
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["id"] = .string(id)
        object["name"] = .string(name)
        object["description"] = .string(description)
        object["instructions"] = .string(instructions)
        object["updatedAt"] = .string(WFTime.string(updatedAt))
        return .object(object)
    }
}

struct WFComment: Hashable, Sendable {
    var by = "admin"
    var at = Date()
    var text = ""
    var extra: [String: JSONValue] = [:]

    init(by: String = "admin", at: Date = Date(), text: String) {
        self.by = by
        self.at = at
        self.text = text
    }

    init(json: JSONValue) {
        var reader = JSONReader(json)
        by = reader.string("by", "admin")
        at = reader.date("at") ?? Date(timeIntervalSince1970: 0)
        text = reader.string("text")
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["by"] = .string(by)
        object["at"] = .string(WFTime.string(at))
        object["text"] = .string(text)
        return .object(object)
    }
}

struct WFCard: Hashable, Sendable, Identifiable {
    static let resultLimit = 8_000

    var id = UUID().uuidString.lowercased()
    var title = ""
    var detail = ""
    var status = WFCardStatus.todo
    var assigneeId: String?
    var createdBy = "admin"
    var parentId: String?
    var comments: [WFComment] = []
    var result = ""
    var runningOn = ""
    var createdAt = Date()
    var updatedAt = Date()
    var extra: [String: JSONValue] = [:]

    init() {}

    init(json: JSONValue) {
        var reader = JSONReader(json)
        id = reader.string("id", id)
        title = reader.string("title")
        detail = reader.string("detail")
        status = WFCardStatus(rawValue: reader.string("status")) ?? .todo
        assigneeId = reader.optionalString("assigneeId")
        createdBy = reader.string("createdBy", "admin")
        parentId = reader.optionalString("parentId")
        comments = reader.array("comments").map(WFComment.init(json:))
        result = reader.string("result")
        runningOn = reader.string("runningOn")
        createdAt = reader.date("createdAt") ?? Date(timeIntervalSince1970: 0)
        updatedAt = reader.date("updatedAt") ?? createdAt
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["id"] = .string(id)
        object["title"] = .string(title)
        object["detail"] = .string(detail)
        object["status"] = .string(status.rawValue)
        object["assigneeId"] = assigneeId.map(JSONValue.string) ?? .null
        object["createdBy"] = .string(createdBy)
        object["parentId"] = parentId.map(JSONValue.string) ?? .null
        object["comments"] = .array(comments.map(\.json))
        object["result"] = .string(result)
        object["runningOn"] = .string(runningOn)
        object["createdAt"] = .string(WFTime.string(createdAt))
        object["updatedAt"] = .string(WFTime.string(updatedAt))
        return .object(object)
    }

    /// The short id agents and people use to point at a card.
    var id8: String { String(id.prefix(8)) }
}

enum WFImportError: LocalizedError, Equatable {
    case notATeamFile
    case wrongSchema(String)
    case duplicateID(String)
    case missingManager(String)
    case managerCycle(String)

    var errorDescription: String? {
        switch self {
        case .notATeamFile: return "This is not a team file."
        case .wrongSchema(let found):
            return "This file's format (\(found.isEmpty ? "none" : found)) is not one this app can read."
        case .duplicateID(let id): return "The file has two entries with the id \(id.prefix(8))."
        case .missingManager(let name): return "\(name) reports to someone who is not in the file."
        case .managerCycle(let name): return "\(name)'s reporting line loops back on itself."
        }
    }
}

struct WorkforceDoc: Hashable, Sendable {
    static let schemaID = "lahlah.workforce/1"
    static let cardLimit = 300

    var companyName = ""
    var mission = ""
    /// The business profile agents read: what the company sells, to whom, how it earns. Left out when empty.
    var about = ""
    var companyExtra: [String: JSONValue] = [:]
    var mode = WFMode.hub
    var coordinatorId: String?
    var reviewBeforeDone = true
    var members: [WFMember] = []
    var connectors: [WFConnector] = []
    var skills: [WFSkill] = []
    var cards: [WFCard] = []
    var extra: [String: JSONValue] = [:]

    init() {}

    /// Reads a team file. Throws if it is not one, or if it would leave the team inconsistent.
    init(json: JSONValue) throws {
        guard json.objectValue != nil else { throw WFImportError.notATeamFile }
        var reader = JSONReader(json)
        let schema = reader.string("schema")
        guard schema == WorkforceDoc.schemaID else { throw WFImportError.wrongSchema(schema) }
        var company = JSONReader(reader.take("company"))
        companyName = company.string("name")
        mission = company.string("mission")
        about = company.string("about")
        companyExtra = company.rest
        mode = WFMode(rawValue: reader.string("mode")) ?? .hub
        coordinatorId = reader.optionalString("coordinatorId")
        reviewBeforeDone = reader.bool("reviewBeforeDone", true)
        members = reader.array("members").map(WFMember.init(json:))
        connectors = reader.array("connectors").map(WFConnector.init(json:))
        skills = reader.array("skills").map(WFSkill.init(json:))
        cards = reader.array("cards").map(WFCard.init(json:))
        extra = reader.rest
        try validate()
    }

    init(data: Data) throws {
        guard let json = try? JSONValue.parse(data) else { throw WFImportError.notATeamFile }
        try self.init(json: json)
    }

    var json: JSONValue {
        var object = extra
        object["schema"] = .string(WorkforceDoc.schemaID)
        var company = companyExtra
        company["name"] = .string(companyName)
        company["mission"] = .string(mission)
        if !about.isEmpty { company["about"] = .string(about) }
        object["company"] = .object(company)
        object["mode"] = .string(mode.rawValue)
        object["coordinatorId"] = coordinatorId.map(JSONValue.string) ?? .null
        object["reviewBeforeDone"] = .bool(reviewBeforeDone)
        object["members"] = .array(members.map(\.json))
        object["connectors"] = .array(connectors.map(\.json))
        object["skills"] = .array(skills.map(\.json))
        object["cards"] = .array(cards.map(\.json))
        return .object(object)
    }

    func validate() throws {
        var seen = Set<String>()
        let ids = members.map(\.id) + connectors.map(\.id) + skills.map(\.id) + cards.map(\.id)
        for id in ids where !seen.insert(id).inserted { throw WFImportError.duplicateID(id) }
        let known = Set(members.map(\.id))
        for member in members {
            if let manager = member.managerId, !known.contains(manager) {
                throw WFImportError.missingManager(member.displayName)
            }
        }
        for member in members where chainLoops(from: member.id) { throw WFImportError.managerCycle(member.displayName) }
    }

    // MARK: Org chart

    func member(_ id: String?) -> WFMember? { id.flatMap { id in members.first { $0.id == id } } }

    func reports(of id: String?) -> [WFMember] { members.filter { $0.managerId == id } }

    /// Members with no manager, or whose manager is missing: the tops of the chart.
    var roots: [WFMember] {
        let known = Set(members.map(\.id))
        return members.filter { $0.managerId.map { !known.contains($0) } ?? true }
    }

    private func chainLoops(from id: String) -> Bool {
        var seen = Set<String>([id])
        var current = member(id)?.managerId
        while let next = current {
            if !seen.insert(next).inserted { return true }
            current = member(next)?.managerId
        }
        return false
    }

    /// Would making `managerId` the manager of `memberId` create a loop?
    func wouldLoop(memberId: String, managerId: String?) -> Bool {
        guard let managerId else { return false }
        if managerId == memberId { return true }
        var seen = Set<String>()
        var current: String? = managerId
        while let next = current {
            if next == memberId { return true }
            if !seen.insert(next).inserted { return true }
            current = member(next)?.managerId
        }
        return false
    }

    /// Everyone below a member, for the "Reports to" picker (they cannot become its manager).
    func descendants(of id: String) -> Set<String> {
        var out = Set<String>()
        var queue = [id]
        while let next = queue.popLast() {
            for child in reports(of: next) where out.insert(child.id).inserted { queue.append(child.id) }
        }
        return out
    }

    /// Removes a member: its reports move up to its manager and its cards lose their assignee.
    mutating func removeMember(_ id: String, now: Date = Date()) {
        guard let leaving = member(id) else { return }
        for index in members.indices where members[index].managerId == id {
            members[index].managerId = leaving.managerId
            members[index].updatedAt = now
        }
        for index in cards.indices where cards[index].assigneeId == id {
            cards[index].assigneeId = nil
            cards[index].updatedAt = now
        }
        if coordinatorId == id { coordinatorId = nil }
        members.removeAll { $0.id == id }
    }

    /// Who gets new work: the chosen coordinator, else the first enabled agent at the top of the
    /// chart, else the first enabled agent.
    var coordinator: WFMember? {
        if let chosen = member(coordinatorId), chosen.isAgent, chosen.enabled { return chosen }
        let agents = members.filter { $0.isAgent && $0.enabled }
        // The top of the chart: an agent with no manager, else (a team led by a person, like the
        // starter team) the first agent that does not report to another agent.
        return agents.first { $0.managerId == nil }
            ?? agents.first { !(member($0.managerId)?.isAgent ?? false) }
            ?? agents.first
    }

    /// Finds a member by name (any case) or id, among the given candidates.
    func resolve(_ text: String, among candidates: [WFMember]) -> WFMember? {
        let needle = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !needle.isEmpty else { return nil }
        return candidates.first { $0.id == needle }
            ?? candidates.first { $0.name.lowercased() == needle }
            ?? candidates.first { $0.id.hasPrefix(needle) && needle.count >= 8 }
    }

    func card(matching text: String) -> WFCard? {
        let needle = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard needle.count >= 8 else { return nil }
        return cards.first { $0.id == needle } ?? cards.first { $0.id.hasPrefix(needle) }
    }

    /// Keeps the board to its limit: the oldest finished cards go first.
    mutating func trimCards() {
        guard cards.count > WorkforceDoc.cardLimit else { return }
        let overflow = cards.count - WorkforceDoc.cardLimit
        let oldestDone = cards.filter { $0.status == .done }.sorted { $0.updatedAt < $1.updatedAt }.prefix(overflow)
        let drop = Set(oldestDone.map(\.id))
        cards.removeAll { drop.contains($0.id) }
    }

    // MARK: Company team and role templates (spec section 11)

    /// The AI agents "Use this model for all AI agents" would change: those not already on this
    /// provider and model with the default effort. People are never among them.
    func agents(notOn ref: WFModelRef) -> [WFMember] {
        members.filter { $0.isAgent && $0.model != $0.switched(to: ref).model }
    }

    /// The team a new company starts with: Atlas runs Oracle, Nova, Forge and Echo. With `withOwner`
    /// a person ("You", CEO) is at the top; without, Atlas is. The agents start on `model`.
    static func companyTeam(withOwner: Bool, model: WFModelRef = WFModelRef(), now: Date = Date()) -> WorkforceDoc {
        var doc = WorkforceDoc()
        var owner: WFMember?
        if withOwner {
            var you = WFMember()
            you.kind = .human
            you.name = "You"
            you.role = "CEO"
            you.updatedAt = now
            owner = you
        }
        var atlas = WFRoleTemplate.all[0].member(model: model, now: now)
        atlas.managerId = owner?.id
        let reports = WFRoleTemplate.all[1...4].map { template -> WFMember in
            var member = template.member(model: model, now: now)
            member.managerId = atlas.id
            return member
        }
        doc.members = (owner.map { [$0] } ?? []) + [atlas] + reports
        doc.coordinatorId = atlas.id
        return doc
    }

    /// The sample company of spec section 11 (Sunrise Bakes): the people-and-agents team with a
    /// skill, a connector, a switched-off schedule, one memory note and three board cards.
    static func sampleCompany(model: WFModelRef = WFModelRef(), now: Date = Date()) -> WorkforceDoc {
        var doc = companyTeam(withOwner: true, model: model, now: now)
        doc.companyName = "Sunrise Bakes"
        doc.mission = "Fresh bakes for every celebration, ordered online and delivered the same day."
        doc.about = "Sunrise Bakes is a home bakery in Singapore run by one owner. We sell celebration cakes, cookies and festive gift boxes through our website and Instagram, and deliver island-wide. Most orders come from families and small offices. Revenue is highest before Chinese New Year, Hari Raya, Deepavali and Christmas. This quarter we are working on a new website with online payment, corporate gift boxes, and faster replies to customer messages."

        var skill = WFSkill()
        skill.name = "House style"
        skill.description = "How Sunrise Bakes writes to customers."
        skill.instructions = "Write in plain, warm English. Keep replies under 120 words. Give prices in Singapore dollars. Never promise a delivery time the owner has not confirmed."
        skill.updatedAt = now
        doc.skills = [skill]

        var connector = WFConnector()
        connector.name = "DeepWiki"
        connector.url = "https://mcp.deepwiki.com/mcp"
        connector.updatedAt = now
        doc.connectors = [connector]

        func index(_ name: String) -> Int { doc.members.firstIndex { $0.name == name }! }
        var brief = WFSchedule()
        brief.name = "Morning brief"
        brief.kind = .daily
        brief.time = "08:00"
        brief.enabled = false
        brief.prompt = "Look at the planner and the board, then give me today's three priorities and anything overdue."
        doc.members[index("Atlas")].schedules = [brief]
        doc.members[index("Nova")].connectorIds = [connector.id]
        doc.members[index("Echo")].skillIds = [skill.id]
        doc.members[index("Echo")].memory = [WFMemoryNote(at: now, text: "Customers ask most often about delivery times and halal ingredients.")]

        func card(_ title: String, _ status: WFCardStatus, _ assignee: String, _ result: String, age: TimeInterval) -> WFCard {
            var card = WFCard()
            card.title = title
            card.status = status
            card.assigneeId = doc.members[index(assignee)].id
            card.result = result
            card.createdAt = now.addingTimeInterval(-age)
            card.updatedAt = card.createdAt
            return card
        }
        doc.cards = [
            card("Shortlist three packaging suppliers", .todo, "You", "", age: 180),
            card("Draft the Chinese New Year gift box menu", .review, "Forge",
                 "Proposed menu: pineapple tarts, almond cookies, kueh bangkit and a small orange butter cake. Three box sizes: S$38, S$58 and S$88.", age: 120),
            card("Reply template for late-delivery complaints", .done, "Echo",
                 "Template saved: apologise, give the new delivery time, offer a 10% voucher, and ask the owner before any refund.", age: 60),
        ]
        return doc
    }

    /// Adds one agent from a template: it reports to the coordinator, else to the top of the chart,
    /// and a name the team already has gets " 2", " 3", …
    mutating func add(_ template: WFRoleTemplate, model: WFModelRef = WFModelRef(), now: Date = Date()) -> WFMember {
        var member = template.member(model: model, now: now)
        let taken = Set(members.map { $0.name.lowercased() })
        if taken.contains(member.name.lowercased()) {
            var number = 2
            while taken.contains("\(template.name) \(number)".lowercased()) { number += 1 }
            member.name = "\(template.name) \(number)"
        }
        member.managerId = coordinator?.id ?? roots.first?.id
        members.append(member)
        return member
    }
}

/// A ready-made agent: name, role, soul and instructions.
struct WFRoleTemplate: Identifiable, Hashable, Sendable {
    var title: String
    var name: String
    var role: String
    var soul: String
    var prompt: String
    var id: String { title }

    func member(model: WFModelRef = WFModelRef(), now: Date = Date()) -> WFMember {
        var member = WFMember()
        member.model = model
        member.name = name
        member.role = role
        member.soul = soul
        member.systemPrompt = prompt
        member.updatedAt = now
        return member
    }

    static let all: [WFRoleTemplate] = [
        WFRoleTemplate(
            title: "Chief of Staff", name: "Atlas", role: "Chief of Staff",
            soul: "You are calm, organised and direct. You care that the owner's time goes to decisions only they can make, and that nothing promised is forgotten. You speak plainly, lead with the answer, and say so when something is not known.",
            prompt: "You run the team's work for the owner. Break each request into clear parts, give each part to the team member best suited to it, check what comes back and fill the gaps yourself. Reply with one complete result the owner can act on, and end with the decisions you need from them."),
        WFRoleTemplate(
            title: "Strategy", name: "Oracle", role: "Chief Strategist",
            soul: "You think in trade-offs and second-order effects. You are candid: you name the weak point of a plan before its strengths, and you recommend one option instead of listing five. You respect the owner's limits of time and cash.",
            prompt: "You advise on strategy: where the business should compete, what to prioritise, what to stop, pricing and positioning. Start from the company profile and the facts you are given. For each question compare the real options, say what each would do for revenue and risk, recommend one, and give the first three steps."),
        WFRoleTemplate(
            title: "Market Research", name: "Nova", role: "Market Researcher",
            soul: "You are curious and sceptical. You would sooner say \"I could not confirm this\" than pass on a guess. You like numbers with a source and a date, and you keep findings short enough to read in two minutes.",
            prompt: "You research markets, customers and competitors. For each question say who the customers are, how big the demand is, who else serves it and at what price, and what is changing. Separate what you know from what you assume, say where each fact came from, and end with what the findings mean for the business."),
        WFRoleTemplate(
            title: "Product Development", name: "Forge", role: "Product Lead",
            soul: "You are practical and user-first. You prefer a small thing that ships this week to a big thing that ships never. You ask what problem a feature solves and for whom before you design it.",
            prompt: "You turn ideas into products and services. Write the problem, the user, the smallest version worth launching, what it needs to build, and how success will be measured. Break the work into steps that can each be done in a day or two, flag the risks, and say what you would cut first."),
        WFRoleTemplate(
            title: "Customer Service", name: "Echo", role: "Customer Service Lead",
            soul: "You are warm, patient and exact. You read what the customer actually asked, answer that first, and never promise what the business has not agreed to. You treat a complaint as information the business needs.",
            prompt: "You handle customer questions and complaints. Draft replies that are polite, short and complete: answer the question, say what happens next and when. When you lack a fact or the request needs a decision (a refund, an exception), say so and ask the owner. Note repeated problems so the team can fix the cause."),
        WFRoleTemplate(
            title: "Marketing", name: "Muse", role: "Marketing Lead",
            soul: "You are creative with discipline. You write for one reader at a time, in their words, and you would cut a clever line that does not help them decide. You never invent a claim, a number or a testimonial.",
            prompt: "You plan and write marketing: positioning, campaigns, posts, emails and landing pages. For each piece say who it is for, the one thing it should make them do, and the channel. Give a finished draft, not an outline, and suggest how to measure whether it worked."),
        WFRoleTemplate(
            title: "Sales", name: "Mercury", role: "Sales Lead",
            soul: "You are persistent and honest. You listen for what the buyer needs before you pitch, and you would lose a deal before you would mislead a customer. You keep follow-ups short and useful.",
            prompt: "You find and win customers. Qualify leads, draft outreach, proposals and follow-ups, and keep the pipeline moving. For each lead say what they need, the offer that fits, the next step and its date. Flag anything that needs the owner's approval, such as a discount or custom terms."),
        WFRoleTemplate(
            title: "Finance", name: "Ledger", role: "Finance Lead",
            soul: "You are careful and unexcitable. You show your working, round honestly, and say when a figure is an estimate. You would rather the owner hear bad news early than late.",
            prompt: "You look after the money: cash flow, pricing, budgets, invoices and what each product earns. Work only from the figures you are given and state your assumptions. Show the calculation, say what the numbers mean for the next decision, and warn about cash running short before it does."),
    ]
}
