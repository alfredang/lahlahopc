import Foundation

/// The network, behind a protocol so tests can script the answers.
protocol WFHTTP: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

struct WFURLSessionHTTP: WFHTTP {
    static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 600
        configuration.timeoutIntervalForResource = 900
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration)
    }()

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await WFURLSessionHTTP.session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw WFRunError.message("No answer from the server.") }
        return (data, http)
    }
}

enum WFRunError: LocalizedError, Equatable {
    case message(String)
    var errorDescription: String? { if case .message(let text) = self { return text } else { return nil } }
}

/// The model providers an agent can run on. Keys and base-URL overrides are kept per device.
enum WFProvider: String, CaseIterable, Identifiable, Sendable {
    case anthropic, openai, deepseek, glm, kimi, openrouter

    var id: String { rawValue }

    var title: String {
        switch self {
        case .anthropic: return "Claude"
        case .openai: return "OpenAI"
        case .deepseek: return "DeepSeek"
        case .glm: return "GLM"
        case .kimi: return "Kimi"
        case .openrouter: return "OpenRouter"
        }
    }

    var defaultBaseURL: String {
        switch self {
        case .anthropic: return "https://api.anthropic.com"
        case .openai: return "https://api.openai.com/v1"
        case .deepseek: return "https://api.deepseek.com/v1"
        case .glm: return "https://api.z.ai/api/paas/v4"
        case .kimi: return "https://api.moonshot.ai/v1"
        case .openrouter: return "https://openrouter.ai/api/v1"
        }
    }

    /// The provider's China endpoint, where it has one.
    var chinaBaseURL: String? {
        switch self {
        case .glm: return "https://open.bigmodel.cn/api/paas/v4"
        case .kimi: return "https://api.moonshot.cn/v1"
        default: return nil
        }
    }

    /// The one-tap model choices (spec section 11), default first. "Load models" and a typed id
    /// stay for every provider; GLM, Kimi and OpenRouter have no built-in choices.
    var modelChoices: [(id: String, label: String)] {
        switch self {
        case .anthropic:
            return [("claude-opus-5-6", "Claude Opus 5.6"), ("claude-sonnet-5-6", "Claude Sonnet 5.6"),
                    ("claude-haiku-5-5", "Claude Haiku 5.5"), ("claude-fable-5-2", "Claude Fable 5.2")]
        case .openai:
            return [("gpt-6.2-sol", "GPT-6.2 Sol"), ("gpt-6.3-astra", "GPT-6.3 Astra"),
                    ("gpt-6.1-terra", "GPT-6.1 Terra"), ("gpt-6-luna", "GPT-6 Luna")]
        case .deepseek:
            return [("deepseek-flash", "DeepSeek V4.1 Flash (1214)"), ("deepseek-v4-pro", "DeepSeek V4 Pro")]
        case .glm, .kimi, .openrouter:
            return []
        }
    }

    var builtInModels: [String] { modelChoices.map(\.id) }

    /// The model an agent has after its provider changes to this one: kept when this provider
    /// lists it, else this provider's default, else empty.
    func model(keeping current: String) -> String {
        builtInModels.contains(current) ? current : (builtInModels.first ?? "")
    }

    /// "GPT-6.2 Sol" for a built-in choice, else the id as it is.
    func modelLabel(_ id: String) -> String { modelChoices.first { $0.id == id }?.label ?? id }

    static let efforts = ["", "low", "medium", "high", "xhigh", "max"]

    /// The providers Settings ▸ AI models shows first, in this order. The rest are under "More providers".
    static let mainProviders: [WFProvider] = [.anthropic, .openai, .deepseek]
    static var moreProviders: [WFProvider] { allCases.filter { !mainProviders.contains($0) } }

    /// The page "Get a key" opens in the browser.
    var keyURL: URL? {
        switch self {
        case .anthropic: return URL(string: "https://platform.claude.com/settings/keys")
        case .openai: return URL(string: "https://platform.openai.com/api-keys")
        case .deepseek: return URL(string: "https://platform.deepseek.com/api_keys")
        case .glm, .kimi, .openrouter: return nil
        }
    }

    /// Claude models that take the server-side refusal fallback.
    static let fallbackModels: Set<String> = [
        "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-6", "claude-opus-5-5", "claude-opus-5",
        "claude-sonnet-5-6", "claude-sonnet-5-5",
    ]
}

extension WFModelRef {
    /// The model a new agent starts on: this device's choice (Settings ▸ AI models) when it is
    /// usable, else the app's default (the same on every platform). Usable means a known provider
    /// and a model id of 1 to 200 characters after trimming. It has no effort.
    static func newAgent(provider: String, model: String) -> WFModelRef {
        var ref = WFModelRef()
        let id = model.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let known = WFProvider(rawValue: provider), (1...200).contains(id.count) else { return ref }
        ref.provider = known.rawValue
        ref.model = id
        return ref
    }

    /// "GPT-6.2 Sol" for a model choice, "GLM glm-5" for a typed id.
    var label: String {
        guard let known = WFProvider(rawValue: provider) else { return model }
        return known.builtInModels.contains(model) ? known.modelLabel(model) : "\(known.title) \(model)"
    }
}

/// A tool as offered to a model.
struct WFToolSpec: Hashable, Sendable {
    var name: String
    var description: String
    var schema: JSONValue

    static func object(_ properties: [String: JSONValue], required: [String] = []) -> JSONValue {
        ["type": "object", "properties": .object(properties), "required": .strings(required)]
    }

    static func string(_ description: String) -> JSONValue { ["type": "string", "description": .string(description)] }
    static func integer(_ description: String) -> JSONValue { ["type": "integer", "description": .string(description)] }
}

struct WFToolCall: Hashable, Sendable {
    var id: String
    var name: String
    var input: JSONValue
    /// Set when the model's arguments were not valid JSON; the call is answered with this text.
    var parseError: String?
}

struct WFToolResult: Sendable {
    var call: WFToolCall
    var text: String
    var isError = false
}

enum WFTurn: Equatable, Sendable {
    case toolCalls([WFToolCall], text: String)
    case answer(String)
}

/// One conversation with a model, in that provider's own message format. The engine asks for the
/// next turn, runs any tool calls, hands the results back, and repeats.
protocol WFConversation: AnyObject {
    func next() async throws -> WFTurn
    func addToolResults(_ results: [WFToolResult])
}

struct WFModelRequest: Sendable {
    var provider: WFProvider
    var model: String
    var effort: String
    var baseURL: String
    var apiKey: String
    var system: String
    var input: String
    var tools: [WFToolSpec]
}

enum WFProviderClient {
    static func conversation(_ request: WFModelRequest, http: WFHTTP) -> WFConversation {
        request.provider == .anthropic ? AnthropicConversation(request, http: http) : OpenAIConversation(request, http: http)
    }

    /// The provider's model ids, sorted.
    static func models(provider: WFProvider, baseURL: String, apiKey: String, http: WFHTTP) async throws -> [String] {
        let path = provider == .anthropic ? "/v1/models?limit=1000" : "/models"
        guard let url = URL(string: trimmed(baseURL) + path) else { throw WFRunError.message("The base URL is not valid.") }
        var request = URLRequest(url: url)
        request.timeoutInterval = 30
        authorize(&request, provider: provider, apiKey: apiKey)
        let (data, response) = try await http.send(request)
        try check(provider, data, response)
        let ids = (try? JSONValue.parse(data))?["data"].arrayValue?.compactMap { $0["id"].stringValue } ?? []
        return Array(Set(ids)).sorted()
    }

    /// "Test key": asks for the model list and says in plain words whether the key works.
    static func testKey(provider: WFProvider, baseURL: String, apiKey: String, http: WFHTTP) async -> (works: Bool, message: String) {
        do {
            let found = try await models(provider: provider, baseURL: baseURL, apiKey: apiKey, http: http)
            return (true, "The key works. \(found.count) model\(found.count == 1 ? "" : "s") available.")
        } catch let error as WFRunError {
            let detail = (error.errorDescription ?? "").replacingOccurrences(of: keyHint, with: "")
            return (false, "The key did not work. \(detail)")
        } catch {
            let detail = await WorkforceEngine.text(of: error)
            return (false, "The key could not be tested. \(detail)")
        }
    }

    static let keyHint = " Check the API key in Settings ▸ AI models."

    static func trimmed(_ baseURL: String) -> String {
        var text = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        while text.hasSuffix("/") { text.removeLast() }
        return text
    }

    static func authorize(_ request: inout URLRequest, provider: WFProvider, apiKey: String) {
        if provider == .anthropic {
            request.setValue(apiKey, forHTTPHeaderField: "x-api-key")
            request.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        } else {
            request.setValue("Bearer \(apiKey)", forHTTPHeaderField: "Authorization")
        }
    }

    /// Turns a failed answer into "<Provider> <status>: <the API's message>". Never includes the key.
    static func check(_ provider: WFProvider, _ data: Data, _ response: HTTPURLResponse) throws {
        guard !(200..<300).contains(response.statusCode) else { return }
        let body = try? JSONValue.parse(data)
        var detail = body?["error"]["message"].stringValue ?? body?["error"].stringValue ?? body?["message"].stringValue
            ?? String(decoding: data.prefix(300), as: UTF8.self)
        detail = detail.trimmingCharacters(in: .whitespacesAndNewlines)
        var text = "\(provider.title) \(response.statusCode)" + (detail.isEmpty ? "" : ": \(detail)")
        if response.statusCode == 401 || response.statusCode == 403 {
            text += keyHint
        }
        throw WFRunError.message(text)
    }

    static func post(_ url: URL, body: JSONValue, provider: WFProvider, apiKey: String,
                     headers: [String: String] = [:], http: WFHTTP) async throws -> (JSONValue, HTTPURLResponse, Data) {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 600
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        authorize(&request, provider: provider, apiKey: apiKey)
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        request.httpBody = body.data()
        let (data, response) = try await http.send(request)
        return ((try? JSONValue.parse(data)) ?? .null, response, data)
    }
}

/// OpenAI chat completions, which DeepSeek, GLM, Kimi and OpenRouter also speak.
final class OpenAIConversation: WFConversation {
    private let request: WFModelRequest
    private let http: WFHTTP
    private var messages: [JSONValue]
    private var pending: [WFToolCall] = []

    init(_ request: WFModelRequest, http: WFHTTP) {
        self.request = request
        self.http = http
        messages = [["role": "system", "content": .string(request.system)], ["role": "user", "content": .string(request.input)]]
    }

    private func body(_ messages: [JSONValue]) -> JSONValue {
        var body: JSONValue = ["model": .string(request.model), "messages": .array(messages)]
        if !request.tools.isEmpty {
            body["tools"] = .array(request.tools.map {
                ["type": "function",
                 "function": ["name": .string($0.name), "description": .string($0.description), "parameters": $0.schema]]
            })
        }
        return body
    }

    func next() async throws -> WFTurn {
        guard let url = URL(string: WFProviderClient.trimmed(request.baseURL) + "/chat/completions") else {
            throw WFRunError.message("The \(request.provider.title) base URL is not valid.")
        }
        var (json, response, data) = try await WFProviderClient.post(url, body: body(messages), provider: request.provider,
                                                                     apiKey: request.apiKey, http: http)
        // Some providers want their reasoning text back, others refuse it: if this one refuses, drop it once.
        if response.statusCode == 400, String(decoding: data, as: UTF8.self).contains("reasoning_content") {
            let stripped = messages.map { message -> JSONValue in
                guard message["role"].stringValue == "assistant", var object = message.objectValue else { return message }
                object.removeValue(forKey: "reasoning_content")
                return .object(object)
            }
            (json, response, data) = try await WFProviderClient.post(url, body: body(stripped), provider: request.provider,
                                                                     apiKey: request.apiKey, http: http)
            if (200..<300).contains(response.statusCode) { messages = stripped }
        }
        try WFProviderClient.check(request.provider, data, response)
        let message = json["choices"].arrayValue?.first?["message"] ?? .null
        guard message.objectValue != nil else {
            throw WFRunError.message("\(request.provider.title) sent an answer this app could not read.")
        }
        // Keep the assistant message exactly as it came, unknown fields included.
        messages.append(message)
        let text = message["content"].stringValue ?? ""
        let calls = (message["tool_calls"].arrayValue ?? []).enumerated().map { index, call -> WFToolCall in
            let name = call["function"]["name"].stringValue ?? ""
            let id = call["id"].stringValue ?? "call_\(index)"
            let arguments = call["function"]["arguments"].stringValue ?? ""
            if arguments.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                return WFToolCall(id: id, name: name, input: [:])
            }
            if let input = try? JSONValue.parse(arguments), input.objectValue != nil {
                return WFToolCall(id: id, name: name, input: input)
            }
            return WFToolCall(id: id, name: name, input: [:], parseError: "The arguments were not valid JSON: \(arguments.prefix(200))")
        }
        if calls.isEmpty { return .answer(text) }
        pending = calls
        return .toolCalls(calls, text: text)
    }

    func addToolResults(_ results: [WFToolResult]) {
        for result in results {
            messages.append(["role": "tool", "tool_call_id": .string(result.call.id), "content": .string(result.text)])
        }
        pending = []
    }
}

/// The Claude Messages API.
final class AnthropicConversation: WFConversation {
    private let request: WFModelRequest
    private let http: WFHTTP
    private var messages: [JSONValue]

    init(_ request: WFModelRequest, http: WFHTTP) {
        self.request = request
        self.http = http
        messages = [["role": "user", "content": .string(request.input)]]
    }

    func next() async throws -> WFTurn {
        guard let url = URL(string: WFProviderClient.trimmed(request.baseURL) + "/v1/messages") else {
            throw WFRunError.message("The Claude base URL is not valid.")
        }
        var body: JSONValue = ["model": .string(request.model), "max_tokens": 16_000, "system": .string(request.system),
                               "messages": .array(messages)]
        if !request.tools.isEmpty {
            body["tools"] = .array(request.tools.map {
                ["name": .string($0.name), "description": .string($0.description), "input_schema": $0.schema]
            })
        }
        if !request.effort.isEmpty { body["output_config"] = ["effort": .string(request.effort)] }
        var headers: [String: String] = [:]
        if WFProvider.fallbackModels.contains(request.model) {
            // If the model declines on policy grounds, the API retries on its fallback model in the same call.
            headers["anthropic-beta"] = "server-side-fallback-2026-07-01"
            body["fallbacks"] = "default"
        }
        let (json, response, data) = try await WFProviderClient.post(url, body: body, provider: .anthropic,
                                                                     apiKey: request.apiKey, headers: headers, http: http)
        try WFProviderClient.check(.anthropic, data, response)
        let content = json["content"].arrayValue ?? []
        let text = content.filter { $0["type"].stringValue == "text" }.compactMap { $0["text"].stringValue }
            .filter { !$0.isEmpty }.joined(separator: "\n\n")
        switch json["stop_reason"].stringValue {
        case "tool_use":
            // The whole content array goes back unchanged, thinking blocks included.
            messages.append(["role": "assistant", "content": .array(content)])
            let calls = content.filter { $0["type"].stringValue == "tool_use" }.map {
                WFToolCall(id: $0["id"].stringValue ?? "", name: $0["name"].stringValue ?? "",
                           input: $0["input"].objectValue == nil ? [:] : $0["input"])
            }
            return .toolCalls(calls, text: text)
        case "refusal":
            throw WFRunError.message("The model declined this request.")
        case "max_tokens":
            return .answer(text.isEmpty ? "(cut off at the length limit)" : text + "\n\n(cut off at the length limit)")
        default:
            return .answer(text)
        }
    }

    func addToolResults(_ results: [WFToolResult]) {
        // Every result for one assistant turn goes back in a single user message.
        messages.append(["role": "user", "content": .array(results.map {
            ["type": "tool_result", "tool_use_id": .string($0.call.id), "content": .string($0.text), "is_error": .bool($0.isError)]
        })])
    }
}
