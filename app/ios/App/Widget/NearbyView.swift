import SwiftUI
import WidgetKit

struct NearbyEntry: TimelineEntry {
    enum Content { case places([Place]), message(String) }
    let date: Date
    let content: Content
    /// Hvornår placeringen er fra, hvis telefonen ikke ville give en ny.
    var seen: Date?

    static let example = NearbyEntry(date: .now, content: .places([
        Place(id: 97611, name: "Mysselhøi", type: "Rundhøj", period: "Oldtid, uspecificeret", distance: 1342),
        Place(id: 97198, name: "Kornerup", type: "Skibssætning", period: "Vikingetid", distance: 1436),
        Place(id: 97608, name: "Harald Hildetands Høi", type: "Langhøj", period: "Stenalder", distance: 1557),
    ]))
}

struct NearbyView: View {
    let entry: NearbyEntry
    let family: WidgetFamily

    var body: some View {
        switch entry.content {
        case .message(let text):
            Text(text).font(family == .accessoryRectangular ? .caption : .subheadline).minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        case .places(let places):
            switch family {
            case .accessoryRectangular: lockScreen(places[0])
            case .systemSmall: small(places[0])
            default: medium(places)
            }
        }
    }

    /// Placeringen er fra et andet tidspunkt, så afstandene passer måske ikke længere.
    private var stale: String? {
        entry.seen.map { Calendar.current.isDate($0, inSameDayAs: entry.date) ? "Kl. \($0.formatted(.dateTime.hour().minute().locale(danish)))" : $0.formatted(.dateTime.day().month().locale(danish)) }
    }
    private var danish: Locale { Locale(identifier: "da_DK") }

    private func lockScreen(_ place: Place) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(place.name).font(.headline).widgetAccentable()
            Text(place.summary)
            Text([place.away + " væk", stale?.lowercased()].compactMap { $0 }.joined(separator: ", "))
        }
        .font(.subheadline).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
    }

    private func small(_ place: Place) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .top) {
                Badge(place: place, size: 36)
                Spacer()
                if let stale { Text(stale).font(.caption2).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 4)
            Text(place.name).font(.headline).lineLimit(2).minimumScaleFactor(0.8)
            Text(place.summary).font(.caption).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
            Text(place.away).font(.title3.bold())
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func medium(_ places: [Place]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("I nærheden").fontWeight(.bold)
                Spacer()
                if let stale { Text(stale).foregroundStyle(.secondary) }
            }
            .font(.caption)
            ForEach(places, id: \.id) { place in
                Link(destination: place.url) {
                    HStack(spacing: 10) {
                        Badge(place: place, size: 30)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(place.name).font(.subheadline.weight(.semibold))
                            Text(place.summary).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 4)
                        Text(place.away).font(.subheadline.bold()).layoutPriority(1)
                    }
                    .lineLimit(1).frame(maxHeight: .infinity).contentShape(Rectangle())
                    .accessibilityElement(children: .combine)
                }
            }
            if places.count < 3 { Spacer(minLength: 0) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// Ikonet i periodens farve. Farver telefonen selv widgetten, ville cirklen blive en klat, så dér står ikonet alene.
private struct Badge: View {
    let place: Place
    let size: CGFloat
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        let full = mode == .fullColor
        Glyph(type: place.type).frame(width: size * (full ? 0.6 : 0.8), height: size * (full ? 0.6 : 0.8))
            .foregroundStyle(full ? Color.white : Color.primary)
            .frame(width: size, height: size)
            .background { if full { Circle().fill(periodColor(place.period)) } }
            .widgetAccentable()
            .accessibilityHidden(true)
    }
}
