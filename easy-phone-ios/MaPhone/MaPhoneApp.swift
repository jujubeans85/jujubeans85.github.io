import MessageUI
import SwiftUI

@main
struct MaPhoneApp: App {
    @StateObject private var configuration = PhoneConfiguration()
    var body: some Scene {
        WindowGroup { MainPhoneView(configuration: configuration) }
    }
}

private enum MainSheet: Int, Identifiable {
    case setup, chat
    var id: Int { rawValue }
}

private struct MainPhoneView: View {
    @ObservedObject var configuration: PhoneConfiguration
    @State private var presented: MainSheet?
    @State private var openHelpAfterChat = false
    private let stream = URL(string: "https://playerservices.streamtheworld.com/api/livestream-redirect/2GB.mp3")

    var body: some View {
        HomeView(people: configuration.people, layout: configuration.layout, radioURL: stream,
                 chat: { presented = .chat }, settings: { presented = .setup })
        .sheet(item: $presented, onDismiss: {
            if openHelpAfterChat {
                openHelpAfterChat = false
                NotificationCenter.default.post(name: .showPhoneHelp, object: nil)
            }
        }) { selected in
            switch selected {
            case .setup: PhoneSetupView(configuration: configuration)
            case .chat:
                FamilyChat(people: configuration.people) {
                    openHelpAfterChat = true
                    presented = nil
                }
                .dynamicTypeSize(configuration.layout.minimumTypeSize...)
                .preferredColorScheme(configuration.layout.colourScheme)
            }
        }
    }
}

private struct FamilyChat: View {
    let people: [PhonePerson]
    let openHelp: () -> Void
    @State private var draft: MessageDraft?
    @State private var alert = false
    @State private var detail = ""

    private var primary: PhonePerson? { people.first { $0.id == "primary" } }
    var body: some View {
        ChatView(contactName: primary?.name ?? "your person",
                 familyNames: Array(people.prefix(4).map(\.name)),
                 onHelp: openHelp, onShareWithPerson: { text in
            guard let primary, let number = PhoneBackup.contactNumber(primary.number) else {
                show("Add a number in Phone setup first. Your note is still here.")
                return
            }
            guard MFMessageComposeViewController.canSendText() else {
                show("Messages is unavailable on this phone. Your note is still here.")
                return
            }
            draft = MessageDraft(recipients: [number], body: text)
        })
        .sheet(item: $draft) { outgoing in
            MessageEditor(draft: outgoing) { result in
                draft = nil
                if result == .failed { show("Messages could not send the note. Try it again or call.") }
            }
        }
        .alert("Your note", isPresented: $alert) { Button("OK") {} } message: { Text(detail) }
    }
    private func show(_ message: String) { detail = message; alert = true }
}
