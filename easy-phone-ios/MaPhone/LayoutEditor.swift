import SwiftUI
import UniformTypeIdentifiers

private struct LayoutChoice: Identifiable {
    let id: String
    let name: String
    init(_ id: String, _ name: String) { self.id = id; self.name = name }
}

private struct ChoiceMenu: View {
    let title: String
    @Binding var value: String
    let choices: [LayoutChoice]

    var body: some View {
        Picker(title, selection: $value) {
            ForEach(choices) { choice in Text(choice.name).tag(choice.id) }
        }
        .pickerStyle(.menu)
        .frame(minHeight: 44)
    }
}

private enum DesignSheet: Identifiable {
    case tile(LayoutTile), preview
    var id: String {
        switch self {
        case .tile(let tile): return "edit-" + tile.id
        case .preview: return "preview"
        }
    }
}

private struct LayoutNotice: Identifiable {
    let id = UUID()
    let message: String
}

struct LayoutEditor: View {
    @ObservedObject var configuration: PhoneConfiguration
    @Environment(\.dismiss) private var dismiss
    @State private var draft: PhoneLayout
    @State private var mode: EditMode = .inactive
    @State private var sheet: DesignSheet?
    @State private var pendingPreset: String?
    @State private var reverting = false
    @State private var notice: LayoutNotice?
    @State private var file: ContactFile?
    @State private var exporting = false
    @State private var importing = false
    @State private var importCandidate: PhoneLayout?
    @State private var confirmImport = false

    init(configuration: PhoneConfiguration) {
        self.configuration = configuration
        _draft = State(initialValue: configuration.layout)
    }

    var body: some View {
        List {
            appearance
            arrangement
            sharing
            Section {
                Link("Design guidance for families", destination: URL(string: "https://jujubeans85.github.io/easy-phone/design-guide.html")!)
                    .frame(minHeight: 44)
            }
        }
        .environment(\.editMode, $mode)
        .navigationTitle("Layout studio")
        .navigationBarBackButtonHidden(true)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button("Save") {
                    do {
                        try configuration.setLayout(draft)
                        dismiss()
                    } catch { show(error.localizedDescription) }
                }
            }
        }
        .sheet(item: $sheet) { destination in
            switch destination {
            case .preview:
                NavigationStack {
                    HomeBoard(layout: draft, people: configuration.people, preview: true,
                              onSettings: {}, onTile: { _ in }, torchOn: false, radioStatus: .stopped)
                        .navigationTitle("Preview")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) { Button("Done") { sheet = nil } }
                        }
                }
            case .tile(let tile):
                TileOptions(tile: tile, people: configuration.people,
                            canRemove: draft.tiles.count > 1 && draft.tiles.contains { $0.id == tile.id },
                            accept: { changed in
                    if let index = draft.tiles.firstIndex(where: { $0.id == changed.id }) {
                        draft.tiles[index] = changed
                    } else if draft.tiles.count < 20 {
                        draft.tiles.append(changed)
                    }
                    sheet = nil
                }, remove: {
                    draft.tiles.removeAll { $0.id == tile.id }
                    sheet = nil
                })
            }
        }
        .fileExporter(isPresented: $exporting, document: file, contentType: .json,
                      defaultFilename: "My-phone-layout") { result in
            switch result {
            case .success: show("Layout template saved.")
            case .failure(let error): report(error)
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json], onCompletion: importFile)
        .alert(item: $notice) { item in Alert(title: Text("Layout studio"), message: Text(item.message), dismissButton: .default(Text("OK"))) }
        .confirmationDialog("Use this starting layout?", isPresented: Binding(
            get: { pendingPreset != nil }, set: { if !$0 { pendingPreset = nil } }
        ), titleVisibility: .visible, presenting: pendingPreset) { preset in
            Button("Use " + preset) {
                draft = PhoneLayout.preset(preset)
                pendingPreset = nil
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("This replaces the buttons and appearance in your draft. Tap Save to use the result on the phone.") }
        .confirmationDialog("Return to the saved layout?", isPresented: $reverting, titleVisibility: .visible) {
            Button("Discard draft changes", role: .destructive) { draft = configuration.layout }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Use the imported layout?", isPresented: $confirmImport, titleVisibility: .visible) {
            Button("Use as draft") { if let candidate = importCandidate { draft = candidate }; importCandidate = nil }
            Button("Cancel", role: .cancel) { importCandidate = nil }
        } message: { Text("Review the buttons and reassign any missing contacts before saving.") }
    }

    @ViewBuilder private var appearance: some View {
        Section {
            Menu("Start from a preset") {
                ForEach(PhoneLayout.presetNames, id: \.self) { name in
                    Button(name) { pendingPreset = name }
                }
            }
            .frame(minHeight: 44)
            TextField("Home screen title", text: $draft.title)
                .accessibilityLabel("Home screen title")
                .onChange(of: draft.title) { _, new in if new.unicodeScalars.count > 40 { draft.title = String(new.unicodeScalars.prefix(40)) } }
                .textInputAutocapitalization(.words)
            ChoiceMenu(title: "Colours", value: $draft.theme,
                       choices: [LayoutChoice("familiar", "Familiar colours"), LayoutChoice("contrast", "High contrast"),
                                 LayoutChoice("calm", "Calm blue")])
            ChoiceMenu(title: "Text size", value: $draft.textSize, choices: Self.sizeChoices)
            ChoiceMenu(title: "Button size", value: $draft.targetSize, choices: Self.sizeChoices)
            Button { sheet = .preview } label: { Label("Preview home screen", systemImage: "eye") }
                .frame(minHeight: 44)
        } header: { Text("Appearance") } footer: {
            Text("Try the preview together. Save when the words, colours and buttons feel comfortable.")
        }
    }

    private static let sizeChoices = [LayoutChoice("standard", "Standard"),
                                      LayoutChoice("large", "Large"), LayoutChoice("largest", "Largest")]

    @ViewBuilder private var arrangement: some View {
        Section {
            Button(mode == .active ? "Finish dragging" : "Drag to reorder") {
                mode = mode == .active ? .inactive : .active
            }
            .frame(minHeight: 44)
            ForEach(draft.tiles) { tile in tileRow(tile) }
                .onMove { source, destination in draft.tiles.move(fromOffsets: source, toOffset: destination) }
            if draft.tiles.count < 20 {
                Button {
                    sheet = .tile(LayoutTile(id: UUID().uuidString, action: "contacts", label: "", icon: "auto", size: "regular"))
                } label: { Label("Add a button", systemImage: "plus") }
                .frame(minHeight: 44)
            }
        } header: { Text("Home buttons") } footer: {
            Text("Tap a button to change its action, name, icon or width. Use the arrows to move it one place.")
        }
    }

    private func tileRow(_ tile: LayoutTile) -> some View {
        let title = tile.title(in: configuration.people)
        let index = draft.tiles.firstIndex(where: { $0.id == tile.id }) ?? 0
        return HStack(spacing: 3) {
            Button { sheet = .tile(tile) } label: {
                HStack(spacing: 10) {
                    Image(systemName: tile.symbol).frame(width: 23).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.headline).fixedSize(horizontal: false, vertical: true)
                        Text(tile.size.capitalized).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 1)
                }
                .frame(minHeight: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("Edit " + title)
            .accessibilityValue("Position \(index + 1) of \(draft.tiles.count)")
            .accessibilityAction(named: Text("Move earlier")) { move(tile.id, by: -1) }
            .accessibilityAction(named: Text("Move later")) { move(tile.id, by: 1) }
            moveButton(tile.id, name: title, earlier: true, index: index)
            moveButton(tile.id, name: title, earlier: false, index: index)
        }
    }

    private func moveButton(_ id: String, name: String, earlier: Bool, index: Int) -> some View {
        Button { move(id, by: earlier ? -1 : 1) } label: {
            Image(systemName: earlier ? "arrow.up" : "arrow.down").frame(width: 44, height: 44)
        }
        .buttonStyle(.borderless)
        .disabled(earlier ? index == 0 : index == draft.tiles.count - 1)
        .accessibilityLabel("Move \(name) \(earlier ? "earlier" : "later")")
    }

    private func move(_ id: String, by offset: Int) {
        guard let index = draft.tiles.firstIndex(where: { $0.id == id }),
              draft.tiles.indices.contains(index + offset) else { return }
        draft.tiles.swapAt(index, index + offset)
    }

    @ViewBuilder private var sharing: some View {
        Section {
            if let template = try? LayoutTemplate.forSharing(draft) {
                if let url = template.webDraftURL {
                    ShareLink(item: url) {
                        Label("Share a preview link", systemImage: "square.and.arrow.up")
                            .frame(minHeight: 44)
                    }
                    .accessibilityHint("Opens the iPhone share sheet. The recipient can preview and save a copy of this design.")
                } else {
                    Text("This design is too long for a message link. Export the layout template to share it as a file.")
                }
            }
            Button("Export layout template") {
                do {
                    let template = try LayoutTemplate.forSharing(draft)
                    let encoder = JSONEncoder()
                    encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
                    file = try ContactFile(data: encoder.encode(template))
                    exporting = true
                } catch { show(error.localizedDescription) }
            }
            Button("Import layout template") { importing = true }
            Button("Return to saved layout") { reverting = true }
        } header: { Text("Reuse this design") } footer: {
            Text("The link opens a draft in the browser. The recipient taps Save to use it. Your titles and labels are included. The contact list, numbers from contacts and chats stay on this phone.")
        }
    }

    private func importFile(_ result: Result<URL, Error>) {
        do {
            let url = try result.get()
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            let data = try handle.read(upToCount: 96_001) ?? Data()
            guard data.count <= 96_000 else { show("This file is too large for a layout template."); return }
            let template = try JSONDecoder().decode(LayoutTemplate.self, from: data)
            guard template.format == "easy-phone-layout" else { show("Choose an exported phone layout template."); return }
            importCandidate = try LayoutTemplate.forSharing(template.layout).layout
            confirmImport = true
        } catch { report(error) }
    }

    private func report(_ error: Error) {
        let e = error as NSError
        if e.domain == NSCocoaErrorDomain && e.code == NSUserCancelledError { return }
        show(error.localizedDescription)
    }

    private func show(_ message: String) { notice = LayoutNotice(message: message) }
}

private struct TileOptions: View {
    @Environment(\.dismiss) private var dismiss
    @State private var tile: LayoutTile
    let people: [PhonePerson]
    let canRemove: Bool
    let accept: (LayoutTile) -> Void
    let remove: () -> Void
    @State private var confirmRemoval = false

    init(tile: LayoutTile, people: [PhonePerson], canRemove: Bool,
         accept: @escaping (LayoutTile) -> Void, remove: @escaping () -> Void) {
        _tile = State(initialValue: tile)
        self.people = people; self.canRemove = canRemove
        self.accept = accept; self.remove = remove
    }
    private var actions: [LayoutChoice] {
        let callOptions = people.map { LayoutChoice("call/" + $0.id, "Call " + $0.name) }
        let builtins = [
            LayoutChoice("help", "Emergency options"), LayoutChoice("contacts", "Contacts"),
            LayoutChoice("torch", "Torch"), LayoutChoice("radio", "2GB radio"), LayoutChoice("chat", "Chat"),
            LayoutChoice("messages", "Text messages"),
            LayoutChoice("phone", "Phone keypad"), LayoutChoice("google", "Google"),
            LayoutChoice("hidden", "Hide this button")
        ]
        let all = callOptions + builtins
        if !all.contains(where: { $0.id == tile.action }) {
            return [LayoutChoice(tile.action, "Choose a contact again")] + all
        }
        return all
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("What happens when tapped") {
                    ChoiceMenu(title: "Action", value: $tile.action, choices: actions)
                }
                Section {
                    TextField("Automatic label", text: $tile.label)
                        .accessibilityLabel("Custom button label")
                        .onChange(of: tile.label) { _, new in if new.unicodeScalars.count > 40 { tile.label = String(new.unicodeScalars.prefix(40)) } }
                    ChoiceMenu(title: "Icon", value: $tile.icon, choices: [
                        LayoutChoice("auto", "Automatic"), LayoutChoice("phone", "Telephone"),
                        LayoutChoice("people", "People"), LayoutChoice("help", "Medical cross"),
                        LayoutChoice("light", "Torch"), LayoutChoice("radio", "Radio"),
                        LayoutChoice("chat", "Speech bubbles"), LayoutChoice("google", "Magnifier"),
                        LayoutChoice("message", "Message bubble"),
                        LayoutChoice("home", "House"), LayoutChoice("heart", "Heart"), LayoutChoice("star", "Star")
                    ])
                    ChoiceMenu(title: "Width", value: $tile.size, choices: [
                        LayoutChoice("compact", "Compact"), LayoutChoice("regular", "Regular"), LayoutChoice("wide", "Full width")
                    ])
                } header: { Text("On the home screen") } footer: {
                    Text("Leave the label empty to use the action or contact name.")
                }
                if canRemove {
                    Section {
                        Button("Remove this button", role: .destructive) { confirmRemoval = true }
                    }
                }
            }
            .navigationTitle("Button options")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Done") { accept(tile) } }
            }
            .confirmationDialog("Remove this button from the draft?", isPresented: $confirmRemoval, titleVisibility: .visible) {
                Button("Remove button", role: .destructive, action: remove)
                Button("Cancel", role: .cancel) {}
            }
        }
    }
}
