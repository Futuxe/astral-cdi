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
        let body = RequestBody(conversation_id: "ios-test", messages: [Turn(role:"user",content:"time")], spoken:true, confirmation:nil)
        let data = try JSONEncoder().encode(body)
        let object = try JSONSerialization.jsonObject(with: data) as! [String:Any]
        precondition(object["spoken"] as? Bool == true)
        precondition(object["conversation_id"] as? String == "ios-test")
        print("iOS voice, confirmation, pairing and request tests passed")
    }
}
