// Testler için sahte Google: herkese açık imza anahtarlarını sunan küçük bir HTTP sunucusu ve kimlik belgesi (ID token) üretici.
// Anahtarlar gerçek RSA anahtarıdır (her koşuda yeniden üretilir); belgeler RS256 ile gerçekten imzalanır. Gerçek Google'a hiçbir istek gitmez.
// Dosya adı bilerek "qa_" ile başlamıyor: run_all.sh bunu test sanmasın.
const crypto = require('crypto'), http = require('http');
function b64u(b) { return Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function newKey(kid) { const k = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); const jwk = k.publicKey.export({ format: 'jwk' }); jwk.kid = kid; jwk.alg = 'RS256'; jwk.use = 'sig'; return { kid, privateKey: k.privateKey, publicKey: k.publicKey, jwk }; }
function start(port) { // st.keys: sunulan anahtarlar; st.fail: true → 503; st.hits: istek sayısı
  const st = { keys: [newKey('anahtar-1')], hits: 0, fail: false, server: null };
  st.server = http.createServer((req, res) => { st.hits++; if (st.fail) { res.writeHead(503); res.end('kapali'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }); res.end(JSON.stringify({ keys: st.keys.map((k) => k.jwk) })); });
  return new Promise((r) => st.server.listen(port, '127.0.0.1', () => r(st)));
}
let seq = 0;
function newSub() { seq++; return '1' + String(Date.now()).slice(-9) + String(seq).padStart(4, '0') + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'); } // Google'ınki gibi 21 rakam
// token(key, { aud, nonce, sub, … }, { header, hmacKey, tamper }): imzalı belge. Varsayılanlar Google'ın belgelerindeki gibidir (iss, exp 1 saat, e-posta/ad/resim alanları).
function token(key, claims, opt) {
  opt = opt || {}; const now = Math.floor(Date.now() / 1000);
  const header = Object.assign({ alg: 'RS256', kid: key.kid, typ: 'JWT' }, opt.header || {});
  const payload = Object.assign({ iss: 'https://accounts.google.com', azp: 'android-istemci.apps.test', sub: newSub(), email: 'gizli.kisi@google-ornek.test', email_verified: true, name: 'Gizli Kişi Adı', picture: 'https://google-ornek.test/resim.png', given_name: 'Gizli', family_name: 'Kişi', iat: now, exp: now + 3600 }, claims || {});
  Object.keys(payload).forEach((k) => { if (payload[k] === undefined) delete payload[k]; });
  let input = b64u(JSON.stringify(header)) + '.' + b64u(JSON.stringify(payload)), sig;
  if (header.alg === 'none') sig = ''; else if (header.alg === 'HS256') sig = b64u(crypto.createHmac('sha256', opt.hmacKey || 'x').update(input).digest()); else sig = b64u(crypto.sign('RSA-SHA256', Buffer.from(input), key.privateKey));
  if (opt.tamper) { const p2 = Object.assign({}, payload, opt.tamper); input = b64u(JSON.stringify(header)) + '.' + b64u(JSON.stringify(p2)); } // imzadan sonra içerik değiştirilir
  return input + '.' + sig;
}
const keyOf = (sub) => crypto.createHash('sha256').update('google:' + sub).digest('hex');
module.exports = { start, token, newKey, newSub, keyOf, b64u };
