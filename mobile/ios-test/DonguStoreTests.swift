import StoreKit
import StoreKitTest
import WebKit
import XCTest

/// App Store satın almasının uygulamadaki tarafı (DonguStorePlugin.swift), Apple'ın Xcode içindeki deneme mağazasında (StoreKitTest) sınanır.
/// Test uygulamanın içinde çalışır; eklenti, oyunun kullandığı yoldan (sayfanın JavaScript'i → Capacitor) çağrılır. Gerçek para ve gerçek hesap yoktur.
@MainActor
final class DonguStoreTests: XCTestCase {
    private var session: SKTestSession!
    private var web: WKWebView!
    private let ids = ["altin_kucuk", "altin_orta", "altin_buyuk", "altin_dev", "baslangic"]

    override func setUp() async throws {
        continueAfterFailure = true
        session = try SKTestSession(configurationFileNamed: "Dongu")
        session.resetToDefaultState()
        session.disableDialogs = true
        session.clearTransactions()
        session.storefront = "TUR"
        session.locale = Locale(identifier: "tr_TR")
        web = try await findWeb()
    }

    override func tearDown() async throws {
        session?.clearTransactions()
    }

    private func findWeb() async throws -> WKWebView {
        for _ in 0..<120 {
            let views = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.compactMap { $0.rootViewController?.view }
            for v in views { if let w = search(v), try await ready(w) { return w } }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        throw XCTSkip("oyunun sayfası açılmadı")
    }

    private func search(_ v: UIView) -> WKWebView? {
        if let w = v as? WKWebView { return w }
        for s in v.subviews { if let w = search(s) { return w } }
        return nil
    }

    private func ready(_ w: WKWebView) async throws -> Bool {
        let r = try? await w.callAsyncJavaScript("return !!(window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.DonguStore && window.AO)", arguments: [:], in: nil, contentWorld: .page)
        return (r as? Bool) == true
    }

    /// Eklentiyi oyunun yaptığı gibi çağırır. Yanıt: ["ok": …] ya da ["code": …, "message": …]
    private func call(_ name: String, _ args: [String: Any]) async throws -> [String: Any] {
        let js = "try { const r = await Capacitor.Plugins.DonguStore[ad](girdi); return JSON.stringify({ ok: r === undefined ? {} : r }); } catch (e) { return JSON.stringify({ code: String(e && e.code), message: String(e && e.message) }); }"
        let out = try await web.callAsyncJavaScript(js, arguments: ["ad": name, "girdi": args], in: nil, contentWorld: .page) as? String ?? "{}"
        return try JSONSerialization.jsonObject(with: Data(out.utf8)) as? [String: Any] ?? [:]
    }

    private func list(_ r: [String: Any], _ key: String) -> [[String: Any]] { ((r["ok"] as? [String: Any])?[key] as? [[String: Any]]) ?? [] }

    func test1_urunler() async throws {
        let r = try await call("getProducts", ["ids": ids + ["olmayan_urun"]])
        let p = list(r, "products")
        XCTAssertEqual(Set(p.compactMap { $0["id"] as? String }), Set(ids), "beş ürün gelmeli: \(r)")
        let kucuk = p.first { $0["id"] as? String == "altin_kucuk" }
        XCTAssertEqual(kucuk?["currency"] as? String, "TRY")
        XCTAssertEqual((kucuk?["micros"] as? NSNumber)?.int64Value, 49_990_000)
        XCTAssertTrue((kucuk?["price"] as? String ?? "").contains("49,99"), "fiyat yazısı: \(kucuk?["price"] ?? "yok")")
        print("DENEME urunler: \(p.map { "\($0["id"] ?? "") \($0["price"] ?? "")" }.joined(separator: " · "))")
    }

    func test2_satinAl_bekleyen_bitir_yenidenAl() async throws {
        let r = try await call("purchase", ["id": "altin_kucuk"])
        let b = list(r, "purchases")
        XCTAssertEqual(b.count, 1, "satın alma sonucu: \(r)")
        XCTAssertEqual(b.first?["id"] as? String, "altin_kucuk")
        XCTAssertEqual(b.first?["state"] as? String, "purchased")
        let token = b.first?["token"] as? String ?? ""
        XCTAssertEqual(token.split(separator: ".").count, 3, "imzalı kayıt üç parçalı olmalı")
        var bekleyen = list(try await call("pending", [:]), "purchases")
        XCTAssertEqual(bekleyen.count, 1, "sunucu 'bitir' demeden kayıt bekleyende durmalı")
        // Apple kaydı her okumada yeniden imzalar (belirteç metni değişir); sunucu da oyun da işlem numarasına bakar
        XCTAssertEqual(bekleyen.first?["orderId"] as? String, b.first?["orderId"] as? String)
        XCTAssertEqual((bekleyen.first?["token"] as? String ?? "").split(separator: ".").count, 3)
        let f = try await call("finish", ["token": token])
        XCTAssertNotNil(f["ok"], "bitir: \(f)")
        bekleyen = list(try await call("pending", [:]), "purchases")
        XCTAssertEqual(bekleyen.count, 0, "bitirilen kayıt bekleyende kalmamalı")
        let r2 = try await call("purchase", ["id": "altin_kucuk"])
        XCTAssertEqual(list(r2, "purchases").count, 1, "tüketilen ürün yeniden alınabilmeli: \(r2)")
        XCTAssertNotEqual(list(r2, "purchases").first?["orderId"] as? String, b.first?["orderId"] as? String)
    }

    func test3_hatalar() async throws {
        let yok = try await call("purchase", ["id": "olmayan_urun"])
        XCTAssertEqual(yok["code"] as? String, "unavailable", "\(yok)")
        let bos = try await call("purchase", [:])
        XCTAssertEqual(bos["code"] as? String, "bad_args", "\(bos)")
        let bozuk = try await call("finish", ["token": "a.b"])
        XCTAssertEqual(bozuk["code"] as? String, "bad_args", "\(bozuk)")
        if #available(iOS 17.0, *) {
            try await session.setSimulatedError(.generic(.userCancelled), forAPI: .purchase)
            let vaz = try await call("purchase", ["id": "altin_orta"])
            XCTAssertEqual(vaz["code"] as? String, "cancelled", "\(vaz)")
            try await session.setSimulatedError(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .purchase)
            let ag = try await call("purchase", ["id": "altin_orta"])
            XCTAssertEqual(ag["code"] as? String, "network", "\(ag)")
            try await session.setSimulatedError(nil, forAPI: .purchase)
        }
    }

    func test4_ailedenOnayBekleyenOdeme() async throws {
        _ = try await web.callAsyncJavaScript("window.__olay = []; Capacitor.Plugins.DonguStore.addListener('purchases', (e) => { window.__olay.push(e); }); return 1", arguments: [:], in: nil, contentWorld: .page)
        session.askToBuyEnabled = true
        let r = try await call("purchase", ["id": "altin_buyuk"])
        XCTAssertEqual(list(r, "purchases").first?["state"] as? String, "pending", "\(r)")
        let t = try XCTUnwrap(session.allTransactions().first { $0.pendingAskToBuyConfirmation })
        try session.approveAskToBuyTransaction(identifier: t.identifier)
        var n = 0
        for _ in 0..<40 where n == 0 {
            try await Task.sleep(nanoseconds: 250_000_000)
            n = (try await web.callAsyncJavaScript("return window.__olay.length", arguments: [:], in: nil, contentWorld: .page) as? NSNumber)?.intValue ?? 0
        }
        XCTAssertGreaterThan(n, 0, "onaylanan ödeme 'purchases' olayıyla gelmeli")
        session.askToBuyEnabled = false
    }

    func test5_iadeEdilenKayitOyunaVerilmez() async throws {
        let r = try await call("purchase", ["id": "altin_dev"])
        let token = list(r, "purchases").first?["token"] as? String ?? ""
        _ = try await call("finish", ["token": token])
        let t = try XCTUnwrap(session.allTransactions().first { $0.productIdentifier == "altin_dev" })
        try session.refundTransaction(identifier: t.identifier)
        try await Task.sleep(nanoseconds: 1_500_000_000)
        let bekleyen = list(try await call("pending", [:]), "purchases")
        XCTAssertFalse(bekleyen.contains { $0["id"] as? String == "altin_dev" }, "iade edilen kayıt yeniden verilmemeli: \(bekleyen)")
    }

    func test6_yedekVeEkran() async throws {
        let dir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("WebKit", isDirectory: true)
        let v = try dir.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(v.isExcludedFromBackup, true, "oyun kayıtlarının klasörü yedekten çıkarılmış olmalı")
        let altlar = (try? FileManager.default.subpathsOfDirectory(atPath: dir.path)) ?? []
        XCTAssertTrue(altlar.contains { $0.lowercased().contains("localstorage") }, "sayfanın deposu bu klasörün içinde olmalı: \(altlar.prefix(12))")
        let kok = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.compactMap { $0.rootViewController }.first)
        XCTAssertTrue(String(describing: type(of: kok)).contains("DonguEkran"), "ana ekran kendi sınıfımız olmalı: \(type(of: kok))")
        XCTAssertEqual(kok.preferredScreenEdgesDeferringSystemGestures, .all)
        XCTAssertTrue(kok.prefersStatusBarHidden || kok.view.window?.windowScene?.statusBarManager?.isStatusBarHidden == true, "durum çubuğu gizli olmalı")
        XCTAssertNotNil(Bundle.main.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"), "gizlilik bildirimi pakette olmalı")
        print("DENEME depo: \(altlar.filter { $0.lowercased().contains("localstorage") }.prefix(3))")
    }
}
