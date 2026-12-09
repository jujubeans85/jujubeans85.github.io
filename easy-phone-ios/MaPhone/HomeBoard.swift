import SwiftUI

extension PhoneLayout {
    var minimumTypeSize: DynamicTypeSize {
        switch textSize {
        case "large": return .xxLarge
        case "largest": return .accessibility1
        default: return .xSmall
        }
    }
    var colourScheme: ColorScheme? {
        theme == "contrast" ? .dark : theme == "calm" ? .light : nil
    }
    var surface: Color {
        switch theme {
        case "contrast": return .black
        case "calm": return Color(red: 0.93, green: 0.96, blue: 0.98)
        default: return Color(uiColor: .systemBackground)
        }
    }
    func colours(for tile: LayoutTile) -> (fill: Color, ink: Color) {
        if tile.action == "help" {
            return (Color(red: 0.62, green: 0.06, blue: 0.11), .white)
        }
        switch theme {
        case "contrast": return (Color(red: 0.98, green: 0.90, blue: 0.48), .black)
        case "calm": return (.white, Color(red: 0.09, green: 0.17, blue: 0.23))
        default:
            if tile.size == "compact" || ["chat", "phone", "google"].contains(tile.action) {
                return (Color(red: 0.90, green: 0.86, blue: 0.99), Color(red: 0.17, green: 0.08, blue: 0.32))
            }
            if ["torch", "radio"].contains(tile.action) {
                return (Color(red: 1, green: 0.89, blue: 0.64), Color(red: 0.24, green: 0.15, blue: 0))
            }
            return (Color(red: 1, green: 0.87, blue: 0.85), Color(red: 0.26, green: 0.06, blue: 0.11))
        }
    }
}

/// Measure each row after assigning its widths. Long labels can grow vertically at any type size.
private struct WidthUnits: LayoutValueKey { static let defaultValue = 2 }
private struct ButtonLayout: Layout {
    let preferredColumns: Int
    let gap: CGFloat
    struct Item {
        let index: Int
        let rect: CGRect
    }
    private func positions(width: CGFloat, subviews: Subviews) -> [Item] {
        let columns = width < 260 ? 1 : (width < 320 ? min(2, preferredColumns) : preferredColumns)
        let unitWidth = (width - CGFloat(columns - 1) * gap) / CGFloat(columns)
        var items = [Item]()
        var line = [(index: Int, x: CGFloat, width: CGFloat)]()
        var used = 0
        var y: CGFloat = 0
        var maxHeight: CGFloat = 0
        func flush() {
            for part in line {
                items.append(Item(index: part.index, rect: CGRect(x: part.x, y: y, width: part.width, height: maxHeight)))
            }
            y += maxHeight + gap
            used = 0
            line.removeAll(keepingCapacity: true)
            maxHeight = 0
        }
        for (index, view) in subviews.enumerated() {
            // Each size is a fraction of one row on a four-column display.
            let span = columns == 1 ? 1 : min(columns, view[WidthUnits.self])
            if used > 0 && used + span > columns { flush() }
            let target = unitWidth * CGFloat(span) + gap * CGFloat(span - 1)
            line.append((index, CGFloat(used) * (unitWidth + gap), target))
            maxHeight = max(maxHeight, view.sizeThatFits(ProposedViewSize(width: target, height: nil)).height)
            used += span
            if used == columns { flush() }
        }
        if !line.isEmpty { flush() }
        return items
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = max(1, proposal.width ?? 360)
        return CGSize(width: width, height: positions(width: width, subviews: subviews).last?.rect.maxY ?? 0)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for item in positions(width: bounds.width, subviews: subviews) {
            subviews[item.index].place(at: CGPoint(x: bounds.minX + item.rect.minX, y: bounds.minY + item.rect.minY),
                                       anchor: .topLeading, proposal: ProposedViewSize(item.rect.size))
        }
    }
}

struct HomeBoard: View {
    let layout: PhoneLayout
    let people: [PhonePerson]
    let preview: Bool
    let onSettings: () -> Void
    let onTile: (LayoutTile) -> Void
    let torchOn: Bool
    let radioStatus: DeviceServices.RadioStatus
    var footer: AnyView? = nil
    @Environment(\.dynamicTypeSize) private var systemSize

    private var typeSize: DynamicTypeSize { max(systemSize, layout.minimumTypeSize) }
    private var columns: Int {
        if typeSize.isAccessibilitySize || layout.targetSize == "largest" { return 1 }
        if layout.targetSize == "large" || typeSize >= .xxLarge { return 2 }
        return 4
    }
    private var minimumHeight: CGFloat {
        switch layout.targetSize {
        case "large": return 92
        case "largest": return 112
        default: return 70
        }
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text(layout.title).font(.largeTitle.bold())
                        .foregroundStyle(layout.theme == "contrast" ? .white : layout.theme == "calm" ? .black : Color.primary)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 4)
                    Button(action: onSettings) {
                        Image(systemName: "gearshape.fill").font(.title3)
                            .frame(minWidth: 48, minHeight: 48)
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(layout.theme == "contrast" ? .white : layout.theme == "calm" ? .black : Color.primary)
                    .accessibilityLabel("Phone setup")
                    .disabled(preview)
                }
                ButtonLayout(preferredColumns: columns, gap: layout.targetSize == "standard" ? 10 : 14) {
                    ForEach(layout.visibleTiles) { tile in
                        boardButton(tile)
                            .layoutValue(key: WidthUnits.self, value: tile.size == "wide" ? 4 : tile.size == "compact" ? 1 : 2)
                    }
                }
                if let footer { footer }
            }
            .frame(maxWidth: 620)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 16).padding(.vertical, 12)
        }
        .background(layout.surface)
        .dynamicTypeSize(layout.minimumTypeSize...)
        .preferredColorScheme(layout.colourScheme)
    }
    private func buttonTitle(_ tile: LayoutTile) -> String {
        let base = tile.title(in: people)
        if tile.action == "torch" && tile.label.isEmpty { return torchOn ? "Torch on" : "Torch off" }
        if tile.action == "radio" && radioStatus != .stopped && tile.label.isEmpty {
            return radioStatus == .playing ? "Stop 2GB" : "2GB connecting"
        }
        return base
    }
    private func secondaryText(_ tile: LayoutTile) -> String? {
        switch tile.action {
        case "help": return tile.label.isEmpty || tile.label == "Emergency" ? "Call 000 or ask for help" : "\(tile.label) · Call 000"
        case "torch" where !tile.label.isEmpty: return torchOn ? "On" : "Off"
        case "radio" where !tile.label.isEmpty && radioStatus != .stopped: return radioStatus == .playing ? "Playing" : "Connecting"
        default: return nil
        }
    }
    private func hint(_ tile: LayoutTile) -> String {
        if let id = tile.contactID {
            guard let person = people.first(where: { $0.id == id }) else { return "Choose a contact in Phone setup." }
            return "Call \(person.name)."
        }
        switch tile.action {
        case "help": return "Open emergency calling and family help options."
        case "torch": return torchOn ? "Switch off the torch." : "Switch on the torch."
        case "radio": return radioStatus == .stopped ? "Listen to 2GB." : "Stop 2GB."
        case "google": return "Open Google."
        case "phone": return "Open the phone keypad."
        case "contacts": return "Open your contacts."
        case "chat": return "Open the chat companion."
        case "messages": return "Open Messages on this iPhone."
        default: return ""
        }
    }
    private func boardButton(_ tile: LayoutTile) -> some View {
        let colours = layout.colours(for: tile)
        let compact = tile.size == "compact" && columns > 1
        let horizontal = tile.size == "wide" || columns == 1
        let arrangement = horizontal ? AnyLayout(HStackLayout(alignment: .center, spacing: 12)) :
            AnyLayout(VStackLayout(alignment: compact ? .center : .leading, spacing: 6))
        let symbol = tile.action == "torch" && torchOn && tile.icon == "auto" ? "flashlight.on.fill" :
            tile.action == "radio" && radioStatus != .stopped && tile.icon == "auto" ? "stop.circle.fill" : tile.symbol
        return Button { if !preview { onTile(tile) } } label: {
            arrangement {
                Image(systemName: symbol).font(tile.action == "help" ? .title.bold() : .title3.bold())
                    .accessibilityHidden(true)
                VStack(alignment: compact ? .center : .leading, spacing: 3) {
                    Text(buttonTitle(tile)).font((compact ? Font.subheadline : Font.title2).bold())
                        .fixedSize(horizontal: false, vertical: true)
                    if let text = secondaryText(tile) {
                        Text(text).font(.callout.weight(.medium))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .multilineTextAlignment(compact ? .center : .leading)
            .padding(.horizontal, compact ? 6 : 12).padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: max(minimumHeight, compact ? 70 : 80), maxHeight: .infinity, alignment: compact ? .center : .leading)
            .foregroundStyle(colours.ink)
            .background(colours.fill, in: RoundedRectangle(cornerRadius: 16))
            .overlay {
                if layout.theme == "contrast" && tile.action == "help" {
                    RoundedRectangle(cornerRadius: 16).stroke(.white, lineWidth: 2)
                } else if layout.theme == "calm" {
                    RoundedRectangle(cornerRadius: 16).stroke(Color(red: 0.39, green: 0.46, blue: 0.52), lineWidth: 1)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(hint(tile))
    }
}
