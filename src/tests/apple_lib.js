// Sahte Apple imza zinciri (qa_apple, qa_native): openssl ile kök → ara → imzalayan sertifika, gerçek ES256 imzası. Yalnız test.
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto'); const { execFileSync } = require('child_process');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'qa_apple-')); process.on('exit', () => fs.rmSync(T, { recursive: true, force: true }));
const O = (...a) => execFileSync('openssl', a, { cwd: T, stdio: ['ignore', 'pipe', 'pipe'] });
const OL = '1.2.840.113635.100.6.11.1=ASN1:NULL\n', OI = '1.2.840.113635.100.6.2.1=ASN1:NULL\n';
function chain(n, o) { o = o || {}; const f = (x) => n + x; // o.noLeaf / o.noInter: Apple işareti yok; o.notCa: ara sertifika CA değil; o.start/end: imzalayanın süresi
  fs.writeFileSync(path.join(T, f('i.ext')), 'basicConstraints=critical,CA:' + (o.notCa ? 'FALSE' : 'TRUE') + '\n' + (o.noInter ? '' : OI)); fs.writeFileSync(path.join(T, f('l.ext')), 'basicConstraints=CA:FALSE\n' + (o.noLeaf ? '' : OL));
  O('ecparam', '-name', 'secp384r1', '-genkey', '-noout', '-out', f('r.key')); O('req', '-new', '-x509', '-key', f('r.key'), '-sha384', '-days', '7000', '-subj', '/CN=Apple Root CA - G3/O=Apple Inc.', '-out', f('r.pem'));
  O('ecparam', '-name', 'secp384r1', '-genkey', '-noout', '-out', f('i.key')); O('req', '-new', '-key', f('i.key'), '-subj', '/CN=Apple WWDR/OU=G6', '-out', f('i.csr'));
  O('x509', '-req', '-in', f('i.csr'), '-CA', f('r.pem'), '-CAkey', f('r.key'), '-set_serial', '11', '-sha384', '-days', '5000', '-extfile', f('i.ext'), '-out', f('i.pem'));
  O('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', f('l.key')); O('req', '-new', '-key', f('l.key'), '-subj', '/CN=Prod ECC Mac App Store and iTunes Store Receipt Signing', '-out', f('l.csr'));
  O('x509', '-req', '-in', f('l.csr'), '-CA', f('i.pem'), '-CAkey', f('i.key'), '-set_serial', '12', '-sha256', '-days', o.days || '700', '-extfile', f('l.ext'), '-out', f('l.pem'));
  const der = (x) => new crypto.X509Certificate(fs.readFileSync(path.join(T, f(x + '.pem')))); return { key: crypto.createPrivateKey(fs.readFileSync(path.join(T, f('l.key')))), certs: ['l', 'i', 'r'].map(der) }; }
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function sign(body, C, o) { o = o || {}; const h = b64(Object.assign({ alg: 'ES256', x5c: (o.certs || C.certs).map((c) => c.raw.toString('base64')) }, o.head || {})), b = b64(body); return h + '.' + b + '.' + crypto.sign('sha256', Buffer.from(h + '.' + b), { key: o.key || C.key, dsaEncoding: 'ieee-p1363' }).toString('base64url'); }
module.exports = { chain, sign, b64 };
