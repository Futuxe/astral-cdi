import Foundation

struct Command: Equatable {
    let text: String
    var ticket: String? = nil
}

struct WakeGate {
    private var ticket: String?
    private var until: TimeInterval = 0

    mutating func arm(_ ticket: String?, now: TimeInterval) {
        self.ticket = ticket
        until = ticket == nil ? 0 : now + 12
    }

    mutating func parse(_ raw: String, handsFree: Bool, now: TimeInterval) -> Command? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let prefix = #"(?i)^[\s,.:;!?“"‘'—-]*(?:(?:hey|hi|okay|ok)[\s,.:;!?—-]+)?astral(?=$|[\s,.:;!?“”"'’—-])[\s,.:;!?“”"'’—-]*"#
        let match = text.range(of: prefix, options: .regularExpression)
        let command = match.map { String(text[$0.upperBound...]) } ?? text
        let short = command.lowercased().trimmingCharacters(in: .punctuationCharacters.union(.whitespacesAndNewlines))
        if ["yes", "yes please", "no", "cancel"].contains(short) {
            if let id = ticket, now < until {
                arm(nil, now: now)
                return Command(text: short.hasPrefix("yes") ? "yes" : "no", ticket: id)
            }
            // A late answer must never become a standalone action on the PC.
            if ticket != nil || handsFree { return nil }
        }
        if handsFree && match == nil { return nil }
        guard !command.isEmpty else { return nil }
        arm(nil, now: now)
        return Command(text: command)
    }
}

struct Link: Codable {
    let address: String
    let key: String

    init?(_ raw: String, _ key: String) {
        var address = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if address.hasSuffix("/") { address.removeLast() }
        let secret = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard address.range(of: #"^https://[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net$"#, options: .regularExpression) != nil,
              secret.range(of: #"^[a-zA-Z0-9_-]{16,64}$"#, options: .regularExpression) != nil
        else { return nil }
        self.address = address
        self.key = secret
    }
}

struct Reply: Decodable {
    let text: String
    var confirmation: String? = nil
}

struct Turn: Codable {
    let role: String
    let content: String
}

struct RequestBody: Encodable {
    let conversation_id: String
    let messages: [Turn]
    let spoken: Bool
    let confirmation: String?
}

extension Link {
    init?(code: String) {
        let prefix = "astral-link:"
        guard code.utf8.count <= 106, code.hasPrefix(prefix) else { return nil }
        let parts = code.dropFirst(prefix.count).split(separator: "#", omittingEmptySubsequences: false)
        guard parts.count == 2, !code.contains("/"),
              !code.contains(where: { $0.isWhitespace }) else { return nil }
        self.init("https://" + String(parts[0]), String(parts[1]))
    }
}

struct PCSnapshot: Decodable {
    struct GPU: Decodable {
        let name: String
        let util: Double
    }
    struct Action: Decodable {
        let ts: Double
        let tool: String
        let result: String
    }
    let cpu: Double
    let ram_used: Double
    let ram_total: Double
    let model: String?
    let uptime_s: Int
    let gpu: GPU?
    let actions: [Action]
}

struct PCHistory: Decodable {
    struct Entry: Decodable, Identifiable {
        let id: String
        let role: String
        let text: String
        let ts: Double
    }
    let entries: [Entry]
}
