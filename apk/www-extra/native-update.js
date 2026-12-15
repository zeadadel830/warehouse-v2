/* زرار التحديث جوه الأبلكيشن: بينزّل الـAPK الجديد ويثبّته بدل ما يفتح لينك.
   بيعتمد على جسر NativeUpdate اللي جوه MainActivity. لو مش موجود (المتصفح) بيسيب السلوك القديم. */
(function () {
  'use strict';
  var CFG = window.__UPDATE__ || {};
  var MANIFEST = CFG.manifestUrl || 'https://zeadadel830.github.io/warehouse-v2/update.json';

  function toast(msg) {
    try {
      var t = document.getElementById('toast');
      if (!t) return;
      t.textContent = msg;
      t.hidden = false;
      clearTimeout(toast._t);
      toast._t = setTimeout(function () { t.hidden = true; }, 4000);
    } catch (e) {}
  }

  function nativeBridge() {
    return (window.NativeUpdate && typeof window.NativeUpdate.install === 'function') ? window.NativeUpdate : null;
  }

  function cmp(a, b) {
    var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  document.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('#vrefresh') : null;
    if (!btn) return;
    var nat = nativeBridge();
    if (!nat) return;
    ev.preventDefault();
    ev.stopPropagation();
    var current = (nat.appVersion && nat.appVersion()) || '0.0.0';
    toast('بندوّر على تحديث…');
    fetch(MANIFEST + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) {
        if (!m || !m.version || !m.apkUrl) { toast('مفيش تحديث متاح دلوقتي'); return; }
        if (cmp(m.version, current) <= 0) { toast('انت على آخر نسخة (v' + current + ')'); return; }
        if (nat.canInstall && !nat.canInstall()) {
          toast('اسمح للتطبيق إنه يثبّت تطبيقات، وبعدين اضغط تحديث تاني');
          if (nat.requestPermission) nat.requestPermission();
          return;
        }
        toast('بننزّل النسخة ' + m.version + '…');
        nat.install(m.apkUrl, m.version);
      })
      .catch(function () { toast('مش قادر أوصل للتحديث — اتأكد من النت'); });
  }, true);
})();
