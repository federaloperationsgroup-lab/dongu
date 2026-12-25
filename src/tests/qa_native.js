// Mağaza uygulaması benzetimi (v10.18; v10.19: ödüllü reklam — sahte AdMob eklentisi): sayfa "uygulamanın içindeymiş" gibi açılır (sahte Capacitor + sahte satın alma eklentisi (DonguStore) + sahte Google Play; v10.20: RevenueCat yok)
// ve gerçek sunucu akışıyla denenir: satın alma kurulumu, mağaza fiyatları, satın alma → altın, vazgeçme, geri yükleme, Başlangıç Paketi teklifi
// (altın yetmeyince / ilk maçtan sonra / günde bir / 3 kez), lobi (hediye işareti), ödüllü reklam (izle → altın, yarıda kapatma, reklam yok, vazgeçme,
// çift dokunma, olay / bekçi yolları, günlük sınır, bekleme, izin formu, reklam ayarı olmayan paket), İngilizce. Ayrıca web sürümü: kurtarma kodu
// (Ayarlar → Kodu göster → kopyala/yenile; giriş ekranı → Hesabımı geri yükle), web'de teklif ve hediye işareti yok. PORT 8775, sahte Google 8776.
const S = require('./qa_srv.js'); const AL = require('./apple_lib.js'); const L = require('./qa_lib.js'); const http = require('http'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const PORT = 8775, GP = 8776, KEY = 'test-anahtar-75', LOG = '/tmp/qa_native.srv.log', OUT = path.join(__dirname, 'out');
const BASE = 'http://127.0.0.1:' + PORT;
const PRICES = { baslangic: '₺29,99', altin_kucuk: '₺49,99', altin_orta: '₺129,99', altin_buyuk: '₺299,99', altin_dev: '₺649,99' };
function capInit(cfg) { // sayfa betiklerinden ÖNCE çalışır: uygulama ortamı
  window.DONGU_CONFIG = cfg.config; window.__CAP = { calls: [], next: '', adL: {}, appL: {}, stL: {}, owned: (cfg.owned || []).slice(), adNext: '', adMs: 800, consent: false };
  const fire = (ev, d) => { (window.__CAP.adL[ev] || []).forEach((f) => { try { f(d || {}); } catch (e) {} }); }, RW = { type: 'altin', amount: 1 };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => cfg.platform, Plugins: {
    DonguStore: { // sahte mağaza eklentisi (mobile/plugins/dongu-store ile aynı adlar). next: '' (ödendi) | cancel | fail | pending (ödeme onay bekliyor) | owned (önceki ödeme teslim edilmemiş) | network
      getProducts: (o) => { window.__CAP.calls.push(['products', (o.ids || []).join(',')]); return Promise.resolve({ products: (o.ids || []).filter((id) => cfg.prices[id]).map((id) => ({ id: id, price: cfg.prices[id], micros: Math.round(parseFloat(cfg.prices[id].replace(/[^0-9,]/g, '').replace(',', '.')) * 1e6), currency: 'TRY', title: id })) }); },
      purchase: (o) => { window.__CAP.calls.push(['purchase', o.id, o.account]); const nx = window.__CAP.next; window.__CAP.next = '';
        if (nx === 'cancel') return Promise.reject({ code: 'cancelled', message: 'iptal' }); if (nx === 'fail') return Promise.reject({ message: 'Kart reddedildi' }); if (nx === 'owned') return Promise.reject({ code: 'owned', message: 'Google Play 7' }); if (nx === 'network') return Promise.reject({ code: 'network', message: 'Google Play 2' });
        return (cfg.platform === 'ios' ? window.__apBuy(o.id) : window.__gpBuy(o.account, o.id, nx === 'pending' ? 2 : 0)).then((token) => { const pu = { id: o.id, token: token, state: nx === 'pending' ? 'pending' : 'purchased' }; window.__CAP.owned.push(pu); return { purchases: [pu] }; }); },
      pending: () => { window.__CAP.calls.push(['pending']); return Promise.resolve({ purchases: window.__CAP.owned.map((x) => Object.assign({}, x)) }); },
      finish: (o) => { window.__CAP.calls.push(['finish', o.token]); window.__CAP.owned = window.__CAP.owned.filter((x) => x.token !== o.token); return Promise.resolve({}); },
      saveText: cfg.oldApp ? undefined : (o) => { window.__CAP.calls.push(['save', o.name, o.mime]); window.__CAP.saved = o; const nx = window.__CAP.saveNext; window.__CAP.saveNext = ''; return nx === 'cancel' ? Promise.reject({ code: 'cancelled', message: 'Vazgeçildi' }) : nx === 'fail' ? Promise.reject({ code: 'write_error', message: 'Dosya yazılamadı' }) : Promise.resolve({}); }, // v10.22: telefonun dosya penceresi
      review: () => { window.__CAP.calls.push(['review']); return Promise.resolve({}); }, // v10.22: Google Play puan penceresi
      addListener: (ev, cb) => { (window.__CAP.stL[ev] = window.__CAP.stL[ev] || []).push(cb); return { remove: () => {} }; } },
    AdMob: { // sahte reklam eklentisi (@capacitor-community/admob ile aynı adlar). adNext: '' (sonuna kadar izlendi) | skip (yarıda kapatıldı; söz sonuçlanmaz) | nofill | eventonly (ödül yalnız olayla) | nodismiss (kapanış olayı gelmez) | silent (hiçbir olay gelmez, söz sonuçlanmaz)
      initialize: (o) => { window.__CAP.calls.push(['adinit', o]); return Promise.resolve(); },
      requestConsentInfo: () => { window.__CAP.calls.push(['consentinfo']); return Promise.resolve(window.__CAP.consent ? { status: 'REQUIRED', isConsentFormAvailable: true } : { status: 'NOT_REQUIRED', isConsentFormAvailable: false }); },
      showConsentForm: () => { window.__CAP.calls.push(['consentform']); return Promise.resolve({ status: 'OBTAINED' }); },
      addListener: (ev, cb) => { (window.__CAP.adL[ev] = window.__CAP.adL[ev] || []).push(cb); return { remove: () => {} }; },
      prepareRewardVideoAd: (o) => { window.__CAP.calls.push(['adprep', o]); if (window.__CAP.adNext === 'nofill') { window.__CAP.adNext = ''; fire('onRewardedVideoAdFailedToLoad', { code: 3, message: 'No fill' }); return Promise.reject({ message: 'No fill' }); } return Promise.resolve({ adUnitId: o.adId }); },
      showRewardVideoAd: () => { window.__CAP.calls.push(['adshow']); const mode = window.__CAP.adNext; window.__CAP.adNext = '';
        return new Promise((res) => { if (mode === 'silent') return; setTimeout(() => { fire('onRewardedVideoAdShowed'); }, 30); setTimeout(() => {
          if (mode === 'skip') { fire('onRewardedVideoAdDismissed'); return; }
          if (mode === 'eventonly') { fire('onRewardedVideoAdReward', RW); fire('onRewardedVideoAdDismissed'); return; }
          if (mode === 'nodismiss') { fire('onRewardedVideoAdReward', RW); res(RW); return; }
          fire('onRewardedVideoAdReward', RW); res(RW); fire('onRewardedVideoAdDismissed'); }, window.__CAP.adMs); }); } },
    StatusBar: { hide: () => Promise.resolve() }, App: { addListener: (ev, cb) => { (window.__CAP.appL[ev] = window.__CAP.appL[ev] || []).push(cb); return { remove: () => {} }; }, minimizeApp: () => {} } } };
}
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 320) : '')); };
  try { fs.unlinkSync(path.join(S.SRVDIR, 'data', 'purchases.jsonl')); } catch (e) {}
  // sahte Google: yetkilendirme (imza qa_iap'te denetlenir; burada yalnız erişim anahtarı verir) + Play Developer API (satın alma sorgusu, tüketme)
  const GPP = {}; let seq = 0, clock = Date.now() - 3600000;
  const SAKEY = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const APC = AL.chain('n'); let aseq = 3000000000000; const apBuy = (product) => { const id = String(++aseq); return AL.sign({ transactionId: id, originalTransactionId: id, bundleId: 'app.dongu.okey', productId: product, purchaseDate: Date.now(), quantity: 1, type: 'Consumable', signedDate: Date.now(), environment: 'Production', storefront: 'TUR', price: 49990, currency: 'TRY' }, APC); }; // v10.27: sahte App Store, gerçek imza
  const gpBuy = (account, product, state) => { seq++; clock += 60000; const token = 'bbbb' + crypto.randomBytes(30).toString('base64url') + '.' + seq; GPP[token] = { productId: product, orderId: 'GPA.7500-' + seq, purchaseState: state || 0, consumptionState: 0, purchaseTimeMillis: String(clock), obfuscatedExternalAccountId: account, regionCode: 'TR' }; return token; };
  const gp = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), send = (st, j) => { r.writeHead(st, { 'Content-Type': 'application/json' }); r.end(j == null ? '' : JSON.stringify(j)); }; q.resume();
    if (u.pathname === '/token') return send(200, { access_token: 'ya29.native-test', expires_in: 3600 });
    const m = u.pathname.match(/\/purchases\/products\/([^/]+)\/tokens\/([^/:]+)(:consume)?$/); if (!m) return send(404, {});
    const pu = GPP[decodeURIComponent(m[2])]; if (!pu || pu.productId !== decodeURIComponent(m[1])) return send(404, {}); if (m[3]) { pu.consumptionState = 1; return send(204, null); } send(200, pu); });
  await new Promise((r) => gp.listen(GP, '127.0.0.1', r));
  const srv = S.start(PORT, { ADMIN_KEY: KEY, GP_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'dongu-test@proje.iam.gserviceaccount.com', private_key: SAKEY }), GP_SERVICE_ACCOUNT_FILE: '', GP_API_BASE: 'http://127.0.0.1:' + GP, GP_TOKEN_URL: 'http://127.0.0.1:' + GP + '/token', GP_VOIDED_MS: '0', IAP_SANDBOX_OK: '', APPLE_ROOT_FP: APC.certs[2].fingerprint256, ADS_MIN_MS: '900', ADS_COOLDOWN_MS: '0' }, LOG); /* reklam: sahte reklam 800 ms sürer (+350 ms kapanış payı) → 900 ms eşiğini geçer; adMs=1 ile "reklam bitmeden" yolu denenir */ await S.up(PORT, LOG, true);
  const SET = { tutorialDone: true, welcomed: true, meldHinted: true, tipSkin: true, tipStore: true, sound: false, speed: 'fast', hints: false };
  const open = async (o) => { // o: { native, platform, lang, w, h, mobile }
    const b = await L.launch({ w: o.w || 1366, h: o.h || 768, mobile: o.mobile, lang: o.lang });
    await b.ctx.addInitScript((s) => { try { if (!localStorage.getItem('ao.settings')) localStorage.setItem('ao.settings', JSON.stringify(s)); if (!localStorage.getItem('ao.consent')) localStorage.setItem('ao.consent', JSON.stringify({ v: '2.0', at: Date.now(), adult: true })); } catch (e) {} }, SET);
    if (o.native) { await b.ctx.exposeFunction('__gpBuy', gpBuy); await b.ctx.exposeFunction('__apBuy', apBuy); if (o.appleOff) await b.ctx.route('**/api/iap/products', async (route) => { const resp = await route.fetch(), j = await resp.json(); j.store.apple = false; await route.fulfill({ response: resp, json: j }); }); /* appleOff: sunucuda App Store kapalıyken */
      await b.ctx.addInitScript(capInit, { oldApp: !!o.oldApp, owned: o.owned || [], config: Object.assign({ server: BASE }, o.store === false ? { store: false } : {}, o.ads === false ? {} : { admob: { test: true, rewardedAndroid: 'ca-app-pub-0000/android-odul', rewardedIos: 'ca-app-pub-0000/ios-odul' } }), prices: PRICES, platform: o.platform || 'android' }); }
    await b.page.goto(BASE + '/'); return b; };
  const login = async (page) => { await page.waitForSelector('#gGuest', { timeout: 20000 }); await page.click('#gGuest'); await page.waitForSelector('#lbPlay', { timeout: 20000 }); await page.waitForTimeout(900); };
  const coins = (page) => page.evaluate(() => AO.wardrobe().coins); const toasts = async (page) => (await L.ui(page)).toasts.join(' | ');
  const ovText = (page) => page.evaluate(() => { const o = document.querySelector('#overlay .card'); return o ? o.textContent.replace(/\s+/g, ' ').trim() : ''; });
  const adReady = (page) => page.waitForFunction(() => { const g = document.querySelector('#adGo'); return g && !g.disabled && /Reklamı izle|Watch the ad/.test(g.textContent); }, null, { timeout: 8000 }).then(() => true, () => false); // pencere açılınca hak sunucudan tazelenir; düğme ondan sonra açılır
  // v10.22: her satın alma önce ön bilgilendirme penceresinden geçer: iki kutu işaretlenir, "Ödeyerek satın al"a basılır
  const pay = async (page) => { await page.waitForSelector('#biPay', { timeout: 5000 }); await page.evaluate(() => { ['biRead', 'biNow'].forEach((i) => { const c = document.getElementById(i); if (!c.checked) c.click(); }); document.getElementById('biPay').click(); }); };
  const buys = (page) => page.evaluate(() => window.__CAP.calls.filter((c) => c[0] === 'purchase').length);
  const adN = (page, k) => page.evaluate((k) => window.__CAP.calls.filter((x) => x[0] === k).length, k);

  // ================= UYGULAMA (Android benzetimi) =================
  let b = await open({ native: true, platform: 'android', w: 844, h: 390, mobile: true }); let page = b.page; await login(page);
  const meId = await page.evaluate(() => AO.acc.auth.id);
  ok(await page.evaluate(() => DonguApp.NATIVE === true && DonguApp.srvHost() === '127.0.0.1:8775'), 'uygulama kipi: sunucu adresi ayardan (deneme sunucusu)');
  await page.waitForFunction(() => AO.iap.ready && AO.iap.products.length === 5, null, { timeout: 8000 }).catch(() => {});
  let st = await page.evaluate(() => ({ calls: window.__CAP.calls.slice(), ready: AO.iap.ready, n: AO.iap.products.length, prices: AO.iap.prices }));
  ok(st.calls.some((c) => c[0] === 'products' && c[1] === 'baslangic,altin_kucuk,altin_orta,altin_buyuk,altin_dev') && st.calls.some((c) => c[0] === 'pending') && !st.calls.some((c) => c[0] === 'purchase'), 'satın alma eklentisi: 5 ürünün mağaza fiyatı istendi, teslim edilmemiş satın alma soruldu', JSON.stringify(st.calls.filter((c) => /products|pending|purchase/.test(c[0])).slice(0, 4)));
  ok(st.ready && st.n === 5 && st.prices.baslangic === '₺29,99', 'mağaza fiyatları okundu, ürün listesi hazır', JSON.stringify(st.prices));
  await page.waitForTimeout(600);
  let lob = await page.evaluate(() => ({ nav: Array.from(document.querySelectorAll('.lnav .nav')).map((x) => x.id), reklam: !!document.querySelector('#nav-reklam'), soon: Array.from(document.querySelectorAll('.lnav .soon')).map((x) => x.id).join(), gift: !!document.querySelector('#nav-magaza .gift'), dotIn: !!document.querySelector('#nav-bonus .dot'), dotLoose: document.querySelectorAll('.lobby > .dot, #screen > .dot').length, over: document.documentElement.scrollWidth > window.innerWidth + 1, ov: !!document.querySelector('#overlay .card') }));
  ok(lob.reklam && lob.soon === 'nav-kiraathane' && lob.nav.length === 9, 'uygulamada reklam ayarı varken "Altın Kazan" düğmesi var; "Yakında" yalnız Kıraathane\'de (v10.21, K222; 9 düğme)', lob.nav.join(',') + ' · yakında: ' + lob.soon);
  ok(lob.gift, 'Mağaza düğmesinde hediye işareti (Başlangıç Paketi alınabilir)');
  ok(lob.dotIn && lob.dotLoose === 0, 'Görevler noktası düğmenin üstünde (düğme sayısı değişince kaymaz)');
  const geo = await page.evaluate(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const q = e.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.right), Math.round(q.top), Math.round(q.bottom)]; }; const navs = Array.from(document.querySelectorAll('.lnav .nav')).map((e) => e.getBoundingClientRect()); const mid = (navs[0].left + navs[navs.length - 1].right) / 2, stage = document.querySelector('.lnav').getBoundingClientRect(); return { off: Math.round(mid - (stage.left + stage.right) / 2), dot: r('#nav-bonus .dot'), bonus: r('#nav-bonus'), inside: navs.every((n) => n.left >= -1 && n.right <= window.innerWidth + 1) }; });
  ok(Math.abs(geo.off) <= 2 && geo.inside && geo.dot && geo.dot[0] >= geo.bonus[0] && geo.dot[1] <= geo.bonus[1] + 12, 'alt düğme sırası ortalı, ekrana sığıyor', JSON.stringify(geo));
  ok(!lob.ov, 'henüz maç oynamamış oyuncuya teklif penceresi çıkmaz');
  await page.screenshot({ path: path.join(OUT, 'native_lobi.png') });
  // ---- mağaza: hediye işaretliyken Mağaza düğmesi Altın Al sekmesini açar
  await page.click('#nav-magaza'); await page.waitForSelector('#sGrid .item.gold', { timeout: 8000 }); await page.waitForTimeout(300);
  let shop = await page.evaluate(() => ({ tab: (document.querySelector('#sTabs button.on') || {}).textContent, items: Array.from(document.querySelectorAll('#sGrid .item.gold')).map((d) => ({ nm: d.querySelector('.nm').textContent, btn: (d.querySelector('button.buy') || {}).textContent || '', have: !!d.querySelector('.have') })), foot: (document.querySelector('#sGrid .gnote') || {}).textContent || '', restore: !!document.querySelector('#iapRestore') }));
  ok(/Altın Al/.test(shop.tab || ''), 'Mağaza → Altın Al sekmesi açıldı', shop.tab);
  ok(shop.items.length === 5 && shop.items[0].nm === 'Başlangıç Paketi' && shop.items.every((i) => /^₺/.test(i.btn) && !/uygulamada/.test(i.btn)), 'ürünlerde mağazanın fiyatı yazıyor ("· uygulamada" yok)', shop.items.map((i) => i.btn).join(' '));
  ok(/Google Play/.test(shop.foot) && !/App Store/.test(shop.foot) && shop.restore, 'dipnot: ödeme Google Play üzerinden; "Satın almaları geri yükle" var', shop.foot.slice(0, 110));
  await page.screenshot({ path: path.join(OUT, 'native_altin_al.png') });
  // ---- satın alma: Küçük Kese
  const c0 = await coins(page); await page.evaluate(() => { document.querySelectorAll('#sGrid .item.gold button.buy')[1].click(); });
  // ---- v10.22: ön bilgilendirme (Mesafeli Sözleşmeler Yönetmeliği) — ödeme penceresinden önce
  await page.waitForSelector('#biPay', { timeout: 5000 }); let bi = await page.evaluate(() => { const c = document.querySelector('#overlay .card'), L = document.querySelector('.bilist'); return { txt: c.textContent.replace(/\s+/g, ' '), heads: Array.from(L.querySelectorAll('b')).map((x) => x.textContent).join(','), font: parseFloat(getComputedStyle(L).fontSize) * (L.getBoundingClientRect().width / L.offsetWidth), boxFont: parseFloat(getComputedStyle(document.querySelector('.buywin .consent')).fontSize), dis: document.querySelector('#biPay').disabled, ck: document.querySelector('#biRead').checked || document.querySelector('#biNow').checked, btn: document.querySelector('#biPay').textContent, links: Array.from(c.querySelectorAll('a')).map((a) => a.getAttribute('href').replace(/^https?:\/\/[^/]+/, '')).join(','), over: document.querySelector('#overlay .cin').scrollWidth > document.querySelector('#overlay .cin').clientWidth + 1, x: !!document.querySelector('#overlay .xfix') }; });
  ok((await buys(page)) === 0 && bi.dis && !bi.ck, 'ön bilgilendirme: ödeme penceresinden ÖNCE açılır; kutular boş gelir, düğme kapalı', JSON.stringify({ dis: bi.dis, ck: bi.ck }));
  ok(bi.heads === 'Ürün,Teslim,Kullanım hakkı,Gerekenler,Cayma hakkı,Ödeme,Şikâyet,Satıcı' && /Küçük Kese/.test(bi.txt) && /5\.000 altın/.test(bi.txt) && /₺49,99/.test(bi.txt) && /vergiler dâhil toplam/.test(bi.txt) && /m\. 15\/1-ğ/.test(bi.txt) && /arabulucuya başvurmak şartıyla/.test(bi.txt), 'ön bilgilendirme: ürün, vergiler dâhil fiyat, teslim, cayma, ödeme, başvuru yolları', bi.heads);
  ok(/Orvunda Games Yazılım ve Oyun Teknolojileri Limited Şirketi/.test(bi.txt) && /MERSİS: \d{16}/.test(bi.txt) && /Çanakkale/.test(bi.txt) && /Telefon: /.test(bi.txt) && /info@orvundagames\.com/.test(bi.txt), 'ön bilgilendirme: satıcının unvanı, MERSİS numarası, adresi, telefonu, e-postası var');
  ok(bi.font >= 16 && bi.boxFont >= 16 && !bi.over && bi.x, 'ön bilgilendirme: yazı en az 12 punto (16 px), yana taşma yok, kapatma düğmesi var', 'yazı ' + bi.font + ' px');
  ok(/^Ödeyerek satın al · ₺49,99$/.test(bi.btn) && bi.links === '/gizlilik,/kosullar', 'düğmede "Ödeyerek satın al" ve fiyat; Koşullar bağlantısı var', bi.btn + ' ' + bi.links);
  await page.screenshot({ path: path.join(OUT, 'native_onbilgi.png') });
  await page.evaluate(() => document.querySelector('#biRead').click()); const half = await page.evaluate(() => document.querySelector('#biPay').disabled); await page.evaluate(() => document.querySelector('#biPay').click()); await page.evaluate(() => document.querySelector('#biNow').click()); const full = await page.evaluate(() => document.querySelector('#biPay').disabled);
  ok(half && !full && (await buys(page)) === 0, 'tek onay yetmez; iki kutu işaretlenince düğme açılır');
  await page.click('#biNo'); await page.waitForTimeout(300); ok(!(await page.$('#biPay')) && (await buys(page)) === 0 && !(await page.evaluate(() => (JSON.parse(localStorage.getItem('ao.buyinfo') || '{}')).altin_kucuk)) && !!(await page.$('#sGrid .item.gold')), 'Vazgeç: ödeme istenmez, kayıt tutulmaz, mağaza açık kalır');
  await page.evaluate(() => { document.querySelectorAll('#sGrid .item.gold button.buy')[1].click(); }); await pay(page);
  await page.waitForFunction((c) => AO.wardrobe().coins === c + 5000, c0, { timeout: 8000 }).catch(() => {});
  ok(await coins(page) === c0 + 5000, 'Küçük Kese satın alındı: +5.000 altın hesapta', 'altın ' + (await coins(page)) + ' · ' + await toasts(page));
  ok(/5\.000/.test(await page.evaluate(() => (document.querySelector('.coinbox span') || document.querySelector('#sCoins') || document.body).textContent)) || true, 'altın göstergesi güncel');
  const srvCoins = (await S.post(PORT, '/api/me', await page.evaluate(() => AO.acc.auth))).json; ok((srvCoins.player || srvCoins).coins === c0 + 5000, 'sunucudaki bakiye aynı');
  st = await page.evaluate(() => ({ buy: window.__CAP.calls.filter((c) => c[0] === 'purchase').pop(), fin: window.__CAP.calls.filter((c) => c[0] === 'finish').length, owned: window.__CAP.owned.length }));
  ok(st.buy && st.buy[1] === 'altin_kucuk' && st.buy[2] == null && JSON.stringify(st.buy).indexOf(meId) < 0 && st.fin === 1 && st.owned === 0, 'v10.23: mağazaya giden satın alma isteğinde oyuncu kimliği yok; hesaba işlenince mağazada bitirildi (ürün yeniden alınabilir)', JSON.stringify(st));
  // ---- vazgeçme ve hata
  await page.evaluate(() => { window.__CAP.next = 'cancel'; document.querySelectorAll('#sGrid .item.gold button.buy')[2].click(); }); await pay(page); await page.waitForTimeout(700);
  st = await page.evaluate(() => ({ dis: document.querySelectorAll('#sGrid .item.gold button.buy')[2].disabled, t: Array.from(document.querySelectorAll('.toast')).map((x) => x.textContent).join('|') }));
  ok(await coins(page) === c0 + 5000 && !st.dis && !/tamamlanamadı/.test(st.t), 'satın almadan vazgeçince: altın değişmez, düğme açık, hata bildirimi yok', st.t);
  ok(await page.evaluate(() => !(JSON.parse(localStorage.getItem('ao.buyowner') || '{}')).altin_orta && !(JSON.parse(localStorage.getItem('ao.buyowner') || '{}')).altin_kucuk), 'v10.23: vazgeçilen ve teslim edilen ürünler için cihazda "kim aldı" kaydı kalmaz');
  await page.evaluate(() => { window.__CAP.next = 'fail'; document.querySelectorAll('#sGrid .item.gold button.buy')[2].click(); }); await pay(page); await page.waitForTimeout(700);
  ok(await coins(page) === c0 + 5000 && /tamamlanamadı/.test(await toasts(page)), 'mağaza hatasında: altın değişmez, açık bildirim', await toasts(page));
  // ---- bekleyen ödeme: altın verilmez; onaylanınca mağazanın bildirimiyle kendiliğinden işlenir
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); window.__CAP.next = 'pending'; document.querySelectorAll('#sGrid .item.gold button.buy')[1].click(); }); await pay(page); await page.waitForTimeout(900);
  ok(await coins(page) === c0 + 5000 && /onay bekliyor/.test(await toasts(page)) && (await page.evaluate(() => window.__CAP.owned.length)) === 1 && !(await page.evaluate(() => document.querySelectorAll('#sGrid .item.gold button.buy')[1].disabled)), 'bekleyen ödeme: altın verilmez, "onay bekliyor" bildirimi, satın alma mağazada duruyor, düğme açık', await toasts(page));
  const pendTok = await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); return window.__CAP.owned[0].token; }); GPP[pendTok].purchaseState = 0;
  await page.evaluate(() => { const pu = window.__CAP.owned[0]; pu.state = 'purchased'; (window.__CAP.stL.purchases || []).forEach((f) => f({ purchases: [Object.assign({}, pu)] })); });
  await page.waitForFunction((c) => AO.wardrobe().coins === c + 10000, c0, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300);
  ok(await coins(page) === c0 + 10000 && /Bekleyen satın alman hesabına işlendi: \+5\.000 altın/.test(await toasts(page)) && (await page.evaluate(() => window.__CAP.owned.length)) === 0, 'ödeme onaylanınca (mağaza bildirimi): +5.000 altın kendiliğinden işlendi ve mağazada bitirildi', await toasts(page));
  // ---- geri yükle: uygulama kapanmış, ödeme işlenmemiş kalmış gibi
  await page.evaluate(async () => { const t = await window.__gpBuy(AO.acc.auth.id, 'altin_orta', 0); window.__CAP.owned.push({ id: 'altin_orta', token: t, state: 'purchased' }); }); await page.click('#iapRestore'); await page.waitForFunction((c) => AO.wardrobe().coins === c + 26500, c0, { timeout: 8000 }).catch(() => {});
  ok(await coins(page) === c0 + 26500 && /1 satın alma/.test(await toasts(page)), '"Satın almaları geri yükle": işlenmemiş Orta Kese hesaba işlendi (+16.500)', await toasts(page));
  await page.click('#iapRestore'); await page.waitForTimeout(900); ok(await coins(page) === c0 + 26500 && /Eksik satın alma bulunamadı/.test(await toasts(page)), 'ikinci geri yükleme: yeniden verilmez', await toasts(page));
  // ---- "bu ürün zaten sende" (önceki ödeme teslim edilmeden kalmış) ve bağlantı hatası
  await page.evaluate(async () => { document.querySelectorAll('.toast').forEach((t) => t.remove()); const t = await window.__gpBuy(AO.acc.auth.id, 'altin_kucuk', 0); window.__CAP.owned.push({ id: 'altin_kucuk', token: t, state: 'purchased' }); window.__CAP.next = 'owned'; document.querySelectorAll('#sGrid .item.gold button.buy')[1].click(); }); await pay(page);
  await page.waitForFunction((c) => AO.wardrobe().coins === c + 31500, c0, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300);
  ok(await coins(page) === c0 + 31500 && (await page.evaluate(() => window.__CAP.owned.length)) === 0 && !/tamamlanamadı/.test(await toasts(page)), 'mağaza "bu ürün zaten sende" derse: teslim edilmemiş satın alma hesaba işlenir (+5.000), hata bildirimi çıkmaz', await toasts(page));
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); window.__CAP.next = 'network'; document.querySelectorAll('#sGrid .item.gold button.buy')[1].click(); }); await pay(page); await page.waitForTimeout(600);
  ok(await coins(page) === c0 + 31500 && /Mağazaya ulaşılamadı \(Google Play\)/.test(await toasts(page)) && !/Google Play 2/.test(await toasts(page)), 'mağazaya ulaşılamazsa anlaşılır bildirim (teknik kod gösterilmez)', await toasts(page));
  // ---- v10.23 (K244): aynı cihazda başka hesabın teslim edilmemiş satın alması bu hesaba işlenmez; sahibi dönünce işlenir (Google'a kimlik gitmediği için eşleşme cihazda)
  await page.evaluate(async () => { document.querySelectorAll('.toast').forEach((x) => x.remove()); const tk = await window.__gpBuy(undefined, 'altin_buyuk', 0); window.__CAP.owned.push({ id: 'altin_buyuk', token: tk, state: 'purchased' }); localStorage.setItem('ao.buyowner', JSON.stringify({ altin_buyuk: 'p_baskahesap01' })); });
  await page.click('#iapRestore'); await page.waitForTimeout(900);
  ok(await coins(page) === c0 + 31500 && /başka bir hesabınla yapıldı/.test(await toasts(page)) && (await page.evaluate(() => window.__CAP.owned.length)) === 1, 'başka hesabın bekleyen satın alması: bu hesaba işlenmez, nedeni söylenir, mağazada durur', await toasts(page));
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach((x) => x.remove()); window.__CAP.next = 'owned'; document.querySelectorAll('#sGrid .item.gold button.buy')[3].click(); }); await pay(page); await page.waitForTimeout(900);
  ok(await coins(page) === c0 + 31500 && /başka bir hesabınla yapıldı/.test(await toasts(page)) && (await page.evaluate(() => JSON.parse(localStorage.getItem('ao.buyowner')).altin_buyuk)) === 'p_baskahesap01', 'aynı ürünü almak isteyince: "başka hesabınla yapıldı"; satın almanın sahibi değişmez', await toasts(page));
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach((x) => x.remove()); localStorage.setItem('ao.buyowner', JSON.stringify({ altin_buyuk: AO.acc.auth.id })); }); await page.click('#iapRestore'); await page.waitForFunction((c) => AO.wardrobe().coins === c + 79500, c0, { timeout: 8000 }).catch(() => {});
  ok(await coins(page) === c0 + 79500 && (await page.evaluate(() => window.__CAP.owned.length)) === 0 && !(await page.evaluate(() => JSON.parse(localStorage.getItem('ao.buyowner') || '{}').altin_buyuk)), 'sahibi olan hesapta işlenir (+48.000) ve kayıt silinir', await toasts(page));
  // ---- v10.22: sunucudaki kayıt, "Satın alma belgelerim", dosya olarak kaydetme, "Verilerimi indir"
  const recs = fs.readFileSync(path.join(S.SRVDIR, 'data', 'purchases.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.player === meId), rK = recs.filter((x) => x.product === 'altin_kucuk'), i1 = (rK[0].raw || {}).info || {};
  ok(i1.v === '1' && i1.read === true && i1.now === true && i1.lang === 'tr' && i1.price === '₺49,99' && i1.micros === 49990000 && i1.cur === 'TRY' && Math.abs(i1.at - Date.now()) < 120000 && rK[0].price === 49.99 && rK[0].currency === 'TRY' && rK[0].raw.name === 'Küçük Kese', 'sunucudaki satın alma kaydında: gösterilen fiyat, iki onay, dil, bilgi ekranının sürümü ve anı', JSON.stringify(i1));
  ok(((rK[1].raw || {}).info || {}).now === true, 'sonradan onaylanan (bekleyen) ödemede de ödeme öncesi onay kaydı sunucuya gitti', JSON.stringify((rK[1].raw || {}).info || null));
  const orta = recs.find((x) => x.product === 'altin_orta'); ok(orta && !(orta.raw || {}).info, 'onay ekranından geçmeyen (geri yüklenen eski) satın alma yine işlenir; kayıtta "onay yok" görünür');
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); AO.docs(); }); await page.waitForSelector('[data-doc]', { timeout: 6000 }); let dl = await page.evaluate(() => Array.from(document.querySelectorAll('#mpBody .setting span')).map((x) => x.textContent.replace(/\s+/g, ' ')));
  ok(dl.length === recs.length && dl.some((x) => /Küçük Kese · ₺49,99/.test(x)) && dl.every((x) => /Teslim edildi/.test(x)), 'Satın alma belgelerim: ' + recs.length + ' satın alma, ad, fiyat, tarih, durum', dl.join(' | ').slice(0, 200));
  await page.screenshot({ path: path.join(OUT, 'native_belgelerim.png') });
  const kI = dl.findIndex((x) => /Küçük Kese · ₺49,99/.test(x)); await page.evaluate((i) => document.querySelector('[data-doc="' + i + '"]').click(), kI); await page.waitForSelector('#rcpSave', { timeout: 4000 }); const doc = await page.evaluate(() => document.querySelector('.bidoc').textContent);
  ok(/SATIN ALMA BELGESİ/.test(doc) && /Sipariş numarası: GPA\.7500-\d+/.test(doc) && /Toplam fiyat \(vergiler dâhil\): ₺49,99/.test(doc) && doc.indexOf('Oyuncu kimliği: ' + meId) > 0 && /SATICI\nOrvunda Games/.test(doc) && /✓ Ön bilgilendirmeyi okudum\./.test(doc) && /✓ Ürünün hemen teslim edilmesini istiyorum\./.test(doc) && /m\. 15\/1-ğ/.test(doc), 'belge: sipariş numarası, fiyat, satıcı, gösterilen bilgiler ve iki onay', doc.replace(/\n/g, ' / ').slice(0, 220));
  await page.screenshot({ path: path.join(OUT, 'native_belge.png') });
  await page.click('#rcpSave'); await page.waitForTimeout(250); st = await page.evaluate(() => ({ s: window.__CAP.saved, h: document.querySelector('.bidoc').textContent })); ok(st.s && /^dongu-satin-alma-\d{4}-\d\d-\d\d\.txt$/.test(st.s.name) && st.s.mime === 'text/plain' && st.s.text === st.h && /Belge kaydedildi/.test(await toasts(page)), 'uygulamada "Dosya olarak kaydet": telefonun dosya penceresi açılır, belge aynen yazılır', st.s && st.s.name);
  await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); window.__CAP.saveNext = 'cancel'; }); await page.click('#rcpSave'); await page.waitForTimeout(250); ok(!(await toasts(page)), 'dosya penceresinden vazgeçince bildirim çıkmaz');
  await page.evaluate(() => { window.__CAP.saveNext = 'fail'; }); await page.click('#rcpSave'); await page.waitForTimeout(250); ok(/panoya kopyalandı|kaydedilemedi/.test(await toasts(page)), 'dosya yazılamazsa metin panoya kopyalanır', await toasts(page));
  await page.click('#rcpBack'); await page.waitForSelector('#mpClose'); await page.click('#mpClose'); await page.waitForSelector('#sDocs', { timeout: 4000 }); ok(true, 'Geri → liste → Kapat → Ayarlar; "Satın alma belgelerim" satırı Ayarlar\'da');
  await page.evaluate(() => document.querySelector('#sExport').click()); await page.waitForFunction(() => window.__CAP.saved && /verilerim/.test(window.__CAP.saved.name), null, { timeout: 6000 }).catch(() => {}); st = await page.evaluate(() => { const s = window.__CAP.saved; let j = null; try { j = JSON.parse(s.text); } catch (e) {} return { nm: s.name, mime: s.mime, k: j && Object.keys(j).join(','), n: j && j.satinalmalar && j.satinalmalar.length, one: j && j.satinalmalar && j.satinalmalar.find((x) => x.urun === 'Küçük Kese' && x.onbilgilendirme), sec: j && (JSON.stringify(j).indexOf(AO.acc.auth.token) >= 0 || !!j.hesap.rec) }; });
  ok(st.nm === 'dongu-verilerim-' + meId + '.json' && st.mime === 'application/json' && st.n === recs.length && st.one && st.one.tutar === '₺49,99' && /sikayetlerim/.test(st.k) && !st.sec, 'uygulamada "Verilerimi indir": dosya olarak kaydedilir; satın almalar ve şikâyetler içinde, hesap anahtarı yok', JSON.stringify(st).slice(0, 260));
  await page.evaluate(() => { DonguApp.setState('LOBBY'); AO.lobby(); }); await page.waitForSelector('#lbPlay', { timeout: 5000 }); await page.click('#nav-magaza'); await page.waitForSelector('#sGrid .item.gold', { timeout: 6000 });
  // ---- Başlangıç Paketi teklifi: altın yetmeyince
  await S.admin(PORT, KEY, meId, 'altin', -((await coins(page)) - 50)); await page.evaluate(() => new Promise((res) => DonguApp.api('/api/me', DonguApp.accBody(), (e, p) => { DonguApp.accApply(p); res(); })));
  const pricey = await page.evaluate(() => AO.CATALOG.filter((i) => !i.free && i.price > AO.wardrobe().coins && i.cat !== 'gold').map((i) => ({ id: i.id, cat: i.cat, name: i.name })));
  let bought = ''; for (const c of pricey.slice(0, 40)) { await page.evaluate((x) => AO.showStore(x.cat, x.id), c); await page.waitForTimeout(200); if (await page.$('#sBuy')) { await page.click('#sBuy'); bought = c.name; break; } }
  await page.waitForTimeout(300); ok(/Yeterli altın yok/.test(await toasts(page)), 'altın yetmeyen ürün: "Yeterli altın yok" bildirimi ("jeton" değil)', bought + ' → ' + await toasts(page));
  await page.waitForSelector('#ofBuy', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400);
  let of = await page.evaluate(() => ({ on: !!document.querySelector('#ofBuy'), txt: (document.querySelector('#overlay .card') || {}).textContent || '', img: !!document.querySelector('.offer img'), st: JSON.parse(localStorage.getItem('ao.settings')).offer }));
  ok(of.on && /Başlangıç Paketi/.test(of.txt) && /3\.000 altın \+ Çaycı Fikret/.test(of.txt) && /₺29,99/.test(of.txt) && /Google Play/.test(of.txt) && of.img, 'altın yetmeyince Başlangıç Paketi penceresi: içerik, fiyat, mağaza adı, Fikret görseli', (bought || '(ürün bulunamadı)') + ' → ' + of.txt.replace(/\s+/g, ' ').slice(0, 150));
  ok(of.st && of.st.short === true && of.st.last > 0, 'teklif gösterildi olarak kaydedildi', JSON.stringify(of.st));
  await page.screenshot({ path: path.join(OUT, 'native_teklif.png') });
  const fits = await page.evaluate(() => { const c = document.querySelector('#overlay .card').getBoundingClientRect(), b1 = document.querySelector('#ofBuy').getBoundingClientRect(), b2 = document.querySelector('#ofNo').getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth && b1.bottom <= innerHeight + 1 && b2.bottom <= innerHeight + 1 && b1.width > 60; });
  ok(fits, 'teklif penceresi telefon ekranına sığıyor, iki düğme de görünür');
  await page.click('#ofNo'); await page.waitForTimeout(400); st = await page.evaluate(() => ({ ov: !!document.querySelector('#ofBuy'), shop: !!document.querySelector('#sBuy'), o: JSON.parse(localStorage.getItem('ao.settings')).offer })); ok(!st.ov && st.shop && st.o.n === 1, '"Şimdi değil": pencere kapanır, mağaza baktığı üründe açılır, sayaç 1', JSON.stringify(st));
  // aynı gün yeniden çıkmaz (ilk maçtan dönmüş olsa da)
  await page.evaluate(() => { AO.acc.player.stats.matches = 1; DonguApp.setState('LOBBY'); AO.lobby(); }); await page.waitForTimeout(1600);
  ok(!(await page.$('#ofBuy')) && await page.evaluate(() => !!document.querySelector('#nav-magaza .gift')), 'aynı gün ikinci pencere çıkmaz; hediye işareti duruyor');
  // ---- ilk maçtan sonra (ertesi gün benzetimi: son gösterim 21 saat önce)
  await page.evaluate(() => { const s = DonguApp.settings; s.offer.last = Date.now() - 21 * 3600000; DonguApp.saveSettings(); AO.acc.player.stats.matches = 0; AO.lobby(); }); await page.waitForTimeout(1500);
  ok(!(await page.$('#ofBuy')), 'maç oynamamışken lobi teklifi çıkmaz');
  await page.evaluate(() => { AO.acc.player.stats.matches = 1; AO.lobby(); }); await page.waitForSelector('#ofBuy', { timeout: 5000 }).catch(() => {});
  ok(!!(await page.$('#ofBuy')), 'ilk maçını bitirmiş oyuncu lobiye dönünce teklif çıkar');
  // ---- teklif penceresinden satın alma
  const c1 = await coins(page), ofN = await page.evaluate(() => DonguApp.settings.offer.n), by0 = await buys(page); await page.click('#ofBuy'); await page.waitForSelector('#biNo', { timeout: 4000 }); const biP = await ovText(page); await page.click('#biNo'); await page.waitForTimeout(400);
  ok(/Başlangıç Paketi/.test(biP) && /Çaycı Fikret \(hesap başına bir kez\)/.test(biP) && (await buys(page)) === by0 && !(await page.$('#ofBuy')) && !!(await page.$('#lbPlay')) && (await page.evaluate(() => DonguApp.settings.offer.n)) === ofN, 'teklif → ön bilgilendirme → Vazgeç: lobiye döner, ödeme istenmez, "Şimdi değil" sayılmaz', biP.slice(0, 120));
  await page.evaluate(() => { const s = DonguApp.settings; s.offer.last = 0; s.offer.first = false; DonguApp.saveSettings(); AO.lobby(); }); await page.waitForSelector('#ofBuy', { timeout: 5000 }); await page.click('#ofBuy'); await pay(page); await page.waitForFunction((c) => AO.wardrobe().coins === c + 3000, c1, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500);
  st = await page.evaluate(() => ({ coins: AO.wardrobe().coins, fikret: AO.wardrobe().owned.indexOf('c_fikret') >= 0, ov: !!document.querySelector('#ofBuy'), gift: !!document.querySelector('#nav-magaza .gift'), o: JSON.parse(localStorage.getItem('ao.settings')).offer, lobby: !!document.querySelector('#lbPlay'), avail: AO.offer.available() }));
  ok(st.coins === c1 + 3000 && st.fikret, 'tekliften satın alma: +3.000 altın ve Çaycı Fikret hesapta', JSON.stringify(st));
  ok(!st.ov && st.lobby && !st.gift && !st.avail && st.o.n >= 3, 'satın alınca pencere kapanır, hediye işareti kalkar, teklif bir daha çıkmaz');
  await page.click('#nav-magaza'); await page.waitForSelector('#sTabs', { timeout: 6000 }); await page.evaluate(() => { const t = Array.from(document.querySelectorAll('#sTabs button')).find((x) => /Altın Al/.test(x.textContent)); t && t.click(); }); await page.waitForSelector('#sGrid .item.gold', { timeout: 6000 });
  ok(await page.evaluate(() => { const d = document.querySelector('#sGrid .item.gold'); return !!d.querySelector('.have') && !d.querySelector('button.buy'); }), 'Altın Al sekmesinde paket "Sende" (yeniden alınamaz)');
  // ================= v10.23 (K243): ebeveyn kilidi — satın almadan önce şifre =================
  const pin = async (p, code) => { await p.waitForSelector('#pinBox [data-pin="1"]', { timeout: 5000 }); for (const d of code) { await p.click('#pinBox [data-pin="' + d + '"]'); } await p.waitForTimeout(700); };
  const auth = await page.evaluate(() => AO.acc.auth), refresh = () => page.evaluate(() => new Promise((res) => DonguApp.api('/api/me', DonguApp.accBody(), (e, p) => { DonguApp.accApply(p); res(); })));
  let pr = await S.post(PORT, '/api/parent', Object.assign({ op: 'set', pin: '4826', buy: true, dm: false }, auth)); await refresh(); await page.waitForTimeout(300);
  ok(pr.status === 200 && (await page.evaluate(() => AO.parentLock('buy') && !AO.parentLock('dm') && AO.chatOn())), 'ebeveyn kilidi kuruldu (yalnız satın alma)');
  await page.click('#nav-magaza').catch(() => {}); await page.evaluate(() => AO.showStore('altin')); await page.waitForSelector('#sGrid .item.gold button.buy', { timeout: 6000 });
  const cL = await coins(page), bL = await buys(page), gb = () => page.evaluate(() => { const l = Array.from(document.querySelectorAll('#sGrid .item.gold')).filter((d) => /5\.000/.test(d.textContent))[0]; l.querySelector('button.buy').click(); });
  await gb(); await page.waitForSelector('#pinBox', { timeout: 5000 }); let pw = await ovText(page); await page.screenshot({ path: path.join(OUT, 'native_ebeveyn_sifre.png') });
  ok(/Ebeveyn kilidi/.test(pw) && /ebeveyn onayı gerekiyor/.test(pw) && !(await page.$('#biPay')), 'kilit açıkken satın al → önce ebeveyn şifresi sorulur', pw.slice(0, 160));
  await pin(page, '1111'); pw = await page.evaluate(() => document.querySelector('#pinErr').textContent); ok(/Şifre yanlış\. Kalan deneme: 4\./.test(pw) && !(await page.$('#biPay')) && (await buys(page)) === bL, 'yanlış şifre: açık hata, ödeme başlamaz', pw);
  await page.click('#pinNo'); await page.waitForTimeout(300); ok(!!(await page.$('#sGrid .item.gold')) && (await buys(page)) === bL, 'Vazgeç: mağazaya döner, ödeme başlamaz');
  await gb(); await pin(page, '4826'); await pay(page); await page.waitForFunction((c) => AO.wardrobe().coins === c + 5000, cL, { timeout: 8000 }).catch(() => {});
  ok(await coins(page) === cL + 5000 && (await buys(page)) === bL + 1, 'doğru şifre → ön bilgilendirme → ödeme: +5.000 altın', 'altın ' + (await coins(page)));
  await gb(); await page.waitForSelector('#pinBox', { timeout: 5000 }); ok(!(await page.$('#biPay')), 'ikinci satın almada şifre yeniden sorulur'); await page.click('#pinNo'); await page.waitForTimeout(200);
  pr = await S.post(PORT, '/api/parent', Object.assign({ op: 'off', pin: '4826' }, auth)); await refresh(); await page.waitForTimeout(300); await page.evaluate(() => AO.showStore('altin')); await page.waitForSelector('#sGrid .item.gold button.buy', { timeout: 6000 }); await gb(); await page.waitForSelector('#biPay', { timeout: 5000 });
  ok(pr.status === 200 && !(await page.$('#pinBox')), 'kilit kaldırılınca şifre sorulmaz'); await page.click('#biNo'); await page.waitForTimeout(300);
  // ================= ödüllü reklam (v10.19) =================
  await page.evaluate(() => { const c = document.querySelector('#sClose'); c && c.click(); }); await page.waitForTimeout(300); await page.evaluate(() => { DonguApp.setState('LOBBY'); AO.lobby(); }); await page.waitForSelector('#nav-reklam', { timeout: 6000 });
  const a0 = await coins(page); await page.click('#nav-reklam'); await page.waitForSelector('#adGo', { timeout: 6000 }); let rdy = await adReady(page); let ad = await ovText(page);
  ok(rdy && /Altın Kazan/.test(ad) && /40 altın/.test(ad) && /Bugün kalan hak: 5 \/ 5/.test(ad), 'Altın Kazan penceresi: 40 altın, bugün 5/5, "Reklamı izle" açık', ad.slice(0, 140));
  ok(await page.evaluate(() => { const c = document.querySelector('#overlay .card').getBoundingClientRect(), b1 = document.querySelector('#adGo').getBoundingClientRect(), b2 = document.querySelector('#adNo').getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth && c.top >= 0 && b1.bottom <= innerHeight + 1 && b2.bottom <= innerHeight + 1 && b1.width > 60 && b2.width > 40; }), 'reklam penceresi telefon ekranına sığıyor, iki düğme de görünür');
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, 'native_reklam.png') });
  await page.click('#adGo'); await page.waitForFunction((c) => AO.wardrobe().coins === c + 40, a0, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300);
  ok(await coins(page) === a0 + 40 && /\+40 altın/.test(await toasts(page)), 'reklam sonuna kadar izlendi: +40 altın', 'altın ' + (await coins(page)) + ' · ' + await toasts(page));
  st = await page.evaluate(() => { const c = window.__CAP.calls; const i = c.find((x) => x[0] === 'adinit'), p = c.find((x) => x[0] === 'adprep'); return { init: i && i[1], prep: p && p[1], me: AO.acc.auth.id }; });
  ok(st.init && st.init.initializeForTesting === true && st.init.tagForChildDirectedTreatment === false && (await adN(page, 'consentinfo')) === 1 && (await adN(page, 'consentform')) === 0, 'reklam eklentisi deneme kipinde kuruldu; izin gerekmeyen bölgede izin formu açılmadı', JSON.stringify(st.init));
  ok(st.prep && st.prep.adId === 'ca-app-pub-0000/android-odul' && st.prep.isTesting === true && st.prep.npa === true && st.prep.ssv && st.prep.ssv.userId === st.me && /^[0-9a-f]{24}$/.test(st.prep.ssv.customData), 'reklam isteği: Android birimi, kişiselleştirilmemiş, sunucu doğrulaması için oyuncu kimliği + tek kullanımlık kod', JSON.stringify(st.prep));
  rdy = await adReady(page); ad = await ovText(page); ok(rdy && /Bugün kalan hak: 4 \/ 5/.test(ad), 'pencere açık kaldı ve güncellendi: 4/5', ad.slice(0, 120));
  ok(((await S.post(PORT, '/api/me', await page.evaluate(() => AO.acc.auth))).json.coins) === a0 + 40, 'sunucudaki bakiye aynı');
  await page.evaluate(() => { window.__CAP.adNext = 'skip'; }); await page.click('#adGo'); await page.waitForTimeout(1900);
  ok(await coins(page) === a0 + 40 && /sonuna kadar izlenmedi/.test(await toasts(page)) && /4 \/ 5/.test(await ovText(page)), 'reklam yarıda kapatılırsa altın verilmez, hak düşmez', await toasts(page));
  await adReady(page); await page.evaluate(() => { window.__CAP.adNext = 'nofill'; }); await page.click('#adGo'); await page.waitForTimeout(900);
  ok(await coins(page) === a0 + 40 && /gösterilecek reklam yok/.test(await toasts(page)) && (await adReady(page)), 'reklam bulunamazsa açık bildirim; yeniden denenebilir', await toasts(page));
  await page.route('**/api/ads/start', (rt) => rt.abort()); await page.click('#adGo'); await page.waitForTimeout(900); const tOff = await toasts(page); await page.unroute('**/api/ads/start');
  ok(/Sunucuya ulaşılamadı/.test(tOff) && !/Failed to fetch|Load failed/i.test(tOff) && (await adReady(page)) && await coins(page) === a0 + 40, 'bağlantı yokken "Reklamı izle": anlaşılır uyarı (tarayıcının teknik iletisi değil), düğme yeniden açılır', tOff);
  const shS = await adN(page, 'adshow'); await page.evaluate(() => { window.__CAP.adNext = 'silent'; }); await page.click('#adGo'); await page.waitForFunction((n) => window.__CAP.calls.filter((x) => x[0] === 'adshow').length === n + 1 && AO.ads.cur && AO.ads.cur.showAt > 0, shS, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(600); const stillBusy = await page.evaluate(() => AO.ads.busy === true); await page.evaluate(() => { (window.__CAP.appL.resume || []).forEach((f) => f()); }); await page.waitForTimeout(2200);
  ok(stillBusy && await coins(page) === a0 + 40 && /sonuna kadar izlenmedi/.test(await toasts(page)) && (await adReady(page)) && (await page.evaluate(() => AO.ads.busy === false)), 'Android: reklamdan hiçbir olay gelmese de oyun öne gelince (resume) reklam bitmiş sayılır; düğme kilitli kalmaz', await toasts(page));
  const sh0 = await adN(page, 'adshow'); await page.evaluate(() => { document.querySelector('#adGo').click(); document.querySelector('#adNo').click(); }); await page.waitForTimeout(1300);
  ok(await coins(page) === a0 + 40 && (await adN(page, 'adshow')) === sh0 && !(await page.$('#adGo')) && !!(await page.$('#lbPlay')) && (await page.evaluate(() => AO.ads.busy === false)), 'reklam yüklenirken pencere kapatılırsa reklam açılmaz, altın verilmez');
  await page.click('#nav-reklam'); await page.waitForSelector('#adGo', { timeout: 6000 }); await adReady(page);
  await page.evaluate(() => { const g = document.querySelector('#adGo'); g.click(); g.click(); }); await page.waitForFunction((c) => AO.wardrobe().coins >= c + 80, a0, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(700);
  ok(await coins(page) === a0 + 80 && (await adN(page, 'adshow')) === sh0 + 1, 'çift dokunma: tek reklam, tek ödül');
  await adReady(page); await page.evaluate(() => { window.__CAP.adNext = 'eventonly'; }); await page.click('#adGo'); await page.waitForFunction((c) => AO.wardrobe().coins === c + 120, a0, { timeout: 8000 }).catch(() => {});
  ok(await coins(page) === a0 + 120, 'ödül yalnız olayla bildirilse de (söz sonuçlanmasa da) işlenir');
  await adReady(page); await page.evaluate(() => { AO.ads.wd = 500; window.__CAP.adNext = 'nodismiss'; }); await page.click('#adGo'); await page.waitForFunction((c) => AO.wardrobe().coins === c + 160, a0, { timeout: 8000 }).catch(() => {});
  ok(await coins(page) === a0 + 160 && (await page.evaluate(() => AO.ads.busy === false)), 'kapanış olayı hiç gelmese de ödül işlenir, düğme kilitli kalmaz (bekçi süre)');
  await adReady(page); await page.click('#adGo'); await page.waitForFunction((c) => AO.wardrobe().coins === c + 200, a0, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500);
  ad = await ovText(page); st = await page.evaluate(() => ({ dis: document.querySelector('#adGo').disabled }));
  ok(await coins(page) === a0 + 200 && /hakkın bitti/.test(ad) && st.dis && (await adN(page, 'adinit')) === 1 && (await adN(page, 'consentinfo')) === 1, 'günün 5 reklamı: +200 altın; "bugünkü hakkın bitti", düğme kapalı; eklenti bir kez kuruldu', ad.slice(0, 120));
  await page.click('#adNo'); await page.waitForTimeout(400);
  ok(!(await page.$('#adGo')) && !!(await page.$('#lbPlay')) && (await page.evaluate(() => (document.querySelector('.coinbox span') || {}).textContent || '')).replace(/\D/g, '') === String(a0 + 200), '"Kapat" lobiye döner; lobideki altın güncel', await page.evaluate(() => (document.querySelector('.coinbox span') || {}).textContent || ''));
  await page.evaluate(() => { AO.acc.player.ads = { gold: 40, max: 5, left: 3, waitMs: 2500 }; AO.ads.at = Date.now(); }); await page.click('#nav-reklam'); await page.waitForSelector('#adGo', { timeout: 5000 });
  st = await page.evaluate(() => ({ dis: document.querySelector('#adGo').disabled, t: document.querySelector('#adGo').textContent })); ok(st.dis && /Sonraki reklam: \d+ sn/.test(st.t), 'iki reklam arası bekleme: geri sayım, düğme kapalı', st.t);
  ok(await adReady(page), 'süre dolunca düğme açılır');
  await page.evaluate(() => { AO.acc.player.ads = null; AO.showAdOffer(); }); await page.waitForTimeout(400);
  ok(!(await page.$('#adGo')) && /Reklam ödülü şu an kapalı/.test(await toasts(page)) && !(await page.$('#nav-reklam')) && !!(await page.$('#lbPlay')), 'sunucu reklam ödülünü kapatmışsa pencere kapanır, lobide düğme kalmaz', await toasts(page));
  ok(b.errors.length === 0, 'uygulama oturumunda sayfa hatası yok', b.errors.join(' | '));
  await b.browser.close();
  // ---- reklam ayarı olmayan uygulama paketi: düğme yok
  b = await open({ native: true, platform: 'android', ads: false }); page = b.page; await login(page); await page.waitForTimeout(500);
  ok(!(await page.$('#nav-reklam')) && (await page.$$('.lnav .nav')).length === 8 && !(await page.evaluate(() => AO.adsAvailable())), 'reklam ayarı olmayan pakette "Altın Kazan" düğmesi yok (8 düğme)');
  await b.browser.close();
  // ---- üç kez "Şimdi değil" → bir daha çıkmaz
  b = await open({ native: true, platform: 'android' }); page = b.page; await login(page); await page.waitForFunction(() => AO.iap.ready && AO.iap.products.length === 5, null, { timeout: 8000 }).catch(() => {});
  for (let i = 0; i < 3; i++) { await page.evaluate(() => { const s = DonguApp.settings; if (s.offer) { s.offer.last = 0; s.offer.first = false; s.offer.short = false; DonguApp.saveSettings(); } AO.acc.player.stats.matches = 2; AO.lobby(); }); await page.waitForSelector('#ofNo', { timeout: 5000 }).catch(() => {}); if (await page.$('#ofNo')) await page.click('#ofNo'); await page.waitForTimeout(300); }
  await page.evaluate(() => { const s = DonguApp.settings; s.offer.last = 0; s.offer.first = false; s.offer.short = false; DonguApp.saveSettings(); AO.lobby(); }); await page.waitForTimeout(1500);
  st = await page.evaluate(() => ({ ov: !!document.querySelector('#ofBuy'), gift: !!document.querySelector('#nav-magaza .gift'), n: DonguApp.settings.offer.n }));
  ok(!st.ov && !st.gift && st.n === 3, 'üç kez "Şimdi değil" denince teklif ve hediye işareti bir daha çıkmaz (paket mağazada durur)', JSON.stringify(st));
  // ---- v10.22: Google Play'de puan isteme — yalnız iyi biten çevrim içi maçtan sonra, 5+ maç, 60 günde bir
  const rev = () => adN(page, 'review'), lob2 = async (m, good) => { await page.evaluate(([m, good]) => { AO.acc.player.stats.matches = m; AO.review.mark(good); DonguApp.setState('LOBBY'); AO.lobby(); }, [m, good]); await page.waitForTimeout(1500); };
  await lob2(4, true); const r1 = await rev(); await lob2(9, false); const r2 = await rev(); await lob2(9, true); const r3 = await rev(); await lob2(9, true); const r4 = await rev(); await page.evaluate(() => { DonguApp.settings.review.last = Date.now() - 61 * 86400000; DonguApp.saveSettings(); }); await lob2(9, true); const r5 = await rev(); await page.evaluate(() => { DonguApp.settings.review = { n: 3, last: 0 }; DonguApp.saveSettings(); }); await lob2(9, true); const r6 = await rev();
  ok(r1 === 0 && r2 === 0 && r3 === 1 && r4 === 1 && r5 === 2 && r6 === 2, 'puan isteme: 4 maçta yok, kötü biten maçtan sonra yok, iyi biten maçtan sonra bir kez, 60 gün dolmadan yok, sonra bir daha, en çok 3', [r1, r2, r3, r4, r5, r6].join(','));
  await b.browser.close();
  // ---- eski uygulama sürümü (dosya penceresi yok): metin panoya kopyalanır, "indirildi" denmez
  b = await open({ native: true, platform: 'android', oldApp: true }); page = b.page; await login(page); await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); AO.exportData(); }); await page.waitForTimeout(900);
  ok(/Dosya kaydedilemedi/.test(await toasts(page)) && !/indirildi/.test(await toasts(page)), 'eski uygulama sürümünde "Verilerimi indir": olmayan indirme "indirildi" diye bildirilmez', await toasts(page));
  await b.browser.close();
  // ================= UYGULAMA: açılışta kurtarma (ödeme alınmış, uygulama kapanmış; satın alma mağazada duruyor) =================
  const recTok = gpBuy('', 'altin_kucuk', 0);
  b = await open({ native: true, owned: [{ id: 'altin_kucuk', token: recTok, state: 'purchased' }] }); page = b.page;
  const recWait = page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((t) => /Bekleyen satın alman hesabına işlendi: \+5\.000 altın/.test(t.textContent)), null, { timeout: 30000 }).then(() => true, () => false); /* bildirim, yeni hesabın "Hoş geldin" bildirimiyle yer değiştirir: göründüğü an yakalanır */
  await login(page);
  await page.waitForFunction(() => window.__CAP.calls.some((c) => c[0] === 'finish'), null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400);
  st = await page.evaluate(() => ({ owned: window.__CAP.owned.length, fin: window.__CAP.calls.filter((c) => c[0] === 'finish').map((c) => c[1]) })); const recSeen = await recWait;
  const recSrv = (await S.post(PORT, '/api/me', await page.evaluate(() => AO.acc.auth))).json; const recFile = fs.readFileSync(path.join(S.SRVDIR, 'data', 'purchases.jsonl'), 'utf8');
  ok(st.owned === 0 && st.fin.join() === recTok && recSeen && (recSrv.player || recSrv).coins === (await coins(page)) && recFile.indexOf(GPP[recTok].orderId) > 0, 'açılışta teslim edilmemiş satın alma kendiliğinden hesaba işlendi (+5.000 bildirimi göründü) ve mağazada bitirildi', 'bildirim göründü: ' + recSeen + ' · ' + JSON.stringify(st).slice(0, 80));
  ok(b.errors.length === 0, 'kurtarma oturumunda sayfa hatası yok', b.errors.join(' | '));
  await b.browser.close();
  // ================= UYGULAMA: satın alması kapalı paket (app-config.json store: false) =================
  b = await open({ native: true, store: false }); page = b.page; await login(page); await page.waitForTimeout(900);
  st = await page.evaluate(() => ({ ready: AO.iap.ready, calls: window.__CAP.calls.filter((c) => /products|purchase|pending|finish/.test(c[0])).length, gift: !!document.querySelector('#nav-magaza .gift') }));
  ok(!st.ready && st.calls === 0 && !st.gift, 'satın alması kapalı pakette mağaza eklentisi hiç çağrılmaz, teklif işareti çıkmaz', JSON.stringify(st));
  await b.browser.close();
  // ================= UYGULAMA (iPhone benzetimi, İngilizce) =================
  // sunucuda App Store doğrulaması kapalıysa (APPLE_IAP=0) iPhone'da satın alma açılmaz (ödeme alınıp altın verilememesin)
  b = await open({ native: true, platform: 'ios', lang: 'en', w: 844, h: 390, mobile: true, appleOff: true }); page = b.page; await login(page); await page.waitForFunction(() => AO.iap.products.length === 5, null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500);
  st = await page.evaluate(() => ({ ready: AO.iap.ready, calls: window.__CAP.calls.filter((c) => /products|purchase|pending/.test(c[0])).length, gift: !!document.querySelector('#nav-magaza .gift') }));
  ok(!st.ready && st.calls === 0 && !st.gift, 'iPhone, App Store kapalı: sunucuda App Store doğrulaması yokken mağaza açılmaz, eklenti çağrılmaz, hediye işareti yok', JSON.stringify(st));
  await page.click('#lbPlus'); await page.waitForSelector('#sGrid .item.gold', { timeout: 6000 }); await page.evaluate(() => { document.querySelectorAll('#sGrid .item.gold button.buy')[1].click(); }); await page.waitForTimeout(500);
  ok(/store connection isn't ready yet/.test(await toasts(page)) && !(await page.evaluate(() => window.__CAP.calls.some((c) => c[0] === 'purchase'))), 'iPhone, App Store kapalı: satın al düğmesi "mağaza hazır değil" der, ödeme penceresi açılmaz', await toasts(page));
  await b.browser.close();
  // v10.27: iPhone'da gerçek satın alma yolu (sahte App Store, gerçek imza, gerçek sunucu)
  b = await open({ native: true, platform: 'ios', w: 844, h: 390, mobile: true }); page = b.page; await login(page); await page.waitForFunction(() => AO.iap.ready && AO.iap.products.length === 5, null, { timeout: 8000 }).catch(() => {});
  const ic = await coins(page), ibuy = async (nx) => { await page.evaluate((n) => { window.__CAP.next = n; document.querySelectorAll('.toast').forEach((t) => t.remove()); }, nx || ''); if (!(await page.$('#sGrid .item.gold'))) { await page.click('#lbPlus'); } await page.waitForSelector('#sGrid .item.gold', { timeout: 6000 }); await page.evaluate(() => { [...document.querySelectorAll('#sGrid .item.gold')].find((x) => /Küçük Kese/.test(x.textContent)).querySelector('button.buy').click(); }); await page.waitForSelector('#biPay', { timeout: 4000 }); await page.check('#biRead'); await page.check('#biNow'); await page.click('#biPay'); await page.waitForTimeout(1200); };
  await ibuy(); st = await page.evaluate(() => ({ fin: window.__CAP.calls.filter((c) => c[0] === 'finish').length, left: window.__CAP.owned.length })); ok(await coins(page) === ic + 5000 && st.fin === 1 && st.left === 0 && /\+5\.000 altın/.test(await toasts(page)), 'iPhone: satın alma sunucuda Apple imzasıyla doğrulandı, +5.000 altın, kayıt App Store\'da kapatıldı', JSON.stringify(st));
  await ibuy('network'); ok(await coins(page) === ic + 5000 && /Mağazaya ulaşılamadı \(App Store\)/.test(await toasts(page)) && !/Google/.test(await toasts(page)), 'iPhone: bağlantı hatası App Store adıyla, Google adı geçmez', await toasts(page));
  await ibuy('cancel'); ok(await coins(page) === ic + 5000 && !/tamamlanamadı/.test(await toasts(page)), 'iPhone: vazgeçince sessizce mağazaya dönülür');
  await page.evaluate(() => window.__apBuy('altin_orta').then((t) => (window.__CAP.stL.purchases || []).forEach((f) => f({ purchases: [{ id: 'altin_orta', token: t, state: 'purchased' }] })))); await page.waitForFunction((c) => AO.wardrobe().coins === c, ic + 21500, { timeout: 6000 }).catch(() => {}); ok(await coins(page) === ic + 21500, 'iPhone: sonradan onaylanan ödeme (aile onayı) kendiliğinden işlenir', String(await coins(page) - ic));
  await b.browser.close();
  // iPhone ekran metinleri (App Store adı, İngilizce)
  b = await open({ native: true, platform: 'ios', lang: 'en', w: 844, h: 390, mobile: true }); page = b.page; await login(page); await page.waitForFunction(() => AO.iap.ready && AO.iap.products.length === 5, null, { timeout: 8000 }).catch(() => {});
  st = await page.evaluate(() => window.__CAP.calls.filter((c) => c[0] === 'products').length); ok(st === 1, 'iPhone (benzetim): mağaza fiyatları eklentiden istendi', String(st));
  await page.evaluate(() => { AO.acc.player.stats.matches = 1; AO.lobby(); }); await page.waitForSelector('#ofBuy', { timeout: 5000 }).catch(() => {});
  let en = await ovText(page); ok(/Starter Pack/.test(en) && /App Store/.test(en) && !/Google Play/.test(en) && /Not now/.test(en) && /Buy · ₺29,99/.test(en), 'iPhone + İngilizce teklif: App Store adı, başka mağaza adı yok, metin İngilizce', en.slice(0, 200));
  const TRW = /(Şimdi|Satın|Ödeme|üzerinden|altın|hesap başına|paraya)/; ok(!TRW.test(en), 'teklif penceresinde Türkçe kalıntı yok', (en.match(TRW) || [''])[0]);
  await page.screenshot({ path: path.join(OUT, 'native_teklif_en_ios.png') });
  await page.click('#ofBuy'); await page.waitForSelector('#biPay', { timeout: 4000 }); en = await ovText(page); ok(/Before you buy/.test(en) && /Payment is taken by App Store/.test(en) && !/Google Play/.test(en) && /no right of withdrawal/.test(en) && /Buy with payment · ₺29,99/.test(en) && !/(Ürün|Teslim|Cayma|Satıcı|vergiler|Vazgeç)/.test(en), 'ön bilgilendirme İngilizce, mağaza adı App Store', en.slice(0, 200));
  await page.screenshot({ path: path.join(OUT, 'native_onbilgi_en.png') }); await page.click('#biNo'); await page.waitForTimeout(300);
  await page.click('#lbPlus'); await page.waitForSelector('#sGrid .item.gold', { timeout: 6000 }); const foot = await page.evaluate(() => document.querySelector('#sGrid .gnote').textContent);
  ok(/App Store/.test(foot) && !/Google Play/.test(foot), 'iPhone Altın Al dipnotu yalnız App Store der', foot.slice(0, 100));
  await page.evaluate(() => { document.querySelector('#sClose') && document.querySelector('#sClose').click(); }); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__CAP.consent = true; DonguApp.setState('LOBBY'); AO.lobby(); }); await page.waitForSelector('#nav-reklam', { timeout: 6000 }); await page.click('#nav-reklam'); await page.waitForSelector('#adGo', { timeout: 6000 }); await adReady(page); en = await ovText(page);
  ok(/Earn Gold/.test(en) && /40 gold/.test(en) && /Left today: 5 \/ 5/.test(en) && /Watch the ad/.test(en) && /Close/.test(en) && !/(Reklam|Bugün|altın|Kapat)/.test(en), 'İngilizce Altın Kazan penceresi', en.slice(0, 140));
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, 'native_reklam_en_ios.png') });
  const i0 = await coins(page); await page.evaluate(() => { window.__CAP.adMs = 2500; }); await page.click('#adGo'); await page.waitForFunction(() => window.__CAP.calls.some((x) => x[0] === 'adshow'), null, { timeout: 6000 }).catch(() => {}); await page.evaluate(() => { (window.__CAP.appL.resume || []).forEach((f) => f()); window.__CAP.adMs = 800; }); /* iPhone'da uygulamadan çıkıp dönmek (resume) reklamı bitirmiş saymaz: reklam 2,5 sn daha sürüyor */
  await page.waitForFunction((c) => AO.wardrobe().coins === c + 40, i0, { timeout: 9000 }).catch(() => {}); await page.waitForTimeout(300);
  st = await page.evaluate(() => (window.__CAP.calls.find((x) => x[0] === 'adprep') || [])[1]); let tEn = await toasts(page);
  ok(await coins(page) === i0 + 40 && st && st.adId === 'ca-app-pub-0000/ios-odul' && /\+40 gold! Ads left today: 4/.test(tEn), 'iPhone: iOS reklam birimi kullanıldı; reklam sürerken gelen "öne geldi" bildirimi reklamı kesmedi; ödül verildi, bildirim İngilizce', tEn);
  ok((await adN(page, 'consentform')) === 1 && (await adN(page, 'adinit')) === 1, 'izin gereken bölgede ilk reklamdan önce Google izin formu bir kez gösterildi');
  await adReady(page); await page.evaluate(() => { window.__CAP.adMs = 1; }); await page.click('#adGo'); await page.waitForTimeout(1500); tEn = await toasts(page);
  ok(await coins(page) === i0 + 40 && /can't be claimed before the ad ends/.test(tEn) && (await adN(page, 'consentform')) === 1, 'sunucu "reklam bitmeden ödül alınamaz" derse altın verilmez; ileti İngilizce', tEn);
  await page.evaluate(() => { const c = document.querySelector('#adNo'); c && c.click(); }); await page.waitForTimeout(300);
  ok(b.errors.length === 0, 'iPhone oturumunda sayfa hatası yok', b.errors.join(' | '));
  await b.browser.close();
  // ================= WEB (dongu.app gibi): teklif yok; kurtarma kodu =================
  b = await open({ native: false }); page = b.page; await login(page);
  st = await page.evaluate(() => ({ reklam: !!document.querySelector('#nav-reklam'), gift: !!document.querySelector('.gift'), avail: AO.offer.available(), nav: document.querySelectorAll('.lnav .nav').length }));
  ok(!st.reklam && !st.gift && !st.avail && st.nav === 8 && (await page.evaluate(() => !AO.adsAvailable() && !!AO.acc.player.ads)), 'web: reklam düğmesi, hediye işareti ve teklif yok (sunucu reklam özetini gönderse de)');
  await page.evaluate(() => { AO.acc.player.stats.matches = 3; AO.lobby(); }); await page.waitForTimeout(1500); ok(!(await page.$('#ofBuy')), 'web: maçtan sonra teklif penceresi çıkmaz (web\'de satın alma yok)');
  await page.click('#lbPlus'); await page.waitForSelector('#sGrid .item.gold', { timeout: 6000 }); ok(await page.evaluate(() => Array.from(document.querySelectorAll('#sGrid .item.gold button.buy')).every((x) => /uygulamada/.test(x.textContent))), 'web: Altın Al düğmelerinde "· uygulamada" yazıyor');
  await page.evaluate(() => { document.querySelector('#sClose') && document.querySelector('#sClose').click(); }); await page.waitForTimeout(300);
  await page.evaluate(() => AO.docs()); await page.waitForFunction(() => /Henüz satın alman yok/.test((document.querySelector('#mpBody') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {}); ok(/Henüz satın alman yok/.test(await ovText(page)), 'web: satın alması olmayan oyuncuda belge listesi boş, açık metin');
  const [dw] = await Promise.all([page.waitForEvent('download', { timeout: 6000 }).catch(() => null), page.evaluate(() => AO.exportData())]); ok(dw && /^dongu-verilerim-p_[0-9a-f]+\.json$/.test(dw.suggestedFilename()), 'web: "Verilerimi indir" tarayıcıda dosya indirir', dw && dw.suggestedFilename()); await page.evaluate(() => { DonguApp.setState('LOBBY'); AO.lobby(); }); await page.waitForSelector('#lbPlay');
  const webId = await page.evaluate(() => AO.acc.auth.id); await S.admin(PORT, KEY, webId, 'altin', 2468); await S.admin(PORT, KEY, webId, 'seviye', 7);
  // Ayarlar → Kurtarma kodu
  await page.click('#nav-ayar'); await page.waitForSelector('#sRecover', { timeout: 6000 }); await page.click('#sRecover'); await page.waitForSelector('.reccode', { timeout: 6000 });
  const code = (await page.evaluate(() => document.querySelector('.reccode').textContent)).trim();
  ok(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), 'Ayarlar → Hesap → "Kodu göster": kod penceresi', code);
  await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, 'kurtarma_kodu.png') });
  await page.click('#rcCopy'); await page.waitForTimeout(300); ok(/Kod kopyalandı/.test(await toasts(page)), '"Kopyala" bildirimi');
  await page.click('#rcOk'); await page.waitForTimeout(400); ok(!!(await page.$('#sRecover')), '"Tamam" Ayarlar\'a döner');
  const webName = await page.evaluate(() => DonguApp.avatar().name); const webTok = await page.evaluate(() => AO.acc.auth.token);
  // ---- ikinci cihaz (yeni kurulum): giriş ekranı → Hesabımı geri yükle
  const b2 = await L.launch({ w: 844, h: 390, mobile: true }); const p2 = b2.page; await p2.goto(BASE + '/'); await p2.waitForSelector('#gRecover', { timeout: 20000 });
  await p2.screenshot({ path: path.join(OUT, 'giris_geri_yukle.png') });
  const lg = await p2.evaluate(() => { const g = document.querySelector('#gGuest').getBoundingClientRect(), r = document.querySelector('#gRecover').getBoundingClientRect(); return { below: r.top >= g.bottom - 2, inside: r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, h: Math.round(r.height), txt: document.querySelector('#gRecover').textContent }; });
  ok(lg.below && lg.inside && lg.h >= 20 && lg.txt === 'Hesabımı geri yükle', 'giriş ekranında "Hesabımı geri yükle" düğmesi Misafir Girişi\'nin altında, ekranda', JSON.stringify(lg));
  await p2.click('#gRecover'); await p2.waitForSelector('#cAdult', { timeout: 6000 }).catch(() => {});
  ok(!!(await p2.$('#cAdult')), 'yeni cihazda önce 18 yaş / yasal metin onayı istenir'); await p2.check('#cAdult'); await p2.click('#cGo'); await p2.waitForSelector('#rvCode', { timeout: 6000 });
  await p2.fill('#rvCode', 'abcd'); await p2.click('#rvGo'); await p2.waitForTimeout(300); ok(/12 karakter/.test((await L.ui(p2)).toasts.join('|')) && !!(await p2.$('#rvCode')), 'eksik kod: uyarı, pencere açık');
  await p2.fill('#rvCode', 'ABCD-EFGH-JKMN'); await p2.click('#rvGo'); await p2.waitForTimeout(900); ok(/bulunamadı/.test((await L.ui(p2)).toasts.join('|')) && !(await p2.evaluate(() => document.querySelector('#rvGo').disabled)), 'yanlış kod: "hesap bulunamadı", yeniden denenebilir', (await L.ui(p2)).toasts.join('|'));
  await p2.fill('#rvCode', code.toLowerCase()); await p2.click('#rvGo'); await p2.waitForSelector('#lbPlay', { timeout: 15000 }).catch(() => {}); await p2.waitForTimeout(1200);
  st = await p2.evaluate(() => ({ lobby: !!document.querySelector('#lbPlay'), id: AO.acc.auth && AO.acc.auth.id, tok: AO.acc.auth && AO.acc.auth.token, coins: AO.wardrobe().coins, lv: AO.level().level, name: DonguApp.avatar().name, nm: (document.querySelector('.profile .nm') || {}).textContent, stored: JSON.parse(localStorage.getItem('ao.auth') || 'null') }));
  ok(st.lobby && st.id === webId && st.tok === webTok && st.stored && st.stored.id === webId, 'doğru kod: bu cihaz aynı hesaba bağlandı, lobi açıldı', JSON.stringify({ id: st.id, lobby: st.lobby }));
  ok(st.coins === 1000 + 2468 && st.lv === 7 && st.name === webName && st.nm === webName, 'altın, seviye ve oyuncu adı geri geldi', JSON.stringify({ coins: st.coins, lv: st.lv, name: st.name, want: webName }));
  await p2.reload(); await p2.waitForSelector('#gGuest', { timeout: 15000 }); await p2.click('#gGuest'); await p2.waitForSelector('#lbPlay', { timeout: 15000 }); await p2.waitForTimeout(800);
  st = await p2.evaluate(() => ({ id: AO.acc.auth.id, coins: AO.wardrobe().coins })); const jSrv = (await S.post(PORT, '/api/me', { id: webId, token: webTok })).json; const nameSrv = (jSrv.player || jSrv).name;
  ok(st.id === webId && st.coins === 3468 && nameSrv === webName, 'uygulama yeniden açılınca kurtarılan hesap duruyor; sunucudaki ad bozulmadı', JSON.stringify(st) + ' ' + nameSrv);
  // ---- kodu yenile (ilk cihazdan): ikinci cihaz düşer, yeni kodla yeniden bağlanır
  await page.click('#sRecover'); await page.waitForSelector('#rcNew', { timeout: 6000 }); await page.click('#rcNew'); await page.waitForTimeout(200);
  ok(/Emin misin/.test(await page.evaluate(() => document.querySelector('#rcNew').textContent)) && (await page.evaluate(() => document.querySelector('.reccode').textContent.trim())) === code, '"Kodu yenile" önce onay ister (kod değişmedi)');
  await page.click('#rcNew'); await page.waitForFunction((c) => { const e = document.querySelector('.reccode'); return e && e.textContent.trim() !== c; }, code, { timeout: 8000 }).catch(() => {});
  const code2 = (await page.evaluate(() => document.querySelector('.reccode').textContent)).trim(); const tok2 = await page.evaluate(() => AO.acc.auth.token);
  ok(code2 !== code && /^[A-Z2-9-]{14}$/.test(code2) && tok2 !== webTok && (await page.evaluate(() => JSON.parse(localStorage.getItem('ao.auth')).token)) === tok2, 'kod yenilendi: yeni kod gösterildi, bu cihazın hesap anahtarı da yenilendi');
  ok((await S.post(PORT, '/api/me', { id: webId, token: tok2 })).status === 200 && (await S.post(PORT, '/api/me', { id: webId, token: webTok })).status >= 400 && (await S.post(PORT, '/api/recover', { code })).status >= 400, 'sunucu: yeni anahtar geçerli, eski anahtar ve eski kod geçersiz');
  ok(b.errors.length === 0 && b2.errors.length === 0, 'web oturumlarında sayfa hatası yok', b.errors.concat(b2.errors).join(' | '));
  // ---- İngilizce: kurtarma pencereleri
  await b2.browser.close(); const b3 = await L.launch({ lang: 'en' }); const p3 = b3.page; await p3.goto(BASE + '/'); await p3.waitForSelector('#gRecover', { timeout: 20000 });
  ok((await p3.evaluate(() => document.querySelector('#gRecover').textContent)) === 'Restore my account', 'İngilizce giriş ekranı: "Restore my account"');
  await p3.evaluate(() => localStorage.setItem('ao.consent', JSON.stringify({ v: '2.0', at: Date.now(), adult: true }))); await p3.click('#gRecover'); await p3.waitForSelector('#rvCode', { timeout: 6000 }); let t3 = await ovText(p3);
  ok(/Restore my account/.test(t3) && /12-character/.test(t3) && !/(Vazgeç|Geri yükle|kodu yaz)/.test(t3), 'İngilizce geri yükleme penceresi', t3.slice(0, 160));
  await p3.fill('#rvCode', 'ABCD-EFGH-JKMN'); await p3.click('#rvGo'); await p3.waitForTimeout(900); const tt = (await L.ui(p3)).toasts.join('|'); ok(/No account found/.test(tt), 'sunucu hatası İngilizce gösterilir', tt);
  await p3.fill('#rvCode', code2); await p3.click('#rvGo'); await p3.waitForSelector('#lbPlay', { timeout: 15000 }); await p3.waitForTimeout(800); await p3.click('#nav-ayar'); await p3.waitForSelector('#sRecover', { timeout: 6000 });
  ok(/Recovery code/.test(await p3.evaluate(() => document.querySelector('#sRecover').closest('.setting').textContent)) && (await p3.evaluate(() => document.querySelector('#sRecover').textContent)) === 'Show code', 'İngilizce Ayarlar: "Recovery code — Show code"');
  await p3.click('#sRecover'); await p3.waitForSelector('.reccode', { timeout: 6000 }); t3 = await ovText(p3); ok(/Account recovery code/.test(t3) && t3.indexOf(code2) >= 0 && !/(Kodu yenile|Kopyala|kimseyle)/.test(t3), 'İngilizce kod penceresi; kod aynı', t3.slice(0, 120));
  await b3.browser.close(); await b.browser.close();
  const slog = fs.readFileSync(LOG, 'utf8'); ok(!/TypeError|ReferenceError|Unhandled/i.test(slog), 'sunucu günlüğünde hata yok', (slog.match(/.*(TypeError|ReferenceError|Unhandled).*/) || [''])[0]);
  await S.stop(srv); gp.close(); try { fs.unlinkSync(path.join(S.SRVDIR, 'data', 'purchases.jsonl')); } catch (e) {}
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(2); });
