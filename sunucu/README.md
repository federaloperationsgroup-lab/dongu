# Döngü — Türkiye'deki sunucu (kurulum takımı)

v10.20 (23 Kasım 2026). Karar: oyuncu verisi Türkiye'de durur; yurt dışına kişisel veri aktarımı kalmaz.
Tek bir sanal sunucuda (Ubuntu 24.04) oyun sunucusu (Node.js), veritabanı (PostgreSQL) ve web sunucusu (Caddy, HTTPS) birlikte çalışır.
GitHub'da yalnız kod durur; sunucu yeni sürümü oradan kendisi çeker.


> **Boş sunucu şart (v10.23.1).** `kur.sh`, sunucuda çalışan başka bir web sitesi (nginx, Apache) görürse hiçbir şeye dokunmadan durur. Şirketin sitesi ve Viroblast ayrı bir Radore sunucusundadır; Döngü oraya kurulmaz. 2 çekirdek / 2 GB / 50 GB başlangıç için yeterlidir; küçük bellekte 2 GB takas alanı kendiliğinden açılır.

## Kurulum (bir kez)

Sunucuya yönetici (root) olarak bağlanıp tek satır:

```
curl -fsSL https://raw.githubusercontent.com/federaloperationsgroup-lab/dongu/main/sunucu/kur.sh | bash
```

Yeniden çalıştırmak güvenlidir: veritabanına, ayar dosyasına ve gizli bilgilere dokunmaz; eksikleri tamamlar ve yardımcı komutları yeniler.

Kurulanlar: Node.js 22, PostgreSQL (PGDG deposundan; 18, yoksa 17/16), Caddy, güvenlik duvarı (ufw: yalnız SSH, 80, 443), fail2ban,
işletim sistemi güvenlik güncellemeleri (unattended-upgrades), `dongu` adlı yetkisiz kullanıcı, `dongu` hizmeti ve üç zamanlayıcı (güncelleme, yedek, yasal bağlantı kaydı).

## Komutlar (hepsi sunucuda, yönetici olarak)

> **Radore'deki sunucuda (v10.24 notu):** `root` şifreyle giremez. Giriş `ssh ubuntu@tr.dongu.app` ile yapılır ve aşağıdaki bütün komutların başına `sudo` yazılır (ör. `sudo dongu-durum`). Kurulum da böyle çalıştırıldı: `curl … kur.sh | sudo bash`. Şifre art arda yanlış girilirse fail2ban o adresi 10 dakika engeller.

| Komut | Ne yapar |
| --- | --- |
| `dongu-durum` | Durum özeti. Gizli bilgi göstermez; ekran görüntüsü paylaşılabilir. |
| `dongu-alan [adlar…]` | Alan adlarını ayarlar; sertifikayı Caddy alır. İlk yazılan asıl addır, ötekiler ona yönlenir. Adsız: yalnız `http://IP`. |
| `dongu-tasi` | Eski veritabanını (Neon) buraya taşır, tablo tablo karşılaştırır. Bir kez yapılır (`--yeniden` ile yinelenir). |
| `dongu-google` | Google Play hizmet hesabı anahtarını yerleştirir ve gerçek istekle dener (`--dene`: yalnız dener). |
| `dongu-ayar [AD [değer]]` | Ayar değiştirir (değer gizli sorulur) ve sunucuyu yeniden başlatır. Adsız: ayar adlarını listeler. |
| `dongu-yedek` | Veritabanı yedeği alır. Her gece 04.30'da (Türkiye saati) kendiliğinden çalışır; 14 gün saklanır. |
| `dongu-kayit` | Yasal bağlantı kaydının durumu. `gece`: biten günü kapatır (her gece 00.20'de kendiliğinden). `denetle`: arşiv sonradan değişmiş mi. `ara`: yalnız resmî yazılı istekte. |
| `dongu-guncelle` | GitHub'da yeni sürüm varsa kurar. 2 dakikada bir kendiliğinden çalışır. `--zorla`, `--betikler` seçenekleri var. |

## Nerede ne var

| Yer | İçerik |
| --- | --- |
| `/opt/dongu/app` | Deponun kopyası (sığ klon). Oyun paketi her açılışta zip'lerden `public/` içine yeniden çıkarılır. |
| `/etc/dongu/dongu.env` | Ayarlar (veritabanı şifresi, yönetim anahtarı). Gizli; `root:dongu 640`. |
| `/etc/dongu/google-hizmet-hesabi.json` | Google Play anahtarı. Gizli; `root:dongu 640`. |
| `/etc/caddy/Caddyfile` | `dongu-alan` yazar; elle düzenlenmez. Web sunucusu istek günlüğü tutmaz. |
| `/var/log/dongu-baglanti/gunluk` | Yasal bağlantı kaydının bugünkü dosyası (oyun sunucusu yazar; `dongu 700`). |
| `/var/log/dongu-baglanti/arsiv`, `ozet.txt` | Kapatılmış günler ve özetleri. Yalnız yönetici (`root 700`); oyun sunucusu erişemez. |
| `/var/backups/dongu` | Yedekler (`dongu-*.dump`, yalnız `postgres`/`root` okur). |
| `/var/log/dongu-guncelle.log` | Güncelleme kayıtları (yalnız değişiklik olduğunda satır eklenir). |
| `journalctl -u dongu` | Oyun sunucusunun günlüğü; en çok 30 gün saklanır. |

## Çalışma biçimi

- **Güncelleme:** `dongu-guncelle` `main` dalını çeker. Depo kökündeki sunucu dosyaları (`*.js`, `*.json`, `*.zip`) değiştiyse sunucuyu yeniden başlatır ve `/durum` yanıtını bekler.
  Yeni sürüm 60 saniyede açılmazsa önceki sürüme döner; o sürümü yeniden denemez (yeni gönderim gelene ya da `--zorla` denene kadar).
- **Yardımcı komutlar kendiliğinden güncellenmez.** Yönetici yetkisiyle çalıştıkları için depodaki değişiklik ancak `dongu-guncelle --betikler` (ya da `kur.sh`) ile, elle uygulanır.
- **Ayarlar** `dongu.env` içindedir. `TZ=UTC` hizmet tanımında sabittir (eski sunucudaki davranışla aynı).
- **Veritabanı** yalnız bu makineden erişilir (127.0.0.1), bağlantı şifreli (SSL) ve parolalıdır. Dil ayarı `C.UTF-8`.
- **Veritabanı yoksa oyun açılmaz** (`DB_REQUIRED=1`): sunucu veritabanına ulaşamazsa dosya deposuna geçmez, kapanır ve hizmet birkaç saniyede bir yeniden dener. Böylece veritabanı geç açıldığında oyuncular boş bir depoyla karşılaşıp yeni misafir hesabına düşmez.
- **WebSocket** HTTP/1.1 üzerinden kurulur (`GODEBUG=http2xconnect=0`); sayfa ve dosyalar HTTP/2 ile gider; HTTP/3 kapalıdır.
- **Gerçek IP:** Caddy istemcinin gönderdiği `X-Forwarded-For` değerini atıp kendi gördüğü adresi yazar; `CF-Connecting-IP` başlığı silinir (Cloudflare artık araya girmiyor).

## Yasal bağlantı kaydı (v10.23)

5651 sayılı Kanun m. 5/3, yer sağlayıcının trafik bilgisini bir yıldan az olmamak üzere, doğruluğunu, bütünlüğünü ve gizliliğini koruyarak saklamasını ister.

- **Ne yazılır:** IP adresi, kaynak ve hedef port, başlama ve bitiş zamanı (Türkiye saati), hizmet türü ve adresi, sonuç kodu, veri miktarı, anahtarı doğrulanmış isteklerde oyuncu kimliği. Her satır bir JSON.
- **Ne yazılmaz:** mesaj metni, adresin `?` sonrası, başlıklar, hesap anahtarı, takma ad. Oyunun öteki günlüklerinde IP adresi yoktur.
- **Her gece 00.20:** biten günün SHA-256 özeti alınır, özetler birbirine zincirlenir, zaman damgası istenir (yalnız özet gider; damga hizmetine ulaşılamazsa ertesi gece yeniden denenir), dosya sıkıştırılıp arşive taşınır, 366 günü geçen silinir.
- **Açma / kapama:** `BAGLANTI_KAYDI` ayarı (klasör). Tanımsızken hiçbir şey yazılmaz.
- **Resmî istek gelirse:** yazıyı şirket yetkilisi görür; `dongu-kayit ara İLKGÜN SONGÜN KİMLİK` kayıtları yöneticiye açık bir dosyaya çıkarır. Çıktı yalnız isteyen makama verilir, sonra silinir.

## E-posta ile giriş (v10.24)

Oyuncu e-posta adresini yazar, adresine 6 haneli kod gider, kodu yazıp girer. Şifre yoktur. Adres hesap kaydında (bu sunucuda) durur.

- **Kapalı gelir.** `EPOSTA_GONDEREN` ayarı tanımlanana kadar hiçbir posta bağlantısı kurulmaz ve giriş ekranı eskisi gibidir.
- **Kod e-postaları şirketin Google Workspace hesabından gider** (posta aktarma hizmeti, `smtp-relay.gmail.com`, 587, şifreli). Şifre ya da anahtar gerekmez: Google sunucuyu IP adresinden tanır.
- **Açmak için iki ayar:**
  1. Google Workspace yönetim panelinde (Uygulamalar → Google Workspace → Gmail → Yönlendirme → SMTP geçiş hizmeti): izinli gönderenler "yalnızca alanımdaki adresler", kimlik doğrulama "yalnızca belirtilen IP adresleri" (bu sunucunun IPv4 adresi), TLS şifrelemesi gerekli. Google'a göre değişikliğin geçerli olması 24 saati bulabilir.
  2. Sunucuda `sudo dongu-ayar EPOSTA_GONDEREN` (gönderen adres: şirket e-postasının alan adında bir adres). Sunucu yeniden başlar.
- **Denetim:** `https://dongu.app/durum` sayfasında "E-posta ile giriş: açık · gönderilen N, gönderilemeyen M" satırı. Gönderilemeyen varsa son hata aynı satırda yazar (adres içermez).
- **Kapatmak:** `sudo dongu-ayar EPOSTA_GONDEREN ""`. Bağlı adresler silinmez; oyuncular kayıtlı cihazlarında oynamayı sürdürür, yeniden açılınca e-postayla girebilir.
- **Bağlantı yalnız IPv4 ile kurulur** (panele tanıtılan adresle aynı olsun diye). Öteki ayarlar (`EPOSTA_SUNUCU`, `EPOSTA_PORT`, `EPOSTA_AD`, `EPOSTA_HELO`, `EPOSTA_KULLANICI`, `EPOSTA_SIFRE`, `EPOSTA_IPV6`) için `eposta.js` başındaki açıklamaya bakılır.
- **Kayıt:** e-posta adresi ve kod hiçbir günlüğe yazılmaz. Yasal bağlantı kaydına yalnız isteğin kendisi düşer (adres ve kod isteğin gövdesindedir; gövde yazılmaz).

## Google ile giriş (v10.25)

Oyuncu Android uygulamasında "Google ile Giriş"e basar; Android'in kendi penceresinde Google hesabını seçer. Uygulama Google'ın verdiği kimlik belgesini bu sunucuya yollar; sunucu belgeyi doğrular. Hesap kaydında yalnız Google'ın o hesabı tanıtan numarasının özeti durur; e-posta, ad ve resim saklanmaz.

- **Kapalı gelir.** `GOOGLE_GIRIS_ID` ayarı tanımlanana kadar hiçbir bağlantı kurulmaz ve oyunda Google düğmesi görünmez.
- **Açmak için:** Google Cloud'da giriş kaydı yapılır (uygulama bilgileri, bir "Web application" istemcisi ve uygulamanın paket adı ile imza parmak izini taşıyan bir "Android" istemcisi). Sonra sunucuda `sudo dongu-ayar GOOGLE_GIRIS_ID` çalıştırılır ve "Web application" istemci kimliği yazılır. Sunucu yeniden başlar. İstemci kimliği depoya ve sohbete yazılmaz; uygulama onu sunucudan alır.
- **Sunucu Google'a oyuncu verisi göndermez.** Yalnız Google'ın herkese açık imza anahtarlarını indirir (`www.googleapis.com`).
- **Doğrulama kitaplığı:** `jose` (güncelleme sırasında `npm install` ile kurulur). Ayar yapılmadan önce de denetlenebilir: `https://dongu.app/durum` sayfasında "Google ile giriş: kapalı (istemci kimliği tanımlı değil; doğrulama kitaplığı hazır)" yazmalıdır. "doğrulama kitaplığı yüklenemedi" yazıyorsa kitaplık kurulamamıştır: Google ile giriş kapalı kalır, oyun çalışır. Kurulumu yeniden denemek için sunucuda sırayla: `cd /opt/dongu/app && sudo -u dongu -H npm install --omit=dev --no-audit --no-fund` ve `sudo systemctl restart dongu` (`dongu-guncelle --zorla` kitaplıkları yeniden kurmaz: yalnız `package.json` değiştiyse kurar).
- **Denetim:** `https://dongu.app/durum` sayfasında "Google ile giriş: açık · doğrulanan N, reddedilen M".
- **Kapatmak:** `sudo dongu-ayar GOOGLE_GIRIS_ID ""`. Bağlar silinmez; oyuncular kayıtlı cihazlarında oynamayı sürdürür.
- **Herkese açık deneme imza anahtarı (`mobile/debug-test.keystore`) Google Cloud'a tanıtılmaz:** deneme paketinde Google ile giriş çalışmaz; Google Play'in dahili test kanalından kurulan paketle denenir.

## Eski sunucudan (Render + Neon) taşıma sırası

1. Sunucu alınır, `kur.sh` çalıştırılır; `dongu-durum` temiz çıkar.
2. Cloudflare → DNS: `tr.dongu.app` için A kaydı sunucunun IP'sine, **DNS only** (gri bulut). Sonra `dongu-alan tr.dongu.app`. Tarayıcıda `https://tr.dongu.app` denenir (boş veritabanı; çevrim içi maç dahil).
3. Render'da hizmet durdurulur (Suspend). `dongu-tasi` çalıştırılır (eski `DATABASE_URL` gizli yapıştırılır). Bütün satırlar "aynı" çıkmalıdır.
4. Gereken ayarlar taşınır: `dongu-ayar ADMIN_KEY`, varsa `dongu-ayar ANDROID_SHA256`.
5. Cloudflare → DNS: `dongu.app` (ve varsa `www`) A kaydı sunucunun IP'sine, **DNS only**. Sonra `dongu-alan dongu.app www.dongu.app tr.dongu.app`.
6. `https://dongu.app/durum` ve oyun denenir (kayıtlı hesapla giriş, çevrim içi maç, telefon uygulaması).
7. Birkaç gün sorunsuz geçince Render hizmeti ve Neon projesi silinir (veri artık yurt dışında durmaz).

## İletişim sayfası (v10.23)

`/iletisim` sayfası 5651 sayılı Kanun m. 3'ün istediği tanıtıcı bilgileri gösterir. Şirket bilgileri koddan gelir. Sunucuda bir kez girilecek ek satırlar: `dongu-ayar KUNYE` → `Sorumlu kişi: Ad Soyad | Ticaret sicil no: 12345` (satırlar `|` ile ayrılır; değer depoya ve sohbete yazılmaz). Barındırma satırı `BARINDIRMA` ayarındandır.

## Bakım

- **Ayda bir:** `apt-get update && apt-get upgrade` (PostgreSQL, Node.js ve Caddy güncellemeleri; işletim sisteminin güvenlik güncellemeleri zaten kendiliğinden kurulur). `dongu-durum` "yeniden başlatılması bekleniyor" diyorsa sakin bir saatte `reboot`.
- **Node.js 22** Nisan 2027'de destekten çıkar; ondan önce 24'e geçilir (önce testler 24 ile çalıştırılır).
- **Yedekler aynı makinededir.** Makinenin tamamen kaybına karşı sağlayıcının yedekleme / anlık görüntü hizmeti (Türkiye'de) açılmalıdır.
- **Yedekten geri yükleme** (yalnız gerektiğinde, Claude ile birlikte): `systemctl stop dongu` → `sudo -u postgres dropdb dongu` → `sudo -u postgres createdb -O dongu -E UTF8 -T template0 --locale=C.UTF-8 dongu` → `sudo -u postgres pg_restore --no-owner --role=dongu -d dongu /var/backups/dongu/DOSYA.dump` → `systemctl start dongu`.

## Bilinen sınırlar

- Cloudflare'in saldırı koruması artık önde değil (kayıtlar "DNS only"). Saldırı olursa sağlayıcının koruması ve gerekirse ek önlem düşünülür.
- Tek makine: makine kapalıyken oyun da kapalıdır.
- Depo herkese açık olduğu için klonlama kimliksiz yapılır. Depo gizli yapılırsa sunucuya salt okunur bir "deploy key" tanımlanması gerekir.
- SSH parolayla açıktır (fail2ban deneme sayısını sınırlar). Anahtarla girişe geçmek daha güvenlidir.

## Nasıl denendi

- `tests/sunucu_smoke.sh`: sekiz yardımcı komut sahte `systemctl`/`caddy` ve yerel PostgreSQL ile (taşıma, fark yakalama, geri dönüş, gizli bilgi sızmaması…); "veritabanı yoksa açılma" koruması ve yasal bağlantı kaydı gerçek sunucu koduyla (zaman damgası deneme hizmetiyle) — 67 denetim.
- `kur.sh` Ubuntu 24.04 üzerinde benzetimle baştan sona çalıştırıldı (paket kurulumları ve `systemctl` sahte; PostgreSQL gerçek: rol, veritabanı, parolalı ve şifreli bağlantı, ikinci çalıştırmada ayarların korunması).
- **Denenmeyenler (ancak gerçek sunucuda görülür):** gerçek paket kurulumları (PGDG, NodeSource, Caddy), systemd hizmet ve zamanlayıcıları, Caddy'nin ayarı kabul etmesi, HTTPS sertifikası, WebSocket, güvenlik duvarı, Neon'dan kopya alma.

## Bölüm açma ve kapama (v10.21)

Uygulamaya yeni sürüm göndermeden, tek komutla değişir; oyun sunucusu birkaç saniyede yeniden başlar (süren maçlar kaydedilir, kaldığı yerden devam eder).

| Ne | Komut | Ayarsızken |
|---|---|---|
| Kıraathaneyi aç | `dongu-ayar KIRAATHANE 1` | kapalı ("Yakında") |
| Kıraathaneyi yeniden kapat | `dongu-ayar KIRAATHANE 0` | |
| Altın girişli masaları kapat | `dongu-ayar ALTIN_MASA 0` | açık |
| Altın girişli masaları yeniden aç | `dongu-ayar ALTIN_MASA 1` | |
| Özel mesajı kapat (v10.23) | `dongu-ayar SOHBET 0` | açık |
| Özel mesajı yeniden aç | `dongu-ayar SOHBET 1` | |

