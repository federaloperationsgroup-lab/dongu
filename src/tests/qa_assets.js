// Varlık denetimi (dosya modu): katalogdaki her ürün iki cinsiyette 3 duruşta çizilir (charLayers), her tam karakterin portre/simge/rig dosyaları,
// giriş skinleri ve aksiyon skinleri oynatılır, 13 mekân teması ve kıraathane sprite'ları yüklenir; eksik dosya (ERR_FILE_NOT_FOUND / 404) = FAIL.
// Ayrıca sw.js ön bellek listesi, manifest ve mobil yapılandırma tutarlılığı.
const L = require('./qa_lib.js'); const fs = require('fs'); const path = require('path');
(async () => {
  let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + String(x).slice(0, 500) : '')); };
  const WEB = L.ROOT + '/web'; const exists = (rel) => fs.existsSync(path.join(WEB, rel.split('?')[0]));
  const { browser, page, errors, net } = await L.launch({ w: 1366, h: 768 });
  await L.fresh(page, L.TEST, Object.assign({ tutorialDone: true, welcomed: true, meldHinted: true, tipSkin: true, tipStore: true }, L.FAST)); await L.login(page); await page.waitForTimeout(500);
  if (await page.$('#wPlay')) { await page.click('#wPlay'); await page.waitForTimeout(400); }
  // 1) statik kaynak dizgileri (app/venue/rig/css içindeki assets/... yolları)
  const src = ['app.js', 'venue.js', 'rig.js', 'app.html'].map((f) => fs.readFileSync(L.ROOT + '/' + f, 'utf8')).join('\n');
  const stat = Array.from(new Set((src.match(/assets\/[A-Za-z0-9_\/.-]+\.(webp|png|ogg|mp3|json|woff2|svg)/g) || []))); const missStat = stat.filter((p) => !exists(p));
  ok(missStat.length === 0, 'kaynakta sabit yazılı ' + stat.length + ' varlık yolu diskte var', missStat.join(', '));
  // 2) katalog: her gardırop ürünü × 2 cinsiyet × 3 duruş
  const layersMissing = await page.evaluate(() => {
    const miss = new Set(); const cat = AO.CATALOG; const slots = {};
    cat.forEach((it) => { if (it.k) (slots[it.k] = slots[it.k] || []).push(it.val); });
    const base = { v: 2, name: 'T' }; const poses = ['on', 'yan', 'arka'];
    const check = (av) => poses.forEach((p) => { let Ls; try { Ls = AO.charLayers(av, p); } catch (e) { miss.add('charLayers hata ' + e.message + ' ' + JSON.stringify(av)); return; } (Ls || []).forEach((l) => { if (l && l.src) miss.add('CHK ' + l.src); if (l && l.erase) (Array.isArray(l.erase) ? l.erase : [l.erase]).forEach((e) => miss.add('CHK ' + (e.src || e))); }); });
    ['erkek', 'kadin'].forEach((g) => { check(Object.assign({}, base, { gender: g })); Object.keys(slots).forEach((k) => slots[k].forEach((v) => { const av = Object.assign({}, base, { gender: g }); av[k] = v; check(av); })); });
    return Array.from(miss);
  });
  const chk = layersMissing.filter((x) => x.startsWith('CHK ')).map((x) => x.slice(4)); const errsL = layersMissing.filter((x) => !x.startsWith('CHK '));
  const missL = Array.from(new Set(chk)).filter((p) => !exists(p));
  ok(errsL.length === 0 && missL.length === 0, 'katalog gardırop katmanları: ' + new Set(chk).size + ' dosya, hepsi diskte', errsL.concat(missL).slice(0, 20).join(', '));
  // 3) tam karakterler: portre, simge, rig.json + rig görünümleri
  const chars = await page.evaluate(() => { const out = []; AO.CATALOG.filter((i) => i.cat === 'char' || i.k === 'full').forEach((i) => out.push(i.val)); return Array.from(new Set(out)); });
  const charFiles = await page.evaluate((cs) => cs.map((c) => { const e = AO.effectiveAvatar(AO.normAvatar({ v: 2, name: 'T', full: c })); const Ls = []; ['on', 'yan', 'arka'].forEach((p) => (AO.charLayers(e, p) || []).forEach((l) => l && l.src && Ls.push(l.src))); return { c, layers: Ls, bust: 'assets/ch/' + (c) + '-bust.webp' }; }), chars);
  let missC = []; for (const cf of charFiles) { for (const f of cf.layers) if (!exists(f)) missC.push(cf.c + ':' + f); }
  const rigs = fs.existsSync(WEB + '/assets/rig') ? fs.readdirSync(WEB + '/assets/rig') : [];
  for (const r of rigs) { const rj = path.join(WEB, 'assets/rig', r, 'rig.json'); if (!fs.existsSync(rj)) { if (r !== 'gardrop') missC.push('rig.json yok: ' + r); continue; } /* gardrop: giysi parçaları; tanım ten-erkek/ten-kadin rig.json'unda */ const j = JSON.parse(fs.readFileSync(rj, 'utf8')); const files = new Set(); JSON.stringify(j).replace(/"([A-Za-z0-9_\-\/]+\.(webp|png))"/g, (m, f) => { files.add(f); return m; }); for (const f of files) if (!fs.existsSync(path.join(WEB, 'assets/rig', r, f)) && !fs.existsSync(path.join(WEB, f))) missC.push('rig ' + r + ': ' + f); }
  ok(missC.length === 0, 'tam karakterler (' + chars.length + ') ve rig klasörleri (' + rigs.join(', ') + ') dosyaları tam', missC.slice(0, 15).join(', '));
  // 4) çalışma zamanı: mağazada her kategori + her ürün "Dene" (iki cinsiyet), karakter oluşturucu, mekân temaları — ağ hatası izleme
  const netFail = () => net.filter((x) => /ERR_FILE_NOT_FOUND|ERR_FAILED|^404/.test(x) && !/favicon|sw\.js|manifest|chrome-extension/.test(x));
  const cats = await page.evaluate(() => { AO.showStore(); return Array.from(document.querySelectorAll('#sTabs button')).length; });
  let tried = 0;
  for (const g of ['erkek', 'kadin']) {
    await page.evaluate((g) => { const a = JSON.parse(localStorage.getItem('ao.avatar') || '{"v":2,"name":"T"}'); a.gender = g; localStorage.setItem('ao.avatar', JSON.stringify(a)); AO.acc.avatar = a; }, g);
    for (let i = 0; i < cats; i++) {
      await page.evaluate((i) => { AO.showStore(); document.querySelectorAll('#sTabs button')[i].click(); }, i); await page.waitForTimeout(250);
      const n = await page.evaluate(() => document.querySelectorAll('#sGrid .item').length);
      for (let k = 0; k < n; k++) { const did = await page.evaluate((k) => { const it = document.querySelectorAll('#sGrid .item')[k]; const b = it && it.querySelector('button'); if (b) { b.click(); return true; } return false; }, k); if (did) { tried++; await page.waitForTimeout(120); } }
    }
  }
  await page.waitForTimeout(1500);
  ok(netFail().length === 0, 'mağaza: ' + tried + ' ürün denemesi, yüklenemeyen dosya yok', netFail().slice(0, 10).join(' | '));
  await page.evaluate(() => { try { AO.lobby(); } catch (e) {} }); await page.waitForTimeout(300);
  // giriş skinleri (intro) ve aksiyon skinleri bot masasında
  await page.evaluate(() => { AO.tables(AO.rooms[0]); }); await page.waitForTimeout(400); await page.evaluate(() => { const b = document.querySelector('#tbBot, .tables .card button'); b && b.click(); }); await page.waitForTimeout(1500);
  await L.playUntil(page, (g) => !!(g && g.phase === 'play' && g.cp === 0), 30000);
  const skinRun = await page.evaluate(async () => { const out = { intro: 0, act: 0, err: [] }; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const intro = AO.CATALOG.filter((i) => i.cat === 'intro').map((i) => i.val); for (const s of intro) { try { AO.playIntroAt(0, s); out.intro++; } catch (e) { out.err.push('intro ' + s + ': ' + e.message); } await sleep(150); }
    const acts = AO.CATALOG.filter((i) => i.cat === 'action').map((i) => i.val); for (const s of acts) { try { AO.playActionFx(s, 1, 0); out.act++; } catch (e) { out.err.push('act ' + s + ': ' + e.message); } await sleep(150); }
    return out; });
  await page.waitForTimeout(2500);
  ok(skinRun.err.length === 0 && skinRun.intro >= 4 && skinRun.act >= 5 && netFail().length === 0, 'giriş skinleri (' + skinRun.intro + ') ve aksiyon skinleri (' + skinRun.act + ') oynatıldı, dosya hatası yok', skinRun.err.concat(netFail()).slice(0, 10).join(' | '));
  // mekân temaları
  const themes = await page.evaluate(() => Object.keys(AO.themes || {}));
  for (const th of themes) { await page.evaluate((t) => { try { AO.applyTheme(t); } catch (e) {} }, th); await page.waitForTimeout(200); }
  await page.waitForTimeout(1500); ok(themes.length >= 13 && netFail().length === 0, themes.length + ' mekân teması uygulandı, dosya hatası yok', netFail().slice(0, 10).join(' | '));
  // kıraathane sprite listesi (venue.js K + '...')
  const vsrc = fs.readFileSync(L.ROOT + '/venue.js', 'utf8'); const vk = Array.from(new Set((vsrc.match(/K \+ '([^']+\.(webp|png))'/g) || []).map((m) => 'assets/k/' + m.slice(5, -1)))); const missV = vk.filter((p) => !exists(p));
  ok(vk.length >= 20 && missV.length === 0, 'kıraathane sprite dosyaları (' + vk.length + ') tam', missV.join(', '));
  // 5) sw.js / manifest / mobil
  const sw = fs.readFileSync(WEB + '/sw.js', 'utf8'); const swv = (sw.match(/dongu-v?([0-9.]+)/) || [])[1]; const appv = (fs.readFileSync(L.ROOT + '/app.js', 'utf8').match(/VERSION = '([0-9.]+)'/) || [])[1];
  ok(/^10\.\d\d$/.test(appv || '') && (!swv || swv === appv), 'sürüm: app ' + appv + ', sw ' + (swv || '(sürüm dizgisi yok)'));
  const pre = Array.from(new Set((sw.match(/'([^']+\.(webp|png|js|html|json|woff2|ogg|webmanifest))'/g) || []).map((x) => x.slice(1, -1)))); const missSw = pre.filter((p) => !p.startsWith('http') && !exists(p.replace(/^\.?\//, '')) && !exists(p.replace(/^\//, '')));
  ok(missSw.length === 0, 'sw.js ön bellek listesi (' + pre.length + ') diskte var', missSw.join(', '));
  const man = JSON.parse(fs.readFileSync(WEB + '/manifest.webmanifest', 'utf8')); ok(man.name && man.icons && man.icons.every((i) => exists(i.src.replace(/^\//, ''))), 'manifest: ' + man.name + ', simgeler var');
  const mc = JSON.parse(fs.readFileSync(L.ROOT + '/mobile/capacitor.config.json', 'utf8')); const ac = JSON.parse(fs.readFileSync(L.ROOT + '/mobile/app-config.json', 'utf8'));
  ok(mc.appId && /dongu/i.test(mc.appId) && ac.store === true && ac.ads === false && !('rcAndroid' in ac) && !('rcIos' in ac) && !/sk_|PRIVATE KEY|service_account/.test(JSON.stringify(ac)), 'mobil yapılandırma (v10.20): ' + mc.appId + ' — satın alma açık, ilk sürümde reklam kapalı; RevenueCat alanı ve gizli bilgi yok', JSON.stringify(ac).slice(0, 120));
  // v10.19: mobil kabuk — Capacitor 8, reklam eklentisi, AdMob kimlikleri biçimli (deneme kipinde değilse Google'ın deneme kimliği olamaz), yerel proje ayar betiği, alfasız simge
  const mp = JSON.parse(fs.readFileSync(L.ROOT + '/mobile/package.json', 'utf8')), am = ac.admob || {}, pn = fs.readFileSync(L.ROOT + '/mobile/patch-native.sh', 'utf8'), sk = fs.readFileSync(L.ROOT + '/mobile/skadnetwork.txt', 'utf8').split('\n').filter(Boolean), icon = fs.readFileSync(L.ROOT + '/mobile/assets/icon.png');
  const idOk = (v, sep) => typeof v === 'string' && new RegExp('^ca-app-pub-\\d{16}' + sep + '\\d{10}$').test(v), demo = (v) => /ca-app-pub-3940256099942544/.test(v || '');
  const mobOk = { cap8: ['@capacitor/core', '@capacitor/android', '@capacitor/ios'].every((k) => /^\^8\./.test(mp.dependencies[k] || '')) && /^\^8\./.test(mp.devDependencies['@capacitor/cli'] || ''), eklenti: !mp.dependencies['@capacitor-community/admob'] && !mp.dependencies['@revenuecat/purchases-capacitor'] && mp.dependencies['dongu-store'] === 'file:./plugins/dongu-store',
    kimlik: idOk(am.appIdAndroid, '~') && idOk(am.appIdIos, '~') && idOk(am.rewardedAndroid, '/') && idOk(am.rewardedIos, '/') && typeof am.test === 'boolean', deneme: am.test === true || ![am.appIdAndroid, am.appIdIos, am.rewardedAndroid, am.rewardedIos].some(demo),
    betik: /com\.google\.android\.gms\.ads\.APPLICATION_ID/.test(pn) && /GADApplicationIdentifier/.test(pn) && /SKAdNetworkItems/.test(pn) && /appCategory="game"/.test(pn) && /--packagemanager CocoaPods/.test(mp.scripts['add:ios'] || ''), ag: sk[0] === 'cstr6suwn9.skadnetwork' && sk.length >= 40 && sk.every((x) => /^[a-z0-9]{10}\.skadnetwork$/.test(x)) && new Set(sk).size === sk.length, simge: icon.readUInt32BE(16) === 1024 && icon[25] === 2 };
  ok(Object.keys(mobOk).every((k) => mobOk[k]), 'mobil kabuk (v10.20): Capacitor 8; RevenueCat ve reklam eklentisi bağımlılıklarda yok, kendi mağaza eklentimiz var; AdMob kimlikleri (' + (am.test ? 'deneme' : 'gerçek') + ') sonraya hazır, proje ayar betiği, ' + sk.length + ' reklam ağı kimliği, simge 1024 alfasız', JSON.stringify(mobOk));
  // v10.20: kendi mağaza eklentimiz (Google Play Faturalandırma 8+), reklamın ayara bağlanması, bulut yedeklemesinin kapatılması
  const PD = L.ROOT + '/mobile/plugins/dongu-store', pj = JSON.parse(fs.readFileSync(PD + '/package.json', 'utf8')), bg = fs.readFileSync(PD + '/android/build.gradle', 'utf8'), jv = fs.readFileSync(PD + '/android/src/main/java/app/dongu/store/DonguStorePlugin.java', 'utf8');
  const op = fs.readFileSync(L.ROOT + '/mobile/optional-plugins.sh', 'utf8'), pw = fs.readFileSync(L.ROOT + '/mobile/prepare-www.sh', 'utf8'), bv = (bg.match(/com\.android\.billingclient:billing:(\d+)\.[\d.]+/) || [])[1];
  const stOk = { paket: pj.name === 'dongu-store' && pj.capacitor && pj.capacitor.android && pj.capacitor.android.src === 'android', fatura: Number(bv) >= 8 && /namespace = "app\.dongu\.store"/.test(bg) && /project\(':capacitor-android'\)/.test(bg) && /androidx\.appcompat:appcompat/.test(bg) /* getActivity() AppCompatActivity döndürür; bağımlılık yoksa derleme kırılır (Android #31) */,
    sinif: /@CapacitorPlugin\(name = "DonguStore"\)/.test(jv) && ['getProducts', 'purchase', 'pending', 'finish', 'saveText', 'review', 'googleSignIn', 'googleSignOut'].every((m) => new RegExp('@PluginMethod\\s+public void ' + m + '\\(').test(jv)) && /@ActivityCallback\s+private void saveTextResult\(/.test(jv) && /ACTION_CREATE_DOCUMENT/.test(jv) && /getData\(\)\.remove\("text"\)/.test(jv) && /com\.google\.android\.play:review:\d/.test(bg) && /setObfuscatedAccountId/.test(jv) && /notifyListeners\("purchases"/.test(jv) && /enablePendingPurchases/.test(jv),
    oyun: ['getProducts', 'purchase', 'pending', 'finish', 'saveText', 'review', 'googleSignIn', 'googleSignOut'].every((m) => new RegExp('P\\.' + m + '\\(').test(fs.readFileSync(L.ROOT + '/app.js', 'utf8'))) && !/Plugins\.Purchases|purchaseStoreProduct|rcAndroid/.test(fs.readFileSync(L.ROOT + '/app.js', 'utf8')),
    google: /androidx\.credentials:credentials:1\.6\.0'/.test(bg) && /androidx\.credentials:credentials-play-services-auth:1\.6\.0'/.test(bg) && /com\.google\.android\.libraries\.identity\.googleid:googleid:1\.1\.1'/.test(bg) /* v10.25 (K276): Java'daki her içe aktarmanın kitaplığı derleme dosyasında olmalı (Android #31 dersi) */
      && /new GetSignInWithGoogleOption\.Builder\(clientId\)/.test(jv) && /setNonce\(nonce\)/.test(jv) && !/GetGoogleIdOption|setAutoSelectEnabled|setFilterByAuthorizedAccounts/.test(jv) /* yalnız düğme akışı: açılışta kendiliğinden giriş yok */
      && /TYPE_GOOGLE_ID_TOKEN_CREDENTIAL/.test(jv) && /clearCredentialStateAsync/.test(jv) && ['cancelled', 'no_account', 'unavailable', 'failed', 'bad_args'].every(function (c) { return jv.indexOf('"' + c + '"') >= 0; }) /* oyunun tanıdığı hata kodları */ && (jv.match(/^import androidx\.credentials\.exceptions\.\w+;$/mg) || []).every(function (l) { var n = /\.(\w+);$/.exec(l)[1]; return jv.split(n).length > 2; }) /* içe aktarılan her hata sınıfı kullanılıyor */ && !/android\.util\.Log|\bLog\.[dewiv]\(/.test(jv) /* kimlik belgesi günlüğe yazılamaz */ && !/getId\(\)|getDisplayName|getGivenName|getFamilyName|getProfilePictureUri|getPhoneNumber/.test(jv) /* e-posta, ad, resim okunmaz */,
    reklam: /"ads"|get\('ads'\)/.test(op) && /@capacitor-community\/admob/.test(op) && /if \[ "\$ADS" = "1" \]; then\s+ADID=\$\(cfg appIdAndroid/.test(pn) && /if not ads: c\.pop\('admob', None\)/.test(pw),
    yedek: /android:allowBackup="false"/.test(pn) && /allowBackup kapatılamadı/.test(pn),
    depo: fs.readFileSync(L.ROOT + '/mobile/.gitignore', 'utf8').split('\n').filter((l) => l.trim() && l[0] !== '#').every((l) => l[0] === '/') /* yok sayma kuralları köke bağlı olmalı: "android/" eklentinin kaynak klasörünü de depodan düşürür (v10.20 ilk derlemesi böyle kırıldı) */ };
  ok(Object.keys(stOk).every((k) => stOk[k]), 'mağaza eklentisi (v10.20): paket tanımı, Faturalandırma Kitaplığı ' + bv + ', sekiz yöntem (v10.22: dosya kaydetme, puan penceresi; v10.25: Google ile giriş ve çıkış, yalnız düğme akışı, belge günlüğe yazılmaz, e-posta/ad okunmaz) + olay oyundakiyle aynı adlarda; reklam yalnız ayarla; bulut yedeklemesi kapalı; yok sayma kuralları eklenti kaynağını depodan düşürmüyor', JSON.stringify(stOk));
  ok(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 3).join(' | '));
  console.log('SONUÇ: ' + pass + ' PASS / ' + fail + ' FAIL'); await browser.close(); process.exit(0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
