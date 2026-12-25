// YALNIZ DENEME PAKETİNE eklenir (mağaza paketine girmez; ios.yml "deneme" işi koyar): sanal iPhone'daki oyun sayfası, Mac'teki surucu.js'ten komut alır.
(function () {
  var B = 'http://localhost:9777', G = window.__GUNLUK = [];
  window.addEventListener('error', function (e) { G.push('hata: ' + (e.message || '') + ' ' + (e.filename || '').split('/').pop() + ':' + (e.lineno || '')); });
  window.addEventListener('unhandledrejection', function (e) { G.push('yakalanmayan: ' + String(e.reason && (e.reason.message || e.reason))); });
  window.__BILDIRIM = []; new MutationObserver(function (l) { l.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.classList && n.classList.contains('toast')) window.__BILDIRIM.push(n.textContent); }); }); }).observe(document.documentElement, { childList: true, subtree: true });
  fetch(B + '/basla', { method: 'POST', body: location.href }).catch(function () {}); // sayfa kaç kez açıldı: içerik süreci düşerse Capacitor sayfayı yeniler
  function tur() {
    fetch(B + '/al').then(function (r) { return r.json(); }).then(async function (k) {
      if (!k || !k.id) { setTimeout(tur, 200); return; }
      var o; try { o = { id: k.id, ok: true, v: await (new Function('return (async () => {' + k.js + '})()'))() }; } catch (e) { o = { id: k.id, ok: false, v: String(e && (e.stack || e.message) || e) }; }
      await fetch(B + '/ver', { method: 'POST', body: JSON.stringify(o) }); tur();
    }).catch(function () { setTimeout(tur, 700); });
  }
  tur();
})();
