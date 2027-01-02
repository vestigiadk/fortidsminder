import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        GuideViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

final class GuideViewController: CAPBridgeViewController {
    private static weak var current: GuideViewController?
    /// Et tryk på widgetten kan starte appen, så adressen kommer, før siden er klar.
    private static var waiting: URL?

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WidgetPlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        Self.current = self
        if let url = Self.waiting { Self.waiting = nil; webView?.load(URLRequest(url: url)) }
    }

    /// Åbner et sted fra widgetten. Svarer false, hvis adressen ikke er widgettens.
    static func open(_ url: URL) -> Bool {
        guard url.scheme == "findfortiden" else { return false }
        // Uden et sted skal appen bare frem, som man forlod den.
        guard url.path.hasPrefix("/fortidsminde/"), let id = Int(url.lastPathComponent) else { return true }
        let page = URL(string: "https://findfortiden.dk/fortidsminde/\(id)")!
        if let web = current?.webView { web.load(URLRequest(url: page)) } else { waiting = page }
        return true
    }
}
