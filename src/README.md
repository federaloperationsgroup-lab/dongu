# Döngü — kaynak kod (src/)

Depo kökü **yükleme paketidir** (Render bunu çalıştırır: server.js + public.zip/assets.zip). Bu klasör ise oyunun **kaynak dosyaları**;
19 Ekim 2026'da çalışma ortamı sıfırlanınca kaynak canlı paketten geri çıkarıldı ve bir daha kaybolmasın diye buraya kondu.

- `app.html` (yer tutucular `/*I18N*/ /*ENGINE*/ /*RIG*/ /*APP*/ /*VENUE*/`), `app.js`, `venue.js`, `rig.js`, `engine.js`, `economy.js`, `en.js` (İngilizce sözlük), `i18n.js` (dil katmanı)
- `build.sh` → `web/index.html`; `build-server.sh` → `server/public` (+ `build-catalog.js` → catalog.json); `pkg.sh` → `pkg/` (zip parçaları `pkg_split.py`); `gh_push.sh` → depo köküne yükler
- `web/`: sw.js, manifest, yasal sayfalar (`build-yasal.py` üretir). Görseller depo kökündeki assets.zip / public.zip içindedir (kaynakta ayrıca tutulmaz).
- `yasal/`: yasal metinlerin kaynağı (v10.26; aşağıda).
- Sunucu dosyaları depo kökündekilerle aynıdır (`server/` = kök).
- `tests/`: test betikleri (pkg_smoke.sh; Playwright testleri yeniden yazıldıkça buraya eklenir).

Çalışma klasörü kurulumu: `/home/claude/okey/` ← src/* + `server/` ← kök js dosyaları (+ package.json, README.md) + `web/assets` ← assets.zip + public.zip içindeki assets + `mobile/` ← kök `mobile/` + `ci/` ← `.github/workflows/` + `sunucu/` ← kök `sunucu/`.

v10.20 (23 Kasım 2026): depo kökünde iki yeni klasör var. `mobile/plugins/dongu-store/` kendi Google Play ödeme eklentimizdir (RevenueCat çıkarıldı). `sunucu/` Türkiye'deki sunucunun kurulum takımıdır (`kur.sh` + `dongu-…` komutları; ayrıntı `sunucu/README.md`). `gh_push.sh` ikisini de çalışma klasöründen depoya eşitler; testi `tests/sunucu_smoke.sh`.

v10.24 (24 Aralık 2026): sunucuya `eposta.js` eklendi (e-posta ile giriş; `pkg.sh` ve `gh_push.sh` dosya listelerinde). `src_sync.sh` artık `web/sw.js`, `web/manifest.webmanifest` ve `web/yasal/*.html` dosyalarını da `src/web/` altına eşitler: eşitlenmedikleri için `src/web/yasal` eski kalmış, ortam yeniden kurulunca eski yasal sayfalar çalışma klasörüne gelmişti. Ortam yeniden kurulduktan sonra ilk iş: `sh pkg.sh` çalıştırıp `server/public` ile depodaki zip'lerin içeriğini karşılaştırmak (yalnız `index.html` farklı olmalı).

v10.25 (24 Aralık 2026): sunucuya `google.js` eklendi (Google ile giriş; `pkg.sh` ve `gh_push.sh` listelerinde) ve `server/package.json`'a `jose` 6.3.1 (çalışma klasöründe `cd server && npm install`). Eklentiye `googleSignIn` / `googleSignOut` ve üç kitaplık eklendi (`mobile/plugins/dongu-store`). `tests/gtest.js` sahte Google'dır.

v10.26 (24 Aralık 2026): yasal metinlerin 2. sürümü. Kaynak `yasal/` klasöründedir: `kaynak/dongu-yasal-metinler-2026-12-23.html` (23 Aralık taslağı: üç metin, değişiklikler kabul edilmiş hâliyle; elle düzenlenmez), `kaynak/sirket.html` (şirket bilgisi paragrafları; öteki oyunun 16 Kasım'da yayımlanan sayfalarından değiştirilmeden alındı), `degisiklikler.py` (taslaktan sonra oyunda değişenler: her satır eski ifade → yeni ifade + neden; eski ifade metinde tam bir kez geçmezse derleme durur), `yururluk.txt` (metinlerde yazan tarih). `python3 build-yasal.py` bunlardan üç şey üretir: oyunun sayfaları (`web/yasal/`), şirket sitesi paketi (`yasal/cikti/site-paketi/`: içerik parçaları, hazır sayfalar, OKU-BENI) ve düz metinler (`yasal/cikti/*.txt`, okuma ve karşılaştırma için). Metin değişecekse `degisiklikler.py`'ye satır eklenir, sürüm ve tarih gerekiyorsa güncellenir, derleyici çalıştırılır; `web/yasal` elle düzenlenmez (`tests/qa_yasal.js` sayfaların derleyici çıktısıyla aynı olduğunu ve metindeki sürelerin koddakilerle aynı olduğunu denetler). Onay sürümü `CONSENT_V` (app.js ve `server/accounts.js`) metnin sürümüyle birlikte değişir: 2.0. Yayın günü kayarsa `yururluk.txt` düzeltilip derleyici yeniden çalıştırılır.
