// Yayından önce: çalışma klasöründeki kodu GitHub'daki son sürümle karşılaştırır, yorumları saymaz; SİLİNEN kod parçalarını listeler (v10.23).
// Neden: satır ortasına konan bir "//" yorumu arkasındaki kodu sessizce kapatabilir. v10.23'te mesaj penceresi böyle bozuldu; sözdizimi denetimi bunu görmez, qa_online_ui yakaladı.
// Kullanım: node kod_karsi.js            (karşılaştırılan: /home/claude/dongu deposunun origin/main hâli)
const fs = require('fs'), cp = require('child_process'), acorn = require('/opt/npm-tools/node_modules/acorn');
const O = '/home/claude/okey/', R = '/home/claude/dongu';
const LIST = [['app.js', 'src/app.js'], ['engine.js', 'src/engine.js'], ['economy.js', 'src/economy.js'], ['rig.js', 'src/rig.js'], ['venue.js', 'src/venue.js'], ['i18n.js', 'src/i18n.js']].concat(['accounts', 'ads', 'baglanti', 'bots', 'eposta', 'google', 'iap', 'moderation', 'server', 'social', 'venues'].map((x) => ['server/' + x + '.js', x + '.js']));
const tok = (s) => { const r = []; for (const t of acorn.tokenizer(s, { ecmaVersion: 'latest', allowHashBang: true })) r.push(s.slice(t.start, t.end).replace(/\n/g, '\\n')); return r; };
const T = fs.mkdtempSync('/tmp/kodkarsi-'); let toplam = 0;
LIST.forEach(([y, e]) => {
  let eski; try { eski = cp.execFileSync('git', ['-C', R, 'show', 'origin/main:' + e], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch (x) { console.log('yeni dosya: ' + y); return; }
  fs.writeFileSync(T + '/a', tok(eski).join('\n') + '\n'); fs.writeFileSync(T + '/b', tok(fs.readFileSync(O + y, 'utf8')).join('\n') + '\n');
  const d = cp.spawnSync('diff', ['-U0', T + '/a', T + '/b'], { maxBuffer: 1 << 28 }).stdout.toString().split('\n').slice(2); let sil = [], ek = [];
  const yaz = () => { if (sil.length) { toplam++; console.log(y + ' · SİLİNEN: ' + sil.join(' ').slice(0, 300) + '\n' + ' '.repeat(y.length) + ' · YERİNE:  ' + ek.join(' ').slice(0, 220)); } sil = []; ek = []; };
  d.forEach((l) => { if (l.startsWith('@@')) yaz(); else if (l[0] === '-') sil.push(l.slice(1)); else if (l[0] === '+') ek.push(l.slice(1)); }); yaz();
});
console.log(toplam + ' yerde kod silindi ya da değişti: her biri bilerek mi yapıldı?');
