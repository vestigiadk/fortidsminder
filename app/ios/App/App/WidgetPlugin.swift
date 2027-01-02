import Capacitor
import WidgetKit

/// Giver widgetten det, den skal bruge: brugerens mærker fra siden og stederne fra serveren.
@objc(WidgetPlugin)
final class WidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "WidgetPlugin"
    let jsName = "Widget"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(#selector(mark(_:)), returnType: .promise)]

    private static let source = URL(string: "https://findfortiden.dk/api/v1/monuments.geojson")!
    private static let week: TimeInterval = 7 * 24 * 3600

    override func load() {
        refresh()
        NotificationCenter.default.addObserver(self, selector: #selector(refresh), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    /// Siden kalder den, når den åbnes, og når et mærke ændres.
    @objc func mark(_ call: CAPPluginCall) {
        guard let shelf = Shelf.shared else { call.reject("Appen mangler det fælles lager"); return }
        let ids = { (key: String) in Set((call.getArray(key) ?? []).compactMap { ($0 as? NSNumber)?.intValue }) }
        let marks = Marks(gemt: ids("gemt"), besoegt: ids("besoegt"))
        if marks != shelf.marks {
            shelf.marks = marks
            WidgetCenter.shared.reloadAllTimelines()
        }
        call.resolve()
    }

    /// Henter stederne én gang om ugen. Serveren får ikke at vide, hvor man er.
    @objc private func refresh() {
        guard let shelf = Shelf.shared, Date().timeIntervalSince(shelf.savedAt ?? .distantPast) > Self.week else { return }
        Task.detached {
            // Uden net prøver vi igen, næste gang appen åbnes.
            guard let (data, response) = try? await URLSession.shared.data(from: Self.source), (response as? HTTPURLResponse)?.statusCode == 200 else { return }
            do { try shelf.save(geojson: data) } catch { return }
            WidgetCenter.shared.reloadAllTimelines()
        }
    }
}
