// Döngü hesap sistemi: misafir hesabı, seviye / tecrübe puanı (XP), jeton, dolap, günlük bonus.
// Depo: DATABASE_URL varsa Postgres (Neon vb.), yoksa yerel JSON dosyası (data/players.json — Render'da her kurulumda sıfırlanır).
'use strict';
var crypto = require('crypto'), fs = require('fs'), path = require('path');
var Economy = require('./economy.js'); // ödül, seviye, görev, günlük giriş, havuz: tek ekonomi modülü (sürümlü CONFIG)
var Mod = require('./moderation.js'); // v10.11 (K178): ad süzgeci
var Baglanti = require('./baglanti.js'); // v10.23 (K239)
var Eposta = require('./eposta.js'); // v10.24 (K274): giriş kodu e-postası
var Google = require('./google.js'); // v10.25 (K276): Google kimlik belgesinin doğrulanması (yalnız GOOGLE_GIRIS_ID tanımlıysa)

var START_COINS = Economy.CONFIG.welcomeGold;
var RESULT_GAP = parseInt(process.env.RESULT_GAP_MS) || 30000; // antrenman eli bildirimi arası en az süre
function levelOf(xp) { return Economy.levelOf(xp || 0); }

var DB = null, mem = {}, FILE = path.join(__dirname, 'data', 'players.json'), saveTimer = null, mode = 'dosya';
var catalog = {}; // ürün kimliği → fiyat (public/catalog.json'dan)

function loadCatalog(publicDir) {
  try { var arr = JSON.parse(fs.readFileSync(path.join(publicDir, 'catalog.json'), 'utf8')); catalog = {}; arr.forEach(function (c) { catalog[c.id] = c; }); } catch (e) { catalog = {}; }
  return Object.keys(catalog).length;
}
function init(opts, cb) {
  loadCatalog(opts.publicDir);
  if (process.env.DATABASE_URL) {
    var Pool;
    try { Pool = require('pg').Pool; } catch (e) { if (DB_REQUIRED) return dbFatal('pg paketi yok'); return fileMode(cb, 'pg paketi yok'); }
    DB = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5 });
    DB.query('CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated TIMESTAMPTZ DEFAULT now())')
      .then(function () { return DB.query('CREATE TABLE IF NOT EXISTS match_log (id SERIAL PRIMARY KEY, at TIMESTAMPTZ DEFAULT now(), data JSONB NOT NULL)'); }) // v9.76 ölçüm: el/maç kayıtları
      .then(function () { return DB.query("CREATE INDEX IF NOT EXISTS players_rec ON players ((data->>'rec'))").catch(function () {}); }) // v10.18: kurtarma koduyla arama
      .then(function () { return DB.query("CREATE UNIQUE INDEX IF NOT EXISTS players_email ON players ((data->>'email')) WHERE data->>'email' IS NOT NULL").catch(function (e) { console.log('e-posta dizini kurulamadı: ' + e.message); }); }) // v10.24: bir adres tek hesaba bağlanır
      .then(function () { return DB.query("CREATE UNIQUE INDEX IF NOT EXISTS players_google ON players ((data->>'google')) WHERE data->>'google' IS NOT NULL").catch(function (e) { console.log('google dizini kurulamadı: ' + e.message); }); }) // v10.25: bir Google hesabı tek oyun hesabına bağlanır
      .then(function () { mode = 'postgres'; wipeIfRequested(function () { cb(null, mode); }); })
      .catch(function (e) { if (DB_REQUIRED) return dbFatal(e.message); DB = null; fileMode(cb, e.message); });
  } else if (DB_REQUIRED) dbFatal('DATABASE_URL tanımlı değil');
  else fileMode(cb, null);
}
// v10.20: DB_REQUIRED=1 (kendi sunucumuzda açık) → veritabanına ulaşılamazsa dosya deposuna GEÇİLMEZ: sunucu dinlemeye başlamadan kapanır, hizmet yöneticisi birkaç saniye sonra
// yeniden dener. Yoksa veritabanı geç açıldığında (ör. makine yeniden başlarken) sunucu boş bir dosya deposuyla açılır, oyuncular "hesap bulunamadı" alıp yeni misafir hesabına düşerdi.
var DB_REQUIRED = /^(1|true|evet)$/i.test(String(process.env.DB_REQUIRED || '').trim());
function dbFatal(why) {
  console.log('VERİTABANINA BAĞLANILAMADI (' + String(why || '?').slice(0, 200) + '). DB_REQUIRED açık: dosya deposuna geçilmez; sunucu kapanıyor, hizmet yeniden deneyecek.');
  setTimeout(function () { process.exit(1); }, 300);
}
function fileMode(cb, why) {
  mode = 'dosya';
  wipeIfRequested(function () {
    try { mem = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { mem = {}; }
    cb(why ? new Error(why) : null, mode);
  });
}
// ---- v9.87.1 sıfırlama (SIFIRLA ortam değişkeni): açılışta bütün oyuncular, kıraathaneler, süren maçlar ve ölçüm kayıtları BİR KEZ silinir.
// Yapılan sıfırlamanın değeri meta tablosuna (dosya modunda data/meta.json) yazılır; aynı değerle sonraki açılışlarda tekrar silinmez.
// Yeni bir sıfırlama için değeri değiştirmek yeter (ör. tarih). Değişken yoksa hiçbir şey yapılmaz. Cihazlardaki eski misafir hesapları
// "Hesap bulunamadı" alır ve uygulama kendiliğinden yeni misafir hesabı açar. ----
var META_FILE = path.join(__dirname, 'data', 'meta.json'), WIPE_TAG = String(process.env.SIFIRLA || '').trim().slice(0, 60), lastWipe = null;
var SQL_PLAYERS = 'CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated TIMESTAMPTZ DEFAULT now())';
var SQL_MATCHLOG = 'CREATE TABLE IF NOT EXISTS match_log (id SERIAL PRIMARY KEY, at TIMESTAMPTZ DEFAULT now(), data JSONB NOT NULL)';
function readMeta(cb) {
  if (DB) { DB.query('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)').then(function () { return DB.query("SELECT v FROM meta WHERE k='sifirla'"); }).then(function (r) { cb(null, r.rows[0] ? r.rows[0].v : null); }).catch(function (e) { cb(e); }); return; }
  var m = {}; try { m = JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch (e) {} cb(null, m.sifirla || null);
}
function writeMeta(v, cb) {
  if (DB) { DB.query("INSERT INTO meta (k, v) VALUES ('sifirla', $1) ON CONFLICT (k) DO UPDATE SET v=$1", [v]).then(function () { cb(null); }).catch(function (e) { cb(e); }); return; }
  var m = {}; try { m = JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch (e) {} m.sifirla = v;
  var err = null; try { fs.mkdirSync(path.dirname(META_FILE), { recursive: true }); fs.writeFileSync(META_FILE, JSON.stringify(m)); } catch (e) { err = e; }
  cb(err);
}
function wipeIfRequested(cb) {
  readMeta(function (e, done) {
    if (e) { console.log('sıfırlama işareti okunamadı: ' + e.message); return cb(); }
    lastWipe = done || null;
    if (!WIPE_TAG) return cb();
    if (done === WIPE_TAG) { console.log('sıfırlama daha önce yapılmış (SIFIRLA=' + WIPE_TAG + '); veriler korunuyor'); return cb(); }
    var fin = function (err) {
      if (err) { console.log('SIFIRLAMA BAŞARISIZ: ' + err.message + ' — veriler olduğu gibi kaldı'); return cb(); }
      writeMeta(WIPE_TAG, function (e2) { if (e2) console.log('sıfırlama işareti yazılamadı: ' + e2.message); lastWipe = WIPE_TAG; mem = {}; mcount = { hands: 0, matches: 0 }; mcountReady = false; console.log('SIFIRLAMA YAPILDI (SIFIRLA=' + WIPE_TAG + '): bütün oyuncu hesapları, kıraathaneler, süren maçlar ve ölçüm kayıtları silindi'); cb(); });
    };
    if (DB) { DB.query('DROP TABLE IF EXISTS players, venues, rooms, match_log, social_rel, social_block, dm, reports').then(function () { return DB.query(SQL_PLAYERS); }).then(function () { return DB.query(SQL_MATCHLOG); }).then(function () { fin(null); }).catch(fin); return; }
    try { ['players.json', 'venues.json', 'rooms.json', 'rooms.json.tmp', 'matches.jsonl', 'social.json', 'dm.json', 'reports.jsonl'].forEach(function (f) { try { fs.unlinkSync(path.join(__dirname, 'data', f)); } catch (e) {} }); fin(null); } catch (ex) { fin(ex); }
  });
}
function flushFile() { saveTimer = null; try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(mem)); } catch (e) {} }
process.on('exit', function () { if (!DB && saveTimer) flushFile(); }); // v10.25: dosya deposunda (veritabanısız deneme kurulumu) kapanıştan hemen önceki değişiklik yazılmadan kalmasın; Postgres'te etkisiz
function get(id, cb) {
  if (!id || typeof id !== 'string' || id.length > 40) return cb(null, null);
  if (DB) DB.query('SELECT data FROM players WHERE id=$1', [id]).then(function (r) { cb(null, r.rows[0] ? r.rows[0].data : null); }).catch(function (e) { cb(e); });
  else cb(null, mem[id] || null);
}
function put(p, cb) {
  p.lastSeen = Date.now();
  if (DB) DB.query('INSERT INTO players (id, data, updated) VALUES ($1,$2,now()) ON CONFLICT (id) DO UPDATE SET data=$2, updated=now()', [p.id, JSON.stringify(p)]).then(function () { cb && cb(null); }).catch(function (e) { cb && cb(e); });
  else { mem[p.id] = p; if (!saveTimer) saveTimer = setTimeout(flushFile, 500); cb && cb(null); }
}
// v9.86 hesap kilidi: aynı hesabın oku → değiştir → yaz işlemleri sırayla yürür. Postgres modunda her okuma ayrı bir kopya
// döndürdüğü için aynı anda çalışan iki işlemden birinin yazdığı silinebiliyordu (ör. bahisli maç sonunda havuz payı ile el ödülü).
// Dosya modunda okuma/yazma zaten anlık: davranış değişmez. LOCK_MAX_MS: takılan bir veritabanı işlemi kuyruğu sonsuza dek tutmasın.
var locks = {}, LOCK_MAX_MS = 10000;
function withLock(id, task) { // task(release): işin sonunda (yazma bittikten sonra) release() bir kez çağrılır
  if (!id || typeof id !== 'string') return task(function () {});
  var q = locks[id] || (locks[id] = []); q.push(task); if (q.length === 1) runLock(id, q);
}
function runLock(id, q) {
  var task = q[0], done = false, guard = null;
  var release = function () { if (done) return; done = true; clearTimeout(guard); q.shift(); if (q.length) setImmediate(function () { runLock(id, q); }); else if (locks[id] === q) delete locks[id]; };
  guard = setTimeout(function () { console.log('hesap kilidi süre aşımı: ' + id); release(); }, LOCK_MAX_MS);
  try { task(release); } catch (e) { release(); throw e; }
}
// v10.01 (K134): yasal metin onayı — istemci ilk açılışta 18+ ve Gizlilik Politikası / Kullanım Koşulları onayını alır; sürüm metin sürümüdür (gizlilik-ve-kullanim-kosullari-v1.md).
var CONSENT_V = String(process.env.CONSENT_VERSION || '2.0'); // v10.26: yasal metinlerin 2. sürümü (24 Aralık 2026); istemcideki CONSENT_V ile aynı olmalı
function cleanConsent(c) { if (!c || typeof c !== 'object' || typeof c.v !== 'string') return null; return { v: c.v.slice(0, 10), at: typeof c.at === 'number' ? c.at : Date.now(), adult: c.adult !== false }; }
function remove(id, cb) { // v10.01: hesap silme (sosyal/mesaj/şikâyet temizliği social.js'de; burada yalnız oyuncu kaydı)
  if (!id || typeof id !== 'string') return cb(new Error('kimlik'));
  if (DB) return DB.query('DELETE FROM players WHERE id=$1', [id]).then(function (r) { cb(null, r.rowCount > 0); }).catch(cb);
  var had = !!mem[id]; delete mem[id]; if (!saveTimer) saveTimer = setTimeout(flushFile, 500); cb(null, had);
}
function addNotice(id, text, cb) { // v10.01: yönetici uyarısı — oyuncu bir sonraki girişte görür (Koşullar m. 7: gerekçeli bildirim)
  withLock(id, function (release) { get(id, function (e, p) { if (e || !p) { release(); return cb(e || new Error('Oyuncu bulunamadı.')); }
    p.notices = (p.notices || []).slice(-9); p.notices.push({ at: Date.now(), text: String(text || '').slice(0, 600) }); put(p, function (e2) { release(); cb(e2 || null); }); }); });
}
function newId() { return 'p_' + crypto.randomBytes(6).toString('hex'); }
function newToken() { return crypto.randomBytes(18).toString('hex'); }
function cleanName(n) { n = String(n || 'Oyuncu').replace(/[<>]/g, '').trim().slice(0, 14); return n || 'Oyuncu'; }
function placeholderName() { return 'Oyuncu ' + (1000 + Math.floor(Math.random() * 9000)); } // v10.11 (K178): uygunsuz ad / yönetici sıfırlaması
function hhmm(t) { var d = new Date(t + 3 * 3600000); return ('0' + d.getUTCDate()).slice(-2) + '.' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + ' ' + ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); } // Türkiye saati
// Avatar şeması (v9.69): açık alan listesi; bilinmeyen alanlar düşer. Kozmetik yuvalar: hair, beard, outfit, acc, full + gardırop yuvaları (moustache, pants, headwear, eyewear, necklace, earring, wrist)
var AVATAR_KEYS = ['v', 'name', 'gender', 'skin', 'hair', 'hairColor', 'beard', 'outfit', 'acc', 'full', 'intro', 'moustache', 'pants', 'headwear', 'eyewear', 'necklace', 'earring', 'wrist', 'makeup']; // v9.96: makyaj yuvası
var SLOT_DEFAULT = { hair: 'kisa', beard: 'yok', outfit: 'mont-mavi', acc: 'yok', full: 'yok', moustache: 'yok', pants: 'yok', headwear: 'yok', eyewear: 'yok', necklace: 'yok', earring: 'yok', wrist: 'yok', makeup: 'yok' };
function cleanAvatar(a) { if (!a || typeof a !== 'object') return null; var o = {}; AVATAR_KEYS.forEach(function (k) { var v = a[k]; if (typeof v === 'string') o[k] = v.slice(0, 40); else if (typeof v === 'number' || typeof v === 'boolean') o[k] = v; }); return o; }
// Sahip olunmayan ücretli kozmetik giyilemez: katalogdaki (k, val) eşleşmesi ücretliyse ve hesapta yoksa yuva varsayılana döner (intro ayrıca denetlenir)
function cleanCosmetics(p, av) {
  if (!av) return av;
  Object.keys(catalog).forEach(function (id) { var c = catalog[id]; if (!c || !c.k || c.cat === 'intro' || c.cat === 'tiles' || c.cat === 'theme' || c.cat === 'uses') return; if (av[c.k] === c.val && !c.free && (c.price || 0) > 0 && p.owned.indexOf(id) < 0) av[c.k] = SLOT_DEFAULT[c.k] || 'yok'; });
  return av;
}

// Skin hediyesi (8 Ekim 2026): her hesaba BİR KEZ, her skinden 1 ücretsiz kullanım — Çaktırmadan Bak ('bak') + katalogdaki Masa Giriş Skinleri (val).
// Satın alımları, dolabı ve K5 hak kuralını (sahip olunan skin → el başına hak) değiştirmez; yalnız bir kerelik ek haktır. Giriş/yenileme/yeniden açılış tekrar vermez (skinGift damgası).
function skinIds() { var ids = ['bak']; Object.keys(catalog).forEach(function (id) { var c = catalog[id]; if ((c.cat === 'intro' || c.cat === 'action') && ids.indexOf(c.val) < 0) ids.push(c.val); }); return ids; } // v9.91: aksiyon skinleri de (1 deneme)
function ensureSkinGift(p) { if (p.skinGift) return ensureNewSkinTrials(p); p.freeSkins = {}; skinIds().forEach(function (id) { p.freeSkins[id] = 1; }); p.skinGift = Date.now(); p.skinGiftNew = true; return true; }
function ensureNewSkinTrials(p) { // v9.91 (K116): sonradan eklenen skinler için eski hesaplara da 1 deneme (bildirim yok)
  var ch = false; p.freeSkins = p.freeSkins || {}; p.trialSeen = p.trialSeen || {};
  skinIds().forEach(function (id) { if (!(id in p.freeSkins) && !p.trialSeen[id]) { p.freeSkins[id] = 1; p.trialSeen[id] = 1; ch = true; } });
  return ch;
}
function ownedActions(p) { // sahip olunan (satın alınmış ya da karakterle açılan) aksiyon skinleri (val listesi)
  var g = Economy.charGrants(p.owned || []), vals = g.actions.slice();
  Object.keys(catalog).forEach(function (id) { var c = catalog[id]; if (c.cat === 'action' && (p.owned || []).indexOf(id) >= 0 && vals.indexOf(c.val) < 0) vals.push(c.val); });
  return vals;
}
function freeLeft(p, id) { return (p && p.freeSkins && p.freeSkins[id]) || 0; }
function useFreeSkin(p, id) { if (!(freeLeft(p, id) > 0)) return false; p.freeSkins[id]--; p.freeUsed = p.freeUsed || {}; p.freeUsed[id] = Date.now(); return true; }
function featuresOf(p) { // v10.21 (K222): açık/kapalı bölümler; kapalıyken oyuncunun eski kıraathanesi varsa "saklanıyor" notu için kiraathaneVar
  var F = Economy.CONFIG.features, f = { kiraathane: !!F.kiraathane, altinMasa: !!F.altinMasa, sohbet: F.sohbet !== false, eposta: Eposta.enabled() /* v10.24 */, google: Google.enabled() /* v10.25 */ }; // sohbet (v10.23, K242)
  if (!f.kiraathane) { try { if (require('./venues.js').ofOwner(p.id)) f.kiraathaneVar = true; } catch (e) {} }
  return f;
}
function publicView(p) {
  var now = Date.now(), lv = levelOf(p.xp), ec = Economy.summary(p, now);
  return { id: p.id, name: p.name, avatar: p.avatar, coins: p.coins, xp: p.xp, level: lv.level, prefs: p.prefs || {}, xpInto: lv.into, xpNeed: lv.need, owned: p.owned, stats: p.stats, econ: ec, bonusReady: !ec.login, bonusIn: ec.login ? Math.max(0, ec.nextDayAt - now) : 0, consent: p.consent ? p.consent.v : null, consentReq: CONSENT_V, notices: p.notices || [], tutorialRewarded: !!p.tutorialRewarded, mode: mode, economyVersion: Economy.CONFIG.version, features: featuresOf(p), parent: parentView(p), /* v10.23 (K243) */ email: p.email ? maskEmail(p.email) : null, /* v10.24 (K274): maskeli */ google: !!p.google, /* v10.25 (K276): yalnız bağlı mı */ freeSkins: p.freeSkins || {}, skinGiftNew: !!p.skinGiftNew, arenas: (p.arenas || ['koy']).slice(), league: Economy.leagueSummary(p, now), ads: process.env.ADS_OFF === '1' ? null : Economy.adSummary(p, now), /* v10.19 (K208) */ skinUses: p.skinUses || {}, grants: Economy.charGrants(p.owned), muteUntil: p.muteUntil > now ? p.muteUntil : 0, nameLockUntil: p.nameLockUntil > now ? p.nameLockUntil : 0, /* v10.11 (K178) */ badges: (p.badges || []).slice(-6), badgeNew: p.badgeNew || null }; // badges (v10.09, K174): sezon sonu lig rozetleri (ilk 3) // skinUses/grants (v9.88): satın alınmış kullanım hakları, karakter sahipliğiyle ücretsiz skinler // arenas (v9.86): açılmış mekânlar · league (v9.87): bu sezonun Döngü Puanı özeti
}
function takeView(p) { var v = publicView(p), dirty = false; if (p.skinGiftNew) { delete p.skinGiftNew; dirty = true; } if (p.badgeNew) { delete p.badgeNew; dirty = true; } return { view: v, dirty: dirty }; } // v10.09: yeni lig rozeti bildirimi de bir kez // hoş geldin bildirimi bir kez: bayrak ilk görünümle düşer (kayıt çağıranın tek yazmasıyla)
function create(body, cb, mut) { // mut(p): kayıt yazılmadan önce ek alan (v10.24: e-posta ile açılan hesap)
  var nm0 = cleanName(body.name), bad0 = Mod.badName(nm0); // v10.11 (K178): uygunsuz adla hesap açılmaz → "Oyuncu 1234" (istemci bu adı alır)
  var p = { id: newId(), token: newToken(), name: bad0 ? placeholderName() : nm0, avatar: cleanAvatar(body.avatar), coins: START_COINS, xp: 0, owned: [], lastBonus: 0, stats: { hands: 0, matches: 0, wins: 0 }, created: Date.now(), lastSeen: Date.now() };
  // cihazdaki eski dolap (prototipten geçiş): yalnızca ücretsiz ya da zaten var olan ürünler aktarılır, jeton aktarılmaz
  if (Array.isArray(body.owned)) body.owned.slice(0, 60).forEach(function (id) { var c = catalog[id]; if (typeof id === 'string' && c && (c.free || !c.price) && p.owned.indexOf(id) < 0) p.owned.push(id); });
  p.consent = cleanConsent(body.consent); // v10.01
  p.charMig = 1; // v9.88: yeni hesap ücretsiz dönemi görmedi; geçiş temizliği uygulanmaz (ilk /api/me satın alınmış karakteri silmesin)
  if (typeof mut === 'function') mut(p);
  ensureSkinGift(p); Economy.syncArenas(p); if (bad0 && p.avatar) p.avatar.name = p.name;
  var tv = takeView(p); if (bad0) tv.view.nameFix = { name: p.name, why: 'Bu ad kullanılamaz (topluluk kuralları). Adın "' + p.name + '" oldu; Profil\'den değiştirebilirsin.' };
  put(p, function (e) { if (e) return cb(e); cb(null, { id: p.id, token: p.token, player: tv.view }); });
}
function auth(body, cb) { // id + token doğrulaması
  get(body && body.id, function (e, p) {
    if (e) return cb(e);
    if (!p || !body.token || p.token !== body.token) return cb(new Error('Hesap bulunamadı; yeniden giriş gerekli.'), null);
    cb(null, p);
  });
}
// HTTP uçları için: hesap kilidi altında doğrula → work(p, finish); finish(hata, sonuç, yaz) — yaz=true ise kayıt bitince yanıt döner, kilit sonra açılır
function lockedAuth(body, cb, work) {
  withLock(body && body.id, function (release) {
    auth(body, function (e, p) {
      if (e) { release(); return cb(e); }
      var fin = function (err, out, save) {
        if (err || !save) { release(); return cb(err || null, out); }
        put(p, function (e2) { release(); if (e2) return cb(e2); cb(null, typeof out === 'function' ? out() : out); });
      };
      try { work(p, fin); } catch (ex) { release(); cb(ex); }
    });
  });
}
function me(body, cb) {
  lockedAuth(body, cb, function (p, fin) {
    var changed = ensureSkinGift(p); // eski hesaplar da ilk girişte bir kez alır (yalnız bir kerelik hak; alımlar değişmez)
    if (!p.charMig) { p.charMig = 1; changed = true; Economy.CONFIG.characters.forEach(function (c) { var i = p.owned.indexOf(c.id); if (i >= 0) p.owned.splice(i, 1); }); } // v9.88 geçişi (bir kez): özel karakterler ücretsiz dönemde dolaba 0 altınla girmişti; artık satın alınır (altın + seviye). Giyiliyse cleanCosmetics kendi karaktere döndürür.
    var hadArenas = !!p.arenas; if (Economy.syncArenas(p).length || !hadArenas) changed = true; // v9.86: koşulu sağlanan mekânlar hesaba yazılır (eski hesap: ilk girişte)
    if (Date.now() - (p.lastSeen || 0) > 12 * 3600000) changed = true; // v10.22: giriş tarihi (en çok 12 saatte bir) yazılır; girilmeyen hesabın süresi buna göre hesaplanır
    if (body.consent) { var cs = cleanConsent(body.consent); if (cs && (!p.consent || p.consent.v !== cs.v)) { p.consent = cs; changed = true; } } // v10.01: yasal metin onayı (sürüm değişince yeniden alınır)
    if (body.ackNotices && p.notices && p.notices.length) { p.notices = []; changed = true; } // v10.01: yönetici uyarıları görüldü
    if (body.prefs && typeof body.prefs === 'object' && typeof body.prefs.skins === 'boolean') { p.prefs = p.prefs || {}; if (p.prefs.skins !== body.prefs.skins) { p.prefs.skins = body.prefs.skins; changed = true; } } // v10.12 (K181, denge P3): Skinler açık/kapalı — oyuncunun kendi tercihi, hesapta
    var nameFix = null, nowN = Date.now(); // v10.11 (K178): ad süzgeci + yönetici sıfırlamasından sonra 24 saat ad kilidi
    if (body.name) { var n = cleanName(body.name); if (n !== p.name) {
      if (p.nameLockUntil && p.nameLockUntil > nowN) nameFix = { name: p.name, why: 'Adın yönetici tarafından değiştirildi (topluluk kuralları); ' + hhmm(p.nameLockUntil) + ' saatine kadar yeniden değiştirilemez.' };
      else if (Mod.badName(n)) nameFix = { name: p.name, why: 'Bu ad kullanılamaz (topluluk kuralları). Adın "' + p.name + '" olarak kaldı.' };
      else { p.name = n; changed = true; } } }
    if (p.nameFixNew) { nameFix = { name: p.name, why: '' }; delete p.nameFixNew; changed = true; } // yönetici sıfırlaması: istemci adı sessizce alır (gerekçe bildirimi notices ile)
    if (body.avatar) { p.avatar = cleanCosmetics(p, cleanAvatar(body.avatar)); changed = true; if (p.avatar) p.avatar.name = p.name;
      if (p.avatar && p.avatar.intro) { // Masa Giriş Skini: yalnızca sahip olunan kuşanılabilir (deneme hakkı koltuğa oturulurken ayrıca değerlendirilir)
        var okIntro = ownsIntro(p, p.avatar.intro); // v9.88: karakter sahipliğiyle açılan skin de kuşanılabilir
        if (!okIntro) delete p.avatar.intro;
      }
    }
    var tv = takeView(p); if (nameFix) tv.view.nameFix = nameFix;
    fin(null, tv.view, changed || tv.dirty);
  });
}
function skinUse(body, cb) { // bot masasında (istemci tarafı antrenman maçı) ücretsiz skin kullanımı: hesaptan 1 düşer; çevrim içi masada sunucu kendisi düşer
  lockedAuth(body, cb, function (p, fin) {
    var id = String(body.skin || ''); if (skinIds().indexOf(id) < 0) return fin(new Error('Bilinmeyen skin.')); // v9.88: skin kimliği body.skin (body.id hesap kimliğidir; eski istemci ikisini karıştırıyordu, istek hiç geçmiyordu)
    ensureSkinGift(p);
    if (body.paid) { // v9.88: satın alınmış kullanım hakkı (bot masasında istemci bildirir; çevrim içi masada sunucu kendisi düşer)
      if (!usePaidSkin(p, id)) return fin(new Error('Bu skin için satın alınmış kullanım hakkın yok.'));
      var tv2 = takeView(p); return fin(null, { player: tv2.view, left: paidLeft(p, id), paid: true }, true);
    }
    if (!useFreeSkin(p, id)) return fin(new Error('Bu skin için ücretsiz kullanım hakkın kalmadı.'));
    var tv = takeView(p);
    fin(null, { player: tv.view, left: freeLeft(p, id) }, true);
  });
}
function bonus(body, cb) { // günlük giriş ödülü (UTC günü başına bir kez)
  lockedAuth(body, cb, function (p, fin) {
    var r = Economy.loginReward(p, Date.now());
    if (!r) return fin(new Error('Günlük giriş ödülü bugün alındı; yeni gün başlayınca yenilenir.'));
    fin(null, function () { return { amount: r.gold, player: publicView(p) }; }, true);
  });
}
function tutorial(body, cb) { // eğitimi ilk tamamlama ödülü (bir kez)
  lockedAuth(body, cb, function (p, fin) {
    var r = Economy.tutorialReward(p, Date.now());
    fin(null, function () { return { reward: r, already: !r, player: publicView(p) }; }, true);
  });
}
function buy(body, cb) {
  lockedAuth(body, cb, function (p, fin) {
    var c = catalog[body.item]; if (!c) return fin(new Error('Ürün bulunamadı.'));
    var tx = typeof body.tx === 'string' ? body.tx.slice(0, 40) : ''; // v9.88: işlem kimliği — çift dokunma / yanıt kaybolup yeniden deneme ikinci tahsilat yapmaz
    if (tx && (p.txs || []).indexOf(tx) >= 0) return fin(null, { player: publicView(p), repeated: true });
    var pack = Economy.skinUseItem(c.id);
    if (pack) { // tüketilebilir kullanım paketi: sahiplik yok, tekrar alınabilir; hesaba kullanım eklenir
      if (p.coins < (c.price || 0)) return fin(new Error('Yeterli altın yok.'));
      p.coins -= (c.price || 0); p.skinUses = p.skinUses || {}; p.skinUses[pack.skin] = (p.skinUses[pack.skin] || 0) + pack.uses;
      if (tx) p.txs = (p.txs || []).concat([tx]).slice(-20);
      return fin(null, function () { return { player: publicView(p), uses: p.skinUses[pack.skin] }; }, true);
    }
    if (p.owned.indexOf(c.id) >= 0) return fin(null, { player: publicView(p), already: true });
    var needLv = Economy.itemLevel(c.id), myLv = levelOf(p.xp).level; if (needLv && myLv < needLv) return fin(new Error(c.name + ' seviye ' + needLv + ' olunca açılır (sen: seviye ' + myLv + ').')); // v9.86: seviyeyle açılan kostüm
    var price = c.free ? 0 : (c.price || 0);
    if (p.coins < price) return fin(new Error('Yeterli altın yok.')); // v10.18: "jeton" yazıyordu (para birimi altın)
    p.coins -= price; p.owned.push(c.id); if (tx) p.txs = (p.txs || []).concat([tx]).slice(-20); if (Economy.charOf(c.id)) p.charMig = 1; // v9.88: satın alınmış karakteri geçiş temizliği asla silmez
    fin(null, function () { return { player: publicView(p) }; }, true);
  });
}
// ---- v10.18: hesap kurtarma kodu. Misafir hesabı yalnız cihazdaki anahtarla tanınır; uygulama silinir ya da telefon değişirse hesap (ve satın alınan altın)
// kaybolurdu. Oyuncu Ayarlar'dan kodunu görür; giriş ekranında "Hesabımı geri yükle" ile kodu yazan cihaz aynı hesaba bağlanır (aynı anahtar: iki cihaz da girebilir).
// Kod, hesap anahtarı kadar gizlidir (kodu bilen hesaba girer): "Kodu yenile" kodu VE hesap anahtarını değiştirir → öteki cihazlardaki oturum düşer.
// Kod 12 karakter (karışan I, L, O, 0, 1 yok; ~59 bit). Deneme sınırı: IP başına 10 dakikada RECOVER_MAX (8).
var REC_ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newRecCode() { var s = ''; while (s.length < 12) { var b = crypto.randomBytes(24); for (var i = 0; i < b.length && s.length < 12; i++) if (b[i] < 248) s += REC_ALPHA[b[i] % 31]; } return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8); }
function normRec(c) { var s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (s.length !== 12) return ''; for (var i = 0; i < 12; i++) if (REC_ALPHA.indexOf(s[i]) < 0) return ''; return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8); }
function findByRec(code, cb) {
  if (DB) return DB.query("SELECT data FROM players WHERE data->>'rec' = $1 LIMIT 1", [code]).then(function (r) { cb(null, r.rows[0] ? r.rows[0].data : null); }).catch(cb);
  var hit = null; Object.keys(mem).some(function (k) { if (mem[k] && mem[k].rec === code) { hit = mem[k]; return true; } return false; }); cb(null, hit);
}
// ---- v10.23 (K243): ebeveyn kilidi. 4 haneli şifre; hesapta yalnız tuzlu özeti durur (şifrenin kendisi saklanmaz, hiçbir yanıtta ve indirilen dosyada özet de gitmez).
// buy: ödeme penceresinden önce şifre sorulur (uygulama sorar, sunucu denetler) · dm: özel mesaj ve arkadaş ekleme kapalı (sunucuda) · kilit varken
// kurtarma kodu, hesap silme ve kilidin kendisi şifre ister. 5 yanlış denemeden sonra 10 dakika beklenir. Unutulursa yönetim kaldırır (/yonetim/oyuncular).
var PAR_MAX = 5, PAR_WAIT = parseInt(process.env.PARENT_WAIT_MS) || 10 * 60000, parTries = {};
function parHash(pin, salt) { return crypto.scryptSync(String(pin), String(salt), 24, { N: 4096 }).toString('hex'); }
function parPin(x) { var s = typeof x === 'string' ? x.trim() : ''; return /^\d{4}$/.test(s) ? s : ''; }
function parentView(p) { return p.parent ? { buy: !!p.parent.buy, dm: !!p.parent.dm } : null; }
function parentReset(id) { delete parTries[id]; }
function parentCheck(p, pin) { // null: kilit yok ya da şifre doğru; aksi hâlde hata
  if (!p.parent) return null;
  var now = Date.now(), t = parTries[p.id]; if (t && now - t.at > PAR_WAIT) { delete parTries[p.id]; t = null; }
  if (t && t.n >= PAR_MAX) return new Error('Çok fazla yanlış deneme; 10 dakika sonra yeniden dene.');
  if (pin == null || pin === '') return new Error('Ebeveyn şifresi gerekli.');
  var v = parPin(pin), h = v ? Buffer.from(parHash(v, p.parent.s), 'hex') : null, k = Buffer.from(String(p.parent.h), 'hex');
  if (h && h.length === k.length && crypto.timingSafeEqual(h, k)) { delete parTries[p.id]; return null; }
  if (Object.keys(parTries).length > 5000) parTries = {};
  t = parTries[p.id] || (parTries[p.id] = { n: 0 }); t.n++; t.at = now;
  return new Error(t.n >= PAR_MAX ? 'Çok fazla yanlış deneme; 10 dakika sonra yeniden dene.' : 'Şifre yanlış. Kalan deneme: ' + (PAR_MAX - t.n) + '.');
}
function parentSet(p, pin) { var s = crypto.randomBytes(8).toString('hex'); p.parent = p.parent || { at: Date.now() }; p.parent.s = s; p.parent.h = parHash(pin, s); }
function parent(body, cb) { // POST /api/parent {id, token, op: set | check | update | off, pin, yeni?, buy?, dm?}
  lockedAuth(body, cb, function (p, fin) {
    var op = String(body.op || ''), done = function () { return { ok: true, player: publicView(p) }; };
    if (op === 'set') {
      if (p.parent) return fin(new Error('Ebeveyn kilidi zaten kurulu.')); var pin = parPin(body.pin); if (!pin) return fin(new Error('Şifre 4 rakam olmalı.'));
      if (!body.buy && !body.dm) return fin(new Error('En az bir seçeneği işaretle.'));
      parentSet(p, pin); p.parent.buy = !!body.buy; p.parent.dm = !!body.dm; return fin(null, done, true);
    }
    if (!p.parent) return fin(new Error('Ebeveyn kilidi kurulu değil.'));
    var bad = parentCheck(p, body.pin); if (bad) return fin(bad);
    if (op === 'check') return fin(null, { ok: true });
    if (op === 'off') { delete p.parent; return fin(null, done, true); }
    if (op === 'update') {
      if (body.yeni != null && body.yeni !== '') { var np = parPin(body.yeni); if (!np) return fin(new Error('Şifre 4 rakam olmalı.')); parentSet(p, np); }
      if (typeof body.buy === 'boolean') p.parent.buy = body.buy; if (typeof body.dm === 'boolean') p.parent.dm = body.dm;
      return fin(null, done, true);
    }
    fin(new Error('yok'));
  });
}
function recoveryGet(body, cb) { // POST /api/recovery/get {id, token} → {code}; ilk istekte üretilir, sonra aynı kod
  lockedAuth(body, cb, function (p, fin) {
    if (p.bot) return fin(new Error('Bu hesap için kurtarma kodu yok.'));
    var pl = parentCheck(p, body.pin); if (pl) return fin(pl); // v10.23
    if (p.rec) return fin(null, { code: p.rec });
    p.rec = newRecCode(); p.recAt = Date.now(); fin(null, function () { return { code: p.rec }; }, true);
  });
}
function recoveryRotate(body, cb) { // POST /api/recovery/rotate {id, token} → {code, token}: yeni kod + yeni hesap anahtarı (eski kod ve öteki cihazlar geçersiz)
  lockedAuth(body, cb, function (p, fin) {
    if (p.bot) return fin(new Error('Bu hesap için kurtarma kodu yok.'));
    var pl = parentCheck(p, body.pin); if (pl) return fin(pl); // v10.23
    p.rec = newRecCode(); p.recAt = Date.now(); p.token = newToken();
    fin(null, function () { return { code: p.rec, token: p.token }; }, true);
  });
}
var recTries = {}, REC_WINDOW = 600000, REC_MAX = parseInt(process.env.RECOVER_MAX) || 8;
function sweepTries(at) { var t = at || Date.now(), n = 0; Object.keys(recTries).forEach(function (k) { recTries[k] = recTries[k].filter(function (x) { return t - x < REC_WINDOW; }); if (!recTries[k].length) { delete recTries[k]; n++; } }); return n; } // v10.22: IP adresi yalnız deneme sınırı için bellekte durur; 10 dakikası dolan kayıt kendiliğinden silinir (diske hiç yazılmaz)
setInterval(function () { sweepTries(); }, 60000).unref();
function clientIp(req) { var f = req && req.headers && (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']); if (f) return String(f).split(',')[0].trim(); return (req && req.socket && req.socket.remoteAddress) || '?'; }
function recover(body, cb, req) { // POST /api/recover {code} → {id, token, player}
  var ip = clientIp(req), now = Date.now(); if (Object.keys(recTries).length > 5000) recTries = {};
  var t = recTries[ip] = (recTries[ip] || []).filter(function (x) { return now - x < REC_WINDOW; });
  if (t.length >= REC_MAX) return cb(new Error('Çok fazla deneme yapıldı; 10 dakika sonra yeniden dene.'));
  t.push(now);
  var code = normRec(body && body.code); if (!code) return cb(new Error('Kod 12 karakter olmalı (ör. ABCD-EFGH-JKMN).'));
  findByRec(code, function (e, hit) { if (e) return cb(e);
    if (!hit || hit.bot) return cb(new Error('Bu kodla bir hesap bulunamadı. Kodu kontrol et.'));
    withLock(hit.id, function (release) { get(hit.id, function (e2, p) {
      if (e2 || !p || p.rec !== code) { release(); return cb(e2 || new Error('Bu kodla bir hesap bulunamadı. Kodu kontrol et.')); }
      delete recTries[ip]; p.recUsed = (p.recUsed || 0) + 1; p.recUsedAt = now;
      put(p, function (e3) { release(); if (e3) return cb(e3); console.log('hesap kurtarma: ' + p.id + ' (' + p.recUsed + '. kez)'); cb(null, { id: p.id, token: p.token, player: publicView(p) }); }); }); });
  });
}
// ---- v10.24 (K274): e-posta ile giriş. Şifre yok: adrese 6 haneli, 10 dakika geçerli, tek kullanımlık kod gider (eposta.js). Adres hesap kaydında (p.email) durur ve
// yalnız girişte hesabı bulmak için kullanılır; oyuncunun kendi görünümünde maskeli gider, başka oyunculara hiç gitmez, hiçbir kayda yazılmaz. Kodun kendisi saklanmaz:
// bellekte tuzlu özeti durur. Sınırlar: aynı adrese 60 saniyede bir ve saatte en çok 5 kod; aynı IP adresinden 10 dakikada en çok 30 kod isteği (IP yalnız bellekte,
// kurtarma kodundaki gibi 10 dakika; mobil ağlarda ve yurt / iş yeri ağlarında çok kişi aynı adresten çıkar, sınır bu yüzden 8 değil 30); 24 saatte en çok 5000 ileti
// (eposta.js); kod başına 5 yanlış deneme. Bir adres tek hesaba bağlanır.
var EM_TTL = parseInt(process.env.EPOSTA_KOD_MS) || 10 * 60000, EM_GAP = parseInt(process.env.EPOSTA_ARALIK_MS) || 60000, EM_TRIES = 5, EM_HOUR = 3600000;
var EM_PER_ADDR = parseInt(process.env.EPOSTA_ADRES_SINIR) || 5, EM_PER_IP = parseInt(process.env.EPOSTA_IP_SINIR) || 30;
var emCodes = {}, emIp = {};
function normEmail(e) { e = String(e == null ? '' : e).trim().toLowerCase(); if (e.length < 6 || e.length > 120) return ''; return /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e) ? e : ''; }
function maskEmail(e) { e = String(e || ''); var i = e.indexOf('@'); if (i < 1) return ''; var u = e.slice(0, i); return u.slice(0, Math.min(2, Math.max(1, u.length - 1))) + '***' + e.slice(i); }
function emHash(code, salt) { return crypto.createHash('sha256').update(salt + ':' + code).digest('hex'); }
function emDup(e) { return e && /players_email|duplicate key/i.test(e.message || '') ? new Error('Bu e-posta başka bir hesaba bağlı.') : e; }
function findByEmail(email, cb) {
  if (DB) return DB.query("SELECT data FROM players WHERE data->>'email' = $1 LIMIT 1", [email]).then(function (r) { cb(null, r.rows[0] ? r.rows[0].data : null); }).catch(cb);
  var hit = null; Object.keys(mem).some(function (k) { if (mem[k] && mem[k].email === email) { hit = mem[k]; return true; } return false; }); cb(null, hit);
}
function sweepEmail(at) { // süresi dolan kodlar ve 10 dakikası dolan IP kayıtları bellekten silinir (diske hiç yazılmaz)
  var t = at || Date.now();
  Object.keys(emIp).forEach(function (k) { emIp[k] = emIp[k].filter(function (x) { return t - x < REC_WINDOW; }); if (!emIp[k].length) delete emIp[k]; });
  Object.keys(emCodes).forEach(function (k) { var c = emCodes[k]; c.sent = c.sent.filter(function (x) { return t - x < EM_HOUR; }); if (c.h && t - c.at > EM_TTL) c.h = null; if (!c.h && !c.sent.length) delete emCodes[k]; });
}
setInterval(function () { sweepEmail(); }, 60000).unref();
function emailText(code, lang) {
  if (lang === 'en') return { s: 'Döngü Americano Okey sign-in code: ' + code, t: 'Your sign-in code: ' + code + '\r\n\r\nThe code is valid for 10 minutes. Type it into the box in the game.\r\nIf you did not ask for this code, you can ignore this e-mail; nobody can sign in without the code.\r\n\r\nDöngü Americano Okey\r\n' };
  return { s: 'Döngü Americano Okey giriş kodun: ' + code, t: 'Giriş kodun: ' + code + '\r\n\r\nKod 10 dakika geçerlidir. Oyundaki kutuya yaz.\r\nBu kodu sen istemediysen bu e-postayı yok sayabilirsin; kod yazılmadan hesabına girilemez.\r\n\r\nDöngü Americano Okey\r\n' };
}
function emailCode(body, cb, req) { // POST /api/eposta/kod {email, lang} → {ok, wait}: adrese kod gönderir (hesap var mı yok mu bildirmez)
  if (!Eposta.enabled()) return cb(new Error('E-posta ile giriş şu an kapalı.'));
  var email = normEmail(body && body.email); if (!email) return cb(new Error('Geçerli bir e-posta adresi yaz.'));
  var ip = clientIp(req), now = Date.now(); if (Object.keys(emIp).length > 5000) emIp = {}; if (Object.keys(emCodes).length > 20000) sweepEmail(now);
  var c = emCodes[email] || (emCodes[email] = { h: null, salt: '', at: 0, tries: 0, sent: [] });
  c.sent = c.sent.filter(function (x) { return now - x < EM_HOUR; });
  var last = c.sent.length ? c.sent[c.sent.length - 1] : 0;
  if (c.h && now - c.at <= EM_TTL && now - last < EM_GAP) return cb(null, { ok: true, wait: Math.ceil((EM_GAP - (now - last)) / 1000), again: true }); // az önce gönderilen kod geçerli: yenisi gönderilmez
  if (now - last < EM_GAP) return cb(new Error('Yeni kod için ' + Math.ceil((EM_GAP - (now - last)) / 1000) + ' saniye bekle.'));
  if (c.sent.length >= EM_PER_ADDR) return cb(new Error('Bu adrese çok fazla kod gönderildi; bir saat sonra yeniden dene.'));
  var t = emIp[ip] = (emIp[ip] || []).filter(function (x) { return now - x < REC_WINDOW; });
  if (t.length >= EM_PER_IP) return cb(new Error('Çok fazla kod istendi; 10 dakika sonra yeniden dene.'));
  var code = String(crypto.randomInt(0, 1000000)); while (code.length < 6) code = '0' + code;
  var salt = crypto.randomBytes(8).toString('hex'), tx = emailText(code, body && body.lang === 'en' ? 'en' : 'tr');
  t.push(now); c.sent.push(now); c.h = emHash(code, salt); c.salt = salt; c.at = now; c.tries = 0;
  Eposta.send(email, tx.s, tx.t, function (e) {
    if (e) { console.log('giriş kodu e-postası gönderilemedi: ' + e.message); if (c.at === now) { c.h = null; c.sent.pop(); } return cb(new Error('Kod e-postası gönderilemedi; biraz sonra yeniden dene.')); }
    cb(null, { ok: true, wait: Math.ceil(EM_GAP / 1000) });
  });
}
function emailCheck(email, code) { // null: kod doğru (ve tüketildi); aksi hâlde hata
  var c = emCodes[email], now = Date.now(); code = String(code == null ? '' : code).replace(/\s+/g, '');
  if (!c || !c.h || now - c.at > EM_TTL) return new Error('Kodun süresi doldu ya da kod istenmedi; yeni kod iste.');
  if (c.tries >= EM_TRIES) return new Error('Çok fazla yanlış deneme; yeni kod iste.');
  var a = Buffer.from(emHash(code, c.salt), 'hex'), b = Buffer.from(c.h, 'hex');
  if (!/^\d{6}$/.test(code) || a.length !== b.length || !crypto.timingSafeEqual(a, b)) { c.tries++; return new Error(c.tries >= EM_TRIES ? 'Çok fazla yanlış deneme; yeni kod iste.' : 'Kod yanlış. Kalan deneme: ' + (EM_TRIES - c.tries) + '.'); }
  c.h = null; return null; // tek kullanımlık
}
// Cihazdaki hesapta ebeveyn kilidi varsa giriş ekranından başka hesaba geçilmez, yeni hesap da açılmaz: kilit, yeni bir hesaba geçilerek atlanamaz (K243).
// Kilitli hesabın kendi adresiyle girişi serbesttir. Adres bağlamak isteyen Ayarlar → Hesap'ı kullanır (şifre sorulur).
var EM_LOCKED = 'Bu cihazdaki hesapta ebeveyn kilidi var. E-postanı bu hesaba Ayarlar → Hesap bölümünden bağlayabilirsin; başka hesaba geçmek için önce kilidi kaldır.';
function deviceLocked(body, own, cb) { // cb(true): cihazdaki (anahtarı doğrulanan) hesap kilitli ve girişte kullanılan kimlik (adres / Google hesabı) onun değil; own(p) → kimlik bu hesabın mı
  if (!(body && body.id && body.token)) return cb(false);
  auth(body, function (e, p) { cb(!e && !!p && !p.bot && !!p.parent && !own(p)); });
}
function emailLogin(body, cb, req) { // POST /api/eposta/giris {email, code, [id, token], name, avatar, owned, consent} → {id, token, player, created | linked}
  if (!Eposta.enabled()) return cb(new Error('E-posta ile giriş şu an kapalı.'));
  body = body || {}; var email = normEmail(body.email); if (!email) return cb(new Error('Geçerli bir e-posta adresi yaz.'));
  deviceLocked(body, function (p) { return p.email === email; }, function (locked) {
  if (locked) return cb(new Error(EM_LOCKED)); // kod harcanmadan
  var bad = emailCheck(email, body.code); if (bad) return cb(bad);
  var now = Date.now();
  withLock('eposta:' + email, function (relE) {
    var out = function (e, o) { relE(); cb(emDup(e), o); };
    findByEmail(email, function (e, hit) {
      if (e) return out(e);
      if (hit && !hit.bot) return withLock(hit.id, function (release) { get(hit.id, function (e2, p) { // adres bir hesaba bağlı: o hesaba girilir
        if (e2 || !p || p.email !== email) { release(); return out(e2 || new Error('Hesap bulunamadı; yeniden dene.')); }
        p.emailUsedAt = now; put(p, function (e3) { release(); if (e3) return out(e3); console.log('e-posta ile giriş: ' + p.id); out(null, { id: p.id, token: p.token, player: publicView(p) }); }); }); });
      // adres kimseye bağlı değil: cihazdaki misafir hesabı doğrulanırsa adres ona bağlanır (ilerleme korunur), yoksa yeni hesap açılır
      var fresh = function () { create(body, function (e4, o) { if (!e4 && o) { o.created = true; console.log('e-posta ile yeni hesap: ' + o.id); } out(e4, o); }, function (p) { p.email = email; p.emailAt = now; }); };
      if (!(body.id && body.token)) return fresh();
      withLock(String(body.id), function (release) { auth(body, function (e5, p) {
        if (!e5 && p && !p.bot && p.parent) { release(); return out(new Error(EM_LOCKED)); } // kilit bu arada kurulduysa
        if (e5 || !p || p.bot || p.email) { release(); return fresh(); } // cihazdaki hesap doğrulanamadı ya da zaten başka adrese bağlı: bu adres için yeni hesap
        p.email = email; p.emailAt = now; put(p, function (e6) { release(); if (e6) return out(e6); console.log('e-posta bağlandı (girişte): ' + p.id); out(null, { id: p.id, token: p.token, player: publicView(p), linked: true }); }); }); });
    });
  });
  });
}
function emailLink(body, cb) { // POST /api/eposta/bagla {id, token, email, code, pin} → {ok, player}: açık hesaba e-posta bağlar
  if (!Eposta.enabled()) return cb(new Error('E-posta ile giriş şu an kapalı.'));
  var email = normEmail(body && body.email); if (!email) return cb(new Error('Geçerli bir e-posta adresi yaz.'));
  withLock('eposta:' + email, function (relE) { // kilit sırası emailLogin ile aynı: önce adres, sonra hesap
  lockedAuth(body, function (e, o) { relE(); cb(emDup(e), o); }, function (p, fin) {
    if (p.bot) return fin(new Error('Bu hesaba e-posta bağlanamaz.'));
    var pl = parentCheck(p, body.pin); if (pl) return fin(pl); // ebeveyn kilidi varken şifre ister (kurtarma kodundaki gibi)
    var bad = emailCheck(email, body.code); if (bad) return fin(bad);
    findByEmail(email, function (e, hit) {
      if (e) return fin(e);
      if (hit && hit.id !== p.id) return fin(new Error('Bu e-posta başka bir hesaba bağlı. O hesaba geçmek için giriş ekranında "E-posta ile Giriş"i kullan.'));
      p.email = email; p.emailAt = Date.now(); fin(null, function () { return { ok: true, player: publicView(p) }; }, true);
    });
  });
  });
}
function emailUnlink(body, cb) { // POST /api/eposta/kaldir {id, token, pin} → {ok, player}: adres hesap kaydından silinir
  lockedAuth(body, cb, function (p, fin) {
    var pl = parentCheck(p, body.pin); if (pl) return fin(pl);
    if (!p.email) return fin(null, { ok: true, player: publicView(p) });
    delete p.email; delete p.emailAt; delete p.emailUsedAt; fin(null, function () { return { ok: true, player: publicView(p) }; }, true);
  });
}
// ---- v10.25 (K276): Google ile giriş. Uygulama Android'in giriş penceresini açar (yalnız oyuncu düğmeye basınca), Google'ın verdiği kimlik belgesini buraya
// yollar; google.js belgeyi doğrular. Hesap kaydında yalnız Google'ın hesabı tanıtan numarasının özeti durur (p.google); belgedeki e-posta, ad ve resim okunmaz.
// Tekrar saldırısına karşı: giriş penceresinden önce buradan tek kullanımlık bir değer (nonce) alınır, 5 dakika geçerlidir, belgeyle geri gelir ve bir kez kullanılır.
// Kurallar e-posta ile girişle aynı: kimlik bir hesaba bağlıysa o hesaba girilir; değilse cihazdaki (anahtarı doğrulanan, Google'a bağlı olmayan) hesaba bağlanır;
// o da yoksa yeni hesap açılır. Cihazdaki hesap ebeveyn kilitliyse buradan başka hesaba geçilmez, yeni hesap açılmaz (K279).
var G_TTL = parseInt(process.env.GOOGLE_NONCE_MS) || 5 * 60000, G_PER_IP = parseInt(process.env.GOOGLE_IP_SINIR) || 30, gNonces = {}, gIp = {};
var G_LOCKED = 'Bu cihazdaki hesapta ebeveyn kilidi var. Google hesabını bu hesaba Ayarlar → Hesap bölümünden bağlayabilirsin; başka hesaba geçmek için önce kilidi kaldır.';
var G_BAD = 'Google girişi doğrulanamadı; yeniden dene.';
function gDup(e) { return e && /players_google|duplicate key/i.test(e.message || '') ? new Error('Bu Google hesabı başka bir oyun hesabına bağlı.') : e; }
function findByGoogle(key, cb) {
  if (DB) return DB.query("SELECT data FROM players WHERE data->>'google' = $1 LIMIT 1", [key]).then(function (r) { cb(null, r.rows[0] ? r.rows[0].data : null); }).catch(cb);
  var hit = null; Object.keys(mem).some(function (k) { if (mem[k] && mem[k].google === key) { hit = mem[k]; return true; } return false; }); cb(null, hit);
}
function sweepGoogle(at) { var t = at || Date.now(); Object.keys(gNonces).forEach(function (k) { if (gNonces[k] < t) delete gNonces[k]; }); Object.keys(gIp).forEach(function (k) { gIp[k] = gIp[k].filter(function (x) { return t - x < REC_WINDOW; }); if (!gIp[k].length) delete gIp[k]; }); }
setInterval(function () { sweepGoogle(); }, 60000).unref();
function googleNonce(body, cb, req) { // POST /api/google/nonce → {nonce}: giriş penceresi açılmadan önce alınır (hesap gerekmez)
  if (!Google.enabled()) return cb(new Error('Google ile giriş şu an kapalı.'));
  var ip = clientIp(req), now = Date.now(); if (Object.keys(gIp).length > 5000) gIp = {}; if (Object.keys(gNonces).length > 20000) sweepGoogle(now);
  var t = gIp[ip] = (gIp[ip] || []).filter(function (x) { return now - x < REC_WINDOW; });
  if (t.length >= G_PER_IP) return cb(new Error('Çok fazla giriş denemesi; 10 dakika sonra yeniden dene.'));
  t.push(now); var n = crypto.randomBytes(24).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); gNonces[n] = now + G_TTL;
  cb(null, { nonce: n });
}
function googleCheck(idToken, cb) { // cb(Error) ya da cb(null, key): belge doğru, nonce bizim ve ilk kez kullanılıyor
  Google.verify(idToken, function (e, g) {
    if (e) return cb(e);
    var t = g.nonce ? gNonces[g.nonce] : 0; if (g.nonce) delete gNonces[g.nonce]; // tek kullanımlık
    if (!t || Date.now() > t) { console.log('google girişi reddedildi: nonce'); return cb(new Error(G_BAD)); }
    cb(null, g.key);
  });
}
function googleLogin(body, cb, req) { // POST /api/google/giris {idToken, [id, token], name, avatar, owned, consent} → {id, token, player, created | linked}
  if (!Google.enabled()) return cb(new Error('Google ile giriş şu an kapalı.'));
  body = body || {};
  googleCheck(body.idToken, function (e0, key) {
    if (e0) return cb(e0);
    deviceLocked(body, function (p) { return p.google === key; }, function (locked) {
      if (locked) return cb(new Error(G_LOCKED));
      var now = Date.now();
      withLock('google:' + key, function (relG) {
        var out = function (e, o) { relG(); cb(gDup(e), o); };
        findByGoogle(key, function (e, hit) {
          if (e) return out(e);
          if (hit && !hit.bot) return withLock(hit.id, function (release) { get(hit.id, function (e2, p) { // Google hesabı bir oyun hesabına bağlı: o hesaba girilir
            if (e2 || !p || p.google !== key) { release(); return out(e2 || new Error('Hesap bulunamadı; yeniden dene.')); }
            p.googleUsedAt = now; put(p, function (e3) { release(); if (e3) return out(e3); console.log('google ile giriş: ' + p.id); out(null, { id: p.id, token: p.token, player: publicView(p) }); }); }); });
          var fresh = function () { create(body, function (e4, o) { if (!e4 && o) { o.created = true; console.log('google ile yeni hesap: ' + o.id); } out(e4, o); }, function (p) { p.google = key; p.googleAt = now; }); };
          if (!(body.id && body.token)) return fresh();
          withLock(String(body.id), function (release) { auth(body, function (e5, p) {
            if (!e5 && p && !p.bot && p.parent) { release(); return out(new Error(G_LOCKED)); } // kilit bu arada kurulduysa
            if (e5 || !p || p.bot || p.google) { release(); return fresh(); } // cihazdaki hesap doğrulanamadı ya da başka bir Google hesabına bağlı: bu kimlik için yeni hesap
            p.google = key; p.googleAt = now; put(p, function (e6) { release(); if (e6) return out(e6); console.log('google bağlandı (girişte): ' + p.id); out(null, { id: p.id, token: p.token, player: publicView(p), linked: true }); }); }); });
        });
      });
    });
  });
}
function googleLink(body, cb) { // POST /api/google/bagla {id, token, idToken, pin} → {ok, player}: açık hesaba Google hesabı bağlar
  if (!Google.enabled()) return cb(new Error('Google ile giriş şu an kapalı.'));
  body = body || {};
  auth(body, function (e, p0) { // önce hesap ve ebeveyn şifresi (yanlış şifre Google girişini boşa harcatmasın), sonra belge
    if (e) return cb(e); if (p0.bot) return cb(new Error('Bu hesaba Google hesabı bağlanamaz.'));
    var pl0 = parentCheck(p0, body.pin); if (pl0) return cb(pl0);
    googleCheck(body.idToken, function (e1, key) {
      if (e1) return cb(e1);
      withLock('google:' + key, function (relG) { // kilit sırası girişle aynı: önce kimlik, sonra hesap
        lockedAuth(body, function (e2, o) { relG(); cb(gDup(e2), o); }, function (p, fin) {
          if (p.bot) return fin(new Error('Bu hesaba Google hesabı bağlanamaz.'));
          if (p.parent && !p0.parent) return fin(new Error('Ebeveyn şifresi gerekli.')); // kilit bu arada kurulduysa
          findByGoogle(key, function (e3, hit) {
            if (e3) return fin(e3);
            if (hit && hit.id !== p.id) return fin(new Error('Bu Google hesabı başka bir oyun hesabına bağlı. O hesaba geçmek için giriş ekranında "Google ile Giriş"i kullan.'));
            p.google = key; p.googleAt = Date.now(); fin(null, function () { return { ok: true, player: publicView(p) }; }, true);
          });
        });
      });
    });
  });
}
function googleUnlink(body, cb) { // POST /api/google/kaldir {id, token, pin} → {ok, player}: bağ hesap kaydından silinir
  lockedAuth(body, cb, function (p, fin) {
    var pl = parentCheck(p, body.pin); if (pl) return fin(pl);
    if (!p.google) return fin(null, { ok: true, player: publicView(p) });
    delete p.google; delete p.googleAt; delete p.googleUsedAt; fin(null, function () { return { ok: true, player: publicView(p) }; }, true);
  });
}
function loginOptions(body, cb) { // POST /api/giris/secenekler [id, token] → {eposta, google[, googleId][, kilit]}: giriş ekranı hangi düğmeleri göstersin (hesap gerekmez); kilit: cihazdaki hesapta ebeveyn kilidi var
  var o = { eposta: Eposta.enabled(), google: Google.enabled() }; if (o.google) o.googleId = Google.clientId(); // istemci kimliği uygulamaya buradan gider (depoya yazılmaz)
  if (!(body && body.id && body.token)) return cb(null, o);
  auth(body, function (e, p) { if (!e && p && !p.bot && p.parent) o.kilit = true; cb(null, o); });
}
function grant(acc, fn, cb) { // sunucu içi: oyuncuyu doğrula (id+token), fn ile değiştir (Economy.* çağrıları fn içinde), kaydet; fn hata atarsa kayıt değişmez. v9.86: hesap kilidi altında
  withLock(acc && acc.id, function (release) {
    auth(acc, function (e, p) {
      if (e || !p) { release(); return cb && cb(e || new Error('yok')); }
      var out; try { out = fn(p) || {}; } catch (ex) { release(); return cb && cb(ex); }
      put(p, function (e2) { release(); cb && cb(e2, out, publicView(p)); });
    });
  });
}
// v10.07 (K164): yönetim — oyuncu arama ve hesap düzeltme (altın, seviye, hediye). Yalnız server.js'in ADMIN_KEY'li /yonetim/oyuncular sayfası çağırır.
function search(q, cb) { // ada (içerir, büyük/küçük harf duyarsız) ya da tam kimliğe göre en çok 40 oyuncu; boş arama: son görülenler
  q = String(q || '').trim().slice(0, 40);
  var done = function (rows) { cb(null, rows.slice(0, 40)); };
  if (DB) {
    var like = '%' + q.replace(/[\\%_]/g, function (c) { return '\\' + c; }) + '%';
    var sql = q ? "SELECT data FROM players WHERE id=$1 OR data->>'name' ILIKE $2 OR data->>'email' = lower($1) ORDER BY updated DESC LIMIT 40" : "SELECT data FROM players WHERE (data->>'bot') IS DISTINCT FROM 'true' ORDER BY updated DESC LIMIT 40"; // v10.09: boş aramada gizli botlar listelenmez (adla/kimlikle aranınca görünür, işaretli)
    DB.query(sql, q ? [q, like] : []).then(function (r) { done(r.rows.map(function (x) { return typeof x.data === 'string' ? JSON.parse(x.data) : x.data; })); }).catch(function (e) { cb(e, []); });
    return;
  }
  var lq = q.toLocaleLowerCase('tr-TR');
  done(Object.keys(mem).map(function (k) { return mem[k]; }).filter(function (p) { return p && (q ? (p.id === q || String(p.name || '').toLocaleLowerCase('tr-TR').indexOf(lq) >= 0 || (p.email && p.email === q.toLowerCase())) : !p.bot); }).sort(function (a, b) { return (b.lastSeen || 0) - (a.lastSeen || 0); }));
}
function awardSeasonBadges(now, cb) { // v10.09 (K174): biten sezonun ilk 3'üne kalıcı rozet (bir kez; meta 'lig_rozet' = sezon). Sunucu açılışında ve saatte bir denenir.
  now = now || Date.now(); var prev = Economy.prevSeasonKey(now);
  metaGet('lig_rozet', function (e, done) {
    if (e) return cb && cb(e); if (done === prev) return cb && cb(null, []);
    leagueRows(function (e2, lb) {
      if (e2) return cb && cb(e2);
      var top = (lb.prevSeason === prev ? lb.prev : []).slice(0, 3), out = [], i = 0;
      var next = function () {
        if (i >= top.length) { metaSet('lig_rozet', prev, function () { if (out.length) console.log('lig rozetleri (' + prev + '): ' + out.map(function (x) { return x.rank + '. ' + x.name; }).join(', ')); cb && cb(null, out); }); return; }
        var x = top[i], rank = ++i;
        adminEdit(x.id, function (p) { if (p.bot) throw new Error('bot'); p.badges = p.badges || []; if (!p.badges.some(function (b) { return b.season === prev; })) { p.badges.push({ season: prev, rank: rank, points: x.points }); p.badgeNew = { season: prev, rank: rank }; } return {}; }, function () { out.push({ rank: rank, name: x.name, id: x.id }); next(); });
      };
      next();
    }, now);
  });
}
function listBots(cb) { // v10.09 (K171): gizli bot hesapları (data.bot = true)
  if (DB) { DB.query("SELECT data FROM players WHERE data->>'bot' = 'true'").then(function (r) { cb(null, r.rows.map(function (x) { return typeof x.data === 'string' ? JSON.parse(x.data) : x.data; })); }).catch(function (e) { cb(e, []); }); return; }
  cb(null, Object.keys(mem).map(function (k) { return mem[k]; }).filter(function (p) { return p && p.bot; }));
}
function metaGet(k, cb) { // v10.09: genel anahtar-değer (lig rozeti dağıtımı gibi bir kez yapılan işler)
  if (DB) { DB.query('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)').then(function () { return DB.query('SELECT v FROM meta WHERE k=$1', [k]); }).then(function (r) { cb(null, r.rows[0] ? r.rows[0].v : null); }).catch(function (e) { cb(e); }); return; }
  var m = {}; try { m = JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch (e) {} cb(null, m[k] == null ? null : m[k]);
}
function metaSet(k, v, cb) {
  if (DB) { DB.query('INSERT INTO meta (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v=$2', [k, v]).then(function () { cb && cb(null); }).catch(function (e) { cb && cb(e); }); return; }
  var m = {}; try { m = JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch (e) {} m[k] = v;
  var err = null; try { fs.mkdirSync(path.dirname(META_FILE), { recursive: true }); fs.writeFileSync(META_FILE, JSON.stringify(m)); } catch (e) { err = e; }
  if (cb) cb(err); // geri çağrı try dışında (içinde hata atarsa iki kez çağrılmasın)
}
function adminEdit(id, fn, cb) { // kimlikle (token istemeden) kilit altında oku → fn ile değiştir → yaz; fn hata atarsa kayıt değişmez
  if (!id || typeof id !== 'string') return cb(new Error('kimlik'));
  withLock(id, function (release) {
    get(id, function (e, p) {
      if (e || !p) { release(); return cb(e || new Error('Oyuncu bulunamadı.')); }
      var out; try { out = fn(p) || {}; } catch (ex) { release(); return cb(ex); }
      put(p, function (e2) { release(); cb(e2, out, p); });
    });
  });
}
function inactiveIds(days, paidDays, limit, cb) { // v10.22: days gündür girilmeyen hesaplar (satın alma yapılmış hesapta paidDays); gizli botlar hariç
  var t = Date.now(), t1 = t - days * 86400000, t2 = t - paidDays * 86400000;
  if (DB) return DB.query("SELECT id FROM players WHERE (data->>'bot') IS DISTINCT FROM 'true' AND updated < to_timestamp($1::double precision / 1000) AND (COALESCE(data->'iap', '{}'::jsonb) = '{}'::jsonb OR updated < to_timestamp($2::double precision / 1000)) ORDER BY updated LIMIT $3", [t1, t2, limit]).then(function (r) { cb(null, r.rows.map(function (x) { return x.id; })); }).catch(function (e) { cb(e, []); });
  cb(null, Object.keys(mem).map(function (k) { return mem[k]; }).filter(function (p) { var s = p && (p.lastSeen || p.created) || 0; return p && !p.bot && s > 0 && s < (p.iap && Object.keys(p.iap).length ? t2 : t1); }).sort(function (a, b) { return a.lastSeen - b.lastSeen; }).slice(0, limit).map(function (p) { return p.id; }));
}
function catalogItem(id) { return (catalog && catalog[id]) || null; }
function catalogList() { return Object.keys(catalog || {}).map(function (k) { return catalog[k]; }); }
function releaseEscrows(cb, keep) { // sunucu açılışı: yarım kalan emanetler iade edilir (v9.85: keep — kayıttan geri yüklenen ya da süren masada oturan hesaplar — hariç). v9.86: her hesap kilit altında yeniden okunur
  var n = 0; keep = keep || {};
  var refund = function (ids) {
    var left = ids.length; if (!left) return cb && cb(0);
    ids.forEach(function (id) {
      withLock(id, function (release) {
        get(id, function (e, p) {
          var fin = function () { release(); if (--left === 0) cb && cb(n); };
          if (e || !p || !p.escrow || keep[id]) return fin();
          p.coins = (p.coins || 0) + p.escrow.amount; delete p.escrow; n++; put(p, fin);
        });
      });
    });
  };
  if (DB) { DB.query("SELECT data->>'id' AS id FROM players WHERE data ? 'escrow'").then(function (r) { refund(r.rows.map(function (x) { return x.id; }).filter(function (id) { return id && !keep[id]; })); }).catch(function () { cb && cb(-1); }); return; }
  refund(Object.keys(mem).filter(function (id) { var p = mem[id]; return p && p.escrow && !keep[id]; }));
}
function result(body, cb) { // botlara karşı tek oyuncu (antrenman) sonucu: istemci bildirir; her el için antrenman ödülü (günde ilk 5), sıralama bonusu yok
  lockedAuth(body, cb, function (p, fin) {
    var hands = Math.min(12, Math.max(1, parseInt(body.hands) || 1)), now = Date.now();
    var minGap = hands * RESULT_GAP; // el başına en az 30 sn geçmiş olmalı (hızlı sahte bildirim engeli)
    if (now - (p.lastResult || 0) < minGap) return fin(new Error('Çok hızlı maç bildirimi.'));
    var gold = 0, xp = 0, lines = [], lu = null;
    for (var i = 0; i < hands; i++) { var r = Economy.settleTraining(p, { ranks: [1, 2, 3, 4], me: 0, humans: 1 }, now); gold += r.gold; xp += r.xp; if (r.levelUp) lu = r.levelUp; lines = lines.concat(r.lines); }
    p.lastResult = now;
    fin(null, function () { return { reward: { handXp: xp, coins: gold, levelUp: lu, lines: lines, training: true }, player: publicView(p) }; }, true);
  });
}
// ---- v9.87 lig (K108): liderlik tablosu. Bu sezon en az bir lig maçı olan hesaplar; 20 sn önbellek (lig maçı bitince sunucu tazeler).
// Yanıtta hesap kimliği yok (yalnız ad, seviye, puan); istek sahibinin satırı "me" ile işaretlenir. ----
var LB_TTL = parseInt(process.env.LEAGUE_CACHE_MS) || 20000, lbCache = { at: 0, season: null, rows: null, prev: null, prevSeason: null };
function leagueChanged() { lbCache.at = 0; }
function leagueRows(cb, at) { // at (v10.09): rozet dağıtımında hesap zamanı (test); verilmezse şimdi
  var now = at || Date.now(), sk = Economy.seasonKey(now), pk = Economy.prevSeasonKey(now);
  if (!at && lbCache.rows && lbCache.season === sk && now - lbCache.at < LB_TTL) return cb(null, lbCache);
  var build = function (list) {
    var cur = [], prev = [];
    list.forEach(function (x) {
      var L = x.league; if (!L || typeof L !== 'object') return;
      if (L.season === sk && L.matches > 0) cur.push({ id: x.id, name: x.name || 'Oyuncu', level: levelOf(x.xp).level, points: L.points || 0, matches: L.matches || 0, wins: L.wins || 0 });
      var pe = L.season === pk ? L : (L.past || []).filter(function (q) { return q && q.season === pk; })[0];
      if (pe && pe.matches > 0) prev.push({ id: x.id, name: x.name || 'Oyuncu', points: pe.points || 0, matches: pe.matches || 0, wins: pe.wins || 0 });
    });
    var cmp = function (a, b) { return (b.points - a.points) || (b.wins - a.wins) || (a.matches - b.matches) || String(a.name).localeCompare(String(b.name), 'tr'); };
    cur.sort(cmp); prev.sort(cmp);
    var res = { at: now, season: sk, prevSeason: pk, rows: cur, prev: prev };
    if (!at) lbCache = res;
    cb(null, res);
  };
  if (DB) DB.query("SELECT data->>'id' AS id, data->>'name' AS name, data->>'xp' AS xp, data->'league' AS league FROM players WHERE data ? 'league'").then(function (r) { build(r.rows.map(function (x) { var L = x.league; if (typeof L === 'string') { try { L = JSON.parse(L); } catch (e) { L = null; } } return { id: x.id, name: x.name, xp: +x.xp || 0, league: L }; })); }).catch(function (e) { cb(e); });
  else build(Object.keys(mem).map(function (k) { return mem[k]; }).filter(function (p) { return p && p.league; }));
}
function leaderboard(body, cb) { // POST /api/lig {id, token}: bu sezonun ilk 50'si + isteyenin sırası + geçen sezonun ilk 3'ü
  leagueRows(function (e, lb) {
    if (e) return cb(e);
    var now = Date.now(), C = Economy.CONFIG.league;
    var finish = function (myId) {
      var top = lb.rows.slice(0, C.top).map(function (x, i) { var o = { rank: i + 1, id: x.id, name: x.name, level: x.level, points: x.points, matches: x.matches, wins: x.wins }; if (myId && x.id === myId) o.me = true; return o; }); // v10.00 (K124): id → lider tablosundan profil kartı / arkadaş ekleme (kimlik masadaki oyuncu kartında zaten paylaşılıyor)
      var mine = null; if (myId) for (var i = 0; i < lb.rows.length; i++) if (lb.rows[i].id === myId) { var m = lb.rows[i]; mine = { rank: i + 1, points: m.points, matches: m.matches, wins: m.wins }; break; }
      var prev = lb.prev.length ? { season: lb.prevSeason, label: Economy.seasonLabel(lb.prevSeason), total: lb.prev.length, top: lb.prev.slice(0, 3).map(function (x, i) { var o = { rank: i + 1, name: x.name, points: x.points, matches: x.matches }; if (myId && x.id === myId) o.me = true; return o; }) } : null;
      cb(null, { season: lb.season, label: Economy.seasonLabel(lb.season), endsAt: Economy.seasonEndsAt(now), total: lb.rows.length, top: top, me: mine, prev: prev });
    };
    if (body && body.id && body.token) auth(body, function (e2, p) { finish(!e2 && p ? p.id : null); }); else finish(null);
  });
}
var routes = []; // ek modüller (kıraathane vb.): {prefix, fn(url, body, cb)}
function route(prefix, fn) { routes.push({ prefix: prefix, fn: fn }); }
// HTTP: POST /api/... JSON gövde
function handleHttp(req, res, url) {
  if (url.indexOf('/api/') !== 0) return false;
  if (req.method !== 'POST') { res.writeHead(405); res.end(); return true; }
  var chunks = [], size = 0, most = url.indexOf('/api/iap/') === 0 ? 100000 : 20000; // v10.27: App Store'un imzalı kayıtları sertifikalarıyla birlikte gelir (kayıt başına yaklaşık 6 KB)
  req.on('data', function (c) { size += c.length; if (size > most) { req.destroy(); return; } chunks.push(c); });
  req.on('end', function () {
    var body = {}; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) {}
    var done = function (e, out) {
      if (!e) Baglanti.who(req, url, body, out); // v10.23: hesabı doğrulanmış istekte oyuncu kimliği
      res.writeHead(e ? 400 : 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(e ? { error: e.message } : out));
    };
    var fn = { '/api/guest': create, '/api/me': me, '/api/bonus': bonus, '/api/buy': buy, '/api/result': result, '/api/tutorial': tutorial, '/api/skinuse': skinUse, '/api/lig': leaderboard, '/api/recovery/get': recoveryGet, '/api/recovery/rotate': recoveryRotate, '/api/recover': recover, '/api/parent': parent /* v10.23 */, '/api/eposta/kod': emailCode, '/api/eposta/giris': emailLogin, '/api/eposta/bagla': emailLink, '/api/eposta/kaldir': emailUnlink, '/api/giris/secenekler': loginOptions /* v10.24 (K274) */, '/api/google/nonce': googleNonce, '/api/google/giris': googleLogin, '/api/google/bagla': googleLink, '/api/google/kaldir': googleUnlink /* v10.25 (K276) */ }[url]; // v10.18: kurtarma kodu
    if (!fn) { for (var i = 0; i < routes.length; i++) if (url.indexOf(routes[i].prefix) === 0) { try { routes[i].fn(url, body, done); } catch (ex) { done(ex); } return; } res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"error":"yok"}'); return; }
    fn(body, done, req);
  });
  return true;
}
// ---- Maç kaydı (v9.76 ölçüm): el başına ve maç başına bir satır; dosya modunda data/matches.jsonl, Postgres'te match_log. Kişisel veri yok (hesap kimliği yazılmaz). ----
var MLOG = path.join(__dirname, 'data', 'matches.jsonl'), mcount = { hands: 0, matches: 0 }, mcountReady = false;
function logMatch(rec, cb) {
  rec.at = new Date().toISOString();
  if (rec.k === 'hand') mcount.hands++; else if (rec.k === 'match') mcount.matches++;
  if (DB) { DB.query('INSERT INTO match_log (data) VALUES ($1)', [JSON.stringify(rec)]).then(function () { cb && cb(null); }).catch(function (e) { cb && cb(e); }); return; }
  try { fs.mkdirSync(path.dirname(MLOG), { recursive: true }); fs.appendFile(MLOG, JSON.stringify(rec) + '\n', function (e) { cb && cb(e || null); }); } catch (e) { cb && cb(e); }
}
// v10.22: eski kayıtlardaki kazanan adı ("Ali bitirdi — …") ve oda kodu bir kez temizlenir; ölçüm kayıtları böylece kimseyle ilişkilendirilemez
function scrubMatchLog(cb) {
  cb = cb || function () {};
  metaGet('mac_kaydi_anonim', function (e, done) { if (e || done) return cb(e || null, 0);
    var fin = function (n) { metaSet('mac_kaydi_anonim', new Date().toISOString(), function () { if (n) console.log('ölçüm kayıtları anonimleştirildi: ' + n + ' satır'); cb(null, n); }); };
    if (DB) return DB.query("UPDATE match_log SET data = (data - 'code') || CASE WHEN data ? 'finish' THEN jsonb_build_object('finish', regexp_replace(COALESCE(data->>'finish', ''), '^.* — ', '')) ELSE '{}'::jsonb END WHERE data ? 'code' OR data->>'finish' LIKE '% — %'").then(function (r) { fin(r.rowCount || 0); }).catch(function (e2) { console.log('ölçüm kayıtları anonimleştirilemedi: ' + e2.message); cb(e2); });
    var n = 0, out = []; try { out = fs.readFileSync(MLOG, 'utf8').split('\n').filter(Boolean).map(function (l) { try { var o = JSON.parse(l), f = String(o.finish || ''); if ('code' in o || f.indexOf(' — ') >= 0) { delete o.code; if ('finish' in o) o.finish = f.split(' — ').pop(); n++; } return JSON.stringify(o); } catch (x) { return ''; } }).filter(Boolean); if (n) fs.writeFileSync(MLOG, out.join('\n') + '\n'); } catch (x) {}
    fin(n); });
}
function matchCounts(cb) { // /durum için: el ve maç sayısı
  if (mcountReady) { cb(mcount); return; }
  var fin = function () { mcountReady = true; cb(mcount); };
  if (DB) { DB.query("SELECT count(*) FILTER (WHERE data->>'k' = 'hand')::int AS h, count(*) FILTER (WHERE data->>'k' = 'match')::int AS m FROM match_log").then(function (r) { mcount = { hands: r.rows[0].h, matches: r.rows[0].m }; fin(); }).catch(function () { fin(); }); return; }
  try { var lines = fs.readFileSync(MLOG, 'utf8').split('\n'); var h = 0, m = 0; lines.forEach(function (l) { if (l.indexOf('"k":"hand"') >= 0) h++; else if (l.indexOf('"k":"match"') >= 0) m++; }); mcount = { hands: h, matches: m }; } catch (e) {}
  fin();
}
function matchRecords(limit, cb) { // son kayıtlar (özet için); en çok limit satır
  if (DB) { DB.query('SELECT data FROM match_log ORDER BY id DESC LIMIT $1', [limit]).then(function (r) { cb(null, r.rows.map(function (x) { return typeof x.data === 'string' ? JSON.parse(x.data) : x.data; })); }).catch(function (e) { cb(e, []); }); return; }
  try { var lines = fs.readFileSync(MLOG, 'utf8').trim().split('\n'); var out = []; for (var i = lines.length - 1; i >= 0 && out.length < limit; i--) { try { out.push(JSON.parse(lines[i])); } catch (e) {} } cb(null, out); } catch (e) { cb(null, []); }
}
// v10.12 (K182): /olcum oyuncu dağılımı — mekân eşikleri ve lig puanlarını canlı veriyle ayarlamak için (gizli botlar hariç)
function allHumans(cb) {
  if (DB) { DB.query("SELECT data FROM players WHERE (data->>'bot') IS DISTINCT FROM 'true' LIMIT 20000").then(function (r) { cb(null, r.rows.map(function (x) { return typeof x.data === 'string' ? JSON.parse(x.data) : x.data; })); }).catch(function (e) { cb(e, []); }); return; }
  cb(null, Object.keys(mem).map(function (k) { return mem[k]; }).filter(function (p) { return p && !p.bot; }));
}
function playerSummary(cb) {
  allHumans(function (e, ps) {
    var now = Date.now(), wk = now - 7 * 86400000, out = { oyuncu: ps.length, sonHaftaAktif: 0, seviye: {}, gercekEl: { '0': 0, '1-5': 0, '6-17': 0, '18-47': 0, '48-99': 0, '100-249': 0, '250+': 0 }, toplamEl: { '0': 0, '1-5': 0, '6-11': 0, '12-29': 0, '30-99': 0, '100+': 0 }, acikMekan: {}, enYuksekMekanSayisi: {}, lig: { puanli: 0, puan: { '0': 0, '1-19': 0, '20-49': 0, '50-99': 0, '100-199': 0, '200+': 0 }, macOrt: 0 }, altinOrt: 0, altin: { '0-99': 0, '100-499': 0, '500-1999': 0, '2000-9999': 0, '10000+': 0 } };
    var bucket = function (n, edges) { for (var i = 0; i < edges.length; i++) if (n <= edges[i][0]) return edges[i][1]; return edges[edges.length - 1][1]; };
    var lp = 0, lm = 0, gold = 0;
    ps.forEach(function (p) {
      if ((p.lastSeen || p.updated || 0) > wk) out.sonHaftaAktif++;
      var lv = levelOf(p.xp || 0).level; out.seviye[lv] = (out.seviye[lv] || 0) + 1;
      var st = p.stats || {}, real = st.real || 0, hands = st.hands || 0;
      out.gercekEl[bucket(real, [[0, '0'], [5, '1-5'], [17, '6-17'], [47, '18-47'], [99, '48-99'], [249, '100-249'], [1e9, '250+']])]++;
      out.toplamEl[bucket(hands, [[0, '0'], [5, '1-5'], [11, '6-11'], [29, '12-29'], [99, '30-99'], [1e9, '100+']])]++;
      var ar = p.arenas || ['koy']; ar.forEach(function (t) { out.acikMekan[t] = (out.acikMekan[t] || 0) + 1; }); var n = ar.length; out.enYuksekMekanSayisi[n] = (out.enYuksekMekanSayisi[n] || 0) + 1;
      var L = p.league; if (L && L.matches) { out.lig.puanli++; lp += L.points || 0; lm += L.matches; out.lig.puan[bucket(L.points || 0, [[0, '0'], [19, '1-19'], [49, '20-49'], [99, '50-99'], [199, '100-199'], [1e9, '200+']])]++; }
      var c = p.coins || 0; gold += c; out.altin[bucket(c, [[99, '0-99'], [499, '100-499'], [1999, '500-1999'], [9999, '2000-9999'], [1e9, '10000+']])]++;
    });
    out.lig.macOrt = out.lig.puanli ? +(lm / out.lig.puanli).toFixed(1) : 0; out.lig.puanOrt = out.lig.puanli ? Math.round(lp / out.lig.puanli) : 0; out.altinOrt = ps.length ? Math.round(gold / ps.length) : 0;
    out.esikler = Economy.CONFIG.arenas.map(function (a) { return { mekan: a.theme, seviye: a.level, el: a.hands || null, gercekEl: a.real || null, acan: out.acikMekan[a.theme] || 0 }; });
    cb(null, out);
  });
}
function matchSummary(cb) { // /olcum: görev başına açılma, el uzunluğu, bitiş türleri, çarpanlar; maç tamamlama ve rövanş oranı
  matchRecords(5000, function (e, recs) {
    var byTask = {}, tot = { hands: 0, matches: 0, matchesFinished: 0, rematches: 0, leagueMatches: 0, humansHands: 0, leftHands: 0, afkHands: 0, peeks: 0, slaps: 0, peekHands: 0, firstDay: null, lastDay: null }; // v10.12: bakış / tokat sayıları ve kayıt aralığı
    recs.forEach(function (r) {
      if (r.k === 'match') { tot.matches++; if (r.finished) tot.matchesFinished++; if (r.rematch) tot.rematches++; if (r.league) tot.leagueMatches++; return; }
      if (r.k !== 'hand') return; tot.hands++;
      var t = byTask[r.task] || (byTask[r.task] = { hands: 0, openedN: 0, openRound: 0, openRoundN: 0, turns: 0, secs: 0, finish: {}, mult2: 0, mult4: 0, deckOut: 0 });
      t.hands++; t.openedN += r.openedN || 0; (r.openRounds || []).forEach(function (x) { t.openRound += x; t.openRoundN++; }); t.turns += r.turns || 0; t.secs += r.secs || 0;
      var f = (r.finish || '').split(' — ').pop().replace(/\s*\(.*$/, ''); /* "Mehmet bitirdi — Normal bitiş" → "Normal bitiş" */ t.finish[f] = (t.finish[f] || 0) + 1; if (r.mult === 2) t.mult2++; if (r.mult === 4) t.mult4++; if (r.winnerSeat == null) t.deckOut++;
      if (r.humans >= 2) tot.humansHands++; if (r.leftN) tot.leftHands++; if (r.afkActs) tot.afkHands++;
      tot.peeks += r.peeks || 0; tot.slaps += r.slaps || 0; if (r.peeks) tot.peekHands++; var day = (r.at || '').slice(0, 10); if (day) { if (!tot.firstDay || day < tot.firstDay) tot.firstDay = day; if (!tot.lastDay || day > tot.lastDay) tot.lastDay = day; }
    });
    var out = { toplam: tot, gorevler: {}, oyuncular: null };
    Object.keys(byTask).forEach(function (k) { var t = byTask[k]; out.gorevler[k] = { el: t.hands, acilanOyuncuOrt: +(t.openedN / t.hands).toFixed(2), acilmaDevriOrt: t.openRoundN ? +(t.openRound / t.openRoundN).toFixed(1) : null, elTurOrt: +(t.turns / t.hands).toFixed(1), elSnOrt: Math.round(t.secs / t.hands), x2: t.mult2, x4: t.mult4, desteBitti: t.deckOut, bitis: t.finish }; });
    playerSummary(function (e2, ps) { out.oyuncular = ps || null; cb(null, out); }); // v10.12 (K182)
  });
}
function ownedIntroVals(p) { var g = Economy.charGrants(p.owned || []), vals = g.intros.slice(); Object.keys(catalog).forEach(function (id) { var c = catalog[id]; if (c.cat === 'intro' && p.owned.indexOf(id) >= 0 && vals.indexOf(c.val) < 0) vals.push(c.val); }); return vals; } // sahip olunan + karakterle açılan Masa Giriş Skinleri (v9.88)
function introCount(p) { return Economy.bakCharges(ownedIntroVals(p).length, p.owned || []); } // Çaktırmadan Bak el hakkı: sahip olunan/karakterle açılan Masa Giriş Skini sayısı, en çok 5; allSkins karakteri → en çok (K5 + K110)
function paidLeft(p, id) { return (p && p.skinUses && p.skinUses[id]) || 0; }
function usePaidSkin(p, id) { if (!(paidLeft(p, id) > 0)) return false; p.skinUses[id]--; return true; }
function ownsIntro(p, val) { return ownedIntroVals(p).indexOf(val) >= 0; } // satın alınmış ya da karakter sahipliğiyle açılmış
module.exports = { emailPending: function () { return { kod: Object.keys(emCodes).length, ip: Object.keys(emIp).length }; }, sweepEmail: sweepEmail, maskEmail: maskEmail, /* v10.24 (K274) */ googlePending: function () { return { nonce: Object.keys(gNonces).length, ip: Object.keys(gIp).length }; }, sweepGoogle: sweepGoogle, /* v10.25 (K276) */ get: get, remove: remove, parentCheck: parentCheck, parentReset: parentReset, /* v10.23 (K243) */ scrubMatchLog: scrubMatchLog, inactiveIds: inactiveIds, sweepTries: sweepTries, recTriesN: function () { return Object.keys(recTries).length; }, /* v10.22 */ search: search, adminEdit: adminEdit, catalogItem: catalogItem, catalogList: catalogList, /* v10.07 (K164) yönetim */ addNotice: addNotice, CONSENT_V: CONSENT_V, /* v10.01 */ /* v9.93: sosyal modül (ad/görünüm/seviye özeti) */ lastWipe: function () { return lastWipe; }, withLock: withLock, leagueChanged: leagueChanged, leaderboard: leaderboard, logMatch: logMatch, matchCounts: matchCounts, matchSummary: matchSummary, cleanCosmetics: cleanCosmetics, cleanAvatar: cleanAvatar, ensureSkinGift: ensureSkinGift, freeLeft: freeLeft, useFreeSkin: useFreeSkin, skinIds: skinIds, init: init, handleHttp: handleHttp, route: route, save: put, db: function () { return DB; }, auth: auth, ownsIntro: ownsIntro, introCount: introCount, ownedActions: ownedActions, paidLeft: paidLeft, usePaidSkin: usePaidSkin, grant: grant, releaseEscrows: releaseEscrows, levelOf: levelOf, publicView: publicView, Economy: Economy, modeName: function () { return mode; }, count: function (cb) { if (DB) DB.query("SELECT count(*)::int AS n FROM players WHERE (data->>'bot') IS DISTINCT FROM 'true'").then(function (r) { cb(r.rows[0].n); }).catch(function () { cb(-1); }); else cb(Object.keys(mem).filter(function (k) { return mem[k] && !mem[k].bot; }).length); }, /* v10.09 (K171): gizli bot hesapları sayılmaz */ listBots: listBots, metaGet: metaGet, metaSet: metaSet, awardSeasonBadges: awardSeasonBadges };
