import SwiftUI

/// Stedets ikon. De samme regler som i frontend/src/kinds.tsx, men færre ikoner: Apples egne, hvor guiden bruger Phosphors.
struct Glyph: View {
    let type: String

    var body: some View {
        switch Self.icon(for: type) {
        case .symbol(let name): Image(systemName: name).resizable().scaledToFit().fontWeight(.medium).padding(1)
        case .drawing(let drawing): Canvas { context, size in
            let scale = min(size.width, size.height) / 256
            for (path, width, dash) in drawing.lines {
                let style = StrokeStyle(lineWidth: width * scale, lineCap: .round, lineJoin: .round, dash: dash.map { $0 * scale })
                context.stroke(path.applying(CGAffineTransform(scaleX: scale, y: scale)), with: .foreground, style: style)
            }
        }
        }
    }

    enum Icon { case symbol(String), drawing(Drawing) }

    /// Høje og sten findes ikke hos Apple. Stregerne er tegnet i et felt på 256 × 256 ligesom på siden.
    struct Drawing {
        typealias Line = (path: Path, width: CGFloat, dash: [CGFloat])
        let lines: [Line]
        init(width: CGFloat = 16, dash: [CGFloat] = [], dots: [CGPoint] = [], _ draw: (inout Path) -> Void) {
            var path = Path()
            draw(&path)
            var spots = Path()
            for dot in dots { spots.move(to: dot); spots.addLine(to: CGPoint(x: dot.x + 0.1, y: dot.y)) }
            lines = [(path, width, dash), (spots, 26, [])]
        }
    }

    private static func line(_ path: inout Path, _ points: (CGFloat, CGFloat)...) {
        path.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
    }
    private static func curve(_ path: inout Path, _ x1: CGFloat, _ y1: CGFloat, _ x2: CGFloat, _ y2: CGFloat, _ x: CGFloat, _ y: CGFloat) {
        path.addCurve(to: CGPoint(x: x, y: y), control1: CGPoint(x: x1, y: y1), control2: CGPoint(x: x2, y: y2))
    }

    static let mound = Drawing { p in
        line(&p, (20, 192), (236, 192))
        p.move(to: CGPoint(x: 36, y: 192)); curve(&p, 80, 192, 80, 80, 128, 80); curve(&p, 176, 80, 176, 192, 220, 192)
    }
    static let longMound = Drawing { p in
        line(&p, (12, 184), (244, 184))
        p.move(to: CGPoint(x: 24, y: 184)); curve(&p, 40, 184, 40, 120, 68, 120); p.addLine(to: CGPoint(x: 188, y: 120)); curve(&p, 216, 120, 216, 184, 232, 184)
    }
    static let chamber = Drawing { p in
        line(&p, (64, 200), (64, 128)); line(&p, (192, 200), (192, 128)); line(&p, (128, 200), (128, 144))
        p.move(to: CGPoint(x: 36, y: 124)); curve(&p, 56, 80, 186, 56, 220, 120); curve(&p, 160, 134, 86, 134, 36, 124); p.closeSubpath()
    }
    static let stone = Drawing { p in
        line(&p, (28, 212), (228, 212))
        p.move(to: CGPoint(x: 80, y: 212)); p.addLine(to: CGPoint(x: 92, y: 84)); curve(&p, 96, 40, 152, 24, 168, 72); p.addLine(to: CGPoint(x: 180, y: 212))
    }
    static let rune = Drawing { p in
        line(&p, (28, 220), (228, 220))
        p.move(to: CGPoint(x: 72, y: 220)); p.addLine(to: CGPoint(x: 80, y: 80)); curve(&p, 84, 28, 164, 16, 176, 72); p.addLine(to: CGPoint(x: 184, y: 220))
        line(&p, (128, 92), (128, 180)); line(&p, (128, 100), (156, 124)); line(&p, (128, 132), (156, 156))
    }
    static let ship = Drawing(width: 26, dash: [4, 34]) { p in
        p.move(to: CGPoint(x: 24, y: 128)); curve(&p, 76, 56, 180, 56, 232, 128); curve(&p, 180, 200, 76, 200, 24, 128); p.closeSubpath()
    }
    static let cup = Drawing(dots: [CGPoint(x: 100, y: 124), CGPoint(x: 152, y: 116), CGPoint(x: 128, y: 164)]) { p in
        p.move(to: CGPoint(x: 40, y: 176)); curve(&p, 40, 104, 72, 60, 128, 60); curve(&p, 184, 60, 216, 104, 216, 176); curve(&p, 216, 236, 40, 236, 40, 176); p.closeSubpath()
    }
    /// Et latinsk kors. Apples »cross« er det medicinske.
    static let cross = Drawing { p in line(&p, (128, 32), (128, 224)); line(&p, (72, 96), (184, 96)) }

    private static let rules: [(String, Icon)] = [
        ("langhøj", .drawing(longMound)),
        ("dysse|jættestue|megalit|stenkiste|stenbygget grav", .drawing(chamber)),
        ("runesten", .drawing(rune)),
        ("skibssætning|stensætning|stenrække", .drawing(ship)),
        ("skåltegn|helleristning", .drawing(cup)),
        ("høj|gravrøse|^røse|markrøse|tuegrav|brandgrav", .drawing(mound)),
        ("krigergrav|gravsten|mindesmærke|kirkegård|^kors|kirke|kloster|kapel", .drawing(cross)),
        ("genforeningssten|monument", .symbol("flag")),
        ("voldsted|befæstning|skanse|fæstning|forsvars|batteri|slot|militær|søfort|skyttegrav|vandfyldt grav|voldgrav|rådhus|museum|teater|bank", .symbol("building.columns")),
        ("milepæl|kilometer|skelsten|vejmærke|vildtbane|stademærke", .symbol("signpost.right")),
        ("jernbane", .symbol("tram")),
        ("bro$|^bro|vejkiste|vej|hjulspor|vadested", .symbol("road.lanes")),
        ("fyr$", .symbol("light.beacon.max")),
        ("kilde|brønd|dæmning|kanal|vandmølle|^dige|grøft", .symbol("drop")),
        ("skib|båd|fisk|havn|sejl|sømærke", .symbol("sailboat")),
        ("udvinding|fremstilling|forarbejdning|produktion|skovbrug|stenbrud|kultanlæg|mølle|værk", .symbol("hammer")),
        ("have eller plads", .symbol("tree")),
        ("gård|hus|landsted|bygning|skole|hospital|kro|sport", .symbol("house")),
        ("sten|blok|helle", .drawing(stone)),
    ]
    static func icon(for type: String) -> Icon {
        rules.first { type.range(of: $0.0, options: [.regularExpression, .caseInsensitive]) != nil }?.1 ?? .symbol("mappin")
    }
}

/// Periodernes farver fra frontend/src/periods.ts. Alle kan ses på både lyst og mørkt med et hvidt ikon.
func periodColor(_ period: String) -> Color {
    let hex: UInt32 = switch period {
    case "Nyere tid": 0x47653a
    case "Middelalder": 0xa23e2a
    case "Vikingetid": 0x2c5c8a
    case "Jernalder": 0x9c5c0c
    case "Bronzealder": 0x1f766a
    case "Stenalder": 0x454b54
    case "Historisk tid, uspecificeret": 0x7a6a58
    case "Oldtid, uspecificeret": 0x7c5288
    default: 0x666c71
    }
    return Color(red: Double(hex >> 16) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
}
