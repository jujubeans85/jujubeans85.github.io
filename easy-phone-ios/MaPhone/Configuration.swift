import Contacts
import ContactsUI
import SwiftUI
import UniformTypeIdentifiers

struct PhoneBackup: Codable {
    var version = 1
    var people: [PhonePerson]
    var layout: PhoneLayout? = nil
    var defaultLayoutRevision: Int? = nil

    static let slots = [("slot1", "Contact 1"), ("slot2", "Contact 2"),
                        ("slot3", "Contact 3"), ("primary", "My person")]
    static var packagedProfile: PhoneBackup? {
        guard let url = Bundle.main.url(forResource: "Family", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(PhoneBackup.self, from: data)
    }
    static var emptyPeople: [PhonePerson] {
        slots.map { PhonePerson(id: $0.0, name: $0.1, number: "", notify: false) }
    }

    static func external(_ people: [PhonePerson], layout: PhoneLayout) -> PhoneBackup {
        PhoneBackup(version: 2, people: people, layout: layout, defaultLayoutRevision: 2)
    }
    func validatedLayout() throws -> PhoneLayout? {
        if version == 1 { return nil }
        guard version == 2, let layout else { throw SetupError.invalid }
        return try layout.validated()
    }

    static func contactNumber(_ value: String) -> String? {
        guard let number = PhoneNumber.normalized(value),
              !["000", "112", "106", "911", "999"].contains(number.replacingOccurrences(of: "+", with: "")) else { return nil }
        return number
    }

    func validatedPeople() throws -> [PhonePerson] {
        guard (1...2).contains(version), (4...15).contains(people.count) else { throw SetupError.invalid }
        var ids = Set<String>()
        var cleaned: [PhonePerson] = []
        for item in people {
            var person = item
            person.name = item.name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard PhoneLayout.validIdentifier(person.id), ids.insert(person.id).inserted,
                  !person.name.isEmpty, person.name.count <= 60 else { throw SetupError.invalid }
            let raw = item.number.trimmingCharacters(in: .whitespacesAndNewlines)
            if raw.isEmpty {
                person.number = ""
                person.notify = false
            } else {
                guard let number = Self.contactNumber(raw) else { throw SetupError.invalid }
                person.number = number
            }
            cleaned.append(person)
        }
        guard Self.slots.allSatisfy({ ids.contains($0.0) }) else { throw SetupError.invalid }
        return Self.slots.compactMap { slot in cleaned.first { $0.id == slot.0 } }
            + cleaned.filter { p in !Self.slots.contains(where: { $0.0 == p.id }) }
    }
}

private enum SetupError: LocalizedError {
    case invalid
    var errorDescription: String? { "Choose a phone backup with four home contacts and up to 15 people in total. Check the names and phone numbers." }
}

@MainActor
final class PhoneConfiguration: ObservableObject {
    @Published private(set) var people: [PhonePerson]
    @Published private(set) var layout = PhoneLayout.standard
    private static let key = "ma.phone.profile.v2"
    private static let previousKey = "ma.phone.contacts.v1"

    init() {
        people = PhoneBackup.emptyPeople
        layout.title = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "My phone"
        let defaults = UserDefaults.standard
        let stored = [Self.key, Self.previousKey].compactMap { key -> PhoneBackup? in
            guard let data = defaults.data(forKey: key) else { return nil }
            return try? JSONDecoder().decode(PhoneBackup.self, from: data)
        }
        let candidates = stored + [PhoneBackup.packagedProfile].compactMap({ $0 })
        for (index, backup) in candidates.enumerated() {
            guard let saved = try? backup.validatedPeople() else { continue }
            do {
                let savedLayout = try backup.validatedLayout()
                people = saved
                if let savedLayout {
                    let needsUpgrade = index < stored.count && (backup.defaultLayoutRevision ?? 1) < 2
                    let upgraded = needsUpgrade ? savedLayout.addingMessagesToOriginalHome(appTitle: layout.title) : savedLayout
                    layout = upgraded
                    if upgraded != savedLayout { try store(.external(saved, layout: upgraded)) }
                }
                break
            } catch { continue }
        }
    }

    func replace(_ newPeople: [PhonePerson]) throws {
        try store(PhoneBackup.external(newPeople, layout: layout))
    }
    func setLayout(_ newLayout: PhoneLayout) throws {
        try store(PhoneBackup.external(people, layout: newLayout))
    }
    func store(_ backup: PhoneBackup) throws {
        let cleanPeople = try backup.validatedPeople()
        let cleanLayout = try backup.validatedLayout() ?? layout
        let data = try JSONEncoder().encode(PhoneBackup.external(cleanPeople, layout: cleanLayout))
        UserDefaults.standard.set(data, forKey: Self.key)
        people = cleanPeople
        layout = cleanLayout
    }
}

struct ContactFile: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var data: Data
    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents, data.count <= 96_000 else { throw SetupError.invalid }
        self.data = data
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

// The system picker gives this app just the selected phone number.
private struct SingleNumberPicker: UIViewControllerRepresentable {
    let choose: (String, String) -> Void
    let cancel: () -> Void
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIViewController(context: Context) -> CNContactPickerViewController {
        let picker = CNContactPickerViewController()
        picker.delegate = context.coordinator
        picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
        picker.predicateForEnablingContact = NSPredicate(format: "phoneNumbers.@count > 0")
        picker.predicateForSelectionOfContact = NSPredicate(value: false)
        picker.predicateForSelectionOfProperty = NSPredicate(format: "key == %@", CNContactPhoneNumbersKey)
        return picker
    }
    func updateUIViewController(_ uiViewController: CNContactPickerViewController, context: Context) {}
    final class Coordinator: NSObject, CNContactPickerDelegate {
        let parent: SingleNumberPicker
        init(_ parent: SingleNumberPicker) { self.parent = parent }
        func contactPickerDidCancel(_ picker: CNContactPickerViewController) { parent.cancel() }
        func contactPicker(_ picker: CNContactPickerViewController, didSelect contactProperty: CNContactProperty) {
            guard let number = contactProperty.value as? CNPhoneNumber else { parent.cancel(); return }
            let name = CNContactFormatter.string(from: contactProperty.contact, style: .fullName) ?? ""
            parent.choose(name, number.stringValue)
        }
    }
}

struct PhoneSetupView: View {
    @ObservedObject var configuration: PhoneConfiguration
    @Environment(\.dismiss) private var dismiss
    @State private var editing: PhonePerson?
    @State private var note = ""
    @State private var exportDoc: ContactFile?
    @State private var exporting = false
    @State private var importing = false
    @State private var pendingImport: PhoneBackup?
    @State private var confirmImport = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        LayoutEditor(configuration: configuration)
                    } label: {
                        Label("Design the home screen", systemImage: "rectangle.grid.2x2")
                            .frame(minHeight: 48)
                    }
                }
                Section("People on the phone") {
                    ForEach(configuration.people) { person in
                        Button { editing = person } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(person.name).foregroundStyle(.primary)
                                    Text(person.number.isEmpty ? "Add a number" : person.number).font(.subheadline)
                                }
                                Spacer()
                                if person.notify { Image(systemName: "bell.fill").accessibilityLabel("Help message enabled") }
                                Image(systemName: "chevron.right").accessibilityHidden(true)
                            }.frame(minHeight: 48)
                        }
                    }
                    if configuration.people.count < 15 {
                        Button("Add another person") {
                            editing = PhonePerson(id: UUID().uuidString, name: "", number: "", notify: false)
                        }
                    }
                }
                Section {
                    Button("Save private phone backup to Files") {
                        do {
                            let encoder = JSONEncoder()
                            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
                            exportDoc = try ContactFile(data: encoder.encode(PhoneBackup.external(configuration.people, layout: configuration.layout)))
                            exporting = true
                        } catch { note = error.localizedDescription }
                    }
                    Button("Restore phone or contact backup") { importing = true }
                } header: { Text("Next phone") } footer: {
                    Text("The private backup contains the layout, names, numbers and chosen help contacts. Keep it somewhere private outside this phone. Chats are never included.")
                }
                if !note.isEmpty { Text(note).accessibilityLabel(note) }
            }
            .navigationTitle("Phone setup")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .sheet(item: $editing) { person in
                PersonEditor(original: person, canDelete: configuration.people.contains { $0.id == person.id } && !PhoneBackup.slots.contains { $0.0 == person.id },
                             save: { changed in
                    var all = configuration.people
                    if let i = all.firstIndex(where: { $0.id == changed.id }) { all[i] = changed } else { all.append(changed) }
                    try configuration.replace(all)
                }, remove: { try configuration.replace(configuration.people.filter { $0.id != person.id }) })
            }
            .fileExporter(isPresented: $exporting, document: exportDoc, contentType: .json, defaultFilename: "My-phone-backup") { result in
                switch result { case .success: note = "Phone backup saved."; case .failure(let error): note = error.localizedDescription }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
                do {
                    let url = try result.get()
                    let access = url.startAccessingSecurityScopedResource()
                    defer { if access { url.stopAccessingSecurityScopedResource() } }
                    let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize
                    guard let size, size <= 96_000 else { throw SetupError.invalid }
                    let incoming = try JSONDecoder().decode(PhoneBackup.self, from: Data(contentsOf: url))
                    _ = try incoming.validatedPeople()
                    _ = try incoming.validatedLayout()
                    pendingImport = incoming
                    confirmImport = true
                } catch { note = error.localizedDescription }
            }
            .alert(pendingImport?.version == 2 ? "Replace contacts and layout?" : "Replace current contacts?", isPresented: $confirmImport) {
                Button("Cancel", role: .cancel) { pendingImport = nil }
                Button("Restore") {
                    guard let replacement = pendingImport else { return }
                    do { try configuration.store(replacement); note = replacement.version == 2 ? "Contacts and layout restored." : "Contacts restored." }
                    catch { note = error.localizedDescription }
                    pendingImport = nil
                }
            } message: { Text("Restore \(pendingImport?.people.count ?? 0) people from this backup, including the selected help contacts. \(pendingImport?.version == 2 ? "The saved home screen will also be restored." : "Your current home screen layout will be kept.")") }
        }
    }
}

private struct PersonEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State private var person: PhonePerson
    let canDelete: Bool
    let save: (PhonePerson) throws -> Void
    let remove: () throws -> Void
    @State private var showPicker = false
    @State private var confirmDelete = false
    @State private var error = ""
    init(original: PhonePerson, canDelete: Bool, save: @escaping (PhonePerson) throws -> Void,
         remove: @escaping () throws -> Void) {
        _person = State(initialValue: original)
        self.canDelete = canDelete; self.save = save; self.remove = remove
    }
    var body: some View {
        NavigationStack {
            Form {
                Section("Contact") {
                    TextField("Name on the button", text: $person.name)
                    TextField("Phone number", text: $person.number).keyboardType(.phonePad)
                    Button("Choose a number from Contacts") { showPicker = true }
                }
                Section {
                    Toggle("Offer a help message to this person", isOn: $person.notify)
                        .disabled(PhoneBackup.contactNumber(person.number) == nil)
                } footer: { Text("Choose people who’ve agreed to receive a text. Ma sees each message and taps Send. Calling 000 is a separate action.") }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
                if canDelete { Button("Remove this person", role: .destructive) { confirmDelete = true } }
            }
            .navigationTitle("Contact details")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save") {
                    if !person.number.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && PhoneBackup.contactNumber(person.number) == nil {
                        error = "Enter a personal or service contact number. Emergency numbers have their own button."
                        return
                    }
                    do { try save(person); dismiss() } catch { self.error = error.localizedDescription }
                } }
            }
            .sheet(isPresented: $showPicker) {
                SingleNumberPicker(choose: { name, number in
                    if person.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { person.name = name }
                    person.number = number
                    showPicker = false
                }, cancel: { showPicker = false })
            }
            .alert("Remove this person?", isPresented: $confirmDelete) {
                Button("Cancel", role: .cancel) {}
                Button("Remove", role: .destructive) {
                    do { try remove(); dismiss() } catch { self.error = error.localizedDescription }
                }
            }
        }
    }
}
