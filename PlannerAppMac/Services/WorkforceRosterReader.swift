import Foundation

/// Reads this Mac's own workforce for the team mirror (`WorkforceDoc.mirror`): the staff agents in
/// `~/.claude/agents` with their reporting lines from COMPANY.md, and the people in the HR roster
/// the HR agent keeps in the workspace (`human-workforce.json`).
///
/// From an agent file it takes the name, role, model, tools, skills and instructions. From the HR
/// roster it takes only each person's name, job title, department, kind of employment and manager:
/// nothing else in that file (dates, schools, leave, HRMS links) leaves this Mac.
enum WFRosterReader {
    static var hrURL: URL { HermesBridge.workspaceURL.appendingPathComponent("human-workforce.json") }

    /// The roster entry for one agent file.
    static func entry(for agent: AgentProfile, manager: String?) -> WFRoster.Agent {
        var entry = WFRoster.Agent()
        entry.id = agent.id
        entry.name = agent.displayName
        entry.role = agent.title
        entry.manager = manager
        entry.profile.prompt = agent.instructions
        entry.profile.summary = agent.summary
        entry.profile.model = agent.model ?? ""
        entry.profile.tools = agent.tools
        entry.profile.connectors = agent.connectors.map(\.name)
        entry.profile.skills = agent.skills
        return entry
    }

    /// The staff agents, plus any other agent file the team already links to (`linked`), so the
    /// copy of its file stays current too.
    static func read(linked: Set<String> = []) -> WFRoster {
        var roster = WFRoster()

        let profiles = AgentRoster.load()
        let lines = AgentRoster.reportingLines
        for id in AgentRoster.staffIDs + linked.subtracting(AgentRoster.staffIDs).sorted() {
            guard let agent = profiles[id] else { continue }
            roster.agents.append(entry(for: agent, manager: lines[id]))
        }
        if profiles["atlas"] != nil { roster.coordinator = "atlas" }

        if let data = try? Data(contentsOf: hrURL), let json = try? JSONValue.parse(data) {
            let hr = WFRoster.people(hr: json)
            roster.companyName = hr.company
            roster.owner = hr.owner
            roster.people = hr.people
        }
        // The agents know the owner by the name in COMPANY.md; the chart uses the same one.
        if !roster.agents.isEmpty, FileManager.default.fileExists(atPath: AgentRoster.companyURL.path) {
            let principal = AgentRoster.principal(fallback: roster.owner?.name ?? "You")
            var owner = roster.owner ?? WFRoster.Person()
            if owner.slug.isEmpty { owner.slug = "owner" }
            owner.name = principal.name
            if owner.role.isEmpty { owner.role = principal.title == "Principal" ? "Owner" : principal.title }
            roster.owner = owner
        }
        return roster
    }
}
