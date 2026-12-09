import MessageUI
import SwiftUI

extension Notification.Name {
    static let showPhoneHelp = Notification.Name("MaPhone.showPhoneHelp")
}

struct HomeView: View {
    let people: [PhonePerson]
    let layout: PhoneLayout
    let radioURL: URL?
    let chat: () -> Void
    let settings: () -> Void

    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var device = DeviceServices()
    @State private var sheet: PhonePanel?
    @State private var notice: HomeNotice?
    @State private var textFailed = false

    var body: some View {
        HomeBoard(layout: layout, people: people, preview: false,
                  onSettings: settings, onTile: activate, torchOn: device.torchOn, radioStatus: device.radio,
                  footer: AnyView(errors))
        .sheet(item: $sheet, onDismiss: {
            if textFailed {
                textFailed = false
                notice = HomeNotice("Message could not be sent", "Check your connection and try again.")
            }
        }) { selected in
            if selected == .newText {
                MessageEditor(draft: MessageDraft(recipients: [], body: "")) { result in
                    textFailed = result == .failed
                    sheet = nil
                }
            } else {
                PhonePanelView(panel: selected, people: people, beforeCall: device.stopRadio)
                    .dynamicTypeSize(layout.minimumTypeSize...)
            }
        }
        .alert(item: $notice) { $0.alert }
        .onReceive(NotificationCenter.default.publisher(for: .showPhoneHelp)) { _ in sheet = .emergency }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { device.releaseTorch() }
            if phase == .active { device.syncTorch() }
        }
    }

    @ViewBuilder private var errors: some View {
        if let error = device.torchError { Text(error).font(.body) }
        if let error = device.radioError {
            VStack(alignment: .leading, spacing: 3) {
                Text(error)
                Button("Open 2GB website") { openWebsite("https://www.2gb.com/listen-live/") }.frame(minHeight: 48)
            }
        }
    }

    private func activate(_ tile: LayoutTile) {
        if let id = tile.contactID {
            callPerson(id, fallback: people.first { $0.id == id }?.name ?? "this button")
            return
        }
        switch tile.action {
        case "help": sheet = .emergency
        case "contacts": sheet = .contacts
        case "phone": sheet = .keypad
        case "messages": openMessages()
        case "google": openWebsite("https://www.google.com.au/")
        case "chat": device.stopRadio(); chat()
        case "torch": device.torchError = nil; device.toggleTorch()
        case "radio":
            if device.radio != .stopped { device.stopRadio() }
            else if let radioURL { device.playRadio(radioURL) }
            else { openWebsite("https://www.2gb.com/listen-live/") }
        default: break
        }
    }

    private func callPerson(_ id: String, fallback: String) {
        guard let p = people.first(where: { $0.id == id }) else {
            notice = HomeNotice("Choose a contact", "Open Phone setup, then Design the home screen to assign a contact to this button.")
            return
        }
        guard let number = PhoneNumber.normalized(p.number) else {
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

    private func openMessages() {
        guard let url = URL(string: "sms:") else { return }
        device.stopRadio()
        openURL(url) { opened in
            guard !opened else { return }
            if MFMessageComposeViewController.canSendText() {
                notice = HomeNotice("Messages did not open", "Write a new text here, or go back. To read replies, open Messages from the iPhone Home Screen.",
                                    action: .default(Text("Write a new text")) { sheet = .newText })
            } else {
                notice = HomeNotice("Messages did not open", "Open Messages from the iPhone Home Screen. In Assistive Access, ask your helper to add Messages if it is missing.")
            }
        }
    }

}

private enum PhonePanel: String, Identifiable {
    case emergency, contacts, keypad, newText
    var id: Self { self }
}

private struct HomeNotice: Identifiable {
    let id = UUID()
    let title: String
    let message: String
    let action: Alert.Button?

    init(_ title: String, _ message: String, action: Alert.Button? = nil) {
        self.title = title; self.message = message; self.action = action
    }
    var alert: Alert {
        if let action {
            return Alert(title: Text(title), message: Text(message), primaryButton: action, secondaryButton: .cancel(Text("Back")))
        }
        return Alert(title: Text(title), message: Text(message), dismissButton: .default(Text("OK")))
    }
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
                    case .newText: EmptyView() // HomeView presents the system composer directly.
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
