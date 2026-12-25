import Capacitor
import Foundation
import StoreKit
import UIKit

/// Döngü mağaza eklentisi, iPhone tarafı (v10.27): App Store'a doğrudan bağlanır (StoreKit 2); aracı hizmet yoktur.
/// Android'deki DonguStorePlugin.java ile aynı adlar ve yanıt biçimi: getProducts, purchase, pending, finish, saveText, review; olay: "purchases".
/// Belirteç (token) = App Store'un imzaladığı satın alma kaydı (JWS). Altını bu eklenti vermez: kayıt sunucuya gider, sunucu Apple'ın imzasını denetleyip hesaba işler,
/// "bitir" deyince kayıt burada kapatılır (ürün yeniden alınabilir). Kapatılmayan kayıt sonraki açılışta pending() ile yeniden gelir; ödeme kaybolmaz.
/// Apple'a oyuncu kimliği verilmez (K244; appAccountToken kullanılmaz). Google ile giriş iPhone'da yoktur.
/// Hata kodları: cancelled, unavailable, billing_unavailable, network, busy, bad_args, store_error, write_error.
@objc(DonguStorePlugin)
public class DonguStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DonguStorePlugin"
    public let jsName = "DonguStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pending", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "review", returnType: CAPPluginReturnPromise)
    ]

    private var updates: Task<Void, Never>?
    private var buying = false // yalnız ana iş parçacığında okunur ve yazılır
    private var saveCall: CAPPluginCall?
    private var saveFile: URL?

    override public func load() {
        keepOutOfBackup()
        NotificationCenter.default.addObserver(self, selector: #selector(keepOutOfBackup), name: UIApplication.didEnterBackgroundNotification, object: nil)
        // Ödeme penceresi dışında gelen satın almalar (onay bekleyen ödemenin onaylanması, yarıda kalan işlem)
        updates = Task.detached { [weak self] in
            for await result in Transaction.updates {
                guard let item = Self.item(result) else { continue }
                self?.notifyListeners("purchases", data: ["purchases": [item]])
            }
        }
    }

    deinit { updates?.cancel() }

    /// v10.28: hesap anahtarı ve oyun kayıtları (sayfanın deposu: Library/WebKit) iCloud ve bilgisayar yedeğine girmez; Android'deki allowBackup="false" ile aynı kural.
    /// Klasör yeniden oluşturulabildiği için işaret her açılışta ve arka plana geçişte yenilenir.
    @objc private func keepOutOfBackup() {
        guard var dir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first?.appendingPathComponent("WebKit", isDirectory: true) else { return }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
    }

    /// Kaydı oyunun beklediği biçime çevirir. İmzayı cihaz doğrulayamadıysa da yollanır: son sözü sunucu söyler.
    /// İade edilmiş kayıt oyuna verilmez, burada kapatılır.
    private static func item(_ result: VerificationResult<Transaction>) -> [String: Any]? {
        let t = result.unsafePayloadValue
        if t.revocationDate != nil {
            Task { await t.finish() }
            return nil
        }
        return ["id": t.productID, "token": result.jwsRepresentation, "state": "purchased", "orderId": String(t.id), "time": t.purchaseDate.timeIntervalSince1970 * 1000]
    }

    private static func code(_ error: Error) -> String {
        if let e = error as? StoreKitError {
            switch e {
            case .userCancelled: return "cancelled"
            case .networkError: return "network"
            case .notAvailableInStorefront: return "unavailable"
            default: return "store_error"
            }
        }
        if let e = error as? Product.PurchaseError {
            switch e {
            case .productUnavailable: return "unavailable"
            case .purchaseNotAllowed: return "billing_unavailable"
            default: return "store_error"
            }
        }
        return (error as NSError).domain == NSURLErrorDomain ? "network" : "store_error"
    }

    @objc func getProducts(_ call: CAPPluginCall) {
        let ids = (call.getArray("ids") ?? []).compactMap { $0 as? String }.filter { !$0.isEmpty }
        if ids.isEmpty {
            call.resolve(["products": []])
            return
        }
        Task {
            do {
                let list = try await Product.products(for: ids)
                call.resolve(["products": list.map { p -> [String: Any] in
                    let micros = NSDecimalNumber(decimal: p.price * 1_000_000).int64Value
                    return ["id": p.id, "title": p.displayName, "price": p.displayPrice, "micros": micros, "currency": p.priceFormatStyle.currencyCode]
                }])
            } catch {
                call.reject("App Store: " + error.localizedDescription, Self.code(error))
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        if id.isEmpty {
            call.reject("id gerekli", "bad_args")
            return
        }
        Task { @MainActor in
            if self.buying {
                call.reject("Süren bir satın alma var", "busy")
                return
            }
            self.buying = true
            defer { self.buying = false }
            do {
                guard AppStore.canMakePayments else {
                    call.reject("Bu cihazda satın alma kapalı", "billing_unavailable")
                    return
                }
                guard let product = try await Product.products(for: [id]).first else {
                    call.reject("Ürün bulunamadı: " + id, "unavailable")
                    return
                }
                switch try await product.purchase() {
                case .success(let result):
                    if let item = Self.item(result) {
                        call.resolve(["purchases": [item]])
                    } else {
                        call.reject("Satın alma iade edilmiş", "store_error")
                    }
                case .pending: // aile onayı ya da banka onayı bekliyor: onaylanınca "purchases" olayı gelir
                    call.resolve(["purchases": [["id": id, "token": "", "state": "pending"]]])
                case .userCancelled:
                    call.reject("Vazgeçildi", "cancelled")
                @unknown default:
                    call.reject("Bilinmeyen sonuç", "store_error")
                }
            } catch {
                call.reject("App Store: " + error.localizedDescription, Self.code(error))
            }
        }
    }

    @objc func pending(_ call: CAPPluginCall) {
        Task {
            var out: [[String: Any]] = []
            for await result in Transaction.unfinished {
                if let item = Self.item(result) { out.append(item) }
            }
            call.resolve(["purchases": out])
        }
    }

    /// Sunucu hesaba işledikten sonra kaydı App Store'da kapatır.
    @objc func finish(_ call: CAPPluginCall) {
        guard let token = call.getString("token"), let id = Self.transactionId(token) else {
            call.reject("token okunamadı", "bad_args")
            return
        }
        Task {
            for await result in Transaction.unfinished where result.unsafePayloadValue.id == id {
                await result.unsafePayloadValue.finish()
            }
            call.resolve()
        }
    }

    /// İmzalı kaydın içindeki işlem numarası (yalnız hangi kaydın kapatılacağını bulmak için okunur).
    private static func transactionId(_ jws: String) -> UInt64? {
        let parts = jws.split(separator: ".")
        guard parts.count == 3 else { return nil }
        var s = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while s.count % 4 != 0 { s += "=" }
        guard let data = Data(base64Encoded: s), let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        if let text = j["transactionId"] as? String { return UInt64(text) }
        return (j["transactionId"] as? NSNumber)?.uint64Value
    }

    /// Metni oyuncunun seçtiği yere dosya olarak kaydeder (iPhone'un kendi Dosyalar penceresi).
    @objc func saveText(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        if text.isEmpty {
            call.reject("metin yok", "bad_args")
            return
        }
        let name = (call.getString("name") ?? "dongu.txt").replacingOccurrences(of: "/", with: "-")
        DispatchQueue.main.async {
            guard let view = self.bridge?.viewController, self.saveCall == nil else {
                call.reject("Dosya penceresi açılamadı", "unavailable")
                return
            }
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
            do {
                try text.write(to: file, atomically: true, encoding: .utf8)
            } catch {
                call.reject("Dosya yazılamadı", "write_error")
                return
            }
            self.saveCall = call
            self.saveFile = file
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            view.present(picker, animated: true)
        }
    }

    fileprivate func saveDone(_ ok: Bool) {
        if let f = saveFile { try? FileManager.default.removeItem(at: f) }
        let call = saveCall
        saveCall = nil
        saveFile = nil
        if ok { call?.resolve() } else { call?.reject("Vazgeçildi", "cancelled") }
    }

    /// App Store'un kendi puan penceresi; gösterip göstermemeye Apple karar verir.
    @objc func review(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let scene = self.bridge?.viewController?.view.window?.windowScene {
                if #available(iOS 16.0, *) { AppStore.requestReview(in: scene) } else { SKStoreReviewController.requestReview(in: scene) }
            }
            call.resolve()
        }
    }
}

// Dosya penceresinin yanıtları ayrı bir uzantıdadır: Apple bu yanıtları ana iş parçacığına bağlar; sınıfın geri kalanı (mağaza kayıtlarını dinleyen iş) bağlı değildir.
extension DonguStorePlugin: UIDocumentPickerDelegate {
    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { saveDone(true) }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { saveDone(false) }
}
