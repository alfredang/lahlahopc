import Foundation

/// One conversation with Claude Code or Codex, as the agent panel shows it. Saved in the
/// workspace (`chats/`, this Mac only) so earlier ones can be reopened.
struct PanelChatThread: Codable, Identifiable {
    var id = UUID()
    var session: String?
    var updated = Date()
    var messages: [PanelChatMessage] = []

    var title: String {
        let first = messages.first { $0.role == .user }?.text ?? "New chat"
        let flat = first.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return flat.count > 48 ? String(flat.prefix(47)) + "…" : flat
    }
}

/// Runs the user's own `claude` or `codex` headless, one process per message, in the Planner
/// workspace (whose `AGENTS.md` / `CLAUDE.md` tell it how to read and edit the plan), and
/// streams the JSON it prints into the chat.
@MainActor
final class PanelChat: ObservableObject {
    static let claude = PanelChat(agent: .claude)
    static let codex = PanelChat(agent: .codex)

    static func of(_ agent: TerminalAgent) -> PanelChat { agent == .codex ? codex : claude }

    let agent: TerminalAgent
    @Published private(set) var thread = PanelChatThread()
    @Published private(set) var running = false
    /// What is in the message box (kept here so it survives hiding the panel).
    @Published var draft = ""

    private var process: Process?
    private var turn: PanelChatTurn?
    private var stopped = false

    private init(agent: TerminalAgent) { self.agent = agent }

    // MARK: - Model and access

    static let accessKey = "panelChatAccess"

    /// (model id, menu title); the first is the default. "" leaves it to the CLI's own config.
    var models: [(id: String, title: String)] {
        agent == .claude
            ? [(TerminalAgent.claudeModel, "Sonnet"), ("opus", "Opus"), ("", "My default")]
            : [(TerminalAgent.codexModel, "Terra 6.1"), ("gpt-6.3-astra", "Astra 6.3"), ("", "My default")]
    }

    var modelKey: String { "panelChatModel.\(agent.rawValue)" }

    var model: String { UserDefaults.standard.string(forKey: modelKey) ?? models[0].id }

    private var access: PanelChatAccess {
        UserDefaults.standard.string(forKey: Self.accessKey).flatMap(PanelChatAccess.init) ?? .full
    }

    // MARK: - Sending

    func send(_ text: String) {
        let prompt = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return }
        // A voice note that lands mid-reply waits in the box.
        guard !running else {
            draft = draft.isEmpty ? prompt : "\(draft) \(prompt)"
            return
        }
        thread.messages.append(PanelChatMessage(role: .user, text: prompt))
        turn = PanelChatTurn(messages: thread.messages + [PanelChatMessage(role: .agent, text: "", live: true)],
                             session: thread.session)
        thread.messages = turn?.messages ?? thread.messages
        running = true
        stopped = false
        start(prompt: prompt)
    }

    private func start(prompt: String) {
        let arguments = PanelChatStream.arguments(claude: agent == .claude, access: access,
                                                  model: model, session: thread.session)
        let process = Process()
        // A login shell, so the user's own PATH applies; the CLI and its arguments are passed
        // as positional parameters, never spliced into the command line.
        process.executableURL = URL(fileURLWithPath: "/bin/zsh")
        process.arguments = ["-l", "-c", #"exec "$@""#, "zsh", agent.executable] + arguments
        process.environment = TerminalAgent.environment()
        process.currentDirectoryURL = HermesBridge.workspaceURL
        let input = Pipe(), output = Pipe(), errors = Pipe()
        process.standardInput = input
        process.standardOutput = output
        process.standardError = errors
        do {
            try process.run()
        } catch {
            apply([.done(ok: false, error: "Could not start \(agent.title): \(error.localizedDescription)")])
            return
        }
        self.process = process
        DispatchQueue.global().async {
            try? input.fileHandleForWriting.write(contentsOf: Data((prompt + "\n").utf8))
            try? input.fileHandleForWriting.close()
        }

        let claude = agent == .claude
        let errorTail = ErrorTail()
        let readers = DispatchGroup()
        DispatchQueue.global().async(group: readers) {
            while true {
                let chunk = errors.fileHandleForReading.availableData
                if chunk.isEmpty { break }
                errorTail.append(chunk)
            }
        }
        DispatchQueue.global().async(group: readers) {
            var pending = Data()
            while true {
                let chunk = output.fileHandleForReading.availableData
                if chunk.isEmpty { break }
                pending.append(chunk)
                var events: [PanelChatEvent] = []
                while let newline = pending.firstIndex(of: 0x0A) {
                    let line = String(decoding: pending[pending.startIndex..<newline], as: UTF8.self)
                    pending.removeSubrange(pending.startIndex...newline)
                    events += claude ? PanelChatStream.claude(line) : PanelChatStream.codex(line)
                }
                if !events.isEmpty {
                    DispatchQueue.main.async { MainActor.assumeIsolated { self.apply(events, from: process) } }
                }
            }
        }
        readers.notify(queue: .global()) {
            process.waitUntilExit()
            let code = process.terminationStatus
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self.finish(process, code: code, errors: errorTail.text) }
            }
        }
    }

    private func apply(_ events: [PanelChatEvent], from source: Process? = nil) {
        // Lines from a run that was stopped or replaced are dropped.
        guard source == nil || source === process, var turn else { return }
        events.forEach { turn.apply($0) }
        self.turn = turn
        thread.messages = turn.messages
        thread.session = turn.session
        if turn.finished { end() }
    }

    private func finish(_ source: Process, code: Int32, errors: String) {
        guard source === process else { return }
        if turn?.finished == false {
            apply([stopped || code == 0 ? .done(ok: true, error: nil)
                   : .done(ok: false, error: PanelChatStream.failure(errors, code: code))])
        }
        process = nil
        running = false
    }

    private func end() {
        running = false
        turn = nil
        thread.updated = Date()
        save()
    }

    func stop() {
        stopped = true
        process?.terminate()
        process = nil
        apply([.done(ok: true, error: nil)])
    }

    // MARK: - Chats

    func newChat() {
        if running { stop() }
        thread = PanelChatThread()
    }

    func open(_ earlier: PanelChatThread) {
        if running { stop() }
        thread = earlier
    }

    private var folder: URL {
        HermesBridge.workspaceURL.appendingPathComponent("chats/\(agent.rawValue)", isDirectory: true)
    }

    private func save() {
        guard !thread.messages.isEmpty else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent("\(thread.id.uuidString).json")
        try? JSONEncoder().encode(thread).write(to: url, options: .atomic)
    }

    /// The last 15 saved chats, newest first.
    func history() -> [PanelChatThread] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files
            .compactMap { try? JSONDecoder().decode(PanelChatThread.self, from: Data(contentsOf: $0)) }
            .sorted { $0.updated > $1.updated }
            .prefix(15).map { $0 }
    }
}

/// The last few kilobytes of stderr, gathered off the main thread.
private final class ErrorTail: @unchecked Sendable {
    private var data = Data()
    private let lock = NSLock()

    func append(_ chunk: Data) {
        lock.lock(); defer { lock.unlock() }
        data.append(chunk)
        if data.count > 4000 { data = data.suffix(4000) }
    }

    var text: String {
        lock.lock(); defer { lock.unlock() }
        return String(decoding: data, as: UTF8.self)
    }
}
