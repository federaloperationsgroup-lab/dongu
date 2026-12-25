// Sanal iPhone / iPad'de oyunu gezer (GitHub'daki Mac'te çalışır): node surucu.js <App.app> <çıktı klasörü> "iPhone 17 Pro,iPad Pro 13-inch (M5)"
// Oyun, aynı Mac'te açılan yerel sunucuya (8787) bağlanır; canlı sunucuya hesap açılmaz. Görüntüler gerçek iOS ekranıdır.
const http = require('http'), fs = require('fs'), path = require('path'); const { execFileSync } = require('child_process');
const [, , APP, OUT, LIST] = process.argv; const BUNDLE = 'app.dongu.okey';
const q = [], wait = {}; let seq = 0, seen = 0;
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', '*'); if (req.method === 'OPTIONS') return res.end();
  if (req.url === '/al') { seen = Date.now(); res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(q.shift() || {})); }
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { res.end('ok'); try { const o = JSON.parse(b), w = wait[o.id]; if (w) { delete wait[o.id]; w(o); } } catch (e) {} });
}).listen(9777);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (code, ms) => new Promise((res, rej) => { const id = ++seq; wait[id] = (o) => (o.ok ? res(o.v) : rej(new Error(o.v))); q.push({ id, js: code }); setTimeout(() => { if (wait[id]) { delete wait[id]; rej(new Error('zaman aşımı: ' + code.slice(0, 70))); } }, ms || 25000); });
const until = async (cond, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 20000)) { try { if (await js('return !!(' + cond + ')', 5000)) return true; } catch (e) {} await sleep(300); } return false; };
const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 240000 });
let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 500) : '')); };
(async () => {
  const dev = JSON.parse(sim('list', 'devices', 'available', '-j')).devices; const all = []; Object.keys(dev).forEach((rt) => dev[rt].forEach((d) => all.push(Object.assign({ rt: rt.split('.').pop() }, d))));
  for (const name of LIST.split(',')) {
    const d = all.filter((x) => x.name === name).sort((a, b) => (a.rt < b.rt ? 1 : -1))[0]; if (!d) { ok(false, name + ': bu Mac\'te yok', [...new Set(all.map((x) => x.name))].join(', ')); continue; }
    const dir = path.join(OUT, name.replace(/[^\w]+/g, '-')); fs.mkdirSync(dir, { recursive: true });
    const shot = (n) => { try { sim('io', d.udid, 'screenshot', '--type=png', path.join(dir, n + '.png')); } catch (e) { console.log('  görüntü alınamadı ' + n + ' ' + String(e.stderr || e.message).slice(0, 160)); } };
    try {
      console.log('=== ' + name + ' (' + d.rt + ')'); q.length = 0; seen = 0;
      if (d.state !== 'Booted') sim('boot', d.udid); sim('bootstatus', d.udid, '-b'); try { sim('spawn', d.udid, 'defaults', 'write', 'NSGlobalDomain', 'AppleLanguages', '-array', 'tr-TR'); } catch (e) {}
      sim('install', d.udid, APP); console.log('  kuruldu ' + new Date().toISOString().slice(11, 19)); const ta = Date.now(); sim('launch', d.udid, BUNDLE); await sleep(900); shot('00-acilis');
      ok(await until("document.querySelector('#gGuest')", 90000), name + ': giriş ekranı açıldı'); console.log('  açılış ' + ((Date.now() - ta) / 1000).toFixed(1) + ' sn');
      const tel = /iPhone/.test(name) && !/SE/.test(name); ok(await until("(function () { var p = getComputedStyle(document.getElementById('safeProbe')), r = getComputedStyle(document.documentElement); return " + (tel ? "parseFloat(p.paddingLeft) > 40 && " : '') + "r.getPropertyValue('--sal').trim() === p.paddingLeft && r.getPropertyValue('--sab').trim() === p.paddingBottom; })()", 8000), name + ': yerleşim kamera payını biliyor' + (tel ? ' (0 değil)' : ''));
      const i = await js("var s = getComputedStyle(document.documentElement), p = getComputedStyle(document.getElementById('safeProbe')); return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, sal: p.paddingLeft, sar: p.paddingRight, sab: p.paddingBottom, sat: p.paddingTop, sinif: document.documentElement.className, dil: navigator.language, ua: navigator.userAgent, kaynak: location.origin, webgl: !!document.createElement('canvas').getContext('webgl'), surum: (document.querySelector('.ver, #ver, .login .v') || {}).textContent || '' }");
      console.log('  ortam ' + JSON.stringify(i)); ok(i.w > i.h && /native/.test(i.sinif) && i.kaynak === 'capacitor://localhost', name + ': yatay, uygulama kipi', i.w + 'x' + i.h);
      await sleep(1200); shot('01-giris');
      await js("document.querySelector('#gGuest').click()"); ok(await until("document.querySelector('#cAdult')", 9000), name + ': onay penceresi'); await sleep(500); shot('02-onay');
      await js("document.querySelector('#cAdult').click(); document.querySelector('#cGo').click()"); ok(await until("document.querySelector('#wPlay')", 20000), name + ': hesap açıldı, karşılama', await js("return AO.acc.auth ? 'hesap var' : 'hesap yok'")); await sleep(1500); shot('03-karsilama');
      const ust = await js("var t = document.querySelector('div.win .title').getBoundingClientRect(), b = document.querySelector('div.win .body p').getBoundingClientRect(); return [Math.round(t.bottom), Math.round(b.top)]"); console.log('  karşılama: kurdele altı ' + ust[0] + ' metin üstü ' + ust[1]);
      await js("document.querySelector('#wPlay').click()"); ok(await until("document.querySelector('#lbPlay')", 12000), name + ': lobi'); await sleep(2500); shot('04-lobi'); ok(!(await js("return /Yakında/i.test(document.querySelector('#screen').textContent)")), name + ': lobide "Yakında" yazan düğme yok'); await sleep(6500);
      const b = await js('return window.__BILDIRIM'); ok(!b.some((x) => /Ana Ekrana Ekle|Safari|tarayıcı/.test(x)), name + ': tarayıcı önerisi çıkmadı', b.join(' | '));
      ok(await js("return await new Promise(function (r) { AO.api('/api/me', AO.accBody(), function (e, p) { r(!e && !!p); }); })"), name + ': sunucuyla konuşuyor');
      ok(await until('AO.soc && AO.soc.ws && AO.soc.ws.readyState === 1', 9000), name + ': canlı bağlantı (WebSocket) açık');
      ok(await until('AO.sounds()[0] === AO.sounds()[1]', 20000), name + ': ses dosyalarının hepsi çözüldü', (await js('return AO.sounds()')).join('/'));
      console.log('  ses dosyası: ' + JSON.stringify(await js("var o = []; for (var u of ['tokat.mp3', 'tokat.ogg']) { var r = await fetch('assets/sfx/' + u), ab = await r.arrayBuffer(), n = ab.byteLength, c = new (window.AudioContext || window.webkitAudioContext)(), s = ''; try { var b = await new Promise(function (y, n2) { var p = c.decodeAudioData(ab, y, n2); if (p && p.catch) p.catch(function () {}); setTimeout(function () { n2(new Error('6 sn cevap yok')); }, 6000); }); s = 'çözüldü ' + b.duration.toFixed(2) + ' sn'; } catch (e) { s = String(e && e.message || e); } o.push(u + ' durum ' + r.status + ' ok ' + r.ok + ' ' + n + ' bayt: ' + s + ' (' + c.state + ')'); } return o", 40000)));
      ok((await js("return getComputedStyle(document.documentElement).webkitTextSizeAdjust")) === '100%', name + ': yazılar kendiliğinden büyütülmüyor');
      await js("AO.help('settings')"); await sleep(700); shot('05-ayarlar'); ok(!(await js("return !!document.getElementById('sFull') || /Ana ekrana ekle|Tam ekran/.test(document.querySelector('#overlay .card').textContent)")), name + ': ayarlarda "Tam ekran" satırı yok');
      // yasal bağlantı Safari'de açılır; oyuna dönünce sayfa yenilenmemiş ve sunucu bağlantısı açık olmalı
      const bag = await js("window.__IZI = 7; var a = document.querySelector('#overlay a[target=_blank]'); if (!a) return ''; setTimeout(function () { a.click(); }, 50); return a.href"); await sleep(9000); shot('05b-safari'); sim('launch', d.udid, BUNDLE); await sleep(2500); shot('05c-donus');
      let izi = 0; try { izi = await js('return window.__IZI', 15000); } catch (e) {} ok(!!bag && izi === 7, name + ': yasal bağlantıdan dönünce oyun kaldığı yerde', bag); ok(await until('AO.soc && AO.soc.ws && AO.soc.ws.readyState === 1', 20000), name + ': dönünce sunucu bağlantısı açık');
      await js("DonguApp.overlay(null); AO.showStore('altin')"); await sleep(1500); shot('06-magaza'); console.log('  mağaza: ' + (await js("var c = document.querySelector('#overlay .card'); return c ? c.innerText.replace(/\\s+/g, ' ').slice(0, 260) : ''")));
      await js("DonguApp.overlay(null); AO.showCreator()"); await sleep(2500); shot('07-karakter');
      await js("DonguApp.overlay(null); AO.showLobby(); AO.tables(AO.rooms[0])"); await sleep(1200); shot('08-masalar');
      await js("document.querySelector('.tcard.bot').click()"); ok(await until("document.querySelector('#btnStart')", 15000), name + ': bot masası'); await sleep(1200); shot('09-gorev');
      await js("document.querySelector('#btnStart').click()"); await sleep(3500); shot('10-masa');
      const fps = await js("return await new Promise(function (r) { var n = 0, t = performance.now(); (function f() { n++; if (performance.now() - t < 3000) requestAnimationFrame(f); else r(Math.round(n / 3)); })(); })"); console.log('  kare hızı ' + fps + ' (sanal cihaz)');
      for (let k = 0; k < 10; k++) { await js("var g = AO.state(); if (g && g.cp === 0) { if (g.phase === 'pickup') { var d = document.querySelector('#btnDraw'); d && !d.disabled && d.click(); } else if (g.phase === 'play') { var x = document.querySelector('#rack .t'); var h = g.players[0].hand; if (window.AO.discard) AO.discard(h[h.length - 1].id); } } return 1"); await sleep(1200); }
      shot('11-masa-sonra');
      if (name === LIST.split(',')[0]) { // gerçek çevrim içi maç: Hızlı Katıl, 20 sn sonra boş koltuklar botla dolar
        await js("DonguApp.overlay(null); AO.showLobby(); AO.tables(AO.rooms[0])"); await sleep(1200); await js("var t0 = performance.now(), son = t0, enb = 0, top = 0, eski = ''; window.__IZ = []; setInterval(function () { var n = performance.now(), g = n - son - 100; son = n; if (g > enb) enb = g; if (g > 50) top += g; window.__GEC = [Math.round(enb), Math.round(top)]; var w = document.querySelector('#overlay'), x = w && /(\\d)\\/4/.exec(w.textContent), s = (AO.net.ws ? 'soket' + AO.net.ws.readyState : 'soketyok') + (AO.net.online ? ' oda' : '') + (AO.net.started ? ' BAŞLADI' : '') + (x ? ' ' + x[0] : ''); if (s !== eski) { eski = s; window.__IZ.push((( n - t0) / 1000).toFixed(1) + ' sn ' + s); } }, 100); document.querySelector('.tcard[data-q]').click()"); await sleep(4000); shot('12-hizli-katil');
        ok(await until('AO.net && AO.net.online && AO.net.started && AO.state() && AO.state().players', 150000), name + ': Hızlı Katıl çevrim içi maçı başlattı'); try { console.log('  aşamalar: ' + (await js('return window.__IZ')).join(' | ') + ' · gecikme (en çok, toplam ms) ' + (await js('return window.__GEC')).join(', ')); } catch (e) {} await sleep(3500); shot('13-cevrimici-masa'); }
      try { console.log('  bellek (MB): ' + execFileSync('sh', ['-c', 'ps -Ao rss,comm | grep -iE "WebContent|WebKit.GPU|App.app/App" | sort -rn | head -4 | awk \'{n=split($0,a,"/"); printf "%d %s | ", $1/1024, a[n]}\''], { encoding: 'utf8' })); } catch (e) {}
      try { console.log('  makine: ' + execFileSync('sh', ['-c', 'ps -Ao pcpu,rss,comm -r | head -7 | tr "\\n" "|"'], { encoding: 'utf8' }).slice(0, 600)); } catch (e) {} const g = await js('return window.__GUNLUK'); ok(g.length === 0, name + ': sayfa hatası yok', g.slice(0, 5).join(' | '));
      let kap = ''; try { kap = sim('get_app_container', d.udid, BUNDLE, 'data').trim(); } catch (e) {} if (kap) { const x = execFileSync('sh', ['-c', 'ls -d "' + kap + '"/Library/WebKit/* 2>/dev/null; xattr "' + kap + '/Library/WebKit" 2>/dev/null; find "' + kap + '/Library/WebKit" -iname "*localstorage*" | head -3'], { encoding: 'utf8' }); console.log('  depo:\n' + x.split(kap).join('…')); ok(/backup/i.test(x), name + ': oyun kayıtları yedekten çıkarılmış'); }
    } catch (e) { ok(false, name + ': beklenmeyen hata', e.message); shot('99-hata'); }
    try { sim('shutdown', d.udid); } catch (e) {}
  }
  console.log('SONUÇ ' + pass + ' geçti, ' + fail + ' kaldı'); process.exit(fail ? 1 : 0);
})();
