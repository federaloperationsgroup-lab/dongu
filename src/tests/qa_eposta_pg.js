// E-posta ile giriş (v10.24, K274) — oyun sunucusu GERÇEK PostgreSQL modunda (canlıda depo Postgres; veritabanı yolunda her adım gerçekten eşzamansız).
// pg_ssl.sh yerel bir Postgres açar (TCP + SSL; sunucu kodu veritabanına SSL ile bağlanır). `pg` paketi tests/.pg altından yüklenir (yoksa kurmayı dener).
// Postgres ya da paket yoksa test ATLANIR (0 PASS / 0 FAIL yazar; başarılı sayılmaz). Kapsam: tablo ve "bir adres tek hesap" dizini, adresle arama, yeni hesap,
// aynı hesaba giriş, misafire bağlama, başka hesabın adresi, kaldırma, aynı anda gelen çift istek, dizinin kendisi (elle yazılan ikinci kayıt reddedilir), yeniden başlatma, yönetim sayfasında adresle arama.
// v10.25: aynı sunucuda Google ile giriş de denenir (sahte Google: gtest.js): "bir Google hesabı tek oyun hesabı" dizini, aynı anda iki giriş, elle ikinci kayıt.
// PORT 8783 (oyun), 8784 (sahte posta, şifrelemesiz: posta yolu qa_eposta.js'de şifreli denenir), 8790 (sahte Google anahtar sunucusu).
const S = require('./qa_srv.js'), GT = require('./gtest.js'); const net = require('net'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const PORT = 8783, MPORT = 8784, KPORT = 8790, CID = 'oyun-web-istemci-pg.apps.test', LOG = '/tmp/qa_eposta_pg.srv.log', PGMOD = path.join(__dirname, '.pg', 'node_modules');
let URL = ''; try { URL = execFileSync('sh', [path.join(__dirname, 'pg_ssl.sh')], { encoding: 'utf8' }).trim().split('\n').pop(); } catch (e) {}
if (URL && !fs.existsSync(path.join(PGMOD, 'pg'))) { try { fs.mkdirSync(path.dirname(PGMOD), { recursive: true }); execFileSync('npm', ['install', 'pg@8', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: path.dirname(PGMOD), stdio: 'ignore', timeout: 120000 }); } catch (e) {} }
if (!URL || !fs.existsSync(path.join(PGMOD, 'pg'))) { console.log('ATLANDI: yerel PostgreSQL ya da pg paketi yok (bu ortamda kurulamadı).'); console.log('SONUÇ: 0 PASS / 0 FAIL'); process.exit(0); }
const psql = (sql) => execFileSync('psql', ['-X', '-q', '-t', '-A', '-h', '127.0.0.1', '-p', '54332', '-U', 'postgres', '-d', 'dongu_eposta', '-c', sql], { encoding: 'utf8' }).trim();

function fakeSmtp(port) { const box = { mails: [] };
  box.server = net.createServer((sock) => { let buf = '', data = null, cur = {}; const w = (s) => { try { sock.write(s + '\r\n'); } catch (e) {} };
    sock.on('data', (d) => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); const u = l.toUpperCase();
      if (data !== null) { if (l === '.') { const raw = data.join('\r\n'), k = raw.indexOf('\r\n\r\n'); cur.code = (/(\d{6})/.exec(Buffer.from(raw.slice(k + 4).replace(/\s+/g, ''), 'base64').toString('utf8')) || [])[1]; box.mails.push(cur); data = null; cur = {}; w('250 OK'); } else data.push(l); }
      else if (u.indexOf('EHLO') === 0) w('250 sahte'); else if (u.indexOf('MAIL FROM:') === 0) w('250 OK'); else if (u.indexOf('RCPT TO:') === 0) { cur.to = l.slice(8); w('250 OK'); }
      else if (u === 'DATA') { data = []; w('354 gonder'); } else if (u === 'QUIT') { w('221 bye'); sock.end(); } else w('500 ?'); } }); sock.on('error', () => {}); w('220 sahte ESMTP'); });
  return new Promise((r) => box.server.listen(port, () => r(box))); }

(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 300) : '')); };
  const P = (p, b) => S.post(PORT, p, b); const wait = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 4000)) { if (f()) return true; await S.sleep(40); } return false; };
  psql('DROP TABLE IF EXISTS players, match_log, meta CASCADE');
  const box = await fakeSmtp(MPORT);
  const ENV = { DATABASE_URL: URL, DB_REQUIRED: '1', NODE_PATH: '/opt/npm-tools/node_modules:' + PGMOD, EPOSTA_GONDEREN: 'giris@oyun-deneme.test', EPOSTA_SUNUCU: '127.0.0.1', EPOSTA_PORT: String(MPORT), EPOSTA_TLS: '0', EPOSTA_ARALIK_MS: '300', EPOSTA_IP_SINIR: '200', CANON_HOST: '', GOOGLE_GIRIS_ID: CID, GOOGLE_ANAHTAR_URL: 'http://127.0.0.1:' + KPORT + '/certs', GOOGLE_IP_SINIR: '500' };
  const gk = await GT.start(KPORT), gnonce = async () => (await P('/api/google/nonce', {})).json.nonce, gtok = async (sub) => GT.token(gk.keys[0], { aud: CID, sub, nonce: await gnonce() });
  let srv = S.start(PORT, ENV, LOG); await S.up(PORT, LOG, true);
  let r = await S.get(PORT, '/durum'); ok(/Hesap deposu: postgres/.test(r.body), 'sunucu Postgres modunda açıldı', (/Hesap deposu[^.]*/.exec(r.body) || [''])[0]);
  ok(/players_email/.test(psql("SELECT indexdef FROM pg_indexes WHERE tablename='players'")) && /UNIQUE/.test(psql("SELECT indexdef FROM pg_indexes WHERE indexname='players_email'")), '"bir adres tek hesap" dizini kuruldu', psql("SELECT indexdef FROM pg_indexes WHERE indexname='players_email'").slice(0, 160));
  const codeFor = async (email) => { const n = box.mails.length; const q = await P('/api/eposta/kod', { email }); await wait(() => box.mails.length > n, 3000); return { q, code: box.mails.length > n ? box.mails[box.mails.length - 1].code : '' }; };

  let c = await codeFor('ayse@ornek.test'); r = await P('/api/eposta/giris', { email: 'ayse@ornek.test', code: c.code, name: 'Ayşe', avatar: { v: 2, name: 'Ayşe' }, consent: S.consent });
  const A = r.json; ok(r.status === 200 && A.created === true && A.player.email === 'ay***@ornek.test', 'yeni hesap açıldı (Postgres)', r.body.slice(0, 90));
  ok(psql("SELECT data->>'email' FROM players WHERE id='" + A.id + "'") === 'ayse@ornek.test', 'adres hesap kaydında duruyor');
  await S.sleep(350); c = await codeFor('ayse@ornek.test'); r = await P('/api/eposta/giris', { email: 'ayse@ornek.test', code: c.code }); ok(r.status === 200 && r.json.id === A.id && r.json.token === A.token && !r.json.created, 'aynı adresle giriş: aynı hesap');
  const G = await S.guest(PORT, 'Misafir'); c = await codeFor('can@ornek.test'); r = await P('/api/eposta/giris', { id: G.id, token: G.token, email: 'can@ornek.test', code: c.code });
  ok(r.status === 200 && r.json.linked === true && r.json.id === G.id, 'misafire bağlama');
  const H = await S.guest(PORT, 'Öteki'); await S.sleep(350); c = await codeFor('ayse@ornek.test'); r = await P('/api/eposta/bagla', { id: H.id, token: H.token, email: 'ayse@ornek.test', code: c.code });
  ok(r.status >= 400 && /başka bir hesaba bağlı/.test(r.body), 'başka hesabın adresi bağlanamaz', r.body.slice(0, 80));
  // aynı anda iki istek, aynı kod: yalnız biri geçer, tek hesap açılır
  c = await codeFor('ikiz@ornek.test'); const two = await Promise.all([P('/api/eposta/giris', { email: 'ikiz@ornek.test', code: c.code, name: 'Bir', avatar: { v: 2, name: 'Bir' } }), P('/api/eposta/giris', { email: 'ikiz@ornek.test', code: c.code, name: 'İki', avatar: { v: 2, name: 'İki' } })]);
  ok(two.filter((x) => x.status === 200).length === 1 && psql("SELECT count(*) FROM players WHERE data->>'email'='ikiz@ornek.test'") === '1', 'aynı anda gelen çift istek: tek hesap', two.map((x) => x.status).join(','));
  // dizinin kendisi: aynı adresle elle ikinci kayıt yazılamaz; hata iletisi oyuncuya anlaşılır çevrilir
  let dupMsg = ''; try { psql("INSERT INTO players (id, data) VALUES ('p_elle', '{\"id\":\"p_elle\",\"email\":\"ayse@ornek.test\"}')"); } catch (e) { dupMsg = String(e.stderr || e.message); }
  ok(/players_email/.test(dupMsg) && /duplicate key/.test(dupMsg), 'veritabanı aynı adresle ikinci kaydı reddediyor', dupMsg.split('\n')[0].slice(0, 120));
  r = await P('/api/eposta/kaldir', { id: G.id, token: G.token }); ok(r.status === 200 && r.json.player.email === null && psql("SELECT count(*) FROM players WHERE data->>'email'='can@ornek.test'") === '0', 'kaldırma: adres kayıttan silindi');
  // ---- Google ile giriş (v10.25), gerçek veritabanı ----
  ok(/UNIQUE/.test(psql("SELECT indexdef FROM pg_indexes WHERE indexname='players_google'")), '"bir Google hesabı tek oyun hesabı" dizini kuruldu', psql("SELECT indexdef FROM pg_indexes WHERE indexname='players_google'").slice(0, 150));
  const subG = GT.newSub(); r = await P('/api/google/giris', { idToken: await gtok(subG), name: 'Gül', avatar: { v: 2, name: 'Gül' }, consent: S.consent }); const GA = r.json;
  ok(r.status === 200 && GA.created === true && GA.player.google === true && psql("SELECT data->>'google' FROM players WHERE id='" + GA.id + "'") === GT.keyOf(subG), 'Google ile yeni hesap (Postgres); kayıtta yalnız özet', r.body.slice(0, 80));
  ok(psql("SELECT count(*) FROM players WHERE data::text LIKE '%" + subG + "%' OR data::text LIKE '%google-ornek%'") === '0', 'veritabanında Google numarası ve e-postası yok');
  r = await P('/api/google/giris', { idToken: await gtok(subG) }); ok(r.status === 200 && r.json.id === GA.id && !r.json.created, 'aynı Google hesabıyla giriş: aynı oyun hesabı');
  const subT = GT.newSub(), tw = await Promise.all([gtok(subT), gtok(subT)]), twin = await Promise.all(tw.map((t, i) => P('/api/google/giris', { idToken: t, name: 'İkiz' + i, avatar: { v: 2, name: 'İkiz' + i } })));
  ok(twin.every((x) => x.status === 200) && twin[0].json.id === twin[1].json.id && psql("SELECT count(*) FROM players WHERE data->>'google'='" + GT.keyOf(subT) + "'") === '1', 'aynı anda iki Google girişi: tek hesap açılır, ikisi de ona girer', twin.map((x) => x.status + (x.json && x.json.created ? ' yeni' : '')).join(', '));
  let gdup = ''; try { psql("INSERT INTO players (id, data) VALUES ('p_elle_g', '{\"id\":\"p_elle_g\",\"google\":\"" + GT.keyOf(subG) + "\"}')"); } catch (e) { gdup = String(e.stderr || e.message); }
  ok(/players_google/.test(gdup) && /duplicate key/.test(gdup), 'veritabanı aynı Google özetiyle ikinci kaydı reddediyor', gdup.split('\n')[0].slice(0, 120));
  const GM = await S.guest(PORT, 'Bağlayan'); r = await P('/api/google/bagla', { id: GM.id, token: GM.token, idToken: await gtok(subG) }); ok(r.status >= 400 && /başka bir oyun hesabına bağlı/.test(r.body), 'başka hesabın Google hesabı bağlanamaz (Postgres)', r.body.slice(0, 80));
  r = await P('/api/google/kaldir', { id: GA.id, token: GA.token }); ok(r.status === 200 && r.json.player.google === false && psql("SELECT count(*) FROM players WHERE data->>'google'='" + GT.keyOf(subG) + "'") === '0', 'kaldırma: özet kayıttan silindi');
  r = await S.get(PORT, '/yonetim/oyuncular?key=yok'); // anahtar tanımlı değil: sayfa yok
  ok(r.status === 404, 'yönetim sayfası anahtarsız kapalı');
  await S.stop(srv); srv = S.start(PORT, Object.assign({}, ENV, { ADMIN_KEY: 'pg-anahtar-1' }), LOG, true); await S.up(PORT, LOG, true);
  c = await codeFor('ayse@ornek.test'); r = await P('/api/eposta/giris', { email: 'ayse@ornek.test', code: c.code }); ok(r.status === 200 && r.json.id === A.id, 'yeniden başlatmadan sonra aynı hesaba girilir');
  // yönetim sayfası (gerçek SQL): tam adresle arama; adres sayfada gösterilmez, yalnız etiket
  const adm = (q) => S.get(PORT, '/yonetim/oyuncular?key=pg-anahtar-1&q=' + encodeURIComponent(q)), rowsOf = (b) => (b.match(/class="pl"/g) || []).length;
  r = await adm('Ayse@Ornek.test'); ok(r.status === 200 && rowsOf(r.body) === 1 && />Ayşe</.test(r.body) && /e-posta bağlı/.test(r.body), 'yönetim: tam adresle arama (büyük/küçük harf fark etmez) tek hesabı bulur, "e-posta bağlı" etiketi var', r.status + ' ' + rowsOf(r.body));
  ok(r.body.replace(/value="[^"]*"/g, '').indexOf('ornek.test') < 0, 'yönetim sayfası adresi göstermez (yalnız arama kutusunda yazılan)');
  r = await adm('yok@ornek.test'); ok(r.status === 200 && rowsOf(r.body) === 0, 'yönetim: bağlı olmayan adresle sonuç yok');
  r = await adm('Misafir'); ok(r.status === 200 && rowsOf(r.body) >= 1 && !/e-posta bağlı/.test(r.body), 'yönetim: adla arama eskisi gibi; e-postası olmayan hesapta etiket yok', r.status + ' ' + rowsOf(r.body));
  const log = fs.readFileSync(LOG, 'utf8'); ok(log.indexOf('@ornek') < 0 && !/TypeError|ReferenceError|unhandled|e-posta dizini kurulamadı/i.test(log), 'sunucu günlüğünde adres ve hata yok', (/[^\n]*(TypeError|ReferenceError|unhandled|dizini kurulamadı)[^\n]*/i.exec(log) || [''])[0].slice(0, 200));
  await S.stop(srv); box.server.close(); gk.server.close(); psql('DROP TABLE IF EXISTS players, match_log, meta CASCADE');
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(0);
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
