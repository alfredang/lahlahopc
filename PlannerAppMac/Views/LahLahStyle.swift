import SwiftUI

/// LahLah family tokens, matching LahLah Video's `styles/tokens.css` (light and dark).
/// Ember is for fills and rings; small ember text uses `emberInk`.
enum LL {
    static let sand = Theme.dynamic(0xE8E8EC, 0x0C0C0F)
    static let panel = Theme.dynamic(0xFFFFFF, 0x1B1B20)
    static let card = Theme.dynamic(0xFFFFFF, 0x2C2C33)
    static let ink = Theme.dynamic(0x0E0E11, 0xF7F7F9)
    static let onInk = Theme.dynamic(0xFFFFFF, 0x141417)
    /// Secondary text (8:1 or better on the panel).
    static let muted = Theme.secondaryText
    /// The quietest text: still 5.5:1 or better.
    static let faint = Theme.faintText
    static let hairline = Theme.dynamic(0x14141E, 0xFFFFFF, lightAlpha: 0.16, darkAlpha: 0.16)
    static let hairlineStrong = Theme.dynamic(0x14141E, 0xFFFFFF, lightAlpha: 0.30, darkAlpha: 0.30)
    static let select = Theme.dynamic(0x14141E, 0xFFFFFF, lightAlpha: 0.09, darkAlpha: 0.11)
    /// Text on a solid ember fill, in both themes.
    static let onEmber = Theme.dynamic(0x141417, 0x141417)
    static let ember = Theme.dynamic(0xE8743B, 0xE8743B)
    static let emberInk = Theme.dynamic(0x9A3F10, 0xFFAD85)
    static let emberSoft = Theme.dynamic(0xE8743B, 0xE8743B, lightAlpha: 0.16, darkAlpha: 0.22)
    static let ok = Theme.dynamic(0x146339, 0x7FDDAE)
    static let danger = Theme.dynamic(0x9C1208, 0xFFB8B0)
    static let dangerSoft = Theme.dynamic(0xFDE6E3, 0x46201D)
}

/// The wordmark at the top of the sidebar: the icon's org chart in a white disc with an ember
/// ring, then the name, as LahLah Video's header does.
struct LahLahWordmark: View {
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "rectangle.connected.to.line.below")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(Color(red: 0.1, green: 0.1, blue: 0.12))
                .frame(width: 26, height: 26)
                .background(.white, in: Circle())
                .overlay(Circle().strokeBorder(LL.ember, lineWidth: 2))
            Text("LahLah OPC")
                .font(.ll(size: 15, weight: .bold))
                .foregroundStyle(LL.ink)
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// LahLah Video's `.btn`: a card with a hairline border. Primary buttons are ink filled.
struct LLButtonStyle: ButtonStyle {
    enum Kind { case standard, primary }
    var kind = Kind.standard

    func makeBody(configuration: Configuration) -> some View {
        ButtonBody(configuration: configuration, kind: kind)
    }

    private struct ButtonBody: View {
        let configuration: ButtonStyle.Configuration
        let kind: Kind
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            let primary = kind == .primary
            configuration.label
                .font(.ll(size: 12.5, weight: primary ? .semibold : .medium))
                .foregroundStyle(primary ? LL.onInk : LL.ink)
                .padding(.horizontal, 11)
                .frame(minHeight: 30)
                .background(primary ? LL.ink : LL.card, in: RoundedRectangle(cornerRadius: 9))
                .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(primary ? LL.ink : LL.hairlineStrong, lineWidth: 1))
                .contentShape(Rectangle())
                .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.45)
        }
    }
}

/// LahLah Video's `.seg`: a quiet track with the chosen option raised on a card.
struct LLSegmented<Value: Hashable>: View {
    let options: [(value: Value, title: String)]
    @Binding var selection: Value

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.value) { option in
                let on = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.title)
                        .font(.ll(size: 12.5, weight: .medium))
                        .foregroundStyle(on ? LL.ink : LL.muted)
                        .lineLimit(1)
                        .fixedSize()
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .background(on ? LL.card : Color.clear, in: RoundedRectangle(cornerRadius: 7))
                        .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(on ? LL.hairlineStrong : Color.clear))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(2)
        .background(LL.select, in: RoundedRectangle(cornerRadius: 9))
    }
}
