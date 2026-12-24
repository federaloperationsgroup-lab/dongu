// Google ile giriş (v10.25, K276) — sunucu. Sahte Google (gtest.js): gerçek RSA anahtarı ve gerçekten imzalanmış kimlik belgeleri; sunucu belgeyi kitaplıkla (jose) doğrular.
// Kapsam: kapalıyken uçlar ve düğme bilgisi; tek kullanımlık değer (nonce); yeni hesap, aynı hesaba giriş, cihazdaki misafire bağlama, başka hesaba geçiş; geçersiz belgeler
// (yanlış alıcı, yanlış veren, süresi dolmuş, imzasız, yanlış algoritma, değiştirilmiş içerik, bilinmeyen anahtar, başka anahtarla imza, sub yok, bozuk, çok uzun);
// tekrar kullanım, uydurma ve süresi geçmiş nonce; anahtar değişimi; anahtar sunucusu kapalıyken; Ayarlar'dan bağlama ve kaldırma; ebeveyn kilidi; istek sınırı;
// gizlilik (yanıtlarda, indirilen veride ve günlükte Google numarası / e-posta / ad / belge yok); yönetim etiketi; hesap silme; yeniden başlatma; /durum.
// PORT 8788 (oyun), 8789 (sahte Google anahtar sunucusu). Gerçek Google ve gerçek telefon denenmez.
const S = require('./qa_srv.js'), GT = require('./gtest.js'); const fs = require('fs');
const PORT = 8788, KPORT = 8789, KEY = 'test-anahtar-88', LOG = '/tmp/qa_google.srv.log', CID = 'oyun-web-istemci-4821.apps.test';
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 300) : '')); };
  const P = (p, b) => S.post(PORT, p, b);
  const me = async (acc) => { const r = await P('/api/me', { id: acc.id, token: acc.token }); return r.json && (r.json.player || r.json); };
  const count = async () => parseInt((/oyuncu: (\d+)/.exec((await S.get(PORT, '/durum')).body) || [0, -1])[1], 10);
  const gk = await GT.start(KPORT), K1 = gk.keys[0];
  const ENV0 = { ADMIN_KEY: KEY, CANON_HOST: '' };
  const ENV = Object.assign({}, ENV0, { GOOGLE_GIRIS_ID: CID, GOOGLE_ANAHTAR_URL: 'http://127.0.0.1:' + KPORT + '/certs', GOOGLE_IP_SINIR: '500', GOOGLE_ANAHTAR_BEKLE_MS: '250' });
  const nonce = async () => (await P('/api/google/nonce', {})).json.nonce;
  const tok = (claims, opt, key) => GT.token(key || K1, Object.assign({ aud: CID }, claims), opt);
  const prof = (name) => ({ name, avatar: { v: 2, name }, consent: S.consent });
  const login = async (sub, extra, claims, opt, key) => P('/api/google/giris', Object.assign({ idToken: tok(Object.assign({ sub, nonce: await nonce() }, claims), opt, key) }, extra || {}));
  const BAD = /Google girişi doğrulanamadı; yeniden dene\./, TEMP = /Google ile giriş şu an doğrulanamıyor; biraz sonra yeniden dene\./;

  // ---- 0) kapalı sunucu (istemci kimliği tanımlı değil) ----
  let srv = S.start(PORT, ENV0, LOG); await S.up(PORT, LOG, true);
  let r = await P('/api/giris/secenekler', {}); ok(r.status === 200 && r.json.google === false && r.json.googleId === undefined, 'kapalı: giriş seçeneklerinde Google yok, istemci kimliği gitmez', r.body);
  r = await P('/api/google/nonce', {}); const r2 = await P('/api/google/giris', { idToken: tok({ sub: GT.newSub(), nonce: 'x' }) }), r3 = await P('/api/google/bagla', { idToken: 'x' });
  ok(r.status >= 400 && /Google ile giriş şu an kapalı/.test(r.body) && r2.status >= 400 && /kapalı/.test(r2.body) && r3.status >= 400 && gk.hits === 0, 'kapalı: uçlar "kapalı" der, anahtar sunucusuna hiç gidilmez', r.body.slice(0, 60));
  r = await S.get(PORT, '/durum'); ok(/Google ile giriş: kapalı \(istemci kimliği tanımlı değil; doğrulama kitaplığı hazır\)/.test(r.body), 'kapalı: /durum nedenini ve doğrulama kitaplığının kurulu olduğunu yazar', (/Google ile giriş[^.]*/.exec(r.body) || [''])[0]);
  const G0 = await S.guest(PORT, 'Önceki'); ok((await me(G0)).features.google === false && (await me(G0)).google === false, 'kapalı: oyuncu görünümünde Google kapalı ve bağlı değil');
  await S.stop(srv);

  // ---- 1) açık sunucu ----
  srv = S.start(PORT, ENV, LOG); await S.up(PORT, LOG, true);
  r = await P('/api/giris/secenekler', {}); ok(r.json.google === true && r.json.googleId === CID, 'açık: giriş seçenekleri Google açık der ve istemci kimliğini verir');
  r = await S.get(PORT, '/durum'); ok(/Google ile giriş: açık · doğrulanan 0, reddedilen 0/.test(r.body) && r.body.indexOf(CID) < 0, '/durum: açık; istemci kimliği sayfada yazmaz');
  const n1 = await nonce(), n2 = await nonce(); ok(typeof n1 === 'string' && /^[A-Za-z0-9_-]{30,}$/.test(n1) && n1 !== n2, 'tek kullanımlık değer: rastgele, her istekte farklı');

  // yeni hesap
  const subA = GT.newSub(); const tA = tok({ sub: subA, nonce: n1 }); r = await P('/api/google/giris', Object.assign({ idToken: tA }, prof('Aslı')));
  const A = r.json; ok(r.status === 200 && A.created === true && /^p_/.test(A.id) && A.player.google === true && A.player.name === 'Aslı', 'Google ile yeni hesap açıldı', r.body.slice(0, 100));
  ok(r.body.indexOf(subA) < 0 && !/google-ornek|Gizli/.test(r.body) && r.body.indexOf('eyJ') < 0, 'yanıtta Google numarası, e-posta, ad ve belge yok');
  ok(gk.hits === 1, 'Google\'ın anahtarları bir kez indirildi', gk.hits);
  r = await P('/api/google/giris', { idToken: tA }); ok(r.status >= 400 && BAD.test(r.body), 'aynı belge ikinci kez kullanılamaz (tekrar saldırısı)', r.body.slice(0, 70));
  r = await login(subA); ok(r.status === 200 && r.json.id === A.id && r.json.token === A.token && !r.json.created && !r.json.linked, 'aynı Google hesabıyla yeniden giriş: aynı oyun hesabı');
  ok(gk.hits === 1, 'anahtarlar önbellekten kullanılıyor (yeniden indirilmedi)', gk.hits);
  r = await P('/api/social/export', { id: A.id, token: A.token });
  ok(r.status === 200 && r.json.hesap.google === GT.keyOf(subA) && /^[0-9a-f]{64}$/.test(r.json.hesap.google) && r.body.indexOf(subA) < 0 && !/google-ornek|Gizli/.test(r.body), 'hesap kaydında yalnız numaranın özeti duruyor; "Verilerimi indir"de numara, e-posta, ad yok');

  // ---- 2) geçersiz belgeler: hiçbiri hesap açmaz ----
  const before = await count(); const bads = [];
  const tryBad = async (name, t) => { const q = await P('/api/google/giris', Object.assign({ idToken: t }, prof('Sahte'))); bads.push(name + ':' + (q.status >= 400 && BAD.test(q.body) ? 'ret' : 'GEÇTİ ' + q.status)); };
  await tryBad('yanlış alıcı (aud)', tok({ sub: GT.newSub(), nonce: await nonce(), aud: 'baska-uygulama.apps.test' }));
  await tryBad('yanlış veren (iss)', tok({ sub: GT.newSub(), nonce: await nonce(), iss: 'https://accounts.sahte.test' }));
  await tryBad('süresi dolmuş', tok({ sub: GT.newSub(), nonce: await nonce(), iat: Math.floor(Date.now() / 1000) - 7200, exp: Math.floor(Date.now() / 1000) - 3600 }));
  await tryBad('imzasız (alg none)', tok({ sub: GT.newSub(), nonce: await nonce() }, { header: { alg: 'none' } }));
  await tryBad('HS256 (açık anahtarla)', tok({ sub: GT.newSub(), nonce: await nonce() }, { header: { alg: 'HS256' }, hmacKey: K1.publicKey.export({ type: 'spki', format: 'pem' }) }));
  await tryBad('imzadan sonra değiştirilmiş', tok({ sub: GT.newSub(), nonce: await nonce() }, { tamper: { sub: subA } }));
  await tryBad('bilinmeyen anahtar', tok({ sub: GT.newSub(), nonce: await nonce() }, null, GT.newKey('yabanci-anahtar')));
  await S.sleep(300); await tryBad('aynı anahtar numarası, başka anahtar', tok({ sub: GT.newSub(), nonce: await nonce() }, null, GT.newKey(K1.kid)));
  await tryBad('sub yok', tok({ sub: undefined, nonce: await nonce() }));
  await tryBad('nonce yok', tok({ sub: GT.newSub() }));
  await tryBad('uydurma nonce', tok({ sub: GT.newSub(), nonce: 'bizim-vermedigimiz-deger-123456789' }));
  await tryBad('bozuk metin', 'bu-bir-belge-degil.aaaa.bbbb');
  await tryBad('çok uzun', 'a'.repeat(5000) + '.' + 'b'.repeat(5000) + '.c');
  await tryBad('boş', '');
  ok(bads.every((x) => /:ret$/.test(x)) && (await count()) === before, '14 geçersiz belge reddedildi, hiçbiri hesap açmadı', bads.filter((x) => !/:ret$/.test(x)).join(' | ') || bads.length + ' ret');
  r = await login(subA); ok(r.status === 200 && r.json.id === A.id, 'geçersiz denemelerden sonra geçerli giriş çalışıyor');

  // ---- 3) anahtar değişimi ve anahtar sunucusu kapalıyken ----
  const K2 = GT.newKey('anahtar-2'); gk.keys.push(K2); await S.sleep(350); const hits0 = gk.hits;
  r = await login(GT.newSub(), prof('Yeni Anahtar'), null, null, K2); ok(r.status === 200 && r.json.created === true && gk.hits > hits0, 'Google yeni anahtara geçince: anahtarlar yeniden indirilir, giriş çalışır', gk.hits - hits0);
  gk.fail = true; r = await login(subA); ok(r.status === 200 && r.json.id === A.id, 'anahtar sunucusu kapalıyken bilinen anahtarla giriş sürer (önbellek)');
  await S.sleep(350); r = await login(GT.newSub(), prof('X'), null, null, GT.newKey('anahtar-3')); ok(r.status >= 400 && TEMP.test(r.body), 'anahtar sunucusuna ulaşılamıyorsa "şu an doğrulanamıyor" denir', r.body.slice(0, 80));
  gk.fail = false;

  // ---- 4) cihazdaki misafire bağlama, başka hesaba geçiş ----
  const M = await S.guest(PORT, 'Misafir'); const subM = GT.newSub();
  r = await login(subM, { id: M.id, token: M.token }); ok(r.status === 200 && r.json.linked === true && r.json.id === M.id && r.json.player.google === true, 'cihazdaki misafir hesabına bağlandı (ilerleme korunur)');
  const D = await S.guest(PORT, 'Cihaz'); r = await login(subA, { id: D.id, token: D.token }); ok(r.status === 200 && r.json.id === A.id && !r.json.linked && !r.json.created && (await me(D)).google === false, 'Google hesabı başka oyun hesabına bağlıysa o hesaba geçilir; cihazdaki misafire dokunulmaz');
  r = await login(GT.newSub(), Object.assign({ id: M.id, token: M.token }, prof('Ayrı'))); ok(r.status === 200 && r.json.created === true && r.json.id !== M.id, 'cihazdaki hesap başka bir Google hesabına bağlıysa yeni kimlik için yeni hesap açılır');
  r = await login(GT.newSub(), Object.assign({ id: D.id, token: 'yanlis' }, prof('Anahtarsız'))); ok(r.status === 200 && r.json.created === true && (await me(D)).google === false, 'cihaz anahtarı yanlışsa bağlama yapılmaz (yeni hesap)');

  // ---- 5) Ayarlar: bağla / kaldır ----
  const H = await S.guest(PORT, 'Ayarcı'); const subH = GT.newSub();
  r = await P('/api/google/bagla', { id: H.id, token: H.token, idToken: tok({ sub: subH, nonce: await nonce() }) }); ok(r.status === 200 && r.json.ok === true && r.json.player.google === true, 'Ayarlar: Google hesabı bağlandı');
  r = await P('/api/google/bagla', { id: D.id, token: D.token, idToken: tok({ sub: subH, nonce: await nonce() }) }); ok(r.status >= 400 && /başka bir oyun hesabına bağlı/.test(r.body) && (await me(D)).google === false, 'başka hesabın Google hesabı bağlanamaz', r.body.slice(0, 90));
  r = await P('/api/google/bagla', { id: D.id, token: 'yanlis', idToken: tok({ sub: GT.newSub(), nonce: await nonce() }) }); ok(r.status >= 400, 'hesap anahtarı yanlışsa bağlanamaz');
  r = await P('/api/google/bagla', { id: D.id, token: D.token, idToken: tok({ sub: GT.newSub(), nonce: 'uydurma' }) }); ok(r.status >= 400 && BAD.test(r.body), 'bağlamada da nonce denetlenir');
  r = await P('/api/google/kaldir', { id: H.id, token: H.token }); ok(r.status === 200 && r.json.player.google === false, 'Ayarlar: bağ kaldırıldı');
  r = await login(subH, prof('Boşta')); ok(r.status === 200 && r.json.created === true && r.json.id !== H.id, 'kaldırılan Google hesabı boşa çıkar: onunla yeni hesap açılır');

  // ---- 6) ebeveyn kilidi (K279) ----
  const K = await S.guest(PORT, 'Kilitli'); await P('/api/parent', { id: K.id, token: K.token, op: 'set', pin: '4321', buy: true }); const subK = GT.newSub();
  const tK = tok({ sub: subK, nonce: await nonce() });
  r = await P('/api/google/bagla', { id: K.id, token: K.token, idToken: tK }); ok(r.status >= 400 && /Ebeveyn şifresi gerekli/.test(r.body), 'kilitli hesap: şifresiz bağlanamaz');
  r = await P('/api/google/bagla', { id: K.id, token: K.token, idToken: tK, pin: '4321' }); ok(r.status === 200 && r.json.player.google === true, 'kilitli hesap: şifreyle bağlanır (şifre hatası Google girişini harcamadı)');
  r = await P('/api/google/kaldir', { id: K.id, token: K.token }); ok(r.status >= 400 && /Ebeveyn şifresi gerekli/.test(r.body), 'kilitli hesap: şifresiz kaldırılamaz');
  const K2a = await S.guest(PORT, 'Kilitli2'); await P('/api/parent', { id: K2a.id, token: K2a.token, op: 'set', pin: '1111', dm: true }); const c0 = await count();
  r = await login(GT.newSub(), Object.assign({ id: K2a.id, token: K2a.token }, prof('Kaçak'))); ok(r.status >= 400 && /Bu cihazdaki hesapta ebeveyn kilidi var/.test(r.body) && (await count()) === c0 && (await me(K2a)).google === false, 'cihazdaki hesap kilitli: giriş ekranından yeni hesap açılmaz, bağlanmaz', r.body.slice(0, 90));
  r = await login(subA, { id: K2a.id, token: K2a.token }); ok(r.status >= 400 && /ebeveyn kilidi var/.test(r.body), 'cihazdaki hesap kilitli: başka hesaba geçilmez');
  r = await login(subK, { id: K.id, token: K.token }); ok(r.status === 200 && r.json.id === K.id, 'kilitli hesap kendi Google hesabıyla girer');

  // ---- 7) gizlilik, yönetim, silme ----
  r = await S.get(PORT, '/api/lig'); const lig = await P('/api/lig', { id: M.id, token: M.token }); ok(lig.body.indexOf(GT.keyOf(subA)) < 0 && lig.body.indexOf(GT.keyOf(subM)) < 0, 'lig tablosunda (başkalarının gördüğü) Google özeti yok');
  r = await S.get(PORT, '/yonetim/oyuncular?key=' + KEY + '&q=' + encodeURIComponent('Aslı')); ok(r.status === 200 && /Google bağlı/.test(r.body) && r.body.indexOf(GT.keyOf(subA)) < 0, 'yönetim sayfası: "Google bağlı" etiketi; özet gösterilmez');
  r = await P('/api/social/delete', { id: A.id, token: A.token, confirm: 'SIL' }); ok(r.status === 200, 'Google\'a bağlı hesap silindi', r.body.slice(0, 60));
  r = await login(subA, prof('Yeniden')); ok(r.status === 200 && r.json.created === true && r.json.id !== A.id, 'silinen hesabın Google hesabı boşa çıkar: yeni hesap açılır');
  const A2 = r.json;
  let log = fs.readFileSync(LOG, 'utf8');
  ok(log.indexOf(subA) < 0 && log.indexOf(subM) < 0 && !/google-ornek|Gizli/.test(log) && log.indexOf('eyJ') < 0 && log.indexOf(CID) < 0, 'sunucu günlüğünde Google numarası, e-posta, ad, belge ve istemci kimliği yok');
  ok(/google ile yeni hesap: p_/.test(log) && /google ile giriş: p_/.test(log) && /google girişi doğrulanamadı: ERR_/.test(log), 'günlükte olaylar yalnız oyuncu kimliği ve ret nedeniyle');
  r = await S.get(PORT, '/durum'); ok(/Google ile giriş: açık · doğrulanan \d+, reddedilen \d+/.test(r.body) && r.body.indexOf(CID) < 0, '/durum sayaçları', (/Google ile giriş[^.]*/.exec(r.body) || [''])[0]);

  // ---- 8) sınırlar, süre, yeniden başlatma ----
  const nOld = await nonce();
  await S.stop(srv); srv = S.start(PORT, Object.assign({}, ENV, { GOOGLE_IP_SINIR: '3', GOOGLE_NONCE_MS: '250' }), LOG, true); await S.up(PORT, LOG, true);
  r = await P('/api/google/giris', { idToken: tok({ sub: subA, nonce: nOld }) }); ok(r.status >= 400 && BAD.test(r.body), 'yeniden başlatmadan önce alınan nonce geçersiz (yalnız bellekte)');
  const nS = await nonce(); await S.sleep(400); r = await P('/api/google/giris', { idToken: tok({ sub: subA, nonce: nS }) }); ok(r.status >= 400 && BAD.test(r.body), 'süresi geçen nonce kabul edilmez (test ayarı 250 ms)');
  r = await login(subA); ok(r.status === 200 && r.json.id === A2.id, 'yeniden başlatmadan sonra bağ hesapta duruyor', r.status + ' ' + r.body.slice(0, 120).replace(/tok_[A-Za-z0-9]+/g, 'tok') + ' beklenen ' + A2.id);
  let lim = null; for (let i = 0; i < 3; i++) { const q = await P('/api/google/nonce', {}); if (q.status !== 200) { lim = q; break; } }
  ok(lim && /Çok fazla giriş denemesi; 10 dakika sonra/.test(lim.body), 'aynı adresten 10 dakikada en çok 3 giriş denemesi (test ayarı)', lim && lim.body.slice(0, 70));
  // anahtar sunucusu baştan kapalı
  await S.stop(srv); gk.fail = true; srv = S.start(PORT, ENV, LOG, true); await S.up(PORT, LOG, true);
  r = await login(subA); ok(r.status >= 400 && TEMP.test(r.body), 'açılışta anahtarlar indirilemezse giriş "şu an doğrulanamıyor" der (hesap açılmaz)', r.body.slice(0, 80));
  gk.fail = false; await S.sleep(350); r = await login(subA); ok(r.status === 200 && r.json.id === A2.id, 'anahtar sunucusu dönünce giriş yeniden çalışır', r.status + ' ' + r.body.slice(0, 120));
  log = fs.readFileSync(LOG, 'utf8'); ok(!/TypeError|ReferenceError|unhandled|UnhandledPromise/i.test(log), 'sunucu günlüğünde hata yok', (/[^\n]*(TypeError|ReferenceError|unhandled)[^\n]*/i.exec(log) || [''])[0].slice(0, 200));
  await S.stop(srv); gk.server.close();
  // ---- doğrulama kitaplığı kurulu değilken (npm install yapılamadıysa): modül çökmez, Google ile giriş kapalı kalır, neden /durum metninde yazar ----
  const os = require('os'), path = require('path'), cp = require('child_process');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa_google_lib_')); fs.copyFileSync(path.join(__dirname, '..', 'server', 'google.js'), path.join(tmp, 'google.js'));
  const probe = "var g = require('./google.js'); g.ready(function () { g.verify('a.b.c', function (e) { console.log(JSON.stringify({ durum: g.durum(), enabled: g.enabled(), id: g.clientId(), err: e && e.message })); }); });";
  const run = (env) => { try { return JSON.parse(cp.execFileSync(process.execPath, ['-e', probe], { cwd: tmp, env: Object.assign({}, process.env, { NODE_PATH: '' }, env), encoding: 'utf8', timeout: 20000 }).trim().split('\n').pop()); } catch (e) { return { durum: 'ÇÖKTÜ: ' + String(e && e.message).slice(0, 200) }; } };
  let q = run({ GOOGLE_GIRIS_ID: CID });
  ok(q.enabled === false && q.id === '' && /^Google ile giriş: kapalı \(doğrulama kitaplığı yüklenemedi: ERR_MODULE_NOT_FOUND\)\.$/.test(q.durum) && q.err === 'Google ile giriş şu an kapalı.', 'kitaplık kurulu değilken (kimlik tanımlı): modül çökmez, giriş kapalı, /durum nedenini yazar', JSON.stringify(q));
  q = run({ GOOGLE_GIRIS_ID: '' });
  ok(q.enabled === false && /^Google ile giriş: kapalı \(istemci kimliği tanımlı değil; doğrulama kitaplığı yüklenemedi: ERR_MODULE_NOT_FOUND\)\.$/.test(q.durum), 'kitaplık kurulu değilken (kimlik tanımsız): /durum kitaplığın eksik olduğunu yazar', JSON.stringify(q));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(0);
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
