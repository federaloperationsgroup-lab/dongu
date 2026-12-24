#!/bin/sh
# Çalışma klasöründeki kaynak ve testleri depodaki src/ altına eşitler, değişenleri commit edip gönderir.
# Kullanım: sh src_sync.sh v10.19 "kısa açıklama"   (gh_push.sh'ten sonra; depo main dalında)
set -e
V=$1; MSG=$2; O=/home/claude/okey; R=/home/claude/dongu
cd $R && [ "$(git rev-parse --abbrev-ref HEAD)" = main ] || { echo "depo main dalında değil"; exit 1; }
for f in README.md app.js app.html en.js economy.js engine.js i18n.js rig.js venue.js build.sh wrap.sh build-server.sh build-catalog.js build-yasal.py pkg.sh pkg_split.py gh_push.sh src_sync.sh; do [ -f $O/$f ] && cp $O/$f $R/src/$f; done
for f in $(ls $O/tests | grep -v '^out$'); do [ -f $O/tests/$f ] && cp $O/tests/$f $R/src/tests/$f; done
# v10.24: web/ altındaki küçük dosyalar da eşitlenir (sw, manifest, yasal sayfalar). Eşitlenmedikleri için src/web/yasal eski kalmış, ortam yeniden kurulunca
# İletişim bağlantısı olmayan eski sayfalar çalışma klasörüne gelmişti (qa_ebeveyn yakaladı). Görseller (web/assets) ve index.html kopyalanmaz.
mkdir -p $R/src/web/yasal && cp $O/web/sw.js $O/web/manifest.webmanifest $R/src/web/ && cp $O/web/yasal/*.html $R/src/web/yasal/
# v10.26: yasal metinlerin kaynağı da eşitlenir (temel metin, şirket paragrafları, değişiklik listesi, yürürlük tarihi); build-yasal.py sayfaları bunlardan üretir.
mkdir -p $R/src/yasal/kaynak && cp $O/yasal/kaynak/*.html $R/src/yasal/kaynak/ && cp $O/yasal/degisiklikler.py $O/yasal/yururluk.txt $R/src/yasal/
git add -A src
git status --short | head -30
git -c user.name="Döngü" -c user.email="dongu@users.noreply.github.com" commit -q -m "src: $V ($MSG)

Co-Authored-By: Claude <noreply@anthropic.com>" || { echo "değişiklik yok"; exit 0; }
git push -q origin HEAD:main
git log -1 --format='%h %ci %s' | cut -c1-140
