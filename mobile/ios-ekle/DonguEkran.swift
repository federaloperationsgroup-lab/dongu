import Capacitor
import UIKit

/// Uygulamanın ana ekranı (v10.28).
/// Istaka ekranın altında durur: taş sürüklerken iPhone'un "ana ekrana dön" ve bildirim çekme hareketleri oyunu bölmesin diye
/// kenarlardaki sistem hareketleri bir kez geciktirilir. İlk kaydırma oyuna, ardından gelen ikincisi sisteme gider (Apple'ın oyunlara önerdiği yol).
class DonguEkran: CAPBridgeViewController {
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
}
