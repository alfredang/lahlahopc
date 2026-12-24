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

struct WFMember: Hashable, Sendable, Identifiable {
    static let builtinToolNames = ["planner", "board"]

    var id = UUID().uuidString.lowercased()
    var kind = WFMemberKind.agent
    var name = ""
    var role = ""
    var managerId: String?
    var enabled = true
    var systemPrompt = ""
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

    // MARK: Starter team

    static func starter(now: Date = Date()) -> WorkforceDoc {
        var doc = WorkforceDoc()
        func member(_ name: String, _ role: String, kind: WFMemberKind, manager: String?, prompt: String) -> WFMember {
            var member = WFMember()
            member.kind = kind
            member.name = name
            member.role = role
            member.managerId = manager
            member.systemPrompt = prompt
            member.updatedAt = now
            return member
        }
        let owner = member("You", "Owner", kind: .human, manager: nil, prompt: "")
        let atlas = member("Atlas", "Coordinator", kind: .agent, manager: owner.id,
                           prompt: "You run the team for the owner. Break each request into clear pieces, give each piece to the team member best suited to it, and return one result the owner can act on.")
        let nova = member("Nova", "Researcher", kind: .agent, manager: atlas.id,
                          prompt: "You find facts and options. Say where each fact comes from, separate what you know from what you assume, and keep the answer short enough to read in two minutes.")
        let quill = member("Quill", "Writer", kind: .agent, manager: atlas.id,
                           prompt: "You turn notes and findings into clear writing for the audience you are given. Use plain words, lead with the point, and keep the reader's next step obvious.")
        doc.members = [owner, atlas, nova, quill]
        doc.coordinatorId = atlas.id
        return doc
    }
}
