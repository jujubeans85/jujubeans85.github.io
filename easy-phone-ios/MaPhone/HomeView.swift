import MessageUI
import SwiftUI

extension Notification.Name {
    static let showPhoneHelp = Notification.Name("MaPhone.showPhoneHelp")
}

struct HomeView: View {
    let people: [PhonePerson]
    let radioURL: URL?
    let chat: () -> Void
    let settings: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var device = DeviceServices()
    @State private var sheet: PhonePanel?
    @State private var notice: HomeNotice?

    private var columnCount: Int { typeSize.isAccessibilitySize ? 1 : 2 }
    private var dockCount: Int {
        if typeSize.isAccessibilitySize { return 1 }
        return typeSize >= .xxLarge ? 2 : 4
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .center) {
                    Text(Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "My phone")
                        .font(.largeTitle.weight(.bold))
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 4)
                    Button(action: settings) {
                        Image(systemName: "gearshape.fill")
                            .font(.title3)
                            .frame(minWidth: 48, minHeight: 48)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Phone setup")
                }
                Button { sheet = .emergency } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "cross.fill").font(.largeTitle.bold())
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Emergency").font(.title.weight(.heavy))
                            Text("Call 000 or ask for help").font(.headline)
                        }
                        Spacer(minLength: 0)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(16)
                    .frame(maxWidth: .infinity, minHeight: 84, alignment: .leading)
                    .foregroundStyle(.white)
                    .background(Color(red: 0.64, green: 0.075, blue: 0.13), in: RoundedRectangle(cornerRadius: 21))
                }
                .buttonStyle(.plain)
                .accessibilityHint("Shows emergency calling and the people you can message.")

                LazyVGrid(columns: columns(columnCount), spacing: 10) {
                    personTile("slot1", fallback: "Contact 1", tint: .rose)
                    personTile("slot2", fallback: "Contact 2", tint: .rose)
                    personTile("slot3", fallback: "Contact 3", tint: .rose)
                    tile("Contacts", symbol: "person.2.fill", tint: .rose, hint: "Shows your VIP contacts.") { sheet = .contacts }
                    tile(device.torchOn ? "Torch on" : "Torch off", symbol: device.torchOn ? "flashlight.on.fill" : "flashlight.off.fill", tint: .gold, hint: device.torchOn ? "Tap to turn off." : "Tap to turn on.") {
                        device.torchError = nil
                        device.toggleTorch()
                    }
                    tile(radioTitle, symbol: device.radio == .stopped ? "radio.fill" : "stop.circle.fill", tint: .gold, hint: device.radio == .stopped ? "Listen to live radio." : "Stop the radio.") {
                        if device.radio != .stopped {
                            device.stopRadio()
                        } else if let radioURL {
                            device.playRadio(radioURL)
                        } else {
                            openWebsite("https://www.2gb.com/listen-live/")
                        }
                    }
                }
                if let error = device.torchError { Text(error).font(.body) }
                if let error = device.radioError {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(error)
                        Button("Open 2GB website") { openWebsite("https://www.2gb.com/listen-live/") }
                            .frame(minHeight: 48)
                    }
                }
                Divider().padding(.vertical, 2)
                LazyVGrid(columns: columns(dockCount), spacing: 9) {
                    dock(primaryLabel, symbol: "heart.fill", hint: "Call \(primaryLabel).") { callPerson("primary", fallback: primaryLabel) }
                    dock("Chat", symbol: "bubble.left.and.bubble.right.fill", hint: "Talk with your chat companion.") {
                        device.stopRadio()
                        chat()
                    }
                    dock("Phone", symbol: "phone.fill", hint: "Dial a number.") { sheet = .keypad }
                    dock("Google", symbol: "magnifyingglass", hint: "Open Google in the browser.") { openWebsite("https://www.google.com.au/") }
                }
            }
            .frame(maxWidth: 620)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .background(Color(uiColor: .systemBackground))
        .sheet(item: $sheet) { selected in
            PhonePanelView(panel: selected, people: people, beforeCall: device.stopRadio)
        }
        .alert(item: $notice) { $0.alert }
        .onReceive(NotificationCenter.default.publisher(for: .showPhoneHelp)) { _ in sheet = .emergency }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { device.releaseTorch() }
            if phase == .active { device.syncTorch() }
        }
    }

    private var primaryLabel: String {
        let label = people.first { $0.id == "primary" }?.name.trimmingCharacters(in: .whitespacesAndNewlines)
        return label.flatMap { $0.isEmpty ? nil : $0 } ?? "My person"
    }

    private func columns(_ n: Int) -> [GridItem] {
        Array(repeating: GridItem(.flexible(minimum: 0), spacing: 9), count: n)
    }

    private var radioTitle: String {
        switch device.radio {
        case .stopped: return "2GB radio"
        case .connecting: return "2GB connecting"
        case .playing: return "Stop 2GB"
        }
    }

    private func personTile(_ id: String, fallback: String, tint: TileColour) -> some View {
        let title = people.first { $0.id == id }?.name ?? fallback
        return tile(title, symbol: "phone.fill", tint: tint, hint: "Call \(title).") { callPerson(id, fallback: title) }
    }

    private func callPerson(_ id: String, fallback: String) {
        guard let p = people.first(where: { $0.id == id }), let number = PhoneNumber.normalized(p.number) else {
            notice = HomeNotice("Number needed", "Add the phone number for \(fallback) in Phone setup.")
            return
        }
        device.stopRadio()
        placeCall(number, openURL: openURL) { notice = $0 }
    }

    private func openWebsite(_ raw: String) {
        guard let url = URL(string: raw) else { return }
        openURL(url) { opened in
            if !opened { notice = HomeNotice("Browser unavailable", "Open Safari from the phone’s Home Screen if it’s available.") }
        }
    }

    private func tile(_ name: String, symbol: String, tint: TileColour, hint: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: symbol).font(.title3.weight(.semibold)).accessibilityHidden(true)
                Text(name).font(.title2.weight(.bold)).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 80, alignment: .leading)
            .foregroundStyle(tint.ink)
            .background(tint.fill, in: RoundedRectangle(cornerRadius: 17))
        }
        .buttonStyle(.plain)
        .accessibilityHint(hint)
    }

    private func dock(_ name: String, symbol: String, hint: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 5) {
                Image(systemName: symbol).font(.title2.weight(.semibold)).accessibilityHidden(true)
                Text(name).font(.subheadline.weight(.bold)).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 70)
            .foregroundStyle(TileColour.lilac.ink)
            .background(TileColour.lilac.fill, in: RoundedRectangle(cornerRadius: 16))
        }
        .buttonStyle(.plain)
        .accessibilityHint(hint)
    }
}

private enum TileColour {
    case rose, gold, lilac
    var fill: Color {
        switch self {
        case .rose: return Color(red: 1.00, green: 0.87, blue: 0.85)
        case .gold: return Color(red: 1.00, green: 0.89, blue: 0.64)
        case .lilac: return Color(red: 0.90, green: 0.86, blue: 0.99)
        }
    }
    var ink: Color {
        switch self {
        case .rose: return Color(red: 0.26, green: 0.06, blue: 0.11)
        case .gold: return Color(red: 0.24, green: 0.15, blue: 0.00)
        case .lilac: return Color(red: 0.17, green: 0.08, blue: 0.32)
        }
    }
}

private enum PhonePanel: String, Identifiable {
    case emergency, contacts, keypad
    var id: Self { self }
}

private struct HomeNotice: Identifiable {
    let id = UUID()
    let title: String
    let message: String

    init(_ title: String, _ message: String) { self.title = title; self.message = message }
    var alert: Alert { Alert(title: Text(title), message: Text(message), dismissButton: .default(Text("OK"))) }
}

@MainActor
private func placeCall(_ number: String, openURL: OpenURLAction, onError: @escaping (HomeNotice) -> Void) {
    guard let digits = PhoneNumber.normalized(number), let url = URL(string: "tel:\(digits)") else {
        onError(HomeNotice("Check the number", "Enter the phone number you want to call."))
        return
    }
    openURL(url) { opened in
        if !opened {
            let guidance = digits == "000" ? "Use the iPhone Emergency keypad or another phone to dial 000." : "Use the iPhone Calls app to dial \(digits)."
            onError(HomeNotice("Call did not open", guidance))
        }
    }
}

private struct PhonePanelView: View {
    let panel: PhonePanel
    let people: [PhonePerson]
    let beforeCall: () -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var notice: HomeNotice?
    @State private var draft: MessageDraft?
    @State private var number = ""
    @State private var draftFailure = false

    private var helpers: [PhonePerson] { people.filter { $0.notify && PhoneNumber.normalized($0.number) != nil } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    switch panel {
                    case .emergency: emergency
                    case .contacts: contacts
                    case .keypad: keypad
                    }
                }
                .padding()
                .frame(maxWidth: 620)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle(panel == .emergency ? "Emergency" : panel == .contacts ? "My contacts" : "Phone")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Back") { dismiss() }.frame(minHeight: 44)
                }
            }
        }
        .sheet(item: $draft, onDismiss: {
            if draftFailure { notice = HomeNotice("Message failed", "Try calling the person instead."); draftFailure = false }
        }) { message in
            MessageEditor(draft: message) { result in
                draftFailure = result == .failed
                draft = nil
            }
        }
        .alert(item: $notice) { $0.alert }
    }

    @ViewBuilder private var emergency: some View {
        Text("Police, fire or ambulance").font(.title3.weight(.semibold))
        Button { call("000") } label: { wide("Call 000", symbol: "phone.fill") }
            .buttonStyle(.borderedProminent)
            .tint(Color(red: 0.63, green: 0.06, blue: 0.10))
        Text("Confirm the call when prompted. If the dialler does not open, use the iPhone Emergency keypad or another phone.").font(.body)
        Divider().padding(.vertical, 6)
        Text("Ask someone for help").font(.title2.bold()).accessibilityAddTraits(.isHeader)
        if helpers.isEmpty {
            Text("Add a helper and their mobile number in Phone setup to write them a message.")
        } else {
            Text("Choose a person. Check the message, then tap Send.")
            ForEach(helpers) { p in
                Button { composeHelp(for: p) } label: { wide("Message \(p.name)", symbol: "message.fill") }.buttonStyle(.bordered)
            }
        }
        Text("Calling 000 does not send these messages.").font(.callout)
    }

    @ViewBuilder private var contacts: some View {
        if people.isEmpty {
            Text("Add your people in Phone setup. You can keep up to 15 here.")
        } else {
            ForEach(Array(people.prefix(15))) { p in
                Button {
                    guard let n = PhoneNumber.normalized(p.number) else {
                        notice = HomeNotice("Number needed", "Add the phone number for \(p.name) in Phone setup.")
                        return
                    }
                    call(n)
                } label: { wide(p.name, symbol: "phone.fill") }
                    .buttonStyle(.bordered)
                    .accessibilityLabel("Call \(p.name)")
            }
        }
    }

    @ViewBuilder private var keypad: some View {
        Text("Number to call").font(.headline)
        TextField("Phone number", text: $number)
            .keyboardType(.phonePad)
            .textContentType(.telephoneNumber)
            .accessibilityLabel("Number to call")
            .textFieldStyle(.roundedBorder)
            .font(.title2)
            .frame(minHeight: 52)
        Button { call(number) } label: { wide("Call", symbol: "phone.fill") }
            .buttonStyle(.borderedProminent)
            .disabled(PhoneNumber.normalized(number) == nil)
    }

    private func wide(_ label: String, symbol: String) -> some View {
        Label(label, systemImage: symbol)
            .font(.title3.bold())
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
            .multilineTextAlignment(.leading)
    }

    private func call(_ n: String) {
        beforeCall()
        placeCall(n, openURL: openURL) { notice = $0 }
    }

    private func composeHelp(for p: PhonePerson) {
        guard let number = PhoneNumber.normalized(p.number) else { return }
        guard MFMessageComposeViewController.canSendText() else {
            notice = HomeNotice("Messages unavailable", "This iPhone cannot send a message right now. Try calling \(p.name) instead.")
            return
        }
        draft = MessageDraft(recipients: [number], body: "I need some help. Please call me when you get this.")
    }
}
