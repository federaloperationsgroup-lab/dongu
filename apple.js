// Döngü — App Store imza doğrulaması. v10.27 (25 Aralık 2026).
// App Store her satın alma kaydını ve bildirimi kendi anahtarıyla imzalar (JWS; başlığındaki x5c alanında üç sertifika: imzalayan → ara → kök).
// Sunucu bu imzayı KENDİSİ denetler: Apple'a istek atılmaz, Apple'dan anahtar dosyası gerekmez, oyuncu verisi hiçbir yere gitmez.
// Denetim, Apple'ın kendi kitaplığıyla aynı kurallara dayanır (github.com/apple/app-store-server-library-node, jws_verification.ts; çevrim dışı kip):
//   zincir üç sertifikadır · kök, Apple Root CA - G3'tür (SHA-256 parmak izi; support.apple.com/149945) · ara sertifikayı kök, imzalayanı ara imzalamıştır ·
//   ara sertifika CA'dır · iki sertifikada Apple'ın kendi işaretleri (OID) vardır · üçü de imza anında geçerlidir · imza ES256'dır.
// Süre denetimi bugüne değil kaydın imza anına (signedDate) göredir: Apple imzalayan sertifikayı yeniledikten sonra eski kayıtlar da geçerli kalır.
'use strict';
var crypto = require('crypto');
var ROOT_G3 = '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79';
var OID_LEAF = Buffer.from('060a2a864886f76364060b01', 'hex'); // 1.2.840.113635.100.6.11.1 (App Store kayıt imzası)
var OID_INTER = Buffer.from('060a2a864886f76364060201', 'hex'); // 1.2.840.113635.100.6.2.1 (Apple WWDR ara sertifikası)
var MAX = 30000, SKEW = 60000;

function bad(why) { var e = new Error('App Store imzası geçersiz: ' + why); e.invalid = true; return e; }
function part(s) { return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); }
function valid(c, t) { return Date.parse(c.validFrom) <= t + SKEW && Date.parse(c.validTo) >= t - SKEW; }
// İmzalı metni doğrular, içeriğini döndürür; geçersizse hata fırlatır (e.invalid). root: yalnız testte başka kök parmak izi.
function verify(jws, root) {
  if (typeof jws !== 'string' || jws.length < 100 || jws.length > MAX) throw bad('biçim');
  var p = jws.split('.'); if (p.length !== 3 || !p.every(function (x) { return /^[A-Za-z0-9_-]+$/.test(x); })) throw bad('biçim');
  var h, body; try { h = part(p[0]); body = part(p[1]); } catch (e) { throw bad('okunamadı'); }
  if (!h || h.alg !== 'ES256' || !Array.isArray(h.x5c) || h.x5c.length !== 3) throw bad('başlık');
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('içerik');
  var c; try { c = h.x5c.map(function (x) { return new crypto.X509Certificate(Buffer.from(String(x), 'base64')); }); } catch (e) { throw bad('sertifika okunamadı'); }
  var leaf = c[0], inter = c[1], top = c[2], ok = false;
  if (top.fingerprint256 !== (root || ROOT_G3)) throw bad('kök Apple değil');
  try { ok = inter.verify(top.publicKey) && inter.issuer === top.subject && leaf.verify(inter.publicKey) && leaf.issuer === inter.subject && inter.ca; } catch (e) { ok = false; }
  if (!ok) throw bad('zincir');
  if (leaf.raw.indexOf(OID_LEAF) < 0 || inter.raw.indexOf(OID_INTER) < 0) throw bad('sertifika türü');
  var t = Number(body.signedDate); if (!(t > 1.6e12) || t > Date.now() + 86400000) throw bad('imza anı');
  if (!valid(leaf, t) || !valid(inter, t) || !valid(top, t)) throw bad('sertifika süresi');
  try { ok = crypto.verify('sha256', Buffer.from(p[0] + '.' + p[1]), { key: leaf.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(p[2], 'base64url')); } catch (e) { ok = false; }
  if (!ok) throw bad('imza');
  return body;
}
module.exports = { verify: verify, ROOT_G3: ROOT_G3 };
