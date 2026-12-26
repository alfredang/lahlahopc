import AppKit
import Foundation
import Network
import Observation
import SwiftUI

// The Mac's own parts of the Workforce: agents that run on the Claude Code CLI, the local bridge
// that gives them this app's team tools, incoming webhooks, and import of Claude Code agents.

struct WFLocalRequest {
    var method: String
    var path: String
    var headers: [String: String]
    var body: Data
}

struct WFLocalResponse {
    var status = 200
    var body = Data()
    var contentType = "application/json"

    static func json(_ value: JSONValue, status: Int = 200) -> WFLocalResponse { WFLocalResponse(status: status, body: value.data()) }
    static let notFound = WFLocalResponse(status: 404, body: Data(), contentType: "text/plain")
}

/// A small HTTP server that listens on this Mac only (127.0.0.1). Other machines cannot reach it.
final class WFLoopbackServer: @unchecked Sendable {
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "lahlah.workforce.loopback")
    private let handler: @MainActor (WFLocalRequest) async -> WFLocalResponse
    private(set) var port: UInt16 = 0

    init(handler: @escaping @MainActor (WFLocalRequest) async -> WFLocalResponse) { self.handler = handler }

    /// Starts listening. Port 0 picks a free one. Returns the port in use.
    func start(port wanted: UInt16) async throws -> UInt16 {
        stop()
        let parameters = NWParameters.tcp
        parameters.allowLocalEndpointReuse = true
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: NWEndpoint.Port(rawValue: wanted) ?? .any)
        let listener = try NWListener(using: parameters)
        self.listener = listener
        listener.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
        return try await withCheckedThrowingContinuation { continuation in
            var answered = false
            listener.stateUpdateHandler = { [weak self] state in
                switch state {
                case .ready:
                    guard !answered else { return }
                    answered = true
                    let port = listener.port?.rawValue ?? wanted
                    self?.port = port
                    continuation.resume(returning: port)
                case .failed(let error):
                    guard !answered else { return }
                    answered = true
                    continuation.resume(throwing: WFRunError.message("Could not listen on port \(wanted): \(error.localizedDescription)"))
                default:
                    break
                }
            }
            listener.start(queue: queue)
        }
    }

    func stop() {
        listener?.cancel()
        listener = nil
        port = 0
    }

    private func accept(_ connection: NWConnection) {
        connection.start(queue: queue)
        read(connection, buffer: Data())
    }

    private func read(_ connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] data, _, finished, error in
            guard let self else { return }
            var buffer = buffer
            if let data { buffer.append(data) }
            if buffer.count > 4 << 20 {
                self.send(WFLocalResponse(status: 413, body: Data(), contentType: "text/plain"), on: connection)
                return
            }
            if let request = WFLoopbackServer.parse(buffer) {
                Task { @MainActor in
                    let response = await self.handler(request)
                    self.send(response, on: connection)
                }
            } else if finished || error != nil {
                connection.cancel()
            } else {
                self.read(connection, buffer: buffer)
            }
        }
    }

    /// A whole request, once its headers and the body its Content-Length promises have arrived.
    static func parse(_ data: Data) -> WFLocalRequest? {
        guard let split = data.range(of: Data("\r\n\r\n".utf8)) else { return nil }
        let head = String(decoding: data[data.startIndex..<split.lowerBound], as: UTF8.self)
        var lines = head.components(separatedBy: "\r\n")
        let start = lines.removeFirst().split(separator: " ")
        guard start.count >= 2 else { return nil }
        var headers: [String: String] = [:]
        for line in lines {
            guard let colon = line.firstIndex(of: ":") else { continue }
            headers[line[..<colon].lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        let length = Int(headers["content-length"] ?? "0") ?? 0
        let body = data[split.upperBound...]
        guard body.count >= length else { return nil }
        return WFLocalRequest(method: String(start[0]).uppercased(), path: String(start[1]), headers: headers, body: Data(body.prefix(length)))
    }

    private func send(_ response: WFLocalResponse, on connection: NWConnection) {
        let reasons = [200: "OK", 202: "Accepted", 400: "Bad Request", 404: "Not Found", 405: "Method Not Allowed", 413: "Payload Too Large"]
        var head = "HTTP/1.1 \(response.status) \(reasons[response.status] ?? "OK")\r\n"
        head += "Content-Type: \(response.contentType)\r\nContent-Length: \(response.body.count)\r\nConnection: close\r\n\r\n"
        connection.send(content: Data(head.utf8) + response.body, completion: .contentProcessed { _ in connection.cancel() })
    }
}

/// Serves this app's team tools (hand-offs, the board, the planner) to a Claude Code run as an MCP
/// server on 127.0.0.1. Each run gets its own address with a random token in it.
@MainActor
final class WFToolBridge {
    struct Session {
        var tools: [WFToolSpec]
        var call: @MainActor (WFToolCall) async -> WFToolResult
    }

    private var sessions: [String: Session] = [:]
    private var server: WFLoopbackServer?

    func open(_ session: Session) async throws -> (url: String, token: String) {
        if server == nil {
            let server = WFLoopbackServer { [weak self] request in await self?.answer(request) ?? .notFound }
            _ = try await server.start(port: 0)
            self.server = server
        }
        let token = UUID().uuidString.lowercased() + UUID().uuidString.lowercased().prefix(8)
        sessions[token] = session
        return ("http://127.0.0.1:\(server?.port ?? 0)/mcp/\(token)", token)
    }

    func close(_ token: String) { sessions[token] = nil }

    func answer(_ request: WFLocalRequest) async -> WFLocalResponse {
        guard request.path.hasPrefix("/mcp/"), let session = sessions[String(request.path.dropFirst(5))] else { return .notFound }
        guard request.method == "POST" else {
            // No server-to-client stream is offered; an MCP client treats 405 as "none".
            return WFLocalResponse(status: request.method == "DELETE" ? 200 : 405, body: Data(), contentType: "text/plain")
        }
        guard let message = try? JSONValue.parse(request.body), let method = message["method"].stringValue else {
            return WFLocalResponse(status: 400, body: Data(), contentType: "text/plain")
        }
        let id = message["id"]
        if id.isNull { return WFLocalResponse(status: 202, body: Data(), contentType: "text/plain") }
        func result(_ value: JSONValue) -> WFLocalResponse { .json(["jsonrpc": "2.0", "id": id, "result": value]) }
        switch method {
        case "initialize":
            return result(["protocolVersion": .string(message["params"]["protocolVersion"].stringValue ?? "2025-06-18"),
                           "capabilities": ["tools": [:]],
                           "serverInfo": ["name": "lahlah-opc-team", "version": .string(WFMCPClient.bundleVersion)]])
        case "ping":
            return result([:])
        case "tools/list":
            return result(["tools": .array(session.tools.map { ["name": .string($0.name), "description": .string($0.description), "inputSchema": $0.schema] })])
        case "tools/call":
            let params = message["params"]
            let call = WFToolCall(id: UUID().uuidString, name: params["name"].stringValue ?? "",
                                  input: params["arguments"].objectValue == nil ? [:] : params["arguments"])
            let answer = await session.call(call)
            return result(["content": [["type": "text", "text": .string(answer.text)]], "isError": .bool(answer.isError)])
        default:
            return .json(["jsonrpc": "2.0", "id": id, "error": ["code": -32601, "message": "Method not found"]])
        }
    }
}

/// Runs an agent on the Claude Code CLI installed on this Mac, with the owner's Claude plan.
/// No API key is involved. The agent gets the team tools through `WFToolBridge`.
@MainActor
final class WFClaudeCodeRunner: WFExternalRunner {
    private let bridge = WFToolBridge()
    private let store: WorkforceStore

    init(store: WorkforceStore) { self.store = store }

    func canRun(_ member: WFMember) -> Bool { true }

    /// The command line for one run. The task itself goes in on standard input.
    static func arguments(system: String, model: String, configPath: String, servers: [String], fullAccess: Bool) -> [String] {
        var arguments = ["-p", "--output-format", "json", "--no-session-persistence",
                         "--append-system-prompt", system, "--mcp-config", configPath]
        if fullAccess {
            arguments += ["--permission-mode", "bypassPermissions"]
        } else {
            // Read-only: it may read files and use the team tools and its connectors, nothing else.
            let allowed = (["Read", "Glob", "Grep"] + servers.map { "mcp__\($0)" }).joined(separator: ",")
            arguments += ["--permission-mode", "default", "--strict-mcp-config", "--tools", "Read,Glob,Grep", "--allowedTools", allowed]
        }
        if model.hasPrefix("claude-") { arguments += ["--model", model] }
        return arguments
    }

    func run(member: WFMember, system: String, input: String, tools: [WFToolSpec],
             connectors: [(connector: WFConnector, token: String)],
             callTool: @escaping @MainActor (WFToolCall) async -> WFToolResult) async throws -> String {
        let session = try await bridge.open(WFToolBridge.Session(tools: tools, call: callTool))
        defer { bridge.close(session.token) }

        var servers: [String: JSONValue] = ["team": ["type": "http", "url": .string(session.url)]]
        for entry in connectors {
            var server: JSONValue = ["type": "http", "url": .string(entry.connector.url)]
            if !entry.token.isEmpty { server["headers"] = ["Authorization": .string("Bearer \(entry.token)")] }
            servers[entry.connector.slug == "team" ? "team_connector" : entry.connector.slug] = server
        }
        // The file can hold connector tokens: private to this user, and removed when the run ends.
        let config = FileManager.default.temporaryDirectory.appendingPathComponent("lahlah-opc-\(session.token.prefix(12)).json")
        FileManager.default.createFile(atPath: config.path, contents: (["mcpServers": .object(servers)] as JSONValue).data(),
                                       attributes: [.posixPermissions: 0o600])
        defer { try? FileManager.default.removeItem(at: config) }

        let prompt = system + "\n\nYour team tools are the ones whose names start with mcp__team__ (for example mcp__team__board_list)."
        let arguments = WFClaudeCodeRunner.arguments(system: prompt, model: member.model.provider == "anthropic" ? member.model.model : "",
                                                     configPath: config.path, servers: servers.keys.sorted(),
                                                     fullAccess: store.settings.claudeCodeFullAccess)
        let output = try await WFClaudeCodeRunner.launch(arguments: arguments, input: input)
        guard let json = try? JSONValue.parse(output.stdout), json.objectValue != nil else {
            let detail = output.stderr.trimmingCharacters(in: .whitespacesAndNewlines)
            if detail.lowercased().contains("not found") || output.code == 127 {
                throw WFRunError.message("Claude Code is not installed on this Mac. Install it, sign in once in Terminal (claude), then try again.")
            }
            throw WFRunError.message("Claude Code did not answer (exit \(output.code)).\(detail.isEmpty ? "" : " \(detail.suffix(300))")")
        }
        let text = json["result"].stringValue ?? ""
        if json["is_error"].boolValue == true {
            throw WFRunError.message(text.isEmpty ? "Claude Code reported an error." : "Claude Code: \(text.prefix(500))")
        }
        return text
    }

    private static func launch(arguments: [String], input: String) async throws -> (stdout: Data, stderr: String, code: Int32) {
        let process = Process()
        // A login shell, so the user's own PATH applies; arguments are positional, never spliced into the line.
        process.executableURL = URL(fileURLWithPath: "/bin/zsh")
        process.arguments = ["-l", "-c", #"exec "$@""#, "zsh", "claude"] + arguments
        process.environment = TerminalAgent.environment()
        process.currentDirectoryURL = HermesBridge.workspaceURL
        let stdin = Pipe(), stdout = Pipe(), stderr = Pipe()
        process.standardInput = stdin
        process.standardOutput = stdout
        process.standardError = stderr
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                do { try process.run() } catch {
                    continuation.resume(throwing: WFRunError.message("Could not start Claude Code: \(error.localizedDescription)"))
                    return
                }
                DispatchQueue.global().async {
                    try? stdin.fileHandleForWriting.write(contentsOf: Data((input + "\n").utf8))
                    try? stdin.fileHandleForWriting.close()
                    var errors = Data()
                    let reading = DispatchGroup()
                    DispatchQueue.global().async(group: reading) { errors = stderr.fileHandleForReading.readDataToEndOfFile() }
                    let out = stdout.fileHandleForReading.readDataToEndOfFile()
                    reading.wait()
                    process.waitUntilExit()
                    if process.terminationReason == .uncaughtSignal {
                        continuation.resume(throwing: CancellationError())
                    } else {
                        continuation.resume(returning: (out, String(decoding: errors, as: UTF8.self), process.terminationStatus))
                    }
                }
            }
        } onCancel: {
            if process.isRunning { process.terminate() }
        }
    }
}

/// Wires the Mac's parts into the shared engine and keeps the incoming-webhook listener in step
/// with its switch in Setup.
@MainActor
final class WorkforceMacSupport {
    static let shared = WorkforceMacSupport()
    private var webhooks: WFLoopbackServer?
    private var listening: (on: Bool, port: Int) = (false, 0)
    private var started = false

    func start() {
        guard !started else { return }
        started = true
        let workforce = Workforce.shared
        workforce.engine.externalRunner = WFClaudeCodeRunner(store: workforce.store)
        workforce.engine.linkedPrompt = { member in
            guard let name = member.claudeAgent else { return nil }
            return AgentRoster.load()[name]?.instructions
        }
        watchListener()
        watchRoster()
        #if DEBUG
        runSelfTestIfRequested()
        #endif
    }

    private static let seenKey = "workforce.mirrorSeen"
    private var rosterLoop: Task<Void, Never>?

    /// Keeps the team in step with this Mac's Claude Code agents and HR roster, so the iPhone and
    /// iPad show the same org chart. Now, and every 15 minutes (the files change during the day).
    private func watchRoster() {
        rosterLoop?.cancel()
        rosterLoop = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                self?.mirrorRoster()
                try? await Task.sleep(for: .seconds(900))
            }
        }
    }

    /// Screenshot and test runs never read this Mac's real agents or staff, unless `-workforceMirror`
    /// asks for it; then the result stays in memory and is not sent anywhere.
    func mirrorRoster() {
        let store = Workforce.shared.store
        if Workforce.isDemo {
            guard CommandLine.arguments.contains("-workforceMirror") else { return }
            var seen = Set<String>()
            store.mirror(WFRosterReader.read(), seen: &seen)
            return
        }
        guard store.settings.mirrorsRoster else { return }
        let roster = WFRosterReader.read(linked: Set(store.doc.members.compactMap(\.claudeAgent)))
        guard !roster.isEmpty else { return }
        var seen = Set(UserDefaults.standard.stringArray(forKey: WorkforceMacSupport.seenKey) ?? [])
        let before = seen
        store.mirror(roster, seen: &seen)
        if seen != before { UserDefaults.standard.set(seen.sorted(), forKey: WorkforceMacSupport.seenKey) }
    }

    private func watchListener() {
        let settings = withObservationTracking {
            Workforce.shared.store.settings
        } onChange: { [weak self] in
            Task { @MainActor in self?.watchListener() }
        }
        guard listening.on != settings.webhookListenerOn || listening.port != settings.webhookPort else { return }
        listening = (settings.webhookListenerOn, settings.webhookPort)
        webhooks?.stop()
        webhooks = nil
        guard settings.webhookListenerOn, (1024...65_535).contains(settings.webhookPort) else { return }
        let server = WFLoopbackServer { request in WorkforceMacSupport.receive(request) }
        webhooks = server
        Task { _ = try? await server.start(port: UInt16(settings.webhookPort)) }
    }

    /// `POST /hooks/<webhook id>` with the webhook's secret as a bearer token starts a run.
    static func receive(_ request: WFLocalRequest) -> WFLocalResponse {
        let engine = Workforce.shared.engine
        guard request.method == "POST", request.path.hasPrefix("/hooks/") else { return .notFound }
        let id = String(request.path.dropFirst(7).prefix { $0 != "?" })
        let authorization = request.headers["authorization"] ?? ""
        guard authorization.lowercased().hasPrefix("bearer "),
              let match = engine.incomingWebhook(id: id, bearer: String(authorization.dropFirst(7))) else { return .notFound }
        let runID = engine.receive(match.hook, member: match.member, body: String(decoding: request.body, as: UTF8.self))
        return .json(["runId": .string(runID)], status: 202)
    }
}

/// Brings the Claude Code agents on this Mac (`~/.claude/agents`) into the team. Each one keeps
/// its instructions in its own file and runs on Claude Code.
struct WFClaudeAgentImportView: View {
    @Environment(Workforce.self) private var workforce
    @Environment(\.dismiss) private var dismiss
    @State private var agents: [AgentProfile] = []
    @State private var chosen = Set<String>()

    private var imported: Set<String> {
        Set(workforce.store.doc.members.compactMap { $0.extra["claudeAgent"]?.stringValue })
    }

    var body: some View {
        NavigationStack {
            List {
                if agents.isEmpty {
                    Text("No Claude Code agents were found in ~/.claude/agents.").foregroundStyle(Theme.secondaryText)
                }
                ForEach(agents) { agent in
                    let done = imported.contains(agent.id)
                    Toggle(isOn: Binding(get: { done || chosen.contains(agent.id) }, set: { on in
                        if on { chosen.insert(agent.id) } else { chosen.remove(agent.id) }
                    })) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(agent.displayName).font(.ll(.callout, .semibold))
                            Text(done ? "Already in the team" : agent.title).font(.ll(.caption)).foregroundStyle(Theme.secondaryText).lineLimit(1)
                        }
                    }
                    .disabled(done)
                }
            }
            .navigationTitle("Claude Code agents")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .automatic) {
                    Button("Select staff") { chosen = Set(agents.map(\.id).filter { AgentRoster.staffIDs.contains($0) && !imported.contains($0) }) }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add \(chosen.count)") { add(); dismiss() }.disabled(chosen.isEmpty)
                }
            }
            .onAppear {
                let all = AgentRoster.load().values
                agents = all.sorted { a, b in
                    let (sa, sb) = (AgentRoster.staffIDs.contains(a.id), AgentRoster.staffIDs.contains(b.id))
                    return sa != sb ? sa : a.displayName < b.displayName
                }
            }
        }
        .frame(minWidth: 480, minHeight: 520)
    }

    private func add() {
        let lines = AgentRoster.reportingLines
        var doc = workforce.store.doc
        // The owner sits at the top; add them if the team has no person yet.
        var ownerID = doc.members.first { !$0.isAgent && $0.managerId == nil }?.id
        if ownerID == nil {
            var owner = WFMember()
            owner.kind = .human
            let principal = AgentRoster.principal(fallback: "You")
            owner.name = principal.name
            owner.role = principal.title.isEmpty ? "Owner" : principal.title
            owner.builtinTools = []
            doc.members.insert(owner, at: 0)
            ownerID = owner.id
        }
        var ids = Dictionary(doc.members.compactMap { member in member.extra["claudeAgent"]?.stringValue.map { ($0, member.id) } },
                             uniquingKeysWith: { first, _ in first })
        var added: [WFMember] = []
        for agent in agents where chosen.contains(agent.id) && ids[agent.id] == nil {
            var member = WFMember()
            member.name = agent.displayName
            member.role = agent.title
            member.runner = "claude-code"
            member.model.model = (agent.model ?? "").hasPrefix("claude-") ? (agent.model ?? "") : ""
            member.claudeAgent = agent.id
            // A copy of the file's instructions, tools and skills, so the iPhone and iPad can show them.
            member.claudeProfile = WFRosterReader.entry(for: agent, manager: nil).profile
            ids[agent.id] = member.id
            added.append(member)
        }
        for index in added.indices {
            let agentID = added[index].extra["claudeAgent"]?.stringValue ?? ""
            // Staff report to their lead; helper agents report to the first staff agent that names them.
            if let lead = lines[agentID], let leadID = ids[lead] {
                added[index].managerId = leadID
            } else if AgentRoster.staffIDs.contains(agentID) {
                added[index].managerId = ownerID
            } else if let boss = agents.first(where: { $0.subagentIDs.contains(agentID) && ids[$0.id] != nil }), let bossID = ids[boss.id] {
                added[index].managerId = bossID
            } else {
                added[index].managerId = ids["atlas"] ?? ownerID
            }
        }
        let now = Date()
        workforce.store.update(meta: true) { current in
            if !current.members.contains(where: { $0.id == ownerID }), let owner = doc.members.first(where: { $0.id == ownerID }) {
                var owner = owner
                owner.updatedAt = now
                current.members.insert(owner, at: 0)
            }
            for var member in added where !current.wouldLoop(memberId: member.id, managerId: member.managerId) {
                member.updatedAt = now
                current.members.append(member)
            }
            if current.coordinatorId == nil, let atlas = ids["atlas"] { current.coordinatorId = atlas }
        }
    }
}

#if DEBUG
/// `-seedSampleData -workforceSelfTest <file>`: proves the Mac's own parts against the real
/// Claude Code CLI, the loopback tool bridge, the webhook listener and a public MCP server, on a
/// throwaway in-memory team. Writes what happened to the file as JSON, then quits.
extension WorkforceMacSupport {
    func runSelfTestIfRequested() {
        NSLog("WF-SELFTEST demo=%d path=%@", Workforce.isDemo ? 1 : 0, UserDefaults.standard.string(forKey: "workforceSelfTest") ?? "none")
        guard Workforce.isDemo, let path = UserDefaults.standard.string(forKey: "workforceSelfTest") else { return }
        Task { @MainActor in
            var report: [String: JSONValue] = [:] {
                didSet { try? JSONValue.object(report).data(pretty: true).write(to: URL(fileURLWithPath: path)) }
            }
            report["started"] = true
            let workforce = Workforce.shared
            let store = workforce.store
            store.createStarterTeam()
            store.settings.consented = true
            for name in ["Atlas", "Nova"] {
                guard var member = store.doc.members.first(where: { $0.name == name }) else { continue }
                member.runner = "claude-code"
                member.model.model = "claude-haiku-5-5"
                if name == "Nova" {
                    var hook = WFWebhook()
                    hook.name = "Self test"
                    hook.direction = .in
                    hook.prompt = "Answer with exactly the word RECEIVED and nothing else."
                    member.webhooks = [hook]
                    store.secrets.setSecret("self-test-secret", for: WFSecretKey.webhook(hook.id))
                }
                try? store.save(member)
            }

            // 1. A public MCP server, straight through the connector client.
            var connector = WFConnector()
            connector.name = "DeepWiki"
            connector.url = "https://mcp.deepwiki.com/mcp"
            do {
                let tools = try await WFMCPClient.make(connector: connector, token: "", http: workforce.engine.http).listTools()
                report["mcpTools"] = .array(tools.map { .string($0.name) })
            } catch {
                report["mcpError"] = .string(error.localizedDescription)
            }

            // 2. A hub run on Claude Code: the coordinator uses a team tool and hands work down.
            @MainActor func finish(_ id: String) async -> WFRun? {
                for _ in 0..<600 {
                    if let run = store.run(id), run.status != .running { return run }
                    try? await Task.sleep(for: .milliseconds(500))
                }
                return store.run(id)
            }
            @MainActor func describe(_ run: WFRun?) -> JSONValue {
                guard let run else { return .null }
                return ["member": .string(run.memberName), "status": .string(run.status.rawValue), "output": .string(run.output),
                        "error": .string(run.error), "steps": .array(run.steps.map { .string("\($0.kind.rawValue): \($0.title)") }),
                        "children": .array(store.children(of: run.id).map { ["member": .string($0.memberName), "status": .string($0.status.rawValue), "output": .string($0.output), "error": .string($0.error)] })]
            }
            if let atlas = store.doc.coordinator {
                let id = workforce.engine.start(atlas, input: "This is a wiring test. First add a board card titled \"Self test card\" with your board tool. Then ask Nova to reply with exactly the word PONG. Then answer with exactly: DONE followed by a space and Nova's reply.", origin: "task")
                report["hubRun"] = describe(await finish(id))
                report["cards"] = .array(store.doc.cards.map { .string($0.title) })
            }

            // 3. The incoming webhook listener, called over HTTP like an outside service would.
            let port = 18_765
            store.settings.webhookPort = port
            store.settings.webhookListenerOn = true
            try? await Task.sleep(for: .seconds(1))
            if let nova = store.doc.members.first(where: { $0.name == "Nova" }), let hook = nova.webhooks.first {
                func post(_ bearer: String) async -> (Int, String) {
                    var request = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/hooks/\(hook.id)")!)
                    request.httpMethod = "POST"
                    request.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization")
                    request.httpBody = Data(#"{"event":"self-test"}"#.utf8)
                    guard let (data, response) = try? await URLSession.shared.data(for: request) else { return (0, "") }
                    return ((response as? HTTPURLResponse)?.statusCode ?? 0, String(decoding: data, as: UTF8.self))
                }
                report["webhookWrongSecret"] = .number(Double(await post("wrong").0))
                let accepted = await post("self-test-secret")
                report["webhookStatus"] = .number(Double(accepted.0))
                if let id = (try? JSONValue.parse(Data(accepted.1.utf8)))?["runId"].stringValue {
                    report["webhookRun"] = describe(await finish(id))
                }
            }
            report["finished"] = true
            NSApp.terminate(nil)
        }
    }
}
#endif
