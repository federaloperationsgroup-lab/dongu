// Dokunma denemesinin köprüsü (GitHub'daki Mac'te çalışır, mağaza paketine girmez): node kopru.js <çıktı klasörü>
// Oyun sayfası 9777'den komut alır (kanal.js). Dokunma testi (dokunma/DonguDokunma.swift) 9778'den sayfaya soru sorar, ekran görüntüsü ister.
const http = require('http'), fs = require('fs'), path = require('path'); const { execFile } = require('child_process');
const OUT = process.argv[2] || 'out'; fs.mkdirSync(OUT, { recursive: true }); let q = [], seq = 0; const wait = {};
const govde = (req, f) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => f(b)); };
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', '*'); if (req.method === 'OPTIONS') return res.end();
  if (req.url === '/al') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(q.shift() || {})); }
  govde(req, (b) => { res.end('ok'); if (req.url === '/basla') return console.log(new Date().toISOString().slice(11, 19) + ' sayfa açıldı'); try { const o = JSON.parse(b), w = wait[o.id]; if (w) { delete wait[o.id]; w(o); } } catch (e) {} });
}).listen(9777);
const js = (code, ms) => new Promise((res, rej) => { const id = ++seq; wait[id] = (o) => (o.ok ? res(o.v) : rej(new Error(o.v))); q.push({ id, js: code }); setTimeout(() => { if (wait[id]) { delete wait[id]; q = q.filter((x) => x.id !== id); rej(new Error('sayfa ' + ms / 1000 + ' sn cevap vermedi')); } }, ms); });
http.createServer((req, res) => govde(req, async (b) => {
  const son = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  if (req.url === '/js') { try { const v = await js(b, 20000); son({ ok: true, v: v === undefined ? null : v }); } catch (e) { son({ ok: false, v: e.message }); } return; }
  if (req.url === '/resim') return execFile('xcrun', ['simctl', 'io', 'booted', 'screenshot', '--type=png', path.join(OUT, b.replace(/[^\w-]/g, '') + '.png')], { timeout: 60000 }, (e) => son({ ok: !e, v: e ? String(e.message).slice(0, 200) : '' }));
  if (req.url === '/yaz') { console.log(new Date().toISOString().slice(11, 19) + ' ' + b); return son({ ok: true, v: '' }); }
  res.statusCode = 404; res.end();
})).listen(9778); console.log('köprü hazır');
