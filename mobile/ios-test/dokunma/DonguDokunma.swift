import XCTest

/// Gerçek parmak hareketiyle deneme (sanal iPhone): dokunma, sürükleme ve yazma XCTest'ten gelir; sayfanın durumu mobile/ios-test/kopru.js üzerinden okunur.
/// Yalnız deneme projesine eklenir (ios-proje.rb test); mağaza paketine girmez.
@MainActor
final class DonguDokunma: XCTestCase {
    private var oyun: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = true
        oyun = XCUIApplication(bundleIdentifier: "app.dongu.okey")
    }

    private func iste(_ yol: String, _ govde: String, _ sn: TimeInterval) async throws -> Any? {
        var r = URLRequest(url: URL(string: "http://127.0.0.1:9778/" + yol)!)
        r.httpMethod = "POST"; r.httpBody = Data(govde.utf8); r.timeoutInterval = sn
        let (d, _) = try await URLSession.shared.data(for: r)
        let o = try JSONSerialization.jsonObject(with: d) as? [String: Any]
        guard o?["ok"] as? Bool == true else { throw NSError(domain: "sayfa", code: 1, userInfo: [NSLocalizedDescriptionKey: String(describing: o?["v"] ?? "cevap yok")]) }
        return o?["v"]
    }
    @discardableResult private func sayfa(_ kod: String) async throws -> Any? { try await iste("js", kod, 40) }
    private func resim(_ ad: String) async { _ = try? await iste("resim", ad, 70) }
    private func dur(_ sn: Double) async { try? await Task.sleep(nanoseconds: UInt64(sn * 1_000_000_000)) }

    private func bekle(_ kosul: String, _ sn: TimeInterval) async -> Bool {
        let son = Date().addingTimeInterval(sn)
        while Date() < son { if let v = try? await sayfa("return !!(" + kosul + ")"), v as? Bool == true { return true }; await dur(0.4) }
        return false
    }
    private func kontrol(_ tamam: Bool, _ ad: String, _ ek: Any? = nil) async {
        let satir = (tamam ? "PASS" : "FAIL") + " dokunma: " + ad + (ek == nil ? "" : " :: " + String(describing: ek!).replacingOccurrences(of: "\n", with: " ").prefix(400))
        print(satir); _ = try? await iste("yaz", satir, 10)
        XCTAssertTrue(tamam, ad)
    }
    /// Öğenin ekrandaki ortası (sayfa birimi = nokta)
    private func yer(_ sec: String) async throws -> CGVector {
        let kod = "var e = document.querySelector(" + tirnak(sec) + "); if (!e) return null; var r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]"
        guard let v = try await sayfa(kod) as? [NSNumber], v.count == 2 else { throw NSError(domain: "sayfa", code: 2, userInfo: [NSLocalizedDescriptionKey: "öğe yok: " + sec]) }
        return CGVector(dx: v[0].doubleValue, dy: v[1].doubleValue)
    }
    private func tirnak(_ s: String) -> String { "'" + s.replacingOccurrences(of: "'", with: "\\'") + "'" }
    private func nokta(_ v: CGVector) -> XCUICoordinate { oyun.coordinate(withNormalizedOffset: .zero).withOffset(v) }
    private func dokun(_ sec: String) async throws { let v = try await yer(sec); nokta(v).tap(); await dur(0.5) }
    private func surukle(_ a: CGVector, _ b: CGVector) async { nokta(a).press(forDuration: 0.08, thenDragTo: nokta(b), withVelocity: .slow, thenHoldForDuration: 0.15); await dur(0.8) }

    func testParmaklaOyna() async throws {
        XCUIDevice.shared.orientation = .landscapeRight
        oyun.launch()
        await kontrol(await bekle("document.querySelector('#gGuest')", 150), "giriş ekranı açıldı")
        let ekran = try await sayfa("return [innerWidth, innerHeight]")
        await kontrol(oyun.frame.width > oyun.frame.height, "yatay ekran", "uygulama \(oyun.frame.size), sayfa \(ekran ?? "")")

        // 1) Yazı kutusu ve klavye: kutu görünür kalır, klavye kapanınca sayfa yerine döner
        try await dokun("#gRecover")
        await kontrol(await bekle("document.querySelector('#rvCode')", 12), "Hesabımı geri yükle penceresi")
        try await dokun("#rvCode")
        let klavye = oyun.keyboards.firstMatch.waitForExistence(timeout: 15); await dur(1)
        await resim("d1-klavye")
        let olcu = "var r = document.querySelector('#rvCode').getBoundingClientRect(), v = visualViewport; return { ic: innerHeight, gorunen: Math.round(v.height), ust: Math.round(v.offsetTop), kutuUst: Math.round(r.top), kutuAlt: Math.round(r.bottom), kayma: Math.round(document.scrollingElement.scrollTop), odak: (document.activeElement || {}).id || '' }"
        let k1 = try await sayfa(olcu)
        await kontrol(klavye, "kutuya dokununca klavye açıldı", k1)
        oyun.typeText("ABCDEF"); await dur(0.8)
        let yazi = try await sayfa("return document.querySelector('#rvCode').value.replace(/[^A-Z]/gi, '').toUpperCase()") as? String
        await kontrol(yazi == "ABCDEF", "klavyeyle yazılan kutuya geldi", yazi)
        await kontrol(await bekle("(function () { var r = document.querySelector('#rvCode').getBoundingClientRect(), v = visualViewport; return r.top >= v.offsetTop - 1 && r.bottom <= v.offsetTop + v.height + 1; })()", 4), "yazarken kutu klavyenin altında kalmıyor", try await sayfa(olcu))
        await resim("d2-yazi")
        try await sayfa("document.activeElement && document.activeElement.blur()"); await dur(2)
        await resim("d3-klavye-kapali")
        let sonra = "var v = visualViewport, s = document.getElementById('stage').getBoundingClientRect(); return { ic: innerHeight, gorunen: Math.round(v.height), ust: Math.round(v.offsetTop), kayma: Math.round(document.scrollingElement.scrollTop), olcek: v.scale, sahneAlt: Math.round(s.bottom) }"
        await kontrol(await bekle("visualViewport.offsetTop < 1 && document.scrollingElement.scrollTop < 1 && Math.abs(visualViewport.height - innerHeight) < 2 && innerHeight > 300", 6), "klavye kapanınca sayfa yerine döndü", try await sayfa(sonra))
        try await dokun("#rvNo")

        // 2) Yasal bağlantı Safari'de açılır, dönünce pencere yerindedir
        try await dokun("#gGuest")
        await kontrol(await bekle("document.querySelector('#cAdult')", 12), "onay penceresi")
        try await sayfa("window.__IZI = 7")
        try await dokun("#overlay a[href$=\"gizlilik\"]")
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        await kontrol(safari.wait(for: .runningForeground, timeout: 40), "gizlilik bağlantısı Safari'de açıldı"); await dur(3)
        await resim("d4-safari")
        oyun.activate(); _ = oyun.wait(for: .runningForeground, timeout: 30)
        await kontrol(await bekle("window.__IZI === 7 && document.querySelector('#cAdult')", 30), "oyuna dönünce pencere yerinde, sayfa yenilenmemiş")

        // 3) Hesap ve lobi
        try await dokun("#cAdult")
        await kontrol(await bekle("document.querySelector('#cAdult').checked", 5), "onay kutusu işaretlendi")
        try await dokun("#cGo")
        await kontrol(await bekle("document.querySelector('#wPlay')", 30), "hesap açıldı")
        try await dokun("#wPlay")
        await kontrol(await bekle("document.querySelector('#lbPlay')", 20), "lobi")
        await kontrol(await bekle("AO.sounds()[0] === AO.sounds()[1]", 20), "sesler hazır", try await sayfa("return AO.sounds()"))

        // 4) Pencere parmakla kayar
        try await sayfa("AO.help('settings')"); await dur(1)
        let g = try await sayfa("return [innerWidth, innerHeight]") as? [NSNumber]; let w = g?[0].doubleValue ?? 874, h = g?[1].doubleValue ?? 402
        let kay = "Math.max.apply(null, [].map.call(document.querySelectorAll('#overlay, #overlay *'), function (e) { return e.scrollTop; }))"
        nokta(CGVector(dx: w * 0.4, dy: h * 0.75)).press(forDuration: 0.02, thenDragTo: nokta(CGVector(dx: w * 0.4, dy: h * 0.35)), withVelocity: .fast, thenHoldForDuration: 0); await dur(1)
        await kontrol(await bekle(kay + " > 20", 4), "ayarlar parmakla kayıyor", try await sayfa("return " + kay))
        try await sayfa("DonguApp.overlay(null)")

        // 5) Masa: çek, taşı yerinden oynat, sürükleyerek at
        try await dokun("#lbPlay")
        await kontrol(await bekle("document.querySelector('.tcard.bot')", 12), "masa seçimi")
        try await dokun(".tcard.bot")
        await kontrol(await bekle("document.querySelector('#btnStart')", 25), "elin görevi"); await dur(1)
        try await dokun("#btnStart")
        if await bekle("getComputedStyle(document.querySelector('#prepBar')).display !== 'none' && document.querySelector('#prepBar button')", 6) { try? await dokun("#prepBar button") }
        var tur = 0
        while tur < 60 { // sıra bana gelene kadar; "alır mısın?" sorusuna Geç
            tur += 1
            let d = try? await sayfa("var g = AO.state(); if (!g) return 'yok'; if (g.phase === 'claim' && Okey.claimant(g) === 0) return 'soru'; return g.cp === 0 ? g.phase : 'bekle'") as? String
            if d == "soru" { try? await dokun("#btnPass") } else if d == "pickup" { try? await dokun("#btnDraw") } else if d == "play" { break }
            await dur(1)
        }
        await kontrol(await bekle("AO.state().cp === 0 && AO.state().phase === 'play'", 5), "ÇEK düğmesiyle taş çekildi")
        await resim("d5-masa")
        let sira = "[].map.call(document.querySelectorAll('#rack .slot'), function (s) { var t = s.querySelector('.t'); return t ? t.dataset.id : '-'; }).join(' ')"
        let once = try await sayfa("return " + sira) as? String
        let a = try await yer("#rack .t"), b = try await sayfa("var t = document.querySelectorAll('#rack .t')[3].getBoundingClientRect(); return [t.left + t.width / 2, t.top + t.height / 2]") as? [NSNumber]
        await surukle(a, CGVector(dx: b?[0].doubleValue ?? 0, dy: b?[1].doubleValue ?? 0))
        let sonraki = try await sayfa("return " + sira) as? String
        await kontrol(once != sonraki && once != nil, "taş parmakla yer değiştirdi", "\(once ?? "") → \(sonraki ?? "")")
        let n = try await sayfa("return AO.state().players[0].hand.length") as? NSNumber
        await surukle(try await yer("#rack .t"), try await yer("#mydisc"))
        await kontrol(await bekle("AO.state().players[0].hand.length === \((n?.intValue ?? 15) - 1)", 8), "taş sürüklenerek atıldı", try await sayfa("var g = AO.state(); return [g.players[0].hand.length, g.phase, g.cp]"))
        await resim("d6-atildi")
        await kontrol(await bekle("visualViewport.scale === 1 && document.scrollingElement.scrollTop === 0", 3), "sayfa büyümedi, kaymadı")
        let hata = try await sayfa("return window.__GUNLUK") as? [String]
        await kontrol((hata ?? []).isEmpty, "sayfa hatası yok", hata)
    }
}
