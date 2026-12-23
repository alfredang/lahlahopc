import SwiftUI
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// The app's type. On the Mac it is Inter, as in LahLah Video (`--font` and its `cv11`, `ss03`
/// letter forms; files in `PlannerAppMac/Fonts`). The iPhone keeps the system font.
extension Font {
    static func ll(_ style: Font.TextStyle, _ weight: Font.Weight? = nil) -> Font {
        #if os(macOS)
        // The macOS text sizes, with the three smallest raised so they stay readable.
        let (size, standard): (CGFloat, Font.Weight) = switch style {
        case .largeTitle: (26, .bold)
        case .title: (22, .bold)
        case .title2: (17, .semibold)
        case .title3: (15, .semibold)
        case .headline: (13, .semibold)
        case .subheadline: (12, .regular)
        case .callout: (12.5, .regular)
        case .footnote, .caption: (11, .regular)
        case .caption2: (10.5, .regular)
        default: (13, .regular)
        }
        return ll(size: size, weight: weight ?? standard)
        #else
        let font = Font.system(style)
        return weight.map { font.weight($0) } ?? font
        #endif
    }

    static func ll(size: CGFloat, weight: Font.Weight = .regular) -> Font {
        #if os(macOS)
        Font(NSFont.ll(size: size, weight: weight) as CTFont)
        #else
        Font.system(size: size, weight: weight)
        #endif
    }
}

#if os(macOS)
extension NSFont {
    static func ll(size: CGFloat, weight: Font.Weight = .regular) -> NSFont {
        let face: String
        let fallback: NSFont.Weight
        switch weight {
        case .medium: (face, fallback) = ("Medium", .medium)
        case .semibold: (face, fallback) = ("SemiBold", .semibold)
        case .bold, .heavy, .black: (face, fallback) = ("Bold", .bold)
        default: (face, fallback) = ("Regular", .regular)
        }
        let features: [[NSFontDescriptor.FeatureKey: Any]] = ["cv11", "ss03"].map { tag in
            [NSFontDescriptor.FeatureKey(rawValue: kCTFontOpenTypeFeatureTag as String): tag,
             NSFontDescriptor.FeatureKey(rawValue: kCTFontOpenTypeFeatureValue as String): 1]
        }
        let descriptor = NSFontDescriptor(fontAttributes: [.name: "Inter-\(face)", .featureSettings: features])
        guard NSFont(name: "Inter-\(face)", size: size) != nil,
              let font = NSFont(descriptor: descriptor, size: size) else {
            return .systemFont(ofSize: size, weight: fallback)
        }
        return font
    }
}
#endif

extension View {
    /// A row or composer button: LahLah Video's `.btn` (or `.btn.primary`) on the Mac, the
    /// system's bordered styles on the iPhone.
    @ViewBuilder
    func llButton(prominent: Bool = false) -> some View {
        #if os(macOS)
        buttonStyle(LLButtonStyle(kind: prominent ? .primary : .standard))
        #else
        if prominent { buttonStyle(.borderedProminent) } else { buttonStyle(.bordered) }
        #endif
    }
}
