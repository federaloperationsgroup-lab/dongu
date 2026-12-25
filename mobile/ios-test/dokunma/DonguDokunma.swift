import XCTest

/// Gerçek parmak hareketiyle deneme (sanal iPhone): dokunma, sürükleme ve yazma XCTest'ten gelir; sayfanın durumu mobile/ios-test/kopru.js üzerinden okunur.
/// Yalnız deneme projesine eklenir (ios-proje.rb test); mağaza paketine girmez.
@MainActor
final class DonguDokunma: XCTestCase {
    private var oyun: XCUIApplication!
    private var hataNo = 0
    private var istenen = ""

    override func setUp() async throws {
        continueAfterFailure = true
        oyun = XCUIApplication(bundleIdentifier: "app.dongu.okey")
        oyun.launchArguments = ["-AppleLanguages", "(tr)", "-AppleLocale", "tr_TR"] // oyun Türkiye'de çıkıyor: Türkçe telefon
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
        var satir = (tamam ? "PASS" : "FAIL") + " dokunma: " + ad + (ek == nil ? "" : " :: " + String(describing: ek!).replacingOccurrences(of: "\n", with: " ").prefix(400))
        if !tamam { hataNo += 1; await resim("hata-\(hataNo)"); satir += " · son dokunuşlar: " + (((try? await sayfa("return (window.__DOK || []).slice(-6).join(' | ')")) as? String) ?? "-") + " · istenen \(istenen)" }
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
    private func dokun(_ sec: String) async throws { let v = try await yer(sec); istenen = sec + " \(Int(v.dx)),\(Int(v.dy))"; nokta(v).tap(); await dur(0.6) }
    private func surukle(_ a: CGVector, _ b: CGVector) async { nokta(a).press(forDuration: 0.08, thenDragTo: nokta(b), withVelocity: .slow, thenHoldForDuration: 0.15); await dur(0.8) }

    /// Bir bölüm yarıda kalırsa sebebi yazılır, sonraki bölüm yine denenir
    private func bolum(_ ad: String, _ govde: () async throws -> Void) async {
        do { try await govde() } catch { await kontrol(false, ad + ": yarıda kaldı", error.localizedDescription) }
    }

    func testParmaklaOyna() async throws {
        XCUIDevice.shared.orientation = .landscapeRight
        oyun.launch()
        await kontrol(await bekle("document.querySelector('#gGuest') && !document.querySelector('.login.wait')", 300), "giriş ekranı açıldı")
        let ekran = try await sayfa("window.__DOK = []; ['pointerdown', 'click', 'pointercancel'].forEach(function (n) { addEventListener(n, function (e) { window.__DOK.push(n + ' ' + Math.round(e.clientX) + ',' + Math.round(e.clientY) + ' ' + (e.target.id || e.target.className || e.target.tagName)); }, true); }); return innerWidth + 'x' + innerHeight")
        await kontrol(oyun.frame.width > oyun.frame.height, "yatay ekran", "uygulama \(oyun.frame.size), sayfa \(ekran ?? "")")
        await dur(1.5)

        await bolum("onay penceresi ve bağlantı") {
            try await dokun("#gRecover") // koşullar onaylanmadıysa önce onay penceresi açılır
            await kontrol(await bekle("document.querySelector('#cAdult')", 15), "düğmeye dokununca onay penceresi açıldı")
            try await sayfa("window.__IZI = 7")
            try await dokun("#overlay a[href*=\"/gizlilik\"]") // İngilizcede adresin sonunda #en var
            let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
            await kontrol(safari.wait(for: .runningForeground, timeout: 40), "gizlilik bağlantısı Safari'de açıldı"); await dur(3)
            await resim("d1-safari")
            oyun.activate(); _ = oyun.wait(for: .runningForeground, timeout: 30)
            await kontrol(await bekle("window.__IZI === 7 && document.querySelector('#cAdult')", 30), "oyuna dönünce pencere yerinde, sayfa yenilenmemiş")
            await dur(1); await resim("d2-donus")
            try await dokun("#cAdult")
            await kontrol(await bekle("document.querySelector('#cAdult').checked", 6), "onay kutusu işaretlendi")
            try await dokun("#cGo")
        }

        await bolum("klavye") { // yazı kutusu görünür kalır, klavye kapanınca sayfa yerine döner
            if !(await bekle("document.querySelector('#rvCode')", 12)) { try await dokun("#gRecover") }
            await kontrol(await bekle("document.querySelector('#rvCode')", 12), "Hesabımı geri yükle penceresi")
            let sahne0 = (try await sayfa("return Math.round(document.getElementById('stage').getBoundingClientRect().height)") as? NSNumber)?.intValue ?? 0
            try await dokun("#rvCode")
            let klavye = oyun.keyboards.firstMatch.waitForExistence(timeout: 15); await dur(1.2)
            for ad in ["Continue", "Sürdür", "Devam"] where oyun.buttons[ad].exists { oyun.buttons[ad].tap(); await dur(0.8) } // yeni cihazda klavyenin tanıtım kartı
            await resim("d3-klavye")
            let olcu = "var r = document.querySelector('#rvCode').getBoundingClientRect(), v = visualViewport, s = document.getElementById('stage').getBoundingClientRect(); return JSON.stringify({ ic: innerHeight, gorunen: Math.round(v.height), ust: Math.round(v.offsetTop), kutuUst: Math.round(r.top), kutuAlt: Math.round(r.bottom), kayma: Math.round(document.scrollingElement.scrollTop), sahne: Math.round(s.height), odak: (document.activeElement || {}).id || '' })"
            await kontrol(klavye, "kutuya dokununca klavye açıldı", try await sayfa(olcu))
            oyun.typeText("ABCDEF"); await dur(0.8)
            let yazi = try await sayfa("return document.querySelector('#rvCode').value.replace(/[^A-Z]/gi, '').toUpperCase()") as? String
            await kontrol(yazi == "ABCDEF", "klavyeyle yazılan kutuya geldi", yazi)
            await kontrol(await bekle("(function () { var r = document.querySelector('#rvCode').getBoundingClientRect(), v = visualViewport; return r.top >= v.offsetTop - 1 && r.bottom <= v.offsetTop + v.height + 1; })()", 4), "yazarken kutu klavyenin altında kalmıyor", try await sayfa(olcu))
            await kontrol(await bekle("Math.abs(document.getElementById('stage').getBoundingClientRect().height - \(sahne0)) < 2", 4), "klavye açıkken sahne küçülmüyor", "önce \(sahne0)")
            await resim("d4-yazi")
            try await sayfa("document.activeElement && document.activeElement.blur()"); await dur(2.5)
            await resim("d5-klavye-kapali")
            await kontrol(await bekle("visualViewport.offsetTop < 1 && document.scrollingElement.scrollTop < 1 && Math.abs(visualViewport.height - innerHeight) < 2 && innerHeight > 300", 6), "klavye kapanınca sayfa yerine döndü", try await sayfa(olcu))
            try await dokun("#rvNo")
        }

        await bolum("hesap ve lobi") {
            if !(await bekle("!document.querySelector('#overlay .card')", 4)) { try await sayfa("DonguApp.overlay(null)") }
            try await dokun("#gGuest")
            await kontrol(await bekle("document.querySelector('#wPlay')", 40), "misafir girişiyle hesap açıldı")
            try await dokun("#wPlay")
            await kontrol(await bekle("document.querySelector('#lbPlay')", 25), "lobi")
            await kontrol(await bekle("AO.sounds()[0] === AO.sounds()[1]", 25), "sesler hazır", try await sayfa("return AO.sounds().join('/')"))
            await dur(1); await resim("d6-lobi")
        }

        await bolum("parmakla kaydırma") {
            try await sayfa("AO.help('settings')"); await dur(1.2)
            let g = try await sayfa("return [innerWidth, innerHeight]") as? [NSNumber]; let w = g?[0].doubleValue ?? 874, h = g?[1].doubleValue ?? 402
            let kay = "Math.max.apply(null, [].map.call(document.querySelectorAll('#overlay, #overlay *'), function (e) { return e.scrollTop; }))"
            nokta(CGVector(dx: w * 0.4, dy: h * 0.78)).press(forDuration: 0.02, thenDragTo: nokta(CGVector(dx: w * 0.4, dy: h * 0.38)), withVelocity: .fast, thenHoldForDuration: 0); await dur(1.2)
            await kontrol(await bekle(kay + " > 20", 5), "ayarlar parmakla kayıyor", try await sayfa("return " + kay))
            await resim("d7-ayarlar")
            try await sayfa("DonguApp.overlay(null)")
        }

        await bolum("masa") { // çek, taşı yerinden oynat, sürükleyerek at
            try await dokun("#lbPlay")
            await kontrol(await bekle("document.querySelector('.tcard.bot')", 15), "masa seçimi"); await dur(1)
            try await dokun(".tcard.bot")
            await kontrol(await bekle("document.querySelector('#btnStart')", 30), "elin görevi"); await dur(1.5)
            try await dokun("#btnStart")
            if await bekle("document.querySelector('#prepBar button') && document.querySelector('#prepBar button').getBoundingClientRect().width > 0", 8) { try? await dokun("#prepBar button") }
            for _ in 0..<70 { // sıra bana gelene kadar; "alır mısın?" sorusuna Geç
                let d = (try? await sayfa("var g = AO.state(); if (!g) return 'yok'; if (g.phase === 'claim' && Okey.claimant(g) === 0) return 'soru'; return g.cp === 0 ? g.phase : 'bekle'")) as? String
                if d == "soru" { try? await dokun("#btnPass") } else if d == "pickup" { try? await dokun("#btnDraw") } else if d == "play" { break }
                await dur(1)
            }
            await kontrol(await bekle("AO.state().cp === 0 && AO.state().phase === 'play'", 6), "ÇEK düğmesiyle taş çekildi")
            await dur(1); await resim("d8-masa")
            let sira = "[].map.call(document.querySelectorAll('#rack .slot'), function (s) { var t = s.querySelector('.t'); return t ? t.dataset.id : '-'; }).join(' ')"
            let once = try await sayfa("return " + sira) as? String
            let b = try await sayfa("var t = document.querySelectorAll('#rack .t')[3].getBoundingClientRect(); return [t.left + t.width / 2, t.top + t.height / 2]") as? [NSNumber]
            await surukle(try await yer("#rack .t"), CGVector(dx: b?[0].doubleValue ?? 0, dy: b?[1].doubleValue ?? 0))
            let sonraki = try await sayfa("return " + sira) as? String
            await kontrol(once != nil && once != sonraki, "taş parmakla yer değiştirdi", "\(once ?? "") → \(sonraki ?? "")")
            let n = (try await sayfa("return AO.state().players[0].hand.length") as? NSNumber)?.intValue ?? 15
            await surukle(try await yer("#rack .t"), try await yer("#mydisc"))
            await kontrol(await bekle("AO.state().players[0].hand.length === \(n - 1)", 10), "taş sürüklenerek atıldı", try await sayfa("var g = AO.state(); return g.players[0].hand.length + ' taş, ' + g.phase + ', sıra ' + g.cp"))
            await dur(1); await resim("d9-atildi")
        }
        await kontrol(await bekle("visualViewport.scale === 1 && document.scrollingElement.scrollTop === 0", 4), "sayfa büyümedi, kaymadı")
        let hata = try await sayfa("return window.__GUNLUK.join(' | ')") as? String
        await kontrol((hata ?? "").isEmpty, "sayfa hatası yok", hata)
    }
}
