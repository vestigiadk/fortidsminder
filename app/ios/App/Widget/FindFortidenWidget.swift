import AppIntents
import CoreLocation
import SwiftUI
import WidgetKit

@main
struct FindFortidenWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "nearby", intent: NearbyIntent.self, provider: Nearby()) { entry in
            NearbyContainer(entry: entry)
        }
        .configurationDisplayName("I nærheden")
        .description("De nærmeste steder, du ikke har besøgt.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

private struct NearbyContainer: View {
    let entry: NearbyEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        NearbyView(entry: entry, family: family)
            .containerBackground(.background, for: .widget)
            .widgetURL(url)
    }
    private var url: URL {
        // I den mellemstore har hvert sted sit eget link. Uden for dem åbner appen bare.
        if case .places(let places) = entry.content, family != .systemMedium { return places[0].url }
        return URL(string: "findfortiden:///")!
    }
}

enum NearbyChoice: String, AppEnum {
    case worth, all, saved
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Steder"
    static let caseDisplayRepresentations: [NearbyChoice: DisplayRepresentation] = [
        .worth: "Værd at besøge", .all: "Alle steder", .saved: "Mine gemte",
    ]
}

struct NearbyIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "I nærheden"
    static let description = IntentDescription("Vælg, hvilke steder widgetten viser.")
    @Parameter(title: "Vis", default: .worth) var choice: NearbyChoice
}

struct Nearby: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> NearbyEntry { .example }

    func snapshot(for intent: NearbyIntent, in context: Context) async -> NearbyEntry {
        context.isPreview ? .example : await entry(intent)
    }

    /// Telefonen henter selv en ny, når man har flyttet sig et godt stykke. Ellers prøver vi igen om en halv time.
    func timeline(for intent: NearbyIntent, in context: Context) async -> Timeline<NearbyEntry> {
        Timeline(entries: [await entry(intent)], policy: .after(.now + 30 * 60))
    }

    private func entry(_ intent: NearbyIntent) async -> NearbyEntry {
        let say = { (text: String) in NearbyEntry(date: .now, content: .message(text)) }
        guard let shelf = Shelf.shared, shelf.savedAt != nil else { return say("Åbn Find Fortiden for at hente stederne.") }
        let found = await Locator.find()
        if let found { shelf.seen = Shelf.Seen(lat: found.coordinate.latitude, lon: found.coordinate.longitude, time: .now) }
        guard let seen = shelf.seen else {
            return say(await Locator.allowed ? "Din placering kunne ikke findes lige nu." : "Tryk på »I nærheden« i appen, og giv lov til at bruge din placering.")
        }
        let here = CLLocationCoordinate2D(latitude: seen.lat, longitude: seen.lon)
        guard let places = shelf.nearest(3, to: here, choice: Choice(rawValue: intent.choice.rawValue) ?? .worth) else { return say("Åbn Find Fortiden for at hente stederne.") }
        guard let first = places.first else { return say(intent.choice == .saved ? "Du har ingen gemte steder, du mangler at besøge." : "Du har besøgt alle stederne.") }
        if first.distance > 100_000 { return say("Der er ingen steder i nærheden. Guiden dækker Danmark.") }
        return NearbyEntry(date: .now, content: .places(places), seen: found == nil ? seen.time : nil)
    }
}

/// Finder placeringen én gang. Widgets får den kun, hvis brugeren har givet lov, og kun kort efter at man har set dem.
@MainActor
private final class Locator: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var answer: CheckedContinuation<CLLocation?, Never>?

    static var allowed: Bool { CLLocationManager().isAuthorizedForWidgetUpdates }

    static func find() async -> CLLocation? {
        let locator = Locator()
        guard locator.manager.isAuthorizedForWidgetUpdates else { return nil }
        if let recent = locator.manager.location, -recent.timestamp.timeIntervalSinceNow < 120 { return recent }
        return await withCheckedContinuation { answer in
            locator.answer = answer
            locator.manager.delegate = locator
            locator.manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
            locator.manager.requestLocation()
            // Holder også fast i locator, til der er svaret.
            Task { try? await Task.sleep(for: .seconds(8)); locator.finish(nil) }
        }
    }

    private func finish(_ location: CLLocation?) {
        answer?.resume(returning: location)
        answer = nil
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let last = locations.last
        Task { @MainActor in finish(last) }
    }
    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in finish(nil) }
    }
}
