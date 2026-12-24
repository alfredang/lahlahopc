import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// Renders the LahLah OPC icon in the LahLah family style (same paper, white disc and ember
// ring as LahLah Voice and LahLah Video), with an org chart in the centre.
//
// Usage (from the repo root): swift scripts/icon/make_icon.swift
// Writes the opaque square iPhone icon and every rounded Mac size into the asset catalogs.

let space = CGColorSpace(name: CGColorSpace.sRGB)!
func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> CGColor {
    CGColor(colorSpace: space, components: [r, g, b, a])!
}
let ink = color(0.11, 0.106, 0.098)
let ember = color(0.91, 0.455, 0.231)
let white = color(1, 1, 1)

func render(size: Int, rounded: Bool) -> CGImage {
    let alpha: CGImageAlphaInfo = rounded ? .premultipliedLast : .noneSkipLast
    let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                            space: space, bitmapInfo: alpha.rawValue)!
    // Everything is drawn on a 1024 grid.
    context.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)

    if rounded {
        // macOS icon grid: 824pt shape centred in the 1024pt canvas.
        context.addPath(CGPath(roundedRect: CGRect(x: 100, y: 100, width: 824, height: 824),
                               cornerWidth: 185, cornerHeight: 185, transform: nil))
        context.clip()
    }

    let paper = CGGradient(colorsSpace: space,
                           colors: [color(0.985, 0.978, 0.958), color(0.925, 0.912, 0.878)] as CFArray,
                           locations: [0, 1])!
    context.drawLinearGradient(paper, start: CGPoint(x: 0, y: 1024), end: CGPoint(x: 1024, y: 0), options: [])

    if rounded {
        context.translateBy(x: 512, y: 512)
        context.scaleBy(x: 0.8, y: 0.8)
        context.translateBy(x: -512, y: -512)
    }

    let centre = CGPoint(x: 512, y: 512)
    let radius: CGFloat = 390

    // The white disc with a soft shadow, then the ember ring.
    context.saveGState()
    context.setShadow(offset: CGSize(width: 0, height: -14 * CGFloat(size) / 1024),
                      blur: 40 * CGFloat(size) / 1024, color: color(0, 0, 0, 0.2))
    context.setFillColor(white)
    context.addArc(center: centre, radius: radius, startAngle: 0, endAngle: .pi * 2, clockwise: false)
    context.fillPath()
    context.restoreGState()
    context.setStrokeColor(ember)
    context.setLineWidth(52)
    context.addArc(center: centre, radius: radius - 26, startAngle: 0, endAngle: .pi * 2, clockwise: false)
    context.strokePath()

    // The org chart: a lead on top (ember) joined to three reports (ink).
    let top = CGPoint(x: 512, y: 664)
    let bottoms: [CGFloat] = [318, 512, 706]
    let bottomY: CGFloat = 372
    let railY: CGFloat = 520
    context.setStrokeColor(ink)
    context.setLineWidth(30)
    context.setLineCap(.round)
    context.setLineJoin(.round)
    context.move(to: CGPoint(x: top.x, y: top.y))
    context.addLine(to: CGPoint(x: top.x, y: railY))
    context.strokePath()
    context.move(to: CGPoint(x: bottoms[0], y: bottomY))
    context.addLine(to: CGPoint(x: bottoms[0], y: railY))
    context.addLine(to: CGPoint(x: bottoms[2], y: railY))
    context.addLine(to: CGPoint(x: bottoms[2], y: bottomY))
    context.strokePath()
    context.move(to: CGPoint(x: bottoms[1], y: railY))
    context.addLine(to: CGPoint(x: bottoms[1], y: bottomY))
    context.strokePath()

    func node(_ centre: CGPoint, width: CGFloat, height: CGFloat, fill: CGColor) {
        let box = CGRect(x: centre.x - width / 2, y: centre.y - height / 2, width: width, height: height)
        context.setFillColor(fill)
        context.addPath(CGPath(roundedRect: box, cornerWidth: 34, cornerHeight: 34, transform: nil))
        context.fillPath()
    }
    node(top, width: 232, height: 136, fill: ember)
    for x in bottoms { node(CGPoint(x: x, y: bottomY), width: 148, height: 118, fill: ink) }
    // A face on the lead card, so it reads as people rather than boxes.
    context.setFillColor(white)
    context.addArc(center: CGPoint(x: top.x, y: top.y + 22), radius: 24, startAngle: 0, endAngle: .pi * 2, clockwise: false)
    context.fillPath()
    context.addPath(CGPath(roundedRect: CGRect(x: top.x - 44, y: top.y - 46, width: 88, height: 36),
                           cornerWidth: 18, cornerHeight: 18, transform: nil))
    context.fillPath()
    return context.makeImage()!
}

func write(_ image: CGImage, to path: String) {
    let destination = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL,
                                                      UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(destination, image, nil)
    CGImageDestinationFinalize(destination)
    print("Wrote \(path)")
}

write(render(size: 1024, rounded: false), to: "PlannerApp/Assets.xcassets/AppIcon.appiconset/icon-1024.png")
// A square copy for the Android and Windows apps to derive their icons from.
if CommandLine.arguments.count > 1 { write(render(size: 1024, rounded: false), to: CommandLine.arguments[1]) }
for size in [16, 32, 64, 128, 256, 512, 1024] {
    write(render(size: size, rounded: true), to: "PlannerAppMac/Assets.xcassets/AppIconMac.appiconset/icon_\(size).png")
}
