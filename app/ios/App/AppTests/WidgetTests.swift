import CoreLocation
import SwiftUI
import WidgetKit
import XCTest

final class WidgetTests: XCTestCase {
    private var shelf: Shelf!
    private let here = CLLocationCoordinate2D(latitude: 55.6, longitude: 12)

    override func setUpWithError() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        shelf = Shelf(folder: folder)
        let place = { (id: Int, lat: Double, more: String) in
            #"{"type":"Feature","id":\#(id),"properties":{"id":\#(id),"name":"Sted\t\#(id)","type":"Rundhøj","period":"Stenalder"\#(more)},"geometry":{"type":"Point","coordinates":[12,\#(lat)]}}"#
        }
        let features = [place(1, 55.601, ""), place(2, 55.602, #","sign":true,"group":9"#), place(3, 55.603, #","sign":true,"group":9"#), place(4, 55.62, #","attraction":"national""#), place(5, 55.7, "")]
        try shelf.save(geojson: Data(#"{"type":"FeatureCollection","features":[\#(features.joined(separator: ","))]}"#.utf8), at: Date(timeIntervalSince1970: 1_800_000_000))
    }

    private func ids(_ choice: Choice) -> [Int]? { shelf.nearest(3, to: here, choice: choice)?.map(\.id) }

    func testNaermesteFoerst() throws {
        XCTAssertEqual(ids(.all), [1, 2, 4], "Naboer med samme navn tæller som ét")
        XCTAssertEqual(ids(.worth), [2, 4])
        XCTAssertEqual(ids(.saved), [])
        let first = try XCTUnwrap(shelf.nearest(1, to: here, choice: .all)?.first)
        XCTAssertEqual(first.name, "Sted 1")
        XCTAssertEqual(first.away, "110 m")
        XCTAssertEqual(first.summary, "Rundhøj, stenalder")
        XCTAssertEqual(shelf.savedAt, Date(timeIntervalSince1970: 1_800_000_000))
        XCTAssertNil(Shelf(folder: shelf.folder.appendingPathComponent("tom")).nearest(1, to: here, choice: .all))
    }

    func testBesoegteSkjules() {
        shelf.marks = Marks(gemt: [3, 5], besoegt: [1])
        XCTAssertEqual(ids(.all), [2, 4, 5])
        XCTAssertEqual(ids(.saved), [3, 5])
        shelf.marks = Marks(besoegt: [3])
        XCTAssertEqual(ids(.worth), [4], "Har man besøgt én af naboerne, vises de andre heller ikke")
    }

    func testAfstande() {
        let away = { Place(id: 1, name: "", type: "", period: "", distance: $0).away }
        XCTAssertEqual([3, 944, 960, 1342, 9940, 12_600].map(away), ["10 m", "940 m", "1 km", "1,3 km", "9,9 km", "13 km"])
    }

    /// Tegner widgetten, så den kan ses på skærmbillederne fra GitHub.
    @MainActor
    func testUdseende() throws {
        let stale = NearbyEntry(date: .now, content: NearbyEntry.example.content, seen: .now)
        let message = NearbyEntry(date: .now, content: .message("Tryk på »I nærheden« i appen, og giv lov til at bruge din placering."))
        let types = ["Runesten", "Dysse", "Skåltegn", "Bautasten", "Kirkebygning", "Borg/Voldsted", "Milepæl/-sten", "Genforeningssten", "Bro", "Fyr", "Mølle", "Havn og søfart"]
        for scheme in [ColorScheme.light, .dark] {
            for (name, entry) in [("frisk", NearbyEntry.example), ("gammel", stale), ("besked", message)] {
                for (family, size) in [(WidgetFamily.systemSmall, CGSize(width: 158, height: 158)), (.systemMedium, CGSize(width: 338, height: 158)), (.accessoryRectangular, CGSize(width: 172, height: 76))] {
                    let inset: CGFloat = family == .accessoryRectangular ? 4 : 16
                    try draw("\(name)-\(family)-\(scheme)", NearbyView(entry: entry, family: family).padding(inset).frame(width: size.width, height: size.height), scheme)
                }
            }
        }
        try draw("ikoner", HStack { ForEach(types, id: \.self) { Glyph(type: $0).frame(width: 32, height: 32) } }.padding(), .light)
    }

    @MainActor
    private func draw(_ name: String, _ view: some View, _ scheme: ColorScheme) throws {
        let renderer = ImageRenderer(content: view.background(scheme == .dark ? Color.black : .white).environment(\.colorScheme, scheme))
        renderer.scale = 3
        let shot = XCTAttachment(image: try XCTUnwrap(renderer.uiImage))
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
