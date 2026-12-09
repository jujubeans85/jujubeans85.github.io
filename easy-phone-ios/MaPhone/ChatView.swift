import SwiftUI
import UIKit

struct ChatView: View {
    let onHelp: () -> Void
    let onShareWithPerson: (String) -> Void
    let personName: String
    @StateObject private var chat: Companion
    @Environment(\.dismiss) private var dismiss
    @AppStorage("ma.chat.readReplies") private var readAloud = false
    @AppStorage("ma.chat.familySuggestions") private var suggestions = true
    @AppStorage("ma.chat.onDeviceModel") private var useAppleModel = true
    @State private var input = ""
    @FocusState private var typing: Bool

    init(contactName: String = "Family", familyNames: [String] = [],
         onHelp: @escaping () -> Void, onShareWithPerson: @escaping (String) -> Void) {
        self.personName = contactName
        self.onHelp = onHelp
        self.onShareWithPerson = onShareWithPerson
        _chat = StateObject(wrappedValue: Companion(personName: contactName, familyNames: familyNames))
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button {
                    if chat.noteForReview != nil { chat.noteForReview = nil } else { dismiss() }
                } label: {
                    Label("Back", systemImage: "chevron.left")
                }
                .frame(minHeight: 48)
                Spacer()
                Button("Help", action: onHelp).frame(minWidth: 52, minHeight: 48)
                Menu {
                    Toggle("Read replies aloud", isOn: $readAloud)
                    Toggle("Suggest notes for \(personName)", isOn: $suggestions)
                    if Companion.modelAvailable {
                        Toggle("Use Apple’s on-device chat", isOn: $useAppleModel)
                    }
                    Button("Write a note for \(personName)") { typing = false; chat.noteForReview = "" }
                } label: { Image(systemName: "ellipsis.circle").frame(width: 48, height: 48) }
                .accessibilityLabel("Chat options")
            }
            .padding(.horizontal, 16)
            Divider()
            ScrollViewReader { reader in
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if chat.noteForReview != nil {
                            draftEditor
                        } else {
                            conversation
                        }
                    }
                    .frame(maxWidth: 620, alignment: .leading)
                    .frame(maxWidth: .infinity)
                    .padding(18)
                    .id("top")
                }
                .onChange(of: chat.lines.last?.id) { _, _ in
                    reader.scrollTo("top", anchor: .top)
                    if UIAccessibility.isVoiceOverRunning && !readAloud,
                       let line = chat.lines.last, !line.fromMa {
                        UIAccessibility.post(notification: .announcement, argument: line.text)
                    }
                }
                .onChange(of: chat.noteForReview != nil) { _, _ in reader.scrollTo("top", anchor: .top) }
            }
        }
        .background(Color(uiColor: .systemBackground))
        .onDisappear { chat.cancelPending() }
        .onChange(of: readAloud) { _, enabled in if !enabled { chat.stopSpeech() } }
    }

    @ViewBuilder private var conversation: some View {
        Text("A little chat").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
        if chat.lines.count == 1 {
            Text("Your phone’s chat companion. Type or use the microphone on your keyboard.")
                .foregroundStyle(.secondary)
        }
        if let line = chat.lines.last(where: { $0.fromMa }) {
            Text("You: \(line.text)").font(.body).textSelection(.enabled)
        }
        if chat.thinking {
            HStack { ProgressView(); Text("Thinking…") }
            Button("Use a quick reply") { chat.useQuickReply() }.frame(minHeight: 48)
        } else if let line = chat.lines.last(where: { !$0.fromMa }) {
            Text(line.text)
                .font(.title3.weight(.medium)).lineSpacing(3).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
                .background(Color.purple.opacity(0.11), in: RoundedRectangle(cornerRadius: 18))
            Button {
                chat.speak(line.text)
            } label: { Label("Read that aloud", systemImage: "speaker.wave.2.fill") }
            .frame(minHeight: 48)
        }
        if chat.needsHelp {
            Button { chat.stopSpeech(); onHelp() } label: {
                Label("Open Help", systemImage: "phone.fill").frame(maxWidth: .infinity, minHeight: 48)
            }.buttonStyle(.borderedProminent)
        }
        ForEach(chat.options, id: \.self) { option in
            Button { send(option) } label: {
                Text(option).multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }.buttonStyle(.bordered)
        }
        TextField("Your reply", text: $input, axis: .vertical)
            .lineLimit(1...4).textFieldStyle(.roundedBorder).font(.title3)
            .focused($typing).accessibilityLabel("Type your reply")
            .onChange(of: input) { _, changed in if changed.count > 700 { input = String(changed.prefix(700)) } }
        Button {
            send(input)
        } label: {
            Label("Send reply", systemImage: "arrow.up.circle.fill").frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent).disabled(input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        if chat.lines.count > 2 {
            DisclosureGroup("Earlier messages") {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(chat.lines.dropLast(2))) { line in
                        Text("\(line.fromMa ? "You" : "Companion"): \(line.text)").textSelection(.enabled)
                    }
                }.padding(.vertical, 8)
            }.padding(.vertical, 8)
        }
    }

    @ViewBuilder private var draftEditor: some View {
        Text("Note for \(personName)").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
        Text("These are your words. Edit them here. You’ll choose Send in Messages.")
        TextEditor(text: Binding(get: { chat.noteForReview ?? "" }, set: { chat.noteForReview = String($0.prefix(700)) }))
            .font(.title3).frame(minHeight: 130).padding(8)
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(.secondary))
            .accessibilityLabel("Your note").focused($typing)
        Button {
            guard let text = chat.noteForReview?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return }
            typing = false
            onShareWithPerson(text)
        } label: {
            Label("Review in Messages", systemImage: "message.fill").frame(maxWidth: .infinity, minHeight: 48)
        }
        .buttonStyle(.borderedProminent)
        .disabled((chat.noteForReview ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        Button("Back to chat") { chat.noteForReview = nil }.frame(minHeight: 48)
    }

    private func send(_ value: String) {
        typing = false
        input = ""
        chat.send(value, suggestions: suggestions, readAloud: readAloud, useAppleModel: useAppleModel)
    }
}
