/* قفل الترخيص: بيتفعّل لما يتحط رابط التحقق في __LICENSE__.endpoint وقت البناء. */
(function () {
  'use strict';
  var CFG = window.__LICENSE__ || {};
  var endpoint = CFG.endpoint || '';
  if (!endpoint) return;
  var KEY = 'wh_license_v1';
  var GRACE = typeof CFG.graceDays === 'number' ? CFG.graceDays : 30;
  var APP = CFG.appId || 'warehouse';

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }
  function save(key) {
    try { localStorage.setItem(KEY, JSON.stringify({ key: key, at: Date.now() })); } catch (e) {}
  }
  function clear() {
    try { localStorage.removeItem(KEY); } catch (e) {}
  }
  function sha256(text) {
    if (!window.crypto || !window.crypto.subtle) return Promise.reject(new Error('no crypto'));
    var buf = new TextEncoder().encode(text);
    return window.crypto.subtle.digest('SHA-256', buf).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }
  function verify(key) {
    var url = endpoint + (endpoint.indexOf('?') === -1 ? '?' : '&') +
      'key=' + encodeURIComponent(key) + '&app=' + encodeURIComponent(APP);
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (data) {
      if (data && typeof data.ok === 'boolean') return { ok: data.ok, msg: data.msg || '' };
      return sha256(key).then(function (h) {
        var list = Array.isArray(data) ? data : (data && data.hashes) || [];
        var hit = list.some(function (x) { return String(x).toLowerCase() === h; });
        return { ok: hit, msg: hit ? '' : 'المفتاح مش متسجل' };
      });
    });
  }
  function overlay(msg) {
    var d = document.createElement('div');
    d.id = 'lic-gate';
    d.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;background:#fff;' +
      'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;' +
      'font-family:inherit;direction:rtl;padding:24px;text-align:center');
    d.innerHTML =
      '<div style="font-weight:800;font-size:20px;color:#0f6b5a">خصومات المخازن</div>' +
      '<div style="font-size:15px;color:#333;max-width:320px;line-height:1.7">' +
      'عشان التطبيق يشتغل، اكتب مفتاح الترخيص اللي اتبعت لك.</div>' +
      '<input id="lic-key" inputmode="text" autocomplete="off" placeholder="مفتاح الترخيص" ' +
      'style="font-size:16px;padding:12px;border:1px solid #cfd8d5;border-radius:12px;width:100%;max-width:320px;text-align:center" />' +
      '<button id="lic-go" style="background:#0f6b5a;color:#fff;border:0;border-radius:12px;padding:14px 28px;font-size:16px;font-weight:700">تفعيل</button>' +
      '<div id="lic-msg" style="color:#b3261e;font-size:13px;min-height:18px">' + (msg || '') + '</div>';
    document.body.appendChild(d);
    document.getElementById('lic-go').addEventListener('click', function () {
      var v = (document.getElementById('lic-key').value || '').trim();
      var m = document.getElementById('lic-msg');
      if (!v) { m.textContent = 'اكتب المفتاح الأول'; return; }
      m.textContent = 'بنتأكد من المفتاح…';
      verify(v).then(function (res) {
        if (res.ok) { save(v); d.parentNode.removeChild(d); }
        else { m.textContent = res.msg || 'المفتاح مش صحيح'; }
      }).catch(function () {
        m.textContent = 'مفيش نت دلوقتي — جرّب لما النت يرجع';
      });
    });
  }
  var st = read();
  if (!st || !st.key) { overlay(''); return; }
  var age = Date.now() - (st.at || 0);
  if (age < GRACE * 86400000) return;
  verify(st.key).then(function (res) {
    if (res.ok) save(st.key);
    else { clear(); overlay(res.msg || 'الترخيص انتهى'); }
  }).catch(function () { overlay('محتاج نت مرة واحدة لتأكيد الترخيص'); });
})();
