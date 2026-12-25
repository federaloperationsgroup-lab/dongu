#!/bin/sh
# Sanal iPhone denemesi: çalışma klasörünü ios-deneme dalına koyar (canlıya gitmez). sh deneme_gonder.sh "açıklama"
set -e
MSG=$1; R=/home/claude/dongu-ios; O=/home/claude/okey; P=$O/pkg; M=$O/mobile
cd $R && [ "$(git rev-parse --abbrev-ref HEAD)" = ios-deneme ] || { echo "dal ios-deneme değil"; exit 1; }
for f in $(ls public*.zip assets*.zip 2>/dev/null); do [ -f $P/$f ] || git rm -q $f; done
for f in $(cd $P && ls); do cp $P/$f $R/$f; done
for f in .gitignore README.md app-config.json apple-anahtar.mjs capacitor.config.json debug-test.keystore imzala.sh ios-paket-bilgisi.py ios-proje.rb ios-yukle.sh optional-plugins.sh package.json paket-bilgisi.py patch-native.sh prepare-www.sh skadnetwork.txt; do cp $M/$f $R/mobile/$f; done
cp $M/assets/*.png $R/mobile/assets/
for d in ios-ekle ios-test plugins; do rm -rf $R/mobile/$d && cp -r $M/$d $R/mobile/$d; done
cp $O/ci/*.yml $R/.github/workflows/
[ -z "$YALNIZ" ] || python3 - "$YALNIZ" <<'PY'
import re,sys
p='.github/workflows/ios.yml'; s=open(p,encoding='utf-8').read(); k=sys.argv[1].split()
s='\n'.join(l for l in s.split('\n') if not re.match(r"\s+- \{ cihaz: ",l) or re.search(r"ad: '([^']+)'",l).group(1) in k)
open(p,'w',encoding='utf-8').write(s)
PY
git add -A && git status --short | head -30
git -c user.name="Döngü" -c user.email="dongu@users.noreply.github.com" commit -q -m "deneme: $MSG

Co-Authored-By: Claude <noreply@anthropic.com>"
git push -q origin HEAD:refs/heads/ios-deneme && git log -1 --format='%h %s'
