// Yasal metinler (v10.28, 3. sürüm: App Store): oyunun kendi sayfaları (web/yasal), şirket sitesi paketi (yasal/cikti/site-paketi), yeni metin onayı (3.0).
// Kapsam: sayfalar derleyicinin çıktısıyla aynı; doldurulmamış yer ve eski içerik yok; şirket bilgisi koddakiyle aynı; metindeki süreler koddaki sürelerle aynı;
// metin oyundaki bütün veri işlemelerini anıyor (e-posta ile giriş, Google ile giriş, ebeveyn kilidi, bağlantı kaydı…); bağlantılar; telefonda taşma yok;
// site paketi oyun sayfalarıyla aynı metni taşıyor; sunucu adresleri; ilk onay ve yeniden onay (2.0 → 3.0); İngilizce bağlantılar; hesap silme penceresi.
// PORT 8798. Hukuki doğruluk bu testin konusu değildir: test, metnin kodla ve kendi içinde tutarlı olduğunu denetler.
const L = require('./qa_lib.js'), S = require('./qa_srv.js'); const fs = require('fs'), path = require('path'), cp = require('child_process');
const PORT = 8798, LOG = '/tmp/qa_yasal.srv.log', R = L.ROOT;
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 400) : '')); };
  const rd = (p) => fs.readFileSync(path.join(R, p), 'utf8');
  const text = (h) => h.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim();
  const main = (h) => (/<main>([\s\S]*)<\/main>/.exec(h) || ['', ''])[1];
  const F = { gizlilik: 'web/yasal/gizlilik.html', kosullar: 'web/yasal/kosullar.html', silme: 'web/yasal/hesap-silme.html' };
  const TARIH = rd('yasal/yururluk.txt').trim();

  // ---- 1) dosyalar ve derleyici ----
  const once = {}; Object.keys(F).forEach((k) => { once[k] = rd(F[k]); });
  let built = ''; try { built = cp.execFileSync('python3', [path.join(R, 'build-yasal.py')], { cwd: R, encoding: 'utf8', timeout: 60000 }); } catch (e) { built = 'HATA ' + String(e && (e.stderr || e.message)).slice(0, 300); }
  ok(/yasal sayfalar hazır/.test(built) && Object.keys(F).every((k) => rd(F[k]) === once[k]), 'yasal sayfalar derleyicinin çıktısıyla bayt bayt aynı (kaynak: yasal/kaynak + yasal/degisiklikler.py)', built.split('\n').slice(-2).join(' '));
  const H = {}, T = {}; Object.keys(F).forEach((k) => { H[k] = rd(F[k]); T[k] = text(main(H[k])); });
  const all = T.gizlilik + ' ' + T.kosullar + ' ' + T.silme;
  const bad = [/\[[A-ZÇĞİÖŞÜ ]{3,}/, /<mark/, /YAYIN TARİHİ/, /ŞİRKET BİLGİSİ/, /\[bağlantı/, /Viroblast/i, /Render/, /Neon/, /RevenueCat/, /GDPR/, /AB\/AEA/, /Frankfurt/, /AVUKAT/, /taslak/i];
  const hit = bad.filter((re) => Object.keys(H).some((k) => re.test(H[k]))).map(String);
  ok(hit.length === 0, 'sayfalarda doldurulmamış yer, eski sunucu / AB metni, taslak işareti ya da öteki oyunun adı yok', hit.join(' '));
  ok(T.gizlilik.indexOf('Son güncelleme: ' + TARIH + ' (3. sürüm)') >= 0 && T.kosullar.indexOf('Yürürlük tarihi: ' + TARIH + ' (3. sürüm)') >= 0 && T.silme.indexOf('Son güncelleme: ' + TARIH + ' (3. sürüm)') >= 0 && /^\d{1,2} (Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık) 20\d\d$/.test(TARIH), 'üç sayfada tarih ve sürüm satırı (3. sürüm)', TARIH);
  ok(Object.keys(T).every((k) => T[k].indexOf('Döngü Americano Okey') >= 0), 'üç metinde oyunun tam adı geçiyor (Döngü Americano Okey)');
  // şirket bilgisi: satın alma ekranında ve İletişim sayfasında kullanılan koddaki bilgiyle aynı (numaralar çıktıya yazılmaz)
  const SELLER = require(path.join(R, 'server', 'iap.js')).SELLER || {}; const digits = (x) => String(x || '').replace(/\D/g, '');
  const co = (t) => t.indexOf(SELLER.unvan) >= 0 && digits(t).indexOf(digits(SELLER.mersis)) >= 0 && digits(t).indexOf(digits(SELLER.tel)) >= 0 && t.indexOf(SELLER.eposta) >= 0 && /Barbaros Mahallesi, 75\. Yıl Sokak No: 7\/1, Merkez \/ Çanakkale/.test(t);
  ok(SELLER.unvan && SELLER.mersis && SELLER.tel && co(T.gizlilik) && co(T.kosullar), 'şirket bilgisi (unvan, adres, MERSİS, telefon, e-posta) Gizlilik ve Koşullar metninde; koddaki satıcı bilgisiyle aynı');

  // ---- 2) metin, oyunun yaptığı her işlemeyi anıyor ----
  const need = ['E-posta ile giriş (yalnızca kullanırsanız)', 'Google ile giriş (yalnızca kullanırsanız)', 'Ebeveyn kilidi (yalnızca kurarsanız)', 'Bağlantı (trafik) kaydı', 'Arkadaşlık ve özel mesajlar', 'Şikâyetler ve önlemler', 'Satın alma (Google Play üzerinden)', 'Satın alma (App Store üzerinden)', 'Apple\'a oyuncu kimliğiniz gönderilmez', 'Apple (Apple Distribution International Ltd. ve bağlı şirketleri): App Store', 'App Store (mağaza ve ödeme, iPhone ve iPad)', 'Google veya iCloud yedeğine alınmasına izin vermez', 'Geliştiricilerle Paylaş',
    'Yaş beyanı ve koşulların kabulü', 'Radore Veri Merkezi Hizmetleri A.Ş.', 'Google Workspace', 'standart sözleşme', 'KVKK\'nın 11. maddesindeki', 'Yurt dışına aktarım', 'Saklama süreleri', '18 yaşından küçükler', 'Verilerimi indir', 'Hesabımı sil',
    'oyuncu kimliğiniz gönderilmez', 'kullanmayız, kaydetmeyiz ve günlüklere yazmayız', 'tanıtım e-postası gönderilmez', 'anlık bildirim gönderilmez', 'reklam gösterilmez', 'oyun analizi yapılmaz',
    'satın alma kitaplığı Google\'ın yazılımıdır', 'şirketimiz bu kayıtlara erişmez', 'biyometrik veriniz (parmak izi, yüz) oyuna ve şirketimize ulaşmaz', 'konum, kamera, mikrofon, rehber, fotoğraf veya bildirim izni istemez']; // son dört: derlenmiş paketin incelenmesinden (v10.25 paketi; 24 Aralık)
  const miss = need.filter((s) => T.gizlilik.indexOf(s) < 0);
  ok(miss.length === 0, 'Gizlilik metni: giriş yolları, ebeveyn kilidi, bağlantı kaydı, alıcılar, yurt dışı, süreler, haklar, "olmayanlar", satın alma kitaplığının kayıtları ve izinler yerinde', miss.join(' | '));
  const needK = ['18 yaşını doldurmuş', 'ebeveyn kilidi', 'bilgisayar oyuncuları', 'cayma hakkı bulunmaz', 'Mesafeli Sözleşmeler Yönetmeliği', 'kumar, bahis veya şans oyunu değildir', 'kurtarma kodu', 'e-posta adresinizi ya da Google hesabınızı bağlayabilir', 'Tüketici Hakem Heyeti', 'Türkçe metin esas alınır', '23. İLETİŞİM', '24. APP STORE SÜRÜMÜ İÇİN EK HÜKÜMLER', 'Apple Distribution International Ltd.', 'reportaproblem.apple.com', 'yalnızca Android, iPhone ve iPad uygulamalarında yapılır', 'geçici ya da kalıcı olarak kapatabiliriz'];
  const missK = needK.filter((s) => T.kosullar.indexOf(s) < 0);
  ok(missK.length === 0 && (T.kosullar.match(/\b\d{1,2}\.\d{1,2}\. /g) || []).length > 100, 'Kullanım Koşulları: yaş, ebeveyn kilidi, bilgisayar oyuncuları, cayma, altın, giriş yolları, sohbetin kapatılabilmesi, uyuşmazlık; madde numaraları yerinde', missK.join(' | '));
  const needS = ['Hesabımı sil', 'Google Play\'in veya App Store\'un bize ilettiği satış kayıtları', 'Apple hesabınızdaki App Store geçmişini', 'Evet, hesabımı sil', 'lobide alt şeritteki "Ayarlar"', 'e-posta ya da Google bağını kaldırmak', 'KVKK İLGİLİ KİŞİ BAŞVURU FORMU', '30 gün', 'Ebeveyn kilidi kuruluysa'];
  const missS = needS.filter((s) => T.silme.indexOf(s) < 0);
  ok(missS.length === 0, 'Veri Silme sayfası: oyun içinden silme adımları (bugünkü ekrana göre), bağ kaldırma, başvuru formu', missS.join(' | '));

  // v10.28: App Store anlatımı kodla aynı mı? (Apple'a oyuncu kimliği verilmez, sunucu Apple'a istek atmaz, kayıtlar yedeğe girmez, Google ile giriş iPhone'da yok)
  const sw = rd('mobile/plugins/dongu-store/ios/Sources/DonguStore/DonguStorePlugin.swift'), apj = rd('server/apple.js'), iapj = rd('server/iap.js'); const swK = sw.replace(/\/\/.*$/gm, '');
  ok(!/appAccountToken/.test(swK) && /product\.purchase\(\)/.test(swK) && !/https?\.(request|get)|fetch\(/.test(apj) && /isExcludedFromBackup = true/.test(swK) && !/googleSignIn/.test(swK) && /store: 'APP_STORE'/.test(iapj),
    'App Store: metindeki dört söz kodda da öyle (Apple\'a oyuncu kimliği gitmez; imza sunucuda denetlenir; kayıtlar iCloud yedeğine girmez; iPhone\'da Google ile giriş yok)');
  const k24 = T.kosullar.slice(T.kosullar.indexOf('24. APP STORE SÜRÜMÜ')); ok(['24.2.', '24.3.', '24.4.', '24.5.', '24.6.', '24.7.', '24.8.', '24.9.', '24.10.', '24.11.'].every((n) => k24.indexOf(n) >= 0) && /üçüncü kişi yararlanıcı/.test(k24) && /bakım veya destek verme yükümlülüğü yoktur/.test(k24),
    'Koşullar madde 24: Apple\'ın istediği on asgari hüküm yerinde');

  // ---- 3) metindeki süreler koddaki sürelerle aynı ----
  const soc = rd('server/social.js'), acc = rd('server/accounts.js'), yedek = rd('sunucu/bin/dongu-yedek'), kayit = rd('sunucu/bin/dongu-kayit'), kur = rd('sunucu/kur.sh');
  const num = (re, s) => { const m = re.exec(s); return m ? parseFloat(m[1]) : NaN; };
  const C = { dm: num(/DM_KEEP_DAYS\) : (\d+)/, soc), rep: num(/REPORT_KEEP_DAYS\) : (\d+)/, soc), ina: num(/envNum\('INACTIVE_DAYS', (\d+)\)/, soc), paid: num(/envNum\('INACTIVE_PAID_DAYS', (\d+)\)/, soc), recent: num(/RECENT_MS = (\d+) \* 3600 \* 1000/, soc),
    emTtl: num(/EPOSTA_KOD_MS\) \|\| (\d+) \* 60000/, acc), emHour: num(/EM_HOUR = (\d+)/, acc), recWin: num(/REC_WINDOW = (\d+)/, acc), keep: num(/DONGU_KEEP_DAYS:-(\d+)/, yedek), gun: num(/DONGU_KAYIT_GUN:-(\d+)/, kayit), jr: num(/MaxRetentionSec=(\d+)day/, kur) };
  const g = T.gizlilik;
  ok(C.dm === 90 && /Özel mesajlar 90 gün; hesap silinirse hemen/.test(g) && C.rep === 365 && /Şikâyet kapatıldıktan sonra 1 yıl/.test(g) && C.ina === 730 && C.paid === 1825 && /24 ay boyunca hiç girilmezse[^.]*\. Satın alma yapılmış hesapta bu süre 5 yıldır/.test(g) && C.recent === 6 && /sunucunun belleğinde 6 saat/.test(g),
    'süreler koddakiyle aynı: özel mesaj 90 gün, şikâyet 1 yıl, girilmeyen hesap 24 ay / 5 yıl, son masa arkadaşları 6 saat', JSON.stringify(C));
  ok(C.emTtl === 10 && C.emHour === 3600000 && /özeti sunucunun belleğinde en çok 10 dakika, aynı adrese gönderilen kod sayısı en çok 1 saat/.test(g) && /6 haneli, 10 dakika geçerli ve tek kullanımlık/.test(g) && C.recWin === 600000 && /en geç 15 dakika içinde silinir/.test(g),
    'süreler koddakiyle aynı: giriş kodu 10 dakika, kod sayacı 1 saat, deneme sınırı için IP en geç 15 dakika (kodda 10 dakika + süpürme)');
  ok(C.keep === 14 && /gece yedekleri \(aynı sunucuda\) 14 gün/.test(g) && C.gun >= 365 && C.gun <= 366 && /Bağlantı \(trafik\) kaydı 1 yıl \(5651 sayılı Kanun m\.5\)/.test(g) && C.jr === 30 && /Sunucu günlükleri En çok 30 gün/.test(g),
    'süreler sunucu takımındakiyle aynı: gece yedeği 14 gün, bağlantı kaydı 1 yıl, sunucu günlüğü 30 gün');
  ok(/90 gün sonra silinir/.test(T.kosullar) && /24 ay boyunca hiç girilmeyen hesap/.test(T.kosullar) && /bu süre 5 yıldır/.test(T.kosullar) && /özel mesajlar 90 gün, kapanmış şikâyetler ve bağlantı kayıtları 1 yıl, sunucu günlükleri 30 gün sonra/.test(T.silme) && /en geç 14 gün içinde/.test(T.silme) && /24 ay sonra kendiliğinden silinir; satın alma yapılmış hesapta bu süre 5 yıldır/.test(T.silme),
    'aynı süreler Koşullar ve Veri Silme metninde de aynı');

  // ---- 4) biçim: bağlantılar, tablolar, üst menü, İngilizce not ----
  const hrefs = (h) => Array.from(h.matchAll(/<a href="([^"]+)"/g)).map((m) => m[1]);
  const inMain = { gizlilik: hrefs(main(H.gizlilik)), kosullar: hrefs(main(H.kosullar)), silme: hrefs(main(H.silme)) };
  ok(inMain.kosullar.indexOf('/gizlilik') >= 0 && inMain.kosullar.indexOf('/hesap-silme') >= 0 && inMain.gizlilik.indexOf('/hesap-silme') >= 0 && inMain.silme.indexOf('/gizlilik') >= 0 && inMain.gizlilik.indexOf('https://policies.google.com/privacy?hl=tr') >= 0
    && Object.keys(inMain).every((k) => inMain[k].every((u) => /^(\/gizlilik|\/kosullar|\/hesap-silme|mailto:info@orvundagames\.com|https:\/\/policies\.google\.com\/privacy\?hl=tr|https:\/\/www\.apple\.com\/legal\/privacy\/tr\/|https:\/\/orvundagames\.com\/)$/.test(u))),
    'oyun sayfalarında metinler birbirine site içi adresle bağlanıyor; dış bağlantı yalnız Google\'ın ve Apple\'ın gizlilik sayfası ile şirket sitesi', JSON.stringify(inMain).slice(0, 300));
  const tables = (h) => (h.match(/<table>/g) || []).length, tdAll = (h) => (h.match(/<td/g) || []).length, tdLab = (h) => (h.match(/<td data-baslik="[^"]+">/g) || []).length;
  ok(tables(H.gizlilik) === 4 && tables(H.kosullar) === 2 && tables(H.silme) === 2 && Object.keys(H).every((k) => tdAll(H[k]) > 0 && tdAll(H[k]) === tdLab(H[k])) && !/<li>\s*<\/li>|<tr>\s*(<td[^>]*>\s*<\/td>\s*)+<\/tr>|<h2[^>]*>\s*<\/h2>/.test(H.gizlilik + H.kosullar + H.silme),
    'tablolar: Gizlilik 4, Koşullar 2, Veri Silme 2; her hücrede sütun adı; boş madde, satır ya da başlık yok', [tables(H.gizlilik), tables(H.kosullar), tables(H.silme)].join(','));
  ok(Object.keys(H).every((k) => ['/gizlilik', '/kosullar', '/hesap-silme', '/iletisim'].every((u) => H[k].indexOf('<a href="' + u + '">') >= 0) && /<div class="note" id="en" lang="en">This document is available in Turkish/.test(H[k]) && /<html lang="tr">/.test(H[k]) && /name="viewport"/.test(H[k])),
    'her sayfada üst menü (Gizlilik, Koşullar, Hesap silme, İletişim), İngilizce not (#en) ve telefon ayarı');

  // ---- 5) şirket sitesi paketi ----
  const SP = 'yasal/cikti/site-paketi/'; const frag = { gizlilik: SP + 'icerik-parcalari/dongu-gizlilik-icerik-parcasi.html', kosullar: SP + 'icerik-parcalari/dongu-kosullar-icerik-parcasi.html', silme: SP + 'icerik-parcalari/dongu-veri-silme-icerik-parcasi.html' };
  const ex = Object.keys(frag).every((k) => fs.existsSync(path.join(R, frag[k]))) && ['gizlilik', 'kosullar', 'veri-silme'].every((n) => fs.existsSync(path.join(R, SP + 'oyunlar/dongu/' + n + '.html'))) && fs.existsSync(path.join(R, SP + 'OKU-BENI.txt'));
  const body = (h) => text(h.replace(/<!--[\s\S]*?-->/g, '').replace(/<h1>[\s\S]*?<\/h1>/, '').replace(/<div class="note" id="en"[\s\S]*?<\/div>/, ''));
  const same = ex && Object.keys(frag).every((k) => body(rd(frag[k])) === body(main(H[k])));
  const fl = ex ? Object.keys(frag).map((k) => hrefs(rd(frag[k]))) : [];
  ok(ex && same && fl.every((a) => a.every((u) => !/^\//.test(u))) && fl[1].indexOf('https://orvundagames.com/oyunlar/dongu/gizlilik') >= 0 && fl[1].indexOf('https://orvundagames.com/oyunlar/dongu/veri-silme') >= 0 && fl[0].indexOf('https://orvundagames.com/oyunlar/dongu/veri-silme') >= 0 && fl[2].indexOf('https://orvundagames.com/oyunlar/dongu/gizlilik') >= 0,
    'şirket sitesi paketi: üç içerik parçası, üç hazır sayfa ve OKU-BENI var; metin oyun sayfalarındakiyle sözcüğü sözcüğüne aynı; bağlantılar şirket sitesinin adreslerine');
  const oku = ex ? rd(SP + 'OKU-BENI.txt') : '';
  ok(['https://orvundagames.com/oyunlar/dongu/gizlilik', 'https://orvundagames.com/oyunlar/dongu/kosullar', 'https://orvundagames.com/oyunlar/dongu/veri-silme'].every((u) => oku.indexOf(u) >= 0) && oku.indexOf(TARIH) >= 0 && !/\d{16}/.test(oku), 'OKU-BENI: üç adres ve tarih yazıyor; şirket numarası içermiyor');

  // ---- 6) sunucu ----
  const srv = S.start(PORT, { ADMIN_KEY: 'k98', CANON_HOST: '' }, LOG); await S.up(PORT, LOG, false);
  const get = {}; for (const u of ['/gizlilik', '/kosullar', '/hesap-silme', '/veri-silme']) get[u] = await S.get(PORT, u);
  ok(['/gizlilik', '/kosullar', '/hesap-silme', '/veri-silme'].every((u) => get[u].status === 200 && /Döngü/.test(get[u].body)) && get['/veri-silme'].body === get['/hesap-silme'].body && get['/gizlilik'].body === H.gizlilik && get['/kosullar'].body === H.kosullar,
    'sunucu: /gizlilik, /kosullar, /hesap-silme 200 ve dosyalarla aynı; /veri-silme aynı sayfayı açıyor', Object.keys(get).map((u) => u + ' ' + get[u].status).join(' '));
  const gst = await S.guest(PORT, 'YasalTest'); const pl = gst && (gst.player || {});
  ok(S.consent.v === '3.0' && pl.consentReq === '3.0' && pl.consent === '3.0' && /var CONSENT_V = '3\.0'/.test(rd('app.js')), 'onay sürümü oyunda ve sunucuda 3.0', JSON.stringify({ req: pl.consentReq, c: pl.consent }));

  // ---- 7) oyun: ilk onay, yeniden onay, İngilizce bağlantılar, hesap silme penceresi ----
  const URL = 'http://127.0.0.1:' + PORT + '/';
  const A = await L.launch({}); const p = A.page;
  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForSelector('#gGuest', { timeout: 15000 }); await p.waitForTimeout(300);
  await p.click('#gGuest'); await p.waitForSelector('#cAdult', { timeout: 6000 });
  let st = await p.evaluate(() => ({ t: document.querySelector('#overlay .card').textContent, links: Array.from(document.querySelectorAll('#overlay a')).map((a) => a.getAttribute('href')) }));
  ok(/Döngü 18 yaş ve üzeri oyuncular içindir\. Hesap açmak için e-posta, telefon veya parola gerekmez; hesabın bu cihazdaki anahtarla tanınır\./.test(st.t) && !/e-posta, telefon veya parola istemez/.test(st.t) && st.links.some((h) => /\/gizlilik$/.test(h)) && st.links.some((h) => /\/kosullar$/.test(h)),
    'ilk giriş: onay ekranında yeni cümle ("gerekmez") ve iki metnin bağlantısı', st.t.slice(0, 160));
  await p.check('#cAdult'); await p.click('#cGo'); await p.waitForFunction(() => document.querySelector('.win') || document.querySelector('.lobby'), null, { timeout: 12000 });
  st = await p.evaluate(() => JSON.parse(localStorage.getItem('ao.consent') || 'null'));
  ok(st && st.v === '3.0' && st.adult === true, 'onay 3.0 olarak kaydedildi');
  // eski onay (2.0) ile gelen oyuncu: yeni metin onayı istenir
  await p.evaluate(() => { localStorage.setItem('ao.consent', JSON.stringify({ v: '2.0', at: Date.now() - 86400000, adult: true })); const s = JSON.parse(localStorage.getItem('ao.settings') || '{}'); s.welcomed = true; s.tutorialDone = true; localStorage.setItem('ao.settings', JSON.stringify(s)); });
  await p.reload(); await p.waitForSelector('#gGuest', { timeout: 15000 }); await p.waitForTimeout(400); await p.click('#gGuest'); await p.waitForSelector('#cAdult', { timeout: 6000 });
  st = await p.evaluate(() => ({ t: document.querySelector('#overlay .card').textContent, go: document.getElementById('cGo').disabled }));
  ok(/Gizlilik Politikası ve Kullanım Koşulları güncellendi\. Devam etmek için yeni Kullanım Koşulları'nı kabul etmen gerekir\./.test(st.t) && st.go === true, 'eski onayı (2.0) olan oyuncuya girişte "metinler güncellendi" onayı çıkıyor; kutu işaretlenmeden düğme kapalı', st.t.slice(0, 140));
  await p.check('#cAdult'); await p.click('#cGo'); await p.waitForSelector('.lobby', { timeout: 12000 });
  st = await p.evaluate(() => JSON.parse(localStorage.getItem('ao.consent') || 'null')); const me = await S.post(PORT, '/api/me', await p.evaluate(() => JSON.parse(localStorage.getItem('ao.auth'))));
  ok(st && st.v === '3.0' && me.json && (me.json.player || me.json).consent === '3.0', 'yeniden onaydan sonra cihazda ve sunucuda 3.0', JSON.stringify({ c: st && st.v, s: me.json && (me.json.player || me.json).consent }));
  // hesap silme penceresi
  await p.waitForTimeout(1500); await p.evaluate(() => { const o = document.getElementById('overlay'); if (o && o.querySelector('#prLater')) o.querySelector('#prLater').click(); });
  await p.evaluate(() => { const b = document.getElementById('nav-ayar'); b && b.click(); }); await p.waitForSelector('#sDelete', { timeout: 6000 }); await p.evaluate(() => document.getElementById('sDelete').click()); await p.waitForSelector('#delYes', { timeout: 5000 });
  st = await p.evaluate(() => document.querySelector('#overlay .card').textContent);
  ok(/satın alma ve bağlantı kayıtları yasal süre boyunca ayrı tutulur/.test(st) && /bağladıysan e-posta adresin ve Google bağın/.test(st) && /Geri alınamaz/.test(st), 'hesap silme penceresi: "satın alma ve bağlantı kayıtları"; e-posta ve Google bağının da silindiği yazıyor', st.slice(0, 200));
  ok(A.errors.length === 0, 'sayfa hatası yok (Türkçe)', A.errors.join(' || ').slice(0, 300));
  await A.browser.close();
  // İngilizce: bağlantılar #en'e gider; sayfada İngilizce not var
  const B = await L.launch({ lang: 'en' }); const q = B.page;
  await q.goto(URL); await q.evaluate(() => { const l = localStorage.getItem('ao.lang'); localStorage.clear(); if (l) localStorage.setItem('ao.lang', l); }); await q.reload(); await q.waitForSelector('#gGuest', { timeout: 15000 }); await q.waitForTimeout(300);
  await q.click('#gGuest'); await q.waitForSelector('#cAdult', { timeout: 6000 });
  st = await q.evaluate(() => ({ t: document.querySelector('#overlay .card').textContent, links: Array.from(document.querySelectorAll('#overlay a')).map((a) => a.getAttribute('href')) }));
  ok(/You don't need an email, phone number or password to open an account/.test(st.t) && st.links.some((h) => /\/gizlilik#en$/.test(h)) && st.links.some((h) => /\/kosullar#en$/.test(h)), 'İngilizce onay ekranı: yeni cümle; bağlantılar sayfadaki İngilizce nota (#en) gidiyor', st.links.join(' '));
  await q.goto(URL + 'kosullar#en'); st = await q.evaluate(() => { const e = document.getElementById('en'); const r = e && e.getBoundingClientRect(); return { t: e && e.textContent, vis: !!r && r.top > -2 && r.bottom <= innerHeight && r.height > 20 }; });
  ok(st.t && /available in Turkish; the Turkish text is the binding version/.test(st.t) && st.vis, '/kosullar#en: İngilizce not görünüyor', JSON.stringify(st).slice(0, 160));
  ok(B.errors.length === 0, 'sayfa hatası yok (İngilizce)', B.errors.join(' || ').slice(0, 300));
  await B.browser.close();
  // telefonda yasal sayfalar: yatay taşma yok, tablolar alt alta
  const M = await L.launch({ w: 390, h: 844, mobile: true }); const m = M.page; const ov = [];
  for (const u of ['gizlilik', 'kosullar', 'hesap-silme', 'iletisim']) { await m.goto(URL + u); await m.waitForTimeout(200);
    ov.push(await m.evaluate((u) => { const td = document.querySelector('.tablo td'); const cs = td ? getComputedStyle(td) : null; let right = 0, who = '';
      document.querySelectorAll('body *').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width > 0 && r.right > right) { right = r.right; who = e.tagName + ':' + (e.textContent || '').slice(0, 30); } });
      return { u: u, right: Math.round(right), who: right > 390.5 ? who : '', sw: document.documentElement.scrollWidth, block: cs ? cs.display : 'block', lab: td ? getComputedStyle(td, '::before').content : 'yok', font: parseFloat(getComputedStyle(document.body).fontSize) }; }, u));
    await m.screenshot({ path: R + '/tests/out/yasal_tel_' + u + '.png' }); }
  ok(ov.every((o) => o.right <= 390.5 && o.sw <= 390 && o.block === 'block' && o.lab && o.lab !== 'none' && o.font >= 14), 'telefonda (390 piksel) üç yasal sayfa ve İletişim: hiçbir öğe ekranın sağına taşmıyor (üst menü dâhil), tablo hücreleri alt alta ve sütun adıyla, yazı 14 pikselden küçük değil', JSON.stringify(ov));
  await m.goto(URL + 'gizlilik'); await m.evaluate(() => { const t = document.querySelector('.tablo'); t && t.scrollIntoView(); }); await m.screenshot({ path: R + '/tests/out/yasal_tel_gizlilik_tablo.png' });
  // şirket sitesi paketindeki örnek sayfalar da telefonda taşmamalı (siteye olduğu gibi konabilir)
  const sp = [];
  for (const u of ['gizlilik', 'kosullar', 'veri-silme']) { await m.goto('file://' + R + '/' + SP + 'oyunlar/dongu/' + u + '.html'); await m.waitForTimeout(150);
    sp.push(await m.evaluate((u) => { let right = 0; document.querySelectorAll('body *').forEach((e) => { const b = e.getBoundingClientRect(); if (b.width > 0 && b.right > right) right = b.right; }); const td = document.querySelector('.tablo td'); return { u: u, right: Math.round(right), td: td ? getComputedStyle(td).display : '', h1: (document.querySelector('h1') || {}).textContent || '' }; }, u)); }
  ok(sp.every((o) => o.right <= 390.5 && o.td === 'block' && /^Döngü /.test(o.h1)), 'site paketindeki örnek sayfalar telefonda (390 piksel): taşma yok, tablolar alt alta, başlık yerinde', JSON.stringify(sp));
  await m.screenshot({ path: R + '/tests/out/yasal_site_tel.png' });
  await M.browser.close();
  const W = await L.launch({ w: 1366, h: 900 }); await W.page.goto(URL + 'gizlilik'); await W.page.evaluate(() => { const t = document.querySelector('.tablo'); t && t.scrollIntoView(); }); await W.page.screenshot({ path: R + '/tests/out/yasal_masa_gizlilik_tablo.png' });
  const wo = await W.page.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(wo <= 0, 'masaüstünde tablo sayfaya sığıyor', wo); await W.browser.close();
  const log = fs.readFileSync(LOG, 'utf8'); ok(!/TypeError|ReferenceError|unhandled/i.test(log), 'sunucu günlüğünde hata yok', (/[^\n]*(TypeError|ReferenceError|unhandled)[^\n]*/i.exec(log) || [''])[0].slice(0, 200));
  await S.stop(srv);
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(0);
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
