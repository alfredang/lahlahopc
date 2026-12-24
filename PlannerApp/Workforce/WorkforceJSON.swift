import Foundation

/// A JSON value. The team file, tool schemas and model messages are all handled as JSON so that
/// fields this build does not know (from a newer app, or a provider's own extras such as
/// `reasoning_content`) are kept and sent back unchanged.
enum JSONValue: Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(any: Any?) {
        switch any {
        case nil, is NSNull:
            self = .null
        case let number as NSNumber:
            // JSONSerialization gives booleans as NSNumber too; tell them apart by type.
            self = CFGetTypeID(number) == CFBooleanGetTypeID() ? .bool(number.boolValue) : .number(number.doubleValue)
        case let string as String:
            self = .string(string)
        case let array as [Any]:
            self = .array(array.map(JSONValue.init(any:)))
        case let object as [String: Any]:
            self = .object(object.mapValues(JSONValue.init(any:)))
        default:
            self = .null
        }
    }

    var any: Any {
        switch self {
        case .null: return NSNull()
        case .bool(let value): return value
        case .number(let value):
            // Whole numbers go out as integers, so 60 does not become 60.0.
            if value == value.rounded(), abs(value) < 1e15 { return Int64(value) }
            return value
        case .string(let value): return value
        case .array(let values): return values.map(\.any)
        case .object(let values): return values.mapValues(\.any)
        }
    }

    static func parse(_ data: Data) throws -> JSONValue {
        JSONValue(any: try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]))
    }

    static func parse(_ text: String) throws -> JSONValue { try parse(Data(text.utf8)) }

    func data(pretty: Bool = false) -> Data {
        var options: JSONSerialization.WritingOptions = [.sortedKeys, .fragmentsAllowed, .withoutEscapingSlashes]
        if pretty { options.insert(.prettyPrinted) }
        return (try? JSONSerialization.data(withJSONObject: any, options: options)) ?? Data("null".utf8)
    }

    func text(pretty: Bool = false) -> String { String(decoding: data(pretty: pretty), as: UTF8.self) }

    subscript(key: String) -> JSONValue {
        get { if case .object(let object) = self { return object[key] ?? .null } else { return .null } }
        set {
            var object = objectValue ?? [:]
            object[key] = newValue
            self = .object(object)
        }
    }

    var isNull: Bool { self == .null }
    var stringValue: String? { if case .string(let value) = self { return value } else { return nil } }
    var boolValue: Bool? { if case .bool(let value) = self { return value } else { return nil } }
    var doubleValue: Double? { if case .number(let value) = self { return value } else { return nil } }
    var intValue: Int? { doubleValue.flatMap { $0 == $0.rounded() ? Int($0) : nil } }
    var arrayValue: [JSONValue]? { if case .array(let value) = self { return value } else { return nil } }
    var objectValue: [String: JSONValue]? { if case .object(let value) = self { return value } else { return nil } }

    static func strings(_ values: [String]) -> JSONValue { .array(values.map(JSONValue.string)) }
}

extension JSONValue: ExpressibleByStringLiteral, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral,
                     ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral, ExpressibleByNilLiteral {
    init(stringLiteral value: String) { self = .string(value) }
    init(booleanLiteral value: Bool) { self = .bool(value) }
    init(integerLiteral value: Int) { self = .number(Double(value)) }
    init(arrayLiteral elements: JSONValue...) { self = .array(elements) }
    init(dictionaryLiteral elements: (String, JSONValue)...) {
        self = .object(Dictionary(elements, uniquingKeysWith: { _, last in last }))
    }
    init(nilLiteral: ()) { self = .null }
}

/// Team-file times: ISO-8601 UTC with seconds.
enum WFTime {
    static func string(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.string(from: date)
    }

    static func date(_ text: String?) -> Date? {
        guard let text, !text.isEmpty else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        if let date = formatter.date(from: text) { return date }
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: text)
    }

    static func json(_ date: Date?) -> JSONValue { date.map { .string(string($0)) } ?? .null }
}

/// Reads known keys out of a JSON object and keeps the rest, so unknown fields survive a round trip.
struct JSONReader {
    private(set) var rest: [String: JSONValue]

    init(_ value: JSONValue) { rest = value.objectValue ?? [:] }

    mutating func take(_ key: String) -> JSONValue { rest.removeValue(forKey: key) ?? .null }
    mutating func string(_ key: String, _ fallback: String = "") -> String { take(key).stringValue ?? fallback }
    mutating func optionalString(_ key: String) -> String? {
        let value = take(key).stringValue
        return value?.isEmpty == false ? value : nil
    }
    mutating func bool(_ key: String, _ fallback: Bool) -> Bool { take(key).boolValue ?? fallback }
    mutating func int(_ key: String, _ fallback: Int) -> Int { take(key).intValue ?? fallback }
    mutating func date(_ key: String) -> Date? { WFTime.date(take(key).stringValue) }
    mutating func strings(_ key: String) -> [String] { take(key).arrayValue?.compactMap(\.stringValue) ?? [] }
    mutating func ints(_ key: String) -> [Int] { take(key).arrayValue?.compactMap(\.intValue) ?? [] }
    mutating func array(_ key: String) -> [JSONValue] { take(key).arrayValue ?? [] }
}
