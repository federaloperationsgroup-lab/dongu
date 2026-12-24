#!/bin/sh
# Döngü — uygulama paketini (AAB) yükleme anahtarıyla imzalar (Google Play'e yüklenecek paket).
# Kullanım: sh imzala.sh <imzasız.aab> <imzalı.aab>
# Anahtar ve şifre yalnız ortam değişkeninden okunur (GitHub'ın gizli ayarları); dosyaya, günlüğe ya da komut satırına yazılmaz:
#   IMZA_ANAHTARI_BASE64   anahtar dosyasının (.jks) base64 metni            (zorunlu; boşsa imzalama atlanır)
#   IMZA_SIFRESI           anahtar dosyasının şifresi                         (zorunlu)
#   IMZA_ANAHTAR_SIFRESI   anahtarın kendi şifresi                            (isteğe bağlı; boşsa dosya şifresiyle aynı sayılır)
#   IMZA_TAKMA_AD          anahtarın takma adı                                (isteğe bağlı; boşsa dosyadaki tek anahtar kullanılır)
# Çıkış kodu: 0 = imzalandı ya da anahtar tanımlı değil (atlandı); 1 = anahtar tanımlı ama imzalanamadı.
set -u
GIRDI="${1:-}"; CIKTI="${2:-}"
say() { printf '%s\n' "$*"; }
if [ -z "${IMZA_ANAHTARI_BASE64:-}" ]; then say "İmza anahtarı tanımlı değil: imzalı paket üretilmedi (imzasız paket duruyor)."; exit 0; fi
[ -n "$GIRDI" ] && [ -n "$CIKTI" ] && [ -f "$GIRDI" ] || { say "HATA: imzalanacak paket bulunamadı: $GIRDI"; exit 1; }
[ -n "${IMZA_SIFRESI:-}" ] || { say "HATA: IMZA_SIFRESI tanımlı değil (GitHub'ın gizli ayarlarında anahtar dosyasının şifresi eksik)."; exit 1; }
command -v keytool >/dev/null 2>&1 && command -v jarsigner >/dev/null 2>&1 || { say "HATA: keytool / jarsigner yok (Java kurulu değil)."; exit 1; }
T=$(mktemp -d "${RUNNER_TEMP:-/tmp}/imza.XXXXXX") || { say "HATA: geçici klasör açılamadı."; exit 1; }
chmod 700 "$T"; trap 'rm -rf "$T"' EXIT INT TERM
KS="$T/anahtar.jks"
# yapıştırırken araya giren boşluk ve satır sonları atılır
printf '%s' "$IMZA_ANAHTARI_BASE64" | tr -d ' \t\r\n' | base64 -d > "$KS" 2>/dev/null || { say "HATA: IMZA_ANAHTARI_BASE64 çözülemedi (metin eksik ya da bozuk yapıştırılmış)."; exit 1; }
[ -s "$KS" ] || { say "HATA: IMZA_ANAHTARI_BASE64 boş bir dosya veriyor."; exit 1; }
chmod 600 "$KS"
export IMZA_SIFRESI
# Şifre kutuya yapıştırılırken başına ya da sonuna boşluk / satır sonu girmiş olabilir: yazıldığı gibi denenir, açılmazsa kırpılmış hâli denenir.
kirp() { printf '%s' "$1" | tr -d '\r\n' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//'; }
if ! LISTE=$(keytool -list -keystore "$KS" -storepass:env IMZA_SIFRESI 2>&1); then
  KIRPIK=$(kirp "$IMZA_SIFRESI")
  if [ -n "$KIRPIK" ] && [ "$KIRPIK" != "$IMZA_SIFRESI" ]; then IMZA_SIFRESI=$KIRPIK; export IMZA_SIFRESI; LISTE=$(keytool -list -keystore "$KS" -storepass:env IMZA_SIFRESI 2>&1) || LISTE=""; fi
  [ -n "$LISTE" ] && printf '%s\n' "$LISTE" | grep -q 'PrivateKeyEntry' || { say "HATA: anahtar dosyası açılamadı: şifre yanlış ya da dosya bozuk."; exit 1; }
  say "not: şifrenin başındaki ya da sonundaki boşluk / satır sonu atıldı."
fi
if [ -n "${IMZA_TAKMA_AD:-}" ]; then AD="$IMZA_TAKMA_AD"; else
  N=$(printf '%s\n' "$LISTE" | grep -c 'PrivateKeyEntry')
  [ "$N" = 1 ] || { say "HATA: anahtar dosyasında $N anahtar var; tek anahtar bekleniyordu (IMZA_TAKMA_AD ile seçilir)."; exit 1; }
  AD=$(printf '%s\n' "$LISTE" | grep 'PrivateKeyEntry' | head -1 | sed 's/,.*//')
fi
IMZA_KP="${IMZA_ANAHTAR_SIFRESI:-$IMZA_SIFRESI}"; export IMZA_KP
imzala() { jarsigner -keystore "$KS" -storepass:env IMZA_SIFRESI -keypass:env IMZA_KP $YONTEM -signedjar "$CIKTI" "$GIRDI" "$AD" > "$T/imza.log" 2>&1; }
# imza yöntemi Android'in kendi derleme aracının kullandığıyla aynı seçilir (SHA-256); anahtarın türü dosyadan okunur
TUR=$(keytool -list -v -keystore "$KS" -storepass:env IMZA_SIFRESI -alias "$AD" 2>/dev/null | grep -i 'Subject Public Key Algorithm' | head -1)
# Google Play'in kuralı: imza anahtarının geçerliliği 22 Ekim 2033'ten sonra bitmeli (developer.android.com/tools/publishing/preparing).
# Kısa ömürlü anahtarla imzalanan paket yüklenemez; yüklense de anahtar kısa sürede geçersiz kalır. Bu yüzden imzalamadan önce durulur.
BITIS=$(keytool -list -v -keystore "$KS" -storepass:env IMZA_SIFRESI -alias "$AD" 2>/dev/null | grep 'until:' | head -1 | sed 's/.*until: *//')
[ -n "$BITIS" ] || { say "HATA: anahtar dosyasında '$AD' adlı anahtar okunamadı (takma ad yanlış olabilir: IMZA_TAKMA_AD)."; exit 1; }
SON=$(printf '%s\n' "$BITIS" | awk '{print $3 " " $2 " " $NF}')            # "11 May 2054" (Java bu satırı hep İngilizce ay adıyla yazar)
SONGUN=$(date -u -d "$SON" +%Y%m%d 2>/dev/null || true)
[ -n "$SONGUN" ] || { say "HATA: anahtarın bitiş tarihi okunamadı ($SON)."; exit 1; }
[ "$SONGUN" -gt 20331022 ] || { say "HATA: yükleme anahtarının geçerliliği $SON tarihinde bitiyor. Google Play, 22 Ekim 2033'ten sonra biten anahtar ister; yeni bir yükleme anahtarı gerekir."; exit 1; }
case "$TUR" in *RSA*) YONTEM="-sigalg SHA256withRSA -digestalg SHA-256";; *EC*) YONTEM="-sigalg SHA256withECDSA -digestalg SHA-256";; *) YONTEM="-digestalg SHA-256";; esac
rm -f "$CIKTI"
if ! imzala; then
  KIRPIK=$(kirp "$IMZA_KP"); rm -f "$CIKTI"
  if [ -n "$KIRPIK" ] && [ "$KIRPIK" != "$IMZA_KP" ]; then IMZA_KP=$KIRPIK; export IMZA_KP; fi
  if ! imzala; then rm -f "$CIKTI"; say "HATA: paket imzalanamadı (anahtarın kendi şifresi farklı olabilir: IMZA_ANAHTAR_SIFRESI)."; grep -iE 'error|exception|hata' "$T/imza.log" | head -3; exit 1; fi
fi
if ! jarsigner -verify "$CIKTI" 2>&1 | grep -q 'jar verified'; then rm -f "$CIKTI"; say "HATA: imzalanan paket doğrulanamadı."; exit 1; fi
say "İmzalandı: $(basename "$CIKTI") ($(wc -c < "$CIKTI" | tr -d ' ') bayt)"
say "Anahtarın geçerliliği: $SON tarihine kadar (Google Play'in sınırı: 22 Ekim 2033 sonrası)"
say "İmza yöntemi: $(unzip -p "$CIKTI" 'META-INF/*.SF' 2>/dev/null | grep -o 'SHA-[0-9]*-Digest-Manifest' | head -1) · anahtar: $(printf '%s' "$TUR" | sed 's/.*: *//')"
say "--- imza sertifikası (yükleme anahtarı) ---"
keytool -printcert -jarfile "$CIKTI" 2>/dev/null | grep -E 'Valid from:|SHA1:|SHA256:|Subject Public Key Algorithm:' | sed 's/^[ \t]*//'
exit 0
