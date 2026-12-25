// App Store Connect API anahtarını sınar ve takım kimliğini (Team ID) Apple'dan öğrenir (v10.28): KID=… ISS=… node apple-anahtar.mjs <anahtar.p8> [takım kimliğinin yazılacağı dosya]
// ios-yukle.sh çağırır. Yalnız okur; hiçbir şeyi değiştirmez. Ekrana anahtar, kimlik ya da takım numarası yazmaz.
// Takım kimliği: uygulama kimliğinin (App ID) önekidir; yeni takımlarda Team ID ile aynıdır (developer.apple.com/forums/thread/811970).
import { readFileSync, writeFileSync } from 'node:fs'; import { sign } from 'node:crypto';
const PAKET = 'app.dongu.okey', API = process.env.ASC_API || 'https://api.appstoreconnect.apple.com/v1/'; const [p8, cikti] = process.argv.slice(2);
const son = (m) => { console.error('HATA: ' + m); process.exit(1); }, b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), sn = Math.floor(Date.now() / 1000);
let jeton; try { const g = b64({ alg: 'ES256', kid: process.env.KID, typ: 'JWT' }) + '.' + b64({ iss: process.env.ISS, iat: sn - 30, exp: sn + 600, aud: 'appstoreconnect-v1' });
  jeton = g + '.' + sign('sha256', Buffer.from(g), { key: readFileSync(p8, 'utf8'), dsaEncoding: 'ieee-p1363' }).toString('base64url'); } catch (e) { son('APPLE_KEY_P8 geçerli bir Apple anahtarı değil'); }
async function al(yol) {
  for (let k = 1; ; k++) {
    let r; try { r = await fetch(API + yol, { headers: { Authorization: 'Bearer ' + jeton }, signal: AbortSignal.timeout(30000) }); } catch (e) { if (k < 3) { await new Promise((x) => setTimeout(x, 3000 * k)); continue; } son("Apple'a ulaşılamadı; iş yeniden çalıştırılmalı"); }
    if (r.status >= 500 && k < 3) { await new Promise((x) => setTimeout(x, 3000 * k)); continue; }
    const j = await r.json().catch(() => ({})), kod = ((j.errors || [])[0] || {}).code || '';
    if (r.status === 401) son('Apple anahtarı tanımadı: anahtar metni (APPLE_KEY_P8), anahtar kimliği (APPLE_KEY_ID) ve yayıncı kimliği (APPLE_ISSUER_ID) aynı anahtara ait olmalı');
    if (r.status === 403) son(/AGREEMENT/i.test(kod) ? 'Apple, onay bekleyen bir sözleşme olduğunu söylüyor (App Store Connect → Business)' : "anahtarın yetkisi yetmiyor: Admin olmalı (App Store Connect → Users and Access → Integrations) · " + kod);
    if (!r.ok) son('Apple beklenmeyen cevap verdi: ' + r.status + ' ' + kod); return j.data || [];
  }
}
const uyg = (await al('apps?filter[bundleId]=' + PAKET + '&fields[apps]=bundleId')).filter((x) => x.attributes && x.attributes.bundleId === PAKET);
if (uyg.length !== 1) son('bu anahtarın takımında ' + PAKET + ' uygulama kaydı bulunamadı (başka bir takımın anahtarı olabilir)');
const kim = (await al('bundleIds?filter[identifier]=' + PAKET + '&fields[bundleIds]=identifier,seedId')).filter((x) => x.attributes && x.attributes.identifier === PAKET);
const takim = kim.length === 1 ? String(kim[0].attributes.seedId || '') : ''; if (!/^[A-Z0-9]{10}$/.test(takim)) son('takım kimliği Apple’dan okunamadı; APPLE_TEAM_ID gizli ayarı elle girilmeli');
if (cikti) writeFileSync(cikti, takim, { mode: 0o600 });
console.log('Apple anahtarı tanıdı; ' + PAKET + ' kaydı bulundu, takım kimliği alındı.');
