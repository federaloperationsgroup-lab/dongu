// v10.21 (K222, K223): kıraathane ilk yayında kapalı ("Yakında"), altın girişli masalar tek ayarla kapanabilir, yenilenme saatleri oyuncunun kendi saatiyle.
// 1) Sunucu: uçlar ve odalar kapalı, kayıtlar korunur, KIRAATHANE=1 ile kaldığı yerden açılır. 2) Arayüz: lobide "Yakında", pencere, başka hiçbir giriş yok (TR + EN).
// 3) ALTIN_MASA=0: yalnız Sosyal masa. 4) New York / İstanbul saatleri. PORT 8771. Görüntüler: tests/out/vc_*.png
const S = require('./qa_srv.js'); const L = require('./qa_lib.js'); const { chromium } = require('playwright'); const fs = require('fs');
const PORT = 8771, KEY = 'test-anahtar-71', LOG = '/tmp/qa_venue_closed.srv.log', OUT = L.ROOT + '/tests/out'; fs.mkdirSync(OUT, { recursive: true });
const ENV = { ADMIN_KEY: KEY, QUICK_WAIT: '1500', PREP_MS: '1500', PREP_FIRST_MS: '1500', BOT_DELAY: '120', NEXT_DELAY: '1500', RESULT_GAP_MS: '500', TURN_MS: '20000' };
const SETTINGS = { tutorialDone: true, welcomed: true, sound: false, mode: 1, hints: false, speed: 'fast', assist: true, claimTime: 3, theme: 'koy', meldHinted: true, tipSkin: true, tipStore: true, firstBotMatch: true };
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 420) : '')); };
  const v = (op, a, b) => S.post(PORT, '/api/venue/' + op, Object.assign({ id: a.id, token: a.token }, b || {}));
  const me = async (a) => (await S.post(PORT, '/api/me', { id: a.id, token: a.token })).json;

  // ---------- 1) sunucu: açıkken kur, kapat, kapalıyı denetle, yeniden aç ----------
  let srv = S.start(PORT, Object.assign({}, ENV, { KIRAATHANE: '1' }), LOG); await S.up(PORT, LOG, true);
  const A = await S.guest(PORT, 'Ayla'), B = await S.guest(PORT, 'Berk');
  let r = await v('create', A, { name: 'Ayla Kahvesi', theme: 'koy' }); const code = r.json && r.json.venue && r.json.venue.code, kasa = r.json && r.json.venue && r.json.venue.kasa;
  ok(code && code.length === 5 && kasa === 200, 'KIRAATHANE=1: kıraathane kuruluyor (kasa 200)', JSON.stringify({ code, kasa }));
  let m = await me(A); ok(m.features && m.features.kiraathane === true && m.features.altinMasa === true && !('kiraathaneVar' in m.features), 'KIRAATHANE=1: hesap bilgisinde açık', JSON.stringify(m.features));
  await S.sleep(600); await S.stop(srv);
  srv = S.start(PORT, ENV, LOG, true); await S.up(PORT, LOG, true); // ayarsız = ilk yayın hâli
  m = await me(A); const mb = await me(B);
  ok(m.features.kiraathane === false && m.features.kiraathaneVar === true && mb.features.kiraathane === false && !mb.features.kiraathaneVar, 'ayarsız sunucu: kapalı; eski kıraathanesi olan oyuncuya "saklanıyor" bilgisi, olmayana yok', JSON.stringify([m.features, mb.features]));
  const ops = ['get', 'create', 'list', 'discover', 'layout', 'buy', 'deposit', 'upgrade', 'produce', 'collect', 'rename', 'order']; const bad = [];
  for (const op of ops) { const x = await v(op, A, { code, name: 'X', amount: 10, item: 'v_masa' }); if (x.status === 200 || !x.json || !/yakında açılacak/.test(x.json.error || x.json.msg || x.body)) bad.push(op + ':' + x.status + ':' + x.body.slice(0, 60)); }
  ok(bad.length === 0, 'kapalıyken ' + ops.length + ' kıraathane işleminin hepsi "yakında açılacak" diyor', bad.join(' | '));
  const st = await S.post(PORT, '/api/social/request', { id: B.id, token: B.token, target: A.id }); await S.post(PORT, '/api/social/accept', { id: A.id, token: A.token, target: B.id });
  const fr = (await S.post(PORT, '/api/social/me', { id: B.id, token: B.token })).json; const f0 = fr && fr.friends && fr.friends[0];
  ok(st.status === 200 && f0 && f0.id === A.id && !f0.venue, 'arkadaş listesinde kıraathane bilgisi gitmiyor', JSON.stringify(f0 || fr).slice(0, 200));
  const c = S.client(PORT, A, 'Ayla'); await c.open;
  for (const t of ['vjoin', 'vsit']) { const w = c.wait((x) => x.t === 'error', 3000); c.send({ t, code, iid: 'i1', name: 'Ayla', avatar: c.av, acc: c.acc }); const e = await w; ok(e && /yakında açılacak/.test(e.msg), 'canlı bağlantı "' + t + '" reddedildi', e && e.msg); }
  let w = c.wait((x) => x.t === 'state', 9000); c.send({ t: 'quick', name: 'Ayla', avatar: c.av, skins: 0, acc: c.acc, settings: { totalHands: 1, theme: 'koy' } }); const stt = await w;
  const seat = c.view && c.msgs.filter((x) => x.t === 'room').pop(); const prof = seat && seat.seats.filter(Boolean).find((x) => x.name === 'Ayla');
  ok(stt && c.view && c.view.hostVenue == null && prof && prof.prof && prof.prof.venue == null, 'Hızlı Katıl çalışıyor; masada ev sahibi kıraathanesi ve profilde kıraathane yok', JSON.stringify({ hv: c.view && c.view.hostVenue, prof: prof && prof.prof && prof.prof.venue }));
  c.close(); await S.sleep(300);
  const exp = await S.post(PORT, '/api/social/export', { id: A.id, token: A.token }); ok(exp.status === 200, '"Verilerimi indir" çalışıyor (kapalıyken)');
  await S.stop(srv); srv = S.start(PORT, Object.assign({}, ENV, { KIRAATHANE: '1' }), LOG, true); await S.up(PORT, LOG, true);
  r = await v('get', A); ok(r.json && r.json.venue && r.json.venue.code === code && r.json.venue.kasa === kasa && r.json.venue.name === 'Ayla Kahvesi', 'yeniden açılınca kıraathane, kodu ve kasası yerinde', JSON.stringify(r.json && r.json.venue && { c: r.json.venue.code, k: r.json.venue.kasa, n: r.json.venue.name }));
  await S.stop(srv); srv = S.start(PORT, ENV, LOG, true); await S.up(PORT, LOG, true);
  const del = await S.post(PORT, '/api/social/delete', { id: B.id, token: B.token, confirm: 'SIL' }); ok(del.status === 200, 'kapalıyken hesap silme çalışıyor');

  // ---------- 2) arayüz ----------
  const browser = await chromium.launch(); const errs = [];
  async function mk(acc, lang, o) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, o || {}));
    await ctx.addInitScript((l) => { try { if (l) localStorage.setItem('ao.lang', l); } catch (e) {} window.__toasts = []; const ob = new MutationObserver((ms) => ms.forEach((x) => x.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.classList && n.classList.contains('toast')) setTimeout(() => window.__toasts.push(n.textContent), 60); }))); document.addEventListener('DOMContentLoaded', () => ob.observe(document.body, { childList: true, subtree: true })); }, lang);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + PORT + '/'); await p.waitForTimeout(200);
    await p.evaluate(({ s, a }) => { const l = localStorage.getItem('ao.lang'); localStorage.clear(); if (l) localStorage.setItem('ao.lang', l); localStorage.setItem('ao.consent', JSON.stringify({ v: '2.0', at: Date.now(), adult: true })); localStorage.setItem('ao.settings', JSON.stringify(s)); if (a) { localStorage.setItem('ao.auth', JSON.stringify(a)); localStorage.setItem('ao.avatar', JSON.stringify({ v: 2, name: 'Ayla' })); } }, { s: SETTINGS, a: acc ? { id: acc.id, token: acc.token } : null });
    await p.reload(); await p.waitForSelector('#gGuest, .lobby', { timeout: 15000 }); await p.waitForTimeout(300); if (await p.$('#gGuest')) await p.click('#gGuest'); await p.waitForTimeout(2000); if (await p.$('#wPlay')) { await p.click('#wPlay'); await p.waitForTimeout(700); }
    await p.waitForSelector('#nav-kiraathane', { timeout: 8000 }); return p;
  }
  const text = (p, sel) => p.evaluate((s) => Array.from(document.querySelectorAll(s)).map((x) => x.textContent).join(' ¦ ').replace(/\s+/g, ' '), sel);
  const KAHVE = /[kK]ıraathane|KIRAATHANE|[cC]offeehouse|COFFEEHOUSE/;
  for (const lang of ['tr', 'en']) {
    const T = lang === 'tr' ? { lbl: /^Yakında ?Kıraathane$/, h2: 'Kıraathane yakında', kept: /saklanıyor/ } : { lbl: /^Soon ?Coffeehouse$/, h2: 'Coffeehouse coming soon', kept: /are saved/ };
    const p = await mk(A, lang);
    const nav = await p.evaluate(() => { const b = document.getElementById('nav-kiraathane'); return { t: b.textContent.replace(/\s+/g, ' ').trim(), soon: b.classList.contains('soon'), on: AO.acc.on, feat: AO.acc.player && AO.acc.player.features }; });
    ok(nav.on && nav.soon && T.lbl.test(nav.t), lang + ': lobideki düğme "' + nav.t + '"', JSON.stringify(nav)); await p.screenshot({ path: OUT + '/vc_' + lang + '_1_lobi.png' });
    await p.click('#nav-kiraathane'); await p.waitForTimeout(400); let card = await p.evaluate(() => { const cd = document.querySelector('#overlay .card'); return cd ? { h2: cd.querySelector('h2').textContent, t: cd.textContent, fit: cd.scrollHeight <= cd.clientHeight + 2, img: (cd.querySelector('.vsoon img') || {}).naturalWidth } : null; });
    ok(card && card.h2 === T.h2 && T.kept.test(card.t) && card.img > 0, lang + ': pencere açıldı, "saklanıyor" notu var', JSON.stringify(card).slice(0, 300)); await p.screenshot({ path: OUT + '/vc_' + lang + '_2_pencere.png' });
    await p.click('#vsOk'); await p.waitForTimeout(300); ok(!(await p.$('#overlay .card')) && !!(await p.$('.lobby')), lang + ': Tamam → lobi');
    for (const fn of ['open', 'visit', 'visitFriend', 'discover']) { await p.evaluate((f) => Venue[f]('ABCDE', 'x'), fn); await p.waitForTimeout(150); const t = await text(p, '#overlay h2'); ok(t === T.h2, lang + ': Venue.' + fn + ' da aynı pencereyi açıyor', t); await p.click('#vsOk'); await p.waitForTimeout(120); }
    // başka hiçbir yerde kıraathane sözü / girişi yok
    const seen = []; const look = async (label) => { const t = (await text(p, '#overlay, .tables, .lobbybg ~ .tables')).replace(/village coffeehouse/gi, 'Village C.'); /* oyun mekânı "Köy Kahvesi"nin adı ve açıklaması; kıraathane bölümü değil */ if (KAHVE.test(t)) seen.push(label + ': ' + t.slice(Math.max(0, t.search(KAHVE) - 40), t.search(KAHVE) + 60)); };
    await p.click('#nav-arkadas'); await p.waitForTimeout(900); await look('arkadaşlar'); await p.screenshot({ path: OUT + '/vc_' + lang + '_3_arkadas.png' });
    await p.evaluate(() => AO.lobby()); await p.evaluate(() => AO.quests()); await p.waitForTimeout(300); await look('görevler'); const q = await text(p, '#overlay'); await p.screenshot({ path: OUT + '/vc_' + lang + '_4_gorevler.png' });
    for (const tab of ['how', 'tasks', 'rules', 'venue', 'settings']) { await p.evaluate((t) => AO.help(t), tab); await p.waitForTimeout(200); await look('yardım/' + tab); }
    const tabs = await p.evaluate(() => { AO.help('venue'); return { tabs: Array.from(document.querySelectorAll('#overlay .tabs button')).map((b) => b.dataset.tab), on: (document.querySelector('#overlay .tabs button.on') || {}).dataset.tab }; }); ok(tabs.tabs.join() === 'how,tasks,rules,settings' && tabs.on === 'how', lang + ': Yardım\'da Kıraathane sekmesi yok', JSON.stringify(tabs));
    await p.evaluate(() => AO.profile(0)); await p.waitForTimeout(400); await look('profil');
    await p.evaluate(() => AO.lobby()); await p.waitForTimeout(700); await p.evaluate(() => { const b = document.querySelector('.rcard.locked'); b && b.click(); }); await p.waitForTimeout(500); await look('kilitli mekân'); const al = await p.$('#overlay .alock'); ok(!!al, lang + ': kilitli mekân penceresi açıldı');
    await p.evaluate(() => AO.tables(AO.rooms[0])); await p.waitForTimeout(400); await look('masalar'); await p.click('#tbFriends'); await p.waitForSelector('#nCreate', { timeout: 5000 }); await look('çevrim içi oda'); ok(!(await p.$('#nVenue')) && !(await p.$('#nDisc')) && !!(await p.$('#nJoin')), lang + ': çevrim içi oda penceresinde kıraathane satırı yok, oda kodu duruyor'); await p.screenshot({ path: OUT + '/vc_' + lang + '_5_oda.png' });
    const legal = await p.evaluate(() => { const o = []; AO.help('settings'); const rc = document.getElementById('sRec') || Array.from(document.querySelectorAll('#overlay button')).find((b) => /kurtarma|[Rr]ecovery/.test(b.textContent)); if (rc) rc.click(); return !!rc; }); await p.waitForTimeout(900); if (legal) await look('kurtarma kodu');
    const delTxt = await p.evaluate(() => { AO.help('settings'); const b = Array.from(document.querySelectorAll('#overlay button')).find((x) => /Hesabımı sil|Delete my account/.test(x.textContent)); if (b) b.click(); return (document.querySelector('#overlay .card') || {}).textContent || ''; }); await p.waitForTimeout(300);
    ok(KAHVE.test(delTxt), lang + ': eski kıraathanesi olan oyuncuya hesap silmede kıraathanesinin de silineceği yazılıyor', delTxt.slice(0, 260)); await p.evaluate(() => AO.lobby());
    ok(seen.length === 0, lang + ': kapalıyken başka hiçbir ekranda kıraathane sözü yok', seen.join(' | '));
    ok(!/03\.00'te|bahisli|[Bb]ahis/.test(q), lang + ': görev metninde sabit saat ve "bahis" sözü yok');
    // Hızlı Katıl → 1 el: maç başı ve maç sonu ekranında ev sahibi kartı yok
    if (lang === 'tr') {
      await p.evaluate(() => AO.tables(AO.rooms[0])); await p.waitForTimeout(300); await p.click('#tbList .tcard'); await p.waitForFunction(() => !!(AO.state() && AO.net.online), null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(500);
      const t0 = Date.now(); let fin = false; while (Date.now() - t0 < 240000) { fin = await p.evaluate(() => !!(AO.state() && AO.state().finished)).catch(() => false); if (fin) break; await L.myMove(p).catch(() => null); await S.sleep(80); }
      await p.waitForTimeout(1500); const res = await p.evaluate(() => ({ h2: (document.querySelector('.ledger h2') || {}).textContent || '', host: !!document.querySelector('.hostcard'), t: (document.querySelector('.ledger') || {}).textContent || '' }));
      ok(fin && /Oyun bitti/.test(res.h2) && !res.host && !KAHVE.test(res.t), 'Hızlı Katıl 1 el baştan sona; sonuç ekranında kıraathane kartı yok (' + Math.round((Date.now() - t0) / 1000) + ' sn)', JSON.stringify({ h2: res.h2, host: res.host })); await p.screenshot({ path: OUT + '/vc_tr_6_sonuc.png' });
    }
    await p.context().close();
  }
  { // yeni oyuncu (kıraathanesi yok): "saklanıyor" notu çıkmaz, hesap silme metni kıraathanesiz
    const p = await mk(null, 'tr'); await p.click('#nav-kiraathane'); await p.waitForTimeout(300); const t = await text(p, '#overlay'); ok(/Kıraathane yakında/.test(t) && !/saklanıyor/.test(t), 'yeni oyuncu: pencerede "saklanıyor" notu yok', t.slice(0, 160)); await p.click('#vsOk');
    const d = await p.evaluate(() => { AO.help('settings'); const b = Array.from(document.querySelectorAll('#overlay button')).find((x) => /Hesabımı sil/.test(x.textContent)); b && b.click(); return (document.querySelector('#overlay .card') || {}).textContent || ''; }); ok(/engel listen ve bütün özel mesajların silinir/.test(d) && !KAHVE.test(d), 'yeni oyuncu: hesap silme metni kıraathanesiz ve düzgün', d.slice(0, 220)); await p.context().close();
  }

  // ---------- 4) saat dilimleri ----------
  const ZONES = [['America/New_York', 'en-US', 'en'], ['America/Los_Angeles', 'en-US', 'en'], ['Europe/Istanbul', 'tr-TR', 'tr'], ['America/New_York', 'tr-TR', 'tr']];
  for (const [tz, locale, lang] of ZONES) {
    const p = await mk(A, lang, { timezoneId: tz, locale }); // beklenen değer test sürecinde Intl ile ayrıca hesaplanır
    const now = Date.now(), d = new Date(now), nd = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1), nw = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 7 - (d.getUTCDay() + 6) % 7), ns = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    const L2 = lang === 'en' ? 'en-US' : 'tr-TR'; const f = (t, o) => new Intl.DateTimeFormat(L2, Object.assign({ timeZone: tz }, o)).format(new Date(t)).replace(/\u202f/g, ' ');
    const clk = (t) => lang === 'en' ? f(t, { hour: 'numeric', minute: '2-digit' }) : f(t, { hour: '2-digit', minute: '2-digit' }).replace(':', '.'); const wd = f(nw, { weekday: 'long' }); const wdT = lang === 'en' ? wd : wd.toLocaleLowerCase('tr-TR'); const dt = f(ns, { day: 'numeric', month: 'long' });
    await p.evaluate(() => AO.quests()); await p.waitForTimeout(250); const q = await text(p, '#overlay'); const lg = await p.evaluate(() => { const x = document.createElement('div'); x.innerHTML = AO.leagueRules(); return x.textContent; });
    ok(q.indexOf(clk(nd)) >= 0 && q.indexOf(wdT + ' ' + clk(nw)) >= 0 && lg.indexOf(dt + ' ' + clk(ns)) >= 0, tz + ' / ' + lang + ': günlük ' + clk(nd) + ', haftalık ' + wdT + ' ' + clk(nw) + ', sezon ' + dt + ' ' + clk(ns), (q.match(/(Günlük|Daily) \([^)]*\)/) || [''])[0] + ' ' + (q.match(/(Haftalık|Weekly) \([^)]*\)/) || [''])[0] + ' | ' + (lg.match(/(bitişi|ends)[^.]*\.[^.]*\./) || [''])[0]);
    if (tz === 'America/New_York' && lang === 'en') { await p.screenshot({ path: OUT + '/vc_ny_gorevler.png' }); await p.evaluate(() => document.querySelector('#qLogin') && document.querySelector('#qLogin').click()); await p.waitForTimeout(900); const q2 = await text(p, '#overlay'); const same = new Intl.DateTimeFormat('en-US', { timeZone: tz, dateStyle: 'short' }); ok(q2.indexOf((same.format(nd) === same.format(now) ? 'Resets today at ' : 'Resets tomorrow at ') + clk(nd)) >= 0, 'New York: giriş ödülü alındıktan sonra yenilenme günü ve saati doğru', (q2.match(/Resets [^A-Z]*[AP]M/) || [''])[0]); }
    await p.context().close();
  }
  await S.stop(srv);

  // ---------- 3) altın girişli masalar kapalı (ALTIN_MASA=0) ----------
  srv = S.start(PORT, Object.assign({}, ENV, { ALTIN_MASA: '0' }), LOG, true); await S.up(PORT, LOG, true);
  await S.admin(PORT, KEY, A.id, 'seviye', 12); await S.admin(PORT, KEY, A.id, 'altin', 5000);
  { const c2 = S.client(PORT, A, 'Ayla'); await c2.open; const w2 = c2.wait((x) => x.t === 'error', 3000); c2.send({ t: 'quick', name: 'Ayla', avatar: c2.av, skins: 0, acc: c2.acc, settings: { totalHands: 1, stake: 'bronz', theme: 'koy' } }); const e = await w2; const coins = (await me(A)).coins; ok(e && /kapalı/.test(e.msg) && coins >= 5000, 'ALTIN_MASA=0: sunucu altın girişli masayı reddediyor, altın eksilmiyor', (e && e.msg) + ' · ' + coins); c2.close(); }
  { const p = await mk(A, 'tr'); await p.evaluate(() => { AO.settings && (AO.settings().stake = 'bronz'); }).catch(() => {}); await p.evaluate(() => AO.tables(AO.rooms[0])); await p.waitForTimeout(400); const t = await p.evaluate(() => ({ n: document.querySelectorAll('#tbStakes button').length, note: (document.querySelector('.stakenote') || {}).textContent || '', cards: Array.from(document.querySelectorAll('#tbList .tcard b')).map((x) => x.textContent) }));
    ok(t.n === 0 && /lig maçı/.test(t.note) && t.cards.length === 3 && t.cards.every((x) => /Sosyal/.test(x)), 'ALTIN_MASA=0: masa ekranında yalnız Sosyal masalar', JSON.stringify(t)); await p.screenshot({ path: OUT + '/vc_altin_kapali.png' });
    const rules = await p.evaluate(() => { AO.help('rules'); return document.getElementById('helpBody').textContent; }); ok(/hükmen son sıra olursun\. Taş alma/.test(rules) && !/altın girişli|bahis/i.test(rules), 'ALTIN_MASA=0: kurallarda altın girişli masa sözü yok'); await p.context().close(); }
  await S.stop(srv); srv = S.start(PORT, ENV, LOG, true); await S.up(PORT, LOG, true);
  { const p = await mk(A, 'tr'); await p.evaluate(() => AO.tables(AO.rooms[0])); await p.waitForTimeout(400); const n = await p.evaluate(() => document.querySelectorAll('#tbStakes button').length); const rules = await p.evaluate(() => { AO.help('rules'); return document.getElementById('helpBody').textContent; }); ok(n === 8 && /\(altın girişli masada giriş havuzda kalır\)/.test(rules), 'ayarsız: altın girişli masalar eskisi gibi (8 seçenek), kural metninde "altın girişli"', n); await p.screenshot({ path: OUT + '/vc_altin_acik.png' }); await p.context().close(); }
  ok(errs.length === 0, 'sayfa hatası yok', JSON.stringify(errs.slice(0, 4)));
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL');
  await browser.close(); await S.stop(srv); process.exit(0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
