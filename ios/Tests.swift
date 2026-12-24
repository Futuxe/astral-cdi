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
        let history = Data(#"{"entries":[{"id":"pc-id","role":"astral","text":"Hello","from":"pc","ts":1234567890}]}"#.utf8)
        let chat = try JSONDecoder().decode(PCHistory.self, from: history)
        precondition(chat.entries.first?.text == "Hello")
        let body = RequestBody(conversation_id: "ios-test", messages: [Turn(role:"user",content:"time")], spoken:true, confirmation:nil)
        let data = try JSONEncoder().encode(body)
        let object = try JSONSerialization.jsonObject(with: data) as! [String:Any]
        precondition(object["spoken"] as? Bool == true)
        precondition(object["conversation_id"] as? String == "ios-test")
        print("iOS voice, confirmation, QR pairing, PC status, chat and request tests passed")
    }
}
