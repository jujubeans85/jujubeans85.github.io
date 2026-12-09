import Foundation

struct LayoutTile: Identifiable, Codable, Equatable {
    var id: String
    var action: String
    var label: String
    var icon: String
    var size: String

    static let actions = ["help", "contacts", "torch", "radio", "chat", "messages", "phone", "google", "hidden"]
    static let icons = ["auto", "phone", "people", "help", "light", "radio", "chat", "message", "google", "home", "heart", "star"]
    static let sizes = ["regular", "wide", "compact"]

    var contactID: String? {
        guard action.hasPrefix("call/") else { return nil }
        return String(action.dropFirst(5))
    }

    func title(in people: [PhonePerson]) -> String {
        if let id = contactID {
            guard let person = people.first(where: { $0.id == id }) else { return "Choose a contact" }
            return label.isEmpty ? person.name : label
        }
        if action == "help" { return "Emergency" }
        if !label.isEmpty { return label }
        switch action {
        case "contacts": return "Contacts"
        case "torch": return "Torch"
        case "radio": return "2GB radio"
        case "chat": return "Chat"
        case "messages": return "Text messages"
        case "phone": return "Phone"
        case "google": return "Google"
        default: return "Hidden"
        }
    }

    var symbol: String {
        let choice = icon == "auto" ? (contactID == "primary" ? "heart" : contactID != nil ? "phone" : action) : icon
        switch choice {
        case "help": return "cross.fill"
        case "people", "contacts": return "person.2.fill"
        case "torch", "light": return "flashlight.off.fill"
        case "radio": return "radio.fill"
        case "chat": return "bubble.left.and.bubble.right.fill"
        case "messages", "message": return "message.fill"
        case "google": return "magnifyingglass"
        case "home": return "house.fill"
        case "heart": return "heart.fill"
        case "star": return "star.fill"
        default: return "phone.fill"
        }
    }

    static let defaultHelp = LayoutTile(id: "tile1", action: "help", label: "", icon: "auto", size: "wide")
}

enum LayoutProblem: LocalizedError {
    case invalid
    var errorDescription: String? {
        "Choose a My Phone layout with a title and 1 to 20 valid buttons. Titles and button labels can be up to 40 characters."
    }
}

struct LayoutTemplate: Codable {
    var format: String
    var layout: PhoneLayout

    static func forSharing(_ draft: PhoneLayout) throws -> LayoutTemplate {
        LayoutTemplate(format: "easy-phone-layout", layout: try draft.validated().genericTemplate())
    }

    /// Messages carries a web draft in the fragment; longer designs travel as JSON files.
    var webDraftURL: URL? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        guard let data = try? encoder.encode(self) else { return nil }
        let encoded = data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        let link = "https://jujubeans85.github.io/easy-phone/#layout=" + encoded
        guard link.utf8.count <= 4000 else { return nil }
        return URL(string: link)
    }
}

struct PhoneLayout: Codable, Equatable {
    var version = 1
    var title: String
    var theme: String
    var textSize: String
    var targetSize: String
    var tiles: [LayoutTile]

    static let themes = ["familiar", "contrast", "calm"]
    static let sizes = ["standard", "large", "largest"]
    static let presetNames = ["Everyday", "Big and bold", "Fewer choices"]

    private static let originalEveryday: PhoneLayout = {
        let actions = ["help", "call/slot1", "call/slot2", "call/slot3", "contacts", "torch", "radio", "call/primary", "chat", "phone", "google"]
        let tiles = actions.enumerated().map { index, action in
            LayoutTile(id: "tile\(index + 1)", action: action, label: "", icon: "auto",
                       size: index == 0 ? "wide" : index >= 7 ? "compact" : "regular")
        }
        return PhoneLayout(title: "My phone", theme: "familiar", textSize: "standard", targetSize: "standard", tiles: tiles)
    }()

    static let standard: PhoneLayout = {
        var layout = originalEveryday
        layout.tiles.append(LayoutTile(id: "tile12", action: "messages", label: "", icon: "auto", size: "regular"))
        return layout
    }()

    /// Only update an unedited copy of the previous built-in home already on this device.
    func addingMessagesToOriginalHome(appTitle: String) -> PhoneLayout {
        guard title == Self.originalEveryday.title || title == appTitle else { return self }
        var original = Self.originalEveryday
        original.title = title
        guard self == original else { return self }
        var updated = Self.standard
        updated.title = title
        return updated
    }

    static func preset(_ name: String) -> PhoneLayout {
        var layout = standard
        if name == "Big and bold" {
            layout.theme = "contrast"
            layout.textSize = "large"
            layout.targetSize = "large"
            for i in layout.tiles.indices where layout.tiles[i].size == "compact" { layout.tiles[i].size = "regular" }
        } else if name == "Fewer choices" {
            layout.theme = "calm"
            layout.textSize = "large"
            layout.targetSize = "large"
            let actions = ["help","call/primary","contacts","radio","chat"]
            layout.tiles = actions.compactMap { action in
                guard var tile = standard.tiles.first(where: { $0.action == action }) else { return nil }
                tile.size = "wide"
                return tile
            }
        }
        return layout
    }

    static func validIdentifier(_ value: String) -> Bool {
        !value.isEmpty && value.utf8.count <= 80 && value.utf8.allSatisfy {
            (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95
        }
    }

    func validated() throws -> PhoneLayout {
        var clean = self
        clean.title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard version == 1, !clean.title.isEmpty, clean.title.unicodeScalars.count <= 40,
              Self.themes.contains(theme), Self.sizes.contains(textSize),
              Self.sizes.contains(targetSize), (1...20).contains(tiles.count) else { throw LayoutProblem.invalid }
        var ids = Set<String>()
        for index in clean.tiles.indices {
            var tile = clean.tiles[index]
            tile.label = tile.label.trimmingCharacters(in: .whitespacesAndNewlines)
            guard Self.validIdentifier(tile.id), ids.insert(tile.id).inserted, tile.label.unicodeScalars.count <= 40,
                  LayoutTile.icons.contains(tile.icon), LayoutTile.sizes.contains(tile.size),
                  LayoutTile.actions.contains(tile.action) || tile.contactID.map(Self.validIdentifier) == true else { throw LayoutProblem.invalid }
            clean.tiles[index] = tile
        }
        return clean
    }

    func genericTemplate() -> PhoneLayout {
        var copy = self
        let homeContactIDs = Set(PhoneBackup.slots.map { $0.0 })
        for index in copy.tiles.indices {
            if let id = copy.tiles[index].contactID, !homeContactIDs.contains(id) {
                copy.tiles[index].action = "contacts"
                copy.tiles[index].label = ""
                copy.tiles[index].icon = "auto"
            }
        }
        return copy
    }

    var visibleTiles: [LayoutTile] {
        let visible = tiles.filter { $0.action != "hidden" }
        if visible.contains(where: { $0.action == "help" }) { return visible }
        var fallback = LayoutTile.defaultHelp
        // Imported IDs never contain this punctuation.
        fallback.id = ":emergency"
        return [fallback] + visible
    }
}
