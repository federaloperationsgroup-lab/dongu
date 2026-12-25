#!/bin/bash
# iPhone paketi düzeni (v10.28): yükleme betiği (mobile/ios-yukle.sh) sahte xcodebuild ile, paket denetimi (mobile/ios-paket-bilgisi.py) sahte bir App.app ile sınanır.
# Gerçek Apple anahtarı kullanmaz, Apple'a bağlanmaz. Mac gerektirmez. Kullanım: bash tests/qa_ios.sh
cd "$(dirname "$0")/.." || exit 1; KOK=$PWD; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; pass=0; fail=0
ok() { if [ "$1" = 0 ]; then pass=$((pass+1)); echo "PASS $2"; else fail=$((fail+1)); echo "FAIL $2"; [ -n "$3" ] && echo "   $3" | head -5; fi; }
# ---- 1) yükleme betiği
mkdir -p "$T/bin" "$T/a.xcarchive"; cat > "$T/bin/xcodebuild" <<'X'
#!/bin/bash
printf '%s\n' "$@" > "$IZ/argv"; for i in "$@"; do case "$p" in -exportOptionsPlist) cp "$i" "$IZ/secenek.plist";; -authenticationKeyPath) cp "$i" "$IZ/anahtar.p8"; stat -c %a "$i" > "$IZ/izin"; echo "$i" > "$IZ/yol";; esac; p="$i"; done
echo "Using key $KID issuer $ISS team $TEAM"; case "$SAHTE" in
 izin) echo "error: exportArchive: Cloud signing permission error"; exit 70;; taninmadi) echo "error: exportArchive: Failed to Use Accounts: authentication failed"; exit 70;; baska) echo "error: exportArchive: The bundle version must be higher"; exit 70;; esac
echo "Progress 100%: Upload succeeded."; echo "** EXPORT SUCCEEDED **"
X
chmod +x "$T/bin/xcodebuild"; openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$T/k.p8" 2>/dev/null; GOVDE=$(grep -v '^-' "$T/k.p8" | tr -d '\n')
kos() { IZ=$T/iz; rm -rf "$IZ"; mkdir -p "$IZ"; out=$(env PATH="$T/bin:$PATH" IZ="$IZ" SAHTE="$SAHTE" P8="$P8" KID="$KID" ISS="$ISS" TEAM="$TEAM" ASC_API="http://127.0.0.1:8893/v1/" sh mobile/ios-yukle.sh "${@:-$T/a.xcarchive}" "$T/yukleme.log" 2>&1); kod=$?; }
KID=ABCD123456; ISS=11111111-2222-3333-4444-555555555555; TEAM=ZYXW987654; P8=$(cat "$T/k.p8"); SAHTE=
kos; ok $kod "yükleme: dört doğru değerle biter" "$out"
grep -q 'app-store-connect' "$T/iz/secenek.plist" && grep -A1 '<key>destination</key>' "$T/iz/secenek.plist" | grep -q upload && grep -q "<string>$TEAM</string>" "$T/iz/secenek.plist" && grep -q automatic "$T/iz/secenek.plist"; ok $? "yükleme: seçenekler (App Store, yükle, otomatik imza, takım)"
grep -qx -- '-allowProvisioningUpdates' "$T/iz/argv" && grep -qx "$KID" "$T/iz/argv" && grep -qx "$ISS" "$T/iz/argv"; ok $? "yükleme: xcodebuild'e bulut imzası ve anahtar kimlikleri veriliyor"
[ "$(cat "$T/iz/izin")" = 600 ] && [ ! -e "$(cat "$T/iz/yol")" ]; ok $? "anahtar dosyası yalnız sahibine açık ve iş bitince silinmiş"
openssl pkey -in "$T/iz/anahtar.p8" -noout 2>/dev/null; ok $? "anahtar dosyası geçerli"
! grep -q "$KID\|$ISS\|$TEAM\|$GOVDE" "$T/yukleme.log" && ! echo "$out" | grep -q "$KID\|$ISS\|$TEAM\|${GOVDE:0:40}"; ok $? "günlükte ve ekranda anahtar, kimlik ya da takım numarası yok"
for b in "satır sonları Windows" "tek satıra düşmüş" "yalnız gövde" "ters bölü n ile"; do case "$b" in satır*) P8=$(sed 's/$/\r/' "$T/k.p8");; tek*) P8=$(tr '\n' ' ' < "$T/k.p8");; yalnız*) P8=$GOVDE;; ters*) P8=$(sed ':a;N;$!ba;s/\n/\\n/g' "$T/k.p8");; esac; kos; [ $kod = 0 ] && openssl pkey -in "$T/iz/anahtar.p8" -noout 2>/dev/null; ok $? "anahtar metni onarılıyor: $b" "$out"; done
P8=$(cat "$T/k.p8"); KID=" $KID
"; kos; ok $kod "başında ve sonunda boşluk olan değerler kabul ediliyor" "$out"; KID=ABCD123456
P8="merhaba"; kos; [ $kod != 0 ] && echo "$out" | grep -q 'APPLE_KEY_P8 okunamadı' && [ ! -e "$T/iz/argv" ]; ok $? "bozuk anahtar: Apple'a gitmeden durur, ne yapılacağını söyler" "$out"; P8=$(cat "$T/k.p8")
KID=abc; kos; [ $kod != 0 ] && echo "$out" | grep -q 'APPLE_KEY_ID biçimi yanlış'; ok $? "yanlış anahtar kimliği"; KID=ABCD123456
ISS=1234; kos; [ $kod != 0 ] && echo "$out" | grep -q 'APPLE_ISSUER_ID biçimi yanlış'; ok $? "yanlış yayıncı kimliği"; ISS=11111111-2222-3333-4444-555555555555
TEAM=kisa; kos; [ $kod != 0 ] && echo "$out" | grep -q 'APPLE_TEAM_ID biçimi yanlış'; ok $? "yanlış takım kimliği"; TEAM=ZYXW987654
SAHTE=izin; kos; [ $kod != 0 ] && echo "$out" | grep -q 'yetkisi Admin olmalı'; ok $? "Apple 'bulut imzası izni yok' derse: Admin gerektiği yazılır" "$out"
SAHTE=taninmadi; kos; [ $kod != 0 ] && echo "$out" | grep -q 'Apple anahtarı tanımadı'; ok $? "Apple anahtarı tanımazsa: hangi değerlere bakılacağı yazılır" "$out"
SAHTE=baska; kos; [ $kod != 0 ] && echo "$out" | grep -q 'yükleme tamamlanmadı'; ok $? "başka hatada iş kırılır (başarılı sayılmaz)" "$out"; SAHTE=
# takım kimliği girilmeden: anahtarla Apple'dan öğrenilir (sahte App Store Connect; imzalı erişim jetonu gerçekten doğrulanır)
openssl pkey -in "$T/k.p8" -pubout -out "$T/k.pub" 2>/dev/null
cat > "$T/asc.js" <<'J'
const http = require('http'), c = require('crypto'), fs = require('fs'); const [pub, hal, kid, iss] = process.argv.slice(2); let n = 0;
http.createServer((q, r) => { const h = fs.existsSync(hal) ? fs.readFileSync(hal, 'utf8').trim() : '', son = (st, j) => { r.writeHead(st, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(j)); };
  const [a, b, i] = String(q.headers.authorization || '').replace('Bearer ', '').split('.'); let ok = false; try { const A = JSON.parse(Buffer.from(a, 'base64url')), B = JSON.parse(Buffer.from(b, 'base64url'));
    ok = c.verify('sha256', Buffer.from(a + '.' + b), { key: fs.readFileSync(pub), dsaEncoding: 'ieee-p1363' }, Buffer.from(i, 'base64url')) && A.alg === 'ES256' && A.kid === kid && B.iss === iss && B.aud === 'appstoreconnect-v1' && B.exp - B.iat <= 1200 && B.iat <= Date.now() / 1000 && B.exp > Date.now() / 1000; } catch (e) {}
  if (q.url === '/v1/hazir') return son(200, {}); if (!ok || h === '401') return son(401, { errors: [{ code: 'NOT_AUTHORIZED' }] });
  if (h === '403') return son(403, { errors: [{ code: 'FORBIDDEN_ERROR' }] }); if (h === 'sozlesme') return son(403, { errors: [{ code: 'FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED' }] }); if (h === '500' && n++ === 0) return son(500, {});
  const u = new URL(q.url, 'http://x'); if (u.pathname === '/v1/apps') return son(200, { data: h === 'yok' ? [] : [{ attributes: { bundleId: u.searchParams.get('filter[bundleId]') } }] });
  if (u.pathname === '/v1/bundleIds') return son(200, { data: [{ attributes: { identifier: 'app.dongu.okey.baska', seedId: 'YANLIS0000' } }, { attributes: Object.assign({ identifier: u.searchParams.get('filter[identifier]') }, h === 'oneksiz' ? {} : { seedId: 'ZYXW987654' }) }] }); son(404, {}); }).listen(8893, '127.0.0.1');
J
node "$T/asc.js" "$T/k.pub" "$T/hal" ABCD123456 11111111-2222-3333-4444-555555555555 & ASC=$!; trap 'kill $ASC 2>/dev/null; rm -rf "$T"' EXIT; for i in $(seq 1 40); do curl -sf http://127.0.0.1:8893/v1/hazir >/dev/null && break; sleep 0.1; done
TEAM=; kos; [ $kod = 0 ] && grep -q "<string>ZYXW987654</string>" "$T/iz/secenek.plist"; ok $? "takım kimliği girilmese de Apple'dan öğrenilir ve imzada kullanılır" "$out"
! echo "$out" | grep -q "ZYXW987654\|$KID\|$ISS" && ! grep -q ZYXW987654 "$T/yukleme.log"; ok $? "öğrenilen takım kimliği ekrana ve günlüğe yazılmaz" "$out"
kos --sina; [ $kod = 0 ] && echo "$out" | grep -q 'Apple anahtarı tanıdı' && [ ! -e "$T/iz/argv" ] && ! echo "$out" | grep -q "ZYXW987654\|$KID\|$ISS"; ok $? "yalnız sınama: anahtar denenir, hiçbir şey yüklenmez, kimlik yazılmaz" "$out"
hata() { echo "$1" > "$T/hal"; kos --sina; [ $kod != 0 ] && echo "$out" | grep -q "$2"; ok $? "sınama: $3" "$out"; rm -f "$T/hal"; }
hata 401 'aynı anahtara ait olmalı' "Apple tanımazsa hangi değerlere bakılacağı yazılır"; hata 403 'Admin olmalı' "yetkisi eksik anahtar"; hata sozlesme 'sözleşme' "onay bekleyen sözleşme"
hata yok 'uygulama kaydı bulunamadı' "başka takımın anahtarı"; hata oneksiz 'takım kimliği' "takım kimliği gelmezse elle girilmesi istenir"
echo 500 > "$T/hal"; kos --sina; ok $kod "sınama: Apple'ın geçici hatasında yeniden dener" "$out"; rm -f "$T/hal"
KID=ABCD123457; kos --sina; [ $kod != 0 ] && echo "$out" | grep -q 'aynı anahtara ait olmalı'; ok $? "sınama: anahtar kimliği başka anahtarınsa söyler" "$out"; KID=ABCD123456; TEAM=ZYXW987654
# ---- 2) paket denetimi
yap() { rm -rf "$T/Dongu.xcarchive"; python3 -I - "$T/Dongu.xcarchive/Products/Applications/App.app" "$KOK" "$@" <<'P'
import json, os, plistlib, shutil, sys
app, kok, *deg = sys.argv[1:]; os.makedirs(app + '/public'); os.makedirs(app + '/Frameworks')
y = ['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']
p = {'CFBundleIdentifier': 'app.dongu.okey', 'CFBundleDisplayName': 'Döngü', 'CFBundleShortVersionString': '10.28', 'CFBundleVersion': '1028.7', 'UISupportedInterfaceOrientations': y, 'UISupportedInterfaceOrientations~ipad': y, 'UIDeviceFamily': [1, 2],
     'CFBundleLocalizations': ['tr', 'en'], 'CFBundleDevelopmentRegion': 'tr', 'ITSAppUsesNonExemptEncryption': False, 'DTSDKName': 'iphoneos26.3', 'DTXcode': '2630', 'MinimumOSVersion': '15.0'}
c = {'store': True, 'ads': False}; v = '10.28'; kanal = False; gizlilik = True; fw = ['Capacitor', 'Cordova', 'CapacitorApp', 'CapacitorSplashScreen', 'CapacitorStatusBar', 'DonguStore']
for d in deg:
    k, x = d.split('=', 1)
    if k == 'config': c = json.loads(x)
    elif k == 'oyun': v = x
    elif k == 'kanal': kanal = True
    elif k == 'gizlilik': gizlilik = False
    elif k == 'fw': fw.append(x)
    else: p[k] = json.loads(x)
plistlib.dump(p, open(app + '/Info.plist', 'wb'), fmt=plistlib.FMT_BINARY)
open(app + '/public/index.html', 'w', encoding='utf-8').write("<script>window.DONGU_CONFIG=%s;</script><script>var VERSION = '%s';</script>" % (json.dumps(c, separators=(',', ':')), v))
if kanal: open(app + '/public/kanal.js', 'w').write('x')
if gizlilik: shutil.copy(kok + '/mobile/ios-ekle/PrivacyInfo.xcprivacy', app)
for f in fw: os.makedirs(app + '/Frameworks/' + f + '.framework')
P
}
bak() { out=$(python3 -I mobile/ios-paket-bilgisi.py "$T/Dongu.xcarchive" --beklenen-surum 10.28 2>&1); kod=$?; }
yap; bak; ok $kod "doğru paket: denetimden geçer" "$(echo "$out" | grep HATA)"
kotu() { ad=$1; ara=$2; shift 2; yap "$@"; bak; [ $kod = 1 ] && echo "$out" | grep -q "^HATA  $ara"; ok $? "yakalanır: $ad" "$(echo "$out" | grep -E 'HATA|SONUÇ')"; }
kotu "yanlış uygulama kimliği" "uygulama kimliği" 'CFBundleIdentifier="com.ornek"'
kotu "sürüm beklenenden farklı" "sürüm" 'CFBundleShortVersionString="10.27"'
kotu "dikey yön açık kalmış" "yalnız yatay" 'UISupportedInterfaceOrientations=["UIInterfaceOrientationPortrait"]'
kotu "deneme sunucusu ayarı kalmış" "ayar" 'config={"store":true,"ads":false,"server":"http://localhost:8787"}'
kotu "satın alma kapalı" "ayar" 'config={"store":false,"ads":false}'
kotu "deneme dosyası pakette" "deneme dosyası yok" kanal=1
kotu "gizlilik bildirimi unutulmuş" "gizlilik bildirimi" gizlilik=0
kotu "şifresiz bağlantı izni" "şifresiz bağlantıya izin yok" 'NSAppTransportSecurity={"NSAllowsArbitraryLoads":true}'
kotu "telefon izni istenmiş" "telefon izni istenmiyor" 'NSCameraUsageDescription="x"'
kotu "reklam kitaplığı girmiş" "kitaplıklar beklenenlerle aynı" fw=GoogleMobileAds
kotu "eski Apple SDK" "Apple SDK" 'DTSDKName="iphoneos18.5"'
kotu "oyun sürümü paketle aynı değil" "oyunun sürümü" oyun=10.27
# ---- 3) kaynak denetimi: gizlilik bildirimi, ana ekran, proje betiği, iş akışı
python3 -I - "$KOK" <<'P'; ok $? "gizlilik bildirimi: izleme yok, dokuz veri türü, hepsi hesaba bağlı ve uygulama işlevi için"
import plistlib, sys
d = plistlib.load(open(sys.argv[1] + '/mobile/ios-ekle/PrivacyInfo.xcprivacy', 'rb')); t = d['NSPrivacyCollectedDataTypes']
sys.exit(0 if d['NSPrivacyTracking'] is False and d['NSPrivacyTrackingDomains'] == [] and len(t) == 9 and all(x['NSPrivacyCollectedDataTypeLinked'] and not x['NSPrivacyCollectedDataTypeTracking'] and 'NSPrivacyCollectedDataTypePurposeAppFunctionality' in x['NSPrivacyCollectedDataTypePurposes'] for x in t) else 1)
P
grep -q 'customClass="DonguEkran" customModule="App"' mobile/patch-native.sh && grep -q 'class DonguEkran: CAPBridgeViewController' mobile/ios-ekle/DonguEkran.swift && ! grep -q '@objc(DonguEkran)' mobile/ios-ekle/DonguEkran.swift && grep -q 'DonguEkran.swift PrivacyInfo.xcprivacy' mobile/ios-proje.rb; ok $? "ana ekran sınıfı: şablon, kaynak ve proje betiği aynı adı kullanıyor"
[ "$(sed -n '/^  magaza:/,$p' ci/ios.yml | grep -n 'ios-yukle.sh --sina\|xcodebuild archive' | head -1 | grep -c sina)" = 1 ] && ! grep -q 'eksik APPLE_TEAM_ID' ci/ios.yml; ok $? "iş akışı: anahtar derlemeden önce sınanıyor, takım kimliği istenmiyor"
grep -q "runs-on: macos-15" ci/ios.yml && ! grep -q "runs-on: macos-latest" ci/ios.yml && [ "$(sed -n '/^  magaza:/,$p' ci/ios.yml | grep -c 'kanal.js\|ios-proje.rb test\|NSAllowsArbitraryLoads\|localhost')" = 0 ]; ok $? "iş akışı: mağaza işinde deneme ayarı yok"
grep -q "rootViewController = DonguEkran()" mobile/patch-native.sh; ok $? "ana ekran sınıfı SceneDelegate'te de değişiyor (Capacitor 8 pencereyi oradan kurar)"
grep -q '(!NATIVE && !/\^https?:\$/.test(location.protocol))' app.js && [ "$(grep -c 'location\.protocol' app.js)" = 3 ]; ok $? "capacitor:// adresi arkadaş/mesaj bağlantısını engellemiyor (iPhone)"
eksik=0; for f in web/assets/sfx/*.ogg; do [ -s "${f%.ogg}.mp3" ] || eksik=1; done; [ $eksik = 0 ] && grep -q "\['.mp3', '.ogg'\]" app.js; ok $? "her sesin iPhone'da açılan .mp3 eşi var"
grep -q "new ResizeObserver" app.js && grep -q "safeProbe" app.js; ok $? "kamera payı sonradan gelirse yerleşim yeniden hesaplanıyor"
grep -q 'YAPI_NO' mobile/patch-native.sh && grep -q 'YAPI_NO=\${{ github.run_number }}' ci/ios.yml; ok $? "her derlemenin yapı numarası ayrı (aynı numara App Store'da reddedilir)"
echo "SONUÇ: $pass PASS / $fail FAIL"; [ $fail = 0 ]
