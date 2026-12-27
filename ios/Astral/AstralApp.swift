import SwiftUI
import VisionKit
import AVFoundation

@main
struct AstralApp: App {
    var body: some Scene {
        WindowGroup { Console().preferredColorScheme(.dark) }
    }
}

private let ice = Color(red: 0.30, green: 0.91, blue: 1.0)
private let night = Color(red: 0.012, green: 0.036, blue: 0.068)

struct Console: View {
    @StateObject private var assistant = Assistant()
    @State private var draft = ""
    @State private var settings = false
    @Environment(\.scenePhase) private var phase
    @FocusState private var composing: Bool

    private var state: String {
        if assistant.talking { return "Speaking" }
        if assistant.busy { return "Thinking" }
        if assistant.authorizing { return "Requesting access" }
        if assistant.confirming { return assistant.listening ? "Say yes or no" : "Type yes or no" }
        if assistant.listening { return "Listening for Astral" }
        return assistant.enabled ? "Preparing microphone" : "Tap to listen"
    }

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 5) {
                    Text("ASTRAL").font(.headline).tracking(5)
                    Label(assistant.link == nil ? "On iPhone" : "PC paired", systemImage: assistant.link == nil ? "iphone" : "desktopcomputer")
                        .foregroundStyle(ice).font(.caption)
                }
                Spacer()
                Button { assistant.speak.toggle() } label: {
                    Image(systemName: assistant.speak ? "speaker.wave.2" : "speaker.slash")
                        .frame(width: 44, height: 44)
                }.accessibilityLabel(assistant.speak ? "Mute replies" : "Speak replies")
                Button {
                    assistant.stop()
                    settings = true
                } label: { Image(systemName: "slider.horizontal.3").frame(width: 44, height: 44) }
                    .accessibilityLabel("Settings")
            }
            ScrollView {
                VStack(spacing: 20) {
                    Button {
                        composing = false
                        assistant.toggle()
                    } label: {
                        VStack(spacing: 12) {
                            Reactor(active: assistant.enabled || assistant.busy || assistant.talking)
                                .frame(maxWidth: composing ? 132 : 312)
                                .overlay {
                                    Image(systemName: assistant.listening ? "waveform" : assistant.talking || assistant.busy ? "stop.fill" : "mic.fill")
                                        .font(.title2).foregroundStyle(Color.white)
                                }
                            Text(state.uppercased()).font(.caption.monospaced().weight(.medium)).tracking(1.6)
                                .foregroundStyle(ice)
                        }
                    }.buttonStyle(.plain)
                        .accessibilityLabel(assistant.enabled || assistant.busy || assistant.talking ? "Stop and mute" : "Listen for Astral")
                    if !assistant.lastCommand.isEmpty {
                        Text(assistant.lastCommand).font(.subheadline).foregroundStyle(.secondary)
                    }
                    Text(assistant.output).font(.title3).multilineTextAlignment(.center)
                        .textSelection(.enabled).padding(.horizontal, 6)
                    if assistant.confirming {
                        HStack(spacing: 24) {
                            Button("No") { assistant.submit("no") }
                            Button("Yes") { assistant.submit("yes") }
                        }.buttonStyle(.bordered).tint(ice)
                    } else if assistant.lastCommand.isEmpty {
                        VStack(spacing: 10) {
                            HStack {
                                ForEach(["Time", "Date", "Battery"], id: \.self) { item in
                                    Button(item) { assistant.submit(item) }
                                }
                            }
                            if let first = assistant.routines.first {
                                Button { assistant.submit(first.phrase) } label: {
                                    Label(first.phrase.capitalized, systemImage: "waveform.path")
                                }
                            }
                        }.buttonStyle(.bordered).tint(ice).disabled(assistant.authorizing)
                    }
                }.frame(maxWidth: .infinity).padding(.vertical, 16)
            }.scrollDismissesKeyboard(.interactively)
            HStack {
                TextField("Ask Astral", text: $draft, axis: .vertical)
                    .focused($composing).lineLimit(1...4).submitLabel(.send).onSubmit(send)
                Button(action: send) {
                    Image(systemName: "arrow.up.circle.fill").font(.title).frame(width: 44, height: 44)
                }.disabled(!canSend).foregroundStyle(canSend ? ice : .gray).accessibilityLabel("Send")
            }.padding(.leading, 17).padding(.trailing, 4).padding(.vertical, 5)
                .background(.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 19))
                .overlay(RoundedRectangle(cornerRadius: 19).stroke(ice.opacity(0.25)))
        }
        .padding(.horizontal, 20).padding(.vertical, 10)
        .foregroundStyle(.white)
        .background(RadialGradient(colors: [Color(red: 0.02, green: 0.12, blue: 0.18), night], center: .top, startRadius: 20, endRadius: 550).ignoresSafeArea())
        .sheet(isPresented: $settings) { Preferences(assistant: assistant) }
        #if targetEnvironment(simulator)
        .task(id: phase) {
            guard phase == .active, ProcessInfo.processInfo.environment["ASTRAL_SMOKE"] == "1" else { return }
            await assistant.testLocalTime()
        }
        #endif
        .onChange(of: phase) { _, value in
            if value == .active { assistant.resumeIfReady() }
            else if value == .background || !assistant.authorizing { assistant.stop() }
        }
    }

    var canSend: Bool {
        !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
            !assistant.talking && !assistant.busy && !assistant.authorizing
    }
    func send() {
        guard canSend else { return }
        composing = false
        assistant.submit(draft)
        draft = ""
    }
}

struct Reactor: View {
    let active: Bool
    @Environment(\.accessibilityReduceMotion) var reduceMotion

    var body: some View {
        let moving = active && !reduceMotion
        return TimelineView(.animation(minimumInterval: 1.0 / 24.0, paused: !moving)) { tick in
            let time = moving ? tick.date.timeIntervalSinceReferenceDate : 0.0
            Canvas { context, size in
                draw(&context, size: size, time: time)
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .shadow(color: ice.opacity(0.65), radius: 5)
        .background(RadialGradient(colors: [ice.opacity(0.22), Color.clear],
                                   center: .center, startRadius: 2, endRadius: 140))
    }

    private func polar(_ angle: Double, _ radius: Double) -> CGPoint {
        CGPoint(x: CGFloat(cos(angle) * radius), y: CGFloat(sin(angle) * radius))
    }

    private func draw(_ ctx: inout GraphicsContext, size: CGSize, time t: Double) {
        let r = Double(min(size.width, size.height)) / 2.0
        ctx.translateBy(x: size.width / 2, y: size.height / 2)
        for i in 0..<120 {
            let major = i % 10 == 0
            let angle = Double(i) * Double.pi / 60.0
            let length = major ? 0.066 : 0.022
            var tick = Path()
            tick.move(to: polar(angle, r * 0.97))
            tick.addLine(to: polar(angle, r * (0.97 - length)))
            let color: Color = major ? ice : ice.opacity(0.38)
            let width: CGFloat = major ? 1.7 : 1
            ctx.stroke(tick, with: .color(color), lineWidth: width)
        }
        for band in 0..<24 {
            var path = Path()
            let z = Double(band)
            let base = 0.32 + z * 0.017
            let shift = z * 0.23 + t * 1.6
            let offset = z * 0.12 + t
            for i in 0...180 {
                let angle = Double(i) * Double.pi / 90.0
                let first = 0.035 * sin(3.0 * angle + shift)
                let second = 0.045 * cos(4.0 * angle - offset)
                let point = polar(angle, r * (base + first + second))
                if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
            }
            let opacity = 0.27 + 0.26 * cos(z * 0.52)
            ctx.stroke(path, with: .color(ice.opacity(opacity)), lineWidth: 0.95)
        }
        for i in 0..<3 {
            let start = Double(i) * 120.0 + t * 23.0
            var arc = Path()
            arc.addArc(center: .zero, radius: CGFloat(r * 0.86), startAngle: .degrees(start),
                       endAngle: .degrees(start + 74.0), clockwise: false)
            ctx.stroke(arc, with: .color(ice), lineWidth: 1.6)
        }
    }
}

struct Preferences: View {
    @ObservedObject var assistant: Assistant
    @Environment(\.dismiss) private var dismiss
    @State private var address = ""
    @State private var key = ""
    @State private var detail = ""
    @State private var scanning = false
    @State private var connecting = false
    @State private var pairing: Task<Void,Never>?

    var body: some View {
        NavigationStack {
            Form {
                Section("Voice") {
                    Toggle("Speak replies", isOn: $assistant.speak)
                    NavigationLink { VoiceSettings(assistant: assistant) } label: {
                        Label("Voice and speed", systemImage: "speaker.wave.2")
                    }
                    NavigationLink { RoutineList(assistant: assistant) } label: {
                        Label("Routines", systemImage: "list.bullet.rectangle")
                    }
                    Text("Tap the orb and say “Astral, what time is it?” Voice recognition runs on this phone while Astral is open. Tap again to mute.").font(.footnote)
                }
                Section("Astral PC") {
                    if let link = assistant.link {
                        Label(link.address, systemImage: "lock.shield")
                            .font(.footnote).foregroundStyle(ice)
                        NavigationLink { PCPanel(link: link) } label: {
                            Label("PC status and activity", systemImage: "gauge.with.dots.needle.67percent")
                        }
                        NavigationLink { RecentChat(link: link) } label: {
                            Label("Recent PC chat", systemImage: "text.bubble")
                        }
                        Button("Forget this PC", role: .destructive) {
                            do { try assistant.changePC(nil); detail = "" } catch { detail = error.localizedDescription }
                        }
                    } else {
                        if DataScannerViewController.isSupported {
                            Button(action: scan) {
                                Label("Scan PC code", systemImage: "qrcode.viewfinder")
                            }.disabled(connecting)
                        }
                        TextField("https://pc.example.ts.net", text: $address)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        SecureField("Pairing key", text: $key).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button(connecting ? "Checking…" : "Pair with PC", action: pair).disabled(connecting)
                    }
                    if !detail.isEmpty { Text(detail).foregroundStyle(.orange).font(.footnote) }
                    Text("Paired requests send command text and recent conversation to the PC, which can run actions and use your configured AI provider. Pair only with your own PC.").font(.footnote)
                }
                Section {
                    Button("Clear this conversation") { assistant.clear(); dismiss() }
                    Text("Clearing removes the conversation on this iPhone. The PC may keep its own history.").font(.footnote)
                }
            }.navigationTitle("Astral settings")
                .toolbar { Button("Done") { dismiss() } }
        }
        .sheet(isPresented: $scanning) {
            NavigationStack {
                LinkScanner { link in
                    scanning = false
                    guard let link else {
                        detail = "Scan the pairing code shown in Astral’s PC settings."
                        return
                    }
                    address = link.address
                    key = link.key
                    detail = "Check that the address matches your PC before pairing."
                }
                .navigationTitle("Scan the PC code").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Cancel") { scanning = false } }
            }
        }
        .onDisappear { pairing?.cancel(); key = "" }
    }

    func scan() {
        connecting = true
        pairing = Task { @MainActor in
            defer { connecting = false }
            let allowed = await AVCaptureDevice.requestAccess(for: .video)
            guard !Task.isCancelled else { return }
            if allowed && DataScannerViewController.isAvailable {
                scanning = true
            } else {
                detail = "Camera unavailable. Type the address and pairing key shown on your PC."
            }
        }
    }

    func pair() {
        guard let link = Link(address, key) else { detail = CompanionError.invalid.localizedDescription; return }
        connecting = true
        pairing = Task {
            defer { connecting = false }
            do {
                try await link.verify()
                try Task.checkCancellation()
                try assistant.changePC(link)
                dismiss()
            } catch {
                if !Task.isCancelled { detail = error.localizedDescription }
            }
        }
    }
}

private struct LinkScanner: UIViewControllerRepresentable {
    let finish: (Link?) -> Void

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var complete: ((Link?) -> Void)?
        init(_ finish: @escaping (Link?) -> Void) { complete = finish }

        func end(_ scanner: DataScannerViewController, _ link: Link?) {
            guard let callback = complete else { return }
            complete = nil
            scanner.stopScanning()
            callback(link)
        }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem],
                         allItems: [RecognizedItem]) {
            for item in items {
                if case .barcode(let code) = item, let payload = code.payloadStringValue {
                    end(scanner, Link(code: payload))
                    return
                }
            }
        }

        func dataScanner(_ scanner: DataScannerViewController,
                         becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            end(scanner, nil)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(finish) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                                recognizesMultipleItems: false, isHighlightingEnabled: true)
        let coordinator = context.coordinator
        scanner.delegate = coordinator
        Task { @MainActor in
            guard coordinator.complete != nil else { return }
            do { try scanner.startScanning() } catch { coordinator.end(scanner, nil) }
        }
        return scanner
    }
    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}
    static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
        coordinator.complete = nil
        controller.stopScanning()
    }
}

private struct PCPanel: View {
    let link: Link
    @State private var snapshot: PCSnapshot?
    @State private var problem: String?
    @State private var refresh = UUID()

    var body: some View {
        List {
            if let state = snapshot {
                Section("System") {
                    meter("CPU", state.cpu)
                    if state.ram_total > 0 {
                        meter("Memory", 100 * state.ram_used / state.ram_total)
                        Text("\(state.ram_used, specifier: "%.1f") of \(state.ram_total, specifier: "%.1f") GB used")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    if let gpu = state.gpu { meter(gpu.name, gpu.util) }
                    if let model = state.model, !model.isEmpty {
                        LabeledContent("Model", value: model)
                    }
                    LabeledContent("Astral uptime", value: Duration.seconds(state.uptime_s).formatted(.time(pattern: .hourMinuteSecond)))
                }
                Section("Recent actions") {
                    if state.actions.isEmpty { Text("No recent actions.") }
                    ForEach(state.actions.indices, id: \.self) { i in
                        let action = state.actions[i]
                        VStack(alignment: .leading, spacing: 4) {
                            Text(action.tool.replacingOccurrences(of: "_", with: " ")).font(.headline)
                            Text(action.result).font(.subheadline).lineLimit(4)
                            Text(Date(timeIntervalSince1970: action.ts), style: .relative)
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            } else if let problem { Text(problem) } else { ProgressView("Checking PC…") }
        }
        .navigationTitle("Astral PC")
        .toolbar { Button("Refresh", systemImage: "arrow.clockwise") { refresh = UUID() } }
        .task(id: refresh) {
            snapshot = nil
            problem = nil
            do {
                let latest = try await link.snapshot()
                try Task.checkCancellation()
                snapshot = latest
            } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        }
    }

    func meter(_ name: String, _ value: Double) -> some View {
        ProgressView(value: min(100, max(0, value)), total: 100) {
            LabeledContent(name, value: "\(value.formatted(.number.precision(.fractionLength(0))))%")
        }.tint(ice)
    }
}

private struct RecentChat: View {
    let link: Link
    @State private var entries: [PCHistory.Entry]?
    @State private var problem: String?
    @State private var refresh = UUID()

    var body: some View {
        List {
            if let entries {
                if entries.isEmpty { Text("No chat saved on the PC yet.") }
                ForEach(entries.reversed()) { entry in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(entry.role == "astral" ? "Astral" : "You")
                                .foregroundStyle(entry.role == "astral" ? ice : .white)
                            Spacer()
                            Text(Date(timeIntervalSince1970: entry.ts).formatted(date: .abbreviated, time: .shortened))
                                .foregroundStyle(.secondary)
                        }.font(.caption)
                        Text(entry.text).textSelection(.enabled)
                    }.padding(.vertical, 4)
                }
            } else if let problem { Text(problem) } else { ProgressView("Loading PC chat…") }
        }
        .navigationTitle("Recent PC chat")
        .toolbar { Button("Refresh", systemImage: "arrow.clockwise") { refresh = UUID() } }
        .task(id: refresh) {
            entries = nil
            problem = nil
            do {
                let latest = try await link.history()
                try Task.checkCancellation()
                entries = latest
            } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        }
    }
}

private struct VoiceSettings: View {
    @ObservedObject var assistant: Assistant
    @State private var choices: [AVSpeechSynthesisVoice] = []

    var body: some View {
        Form {
            Section("Spoken replies") {
                Picker("English voice", selection: $assistant.voiceID) {
                    Text("Default (UK)").tag("")
                    ForEach(choices, id: \.identifier) { voice in
                        Text("\(voice.name) · \(voice.language)").tag(voice.identifier)
                    }
                    if !assistant.voiceID.isEmpty && !choices.contains(where: { $0.identifier == assistant.voiceID }) {
                        Text("Unavailable · using default").tag(assistant.voiceID)
                    }
                }
                LabeledContent("Speed", value: assistant.speed.formatted(.percent.precision(.fractionLength(0))))
                Slider(value: $assistant.speed, in: 0.75...1.25, step: 0.05)
                    .accessibilityLabel("Speaking speed").tint(ice)
                Button {
                    if assistant.talking { assistant.stop() } else { assistant.previewVoice() }
                } label: {
                    Label(assistant.talking ? "Stop preview" : "Preview voice",
                          systemImage: assistant.talking ? "stop.fill" : "play.fill")
                }
                Button("Restore defaults") {
                    assistant.stop()
                    assistant.voiceID = ""
                    assistant.speed = 1
                }
            }
            Text("Choose from the English voices available on this iPhone. A preview plays even when spoken replies are muted.")
                .font(.footnote).foregroundStyle(.secondary)
        }.navigationTitle("Voice and speed")
            .onAppear {
                choices = AVSpeechSynthesisVoice.speechVoices()
                    .filter { $0.language.hasPrefix("en-") && !$0.voiceTraits.contains(.isPersonalVoice) }
                    .sorted { ($0.language, $0.name) < ($1.language, $1.name) }
            }
            .onDisappear { assistant.stop() }
    }
}

private struct RoutineList: View {
    @ObservedObject var assistant: Assistant

    var body: some View {
        List {
            Section {
                ForEach(assistant.routines) { routine in
                    NavigationLink {
                        RoutineEditor(assistant: assistant, original: routine)
                    } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            Text(routine.phrase.capitalized)
                            Text(routine.checks.map { $0.rawValue }.joined(separator: " → "))
                                .font(.caption).foregroundStyle(ice)
                        }
                    }
                }
                .onDelete { assistant.routines.remove(atOffsets: $0) }
                .onMove { assistant.routines.move(fromOffsets: $0, toOffset: $1) }
                NavigationLink {
                    RoutineEditor(assistant: assistant, original: nil)
                } label: {
                    Label("New routine", systemImage: "plus.circle").foregroundStyle(ice)
                }.disabled(assistant.routines.count >= Routine.limit)
            } footer: {
                Text("The first routine appears on the home screen. Tap to edit, swipe to delete or use Edit to reorder.")
            }
            Section("Teach by voice") {
                Text("“Astral, when I say quick check, tell me the time and battery.”")
                Text("Then say “Astral, quick check.” Routines stay on this phone. Only PC status needs a paired computer.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }.navigationTitle("Routines").toolbar { EditButton() }
    }
}

private struct RoutineEditor: View {
    @ObservedObject var assistant: Assistant
    let original: Routine?
    @Environment(\.dismiss) private var dismiss
    @State private var phrase: String
    @State private var steps: [Check]

    init(assistant: Assistant, original: Routine?) {
        self.assistant = assistant
        self.original = original
        _phrase = State(initialValue: original?.phrase ?? "")
        _steps = State(initialValue: original?.checks ?? [])
    }

    private var name: String { Routine.normalize(phrase) }
    private var duplicate: Bool {
        assistant.routines.contains { $0.phrase == name && $0.id != original?.id }
    }

    var body: some View {
        Form {
            Section("After you say Astral") {
                TextField("Quick check", text: $phrase).autocorrectionDisabled()
                if duplicate {
                    Text("This phrase is already in use.").foregroundStyle(.orange)
                } else if !phrase.isEmpty && !Routine.valid(name) {
                    Text("Use up to 40 letters, numbers or spaces. Leave out Astral and built-in commands.")
                        .font(.footnote).foregroundStyle(.orange)
                }
            }
            Section {
                ForEach(Check.allCases, id: \.self) { item in
                    Button {
                        if let index = steps.firstIndex(of: item) { steps.remove(at: index) }
                        else { steps.append(item) }
                    } label: {
                        HStack {
                            Text(item == .computer ? item.rawValue : item.rawValue.capitalized)
                            Spacer()
                            if let index = steps.firstIndex(of: item) {
                                Text("\(index + 1)").bold().foregroundStyle(ice)
                                    .accessibilityLabel("Step \(index + 1)")
                            } else { Image(systemName: "plus").foregroundStyle(.secondary) }
                        }.contentShape(Rectangle())
                    }.buttonStyle(.plain)
                }
            } header: {
                Text("Tap checks in the order you want")
            } footer: {
                Text("Tap again to remove a check. PC status reads CPU, memory and GPU usage from your paired PC.")
            }
        }.navigationTitle(original == nil ? "New routine" : "Edit routine")
            .toolbar {
                Button("Save") {
                    let updated = Routine(phrase: name, checks: steps)
                    if let original, let index = assistant.routines.firstIndex(of: original) {
                        assistant.routines[index] = updated
                    } else if original == nil && assistant.routines.count < Routine.limit {
                        assistant.routines.append(updated)
                    }
                    dismiss()
                }.disabled(!Routine.valid(name) || duplicate || steps.isEmpty)
            }
    }
}
