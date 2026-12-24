import Foundation

/// A tool an MCP server offers.
struct WFMCPTool: Hashable, Sendable {
    var name: String
    var description: String
    var schema: JSONValue
}

/// A client for one remote MCP server over Streamable HTTP: JSON-RPC posted to the connector's
/// URL, answered either as JSON or as a server-sent event stream.
final class WFMCPClient {
    private let url: URL
    private let token: String
    private let http: WFHTTP
    private let appVersion: String
    private var sessionID: String?
    private var protocolVersion: String?
    private var nextID = 1
    private var initialized = false

    init(url: URL, token: String, http: WFHTTP, appVersion: String = WFMCPClient.bundleVersion) {
        self.url = url
        self.token = token
        self.http = http
        self.appVersion = appVersion
    }

    static var bundleVersion: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0"
    }

    static func make(connector: WFConnector, token: String, http: WFHTTP) throws -> WFMCPClient {
        guard let url = URL(string: connector.url.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http", url.host != nil else {
            throw WFRunError.message("\(connector.name): the connector URL is not valid.")
        }
        return WFMCPClient(url: url, token: token, http: http)
    }

    private func post(_ message: JSONValue, timeout: TimeInterval) async throws -> (Data, HTTPURLResponse) {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json, text/event-stream", forHTTPHeaderField: "Accept")
        if !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let sessionID { request.setValue(sessionID, forHTTPHeaderField: "Mcp-Session-Id") }
        if let protocolVersion { request.setValue(protocolVersion, forHTTPHeaderField: "MCP-Protocol-Version") }
        request.httpBody = message.data()
        return try await http.send(request)
    }

    /// Sends one request and returns its `result`. A stream answer is searched for the matching id.
    private func call(_ method: String, _ params: JSONValue, timeout: TimeInterval = 120, retrying: Bool = false) async throws -> JSONValue {
        let id = nextID
        nextID += 1
        let (data, response) = try await post(["jsonrpc": "2.0", "id": .number(Double(id)), "method": .string(method), "params": params],
                                              timeout: timeout)
        if response.statusCode == 404, sessionID != nil, !retrying, method != "initialize" {
            // The server ended the session: start a new one and try once more.
            sessionID = nil
            protocolVersion = nil
            initialized = false
            try await initialize()
            return try await call(method, params, timeout: timeout, retrying: true)
        }
        guard (200..<300).contains(response.statusCode) else {
            let detail = String(decoding: data.prefix(200), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            let hint = response.statusCode == 401 || response.statusCode == 403 ? " Check the connector's token." : ""
            throw WFRunError.message("MCP server answered \(response.statusCode)\(detail.isEmpty ? "" : ": \(detail)").\(hint)")
        }
        if method == "initialize", let session = response.value(forHTTPHeaderField: "Mcp-Session-Id"), !session.isEmpty {
            sessionID = session
        }
        let contentType = (response.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
        let messages = contentType.contains("text/event-stream") ? WFMCPClient.events(in: data) : [(try? JSONValue.parse(data)) ?? .null]
        guard let answer = messages.first(where: { $0["id"].intValue == id }) else {
            throw WFRunError.message("The MCP server did not answer the request.")
        }
        if answer["error"].objectValue != nil {
            throw WFRunError.message(answer["error"]["message"].stringValue ?? "The MCP server reported an error.")
        }
        return answer["result"]
    }

    /// The JSON-RPC messages in a server-sent event stream. Multi-line `data:` is joined with newlines.
    static func events(in data: Data) -> [JSONValue] {
        var out: [JSONValue] = []
        var lines: [String] = []
        func flush() {
            if !lines.isEmpty, let value = try? JSONValue.parse(lines.joined(separator: "\n")) { out.append(value) }
            lines = []
        }
        let text = String(decoding: data, as: UTF8.self).replacingOccurrences(of: "\r\n", with: "\n")
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            if line.isEmpty { flush(); continue }
            guard line.hasPrefix("data:") else { continue }
            var payload = line.dropFirst(5)
            if payload.first == " " { payload = payload.dropFirst() }
            lines.append(String(payload))
        }
        flush()
        return out
    }

    private func initialize() async throws {
        guard !initialized else { return }
        let result = try await call("initialize", [
            "protocolVersion": "2025-06-18",
            "capabilities": [:],
            "clientInfo": ["name": "LahLah OPC", "version": .string(appVersion)],
        ], timeout: 30)
        protocolVersion = result["protocolVersion"].stringValue ?? "2025-06-18"
        initialized = true
        // A notification has no id and no answer worth reading.
        _ = try? await post(["jsonrpc": "2.0", "method": "notifications/initialized"], timeout: 30)
    }

    func listTools() async throws -> [WFMCPTool] {
        try await initialize()
        var tools: [WFMCPTool] = []
        var cursor: String?
        repeat {
            let result = try await call("tools/list", cursor.map { ["cursor": .string($0)] } ?? [:])
            for tool in result["tools"].arrayValue ?? [] {
                guard let name = tool["name"].stringValue else { continue }
                let schema = tool["inputSchema"].objectValue == nil ? WFToolSpec.object([:]) : tool["inputSchema"]
                tools.append(WFMCPTool(name: name, description: tool["description"].stringValue ?? "", schema: schema))
            }
            cursor = result["nextCursor"].stringValue
        } while cursor != nil && tools.count < 200
        return Array(tools.prefix(200))
    }

    /// Runs a tool. Returns its text and whether the server marked it as an error.
    func callTool(_ name: String, arguments: JSONValue) async throws -> (text: String, isError: Bool) {
        try await initialize()
        let result = try await call("tools/call", ["name": .string(name), "arguments": arguments])
        let parts = (result["content"].arrayValue ?? []).map { item -> String in
            if item["type"].stringValue == "text" { return item["text"].stringValue ?? "" }
            return "[\(item["type"].stringValue ?? "other") content]"
        }
        return (parts.joined(separator: "\n"), result["isError"].boolValue ?? false)
    }
}
