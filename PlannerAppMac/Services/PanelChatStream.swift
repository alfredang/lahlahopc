import Foundation

// Turns the JSON lines Claude Code (`--output-format stream-json`) and Codex (`exec --json`)
// print into the few events the agent panel shows, folds those events into the chat, and builds
// the arguments for one turn. Pure, and the same behaviour as LahLah Video's `agent/stream.ts`.

/// What the agent may do. Full access is the panel's long-standing choice (no permission
/// prompts); "Ask only" can read files and answer, nothing else.
enum PanelChatAccess: String, CaseIterable, Identifiable {
    case full, ask

    var id: String { rawValue }
    var title: String { self == .full ? "Full access" : "Ask only" }
}

enum PanelChatEvent: Equatable {
    case session(String)
    /// A piece of the reply as it is typed (Claude Code only).
    case delta(String)
    /// A whole reply message. Replaces the pieces streamed since the last one.
    case text(String)
    /// The agent is using a tool: one short line for the activity list.
    case step(String)
    case done(ok: Bool, error: String?)
}

struct PanelChatMessage: Codable, Identifiable, Equatable {
    enum Role: String, Codable { case user, agent, error }

    var id = UUID()
    var role: Role
    var text: String
    /// Tool activity that led to this reply.
    var steps: [String] = []
    /// Still being written.
    var live = false
}

struct PanelChatTurn {
    var messages: [PanelChatMessage]
    var session: String?
    var finished = false

    /// Folds one event into the turn.
    mutating func apply(_ event: PanelChatEvent) {
        guard !finished else { return }
        switch event {
        case .session(let id):
            session = id
        case .done(let ok, let error):
            for index in messages.indices { messages[index].live = false }
            messages.removeAll { $0.role == .agent && $0.text.trimmed.isEmpty && $0.steps.isEmpty }
            if !ok { messages.append(PanelChatMessage(role: .error, text: error ?? "The agent stopped with an error.")) }
            finished = true
        case .delta(let text):
            withLiveReply { $0.text += text }
        case .text(let text):
            // The whole message has arrived: close this bubble so the next text starts a new one.
            withLiveReply { $0.text = text.trimmed; $0.live = false }
        case .step(let label):
            // Text streamed before a step stays in its own (closed) bubble.
            if let last = messages.indices.last, messages[last].live, !messages[last].text.trimmed.isEmpty {
                messages[last].live = false
            }
            withLiveReply { $0.steps.append(label) }
        }
    }

    /// The reply being written: the last message when it is a live agent message, else a new one.
    private mutating func withLiveReply(_ change: (inout PanelChatMessage) -> Void) {
        if messages.last.map({ $0.role == .agent && $0.live }) != true {
            messages.append(PanelChatMessage(role: .agent, text: "", live: true))
        }
        change(&messages[messages.count - 1])
    }
}

enum PanelChatStream {
    static func claude(_ line: String) -> [PanelChatEvent] {
        guard let m = object(line) else { return [] }
        // Sub-agents report through their parent; only the main thread is shown.
        if m["parent_tool_use_id"] is String { return [] }
        let session = m["session_id"] as? String
        switch m["type"] as? String {
        case "system":
            return m["subtype"] as? String == "init" ? session.map { [.session($0)] } ?? [] : []
        case "stream_event":
            let event = m["event"] as? [String: Any]
            let delta = event?["delta"] as? [String: Any]
            guard event?["type"] as? String == "content_block_delta", delta?["type"] as? String == "text_delta",
                  let text = delta?["text"] as? String, !text.isEmpty else { return [] }
            return [.delta(text)]
        case "assistant":
            let content = (m["message"] as? [String: Any])?["content"] as? [[String: Any]] ?? []
            return content.compactMap { block in
                switch block["type"] as? String {
                case "text":
                    let text = block["text"] as? String ?? ""
                    return text.trimmed.isEmpty ? nil : .text(text)
                case "tool_use":
                    return .step(stepLabel(block["name"] as? String ?? "", block["input"] as? [String: Any] ?? [:]))
                default:
                    return nil
                }
            }
        case "result":
            var out: [PanelChatEvent] = session.map { [.session($0)] } ?? []
            let subtype = m["subtype"] as? String ?? ""
            let failed = (m["is_error"] as? Bool ?? false) || subtype.hasPrefix("error")
            out.append(failed ? .done(ok: false, error: quote(m["result"] as? String ?? subtype, 400)) : .done(ok: true, error: nil))
            return out
        default:
            return []
        }
    }

    static func codex(_ line: String) -> [PanelChatEvent] {
        guard let m = object(line), let type = m["type"] as? String else { return [] }
        switch type {
        case "thread.started":
            return (m["thread_id"] as? String).map { [.session($0)] } ?? []
        case "turn.completed":
            return [.done(ok: true, error: nil)]
        case "turn.failed":
            let message = (m["error"] as? [String: Any])?["message"] as? String
            return [.done(ok: false, error: quote(message ?? "Codex stopped with an error.", 400))]
        default:
            break
        }
        guard let item = m["item"] as? [String: Any], let kind = item["type"] as? String else { return [] }
        if type == "item.completed", kind == "agent_message", let text = item["text"] as? String, !text.trimmed.isEmpty {
            return [.text(text)]
        }
        guard type == "item.started" else { return [] }
        switch kind {
        case "command_execution":
            return [.step(stepLabel("Bash", ["command": item["command"] as? String ?? ""]))]
        case "mcp_tool_call":
            return [.step("Using \(item["server"] as? String ?? "a tool") › \(item["tool"] as? String ?? "")")]
        case "file_change", "web_search":
            return [.step(stepLabel(kind, [:]))]
        default:
            return []
        }
    }

    /// What a tool call looks like to someone watching.
    static func stepLabel(_ tool: String, _ input: [String: Any]) -> String {
        switch tool {
        case "Bash":
            let command = input["command"] as? String ?? ""
            // The bridge helper: say what happens to the plan, not the shell line.
            if let verb = command.range(of: #"planner["']? +["'](planner://)?[a-z]+"#, options: .regularExpression)
                .map({ command[$0].split(whereSeparator: { " \"'/".contains($0) }).last.map(String.init) ?? "" }) {
                return "Updating your plan: \(verb)"
            }
            return "Running: \(quote(command.isEmpty ? "a command" : command, 48))"
        case "Read", "Glob", "Grep":
            let path = input["file_path"] as? String ?? ""
            return path.hasSuffix("planner-state.json") ? "Reading your plan" : "Reading files"
        case "Write", "Edit", "file_change":
            return "Writing a file"
        case "WebSearch", "WebFetch", "web_search":
            return "Searching the web"
        case "Skill":
            return "Using the \(quote(input["skill"] as? String ?? "a", 30)) skill"
        case "Task", "Agent":
            return "Working on a sub-task"
        default:
            let name = tool.replacingOccurrences(of: "mcp__", with: "").replacingOccurrences(of: "__", with: " › ")
            return "Using \(quote(name, 40))"
        }
    }

    /// Arguments for one headless turn. The message itself goes in on stdin, and the model and
    /// session are separate arguments, never part of a shell line.
    static func arguments(claude: Bool, access: PanelChatAccess, model: String, session: String?) -> [String] {
        // A session id that could be read as a flag is dropped (a new conversation instead).
        let session = session.flatMap { valid($0) ? $0 : nil }
        if claude {
            var a = ["-p", "--verbose", "--output-format", "stream-json", "--include-partial-messages"]
            a += access == .full
                ? ["--permission-mode", "bypassPermissions"]
                : ["--permission-mode", "default", "--strict-mcp-config", "--tools", "Read,Glob,Grep",
                   "--allowedTools", "Read,Glob,Grep"]
            if !model.isEmpty { a += ["--model", model] }
            if let session { a += ["--resume", session] }
            return a
        }
        var a = ["exec"]
        if let session { a += ["resume", session] }
        a += ["--json", "--skip-git-repo-check"]
        if !model.isEmpty { a += ["-c", "model=\"\(model)\""] }
        a += ["-c", "sandbox_mode=\"\(access == .full ? "danger-full-access" : "read-only")\"",
              "-c", "approval_policy=\"never\"", "-"]
        return a
    }

    static func failure(_ stderr: String, code: Int32) -> String {
        let s = stderr.lowercased()
        if s.range(of: "not logged in|please run /login|login required|unauthorized|401|codex login", options: .regularExpression) != nil {
            return "The agent is not signed in. Open Terminal, run it once (claude or codex), sign in, then try again."
        }
        if s.range(of: "rate limit|usage limit|quota", options: .regularExpression) != nil {
            return "The agent has reached its usage limit for now. Try again later or switch agent."
        }
        if code == 127 { return "The agent's command line tool was not found on this Mac." }
        let last = stderr.split(separator: "\n").map { String($0).trimmed }.last { !$0.isEmpty }
        return last.map { quote($0, 300) } ?? "The agent stopped unexpectedly (code \(code))."
    }

    private static func valid(_ id: String) -> Bool {
        id.range(of: #"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"#, options: .regularExpression) != nil
    }

    private static func object(_ line: String) -> [String: Any]? {
        guard line.hasPrefix("{"), let data = line.data(using: .utf8) else { return nil }
        return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    }

    private static func quote(_ text: String, _ max: Int) -> String {
        let flat = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return flat.count > max ? String(flat.prefix(max - 1)) + "…" : flat
    }
}

private extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
