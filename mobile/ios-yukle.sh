#!/bin/sh
# iPhone arşivini imzalar ve App Store Connect'e yükler (v10.28). GitHub'daki Mac'te çalışır: sh ios-yukle.sh <Dongu.xcarchive> <günlük dosyası>
# Yalnız anahtarı sınamak için (Mac gerekmez, hiçbir şey yüklemez): sh ios-yukle.sh --sina
# Anahtarlar ortamdan gelir (GitHub'ın gizli ayarları): P8 (App Store Connect API anahtar dosyasının metni), KID (anahtar kimliği), ISS (yayıncı kimliği).
# TEAM (takım kimliği) boşsa Apple'dan öğrenilir (apple-anahtar.mjs).
# İmza sertifikasını Apple saklar (bulut imzası); bunun için anahtarın yetkisi "Admin" olmalıdır. Anahtar yalnız bu adım boyunca geçici klasörde durur, günlüğe yazılmaz.
# İncelemeye göndermez: paket App Store Connect'te "TestFlight" ve sürüm sayfasındaki "Build" listesine düşer.
set -eu
ARSIV=$1; GUNLUK=${2:-}; BURASI=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT INT TERM
umask 077
die() { echo "HATA: $1" >&2; exit 1; }
# Not defterinden yapıştırılan metinde satır sonları bozulabilir: başlık, gövde ve son satır yeniden kurulur
python3 -I - "$T/AuthKey.p8" <<'PY' || die "APPLE_KEY_P8 okunamadı: .p8 dosyasının içindeki metnin tamamı yapıştırılmalı (BEGIN PRIVATE KEY satırından END PRIVATE KEY satırına kadar)"
import base64, os, re, sys
s = os.environ.get('P8', ''); m = re.search(r'-----BEGIN PRIVATE KEY-----(.*?)-----END PRIVATE KEY-----', s, re.S)
g = re.sub(r'\s+|\\n', '', m.group(1) if m else s)
d = base64.b64decode(g, validate=True)
if len(d) < 60 or d[0] != 0x30: raise SystemExit(1)
open(sys.argv[1], 'w').write('-----BEGIN PRIVATE KEY-----\n' + '\n'.join(g[i:i + 64] for i in range(0, len(g), 64)) + '\n-----END PRIVATE KEY-----\n')
PY
KID=$(printf %s "$KID" | tr -d ' \r\n\t'); ISS=$(printf %s "$ISS" | tr -d ' \r\n\t'); TEAM=$(printf %s "${TEAM:-}" | tr -d ' \r\n\t'); export KID ISS
printf %s "$KID" | grep -Eq '^[A-Z0-9]{8,14}$' || die "APPLE_KEY_ID biçimi yanlış (10 harf ve rakam olmalı)"
printf %s "$ISS" | grep -Eq '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$' || die "APPLE_ISSUER_ID biçimi yanlış (Issuer ID: 8-4-4-4-12 düzeninde harf ve rakam)"
[ -z "$TEAM" ] || printf %s "$TEAM" | grep -Eq '^[A-Z0-9]{10}$' || die "APPLE_TEAM_ID biçimi yanlış (10 harf ve rakam olmalı)"
if [ "$ARSIV" = --sina ]; then node "$BURASI/apple-anahtar.mjs" "$T/AuthKey.p8"; exit $?; fi
if [ -z "$TEAM" ]; then node "$BURASI/apple-anahtar.mjs" "$T/AuthKey.p8" "$T/takim" || exit 1; TEAM=$(cat "$T/takim"); fi
cat > "$T/ExportOptions.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>upload</string>
<key>signingStyle</key><string>automatic</string>
<key>teamID</key><string>$TEAM</string>
<key>uploadSymbols</key><true/>
<key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PL
set +e
xcodebuild -exportArchive -archivePath "$ARSIV" -exportPath "$T/cikti" -exportOptionsPlist "$T/ExportOptions.plist" -allowProvisioningUpdates \
  -authenticationKeyPath "$T/AuthKey.p8" -authenticationKeyID "$KID" -authenticationKeyIssuerID "$ISS" > "$T/ham.log" 2>&1
SONUC=$?
set -e
sed -e "s/$KID/***/g" -e "s/$ISS/***/g" -e "s/$TEAM/***/g" "$T/ham.log" > "$GUNLUK"
grep -E 'error|EXPORT|Upload|Progress' "$GUNLUK" | tail -25 || true
if [ $SONUC -ne 0 ]; then
  grep -qi 'cloud signing permission' "$GUNLUK" && die "Apple imzaya izin vermedi: API anahtarının yetkisi Admin olmalı (App Store Connect → Users and Access → Integrations)"
  grep -qi 'authentication\|unauthenticated\|401' "$GUNLUK" && die "Apple anahtarı tanımadı: anahtar metni, anahtar kimliği (Key ID) ya da yayıncı kimliği (Issuer ID) uyuşmuyor"
  die "yükleme tamamlanmadı (ayrıntı: $GUNLUK)"
fi
echo "App Store Connect'e yüklendi. Apple paketi işler (genellikle 5-30 dakika); sonra sürüm sayfasındaki Build bölümünde görünür."
