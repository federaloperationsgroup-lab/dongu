# Döngü test takımı (v10.12 sonrası, 19 Ekim 2026'da yeniden yazıldı)

Ortam sıfırlanınca eski 52 dosyalık takım kayboldu; bu takım aynı kapsamı daha az dosyada, hepsi gerçek düğme/gerçek sunucu akışıyla kapsar.
Kaynak: `src/` (kök: app.js, app.html, venue.js, rig.js, engine.js, economy.js, en.js, i18n.js; `src/server/` sunucu; `src/tests/` bu klasör).

## Çalıştırma

    cd /home/claude/okey/tests
    sh run_all.sh            # hepsi sırayla → out/sonuc.log (+ out/<ad>.out)
    sh run_all.sh qa_engine  # tek test
    node kod_karsi.js        # yayından önce: GitHub'daki sürüme göre silinen/değişen kod (yorumlar sayılmaz; v10.23)

Gerekli: Playwright + Chromium ve `ws` (`NODE_PATH=/opt/npm-tools/node_modules:/opt/node-tools/node_modules`, run_all.sh ayarlar).
Sunucu testleri `../server` içinde kendi sunucusunu açar ve `server/data` dosyalarını siler → **aynı anda iki test turu çalıştırılmaz.**
Dosya modu testleri `web/test.html` (build.sh → wrap.sh sonrası) üzerinde koşar.

## Dosyalar

| Dosya | Kapsam | Kontrol |
|---|---|---|
| qa_lib.js / qa_srv.js | yardımcılar (Playwright, sunucu, WS istemci, yönetim işlemleri) | – |
| qa_engine.js | motor + ekonomi birim: 106 taş, deste, okey, 200 tam bot eli (taş sayımı), serialize, XP/seviye, lig tabanı, el ödülü, kıraathane yerleşimi | 18 |
| qa_journey.js | dosya modu kullanıcı yolculuğu: giriş → lobi → 12 gezinti → masalar → 1 el bot maçı gerçek düğmelerle → sonuç → yeniden → pencereler | 76 |
| qa_tutorial.js | 7 öğretici bölümü baştan sona, TR ve EN, her adım kendi koşuluyla (sürükleme olayları, per dizme, işleme/okey alma, skin paneli, mağaza). v10.19: sürücü rastgele ele dayanıklı (çift taş, satır sınırı, atılacak taş) | 19 |
| qa_screens.js | yasal onay akışı (gerçek sunucu), /gizlilik /kosullar /hesap-silme, mağaza satın alma/giyme/kalıcılık/yetersiz altın, Ayarlar (Skinler, dil canlı), EN ekran taraması masaüstü + telefon (taşma dahil) | 25 |
| qa_assets.js | katalog × 2 cinsiyet × 3 duruş katman dosyaları, 7 tam karakter + rig klasörleri, 224 mağaza denemesi, giriş/aksiyon skinleri, 13 tema, kıraathane sprite'ları, sw/manifest/mobil yapılandırma; mobil kabuk (Capacitor 8, ayar betiği, alfasız simge); v10.20: **mağaza eklentisi** (paket, gradle: Faturalandırma 8.0.0, Java sınıfı ve yöntem adları app.js ile aynı), reklam eklentisi yalnız `ads: true` iken kurulur, Android yedeklemesi kapalı | 14 |
| qa_online_rules.js | ham WS: misafir/yönetim, prefs.skins, Hızlı Katıl gizli botlar, bakış kuralları (P1/P3/P5), tokat 0,6 sn + bonus, Tos penceresi, /olcum | 24 |
| qa_online_ui.js | iki tarayıcı (telefon EN + masaüstü TR) + 2 bot: arkadaşlık kodla, DM çevrilmez, kıraathane kur/cephe/iç/dükkân/üretim/Keşfet, 1 el baştan sona, iki dilde sonuç, EN kalıntı taraması | 17 |
| qa_online_match.js | 6 el arkadaş odası gerçek hamlelerle; 2. elde sayfa yenileme → "Masaya dön" aynı koltuk; maç sonu ödül/XP; rövanş evet/evet → bekleme odası → aynı grupla yeni maç; maç ortasında çıkış → bot devralır; /olcum | 13 |
| qa_server_econ.js | Bronz masa: seviye kilidi, yetersiz altın, emanet, 3 gizli bot (zayıf), AFK → hükmen, emanet kapanışı; Usta kapalı; rövanş hayır; günlük ödül bir kez; /api/buy tx tekrarı; uygunsuz ad; şikâyet/yönetim/engel; davet; /api/lig; IAP webhook reddi | 28 |
| qa_skin_rig.js | v10.16: botlar (Ali/Ayşe/Mehmet) gardırop karakteri ve parçalı — koltuk, portre, profil kartı, çevrim içi oda; bakış (baş/gövde hedefe döner, süre boyunca tutulur, bitince beklemeye döner), tokat (kol savrulur, yiyenin başı savrulur), Zafer/Tos rig'de bütün resmi kaydırmaz; kendi skininde portre kırpımı genişler; hareket azaltma; masaüstü + telefon || 41 |
| qa_iap.js | v10.20 satın alma (ham HTTP + **sahte Google Play**: gerçek RSA imzalı hizmet hesabı isteği, ürün sorgusu, tüketme, iade listesi): ürün listesi ve mağaza durumu, satın alma belirteci doğrulama, sipariş bir kez işlenir (aynı anda gelen çift istek, yeniden gönderim), bekleyen / iptal / sahte belirteç, başka hesaba ait satın alma, deneme (sandbox) süzme, Başlangıç Paketi bir kez, sunucu tarafı tüketme, iade taraması (sayfalı; verilen kadar düşer, 0'ın altına inmez, iki kez düşmez), Google hatası / anahtar yok, istek sınırı, eski bildirim adresi kapalı, yönetim sayfası ve `/yonetim/iade-tara`, yeniden başlatma | 68 |
| qa_ebeveyn.js | v10.23 **ebeveyn kilidi ve sohbet anahtarı**: sunucu (şifre özeti sızmaz, mesaj ve arkadaşlık iki yönde kapanır, kurtarma kodu / hesap silme şifre ister, yanlış deneme sınırı, yönetim kaldırır, yeniden başlatmada durur), `SOHBET=0` (mesaj uçları kapalı, ötekiler çalışır, mesajlar silinmez), arayüz telefon ölçüsünde (kurma, uyuşmayan şifre, yönetme, değiştirme, kaldırma; TR + EN) |
| qa_iap_pg.js | satın alma modülü gerçek PostgreSQL 16 üzerinde (`pg_local.sh` yerel küme açar; yoksa ATLANIR): eski tabloya `alt` sütunu, kimlik / ikinci kimlik (belirteç özeti), aynı ana düşen iki ayrı sipariş ikisi de verilir (v10.20), aynı anda 8 istek, iade, bir kerelik paket | 32 |
| qa_recovery.js | v10.18 hesap kurtarma kodu (sunucu): üretim, biçim, geri yükleme, yanlış/bozuk kod, deneme sınırı, kodu yenile (yeni anahtar), kod görünümde/indirilen veride sızmaz, silinen hesap | 24 |
| qa_native.js | **mağaza uygulaması benzetimi** (sahte Capacitor + kendi mağaza eklentimizin sahtesi `DonguStore` + sahte Google Play, gerçek sunucu). v10.20: mağaza fiyatları, satın alma → sunucu doğrular → altın → eklenti tüketir, hesap etiketi, vazgeçme / hata / bağlantı yok / "zaten sahipsin", onay bekleyen ödeme (sonradan onaylanınca dinleyiciyle işlenir), açılışta yarım kalan satın almanın kurtarılması, geri yükle, mağazası kapalı paket (`store: false`), iPhone'da mağaza kapalı (Apple doğrulaması henüz yok); Başlangıç Paketi teklifi; ödüllü reklam (v10.19 sahte AdMob eklentisi; v10.20'de paket reklamsız: reklam ayarı olmayan pakette düğme yok); web: teklif yok, kurtarma kodu; İngilizce | 94 |
| qa_ads.js | v10.19 ödüllü reklam (sunucu): ekonomi kuralı (40 altın, günde 5, UTC günü, 60 sn bekleme), durum sorgusu, uygulama bildirimi yolu (tek kullanımlık kod, erken/başkasının/yanlış kod, çift dokunma, iki oturum), Google sunucu doğrulaması (gerçek ECDSA imzası, oynanmış/başka anahtar/bozuk/imzasız/eski bildirim, tekrar, anahtar yenilenmesi ve sahte isteklerde liste çekme sınırı, günlük sınır, anahtar listesi alınamazsa 503), /durum özeti ve geçersiz bildirim sayacı, ADS_OFF, uygulama kökenlerine erişim izni | 47 |
| pkg_smoke.sh | pkg/ paketi: zip parçaları, require, sunucu açılışı, /durum, /api/guest, katalog | 17 |
| sunucu_smoke.sh | v10.20 **Türkiye sunucusu takımı** (`sunucu/`; sahte systemctl/caddy/sudo + yerel PostgreSQL, sistem dosyalarına dokunmaz): veri taşıma (vazgeçme, yanlış / ulaşılamayan adres, tablo tablo satır ve içerik karşılaştırması, sayaçlar, eski veritabanı sırasında değişirse yakalanır ve sunucu başlatılmaz, ikinci kez çalıştırma koruması), yedek (saklama süresi, hata), kendiliğinden güncelleme (yeni sürüm, yalnız kaynak değişimi, açılmayan sürümde geri dönüş ve yeniden denememe, erişim kesintisi, `--zorla`, `--betikler`, eşzamanlı çalıştırma), ayar (değer gösterilmez, geçersiz girişler), alan adı (Caddy ayarı, asıl ad yönlendirmesi), Google anahtarı (yerleştirme, dört hata durumu, ekrana sır yazılmaz), durum özeti, **veritabanı zorunluluğu** (gerçek sunucu kodu `DB_REQUIRED=1` ile: veritabanına ulaşılamazsa dosya deposuna geçmeden kapanır; tanımlı değilken eski davranış); v10.23 **yasal bağlantı kaydı**: gerçek sunucu kodu (alanlar, kimlik yalnız doğrulanmış istekte, mesaj / anahtar / sorgu yazılmaz, canlı bağlantı, yoğun istek toplanır, tanımsızken hiçbir şey yazılmaz) ve `dongu-kayit` (gece kapatma, özet zinciri, zaman damgası, değişikliği yakalama, bir yıl sonra silme, arama) | 67 |

## Uygulama benzetimi (qa_native.js)
Sayfa betiklerinden önce `window.Capacitor` (isNativePlatform → true) ve `window.DONGU_CONFIG = { server: 'http://127.0.0.1:PORT', store: true }` verilir; istemci `NATIVE` dalına girer ama sunucu olarak deneme sunucusunu kullanır (`CFG.server`, varsayılan https://dongu.app). v10.20: sahte `DonguStore` eklentisi (`getProducts`, `purchase`, `pending`, `finish`, `purchases` olayı) satın almayı sahte Google Play'e yazar; istemci belirteci `/api/iap/sync` ile sunucuya gönderir, sunucu sahte Google'a sorup hesaba işler ve tüketilecek belirteçleri döndürür. Gerçek mağaza ödemesi, gerçek Google ve gerçek telefon denenmez; eklentinin Java kodu yalnız GitHub derlemesinde derlenir.

## Sunucu takımı (sunucu_smoke.sh)
`sunucu/bin` komutları `DONGU_*` ortam değişkenleriyle deneme klasörüne yönlendirilir; `systemctl`, `caddy`, `sudo`, `ufw` sahtedir (çağrılar kaydedilir, `dongu` hizmeti yerine küçük bir sahte sunucu açılır). PostgreSQL gerçektir (`pg_local.sh`). `kur.sh` bu testte yalnız sözdizimi ve sabit satırlarıyla denetlenir; baştan sona çalışması 23 Kasım 2026'da Ubuntu 24.04 üzerinde benzetimle bir kez denendi (bkz. `sunucu/README.md`). Gerçek paket kurulumu, systemd, Caddy/HTTPS/WebSocket ve güvenlik duvarı ancak gerçek sunucuda görülür.

## Bilinen tasarım gerçekleri (test beklentileri buna göre)
- Onay penceresi yalnız gerçek sunucuda sorulur (K134); dosya modunda yok.
- Sayfa yenilenince giriş ekranı gelir; "Misafir Girişi" aynı hesabı sürdürür, lobide "Kaldığın çevrim içi maça dön" çubuğu çıkar.
- Arkadaş odası maçları lige sayılmaz (lig yalnız Hızlı Katıl); rövanş evet/evet arkadaş odasında bekleme odasına döner, kurucu yeniden başlatır.
- Tamamen AFK oynanan el "ödül dışı: bağlantı/katılım yetersiz" (K14); bu yüzden ödül testleri gerçek hamleyle yapılır.
- Sahip olunan ürüne /api/buy `already` döner (hata değil), altın değişmez.
- Masadaki "Al / Geç" süresi canlıda 8 sn; AFK oyuncuya her hakta bu kadar beklenir. Testte `CLAIM_MS` ile kısaltılır (qa_server_econ), yoksa uzun bir el 3 dakikayı aşabilir.
- Öğretici eli yarı rastgeledir (yalnız görev taşları garanti): sürücü ıstakayı `window.__qaLayout` ile dizer (perler 1. satır, kalanlar 2. satır) — `AO.setRack` düz diziyle çağrılırsa per satır sınırında bölünebilir.
