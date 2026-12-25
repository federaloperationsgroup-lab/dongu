#!/bin/sh
# Bütün testler sırayla (her biri kendi sunucusunu açar; server/data paylaşıldığı için aynı anda ikinci tur çalıştırılmaz).
# Çıktı: tests/out/<ad>.out + tests/out/sonuc.log. Tek test: sh run_all.sh qa_engine   (sunucu takımı tek başına: bash sunucu_smoke.sh)
cd "$(dirname "$0")"; mkdir -p out; LOG=out/sonuc.log; : > $LOG
export NODE_PATH=/opt/npm-tools/node_modules:/opt/node-tools/node_modules
killsrv() { for p in $(pgrep -x node 2>/dev/null); do if tr '\0' ' ' < /proc/$p/cmdline 2>/dev/null | grep -q "^node server.js"; then kill $p 2>/dev/null; fi; done; sleep 0.5; }
echo "başladı $(date +%H:%M:%S)" >> $LOG
for t in ${@:-$(ls qa_*.js | grep -v qa_lib | grep -v qa_srv | sed 's/\.js$//')}; do
  killsrv
  s=$(date +%s); timeout 1500 node $t.js > out/$t.out 2>&1; e=$(date +%s)
  echo "=== $t: PASS $(grep -c '^PASS' out/$t.out) / FAIL $(grep -c '^FAIL' out/$t.out) · $(grep -m1 'SONUÇ' out/$t.out) · $(grep -c 'CRASH' out/$t.out) çökme · $((e-s)) sn" >> $LOG
  grep '^FAIL\|CRASH' out/$t.out | head -5 | cut -c1-300 >> $LOG
done
killsrv
sh pkg_smoke.sh > out/pkg_smoke.out 2>&1; echo "=== pkg_smoke: PASS $(grep -c '^PASS' out/pkg_smoke.out) / FAIL $(grep -c '^FAIL' out/pkg_smoke.out)" >> $LOG
if [ -z "$1" ]; then bash sunucu_smoke.sh > out/sunucu_smoke.out 2>&1; echo "=== sunucu_smoke: PASS $(grep -c '^PASS' out/sunucu_smoke.out) / FAIL $(grep -c '^FAIL' out/sunucu_smoke.out)" >> $LOG; grep '^FAIL' out/sunucu_smoke.out | head -5 | cut -c1-300 >> $LOG; fi   # v10.20: Türkiye sunucusu takımı (yalnız tam turda)
if [ -z "$1" ]; then bash qa_imza.sh > out/qa_imza.out 2>&1; echo "=== qa_imza: PASS $(grep -c '^PASS' out/qa_imza.out) / FAIL $(grep -c '^FAIL' out/qa_imza.out)" >> $LOG; grep '^FAIL' out/qa_imza.out | head -5 | cut -c1-300 >> $LOG; fi   # v10.26.1: imzalı paket düzeni (deneme anahtarlarıyla)
if [ -z "$1" ]; then bash qa_ios.sh > out/qa_ios.out 2>&1; echo "=== qa_ios: PASS $(grep -c '^PASS' out/qa_ios.out) / FAIL $(grep -c '^FAIL' out/qa_ios.out)" >> $LOG; grep '^FAIL' out/qa_ios.out | head -5 | cut -c1-300 >> $LOG; fi   # v10.28: iPhone paketinin Mac olmadan denenebilen bölümü
echo "bitti $(date +%H:%M:%S)" >> $LOG; cat $LOG
