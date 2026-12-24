// Döngü — Google ile giriş (v10.25, K276): Google'ın verdiği kimlik belgesinin (ID token) sunucuda doğrulanması.
// Yalnız GOOGLE_GIRIS_ID tanımlıysa açıktır (Google Cloud'daki "Web application" istemci kimliği; kendi sunucumuzda: sudo dongu-ayar GOOGLE_GIRIS_ID).
// Tanımsızken hiçbir bağlantı kurulmaz ve oyunda "Google ile Giriş" düğmesi görünmez.
// Doğrulama Google'ın önerdiği gibi genel amaçlı bir JWT kitaplığıyla yapılır (jose; kendi bağımlılığı yok). Kitaplık yüklenemezse Google ile giriş
// kapalı kalır ama sunucu açılır (/durum nedenini yazar). Kitaplık yalnız ES modülü olarak yayımlanır: import() ile yüklenir (require() ile yükleme
// Node'un yalnız yeni sürümlerinde çalışır). İstemci kimliği tanımlı olmasa da yüklenir ki ayar yapılmadan önce /durum sayfasından "kitaplık hazır"
// diye görülebilsin; yüklemek ağ bağlantısı kurmaz. Sunucu dinlemeye başlamadan önce yüklemenin bitmesini bekler (ready; en çok 3 saniye).
// Google'a oyuncu verisi gönderilmez: yalnız Google'ın herkese açık imza anahtarları indirilir (GOOGLE_ANAHTAR_URL; varsayılan Google'ın adresi).
// Denetlenenler (Google'ın "Verify the Google ID token on your server side" sayfası): imza (yalnız RS256, Google'ın anahtarlarıyla), aud = istemci kimliğimiz,
// iss = accounts.google.com | https://accounts.google.com, exp. Ek olarak: belgedeki nonce bizim verdiğimiz tek kullanımlık değer olmalı (accounts.js denetler).
// Belgedeki e-posta, ad ve resim okunmaz, saklanmaz, hiçbir kayda yazılmaz. Yalnız "sub" (Google'ın hesabı tanıtan numarası) kullanılır ve bu modülden
// dışarı yalnız özeti (SHA-256) çıkar; hesap kaydında o özet durur.
'use strict';
var crypto = require('crypto');
var CLIENT_ID = String(process.env.GOOGLE_GIRIS_ID || '').trim();
var KEYS_URL = String(process.env.GOOGLE_ANAHTAR_URL || 'https://www.googleapis.com/oauth2/v3/certs').trim();
var ISSUERS = ['accounts.google.com', 'https://accounts.google.com'], MAX_LEN = 8192;
var jose = null, loadErr = '', loading = true, waiters = [], keys = null, stat = { ok: 0, fail: 0, lastFail: 0, lastOk: 0, lastErr: '' };
function settle(e) { // yükleme bitti (başarılı ya da değil); bekleyenlere haber verilir
  if (e) { jose = null; keys = null; loadErr = String(e && (e.code || e.message) || 'yüklenemedi').replace(/[^\w .:-]/g, ' ').slice(0, 60); console.log('Google ile giriş kapalı: doğrulama kitaplığı (jose) yüklenemedi: ' + loadErr); }
  loading = false; var w = waiters; waiters = []; w.forEach(function (f) { try { f(); } catch (x) {} });
}
try {
  import('jose').then(function (m) {
    try {
      if (!m || typeof m.jwtVerify !== 'function' || typeof m.createRemoteJWKSet !== 'function') throw new Error('kitaplık beklenen işlevleri vermiyor');
      if (!(globalThis.crypto && globalThis.crypto.subtle)) throw new Error('Node 20 ya da üzeri gerekli'); // kitaplık Node'un yerleşik WebCrypto'sunu kullanır
      if (CLIENT_ID) keys = m.createRemoteJWKSet(new URL(KEYS_URL), { timeoutDuration: 5000, cooldownDuration: parseInt(process.env.GOOGLE_ANAHTAR_BEKLE_MS) || 30000, cacheMaxAge: 1800000 }); // anahtarlar ilk girişte indirilir; 30 dakikada bir, bilinmeyen anahtar numarasında en çok 30 saniyede bir yenilenir
      jose = m; settle();
    } catch (e) { settle(e); }
  }, function (e) { settle(e || new Error('yüklenemedi')); });
} catch (e) { settle(e); }
// ready(cb): kitaplığın yüklenmesi bitince (ya da 3 saniye sonra) cb çağrılır; sunucu ondan sonra dinlemeye başlar (ilk istekte "Google açık mı" yanıtı kesin olsun).
function ready(cb) { if (!loading) return cb(); var done = false, once = function () { if (done) return; done = true; clearTimeout(t); cb(); }, t = setTimeout(once, 3000); waiters.push(once); }
function enabled() { return !!(CLIENT_ID && jose && keys); }
function clientId() { return enabled() ? CLIENT_ID : ''; }
function keyOf(sub) { return crypto.createHash('sha256').update('google:' + sub).digest('hex'); }
// Geçici (bizim ya da Google'ın tarafında) sorun mu, yoksa belgenin kendisi mi geçersiz?
function temporary(e) { var c = e && e.code; return c === 'ERR_JWKS_TIMEOUT' || c === 'ERR_JOSE_GENERIC' || c === 'ERR_JWKS_INVALID' || (e && e.name === 'TypeError') || c === 'ECONNREFUSED' || c === 'ENOTFOUND' || c === 'ETIMEDOUT'; }
function why(e) { var c = String(e && e.code || e && e.name || 'hata'); if (c === 'ERR_JWT_CLAIM_VALIDATION_FAILED' && e.claim) c += ' (' + String(e.claim).slice(0, 12) + ')'; return c.slice(0, 60); } // belge içeriği yazılmaz

// verify(idToken, cb): cb(Error) ya da cb(null, { key, nonce }). key: hesabı tanıtan numaranın özeti; nonce: belgedeki tek kullanımlık değer ('' olabilir).
function verify(idToken, cb) {
  if (!enabled()) return cb(new Error('Google ile giriş şu an kapalı.'));
  var bad = function (e, temp) { stat.fail++; stat.lastFail = Date.now(); stat.lastErr = why(e); console.log('google girişi doğrulanamadı: ' + stat.lastErr);
    cb(new Error(temp ? 'Google ile giriş şu an doğrulanamıyor; biraz sonra yeniden dene.' : 'Google girişi doğrulanamadı; yeniden dene.')); };
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > MAX_LEN || idToken.split('.').length !== 3) return bad({ code: 'bicim' }, false);
  jose.jwtVerify(idToken, keys, { issuer: ISSUERS, audience: CLIENT_ID, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat'], clockTolerance: 30 }).then(function (r) {
    var p = r && r.payload || {}, sub = p.sub;
    if (typeof sub !== 'string' || !sub || sub.length > 255 || !/^[\x21-\x7e]+$/.test(sub)) return bad({ code: 'sub' }, false);
    stat.ok++; stat.lastOk = Date.now();
    cb(null, { key: keyOf(sub), nonce: typeof p.nonce === 'string' ? p.nonce : '' });
  }, function (e) { bad(e, temporary(e)); });
}
function durum() { // /durum özeti (kimlik ve belge içeriği yok)
  var lib = 'doğrulama kitaplığı ' + (jose ? 'hazır' : loading ? 'yükleniyor' : 'yüklenemedi: ' + loadErr);
  if (!CLIENT_ID) return 'Google ile giriş: kapalı (istemci kimliği tanımlı değil; ' + lib + ').';
  if (!enabled()) return 'Google ile giriş: kapalı (' + lib + ').';
  return 'Google ile giriş: açık · doğrulanan ' + stat.ok + ', reddedilen ' + stat.fail + (stat.lastErr && stat.lastFail >= stat.lastOk ? ' · son ret: ' + stat.lastErr : '') + '.';
}
module.exports = { enabled: enabled, clientId: clientId, verify: verify, durum: durum, ready: ready, _keyOf: keyOf };
