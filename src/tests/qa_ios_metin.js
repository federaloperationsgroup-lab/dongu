// v10.28: iPhone / iPad uygulamasında ekran ekran metin taraması (TR + EN). App Store 2.1: bitmemiş özellik ("Yakında", "Coming soon") görünmez;
// 2.3.10: öteki mağaza / sistem adı (Google, Android) geçmez; tarayıcı önerisi ("Ana ekrana ekle", Safari) ve kapalı özelliklerin adı (kıraathane, reklam) çıkmaz. PORT 8771.
const S = require('./qa_srv.js'); const L = require('./qa_lib.js'); const fs = require('fs'); const OUT = L.ROOT + '/tests/out'; fs.mkdirSync(OUT, { recursive: true });
const PORT = 8771, KEY = 'test-anahtar-71', LOG = '/tmp/qa_ios_metin.srv.log', BASE = 'http://127.0.0.1:' + PORT;
const ENV = { ADMIN_KEY: KEY, QUICK_WAIT: '1500', PREP_MS: '1500', PREP_FIRST_MS: '1500', BOT_DELAY: '120', NEXT_DELAY: '1500', APPLE_ROOT_FP: 'AA:BB', IAP_SANDBOX_OK: '1' };
const PRICES = { baslangic: '₺29,99', altin_kucuk: '₺49,99', altin_orta: '₺129,99', altin_buyuk: '₺299,99', altin_dev: '₺649,99' };
function cap(cfg) { // paketteki gibi: reklam ayarı yok, App Store eklentisi var
  window.DONGU_CONFIG = { server: cfg.base }; const s = {}; window.__capCalls = [];
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { StatusBar: { hide: () => Promise.resolve() }, App: { addListener: () => ({ remove: () => {} }), minimizeApp: () => {} },
    DonguStore: { getProducts: (o) => Promise.resolve({ products: (o.ids || []).filter((i) => cfg.prices[i]).map((i) => ({ id: i, price: cfg.prices[i], micros: Math.round(parseFloat(cfg.prices[i].replace(/[^0-9,]/g, '').replace(',', '.')) * 1e6), currency: 'TRY', title: i })) }), pending: () => Promise.resolve({ purchases: [] }), finish: () => Promise.resolve({}), purchase: () => Promise.reject({ code: 'cancelled', message: 'iptal' }), review: () => Promise.resolve({}), saveText: () => Promise.resolve({}), addListener: () => ({ remove: () => {} }) } } };
}
const YASAK = [ // [ad, desen, izinli bağlam]
  ['bitmemiş özellik', /yakında|coming soon|opens soon|\bsoon\b/i, /as soon as|en yakında/i],
  ['kıraathane', /k[ıi]raathane|coffeehouse/i, /village coffeehouse/i],
  ['öteki mağaza / sistem', /google|android|play store|huawei|windows/i, null],
  ['tarayıcı', /tarayıcı|browser|safari|chrome|ana ekran(a|ına) ekle|home screen|tam ekran|full ?screen/i, null],
  ['reklam', /reklam/i, null, /\bads?\b|advert/i], // 4. alan: İngilizcede ayrıca aranan desen (Türkçede "ad" = isim)
  ['deneme / beta', /\bbeta\b|\bdemo\b|lorem|\btest\b|\bTODO\b/i, null]
];
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 700) : '')); };
  const srv = S.start(PORT, ENV, LOG); await S.up(PORT, LOG, true);
  const B = await S.guest(PORT, 'Berk');
  process.env.QA_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  for (const lang of ['tr', 'en']) {
    const b = await L.launch({ w: 874, h: 402, mobile: true, lang }), p = b.page; await b.ctx.addInitScript(cap, { base: BASE, prices: PRICES });
    await b.ctx.addInitScript(() => { window.__T = []; document.addEventListener('DOMContentLoaded', () => new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => { if (n.classList && n.classList.contains('toast')) window.__T.push(n.textContent); }))).observe(document.documentElement, { childList: true, subtree: true })); });
    const bulgu = {}, gezilen = []; let harf = 0;
    const bak = async (ad) => { gezilen.push(ad); const t = await p.evaluate(() => { // yalnız görünen metin + ekran okuyucunun okuduğu nitelikler
        const o = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const e = n.parentElement; if (!e || /^(SCRIPT|STYLE|TEMPLATE)$/.test(e.tagName) || !n.nodeValue.trim()) continue; const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || !e.getClientRects().length) continue; o.push(n.nodeValue.trim()); }
        document.querySelectorAll('[title],[placeholder],[aria-label],img[alt]').forEach((e) => { if (e.getClientRects().length) ['title', 'placeholder', 'aria-label', 'alt'].forEach((a) => { const v = e.getAttribute(a); if (v) o.push(v); }); }); return o.concat(window.__T || []); });
      harf += t.join('').length; for (const [k, d, izin, en] of YASAK) for (const x of t) { const y = izin ? x.replace(new RegExp(izin.source, 'gi'), '') : x, m = y.match(d) || (lang === 'en' && en ? y.match(en) : null); if (m) (bulgu[k] = bulgu[k] || {})[y.slice(Math.max(0, m.index - 50), m.index + 60)] = ad; } };
    await p.goto(BASE + '/'); await p.waitForSelector('#gGuest', { timeout: 15000 }); await p.waitForTimeout(600); await bak('giriş');
    ok(await p.evaluate(() => DonguApp.NATIVE && document.documentElement.classList.contains('native')), lang + ': iPhone uygulama kipi');
    await p.click('#gGuest'); await p.waitForSelector('#cAdult'); await bak('onay'); await p.click('#cAdult'); await p.click('#cGo'); await p.waitForSelector('#wPlay', { timeout: 15000 }); await bak('karşılama'); await p.click('#wPlay'); await p.waitForSelector('#lbPlay', { timeout: 15000 }); await p.waitForTimeout(1500); await bak('lobi');
    const me = await p.evaluate(() => AO.acc.auth); await S.post(PORT, '/api/social/request', { id: B.id, token: B.token, target: me.id }); await p.waitForTimeout(400);
    await S.admin(PORT, KEY, me.id, 'seviye', 12); await S.admin(PORT, KEY, me.id, 'altin', 3000);
    await p.waitForFunction(() => AO.iap.ready, null, { timeout: 8000 }).catch(() => {}); ok(await p.evaluate(() => AO.iap.ready), lang + ': mağaza hazır (App Store)');
    await p.evaluate(() => { AO.accBoot && 0; const r = document.querySelector('.rcard.locked'); r && r.click(); }); await p.waitForTimeout(500); await bak('kilitli mekân'); await p.evaluate(() => DonguApp.overlay(null));
    for (const [id, ad] of [['arkadas', 'arkadaşlar'], ['lider', 'liderlik'], ['bonus', 'görevler'], ['magaza', 'mağaza'], ['ogren', 'nasıl oynanır'], ['bilgi', 'kurallar'], ['ayar', 'ayarlar']]) { await p.evaluate((i) => { AO.lobby(); document.getElementById('nav-' + i).click(); }, id); await p.waitForTimeout(900); await bak(ad);
      if (id === 'lider') { await p.evaluate(() => document.querySelector('#lgRules') && document.querySelector('#lgRules').click()); await p.waitForTimeout(150); await bak('lig kuralları'); }
      if (id === 'arkadas') for (const tab of await p.evaluate(() => [...document.querySelectorAll('[data-tab]')].map((x) => x.dataset.tab))) { await p.evaluate((t) => document.querySelector('[data-tab="' + t + '"]').click(), tab); await p.waitForTimeout(350); await bak('arkadaşlar/' + tab); }
      if (id === 'magaza') { const n = await p.evaluate(() => document.querySelectorAll('#sTabs button').length); for (let i = 0; i < n; i++) { await p.evaluate((k) => { const x = document.querySelectorAll('#sTabs button')[k]; x && x.click(); }, i); await p.waitForTimeout(260); await bak('mağaza/' + i); const d = await p.evaluate(() => { const x = [...document.querySelectorAll('#sGrid .item button.soft')][0]; if (x) x.click(); return !!x; }); if (d) { await p.waitForTimeout(200); await bak('mağaza/' + i + '/dene'); } } gezilen.push('mağaza sekmesi: ' + n); } }
    for (const tab of ['how', 'tasks', 'rules', 'settings']) { await p.evaluate((t) => AO.help(t), tab); await p.waitForTimeout(200); await bak('yardım/' + tab); }
    await p.evaluate(() => { DonguApp.overlay(null); AO.showStore('altin'); }); await p.waitForTimeout(500); await bak('altın satın al'); await p.evaluate(() => { const x = document.querySelector('#sGrid .item.gold button.buy'); x && x.click(); }); await p.waitForTimeout(600); const on = await p.evaluate(() => !!document.querySelector('#biPay')); await bak('satın almadan önce'); ok(on, lang + ': "satın almadan önce" penceresi açıldı');
    await p.evaluate(() => { DonguApp.overlay(null); AO.offer.show('first'); }); await p.waitForTimeout(250); await bak('başlangıç paketi teklifi');
    await p.evaluate(() => { DonguApp.overlay(null); AO.docs(); }); await p.waitForTimeout(500); await bak('satın alma belgelerim');
    for (const [btn, ad] of [['sRecover', 'kurtarma kodu'], ['sDelete', 'hesap silme'], ['sParent', 'ebeveyn kilidi'], ['sDocs', 'belgeler']]) { await p.evaluate((i) => { DonguApp.overlay(null); AO.help('settings'); const x = document.getElementById(i); x && x.click(); }, btn); await p.waitForTimeout(600); await bak(ad); }
    await p.evaluate(() => { DonguApp.overlay(null); AO.showCreator(); }); await p.waitForTimeout(900); const tb = await p.evaluate(() => document.querySelectorAll('.creator [data-tab], .ctabs button, [data-ct]').length); await bak('karakterim'); for (let i = 0; i < tb; i++) { await p.evaluate((k) => { const x = document.querySelectorAll('.creator [data-tab], .ctabs button, [data-ct]')[k]; x && x.click(); }, i); await p.waitForTimeout(160); await bak('karakterim/' + i); }
    await p.evaluate(() => { DonguApp.overlay(null); AO.lobby(); AO.profile(0); }); await p.waitForTimeout(500); await bak('profil');
    await p.evaluate(() => { DonguApp.overlay(null); AO.lobby(); AO.tables(AO.rooms[0]); }); await p.waitForTimeout(500); await bak('masalar'); const ms = await p.evaluate(() => [...document.querySelectorAll('#tbStakes button b')].map((x) => x.textContent)); ok(ms.length === 6 && !ms.some((x) => /Usta|Efsane|Master|Legend/.test(x)), lang + ': masa seçenekleri yalnız açık olanlar', ms.join(', '));
    await p.click('#tbFriends'); await p.waitForSelector('#nCreate', { timeout: 6000 }); await bak('arkadaşlarla oda'); await p.click('#nCreate'); await p.waitForTimeout(1500); await bak('oda bekleme'); await p.evaluate(() => { DonguApp.overlay(null); AO.lobby(); }); await p.waitForTimeout(500); await bak('lobi/oda sonrası');
    await p.evaluate(() => { const y = [...document.querySelectorAll('#overlay button')].find((x) => /Çık|Leave|Evet|Yes/.test(x.textContent)); y && y.click(); }); await p.waitForTimeout(400);
    await p.evaluate(() => { DonguApp.overlay(null); AO.lobby(); AO.hub(); }); await p.waitForTimeout(400); await bak('eğitim listesi');
    await p.evaluate(() => { DonguApp.overlay(null); AO.lobby(); AO.tables(AO.rooms[0]); }); await p.waitForTimeout(400); await p.evaluate(() => document.querySelector('#tbBot').click()); await p.waitForSelector('#btnStart', { timeout: 15000 }); await bak('bot masası/görev'); await p.evaluate(() => document.querySelector('#btnStart').click()); await p.waitForTimeout(900); await p.evaluate(() => { try { AO.openSkinMenu(); } catch (e) {} }); await p.waitForTimeout(400); await bak('masa/skinler'); await p.waitForTimeout(2500); await bak('masa');
    await p.evaluate(() => { DonguApp.overlay(null); AO.lobby(); }); await p.waitForTimeout(300); await bak('masadan çıkış');
    const say = Object.keys(bulgu).map((k) => k + ' → ' + Object.entries(bulgu[k]).map(([t, y]) => '[' + y + '] …' + t + '…').join(' ¦ '));
    ok(gezilen.length > 60 && harf > 20000, lang + ': ' + gezilen.length + ' ekran okundu', harf + ' harf · ' + gezilen.join(', ')); for (const [k] of YASAK) ok(!bulgu[k], lang + ': hiçbir ekranda "' + k + '" sözü yok', bulgu[k] ? say.find((x) => x.startsWith(k)) : ''); ok(b.errors.length === 0, lang + ': sayfa hatası yok', b.errors.join(' | ')); await b.browser.close();
  }
  delete process.env.QA_UA; await S.stop(srv); console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
