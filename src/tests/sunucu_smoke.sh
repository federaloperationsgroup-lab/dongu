#!/usr/bin/env bash
# Türkiye sunucusu yardımcı komutlarının (sunucu/bin: dongu-guncelle, -tasi, -yedek, -ayar, -alan, -google, -durum; v10.23: -kayit) denemesi (v10.20).
# Sahte systemctl / caddy / sudo / ufw ve yerel PostgreSQL (pg_local.sh) kullanır; sistem dosyalarına dokunmaz
# (her yol DONGU_* değişkenleriyle deneme klasörüne çevrilir). Kullanım: bash sunucu_smoke.sh
# Kapsam dışı (ancak gerçek sunucuda denenir): kur.sh'ın paket kurulumları, gerçek systemd, gerçek Caddy (HTTPS, WebSocket), güvenlik duvarı.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); KIT=$HERE/../sunucu
T=$(mktemp -d /tmp/dongu-sunucu-test.XXXXXX); PASS=0; FAIL=0
S=$(sh "$HERE/pg_local.sh") || { echo "FAIL yerel PostgreSQL başlatılamadı"; echo "SONUÇ: 0 PASS / 1 FAIL"; exit 1; }
export PGHOST=$S PGPORT=54331 PGUSER=postgres
sq() { psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }
killfake() { if [ -s "$T/fake.pid" ]; then kill "$(cat "$T/fake.pid")" 2>/dev/null; rm -f "$T/fake.pid"; fi; }
cleanup() { killfake; sq -c "DROP DATABASE IF EXISTS eski_smoke WITH (FORCE)" -c "DROP DATABASE IF EXISTS dongu WITH (FORCE)" -c "DROP ROLE IF EXISTS dongu" >/dev/null 2>&1; rm -rf "$T"; }
trap cleanup EXIT
ok() { if [ "$1" = 0 ]; then PASS=$((PASS + 1)); echo "PASS $2"; else FAIL=$((FAIL + 1)); echo "FAIL $2 :: ${3:-}"; fi; }
t() { local d="$1"; shift; if "$@"; then ok 0 "$d"; else ok 1 "$d" "${LAST:-}"; fi; }   # t "açıklama" koşul…
has() { grep -q -- "$2" <<<"$1"; }; hasnt() { ! grep -q -- "$2" <<<"$1"; }
restarts() { grep -c "$1 dongu" "$T/systemctl.log" 2>/dev/null || true; }

mkdir -p "$T/shim" "$T/state" "$T/bk" "$T/etc" "$T/bin2" "$T/units2"
cat > "$T/shim/fake-server.js" <<'EOF'
const http = require('http'), fs = require('fs'), path = require('path');
const T = process.env.KIT_T, key = process.env.ADMIN_KEY || '';
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/durum') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Döngü çalışıyor. Sürüm: v10.20. Hesap deposu: postgres. Satın alma: Google Play doğrulaması açık, deneme satın alması kabul, iade taraması bekliyor. Reklam ödülü: kapalı'); }
  if (u.pathname === '/yonetim/iade-tara') {
    if (u.searchParams.get('key') !== key) { res.writeHead(404); return res.end('bulunamadı'); }
    let mode = 'ok'; try { mode = fs.readFileSync(path.join(T, 'google-mode'), 'utf8').trim(); } catch (e) {}
    const m = { ok: [200, { seen: 0, refunded: 0 }], auth: [502, { error: 'Google yetkilendirme 400 (invalid_grant)' }], perm: [502, { error: 'HTTP 403' }], off: [200, { off: true }], net: [502, { error: 'getaddrinfo ENOTFOUND androidpublisher.googleapis.com' }] }[mode];
    res.writeHead(m[0], { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(m[1]));
  }
  res.writeHead(404); res.end('yok');
}).listen(parseInt(process.env.PORT, 10), '127.0.0.1');
EOF
cat > "$T/shim/systemctl" <<'EOF'
#!/usr/bin/env bash
# sahte systemctl: çağrıları kaydeder; "dongu" hizmeti yerine sahte sunucuyu açar/kapatır
T=${KIT_T:?}; echo "$*" >> "$T/systemctl.log"; pidf="$T/fake.pid"
stop() { if [ -s "$pidf" ]; then kill "$(cat "$pidf")" 2>/dev/null; rm -f "$pidf"; fi; }
start() { stop; ( PORT=$(grep -E '^PORT=' "$T/etc/dongu.env" | cut -d= -f2); ADMIN_KEY=$(grep -E '^ADMIN_KEY=' "$T/etc/dongu.env" | cut -d= -f2-); export PORT ADMIN_KEY; cd "${FAKE_APP:-$T/shim}" || exit 1; nohup node "${FAKE_MAIN:-fake-server.js}" >/dev/null 2>&1 9>&- & echo $! > "$pidf" ); }
case "$1 ${2:-}" in "stop dongu") stop;; "start dongu"|"restart dongu") start;; "is-active "*) echo active;; esac
exit 0
EOF
cat > "$T/shim/caddy" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "${KIT_T:?}/caddy.log"
if [ "$1" = "validate" ] && [ -e "$KIT_T/caddy-bozuk" ]; then echo "Error: adapting config using caddyfile: unrecognized directive: ornek" >&2; exit 1; fi
exit 0
EOF
cat > "$T/shim/sudo" <<'EOF'
#!/usr/bin/env bash
while [ $# -gt 0 ]; do case "$1" in -u) shift 2;; -H) shift;; *) break;; esac; done
exec "$@"
EOF
printf '#!/usr/bin/env bash\necho "Status: active"\n' > "$T/shim/ufw"
chmod +x "$T"/shim/*
cat > "$T/etc/dongu.env" <<EOF
# deneme ayar dosyası
PORT=18077
DATABASE_URL=postgresql://dongu@$(printf '%s' "$S" | sed 's|/|%2F|g'):54331/dongu
ADMIN_KEY=gizli anahtar+&=1
CANON_HOST=
GP_SERVICE_ACCOUNT_FILE=$T/etc/google.json
EOF
export KIT_T=$T PATH=$T/shim:$KIT/bin:$PATH
export DONGU_ENV=$T/etc/dongu.env DONGU_BACKUPS=$T/bk DONGU_STATE=$T/state DONGU_GRP=$(id -gn) DONGU_WAIT=8 DONGU_CADDYFILE=$T/etc/Caddyfile DONGU_LOG=$T/guncelle.log DONGU_LOCK=$T/lock DONGU_RUNAS= DONGU_BIN=$T/bin2 DONGU_UNITS=$T/units2
export DONGU_PGSU="env PGHOST=$S PGPORT=54331 PGUSER=postgres"
NEWURL=$(grep '^DATABASE_URL=' "$T/etc/dongu.env" | cut -d= -f2-); OLDURL="postgresql://postgres@$(printf '%s' "$S" | sed 's|/|%2F|g'):54331/eski_smoke"

# ---------- 0) sözdizimi ve sabit denetimler ----------
bad=""; for f in "$KIT"/kur.sh "$KIT"/bin/*; do bash -n "$f" 2>/dev/null || bad="$bad $(basename "$f")"; done
t "bütün betikler sözdizimi denetiminden geçiyor (kur.sh + 8 komut)" test -z "$bad" -a "$(ls "$KIT"/bin | wc -l)" = 8
U=$(cat "$KIT/systemd/dongu.service")
t "hizmet tanımı: ayrı kullanıcı, ayar dosyası, kendiliğinden yeniden başlatma, paket her açılışta yeniden çıkarılır, saat dilimi UTC" eval 'has "$U" "^User=dongu" && has "$U" "^EnvironmentFile=/etc/dongu/dongu.env" && has "$U" "^Restart=always" && has "$U" "^ExecStartPre=/usr/bin/rm -rf /opt/dongu/app/public" && has "$U" "^Environment=TZ=UTC" && has "$U" "^NoNewPrivileges=true" && has "$U" "^ExecStartPre=-/usr/bin/timeout 30 .*pg_isready"'
K=$(cat "$KIT/kur.sh")
# v10.23.1: yanlış sunucu koruması ve küçük sunucuda takas alanı. kur.sh'ın yalnız ilk paket adımına kadarki bölümü, sahte yollarla çalıştırılır (hiçbir paket kurulmaz)
KT=$(mktemp -d); mkdir -p "$KT/bin"; printf 'MemTotal:        2014520 kB\n' > "$KT/mem"; printf 'UUID=x / ext4 defaults 0 1\n' > "$KT/fstab"
for c in mkswap swapon fallocate; do printf '#!/bin/sh\necho "%s $*" >> %s/cagri\n[ "$1" = "--show" ] && exit 0\n[ %s = fallocate ] && : > "$3"\nexit 0\n' "$c" "$KT" "$c" > "$KT/bin/$c"; done; printf '#!/bin/sh\necho 0\n' > "$KT/bin/id"; chmod +x "$KT/bin/"*
awk '/^say "1\/8/ {exit} {print}' "$KIT/kur.sh" | sed "s#/proc/meminfo#$KT/mem#; s#/etc/fstab#$KT/fstab#g; s#/takas#$KT/takas#g" > "$KT/bas.sh"; printf 'echo DEVAM_EDIYOR\n}\nmain\n' >> "$KT/bas.sh"
cp /bin/sleep "$KT/nginx"; "$KT/nginx" 30 & NG=$!; sleep 0.3
O=$(PATH="$KT/bin:$PATH" bash "$KT/bas.sh" 2>&1); C=$?; kill $NG 2>/dev/null; wait $NG 2>/dev/null
t "kur.sh: sunucuda başka bir web sitesi (nginx) çalışıyorsa hiçbir şeye dokunmadan durur" eval '[ "$C" = 1 ] && has "$O" "DURDU: bu sunucuda başka bir web sitesi" && hasnt "$O" DEVAM_EDIYOR && [ ! -e "$KT/cagri" ]'
O=$(PATH="$KT/bin:$PATH" bash "$KT/bas.sh" 2>&1); C=$?
t "kur.sh: boş ve 2 GB bellekli sunucuda 2 GB takas alanı açar, açılışta da geçerli olur" eval '[ "$C" = 0 ] && has "$O" DEVAM_EDIYOR && has "$O" "takas alanı açıldı" && grep -q "^fallocate -l 2G" "$KT/cagri" && grep -q "takas none swap sw 0 0" "$KT/fstab"'
rm -f "$KT/cagri"; O=$(PATH="$KT/bin:$PATH" bash "$KT/bas.sh" 2>&1); C=$?
t "kur.sh: yeniden çalıştırınca takas alanına bir daha dokunmaz" eval '[ "$C" = 0 ] && has "$O" DEVAM_EDIYOR && hasnt "$(cat "$KT/cagri" 2>/dev/null)" "fallocate" && [ "$(grep -c "takas none swap" "$KT/fstab")" = 1 ]'
t "kur.sh: gizli değerler ekrana yazılmaz; ayar dosyası 640; reklam kapalı; veritabanı yalnız bu makineden; güvenlik duvarı ve günlük süresi" eval 'hasnt "$K" "echo.*\$PW" && hasnt "$K" "echo.*\$AK" && has "$K" "chmod 640" && has "$K" "^ADS_OFF=1" && has "$K" "^DB_REQUIRED=1" && has "$K" "@127.0.0.1:5432/dongu" && has "$K" "ufw --force enable" && has "$K" "MaxRetentionSec=30day" && has "$K" "main \"\$@\" </dev/null"'
t "zamanlayıcılar: güncelleme 2 dakikada bir, yedek her gece" eval 'grep -q "OnUnitActiveSec=2min" "$KIT/systemd/dongu-guncelle.timer" && grep -q "OnCalendar=.*01:30:00 UTC" "$KIT/systemd/dongu-yedek.timer"'
t "yasal bağlantı kaydı (v10.23): gece işi kurulu ve açık; oyun sunucusu yalnız bugünkü klasöre yazar, arşiv yalnız yöneticinin; ayar dosyasında tanımlı" eval 'grep -q "OnCalendar=.*21:20:00 UTC" "$KIT/systemd/dongu-kayit.timer" && grep -q "^ExecStart=/usr/local/bin/dongu-kayit gece" "$KIT/systemd/dongu-kayit.service" && has "$U" "^ReadWritePaths=-/var/log/dongu-baglanti/gunluk$" && hasnt "$U" "^ReadWritePaths=.*arsiv" && has "$K" "^BAGLANTI_KAYDI=/var/log/dongu-baglanti/gunluk" && has "$K" "install -d -o root -g root -m 700 /var/log/dongu-baglanti/arsiv" && has "$K" "install -d -o dongu -g dongu -m 700 /var/log/dongu-baglanti/gunluk" && [ "$(grep -c "dongu-kayit.timer" <<<"$K")" = 2 ]'

# ---------- 1) veri taşıma (dongu-tasi) ----------
PGOPTIONS='-c client_min_messages=warning' sq -c "DROP DATABASE IF EXISTS eski_smoke WITH (FORCE)" -c "DROP DATABASE IF EXISTS dongu WITH (FORCE)" -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='dongu') THEN CREATE ROLE dongu LOGIN; END IF; END \$\$" -c "CREATE DATABASE eski_smoke" -c "CREATE DATABASE dongu OWNER dongu ENCODING 'UTF8' LOCALE 'C.UTF-8' TEMPLATE template0"
sq -d eski_smoke <<'SQL'
CREATE TABLE players (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated TIMESTAMPTZ DEFAULT now());
CREATE TABLE match_log (id SERIAL PRIMARY KEY, at TIMESTAMPTZ DEFAULT now(), data JSONB NOT NULL);
CREATE INDEX players_rec ON players ((data->>'rec'));
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE purchases (id SERIAL PRIMARY KEY, tx TEXT UNIQUE NOT NULL, player TEXT NOT NULL, product TEXT NOT NULL, store TEXT, price NUMERIC, currency TEXT, at BIGINT, status TEXT, alt TEXT);
CREATE TABLE rooms (code TEXT PRIMARY KEY, data JSONB NOT NULL, owner TEXT, beat TIMESTAMPTZ DEFAULT now());
CREATE TABLE dm (id BIGSERIAL PRIMARY KEY, conv TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL, cid TEXT NOT NULL, body TEXT, at BIGINT, read BOOLEAN DEFAULT false);
CREATE TABLE venues (id TEXT PRIMARY KEY, code TEXT, data JSONB NOT NULL, updated TIMESTAMPTZ DEFAULT now());
INSERT INTO players SELECT 'p' || g, jsonb_build_object('name', 'Oyuncu Şükrü İğdır ' || g, 'coins', g * 1000.5, 'rec', md5(g::text), 'tags', jsonb_build_array('ç', 'ö', g), 'n', jsonb_build_object('a', null, 'b', 1e3)), now() - (g || ' minutes')::interval FROM generate_series(1, 400) g;
INSERT INTO match_log (data) SELECT jsonb_build_object('k', 'match', 'hands', g) FROM generate_series(1, 900) g;
DELETE FROM match_log WHERE id % 9 = 0;
INSERT INTO meta VALUES ('sifirla', '3'), ('boş', NULL);
INSERT INTO purchases (tx, player, product, store, price, currency, at, status, alt) SELECT 'GPA.' || g, 'p' || g, 'altin_kucuk', 'play', 49.99, 'TRY', 1790000000000 + g, CASE WHEN g % 7 = 0 THEN 'refunded' ELSE 'ok' END, 'gpt:' || md5(g::text) FROM generate_series(1, 40) g;
INSERT INTO rooms VALUES ('ABCD', '{"seats": [1, 2, 3, 4]}', 'eski-ornek', now());
INSERT INTO dm (conv, sender, recipient, cid, body, at) SELECT 'p1:p2', 'p1', 'p2', 'c' || g, 'Merhaba “tırnak” ''tek'' \ ters ' || g || E'\nikinci satır', 1790000000000 + g FROM generate_series(1, 150) g;
SQL
sq -d "$NEWURL" -c "CREATE TABLE players (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated TIMESTAMPTZ DEFAULT now())" -c "INSERT INTO players VALUES ('deneme1', '{}')"
: > "$T/systemctl.log"
LAST=$(printf '%s\nhayır\n' "$OLDURL" | dongu-tasi 2>&1); rc=$?
t "taşıma: \"hayır\" denince hiçbir şey değişmez" eval '[ $rc = 0 ] && has "$LAST" "Vazgeçildi" && [ "$(sq -d "$NEWURL" -c "select count(*) from players")" = 1 ] && [ "$(restarts stop)" = 0 ]'
t "taşıma: özet eski ve yeni kayıt sayılarını gösterir, adresi göstermez" eval 'has "$LAST" "7 tablo, 400 oyuncu kaydı" && has "$LAST" "şu an 1 oyuncu kaydı" && hasnt "$LAST" "eski_smoke"'
LAST=$(printf 'http://yanlis\n' | dongu-tasi 2>&1); rc=$?
t "taşıma: postgres ile başlamayan adres reddedilir" eval '[ $rc = 1 ] && has "$LAST" "ile başlamalı"'
LAST=$(printf 'postgresql://postgres@127.0.0.1:1/yok\n' | dongu-tasi 2>&1); rc=$?
t "taşıma: ulaşılamayan eski veritabanı → açık hata, değişiklik yok" eval '[ $rc = 1 ] && has "$LAST" "bağlanılamadı" && [ "$(restarts stop)" = 0 ]'
LAST=$(printf '  %s \r\nevet\n' "$OLDURL" | dongu-tasi 2>&1); rc=$?
t "taşıma: bütün tablolar ve sayaçlar aynı, oyun sunucusu durdurulup yeniden başlatılır" eval '[ $rc = 0 ] && [ "$(grep -c " aynı$" <<<"$LAST")" = 8 ] && hasnt "$LAST" "FARKLI" && has "$LAST" "TAŞIMA TAMAM" && [ "$(restarts stop)" = 1 ] && [ "$(restarts start)" = 1 ]'
t "taşıma: veri yeni veritabanında (Türkçe harfler, sahiplik, dizinler, sayaç devamı, dil ayarı)" eval '[ "$(sq -d "$NEWURL" -c "select count(*) from players")" = 400 ] && [ "$(sq -d "$NEWURL" -c "select data->>'"'"'name'"'"' from players where id='"'"'p7'"'"'")" = "Oyuncu Şükrü İğdır 7" ] && [ "$(sq -d dongu -c "select string_agg(distinct tableowner, '"'"','"'"') from pg_tables where schemaname='"'"'public'"'"'")" = dongu ] && [ "$(sq -d dongu -c "select count(*) from pg_indexes where schemaname='"'"'public'"'"'")" = 9 ] && [ "$(sq -d dongu -c "select nextval('"'"'match_log_id_seq'"'"')")" = 901 ] && [ "$(sq -c "select datcollate from pg_database where datname='"'"'dongu'"'"'")" = "C.UTF-8" ]'
t "taşıma: önceki deneme verisi yedeklendi; eski veritabanının kopyası ve kayıt yalnız yöneticiye açık; işaret dosyası yazıldı" eval '[ "$(ls "$T"/bk/dongu-2*.dump 2>/dev/null | wc -l)" = 1 ] && [ "$(stat -c %a "$T"/bk/dongu-eski-veritabani-*.dump)" = 600 ] && [ -s "$T/state/tasindi" ] && [ ! -e "$T/state/tasima-suruyor" ]'
LAST=$(printf '%s\nevet\n' "$OLDURL" | dongu-tasi 2>&1); rc=$?
t "taşıma: ikinci kez çalıştırma reddedilir (güncel veri silinmesin)" eval '[ $rc = 1 ] && has "$LAST" "daha önce yapıldı" && has "$LAST" "dongu-tasi --yeniden"'
mkdir -p "$T/fakelib/16/bin"; REALBIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
printf '#!/usr/bin/env bash\n%s/pg_dump "$@"; rc=$?\npsql -X -q -d eski_smoke -c "update players set data = jsonb_set(data, '"'"'{coins}'"'"', '"'"'7'"'"') where id = '"'"'p3'"'"'" -c "insert into dm (conv, sender, recipient, cid, body, at) values ('"'"'p1:p2'"'"', '"'"'p1'"'"', '"'"'p2'"'"', '"'"'gec'"'"', '"'"'geç'"'"', 1)"\nexit $rc\n' "$REALBIN" > "$T/fakelib/16/bin/pg_dump"
printf '#!/usr/bin/env bash\nexec %s/pg_restore "$@"\n' "$REALBIN" > "$T/fakelib/16/bin/pg_restore"; chmod +x "$T"/fakelib/16/bin/*
: > "$T/systemctl.log"
LAST=$(printf '%s\nevet\n' "$OLDURL" | DONGU_PGLIB=$T/fakelib dongu-tasi --yeniden 2>&1); rc=$?
t "taşıma: kopyadan sonra eski veritabanı değişirse (eski sunucu durdurulmamış) fark yakalanır, oyun sunucusu başlatılmaz" eval '[ $rc = 1 ] && [ "$(grep -c "FARKLI" <<<"$LAST")" = 3 ] && has "$LAST" "TAŞIMA TAMAMLANMADI" && [ "$(restarts stop)" = 1 ] && [ "$(restarts start)" = 0 ] && [ -e "$T/state/tasima-suruyor" ]'
t "taşıma: aynı satır sayısıyla içerik farkı da yakalanır (players 400 → 400 FARKLI)" eval 'grep -q "players  *400 satır →  *400 satır  *FARKLI" <<<"$LAST"'
LAST=$(printf '%s\nevet\n' "$OLDURL" | dongu-tasi --yeniden 2>&1); rc=$?
t "taşıma: --yeniden ile temiz yineleme; yarım işareti kalkar" eval '[ $rc = 0 ] && has "$LAST" "TAŞIMA TAMAM" && [ ! -e "$T/state/tasima-suruyor" ] && [ "$(sq -d "$NEWURL" -c "select count(*) from dm")" = 151 ]'

# ---------- 2) yedek (dongu-yedek) ----------
touch -d '20 days ago' "$T/bk/dongu-2020-01-01-000000.dump" "$T/bk/tasima-2020-01-01-000000.log"; touch -d '3 days ago' "$T/bk/dongu-2026-01-01-000000.dump"
LAST=$(dongu-yedek 2>&1); rc=$?
t "yedek: yeni yedek alınır (boş değil, 600); 14 günden eski yedek ve taşıma kaydı silinir, yenisi kalır" eval '[ $rc = 0 ] && has "$LAST" "yedek alındı" && [ ! -e "$T/bk/dongu-2020-01-01-000000.dump" ] && [ ! -e "$T/bk/tasima-2020-01-01-000000.log" ] && [ -e "$T/bk/dongu-2026-01-01-000000.dump" ] && [ "$(stat -c %a "$(ls -t "$T"/bk/dongu-2*.dump | head -1)")" = 600 ]'
NEWEST=$(ls -t "$T"/bk/dongu-2*.dump | grep -v 2026-01-01 | head -1)
t "yedek: dosya geri yüklenebilir biçimde (içinde players tablosu var)" eval '"$REALBIN/pg_restore" -l "$NEWEST" | grep -q "TABLE DATA public players"'
LAST=$(DONGU_PGSU="env PGHOST=/yok PGPORT=1" dongu-yedek 2>&1); rc=$?
t "yedek: veritabanına ulaşılamazsa hata verir, yarım dosya bırakmaz" eval '[ $rc = 1 ] && has "$LAST" "HATA" && [ -z "$(ls "$T"/bk/*.tmp 2>/dev/null)" ]'

# ---------- 3) kendiliğinden güncelleme (dongu-guncelle) ----------
killfake; rm -f "$T/guncelle.log"; : > "$T/guncelle.log"
git init -q --bare "$T/origin.git"; git init -q "$T/work"; cd "$T/work" || exit 1
git config user.email t@t; git config user.name t; git config push.negotiate false; git checkout -q -b main
mkserver() { printf "const http = require('http'); %s\nhttp.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); r.end('Döngü çalışıyor. Sürüm: v%s. Satın alma: kapalı'); }).listen(parseInt(process.env.PORT, 10), '127.0.0.1');\n" "$2" "$1" > server.js; }
mkserver 1.0 ""; echo '{"name":"x","dependencies":{}}' > package.json; mkdir -p src sunucu/bin sunucu/systemd; echo a > src/a.txt; echo '#!/bin/sh' > sunucu/bin/dongu-ornek; echo '[Unit]' > sunucu/systemd/dongu-ornek.service; echo '[Timer]' > sunucu/systemd/dongu-ornek.timer
git add -A; git commit -qm "v1.0"; git remote add origin "$T/origin.git"; git push -q origin main 2>/dev/null
cd "$T" || exit 1; git clone -q --depth 1 --branch main "file://$T/origin.git" app; mkdir -p app/node_modules
export DONGU_APP=$T/app FAKE_APP=$T/app FAKE_MAIN=server.js
systemctl restart dongu; sleep 1
ver() { curl -s -m 3 http://127.0.0.1:18077/durum | grep -o 'Sürüm: v[0-9.]*[0-9]' || echo "YANIT YOK"; }
push() { ( cd "$T/work" && git add -A && git commit -qm "$1" && git push -q origin main 2>/dev/null ); }
head_s() { git -C "$T/app" log -1 --format=%s; }
dongu-guncelle; rc=$?
t "güncelleme: değişiklik yoksa hiçbir şey yapmaz, kayıt yazmaz" eval '[ $rc = 0 ] && [ "$(ver)" = "Sürüm: v1.0" ] && [ ! -s "$T/guncelle.log" ]'
echo b > "$T/work/src/a.txt"; push "yalnız kaynak"; : > "$T/systemctl.log"; dongu-guncelle; rc=$?
t "güncelleme: yalnız kaynak klasörü değiştiyse dosyalar yenilenir, sunucu yeniden başlatılmaz" eval '[ $rc = 0 ] && [ "$(restarts restart)" = 0 ] && [ "$(head_s)" = "yalnız kaynak" ] && grep -q "yeniden başlatılmadı" "$T/guncelle.log"'
( cd "$T/work" && mkserver 1.1 "" ); push "v1.1"; : > "$T/systemctl.log"; dongu-guncelle; rc=$?
t "güncelleme: sunucu dosyası değişince yeni sürüm yayına girer" eval '[ $rc = 0 ] && [ "$(restarts restart)" = 1 ] && [ "$(ver)" = "Sürüm: v1.1" ] && grep -q "yayında (Sürüm: v1.1)" "$T/guncelle.log"'
( cd "$T/work" && mkserver 1.2 "process.exit(1);" ); push "v1.2 bozuk"; : > "$T/systemctl.log"; DONGU_WAIT=4 dongu-guncelle; rc=$?
t "güncelleme: açılmayan sürümde öncekine dönülür" eval '[ $rc = 1 ] && [ "$(restarts restart)" = 2 ] && [ "$(ver)" = "Sürüm: v1.1" ] && [ "$(head_s)" = "v1.1" ] && [ -s "$T/state/acilmayan" ] && grep -q "önceki sürüm .* yeniden yayında" "$T/guncelle.log"'
: > "$T/systemctl.log"; dongu-guncelle; rc=$?
t "güncelleme: açılmadığı görülen sürüm yeniden denenmez (sunucu 2 dakikada bir kapanıp açılmaz)" eval '[ $rc = 0 ] && [ "$(restarts restart)" = 0 ] && [ "$(ver)" = "Sürüm: v1.1" ]'
( cd "$T/work" && mkserver 1.3 "" && echo yeni > sunucu/bin/dongu-ornek && echo '{"name":"x","dependencies":{},"v":2}' > package.json ); push "v1.3"; : > "$T/systemctl.log"; dongu-guncelle; rc=$?
t "güncelleme: düzeltilmiş sürüm yayına girer; yardımcı komutlar kendiliğinden kurulmaz (yalnız not düşülür)" eval '[ $rc = 0 ] && [ "$(ver)" = "Sürüm: v1.3" ] && [ ! -e "$T/state/acilmayan" ] && [ -z "$(ls "$T/bin2")" ] && grep -q "dongu-guncelle --betikler" "$T/guncelle.log"'
: > "$T/systemctl.log"; dongu-guncelle --betikler; rc=$?
t "güncelleme: --betikler yardımcı komutları ve hizmet tanımlarını kurar" eval '[ $rc = 0 ] && [ "$(cat "$T/bin2/dongu-ornek")" = yeni ] && [ -x "$T/bin2/dongu-ornek" ] && [ -e "$T/units2/dongu-ornek.service" ] && [ -e "$T/units2/dongu-ornek.timer" ] && grep -q "daemon-reload" "$T/systemctl.log"'
mv "$T/origin.git" "$T/origin.kapali"; n0=$(wc -l < "$T/guncelle.log"); dongu-guncelle; dongu-guncelle; rc=$?; n1=$(wc -l < "$T/guncelle.log"); mv "$T/origin.kapali" "$T/origin.git"; dongu-guncelle
t "güncelleme: GitHub'a ulaşılamazsa sunucu çalışmayı sürdürür, kesinti boyunca tek satır kayıt; dönünce bildirir" eval '[ $rc = 0 ] && [ $((n1 - n0)) = 1 ] && [ "$(ver)" = "Sürüm: v1.3" ] && grep -q "yeniden ulaşıldı" "$T/guncelle.log"'
: > "$T/systemctl.log"; dongu-guncelle --zorla; rc=$?
t "güncelleme: --zorla değişiklik olmasa da yeniden başlatır" eval '[ $rc = 0 ] && [ "$(restarts restart)" = 1 ] && [ "$(ver)" = "Sürüm: v1.3" ]'
: > "$T/state/tasima-suruyor"; echo c > "$T/work/src/a.txt"; push "taşıma sırasında"; dongu-guncelle; rc=$?
t "güncelleme: veri taşıma yarımken bekler (oyun sunucusunu başlatmaz)" eval '[ $rc = 0 ] && [ "$(head_s)" = "v1.3" ]'
rm -f "$T/state/tasima-suruyor"; ( dongu-guncelle & dongu-guncelle & wait )
t "güncelleme: aynı anda iki çalıştırma birbirini bozmaz" eval '[ "$(head_s)" = "taşıma sırasında" ] && [ "$(ver)" = "Sürüm: v1.3" ]'
killfake; export FAKE_APP=$T/shim FAKE_MAIN=fake-server.js

# ---------- 4) ayar (dongu-ayar) ----------
systemctl restart dongu; sleep 1
LAST=$(dongu-ayar 2>&1)
t "ayar: liste yalnız adları gösterir, değer göstermez" eval 'has "$LAST" "ADMIN_KEY = (dolu)" && has "$LAST" "CANON_HOST = (boş)" && hasnt "$LAST" "gizli anahtar" && hasnt "$LAST" "postgresql://"'
: > "$T/systemctl.log"; dongu-ayar ANDROID_SHA256 "AA:BB,CC:DD" >/dev/null; LAST=$(printf 'yeni-anahtar_123\n' | dongu-ayar ADMIN_KEY 2>&1); dongu-ayar IAP_SANDBOX_OK "" >/dev/null
E=$(cat "$T/etc/dongu.env")
t "ayar: yeni ayar eklenir, var olan değişir (değer ekrana yazılmaz), boşaltılır; her seferinde sunucu yeniden başlar; dosya 640 ve açıklaması duruyor" eval 'has "$E" "^ANDROID_SHA256=AA:BB,CC:DD$" && has "$E" "^ADMIN_KEY=yeni-anahtar_123$" && [ "$(grep -c "^ADMIN_KEY=" <<<"$E")" = 1 ] && has "$E" "^IAP_SANDBOX_OK=$" && hasnt "$LAST" "yeni-anahtar" && [ "$(restarts restart)" = 3 ] && [ "$(stat -c %a "$T/etc/dongu.env")" = 640 ] && has "$E" "^# deneme ayar dosyası"'
r=""; dongu-ayar kucuk x >/dev/null 2>&1 || r="${r}1"; dongu-ayar DATABASE_URL x >/dev/null 2>&1 || r="${r}2"; dongu-ayar ADMIN_KEY 'tır"nak' >/dev/null 2>&1 || r="${r}3"; dongu-ayar ADMIN_KEY ' boşluk' >/dev/null 2>&1 || r="${r}4"; dongu-ayar ADMIN_KEY 'ters\eğik' >/dev/null 2>&1 || r="${r}5"
t "ayar: geçersiz ad, korunan ayar (DATABASE_URL), tırnak / baş boşluk / ters eğik çizgi içeren değer reddedilir; dosya değişmez" eval '[ "$r" = 12345 ] && [ "$(cat "$T/etc/dongu.env")" = "$E" ]'

# ---------- 5) alan adı (dongu-alan) ----------
: > "$T/systemctl.log"; LAST=$(dongu-alan 2>&1); rc=$?; C=$(cat "$T/etc/Caddyfile")
t "alan: istemcinin kaynak portu oyun sunucusuna bildirilir (yasal bağlantı kaydı için)" eval 'has "$C" "header_up X-Baglanti-Port {http.request.remote.port}"'
t "alan: alan adı yokken yalnız 80 numaralı kapı; web sunucusu istek günlüğü tutmaz, hata günlüğünden istek bilgisi (IP) silinir; sahte IP başlığı silinir; HTTP/3 kapalı" eval '[ $rc = 0 ] && has "$C" "^:80 {" && has "$C" "reverse_proxy 127.0.0.1:18077" && has "$C" "header_up -CF-Connecting-IP" && has "$C" "protocols h1 h2" && [ "$(grep -c "^[[:space:]]*log" <<<"$C")" = 1 ] && has "$C" "request delete" && [ "$(sed -n "/^:80 {/,\$p" <<<"$C" | grep -c "log")" = 0 ] && grep -q "reload caddy" "$T/systemctl.log" && [ "$(restarts restart)" = 0 ]'
: > "$T/systemctl.log"; dongu-alan tr.dongu.app >/dev/null 2>&1
t "alan: tek alan adında yönlendirme kapalı kalır (deneme adresi)" eval 'grep -q "^tr.dongu.app {" "$T/etc/Caddyfile" && grep -q "^CANON_HOST=$" "$T/etc/dongu.env" && [ "$(restarts restart)" = 0 ]'
: > "$T/systemctl.log"; LAST=$(dongu-alan dongu.app www.dongu.app tr.dongu.app 2>&1)
t "alan: birden çok adda ilki asıl adres olur; oyun sunucusu bir kez yeniden başlar" eval 'grep -q "^dongu.app, www.dongu.app, tr.dongu.app {" "$T/etc/Caddyfile" && grep -q "^CANON_HOST=dongu.app$" "$T/etc/dongu.env" && [ "$(restarts restart)" = 1 ] && has "$LAST" "Asıl adres: https://dongu.app"'
: > "$T/systemctl.log"; dongu-alan dongu.app www.dongu.app tr.dongu.app >/dev/null 2>&1
t "alan: aynı komut yinelenince oyun sunucusu yeniden başlatılmaz" eval '[ "$(restarts restart)" = 0 ]'
C=$(cat "$T/etc/Caddyfile"); r=""; dongu-alan https://dongu.app >/dev/null 2>&1 || r="${r}1"; dongu-alan DONGU.app >/dev/null 2>&1 || r="${r}2"; touch "$T/caddy-bozuk"; LAST=$(dongu-alan ornek.dongu.app 2>&1) || r="${r}3"; rm -f "$T/caddy-bozuk"
t "alan: geçersiz ad ya da web sunucusunun reddettiği ayar → hiçbir şey değişmez, hata gösterilir" eval '[ "$r" = 123 ] && [ "$(cat "$T/etc/Caddyfile")" = "$C" ] && has "$LAST" "unrecognized directive"'

# ---------- 6) Google anahtarı (dongu-google) ----------
dongu-ayar ADMIN_KEY 'gizli anahtar+&=1' >/dev/null
node -e "
const c = require('crypto'); const { privateKey } = c.generateKeyPairSync('rsa', { modulusLength: 2048 });
const j = { type: 'service_account', project_id: 'ornek-proje', private_key_id: 'abc', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), client_email: 'dongu-satin-alma@ornek-proje.iam.gserviceaccount.com', client_id: '1', token_uri: 'https://oauth2.googleapis.com/token' };
require('fs').writeFileSync(process.argv[1], '﻿' + JSON.stringify(j, null, 2).replace(/\n/g, '\r\n'));" "$T/ornek-anahtar.json"
echo ok > "$T/google-mode"; LAST=$(dongu-google < "$T/ornek-anahtar.json" 2>&1); rc=$?
t "google: geçerli anahtar (BOM ve Windows satır sonlarıyla) yerleştirilir ve gerçek istekle denenir; yönetim anahtarı özel karakterli olsa da çalışır" eval '[ $rc = 0 ] && has "$LAST" "Anahtar tanındı" && has "$LAST" "Google bağlantısı ÇALIŞIYOR" && [ "$(stat -c %a "$T/etc/google.json")" = 640 ] && python3 -c "import json,sys; assert json.load(open(sys.argv[1], encoding=\"utf-8-sig\"))[\"type\"] == \"service_account\"" "$T/etc/google.json"'
t "google: ekrana anahtar, tam hesap adı ya da yönetim anahtarı yazılmaz" eval 'hasnt "$LAST" "PRIVATE KEY" && hasnt "$LAST" "dongu-satin-alma@" && hasnt "$LAST" "gizli anahtar" && has "$LAST" "don…@ornek-proje"'
G0=$(md5sum < "$T/etc/google.json"); r=""; head -c 400 "$T/ornek-anahtar.json" | dongu-google >/dev/null 2>&1 || r="${r}1"; echo '{"type":"authorized_user"}' | dongu-google >/dev/null 2>&1 || r="${r}2"
t "google: yarım kopyalanmış ya da yanlış türde dosya reddedilir; yerleşik anahtar değişmez" eval '[ "$r" = 12 ] && [ "$(md5sum < "$T/etc/google.json")" = "$G0" ]'
r=""; for m in auth:KABUL\ ETMEDİ perm:izin\ vermedi off:okuyamadı net:bağlanılamadı; do echo "${m%%:*}" > "$T/google-mode"; LAST=$(dongu-google --dene 2>&1) && r="${r}!"; has "$LAST" "${m#*:}" && r="${r}${m%%:*} "; done; echo ok > "$T/google-mode"
t "google: --dene dört hata durumunu ayrı ayrı açıklar (anahtar reddi, izin eksik, anahtar okunamadı, bağlantı yok)" eval '[ "$r" = "auth perm off net " ]'

# ---------- 7) durum (dongu-durum) ----------
LAST=$(dongu-durum 2>&1); rc=$?
t "durum: özet çıkar (hizmetler, oyun durumu, alan adları, sürüm, yedek, Google anahtarı)" eval '[ $rc = 0 ] && has "$LAST" "Oyun sunucusu      : çalışıyor" && has "$LAST" "Sürüm: v10.20" && has "$LAST" "Alan adları        : dongu.app, www.dongu.app, tr.dongu.app" && has "$LAST" "Son yedek          : dongu-" && has "$LAST" "Google Play anahtarı: yerleştirilmiş" && has "$LAST" "Kurulu sürüm       : "'
t "durum: gizli bilgi göstermez (yönetim anahtarı, veritabanı adresi, hizmet hesabı)" eval 'hasnt "$LAST" "gizli anahtar" && hasnt "$LAST" "postgresql://" && hasnt "$LAST" "DATABASE_URL" && hasnt "$LAST" "iam.gserviceaccount"'

# ---------- 8) veritabanı zorunluluğu (gerçek sunucu kodu; DB_REQUIRED) ----------
killfake; SRV=$HERE/../server; export NODE_PATH=/opt/npm-tools/node_modules:/opt/node-tools/node_modules
LAST=$(cd "$SRV" && PORT=18079 DATABASE_URL='postgres://kimse:cokgizli@127.0.0.1:1/yok' DB_REQUIRED=1 timeout 20 node server.js 2>&1); rc=$?
t "veritabanı zorunlu (DB_REQUIRED=1): ulaşılamazsa sunucu dosya deposuna geçmez, dinlemeye başlamadan kapanır; şifre günlüğe yazılmaz" eval '[ $rc = 1 ] && has "$LAST" "VERİTABANINA BAĞLANILAMADI" && hasnt "$LAST" "cokgizli" && hasnt "$LAST" "portunda" && hasnt "$LAST" "hesap deposu: dosya"'
LAST=$(cd "$SRV" && PORT=18079 DATABASE_URL= DB_REQUIRED=1 timeout 20 node server.js 2>&1); rc=$?
t "veritabanı zorunlu: adres hiç tanımlı değilse de açılmaz" eval '[ $rc = 1 ] && has "$LAST" "DATABASE_URL tanımlı değil" && hasnt "$LAST" "portunda"'
( cd "$SRV" && exec env PORT=18079 DATABASE_URL='postgres://kimse:cokgizli@127.0.0.1:1/yok' node server.js > "$T/srv.log" 2>&1 9>&- ) & echo $! > "$T/srv.pid"
D=""; for _ in $(seq 1 25); do sleep 1; D=$(curl -fsS -m 3 http://127.0.0.1:18079/durum 2>/dev/null) && break; done; kill "$(cat "$T/srv.pid")" 2>/dev/null; LAST=$(cat "$T/srv.log")
t "DB_REQUIRED tanımlı değilken eski davranış sürer (dosya deposuyla açılır; eski kurulum etkilenmez)" eval 'has "$D" "Sürüm: v" && has "$LAST" "hesap deposu: dosya"'

# ---------- 9) yasal bağlantı kaydı (v10.23, K239): gerçek sunucu kodu + dongu-kayit ----------
KD=$T/kayit; mkdir -p "$KD/gunluk" "$KD/cikti"; export DONGU_KAYIT=$KD DONGU_KAYIT_CIKTI=$KD/cikti DONGU_TSA=
cat > "$T/kayit-istemci.js" <<'EOF'
const http = require('http'), WebSocket = require('ws'); const PORT = 18080, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rq = (m, p, b, h) => new Promise((res) => { const d = b ? JSON.stringify(b) : ''; const q = http.request({ host: '127.0.0.1', port: PORT, path: p, method: m, headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) }, h || {}) }, (r) => { let t = ''; r.on('data', (x) => (t += x)); r.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (e) {} res({ st: r.statusCode, j }); }); }); q.end(d); });
const H = (ip, port) => ({ 'X-Forwarded-For': ip, 'X-Baglanti-Port': String(port), 'X-Forwarded-Proto': 'https' });
(async () => { const c = { v: '1.1', at: Date.now(), adult: true };
  const a = (await rq('POST', '/api/guest', { name: 'KayitTakmaAd', avatar: { v: 2, name: 'KayitTakmaAd' }, consent: c }, H('203.0.113.7', 51234))).j, b = (await rq('POST', '/api/guest', { name: 'Oteki', avatar: { v: 2 }, consent: c }, H('203.0.113.8', 40000))).j;
  await rq('POST', '/api/me', { id: a.id, token: a.token }, H('203.0.113.7', 51235)); await rq('POST', '/api/me', { id: b.id, token: 'yanlis-anahtar' }, H('198.51.100.66', 1111)); await rq('POST', '/api/lig', { id: b.id, token: 'uydurma' }, H('198.51.100.66', 1112));
  await rq('POST', '/api/social/request', { id: a.id, token: a.token, target: b.id }, H('203.0.113.7', 51236)); await rq('POST', '/api/social/accept', { id: b.id, token: b.token, target: a.id }, H('203.0.113.8', 40001)); const dm = await rq('POST', '/api/dm/send', { id: a.id, token: a.token, to: b.id, body: 'cok-gizli-mesaj-metni' }, H('203.0.113.7', 51237));
  await rq('GET', '/yonetim/oyuncular?key=COKGIZLIANAHTAR&q=x', null, H('203.0.113.7', 51238)); await rq('GET', '/durum');
  const ws = (acc, ip, port) => new Promise((r) => { const w = new WebSocket('ws://127.0.0.1:' + PORT, { headers: H(ip, port) }); w.on('open', () => { w.send(JSON.stringify({ t: 'social', acc })); r(w); }); });
  const w1 = await ws({ id: a.id, token: a.token }, '203.0.113.7', 52000), w2 = await ws({ id: b.id, token: 'uydurma' }, '198.51.100.67', 52001); await wait(700); w1.close(); w2.close(); await wait(300);
  for (let i = 0; i < 50; i++) await rq('GET', '/yok-' + i, null, H('192.0.2.50', 6000 + i));
  console.log(JSON.stringify({ a: a.id, b: b.id, ta: a.token, dm: dm.st })); process.exit(0); })().catch((e) => { console.log('HATA ' + e.message); process.exit(1); });
EOF
( cd "$SRV" && exec env PORT=18080 DATABASE_URL= ADMIN_KEY=COKGIZLIANAHTAR BAGLANTI_KAYDI=$KD/gunluk BAGLANTI_YAZ_MS=200 BAGLANTI_SINIR=20 node server.js > "$T/srv2.log" 2>&1 9>&- ) & echo $! > "$T/srv2.pid"
for _ in $(seq 1 25); do sleep 1; D=$(curl -fsS -m 3 http://127.0.0.1:18080/durum 2>/dev/null) && break; done
IDS=$(node "$T/kayit-istemci.js"); sleep 1; kill "$(cat "$T/srv2.pid")"; for _ in $(seq 1 30); do kill -0 "$(cat "$T/srv2.pid")" 2>/dev/null || break; sleep 0.3; done
BGN=$(date -u -d '+3 hours' +%F); KF=$KD/gunluk/$BGN.log
LAST=$(python3 -I - "$KF" "$IDS" <<'EOF'
import json, sys, re, os
rows = [json.loads(l) for l in open(sys.argv[1], encoding='utf-8')]; ids = json.loads(sys.argv[2]); raw = open(sys.argv[1], encoding='utf-8').read(); A, B = ids['a'], ids['b']; iso = re.compile(r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}\+03:00$'); out = []
def ok(c, n): out.append(('1' if c else '0') + ' ' + n)
h = [r for r in rows if r['tur'] == 'http']; by = lambda q, ip: [r for r in h if r['istek'] == q and r['ip'] == ip]
g = by('POST /api/guest', '203.0.113.7'); m = by('POST /api/me', '203.0.113.7'); bad = by('POST /api/me', '198.51.100.66'); lig = by('POST /api/lig', '198.51.100.66')
ok(len(g) == 1 and g[0]['kaynakPort'] == 51234 and g[0]['hedefPort'] == 443 and g[0]['sonuc'] == 200 and g[0]['oyuncu'] == A and iso.match(g[0]['baslangic']) and iso.match(g[0]['bitis']) and g[0]['gidenBayt'] > 100 and g[0]['gelenBayt'] > 20, 'alanlar')
ok(len(m) == 1 and m[0]['oyuncu'] == A and len(bad) == 1 and bad[0]['sonuc'] == 400 and 'oyuncu' not in bad[0] and len(lig) == 1 and 'oyuncu' not in lig[0], 'kimlik')
ok('cok-gizli-mesaj-metni' not in raw and 'COKGIZLIANAHTAR' not in raw and ids['ta'] not in raw and 'KayitTakmaAd' not in raw and '?' not in raw and ids['dm'] == 200 and len(by('POST /api/dm/send', '203.0.113.7')) == 1, 'gizli')
ok(not any(r['ip'].startswith(('127.', '::1', '::ffff:127')) for r in rows), 'yerel')
o = [r for r in rows if r['tur'] == 'canli-acildi']; c = [r for r in rows if r['tur'] == 'canli']; c1 = [r for r in c if r['ip'] == '203.0.113.7']; c2 = [r for r in c if r['ip'] == '198.51.100.67']
ok(len(o) == 2 and len(c1) == 1 and c1[0]['oyuncu'] == A and c1[0]['kaynakPort'] == 52000 and c1[0]['gelenBayt'] > 0 and c1[0]['gidenBayt'] > 0 and c1[0]['bitis'] > c1[0]['baslangic'] and len(c2) == 1 and 'oyuncu' not in c2[0] and {r['no'] for r in o} == {r['no'] for r in c}, 'canli')
f = [r for r in rows if r['ip'] == '192.0.2.50']; t = [r for r in f if r['tur'] == 'toplu']; n = [r for r in f if r['tur'] == 'http']
ok(len(n) + sum(r['istekSayisi'] for r in t) == 50 and 20 <= len(n) <= 40 and len(t) >= 1, 'toplu')
ok(oct(os.stat(sys.argv[1]).st_mode)[-3:] == '600', 'izin'); print('\n'.join(out))
EOF
)
kt() { t "$1" eval "grep -q '^1 $2$' <<<\"\$LAST\""; }
kt "bağlantı kaydı: IP, kaynak ve hedef port, başlama ve bitiş (Türkiye saati), hizmet, sonuç, veri miktarı, oyuncu kimliği" alanlar
kt "bağlantı kaydı: oyuncu kimliği yalnız anahtarı doğrulanan isteklerde yazılır (uydurma kimlik kayda girmez)" kimlik
kt "bağlantı kaydı: mesaj metni, yönetim anahtarı, hesap anahtarı, takma ad ve adresin ? sonrası yazılmaz" gizli
kt "bağlantı kaydı: makinenin kendi denetim istekleri yazılmaz" yerel
kt "bağlantı kaydı: canlı bağlantı açılışta ve kapanışta birer satır; sahte anahtarlı bağlantıda kimlik yok" canli
kt "bağlantı kaydı: aynı adresten yoğun istek tek satırda toplanır (disk dolmaz), sayı kaybolmaz" toplu
kt "bağlantı kaydı: dosyayı yalnız sahibi okur (600)" izin
t "bağlantı kaydı açıkken oyunun öteki günlüğünde IP adresi yok; /durum kaydın açık olduğunu söyler" eval 'has "$D" "Bağlantı kaydı: açık" && [ "$(grep -c "203\.0\.113\|198\.51\.100\|192\.0\.2" "$T/srv2.log")" = 0 ]'
# gece işi: sahte zaman damgası hizmeti (openssl ile gerçek RFC 3161 yanıtı)
mkdir -p "$T/tsa"; cat > "$T/tsa/tsa.cnf" <<EOF
[req]
distinguished_name=dn
x509_extensions=v3
prompt=no
[dn]
CN=Deneme Damga
[v3]
extendedKeyUsage=critical,timeStamping
keyUsage=critical,digitalSignature
basicConstraints=CA:FALSE
[tsa]
default_tsa=t1
[t1]
serial=$T/tsa/serial
crypto_device=builtin
signer_cert=$T/tsa/c.pem
signer_key=$T/tsa/k.pem
signer_digest=sha256
default_policy=1.2.3.4.1
digests=sha256
accuracy=secs:1
ordering=yes
tsa_name=yes
ess_cert_id_chain=no
EOF
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$T/tsa/k.pem" -out "$T/tsa/c.pem" -days 30 -config "$T/tsa/tsa.cnf" 2>/dev/null; echo 01 > "$T/tsa/serial"
cat > "$T/tsa/s.js" <<'EOF'
const http = require('http'), fs = require('fs'), cp = require('child_process'); const D = process.argv[2]; let n = 0;
http.createServer((q, r) => { const b = []; q.on('data', (x) => b.push(x)); q.on('end', () => { const f = D + '/q' + (++n); fs.writeFileSync(f, Buffer.concat(b)); try { cp.execFileSync('openssl', ['ts', '-reply', '-queryfile', f, '-config', D + '/tsa.cnf', '-out', f + '.r'], { stdio: 'ignore' }); r.end(fs.readFileSync(f + '.r')); } catch (e) { r.writeHead(500); r.end(); } }); }).listen(18081, '127.0.0.1');
EOF
gun() { date -u -d "$BGN -$1 days" +%F; }
printf '{"tur":"http","ip":"203.0.113.7","oyuncu":"p_aaa111"}\n{"tur":"http","ip":"203.0.113.70","oyuncu":"p_aaa1112"}\n' > "$KD/gunluk/$(gun 1).log"; printf '{"tur":"http","ip":"203.0.113.9","oyuncu":"p_bbb222"}\n' > "$KD/gunluk/$(gun 2).log"
H1=$(sha256sum < "$KD/gunluk/$(gun 1).log" | cut -d' ' -f1); LAST=$(DONGU_TSA="http://127.0.0.1:18081/" dongu-kayit gece 2>&1); rc=$?
t "gece işi: biten günler kapatılır (sıkıştırılmış, 400), bugünkü dosyaya dokunulmaz; damga hizmeti kapalıysa iş yine biter ve bildirir" eval '[ $rc = 0 ] && has "$LAST" "2 gün kapatıldı" && has "$LAST" "zaman damgası eksik 2 gün" && [ -s "$KF" ] && [ ! -e "$KD/gunluk/$(gun 1).log" ] && [ "$(stat -c %a "$KD/arsiv/$(gun 1).log.gz")" = 400 ] && [ "$(stat -c %a "$KD/arsiv")" = 700 ] && [ "$(gzip -dc "$KD/arsiv/$(gun 1).log.gz" | sha256sum | cut -d" " -f1)" = "$H1" ] && [ "$(wc -l < "$KD/ozet.txt")" = 2 ]'
node "$T/tsa/s.js" "$T/tsa" & TSAPID=$!; sleep 1; LAST=$(DONGU_TSA="http://127.0.0.1:1/ http://127.0.0.1:18081/" dongu-kayit gece 2>&1)
t "gece işi: eksik zaman damgaları sonraki gece alınır; ilk hizmet kapalıysa ikincisi denenir; damga dosyanın özetine aittir" eval 'has "$LAST" "eksik 0 gün" && openssl ts -verify -digest "$H1" -in "$KD/arsiv/$(gun 1).tsr" -CAfile "$T/tsa/c.pem" 2>&1 | grep -q "Verification: OK"'
t "zaman damgası isteğinde kayıt içeriği yok (yalnız özet gider)" eval '[ "$(cat "$T"/tsa/q? | grep -ac "203.0.113\|p_aaa")" = 0 ]'
LAST=$(dongu-kayit denetle 2>&1); rc=$?; t "denetim: bozulmamış arşiv sağlam çıkar" eval '[ $rc = 0 ] && has "$LAST" "2 gün sağlam, 0 sorun, 0 eksik"'
cp -p "$KD/arsiv/$(gun 1).log.gz" "$T/y.gz"; chmod 600 "$KD/arsiv/$(gun 1).log.gz"; printf 'degisti\n' | gzip -c > "$KD/arsiv/$(gun 1).log.gz"; L1=$(dongu-kayit denetle 2>&1); r1=$?; cp -p "$T/y.gz" "$KD/arsiv/$(gun 1).log.gz"; cp "$KD/ozet.txt" "$T/o.txt"; sed -i '1s/ [0-9]* [0-9]* / 9 9 /' "$KD/ozet.txt"; L2=$(dongu-kayit denetle 2>&1); r2=$?; cp "$T/o.txt" "$KD/ozet.txt"
t "denetim: sonradan değiştirilen gün dosyası ve özet satırı yakalanır" eval '[ $r1 = 1 ] && has "$L1" "DEĞİŞMİŞ: $(gun 1)" && [ $r2 = 1 ] && has "$L2" "ZİNCİR BOZUK: $(gun 2)"'
printf 'gec gelen\n' > "$KD/gunluk/$(gun 1).log"; for d in 366 367 400; do printf '{"ip":"203.0.113.1"}\n' > "$KD/gunluk/$(gun $d).log"; done; LAST=$(DONGU_TSA= dongu-kayit gece 2>&1)
t "saklama: bir yıl dolmadan silinmez, dolunca silinir; özet satırı kalır; kapanmış güne sonradan gelen satır ayrı dosya olur" eval 'has "$LAST" "2 gün süresi dolduğu için silindi" && [ -e "$KD/arsiv/$(gun 366).log.gz" ] && [ ! -e "$KD/arsiv/$(gun 367).log.gz" ] && [ ! -e "$KD/arsiv/$(gun 400).log.gz" ] && grep -q "^$(gun 400) " "$KD/ozet.txt" && [ -e "$KD/arsiv/$(gun 1).2.log.gz" ] && [ -e "$KD/arsiv/$(gun 1).log.gz" ]'
LAST=$(dongu-kayit denetle 2>&1); rc=$?; t "denetim: süresi dolup silinen günler eksik sayılmaz" eval '[ $rc = 0 ] && has "$LAST" "0 sorun, 0 eksik"'
LAST=$(dongu-kayit ara "$(gun 2)" "$(gun 1)" p_aaa111 2>&1); FO=$(ls "$KD"/cikti/*.txt | tail -1); L2=$(dongu-kayit ara 2027-13 x 2>&1); r2=$?
t "resmî istek araması: yalnız tam eşleşen kayıtlar yöneticiye açık dosyaya çıkar; ekrana kayıt yazılmaz; yanlış tarih reddedilir" eval 'has "$LAST" "^1 kayıt bulundu" && hasnt "$LAST" "203.0.113" && [ "$(stat -c %a "$FO")" = 600 ] && [ "$(cat "$FO")" = "{\"tur\":\"http\",\"ip\":\"203.0.113.7\",\"oyuncu\":\"p_aaa111\"}" ] && [ $r2 = 1 ] && has "$L2" "Kullanım"'
LAST=$(dongu-kayit 2>&1); L2=$(dongu-durum 2>&1); t "durum: kaç gün saklandığı görünür, içerik görünmez; dongu-durum da gösterir" eval 'has "$LAST" "arşivde 4 gün" && hasnt "$LAST" "203.0.113" && has "$L2" "Yasal bağlantı kaydı: bugün" && has "$L2" "gece işi: çalışıyor"'
t "durum: kaynak port gelmiyorsa uyarır, geliyorsa uyarmaz" eval 'hasnt "$LAST" "UYARI" && printf "{\"tur\":\"http\",\"kaynakPort\":0}\n" >> "$KF" && has "$(dongu-kayit)" "UYARI: kaynak port"'
kill $TSAPID 2>/dev/null
( cd "$SRV" && exec env PORT=18082 DATABASE_URL= node server.js > "$T/srv3.log" 2>&1 9>&- ) & echo $! > "$T/srv3.pid"; for _ in $(seq 1 25); do sleep 1; D=$(curl -fsS -m 3 -H 'X-Forwarded-For: 203.0.113.99' http://127.0.0.1:18082/durum 2>/dev/null) && break; done; kill "$(cat "$T/srv3.pid")"
t "BAGLANTI_KAYDI tanımsızken (bugünkü Render) hiçbir yere IP adresi yazılmaz" eval 'has "$D" "Bağlantı kaydı: kapalı" && ! grep -rqs "203.0.113.99" "$T/srv3.log" "$SRV/data"'

echo "SONUÇ: $PASS PASS / $FAIL FAIL"
[ "$FAIL" = 0 ]
