import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// Renders the LahLah Plan icon in the LahLah family style (same paper, white disc and ember ring
// as LahLah Voice and LahLah Video), with only a calendar in the centre.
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

    // The calendar: an ink page with an ember header band, two binder rings and six days.
    let page = CGRect(x: 302, y: 312, width: 420, height: 378)
    let pagePath = CGPath(roundedRect: page, cornerWidth: 58, cornerHeight: 58, transform: nil)
    context.saveGState()
    context.addPath(pagePath)
    context.clip()
    context.setFillColor(ember)
    context.fill(CGRect(x: page.minX, y: page.maxY - 108, width: page.width, height: 108))
    context.restoreGState()
    context.setStrokeColor(ink)
    context.setLineWidth(34)
    context.addPath(pagePath)
    context.strokePath()
    context.move(to: CGPoint(x: page.minX, y: page.maxY - 108))
    context.addLine(to: CGPoint(x: page.maxX, y: page.maxY - 108))
    context.strokePath()

    context.setLineCap(.round)
    context.setLineWidth(40)
    for x in [CGFloat(410), 614] {
        context.move(to: CGPoint(x: x, y: page.maxY - 26))
        context.addLine(to: CGPoint(x: x, y: page.maxY + 46))
        context.strokePath()
    }

    for (row, y) in [CGFloat(490), 396].enumerated() {
        for (column, x) in [CGFloat(406), 512, 618].enumerated() {
            context.setFillColor(row == 1 && column == 1 ? ember : ink)
            context.addPath(CGPath(roundedRect: CGRect(x: x - 33, y: y - 29, width: 66, height: 58),
                                   cornerWidth: 16, cornerHeight: 16, transform: nil))
            context.fillPath()
        }
    }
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
for size in [16, 32, 64, 128, 256, 512, 1024] {
    write(render(size: size, rounded: true), to: "PlannerAppMac/Assets.xcassets/AppIconMac.appiconset/icon_\(size).png")
}
