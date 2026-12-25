// Rastgele gezinti (v10.28, 25 Aralık 2026): uygulama benzetiminde (iPhone / Android / iPad, Türkçe / İngilizce) ekranda gerçekten dokunulabilen düğmelere rastgele basılır.
// Yazılmış yolları sınayan testler, sırası öngörülmemiş hataları kaçırıyordu (bot maçından çıkınca lobinin "maçta" sanılması böyle kaçtı). Her adımdan sonra:
//  · sayfa hatası yok · lobi görünürken bellekte maç yok · ekranda "undefined / NaN / [object" yok · dokunulacak bir şey her zaman var · pencerenin düğmeleri ekranın içinde ya da kaydırılarak ulaşılır
// SURE=saniye (oturum başına, varsayılan 75) · TOHUM=sayı (aynı gezintiyi yineler) · PORT 8793
const S = require('./qa_srv.js'), L = require('./qa_lib.js'), fs = require('fs'), path = require('path');
const PORT = parseInt(process.env.PORT0) || 8793, BASE = 'http://127.0.0.1:' + PORT, LOG = '/tmp/qa_rastgele.' + PORT + '.srv.log', SURE = (parseInt(process.env.SURE) || 75) * 1000, TOHUM = parseInt(process.env.TOHUM) || 20261225;
const src = fs.readFileSync(path.join(__dirname, 'qa_native.js'), 'utf8'), capInit = eval('(' + src.slice(src.indexOf('function capInit'), src.indexOf('\n(async () => {')) + ')'); // aynı sahte uygulama ortamı
const PRICES = { baslangic: '₺29,99', altin_kucuk: '₺49,99', altin_orta: '₺129,99', altin_buyuk: '₺299,99', altin_dev: '₺649,99' };
const rng = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 600) : '')); };
  const srv = S.start(PORT, {}, LOG); await S.up(PORT, LOG, true);
  const OT = [{ ad: 'iPhone, Türkçe', platform: 'ios', lang: 'tr', w: 874, h: 402 }, { ad: 'küçük iPhone, İngilizce', platform: 'ios', lang: 'en', w: 667, h: 375 }, { ad: 'iPad, İngilizce', platform: 'ios', lang: 'en', w: 1180, h: 820 }, { ad: 'Android, Türkçe', platform: 'android', lang: 'tr', w: 800, h: 360 }];
  for (let o = 0; o < OT.length; o++) {
    const O = OT[o], R = rng(TOHUM + o * 977), iz = []; const b = await L.launch({ w: O.w, h: O.h, mobile: true, lang: O.lang }); const page = b.page;
    await b.ctx.addInitScript((s) => { try { if (!localStorage.getItem('ao.settings')) localStorage.setItem('ao.settings', JSON.stringify(s)); } catch (e) {} }, { sound: false, speed: 'fast' });
    await b.ctx.addInitScript(capInit, { config: { server: BASE }, prices: PRICES, platform: O.platform }); await b.page.goto(BASE + '/');
    const t0 = Date.now(), sorun = {}, ekran = {}; let adim = 0, bos = 0; const yaz = (k, v) => { if (!sorun[k]) sorun[k] = v + ' · iz: ' + iz.slice(-7).join(' > '); };
    while (Date.now() - t0 < SURE) {
      let d; try { d = await page.evaluate((r) => {
        const vis = (e) => { const q = e.getBoundingClientRect(); if (q.width < 6 || q.height < 6) return null; const x = Math.min(innerWidth - 2, Math.max(1, q.left + q.width / 2)), y = Math.min(innerHeight - 2, Math.max(1, q.top + q.height / 2)); if (q.right < 2 || q.bottom < 2 || q.left > innerWidth - 2 || q.top > innerHeight - 2) return null; const t = document.elementFromPoint(x, y); return t && (e === t || e.contains(t)) ? { x, y } : null; };
        const ad = (e) => (e.id ? '#' + e.id : (e.className && String(e.className).split(' ')[0] || e.tagName)) + ':' + (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 18);
        const hep = Array.from(document.querySelectorAll('button, [role=button], input[type=checkbox], #deck, #rack .t, .rcard, .tcard, [data-nav], .seat, #meAv')).filter((e) => !e.disabled && !/^(delYes)$/.test(e.id) && !e.closest('a[target=_blank]'));
        const say = hep.map((e) => ({ e, p: vis(e) })).filter((z) => z.p), kart = document.querySelector('#overlay .card'), G = AO.state(), lobi = !!document.querySelector('#lbPlay'), yz = document.body.innerText;
        const kot = /\bundefined\b|\bNaN\b|\[object |TypeError|Cannot read|is not a function/.exec(yz); let disari = '';
        if (kart) { const kr = kart.getBoundingClientRect(); Array.from(kart.querySelectorAll('.row button')).forEach((x) => { const q = x.getBoundingClientRect(); if (q.width > 4 && (q.right > innerWidth + 3 || q.left < -3 || q.bottom > innerHeight + 3 || q.top < -3)) { let k = x.parentElement, kay = false; while (k && k !== document.body) { const cs = getComputedStyle(k); if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (k.scrollHeight > k.clientHeight + 2 || k.scrollWidth > k.clientWidth + 2)) kay = true; k = k.parentElement; } if (!kay) disari = ad(x) + ' ' + [q.left, q.top, q.right, q.bottom].map(Math.round).join(','); } }); }
        const sec = say.length ? say[Math.floor(r * say.length)] : null; if (sec) { sec.p.ad = ad(sec.e); sec.p.kutu = sec.e.type === 'checkbox'; }
        return { n: say.length, sec: sec && sec.p, st: AO.app.state, g: !!G, tut: !!(G && G.tutorial), lobi, kot: kot && yz.slice(Math.max(0, kot.index - 60), kot.index + 40).replace(/\s+/g, ' '), disari, baslik: (kart && kart.querySelector('h2') || {}).textContent || '' };
      }, R()); } catch (e) { await page.waitForTimeout(400); continue; } // sayfa yenileniyor (dil değişti)
      ekran[d.st + (d.baslik ? '/' + d.baslik.slice(0, 24) : '')] = 1; if (d.lobi && d.g && !d.tut) yaz('lobi görünürken bellekte maç var', d.st); if (d.kot) yaz('ekranda ham değer', d.kot); if (d.disari) yaz('düğme ekran dışında', d.disari + ' pencere: ' + d.baslik);
      if (!d.sec) { bos++; if (bos === 24) yaz('dokunulacak düğme yok', d.st + ' ' + d.baslik); await page.waitForTimeout(400); continue; } bos = 0; adim++; iz.push(d.sec.ad); if (iz.length > 40) iz.shift();
      try { await page.mouse.click(d.sec.x, d.sec.y); } catch (e) {} await page.waitForTimeout(90 + Math.floor(R() * 260));
      if (adim % 9 === 0) await page.evaluate(() => { const c = document.querySelector('#cAdult'), g = document.querySelector('#cGo'); if (c && g) { if (!c.checked) c.click(); g.click(); } }).catch(() => {}); // onay penceresinde takılıp kalmasın
      if (b.errors.length) yaz('sayfa hatası', b.errors[0]);
    }
    const s = Object.keys(sorun); ok(s.length === 0, O.ad + ': ' + adim + ' dokunuş, ' + Object.keys(ekran).length + ' ayrı ekran, sorun yok', s.map((k) => k + ' → ' + sorun[k]).join(' || ')); if (s.length) await page.screenshot({ path: path.join(__dirname, 'out', 'rastgele_' + TOHUM + '_' + o + '.png') }).catch(() => {});
    console.log('  gezilen: ' + Object.keys(ekran).slice(0, 60).join(' · ')); await b.browser.close();
  }
  await S.stop(srv); console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
