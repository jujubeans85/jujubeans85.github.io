import Contacts
import ContactsUI
import SwiftUI
import UniformTypeIdentifiers

struct PhoneBackup: Codable {
    var version = 1
    var people: [PhonePerson]

    static let slots = [("slot1", "Contact 1"), ("slot2", "Contact 2"),
                        ("slot3", "Contact 3"), ("primary", "My person")]
    static var defaults: [PhonePerson] {
        if let url = Bundle.main.url(forResource: "Family", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let file = try? JSONDecoder().decode(PhoneBackup.self, from: data),
           let preset = try? file.validatedPeople() { return preset }
        return slots.map { PhonePerson(id: $0.0, name: $0.1, number: "", notify: false) }
    }

    static func external(_ people: [PhonePerson]) -> PhoneBackup { PhoneBackup(people: people) }

    static func contactNumber(_ value: String) -> String? {
        guard let number = PhoneNumber.normalized(value),
              !["000", "112", "106", "911", "999"].contains(number.replacingOccurrences(of: "+", with: "")) else { return nil }
        return number
    }

    func validatedPeople() throws -> [PhonePerson] {
        guard version == 1, (4...15).contains(people.count) else { throw SetupError.invalid }
        var ids = Set<String>()
        var cleaned: [PhonePerson] = []
        for item in people {
            var person = item
            person.name = item.name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !person.id.isEmpty, person.id.count <= 80, ids.insert(person.id).inserted,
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
    var errorDescription: String? { "Choose a version 1 phone backup with four home contacts and up to 15 people in total. Check the names and phone numbers." }
}

@MainActor
final class PhoneConfiguration: ObservableObject {
    @Published private(set) var people: [PhonePerson]
    private static let key = "ma.phone.contacts.v1"

    init() {
        people = PhoneBackup.defaults
        if let data = UserDefaults.standard.data(forKey: Self.key),
           let backup = try? JSONDecoder().decode(PhoneBackup.self, from: data),
           let saved = try? backup.validatedPeople() { people = saved }
    }
    func replace(_ newPeople: [PhonePerson]) throws {
        let clean = try PhoneBackup(people: newPeople).validatedPeople()
        let data = try JSONEncoder().encode(PhoneBackup.external(clean))
        UserDefaults.standard.set(data, forKey: Self.key)
        people = clean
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
    @State private var pendingImport: [PhonePerson]?
    @State private var confirmImport = false

    var body: some View {
        NavigationStack {
            List {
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
                    Button("Save contact backup to Files") {
                        do {
                            let encoder = JSONEncoder()
                            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
                            exportDoc = try ContactFile(data: encoder.encode(PhoneBackup.external(configuration.people)))
                            exporting = true
                        } catch { note = error.localizedDescription }
                    }
                    Button("Restore contact backup") { importing = true }
                } header: { Text("Next phone") } footer: {
                    Text("The backup contains names, numbers and chosen help contacts. Keep it somewhere private outside this phone. Chats are never included.")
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
            .fileExporter(isPresented: $exporting, document: exportDoc, contentType: .json, defaultFilename: "My-phone-contacts") { result in
                switch result { case .success: note = "Contact backup saved."; case .failure(let error): note = error.localizedDescription }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
                do {
                    let url = try result.get()
                    let access = url.startAccessingSecurityScopedResource()
                    defer { if access { url.stopAccessingSecurityScopedResource() } }
                    let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize
                    guard let size, size <= 96_000 else { throw SetupError.invalid }
                    pendingImport = try JSONDecoder().decode(PhoneBackup.self, from: Data(contentsOf: url)).validatedPeople()
                    confirmImport = true
                } catch { note = error.localizedDescription }
            }
            .alert("Replace current contacts?", isPresented: $confirmImport) {
                Button("Cancel", role: .cancel) { pendingImport = nil }
                Button("Restore") {
                    guard let replacement = pendingImport else { return }
                    do { try configuration.replace(replacement); note = "Contacts restored." }
                    catch { note = error.localizedDescription }
                    pendingImport = nil
                }
            } message: { Text("Restore \(pendingImport?.count ?? 0) people from this backup, including the selected help contacts.") }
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
