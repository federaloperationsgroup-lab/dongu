# Döngü — mağaza uygulaması (Android + iOS)

Oyun bir web uygulamasıdır; mağaza sürümleri **Capacitor** ile paketlenir: web dosyaları (public.zip + assets.zip) uygulamanın içine konur,
sunucu olarak `https://dongu.app` kullanılır (app.js `NATIVE` dalı: `SERVER_ORIGIN`, `wss://dongu.app`, sunucuda CORS izni yalnız uygulama kökenlerine).

- Uygulama kimliği: `app.dongu.okey` (Android package / iOS bundle id). Ad: Döngü. Yalnız yatay, tam ekran.
- Sürüm: `prepare-www.sh` index.html'deki `VERSION`'ı okur → `version.txt` (10.02) ve `versioncode.txt` (1002).
- Yerel projeler (android/, ios/) depoda **tutulmaz**; GitHub Actions her derlemede `npx cap add` ile üretip `patch-native.sh` ile ayarlar.
- Simgeler/açılış: `assets/icon.png` (v10.19: alfasız RGB — App Store alfa kanallı simgeyi kabul etmez), `icon-foreground.png`, `icon-background.png`, `splash.png` → `@capacitor/assets`.
- **v10.19: Capacitor 8** (Node 22, Android derleme/hedef API 36 — Google Play 31 Ağustos 2026'dan beri yeni uygulamada bunu ister —, en düşük Android 7 / API 24, iOS 15+). iOS projesi CocoaPods ile üretilir (`npx cap add ios --packagemanager CocoaPods`).
- **Eklentiler (v10.20):** `dongu-store` (satın alma; kendi yerel eklentimiz, `plugins/dongu-store`: Android'de Google Play Faturalandırma Kitaplığı 8, iPhone'da StoreKit 2; RevenueCat yok), `@capacitor/app`, `status-bar`, `splash-screen`. `@capacitor-community/admob` (ödüllü reklam) yalnız `app-config.json` → `"ads": true` iken `optional-plugins.sh` ile kurulur; ilk sürümde `ads: false` (pakette reklam yazılımı yok).
- **Ayar özeti:** `app-config.json` → `store` (satın alma açık/kapalı), `ads` (reklam açık/kapalı), `admob` (reklam kimlikleri; yalnız `ads: true` iken kullanılır). `prepare-www.sh` hangi hizmetin açık olduğunu kimlik değeri göstermeden ekrana yazar.
- **Yedekleme:** `patch-native.sh` Android bulut yedeklemesini kapatır (`allowBackup="false"`).

## Reklam (AdMob) ayarı — `app-config.json` → `admob` (yalnız `"ads": true` iken geçerli)
| Alan | Ne | Nereden |
|---|---|---|
| `appIdAndroid`, `appIdIos` | AdMob **uygulama** kimliği (`ca-app-pub-…~…`) | AdMob → Uygulamalar → uygulama → Uygulama ayarları |
| `rewardedAndroid`, `rewardedIos` | **Ödüllü reklam birimi** kimliği (`ca-app-pub-…/…`) | AdMob → uygulama → Reklam birimleri → Ödüllü |
| `test` | `true`: deneme reklamı ("Test Ad"; gelir yok, hesap riski yok). `false`: gerçek reklam | mağazaya çıkarken `false` |

Depodaki değerler Google'ın herkese açık **deneme** kimlikleridir. Bu kimlikler gizli değildir (uygulamanın içinde zaten görünür).
`patch-native.sh` uygulama kimliğini AndroidManifest'e (`com.google.android.gms.ads.APPLICATION_ID`) ve Info.plist'e (`GADApplicationIdentifier` + `SKAdNetworkItems`, liste `skadnetwork.txt`) yazar; kimlik yoksa deneme kimliği yazılır (eklenti kuruluyken kimlik olmazsa uygulama açılışta kapanır).
Reklam birimi boşsa oyunda "Altın Kazan" düğmesi çıkmaz. Gerçek reklama geçerken sunucuda `ADS_SSV=1` yapılır ve AdMob'da ödüllü reklam biriminin "Sunucu tarafı doğrulama" adresine `https://dongu.app/api/ads/ssv` yazılır (ayrıntı: kök `README.md`, "Ödüllü reklam").
Android'de reklam SDK'sı `AD_ID` iznini ekler → Play Console'da "Reklam kimliği" beyanı ve "Reklam içerir: Evet". iOS'ta izleme izni (ATT) istenmez; reklamlar kişiselleştirilmemiş istenir.
Yatay kilit: `android:appCategory="game"` + `PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY` (Android 16, tablet / katlanır ekran).

## Derleme (GitHub Actions)
- `.github/workflows/android.yml`: debug APK (telefona doğrudan kurulur) + imzasız release AAB (Play için jarsigner ile imzalanır).
- **İmzalı paket (v10.26.1):** GitHub deposunun gizli ayarlarında yükleme anahtarı tanımlıysa aynı iş akışı, imzasız AAB'yi `imzala.sh` ile imzalar ve `play-paketi` sürüm sayfasına koyar (`dongu-release-<sürüm>.aab` + `imza-bilgisi.txt`: sürüm, kod, paket özeti, anahtarın geçerlilik tarihi, sertifika parmak izleri, paketten okunan izinler). Tanımlı değilse adım atlanır. Gizli ayarlar (Settings → Secrets and variables → Actions): `IMZA_ANAHTARI_BASE64` (anahtar dosyasının base64 metni), `IMZA_SIFRESI` (dosyanın şifresi); gerekirse `IMZA_ANAHTAR_SIFRESI` (anahtarın şifresi dosyanınkinden farklıysa) ve `IMZA_TAKMA_AD` (dosyada birden çok anahtar varsa). Anahtar ve şifre depoya, günlüğe ya da sohbete yazılmaz; değerleri ekip girer. Deneme: `bash tests/qa_imza.sh` (gerçek anahtar kullanmaz).
- **Paketin içinden okuma (v10.26.1):** `paket-bilgisi.py <paket.aab>` paketin birleşmiş bildirimini okur (paket adı, sürüm, sürüm kodu, en düşük ve hedef Android API, `allowBackup`, izinlerin tam listesi). Dışarıdan araç indirmez. İş akışında iki yerde çalışır: her derlemede imzasız paketin özeti `build-info.txt` dosyasına yazılır; imzalı paket yayımlanmadan önce sürüm kodu ve paket adı sınanır (uyuşmazsa derleme kırılır, paket `play-paketi` sayfasına konmaz). Gizli ayarlar yalnız imzalama adımına verilir; o adımda dışarıdan hiçbir şey indirilmez.
- **Google Play'in anahtar kuralı:** imza anahtarının geçerliliği 22 Ekim 2033'ten sonra bitmelidir; `imzala.sh` daha erken biten anahtarla imzalamaz.
- `debug-test.keystore` (v10.08): **yalnız test APK'sının** sabit imzası (standart debug anahtarı, şifre `android`; mağaza/yükleme anahtarı DEĞİL). Her derleme aynı anahtarla imzalanır → yeni APK eskisinin üstüne kurulur, oyun hesabı silinmez. Sabit indirme adresi: `https://github.com/federaloperationsgroup-lab/dongu/releases/download/android-latest/dongu.apk`.
- `.github/workflows/ios.yml` (v10.28): iki iş vardır; ikisi de aşağıdaki "iPhone ve iPad" bölümünde.

## iPhone ve iPad (v10.28)

Mağaza paketi GitHub'daki Mac'te üretilir (`macos-15`, Xcode 26; App Store en az iOS 26 SDK ister). Bilgisayarda Mac gerekmez.

**`magaza` işi** — `main`'e gönderimde (`mobile/**` ya da iş akışı değişince) ve elle:
1. `npx cap add ios` → `patch-native.sh ios` (yatay kilit, tam ekran, tr / en, `ITSAppUsesNonExemptEncryption=false`, sürüm ve yapı numarası `1028.<derleme no>`, `SceneDelegate` → `DonguEkran`) → `ios-proje.rb` (bizim Swift dosyası ve `PrivacyInfo.xcprivacy` projeye eklenir).
2. İmzasız arşiv. `ios-paket-bilgisi.py` arşivin içini okur: paket adı, sürüm, yapı numarası, iPhone + iPad, yalnız yatay, diller, SDK, izin metni ve reklam yazılımı yok, gizlilik bildirimi var. Biri uymazsa iş kırılır, hiçbir şey yüklenmez.
3. Üç gizli ayar tanımlıysa `ios-yukle.sh` arşivi imzalar ve App Store Connect'e yükler; değilse adım atlanır. **İncelemeye göndermez; onu ekip yapar.**

Gizli ayarlar (Settings → Secrets and variables → Actions; değerleri ekip girer, sohbete ve depoya yazılmaz):

| Ad | Ne |
|---|---|
| `APPLE_KEY_P8` | App Store Connect API anahtar dosyasının (`.p8`) içindeki metnin tamamı. Dosya Apple'dan yalnız bir kez indirilir |
| `APPLE_KEY_ID` | anahtarın kimliği (Key ID, 10 harf / rakam) |
| `APPLE_ISSUER_ID` | yayıncı kimliği (Issuer ID) |

Takım kimliği (Team ID) girilmez: `apple-anahtar.mjs` onu aynı anahtarla Apple'dan öğrenir. Apple vermezse `APPLE_TEAM_ID` adıyla elle girilebilir. Anahtarlar derlemeden önce sınanır (`ios-yukle.sh --sina`); yanlış anahtar ne yapılacağını yazarak işi hemen durdurur. Yalnız sınamak için: iş akışını elle "anahtar" kutusuyla çalıştır ya da `ios-deneme` dalına iletisinde `[anahtar]` geçen bir gönderim yap.

Anahtar **Team Key** ve yetkisi **Admin** olmalı: imza sertifikasını Apple saklar (bulut imzası) ve buna yalnız Admin yetkili anahtar izin verir. Anahtar metni geçici klasörde durur, iş bitince silinir; günlükte kimlikler `***` olur.

**`deneme` işi** — yalnız `ios-deneme` dalında ya da elle: oyun sanal iPhone 17 Pro, 17 Pro Max, 16e, iPad Pro 13" ve iPad mini'de gezilir (`ios-test/surucu.js`; sayfa ile Mac arasındaki köprü `ios-test/kanal.js`, mağaza paketine girmez). App Store satın alması Apple'ın deneme mağazasıyla sınanır (`ios-test/DonguStoreTests.swift`, ürünler `ios-test/Dongu.storekit`). Oyun aynı Mac'te açılan yerel sunucuya bağlanır; canlıya hesap açılmaz. Görüntüler ve günlükler geçici `ios-deneme` sayfasına konur. Derleme iletisinde `[arsiv]` geçerse `magaza` işi de çalışır; `[yalniz]` geçerse sanal cihazlar açılmaz.

**Canlı sunucuyla denemeler** (mağazaların inceleme ekibinin yolu; yurt dışındaki makine):
- `ci/erisim.yml`: oyunun ve sitenin adresleri, uygulama kökeniyle istek ve canlı bağlantı, sertifika zinciri. 20 saniye; hesap açmaz.
- `ci/canli-ios.yml` + `ios-test/canli.js`: mağazaya giden ayarlarla (sunucu `https://dongu.app`, şifresiz bağlantı yasak) İngilizce sanal iPhone ve iPad; misafir hesabı açar, bot masası oynar, hesabı oyunun kendi düğmesiyle siler. Hızlı Katıl'a basmaz. İkisi de elle ya da `ios-deneme` dalında dosyaları değişince çalışır; `main`'e gönderimde çalışmaz.

**iPhone'a özgü bilinenler:**
- Sayfanın kökeni `capacitor://localhost`tur (http değil). Köken denetimi yapan her kod `NATIVE` durumunu da kabul etmelidir (v10.28'de canlı bağlantı bu yüzden hiç açılmıyordu).
- Ses dosyaları `.ogg` ve `.mp3` olarak iki biçimde bulunur (`assets/sfx`); iPhone `.mp3`'ü yükler. Yeni ses iki biçimde eklenir.
- Yazı tipi `fredoka-latin-tr-*.woff2` (`build-font-tr.py`): özgün dosyada ğ Ğ ş Ş İ yoktu.
- Ekranın kenar boşlukları açılıştan biraz sonra gelir; `#safeProbe` izlenir (`ResizeObserver`), sahne yeniden ölçülür.
- App Store kuralları gereği uygulamada: henüz açılmamış bölüm ("Yakında") gösterilmez, öteki mağazanın adı geçmez, lig kurallarında "Apple ligin sponsoru değildir" yazar. Denetim: `tests/qa_ios_metin.js`.

## Elle (Mac/PC'de)
```
cd mobile && npm install && sh prepare-www.sh && npm run add:android && npx cap sync android && cd android && ./gradlew assembleDebug   # Node 22+, JDK 21
```
