#!/usr/bin/env python3
# Döngü yasal sayfaları (v10.28, 3. sürüm metinler: App Store).
#
# Taban   : yasal/kaynak/dongu-yasal-metinler-2026-12-23.html — 23 Aralık 2026 taslağı (Kullanım Koşulları, Gizlilik Politikası ve KVKK Aydınlatma Metni,
#           Veri Silme ve KVKK Başvurusu). Viroblast'ın 1 Aralık 2026 tarihli, avukat onaylı metinlerinden uyarlanmıştı (K237).
# Değişen : yasal/degisiklikler.py — tabandan sonra oyunda değişenler (ebeveyn kilidi, sohbet anahtarı, bağlantı kaydı, e-posta ile giriş, Google ile giriş…).
#           Her "eski" metin tabanda tam bir kez bulunmalıdır; bulunmazsa derleme durur (yanlış yere yazma olmasın).
# Şirket  : yasal/kaynak/sirket.html — şirket bilgisi paragrafları (Viroblast'ın yayındaki sayfalarından, değiştirilmeden).
# Tarih   : yasal/yururluk.txt — metinlerin yürürlük / son güncelleme tarihi (tek satır).
#
# Çıktılar:
#   web/yasal/{gizlilik,kosullar,hesap-silme}.html     oyunun kendi sayfaları (dongu.app/gizlilik, /kosullar, /hesap-silme; metinler arası bağlantılar site içi)
#   yasal/cikti/site-paketi/                           orvundagames.com için: içerik parçaları, hazır sayfalar, OKU-BENI.txt (metinler arası bağlantılar şirket sitesine)
#   yasal/cikti/{kosullar,gizlilik,veri-silme}.txt     düz metin (gözden geçirme ve karşılaştırma için)
# Kullanım: python3 build-yasal.py
import re, os, sys, html, importlib.util

ROOT = os.path.dirname(os.path.abspath(__file__))
Y = os.path.join(ROOT, 'yasal')
BASE = open(os.path.join(Y, 'kaynak', 'dongu-yasal-metinler-2026-12-23.html'), encoding='utf-8').read()
SIRKET = open(os.path.join(Y, 'kaynak', 'sirket.html'), encoding='utf-8').read()
TARIH = open(os.path.join(Y, 'yururluk.txt'), encoding='utf-8').read().strip()
spec = importlib.util.spec_from_file_location('degisiklikler', os.path.join(Y, 'degisiklikler.py')); deg = importlib.util.module_from_spec(spec); spec.loader.exec_module(deg)

SITE = 'https://orvundagames.com/oyunlar/dongu/'
BELGELER = [  # anahtar, tabandaki başlık, oyundaki dosya ve adres, sitedeki adres
    ('kosullar', 'Döngü Kullanım Koşulları', 'kosullar.html', '/kosullar', SITE + 'kosullar'),
    ('gizlilik', 'Döngü Gizlilik Politikası ve KVKK Aydınlatma Metni', 'gizlilik.html', '/gizlilik', SITE + 'gizlilik'),
    ('veri-silme', 'Döngü Veri Silme ve KVKK Başvurusu', 'hesap-silme.html', '/hesap-silme', SITE + 'veri-silme'),
]
OYUN_ADRES = {SITE + 'kosullar': '/kosullar', SITE + 'gizlilik': '/gizlilik', SITE + 'veri-silme': '/hesap-silme'}

def die(msg): sys.stderr.write('build-yasal: ' + msg + '\n'); sys.exit(1)

def sirket(ad):
    m = re.search(r'<!--' + ad + r'-->\n(.*?)\n<!--', SIRKET, flags=re.S)
    if not m: die('şirket bloğu yok: ' + ad)
    return m.group(1).strip()

def bol(base):
    parts = re.split(r'(?=<h1[ >])', base); out = {}
    for p in parts:
        m = re.match(r'<h1[^>]*>(.*?)</h1>', p)
        if m: out[m.group(1)] = p.strip()
    return out

def degistir(key, h):
    n = 0
    for (belge, eski, yeni, neden) in deg.DEGISIKLIKLER:
        if belge != key: continue
        c = h.count(eski)
        if c != 1: die('%s: değişiklik tabanda %d kez bulundu (1 olmalı): %s… [%s]' % (key, c, eski[:70], neden))
        h = h.replace(eski, yeni); n += 1
    return h, n

def temizle(h):
    h = re.sub(r'<colgroup>.*?</colgroup>\n?', '', h, flags=re.S)
    h = re.sub(r' class="(odd|even|header)"', '', h)
    h = re.sub(r'<tr>\s*(<td>\s*</td>\s*)+</tr>\n?', '', h)        # değişiklik izlerinden kalan boş satırlar
    h = re.sub(r'<li>\s*</li>\n?', '', h)                           # boş maddeler
    h = re.sub(r'<h2[^>]*>\s*</h2>\n?', '', h)                      # boş başlıklar
    h = re.sub(r'<ul>\s*</ul>\n?', '', h)
    h = re.sub(r'<th><strong>(.*?)</strong></th>', r'<th>\1</th>', h)
    return h

def sirket_koy(key, h):
    if key == 'kosullar':
        a = "<p>1.2. [ŞİRKET BİLGİSİ: Viroblast Kullanım Koşulları’nın 1.2. maddesi aynen konur (unvan, adres, MERSİS, telefon, e-posta).]</p>"
        b = "<p>[ŞİRKET BİLGİSİ: Viroblast Kullanım Koşulları’nın 23. maddesindeki iletişim satırları aynen konur.]</p>"
        if h.count(a) != 1 or h.count(b) != 1: die('kosullar: şirket bilgisi işaretleri bulunamadı')
        h = h.replace(a, '<p>1.2. ' + sirket('KOSULLAR_1_2') + '</p>').replace(b, sirket('KOSULLAR_23'))
    if key == 'gizlilik':
        a = "<p>[ŞİRKET BİLGİSİ: Viroblast Gizlilik sayfasında “Veri sorumlusu” başlığının altındaki paragraf aynen konur.]</p>"
        if h.count(a) != 1: die('gizlilik: şirket bilgisi işareti bulunamadı')
        h = h.replace(a, sirket('VERI_SORUMLUSU'))
    return h

def listeden_tablo(h):
    # "Etiket: değer · Etiket: değer" biçimindeki madde listeleri (taslakta tabloların düz yazı karşılığı) tablo olarak gösterilir; metin değişmez.
    def conv(m):
        items = re.findall(r'<li><p>(.*?)</p></li>', m.group(0), flags=re.S)
        if len(items) < 2 or len(items) != m.group(0).count('<li>'): return m.group(0)
        rows, labels = [], None
        for it in items:
            parts = it.split(' · ')
            if len(parts) < 2: return m.group(0)
            ls, vs = [], []
            for p in parts:
                if ': ' not in p: return m.group(0)
                l, v = p.split(': ', 1); ls.append(l); vs.append(v)
            if labels is None: labels = ls
            elif ls != labels: return m.group(0)
            rows.append(vs)
        t = '<table>\n<thead>\n<tr>\n' + ''.join('<th>%s</th>\n' % l for l in labels) + '</tr>\n</thead>\n<tbody>\n'
        for r in rows: t += '<tr>\n' + ''.join('<td>%s</td>\n' % v for v in r) + '</tr>\n'
        return t + '</tbody>\n</table>'
    h = re.sub(r'<ul>\n(?:<li><p>.*?</p></li>\n)+</ul>', conv, h, flags=re.S)
    # "1. …", "2. …" diye başlayan maddeler numaralı liste olur
    def num(m):
        items = re.findall(r'<li><p>(.*?)</p></li>', m.group(0), flags=re.S)
        if not items or any(not re.match(r'%d\. ' % (i + 1), it) for i, it in enumerate(items)): return m.group(0)
        return '<ol>\n' + ''.join('<li><p>%s</p></li>\n' % re.sub(r'^\d+\. ', '', it) for it in items) + '</ol>'
    return re.sub(r'<ul>\n(?:<li><p>.*?</p></li>\n)+</ul>', num, h, flags=re.S)

AD = r'(Döngü Gizlilik Politikası|Gizlilik Politikası ve KVKK Aydınlatma Metni|Veri Silme ve KVKK Başvurusu|Google Gizlilik Politikası|Apple Gizlilik Politikası)'
def baglantilar(h, oyun):
    def a(m):
        url = m.group(2)
        if oyun and url in OYUN_ADRES: return '<a href="%s">%s</a>' % (OYUN_ADRES[url], m.group(1))
        if url.startswith(SITE): return '<a href="%s">%s</a>' % (url, m.group(1))
        return '<a href="%s" target="_blank" rel="noopener">%s</a>' % (html.escape(url, quote=True), m.group(1))
    h = re.sub(AD + r' \[bağlantı: (https://[^\]\s]+)\]', a, h)
    h = re.sub(r'(?<![\w.@/>"])info@orvundagames\.com(?![\w"<])', '<a href="mailto:info@orvundagames.com">info@orvundagames.com</a>', h)
    return h

def basliklar(h):
    n = [0]
    def f(m): n[0] += 1; return '<h2 id="b%d">%s</h2>' % (n[0], m.group(1))
    return re.sub(r'<h2[^>]*>(.*?)</h2>', f, h)

def tablo_etiket(h):  # telefonda hücreler alt alta dizilir; her hücrenin üstünde sütun adı görünür
    def t(m):
        heads = re.findall(r'<th>(.*?)</th>', m.group(0))
        def row(r):
            i = [0]
            def cell(c): k = i[0]; i[0] += 1; return '<td data-baslik="%s">' % html.escape(re.sub(r'<[^>]+>', '', heads[k]) if k < len(heads) else '', quote=True)
            return re.sub(r'<td>', cell, r.group(0))
        return '<div class="tablo">' + re.sub(r'<tr>.*?</tr>', row, m.group(0), flags=re.S) + '</div>'
    return re.sub(r'<table>.*?</table>', t, h, flags=re.S)

def denetle(key, h):
    for bad in ('[ŞİRKET', '[YAYIN', '[bağlantı', 'Viroblast', 'viroblast', '<li></li>', '[AVUKAT', 'Render', 'Neon', 'RevenueCat'):
        if bad in h: die('%s: metinde kalmaması gereken işaret: %s' % (key, bad))
    if re.search(r'\[[A-ZÇĞİÖŞÜ ]{4,}', h): die('%s: doldurulmamış köşeli parantez' % key)
    need = {'kosullar': ['Döngü Americano Okey', '18 yaşını doldurmuş', 'ebeveyn kilidi', 'bilgisayar oyuncu', 'Google ile giriş', 'e-posta adresinizi', 'Çanakkale', 'cayma hakkı', 'App Store', '24. APP STORE', TARIH],
            'gizlilik': ['Döngü Americano Okey', 'Veri sorumlusu', 'Radore', 'E-posta ile giriş', 'Google ile giriş', 'Ebeveyn kilidi', '1 yıl', 'm.5/2-c', 'Yurt dışına aktarım', 'Saklama süreleri', 'KVKK\'nın 11. maddesindeki', 'App Store', TARIH],
            'veri-silme': ['Döngü Americano Okey', 'Hesabımı sil', 'info@orvundagames.com', '30 gün', 'Google bağını', 'App Store', TARIH]}[key]
    for s in need:
        if s not in h: die('%s: beklenen ifade yok: %s' % (key, s))

def duz_metin(h):
    t = re.sub(r'</(p|li|h1|h2|tr|table|ul|ol|div)>', '\n', h); t = re.sub(r'</t[dh]>', ' | ', t); t = re.sub(r'<h2[^>]*>', '\n## ', t); t = re.sub(r'<h1[^>]*>', '# ', t); t = re.sub(r'<li[^>]*>', '- ', t)
    t = html.unescape(re.sub(r'<[^>]+>', '', t)); return re.sub(r'\n\s*\n+', '\n', t).strip() + '\n'

def hazirla(key, baslik, oyun):
    h = bol(BASE).get(baslik)
    if not h: die('tabanda belge yok: ' + baslik)
    h, n = degistir(key, h)
    if h.count('[YAYIN TARİHİ]') != 1: die(key + ': tarih yeri bulunamadı')
    h = h.replace('[YAYIN TARİHİ]', TARIH)
    h = sirket_koy(key, h); h = temizle(h); h = listeden_tablo(h); h = baglantilar(h, oyun); h = basliklar(h); h = tablo_etiket(h)
    h = re.sub(r'<h1[^>]*>(.*?)</h1>', r'<h1>\1</h1>', h)
    denetle(key, h)
    return h, n

CSS = '''*{box-sizing:border-box}body{margin:0;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f4ef;color:#1d1b16}
header{background:#1a2238;color:#f3e9c9;padding:14px 18px}header a{color:#f3e9c9;text-decoration:none}header .t{font-weight:700;font-size:18px}
nav{background:#fff;border-bottom:1px solid #ddd;padding:8px 18px;font-size:14px;line-height:2}nav a{margin-right:14px;color:#1a2238;white-space:nowrap}
main{max-width:900px;margin:0 auto;padding:18px}h1{font-size:23px;line-height:1.3;margin:18px 0 8px}h2{font-size:17px;margin:26px 0 8px;border-bottom:1px solid #c9c2b2;padding-bottom:4px}
p{margin:9px 0}ul,ol{padding-left:22px}li{margin:5px 0}li p{margin:0}a{color:#1a4f8a}
table{border-collapse:collapse;width:100%;font-size:14px;margin:10px 0 14px}th,td{border:1px solid #c9c2b2;padding:6px 8px;vertical-align:top;text-align:left}th{background:#ece7da}
.note{background:#fff;border:1px solid #c9c2b2;padding:10px 12px;font-size:14px;margin:12px 0;scroll-margin-top:12px}footer{padding:16px 18px;font-size:13px;color:#555;text-align:center}
@media (max-width:700px){body{font-size:15px}main{padding:12px}.tablo table,.tablo tbody,.tablo tr,.tablo td{display:block;width:100%}.tablo thead{display:none}
.tablo tr{border:1px solid #c9c2b2;margin:0 0 10px;background:#fff}.tablo td{border:0;border-bottom:1px solid #e6e0d2;padding:7px 9px}.tablo td:last-child{border-bottom:0}
.tablo td::before{content:attr(data-baslik);display:block;font-weight:700;font-size:12px;color:#6b6455;margin-bottom:2px}}'''
NOT_EN = '<div class="note" id="en" lang="en">This document is available in Turkish; the Turkish text is the binding version. If you need help understanding it, write to <a href="mailto:info@orvundagames.com">info@orvundagames.com</a>.</div>'

def oyun_sayfasi(baslik, govde):
    kisa = re.sub(r'^Döngü ', '', baslik)
    return ('<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Döngü · %s</title><style>%s</style></head><body>'
            '<header><a href="/" class="t">Döngü</a> · %s</header>'
            '<nav><a href="/gizlilik">Gizlilik Politikası / Privacy</a> <a href="/kosullar">Kullanım Koşulları / Terms</a> <a href="/hesap-silme">Hesap silme / Account deletion</a> <a href="/iletisim">İletişim / Contact</a></nav>'
            '<main>%s\n%s</main><footer>Döngü Americano Okey · Orvunda Games · <a href="/">oyuna dön / back to game</a></footer></body></html>\n') % (html.escape(kisa), CSS, html.escape(kisa), NOT_EN, govde)

SITE_CSS = '''body{margin:0;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#fff;color:#1d1b16}main{max-width:900px;margin:0 auto;padding:18px}
h1{font-size:24px;line-height:1.3}h2{font-size:18px;margin:26px 0 8px;border-bottom:1px solid #ccc;padding-bottom:4px}table{border-collapse:collapse;width:100%;font-size:14px;margin:10px 0 14px}
th,td{border:1px solid #bbb;padding:6px 8px;vertical-align:top;text-align:left}th{background:#eee}li p{margin:0}.kutu{background:#fff7d6;border:1px solid #e0c96a;padding:10px 12px;font-size:14px}
@media (max-width:700px){.tablo table,.tablo tbody,.tablo tr,.tablo td{display:block;width:100%;box-sizing:border-box}.tablo thead{display:none}.tablo tr{border:1px solid #bbb;margin:0 0 10px}
.tablo td{border:0;border-bottom:1px solid #ddd;padding:7px 9px}.tablo td:last-child{border-bottom:0}.tablo td::before{content:attr(data-baslik);display:block;font-weight:700;font-size:12px;color:#555;margin-bottom:2px}}'''

def site_paketi(belgeler):
    P = os.path.join(Y, 'cikti', 'site-paketi'); os.makedirs(os.path.join(P, 'icerik-parcalari'), exist_ok=True); os.makedirs(os.path.join(P, 'oyunlar', 'dongu'), exist_ok=True)
    ad = {'kosullar': 'kosullar', 'gizlilik': 'gizlilik', 'veri-silme': 'veri-silme'}
    for key, baslik, _, _, adres in BELGELER:
        h = belgeler[key]
        govde = re.sub(r'^<h1>.*?</h1>\n?', '', h)   # başlık sitenin "sayfa başlığı" alanına gider; parçada yinelenmez
        open(os.path.join(P, 'icerik-parcalari', 'dongu-%s-icerik-parcasi.html' % ad[key]), 'w', encoding='utf-8').write('<!-- %s · %s · adres: %s · METİN DEĞİŞTİRİLMEDEN KONUR -->\n%s\n' % (baslik, TARIH, adres, govde))
        open(os.path.join(P, 'oyunlar', 'dongu', ad[key] + '.html'), 'w', encoding='utf-8').write(
            '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%s | Orvunda Games</title><style>%s</style></head><body><main>\n%s\n</main></body></html>\n' % (html.escape(baslik), SITE_CSS, h))
    open(os.path.join(P, 'OKU-BENI.txt'), 'w', encoding='utf-8').write(OKU_BENI.replace('{TARIH}', TARIH))
    return P

OKU_BENI = """Döngü Americano Okey — Site Paketi (yasal metinler, 3. sürüm)
=============================================================

{TARIH} · Orvunda Games

Kısaca
------

• orvundagames.com'da Döngü Americano Okey oyununun 3 yasal sayfası açılacak. Adresleri aşağıda yazıyor ve harfi harfine aynı olmalı.
• Bunlar hukuki metinlerdir: tek kelimesi değiştirilmez, kısaltılmaz, yeniden yazılmaz, çevrilmez.
• Sitedeki öteki sayfalara (Viroblast'ın metinleri dâhil) dokunulmaz.

Üç sayfa
--------

1. Döngü Gizlilik Politikası ve KVKK Aydınlatma Metni
   Adres: https://orvundagames.com/oyunlar/dongu/gizlilik
   Dosya: icerik-parcalari/dongu-gizlilik-icerik-parcasi.html

2. Döngü Kullanım Koşulları
   Adres: https://orvundagames.com/oyunlar/dongu/kosullar
   Dosya: icerik-parcalari/dongu-kosullar-icerik-parcasi.html

3. Döngü Veri Silme ve KVKK Başvurusu
   Adres: https://orvundagames.com/oyunlar/dongu/veri-silme
   Dosya: icerik-parcalari/dongu-veri-silme-icerik-parcasi.html

Dosyalar
--------

• icerik-parcalari/ : yalnızca metnin HTML'i (ara başlıklar, maddeler, tablolar ve bağlantılar hazır). Sitenin kendi sayfa kalıbının içine konur.
  Sayfa başlığı parçanın içinde yoktur: yukarıdaki başlık sitenin "sayfa başlığı" alanına yazılır.
• oyunlar/dongu/ : aynı metinlerin tek başına açılan sade hâli. Sayfanın nasıl görünmesi gerektiğini göstermek ve karşılaştırmak içindir.
  Sitenin kalıbı kullanılıyorsa bu dosyalar siteye konmaz.

Yapılacaklar
------------

1. Üç sayfayı yukarıdaki adreslerde açın. Viroblast'ın yasal sayfaları (…/oyunlar/viroblast/…) hangi kalıptaysa bunlar da o kalıpta olsun.
2. Şirket bilgisi paragrafları metnin içinde hazır yazılıdır (Viroblast sayfalarındakilerle aynıdır). Ayrıca bir şey eklemeyin.
3. Tablolar: Gizlilik'te 4, Kullanım Koşulları'nda 2, Veri Silme'de 2 tablo var; sitede tablo olarak görünsün. Dar ekranda (telefon) dört sütun sığmadığı için
   tablolar <div class="tablo"> içindedir ve her hücrede sütun adı "data-baslik" olarak yazılıdır: örnek sayfaların başındaki "@media (max-width:700px)" stil kuralı
   telefonda hücreleri alt alta dizer ve sütun adını gösterir. Bu kuralı sitenin stiline ekleyebilirsiniz; sitenin tablo kalıbı başka türlü çalışıyorsa gerek yoktur.
   Metin değişmez.
4. Sitede Döngü'nün tanıtım sayfası ve Destek sayfası Döngü'nün belgelerine bağlantı veriyorsa, o bağlantıları bu üç adrese çevirin
   (bağlantılar şu an dongu.app/gizlilik, dongu.app/kosullar ya da dongu.app/hesap-silme adreslerine gidiyorsa da). Bağlantı yoksa ekleyin.
5. Üç adresi site haritasına ekleyin.

Kontrol
-------

☐ Üç adres, siteye giriş yapmamış bir ziyaretçi için açılıyor (gizli pencerede denendi); https ile açılıyor; adresin sonuna "/" eklenince de açılıyor.
☐ Her sayfanın başında tarih satırı var: "Son güncelleme: {TARIH} (3. sürüm)". Kullanım Koşulları'nda: "Yürürlük tarihi: {TARIH} (3. sürüm)".
☐ Sayfalar birbirine bağlanıyor: Gizlilik ↔ Veri Silme; Kullanım Koşulları → Gizlilik ve Veri Silme. Google'ın gizlilik sayfasına giden bağlantı var.
☐ Telefonda okunuyor. Çerez ya da duyuru penceresi metni kapatmıyor.
☐ Sayfalar herkese açık: şifre ya da üye girişi istemiyor, ülke kısıtı yok, PDF değil normal web sayfası, arama motorlarına kapalı değil.
☐ Sayfalarda "[" ile başlayan bir işaret ya da bu dosyadaki notlardan biri kalmadı.

Yapmayın
--------

• Metinlere ekleme ya da çıkarma yapmayın. Yazım hatası görürseniz düzeltmeyin, bildirin.
• Adresleri değiştirmeyin: bu adresler Google Play'e girilecek ve metinlerin içinde de yazıyor.
• Viroblast'ın sayfalarına ve metinlerine dokunmayın.

Bitince
-------

Üç adresi Orvunda Games'e bildirin; son kontrol yapıldıktan sonra adresler Google Play'e girilecek.
Soru olursa: info@orvundagames.com
"""

def main():
    os.makedirs(os.path.join(ROOT, 'web', 'yasal'), exist_ok=True); os.makedirs(os.path.join(Y, 'cikti'), exist_ok=True)
    site = {}; toplam = 0
    for key, baslik, dosya, _, _ in BELGELER:
        oyun, n = hazirla(key, baslik, True); toplam += n
        open(os.path.join(ROOT, 'web', 'yasal', dosya), 'w', encoding='utf-8').write(oyun_sayfasi(baslik, oyun))
        site[key], _ = hazirla(key, baslik, False)
        open(os.path.join(Y, 'cikti', key + '.txt'), 'w', encoding='utf-8').write(duz_metin(site[key]))
        print('%-11s %6d bayt · %2d değişiklik · %s' % (key, len(oyun), n, dosya))
    if toplam != len(deg.DEGISIKLIKLER): die('uygulanmayan değişiklik var: %d / %d' % (toplam, len(deg.DEGISIKLIKLER)))
    p = site_paketi(site)
    print('yasal sayfalar hazır · tarih: %s · %d değişiklik · site paketi: %s' % (TARIH, toplam, os.path.relpath(p, ROOT)))

if __name__ == '__main__': main()
