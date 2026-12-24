// Döngü yasal bağlantı kaydı (v10.23, K239) — 5651 sayılı Kanun m. 2/1-j ve m. 5/3: yer sağlayıcı trafik bilgisini bir yıl saklar.
// Yalnız BAGLANTI_KAYDI (klasör yolu) tanımlıysa çalışır: Türkiye'deki sunucuda kur.sh tanımlar; Render'da tanımsızdır, orada IP adresi diske yazılmaz.
// Oyunun öteki günlüklerine IP adresi yine yazılmaz; bu kayıt ayrı klasörde durur, her gece sunucu/bin/dongu-kayit tarafından kapatılıp yalnız yöneticinin
// okuyabildiği arşive taşınır (özet, zaman damgası, bir yıl sonra silme).
// Bir satır = bir JSON. Yazılanlar: IP adresi, kaynak ve hedef port, başlama ve bitiş zamanı (Türkiye saati), hizmet türü ve adresi, sonuç kodu, veri miktarı,
// doğrulanmış oyuncu kimliği. Yazılmayanlar: mesaj metni ve istek gövdesi, adresin "?" sonrası (anahtar taşıyabilir), başlıklar, hesap anahtarı, takma ad.
'use strict';
var fs = require('fs'), path = require('path');
var DIR = process.env.BAGLANTI_KAYDI || '';
var TR = 3 * 3600000, FLUSH_MS = parseInt(process.env.BAGLANTI_YAZ_MS, 10) || 1000, LIM = parseInt(process.env.BAGLANTI_SINIR, 10) || 3000, BUF_MAX = 200000;
var buf = [], busy = false, seq = 0, st = { day: '', n: 0, lost: 0, err: '', errAt: 0 }, perIp = {};
function iso(t) { return new Date(t + TR).toISOString().replace('Z', '+03:00'); }
function dayOf(t) { return new Date(t + TR).toISOString().slice(0, 10); }
function push(t, rec) { // t: kaydın hangi güne yazılacağı (bitiş anı)
  if (!DIR) return; var d = dayOf(t); if (st.day !== d) { st.day = d; st.n = 0; } st.n++;
  if (buf.length >= BUF_MAX) { st.lost++; return; } // disk uzun süre yazılamıyorsa bellek dolmasın
  buf.push([d, JSON.stringify(rec) + '\n']);
}
function group(list) { var g = {}; list.forEach(function (x) { (g[x[0]] = g[x[0]] || []).push(x[1]); }); return g; }
function fileOf(d) { return path.join(DIR, d + '.log'); }
function fail(e) { st.err = e.code || e.message; if (Date.now() - st.errAt > 600000) { st.errAt = Date.now(); console.log('BAĞLANTI KAYDI YAZILAMIYOR: ' + st.err); } }
function flush() { // saniyede bir, sırayla; yazılamayan satırlar atılmaz, sonraki turda yeniden denenir
  if (busy || !buf.length) return; busy = true;
  var take = buf; buf = []; var g = group(take), days = Object.keys(g), left = [];
  (function next(i) {
    if (i >= days.length) { busy = false; if (left.length) buf = left.concat(buf); else if (st.err) { st.err = ''; console.log('bağlantı kaydı yeniden yazılıyor'); } return; }
    fs.appendFile(fileOf(days[i]), g[days[i]].join(''), { mode: 384 }, function (e) { if (e) { fail(e); g[days[i]].forEach(function (l) { left.push([days[i], l]); }); } next(i + 1); }); // 384 = 0600
  })(0);
}
function flushSync() { if (!DIR || !buf.length) return; var g = group(buf); buf = []; Object.keys(g).forEach(function (d) { try { fs.appendFileSync(fileOf(d), g[d].join(''), { mode: 384 }); } catch (e) { fail(e); } }); }
function client(req) { // web sunucusu (Caddy) arkasında gerçek adresi ve portu Caddy bildirir; doğrudan bağlanan yalnız bu makinenin kendi denetimleridir
  var h = req.headers || {}, s = req.socket || {}, xf = String(h['x-forwarded-for'] || '').split(',')[0].trim();
  if (!xf) return { ip: s.remoteAddress || '', kp: s.remotePort || 0, hp: s.localPort || 0, own: /^(::1$|127\.|::ffff:127\.)/.test(s.remoteAddress || '') };
  return { ip: xf.slice(0, 60), kp: parseInt(h['x-baglanti-port'], 10) || 0, hp: h['x-forwarded-proto'] === 'http' ? 80 : 443, own: false };
}
function base(kind, c, t0, t1) { return { tur: kind, baslangic: iso(t0), bitis: iso(t1), ip: c.ip, kaynakPort: c.kp, hedefPort: c.hp }; }
function crowd(c, t0, t1, a, g) { // aynı adresten dakikada LIM satırdan fazlası (saldırı) tek satırda toplanır: disk dolup oyunu durdurmasın
  var m = Math.floor(t1 / 60000), k = perIp[c.ip]; if (!k || k.m !== m) { if (k) crowdOut(c.ip, k); k = perIp[c.ip] = { m: m, n: 0, x: 0 }; }
  if (++k.n <= LIM) return false;
  if (!k.x) { k.c = c; k.t0 = t0; k.a = 0; k.g = 0; } k.x++; k.t1 = t1; k.a += a; k.g += g; return true;
}
function crowdOut(ip, k) { delete perIp[ip]; if (!k.x) return; var r = base('toplu', k.c, k.t0, k.t1); r.istekSayisi = k.x; r.gelenBayt = k.a; r.gidenBayt = k.g; push(k.t1, r); }
function http(req, res) { // her HTTP isteği bitince bir satır
  if (!DIR) return; var c = client(req); if (c.own) return;
  var s = req.socket, t0 = Date.now(), w0 = s ? s.bytesWritten : 0, done = false;
  res.on('close', function () { if (done) return; done = true;
    var t1 = Date.now(), a = parseInt((req.headers || {})['content-length'], 10) || 0, g = s ? Math.max(0, s.bytesWritten - w0) : 0; if (crowd(c, t0, t1, a, g)) return;
    var r = base('http', c, t0, t1); r.istek = req.method + ' ' + String(req.url || '/').split('?')[0].slice(0, 300); r.sonuc = res.statusCode; r.gelenBayt = a; r.gidenBayt = g; if (req._oyuncu) r.oyuncu = req._oyuncu;
    push(t1, r); });
}
// Hesabı doğrulanmış isteklerde oyuncu kimliği (accounts.js, yanıt başarılıysa çağırır). Kimlik istemciden geldiği için yalnız anahtarı denetleyen uçlarda yazılır.
var AUTHED = /^\/api\/(me|bonus|buy|result|tutorial|skinuse|recovery\/(get|rotate)|parent|eposta\/(bagla|kaldir)|google\/(bagla|kaldir)|iap\/(sync|mine)|social\/.+|dm\/.+|ads\/(status|start|claim))$/;
function who(req, url, body, out) {
  if (!DIR || !req) return; var id = url === '/api/guest' || url === '/api/recover' || url === '/api/eposta/giris' /* v10.24 */ || url === '/api/google/giris' /* v10.25 */ ? out && out.id : AUTHED.test(url) ? body && body.id : '';
  if (typeof id === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(id)) req._oyuncu = id;
}
function socket(ws, req, idOf) { // canlı bağlantı: açılınca ve kapanınca birer satır (makine aniden kapansa da başlangıç kaydı kalır). idOf(): doğrulanmış oyuncu kimliği ya da ''
  if (!DIR || !req) return; var c = client(req); if (c.own) return;
  var s = req.socket, t0 = Date.now(), r0 = s ? s.bytesRead : 0, w0 = s ? s.bytesWritten : 0, no = t0.toString(36) + '-' + (++seq), id = '', done = false;
  var look = function () { try { id = idOf() || id; } catch (e) {} };
  if (!crowd(c, t0, t0, 0, 0)) { var o = base('canli-acildi', c, t0, t0); delete o.bitis; o.no = no; push(t0, o); }
  ws.on('message', function () { if (!id) setImmediate(function () { setTimeout(look, 250); }); }); // hesap doğrulaması mesajdan sonra tamamlanır
  ws.on('close', function () { if (done) return; done = true; look(); var t1 = Date.now(), r = base('canli', c, t0, t1); r.no = no; r.gelenBayt = s ? Math.max(0, s.bytesRead - r0) : 0; r.gidenBayt = s ? Math.max(0, s.bytesWritten - w0) : 0; if (id) r.oyuncu = id; push(t1, r); });
}
function durum() { return !DIR ? 'kapalı' : st.err ? 'YAZILAMIYOR (' + st.err + ')' : 'açık' + (st.lost ? ' (' + st.lost + ' satır yazılamadı)' : ''); } // herkese açık /durum sayfasında: sayı ve adres yok
if (DIR) {
  setInterval(flush, FLUSH_MS).unref(); setInterval(function () { var m = Math.floor(Date.now() / 60000); Object.keys(perIp).forEach(function (ip) { if (perIp[ip].m < m) crowdOut(ip, perIp[ip]); }); }, 5000).unref();
  process.on('exit', function () { Object.keys(perIp).forEach(function (ip) { crowdOut(ip, perIp[ip]); }); flushSync(); });
}
module.exports = { http: http, who: who, socket: socket, durum: durum, _flush: flush };
