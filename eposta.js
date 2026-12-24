// Döngü — e-posta gönderimi (v10.24, K274): e-posta ile girişin 6 haneli kodları. Ek paket yok (net + tls).
// Yalnız EPOSTA_GONDEREN tanımlıysa açıktır; tanımsızken hiçbir bağlantı kurulmaz ve "E-posta ile Giriş" düğmesi oyunda görünmez.
// Ayarlar (kendi sunucumuzda: sudo dongu-ayar …):
//   EPOSTA_GONDEREN   gönderen adres (zorunlu; şirket e-postasının alan adında bir adres)
//   EPOSTA_SUNUCU     posta sunucusu (varsayılan smtp-relay.gmail.com: Google Workspace posta aktarma hizmeti; sunucunun IP adresiyle tanınır)
//   EPOSTA_PORT       587 (varsayılan)
//   EPOSTA_KULLANICI, EPOSTA_SIFRE   isteğe bağlı SMTP girişi (IP ile tanıma kullanılmıyorsa)
//   EPOSTA_AD         görünen gönderen adı (varsayılan "Döngü Americano Okey")
//   EPOSTA_HELO       sunucunun kendini tanıttığı ad (varsayılan CANON_HOST ya da dongu.app; Google "localhost" gibi genel adlar yerine alan adını önerir)
//   EPOSTA_IPV6=1     bağlantıda IPv6'ya izin ver (varsayılan yalnız IPv4: posta aktarma hizmetine tanıtılan adres sunucunun IPv4 adresidir;
//                     sunucu IPv6 ile çıkarsa Google onu tanımaz ve iletiyi reddeder)
//   EPOSTA_GUN_SINIR  24 saatte en çok kaç ileti (varsayılan 5000; Google'ın kullanıcı başına günlük sınırı 10.000). Dolunca ileti gönderilmez, /durum'da yazar.
//   EPOSTA_TLS=0      yalnız otomatik test: şifrelemesiz bağlantı
// Alıcı adresi ve kod hiçbir kayda yazılmaz; hata iletilerindeki adresler "[adres]" ile değiştirilir.
var net = require('net'), tls = require('tls'), crypto = require('crypto');
var FROM = String(process.env.EPOSTA_GONDEREN || '').trim(), HOST = String(process.env.EPOSTA_SUNUCU || 'smtp-relay.gmail.com').trim(), PORT = parseInt(process.env.EPOSTA_PORT) || 587;
var USER = process.env.EPOSTA_KULLANICI || '', PASS = process.env.EPOSTA_SIFRE || '', NAME = process.env.EPOSTA_AD || 'Döngü Americano Okey';
var HELO = String(process.env.EPOSTA_HELO || process.env.CANON_HOST || 'dongu.app').trim(), USE_TLS = process.env.EPOSTA_TLS !== '0', TIMEOUT = parseInt(process.env.EPOSTA_SURE_MS) || 15000;
var FAMILY = process.env.EPOSTA_IPV6 === '1' ? 0 : 4, DAY_MAX = parseInt(process.env.EPOSTA_GUN_SINIR) || 5000, day = { at: 0, n: 0 };
var stat = { ok: 0, fail: 0, lastOk: 0, lastFail: 0, lastErr: '' };

function enabled() { return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(FROM); }
function b64(s) { return Buffer.from(String(s), 'utf8').toString('base64'); }
function hdr(s) { return /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?='; }
function scrub(s) { return String(s || '').replace(/[^\s<>"',;:]+@[^\s<>"',;:]+/g, '[adres]').replace(/[\r\n]+/g, ' ').slice(0, 200); }

function message(to, subject, text) {
  var dom = FROM.split('@')[1], body = b64(text).replace(/(.{76})/g, '$1\r\n');
  return ['From: ' + hdr(NAME) + ' <' + FROM + '>', 'To: <' + to + '>', 'Subject: ' + hdr(subject), 'Date: ' + new Date().toUTCString().replace('GMT', '+0000'),
    'Message-ID: <' + crypto.randomBytes(12).toString('hex') + '@' + dom + '>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64', 'Auto-Submitted: auto-generated', '', body].join('\r\n');
}

// send(alıcı, konu, metin, cb): tek ileti, tek bağlantı. cb(null) ya da cb(Error); hata iletisi adres içermez.
function send(to, subject, text, cb) {
  if (!enabled()) return cb(new Error('e-posta gönderimi kapalı'));
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(String(to || ''))) return cb(new Error('alıcı adresi geçersiz'));
  var t = Date.now(); if (t - day.at > 86400000) day = { at: t, n: 0 }; // günlük üst sınır: kötüye kullanım posta hizmetinin kotasını ve itibarını tüketmesin
  if (day.n >= DAY_MAX) { stat.fail++; stat.lastFail = t; stat.lastErr = 'günlük gönderim sınırı doldu (' + DAY_MAX + ')'; return cb(new Error(stat.lastErr)); }
  day.n++;
  var done = false, sock = null, buf = '', lines = [], expect = null, timer = null;
  var fin = function (e) {
    if (done) return; done = true; clearTimeout(timer);
    try { if (sock) sock.destroy(); } catch (x) {}
    if (e) { stat.fail++; stat.lastFail = Date.now(); stat.lastErr = scrub(e.message); cb(new Error(stat.lastErr)); }
    else { stat.ok++; stat.lastOk = Date.now(); cb(null); }
  };
  var onData = function (d) {
    buf += d.toString('utf8'); var i;
    while ((i = buf.indexOf('\n')) >= 0) {
      var line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); lines.push(line);
      if (/^\d{3}( |$)/.test(line)) { var code = parseInt(line.slice(0, 3), 10), all = lines, h = expect; lines = []; expect = null; if (h) h(code, all); } // "250-…" satırları sürer, "250 …" yanıtı bitirir
    }
  };
  var cmd = function (line, want, next) {
    expect = function (code, all) { if (want.indexOf(code) < 0) return fin(new Error('SMTP ' + code + ' ' + String(all[all.length - 1] || '').slice(4))); try { next(all); } catch (ex) { fin(ex); } };
    if (line != null) { try { sock.write(line + '\r\n'); } catch (ex) { fin(ex); } }
  };
  var deliver = function () {
    var body = function () {
      cmd('MAIL FROM:<' + FROM + '>', [250], function () { cmd('RCPT TO:<' + to + '>', [250, 251], function () { cmd('DATA', [354], function () {
        cmd(message(to, subject, text) + '\r\n.', [250], function () { try { sock.write('QUIT\r\n'); } catch (ex) {} fin(null); }); }); }); });
    };
    if (USER) cmd('AUTH PLAIN ' + b64('\0' + USER + '\0' + PASS), [235], body); else body();
  };
  timer = setTimeout(function () { fin(new Error('posta sunucusu yanıt vermedi')); }, TIMEOUT);
  try { sock = net.connect({ port: PORT, host: HOST, family: FAMILY }); } catch (ex) { return fin(ex); }
  sock.on('data', onData); sock.on('error', fin); sock.on('close', function () { fin(new Error('posta sunucusu bağlantıyı kapattı')); });
  cmd(null, [220], function () {
    cmd('EHLO ' + HELO, [250], function (caps) {
      if (!USE_TLS) return deliver();
      if (!caps.some(function (c) { return /STARTTLS/i.test(c); })) return fin(new Error('posta sunucusu şifreli bağlantı sunmuyor'));
      cmd('STARTTLS', [220], function () {
        var plain = sock; plain.removeAllListeners('data'); plain.removeAllListeners('close'); buf = ''; lines = [];
        sock = tls.connect({ socket: plain, servername: HOST }, function () { cmd('EHLO ' + HELO, [250], deliver); });
        sock.on('data', onData); sock.on('error', fin); sock.on('close', function () { fin(new Error('posta sunucusu bağlantıyı kapattı')); });
      });
    });
  });
}

function durum() { // /durum özeti (adres yok)
  if (!enabled()) return 'E-posta ile giriş: kapalı (gönderen adres tanımlı değil).';
  return 'E-posta ile giriş: açık · gönderilen ' + stat.ok + ', gönderilemeyen ' + stat.fail + (stat.lastErr && stat.lastFail >= stat.lastOk ? ' · son hata: ' + stat.lastErr : '') + '.';
}

module.exports = { enabled: enabled, send: send, durum: durum, _scrub: scrub, _message: message };
