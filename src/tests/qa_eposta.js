// E-posta ile giriş (v10.24, K274) — sunucu. Sahte posta sunucusu (bu dosyada; gerçek SMTP konuşması, STARTTLS ile şifreli) gelen iletileri yakalar.
// Kapsam: kapalıyken hiçbir uç çalışmaz ve düğme bilgisi gitmez; kod e-postası (başlıklar, Türkçe / İngilizce, kod 6 rakam); 60 sn'de bir; yanlış / eski / kullanılmış kod;
// yeni hesap, var olan hesaba giriş, cihazdaki misafire bağlama, başka hesaba geçiş; Ayarlar'dan bağlama ve kaldırma; ebeveyn kilidi; adres ve IP sınırları;
// posta sunucusu hatası; maskeli görünüm, kayıtlarda adres / kod yok; veri indirme; hesap silme; yeniden başlatma; /durum. İsteğe bağlı: gerçek PostgreSQL (pg_ssl.sh).
// PORT 8781 (oyun), 8782 (sahte posta). Gerçek Google Workspace ve gerçek posta kutusu denenmez.
const S = require('./qa_srv.js');
const net = require('net'), tls = require('tls'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const PORT = 8781, MPORT = 8782, KEY = 'test-anahtar-81', LOG = '/tmp/qa_eposta.srv.log', TMP = '/tmp/qa_eposta';
const FROM = 'giris@oyun-deneme.test';

function decodeWord(s) { return String(s || '').replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (m, b) => Buffer.from(b, 'base64').toString('utf8')); }
function parseMail(m) {
  const i = m.raw.indexOf('\r\n\r\n'), head = m.raw.slice(0, i), h = {};
  head.split('\r\n').forEach((l) => { const k = l.indexOf(':'); if (k > 0) h[l.slice(0, k).toLowerCase()] = l.slice(k + 1).trim(); });
  const text = Buffer.from(m.raw.slice(i + 4).replace(/\s+/g, ''), 'base64').toString('utf8');
  return { from: m.from, to: m.to, h, subject: decodeWord(h.subject), fromName: decodeWord(h.from), text, code: (/(\d{6})/.exec(text) || [])[1] || '', enc: m.enc, lines: m.raw.split('\r\n') };
}
function fakeSmtp(port, cert) { // box.mails: yakalanan iletiler; box.fail: 'mail' | 'rcpt' | 'kapat' | null
  const box = { mails: [], conns: 0, fail: null, auth: null, server: null };
  box.server = net.createServer((sock0) => {
    box.conns++; let sock = sock0, buf = '', data = null, cur = {};
    const w = (s) => { try { sock.write(s + '\r\n'); } catch (e) {} };
    const onLine = (line) => {
      if (data !== null) { if (line === '.') { cur.raw = data.join('\r\n'); cur.enc = !!sock.encrypted; box.mails.push(parseMail(cur)); data = null; cur = {}; w('250 2.0.0 OK'); } else data.push(line); return; }
      const u = line.toUpperCase();
      if (u.indexOf('EHLO') === 0) { cur = {}; box.helo = line.slice(5); w('250-sahte-posta'); if (cert && !sock.encrypted) w('250-STARTTLS'); w('250 8BITMIME'); }
      else if (u === 'STARTTLS') { w('220 2.0.0 hazir'); const plain = sock; plain.removeAllListeners('data'); sock = new tls.TLSSocket(plain, { isServer: true, key: cert.key, cert: cert.cert }); attach(); }
      else if (u.indexOf('AUTH PLAIN') === 0) { box.auth = Buffer.from(line.slice(11), 'base64').toString('utf8'); w('235 2.7.0 kabul'); }
      else if (u.indexOf('MAIL FROM:') === 0) { if (box.fail === 'mail') return w('550 5.7.1 <' + FROM + '> relay denied'); cur.from = line.slice(10); w('250 2.1.0 OK'); }
      else if (u.indexOf('RCPT TO:') === 0) { if (box.fail === 'rcpt') return w('550 5.1.1 ' + line.slice(8) + ' user unknown'); cur.to = line.slice(8); w('250 2.1.5 OK'); }
      else if (u === 'DATA') { data = []; w('354 gonder'); }
      else if (u === 'QUIT') { w('221 2.0.0 hosca kal'); try { sock.end(); } catch (e) {} }
      else w('500 5.5.1 bilinmeyen komut');
    };
    const attach = () => { sock.on('data', (d) => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); onLine(l); } }); sock.on('error', () => {}); };
    if (box.fail === 'kapat') { try { sock.destroy(); } catch (e) {} return; }
    attach(); w('220 sahte-posta ESMTP');
  });
  return new Promise((r) => box.server.listen(port, () => r(box)));
}
function makeCert() { // yalnız teste ait, kendinden imzalı sertifika (localhost); oyun sunucusuna NODE_EXTRA_CA_CERTS ile tanıtılır
  try { fs.mkdirSync(TMP, { recursive: true }); const k = path.join(TMP, 'k.pem'), c = path.join(TMP, 'c.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', k, '-out', c, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
    return { key: fs.readFileSync(k), cert: fs.readFileSync(c), file: c }; } catch (e) { return null; }
}

(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 300) : '')); };
  const P = (p, b) => S.post(PORT, p, b);
  const me = async (acc) => { const r = await P('/api/me', { id: acc.id, token: acc.token }); return r.json && (r.json.player || r.json); };
  const wait = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 4000)) { if (f()) return true; await S.sleep(40); } return false; };

  // ---- 1) kapalıyken (gönderen adres tanımlı değil) ----
  let srv = S.start(PORT, { ADMIN_KEY: KEY }, LOG); await S.up(PORT, LOG, true);
  let r = await P('/api/giris/secenekler', {}); ok(r.status === 200 && r.json.eposta === false && r.json.google === false, 'kapalıyken giriş seçenekleri: e-posta yok', r.body);
  r = await P('/api/eposta/kod', { email: 'ali@ornek.test' }); ok(r.status >= 400 && /kapalı/.test(r.body), 'kapalıyken kod istenemez', r.body.slice(0, 90));
  r = await P('/api/eposta/giris', { email: 'ali@ornek.test', code: '123456' }); ok(r.status >= 400 && /kapalı/.test(r.body), 'kapalıyken girilemez');
  const G0 = await S.guest(PORT, 'Eski'); ok(G0 && G0.player && G0.player.features && G0.player.features.eposta === false && G0.player.email === null, 'kapalıyken oyuncu görünümü: özellik kapalı, adres yok');
  r = await S.get(PORT, '/durum'); ok(/E-posta ile giriş: kapalı/.test(r.body), '/durum: kapalı yazıyor');
  await S.stop(srv);

  // ---- 2) açık: sahte posta sunucusu (şifreli) ----
  const cert = makeCert(); ok(!!cert, 'test sertifikası üretildi (openssl)');
  const box = await fakeSmtp(MPORT, cert);
  const ENV = { ADMIN_KEY: KEY, EPOSTA_GONDEREN: FROM, EPOSTA_SUNUCU: 'localhost', EPOSTA_PORT: String(MPORT), EPOSTA_ARALIK_MS: '1200', EPOSTA_IP_SINIR: '200', EPOSTA_ADRES_SINIR: '4', EPOSTA_SURE_MS: '4000', CANON_HOST: '' };
  if (cert) ENV.NODE_EXTRA_CA_CERTS = cert.file; else ENV.EPOSTA_TLS = '0';
  srv = S.start(PORT, ENV, LOG); await S.up(PORT, LOG, true);
  r = await P('/api/giris/secenekler', {}); ok(r.json && r.json.eposta === true, 'açıkken giriş seçenekleri: e-posta var', r.body);
  const codeFor = async (email, lang) => { const n = box.mails.length; const q = await P('/api/eposta/kod', { email, lang }); await wait(() => box.mails.length > n, 3000); return { q, mail: box.mails.length > n ? box.mails[box.mails.length - 1] : null }; };

  for (const bad of ['', 'ali', 'ali@', '@ornek.test', 'ali@ornek', 'a b@ornek.test', 'ali@ornek.test\r\nBcc: x@y.z', 'x'.repeat(120) + '@ornek.test'])
    { r = await P('/api/eposta/kod', { email: bad }); if (!(r.status >= 400 && /Geçerli bir e-posta/.test(r.body))) { ok(false, 'geçersiz adres reddedilir: ' + JSON.stringify(bad).slice(0, 40), r.body.slice(0, 80)); } }
  ok(box.mails.length === 0, 'geçersiz adreslere ileti gitmedi (8 deneme)');

  // kod e-postası
  let c1 = await codeFor('  Ali.Veli@Ornek.TEST ', 'tr'); const m1 = c1.mail;
  ok(c1.q.status === 200 && c1.q.json.ok && c1.q.json.wait >= 1 && !c1.q.json.again, 'kod istendi', c1.q.body);
  ok(m1 && m1.to === '<ali.veli@ornek.test>' && m1.from === '<' + FROM + '>', 'ileti doğru adrese, doğru gönderenden (adres küçük harfe çevrildi)', m1 && m1.to + ' ' + m1.from);
  ok(m1 && /^\d{6}$/.test(m1.code) && /Giriş kodun: \d{6}/.test(m1.text) && /10 dakika/.test(m1.text), 'metin Türkçe, 6 haneli kod, süre yazıyor', m1 && m1.text.slice(0, 60));
  ok(m1 && /Döngü Americano Okey giriş kodun: \d{6}/.test(m1.subject) && /Döngü Americano Okey/.test(m1.fromName), 'konu ve gönderen adı (Türkçe harfler doğru)', m1 && m1.subject + ' | ' + m1.fromName);
  ok(m1 && /^<[0-9a-f]{24}@oyun-deneme\.test>$/.test(m1.h['message-id'] || '') && /text\/plain; charset=UTF-8/i.test(m1.h['content-type'] || '') && m1.h['auto-submitted'] === 'auto-generated' && !!m1.h.date, 'başlıklar: ileti kimliği, düz metin, kendiliğinden gönderim, tarih');
  ok(m1 && m1.lines.every((l) => l.length <= 100 && /^[\x20-\x7e]*$/.test(l)), 'ileti satırları kısa ve yalnız ASCII (uyumluluk)');
  ok(m1 && (cert ? m1.enc === true : true), 'ileti şifreli bağlantıdan gitti (STARTTLS)');
  r = await P('/api/eposta/kod', { email: 'ali.veli@ornek.test' }); ok(r.status === 200 && r.json.again === true && r.json.wait >= 1 && box.mails.length === 1, 'hemen ikinci istek: yeni ileti gitmez, eski kod geçerli', r.body);

  // yanlış kod, sonra doğru kod → yeni hesap
  r = await P('/api/eposta/giris', { email: 'ali.veli@ornek.test', code: m1.code === '000000' ? '111111' : '000000' }); ok(r.status >= 400 && /Kod yanlış\. Kalan deneme: 4/.test(r.body), 'yanlış kod: kalan deneme sayısı', r.body.slice(0, 80));
  r = await P('/api/eposta/giris', { email: 'ali.veli@ornek.test', code: 'abcdef' }); ok(r.status >= 400 && /Kalan deneme: 3/.test(r.body), 'rakam olmayan kod da deneme sayılır');
  r = await P('/api/eposta/giris', { email: 'baska@ornek.test', code: m1.code }); ok(r.status >= 400 && /süresi doldu ya da kod istenmedi/.test(r.body), 'başka adres için aynı kod geçmez');
  r = await P('/api/eposta/giris', { email: 'ALI.VELI@ornek.test', code: ' ' + m1.code.slice(0, 3) + ' ' + m1.code.slice(3), name: 'Ali', avatar: { v: 2, name: 'Ali' }, consent: S.consent });
  const A = r.json; ok(r.status === 200 && A.created === true && /^p_/.test(A.id) && A.token && A.player.name === 'Ali', 'doğru kod (boşluklu yazım): yeni hesap açıldı', r.body.slice(0, 100));
  ok(A.player && A.player.email === 'al***@ornek.test' && A.player.features.eposta === true, 'oyuncu görünümünde adres maskeli', A.player && A.player.email);
  ok(JSON.stringify(A).indexOf('ali.veli') < 0, 'yanıtta adresin tamamı yok');
  r = await P('/api/eposta/giris', { email: 'ali.veli@ornek.test', code: m1.code }); ok(r.status >= 400, 'kod tek kullanımlık: ikinci kez geçmez', r.body.slice(0, 80));
  const a1 = await me(A); ok(a1 && a1.id === A.id && a1.email === 'al***@ornek.test', 'açılan hesapla oturum sürüyor (/api/me)');
  await S.admin(PORT, KEY, A.id, 'altin', 7777);

  // başka cihazdan aynı adresle giriş → aynı hesap
  await S.sleep(1300); let c2 = await codeFor('ali.veli@ornek.test', 'en'); const m2 = c2.mail;
  ok(m2 && m2.code && m2.code.length === 6 && /Your sign-in code: \d{6}/.test(m2.text) && /sign-in code/.test(m2.subject), 'İngilizce ileti', m2 && m2.subject);
  r = await P('/api/eposta/giris', { email: 'ali.veli@ornek.test', code: m2.code }); ok(r.status === 200 && r.json.id === A.id && r.json.token === A.token && !r.json.created && !r.json.linked && r.json.player.coins === (await me(A)).coins, 'başka cihaz: aynı hesap (kimlik, anahtar, altın)', r.body.slice(0, 90));

  // cihazda misafir var, adres boşta → adres misafire bağlanır
  const G = await S.guest(PORT, 'Misafir'); await S.admin(PORT, KEY, G.id, 'altin', 1234); const g0 = await me(G);
  let c3 = await codeFor('gul@ornek.test'); r = await P('/api/eposta/giris', { id: G.id, token: G.token, email: 'gul@ornek.test', code: c3.mail.code, name: 'Başka', avatar: { v: 2, name: 'Başka' } });
  ok(r.status === 200 && r.json.linked === true && r.json.id === G.id && r.json.token === G.token && r.json.player.coins === g0.coins && r.json.player.name === 'Misafir' && r.json.player.email === 'gu***@ornek.test', 'misafir hesabı varken: adres o hesaba bağlandı, ilerleme duruyor', r.body.slice(0, 120));
  // cihazda misafir var, adres başka hesaba bağlı → o hesaba geçilir
  const G2 = await S.guest(PORT, 'Gezgin'); await S.sleep(1300); let c4 = await codeFor('ali.veli@ornek.test');
  r = await P('/api/eposta/giris', { id: G2.id, token: G2.token, email: 'ali.veli@ornek.test', code: c4.mail.code }); ok(r.status === 200 && r.json.id === A.id && !r.json.linked && !r.json.created, 'adres başka hesaba bağlıysa: o hesaba geçilir (misafire dokunulmaz)');
  ok((await me(G2)).email === null, 'geçilen durumda misafir hesabına adres yazılmadı');
  // yanlış hesap anahtarıyla gelen misafir → bağlanmaz, yeni hesap
  let c5 = await codeFor('nur@ornek.test'); r = await P('/api/eposta/giris', { id: G2.id, token: 'yanlis', email: 'nur@ornek.test', code: c5.mail.code, name: 'Nur', avatar: { v: 2, name: 'Nur' } });
  const N = r.json; ok(r.status === 200 && N.created === true && N.id !== G2.id, 'hesap anahtarı yanlışsa bağlama yapılmaz: yeni hesap');

  // Ayarlar'dan bağlama / kaldırma
  let c6 = await codeFor('gezgin@ornek.test'); r = await P('/api/eposta/bagla', { id: G2.id, token: G2.token, email: 'gezgin@ornek.test', code: c6.mail.code });
  ok(r.status === 200 && r.json.ok && r.json.player.email === 'ge***@ornek.test', 'Ayarlar: e-posta bağlandı', r.body.slice(0, 80));
  await S.sleep(1300); let c7 = await codeFor('ali.veli@ornek.test'); r = await P('/api/eposta/bagla', { id: G2.id, token: G2.token, email: 'ali.veli@ornek.test', code: c7.mail.code });
  ok(r.status >= 400 && /başka bir hesaba bağlı/.test(r.body) && (await me(G2)).email === 'ge***@ornek.test', 'başka hesabın adresi bağlanamaz; eski adres duruyor', r.body.slice(0, 90));
  r = await P('/api/eposta/bagla', { id: G2.id, token: 'yanlis', email: 'x@ornek.test', code: '123456' }); ok(r.status >= 400, 'hesap anahtarı yanlışsa bağlanamaz');
  r = await P('/api/eposta/kaldir', { id: G2.id, token: G2.token }); ok(r.status === 200 && r.json.player.email === null, 'Ayarlar: e-posta kaldırıldı');
  await S.sleep(1300); let c8 = await codeFor('gezgin@ornek.test'); r = await P('/api/eposta/giris', { email: 'gezgin@ornek.test', code: c8.mail.code, name: 'Yeni', avatar: { v: 2, name: 'Yeni' } });
  ok(r.status === 200 && r.json.created === true && r.json.id !== G2.id, 'kaldırılan adres boşa çıkar: o adresle yeni hesap açılır');

  // ebeveyn kilidi
  const K = await S.guest(PORT, 'Kilitli'); r = await P('/api/parent', { id: K.id, token: K.token, op: 'set', pin: '4321', buy: true }); ok(r.status === 200, 'ebeveyn kilidi kuruldu');
  let c9 = await codeFor('kilit@ornek.test'); r = await P('/api/eposta/bagla', { id: K.id, token: K.token, email: 'kilit@ornek.test', code: c9.mail.code }); ok(r.status >= 400 && /Ebeveyn şifresi gerekli/.test(r.body), 'kilitli hesap: şifresiz bağlanamaz', r.body.slice(0, 70));
  r = await P('/api/eposta/bagla', { id: K.id, token: K.token, email: 'kilit@ornek.test', code: c9.mail.code, pin: '4321' }); ok(r.status === 200 && r.json.player.email === 'ki***@ornek.test', 'kilitli hesap: şifreyle bağlanır (şifre hatası kodu tüketmedi)');
  r = await P('/api/eposta/kaldir', { id: K.id, token: K.token }); ok(r.status >= 400 && /Ebeveyn şifresi gerekli/.test(r.body), 'kilitli hesap: şifresiz kaldırılamaz');
  const K2 = await S.guest(PORT, 'Kilitli2'); await P('/api/parent', { id: K2.id, token: K2.token, op: 'set', pin: '1111', dm: true });
  // cihazdaki hesap kilitliyken giriş ekranından başka hesaba geçilmez, yeni hesap da açılmaz (kilit yeni hesapla atlanamaz); kod harcanmaz
  let c10 = await codeFor('kilit2@ornek.test'); r = await P('/api/eposta/giris', { id: K2.id, token: K2.token, email: 'kilit2@ornek.test', code: c10.mail.code, name: 'Ayrı', avatar: { v: 2, name: 'Ayrı' } });
  ok(r.status >= 400 && /Bu cihazdaki hesapta ebeveyn kilidi var/.test(r.body) && (await me(K2)).email === null, 'cihazdaki hesap kilitli: giriş ekranından yeni hesap açılmaz, adres bağlanmaz', r.body.slice(0, 90));
  r = await P('/api/eposta/giris', { id: K2.id, token: 'yanlis-anahtar', email: 'kilit2@ornek.test', code: c10.mail.code, name: 'Ayrı', avatar: { v: 2, name: 'Ayrı' } });
  ok(r.status === 200 && r.json.created === true && r.json.id !== K2.id, 'kilit uyarısı kodu harcamadı; anahtarı tutmayan (kilitli hesabın sahibi olmayan) istek yeni hesap açar');
  await S.sleep(1300); let c10b = await codeFor('kilit@ornek.test'); r = await P('/api/eposta/giris', { id: K2.id, token: K2.token, email: 'kilit@ornek.test', code: c10b.mail.code });
  ok(r.status >= 400 && /Bu cihazdaki hesapta ebeveyn kilidi var/.test(r.body), 'cihazdaki hesap kilitli: başka hesaba (adresin bağlı olduğu) geçilmez');
  r = await P('/api/eposta/giris', { id: K.id, token: K.token, email: 'kilit@ornek.test', code: c10b.mail.code });
  ok(r.status === 200 && r.json.id === K.id && !r.json.created && !r.json.linked, 'kilitli hesap kendi adresiyle girer (aynı kod; önceki uyarı kodu harcamadı)');
  r = await P('/api/giris/secenekler', { id: K2.id, token: K2.token }); ok(r.status === 200 && r.json.kilit === true && r.json.eposta === true, 'giriş seçenekleri: cihazdaki hesap kilitliyse bildirir');
  r = await P('/api/giris/secenekler', { id: K2.id, token: 'yanlis' }); const r0 = await P('/api/giris/secenekler', {}); const rG = await P('/api/giris/secenekler', { id: G2.id, token: G2.token });
  ok(r.status === 200 && r.json.kilit === undefined && r0.json.kilit === undefined && rG.json.kilit === undefined, 'giriş seçenekleri: yanlış anahtar, hesapsız istek ve kilitsiz hesapta kilit bilgisi yok');

  // yanlış deneme sınırı
  let c11 = await codeFor('deneme@ornek.test'); const wrong = c11.mail.code === '999999' ? '888888' : '999999'; let last = null;
  for (let i = 0; i < 5; i++) last = await P('/api/eposta/giris', { email: 'deneme@ornek.test', code: wrong });
  ok(last.status >= 400 && /Çok fazla yanlış deneme; yeni kod iste/.test(last.body), '5 yanlış denemeden sonra kod kapanır', last.body.slice(0, 80));
  r = await P('/api/eposta/giris', { email: 'deneme@ornek.test', code: c11.mail.code }); ok(r.status >= 400, 'kapanan kodun doğrusu da geçmez');
  // adres başına saatlik sınır (testte 4)
  let sent = 1, lim = null; for (let i = 0; i < 5; i++) { await S.sleep(1300); const q = await codeFor('deneme@ornek.test'); if (q.q.status === 200) sent++; else { lim = q.q; break; } }
  ok(sent === 4 && lim && /Bu adrese çok fazla kod gönderildi/.test(lim.body), 'aynı adrese saatte en çok 4 kod (test ayarı)', sent + ' ' + (lim && lim.body.slice(0, 70)));
  r = await P('/api/eposta/kod', { email: 'bekle@ornek.test' }); await S.sleep(100); const q2 = await P('/api/eposta/kod', { email: 'bekle@ornek.test' }); ok(q2.json && q2.json.again === true, 'geçerli kod varken yeniden istek: bekleme süresi döner', q2.body);

  // posta sunucusu hataları
  box.fail = 'rcpt'; r = await P('/api/eposta/kod', { email: 'yok@ornek.test' }); ok(r.status >= 400 && /Kod e-postası gönderilemedi/.test(r.body) && r.body.indexOf('yok@') < 0, 'alıcı reddedilirse: açık hata, yanıtta adres yok', r.body.slice(0, 90));
  box.fail = null; const cR = await codeFor('yok@ornek.test'); ok(cR.q.status === 200 && cR.mail && cR.mail.code, 'gönderilemeyen kod beklemeyi başlatmaz: hemen yeniden istenir');
  box.fail = 'kapat'; r = await P('/api/eposta/kod', { email: 'kopuk@ornek.test' }); ok(r.status >= 400 && /gönderilemedi/.test(r.body), 'posta sunucusu bağlantıyı keserse: hata');
  box.fail = 'mail'; r = await P('/api/eposta/kod', { email: 'red@ornek.test' }); ok(r.status >= 400 && /gönderilemedi/.test(r.body), 'gönderen reddedilirse: hata'); box.fail = null;
  r = await S.get(PORT, '/durum'); ok(/E-posta ile giriş: açık · gönderilen \d+, gönderilemeyen 3/.test(r.body) && r.body.indexOf('@') < 0, '/durum: sayılar var, adres yok', (/E-posta[^.]*\./.exec(r.body) || [''])[0]);

  // gizlilik: veri indirme, başka oyuncunun gördüğü, kayıtlar
  r = await P('/api/social/export', { id: A.id, token: A.token }); ok(r.status === 200 && /ali\.veli@ornek\.test/.test(r.body) && r.body.indexOf(A.token) < 0, '"Verilerimi indir" dosyasında kendi adresi var, hesap anahtarı yok');
  r = await P('/api/lig', { id: G.id, token: G.token }); ok(r.status === 200 && r.body.indexOf('@ornek') < 0 && r.body.indexOf('***') < 0, 'lig tablosunda (başkalarının gördüğü) adres yok');
  r = await P('/api/social/recent', { id: G.id, token: G.token }); ok(r.body.indexOf('@ornek') < 0, 'sosyal yanıtlarda adres yok');
  r = await S.get(PORT, '/yonetim/oyuncular?key=' + KEY + '&q=' + encodeURIComponent('ali.veli@ornek.test')); ok(r.status === 200 && r.body.indexOf(A.id) >= 0, 'yönetim: tam adresle arayınca hesap bulunur (destek)');
  const log = fs.readFileSync(LOG, 'utf8'); const codes = box.mails.map((m) => m.code);
  ok(log.indexOf('@ornek') < 0 && log.indexOf('ornek.test') < 0, 'sunucu günlüğünde hiçbir adres yok');
  ok(codes.every((c) => log.indexOf(c) < 0), 'sunucu günlüğünde hiçbir kod yok (' + codes.length + ' kod)');
  ok(/e-posta ile yeni hesap: p_/.test(log) && /e-posta ile giriş: p_/.test(log) && /giriş kodu e-postası gönderilemedi: SMTP 550/.test(log), 'günlükte olaylar yalnız oyuncu kimliğiyle; posta hatası adressiz');

  // hesap silme → adres boşa çıkar
  r = await P('/api/social/delete', { id: N.id, token: N.token, confirm: 'SIL' }); ok(r.status === 200, 'e-postalı hesap silindi', r.body.slice(0, 60));
  await S.sleep(1300); let c12 = await codeFor('nur@ornek.test'); r = await P('/api/eposta/giris', { email: 'nur@ornek.test', code: c12.mail.code, name: 'Nur2', avatar: { v: 2, name: 'Nur2' } });
  ok(r.status === 200 && r.json.created === true && r.json.id !== N.id, 'silinen hesabın adresiyle yeni hesap açılır');

  // IP sınırı (10 dakikada en çok N istek) ve yeniden başlatma
  await S.stop(srv); srv = S.start(PORT, Object.assign({}, ENV, { EPOSTA_IP_SINIR: '3', EPOSTA_ARALIK_MS: '50' }), LOG, true); await S.up(PORT, LOG, true);
  let ipErr = null, ipOk = 0; for (let i = 0; i < 5; i++) { const q = await P('/api/eposta/kod', { email: 'ip' + i + '@ornek.test' }); if (q.status === 200) ipOk++; else { ipErr = q; break; } }
  ok(ipOk === 3 && ipErr && /Çok fazla kod istendi; 10 dakika sonra/.test(ipErr.body), 'aynı IP adresinden 10 dakikada en çok 3 kod isteği (test ayarı)', ipOk + ' ' + (ipErr && ipErr.body.slice(0, 70)));
  // günlük üst sınır (test ayarı: 2 ileti)
  await S.stop(srv); srv = S.start(PORT, Object.assign({}, ENV, { EPOSTA_GUN_SINIR: '2' }), LOG, true); await S.up(PORT, LOG, true);
  const g1 = await P('/api/eposta/kod', { email: 'gun1@ornek.test' }), g2 = await P('/api/eposta/kod', { email: 'gun2@ornek.test' }), g3 = await P('/api/eposta/kod', { email: 'gun3@ornek.test' }), gd = await S.get(PORT, '/durum');
  ok(g1.status === 200 && g2.status === 200 && g3.status >= 400 && /Kod e-postası gönderilemedi/.test(g3.body) && /günlük gönderim sınırı doldu/.test(gd.body) && gd.body.indexOf('@') < 0, 'günlük ileti sınırı dolunca kod gönderilmez; /durum nedenini yazar (adres yok)', g3.body.slice(0, 80));
  await S.stop(srv); srv = S.start(PORT, ENV, LOG, true); await S.up(PORT, LOG, true);
  const cX = await codeFor('ali.veli@ornek.test'); r = await P('/api/eposta/giris', { email: 'ali.veli@ornek.test', code: cX.mail.code });
  ok(r.status === 200 && r.json.id === A.id && r.json.player.email === 'al***@ornek.test', 'yeniden başlatmadan sonra adres hesapta duruyor; kodla girilir');
  r = await P('/api/eposta/giris', { email: 'ali.veli@ornek.test', code: m2.code }); ok(r.status >= 400, 'yeniden başlatmadan önceki kodlar geçersiz (kod yalnız bellekte)');
  const log2 = fs.readFileSync(LOG, 'utf8'); ok(!/Error|TypeError|ReferenceError|unhandled/i.test(log2.replace(/giriş kodu e-postası gönderilemedi[^\n]*/g, '')), 'sunucu günlüğünde hata yok', (/[^\n]*(TypeError|ReferenceError|unhandled)[^\n]*/i.exec(log2) || [''])[0].slice(0, 200));
  await S.stop(srv); box.server.close();
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(0);
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
