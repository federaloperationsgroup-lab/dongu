#!/usr/bin/env python3
# Döngü — uygulama paketinin (AAB) birleşmiş bildirimini (AndroidManifest) okur ve özetini yazar:
# paket adı, sürüm, sürüm kodu, en düşük / hedef Android sürümü, yedekleme ayarı ve izinlerin tam listesi.
# Mağazaya gidecek paketin içinde gerçekte ne olduğu buradan görülür (kaynak kodda görünmeyen, kitaplıkların getirdiği izinler dâhil).
# Dışarıdan araç indirmez; yalnız Python'un kendi kitaplıklarını kullanır (paketin içindeki bildirim protobuf biçimindedir).
# Kullanım: python3 paket-bilgisi.py <paket.aab> [--beklenen-kod 1026] [--beklenen-paket app.dongu.okey]
# Çıkış kodu: 0 = okundu (beklenenler verildiyse uyuyor); 1 = okunamadı ya da beklenenle uyuşmuyor.
import sys
import zipfile

ANDROID = 'http://schemas.android.com/apk/res/android'


def varint(b, i):
    n = 0
    k = 0
    while True:
        c = b[i]
        i += 1
        n |= (c & 0x7F) << k
        if not c & 0x80:
            return n, i
        k += 7
        if k > 63:
            raise ValueError('bozuk sayı')


def alanlar(b):
    """Bir protobuf iletisinin alanlarını (numara, tür, değer) olarak verir."""
    i = 0
    n = len(b)
    while i < n:
        anahtar, i = varint(b, i)
        no, tur = anahtar >> 3, anahtar & 7
        if tur == 0:
            deger, i = varint(b, i)
        elif tur == 1:
            deger, i = b[i:i + 8], i + 8
        elif tur == 2:
            uzunluk, i = varint(b, i)
            if i + uzunluk > n:
                raise ValueError('bozuk uzunluk')
            deger, i = b[i:i + uzunluk], i + uzunluk
        elif tur == 5:
            deger, i = b[i:i + 4], i + 4
        else:
            raise ValueError('bilinmeyen alan türü')
        yield no, tur, deger


def yazi(b):
    return b.decode('utf-8', 'replace')


def ilkel(b):
    """Item.prim (Primitive) → okunur değer."""
    for no, tur, d in alanlar(b):
        if no == 6 and tur == 0:      # int_decimal_value
            return str(d if d < 2 ** 31 else d - 2 ** 32)
        if no == 7 and tur == 0:      # int_hexadecimal_value
            return hex(d)
        if no == 8 and tur == 0:      # boolean_value
            return 'true' if d else 'false'
    return None


def derlenmis(b):
    """XmlAttribute.compiled_item (Item) → okunur değer (yalnız yazı ve sayı / doğru-yanlış)."""
    for no, tur, d in alanlar(b):
        if no == 2 and tur == 2:      # str { value = 1 }
            for n2, t2, d2 in alanlar(d):
                if n2 == 1 and t2 == 2:
                    return yazi(d2)
        if no == 7 and tur == 2:      # prim
            return ilkel(d)
    return None


def oznitelik(b):
    ad_alani = ad = deger = None
    der = None
    for no, tur, d in alanlar(b):
        if no == 1 and tur == 2:
            ad_alani = yazi(d)
        elif no == 2 and tur == 2:
            ad = yazi(d)
        elif no == 3 and tur == 2:
            deger = yazi(d)
        elif no == 6 and tur == 2:
            der = derlenmis(d)
    if not deger and der is not None:
        deger = der
    return ad_alani or '', ad or '', deger or ''


def oge(b):
    """XmlElement → (ad, öznitelikler, çocuk öğeler)."""
    ad = ''
    ozn = {}
    cocuk = []
    for no, tur, d in alanlar(b):
        if no == 3 and tur == 2:
            ad = yazi(d)
        elif no == 4 and tur == 2:
            alan, a, v = oznitelik(d)
            ozn[('android:' if alan == ANDROID else '') + a] = v
        elif no == 5 and tur == 2:
            for n2, t2, d2 in alanlar(d):      # XmlNode { element = 1 }
                if n2 == 1 and t2 == 2:
                    cocuk.append(oge(d2))
    return ad, ozn, cocuk


def bildirim(aab):
    with zipfile.ZipFile(aab) as z:
        ham = z.read('base/manifest/AndroidManifest.xml')
    for no, tur, d in alanlar(ham):            # XmlNode { element = 1 }
        if no == 1 and tur == 2:
            return oge(d)
    raise ValueError('bildirimde kök öğe yok')


def ozet(aab):
    ad, ozn, cocuk = bildirim(aab)
    if ad != 'manifest':
        raise ValueError('kök öğe manifest değil: ' + ad)
    b = {'paket': ozn.get('package', ''), 'kod': ozn.get('android:versionCode', ''), 'surum': ozn.get('android:versionName', ''),
         'en_dusuk': '', 'hedef': '', 'yedek': '(yazılmamış)', 'izinler': [], 'sorgular': 0}
    for cad, cozn, ccocuk in cocuk:
        if cad == 'uses-sdk':
            b['en_dusuk'] = cozn.get('android:minSdkVersion', '')
            b['hedef'] = cozn.get('android:targetSdkVersion', '')
        elif cad in ('uses-permission', 'uses-permission-sdk-23'):
            izin = cozn.get('android:name', '')
            if 'android:maxSdkVersion' in cozn:
                izin += ' (en çok Android API ' + cozn['android:maxSdkVersion'] + ')'
            b['izinler'].append(izin)
        elif cad == 'application':
            if 'android:allowBackup' in cozn:
                b['yedek'] = cozn['android:allowBackup']
        elif cad == 'queries':
            b['sorgular'] = len(ccocuk)
    b['izinler'] = sorted(set(b['izinler']))
    return b


def main(argv):
    if len(argv) < 2:
        print('Kullanım: python3 paket-bilgisi.py <paket.aab> [--beklenen-kod N] [--beklenen-paket AD]')
        return 1
    beklenen = {}
    i = 2
    while i + 1 < len(argv):
        if argv[i] == '--beklenen-kod':
            beklenen['kod'] = argv[i + 1]
        elif argv[i] == '--beklenen-paket':
            beklenen['paket'] = argv[i + 1]
        i += 2
    try:
        b = ozet(argv[1])
    except Exception as e:                      # bozuk ya da beklenmeyen biçimde paket
        print('HATA: paketin bildirimi okunamadı: ' + str(e))
        return 1
    print('--- paketin içinden okunan (birleşmiş bildirim) ---')
    print('paket adı: ' + b['paket'])
    print('sürüm: ' + b['surum'] + ' · sürüm kodu: ' + b['kod'])
    print('en düşük Android API: ' + b['en_dusuk'] + ' · hedef Android API: ' + b['hedef'])
    print('Google yedeği (allowBackup): ' + b['yedek'])
    print('izinler (' + str(len(b['izinler'])) + '):')
    for izin in b['izinler']:
        print('  ' + izin)
    kod = 0
    for anahtar, ad in (('kod', 'sürüm kodu'), ('paket', 'paket adı')):
        if anahtar in beklenen and beklenen[anahtar] != b[anahtar]:
            print('HATA: ' + ad + ' beklenen ' + beklenen[anahtar] + ', pakette ' + b[anahtar])
            kod = 1
    return kod


if __name__ == '__main__':
    sys.exit(main(sys.argv))
