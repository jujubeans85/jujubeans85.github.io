import Foundation

// The portable layout model reads only a contact's id/name and the four reserved slots.
struct PhonePerson: Codable {
    let id: String
    let name: String
}
enum PhoneBackup {
    static let slots = [("slot1", ""), ("slot2", ""), ("slot3", ""), ("primary", "")]
}

@main
struct LayoutCheck {
    struct Profile: Decodable {
        let people: [PhonePerson]
        let layout: PhoneLayout
    }

    static func main() throws {
        let data = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
        let profile = try JSONDecoder().decode(Profile.self, from: data)
        let layout = try profile.layout.validated()
        precondition(layout.title == "Kitchen phone" && layout.theme == "contrast")
        precondition(layout.textSize == "large" && layout.targetSize == "large")
        let visible = layout.visibleTiles
        precondition(visible.map(\.action) == ["help","chat","call/vip-missing","messages"])
        precondition(visible[0].title(in: profile.people) == "Emergency")
        precondition(visible[1].title(in: profile.people) == "Tea time" && visible[1].size == "wide" && visible[1].symbol == "star.fill")
        precondition(visible[2].title(in: profile.people) == "Choose a contact")
        precondition(visible[3].title(in: profile.people) == "Text messages" && visible[3].symbol == "message.fill")

        let shared = LayoutTemplate(format: "easy-phone-layout", layout: layout.genericTemplate())
        let sharedData = try JSONEncoder().encode(shared)
        let reimported = try JSONDecoder().decode(LayoutTemplate.self, from: sharedData)
        let result = try reimported.layout.validated()
        precondition(reimported.format == shared.format && result == shared.layout)
        precondition(result.tiles[1].action == "contacts" && result.tiles[1].label.isEmpty)
        precondition(!String(decoding: sharedData, as: UTF8.self).contains("vip-missing"))
        var invalid = layout
        invalid.tiles.append(invalid.tiles[0])
        precondition((try? invalid.validated()) == nil)
        invalid = layout
        invalid.tiles[0].action = "call/unexpected/path"
        precondition((try? invalid.validated()) == nil)
        for name in PhoneLayout.presetNames {
            let preset = try PhoneLayout.preset(name).validated()
            precondition(preset.visibleTiles.contains(where: { $0.action == "help" }))
        }
        let current = PhoneLayout.standard
        precondition(current.tiles.last?.action == "messages" && current.tiles.last?.symbol == "message.fill")
        var original = current
        original.tiles.removeLast()
        precondition(original.addingMessagesToOriginalHome(appTitle: "My Phone") == current)
        original.title = "My Phone"
        var renamed = current
        renamed.title = "My Phone"
        precondition(original.addingMessagesToOriginalHome(appTitle: "My Phone") == renamed)
        original.theme = "calm"
        precondition(original.addingMessagesToOriginalHome(appTitle: "My Phone") == original)
        original.theme = "familiar"
        original.tiles[1].label = "My sister"
        precondition(original.addingMessagesToOriginalHome(appTitle: "My Phone") == original)
        let fewer = PhoneLayout.preset("Fewer choices")
        precondition(fewer.tiles.count == 5 && !fewer.tiles.contains { $0.action == "messages" })
        print("PASS native layout decoding, tile order, icons, sizing, hidden tiles, emergency and missing-contact fallbacks, portable export, template import and validation.")
    }
}
