import CoreLocation
import Foundation

/// Et sted, som widgetten viser det.
struct Place: Equatable {
    let id: Int
    let name: String
    let type: String
    let period: String
    let distance: CLLocationDistance

    /// »Rundhøj, oldtid«. Perioden mangler, når den ikke siger noget.
    var summary: String {
        let period = period.replacingOccurrences(of: ", uspecificeret", with: "")
        return period.isEmpty || period == "Udateret" || type == "Kirkebygning" ? type : "\(type), \(period.lowercased())"
    }

    /// Samme afrunding som formatDistance i frontend/src/geo.ts.
    var away: String {
        if distance < 950 { return "\(max(10, Int((distance / 10).rounded()) * 10)) m" }
        let km = distance / 1000
        return "\(km.formatted(.number.precision(.fractionLength(km < 9.95 ? 0...1 : 0...0)).locale(Locale(identifier: "da_DK")))) km"
    }

    /// Åbnes af App.swift. Kun appens egne widgets bruger adressen, så den er ikke anmeldt i Info.plist.
    var url: URL { URL(string: "findfortiden:///fortidsminde/\(id)")! }
}

/// Brugerens mærker fra siden, se frontend/src/widget.ts.
struct Marks: Codable, Equatable {
    var gemt: Set<Int> = []
    var besoegt: Set<Int> = []
}

enum Choice: String { case worth, all, saved }

/// Det, appen og widgetten deler. Alt bliver på telefonen.
struct Shelf {
    static let group = "group.dk.vestigia.findfortiden"
    let folder: URL

    /// Findes ikke, hvis appen er signeret uden det fælles lager.
    static var shared: Shelf? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group).map(Shelf.init)
    }

    private var places: URL { folder.appendingPathComponent("steder.tsv") }
    private var marksFile: URL { folder.appendingPathComponent("maerker.json") }
    private var seenFile: URL { folder.appendingPathComponent("placering.json") }

    var marks: Marks {
        get { read(marksFile) ?? Marks() }
        nonmutating set { write(newValue, to: marksFile) }
    }

    /// Den seneste placering, widgetten fik. Bruges, når telefonen ikke vil give en ny.
    struct Seen: Codable { let lat, lon: Double; let time: Date }
    var seen: Seen? {
        get { read(seenFile) }
        nonmutating set { write(newValue, to: seenFile) }
    }

    private func read<T: Decodable>(_ file: URL) -> T? {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }
    private func write<T: Encodable>(_ value: T, to file: URL) {
        try? JSONEncoder().encode(value).write(to: file, options: .atomic)
    }

    // MARK: Stederne

    /// Svaret fra /api/v1/monuments.geojson. Kun det, widgetten bruger.
    private struct Points: Decodable {
        struct Feature: Decodable {
            struct Properties: Decodable { let id: Int; let name, type, period: String; let group: Int?; let attraction: String?; let sign: Bool? }
            struct Geometry: Decodable { let coordinates: [Double] }
            let properties: Properties
            let geometry: Geometry
        }
        let features: [Feature]
    }

    /// Gemmer stederne med ét på hver linje. En widget har for lidt hukommelse til at læse hele svaret fra serveren.
    func save(geojson: Data, at time: Date = Date()) throws {
        let clean = { (text: String) in text.components(separatedBy: .controlCharacters).joined(separator: " ") }
        var text = "\(Int(time.timeIntervalSince1970))\n"
        for f in try JSONDecoder().decode(Points.self, from: geojson).features where f.geometry.coordinates.count >= 2 {
            let p = f.properties
            let worth = p.attraction != nil || p.sign == true
            text += "\(f.geometry.coordinates[1])\t\(f.geometry.coordinates[0])\t\(p.id)\t\(worth ? 1 : 0)\t\(p.group ?? p.id)\t\(clean(p.name))\t\(clean(p.type))\t\(clean(p.period))\n"
        }
        try Data(text.utf8).write(to: places, options: .atomic)
    }

    /// Hvornår stederne er hentet. Står på den første linje.
    var savedAt: Date? {
        guard let file = try? FileHandle(forReadingFrom: places) else { return nil }
        defer { try? file.close() }
        guard let start = try? file.read(upToCount: 20), let line = String(decoding: start, as: UTF8.self).split(separator: "\n").first else { return nil }
        return Double(line).map(Date.init(timeIntervalSince1970:))
    }

    /// De nærmeste steder, man ikke har besøgt. Naboer med samme navn tæller som ét. nil betyder, at stederne ikke er hentet.
    func nearest(_ count: Int, to here: CLLocationCoordinate2D, choice: Choice) -> [Place]? {
        guard let data = try? Data(contentsOf: places, options: .mappedIfSafe) else { return nil }
        let marks = marks
        var best: [Int: (distance: Double, line: Range<Int>)] = [:]
        var visited = Set<Int>()
        // Nøjagtigt nok til at finde de nærmeste, og meget hurtigere end CLLocation.distance.
        let east = cos(here.latitude * .pi / 180)
        data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
            var start = bytes.firstIndex(of: 10).map { $0 + 1 } ?? bytes.count
            while start < bytes.count {
                let end = bytes[start...].firstIndex(of: 10) ?? bytes.count
                defer { start = end + 1 }
                let fields = String(decoding: bytes[start..<end], as: UTF8.self).split(separator: "\t", maxSplits: 5)
                guard fields.count == 6, let lat = Double(fields[0]), let lon = Double(fields[1]), let id = Int(fields[2]), let group = Int(fields[4]) else { continue }
                if marks.besoegt.contains(id) { visited.insert(group) }
                switch choice {
                case .all: break
                case .worth: if fields[3] != "1" { continue }
                case .saved: if !marks.gemt.contains(id) { continue }
                }
                let distance = 111_195 * hypot(lat - here.latitude, (lon - here.longitude) * east)
                if distance < best[group]?.distance ?? .infinity { best[group] = (distance, start..<end) }
            }
        }
        return best.filter { !visited.contains($0.key) }.values.sorted { $0.distance < $1.distance }.prefix(count).compactMap { found in
            let fields = String(decoding: data[found.line], as: UTF8.self).split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
            guard fields.count == 8, let id = Int(fields[2]), let lat = Double(fields[0]), let lon = Double(fields[1]) else { return nil }
            let distance = CLLocation(latitude: lat, longitude: lon).distance(from: CLLocation(latitude: here.latitude, longitude: here.longitude))
            return Place(id: id, name: fields[5], type: fields[6], period: fields[7], distance: distance)
        }
    }
}
