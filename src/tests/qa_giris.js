// Giriş ekranı ve e-posta ile giriş (v10.24, K274) — arayüz, gerçek sunucu + sahte posta sunucusu (şifrelemesiz; şifreli yol qa_eposta.js'de).
// Kapsam: kapalıyken düğme yok; açıkken iki düğme yan yana; yasal onay önce; adres → kod → yeni hesap; hatalı adres / kod; yeniden gönder sayacı; Ayarlar'da maskeli adres,
// kaldırma, yeniden bağlama; başka tarayıcıdan aynı hesaba giriş; misafire bağlama notu; "Hesabını koru" hatırlatması (bir kez, ertelenir); İngilizce; telefon ölçüsü (taşma).
// PORT 8785 (oyun), 8786 (sahte posta), 8787 (e-postası kapalı ikinci sunucu).
const L = require('./qa_lib.js'), S = require('./qa_srv.js'); const net = require('net');
const PORT = 8785, MPORT = 8786, PORT2 = 8787, LOG = '/tmp/qa_giris.srv.log', LOG2 = '/tmp/qa_giris2.srv.log';
function fakeSmtp(port) { const box = { mails: [] };
  box.server = net.createServer((sock) => { let buf = '', data = null, cur = {}; const w = (s) => { try { sock.write(s + '\r\n'); } catch (e) {} };
    sock.on('data', (d) => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); const u = l.toUpperCase();
      if (data !== null) { if (l === '.') { const raw = data.join('\r\n'), k = raw.indexOf('\r\n\r\n'); cur.text = Buffer.from(raw.slice(k + 4).replace(/\s+/g, ''), 'base64').toString('utf8'); cur.code = (/(\d{6})/.exec(cur.text) || [])[1]; box.mails.push(cur); data = null; cur = {}; w('250 OK'); } else data.push(l); }
      else if (u.indexOf('EHLO') === 0) w('250 sahte'); else if (u.indexOf('MAIL FROM:') === 0) w('250 OK'); else if (u.indexOf('RCPT TO:') === 0) { cur.to = l.slice(8); w('250 OK'); }
      else if (u === 'DATA') { data = []; w('354 gonder'); } else if (u === 'QUIT') { w('221 bye'); sock.end(); } else w('500 ?'); } }); sock.on('error', () => {}); w('220 sahte ESMTP'); });
  return new Promise((r) => box.server.listen(port, () => r(box))); }
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 300) : '')); };
  const box = await fakeSmtp(MPORT);
  const srv = S.start(PORT, { EPOSTA_GONDEREN: 'giris@oyun-deneme.test', EPOSTA_SUNUCU: '127.0.0.1', EPOSTA_PORT: String(MPORT), EPOSTA_TLS: '0', EPOSTA_ARALIK_MS: '3000', EPOSTA_IP_SINIR: '200', RESULT_GAP_MS: '1', CANON_HOST: '' }, LOG);
  const srv2 = S.start(PORT2, { CANON_HOST: '' }, LOG2); await S.up(PORT, LOG, true); await S.up(PORT2, LOG2, true);
  const URL = 'http://127.0.0.1:' + PORT + '/', mailFor = async (n) => { for (let i = 0; i < 100 && box.mails.length <= n; i++) await S.sleep(50); return box.mails[n] || null; };
  const clean = async (page, url) => { await page.goto(url); await page.evaluate(() => { const l = localStorage.getItem('ao.lang'); localStorage.clear(); if (l) localStorage.setItem('ao.lang', l); }); await page.reload(); await page.waitForSelector('#gGuest', { timeout: 15000 }); await page.waitForTimeout(500); };
  const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.trim() : null; }, sel);
  const toastText = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent).join(' | '));

  // ---- 1) e-postası kapalı sunucu: düğme yok, misafir düğmesi ortada ----
  const A = await L.launch({ w: 1366, h: 768 }); let page = A.page;
  await clean(page, 'http://127.0.0.1:' + PORT2 + '/'); await page.waitForTimeout(600);
  let st = await page.evaluate(() => ({ email: !!document.getElementById('gEmail'), left: document.getElementById('gGuest').style.left }));
  ok(!st.email && st.left === '800px', 'e-posta kapalı sunucuda: düğme yok, Misafir Girişi ortada', JSON.stringify(st));
  await page.click('#gGuest'); await page.waitForSelector('#cAdult'); await page.check('#cAdult'); await page.click('#cGo'); await page.waitForFunction(() => document.querySelector('.win') || document.querySelector('.lobby'), null, { timeout: 12000 });
  await page.reload(); await page.waitForSelector('#gGuest', { timeout: 15000 }); await page.waitForTimeout(900);
  st = await page.evaluate(() => ({ email: !!document.getElementById('gEmail'), row: !!document.querySelector('.recrow'), label: document.querySelector('#gGuest span').textContent, ver: document.querySelector('.login .ver').textContent, rec: !!document.getElementById('gRecover') }));
  ok(!st.email && !st.row && st.label === 'Misafir Girişi' && /kayıtlı misafir/.test(st.ver) && st.rec, 'e-posta kapalı sunucuda kayıtlı hesapla da giriş ekranı eskisi gibi', JSON.stringify(st));

  // ---- 2) açık sunucu: iki düğme, onay, yeni hesap ----
  await clean(page, URL); await page.waitForSelector('#gEmail', { timeout: 5000 });
  st = await page.evaluate(() => { const g = document.getElementById('gGuest').getBoundingClientRect(), e = document.getElementById('gEmail').getBoundingClientRect(); return { label: document.querySelector('#gEmail span').textContent, overlap: !(e.right <= g.left || g.right <= e.left), sameRow: Math.abs(e.top - g.top) < 2, eLeft: e.left < g.left }; });
  ok(st.label === 'E-posta ile Giriş' && !st.overlap && st.sameRow && st.eLeft, 'giriş ekranı: "E-posta ile Giriş" ve "Misafir Girişi" yan yana, üst üste binmiyor', JSON.stringify(st));
  await page.click('#gEmail'); await page.waitForSelector('#cAdult', { timeout: 5000 }); ok(true, 'e-posta girişi önce yasal onayı soruyor (18 yaş + metinler)');
  await page.check('#cAdult'); await page.click('#cGo'); await page.waitForSelector('#emAddr', { timeout: 5000 });
  ok((await txt(page, '#overlay h2')) === 'E-posta ile giriş' && !(await page.$('#overlay .note')), 'adres penceresi açıldı (misafir notu yok: cihazda hesap yok)');
  await page.fill('#emAddr', 'yanlis-adres'); await page.click('#emSend'); await page.waitForTimeout(300); ok(/Geçerli bir e-posta/.test(await toastText(page)) && box.mails.length === 0 && !!(await page.$('#emAddr')), 'geçersiz adres: uyarı, ileti gitmedi');
  await page.fill('#emAddr', 'Deniz@Ornek.test'); await page.keyboard.press('Enter'); await page.waitForSelector('#emCode', { timeout: 5000 }); let m = await mailFor(0);
  ok(m && m.to === '<deniz@ornek.test>' && /^\d{6}$/.test(m.code), 'kod e-postası gitti (Enter tuşuyla)', m && m.to);
  st = await page.evaluate(() => ({ p: document.querySelector('#overlay p').textContent, again: document.getElementById('emAgain').textContent, dis: document.getElementById('emAgain').disabled }));
  ok(/Deniz@Ornek\.test adresine 6 haneli/.test(st.p) && /^Yeniden gönder \(\d+\)$/.test(st.again) && st.dis, 'kod penceresi: adres yazıyor, "Yeniden gönder" sayaçla kapalı', st.again);
  await page.fill('#emCode', '12'); await page.click('#emGo'); await page.waitForTimeout(250); ok(/Kod 6 rakam olmalı/.test(await toastText(page)), 'eksik kod: uyarı');
  await page.fill('#emCode', m.code === '000000' ? '111111' : '000000'); await page.click('#emGo'); await page.waitForTimeout(700);
  ok(/Kod yanlış\. Kalan deneme: 4/.test(await toastText(page)) && !(await page.evaluate(() => document.getElementById('emGo').disabled)), 'yanlış kod: sunucunun iletisi, düğme yeniden açık');
  await page.waitForFunction(() => { const a = document.getElementById('emAgain'); return a && !a.disabled; }, null, { timeout: 8000 }); ok((await txt(page, '#emAgain')) === 'Yeniden gönder', 'süre dolunca "Yeniden gönder" açılır');
  await page.click('#emAgain'); m = await mailFor(1); ok(m && /^\d{6}$/.test(m.code) && m.code.length === 6, 'yeniden gönder: yeni kod geldi');
  await page.fill('#emCode', m.code.slice(0, 3) + ' ' + m.code.slice(3)); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.win') || document.querySelector('.lobby'), null, { timeout: 12000 });
  st = await page.evaluate(() => ({ auth: JSON.parse(localStorage.getItem('ao.auth') || 'null'), welcome: !!document.querySelector('.win'), toast: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent).join(' | ') }));
  ok(st.auth && /^p_/.test(st.auth.id) && st.welcome && /Hesabın açıldı ve e-postana bağlandı/.test(st.toast), 'yeni hesap açıldı → hoş geldin penceresi (yeni oyuncu)', JSON.stringify(st).slice(0, 160));
  const acc = st.auth; ok(A.errors.length === 0, 'sayfa hatası yok (yeni hesap akışı)', A.errors.join(' || ').slice(0, 300));

  // ---- 3) Ayarlar → Hesap: maskeli adres, kaldır, yeniden bağla ----
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('ao.settings') || '{}'); s.welcomed = true; s.tutorialDone = true; localStorage.setItem('ao.settings', JSON.stringify(s)); });
  await page.reload(); await page.waitForSelector('#gEmail', { timeout: 15000 }); await page.waitForTimeout(400);
  st = await page.evaluate(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), e = R('gEmail'), c = R('gRecover'), g = R('gGuest'), l = document.querySelector('.login .lgl').getBoundingClientRect();
    return { label: document.querySelector('#gGuest span').textContent, left: document.getElementById('gGuest').style.left, pill: document.getElementById('gEmail').className, pillText: document.getElementById('gEmail').textContent, rec: document.getElementById('gRecover').textContent,
      sameRow: Math.abs(e.top - c.top) < 2, apart: e.right <= c.left, below: e.top >= g.bottom, aboveLegal: e.bottom <= l.top, centered: Math.abs((e.left + c.right) / 2 - innerWidth / 2) < 6, ver: document.querySelector('.login .ver').textContent, big: document.querySelectorAll('.login .imgbtn').length }; });
  ok(st.label === 'Devam Et' && st.left === '800px' && st.big === 1 && /recbtn/.test(st.pill) && st.pillText === 'E-posta ile giriş' && st.rec === 'Hesabımı geri yükle' && st.sameRow && st.apart && st.below && st.aboveLegal && st.centered && /kayıtlı hesap/.test(st.ver),
    'kayıtlı hesapla giriş ekranı: tek büyük düğme "Devam Et"; "E-posta ile giriş" ve "Hesabımı geri yükle" altta yan yana, ortalı', JSON.stringify(st));
  await page.click('#gGuest'); await page.waitForSelector('.lobby', { timeout: 12000 }); await page.waitForTimeout(800);
  ok(!(await page.$('#overlay h2')) && (await page.evaluate(() => JSON.parse(localStorage.getItem('ao.auth')).id)) === acc.id, '"Devam Et" kayıtlı hesapla girer (kod sorulmaz); e-postası bağlı oyuncuya "Hesabını koru" çıkmaz');
  const openSettings = async (pg) => { await pg.evaluate(() => { const b = document.getElementById('nav-ayar') || Array.from(document.querySelectorAll('[id^=nav-]')).find((x) => /Ayar|Setting/i.test(x.textContent)); b && b.click(); }); await pg.waitForSelector('#sExport', { timeout: 6000 }); };
  await openSettings(page);
  st = await page.evaluate(() => { const b = document.getElementById('sEmail'), row = b && b.parentNode; return { btn: b && b.textContent, row: row && row.textContent, beforeDelete: !!(row && row.nextElementSibling && row.nextElementSibling.querySelector('#sDelete')) }; });
  ok(st.btn === 'Kaldır' && /Bağlı: de\*\*\*@ornek\.test/.test(st.row) && st.beforeDelete, 'Ayarlar › Hesap: "E-posta ile giriş" satırı, adres maskeli, "Kaldır"', JSON.stringify(st));
  await page.click('#sEmail'); await page.waitForSelector('#euGo', { timeout: 4000 }); ok(/de\*\*\*@ornek\.test adresi hesabından silinecek/.test(await txt(page, '#overlay p')), 'kaldırma onayı adresi (maskeli) gösteriyor');
  await page.click('#euGo'); await page.waitForSelector('#sEmail', { timeout: 6000 }); ok((await txt(page, '#sEmail')) === 'Bağla', 'kaldırıldı: satır "Bağla"ya döndü, Ayarlar açık');
  await page.click('#sEmail'); await page.waitForSelector('#emAddr', { timeout: 4000 }); ok((await txt(page, '#overlay h2')) === 'E-posta bağla', 'bağlama penceresi');
  await page.click('#emNo'); await page.waitForSelector('#sExport', { timeout: 4000 }); ok(true, '"Vazgeç" Ayarlar\'a döner');
  await page.click('#sEmail'); await page.waitForSelector('#emAddr'); let n0 = box.mails.length; await page.fill('#emAddr', 'deniz2@ornek.test'); await page.click('#emSend'); await page.waitForSelector('#emCode'); m = await mailFor(n0);
  await page.fill('#emCode', m.code); await page.click('#emGo'); await page.waitForSelector('#sEmail', { timeout: 8000 });
  st = await page.evaluate(() => ({ btn: document.getElementById('sEmail').textContent, row: document.getElementById('sEmail').parentNode.textContent, auth: JSON.parse(localStorage.getItem('ao.auth')) }));
  ok(st.btn === 'Kaldır' && /de\*\*\*@ornek\.test/.test(st.row) && st.auth.id === acc.id, 'yeni adres bağlandı (aynı hesap)', st.row.slice(0, 80));

  // ---- 4) başka tarayıcı (telefon ölçüsü, İngilizce): misafir → "Hesabını koru" → aynı adrese giriş ----
  const B = await L.launch({ w: 844, h: 390, mobile: true, lang: 'en' }); const pg = B.page;
  await clean(pg, URL); await pg.waitForSelector('#gEmail', { timeout: 5000 });
  ok((await txt(pg, '#gEmail span')) === 'E-mail Login' && (await txt(pg, '#gGuest span')) === 'Guest Login', 'İngilizce giriş ekranı: E-mail Login / Guest Login');
  await pg.click('#gGuest'); await pg.waitForSelector('#cAdult'); await pg.check('#cAdult'); await pg.click('#cGo'); await pg.waitForFunction(() => document.querySelector('.win') || document.querySelector('.lobby'), null, { timeout: 12000 });
  const guest = await pg.evaluate(() => JSON.parse(localStorage.getItem('ao.auth')));
  let r = await S.post(PORT, '/api/result', { id: guest.id, token: guest.token, hands: 1 }); ok(r.status === 200 && r.json.player.stats.hands >= 1, 'misafir bir el oynadı (antrenman bildirimi)');
  await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('ao.settings') || '{}'); s.welcomed = true; s.tutorialDone = true; localStorage.setItem('ao.settings', JSON.stringify(s)); });
  await pg.reload(); await pg.waitForSelector('#gGuest'); await pg.waitForTimeout(400); await pg.click('#gGuest'); await pg.waitForSelector('#prEmail', { timeout: 12000 });
  st = await pg.evaluate(() => { const c = document.querySelector('#overlay .card'), r = c.getBoundingClientRect(); return { h2: c.querySelector('h2').textContent, btns: Array.from(c.querySelectorAll('button')).map((b) => b.textContent), fits: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1, tr: /[ığşçöüİĞŞÇÖÜ]/.test(c.textContent) }; });
  ok(st.h2 === 'Protect your account' && st.btns.join('|') === 'Not now|Get recovery code|Link e-mail' && st.fits && !st.tr, '"Hesabını koru" lobide çıktı: İngilizce, telefon ekranına sığıyor', JSON.stringify(st));
  await pg.click('#prLater'); await pg.waitForTimeout(300); ok(!(await pg.$('#prEmail')), '"Şimdi değil" kapatır');
  await pg.reload(); await pg.waitForSelector('#gGuest'); await pg.waitForTimeout(400); await pg.click('#gGuest'); await pg.waitForSelector('.lobby', { timeout: 12000 }); await pg.waitForTimeout(2200); ok(!(await pg.$('#prEmail')), 'ertelendi: yeniden girişte hemen çıkmaz');
  // çıkış yapmadan giriş ekranından e-posta: cihazda misafir var → not; adres başka hesaba bağlı → o hesaba geçilir
  await pg.reload(); await pg.waitForSelector('#gEmail'); await pg.waitForTimeout(300);
  st = await pg.evaluate(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), e = R('gEmail'), c = R('gRecover'), g = R('gGuest'); return { label: document.querySelector('#gGuest span').textContent, pill: document.getElementById('gEmail').textContent, rec: document.getElementById('gRecover').textContent, ver: document.querySelector('.login .ver').textContent, ok: e.right <= c.left && e.top >= g.bottom && e.left >= 0 && c.right <= innerWidth && c.bottom <= innerHeight }; });
  ok(st.label === 'Continue' && st.pill === 'Sign in with e-mail' && st.rec === 'Restore my account' && /saved account/.test(st.ver) && st.ok, 'İngilizce, telefon: kayıtlı hesapla "Continue" + küçük düğmeler ekrana sığıyor', JSON.stringify(st));
  await pg.click('#gEmail'); await pg.waitForSelector('#emAddr', { timeout: 5000 });
  st = await pg.evaluate(() => { const c = document.querySelector('#overlay .card'), r = c.getBoundingClientRect(), i = document.getElementById('emAddr').getBoundingClientRect(); return { h2: c.querySelector('h2').textContent, note: (c.querySelector('.note') || {}).textContent || '', fits: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, inputIn: i.left >= r.left && i.right <= r.right, tr: /[ığşçöüİĞŞÇÖÜ]/.test(c.textContent.replace('ornek', '')) }; });
  ok(st.h2 === 'Sign in with e-mail' && /account saved on this device/.test(st.note) && /recovery code/.test(st.note) && st.fits && st.inputIn && !st.tr, 'İngilizce adres penceresi: kayıtlı hesap notu var, telefon ekranına sığıyor', JSON.stringify(st).slice(0, 200));
  n0 = box.mails.length; await pg.fill('#emAddr', 'deniz2@ornek.test'); await pg.click('#emSend'); await pg.waitForSelector('#emCode'); m = await mailFor(n0);
  ok(m && /Your sign-in code: \d{6}/.test(m.text), 'İngilizce oyuna İngilizce e-posta');
  st = await pg.evaluate(() => { const c = document.querySelector('#overlay .card'), r = c.getBoundingClientRect(); return { fits: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, again: document.getElementById('emAgain').textContent, tr: /[ığşçöüİĞŞÇÖÜ]/.test(c.textContent) }; });
  ok(st.fits && /^Resend \(\d+\)$/.test(st.again) && !st.tr, 'İngilizce kod penceresi telefon ekranına sığıyor', JSON.stringify(st));
  await pg.fill('#emCode', m.code); await pg.click('#emGo'); await pg.waitForSelector('.lobby', { timeout: 12000 });
  st = await pg.evaluate(() => ({ auth: JSON.parse(localStorage.getItem('ao.auth')), toast: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent).join(' | ') }));
  ok(st.auth.id === acc.id && st.auth.id !== guest.id && /Signed in to your account/.test(st.toast), 'aynı adresle ikinci cihazdan giriş: ilk cihazdaki hesap açıldı', st.toast.slice(0, 80));
  // İngilizce yanlış kod iletisi (sunucu iletisi çevriliyor)
  await pg.reload(); await pg.waitForSelector('#gEmail'); await pg.waitForTimeout(300); await pg.click('#gEmail'); await pg.waitForSelector('#emAddr'); await pg.waitForTimeout(3100); n0 = box.mails.length;
  await pg.fill('#emAddr', 'deniz2@ornek.test'); await pg.click('#emSend'); await pg.waitForSelector('#emCode'); m = await mailFor(n0); await pg.fill('#emCode', m.code === '000000' ? '111111' : '000000'); await pg.click('#emGo'); await pg.waitForTimeout(900);
  ok(/Wrong code\. Attempts left: 4\./.test(await toastText(pg)), 'İngilizce: sunucunun hata iletisi çevrildi', (await toastText(pg)).slice(0, 80));
  // cihazdaki hesap kilitli: "E-posta ile giriş" kod göndermeden uyarır
  await pg.evaluate((g) => { localStorage.setItem('ao.auth', JSON.stringify(g)); }, guest); r = await S.post(PORT, '/api/parent', { id: guest.id, token: guest.token, op: 'set', pin: '2468', dm: true }); ok(r.status === 200, 'misafir hesaba ebeveyn kilidi kuruldu');
  await pg.reload(); await pg.waitForSelector('#gEmail'); await pg.waitForTimeout(300); n0 = box.mails.length; await pg.click('#gEmail'); await pg.waitForTimeout(1200);
  ok(/The account on this device has a parental lock/.test(await toastText(pg)) && !(await pg.$('#emAddr')) && box.mails.length === n0, 'cihazdaki hesap kilitli: uyarı çıkar, adres penceresi açılmaz, e-posta gitmez', (await toastText(pg)).slice(0, 90));
  ok(B.errors.length === 0 && A.errors.length === 0, 'sayfa hatası yok (iki tarayıcı)', A.errors.concat(B.errors).join(' || ').slice(0, 300));
  const log = require('fs').readFileSync(LOG, 'utf8'); ok(log.indexOf('@ornek') < 0 && !/TypeError|ReferenceError|unhandled/i.test(log), 'sunucu günlüğünde adres ve hata yok');
  await A.browser.close(); await B.browser.close(); await S.stop(srv); await S.stop(srv2); box.server.close();
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(0);
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
