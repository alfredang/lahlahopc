import SwiftUI

/// Central design tokens. Reference these everywhere instead of raw `Color` literals so
/// dark mode is handled automatically by the asset-catalog Light/Dark variants.
enum Theme {
    /// The accent the user picked (Settings ▸ Appearance on iPhone). Read live, so the root
    /// view rebuilds its tree when the choice changes (see `MainTabView`).
    static var accent: Color { AccentTheme.current.color }
    static let card   = Color("Card")
    static let bg     = Color("Background")

    /// Standard rounded surface used for grouped cards.
    static let cardShape = RoundedRectangle(cornerRadius: 18, style: .continuous)
    static let rowShape  = RoundedRectangle(cornerRadius: 14, style: .continuous)

    // Calendar colours (iPhone month grid and Mac calendar pane).
    // Text colours are deep on light and pale on dark, so each reads at 6:1 or better on its fill.
    /// Appointment checked off: blue text on a light blue chip.
    static let calendarDone = dynamic(0x08468F, 0xA8CCFF)
    /// Appointment over without being checked off: red text on a light red chip.
    static let calendarMissed = dynamic(0x9C1208, 0xFFB8B0)
    /// Singapore public holiday: purple day number and name on a yellow day cell.
    static let holidayText = dynamic(0x6E178F, 0xF0C8FF)
    static let holidayFill = dynamic(0xFFD60A, 0xFFD60A, lightAlpha: 0.26, darkAlpha: 0.13)

    /// Secondary and quietest text. The system's `.secondary` and `.tertiary` greys wash out;
    /// these stay at 5.5:1 or better on the app's surfaces.
    static let secondaryText = dynamic(0x4A4841, 0xCFCBC1)
    static let faintText = dynamic(0x65635B, 0xB3AFA5)

    /// A colour with its own light and dark value (0xRRGGBB).
    static func dynamic(_ light: Int, _ dark: Int, lightAlpha: CGFloat = 1, darkAlpha: CGFloat = 1) -> Color {
        func parts(_ isDark: Bool) -> (CGFloat, CGFloat, CGFloat, CGFloat) {
            let hex = isDark ? dark : light
            return (CGFloat((hex >> 16) & 0xFF) / 255, CGFloat((hex >> 8) & 0xFF) / 255,
                    CGFloat(hex & 0xFF) / 255, isDark ? darkAlpha : lightAlpha)
        }
        #if os(macOS)
        return Color(nsColor: NSColor(name: nil) { appearance in
            let c = parts(appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua)
            return NSColor(srgbRed: c.0, green: c.1, blue: c.2, alpha: c.3)
        })
        #else
        return Color(uiColor: UIColor { traits in
            let c = parts(traits.userInterfaceStyle == .dark)
            return UIColor(red: c.0, green: c.1, blue: c.2, alpha: c.3)
        })
        #endif
    }

    /// Text colour for an appointment chip: blue when done, red when missed, grey when cancelled.
    static func appointmentText(done: Bool, cancelled: Bool, missed: Bool) -> Color {
        if done { return calendarDone }
        if cancelled { return secondaryText }
        return missed ? calendarMissed : .primary
    }

    /// Fill behind an appointment chip, matching `appointmentText`.
    static func appointmentFill(done: Bool, missed: Bool) -> Color {
        if done { return calendarDone.opacity(0.14) }
        return missed ? calendarMissed.opacity(0.16) : accent.opacity(0.22)
    }
}

/// Accent colour choices. `ember` is the LahLah family colour (the asset-catalog accent) and
/// the default; `indigo` is the old Planner colour; the rest are system colours.
enum AccentTheme: String, CaseIterable, Identifiable {
    case ember, indigo, red, blue, green, orange, purple, pink, teal

    static let storageKey = "accentTheme"

    var id: String { rawValue }
    var title: String { rawValue.capitalized }

    var color: Color {
        switch self {
        case .ember:  return Color("AccentColor")
        case .indigo: return .indigo
        case .red:    return .red
        case .blue:   return .blue
        case .green:  return .green
        case .orange: return .orange
        case .purple: return .purple
        case .pink:   return .pink
        case .teal:   return .teal
        }
    }

    static var current: AccentTheme {
        UserDefaults.standard.string(forKey: storageKey).flatMap(AccentTheme.init) ?? .ember
    }
}

/// Light / Dark / System choice for the iPhone app. Light is the default (the app's
/// original look); System follows the phone's setting.
enum AppearanceChoice: String, CaseIterable, Identifiable {
    case system, light, dark

    static let storageKey = "iosAppearance"

    var id: String { rawValue }
    var title: String { rawValue.capitalized }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light:  return .light
        case .dark:   return .dark
        }
    }
}

extension View {
    /// Wraps content in the house-style grouped card surface.
    func cardSurface(padding: CGFloat = 16) -> some View {
        self
            .padding(padding)
            .background(Theme.card, in: Theme.cardShape)
    }
}
