import AVFoundation
import Speech
import SwiftUI
#if canImport(FoundationModels)
import FoundationModels
#endif

@MainActor
final class Assistant: ObservableObject {
    @Published var link = Vault.read()
    @Published var output = "Ask for the time, today’s date or a battery check."
    @Published var lastCommand = ""
    @Published var enabled = false
    @Published var listening = false
    @Published var busy = false
    @Published var talking = false
    @Published var confirming = false
    @Published var authorizing = false
    @Published var speak = UserDefaults.standard.object(forKey: "speak") as? Bool ?? true {
        didSet {
            UserDefaults.standard.set(speak, forKey: "speak")
            if !speak && talking { speaker.stopSpeaking(at: .immediate) }
        }
    }

    private var gate = WakeGate()
    private var turns = [Turn]()
    private var session = "ios-" + UUID().uuidString
    private var epoch = UUID()
    private lazy var speaker = AVSpeechSynthesizer()
    private lazy var audio = AVAudioEngine()
    private lazy var recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private var tap = false
    private var audioActive = false
    private var recognition: SFSpeechRecognitionTask?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var pause: Task<Void, Never>?
    private var job: Task<Void, Never>?
    private var timer: Task<Void, Never>?
    private var attempts = 0
    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

    func changePC(_ value: Link?) throws {
        try Vault.write(value)
        clear()
        link = value
        output = value == nil ? "Disconnected. Local commands are available." : "Connected to your PC."
    }

    func clear() {
        stop()
        turns.removeAll()
        lastCommand = ""
        output = "Ready."
        session = "ios-" + UUID().uuidString
    }

    private func disarm() {
        gate.arm(nil, now: now)
        timer?.cancel()
        confirming = false
    }

    func stop() {
        enabled = false
        authorizing = false
        disarm()
        job?.cancel()
        if talking { speaker.stopSpeaking(at: .immediate) }
        busy = false
        talking = false
        endCapture()
    }

    func toggle() {
        if enabled || busy || talking || authorizing { stop(); return }
        guard recognizer?.supportsOnDeviceRecognition == true else {
            output = "On-device English dictation is unavailable. You can still type."
            return
        }
        authorizing = true
        job = Task {
            let mic = await AVAudioApplication.requestRecordPermission()
            let status = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
            }
            guard !Task.isCancelled else { return }
            authorizing = false
            guard mic && status == .authorized else {
                output = "Enable Microphone and Speech Recognition in Settings, or type below."
                return
            }
            enabled = true
            attempts = 0
            restart()
        }
    }

    private func endCapture() {
        epoch = UUID()
        pause?.cancel()
        if tap { audio.stop() }
        if tap { audio.inputNode.removeTap(onBus: 0); tap = false }
        request?.endAudio()
        recognition?.cancel()
        recognition = nil
        request = nil
        listening = false
        if audioActive {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            audioActive = false
        }
    }

    private func restart(delay: Double = 0.3) {
        endCapture()
        guard enabled, !busy, !talking else { return }
        let token = epoch
        pause = Task {
            try? await Task.sleep(for: .seconds(delay))
            guard token == epoch, !Task.isCancelled, enabled,
                  UIApplication.shared.applicationState == .active else { return }
            beginCapture()
        }
    }

    func resumeIfReady() {
        if enabled && !listening && !busy && !talking { restart() }
    }

    private func beginCapture() {
        guard let recognizer, recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
            stop()
            output = "On-device dictation is unavailable. Type below or retry later."
            return
        }
        do {
            let system = AVAudioSession.sharedInstance()
            try system.setCategory(.record, mode: .measurement, options: [])
            try system.setActive(true)
            audioActive = true
            let input = audio.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { throw VoiceError.unavailable }
            let buffer = SFSpeechAudioBufferRecognitionRequest()
            buffer.requiresOnDeviceRecognition = true
            buffer.shouldReportPartialResults = true
            buffer.contextualStrings = ["Astral", "Hey Astral"]
            request = buffer
            let token = epoch
            recognition = recognizer.recognitionTask(with: buffer) { [weak self] result, error in
                let phrase = result?.bestTranscription.formattedString ?? ""
                let final = result?.isFinal ?? false
                let problem = error as NSError?
                Task { @MainActor in
                    self?.receive(phrase, final: final, error: problem, token: token)
                }
            }
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { samples, _ in
                buffer.append(samples)
            }
            tap = true
            audio.prepare()
            try audio.start()
            listening = true
        } catch {
            stop()
            output = "The microphone is busy or unavailable. You can still type."
        }
    }

    private enum VoiceError: Error { case unavailable }

    private func receive(_ phrase: String, final: Bool, error: NSError?, token: UUID) {
        guard epoch == token, listening, enabled else { return }
        if let error, !final {
            // Silence can end an Apple recognition request. Back off on recurring device errors.
            if error.code == 1110 { restart(delay: 0.6); return }
            attempts += 1
            if attempts > 3 { stop(); output = "Dictation stopped. Tap the mic to retry." }
            else { restart(delay: Double(attempts)) }
            return
        }
        if phrase.isEmpty { if final { restart() }; return }
        attempts = 0
        pause?.cancel()
        pause = Task {
            if !final { try? await Task.sleep(for: .milliseconds(1050)) }
            guard !Task.isCancelled, epoch == token, enabled else { return }
            submit(phrase, spoken: true)
        }
    }

    func submit(_ raw: String, spoken: Bool = false) {
        guard !busy, !talking, !authorizing else { return }
        guard let command = gate.parse(raw, handsFree: spoken, now: now) else {
            if spoken { restart() }
            return
        }
        disarm()
        endCapture()
        busy = true
        lastCommand = command.text
        output = "Thinking…"
        job = Task {
            do {
                let reply = try await answer(command, spoken: spoken)
                guard !Task.isCancelled else { return }
                output = reply.text
                busy = false
                if speak {
                    talking = true
                    let audioSession = AVAudioSession.sharedInstance()
                    try? audioSession.setCategory(.playback, mode: .spokenAudio)
                    try? audioSession.setActive(true)
                    audioActive = true
                    let words = AVSpeechUtterance(string: reply.text)
                    words.voice = AVSpeechSynthesisVoice(language: "en-GB")
                    words.rate = 0.49
                    speaker.speak(words)
                    try? await Task.sleep(for: .milliseconds(240))
                    while speaker.isSpeaking && !Task.isCancelled {
                        try? await Task.sleep(for: .milliseconds(120))
                    }
                    guard !Task.isCancelled else { return }
                    talking = false
                }
                if let ticket = reply.confirmation {
                    gate.arm(ticket, now: now)
                    confirming = true
                    timer = Task {
                        try? await Task.sleep(for: .seconds(12))
                        if !Task.isCancelled { confirming = false }
                    }
                }
            } catch {
                guard !Task.isCancelled else { return }
                busy = false
                output = (error as? CompanionError)?.errorDescription ?? "No response. Check the connection or try again."
            }
            restart(delay: 0.45)
        }
    }

    private func answer(_ command: Command, spoken: Bool) async throws -> Reply {
        let q = command.text.lowercased().trimmingCharacters(in: .punctuationCharacters)
        switch q {
        case "time", "what time is it", "what's the time", "tell me the time":
            return Reply(text: Date.now.formatted(date: .omitted, time: .shortened))
        case "date", "today", "what day is it", "what's the date", "today's date":
            return Reply(text: Date.now.formatted(date: .complete, time: .omitted))
        case "battery", "battery level", "check battery", "battery check":
            let device = UIDevice.current
            let wasMonitoring = device.isBatteryMonitoringEnabled
            device.isBatteryMonitoringEnabled = true
            defer { device.isBatteryMonitoringEnabled = wasMonitoring }
            let percent = device.batteryLevel
            return Reply(text: percent < 0 ? "Battery level unavailable." : "Your battery is at \(Int((percent*100).rounded())) percent.")
        case "stop listening", "mute microphone":
            enabled = false
            return Reply(text: "Microphone off.")
        default: break
        }
        if let link {
            let messages = turns.suffix(8) + [Turn(role: "user", content: command.text)]
            let reply = try await link.ask(RequestBody(conversation_id: session, messages: Array(messages),
                                                       spoken: spoken, confirmation: command.ticket))
            try Task.checkCancellation()
            turns = Array(messages) + [Turn(role: "assistant", content: reply.text)]
            return reply
        }
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *), case .available = SystemLanguageModel.default.availability {
            let chat = LanguageModelSession(instructions: "You are Astral, a helpful assistant. Answer briefly. You cannot control apps or devices.")
            let response = try await chat.respond(to: command.text)
            return Reply(text: response.content)
        }
        #endif
        return Reply(text: "I can check the time, date and battery here. Pair with Astral on your PC for other requests.")
    }

    #if targetEnvironment(simulator)
    // Only the test runner sets this flag. No microphone or PC connection is needed.
    func testLocalTime() async {
        let documents = URL.documentsDirectory
        let start = documents.appendingPathComponent("start-test")
        let marker = documents.appendingPathComponent("test-time.txt")
        let status = documents.appendingPathComponent("test-status.txt")
        func note(_ text: String) {
            try? text.write(to: status, atomically: true, encoding: .utf8)
        }
        note("Ready")
        for _ in 0..<900 {
            if Task.isCancelled { return }
            if FileManager.default.fileExists(atPath: start.path) { break }
            try? await Task.sleep(for: .milliseconds(150))
        }
        guard FileManager.default.fileExists(atPath: start.path) else { note("Missing signal"); return }
        speak = false
        let before = Date.now.formatted(date: .omitted, time: .shortened)
        note("Submitting local time request")
        submit("Astral, what time is it?", spoken: true)
        for _ in 0..<200 {
            if Task.isCancelled { return }
            if !busy { break }
            try? await Task.sleep(for: .milliseconds(150))
        }
        let after = Date.now.formatted(date: .omitted, time: .shortened)
        guard !busy, lastCommand == "what time is it?", [before, after].contains(output) else {
            note("Unexpected response for test request: \(lastCommand) / \(output)")
            return
        }
        do {
            try output.write(to: marker, atomically: true, encoding: .utf8)
            note("Passed")
        } catch { note(error.localizedDescription) }
    }
    #endif
}
