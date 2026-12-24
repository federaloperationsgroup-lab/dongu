#!/bin/bash
# İmzalı paket düzeni (v10.26.1): mobile/imzala.sh, mobile/paket-bilgisi.py ve ci/android.yml içindeki imzalama ve içerik denetimi adımları.
# Gerçek anahtar kullanılmaz: her çalıştırmada geçici klasörde deneme anahtarları üretilir (keytool), sahte bir paket imzalanır.
# Kullanım: bash qa_imza.sh   (çıktı: PASS / FAIL satırları + SONUÇ)
cd "$(dirname "$0")/.." || exit 2
ROOT=$(pwd); S="$ROOT/mobile/imzala.sh"; PB="$ROOT/mobile/paket-bilgisi.py"; W=$(mktemp -d /tmp/qa_imza.XXXXXX); P=0; F=0
ok() { if [ "$1" = 0 ]; then P=$((P+1)); echo "PASS $2"; else F=$((F+1)); echo "FAIL $2 :: ${3:-}"; fi; }
J() { "$@" 2>&1 | grep -v 'Picked up JAVA_TOOL_OPTIONS'; return "${PIPESTATUS[0]}"; }
command -v keytool >/dev/null && command -v jarsigner >/dev/null || { echo "FAIL keytool / jarsigner yok"; echo "SONUÇ: 0 geçti, 1 kaldı"; exit 1; }
cd "$W" || exit 2
J keytool -genkeypair -keystore tek.p12 -storetype PKCS12 -storepass denemeSifre1 -alias yukleme -keyalg RSA -keysize 2048 -validity 9000 -dname "CN=Deneme Adi, O=Deneme" >/dev/null
J keytool -genkeypair -keystore iki.p12 -storetype PKCS12 -storepass denemeSifre1 -alias bir -keyalg RSA -keysize 2048 -validity 9000 -dname "CN=Bir" >/dev/null
J keytool -genkeypair -keystore iki.p12 -storetype PKCS12 -storepass denemeSifre1 -alias iki -keyalg RSA -keysize 2048 -validity 9000 -dname "CN=Iki" >/dev/null
J keytool -genkeypair -keystore eski.jks -storetype JKS -storepass depoSifre22 -keypass anahtarSifre33 -alias eskianahtar -keyalg RSA -keysize 2048 -validity 9000 -dname "CN=Eski" >/dev/null
J keytool -genkeypair -keystore ec.p12 -storetype PKCS12 -storepass denemeSifre1 -alias egri -keyalg EC -groupname secp256r1 -validity 9000 -dname "CN=Egri" >/dev/null
mkdir -p aab/base/manifest aab/base/dex bozuk/base/manifest
# deneme paketinin bildirimi gerçek paketlerdeki gibi protobuf biçiminde yazılır (paket adı, sürüm kodu, izinler; allowBackup ve hedef API yalnız derlenmiş değer olarak)
python3 - aab/base/manifest/AndroidManifest.xml <<'PY'
import sys
def vi(n):
    o = b''
    while True:
        c = n & 0x7F; n >>= 7
        if n: o += bytes([c | 0x80])
        else: return o + bytes([c])
def ld(no, b): return vi((no << 3) | 2) + vi(len(b)) + b
def vr(no, n): return vi(no << 3) + vi(n)
A = 'http://schemas.android.com/apk/res/android'
def attr(name, value=None, ns=A, prim=None):
    b = (ld(1, ns.encode()) if ns else b'') + ld(2, name.encode())
    if value is not None: b += ld(3, value.encode())
    if prim is not None: b += ld(6, ld(7, prim))
    return b
def el(name, attrs=(), children=()):
    b = ld(3, name.encode())
    for a in attrs: b += ld(4, a)
    for c in children: b += ld(5, ld(1, c))
    return b
root = el('manifest', [attr('package', 'app.dongu.okey', ns=''), attr('versionCode', '1026'), attr('versionName', '10.26')], [
    el('uses-sdk', [attr('minSdkVersion', '24'), attr('targetSdkVersion', prim=vr(6, 36))]),
    el('uses-permission', [attr('name', 'android.permission.INTERNET')]),
    el('uses-permission', [attr('name', 'com.android.vending.BILLING')]),
    el('uses-permission', [attr('name', 'android.permission.WRITE_EXTERNAL_STORAGE'), attr('maxSdkVersion', '28')]),
    el('uses-permission', [attr('name', 'android.permission.INTERNET')]),
    el('application', [attr('allowBackup', prim=vr(8, 0)), attr('permission', 'android.permission.BIND_JOB_SERVICE')], [el('activity', [attr('name', '.MainActivity')])])])
open(sys.argv[1], 'wb').write(ld(1, root))
PY
head -c 150000 /dev/urandom > aab/base/dex/classes.dex && echo BundleConfig > aab/BundleConfig.pb && (cd aab && zip -qr ../imzasiz.aab .)
echo "sahte manifest" > bozuk/base/manifest/AndroidManifest.xml && (cd bozuk && zip -qr ../bozuk.aab .)
B() { base64 -w0 "$1"; }
calis() { out=$( ( "$@" ) 2>&1 | grep -v 'Picked up JAVA_TOOL_OPTIONS'; exit "${PIPESTATUS[0]}" ); kod=$?; }

calis env -u IMZA_ANAHTARI_BASE64 sh "$S" imzasiz.aab c1.aab
[ $kod = 0 ] && [ ! -e c1.aab ] && echo "$out" | grep -q 'tanımlı değil'; ok $? "anahtar tanımlı değilse atlanır (çıkış 0, paket üretilmez)" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B tek.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c2.aab
[ $kod = 0 ] && [ -s c2.aab ]; ok $? "geçerli anahtarla imzalanır" "$kod $out"
J jarsigner -verify c2.aab | grep -q 'jar verified'; ok $? "imzalanan paket doğrulanıyor"
unzip -p c2.aab 'META-INF/*.SF' | grep -q 'SHA-256-Digest-Manifest'; ok $? "imza yöntemi SHA-256 (Android derleme aracıyla aynı)"
unzip -l c2.aab | grep -q 'base/dex/classes.dex' && [ "$(unzip -p c2.aab base/dex/classes.dex | sha256sum)" = "$(sha256sum < aab/base/dex/classes.dex)" ]; ok $? "paketin içeriği değişmedi"
echo "$out" | grep -q 'SHA256:' && echo "$out" | grep -q 'SHA1:'; ok $? "sertifika parmak izleri yazılıyor"
! echo "$out" | grep -q 'denemeSifre1' && ! echo "$out" | grep -q 'Deneme Adi' && ! echo "$out" | grep -q "$(B tek.p12 | cut -c1-40)"; ok $? "çıktıda şifre, anahtar metni ve sertifikadaki ad yok"
calis env IMZA_ANAHTARI_BASE64="$(B tek.p12)" IMZA_SIFRESI=yanlis sh "$S" imzasiz.aab c3.aab
[ $kod = 1 ] && [ ! -e c3.aab ] && ! echo "$out" | grep -q 'yanlis'; ok $? "yanlış şifre: hata, paket üretilmez, şifre yazılmaz" "$kod $out"
calis env IMZA_ANAHTARI_BASE64='bu-base64-degil!!' IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c4.aab
[ $kod = 1 ] && [ ! -e c4.aab ]; ok $? "bozuk anahtar metni: hata" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(base64 -w 60 tek.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c5.aab
[ $kod = 0 ] && [ -s c5.aab ]; ok $? "satır sonlu yapıştırılmış anahtar metni kabul edilir" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B iki.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c6.aab
[ $kod = 1 ] && [ ! -e c6.aab ]; ok $? "dosyada iki anahtar varsa ve takma ad verilmediyse durur" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B iki.p12)" IMZA_SIFRESI=denemeSifre1 IMZA_TAKMA_AD=iki sh "$S" imzasiz.aab c7.aab
[ $kod = 0 ] && J keytool -printcert -jarfile c7.aab | grep -q 'CN=Iki'; ok $? "takma adla seçilen anahtarla imzalanır" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B eski.jks)" IMZA_SIFRESI=depoSifre22 sh "$S" imzasiz.aab c8.aab
[ $kod = 1 ] && [ ! -e c8.aab ]; ok $? "anahtarın kendi şifresi farklıysa ve verilmediyse hata" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B eski.jks)" IMZA_SIFRESI=depoSifre22 IMZA_ANAHTAR_SIFRESI=anahtarSifre33 sh "$S" imzasiz.aab c9.aab
[ $kod = 0 ] && [ -s c9.aab ]; ok $? "eski tür anahtar dosyası (JKS) ayrı anahtar şifresiyle imzalar" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B ec.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c10.aab
[ $kod = 0 ] && J jarsigner -verify c10.aab | grep -q 'jar verified'; ok $? "eliptik eğri anahtarıyla da imzalar" "$kod $out"
# Google Play'in kuralı: anahtarın geçerliliği 22 Ekim 2033'ten sonra bitmeli
J keytool -genkeypair -keystore kisa.p12 -storetype PKCS12 -storepass denemeSifre1 -alias kisa -keyalg RSA -keysize 2048 -validity 90 -dname "CN=Kisa" >/dev/null
GUN=$(( ( $(date -u -d 2033-10-22 +%s) - $(date -u -d 2026-01-01 +%s) ) / 86400 ))
J keytool -genkeypair -keystore sinir1.p12 -storetype PKCS12 -storepass denemeSifre1 -alias s1 -keyalg RSA -keysize 2048 -startdate "2026/01/01 00:00:00" -validity $GUN -dname "CN=Sinir1" >/dev/null
J keytool -genkeypair -keystore sinir2.p12 -storetype PKCS12 -storepass denemeSifre1 -alias s2 -keyalg RSA -keysize 2048 -startdate "2026/01/01 00:00:00" -validity $((GUN + 2)) -dname "CN=Sinir2" >/dev/null
calis env IMZA_ANAHTARI_BASE64="$(B kisa.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c13.aab
[ $kod = 1 ] && [ ! -e c13.aab ] && echo "$out" | grep -q '22 Ekim 2033'; ok $? "90 günlük (varsayılan ömürlü) anahtar: durur, paket üretilmez" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B sinir1.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c14.aab
[ $kod = 1 ] && [ ! -e c14.aab ]; ok $? "tam 22 Ekim 2033'te biten anahtar: durur (sınırdan SONRA bitmeli)" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B sinir2.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" imzasiz.aab c15.aab
[ $kod = 0 ] && [ -s c15.aab ] && echo "$out" | grep -q 'Anahtarın geçerliliği: 24 Oct 2033'; ok $? "24 Ekim 2033'te biten anahtar: imzalar ve bitiş tarihini yazar" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B tek.p12)" IMZA_SIFRESI=denemeSifre1 IMZA_TAKMA_AD=yokboyle sh "$S" imzasiz.aab c16.aab
[ $kod = 1 ] && [ ! -e c16.aab ]; ok $? "dosyada olmayan takma ad: açık hata" "$kod $out"
# şifre kutuya boşluk ya da satır sonuyla yapıştırılmışsa
calis env IMZA_ANAHTARI_BASE64="$(B tek.p12)" IMZA_SIFRESI="$(printf 'denemeSifre1\r\n')x" sh "$S" imzasiz.aab c17.aab
[ $kod = 1 ] && [ ! -e c17.aab ]; ok $? "şifrenin ortasına satır sonu girmişse (başka şifre): hata" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B tek.p12)" IMZA_SIFRESI="  denemeSifre1 " sh "$S" imzasiz.aab c18.aab
[ $kod = 0 ] && [ -s c18.aab ] && echo "$out" | grep -q 'boşluk'; ok $? "şifrenin başında / sonunda boşluk: kırpılıp imzalanır, not düşülür" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B tek.p12)" IMZA_SIFRESI="$(printf 'denemeSifre1\r\n\n')
" sh "$S" imzasiz.aab c19.aab
[ $kod = 0 ] && [ -s c19.aab ]; ok $? "şifrenin sonunda satır sonu (Windows türü de): kırpılıp imzalanır" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B eski.jks)" IMZA_SIFRESI=depoSifre22 IMZA_ANAHTAR_SIFRESI=" anahtarSifre33
" sh "$S" imzasiz.aab c20.aab
[ $kod = 0 ] && [ -s c20.aab ]; ok $? "anahtarın kendi şifresinde boşluk / satır sonu: kırpılıp imzalanır" "$kod $out"
J keytool -genkeypair -keystore bosluklu.p12 -storetype PKCS12 -storepass " bosluklu sifre " -alias b -keyalg RSA -keysize 2048 -validity 9000 -dname "CN=B" >/dev/null
calis env IMZA_ANAHTARI_BASE64="$(B bosluklu.p12)" IMZA_SIFRESI=" bosluklu sifre " sh "$S" imzasiz.aab c21.aab
[ $kod = 0 ] && [ -s c21.aab ] && ! echo "$out" | grep -q 'boşluk'; ok $? "gerçekten boşlukla başlayıp biten şifre: olduğu gibi kullanılır" "$kod $out"
calis env -u IMZA_SIFRESI IMZA_ANAHTARI_BASE64="$(B tek.p12)" sh "$S" imzasiz.aab c11.aab
[ $kod = 1 ]; ok $? "şifre tanımsızsa hata" "$kod $out"
calis env IMZA_ANAHTARI_BASE64="$(B tek.p12)" IMZA_SIFRESI=denemeSifre1 sh "$S" yok.aab c12.aab
[ $kod = 1 ]; ok $? "imzalanacak paket yoksa hata" "$kod $out"
[ -z "$(ls -d /tmp/imza.* 2>/dev/null)" ]; ok $? "geçici anahtar dosyası geride kalmıyor"

# paketin içinden okuma (mobile/paket-bilgisi.py): dışarıdan araç indirmeden, paketin kendi bildiriminden
calis python3 -I "$PB" imzasiz.aab --beklenen-kod 1026 --beklenen-paket app.dongu.okey
[ $kod = 0 ] && echo "$out" | grep -q 'paket adı: app.dongu.okey' && echo "$out" | grep -q 'sürüm: 10.26 · sürüm kodu: 1026' && echo "$out" | grep -q 'en düşük Android API: 24 · hedef Android API: 36'; ok $? "paket bilgisi: paket adı, sürüm, sürüm kodu, en düşük ve hedef API okunuyor" "$kod $out"
echo "$out" | grep -q 'allowBackup): false' && echo "$out" | grep -q 'izinler (3):' && echo "$out" | grep -q '  android.permission.WRITE_EXTERNAL_STORAGE (en çok Android API 28)' && ! echo "$out" | grep -q 'BIND_JOB_SERVICE'; ok $? "paket bilgisi: yedekleme ayarı ve izinlerin tam listesi (yinelenen bir kez; bileşen izni izin sayılmaz)" "$out"
calis python3 -I "$PB" c2.aab --beklenen-kod 1026
[ $kod = 0 ] && echo "$out" | grep -q 'sürüm kodu: 1026'; ok $? "paket bilgisi: imzalı pakette de aynı okunuyor" "$kod $out"
calis python3 -I "$PB" imzasiz.aab --beklenen-kod 1027
[ $kod = 1 ] && echo "$out" | grep -q 'HATA: sürüm kodu beklenen 1027, pakette 1026'; ok $? "paket bilgisi: sürüm kodu beklenenle uyuşmuyorsa hata" "$kod $out"
calis python3 -I "$PB" imzasiz.aab --beklenen-paket app.baska.oyun
[ $kod = 1 ] && echo "$out" | grep -q 'HATA: paket adı'; ok $? "paket bilgisi: paket adı beklenenle uyuşmuyorsa hata" "$kod $out"
calis python3 -I "$PB" bozuk.aab
[ $kod = 1 ] && echo "$out" | grep -q 'okunamadı'; ok $? "paket bilgisi: bozuk bildirimde açık hata (çökme yok)" "$kod $out"
calis python3 -I "$PB" yok.aab
[ $kod = 1 ] && echo "$out" | grep -q 'okunamadı'; ok $? "paket bilgisi: paket yoksa açık hata" "$kod $out"
! grep -nE 'urllib|requests|subprocess|socket|os\.system|http\.client' "$PB" >/dev/null; ok $? "paket bilgisi: ağa çıkan ya da başka program çalıştıran kod yok"

# iş akışındaki adım: metni dosyadan alınır ve üç durumda çalıştırılır
python3 - "$ROOT/ci/android.yml" > adim.info <<'PY'
import sys, yaml, re
d = yaml.safe_load(open(sys.argv[1], encoding='utf-8')); st = d['jobs']['build']['steps']
ad = [x.get('name') or x.get('uses') for x in st]
i = [k for k, x in enumerate(st) if (x.get('name') or '').startswith('İmzalı paket (')]
s = st[i[0]] if i else {}
open('adim.sh', 'w', encoding='utf-8').write((s.get('run') or '').replace('${{ github.sha }}', 'abc1234').replace('${{ github.run_number }}', '40'))
tum_run = '\n'.join(x.get('run') or '' for x in st)
print('var' if i else 'yok')
print('env' if sorted(k for k in (s.get('env') or {}) if k.startswith('IMZA_')) == ['IMZA_ANAHTARI_BASE64', 'IMZA_ANAHTAR_SIFRESI', 'IMZA_SIFRESI', 'IMZA_TAKMA_AD'] else 'env-eksik')
print('gizli-run-icinde' if re.search(r'secrets\.', tum_run) else 'temiz')
print('main' if 'refs/heads/main' in (s.get('if') or '') else 'kosulsuz')
print('sonra' if i and i[0] > [k for k, x in enumerate(st) if (x.get('name') or '').startswith('Sürüm sayfasına koy')][0] else 'once')
print('bash' if s.get('shell') == 'bash' else 'kabuk-yok')
ic = [k for k, x in enumerate(st) if (x.get('name') or '').startswith('İmzalı paketin içeriği')]
c = st[ic[0]] if ic else {}
open('adim2.sh', 'w', encoding='utf-8').write(c.get('run') or '')
yayk = [k for k, x in enumerate(st) if (x.get('name') or '').startswith('İmzalı paketi yayımla')]
print('icerik' if ic and i and yayk and i[0] < ic[0] < yayk[0] and not (c.get('env') or {}) and "hashFiles('imzali/*.aab')" in (c.get('if') or '') and c.get('shell') == 'bash' and '--beklenen-kod' in c['run'] and '--beklenen-paket app.dongu.okey' in c['run'] else 'icerik-yok')
print('indirme-yok' if not re.search(r'curl|wget|bundletool|gh api|npm |npx |pip ', s.get('run') or '') and 'GH_TOKEN' not in (s.get('env') or {}) else 'indirme-var')
gizli = [k for k, x in enumerate(st) if any('secrets.' in str(v) for v in (x.get('env') or {}).values()) or 'secrets.' in str(x.get('with') or '')]
print('tek' if gizli == i else 'cok')
print('bilgi' if any('paket-bilgisi.py' in (x.get('run') or '') and 'build-info.txt' in (x.get('run') or '') for x in st) else 'bilgi-yok')
yay = [x for x in st if (x.get('name') or '').startswith('İmzalı paketi yayımla')]
print('yayim' if yay and "hashFiles('imzali/*.aab')" in (yay[0].get('if') or '') and 'play-paketi' in yay[0]['run'] and 'android-latest' not in yay[0]['run'] else 'yayim-yok')
PY
A=$(sed -n 1p adim.info); E=$(sed -n 2p adim.info); G=$(sed -n 3p adim.info); M=$(sed -n 4p adim.info); O=$(sed -n 5p adim.info); K=$(sed -n 6p adim.info); IC=$(sed -n 7p adim.info); IN=$(sed -n 8p adim.info); TEK=$(sed -n 9p adim.info); BI=$(sed -n 10p adim.info); Y=$(sed -n 11p adim.info)
[ "$A" = var ]; ok $? "iş akışında imzalama adımı var"
[ "$E" = env ]; ok $? "dört gizli ayar adıma ortam değişkeni olarak veriliyor" "$E"
[ "$G" = temiz ]; ok $? "hiçbir komut satırında gizli ayar doğrudan geçmiyor" "$G"
[ "$M" = main ] && [ "$O" = sonra ] && [ "$K" = bash ]; ok $? "adım yalnız main dalında, öteki çıktılar yayımlandıktan sonra ve hata yakalayan kabukla çalışıyor" "$M $O $K"
[ "$Y" = yayim ]; ok $? "imzalı paket ayrı sürüm sayfasında (play-paketi) yayımlanıyor; testerların sayfasına konmuyor" "$Y"
[ "$TEK" = tek ]; ok $? "gizli ayarlar yalnız imzalama adımına veriliyor (başka hiçbir adıma değil)" "$TEK"
[ "$IN" = indirme-yok ]; ok $? "imzalama adımında dışarıdan araç indirilmiyor, depo anahtarı (GH_TOKEN) da verilmiyor" "$IN"
[ "$IC" = icerik ]; ok $? "içerik denetimi adımı imzalamadan sonra, yayımlamadan önce; gizli ayar almıyor; sürüm kodu ve paket adını sınıyor" "$IC"
[ "$BI" = bilgi ]; ok $? "derleme bilgisine (build-info.txt) mağaza paketinin izin listesi de yazılıyor" "$BI"
for c in a b c; do mkdir -p $c/mobile $c/out; cp "$S" "$PB" $c/mobile/; echo 10.26 > $c/mobile/version.txt; echo 1026 > $c/mobile/versioncode.txt; cp imzasiz.aab $c/out/dongu-release-unsigned-10.26.aab; done
calis bash -c "cd a && env -u IMZA_ANAHTARI_BASE64 RUNNER_TEMP=$W GH_TOKEN= bash --noprofile --norc -eo pipefail ../adim.sh"
[ $kod = 0 ] && [ ! -e a/imzali ]; ok $? "adım: anahtar yoksa hata vermeden geçer, klasör bırakmaz" "$kod $out"
calis bash -c "cd b && env IMZA_ANAHTARI_BASE64='$(B tek.p12)' IMZA_SIFRESI=denemeSifre1 IMZA_ANAHTAR_SIFRESI= IMZA_TAKMA_AD= RUNNER_TEMP=$W GH_TOKEN= bash --noprofile --norc -eo pipefail ../adim.sh"
[ $kod = 0 ] && [ -s b/imzali/dongu-release-10.26.aab ] && grep -q 'kod 1026' b/imzali/imza-bilgisi.txt && grep -q 'paket özeti (SHA-256): [0-9a-f]\{64\}' b/imzali/imza-bilgisi.txt; ok $? "adım: anahtar varsa imzalı paket ve bilgi dosyası üretir" "$kod $out"
calis bash -c "cd c && env IMZA_ANAHTARI_BASE64='$(B tek.p12)' IMZA_SIFRESI=yanlis IMZA_ANAHTAR_SIFRESI= IMZA_TAKMA_AD= RUNNER_TEMP=$W GH_TOKEN= bash --noprofile --norc -eo pipefail ../adim.sh"
[ $kod != 0 ] && [ -z "$(ls c/imzali/*.aab 2>/dev/null)" ]; ok $? "adım: yanlış şifrede kırılır, paket yayımlanacak hâle gelmez" "$kod $out"

calis bash -c "cd b && bash --noprofile --norc -eo pipefail ../adim2.sh"
[ $kod = 0 ] && grep -q 'sürüm kodu: 1026' b/imzali/imza-bilgisi.txt && grep -q 'com.android.vending.BILLING' b/imzali/imza-bilgisi.txt; ok $? "içerik adımı: sürüm kodu uyuyorsa geçer; izin listesi bilgi dosyasına eklenir" "$kod $out"
echo 1027 > b/mobile/versioncode.txt
calis bash -c "cd b && bash --noprofile --norc -eo pipefail ../adim2.sh"
[ $kod != 0 ] && echo "$out" | grep -q 'HATA: sürüm kodu'; ok $? "içerik adımı: sürüm kodu uyuşmuyorsa derleme kırılır (paket yayımlanmaz)" "$kod $out"

# düz metin denetimleri
! grep -nE 'set -x|echo[^|]*\$IMZA_(SIFRESI|KP|ANAHTARI_BASE64|ANAHTAR_SIFRESI)' "$S" >/dev/null; ok $? "imzala.sh şifreyi ya da anahtarı ekrana yazan komut içermiyor"
grep -q 'storepass:env' "$S" && grep -q 'keypass:env' "$S" && ! grep -qE -- '-storepass +"?\$' "$S"; ok $? "şifreler komut satırına değil ortam değişkeniyle veriliyor"
grep -q 'imzala.sh' "$ROOT/gh_push.sh" && grep -q 'paket-bilgisi.py' "$ROOT/gh_push.sh"; ok $? "gh_push.sh imzala.sh ve paket-bilgisi.py dosyalarını depoya gönderiyor"
[ -z "$(find "$ROOT/mobile" "$ROOT/ci" -maxdepth 2 -type f \( -name '*.jks' -o -name '*.p12' -o -name '*.keystore' \) ! -name 'debug-test.keystore')" ]; ok $? "depoya gidecek klasörlerde deneme anahtarı dışında anahtar dosyası yok"
cd "$ROOT" && [ -n "$W" ] && [ -d "$W" ] && case "$W" in /tmp/qa_imza.*) find "$W" -depth -delete;; esac
echo "SONUÇ: $P geçti, $F kaldı"; [ $F = 0 ]
