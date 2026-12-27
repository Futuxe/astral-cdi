import Foundation

@main
struct Tests {
    static func main() throws {
        var gate = WakeGate()
        for line in ["Hi there", "Ultron, hi", "heyastral", "yes", "Astral", "astrally", "tell Astral to play"] {
            precondition(gate.parse(line, handsFree: true, now: 0) == nil)
        }
        precondition(gate.parse("Hey, Astral. time", handsFree: true, now: 1) == Command(text: "time"))
        precondition(gate.parse("battery", handsFree: false, now: 1) == Command(text: "battery"))
        gate.arm("first", now: 10)
        precondition(gate.parse("yes and more", handsFree: true, now: 11) == nil)
        precondition(gate.parse("Yes!", handsFree: true, now: 13) == Command(text: "yes",ticket: "first"))
        precondition(gate.parse("yes", handsFree: true, now: 14) == nil)
        gate.arm("second", now: 15)
        precondition(gate.parse("yes", handsFree: true, now: 27) == nil)
        precondition(gate.parse("Astral, yes", handsFree: true, now: 30) == nil)
        gate.arm("third", now: 31)
        precondition(gate.parse("Hey Astral, no!", handsFree: true, now: 32) == Command(text: "no", ticket: "third"))
        precondition(gate.parse("no", handsFree: true, now: 33) == nil)
        gate.arm("fourth", now: 34)
        precondition(gate.parse("Astral, yes please", handsFree: true, now: 36) == Command(text: "yes", ticket: "fourth"))
        let quick = Routine(phrase: "quick check", checks: [.time, .battery])
        for request in ["When I say Quick Check, tell me the time and battery.",
                        "When I say quick check tell me time and battery",
                        "When I say quick check: time, battery",
                        "  WHEN i SAY   quick check, read time AND battery!"] {
            precondition(Routine.teaching(request) == .save(quick), request)
        }
        let statusRoutine = Routine(phrase: "work mode", checks: [.computer, .time, .date])
        precondition(Routine.teaching("when I say work mode, PC status, time, and date") == .save(statusRoutine))
        precondition(Routine.teaching("what time is it") == nil)
        for request in ["when I say", "when I say yes, time", "when I say morning, open mail",
                        "when i say quick check, time and time", "when I say no, battery",
                        "when I say list routines, time", "when I say stop listening, read date"] {
            precondition(Routine.teaching(request) == .invalid, request)
        }
        for phrase in ["", "astral", "hey astral", "date", "stop", "cancel", "yes please", "my routines",
                       String(repeating: "a", count: 41)] {
            precondition(!Routine.valid(phrase), phrase)
        }
        let suite = "test." + UUID().uuidString
        let preferences = UserDefaults(suiteName: suite)!
        defer { preferences.removePersistentDomain(forName: suite) }
        precondition(Routine.load(from: preferences) == Routine.initial)
        Routine.save([quick, statusRoutine, quick, Routine(phrase: "cancel", checks: [.battery])], to: preferences)
        precondition(Routine.load(from: preferences) == [quick, statusRoutine])
        Routine.save([], to: preferences)
        precondition(Routine.load(from: preferences).isEmpty)
        precondition(Check(phrase: "What’s the time?") == .time)
        let example = String(repeating: "a", count: 32)
        precondition(Link("https://pc.example.ts.net", example) != nil)
        for invalid in ["http://pc.ts.net", "https://pc.ts.net.fake.com", "https://abc@pc.ts.net", "https://pc.ts.net/other"] {
            precondition(Link(invalid, example) == nil)
        }
        let link = Link(code: "astral-link:my-pc.example.ts.net#\(example)")
        precondition(link?.address == "https://my-pc.example.ts.net" && link?.key == example)
        for invalid in ["ultron-link:pc.ts.net", "astral-link:pc.ts.net.fake.com", "astral-link:pc.ts.net/path",
                        "astral-link:pc.ts.net#abc", "astral-link:pc.ts.net@another.ts.net", "astral-link: pc.ts.net"] {
            precondition(Link(code: invalid + "#" + example) == nil)
        }
        let status = Data(#"{"cpu":24.2,"ram_used":3.4,"ram_total":32,"model":"local","uptime_s":190,"actions":[{"tool":"get_time","ts":1234567890,"result":"Done"}]}"#.utf8)
        let panel = try JSONDecoder().decode(PCSnapshot.self, from: status)
        precondition(panel.actions.first?.tool == "get_time" && panel.gpu == nil && panel.cpu == 24.2)
        precondition(panel.spokenSummary == "CPU at 24 percent, memory at 11 percent.")
        let noRam = PCSnapshot(cpu: -1, ram_used: 0, ram_total: 0, model: nil, uptime_s: 0,
                               gpu: PCSnapshot.GPU(name: "test", util: 102), actions: [])
        precondition(noRam.spokenSummary == "CPU at 0 percent, GPU at 100 percent.")
        let history = Data(#"{"entries":[{"id":"pc-id","role":"astral","text":"Hello","from":"pc","ts":1234567890}]}"#.utf8)
        let chat = try JSONDecoder().decode(PCHistory.self, from: history)
        precondition(chat.entries.first?.text == "Hello")
        let body = RequestBody(conversation_id: "ios-test", messages: [Turn(role:"user",content:"time")], spoken:true, confirmation:nil)
        let data = try JSONEncoder().encode(body)
        let object = try JSONSerialization.jsonObject(with: data) as! [String:Any]
        precondition(object["spoken"] as? Bool == true)
        precondition(object["conversation_id"] as? String == "ios-test")
        print("iOS voice, confirmation, saved routines, QR pairing, PC status, chat and request tests passed")
    }
}
