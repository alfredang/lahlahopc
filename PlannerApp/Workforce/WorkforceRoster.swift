import Foundation

// The team a Mac already has outside this app: its Claude Code agents and the people in its HR
// roster. The Mac reads them (PlannerAppMac/Services/WorkforceRosterReader.swift) and mirrors them
// into the team file, so the phone and tablet show the same org chart and each agent's
// configuration. Format: docs/WORKFORCE-SPEC.md, section 7 ("Mirrored members").

/// What a Claude Code agent file says about an agent, copied into the member so that a device
/// without the file can show it. Team file: `member.claudeProfile`.
struct WFClaudeProfile: Hashable, Sendable {
    /// The agent file's instructions. Used as the system prompt when the member has none of its own.
    var prompt = ""
    var summary = ""
    var model = ""
    /// Tools named in the agent file; empty means every Claude Code tool.
    var tools: [String] = []
    /// Outside systems the instructions say the agent uses ("Gmail", "Google Calendar").
    var connectors: [String] = []
    var skills: [String] = []
    var extra: [String: JSONValue] = [:]

    init() {}

    init?(json: JSONValue) {
        guard json.objectValue != nil else { return nil }
        var reader = JSONReader(json)
        prompt = reader.string("prompt")
        summary = reader.string("summary")
        model = reader.string("model")
        tools = reader.strings("tools")
        connectors = reader.strings("connectors")
        skills = reader.strings("skills")
        extra = reader.rest
    }

    var json: JSONValue {
        var object = extra
        object["prompt"] = .string(prompt)
        object["summary"] = .string(summary)
        object["model"] = .string(model)
        object["tools"] = .strings(tools)
        object["connectors"] = .strings(connectors)
        object["skills"] = .strings(skills)
        return .object(object)
    }
}

extension WFMember {
    /// The Claude Code agent file this member mirrors ("atlas" for `atlas.md`), if any.
    var claudeAgent: String? {
        get { extra["claudeAgent"]?.stringValue }
        set { extra["claudeAgent"] = newValue.map(JSONValue.string) }
    }

    var claudeProfile: WFClaudeProfile? {
        get { extra["claudeProfile"].flatMap(WFClaudeProfile.init(json:)) }
        set { extra["claudeProfile"] = newValue?.json }
    }

    /// The HR roster record this person mirrors, if any.
    var hrSlug: String? {
        get { extra["hrSlug"]?.stringValue }
        set { extra["hrSlug"] = newValue.map(JSONValue.string) }
    }

    var department: String {
        get { extra["department"]?.stringValue ?? "" }
        set { extra["department"] = newValue.isEmpty ? nil : .string(newValue) }
    }

    /// "Full-time", "Part-time", "Intern".
    var employment: String {
        get { extra["employment"]?.stringValue ?? "" }
        set { extra["employment"] = newValue.isEmpty ? nil : .string(newValue) }
    }

    /// The instructions a run uses when the member has none of its own and the agent file is not
    /// on this device.
    var mirroredPrompt: String { claudeProfile?.prompt ?? "" }

    /// One line for charts and lists: "Opus 5.5 · Claude Code", "claude-opus-5-6", "No model".
    var modelLine: String {
        let name = model.shortName
        if runner == "claude-code" { return name.isEmpty ? "Claude Code" : "\(name) · Claude Code" }
        return name.isEmpty ? "No model" : name
    }
}

extension WFModelRef {
    /// "claude-opus-5-5" → "Opus 5.5"; other providers' ids are shown as they are.
    var shortName: String {
        guard model.hasPrefix("claude-") else { return model }
        let parts = model.dropFirst(7).split(separator: "-").map(String.init)
        guard let family = parts.first, parts.dropFirst().allSatisfy({ Int($0) != nil && $0.count <= 2 }) else { return model }
        let version = parts.dropFirst().joined(separator: ".")
        return (family.prefix(1).uppercased() + family.dropFirst()) + (version.isEmpty ? "" : " \(version)")
    }
}

/// The agents and people a Mac found outside this app.
struct WFRoster: Hashable, Sendable {
    struct Agent: Hashable, Sendable {
        var id = ""                 // the agent file's name: "atlas"
        var name = ""
        var role = ""
        /// The agent it reports to (an `id` in this roster); nil means the owner.
        var manager: String?
        var profile = WFClaudeProfile()
    }

    struct Person: Hashable, Sendable {
        var slug = ""
        var name = ""
        var role = ""
        var department = ""
        var employment = ""
        /// The person they report to (a `slug` in this roster); nil means the owner.
        var manager: String?
    }

    var companyName = ""
    var owner: Person?
    var people: [Person] = []
    var agents: [Agent] = []
    /// The agent that gets new work when the team has no coordinator yet.
    var coordinator: String?

    var isEmpty: Bool { owner == nil && people.isEmpty && agents.isEmpty }

    /// Reads the HR roster file an HR agent keeps (`principal`, `operations`, `departments[].members`,
    /// `interns`; each person `name`, `position`, `department`, `type`, `slug`, `managers` by name).
    /// Only the name, job title, department, kind of employment and manager are taken.
    static func people(hr json: JSONValue) -> (company: String, owner: Person?, people: [Person]) {
        func person(_ value: JSONValue) -> (Person, [String])? {
            guard let name = value["name"].stringValue?.trimmingCharacters(in: .whitespaces), !name.isEmpty else { return nil }
            var person = Person()
            person.name = name
            let slug = value["slug"].stringValue ?? ""
            person.slug = slug.isEmpty ? WFRoster.slug(name) : slug
            person.role = value["position"].stringValue ?? ""
            person.department = value["department"].stringValue ?? ""
            person.employment = value["type"].stringValue ?? ""
            return (person, value["managers"].arrayValue?.compactMap(\.stringValue) ?? [])
        }
        var found: [(Person, [String])] = []
        if let operations = person(json["operations"]) { found.append(operations) }
        for department in json["departments"].arrayValue ?? [] {
            found += (department["members"].arrayValue ?? []).compactMap(person)
        }
        found += (json["interns"].arrayValue ?? []).compactMap(person)

        let owner = person(json["principal"])?.0
        var seen = Set<String>(owner.map { [$0.slug] } ?? [])
        found = found.filter { seen.insert($0.0.slug).inserted }
        let slugByName = Dictionary(found.map { ($0.0.name.lowercased(), $0.0.slug) }, uniquingKeysWith: { first, _ in first })
        let people = found.map { entry -> Person in
            var person = entry.0
            // The first manager who is on the roster; the owner (not in `found`) resolves to nil.
            person.manager = entry.1.lazy.compactMap { slugByName[$0.lowercased()] }.first { $0 != person.slug }
            return person
        }
        return (json["company"].stringValue ?? "", owner, people)
    }

    static func slug(_ name: String) -> String {
        name.lowercased().split { !$0.isLetter && !$0.isNumber }.joined(separator: "-")
    }
}

extension WorkforceDoc {
    /// Brings the roster into the team and returns the ids of members it removed.
    ///
    /// - The owner is the person at the top. A team that already has a person at the top keeps
    ///   that member, renamed.
    /// - People follow the roster: name, role, department and manager are refreshed, new people
    ///   are added, people who left the roster are removed.
    /// - Agents are added with their reporting line, and afterwards only the copy of their agent
    ///   file (`claudeProfile`) is refreshed: name, role, manager, model, tools and schedules are
    ///   then the app's to change.
    /// - `seen` remembers what was added before, so a member the user removed is not added again.
    /// - A member changes its `updatedAt` only when something about it changed.
    mutating func mirror(_ roster: WFRoster, seen: inout Set<String>, now: Date = Date()) -> [String] {
        var removed: [String] = []

        func touch(_ index: Int, _ change: (inout WFMember) -> Void) {
            var next = members[index]
            change(&next)
            guard next != members[index] else { return }
            next.updatedAt = now
            members[index] = next
        }
        func fill(_ member: inout WFMember, from person: WFRoster.Person) {
            member.kind = .human
            member.name = person.name
            if !person.role.isEmpty { member.role = person.role }
            member.hrSlug = person.slug
            member.department = person.department
            member.employment = person.employment
        }

        // 1. The owner.
        var ownerID = members.first { !$0.isAgent && $0.managerId == nil }?.id
        if let owner = roster.owner {
            if let index = members.firstIndex(where: { $0.hrSlug == owner.slug })
                ?? members.firstIndex(where: { !$0.isAgent && $0.managerId == nil && $0.hrSlug == nil }) {
                touch(index) { member in
                    fill(&member, from: owner)
                    member.managerId = nil
                }
                ownerID = members[index].id
            } else {
                var member = WFMember()
                member.builtinTools = []
                fill(&member, from: owner)
                if member.role.isEmpty { member.role = "Owner" }
                member.updatedAt = now
                members.insert(member, at: 0)
                ownerID = member.id
            }
            seen.insert("hr:\(owner.slug)")
        }

        // 2. People: add and refresh, then reporting lines, then the ones who left.
        if !roster.people.isEmpty {
            for person in roster.people {
                if let index = members.firstIndex(where: { $0.hrSlug == person.slug }) {
                    touch(index) { fill(&$0, from: person) }
                } else if !seen.contains("hr:\(person.slug)") {
                    var member = WFMember()
                    member.builtinTools = []
                    fill(&member, from: person)
                    member.managerId = ownerID
                    member.updatedAt = now
                    members.append(member)
                }
                seen.insert("hr:\(person.slug)")
            }
            let idBySlug = Dictionary(members.compactMap { member in member.hrSlug.map { ($0, member.id) } }, uniquingKeysWith: { first, _ in first })
            for person in roster.people {
                guard let index = members.firstIndex(where: { $0.hrSlug == person.slug }) else { continue }
                let manager = person.manager.flatMap { idBySlug[$0] } ?? ownerID
                guard manager != members[index].id, !wouldLoop(memberId: members[index].id, managerId: manager) else { continue }
                touch(index) { $0.managerId = manager }
            }
            let current = Set(roster.people.map(\.slug) + (roster.owner.map { [$0.slug] } ?? []))
            for member in members where member.hrSlug.map({ !current.contains($0) }) ?? false {
                removeMember(member.id, now: now)
                removed.append(member.id)
            }
        }

        // 3. Agents.
        var added: [String] = []
        for agent in roster.agents {
            if let index = members.firstIndex(where: { $0.claudeAgent == agent.id }) {
                touch(index) { member in
                    member.claudeProfile = agent.profile
                    if member.role.isEmpty { member.role = agent.role }
                }
            } else if !seen.contains("agent:\(agent.id)") {
                var member = WFMember()
                member.name = agent.name
                member.role = agent.role
                member.runner = "claude-code"
                member.model.model = agent.profile.model.hasPrefix("claude-") ? agent.profile.model : ""
                member.claudeAgent = agent.id
                member.claudeProfile = agent.profile
                member.managerId = ownerID
                member.updatedAt = now
                members.append(member)
                added.append(agent.id)
            }
            seen.insert("agent:\(agent.id)")
        }
        let idByAgent = Dictionary(members.compactMap { member in member.claudeAgent.map { ($0, member.id) } }, uniquingKeysWith: { first, _ in first })
        for agent in roster.agents where added.contains(agent.id) {
            guard let index = members.firstIndex(where: { $0.claudeAgent == agent.id }),
                  let manager = agent.manager.flatMap({ idByAgent[$0] }),
                  !wouldLoop(memberId: members[index].id, managerId: manager) else { continue }
            members[index].managerId = manager
        }

        // 4. Team-wide settings the roster can fill in.
        if coordinatorId.flatMap({ member($0) }) == nil, let lead = roster.coordinator.flatMap({ idByAgent[$0] }) {
            coordinatorId = lead
        }
        if companyName.isEmpty { companyName = roster.companyName }
        return removed
    }
}
