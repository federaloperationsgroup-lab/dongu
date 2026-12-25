// Apple'ın inceleme ekibinin izleyeceği yol (GitHub'daki yurt dışı Mac'te): node canli.js <App.app> <çıktı klasörü> "iPhone 17 Pro Max"
// Paket mağazadakiyle aynı ayarlarla derlenir: oyun CANLI sunucuya (https://dongu.app) bağlanır, telefon İngilizcedir. Misafir hesabı açılır, bot masası oynanır;
// sonunda hesap oyunun kendi "Hesabımı sil" penceresinden silinir. Hızlı Katıl'a basılmaz (gerçek oyuncunun masasına oturulmaz). Oyuncu kimliği yazdırılmaz.
const http = require('http'), fs = require('fs'), path = require('path'); const { execFileSync, spawn } = require('child_process');
const [, , APP, OUT, AD] = process.argv; const BUNDLE = 'app.dongu.okey';
const q = [], wait = {}; let seq = 0, acilis = 0;
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', '*'); if (req.method === 'OPTIONS') return res.end();
  if (req.url === '/al') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(q.shift() || {})); }
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { res.end('ok'); if (req.url === '/basla') { acilis++; return console.log('  sayfa açıldı (' + acilis + '. kez) ' + new Date().toISOString().slice(11, 19)); } try { const o = JSON.parse(b), w = wait[o.id]; if (w) { delete wait[o.id]; w(o); } } catch (e) {} });
}).listen(9777);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (code, ms) => new Promise((res, rej) => { const id = ++seq; wait[id] = (o) => (o.ok ? res(o.v) : rej(new Error(o.v))); q.push({ id, js: code }); setTimeout(() => { if (wait[id]) { delete wait[id]; rej(new Error('zaman aşımı: ' + code.slice(0, 70))); } }, ms || 30000); });
const until = async (cond, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 30000)) { try { if (await js('return !!(' + cond + ')', 6000)) return true; } catch (e) {} await sleep(400); } return false; };
const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000 });
let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined && x !== '' ? ' :: ' + String(x).slice(0, 700) : '')); return c; };
const kart = () => js("var c = document.querySelector('#overlay .card') || document.querySelector('#screen'); return c ? c.innerText.replace(/\\s+/g, ' ').slice(0, 420) : ''");
(async () => {
  const dev = JSON.parse(sim('list', 'devices', 'available', '-j')).devices, all = []; Object.keys(dev).forEach((rt) => dev[rt].forEach((d) => all.push(Object.assign({ rt: rt.split('.').pop() }, d))));
  let d = null; for (const ad of AD.split('|')) { d = d || all.filter((x) => x.name.startsWith(ad)).sort((a, b) => (a.rt < b.rt ? 1 : -1))[0]; } // 'iPhone 18 Pro Max|iPhone 18 Pro': bulunan ilk ad, en yeni iOS if (!d) { console.log('FAIL ' + AD + " bu Mac'te yok: " + [...new Set(all.map((x) => x.name + ' ' + x.rt))].join(', ')); process.exit(1); }
  let gunlukSon = null; const dir = path.join(OUT, 'canli-' + d.name.replace(/[^\w]+/g, '-')); fs.mkdirSync(dir, { recursive: true }); let hesap = false;
  const shot = (n) => { try { sim('io', d.udid, 'screenshot', '--type=png', path.join(dir, n + '.png')); } catch (e) { console.log('  görüntü alınamadı ' + n); } };
  const sil = async () => { // hesabı oyunun kendi penceresinden sil
    await js("DonguApp.overlay(null); AO.showLobby(); AO.help('settings')"); await sleep(1500); await js("document.querySelectorAll('#overlay code').forEach(function (c) { c.textContent = '…'; }); return 1"); shot('10-ayarlar'); ok(await until("document.querySelector('#sDelete')", 9000), 'ayarlarda hesap silme düğmesi var');
    await js("document.querySelector('#sDelete').click()"); ok(await until("document.querySelector('#delYes')", 9000), 'silme penceresi açıldı'); await js("document.querySelectorAll('#overlay code').forEach(function (c) { c.textContent = '…'; }); return 1"); await sleep(600); shot('11-hesap-silme'); // oyuncu kimliği görüntüye girmez
    await js("document.querySelector('#delYes').click()"); if (ok(await until("document.querySelector('#delDone')", 30000), 'hesap silindi (canlı sunucu onayladı)', await kart())) hesap = false; await sleep(500); shot('12-silindi');
  };
  try {
    console.log('=== ' + d.name + ' (' + d.rt + '), canlı sunucu, İngilizce telefon');
    if (d.state !== 'Booted') sim('boot', d.udid); sim('bootstatus', d.udid, '-b'); try { sim('spawn', d.udid, 'defaults', 'write', 'NSGlobalDomain', 'AppleLanguages', '-array', 'en-US'); sim('spawn', d.udid, 'defaults', 'write', 'NSGlobalDomain', 'AppleLocale', 'en_US'); } catch (e) {}
    const gunluk = (sure, kosul) => { try { return execFileSync('xcrun', ['simctl', 'spawn', d.udid, 'log', 'show', '--last', sure, '--style', 'compact', '--predicate', kosul], { encoding: 'utf8', maxBuffer: 6e7, timeout: 200000 }).split('\n').filter((l) => /^\d{4}-/.test(l)); } catch (e) { return ['okunamadı ' + String(e.message).slice(0, 80)]; } };
    gunlukSon = () => gunluk('14m', '(process == "App" OR process BEGINSWITH "com.apple.WebKit") AND (eventMessage CONTAINS "gpuProcessExited" OR eventMessage CONTAINS "GPUProcessConnection::didClose" OR eventMessage CONTAINS "processDidTerminate" OR eventMessage CONTAINS "didBecomeUnresponsive" OR eventMessage CONTAINS[c] "exceeded memory" OR eventMessage CONTAINS "GPU Timeout")');
    await sleep(15000); console.log('  oyun kurulmadan önce, makinenin kendi ekran hatası (1 dk): ' + gunluk('1m', 'eventMessage CONTAINS "IOSurfaceQueryTransactionList"').length + ' satır'); // sıfırdan büyükse sorun makinenin sanal ekran kartında, oyunda değil
    sim('install', d.udid, APP); const av = spawn('xcrun', ['simctl', 'io', d.udid, 'recordVideo', '--codec=h264', '--force', path.join(dir, 'acilis.mp4')], { stdio: 'ignore' }); await sleep(3000); const ta = Date.now(); sim('launch', d.udid, BUNDLE);
    ok(await until("document.querySelector('#gGuest')", 180000), 'giriş ekranı açıldı', ((Date.now() - ta) / 1000).toFixed(1) + ' sn'); await sleep(1500); shot('01-giris');
    const i = await js("return { dil: document.documentElement.lang, w: innerWidth, h: innerHeight, kaynak: location.origin, surum: (document.body.innerText.match(/v\\d+\\.\\d+/) || [''])[0] }"); ok(i.dil === 'en' && i.kaynak === 'capacitor://localhost', 'İngilizce telefonda oyun İngilizce açılıyor', JSON.stringify(i));
    await js("document.querySelector('#gGuest').click()"); ok(await until("document.querySelector('#cAdult')", 15000), 'onay penceresi', await kart()); await sleep(600); shot('02-onay');
    await js("document.querySelector('#cAdult').click(); document.querySelector('#cGo').click()"); const t1 = Date.now(); ok(await until("document.querySelector('#wPlay')", 45000), 'karşılama', ((Date.now() - t1) / 1000).toFixed(1) + ' sn'); hesap = await js('return !!(AO.acc && AO.acc.auth && AO.acc.on)'); ok(hesap, 'canlı sunucuda misafir hesabı açıldı'); await sleep(1500); shot('03-karsilama');
    await js("document.querySelector('#wPlay').click()"); ok(await until("document.querySelector('#lbPlay')", 20000), 'lobi'); await sleep(6000); shot('04-lobi'); av.kill('SIGINT');
    ok(await until("AO.soc && AO.soc.ws && AO.soc.ws.readyState === 1 && /^wss:\\/\\/dongu\\.app/.test(AO.soc.ws.url)", 20000), 'canlı bağlantı açık (wss://dongu.app)');
    ok(await js("return await new Promise(function (r) { AO.api('/api/me', AO.accBody(), function (e, p) { r(!e && !!p); }); })"), 'sunucu hesabı tanıyor');
    console.log('  pano: ' + JSON.stringify(await js("return { guvenli: window.isSecureContext, api: !!(navigator.clipboard && navigator.clipboard.writeText), eski: document.queryCommandSupported('copy') }")));
    ok(await until('AO.sounds()[0] === AO.sounds()[1]', 30000), 'sesler', (await js('return AO.sounds()')).join('/'));
    await js("DonguApp.overlay(null); AO.showStore('altin')"); await sleep(6000); shot('05-magaza'); const m = await kart(); console.log('  mağaza: ' + m); ok(/[\$₺]\s?\d|\d\s?(TL|USD)/.test(m), "mağaza fiyatları Apple'dan geldi");
    await js("DonguApp.overlay(null); AO.showLobby(); AO.tables(AO.rooms[0])"); await sleep(2500); shot('06-masalar'); console.log('  masalar: ' + (await kart()));
    await js("document.querySelector('.tcard.bot').click()"); ok(await until("document.querySelector('#btnStart')", 30000), 'bot masası'); await sleep(1500); shot('07-gorev');
    // 25 Aralık 2026: masa açılırken bir kez bütünüyle beyaz görüntü alındı (iPad'in siyah kenarları da beyazdı) → bu bölüm videoya çekilir, sayfanın takılması ve süreçler ölçülür
    const sur = () => { try { return execFileSync('sh', ['-c', "ps -Ao pid,rss,comm | grep -E 'WebContent|WebKit.GPU|App.app/App$|SimRenderServer|backboardd' | grep -v grep | awk '{n=split($0,a,\"/\"); printf \"%s:%d MB:%s | \", $1, $2/1024, a[n]}'"], { encoding: 'utf8' }); } catch (e) { return ''; } };
    console.log('  süreçler önce: ' + sur()); await js("window.__NB = []; var son = performance.now(), t0 = son; setInterval(function () { var n = performance.now(), g = n - son; son = n; if (g > 700) window.__NB.push(((n - t0) / 1000).toFixed(1) + ' sn: ' + Math.round(g) + ' ms'); }, 100); return 1");
    const vid = spawn('xcrun', ['simctl', 'io', d.udid, 'recordVideo', '--codec=h264', '--force', path.join(dir, 'masa.mp4')], { stdio: 'ignore' }); await sleep(4000);
    await js("document.querySelector('#btnStart').click()"); await sleep(4500); shot('08-masa'); await sleep(6000); shot('08b-masa'); await sleep(6000); shot('08c-masa');
    console.log('  süreçler sonra: ' + sur()); try { const nb = await js('return window.__NB', 60000); console.log('  sayfa takılmaları: ' + (nb.join(' · ') || 'yok') + ' · toplam ' + (nb.reduce((t, x) => t + parseInt(x.split(': ')[1]), 0) / 1000).toFixed(1) + ' sn'); /* karakter tuvalleri işlemciye alınmadan önce bu bölüm 40-110 sn uzuyordu */ } catch (e) { console.log('  sayfa 60 sn cevap vermedi'); } vid.kill('SIGINT'); await sleep(5000);
    try { fs.writeFileSync(path.join(OUT, 'masa-gunluk.txt'), execFileSync('sh', ['-c', 'xcrun simctl spawn ' + d.udid + ' log show --last 2m --style compact --predicate \'(messageType == error OR messageType == fault) AND (process BEGINSWITH "com.apple.WebKit" OR process == "App" OR process == "backboardd" OR process == "SpringBoard" OR process == "runningboardd")\' | tail -600'], { encoding: 'utf8', maxBuffer: 4e7, timeout: 200000 })); } catch (e) { console.log('  cihaz günlüğü alınamadı'); }
    for (let k = 0; k < 8; k++) { await js("var g = AO.state(); if (g && g.cp === 0) { if (g.phase === 'pickup') { var d = document.querySelector('#btnDraw'); d && !d.disabled && d.click(); } else if (g.phase === 'play') { var h = g.players[0].hand; if (window.AO.discard) AO.discard(h[h.length - 1].id); } } return 1"); await sleep(1500); }
    shot('09-masa-sonra'); ok(await js("return !!(AO.state() && AO.state().players && AO.state().players[0].hand.length >= 13)"), 'el oynanıyor');
    const g = await js('return window.__GUNLUK'); ok(g.length === 0, 'sayfa hatası yok', g.slice(0, 5).join(' | ')); ok(acilis === 1, 'sayfa düşmedi', acilis + ' açılış');
    await js("DonguApp.overlay(null); AO.help('settings')"); await sleep(1200); await js("document.querySelector('#sMenu').click()"); await until("document.querySelector('#lvYes')", 6000); await js("var b = document.querySelector('#lvYes'); if (b) b.click(); return 1"); await sleep(2500);
    await js("AO.help('settings')"); await sleep(900); await js("document.querySelector('#helpClose').click()"); await sleep(1500); const lb = await js("return { ekran: AO.app.state, mac: !!AO.state(), lobi: !!document.querySelector('#lbPlay') }"); ok(lb.ekran === 'LOBBY' && !lb.mac && lb.lobi, 'maçtan çıkınca lobide kalıyor (maç arkada sürmüyor)', JSON.stringify(lb));
    await sil(); await js("setTimeout(function () { document.querySelector('#delDone').click(); }, 60); return 1"); await sleep(5000); ok(await until("document.querySelector('#gGuest')", 60000), 'silince giriş ekranına dönüyor'); shot('13-yeniden-giris');
  } catch (e) { ok(false, 'beklenmeyen hata', e.message); shot('99-hata'); try { if (hesap) await sil(); } catch (x) { console.log('  hesap silinemedi: ' + x.message); } }
  try { const l = JSON.parse(JSON.stringify(gunlukSon ? gunlukSon() : [])); console.log('  WebKit süreç olayları: ' + (l.length ? '\n    ' + l.slice(0, 14).map((x) => x.slice(11, 250)).join('\n    ') : 'yok')); } catch (e) {}
  if (hesap) console.log('UYARI deneme hesabı canlı sunucuda kaldı');
  console.log('SONUÇ ' + pass + ' geçti, ' + fail + ' kaldı'); try { sim('shutdown', d.udid); } catch (e) {} process.exit(fail ? 1 : 0);
})();
