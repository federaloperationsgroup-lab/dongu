#!/usr/bin/env python3
"""iPhone paketini (arşivdeki App.app ya da .ipa) açıp App Store'a gitmeden önce denetler (v10.28).
Kullanım: python3 -I ios-paket-bilgisi.py <App.app | Dongu.xcarchive | dosya.ipa> [--beklenen-surum 10.28]
Çıkış kodu: 0 uygun, 1 uygun değil. Gizli bilgi okumaz ve yazmaz."""
import glob, json, os, plistlib, re, sys, tempfile, zipfile

def bul(yol):
    if yol.endswith('.ipa'):
        d = tempfile.mkdtemp(); zipfile.ZipFile(yol).extractall(d); yol = d
    if os.path.basename(yol.rstrip('/')).endswith('.app'): return yol
    for k in ('Products/Applications/*.app', 'Payload/*.app'):
        g = glob.glob(os.path.join(yol, k))
        if g: return g[0]
    sys.exit('HATA: pakette uygulama bulunamadı: ' + yol)

def main():
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    bek = a[a.index('--beklenen-surum') + 1] if '--beklenen-surum' in a else None
    app = bul(a[0]); p = plistlib.load(open(os.path.join(app, 'Info.plist'), 'rb')); hata = []
    def ist(kosul, ad, deger=''):
        print(('TAMAM ' if kosul else 'HATA  ') + ad + (' :: ' + str(deger) if deger != '' else ''))
        if not kosul: hata.append(ad)
    g = p.get
    ist(g('CFBundleIdentifier') == 'app.dongu.okey', 'uygulama kimliği', g('CFBundleIdentifier'))
    ist(g('CFBundleDisplayName') == 'Döngü', 'telefondaki ad', g('CFBundleDisplayName'))
    v, b = g('CFBundleShortVersionString', ''), g('CFBundleVersion', '')
    ist(re.fullmatch(r'\d+\.\d+', v) is not None and (bek is None or v == bek), 'sürüm', v)
    ist(re.fullmatch(r'\d+(\.\d+){0,2}', b) is not None, 'yapı numarası', b)
    yon = ['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']
    ist(sorted(g('UISupportedInterfaceOrientations', [])) == yon and sorted(g('UISupportedInterfaceOrientations~ipad', [])) == yon, 'yalnız yatay (iPhone ve iPad)')
    ist(sorted(g('UIDeviceFamily', [])) == [1, 2], 'cihazlar: iPhone ve iPad', g('UIDeviceFamily'))
    ist(g('CFBundleLocalizations') == ['tr', 'en'] and g('CFBundleDevelopmentRegion') == 'tr', 'diller', g('CFBundleLocalizations'))
    ist(g('ITSAppUsesNonExemptEncryption') is False, 'şifreleme beyanı: yalnız standart HTTPS (muaf)')
    ist('NSAppTransportSecurity' not in p, 'şifresiz bağlantıya izin yok')
    ist(not [k for k in p if k.endswith('UsageDescription')], 'telefon izni istenmiyor (konum, kamera, mikrofon, rehber, fotoğraf)', [k for k in p if k.endswith('UsageDescription')] or '')
    ist('GADApplicationIdentifier' not in p and 'SKAdNetworkItems' not in p, 'reklam yazılımı yok')
    sdk = str(g('DTSDKName', '')); ist(re.match(r'iphone(os|simulator)(2[6-9]|[3-9]\d)', sdk) is not None, 'Apple SDK (en az iOS 26)', sdk + ' / Xcode ' + str(g('DTXcode', '')))
    ist(str(g('MinimumOSVersion', '')).split('.')[0].isdigit() and int(str(g('MinimumOSVersion')).split('.')[0]) >= 15, 'en düşük iOS', g('MinimumOSVersion'))
    pi = os.path.join(app, 'PrivacyInfo.xcprivacy')
    if os.path.exists(pi):
        d = plistlib.load(open(pi, 'rb')); t = [x['NSPrivacyCollectedDataType'].replace('NSPrivacyCollectedDataType', '') for x in d['NSPrivacyCollectedDataTypes']]
        ist(d['NSPrivacyTracking'] is False and not any(x['NSPrivacyCollectedDataTypeTracking'] for x in d['NSPrivacyCollectedDataTypes']), 'gizlilik bildirimi: izleme yok', ', '.join(t))
    else: ist(False, 'gizlilik bildirimi (PrivacyInfo.xcprivacy) pakette')
    www = os.path.join(app, 'public'); idx = os.path.join(www, 'index.html'); s = open(idx, encoding='utf-8').read() if os.path.exists(idx) else ''
    ist("VERSION = '%s'" % v in s, 'oyunun sürümü paketin sürümüyle aynı')
    m = re.search(r'window\.DONGU_CONFIG=(\{.*?\});</script>', s); c = json.loads(m.group(1)) if m else {}
    ist(bool(m) and 'server' not in c and c.get('store') is True and c.get('ads') is False, 'ayar: canlı sunucu, satın alma açık, reklam kapalı', c)
    ist(not os.path.exists(os.path.join(www, 'kanal.js')) and 'localhost:9777' not in s and not glob.glob(os.path.join(app, '**', '*.storekit'), recursive=True), 'deneme dosyası yok')
    fw = sorted(os.path.basename(x) for x in glob.glob(os.path.join(app, 'Frameworks', '*')) if not x.endswith('.dylib')); print('BİLGİ kitaplıklar: ' + ', '.join(fw))
    izinli = {'Capacitor.framework', 'Cordova.framework', 'CapacitorCordova.framework', 'CapacitorApp.framework', 'CapacitorSplashScreen.framework', 'CapacitorStatusBar.framework', 'DonguStore.framework'}
    ist(set(fw) <= izinli and 'DonguStore.framework' in fw, 'kitaplıklar beklenenlerle aynı', ', '.join(set(fw) - izinli) or '')
    top = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(app) for f in fs); print('BİLGİ açılmış boy: %.1f MB' % (top / 1e6))
    print('SONUÇ: ' + ('uygun' if not hata else '%d hata: %s' % (len(hata), '; '.join(hata)))); sys.exit(1 if hata else 0)

if __name__ == '__main__': main()
