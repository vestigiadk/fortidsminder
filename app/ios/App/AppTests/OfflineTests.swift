import WebKit
import XCTest

/// Prøver appen mod findfortiden.dk. GitHub spærrer for siden mellem de to prøver, se .github/workflows/app.yml.
/// Siden styres med JavaScript og uden kort, for simulatorens grafik går ned på GitHubs maskiner, når kortet tegnes.
@MainActor
final class OfflineTests: XCTestCase {
    private let monument = "Paaskjær Stenhus"

    func testGemmerEtSted() async throws {
        // Lige efter start kan simulatoren være så langsom, at første kald til siden udløber. Så prøver vi igen som en bruger.
        // Prøven uden net må ikke gøre det samme, for der skal appen åbne i første forsøg.
        let page = try await openWithoutMap(retry: true)
        let id = try await page.callAsyncJavaScript("""
            const all = await (await fetch('/api/v1/monuments.geojson')).json();
            return all.features.find((f) => f.properties.name === name).id;
            """, arguments: ["name": monument], in: nil, contentWorld: .page)
        // Siden skal kunne spørge appen om placeringen. Ellers spørger browseren én gang til.
        try await wait(page, "return !!(await Capacitor.Plugins.Geolocation.checkPermissions()).location")
        // Siden skal kunne give widgetten mærkerne, og appen skal have adgang til det fælles lager. Siden selv gør det, når den åbnes.
        try await wait(page, "await Capacitor.Plugins.Widget.mark({ gemt: [1], besoegt: [] }); return true")
        page.load(URLRequest(url: URL(string: "https://findfortiden.dk/fortidsminde/\(try XCTUnwrap(id))")!))
        try await wait(page, "return document.querySelector('article h1')?.textContent === name")
        try await wait(page, click("button", "textContent === 'Gem'"))
        try await wait(page, """
            return !!(await navigator.serviceWorker.getRegistration())?.active && !!(await caches.match('/'))
              && (await caches.has('gemte-1')) && (await (await caches.open('gemte-1')).keys()).length === 1;
            """)
        // Giv WebKit tid til at skrive det til disken, før appen lukkes.
        try await Task.sleep(for: .seconds(10))
        await picture(page, "1-gemt")
    }

    func testLaeserStedetUdenNet() async throws {
        let page = try await openWithoutMap(retry: false)
        try await wait(page, click("button", "textContent.startsWith('Gemt')"))
        try await wait(page, click("a", "textContent.includes(name)"))
        try await wait(page, "return document.querySelector('article h1')?.textContent === name")
        let reached = try await page.callAsyncJavaScript("return fetch('/healthz').then(() => true, () => false)", contentWorld: .page)
        XCTAssertEqual(reached as? Bool, false, "Der er stadig forbindelse til findfortiden.dk")
        await picture(page, "2-uden-net")
    }

    private func click(_ tag: String, _ condition: String) -> String {
        "const found = [...document.querySelectorAll('\(tag)')].find((e) => e.\(condition)); found?.click(); return !!found"
    }

    /// Venter, til appen selv har åbnet findfortiden.dk, og henter så siden igen uden kort.
    private func openWithoutMap(retry: Bool) async throws -> WKWebView {
        let page = try await webView()
        page.configuration.userContentController.addUserScript(WKUserScript(source: """
            window.withoutMap = true;
            const getContext = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
              return type.startsWith('webgl') ? null : getContext.call(this, type, ...rest);
            };
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let opened = "return location.protocol === 'https:' && !!document.querySelector('#root > *');"
        try await wait(page, retry ? "if (location.protocol === 'capacitor:') document.querySelector('a').click(); \(opened)" : opened, every: retry ? 30 : 1)
        // Den gamle side bliver stående, mens den nye hentes, og skal kunne kendes fra den.
        try await wait(page, "return window.beforeReload = true")
        page.load(URLRequest(url: URL(string: "https://findfortiden.dk/")!))
        try await wait(page, "return !window.beforeReload && !!window.withoutMap && location.protocol === 'https:' && !!document.querySelector('input')")
        return page
    }

    private func webView() async throws -> WKWebView {
        func find(_ view: UIView) -> WKWebView? {
            (view as? WKWebView) ?? view.subviews.lazy.compactMap(find).first
        }
        for _ in 0..<120 {
            let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
            if let found = windows.lazy.compactMap({ find($0) }).first { return found }
            try await Task.sleep(for: .seconds(1))
        }
        throw Failure("Appen viser ingen webside")
    }

    /// Venter, til koden svarer true. Mens siden skifter, fejler den, og så prøver vi igen.
    private func wait(_ page: WKWebView, _ code: String, every seconds: Int = 1) async throws {
        var last = ""
        for _ in 0..<(240 / seconds) {
            do {
                if try await page.callAsyncJavaScript(code, arguments: ["name": monument], in: nil, contentWorld: .page) as? Bool == true { return }
                last = "svarede nej"
            } catch { last = "\(error)" }
            try await Task.sleep(for: .seconds(seconds))
        }
        await picture(page, "fejl")
        let text = try? await page.evaluateJavaScript("location.href + ' ' + document.body.innerText") as? String
        throw Failure("Ventede forgæves på: \(code)\n\(last)\n\(text ?? "")")
    }

    private func picture(_ page: WKWebView, _ name: String) async {
        guard let image = try? await page.takeSnapshot(configuration: nil) else { return }
        let shot = XCTAttachment(image: image)
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}

private struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}
