#!/bin/sh
# Testler için ikinci yerel PostgreSQL (v10.24): TCP (127.0.0.1:54332) + SSL açık. Sunucu kodu veritabanına SSL ile bağlandığı için (accounts.js: ssl),
# oyun sunucusunu GERÇEK Postgres modunda denemek isteyen testler bunu kullanır (qa_eposta_pg.js). Canlı veritabanına dokunmaz.
# Kullanım: sh pg_ssl.sh → kurar (gerekirse), başlatır, bağlantı adresini yazar · sh pg_ssl.sh durdur
PGD=${DONGU_PGSSL:-/tmp/dongu-pg-ssl}; PORT=54332; DBN=dongu_eposta
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1); [ -n "$PGBIN" ] || PGBIN=$(dirname "$(command -v pg_ctl 2>/dev/null)")
[ -x "$PGBIN/pg_ctl" ] || { echo "postgres yok" >&2; exit 3; }
if [ "$(id -u)" = "0" ]; then RUN="runuser -u postgres --"; else RUN=""; fi
if [ "$1" = "durdur" ]; then $RUN "$PGBIN/pg_ctl" -D "$PGD/data" stop -m fast >/dev/null 2>&1; exit 0; fi
mkdir -p "$PGD/data" "$PGD/sock"; [ "$(id -u)" = "0" ] && chown -R postgres:postgres "$PGD"
if [ ! -f "$PGD/data/PG_VERSION" ]; then
  $RUN "$PGBIN/initdb" -D "$PGD/data" -A trust -U postgres >/dev/null 2>&1 || { echo "initdb başarısız" >&2; exit 4; }
  openssl req -x509 -newkey rsa:2048 -nodes -keyout "$PGD/data/server.key" -out "$PGD/data/server.crt" -days 30 -subj /CN=localhost >/dev/null 2>&1 || { echo "sertifika üretilemedi" >&2; exit 6; }
  chmod 600 "$PGD/data/server.key"; [ "$(id -u)" = "0" ] && chown postgres:postgres "$PGD/data/server.key" "$PGD/data/server.crt"
fi
$RUN "$PGBIN/pg_ctl" -D "$PGD/data" status >/dev/null 2>&1 || $RUN "$PGBIN/pg_ctl" -D "$PGD/data" -o "-p $PORT -k $PGD/sock -c listen_addresses=127.0.0.1 -c ssl=on" -l "$PGD/pg.log" -w start >/dev/null 2>&1 || { echo "postgres başlamadı" >&2; exit 5; }
psql -h "$PGD/sock" -p $PORT -U postgres -At -c "select 1 from pg_database where datname='$DBN'" 2>/dev/null | grep -q 1 || psql -h "$PGD/sock" -p $PORT -U postgres -q -c "create database $DBN" >/dev/null 2>&1
echo "postgresql://postgres@127.0.0.1:$PORT/$DBN"
