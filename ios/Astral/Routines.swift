import Foundation

/// Each routine contains only known read-only checks. Never expand a phrase into free-form PC requests.
enum Check: String, Codable, CaseIterable {
    case time, date, battery
    case computer = "PC status"

    init?(phrase: String) {
        switch Routine.normalize(phrase) {
        case "time", "the time", "what time is it", "what's the time", "tell me the time": self = .time
        case "date", "the date", "today", "what day is it", "what's the date", "today's date": self = .date
        case "battery", "my battery", "my battery level", "battery level", "check battery", "battery check": self = .battery
        case "pc status", "my pc status", "computer status", "check my pc": self = .computer
        default: return nil
        }
    }
}

struct Routine: Codable, Equatable, Identifiable {
    let phrase: String
    let checks: [Check]
    var id: String { phrase }

    static let initial = [Routine(phrase: "morning briefing", checks: [.date, .time, .battery])]
    static let storageKey = "astral.routines.v1"
    static let limit = 24

    static func normalize(_ raw: String) -> String {
        raw.lowercased().replacingOccurrences(of: "’", with: "'")
            .trimmingCharacters(in: .punctuationCharacters.union(.whitespacesAndNewlines))
            .split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    static func valid(_ phrase: String) -> Bool {
        guard !phrase.isEmpty, phrase.count <= 40, phrase == normalize(phrase),
              phrase.allSatisfy({ $0.isLetter || $0.isNumber || $0 == " " || $0 == "'" }),
              Check(phrase: phrase) == nil else { return false }
        let reserved = ["yes", "yes please", "no", "cancel", "stop", "stop listening", "mute microphone",
                        "list my routines", "list routines", "my routines", "when i say"]
        return !reserved.contains(phrase) && !phrase.hasPrefix("when i say ") && !phrase.split(separator: " ").contains("astral")
    }

    enum Teaching: Equatable {
        case invalid
        case save(Routine)
    }

    /// Accept a natural pause after the name as well as a transcript without punctuation.
    static func teaching(_ input: String) -> Teaching? {
        let q = normalize(input)
        let prefix = "when i say "
        guard q == "when i say" || q.hasPrefix(prefix) else { return nil }
        guard q.count <= 200 else { return .invalid }
        let rest = String(q.dropFirst(prefix.count))
        // "Check" can be the last word of the trigger in "quick check tell me the time".
        let pause = rest.range(of: #"\s*[,.:;]\s*(?:tell me |read |check )?"#, options: .regularExpression)
        let instruction = rest.range(of: #"\s+(?:tell me |read )"#, options: .regularExpression)
        let check = rest.range(of: " check ", options: .backwards)
        let boundary = [pause, instruction].compactMap { $0 }.min { $0.lowerBound < $1.lowerBound }
        guard let divider = boundary ?? check else { return .invalid }
        let phrase = normalize(String(rest[..<divider.lowerBound]))
        guard valid(phrase) else { return .invalid }
        let requested = String(rest[divider.upperBound...])
            .replacingOccurrences(of: #"\s*(?:,\s*(?:and\s+)?|\s+and\s+)"#, with: "|", options: .regularExpression)
        var steps = [Check]()
        for part in requested.components(separatedBy: "|") {
            guard let step = Check(phrase: part), !steps.contains(step) else { return .invalid }
            steps.append(step)
        }
        guard !steps.isEmpty else { return .invalid }
        return .save(Routine(phrase: phrase, checks: steps))
    }

    static func load(from storage: UserDefaults = .standard) -> [Routine] {
        guard let data = storage.data(forKey: storageKey),
              let entries = try? JSONDecoder().decode([Routine].self, from: data) else { return initial }
        var seen = Set<String>()
        return Array(entries.filter {
            valid($0.phrase) && !$0.checks.isEmpty && Set($0.checks).count == $0.checks.count &&
                seen.insert($0.phrase).inserted
        }.prefix(limit))
    }

    static func save(_ values: [Routine], to storage: UserDefaults = .standard) {
        if let data = try? JSONEncoder().encode(values) { storage.set(data, forKey: storageKey) }
    }
}

extension PCSnapshot {
    var spokenSummary: String {
        func percent(_ value: Double) -> String {
            String(Int(max(0, min(100, value)).rounded())) + " percent"
        }
        var parts = ["CPU at " + percent(cpu)]
        if ram_total > 0 { parts.append("memory at " + percent(100 * ram_used / ram_total)) }
        if let gpu { parts.append("GPU at " + percent(gpu.util)) }
        return parts.joined(separator: ", ") + "."
    }
}
