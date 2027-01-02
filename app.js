/* واجهة التطبيق — كود عادي، من غير أي باكدج أو بناء. */
(function () {
  'use strict';

  var P = window.WHParse;
  var DB = window.WHDB;

  var APP_VERSION = '2.20.154';
  var APP_EDITS = 259;  /* V.373 */
  /* تعديلات الأداة القديمة (خط v1) لحد آخر نسخة اتنشرت منه، + تعديلات خط v2 */
  var V1_EDITS = 114;
  function totalEdits() { return V1_EDITS + APP_EDITS; }
  var PAGE_SIZE = 40;        // عدد الصفوف اللي بتترسم في المرة
  var COMPARE_PAGE = 30;     // عدد أصناف المقارنة اللي بتترسم في المرة
  /* V.305: الوضع الليلي — بيتطبق قبل أي رسم عشان ما يحصلش وميض */
  function applyTheme(t) {
    try {
      if (t === 'dark') document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
    } catch (e) { void 0; }
  }
  function savedTheme() {
    try { return localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }
  function setTheme(t) {
    try { localStorage.setItem('theme', t); } catch (e) { void 0; }
    applyTheme(t);
  }
  applyTheme(savedTheme());

  var COMPARE_CAP = 1500;    // أقصى عدد صفوف بتتقري للمقارنة الواحدة

  var state = {
    view: 'home',
    warehouses: [],
    db: { readOnly: false, reason: '', schema: null },
    dict: { byAr: {}, byEn: {}, entries: [] },
    cart: [],
    order: null,
    review: { wid: null, wh: null, tab: 'review', counts: { all: 0, review: 0 }, fromSeq: 0, busy: false, done: false, loading: false },
    compare: { q: '', groups: [], cards: [], pins: null, shown: 0, cols: [], ids: 0 },
    file: null,
    flipDismissed: {},   /* V.355: شيتات اختار المستخدم يسيب قلبها زي ما هو */
    lastErrorAt: 0
  };

  var main = document.getElementById('main');
  var topSlot = document.getElementById('top-slot');
  var homeBtn = document.getElementById('home-btn');
  var modalRoot = document.getElementById('modal-root');
  var toastEl = document.getElementById('toast');
  var vbadge = document.getElementById('vbadge');
  var vrefresh = document.getElementById('vrefresh');

  /* ---------- أدوات ---------- */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid() {
    return 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function fmtInt(n) {
    if (n === null || n === undefined) return '—';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /* أرقام عربية للعرض في الجمل */
  function arNum(n) {
    var s = fmtInt(n);
    return String(s).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; });
  }
  function fmtPct(v) {
    if (v === null || v === undefined) return '—';
    var n = Math.round(v * 100) / 100;
    return (n % 1 === 0 ? String(n) : n.toFixed(2)) + '%';
  }
  function fmtPrice(v) {
    if (v === null || v === undefined) return '—';
    var n = Math.round(v * 100) / 100;
    return (n % 1 === 0 ? String(n) : n.toFixed(2)) + ' ج';
  }
  function fmtDate(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleDateString('ar-EG', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch (e) { return new Date(ts).toISOString().slice(0, 10); }
  }
  function fmtMs(ms) {
    if (ms === null || ms === undefined) return '—';
    if (ms < 1000) return Math.round(ms) + ' م.ث';
    return (ms / 1000).toFixed(2) + ' ث';
  }
  function debounce(fn, wait) {
    var t = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }
  function raf() { return new Promise(function (r) { requestAnimationFrame(function () { setTimeout(r, 0); }); }); }

  /* أعداد السلة والقاموس في الرئيسية */
  function paintHomeCounters() { /* السلة والقاموس مش ظاهرين للمستخدم */ }

  /* ---------- تنبيهات وأخطاء ---------- */
  var toastTimer = null;
  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = 'toast' + (bad ? ' bad' : '');
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 3200);
  }

  /* ممنوع أي نص إنجليزي أو كود خطأ يظهر لزياد — التفاصيل التقنية تتشال من الشاشة */
  function safeDetail(d) {
    var s = String(d == null ? '' : d).trim();
    if (!s) return '';
    if (/[A-Za-z]{2,}/.test(s)) return '';
    if (/\d{3}\b/.test(s)) return '';
    return s.length > 90 ? s.slice(0, 90) : s;
  }

  /* مودال واحد بس في الوقت — بيشيل أي مودال قديم قبل ما يفتح الجديد (بنسيب شاشة الانتظار) */
  function clearModals() {
    if (!modalRoot) return;
    Array.from(modalRoot.querySelectorAll('.sheet')).forEach(function (n) {
      if (n.id === 'busy') return;
      if (n.parentNode) n.parentNode.removeChild(n);
    });
  }

  /* بيربط مستمع واحد على الزرار: بنستبدل العنصر بنسخة نضيفة قبل الربط
     عشان أي إعادة رسم ما تتركبش مستمعين متراكمين */
  function bindOnce(el, fn) {
    if (!el || !el.parentNode) return null;
    var fresh = el.cloneNode(true);
    el.parentNode.replaceChild(fresh, el);
    fresh.addEventListener('click', fn);
    return fresh;
  }

  function showError(title, message, detail) {
    state.lastErrorAt = Date.now();
    clearModals();
    detail = safeDetail(detail);
    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML =
      '<div class="sheet-card" role="dialog" aria-modal="true">' +
      '<div class="sheet-head"><div class="sheet-title">' + esc(title) + '</div>' +
      '<button class="sheet-close" data-close>تمام</button></div>' +
      '<p>' + esc(message) + '</p>' +
      (detail ? '<div class="sheet-detail">' + esc(detail) + '</div>' : '') +
      '<button class="btn soft small" data-close>اقفل</button>' +
      '</div>';
    modalRoot.appendChild(wrap);
    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.hasAttribute('data-close')) close();
    });
    return close;
  }

  /* رسالة فشل موحدة: عنوان + شرح عربي + التفاصيل التقنية */
  function reportFailure(where, err) {
    diagAdd(where, err);
    /* V.325: لو الخطأ حصل وإحنا في نص دخول جوجل — رسالة واضحة بدل «خطأ غير متوقع» */
    if (window.__authBusy === true && (where === 'خطأ في الصفحة' || where === 'خطأ غير متوقع')) {
      window.__authBusy = false;
      showError('فشل: دخول جوجل', 'دخول جوجل مش شغال على المتصفح ده. سجّل بالإيميل والباسورد تحت، ولو مش فاكره دوس «تعيين باسورد جديد».', '');
      return;
    }
    var msg = (err && err.message) ? String(err.message) : '';
    /* أي رسالة فيها لاتيني أو كود خطأ تتشال — تتحول لجملة عربية واحدة */
    if (!msg || /[A-Za-z]{2,}/.test(msg)) msg = 'حصل خطأ غير متوقع في الخطوة دي — جرّب تاني، ولو اتكرر بلّغني.';
    showError('فشل: ' + where, msg, '');
  }

  /* ---------- تشخيص: آخر الأخطاء على الجهاز (للمالك بس) ----------
     أمان: مفيش أي نص حر في السجل. بنخزّن أكواد من قوايم معروفة بس
     (اسم العملية + نوع الخطأ + حالة الاتصال + الوقت) — مفيش أسماء ملفات
     ولا أصناف ولا موردين ولا إيميلات ولا رسائل خطأ خام. */
  var DIAG_KEY = 'wh_diag:v2';
  var DIAG_MAX = 20;
  var OWNER_EMAIL_APP = 'zeadadel830@gmail.com';

  /* العمليات المعروفة → كود */
  var DIAG_OPS = {
    'إيقاف الشيت': 'SHEET_PAUSE',
    'اعتماد الصنف': 'ITEM_APPROVE',
    'البحث في الأصناف': 'SEARCH',
    'تحديث الشاشة': 'UI_REFRESH',
    'تفعيل الشيت': 'SHEET_ACTIVATE',
    'حذف المخزن': 'STORE_DELETE',
    'حذف كل المخازن': 'STORE_DELETE_ALL',
    'حساب السلة': 'CART_CALC',
    'حفظ التعديل': 'EDIT_SAVE',
    'حفظ التواريخ': 'DATES_SAVE',
    'حفظ السلة': 'CART_SAVE',
    'حفظ الشيت': 'SHEET_SAVE',
    'حفظ ربط في القاموس': 'DICT_SAVE',
    'خطأ غير متوقع': 'UNEXPECTED',
    'خطأ في الصفحة': 'PAGE_ERROR',
    'فتح التخزين': 'DB_OPEN',
    'فتح الشيت': 'SHEET_OPEN',
    'قراءة الشيت': 'SHEET_READ',
    'قراءة الطلبية': 'ORDER_READ',
    'قراءة المخازن': 'STORE_READ',
    'قراءة صفوف الشيت': 'SHEET_ROWS',
    'قراءة صورة الطلبية': 'ORDER_IMAGE',
    'قراءة قائمة المخازن': 'STORE_LIST',
    'مسح الصف': 'ROW_DELETE',
    'مسح من القاموس': 'DICT_DELETE',
    'قراءة صفحة من الطلبية': 'ORDER_PDF_PAGE',
    'مزامنة/دخول': 'SYNC',
    'دخول جوجل': 'AUTH',
    'مزامنة': 'SYNC'
  };

  /* أكواد الأخطاء المسموح بيها بس */
  var DIAG_ERRS = {
    MODEL_503: 1, RATE_LIMIT: 1, NOT_FOUND: 1, TIMEOUT: 1, NETWORK: 1,
    PARSE_FAILED: 1, STORAGE: 1, PERMISSION: 1, ERROR: 1, UNKNOWN: 1,
    GOOGLE_AUTH_FAILED: 1
  };

  function diagIsOwner() {
    try {
      var st = (window.WHSync && typeof window.WHSync.status === 'function') ? window.WHSync.status() : null;
      return !!(st && String(st.user || '').toLowerCase() === OWNER_EMAIL_APP);
    } catch (e) { return false; }
  }

  /* اسم العملية → كود. أي حاجة مش في القايمة = OTHER (النص بيتشال) */
  function diagOpCode(where) {
    var k = String(where === null || where === undefined ? '' : where).trim();
    return DIAG_OPS[k] || 'OTHER';
  }

  /* رسالة الخطأ بتتقرا جوه الدالة وبتتحول لكود — النص نفسه مش بيتخزن */
  function diagErrCode(err) {
    var m = '';
    try {
      m = String((err && (err.message || err.name)) || err || '');
    } catch (e) { m = ''; }
    if (!m) return 'UNKNOWN';
    if (/\b503\b|service unavailable/i.test(m)) return 'MODEL_503';
    if (/quotaexceeded|storage|disk|space/i.test(m)) return 'STORAGE';
    if (/\b429\b|quota|rate.?limit|too many requests/i.test(m)) return 'RATE_LIMIT';
    if (/\b404\b|not found/i.test(m)) return 'NOT_FOUND';
    if (/timeout|timed out|deadline/i.test(m)) return 'TIMEOUT';
    if (/network|offline|failed to fetch|connection/i.test(m)) return 'NETWORK';
    if (/parse|json|syntax|unexpected token|corrupt/i.test(m)) return 'PARSE_FAILED';
    if (/permission|denied|unauthorized|forbidden|\b403\b/i.test(m)) return 'PERMISSION';
    return 'ERROR';
  }

  function diagList() {
    try {
      var a = JSON.parse(localStorage.getItem(DIAG_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }

  function diagSave(list) {
    try { localStorage.setItem(DIAG_KEY, JSON.stringify((list || []).slice(0, DIAG_MAX))); } catch (e) { void 0; }
  }

  /* add(اسم العملية أو كودها, الخطأ أو كوده) — كل حاجة بتتحول لكود قبل التخزين */
  function diagAdd(op, err) {
    try {
      var opCode = diagOpCode(op);
      var errCode = DIAG_ERRS[String(err || '')] ? String(err) : diagErrCode(err);
      var list = diagList();
      list.unshift({ t: Date.now(), op: opCode, err: errCode, on: (navigator.onLine === false ? 'offline' : 'online') });
      diagSave(list);
    } catch (e) { void 0; }
  }

  function diagText() {
    var list = diagList();
    var lines = ['تشخيص أداة المخازن'];
    lines.push('الاتصال: ' + (navigator.onLine === false ? 'مفيش نت' : 'متصل'));
    lines.push('أخطاء محفوظة: ' + arNum(list.length));
    if (!list.length) lines.push('مفيش أخطاء محفوظة.');
    list.forEach(function (x, i) {
      var d = new Date(x.t);
      var hh = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
      var dd = d.getDate() + '/' + (d.getMonth() + 1);
      lines.push(arNum(i + 1) + ') ' + dd + ' ' + hh + ' · ' + String(x.op || 'OTHER') +
        ' · ' + String(x.err || 'UNKNOWN') + ' · ' + (x.on === 'offline' ? 'من غير نت' : 'متصل'));
    });
    return lines.join('\n');
  }

  function diagOpen() {
    if (!diagIsOwner()) return;
    clearModals();
    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML = '<div class="sheet-card" role="dialog" aria-modal="true">' +
      '<div class="sheet-title">تشخيص</div>' +
      '<pre class="diag-box" id="diag-box"></pre>' +
      '<div class="btn-row">' +
      '<button class="btn" id="diag-copy" type="button">انسخ التشخيص</button>' +
      '<button class="btn soft" id="diag-close" type="button">إغلاق</button>' +
      '</div></div>';
    modalRoot.appendChild(wrap);
    var box = wrap.querySelector('#diag-box');
    if (box) box.textContent = diagText();
    var cp = wrap.querySelector('#diag-copy');
    if (cp) cp.addEventListener('click', function () {
      copyText(diagText()).then(function () { toast('اتنسخ التشخيص'); }, function () { toast('مقدرتش أنسخ', true); });
    });
    var cl = wrap.querySelector('#diag-close');
    if (cl) cl.addEventListener('click', function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); });
  }

  /* سجل النسخة القديمة (كان فيه نص حر) بيتشال خالص */
  try { localStorage.removeItem('wh_diag:v1'); } catch (e) { void 0; }

  window.WHDiag = { add: diagAdd, list: diagList, open: diagOpen, text: diagText, errCode: diagErrCode, opCode: diagOpCode };

  /* الزرار بيترسم في شريط المزامنة (sync.js) — بنمسكه من هنا بالـid */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.id === 'diag-btn') { e.preventDefault(); diagOpen(); }
  });

  function confirmDialog(title, text, yesLabel, noLabel) {
    return new Promise(function (resolve) {
      clearModals();
      var wrap = document.createElement('div');
      wrap.className = 'sheet';
      wrap.innerHTML =
        '<div class="sheet-card" role="dialog" aria-modal="true">' +
        '<div class="sheet-title">' + esc(title) + '</div>' +
        (text ? '<p>' + esc(text) + '</p>' : '') +
        '<div class="btn-row">' +
        '<button class="btn" data-yes>' + esc(yesLabel || 'أيوه') + '</button>' +
        '<button class="btn soft" data-no>' + esc(noLabel || 'لا') + '</button>' +
        '</div></div>';
      modalRoot.appendChild(wrap);
      function done(v) {
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        resolve(v);
      }
      wrap.addEventListener('click', function (e) {
        if (e.target.hasAttribute('data-yes')) done(true);
        else if (e.target.hasAttribute('data-no') || e.target === wrap) done(false);
      });
    });
  }

  /* ---------- شاشة انتظار ---------- */
  function showBusy(text, onCancel) {
    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.id = 'busy';
    wrap.innerHTML =
      '<div class="sheet-card">' +
      '<div class="sheet-title">لحظة…</div>' +
      '<p id="busy-text">' + esc(text || '') + '</p>' +
      '<div class="progress"><i id="busy-bar" style="width:6%"></i></div>' +
      (onCancel ? '<button class="btn soft small" id="busy-cancel">إلغاء</button>' : '') +
      '</div>';
    modalRoot.appendChild(wrap);
    busyStageText = String(text || '');
    if (onCancel) {
      var cb = document.getElementById('busy-cancel');
      if (cb) cb.addEventListener('click', function () { onCancel(); });
    }
  }
  function setBusyStage(text, pct) {
    var t = document.getElementById('busy-text');
    var b = document.getElementById('busy-bar');
    if (text) busyStageText = String(text);
    if (t && text) t.textContent = text;
    if (b && typeof pct === 'number') b.style.width = Math.max(6, Math.min(100, pct)) + '%';
  }
  function hideBusy() {
    var b = document.getElementById('busy');
    if (b && b.parentNode) b.parentNode.removeChild(b);
  }

  /* نص المرحلة الحالية — التايمر بيضيف الثواني عليه عشان الشاشة متبقاش ساكتة */
  var busyStageText = '';

  /* شاشة فشل فيها زرار «جرّب تاني» */
  function showRetrySheet(title, message, detail, onRetry) {
    detail = safeDetail(detail);
    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML =
      '<div class="sheet-card" role="dialog" aria-modal="true">' +
      '<div class="sheet-head"><div class="sheet-title">' + esc(title) + '</div>' +
      '<button class="sheet-close" data-close>تمام</button></div>' +
      '<p>' + esc(message) + '</p>' +
      (detail ? '<div class="sheet-detail">' + esc(detail) + '</div>' : '') +
      '<div class="btn-row">' +
      '<button class="btn" data-retry>جرّب تاني</button>' +
      '<button class="btn soft" data-close>اقفل</button>' +
      '</div></div>';
    modalRoot.appendChild(wrap);
    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.addEventListener('click', function (e) {
      if (e.target.hasAttribute('data-retry')) { close(); if (onRetry) onRetry(); return; }
      if (e.target === wrap || e.target.hasAttribute('data-close')) close();
    });
  }

  /* V.356: حالة الفراغ — «لسه ما رفعتش مخازن» غير «مفيش نتيجة للبحث» */
  function savedWarehouseStats(list) {
    var saved = (list || []).filter(function (w) { return w && w.status !== 'draft' && !w.__broken; });
    var items = saved.reduce(function (sum, w) {
      return sum + (typeof w.rowCount === 'number' ? w.rowCount : 0);
    }, 0);
    return { warehouses: saved.length, items: items };
  }
  function emptyStateKind(list) {
    var st = savedWarehouseStats(list);
    return (st.warehouses > 0 && st.items > 0) ? 'has-data' : 'no-warehouses';
  }
  function noWarehousesHtml() {
    return '<div class="empty">لسه ما رفعتش مخازن.<br/>ارفع شيتات المخازن الأول عشان تقدر تبحث وتقارن.</div>' +
      '<button class="btn" type="button" data-go-warehouses>ارفع شيتات المخازن</button>';
  }
  /* V.372: أول تشغيل للعميل الجديد — خطوات قصيرة وزرار رفع بارز.
     اللي عنده شيتات محفوظة ما يشوفهاش خالص. */
  function firstRunHtml(list) {
    if (emptyStateKind(list) !== 'no-warehouses') return '';
    return '<section class="first-run" aria-label="ابدأ من هنا">' +
      '<h1>ابدأ في 3 خطوات</h1>' +
      '<ol class="first-steps">' +
      '<li><b>ارفع شيتات المخازن</b><span>شيت كل مخزن عندك، Excel أو PDF أو صورة.</span></li>' +
      '<li><b>ابحث عن صنف وقارن الخصم</b><span>تشوف سعره بعد الخصم في كل مخزن.</span></li>' +
      '<li><b>اعمل طلبيتك</b><span>اختار الأعلى خصم وانسخ الطلبية جاهزة.</span></li>' +
      '</ol>' +
      '<button class="btn first-run-cta" type="button" data-go-warehouses>ارفع شيتات المخازن</button>' +
      '</section>';
  }
  function paintSearchEmpty(body, summary) {
    return DB.listWarehouses().then(function (list) {
      state.warehouses = list;
      if (summary) summary.textContent = '';
      body.innerHTML = emptyStateKind(list) === 'no-warehouses'
        ? noWarehousesHtml()
        : '<div class="empty">مفيش صنف بالاسم ده في الشيتات المحفوظة.<br/>جرب كلمة أقصر، أو اسم تاني للصنف.</div>';
    });
  }

  /* ---------- التنقل ---------- */
  function go(view, opts) {
    opts = opts || {};
    state.view = view;
    parkAppInfo();
    homeBtn.hidden = (view === 'home');
    main.innerHTML = '';
    if (view === 'home') return renderHome();
    if (view === 'upload') renderUpload();
    else if (view === 'review') renderReview(opts.wid);
    else if (view === 'compare') renderCompare();
    else if (view === 'warehouses') renderWarehouses();
    else if (view === 'settings') renderSettings();
    else if (view === 'audit') renderAudit();
    else if (view === 'shortages') renderShortages();
    else if (view === 'order') renderOrder();
    else if (view === 'order-upload') renderOrderUpload();
    else if (view === 'order-scan') renderOrderScan();
    else if (view === 'blocks-upload') { state.view = 'warehouses'; return renderWarehouses(); }
    else if (view === 'blocks-scan') renderBlocksScan();
    else renderHome();
    /* شريط الرجوع في سلوت بره main، عشان ما يتمسحش لما الشاشة ترسم نفسها */
    paintBackBar(view !== 'home');
  }

  var barSlot = document.getElementById('bar-slot');
  function paintBackBar(show) {
    if (!barSlot) return;
    barSlot.hidden = !show;
    if (!show) { barSlot.innerHTML = ''; return; }
    if (!barSlot.firstChild) {
      barSlot.innerHTML = '<button class="back-btn" id="back-btn" type="button">‹ رجوع</button>';
      barSlot.querySelector('#back-btn').addEventListener('click', function () { go('home'); });
    }
  }
  homeBtn.addEventListener('click', function () { go('home'); });
  main.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-go-warehouses]') : null;
    if (b) go('warehouses');
  });
  /* V.311: زرار الإعدادات (المظهر + عملائي) — الإعدادات مالهاش علاقة بالنسخ الاحتياطي */
  var setBtn = document.getElementById('set-btn');
  if (setBtn) {
    setBtn.addEventListener('click', function () { go('settings'); });
  }

  function setTopChip(name, sub, off) {
    if (!name) { topSlot.innerHTML = ''; return; }
    topSlot.innerHTML = '<span class="chip' + (off ? ' off' : '') + '">' +
      '<span class="chip-nm">' + esc(name) + '</span>' +
      (sub ? '<span class="chip-sub">' + esc(sub) + '</span>' : '') +
      '</span>';
  }

  /* تحذير ثابت لو التخزين في وضع القراءة فقط (شكل بيانات مش مفهوم / إصدار أحدث / ترحيل ناقص) */
  function dbBanner() {
    if (!state.db.readOnly) return '';
    return '<div class="warn-banner"><b>الحفظ مقفول دلوقتي — بياناتك متلمستش</b>' +
      '<p>' + esc(state.db.reason || 'التخزين في وضع القراءة فقط.') + '</p></div>';
  }

  /* ---------- الرئيسية ---------- */
  var ICON_UPLOAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>';
  var ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
  var ICON_BOX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/></svg>';

  function renderHome() {
    setTopChip('');
    main.innerHTML = dbBanner() +
      '<div id="home-first-run"></div>' +
      '<div class="home-actions">' +
      '<button class="card big" data-go="compare">' +
      '<span class="icon">' + ICON_SEARCH + '</span>' +
      '<h2>خصم صنف</h2>' +
      '<p>اكتب اسم الصنف، تشوف سعره بعد الخصم في كل مخزن.</p></button>' +
      '<button class="card big" data-go="order-upload">' +
      '<span class="icon">' + ICON_UPLOAD + '</span>' +
      '<h2>ارفع الطلبية</h2>' +
      '<p>PDF أو صورة من الجهاز — نطلّع لك خصومات أصناف الطلبية.</p></button>' +
      '<button class="card big" data-go="warehouses">' +
      '<span class="icon">' + ICON_BOX + '</span>' +
      '<h2>رفع شيتات المخازن</h2>' +
      '<p id="home-counts">ارفع شيت كل مخزن، والمخازن المحفوظة تحت.</p></button>' +
      '</div>' +
      '<p class="home-total" id="home-total"></p>' +
      '<p class="foot">كل حاجة بتتحصل جوه المتصفح على الجهاز ده. مفيش ملفات بتترفع على سيرفر، والمخازن اللي ترفعها بتفضل عندك انت بس.</p>';

    main.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });

    DB.listWarehouses().then(function (list) {
      state.warehouses = list;
      var fr = document.getElementById('home-first-run');
      if (fr) fr.innerHTML = firstRunHtml(list);
      var saved = list.filter(function (w) { return w.status !== 'draft' && !w.__broken; });
      var items = saved.reduce(function (s, w) { return s + (typeof w.rowCount === 'number' ? w.rowCount : 0); }, 0);
      var el = document.getElementById('home-counts');
      if (el) {
        el.textContent = saved.length
          ? (fmtInt(saved.length) + ' مخزن محفوظ · ' + fmtInt(items) + ' صنف')
          : 'لسه مفيش شيتات — ابدأ برفع شيت أول مخزن.';
      }
      var tot = document.getElementById('home-total');
      if (tot) {
        tot.textContent = saved.length
          ? ('الإجمالي: ' + fmtInt(items) + ' صنف في ' + fmtInt(saved.length) + ' مخزن')
          : '';
      }
    }).catch(function (e) { reportFailure('قراءة قائمة المخازن', e); });
    paintHomeCounters();
  }


  /* ================= نواقصي: ملف نواقص النهاردة من تيتان ================= */
  function renderShortages() {
    setTopChip('');
    main.innerHTML =
      '<h1>نواقصي</h1>' +
      '<p class="sub">ارفع ملف «نواقص النهاردة» من تيتان. بنقرا عمود اسم الصنف بس، وندوّر عليه في شيتات المخازن المحفوظة.</p>' +
      '<label class="picker" id="picker">' +
      '<input type="file" id="file-input" accept=".xlsx,.xls,.csv,.txt" />' +
      '<span class="picker-cta">اختار ملف النواقص</span>' +
      '<span class="picker-hint">Excel · CSV</span>' +
      '</label>' +
      '<div id="sh-out"></div>';

    var input = document.getElementById('file-input');
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) return;
      var out = document.getElementById('sh-out');
      out.innerHTML = '<div class="note">بيقرا الملف…</div>';
      /* لحظة صغيرة عشان الملف يبقى جاهز للقراءة على كل الأجهزة */
      setTimeout(function () {
        P.readFile(f).then(function (res) {
          return runShortages(res.rows || [], out);
        }).catch(function (e) {
          out.innerHTML = '<div class="empty">' + esc(e && e.message ? e.message : 'مش قادر أقرا الملف') + '</div>';
        });
      }, 120);
    });
  }

  /* ---------- نواقصي: تقطيع اسم تيتان ومطابقته ---------- */
  var UNIT_TOKENS = { mg: 1, mcg: 1, ml: 1, gm: 1, g: 1, iu: 1 };
  /* وحدات عربي كمان، عشان «مجم» و«مل» ما يتحسبوش كلمات زيادة */
  var UNIT_WORDS = { mg: 1, mcg: 1, ml: 1, gm: 1, g: 1, iu: 1, 'مجم': 1, 'مج': 1, 'مل': 1, 'جم': 1, 'جرام': 1, 'مللي': 1, 'ميكروجرام': 1 };

  /* «75mg» => ['75','mg'] عشان الرقم والوحدة يتقارنوا مع «75 مجم» */
  function splitNumUnit(tok) {
    var m = String(tok).match(/^([0-9]+(?:[.][0-9]+)?)([a-z]+)$/);
    return m ? [m[1], m[2]] : null;
  }

  /* اسم تيتان => كلمات (كل كلمة ببدائلها) + وحدات + أرقام + شكل الدواء */
  function shortageParts(raw) {
    var norm = P.normalize(raw);
    var toks = [];
    norm.split(' ').forEach(function (w) {
      if (!w) return;
      var su = splitNumUnit(w);
      if (su) { toks.push(su[0]); toks.push(su[1]); } else toks.push(w);
    });
    var form = '', words = [], units = [], nums = [];
    toks.forEach(function (w) {
      if (/^[0-9.]+$/.test(w)) { nums.push(Number(w)); return; }
      if (w.length < 2) return;
      var f = (P.signatureOf(w) || {}).form || '';
      if (f) { if (!form) form = f; return; }
      if (UNIT_TOKENS[w]) { units.push(w); return; }
      words.push(w);
    });
    var groups = [];
    words.forEach(function (w) {
      var qp = queryParts(w);
      if (qp.words.length) groups.push(qp.words[0]);
    });
    var unitGroups = [];
    units.forEach(function (w) {
      var sk = P.translitSkeleton(w), sf = P.translitSoft(w);
      if (sk) unitGroups.push([{ raw: w, sk: sk, soft: sf }]);
    });
    return { raw: raw, groups: groups, unitGroups: unitGroups, nums: nums, form: form };
  }

  /* درجة المطابقة: -1 يعني مش مطابق. كل ما الشكل والأرقام تتطابق أكتر، الدرجة أعلى. */
  function scoreShortageItem(parts, it, tier) {
    if (parts.nums.length && it.nums.indexOf(parts.nums[0]) < 0) return -1;
    var groups = parts.groups.slice();
    if (tier === 0) groups = groups.concat(parts.unitGroups);
    if (tier === 2) groups = groups.slice(0, 1);
    if (!groups.length) return -1;
    var score = 0;
    for (var i = 0; i < groups.length; i++) {
      if (!anyFormMatches(groups[i], it)) return -1;
      score += 2;
    }
    for (var j = 0; j < it.nums.length; j++) {
      if (parts.nums.indexOf(it.nums[j]) >= 0) score += 1;
    }
    if (parts.form && it.form && parts.form === it.form) score += 3;
    /* كلمات زيادة في اسم المخزن (اكسترا، ادفانس، ريڤو...) تنقّص الدرجة */
    var extras = 0;
    for (var w = 0; w < it.ws.length; w++) {
      if (!it.ws[w].sk || it.ws[w].sk.length < 3) continue;
      var hit = false;
      for (var g = 0; g < groups.length && !hit; g++) {
        for (var q = 0; q < groups[g].length && !hit; q++) {
          if (wordMatches(groups[g][q], it.ws[w])) hit = true;
        }
      }
      if (!hit) extras++;
    }
    score -= 1.5 * Math.min(extras, 4);
    return score;
  }

  /* كلمات زيادة في اسم المخزن: مش جرعة، مش وحدة، مش شكل، ومش جزء من اسم تيتان */
  function itemExtras(parts, it) {
    var n = 0;
    for (var i = 0; i < it.ws.length; i++) {
      var w = it.ws[i];
      if (!w.sk || w.sk.length < 3) continue;
      var nm = P.normalize(w.raw || '');
      if (!nm || /^[0-9.]+$/.test(nm)) continue;
      if (UNIT_WORDS[nm]) continue;
      var bare = nm.replace(/[0-9.]+/g, '');
      if (bare && UNIT_WORDS[bare]) continue;
      if ((P.signatureOf(nm) || {}).form) continue;
      var hit = false;
      for (var g = 0; g < parts.groups.length && !hit; g++) {
        for (var q = 0; q < parts.groups[g].length && !hit; q++) {
          if (wordMatches(parts.groups[g][q], w)) hit = true;
        }
      }
      if (!hit) n++;
    }
    return n;
  }

  /* مطابقة مؤكدة: نفس المنتج + نفس الجرعة + نفس العدد + نفس الشكل، ومفيش كلمات زيادة */
  function shortageExact(parts, it) {
    /* V.338: لازم الاسم الأساسي يتطابق بالكامل — «كلاريتو» مش «كلاريتين» */
    var qCore = canonBrand((P.signatureOf(parts.raw || '') || {}).core || '');
    var iCore = canonBrand((P.signatureOf(it.raw || it.n || '') || {}).core || '');
    if (!qCore || !iCore || qCore !== iCore) return false;
    if (!parts.nums.length) return false;
    if (it.nums.indexOf(parts.nums[0]) < 0) return false;
    if (parts.nums.length > 1 && it.nums.indexOf(parts.nums[1]) < 0) return false;
    if (parts.form && parts.form !== it.form) return false;
    if (itemExtras(parts, it) > 0) return false;
    return true;
  }

  /* بنحدد عمود الصنف من عناوين الشيت، ولو مفيش عناوين من شكل البيانات — مش من عمود ثابت */
  function titanCols(rows) {
    var cols = { item: -1, disc: 7, sup: 8, start: 0 };
    var width = 0;
    rows.slice(0, 40).forEach(function (r) { if (r && r.length > width) width = r.length; });
    for (var i = 0; i < Math.min(rows.length, 10); i++) {
      var cells = rows[i] || [];
      var hitItem = -1, hitDisc = -1, hitSup = -1;
      for (var c = 0; c < cells.length; c++) {
        var t = String(cells[c] === undefined || cells[c] === null ? '' : cells[c]).toLowerCase().trim();
        if (!t) continue;
        if (hitItem < 0 && /(اسم|صنف|بيان|item|drug|name|product|desc)/.test(t)) hitItem = c;
        if (hitDisc < 0 && /(خصم|discount|disc|off|%)/.test(t)) hitDisc = c;
        if (hitSup < 0 && /(مورد|supplier|vendor)/.test(t)) hitSup = c;
      }
      if (hitItem >= 0) {
        cols.item = hitItem;
        if (hitDisc >= 0) cols.disc = hitDisc;
        if (hitSup >= 0) cols.sup = hitSup;
        cols.start = i + 1;
        return cols;
      }
    }
    var textLen = [], numHit = [];
    for (var k = 0; k < width; k++) { textLen[k] = 0; numHit[k] = 0; }
    rows.slice(0, 60).forEach(function (r) {
      for (var c2 = 0; c2 < width; c2++) {
        var v = r ? r[c2] : null;
        if (v === null || v === undefined || v === '') continue;
        if (P.toNumber(v) !== null && /^\s*[\d٠-٩.,%٪\s-]+\s*$/.test(String(v))) numHit[c2]++;
        else textLen[c2] += String(v).length;
      }
    });
    var best = -1, bestLen = 0;
    for (var m = 0; m < width; m++) { if (textLen[m] > bestLen) { bestLen = textLen[m]; best = m; } }
    cols.item = best >= 0 ? best : 1;
    return cols;
  }

  /* أسماء الأصناف من العمود اللي اتحدد + أفضل مورد/خصم من تيتان لو موجودين */
  function titanRows(rows) {
    var cols = titanCols(rows);
    var out = [];
    for (var r = cols.start; r < rows.length; r++) {
      var row = rows[r] || [];
      var raw = row[cols.item];
      var name = String(raw === undefined || raw === null ? '' : raw).replace(/\s+/g, ' ').trim();
      if (!name) continue;
      if (/^(total|الاجمالي|الإجمالي)/i.test(name)) continue;
      var td = row[cols.disc] === undefined || row[cols.disc] === null || row[cols.disc] === '' ? null : P.toDiscount(row[cols.disc]);
      var sup = String(row[cols.sup] === undefined || row[cols.sup] === null ? '' : row[cols.sup]).trim();
      out.push({ name: name, titanDisc: td, titanSup: sup });
    }
    return out;
  }

  function runShortages(rows, out) {
    var list = titanRows(rows);
    if (!list.length) {
      out.innerHTML = '<div class="empty">مفيش أسماء أصناف واضحة في الملف ده — جرّب ملف فيه عمود أسماء.</div>';
      return Promise.resolve();
    }
    return loadSearchCorpus().then(function (corpus) {
      return DB.listWarehouses().then(function (whs) {
        var hidden = whs.filter(function (w) { return w.status !== 'draft' && !w.__broken && !sheetIncluded(w); });
        var saved = whs.filter(function (w) { return sheetIncluded(w); });
        var whById = {};
        saved.forEach(function (w) { whById[w.id] = w; });
        var cols = saved.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ar'); });

        var work = list.map(function (t) {
          var parts = shortageParts(t.name);
          var hits = [];
          for (var i = 0; i < corpus.length; i++) {
            var it = corpus[i];
            if (!whById[it.wid]) continue;
            if (parts.nums.length && it.nums.indexOf(parts.nums[0]) < 0) continue;
            var bestSc = -1;
            for (var tier = 0; tier < 3; tier++) {
              var sc = scoreShortageItem(parts, it, tier);
              if (sc > bestSc) bestSc = sc;
            }
            if (bestSc >= 0) hits.push({ id: it.id, sc: bestSc, ex: shortageExact(parts, it) });
          }
          hits.sort(function (a, b) { return b.sc - a.sc; });
          return { t: t, parts: parts, hits: hits.slice(0, 400) };
        });

        var allIds = [];
        work.forEach(function (w) { w.hits.forEach(function (h) { if (allIds.indexOf(h.id) === -1) allIds.push(h.id); }); });
        return DB.getItems(allIds).then(function (items) {
          var byId = {};
          items.forEach(function (it) { byId[it.id] = it; });
          var rowsOut = [];
          var same = 0, diff = 0, none = 0, review = 0;

          /* أفضل صنف لكل مخزن من مجموعة مطابقات (مؤكدة أو تقريبية) */
          function pickPerWh(list) {
            var bag = {};
            list.forEach(function (h) {
              var it = byId[h.id];
              if (!it) return;
              var cur = bag[it.wid];
              var d = (it.discount === null || it.discount === undefined) ? -1 : it.discount;
              if (!cur) { bag[it.wid] = { it: it, sc: h.sc }; return; }
              var cd = (cur.it.discount === null || cur.it.discount === undefined) ? -1 : cur.it.discount;
              var fp = finalPriceOf(it), cfp = finalPriceOf(cur.it);
              if (h.sc > cur.sc || (h.sc === cur.sc && (d > cd || (d === cd && fp !== null && (cfp === null || fp < cfp))))) {
                bag[it.wid] = { it: it, sc: h.sc };
              }
            });
            return bag;
          }

          work.forEach(function (w) {
            var exactBag = pickPerWh(w.hits.filter(function (h) { return h.ex; }));
            var guessBag = pickPerWh(w.hits.filter(function (h) { return !h.ex; }));
            var perWh = {}, guessWh = {};
            Object.keys(exactBag).forEach(function (wid) { perWh[wid] = exactBag[wid].it; });
            Object.keys(guessBag).forEach(function (wid) { if (!perWh[wid]) guessWh[wid] = guessBag[wid].it; });

            /* الأعلى = أعلى خصم من المطابقات المؤكدة بس، ولو تعادل الأرخص سعرًا */
            var best = null, bestWh = null;
            Object.keys(perWh).forEach(function (wid) {
              var it = perWh[wid];
              if (it.discount === null || it.discount === undefined) return;
              if (!best) { best = it; bestWh = wid; return; }
              var fp = finalPriceOf(it), cfp = finalPriceOf(best);
              if (it.discount > best.discount ||
                (it.discount === best.discount && fp !== null && (cfp === null || fp < cfp))) {
                best = it; bestWh = wid;
              }
            });

            var flag = '';
            if (!best) {
              if (w.hits.length) { review++; flag = 'محتاج مراجعة'; }
              else { none++; flag = 'مش لاقيه في شيتاتك'; }
            } else if (w.t.titanDisc !== null && w.t.titanDisc !== undefined) {
              if (Math.abs(w.t.titanDisc - best.discount) <= 0.5) { same++; flag = 'زي تيتان'; }
              else {
                diff++;
                var tsup = P.normalize(w.t.titanSup || '');
                var bname = whById[bestWh] ? P.normalize(whById[bestWh].name) : '';
                var sameSup = !!(tsup && bname && (tsup === bname || tsup.indexOf(bname) >= 0 || bname.indexOf(tsup) >= 0));
                flag = sameSup ? 'نفس المورد — رقم مختلف' : 'مختلف عن تيتان';
              }
            } else { same++; }
            rowsOut.push({ t: w.t, form: w.parts ? w.parts.form : '', perWh: perWh, guessWh: guessWh, best: best, bestWh: bestWh, flag: flag });
          });
          paintShortages(out, cols, rowsOut, { same: same, diff: diff, none: none, review: review }, hidden);
        });
      });
    }).catch(function (e) {
      out.innerHTML = '<div class="empty">' + esc(e && e.message ? e.message : 'حصلت مشكلة') + '</div>';
    });
  }

  function paintShortages(out, cols, rows, counts, hidden) {
    var head = '<tr><th class="mx-label">الصنف</th>' + cols.map(function (w) {
      return '<th class="mx-store">' + esc(w.name) + '</th>';
    }).join('') + '<th class="mx-store">الأعلى</th><th class="mx-store">تيتان</th><th class="mx-store">ملاحظة</th></tr>';

    var cards = [];
    var body = rows.map(function (r) {
      var cells = cols.map(function (w) {
        var it = r.perWh[w.id], guess = false;
        if (!it) { it = r.guessWh[w.id]; guess = !!it; }
        if (!it) return '<td class="sh-cell">—</td>';
        var d = (it.discount === null || it.discount === undefined) ? '—' : (Math.round(it.discount * 100) / 100) + '%';
        var f = finalPriceOf(it);
        if (guess) {
          return '<td class="sh-cell sh-guess" title="' + esc('اقتراح (مش مؤكد): ' + it.name) + '">~' + d +
            (f !== null ? '<span class="sh-price">' + fmtPrice(f) + '</span>' : '') + '</td>';
        }
        return '<td class="sh-cell" title="' + esc(it.name) + '"><b>' + d + '</b>' +
          (f !== null ? '<span class="sh-price">' + fmtPrice(f) + '</span>' : '') + '</td>';
      }).join('');
      var bestName = '';
      for (var ci = 0; ci < cols.length; ci++) { if (cols[ci].id === r.bestWh) bestName = cols[ci].name; }
      var bestTxt = r.best ? ((Math.round(r.best.discount * 100) / 100) + '% · ' + esc(bestName)) : '—';
      var titanTxt = (r.best && r.t.titanDisc !== null && r.t.titanDisc !== undefined
        ? (Math.round(r.t.titanDisc * 100) / 100) + '%' : '—') +
        (r.best && r.t.titanSup ? '<span class="sh-price">' + esc(r.t.titanSup) + '</span>' : '');
      var cls = r.flag === 'مش لاقيه في شيتاتك' ? 'sh-miss' : (r.flag && r.flag !== 'زي تيتان' ? 'sh-diff' : '');
      /* V.307: نفس الصف ككارت للموبايل — الأعلى خصم والمخزن ظاهرين فوق */
      var bestBig = r.best ? ((Math.round(r.best.discount * 100) / 100) + '٪') : '—';
      var others = cols.map(function (w) {
        var it2 = r.perWh[w.id] || r.guessWh[w.id];
        if (!it2) return '';
        var d2 = (it2.discount === null || it2.discount === undefined) ? '—' : (Math.round(it2.discount * 100) / 100) + '٪';
        return '<span class="shc-o"><span class="shc-ok">' + esc(w.name) + '</span><span class="shc-ov">' + d2 + '</span></span>';
      }).join('');
      cards.push('<div class="sh-card ' + cls + '">' +
        '<div class="shc-name">' + esc(r.t.name) + '</div>' +
        '<div class="shc-best"><span class="shc-k">الأعلى</span>' +
        '<span class="shc-v">' + bestBig + '</span>' +
        '<span class="shc-w">' + (bestName ? esc(bestName) : 'مش لاقيه') + '</span></div>' +
        '<div class="shc-meta">تيتان: ' + (r.best && r.t.titanDisc !== null && r.t.titanDisc !== undefined ? (Math.round(r.t.titanDisc * 100) / 100) + '٪' : '—') +
        (r.flag ? ' · <b>' + esc(r.flag) + '</b>' : '') + '</div>' +
        (others ? '<details class="shc-more"><summary>باقي المخازن (' + arNum(cols.filter(function (w) { return !!(r.perWh[w.id] || r.guessWh[w.id]); }).length) + ')</summary><div class="shc-list">' + others + '</div></details>' : '') +
        '</div>');
      return '<tr class="' + cls + '"><td class="sh-name">' + esc(r.t.name) + '</td>' + cells +
        '<td class="sh-cell">' + bestTxt + '</td>' +
        '<td class="sh-cell">' + titanTxt + '</td>' +
        '<td class="sh-cell">' + esc(r.flag) + '</td></tr>';
    }).join('');

    var hiddenNote = '';
    if (hidden && hidden.length) {
      hiddenNote = '<p class="note">' + arNum(hidden.length) + ' شيت مش داخل الحساب دلوقتي (منتهي أو لسه مبدأش): ' +
        esc(hidden.map(function (w) { return w.name; }).join(' · ')) +
        ' — تقدر ترجّعه من «رفع شيتات المخازن».</p>';
    }
    out.innerHTML = hiddenNote + '<p class="sub">' + arNum(rows.length) + ' صنف · زي تيتان ' + arNum(counts.same) +
      ' · مختلف ' + arNum(counts.diff) + ' · محتاج مراجعة ' + arNum(counts.review || 0) +
      ' · مش لاقيه ' + arNum(counts.none) +
      (counts.review ? ' · <span class="sh-note">~ أرقام تقريبية للمراجعة بس، مش توصية</span>' : '') + '</p>' +
      '<div class="sh-cards">' + cards.join('') + '</div>' +
      '<div class="sh-wrap"><table class="sh-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' +
      '<p class="sh-hint">اسحب الجدول يمين وشمال تشوف باقي الأعمدة</p>';
  }

  /* ---------- رفع شيت ---------- */
  function renderUpload() {
    setTopChip('');
    state.file = null;
    if (state.db.readOnly) {
      main.innerHTML = dbBanner() +
        '<h1>ارفع شيت مخزن</h1>' +
        '<p class="sub">الرفع مقفول لحد ما التخزين يرجع طبيعي، عشان ما نكتبش فوق بيانات مش مقروءة.</p>' +
        '<button class="btn soft" id="back-home">ارجع للرئيسية</button>';
      document.getElementById('back-home').addEventListener('click', function () { go('home'); });
      return;
    }
    main.innerHTML =
      '<h1>ارفع شيت مخزن</h1>' +
      '<p class="sub">اختار الشيت من الموبايل. القراءة بتتم على الجهاز، وبعدها بتشوف كل صف قبل الحفظ.</p>' +
      '<label class="picker" id="picker">' +
      '<input type="file" id="file-input" accept=".xlsx,.xls,.csv,.txt,.json,.pdf" />' +
      '<span class="picker-cta" id="picker-cta">اختار ملف الشيت</span>' +
      '<span class="picker-hint" id="picker-hint">Excel · CSV · TXT · JSON · PDF</span>' +
      '</label>' +
      '<div class="field"><span class="field-label">اسم المخزن</span>' +
      '<input class="input plain" id="wh-name" placeholder="مثال: كلاود" /></div>' +
      '<button class="btn" id="read-btn" disabled>اقرا الشيت</button>' +
      '<div class="note">الشيت بيتقري ويتراجع قبل الحفظ. لو نفس الشيت اترفع قبل كده، التطبيق هيسألك تحبه ترفعه تاني ولا لأ.</div>';

    var input = document.getElementById('file-input');
    var picker = document.getElementById('picker');
    var nameInput = document.getElementById('wh-name');
    var readBtn = document.getElementById('read-btn');
    var nameTouched = false;
    nameInput.addEventListener('input', function () { nameTouched = true; });

    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) return;
      state.file = f;
      var fmt = P.detectFormat(f.name);
      var kb = f.size / 1024;
      var sizeText = kb >= 1024 ? (kb / 1024).toFixed(1) + ' م.ب' : Math.max(1, Math.round(kb)) + ' ك.ب';
      document.getElementById('picker-cta').textContent = f.name;
      document.getElementById('picker-hint').textContent = (fmt ? fmt.toUpperCase() : 'ملف') + ' · ' + sizeText;
      picker.classList.add('has-file');
      if (!nameInput.value.trim()) {
        nameInput.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      }
      readBtn.disabled = false;
    });

    readBtn.addEventListener('click', function () {
      var f = state.file;
      if (!f) { toast('اختار ملف الأول', true); return; }
      var name = (nameInput.value || '').trim();
      if (!name) { toast('اكتب اسم المخزن', true); nameInput.focus(); return; }
      readBtn.disabled = true;
      runImport(f, name, null, {
        nameTouched: function () { return nameTouched; },
        setName: function (v) { nameInput.value = v; }
      }).catch(function (e) {
        hideBusy();
        readBtn.disabled = false;
        reportFailure('قراءة الشيت', e);
      });
    });
  }

  function runImport(file, whName, dates, opts) {
    var t0 = performance.now();
    showBusy('بيقرا الملف…');
    return P.readFile(file, function (stage) { setBusyStage(stage, 12); })
      .then(function (res) {
        /* V.296: اسم المخزن من الشيت نفسه — يكسب على اسم الملف، إلا لو المستخدم كتبه بنفسه */
        try {
          var det = P.detectWhName(res);
          if (det && !(opts && opts.nameTouched && opts.nameTouched())) {
            whName = det;
            if (opts && opts.setName) opts.setName(det);
          }
        } catch (e) {}
        setBusyStage('بيقرا الصفوف ويتأكد من الخصم والسعر…', 30);
        return raf().then(function () {
          var built = P.buildItems(res.rows);
          /* V.297: لو مسار فك الجلِفات طلّع أصناف أكتر، نستخدمه */
          try {
            if (res.glyphRows && res.glyphRows.length > 2) {
              var alt = P.buildItems(res.glyphRows);
              if (alt && alt.items && alt.items.length > built.items.length) built = alt;
            }
          } catch (e) {}
          if (!built.items.length) {
            var err = new Error('مفيش أصناف اتقريت من الملف. اتأكد إن الشيت فيه عمود بأسماء الأصناف وعمود خصم.');
            err.detail = 'rows=' + (res.rows ? res.rows.length : 0) + ' headerFound=' + built.headerFound;
            throw err;
          }
          /* V.339: الأرقام اللي شكلها مقلوب بتتقرا من الصفحة المرسومة نفسها قبل أي حساب */
          return fixNumbersFromPage(file, built.items).then(function (fixedN) {
          /* V.341: الحسم بالأدلة + تحديث العلامات دايمًا — قبل كده لو مفيش صف اتصلح
             بالـOCR، كل الصفوف العشرية كانت بتفضل في المراجعة للأبد */
          try { resolveDecimalDoubts(built.items); } catch (e) { void 0; }
          refreshNumFlags(built.items);
          /* V.363: عمود ثبت قلبه (سعر و/أو خصم) بيتصلح تلقائياً وقت
             الرفع من غير ما نطلب من العميل يختار — ملحوظة صغيرة بعد
             الحفظ والتراجع و«اعرضهم» من فحص الشيتات. الغامض اللي ما
             اتقلبش يتعلم «راجع» ويخرج من الأرخص/الأعلى خصم. */
          return Promise.resolve(applyFlipOnImport(built)).then(function () {
          try { resolveDecimalDoubts(built.items); } catch (e) { void 0; }
          refreshNumFlags(built.items);
          try { markAmbiguousNumbers(built.items); } catch (e) { void 0; }
          return Promise.resolve().then(function () {
          /* V.344: عدّ السطور اللي اتشالت كفوتر/هيدر */
          try {
            var f1 = (res.footerRows || []).length, f2 = (res.glyphFooter || []).length;
            built.footerRows = (built === undefined || !built.items) ? [] : (f2 > f1 ? (res.glyphFooter || []) : (res.footerRows || []));
          } catch (e) { built.footerRows = []; }
          var readMs = Math.round(performance.now() - t0);
          return P.contentHash(built.items).then(function (hash) {
            return DB.findByHash(hash).then(function (dup) {
              /* V.310: لو نفس اسم المخزن، سؤال الاستبدال هو اللي بيتولى الموضوع (٣ اختيارات) */
              if (!dup || String(dup.name || '').trim() === String(whName || '').trim()) return { ok: true };
              setBusyStage('', 45);
              hideBusy();
              return confirmDialog(
                'الشيت ده اترفع قبل كده، تحبه ترفعه تاني؟',
                'النسخة اللي قبل كده: ' + dup.name + ' — ' + fmtDate(dup.createdAt) + ' · ' + fmtInt(dup.rowCount) + ' صنف',
                'أيوه ارفعه', 'لا بلاش'
              ).then(function (yes) {
                if (!yes) return { ok: false };
                showBusy('بنحفظ الشيت…');
                return { ok: true };
              });
            }).then(function (gate) {
              if (!gate.ok) return null;
              return saveDraft(whName, file, built, hash, readMs, dates);
            }).then(function (saved) {
              /* V.331: تقرير الصفوف المرفوضة — سطور مش أصناف (شكل/رقم بس) */
              try {
                if (saved && (saved.reviewCount || saved.mergedRows)) {
                  var bits = [];
                  if (saved.mergedRows) bits.push('اتضم ' + arNum(saved.mergedRows) + ' سطر لاسم الصنف');
                  if (saved.reviewCount) bits.push(arNum(saved.reviewCount) + ' صف محتاج مراجعة الاسم');
                  toast(bits.join(' · '));
                }
              } catch (e) { void 0; }
              return saved;
            });
          });
          });
          });
          });
        });
      });
  }

  /* شيل أي صنف مكرر جوه نفس الشيت (نفس الاسم + السعر + الخصم) */
  function dedupeItems(items) {
    var seen = {};
    var out = [];
    (items || []).forEach(function (it) {
      var k = P.normalize(it.name) + '|' + (it.price === null ? '' : it.price) + '|' + (it.discount === null ? '' : it.discount);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(it);
    });
    return out;
  }

  /* نفس الاسم موجود؟ بنسأل: استبدال ولا نسخة جديدة. ولو استبدال بنستخدم نفس المعرّف */
  /* V.310: حوار بأكتر من اختيار — بيرجّع مفتاح الاختيار */
  function chooseDialog(title, text, options) {
    return new Promise(function (resolve) {
      clearModals();
      var wrap = document.createElement('div');
      wrap.className = 'sheet';
      wrap.innerHTML = '<div class="sheet-card" role="dialog" aria-modal="true">' +
        '<div class="sheet-title">' + esc(title) + '</div>' +
        (text ? '<p>' + esc(text) + '</p>' : '') +
        '<div class="btn-row" style="flex-direction:column;gap:8px">' +
        options.map(function (o) {
          return '<button class="btn' + (o.primary ? '' : ' soft') + '" data-choice="' + esc(o.key) + '" style="width:100%">' + esc(o.label) + '</button>';
        }).join('') +
        '</div></div>';
      modalRoot.appendChild(wrap);
      wrap.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-choice]') : null;
        if (!b) return;
        var k = b.getAttribute('data-choice');
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        resolve(k);
      });
    });
  }

  function pickTargetWarehouse(whName) {
    var same = (state.warehouses || []).filter(function (w) {
      return w && w.status !== 'draft' && !w.__broken && !w.superseded &&
        String(w.name || '').trim() === String(whName || '').trim();
    });
    if (!same.length) return Promise.resolve({ mode: 'new', target: null });
    var cur = same[0];
    return chooseDialog(
      'عندك مخزن بنفس الاسم',
      '«' + cur.name + '» فيه ' + fmtInt(cur.rowCount) + ' صنف (آخر رفع ' + fmtDate(cur.savedAt || cur.createdAt) + '). الشيت الجديد فيه ' + fmtInt(arguments[1] || 0) + ' صنف. تحب تستبدله؟',
      [
        { key: 'replace', label: 'استبدل الشيت القديم', primary: true },
        { key: 'cancel', label: 'بلاش' }
      ]
    ).then(function (k) {
      if (k === 'cancel') return { mode: 'cancel', target: cur };
      return { mode: 'replace', target: cur };
    });
  }

  /* V.339: بعد ما نقرا الرقم من الصفحة، نشيل علامة الفاصلة لو الرقم بقى سليم */
  function refreshNumFlags(items) {
    (items || []).forEach(function (it) {
      if (!it.flag) { return; }
      var parts = String(it.flag).split(' · ').filter(function (f) {
        if (!f) return false;
        var pSure = (it.priceOk || it.priceFixed) && !it.priceDoubt;
        var dSure = (it.discountOk || it.discountFixed) && !it.discountDoubt;
        /* V.341: علامة الفاصلة بتتشال بس بدليل حسم (OCR/مكرر/ثقة عمود/غير PDF) —
           الشكل الطبيعي لوحده مش دليل لو العمود فيه مشكوك غير محسوم */
        if (f === 'فاصلة الخصم مش متأكدة') return !dSure;
        if (f.indexOf('خصم مشكوك') === 0) return !dSure;   /* V.350 */
        if (f === 'فاصلة السعر مش متأكدة') return !pSure;
        if (f.indexOf('سعر مشكوك') === 0) return !pSure;   /* V.358 */
        /* V.358: علامة الغموض بتتشال بس لما الخلية تتحسم بدليل */
        if (f.indexOf('راجع: السعر العشري غامض') === 0) return !pSure;
        if (f.indexOf('راجع: الخصم العشري غامض') === 0) return !dSure;
        if (f === 'رقم عشري من PDF — غير مؤكد') {
          var pDec = it.price !== null && it.price !== undefined && String(it.price).indexOf('.') >= 0;
          var dDec = it.discount !== null && it.discount !== undefined && String(it.discount).indexOf('.') >= 0;
          return !((!pDec || pSure) && (!dDec || dSure));
        }
        return true;
      });
      it.flag = parts.join(' · ');
      it.needsReview = parts.length ? 1 : 0;
    });
  }

  /* V.343: بنطبّق تصحيحات الأسماء المحفوظة لنفس المخزن على الشيت الجديد */
  function applyNameMemory(wid, items) {
    if (!wid || !DB.dictAll) return Promise.resolve(0);
    return DB.dictAll().then(function (rows) {
      var pre = 'nm:' + wid + ':';
      var map = {};
      (rows || []).forEach(function (r) {
        if (r && r.key && String(r.key).indexOf(pre) === 0) {
          map[String(r.key).slice(pre.length)] = r.fixed || r.enKey;
        }
      });
      var keys = Object.keys(map);
      if (!keys.length) return 0;
      var n = 0;
      (items || []).forEach(function (it) {
        var k = P.normalize(it.name);
        if (map[k]) { it.name = map[k]; it.nameFixed = 1; n++; }
      });
      return n;
    }).catch(function () { return 0; });
  }

  /* V.342: كشف قلب التركيب (80/10 ← 10/80) بقاعدة العيلة:
     لو أكتر من صنف من نفس العلامة ليهم نفس المقام، وأي صنف بسطه = المقام ده ومقامه مختلف → مقلوب.
     V.354: القاعدة كانت بتعلّم أصناف سليمة في شيت دلة الحقيقي (كوفيرام 5/10
     و10/5 الاتنين موجودين فعلًا، وزيروفازيت 10/40 تركيز حقيقي، وشارتوريج
     تريو تركيب ثلاثي) — والسعر والخصم سليمين والتجميع بمجموعة التركيزات
     فترتيبها مش بيغيّر فلوس. المراجعة بس بدليل قوي: مقام مشترك في ٣ أصناف
     على الأقل، والتركيب مش ثلاثي، والصورة المعكوسة مش موجودة كصنف تاني. */
  function fixCompositeSwaps(items) {
    var fam = {};
    (items || []).forEach(function (it) {
      var nm = String(it.name || '');
      var m = nm.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
      if (!m) return;
      /* V.354: تركيب ثلاثي («80 / 12.5 / 5») مش بيتحكم عليه بقاعدة الزوج */
      var triple = /\/\s*\d/.test(nm.slice(m.index + m[0].length));
      var brand = P.skeletonOf(nm.split(/\s+/)[0] || '') || nm.slice(0, 6);
      (fam[brand] = fam[brand] || []).push({ it: it, a: parseFloat(m[1]), b: parseFloat(m[2]), raw: m[0], triple: triple });
    });
    var fixed = 0;
    Object.keys(fam).forEach(function (k) {
      var list = fam[k];
      if (list.length < 2) return;
      var dens = {};
      list.forEach(function (x) { if (!x.triple) dens[x.b] = (dens[x.b] || 0) + 1; });
      var common = null;
      Object.keys(dens).forEach(function (d) { if (dens[d] >= 3) common = parseFloat(d); });
      if (common === null) return;
      list.forEach(function (x) {
        /* V.354: الصورة المعكوسة موجودة كصنف مستقل = الاتنين حقيقيين */
        var swappedExists = list.some(function (o) { return o !== x && !o.triple && o.a === x.b && o.b === x.a; });
        /* V.342: مفيش تصليح تلقائي — بنعلّم بس عشان ما نغيّرش اسم دوا بغلط */
        if (!x.triple && !swappedExists && x.a === common && x.b !== common) {
          x.it.flag = [x.it.flag, 'تركيب مقلوب؟'].filter(Boolean).join(' · ');
          x.it.needsReview = 1;
          fixed++;
        }
      });
    });
    return fixed;
  }

  /* V.358: رقم مشكوك = خانتين عشريتين أو أكتر مهما كان عدد أرقام
     الصحيح — «75.39» (المطبوع 39.75) مشكوك زي «5.22» بالظبط؛ شرط
     الرقم الواحد قبل الفاصلة كان بيعدّي 39.75 ساكتة. */
  function numSuspect(v) {
    if (v === null || v === undefined) return false;
    return /^[0-9]+\.[0-9]{2,}$/.test(String(v));
  }

  /* V.350: قلب الخصم المشكوك («5.37» ← «37.5») لو القراءة المقلوبة خصم معقول */
  function discSwapOf(v) {
    if (!numSuspect(v)) return null;
    var t = String(v);
    var i = t.indexOf('.');
    var cand = parseFloat(t.slice(i + 1) + '.' + t.slice(0, i));
    return (isFinite(cand) && cand >= 10 && cand <= 90) ? cand : null;
  }

  /* V.350/V.358: خصم غامض غير مؤكد — ليه مرشّح قلب (بالخام لو موجود)
     ولسه ما اتأكدش. ما يدخلش «الأرخص» ولا «الأعلى خصم» وبيتعلم في
     جدول المقارنة، حتى لو الشيت اتحفظ قبل كده من غير مراجعة الصف. */
  function discSuspectOf(it) {
    return !!(it && P.ambiguousCandidateOf(it, 'discount'));
  }

  /* V.358: نفس الحكم على السعر — الغامض يتعلم «راجع» ويخرج من الأرخص */
  function priceSuspectOf(it) {
    return !!(it && P.ambiguousCandidateOf(it, 'price'));
  }

  function numAmbiguousOf(it) {
    return discSuspectOf(it) || priceSuspectOf(it);
  }

  /* V.352: شكل ضعيف للقلب — «20.5» بتقلب «5.20» وبتتخزن رقم 5.2 فالخانة
     التانية بتضيع. V.358: الزرع ده للشيتات القديمة المحفوظة من غير خام
     بس؛ مسار PDF الجديد عنده النص الخام («5.20» قصاد «5.2») فبيقلب
     بالنص ومفيش زرع صفر أبدًا — خصم 3.5 الحقيقي ما يبقاش 30.5. */
  function discWeakSwapOf(v) {
    if (v === null || v === undefined) return null;
    var t = String(v);
    if (!/^[0-9]\.[0-9]$/.test(t)) return null;
    var cand = parseFloat(t.charAt(2) + '0.' + t.charAt(0));
    return (isFinite(cand) && cand >= 10 && cand <= 90) ? cand : null;
  }

  /* V.358: كشف القلب لكل عمود لوحده (سعر/خصم) — آسيا خصوماتها صحيحة
     وأسعارها مقلوبة، ودلة الاتنين مقلوبين. الحقول القديمة موجودة زي
     ما هي عشان شاشة الفحص والاختبارات، والجديد priceFlipped/discFlipped. */
  function flippedSheetStats(items) {
    var cols = P.columnFlipStats(items);
    return {
      suspect: cols.discount.suspect, weakSuspect: cols.discount.weak,
      decDisc: cols.discount.dec, suspectPrice: cols.price.suspect,
      weakPrice: cols.price.weak, decPrice: cols.price.dec,
      medianSwap: cols.discount.medianSwap, medianPriceSwap: cols.price.medianSwap,
      discFlipped: cols.discount.flipped, priceFlipped: cols.price.flipped,
      columns: cols, flipped: cols.flipped
    };
  }

  /* V.355/V.358: القيم اللي إصلاح الشيت هيغيّرها فعلًا — لعينة
     «خام ← مصحح» قبل القرار ولزرار «اعرضهم عليّ» في الفحص. */
  function flipPreviewItems(items) {
    var out = [];
    var plan = P.flipPlanOf(items).plan;
    plan.forEach(function (e) {
      ['discount', 'price'].forEach(function (kind) {
        var cand = e[kind];
        if (!cand) return;
        out.push({
          name: e.it.name || '', kind: kind, from: e.it[kind], to: cand.to,
          raw: cand.raw || null, evidence: cand.evidence
        });
      });
    });
    return out;
  }

  /* V.361: قلب الأرقام العشرية جوه الاسم نفسه بالنص — طبقة نص الملف
     المقلوب بتقلب تركيز الاسم زي ما بتقلب السعر والخصم («٥٫٢ مجم»
     المطبوعة ٢.٥، و«5 . 12» المطبوعة 12.5). القلب بالنص وبيحافظ على
     خط الأرقام زي ما هو، وبيشتغل بس في شيت ثبت قلبه (applySheetFlip)
     — شيت سليم أو Excel اسمه العشري الحقيقي يفضل زي ما هو. */
  /* كشف قلب أرقام الاسم لوحده: شيت فلوسه من غير عشريات (الأندلس:
     138 اسم عشري) ما بيعديش كشف عمود السعر/الخصم، فأسماؤه فضلت
     مقلوبة («5 . 12» = 12.5). الشكل المقلوب مميز: الجزء الصحيح
     5/25/75/05 (كسور المطبوع .5/.52/.57) في أغلب الأسماء العشرية،
     عكس السليم (Excel: 12.5/2.5/0.5 — الكسر هو 5). حسم: 10 أسماء
     عشرية على الأقل و60% منها بالشكل المقلوب. */
  function nameFlipStats(items) {
    var dec = 0, strong = 0;
    (items || []).forEach(function (it) {
      if (!it || !it.name) return;
      var n = String(it.name)
        .replace(/[\u0660-\u0669]/g, function (d) { return String('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(d)); })
        .replace(/\u066B/g, '.');
      var ms = n.match(/([0-9]+)\s*\.\s*([0-9]+)/g) || [];
      if (!ms.length) return;
      dec++;
      var hit = ms.some(function (x) {
        var a = x.split('.')[0].trim();
        return a === '5' || a === '25' || a === '75' || a === '05' || a === '52' || a === '57';
      });
      if (hit) strong++;
    });
    return { decNames: dec, strongNames: strong,
      flipped: dec >= 10 && strong / dec >= 0.6 };
  }

  function flipNameDecimals(items) {
    var changed = 0;
    function numOf(s) {
      return parseInt(String(s)
        .replace(/[\u0660-\u0669]/g, function (d) {
          return String('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(d));
        })
        .replace(/[\u06F0-\u06F9]/g, function (d) {
          return String('\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9'.indexOf(d));
        }), 10);
    }
    (items || []).forEach(function (it) {
      if (!it || !it.name) return;
      var before = String(it.name);
      var after = before.replace(/([0-9\u0660-\u0669\u06F0-\u06F9]+)\s*[.\u066B]\s*([0-9\u0660-\u0669\u06F0-\u06F9]+)/g,
        function (m, a, b, offset, whole) {
          /* حارس المالك (ابتاميل): «٢.٤٠٠ جم» مش 400.2 — الـ2 رقم
             المرحلة (في منه 1 و2) والـ400 حجم العبوة بالجرام.
             رقم مرحلة صغير (1-4) + مئات مدوّرة (≥100) ومش وراها
             وحدة تركيز (مجم) = مرحلة وحجم، النقطة تبقى مسافة
             والمرحلتين يفضلوا مفرّقين. القلوبات الحقيقية زي
             «5.312» ← 312.5 و«5.228 مجم» ← 228.5 شغالة زي ما هي. */
          var av = numOf(a), bv = numOf(b);
          var rest = whole.slice(offset + m.length).replace(/^\s+/, '');
          var concUnit = /^(مجم|ملجم|مج|mg|mcg)(?![A-Za-z\u0600-\u06FF])/i.test(rest);
          if (av >= 1 && av <= 4 && bv >= 100 && bv % 100 === 0 && !concUnit)
            return a + ' ' + b;
          return b + '.' + a;
        });
      if (after !== before) { it.name = after; changed++; }
    });
    return changed;
  }

  /* V.355: إصلاح وقت الاستيراد لما كشف عمود يكون حاسمًا بالعتبة.
     تحت العتبة ما بنلمسش القيم وبتفضل علامات الشك صف صف. */
  function autoCorrectFlippedSheet(items) {
    var st = flippedSheetStats(items);
    /* قلب الاسم الثابت لوحده (فلوس من غير عشريات) بيصلح الأسماء
       وقت الرفع زي قلب الفلوس — من غير سؤال العميل (V.363) */
    var nameSt = (typeof nameFlipStats === 'function') ? nameFlipStats(items) : null;
    if (!st.flipped && !(nameSt && nameSt.flipped)) return null;
    st.nameFlip = nameSt;
    var fr = applySheetFlip(items);
    fr.stats = st;
    return fr;
  }

  /* V.352/V.358: إصلاح الشيت المقلوب مرة واحدة حسب خطة الأعمدة —
     القلب بالنص الخام لو موجود («5.220» ← 220.5، «5.3» ← 3.5) ومن
     غير زرع صفر في مسار PDF. القيم الأصلية في نسخة احتياطية للتراجع. */
  function applySheetFlip(items) {
    var backup = [];
    var fixedDisc = 0, fixedPrice = 0, fixedNames = 0;
    var plan = P.flipPlanOf(items).plan;
    var idxOf = new Map();
    (items || []).forEach(function (it, idx) { idxOf.set(it, idx); });
    plan.forEach(function (e) {
      var it = e.it;
      backup.push({
        id: it.id != null ? it.id : null, idx: idxOf.get(it), name: it.name || '',
        discount: it.discount, price: it.price,
        /* V.355: القيم بعد الإصلاح عشان «اعرضهم عليّ» يعرض قبل ← بعد */
        fixedDiscount: e.discount ? e.discount.to : null,
        fixedPrice: e.price ? e.price.to : null,
        flag: it.flag || '', needsReview: it.needsReview ? 1 : 0
      });
      if (e.discount) {
        it.discount = e.discount.to;
        it.discountFixed = 1;
        it.discountDoubt = 0;
        fixedDisc++;
      }
      if (e.price) {
        it.price = e.price.to;
        it.priceFixed = 1;
        it.priceDoubt = 0;
        fixedPrice++;
        /* V.358: ترتيب التركيز اقتراح مراجعة بس لو ما حسمش المزروع */
        if (e.price.suggestion) {
          it.flag = [it.flag, 'راجع: ترتيب التركيز يقترح ' + e.price.suggestion + '؟']
            .filter(Boolean).join(' · ');
          it.needsReview = 1;
        }
      }
    });
    /* V.361: الشيت ثبت قلبه فأرقام الاسم العشرية مقلوبة هي كمان —
       بنقلبها بالنص ونحفظ الاسم الأصلي في النسخة الاحتياطية للتراجع.
       الحارس typeof عشان مجموعات اختبار قديمة بتستخرج الدالة دي لوحدها. */
    if (typeof flipNameDecimals === 'function') {
      var nameBefore = (items || []).map(function (it) { return it ? String(it.name || '') : ''; });
      fixedNames = flipNameDecimals(items);
      if (fixedNames) {
        var inBackup = {};
        backup.forEach(function (b) { inBackup[b.idx] = b; });
        (items || []).forEach(function (it, idx) {
          if (!it || String(it.name || '') === nameBefore[idx]) return;
          if (inBackup[idx]) inBackup[idx].fixedName = it.name;
          else backup.push({
            id: it.id != null ? it.id : null, idx: idx, name: nameBefore[idx],
            fixedName: it.name, discount: it.discount, price: it.price,
            fixedDiscount: null, fixedPrice: null,
            flag: it.flag || '', needsReview: it.needsReview ? 1 : 0
          });
        });
      }
    }
    try { refreshNumFlags(items); } catch (e) { void 0; }
    return { fixedDisc: fixedDisc, fixedPrice: fixedPrice, fixedNames: fixedNames, backup: backup };
  }

  /* V.358: تعليم القيم الغامضة اللي ما اتقلبتش (عمود ما ثبتش أو
     المستخدم ساب القلب) — «راجع» صريحة بدل اختيار صامت. */
  function markAmbiguousNumbers(items) {
    var n = 0;
    (items || []).forEach(function (it) {
      if (!it) return;
      ['price', 'discount'].forEach(function (kind) {
        var cand = P.ambiguousCandidateOf(it, kind);
        if (!cand) return;
        var label = kind === 'price' ? 'السعر' : 'الخصم';
        var mark = 'راجع: ' + label + ' العشري غامض — المقصود غالباً ' + cand.to + '؟';
        if (String(it.flag || '').indexOf(mark) < 0) {
          it.flag = [it.flag, mark].filter(Boolean).join(' · ');
          n++;
        }
        it.needsReview = 1;
      });
    });
    return n;
  }

  /* V.363: قلب حاسم بيتصلح تلقائياً وقت الرفع — صاحب المشروع:
     «المفروض يصلح على طول مش يطلب من العميل انه يصلح». مفيش حوار
     معطّل؛ الملحوظة بعد الحفظ والتراجع و«اعرضهم عليّ» من فحص
     الشيتات بالنسخة الاحتياطية. تحت العتبة ما بنلمسش حاجة والغامض
     يتعلم «راجع» في markAmbiguousNumbers. */
  function applyFlipOnImport(built) {
    var fr;
    try { fr = autoCorrectFlippedSheet(built.items); } catch (e) { return null; }
    if (!fr) return null;
    built.flipBackup = fr.backup;
    built.flipFixed = fr.fixedDisc + fr.fixedPrice;
    built.flipFixedDisc = fr.fixedDisc;
    built.flipFixedPrice = fr.fixedPrice;
    built.flipFixedNames = fr.fixedNames || 0;
    built.flipAuto = 1;
    return fr;
  }

  /* V.352: التراجع عن إصلاح الشيت — بيرجع القيم الأصلية من النسخة الاحتياطية */
  function undoSheetFlip(items, backup) {
    var byId = {};
    (items || []).forEach(function (it) { if (it && it.id != null) byId[it.id] = it; });
    var restored = 0;
    (backup || []).forEach(function (b) {
      var it = (b.id != null && byId[b.id]) || null;
      if (!it && b.name) {
        /* V.352: إصلاح وقت الرفع اتحفظ قبل ما الأصناف تاخد معرّفات —
           بنطابق بالاسم والقيمة المقلوبة الحالية.
           V.361: الاسم نفسه ممكن يكون اتقلب، فبنطابق بالمصحح كمان */
        var sw = discSwapOf(b.discount);
        it = (items || []).filter(function (x) {
          return x && (x.name === b.name || (b.fixedName && x.name === b.fixedName)) &&
            (sw === null || x.discount === sw) && !x.__flipUndone;
        })[0] || null;
      }
      if (!it) it = (items || [])[b.idx];
      if (!it) return;
      it.__flipUndone = 1;
      if (b.fixedName && b.name) it.name = b.name;   /* V.361: رجوع اسم ما قبل القلب */
      it.discount = b.discount;
      it.price = b.price;
      it.flag = b.flag || '';
      it.needsReview = b.needsReview ? 1 : 0;
      it.discountFixed = 0;
      it.priceFixed = 0;
      restored++;
    });
    return restored;
  }

  /* V.350: تنبيهات خصم الصف الواحد في المقارنة — مشكوك، أو بعيد عن باقي
     المخازن بأكتر من ١٥ نقطة عن الوسيط (٣ مخازن على الأقل) فيتعلم «⚠»
     من غير ما نغيّر قيمته. المدخل [{discount, suspect}] والمخرج بنفس الترتيب. */
  function rowDiscFlags(list) {
    var vals = (list || []).map(function (x) {
      return x && typeof x.discount === 'number' ? x.discount : null;
    });
    var nums = vals.filter(function (v) { return v !== null; }).sort(function (a, b) { return a - b; });
    var median = null;
    if (nums.length >= 3) {
      var mid = Math.floor(nums.length / 2);
      median = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
    }
    return (list || []).map(function (x, i) {
      if (x && x.suspect) return 'suspect';
      if (median !== null && vals[i] !== null && Math.abs(vals[i] - median) > 15) return 'anomaly';
      return '';
    });
  }

  /* V.341: حسم شك الفاصلة بأدلة من الشيت نفسه — من غير قلب أي قيمة تلقائيًا.
     قلب الفاصلة عيب في طبقة نص الملف كله، مش في خلية واحدة: لو عمود فيه أرقام
     عشرية طبيعية الشكل كتير ومفيش ولا رقم مشكوك غير محسوم، يبقى الملف ده مش
     بيقلب أصلًا والقراءة موثوقة. ولو فيه مشكوك غير محسوم، العمود كله يفضل شك.
     أدلة تانية آمنة: خصم مشكوك قلبه فوق ٩٠٪ (مستحيل عمليًا) فالقراءة هي الصح،
     ونفس الصنف مكرر في الشيت بقيمة واضحة الشكل تحسم بين القراءة وقلبها،
     وأرقام ملفات غير الـPDF (Excel/CSV) قيم حقيقية مفيهاش قلب. */
  function resolveDecimalDoubts(items) {
    var list = items || [];
    function isDec(v) { return v !== null && v !== undefined && String(v).indexOf('.') >= 0; }
    function sure(it, kind) {
      return kind === 'price' ? (it.priceOk || it.priceFixed) : (it.discountOk || it.discountFixed);
    }
    var resolved = 0;
    /* ١) نفس الصنف مكرر بقيمة واضحة: تحسم المشكوك (تأكيد أو قلب مؤكد بالمكرر) */
    var byName = {};
    list.forEach(function (it) {
      var k = P.normalize(it.name || '');
      if (k) (byName[k] = byName[k] || []).push(it);
    });
    list.forEach(function (it) {
      var group = byName[P.normalize(it.name || '')] || [];
      if (group.length < 2) return;
      ['price', 'discount'].forEach(function (kind) {
        var v = it[kind];
        if (!numSuspect(v) || sure(it, kind)) return;
        /* V.358: مرشّحات القلب كلها (خام/مبادَل/مزروع) — المكرر الواضح
           لازم يطابق واحد منها بالحرف عشان يحسم */
        var cand0 = P.flipCandidateOf(it, kind);
        var swap = cand0 ? cand0.to : (kind === 'price' ? it.priceSwap : it.discountSwap);
        var planted0 = cand0 ? cand0.planted : null;
        var clear = {};
        group.forEach(function (o) {
          if (o === it) return;
          var ov = o[kind];
          if (ov !== null && ov !== undefined && !numSuspect(ov)) clear[ov] = 1;
        });
        var vals = Object.keys(clear).map(Number);
        if (vals.length !== 1) return;
        if (Math.abs(vals[0] - v) < 0.001) {
          if (kind === 'price') it.priceOk = 1; else it.discountOk = 1;
          resolved++;
        } else if (swap != null && (Math.abs(vals[0] - swap) < 0.001 ||
                   (planted0 != null && Math.abs(vals[0] - planted0) < 0.001)) &&
                   (kind !== 'discount' || (vals[0] >= 0 && vals[0] <= 100))) {
          it[kind] = vals[0];
          if (kind === 'price') it.priceFixed = 1; else it.discountFixed = 1;
          resolved++;
        }
      });
    });
    /* ٢) خصم مشكوك قلبه فوق ٩٠٪: القلب مستحيل، فالقراءة المخزّنة هي الصح */
    list.forEach(function (it) {
      if (numSuspect(it.discount) && !sure(it, 'discount') &&
          it.discountSwap != null && it.discountSwap > 90) {
        it.discountOk = 1;
        resolved++;
      }
    });
    /* ٣) ثقة العمود: V.358 الشكل المشكوك بقى أي خانتين عشريتين
       («90.25» سعر حقيقي شكله مشكوك)، فالحكم بقى على العمود كله:
       عشريات طبيعية الشكل (22.5/134.5) قدّ المشكوك أو أكتر وعدد
       العشريات كافي = العمود مش بيقلب والقيم تتأكد زي ما هي. عمود
       مقلوب فعلًا عشرياته الطبيعية قليلة جدًا قصاد المشكوك. */
    ['price', 'discount'].forEach(function (kind) {
      var normal = 0, unresolved = 0, dec = 0, okEvidence = 0;
      list.forEach(function (it) {
        if (!it.pg) return;
        var v = it[kind];
        if (!isDec(v)) return;
        dec++;
        if (numSuspect(v)) {
          if (!sure(it, kind)) unresolved++;
          /* V.358: مشكوك الشكل اتأكد بالـOCR/المكرر زي ما هو مكتوب =
             العمود ده مش بيقلب أصلًا (لو بيقلب كان المطبوع غير المخزن) */
          else if (kind === 'price' ? it.priceOk : it.discountOk) okEvidence++;
        }
        else normal++;
      });
      var trusted = dec >= 5 && ((normal >= 3 && normal >= unresolved) ||
        (okEvidence > 0 && normal >= 2));
      list.forEach(function (it) {
        var v = it[kind];
        if (!isDec(v) || sure(it, kind)) return;
        /* V.350: خصم شكله مقلوب («5.37») ما يتأكدش لمجرد إن الملف مش PDF —
           خصم حقيقي برقم واحد وخانتين عشريتين نادر، والمقلوب «37.5» أرجح.
           V.358: الاستثناء للشكل ده بس؛ «22.25» من Excel قيمة حقيقية. */
        var discOldSuspect = kind === 'discount' && /^[0-9]\.[0-9]{2,}$/.test(String(v)) &&
          !!P.flipCandidateOf(it, 'discount');
        if ((!it.pg && !discOldSuspect) || trusted) {
          if (kind === 'price') it.priceOk = 1; else it.discountOk = 1;
          resolved++;
        }
      });
    });
    return resolved;
  }

  /* V.353: خطة قراءة الأرقام بالـOCR — شيت دلة (٣٤ صفحة) وقف دقيقتين عند
     «بيقرا أرقام صفحة 34» لأن الـOCR كان بيشتغل على ٤١٨ صف مشكوك (خانتين
     لكل صف) بالتسلسل ومن غير تقدم ولا مهلة، وقبل كشف قلب الشيت أصلًا.
     القاعدة: شيت ثبت قلبه ما يتعملوش OCR (سؤال الإصلاح الكلي بيحسم)،
     وعدد كبير من المشكوك معناه عيب ملف مش خلايا — بنسيبهم للمراجعة/الفحص
     بدل ما نعلّق العميل دقايق. الـOCR للعدد الصغير بس. */
  function ocrPlan(needCount, flipped) {
    if (!needCount) return { run: false, why: 'none' };
    if (flipped) return { run: false, why: 'flipped' };
    if (needCount > 80) return { run: false, why: 'too-many' };
    return { run: true, why: 'ok' };
  }

  /* V.339: نقرا الرقم من الصفحة المرسومة نفسها (OCR محلي) بدل طبقة النص */
  function fixNumbersFromPage(file, items) {
    try {
      /* V.341: الخصم لازم ٠–١٠٠ — لو المخزّن بره المدى والقلب جواه، ناخد القلب من غير OCR */
      (items || []).forEach(function (it) {
        if (it.discount != null && (it.discount > 100 || it.discount < 0) &&
            it.discountSwap != null && it.discountSwap >= 0 && it.discountSwap <= 100) {
          it.discount = it.discountSwap;
          it.discountFixed = 1;
        }
      });
      /* V.341: نحسم بالأدلة الأول عشان الـOCR يشتغل بس على اللي لسه مشكوك فعلًا */
      try { resolveDecimalDoubts(items); } catch (e) { void 0; }
      if (!file || P.detectFormat(file.name) !== 'pdf' || !P.renderCells) return Promise.resolve(0);
      var need = (items || []).filter(function (x) {
        return x.pg && x.cellX &&
          (!!P.ambiguousCandidateOf(x, 'price') || !!P.ambiguousCandidateOf(x, 'discount'));
      });
      if (!need.length) return Promise.resolve(0);
      /* V.353: كشف القلب قبل الـOCR — إصلاح الشيت الكلي أسرع وأدق من ٤٠٠ قراءة */
      var plan = ocrPlan(need.length, flippedSheetStats(items).flipped);
      if (!plan.run) return Promise.resolve(0);
      setBusyStage('بيقرا أرقام ' + fmtInt(need.length) + ' صف من الصفحة…', 38);
      return P.renderCells(file, need, function (m) { setBusyStage(m, 38); }).then(function (cells) {
        return loadTesseract().then(function (T) {
          var fixed = 0;
          var chain = Promise.resolve();
          /* V.353: تقدم لكل صف + مهلة لكل قراءة وميزانية كلية — مفيش تعليق صامت */
          var ocrStart = Date.now();
          var doneRows = 0;
          need.forEach(function (it, i) {
            var c = (cells || [])[i];
            if (!c) return;
            chain = chain.then(function () {
              if (Date.now() - ocrStart > 45000) return null;   /* V.353: الباقي يفضل مراجعة */
              doneRows++;
              setBusyStage('بيتحقق من أرقام صف ' + fmtInt(doneRows) + ' من ' + fmtInt(need.length) + '…',
                38 + (doneRows / need.length) * 4);
              function readOne(url) {
                if (!url) return Promise.resolve(null);
                var rec = T.recognize(url, 'eng', {
                  tessedit_char_whitelist: '0123456789.'
                });
                /* V.353: مهلة ٨ ثواني للخانة — قراءة معلقة ما توقفش الرفع كله */
                var timed = Promise.race([rec, new Promise(function (res) {
                  setTimeout(function () { res(null); }, 8000);
                })]);
                return timed.then(function (r) {
                  if (!r) return null;
                  var txt = String((r && r.data && r.data.text) || '').replace(/[^0-9.]/g, '');
                  var m = txt.match(/[0-9]+(?:\.[0-9]+)?/);
                  return m ? m[0] : null;
                }).catch(function () { return null; });
              }
              return readOne(c.price).then(function (pv) {
                return readOne(c.disc).then(function (dv) {
                  /* V.339: القيمة من الصفحة بتتستخدم للتحقق بس — مفيش تصليح تلقائي.
                     لو الاتنين متفقين نشيل علامة الشك، ولو مختلفين الصف يفضل «محتاج مراجعة». */
                  /* V.358: OCR بيحكم بس بمطابقة حرفية لمرشّح واحد من
                     المرشّحين (المخزن/قلب الخام/المزروع) — أي قراءة تانية
                     ما تحسمش والقيمة تفضل «راجع» من غير اختيار صامت. */
                  function ocrJudge(kind, txt) {
                    if (txt === null) return;
                    var val = parseFloat(txt);
                    var cur = it[kind];
                    var cand = P.flipCandidateOf(it, kind);
                    var cands = cand ? [cand.to, cand.planted, cand.alt]
                      .filter(function (x) { return x !== null && x !== undefined; }) : [];
                    if (isFinite(val) && cur !== null && Math.abs(val - cur) < 0.001) {
                      if (kind === 'price') it.priceOk = 1; else it.discountOk = 1;
                      fixed++;
                      return;
                    }
                    for (var ci = 0; ci < cands.length; ci++) {
                      if (isFinite(val) && Math.abs(val - cands[ci]) < 0.001) {
                        it[kind] = cands[ci];
                        if (kind === 'price') it.priceFixed = 1; else it.discountFixed = 1;
                        fixed++;
                        return;
                      }
                    }
                    if (kind === 'price') it.priceDoubt = 1; else it.discountDoubt = 1;
                  }
                  ocrJudge('price', pv);
                  ocrJudge('discount', dv);
                  return null;
                });
              });
            });
          });
          return chain.then(function () { return fixed; });
        }).catch(function () { return 0; });
      }).catch(function () { return 0; });
    } catch (e) { return Promise.resolve(0); }
  }

  /* V.338: قصاصة صورة لكل صف محتاج مراجعة — PDF بس، وبترجع بهدوء لو فشلت */
  function makeCrops(file, items) {
    try {
      if (!file || P.detectFormat(file.name) !== 'pdf' || !P.renderCrops) return Promise.resolve(0);
      /* V.353: سقف للقصاصات — ٥٥٤ قصاصة في شيت واحد كانت بتعلّق الحفظ */
      var need = (items || []).filter(function (x) { return x.needsReview && x.pg && x.bbox; }).slice(0, 300);
      if (!need.length) return Promise.resolve(0);
      setBusyStage('بيقص صور الصفوف اللي محتاجة مراجعة…', 42);
      return P.renderCrops(file, need, function (msg) { setBusyStage(msg, 42); }).then(function (arr) {
        var n = 0;
        (arr || []).forEach(function (u, i) { if (u && need[i]) { need[i].crop = u; n++; } });
        return n;
      }).catch(function () { return 0; });
    } catch (e) { return Promise.resolve(0); }
  }

  /* V.357: صف من غير سعر وخصم معًا مش صنف يتباع ولا يطلب — شظايا اسم
     ملفوفة على سطرين وعناوين أقسام («# قرص»، «والرقبه ٥٠ مل»، «للقشره»
     في شيت آسيا الحقيقي: ٦ من ١٠ مراجعة). قاعدة زياد من V.306: من غير
     سعر وخصم = مش صنف. بيتحذف قبل الحفظ ويتعدّ في المرفوض، والصف اللي
     فيه فلوس واسم ناقص يفضل مراجعة زي ما هو (الفلوس ممكن تبقى غلط). */
  function dropNoMoneyItems(items) {
    var out = [], dropped = 0;
    (items || []).forEach(function (it) {
      if ((it.price === null || it.price === undefined) &&
          (it.discount === null || it.discount === undefined)) { dropped++; return; }
      out.push(it);
    });
    return { items: out, dropped: dropped };
  }

  function saveDraft(whName, file, built, hash, readMs, dates) {
    /* V.299: نشيل سطور الرأس/التذييل من أي مسار قبل الحفظ */
    try {
      /* V.335: سطر الاسم اللي اتقطع — نضمّه للصنف اللي قبله بدل ما يبقى صف لوحده */
      try {
        var src = built.items || [];
        var joined = [];
        var mergedN = 0;
        src.forEach(function (it) {
          var why = P.junkReason(it.name, it.price, it.discount);
          if (why === 'كلمة شكل بس' && joined.length) {
            var prev = joined[joined.length - 1];
            var add = String(it.name || '').trim();
            if (add) {
              prev.name = (String(prev.name || '') + ' ' + add).replace(/\s+/g, ' ').trim();
              mergedN++;
              return;
            }
          }
          joined.push(it);
        });
        built.items = joined;
        built.mergedRows = mergedN;
      } catch (e) { void 0; }
      try { fixCompositeSwaps(built.items); } catch (e) { void 0; }
      /* V.361: شظايا الاسم («ي» / «جم 60» / «صنف جديد» / شكل بس / أرقام
         بس) بتتجاهل تلقائيًا قبل الحفظ حتى لو معاها سعر وخصم — دي مش
         أصناف ومش شغلانة الصيدلي يراجعها. بتتعدّ في المتجاهل بتصنيفها
         وتظهر في «اعرضهم» بقصاصتها وزرار «رجّعه» لو طلعت صنف بجد.
         والصف من غير سعر وخصم (V.357) بيروح المتجاهل هو كمان بتصنيفه
         (شركة/تليفون/مواعيد/طابع زمني/غيره) بدل ما يضيع ساكت. */
      var ignored = [];
      var kept = [];
      var FRAG = { 'كلمة شكل بس': 1, 'أرقام بس': 1, 'مش اسم صنف': 1, 'اسم قصير أو مقطوع': 1 };
      built.items.forEach(function (it) {
        var why = P.junkReason(it.name, it.price, it.discount);
        var noMoney = (it.price === null || it.price === undefined) &&
          (it.discount === null || it.discount === undefined);
        if (FRAG[why] || noMoney) {
          var w2 = FRAG[why] ? why : 'من غير سعر وخصم';
          ignored.push({
            name: it.name || '', price: it.price, discount: it.discount,
            why: w2, category: P.ignoredCategoryOf ? P.ignoredCategoryOf(it.name, w2) : 'غيره',
            pg: it.pg || null, bbox: it.bbox || null, cellX: it.cellX || null,
            crop: '', needsReview: 1
          });
          return;
        }
        kept.push(it);
      });
      built.items = kept;
      built.rejectedRows = ignored.length;
      /* سطور الفوتر اللي اتشالت وقت القراءة بتدخل نفس قائمة المتجاهل */
      (built.footerRows || []).forEach(function (x) {
        ignored.push({
          name: x.name || '', price: x.price, discount: x.discount,
          why: x.why || 'سطر مش صنف',
          category: x.category || (P.ignoredCategoryOf ? P.ignoredCategoryOf(x.name, x.why) : 'غيره'),
          pg: x.pg || null, bbox: x.bbox || null, cellX: x.cellX || null,
          crop: '', needsReview: 1
        });
      });
      built.ignoredRows = ignored;
      built.ignoredCats = {};
      ignored.forEach(function (x) {
        built.ignoredCats[x.category] = (built.ignoredCats[x.category] || 0) + 1;
      });
      built.flagged = built.items.filter(function (x) { return x.needsReview; }).length;
    } catch (e) {}
    var wh = {
      id: uid(),
      name: whName,
      rejectedRows: built.rejectedRows || 0,
      fileName: file.name,
      format: P.detectFormat(file.name),
      hash: hash,
      offerFrom: (dates && dates.from) || null,
      offerTo: (dates && dates.to) || null,
      offerState: 'auto',
      createdAt: Date.now(),
      status: 'saved',
      rowCount: built.items.length,
      mergedRows: built.mergedRows || 0,
      reviewCount: built.flagged,
      /* V.361: المتجاهل كله (فوتر + شظايا + من غير سعر وخصم) بعدّاده
         وتصنيفاته، وبيانات أول ٣٠٠ سطر للعرض والاسترجاع بقصاصاتهم */
      footerIgnored: (built.ignoredRows || []).length,
      footerNames: (built.ignoredRows || []).slice(0, 60).map(function (x) { return x.name; }),
      ignoredRows: (built.ignoredRows || []).slice(0, 300),
      ignoredCats: built.ignoredCats || {},
      /* V.352: نسخة القيم قبل إصلاح قلب الأرقام — عشان التراجع من شاشة الفحص */
      flipBackup: built.flipBackup || null,
      flipFixed: built.flipFixed || 0,
      /* V.355: تفصيل الإصلاح الصامت لملحوظة المراجعة والفحص */
      flipFixedDisc: built.flipFixedDisc || 0,
      flipFixedPrice: built.flipFixedPrice || 0,
      flipFixedNames: built.flipFixedNames || 0,
      flipAuto: built.flipAuto || 0,
      flipLeft: built.flipLeft || 0,
      /* V.358: ختم نسخة القارئ — شيت من غير ختم أو بختم أقدم يتعلم
         «أعد الرفع» في قائمة المخازن لأن أرقامه العشرية ممكن تكون غلط */
      readerVer: P.READER_VER || 2,
      readMs: readMs,
      headerFound: built.headerFound
    };
    var t0 = performance.now();
    built.items = dedupeItems(built.items);
    wh.rowCount = built.items.length;
    return pickTargetWarehouse(whName, built.items.length).then(function (pick) {
      if (!pick || pick.mode === 'cancel') { hideBusy(); return { stopped: true }; }
      if (pick.mode === 'replace' && pick.target) {
        wh.id = pick.target.id;
        wh.createdAt = pick.target.createdAt;
        return DB.clearItems(wh.id).then(function () { return { stopped: false }; });
      }
      return { stopped: false };
    }).then(function (st) {
      if (st && st.stopped) return { stopped: true };
      return applyNameMemory(wh.id, built.items).then(function (nmFixed) {
        if (nmFixed) { try { refreshNumFlags(built.items); } catch (e) {} }
        /* V.361: قصاصات للمتجاهل كمان عشان «اعرضهم» يوري الخلية مكبّرة —
           الشظايا وصفوف المراجعة الأول، وفوتر الصفحات بعدهم عشان سقف
           القصاصات ما ياكلش قصاصات المراجعة */
        var fragIgnored = (wh.ignoredRows || []).filter(function (x) { return x.category === 'شظية اسم'; });
        var otherIgnored = (wh.ignoredRows || []).filter(function (x) { return x.category !== 'شظية اسم'; });
        return makeCrops(file, fragIgnored.concat(built.items).concat(otherIgnored));
      }).then(function () {
        return DB.importItems(wh.id, built.items, function (done, total) {
          setBusyStage('بيحفظ ' + fmtInt(done) + ' من ' + fmtInt(total) + ' صنف…', 45 + (done / total) * 50);
        });
      }).then(function () { return { stopped: false }; });
    }).then(function (st2) {
      if (st2 && st2.stopped) return null;
      wh.writeMs = Math.round(performance.now() - t0);
      // بنتعلم أسماء عربي و انجليزي من الشيت ده قبل الحفظ
      return learnFromItems(built.items).catch(function () { return 0; }).then(function () {
        return DB.putWarehouse(wh);
      });
    }).then(function (done) {
      if (done === null) return null;
      hideBusy();
      state.lastImport = { readMs: readMs, writeMs: wh.writeMs, rows: built.items.length, flagged: built.flagged };
      go('review', { wid: wh.id });
    });
  }

  /* ---------- المراجعة ---------- */
  function computeFlag(name, discount, price) {
    var flags = [];
    if (discount === null || discount === undefined) flags.push('الخصم مش واضح');
    if (price === null || price === undefined) flags.push('السعر ناقص');
    var t = (name || '').trim();
    if (!t || t.length <= 3 || /[.\-_/\\…]$/.test(t)) flags.push('الاسم مقطوع');
    return { needsReview: flags.length ? 1 : 0, flag: flags.join(' · ') };
  }

  function renderReview(wid) {
    setTopChip('');
    var r = state.review;
    r.wid = wid;
    r.tab = 'review';
    r.fromSeq = 0;
    r.done = false;
    r.busy = false;
    r.loading = false;
    main.innerHTML = '<p class="muted">بيفتح الشيت…</p>';

    DB.getWarehouse(wid).then(function (wh) {
      if (!wh) throw new Error('الشيت مش موجود في التخزين. يمكن اتمسح.');
      r.wh = wh;
      return Promise.all([DB.countItems(wid, false), DB.countItems(wid, true)]).then(function (c) {
        r.counts.all = c[0];
        r.counts.review = c[1];
        if (r.counts.review === 0) r.tab = 'all';
        return DB.pageItems(wid, { fromSeq: 0, limit: 100000 }).then(function (rows) {
          /* V.344: تقسيم عدّ المراجعة لثلاث خانات + كشف سطور الفوتر المحفوظة */
          var junk = 0, noMoney = 0, numDoubt = 0, footSaved = [];
          (rows || []).forEach(function (it) {
            if (!it.needsReview) return;
            var isFoot = !!(P.footerReason && P.footerReason(it.name));
            if (isFoot) { junk++; footSaved.push(it); }
            else if ((it.price === null || it.price === undefined) && (it.discount === null || it.discount === undefined)) noMoney++;
            if (/فاصلة|عشري/.test(String(it.flag || ''))) numDoubt++;
          });
          r.counts.junk = junk;
          r.counts.noMoney = noMoney;
          r.counts.numDoubt = numDoubt;
          r.footSaved = footSaved;
          return null;
        }).catch(function () { return null; });
      }).then(function () {
        paintReview();
      });
    }).catch(function (e) {
      reportFailure('فتح الشيت', e);
      go('home');
    });
  }

  /* V.361: سطور المتجاهل المحفوظة مع الشيت — الشيتات القديمة عندها
     أسماء بس، فبنركّب منها سطور بتصنيفها على الطاير */
  function ignoredRowsOf(wh) {
    if (wh && wh.ignoredRows && wh.ignoredRows.length) return wh.ignoredRows;
    return ((wh && wh.footerNames) || []).map(function (n) {
      return { name: n, price: null, discount: null, why: 'سطر مش صنف',
        category: P.ignoredCategoryOf ? P.ignoredCategoryOf(n, '') : 'غيره', crop: '' };
    });
  }
  function ignoredCatsText(wh) {
    var cats = (wh && wh.ignoredCats) || {};
    if (!Object.keys(cats).length) {
      ignoredRowsOf(wh).forEach(function (x) {
        var c = x.category || 'غيره';
        cats[c] = (cats[c] || 0) + 1;
      });
    }
    return Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; })
      .map(function (c) { return c + ' ' + fmtInt(cats[c]); }).join(' · ');
  }

  /* V.361: «رجّعه» — السطر المتجاهل يرجع صنف محتاج مراجعة في الشيت */
  function restoreIgnored(idx, btn) {
    var r = state.review;
    var wh = r && r.wh;
    if (!wh) return;
    var rows = ignoredRowsOf(wh);
    var x = rows[idx];
    if (!x) return;
    if (btn) btn.disabled = true;
    DB.pageItems(wh.id, { fromSeq: 0, limit: 100000 }).then(function (items) {
      var maxSeq = -1;
      (items || []).forEach(function (it) { if (it.seq > maxSeq) maxSeq = it.seq; });
      return DB.appendItems(wh.id, [{
        name: x.name || '', price: x.price, discount: x.discount,
        oldPrice: null, oldDiscount: null, code: '',
        needsReview: 1, flag: 'رجّعته من المتجاهل', crop: x.crop || ''
      }], maxSeq + 1);
    }).then(function () {
      rows.splice(idx, 1);
      wh.ignoredRows = rows;
      wh.footerNames = rows.slice(0, 60).map(function (y) { return y.name; });
      wh.footerIgnored = Math.max(0, (wh.footerIgnored || 0) - 1);
      if (wh.ignoredCats && x.category && wh.ignoredCats[x.category])
        wh.ignoredCats[x.category]--;
      wh.rowCount = (wh.rowCount || 0) + 1;
      wh.reviewCount = (wh.reviewCount || 0) + 1;
      state.searchCorpus = null;
      return DB.putWarehouse(wh);
    }).then(function () {
      toast('رجع صنف مراجعة: ' + (x.name || ''));
      renderReview(wh.id);
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      reportFailure('استرجاع السطر المتجاهل', e);
    });
  }

  function paintReview() {
    var r = state.review;
    var wh = r.wh;
    setTopChip(wh.name, fmtInt(wh.rowCount) + ' صنف');
    var isDraft = wh.status === 'draft';
    main.innerHTML =
      '<h1>' + esc(wh.name) + '</h1>' +
      '<p class="sub">راجع القراءة قبل الحفظ. أي صف مش واضح هتلاقيه في تاب «محتاج مراجعة» — تقدر تعدّل الاسم أو الخصم أو السعر، أو تمسح الصف.</p>' +
      '<div class="tabs" role="tablist">' +
      '<button class="tab' + (r.tab === 'review' ? ' on' : '') + '" data-tab="review" role="tab">محتاج مراجعة <span class="n" id="n-review">(' + fmtInt(r.counts.review) + ')</span></button>' +
      '<button class="tab' + (r.tab === 'all' ? ' on' : '') + '" data-tab="all" role="tab">كل الأصناف <span class="n" id="n-all">(' + fmtInt(r.counts.all) + ')</span></button>' +
      '</div>' +
      '<div class="note" id="read-note"></div>' +
      /* V.361: المتجاهل مصنّف (شركة/تليفون/مواعيد/طابع زمني/شظية اسم/غيره) */
      (wh.footerIgnored ? '<div class="note footer-note" id="footer-note">اتجاهلنا ' + fmtInt(wh.footerIgnored) + ' سطر مش أصناف' +
        (ignoredCatsText(wh) ? ' (' + esc(ignoredCatsText(wh)) + ')' : '') +
        ' · <button class="link" id="show-footer">اعرضهم</button><div id="footer-list" hidden></div></div>' : '') +
      '<div class="rv-split" id="rv-split"></div>' +
      '<button class="btn soft small" id="approve-safe" hidden>قبول الكل المطمئن</button>' +
      '<div class="rv-list" id="rv-list"></div>' +
      '<div class="sentinel" id="sentinel"></div>' +
      '<div class="loading-line" id="load-line"></div>' +
      '<button class="btn soft small" id="more-btn" hidden>زوّد صفوف</button>' +
      '<button class="btn save-bar" id="save-btn">' + (isDraft ? 'حفظ الشيت' : 'تم الحفظ — ارجع للمخازن') + '</button>';

    var split = document.getElementById('rv-split');
    if (split) {
      var bits = [];
      if (r.counts.junk) bits.push('مش أصناف (' + fmtInt(r.counts.junk) + ')');
      if (r.counts.noMoney) bits.push('ناقص سعر/خصم (' + fmtInt(r.counts.noMoney) + ')');
      if (r.counts.numDoubt) bits.push('أرقام غير مؤكدة (' + fmtInt(r.counts.numDoubt) + ')');
      split.innerHTML = bits.map(function (b) { return '<span class="chip-split">' + esc(b) + '</span>'; }).join('') +
        ((r.footSaved && r.footSaved.length) ? ' <button class="link" id="clean-foot">شيل ' + fmtInt(r.footSaved.length) + ' سطر شكله فوتر من الشيت ده</button>' : '');
      var cf = document.getElementById('clean-foot');
      if (cf) cf.addEventListener('click', function () { cleanSavedFooter(); });
    }
    /* V.355: ملحوظة صغيرة غير معطلة عن إصلاح قلب الأرقام التلقائي،
       والتراجع متاح من شاشة فحص الشيتات بالنسخة الاحتياطية المحفوظة. */
    if (wh.flipFixed) {
      var flipNote = document.createElement('div');
      flipNote.className = 'note';
      flipNote.textContent = (wh.flipFixedDisc || wh.flipFixedPrice)
        ? 'اتصلح قلب الأرقام العشرية تلقائياً (' + fmtInt(wh.flipFixedDisc || 0) + ' خصم و' +
          fmtInt(wh.flipFixedPrice || 0) + ' سعر' +
          (wh.flipFixedNames ? ' و' + fmtInt(wh.flipFixedNames) + ' اسم' : '') +
          '). التراجع من «فحص الشيتات».'
        : 'اتصلح قلب الأرقام العشرية تلقائياً (' + fmtInt(wh.flipFixed) + ' رقم). التراجع من «فحص الشيتات».';
      var rvListFlip = document.getElementById('rv-list');
      if (rvListFlip && rvListFlip.parentNode) rvListFlip.parentNode.insertBefore(flipNote, rvListFlip);
    }
    /* V.351: بعد رفع الشيت التطبيق يفحص نفسه ويعرض الملحوظات على طول */
    var auditNote = document.createElement('div');
    auditNote.className = 'note';
    auditNote.innerHTML = 'بيفحص الشيتات…';
    var rvList0 = document.getElementById('rv-list');
    if (rvList0 && rvList0.parentNode) rvList0.parentNode.insertBefore(auditNote, rvList0);
    runAudit().then(function (res) {
      if (!auditNote.parentNode) return;
      auditNote.innerHTML = res.counts.total
        ? 'فحص الشيتات: ' + fmtInt(res.counts.total) + ' ملحوظة (' +
          fmtInt(res.counts.suspect) + ' خصم مشكوك · ' + fmtInt(res.counts.split) + ' صفين شبه بعض · ' +
          fmtInt(res.counts.far) + ' خصم مختلف) · <button class="link" id="rv-audit">اعرض الفحص</button>'
        : 'فحص الشيتات: مفيش ملحوظات.';
      var rb = document.getElementById('rv-audit');
      if (rb) rb.addEventListener('click', function () { go('audit'); });
    }).catch(function () { if (auditNote.parentNode) auditNote.textContent = ''; });
    /* V.361: سطر «اتقرى في X م.ث» اتشال — مالوش لازمة عند الصيدلي */
    var note = document.getElementById('read-note');
    if (note) note.textContent = 'بيترسم ' + PAGE_SIZE + ' صف كل مرة وانت بتنزل — الباقي بيتقري من التخزين وقت الحاجة.';

    main.querySelectorAll('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
    });

    document.getElementById('save-btn').addEventListener('click', function () {
      if (isDraft) saveWarehouse(); else go('warehouses');
    });

    document.getElementById('more-btn').addEventListener('click', function () { loadMore(false); });
    var showF = document.getElementById('show-footer');
    if (showF) showF.addEventListener('click', function () {
      var box = document.getElementById('footer-list');
      if (!box) return;
      if (!box.hidden) { box.hidden = true; showF.textContent = 'اعرضهم'; return; }
      box.hidden = false;
      showF.textContent = 'اخفيهم';
      /* V.361: كل سطر متجاهل باسمه وسعره وخصمه وقصاصة خليته مكبّرة
         وتصنيفه، وزرار «رجّعه» يرجّعه صنف مراجعة */
      var rows = ignoredRowsOf(wh);
      box.innerHTML = rows.map(function (x, i) {
        return '<div class="foot-item">' +
          (x.crop ? '<img class="rv-crop" alt="قصاصة الخلية من الشيت" src="' + esc(x.crop) + '">' : '') +
          '<div class="foot-line"><span class="foot-cat">' + esc(x.category || 'غيره') + '</span>' +
          esc(x.name || '—') + '</div>' +
          '<div class="foot-meta">خصم ' + esc(fmtPct(x.discount)) + ' · سعر ' + esc(fmtPrice(x.price)) +
          (x.why ? ' · ' + esc(x.why) : '') + '</div>' +
          '<button class="btn soft small foot-restore" data-restore="' + i + '">رجّعه</button>' +
          '</div>';
      }).join('') || '<div class="foot-line">—</div>';
      box.querySelectorAll('[data-restore]').forEach(function (b) {
        b.addEventListener('click', function () {
          restoreIgnored(Number(b.getAttribute('data-restore')), b);
        });
      });
    });
    var apSafe = document.getElementById('approve-safe');
    if (apSafe) apSafe.addEventListener('click', function () { approveAllConfident(apSafe); });

    // لما الصفوف تخلص، بنفصل المراقب
    if (r.io) { r.io.disconnect(); r.io = null; }
    loadMore(true).then(function () { observeSentinel(); });
  }

  function switchTab(tab) {
    var r = state.review;
    if (r.tab === tab) return;
    r.tab = tab;
    main.querySelectorAll('[data-tab]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === tab);
    });
    if (r.io) { r.io.disconnect(); r.io = null; }
    loadMore(true);
  }

  function loadMore(reset) {
    var r = state.review;
    if (!r.wid) return;
    if (reset) {
      r.fromSeq = 0;
      r.done = false;
      var list = document.getElementById('rv-list');
      if (list) list.innerHTML = '';
    }
    if (r.loading || r.done) return Promise.resolve();
    r.loading = true;
    var line = document.getElementById('load-line');
    if (line) line.textContent = 'بيجيب الصفوف…';

    return DB.pageItems(r.wid, { reviewOnly: r.tab === 'review', fromSeq: r.fromSeq, limit: PAGE_SIZE })
      .then(function (rows) {
        r.loading = false;
        var list = document.getElementById('rv-list');
        if (!list) return;
        if (!rows.length && r.fromSeq === 0) {
          list.innerHTML = '<div class="empty">' + (r.tab === 'review'
            ? 'مفيش صفوف محتاجة مراجعة — كل الصفوف اتقريت واضحة.'
            : 'مفيش أصناف في الشيت ده.') + '</div>';
          if (line) line.textContent = '';
          r.done = true;
          return;
        }
        var frag = document.createDocumentFragment();
        rows.forEach(function (it) {
          var row = buildRow(it);
          frag.appendChild(row);
        });
        list.appendChild(frag);
        r.fromSeq = rows[rows.length - 1].seq + 1;
        var moreBtn = document.getElementById('more-btn');
        if (rows.length < PAGE_SIZE) {
          r.done = true;
          /* V.361: صياغة واضحة — صفوف المراجعة من إجمالي أصناف الشيت */
          if (line) line.textContent = r.tab === 'review'
            ? 'خلصت صفوف المراجعة (' + fmtInt(r.counts.review) + ' صف من ' + fmtInt(r.counts.all) + ' صنف في الشيت)'
            : 'خلصت الصفوف (' + fmtInt(r.counts.all) + ' صف من ' + fmtInt(r.counts.all) + ' صنف في الشيت)';
          if (moreBtn) moreBtn.hidden = true;
          if (r.io) { r.io.disconnect(); r.io = null; }
          if (scrollHandler) { window.removeEventListener('scroll', scrollHandler); scrollHandler = null; }
        } else {
          if (line) line.textContent = 'بيترسم ' + PAGE_SIZE + ' صف كل مرة — كمّل نزول.';
          if (moreBtn) moreBtn.hidden = false;
          observeSentinel();
        }
      })
      .catch(function (e) {
        r.loading = false;
        if (line) line.textContent = '';
        reportFailure('قراءة صفوف الشيت', e);
      });
  }

  /* بيلاحظ لما المستخدم يوصل لآخر الصفوف المحمّلة ويجيب الدفعة اللي بعدها.
     بنستنى سكرول الشاشة (أبسط وأضمن من IntersectionObserver) + فيه زرار «زوّد صفوف» كخطة تانية. */
  var scrollHandler = null;
  function observeSentinel() {
    var r = state.review;
    if (r.done || typeof window === 'undefined') return;
    if (scrollHandler) window.removeEventListener('scroll', scrollHandler);
    scrollHandler = function () {
      if (state.view !== 'review') return;
      var doc = document.documentElement;
      var nearBottom = (window.innerHeight + window.pageYOffset) >= (doc.scrollHeight - 700);
      if (nearBottom) loadMore(false);
    };
    window.addEventListener('scroll', scrollHandler, { passive: true });
  }

  /* ===== V.292: لمسة واحدة — كل التراكيز المتاحة لنفس الاسم ===== */
  var FORM_AR = {
    tab: 'أقراص', cap: 'كبسول', syr: 'شراب', supp: 'لبوس', amp: 'امبول', vial: 'فيال',
    drop: 'قطرة', oint: 'مرهم', cream: 'كريم', gel: 'جل', eff: 'فوار', spray: 'بخاخ'
  };
  var CONC_RE = /[0-9]+(?:[.][0-9]+)?\s*(?:%|ملجم|مجم|مج|جرام|جم|مل|mcg|mg|ml|gm|g)/;

  /* كل التركيزات اللي موجودة فعلاً لنفس الاسم في كل الشيتات */
  function concVariants(name) {
    var sig = P.signatureOf(name) || {};
    var core = String(sig.core || '').trim();
    if (!core) return Promise.resolve([]);
    return loadSearchCorpus().then(function (corpus) {
      var byKey = {};
      (corpus || []).forEach(function (c) {
        var raw = String(c.raw || c.n || '');
        if (!raw) return;
        var s2 = P.signatureOf(raw) || {};
        if (String(s2.core || '').trim() !== core) return;
        var a = P.attrsOf(raw);
        if (!a.conc) return;
        var m = raw.match(CONC_RE);
        if (!m) return;
        var disp = m[0].replace(/\s+/g, ' ').trim();
        var key = disp.replace(/\s+/g, '') + '|' + (a.form || '');
        if (!byKey[key]) {
          byKey[key] = { conc: a.conc, form: a.form || '', disp: disp, count: 0 };
        }
        byKey[key].count++;
      });
      var curDisp = (String(name).match(CONC_RE) || [''])[0].replace(/\s+/g, ' ').trim();
      var cur = P.attrsOf(name);
      var out = Object.keys(byKey).map(function (k) { return byKey[k]; });
      var formsSeen = {};
      out.forEach(function (v) { if (v.form) formsSeen[v.form] = 1; });
      var manyForms = Object.keys(formsSeen).length > 1;
      out.forEach(function (v) {
        v.current = (v.disp.replace(/\s+/g, '') === curDisp.replace(/\s+/g, '') && (v.form || '') === (cur.form || ''));
        v.label = v.disp + (manyForms && v.form && FORM_AR[v.form] ? ' · ' + FORM_AR[v.form] : '');
      });
      out.sort(function (x, y) {
        if (x.current !== y.current) return x.current ? -1 : 1;
        return y.count - x.count;
      });
      return out;
    }).catch(function () { return []; });
  }

  function openVariants(it, row) {
    var box = row.querySelector('.rv-vars');
    if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<div class="rv-vars-h">بيدور على التركيزات…</div>';
    concVariants(it.name).then(function (vars) {
      if (!vars.length) {
        box.innerHTML = '<div class="rv-vars-h">مفيش تراكيز تانية لنفس الاسم في الشيتات — عدّل الاسم بنفسك.</div>';
        return;
      }
      box.innerHTML = '<div class="rv-vars-h">اختار التركيز الصح:</div><div class="rv-chips">' +
        vars.map(function (v, i) {
          return '<button class="rv-chip' + (v.current ? ' on' : '') + '" data-var="' + i + '">' +
            esc(v.label) + '<span class="c">' + fmtInt(v.count) + '</span></button>';
        }).join('') + '</div>';
      box.querySelectorAll('[data-var]').forEach(function (b) {
        b.addEventListener('click', function () {
          var v = vars[Number(b.getAttribute('data-var'))];
          if (!v) return;
          if (v.current) { box.hidden = true; return; }
          applyConcVariant(it, v);
        });
      });
    }).catch(function () {
      box.innerHTML = '<div class="rv-vars-h">مقدرتش أجيب التركيزات — جرّب تاني.</div>';
    });
  }

  /* بيبني الاسم الجديد بالتركيز المختار (دالة صافية عشان تتختبر لوحدها) */
  function concNameFor(raw, disp) {
    raw = String(raw || '');
    disp = String(disp || '').trim();
    if (!raw || !disp) return '';
    var newName;
    if (CONC_RE.test(raw)) {
      newName = raw.replace(CONC_RE, disp);
    } else {
      var words = raw.split(/\s+/).filter(function (x) { return !!x; });
      var coreN = String((P.signatureOf(raw) || {}).core || '').trim().split(/\s+/).filter(function (x) { return !!x; }).length;
      if (!coreN || coreN > words.length) coreN = words.length;
      words.splice(coreN, 0, disp);
      newName = words.join(' ');
    }
    return newName.replace(/\s+/g, ' ').trim();
  }

  /* بيحط التركيز المختار في اسم الصنف ويحفظه ويعتمده */
  function applyConcVariant(it, v) {
    var newName = concNameFor(it.name, v.disp);
    if (!newName) return;
    var updated = {
      id: it.id, wid: it.wid, seq: it.seq, name: newName, price: it.price, discount: it.discount,
      oldPrice: it.oldPrice, oldDiscount: it.oldDiscount, needsReview: 0, flag: '',
      code: it.code || '', crop: it.crop || ''
    };
    DB.updateItem(updated).then(function () {
      it.name = newName; it.needsReview = 0; it.flag = '';
      dropReviewRow(it);
      toast('اتحدد التركيز: ' + v.disp);
    }).catch(function (e) { reportFailure('تحديد التركيز', e); });
  }

  function buildRow(it) {
    var div = document.createElement('div');
    div.className = 'rv-row' + (it.needsReview ? ' bad' : '');
    div.setAttribute('data-id', String(it.id));
    div.innerHTML =
      '<div class="rv-i">' + (it.seq + 1) + '</div>' +
      '<div class="rv-main">' +
      (it.crop ? '<img class="rv-crop" alt="قصاصة من الشيت" src="' + esc(it.crop) + '">' : '') +
      '<div class="rv-name">' + esc(it.name || '—') + '</div>' +
      '<div class="rv-meta">خصم <b>' + esc(fmtPct(it.discount)) + '</b> · سعر ' + esc(fmtPrice(it.price)) + '</div>' +
      (it.flag ? '<div class="rv-flag">' + esc(it.flag) + '</div>' : '') +
      '<div class="rv-vars" hidden></div>' +
      '</div>' +
      '<div class="rv-acts">' +
      '<button class="link" data-edit>تعديل</button>' +
      (it.needsReview ? '<button class="link ok" data-approve>تمام</button>' : '') +
      (it.needsReview ? '<button class="link" data-vars>اختار التركيز</button>' : '') +
      '</div>';
    div.querySelector('[data-edit]').addEventListener('click', function () { openItemEditor(it); });
    var ap = div.querySelector('[data-approve]');
    if (ap) ap.addEventListener('click', function () { approveItem(it, ap); });
    var vb = div.querySelector('[data-vars]');
    if (vb) vb.addEventListener('click', function () { openVariants(it, div); });
    return div;
  }

  /* V.344: شيل سطور الفوتر المحفوظة من شيت قديم — من غير رفع تاني */
  function cleanSavedFooter() {
    var r = state.review;
    var list = (r && r.footSaved) || [];
    if (!list.length) { toast('مفيش سطور فوتر محفوظة'); return; }
    var done = 0, chain = Promise.resolve();
    list.forEach(function (it) {
      chain = chain.then(function () { return DB.deleteItem(it.id).then(function () { done++; }).catch(function () {}); });
    });
    chain.then(function () {
      toast('اتشال ' + arNum(done) + ' سطر مش صنف');
      if (r && r.wh) renderReview(r.wh.id);
    });
  }

  /* V.344: سطر شكله فوتر أو من غير سعر وخصم مايتقبلش تلقائي */
  function notSafeToApprove(it) {
    if (it.price === null || it.price === undefined) { if (it.discount === null || it.discount === undefined) return true; }
    if (P.footerReason && P.footerReason(it.name)) return true;
    return false;
  }

  /* «قبول الكل المطمئن»: بيعتمد بس الصفوف اللي مش فوتر ومعاها سعر أو خصم */
  function approveAllConfident(btn) {
    var r = state.review;
    if (!r || !r.wh) return;
    if (btn) btn.disabled = true;
    DB.pageItems(r.wh.id, { fromSeq: 0, limit: 100000 }).then(function (rows) {
      var list = (rows || []).filter(function (it) { return it.needsReview && !notSafeToApprove(it); });
      if (!list.length) { toast('مفيش صف مطمئن للقبول'); if (btn) btn.disabled = false; return; }
      var done = 0;
      var chain = Promise.resolve();
      list.forEach(function (it) {
        chain = chain.then(function () {
          return DB.updateItem({
            id: it.id, wid: it.wid, seq: it.seq, name: it.name, price: it.price, discount: it.discount,
            oldPrice: it.oldPrice, oldDiscount: it.oldDiscount, needsReview: 0, flag: '',
            code: it.code || '', crop: it.crop || ''
          }).then(function () { done++; }).catch(function () {});
        });
      });
      return chain.then(function () {
        toast('اتقبل ' + arNum(done) + ' صف مطمئن');
        renderReview(r.wh.id);
      });
    }).catch(function (e) { reportFailure('قبول الكل', e); if (btn) btn.disabled = false; });
  }

  /* «تمام»: يعتمد الصنف زي ما هو، يحفظه، ويطلع من قايمة المراجعة على طول */
  function approveItem(it, btn) {
    if (btn) btn.disabled = true;
    var updated = {
      id: it.id, wid: it.wid, seq: it.seq, name: it.name, price: it.price, discount: it.discount,
      oldPrice: it.oldPrice, oldDiscount: it.oldDiscount,
      needsReview: 0, flag: '', code: it.code || '', crop: it.crop || ''
    };
    DB.updateItem(updated).then(function () {
      it.needsReview = 0; it.flag = '';
      dropReviewRow(it);
      toast('اتعتمد: ' + (it.name || ''));
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      reportFailure('اعتماد الصنف', e);
    });
  }

  /* بيشيل الصف من الشاشة ومن العدّاد فوراً */
  function dropReviewRow(it) {
    var row = document.querySelector('.rv-row[data-id="' + it.id + '"]');
    if (row && row.parentNode) row.parentNode.removeChild(row);
    state.review.counts.review = Math.max(0, state.review.counts.review - 1);
    updateCounts();
    var list = document.getElementById('rv-list');
    if (list && state.review.tab === 'review' && !list.querySelector('.rv-row')) {
      list.innerHTML = '<div class="empty">مفيش صفوف محتاجة مراجعة — كل الصفوف اتقريت واضحة.</div>';
    }
  }

  function openItemEditor(it) {
    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML =
      '<div class="sheet-card" role="dialog" aria-modal="true">' +
      '<div class="sheet-head"><div class="sheet-title">تعديل صنف #' + (it.seq + 1) + '</div>' +
      '<button class="sheet-close" data-close>إلغاء</button></div>' +
      '<div class="field"><span class="field-label">اسم الصنف</span>' +
      '<input class="rv-in" id="ed-name" value="' + esc(it.name || '') + '" /></div>' +
      '<div class="rv-nums">' +
      '<div class="field"><span class="field-label">الخصم %</span>' +
      '<input class="rv-in" id="ed-disc" inputmode="decimal" value="' + (it.discount === null || it.discount === undefined ? '' : it.discount) + '" /></div>' +
      '<div class="field"><span class="field-label">السعر</span>' +
      '<input class="rv-in" id="ed-price" inputmode="decimal" value="' + (it.price === null || it.price === undefined ? '' : it.price) + '" /></div>' +
      '</div>' +
      '<div class="btn-row"><button class="btn small" id="ed-save">حفظ التعديل</button>' +
      '<button class="btn small soft" id="ed-cancel">إلغاء</button></div>' +
      '<button class="btn small danger" id="ed-del">امسح الصف</button>' +
      '</div>';
    modalRoot.appendChild(wrap);
    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }

    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.hasAttribute('data-close') || e.target.id === 'ed-cancel') close();
    });

    var nameInput = document.getElementById('ed-name');
    if (nameInput) { try { nameInput.focus(); nameInput.select(); } catch (e) {} }

    document.getElementById('ed-save').addEventListener('click', function () {
      var name = document.getElementById('ed-name').value.trim();
      var discRaw = document.getElementById('ed-disc').value.trim();
      var priceRaw = document.getElementById('ed-price').value.trim();
      var disc = discRaw === '' ? null : P.toDiscount(discRaw);
      var price = priceRaw === '' ? null : P.toNumber(priceRaw);
      if (discRaw !== '' && disc === null) { toast('الخصم لازم يكون رقم من 0 لـ 100', true); return; }
      if (priceRaw !== '' && price === null) { toast('السعر لازم يكون رقم', true); return; }
      if (!name) { toast('اكتب اسم الصنف', true); return; }
      var wasReview = it.needsReview ? 1 : 0;
      /* V.343: ذاكرة أسماء — التصحيح اليدوي يتحفظ لنفس المخزن ويتطبق في الشيتات الجاية */
      try {
        if (name && it.name && P.normalize(name) !== P.normalize(it.name)) {
          DB.dictPut({
            key: 'nm:' + it.wid + ':' + P.normalize(it.name),
            arKey: P.normalize(it.name), enKey: P.normalize(name), fixed: name, wid: it.wid
          }).catch(function () {});
        }
      } catch (e) {}
      var f = computeFlag(name, disc, price);
      var updated = {
        id: it.id, wid: it.wid, seq: it.seq, name: name, price: price, discount: disc,
        oldPrice: it.oldPrice, oldDiscount: it.oldDiscount,
        needsReview: f.needsReview, flag: f.flag, code: it.code || '', crop: it.crop || ''
      };
      DB.updateItem(updated).then(function () {
        close();
        it.name = name; it.price = price; it.discount = disc;
        if (wasReview) {
          /* اتعدّل بمعرفة المستخدم: يطلع من المراجعة على طول */
          it.needsReview = 0; it.flag = '';
          DB.updateItem({
            id: it.id, wid: it.wid, seq: it.seq, name: name, price: price, discount: disc,
            oldPrice: it.oldPrice, oldDiscount: it.oldDiscount, needsReview: 0, flag: '',
            code: it.code || '', crop: it.crop || ''
          }).catch(function () {});
          dropReviewRow(it);
          toast('اتحفظ التعديل واتعتمد');
          return;
        }
        it.needsReview = f.needsReview; it.flag = f.flag;
        var row = document.querySelector('.rv-row[data-id="' + it.id + '"]');
        if (row) {
          var fresh = buildRow(it);
          row.parentNode.replaceChild(fresh, row);
        }
        if (wasReview !== f.needsReview) {
          state.review.counts.review += (f.needsReview ? 1 : -1);
          updateCounts();
        }
        toast('اتحفظ التعديل');
      }).catch(function (e) { reportFailure('حفظ التعديل', e); });
    });

    document.getElementById('ed-del').addEventListener('click', function () {
      confirmDialog('تمسح الصف ده؟', it.name || '', 'امسح', 'بلاش').then(function (yes) {
        if (!yes) return;
        DB.deleteItem(it.id).then(function () {
          close();
          var row = document.querySelector('.rv-row[data-id="' + it.id + '"]');
          if (row && row.parentNode) row.parentNode.removeChild(row);
          state.review.counts.all = Math.max(0, state.review.counts.all - 1);
          if (it.needsReview) state.review.counts.review = Math.max(0, state.review.counts.review - 1);
          updateCounts();
          toast('اتمسح الصف');
        }).catch(function (e) { reportFailure('مسح الصف', e); });
      });
    });
  }

  function updateCounts() {
    var nr = document.getElementById('n-review');
    var na = document.getElementById('n-all');
    if (nr) nr.textContent = '(' + fmtInt(state.review.counts.review) + ')';
    if (na) na.textContent = '(' + fmtInt(state.review.counts.all) + ')';
  }

  function saveWarehouse() {
    state.searchCorpus = null;
    state.bridgeIndex = null;
    state.bridgeIndexLen = 0;
    var r = state.review;
    if (!r.wh) return;
    var btn = document.getElementById('save-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'بيحفظ…'; }
    showBusy('بيحفظ الشيت…');
    DB.countItems(r.wid, false).then(function (all) {
      return DB.countItems(r.wid, true).then(function (rev) {
        r.wh.status = 'saved';
        r.wh.rowCount = all;
        r.wh.reviewCount = rev;
        r.wh.savedAt = Date.now();
        // مقارنة بالشيت السابق لنفس المخزن (تنبيه تغيّر الخصم)
        return previousSheetFor(r.wh.name, r.wh.id).then(function (prev) {
          if (!prev) return null;
          return Promise.all([allItemsOf(prev.id), allItemsOf(r.wh.id)]).then(function (both) {
            var d = diffSheets(both[0], both[1]);
            d.prevId = prev.id;
            d.prevName = prev.name;
            d.prevDate = prev.savedAt || prev.createdAt;
            r.wh.diff = d;
            return d;
          }).catch(function () { return null; });
        }).then(function () {
          return DB.putWarehouse(r.wh).then(function () {
          if (navigator.storage && navigator.storage.persist) {
            navigator.storage.persist().catch(function () { return false; });
          }
          hideBusy();
          toast('اتحفظ الشيت: ' + fmtInt(all) + ' صنف');
          var whSaved = r.wh;
          go('warehouses');
          if (whSaved.diff) setTimeout(function () { showDiff(whSaved); }, 350);
        });
        });
      });
    }).catch(function (e) {
      hideBusy();
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ الشيت'; }
      reportFailure('حفظ الشيت', e);
    });
  }

  /* ---------- المخازن المحفوظة ---------- */
  /* ---------- تواريخ العروض (العرض من / العرض لحد) ----------
     بتتخزن كتاريخ نصي 'YYYY-MM-DD' (مش timestamp) عشان اليوم يتحسب بتوقيت الجهاز،
     واليوم بيتحسب من أوله لآخره: الشيت اللي بينتهي النهاردة بيفضل شغال لحد 23:59:59.999. */
  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  function toEnDigits(s) {
    return String(s == null ? '' : s)
      .replace(/[٠-٩]/g, function (c) { return String(AR_DIGITS.indexOf(c)); })
      .replace(/[۰-۹]/g, function (c) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)); });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* 'YYYY-MM-DD' (أرقام عربي أو إنجليزي) => {y,m,d} أو null لو مش مفهوم */
  function parseDayStr(s) {
    var t = toEnDigits(s).trim();
    if (!t) return null;
    var m = t.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (!(y >= 2000 && y <= 2100) || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var chk = new Date(y, mo - 1, d);
    if (chk.getFullYear() !== y || chk.getMonth() !== mo - 1 || chk.getDate() !== d) return null;
    return { y: y, m: mo, d: d };
  }
  function dayStartMs(o) { return new Date(o.y, o.m - 1, o.d, 0, 0, 0, 0).getTime(); }
  function dayEndMs(o) { return new Date(o.y, o.m - 1, o.d, 23, 59, 59, 999).getTime(); }
  function todayStartMs() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 0, 0, 0, 0).getTime(); }
  function arDigits(s) { return String(s).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; }); }
  function fmtDay(o) { return o ? arDigits(pad2(o.d) + '/' + pad2(o.m) + '/' + o.y) : ''; }
  function dayStrOf(o) { return o ? (o.y + '-' + pad2(o.m) + '-' + pad2(o.d)) : ''; }
  /* حالة الشيت بالنسبة لتواريخ العرض */
  function offerStatus(w, nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var f = parseDayStr(w && w.offerFrom);
    var t = parseDayStr(w && w.offerTo);
    if (!f && !t) return { kind: 'none', active: true };
    if (w && w.offerState === 'force') {
      return { kind: 'forced', active: true, label: 'مفعّل يدوي' + (t ? ' — كان لحد ' + fmtDay(t) : '') };
    }
    if (f && now < dayStartMs(f)) {
      return { kind: 'future', active: false, label: 'بيبدأ يوم ' + fmtDay(f) };
    }
    if (t && now > dayEndMs(t)) {
      return { kind: 'expired', active: false, label: 'منتهي' + (t ? ' — كان لحد ' + fmtDay(t) : '') };
    }
    if (t) {
      var left = Math.round((new Date(t.y, t.m - 1, t.d).getTime() - todayStartMs()) / 86400000);
      if (left <= 0) return { kind: 'active', active: true, warn: true, daysLeft: 0, label: 'بيخلص النهاردة' };
      if (left <= 3) return { kind: 'active', active: true, warn: true, daysLeft: left, label: 'بيخلص بعد ' + arNum(left) + (left === 1 ? ' يوم' : ' أيام') };
      return { kind: 'active', active: true, daysLeft: left, label: 'لحد ' + fmtDay(t) };
    }
    return { kind: 'active', active: true, label: 'من ' + fmtDay(f) };
  }
  /* هل الشيت داخل في «خصم صنف» و«نواقصي»؟ (المنتهي واللي لسه مبدأش لأ، إلا لو اتفعّل يدوي) */
  function sheetIncluded(w) {
    if (!w) return false;
    if (w.status === 'draft' || w.__broken) return false;
    /* توافق: أي سجل متعلّم «نسخة سابقة» من نسخة سابقة من الأداة ما يدخلش المقارنة */
    if (w.superseded) return false;
    return !!offerStatus(w).active;
  }
  function offerChip(w) {
    var st = offerStatus(w);
    if (st.kind === 'none') return '';
    var cls = st.kind === 'expired' ? ' end'
      : (st.kind === 'future' ? ' wait'
      : (st.kind === 'forced' ? ' force'
      : (st.warn ? ' warn' : '')));
    return '<span class="offer-chip' + cls + '">' + esc(st.label) + '</span>';
  }
  /* مودال تعديل تواريخ العرض بعد الرفع */
  function dateDialog(title, curFrom, curTo) {
    return new Promise(function (resolve) {
      clearModals();
      var wrap = document.createElement('div');
      wrap.className = 'sheet';
      wrap.innerHTML =
        '<div class="sheet-card" role="dialog" aria-modal="true">' +
        '<div class="sheet-title">' + esc(title) + '</div>' +
        '<div class="field"><span class="field-label">العرض من</span>' +
        '<input class="input plain" type="date" id="dd-from" value="' + esc(curFrom || '') + '" /></div>' +
        '<div class="field"><span class="field-label">العرض لحد</span>' +
        '<input class="input plain" type="date" id="dd-to" value="' + esc(curTo || '') + '" /></div>' +
        '<div class="note">اختياري. لو سبتهم فاضيين الشيت بيشتغل زي الأول.</div>' +
        '<div class="btn-row">' +
        '<button class="btn" data-ok>حفظ</button>' +
        '<button class="btn soft" data-cancel>إلغاء</button>' +
        '</div></div>';
      modalRoot.appendChild(wrap);
      function done(v) { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); resolve(v); }
      wrap.addEventListener('click', function (e) {
        if (e.target.hasAttribute('data-cancel') || e.target === wrap) return done(null);
        if (!e.target.hasAttribute('data-ok')) return;
        var fe = document.getElementById('dd-from'), te = document.getElementById('dd-to');
        var fr = fe ? fe.value : '', tr = te ? te.value : '';
        var pf = fr ? parseDayStr(fr) : null, pt = tr ? parseDayStr(tr) : null;
        if (fr && !pf) { toast('تاريخ البداية مش مفهوم', true); return; }
        if (tr && !pt) { toast('تاريخ النهاية مش مفهوم', true); return; }
        if (pf && pt && dayStartMs(pf) > dayStartMs(pt)) { toast('تاريخ البداية بعد النهاية', true); return; }
        done({ from: dayStrOf(pf), to: dayStrOf(pt) });
      });
    });
  }
  /* قراءة التواريخ من خانتين في الشاشة + التحقق */
  function readDateInputs(fromId, toId) {
    var fe = document.getElementById(fromId), te = document.getElementById(toId);
    var fr = fe ? fe.value : '', tr = te ? te.value : '';
    var pf = fr ? parseDayStr(fr) : null, pt = tr ? parseDayStr(tr) : null;
    if (fr && !pf) return { error: 'تاريخ البداية مش مفهوم' };
    if (tr && !pt) return { error: 'تاريخ النهاية مش مفهوم' };
    if (pf && pt && dayStartMs(pf) > dayStartMs(pt)) return { error: 'تاريخ البداية بعد النهاية' };
    return { from: dayStrOf(pf), to: dayStrOf(pt) };
  }

  /* تحذير إن الشيت قديم: التاريخ من وقت الرفع الفعلي المسجّل، ولو مش معروف مفيش رقم */
  function staleChip(w) {
    var t = typeof w.savedAt === 'number' ? w.savedAt : (typeof w.createdAt === 'number' ? w.createdAt : null);
    if (!t || t <= 0) return '';
    var days = Math.floor((Date.now() - t) / 86400000);
    if (days < 7) return '';
    return '<span class="stale-chip">الشيت قديم: بقاله ' + fmtInt(days) + ' يوم</span>';
  }

  /* V.351: شاشة «فحص الشيتات» — التطبيق يراجع نفسه على كل الشيتات
     المحفوظة ويعرض الملحوظات ببساطة، والدوس على أي ملحوظة يفتح شيتها */
  function runAudit() {
    return DB.listWarehouses().then(function (list) {
      var saved = list.filter(function (w) { return w.status !== 'draft' && !w.__broken; });
      return Promise.all(saved.map(function (w) { return allItemsOf(w.id); })).then(function (perWh) {
        var items = [];
        perWh.forEach(function (rows) { rows.forEach(function (it) { items.push(it); }); });
        var res = auditSheets(saved, items);
        res.warehouses = saved;   /* V.352: عشان زرار إصلاح الشيت والتراجع */
        state.auditCache = { at: Date.now(), res: res };
        return res;
      });
    });
  }

  /* عدّاد فصل الصفوف المدموجة بالسعر — محلي على الجهاز بس، بيظهر في
     «فحص الشيتات». V.369: الدمج شغال فعلياً بقرار المالك بعد مراجعة
     عيّنة الـ30، وزرار الفصل على الصف المدموج بيسجل هنا وبيحفظ
     مفتاح المجموعة المفصولة محلياً عشان ما ترجعش تندمج في البحث
     الجاي على نفس الجهاز. */
  var PRICE_SPLIT_KEY = 'wh_price_split_count:v1';
  var PRICE_SPLIT_KEYS_KEY = 'wh_price_split_keys:v1';
  function priceSplitCount() {
    try { return parseInt(localStorage.getItem(PRICE_SPLIT_KEY) || '0', 10) || 0; }
    catch (e) { return 0; }
  }
  function recordPriceSplit() {
    var n = priceSplitCount() + 1;
    try { localStorage.setItem(PRICE_SPLIT_KEY, String(n)); } catch (e) { void 0; }
    return n;
  }
  function priceSplitKeys() {
    try {
      var v = JSON.parse(localStorage.getItem(PRICE_SPLIT_KEYS_KEY) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function addPriceSplitKey(key) {
    if (!key) return;
    var keys = priceSplitKeys();
    if (keys.indexOf(key) >= 0) return;
    keys.push(key);
    try { localStorage.setItem(PRICE_SPLIT_KEYS_KEY, JSON.stringify(keys)); }
    catch (e) { void 0; }
  }
  window.WHPriceSplit = { record: recordPriceSplit, count: priceSplitCount,
    keys: priceSplitKeys, addKey: addPriceSplitKey };

  function renderAudit() {
    setTopChip('');
    main.innerHTML = '<h1>فحص الشيتات</h1><p class="muted">بيفحص الشيتات المحفوظة…</p>';
    runAudit().then(function (res) {
      if (!res.items) {
        main.innerHTML = '<h1>فحص الشيتات</h1>' + noWarehousesHtml();
        return;
      }
      var c = res.counts;
      var kinds = [
        ['suspect', 'خصم مشكوك مقلوب'],
        ['far', 'خصم بعيد عن باقي المخازن'],
        ['split', 'صفين شبه بعض ما اتجمعوش'],
        ['spread', 'فرق سعر كبير جوه الصف (دمج مشكوك)'],
        ['missing', 'سعر أو خصم ناقص'],
        ['review', 'محتاج مراجعة']
      ];
      var html = '<h1>فحص الشيتات</h1>' +
        '<p class="sub">فحصنا ' + fmtInt(res.items) + ' صنف على الجهاز نفسه. ' +
        (c.total ? 'لقينا ' + fmtInt(c.total) + ' ملحوظة، دوس على أي ملحوظة تفتح شيتها.' : 'مفيش ملحوظات — الشيتات نضيفة.') + '</p>' +
        '<div class="facts">' + kinds.map(function (k) {
          return '<div class="fact' + (c[k[0]] ? ' hi' : '') + '"><span class="k">' + k[1] + '</span>' +
            '<span class="v">' + fmtInt(c[k[0]]) + '</span></div>';
        }).join('') + '</div>';
      /* قياس الدمج بالسعر على بيانات الجهاز — للمالك بس، والتفتت
         بالذات مش للعميل. عدّاد الفصل محلي على الجهاز. */
      if (diagIsOwner() && res.mergeStats) {
        var ms = res.mergeStats;
        html += '<div class="card"><h2 style="margin:0 0 6px">قياس الدمج بالسعر (للمالك)</h2>' +
          '<p class="sub small">' +
          'الدمج بالسعر شغال فعلياً في العرض والطلب و«الأعلى خصم» (قرار المالك بعد مراجعة عيّنة الـ30). ' +
          'صفوف اندمجت بالسعر: ' + fmtInt(ms.mergedRows) + ' صف في ' + fmtInt(ms.mergedGroups) + ' مجموعة' +
          ' (منها ' + fmtInt(ms.confidentGroups || 0) + ' مجموعة واثقة). ' +
          'الثقة بعد الدمج: ' + fmtInt(ms.confidentRows) + ' من ' + fmtInt(ms.rows) + ' صف (' +
            fmtInt(Math.round(ms.confidentRate * 100)) + '٪)، وفي الصفوف متعددة المخازن ' +
            fmtInt(ms.confidentMultiRows) + ' من ' + fmtInt(ms.multiRows) + ' (' +
            fmtInt(Math.round(ms.confidentMultiRate * 100)) + '٪). ' +
          'صفوف فيها مخزن بصنفين: ' + fmtInt(ms.warehouseTwoRows) + '. ' +
          'مجموعات دمج فيها كلمة نسخة مذكورة في طرف وساكتة في التاني: ' +
            fmtInt(ms.silentVersionGroups || 0) + '. ' +
          'تنبيه: نسبة الواثق مش مقياس صحة — دي نسبة الصفوف اللي عدّت قواعد الثقة، ' +
            'والغلط ممكن يعدّي واثق، فالمراجعة بالعيّنة هي الحكم. ' +
          'مرشحين دمج ما اتحسموش: ' + fmtInt(ms.unresolvedRows) + ' صف. ' +
          'التفتت: ' + (Math.round(ms.fragmentation.ratio * 100) / 100) + ' صف لكل سعر عام (' +
            fmtInt(ms.fragmentation.rows) + ' صف / ' + fmtInt(ms.fragmentation.distinctPrices) +
            ' سعر في ' + fmtInt(ms.fragmentation.families) + ' عيلة). ' +
          'مرات فصل صف مدموج على الجهاز ده: ' + fmtInt(priceSplitCount()) + '.' +
          '</p>' +
          /* ٣٠ مرشح دمج عشوائي من شيتات الجهاز — للمالك بس */
          ((ms.sampleGroups && ms.sampleGroups.length)
            ? '<p class="sub small"><b>عيّنة عشوائية ' + fmtInt(ms.sampleGroups.length) +
              ' مجموعة مدموجة بالسعر من بياناتك:</b></p><div class="rows">' +
              ms.sampleGroups.map(function (g, gi) {
                var whNames = {};
                (res.warehouses || []).forEach(function (w) { whNames[w.id] = w.name || ''; });
                return '<div class="row"><div class="row-main">' +
                  '<span class="row-store">' + fmtInt(gi + 1) + ' — من ' + fmtInt(g.from) + ' صف</span>' +
                  g.items.map(function (it) {
                    return '<span class="row-file">' + esc(whNames[it.wid] || '') + ': ' +
                      esc(it.name) + ' — ' + esc(fmtPrice(it.price)) + 'ج / ' +
                      esc(fmtPct(it.discount)) + '</span>';
                  }).join('') +
                  '<span class="row-file">سبب الدمج: ' + esc(g.reason || '') + '</span>' +
                  '</div></div>';
              }).join('') + '</div>'
            : '') +
          '</div>';
      }
      /* V.355: قائمة «اعرضهم عليّ» — كل قيمة هتتغير، قبل ← بعد */
      function flipPreviewHtml(entries, id) {
        return '<div id="' + esc(id) + '" hidden style="max-height:320px;overflow:auto;margin-top:10px">' +
          '<div class="rows">' + (entries || []).map(function (x) {
            var label = x.kind === 'discount' ? 'خصم' : 'سعر';
            var from = x.raw ? x.raw : (x.kind === 'discount' ? fmtPct(x.from) : fmtPrice(x.from));
            var to = x.kind === 'discount' ? fmtPct(x.to) : fmtPrice(x.to);
            return '<div class="row"><div class="row-main">' +
              '<span class="row-store">' + esc(x.name) + '</span>' +
              '<span class="row-file">' + label + ': الخام ' + esc(from) + ' ← الصح ' + esc(to) + '</span>' +
              '</div></div>';
          }).join('') + '</div></div>';
      }
      /* V.352: بطاقة واحدة لكل شيت بيقلب الأرقام — إصلاح الكل بضغطة،
         وتراجع لو الإصلاح اتعمل قبل كده ولسه النسخة الاحتياطية موجودة.
         V.355: ومعاها «اعرضهم عليّ» و«سيبهم زي ما هم» للشيتات المحفوظة. */
      var flipWids = {};
      (res.flipSheets || []).forEach(function (fs) {
        if (state.flipDismissed && state.flipDismissed[fs.wid]) return;
        flipWids[fs.wid] = 1;
        var listId = 'flip-list-' + fs.wid;
        var colsTxt = [fs.priceFlipped ? 'عمود السعر (' + fmtInt(fs.suspectPrice + (fs.weakPrice || 0)) + ' قيمة)' : null,
          fs.discFlipped ? 'عمود الخصم (' + fmtInt(fs.suspect + (fs.weakSuspect || 0)) + ' قيمة)' : null,
          fs.nameFlipped ? 'أرقام الأسماء (' + fmtInt(fs.decNames || 0) + ' اسم)' : null]
          .filter(Boolean).join(' و');
        var sampleTxt = (fs.preview || []).slice(0, 5).map(function (x) {
          return (x.kind === 'price' ? 'سعر ' : 'خصم ') + x.name + ': ' + (x.raw || x.from) + ' ← ' + x.to;
        }).join(' | ');
        html += '<div class="card"><h2 style="margin:0 0 6px">شيت «' + esc(fs.whName) + '» بيقلب الأرقام العشرية</h2>' +
          '<p class="sub small">' + esc(colsTxt) + ' شكله مقلوب في طبقة نص الملف. عينة خام ← مصحح: ' +
          esc(sampleTxt) + '. نصلحهم كلهم مرة واحدة؟ القيم الأصلية هتتحفظ وتقدر تتراجع.</p>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button class="btn" data-flip-fix="' + esc(fs.wid) + '">صلّح الكل مرة واحدة</button>' +
          '<button class="btn soft" data-flip-show="' + esc(listId) + '">اعرضهم عليّ</button>' +
          '<button class="btn soft" data-flip-leave="' + esc(fs.wid) + '">سيبهم زي ما هم</button></div>' +
          flipPreviewHtml(fs.preview, listId) + '</div>';
      });
      (res.warehouses || []).forEach(function (w) {
        if (w.flipBackup && w.flipBackup.length && !flipWids[w.id]) {
          var fixedEntries = [];
          (w.flipBackup || []).forEach(function (b) {
            var fd = b.fixedDiscount;
            if (!('fixedDiscount' in b)) { fd = discSwapOf(b.discount); if (fd === null) fd = discWeakSwapOf(b.discount); }
            if (fd != null && b.discount !== fd)
              fixedEntries.push({ name: b.name || '', kind: 'discount', from: b.discount, to: fd });
            if (b.fixedPrice != null && b.price !== b.fixedPrice)
              fixedEntries.push({ name: b.name || '', kind: 'price', from: b.price, to: b.fixedPrice });
          });
          var fixedListId = 'flip-fixed-list-' + w.id;
          html += '<div class="card"><h2 style="margin:0 0 6px">شيت «' + esc(w.name) + '» اتصلح قلبه</h2>' +
            '<p class="sub small">' + ((w.flipFixedDisc || w.flipFixedPrice)
              ? 'اتصلح قلب الأرقام العشرية تلقائياً (' + fmtInt(w.flipFixedDisc || 0) + ' خصم و' +
                fmtInt(w.flipFixedPrice || 0) + ' سعر).'
              : 'اتصلح ' + fmtInt(w.flipFixed || w.flipBackup.length) + ' رقم مقلوب.') +
            ' لو الإصلاح مش مظبوط تقدر ترجع القيم الأصلية.</p>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            (fixedEntries.length ? '<button class="btn soft" data-flip-show="' + esc(fixedListId) + '">اعرضهم عليّ</button>' : '') +
            '<button class="btn soft" data-flip-undo="' + esc(w.id) + '">تراجع عن الإصلاح</button></div>' +
            flipPreviewHtml(fixedEntries, fixedListId) + '</div>';
        }
      });
      kinds.forEach(function (k) {
        var rows = res.findings.filter(function (f) {
          /* V.352: مشكوك الشيت المقلوب بيتلخص في البطاقة فوق، مش صف صف */
          if (k[0] === 'suspect' && flipWids[f.wid]) return false;
          return f.kind === k[0];
        });
        if (!rows.length) return;
        html += '<div class="rows-head"><span>' + k[1] + ' (' + fmtInt(rows.length) + ')</span></div><div class="rows">';
        rows.slice(0, 100).forEach(function (f) {
          html += '<div class="row"><div class="row-main">' +
            '<span class="row-store">' + esc(f.name) + '</span>' +
            '<span class="row-file">' + esc(f.whName) + ' · ' + esc(f.reason) + '</span></div>' +
            '<div class="row-side"><button class="btn soft small" data-audit-open="' + esc(f.wid) + '">افتح الشيت</button></div></div>';
        });
        if (rows.length > 100)
          html += '<p class="muted small">و' + fmtInt(rows.length - 100) + ' ملحوظة تانية من نفس النوع.</p>';
        html += '</div>';
      });
      main.innerHTML = html;
      main.querySelectorAll('[data-audit-open]').forEach(function (b) {
        b.addEventListener('click', function () { go('review', { wid: b.getAttribute('data-audit-open') }); });
      });
      /* V.352: إصلاح شيت محفوظ بيقلب الأرقام + التراجع عنه */
      function flipSavedSheet(wid, undo) {
        return DB.getWarehouse(wid).then(function (wh) {
          return allItemsOf(wid).then(function (items) {
            var changed = [];
            if (undo) {
              var before = {};
              /* V.361: الاسم جزء من المقارنة عشان تراجع قلب الأسماء يتحفظ */
              items.forEach(function (it) { before[it.id] = it.name + '|' + it.discount + '|' + it.price + '|' + it.flag; });
              undoSheetFlip(items, wh.flipBackup || []);
              items.forEach(function (it) {
                if (before[it.id] !== it.name + '|' + it.discount + '|' + it.price + '|' + it.flag) changed.push(it);
              });
              wh.flipBackup = null;
              wh.flipFixed = 0;
              wh.flipFixedDisc = 0;
              wh.flipFixedPrice = 0;
              wh.flipFixedNames = 0;
              wh.flipAuto = 0;
            } else {
              var fr = applySheetFlip(items);
              var ids = {};
              fr.backup.forEach(function (b) { if (b.id != null) ids[b.id] = 1; });
              changed = items.filter(function (it) { return ids[it.id]; });
              wh.flipBackup = fr.backup;
              wh.flipFixed = fr.fixedDisc + fr.fixedPrice;
              wh.flipFixedDisc = fr.fixedDisc;
              wh.flipFixedPrice = fr.fixedPrice;
              wh.flipFixedNames = fr.fixedNames || 0;
              wh.flipAuto = 0;
              toast('اتصلح ' + fmtInt(fr.fixedDisc) + ' خصم' +
                (fr.fixedPrice ? ' و' + fmtInt(fr.fixedPrice) + ' سعر' : '') + ' في شيت «' + wh.name + '»');
            }
            var chain = Promise.resolve();
            changed.forEach(function (it) {
              chain = chain.then(function () { return DB.updateItem(it); });
            });
            return chain.then(function () { return DB.putWarehouse(wh); });
          });
        }).then(function () { renderAudit(); })
          .catch(function (e) { reportFailure(undo ? 'التراجع عن الإصلاح' : 'إصلاح الشيت', e); });
      }
      main.querySelectorAll('[data-flip-fix]').forEach(function (b) {
        b.addEventListener('click', function () { b.disabled = true; flipSavedSheet(b.getAttribute('data-flip-fix'), false); });
      });
      main.querySelectorAll('[data-flip-undo]').forEach(function (b) {
        b.addEventListener('click', function () { b.disabled = true; flipSavedSheet(b.getAttribute('data-flip-undo'), true); });
      });
      /* V.355: عرض القيم قبل القرار، أو ترك الشيت زي ما هو في الجلسة دي */
      main.querySelectorAll('[data-flip-show]').forEach(function (b) {
        b.addEventListener('click', function () {
          var box = document.getElementById(b.getAttribute('data-flip-show'));
          if (!box) return;
          box.hidden = !box.hidden;
          b.textContent = box.hidden ? 'اعرضهم عليّ' : 'اخفيهم';
        });
      });
      main.querySelectorAll('[data-flip-leave]').forEach(function (b) {
        b.addEventListener('click', function () {
          state.flipDismissed[b.getAttribute('data-flip-leave')] = 1;
          renderAudit();
        });
      });
    }).catch(function (e) { reportFailure('فحص الشيتات', e); });
  }

  /* ================= النسخ الاحتياطي (V.371) =================
     تصدير الشيتات المحفوظة بس في ملف JSON — من غير أي بيانات ترخيص أو أكواد.
     الاستيراد دمج مش استبدال: الأحدث رفعًا لنفس اسم المخزن يكسب،
     والملف الفاسد أو الكبير زيادة بيترفض قبل ما يلمس الموجود.
     أسماء الأصناف بيانات نصية بس، وبتتعرض بـesc() في كل الشاشات. */
  var BK_VER = 1;
  var BK_MAX_BYTES = 64 * 1024 * 1024;
  var BK_MAX_SHEETS = 200;
  var BK_MAX_ITEMS_SHEET = 50000;
  var BK_MAX_ITEMS_TOTAL = 300000;
  var BK_LAST_EXPORT_KEY = 'wh_backup_last_export';
  var BK_LAST_REMIND_KEY = 'wh_backup_last_remind';

  function bkNumOrNull(v, max) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n < 0 || n > max) return undefined;
    return n;
  }
  function bkStr(v, max) {
    return String(v === null || v === undefined ? '' : v).slice(0, max || 300);
  }
  function bkSheetTime(s) {
    var t = Number((s && (s.savedAt || s.createdAt)) || 0);
    return isFinite(t) && t > 0 ? t : 0;
  }
  function bkNameKey(name) {
    return P.normalize(String(name || '')).replace(/\s+/g, ' ').trim();
  }

  /* sheets: [{wh, items}] من التخزين المحلي — الناتج ملف نظيف من غير تراخيص */
  function bkExportOf(sheets, appEdits, nowIso) {
    return {
      kind: 'warehouse-backup', ver: BK_VER,
      exportedAt: nowIso || new Date().toISOString(),
      appEdits: appEdits || null,
      sheets: (sheets || []).map(function (s) {
        var w = s.wh || {};
        return {
          name: bkStr(w.name, 120),
          fileName: bkStr(w.fileName, 200),
          format: bkStr(w.format, 40),
          hash: bkStr(w.hash, 200),
          offerFrom: w.offerFrom || null,
          offerTo: w.offerTo || null,
          offerState: bkStr(w.offerState || 'auto', 20),
          createdAt: Number(w.createdAt) || null,
          savedAt: Number(w.savedAt) || Number(w.createdAt) || null,
          readerVer: Number(w.readerVer) || 1,
          items: (s.items || []).map(function (it) {
            return {
              name: bkStr(it.name, 300),
              price: (it.price === undefined ? null : it.price),
              discount: (it.discount === undefined ? null : it.discount),
              oldPrice: (it.oldPrice === undefined ? null : it.oldPrice),
              oldDiscount: (it.oldDiscount === undefined ? null : it.oldDiscount),
              needsReview: it.needsReview ? 1 : 0,
              flag: bkStr(it.flag, 300),
              code: bkStr(it.code, 80)
            };
          })
        };
      })
    };
  }

  /* فحص ملف مستورد: بيرجع {sheets:[...منظفة]} أو {error:'سبب عربي'}.
     ملف قديم (appEdits/readerVer أقدم) بيعدي وختم قارئه بيتحفظ زي ما هو. */
  function bkParse(obj, byteSize) {
    if (typeof byteSize === 'number' && byteSize > BK_MAX_BYTES) {
      return { error: 'الملف كبير زيادة عن اللازم، مش دي نسخة احتياطية سليمة.' };
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || obj.kind !== 'warehouse-backup') {
      return { error: 'الملف ده مش نسخة احتياطية من التطبيق.' };
    }
    if (typeof obj.ver === 'number' && obj.ver > BK_VER) {
      return { error: 'النسخة دي من تطبيق أحدث. حدّث التطبيق الأول وبعدين استرجعها.' };
    }
    if (!Array.isArray(obj.sheets) || !obj.sheets.length || obj.sheets.length > BK_MAX_SHEETS) {
      return { error: 'النسخة فاضية أو عدد شيتاتها مش منطقي.' };
    }
    var total = 0;
    var byName = {};
    for (var i = 0; i < obj.sheets.length; i++) {
      var s = obj.sheets[i];
      if (!s || typeof s !== 'object' || !bkStr(s.name, 120).trim() || !Array.isArray(s.items)) {
        return { error: 'في شيت في النسخة بياناته ناقصة، فمش هنلمس شيتاتك الحالية.' };
      }
      if (s.items.length > BK_MAX_ITEMS_SHEET) {
        return { error: 'في شيت عدد أصنافه أكبر من المعقول، فمش هنلمس شيتاتك الحالية.' };
      }
      total += s.items.length;
      if (total > BK_MAX_ITEMS_TOTAL) {
        return { error: 'النسخة أكبر من المعقول، فمش هنلمس شيتاتك الحالية.' };
      }
      var items = [];
      for (var j = 0; j < s.items.length; j++) {
        var it = s.items[j];
        if (!it || typeof it !== 'object' || !bkStr(it.name, 300).trim()) {
          return { error: 'في صنف في النسخة اسمه ناقص، فمش هنلمس شيتاتك الحالية.' };
        }
        var price = bkNumOrNull(it.price, 10000000);
        var disc = bkNumOrNull(it.discount, 100);
        var oldPrice = bkNumOrNull(it.oldPrice, 10000000);
        var oldDisc = bkNumOrNull(it.oldDiscount, 100);
        if (price === undefined || disc === undefined || oldPrice === undefined || oldDisc === undefined) {
          return { error: 'في رقم سعر أو خصم مش سليم في النسخة، فمش هنلمس شيتاتك الحالية.' };
        }
        items.push({
          name: bkStr(it.name, 300), price: price, discount: disc,
          oldPrice: oldPrice, oldDiscount: oldDisc,
          needsReview: it.needsReview ? 1 : 0,
          flag: bkStr(it.flag, 300), code: bkStr(it.code, 80)
        });
      }
      var clean = {
        name: bkStr(s.name, 120).trim(),
        fileName: bkStr(s.fileName, 200), format: bkStr(s.format, 40),
        hash: bkStr(s.hash, 200),
        offerFrom: s.offerFrom || null, offerTo: s.offerTo || null,
        offerState: bkStr(s.offerState || 'auto', 20),
        createdAt: Number(s.createdAt) || null,
        savedAt: Number(s.savedAt) || Number(s.createdAt) || null,
        readerVer: Number(s.readerVer) || 1,
        items: items
      };
      var k = bkNameKey(clean.name);
      if (!byName[k] || bkSheetTime(clean) > bkSheetTime(byName[k])) byName[k] = clean;
    }
    var sheets = Object.keys(byName).map(function (k) { return byName[k]; });
    if (!sheets.length) return { error: 'النسخة فاضية.' };
    return { sheets: sheets, exportedAt: obj.exportedAt || null, appEdits: obj.appEdits || null };
  }

  /* خطة الدمج: جديد يضاف، ونفس الاسم الأحدث رفعًا يكسب، والأقدم يتساب */
  function bkMergePlan(existing, incoming) {
    var byName = {};
    (existing || []).forEach(function (w) {
      if (!w || w.status === 'draft' || w.__broken) return;
      var k = bkNameKey(w.name);
      if (!byName[k] || bkSheetTime(w) > bkSheetTime(byName[k])) byName[k] = w;
    });
    return (incoming || []).map(function (s) {
      var cur = byName[bkNameKey(s.name)] || null;
      if (!cur) return { action: 'add', sheet: s, current: null };
      if (bkSheetTime(s) > bkSheetTime(cur)) return { action: 'replace', sheet: s, current: cur };
      return { action: 'skip', sheet: s, current: cur };
    });
  }

  /* تذكير خفيف: لو مفيش نسخة من ١٤ يوم، ويتقال مرة كل ٧ أيام بالكتير */
  function bkShouldRemind(lastExportTs, lastRemindTs, nowTs, hasSheets) {
    if (!hasSheets) return false;
    var DAY = 86400000;
    if (lastExportTs && nowTs - lastExportTs < 14 * DAY) return false;
    if (lastRemindTs && nowTs - lastRemindTs < 7 * DAY) return false;
    return true;
  }
  function bkLastTs(key) {
    try { return Number(localStorage.getItem(key)) || 0; } catch (e) { return 0; }
  }
  function bkPersistLabel(supported, granted) {
    if (!supported) return 'المتصفح ده ما بيدعمش حماية التخزين، فالنسخة الاحتياطية مهمة جدًا.';
    if (granted) return 'التخزين محمي على الجهاز ده، والمتصفح مش هيمسحه من نفسه.';
    return 'المتصفح رفض حماية التخزين، فممكن البيانات تتمسح لو الجهاز احتاج مساحة — احفظ نسخة احتياطية بره التطبيق.';
  }

  function bkDownloadBackup() {
    showBusy('بيجهّز النسخة الاحتياطية…');
    return DB.listWarehouses().then(function (list) {
      var saved = list.filter(function (w) { return w.status !== 'draft' && !w.__broken; });
      if (!saved.length) { hideBusy(); toast('مفيش شيتات محفوظة عشان تتحفظ نسخة منها', true); return; }
      return Promise.all(saved.map(function (w) {
        return allItemsOf(w.id).then(function (items) { return { wh: w, items: items }; });
      })).then(function (sheets) {
        var payload = bkExportOf(sheets, APP_EDITS);
        var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'warehouse-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        try { localStorage.setItem(BK_LAST_EXPORT_KEY, String(Date.now())); } catch (e) { void e; }
        hideBusy();
        var n = sheets.reduce(function (s, x) { return s + x.items.length; }, 0);
        toast('اتحفظت نسخة احتياطية: ' + fmtInt(sheets.length) + ' شيت، ' + fmtInt(n) + ' صنف');
        renderSettings();
      });
    }).catch(function (e) { hideBusy(); reportFailure('حفظ النسخة الاحتياطية', e); });
  }

  function bkApplyPlan(plan) {
    var counts = { add: 0, replace: 0, skip: 0 };
    var chain = Promise.resolve();
    plan.forEach(function (step) {
      chain = chain.then(function () {
        if (step.action === 'skip') { counts.skip++; return null; }
        var s = step.sheet;
        var wh = {
          id: uid(), name: s.name, rejectedRows: 0,
          fileName: s.fileName || 'نسخة احتياطية', format: s.format || 'backup',
          hash: s.hash || '', offerFrom: s.offerFrom || null, offerTo: s.offerTo || null,
          offerState: s.offerState || 'auto',
          createdAt: s.createdAt || Date.now(), savedAt: s.savedAt || Date.now(),
          status: 'saved', rowCount: s.items.length, mergedRows: 0,
          reviewCount: s.items.filter(function (x) { return x.needsReview; }).length,
          footerIgnored: 0, footerNames: [], ignoredRows: [], ignoredCats: {},
          flipBackup: null, flipFixed: 0, flipFixedDisc: 0, flipFixedPrice: 0,
          flipFixedNames: 0, flipAuto: 0, flipLeft: 0,
          readerVer: s.readerVer || 1, readMs: 0, headerFound: true
        };
        /* بنكتب النسخة الجديدة الأول كاملة، وبعدها بس نمسح القديمة —
           لو حصل فشل في النص، القديمة سليمة ومفيش حاجة ضاعت */
        return DB.putWarehouse(wh).then(function () {
          return DB.importItems(wh.id, s.items);
        }).then(function () {
          counts[step.action]++;
          if (step.action === 'replace' && step.current) return DB.deleteWarehouse(step.current.id);
          return null;
        });
      });
    });
    return chain.then(function () { return counts; });
  }

  function bkImportFile(file) {
    if (!file) return;
    if (file.size > BK_MAX_BYTES) { toast('الملف كبير زيادة عن اللازم، مش دي نسخة احتياطية سليمة', true); return; }
    showBusy('بيقرا النسخة الاحتياطية…');
    file.text().then(function (txt) {
      var obj = null;
      try { obj = JSON.parse(txt); } catch (e) { obj = null; }
      var parsed = obj ? bkParse(obj, file.size) : { error: 'الملف ده مش نسخة احتياطية من التطبيق.' };
      if (parsed.error) { hideBusy(); toast(parsed.error, true); return null; }
      return DB.listWarehouses().then(function (list) {
        var plan = bkMergePlan(list, parsed.sheets);
        var add = plan.filter(function (x) { return x.action === 'add'; });
        var rep = plan.filter(function (x) { return x.action === 'replace'; });
        var skip = plan.filter(function (x) { return x.action === 'skip'; });
        var items = parsed.sheets.reduce(function (s, x) { return s + x.items.length; }, 0);
        hideBusy();
        var lines = 'النسخة فيها ' + fmtInt(parsed.sheets.length) + ' شيت و' + fmtInt(items) + ' صنف. ' +
          'هيتضاف ' + fmtInt(add.length) + ' شيت جديد، وهيتحدث ' + fmtInt(rep.length) +
          ' شيت بنسخة أحدث، و' + fmtInt(skip.length) + ' شيت عندك أحدث من النسخة فهيتساب زي ما هو. ' +
          'شيتاتك الحالية مش هتتمسح.';
        return confirmDialog('استرجاع النسخة الاحتياطية؟', lines, 'استرجع وادمج', 'إلغاء')
          .then(function (yes) {
            if (!yes) return null;
            showBusy('بيسترجع الشيتات…');
            return bkApplyPlan(plan).then(function (counts) {
              state.searchCorpus = null;
              state.bridgeIndex = null;
              state.bridgeIndexLen = 0;
              hideBusy();
              toast('اتسترجعت النسخة: اتضاف ' + fmtInt(counts.add) + '، اتحدث ' + fmtInt(counts.replace) + '، اتساب ' + fmtInt(counts.skip));
              renderSettings();
            });
          });
      });
    }).catch(function (e) { hideBusy(); reportFailure('استرجاع النسخة الاحتياطية', e); });
  }

  /* ================= الإعدادات ================= */
  function renderSettings() {
    setTopChip('');
    var owner = false;
    try { owner = !!(window.WHSync && window.WHSync.status && window.WHSync.status().user === 'zeadadel830@gmail.com'); } catch (e) { owner = false; }
    var th = savedTheme();
    main.innerHTML = '<h1>الإعدادات</h1>' +
      '<div class="card">' +
      '<h2 style="margin:0 0 6px">التطبيق</h2>' +
      '<p class="sub small">رقم النسخة الحالية وزرار التحديث.</p>' +
      '<div id="set-app-slot" class="app-info"></div>' +
      '</div>' +
      '<div class="card">' +
      '<h2 style="margin:0 0 6px">المظهر</h2>' +
      '<p class="sub small">اختار شكل الأداة اللي يريحك.</p>' +
      '<div class="scan-actions" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' +
      '<button class="btn' + (th === 'light' ? '' : ' soft') + '" id="th-light">نهاري</button>' +
      '<button class="btn' + (th === 'dark' ? '' : ' soft') + '" id="th-dark">ليلي</button>' +
      '</div>' +
      '</div>' +
      '<div class="card">' +
      '<h2 style="margin:0 0 6px">فحص الشيتات</h2>' +
      '<p class="sub small">التطبيق يراجع الشيتات المحفوظة ويقولك على أي خصم مشكوك أو صفين شبه بعض.</p>' +
      '<div class="scan-actions" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' +
      '<button class="btn" id="go-audit">افحص الشيتات</button>' +
      '</div></div>' +
      '<div class="card">' +
      '<h2 style="margin:0 0 6px">النسخ الاحتياطي</h2>' +
      '<p class="sub small">احفظ شيتاتك في ملف بره التطبيق، واسترجعها على نفس الجهاز أو جهاز تاني. الاسترجاع بيدمج ومش بيمسح اللي عندك، والأحدث رفعًا لنفس المخزن هو اللي بيكسب.</p>' +
      '<p class="sub small" id="bk-last">' + (bkLastTs(BK_LAST_EXPORT_KEY)
        ? 'آخر نسخة احتياطية: ' + esc(fmtDate(bkLastTs(BK_LAST_EXPORT_KEY)))
        : 'لسه ما حفظتش أي نسخة احتياطية.') + '</p>' +
      '<p class="sub small" id="bk-persist">بنطلب من المتصفح يحمي التخزين…</p>' +
      '<div class="scan-actions" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' +
      '<button class="btn" id="bk-export">احفظ نسخة احتياطية</button>' +
      '<label class="btn soft" for="bk-import-file">استرجع نسخة احتياطية</label>' +
      '<input type="file" id="bk-import-file" accept=".json,application/json" style="display:none" />' +
      '</div></div>' +
      '<div class="card">' +
      '<h2 style="margin:0 0 6px">ذاكرة التأكيدات</h2>' +
      '<p class="sub small">تأكيداتك على أسماء النواقص محفوظة على الجهاز ده بس (' + arNum(Object.keys(memLoad()).length) + ' تأكيد). صدّرها نسخة احتياطية أو استوردها على جهاز تاني.</p>' +
      '<div class="scan-actions" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' +
      '<button class="btn soft" id="mem-export">صدّر الذاكرة</button>' +
      '<label class="btn soft" for="mem-import-file">استورد الذاكرة</label>' +
      '<input type="file" id="mem-import-file" accept=".json,application/json" style="display:none" />' +
      '<button class="btn soft" id="mem-clear">امسح ذاكرة التأكيدات</button>' +
      '</div>' +
      '<p class="sub small">مسح كل الشيتات ما بيمسحش الذاكرة. مسحها من الزرار ده بس وبتأكيد لوحده.</p>' +
      '</div>' +
      (owner ? '<div class="card">' +
        '<h2 style="margin:0 0 6px">عملائي</h2>' +
        '<p class="sub small">التراخيص والأكواد ومين مفعّل ومين لأ.</p>' +
        '<div class="scan-actions" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' +
        '<button class="btn" id="go-admin">افتح عملائي</button>' +
        '</div></div>' : '');
    var tl = document.getElementById('th-light');
    if (tl) tl.addEventListener('click', function () { setTheme('light'); renderSettings(); });
    var td = document.getElementById('th-dark');
    if (td) td.addEventListener('click', function () { setTheme('dark'); renderSettings(); });
    var gau = document.getElementById('go-audit');
    if (gau) gau.addEventListener('click', function () { go('audit'); });
    var ga = document.getElementById('go-admin');
    if (ga) ga.addEventListener('click', function () {
      if (window.WHSync && window.WHSync.openAdmin) window.WHSync.openAdmin();
      else toast('لوحة العملاء للمالك بس', true);
    });
    var memExp = document.getElementById('mem-export');
    if (memExp) memExp.addEventListener('click', function () {
      var payload = memExportOf(memLoad(), APP_EDITS);
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'warehouse-name-memory.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast('اتصدّرت الذاكرة (' + arNum(payload.records.length) + ' تأكيد)');
    });
    var memClear = document.getElementById('mem-clear');
    if (memClear) memClear.addEventListener('click', function () {
      var n = Object.keys(memLoad()).length;
      confirmDialog('امسح ذاكرة التأكيدات؟',
        'هيتمسح ' + fmtInt(n) + ' تأكيد محفوظ على الجهاز ده، والتطبيق هيرجع يسألك عن الأسماء دي من الأول. الشيتات مش هتتأثر.',
        'امسح الذاكرة', 'إلغاء')
        .then(function (yes) {
          if (!yes) return;
          memClearAll();
          toast('اتمسحت ذاكرة التأكيدات');
          renderSettings();
        });
    });
    var memImp = document.getElementById('mem-import-file');
    if (memImp) memImp.addEventListener('change', function () {
      var f = memImp.files && memImp.files[0];
      if (!f) return;
      f.text().then(function (txt) {
        var parsed = null;
        try { parsed = memImportParse(JSON.parse(txt)); } catch (e) { parsed = null; }
        if (!parsed) { toast('الملف ده مش نسخة ذاكرة صالحة', true); return; }
        var memory = memLoad();
        var n = 0;
        Object.keys(parsed).forEach(function (k) { memory[k] = parsed[k]; n++; });
        memSaveAll(memory);
        toast('استوردنا ' + arNum(n) + ' تأكيد في ذاكرتك');
        renderSettings();
      }).catch(function () { toast('مش قادر أقرا الملف', true); });
    });
    var bkExp = document.getElementById('bk-export');
    if (bkExp) bkExp.addEventListener('click', bkDownloadBackup);
    var bkImp = document.getElementById('bk-import-file');
    if (bkImp) bkImp.addEventListener('change', function () {
      bkImportFile(bkImp.files && bkImp.files[0]);
      bkImp.value = '';
    });
    var bkPer = document.getElementById('bk-persist');
    if (bkPer) {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().then(function (granted) {
          bkPer.textContent = bkPersistLabel(true, !!granted);
        }).catch(function () { bkPer.textContent = bkPersistLabel(true, false); });
      } else {
        bkPer.textContent = bkPersistLabel(false, false);
      }
    }
    mountAppInfo();
  }

  function renderWarehouses() {
    setTopChip('');
    main.innerHTML = '<h1>المخازن المحفوظة</h1><p class="muted">بيقرا من التخزين…</p>';
    DB.listWarehouses().then(function (list) {
      state.warehouses = list;
      // allSaved = كل المحفوظين للعرض (بما فيهم التالف)، saved = الصالحين للإجماليات بس
      var allSaved = list.filter(function (w) { return w.status !== 'draft'; });
      var saved = allSaved.filter(function (w) { return !w.__broken; });
      var drafts = list.filter(function (w) { return w.status === 'draft'; });
      var items = saved.reduce(function (s, w) { return s + (typeof w.rowCount === 'number' ? w.rowCount : 0); }, 0);
    var html = dbBanner() + '<h1>رفع شيتات المخازن</h1>' +
      '<label class="picker" id="wh-picker">' +
      '<input type="file" id="wh-file" accept=".xlsx,.xls,.csv,.txt,.json,.pdf,.png,.jpg,.jpeg,.webp,image/*" />' +
      '<span class="picker-cta" id="wh-cta">اختار ملف الشيت</span>' +
      '<span class="picker-hint" id="wh-hint">Excel · CSV · TXT · JSON · PDF · صورة</span></label>' +
      '<div class="field" id="wh-name-wrap"><span class="field-label">اسم المخزن</span>' +
      '<input class="input plain" id="wh-name2" placeholder="مثال: كلاود" /></div>' +
      '<div class="offer-dates" id="wh-dates" style="display:none">' +
      '<div class="field"><span class="field-label">العرض من (اختياري)</span>' +
      '<input class="input plain" type="date" id="wh-from" /></div>' +
      '<div class="field"><span class="field-label">العرض لحد (اختياري)</span>' +
      '<input class="input plain" type="date" id="wh-to" /></div>' +
      '</div>' +
      '<button class="btn" id="wh-read" disabled>اقرا الشيت</button>' +
      '<label class="sub small" id="wh-double-wrap" style="display:none;gap:8px;align-items:center;justify-content:center;margin:12px 0 0">' +
      '<input type="checkbox" id="blk-double" /> دقة عالية: كل صفحة تتقري مرتين (أبطأ، أدق)</label>' +
      '<div class="facts"><div class="fact hi"><span class="k">مخازن محفوظة</span><span class="v">' + fmtInt(saved.length) + '</span></div>' +
      '<div class="fact"><span class="k">أصناف</span><span class="v">' + fmtInt(items) + '</span></div></div>' +
      (saved.length ? '<button class="btn soft" id="wh-audit" style="margin:10px 0">افحص الشيتات</button>' : '') +
      (bkShouldRemind(bkLastTs(BK_LAST_EXPORT_KEY), bkLastTs(BK_LAST_REMIND_KEY), Date.now(), saved.length > 0)
        ? '<div class="note">عدى وقت على آخر نسخة احتياطية. من الإعدادات دوس «احفظ نسخة احتياطية» عشان شيتاتك تبقى في أمان لو حصل حاجة للجهاز.</div>'
        : '') +
      '';
      if (bkShouldRemind(bkLastTs(BK_LAST_EXPORT_KEY), bkLastTs(BK_LAST_REMIND_KEY), Date.now(), saved.length > 0)) {
        try { localStorage.setItem(BK_LAST_REMIND_KEY, String(Date.now())); } catch (e) { void e; }
      }

      if (!list.length) {
        html += '<div class="empty">لسه مفيش شيتات محفوظة.<br/>ارفع أول شيت وابدأ.</div>';
      } else {
        html += '<div class="rows-head"><span>المخازن المحفوظة (' + fmtInt(allSaved.length) + ')</span>' +
          '<button class="link danger-link" id="del-all">حذف الكل</button></div>';
        html += '<div class="rows">';
        /* V.297: مفيش «مسودات» في الواجهة — الرفع بيكمّل ويحفظ لوحده */
        allSaved.forEach(function (w) {
          if (w.__broken) {
            html += '<div class="row"><div class="row-main">' +
              '<span class="row-store">' + esc(w.name || 'سجل من غير اسم') + '</span>' +
              '<span class="row-file" style="color:#a4483c">مش مقروء: ' + esc(w.__broken) + ' — مش هنكتب فوقه</span>' +
              '</div><div class="row-side">' +
              '<button class="link danger-link" data-del="' + esc(w.id) + '">حذف</button></div></div>';
            return;
          }
          var diffTxt = '';
          if (w.diff) {
            var dd = w.diff;
            var parts = [];
            if (dd.down.length) parts.push(fmtInt(dd.down.length) + ' نزل');
            if (dd.up.length) parts.push(fmtInt(dd.up.length) + ' زاد');
            if (dd.removed.length) parts.push(fmtInt(dd.removed.length) + ' اتشال');
            if (dd.added.length) parts.push(fmtInt(dd.added.length) + ' جديد');
            diffTxt = parts.length ? '<span class="diff-chip">تغيّر الخصم: ' + esc(parts.join(' · ')) + '</span>' : '';
          }
          html += '<div class="row"><div class="row-main">' +
            '<span class="row-store">' + esc(w.name) + '</span>' +
            '<span class="row-file">' + fmtInt(w.rowCount) + ' صنف · آخر رفع ' + fmtDate(w.savedAt || w.createdAt) +
            (w.reviewCount ? ' · ' + fmtInt(w.reviewCount) + ' محتاج مراجعة' : '') + '</span>' +
            diffTxt + offerChip(w) + (offerStatus(w).kind === 'none' ? staleChip(w) : '') +
            /* V.358: شيت اتقرا بقارئ قديم (قبل حفظ النص الخام) */
            (!(w.readerVer >= (P.READER_VER || 2))
              ? '<span class="diff-chip">أعد الرفع — اتقرا بقارئ قديم</span>' : '') +
            '</div><div class="row-side">' +
            (w.diff ? '<button class="btn soft small" data-diff="' + esc(w.id) + '">التغييرات</button>' : '') +
            '<button class="btn soft small" data-dates="' + esc(w.id) + '">التواريخ</button>' +
            (function () {
              var st = offerStatus(w);
              if (st.kind === 'expired' || st.kind === 'future') {
                return '<button class="btn small" data-force="' + esc(w.id) + '">فعّله للمقارنة</button>';
              }
              if (st.kind === 'forced') {
                return '<button class="btn soft small" data-unforce="' + esc(w.id) + '">وقفه</button>';
              }
              return '';
            })() +
            '<button class="btn soft small" data-open="' + esc(w.id) + '">افتح</button>' +
            '<button class="link danger-link" data-del="' + esc(w.id) + '">حذف</button></div></div>';
        });
        html += '</div>';
      }
      html += '<div class="note" id="storage-note"></div>';
      main.innerHTML = html;
      var wa = document.getElementById('wh-audit');
      if (wa) wa.addEventListener('click', function () { go('audit'); });

      main.querySelectorAll('[data-diff]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-diff');
          var w = list.filter(function (x) { return x.id === id; })[0];
          if (w) showDiff(w);
        });
      });
      main.querySelectorAll('[data-open]').forEach(function (b) {
        b.addEventListener('click', function () { go('review', { wid: b.getAttribute('data-open') }); });
      });
      main.querySelectorAll('[data-dates]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-dates');
          var w = list.filter(function (x) { return x.id === id; })[0];
          if (!w) return;
          dateDialog('تواريخ العرض — ' + w.name, w.offerFrom || '', w.offerTo || '').then(function (v) {
            if (!v) return;
            w.offerFrom = v.from || null;
            w.offerTo = v.to || null;
            w.offerState = 'auto';
            DB.putWarehouse(w).then(function () {
              toast('اتحفظت التواريخ');
              renderWarehouses();
            }).catch(function (e) { reportFailure('حفظ التواريخ', e); });
          });
        });
      });
      main.querySelectorAll('[data-force]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-force');
          var w = list.filter(function (x) { return x.id === id; })[0];
          if (!w) return;
          w.offerState = 'force';
          DB.putWarehouse(w).then(function () {
            toast('الشيت رجع للمقارنة');
            renderWarehouses();
          }).catch(function (e) { reportFailure('تفعيل الشيت', e); });
        });
      });
      main.querySelectorAll('[data-unforce]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-unforce');
          var w = list.filter(function (x) { return x.id === id; })[0];
          if (!w) return;
          w.offerState = 'auto';
          DB.putWarehouse(w).then(function () {
            toast('الشيت وقف تاني');
            renderWarehouses();
          }).catch(function (e) { reportFailure('إيقاف الشيت', e); });
        });
      });
      main.querySelectorAll('[data-del]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-del');
          var w = list.filter(function (x) { return x.id === id; })[0];
          /* تأكيد على خطوتين: الأول حذف المخزن، وبعدين تحذير إنه بيتحذف من السحابة كمان */
          confirmDialog('هل تريد حذف المخزن؟',
            'هيتشال «' + (w ? w.name : 'المخزن') + '» وكل أصنافه من على الجهاز.',
            'نعم', 'إلغاء')
            .then(function (yes) {
              if (!yes) return null;
              return confirmDialog('خد بالك — الحذف نهائي',
                'المخزن ده هيتحذف من الجهاز خالص، ومش هيرجع تاني.',
                'موافق', 'إلغاء');
            })
            .then(function (ok) {
              if (!ok) return;
              /* V.308: علامة «المستخدم مسح» تتحدد قبل الحذف — تمنع رجوع البيانات من قاعدة تانية */
              try { localStorage.setItem('wh_wiped', '1'); } catch (e) { void 0; }
              DB.deleteWarehouse(id).then(function () {
                toast('اتحذف المخزن');
                renderWarehouses();
              }).catch(function (e) { reportFailure('حذف المخزن', e); });
            });
        });
      });

      var delAll = document.getElementById('del-all');
      if (delAll) {
        delAll.addEventListener('click', function () {
          confirmDialog('متأكد إنك عايز تحذف؟',
            'هيتحذف كل المخازن المحفوظة (' + fmtInt(list.length) + ' مخزن) وكل أصنافها من التخزين على الجهاز. مش هينفع نرجّعها. ذاكرة التأكيدات هتفضل زي ما هي ومش هتتمسح.',
            'أه', 'لأ')
            .then(function (yes) {
              if (!yes) return;
              /* V.308: العلامة الأول قبل أي حذف */
              try { localStorage.setItem('wh_wiped', '1'); } catch (e) { void 0; }
              var ids = list.map(function (w) { return w.id; });
              var chain = Promise.resolve();
              var done = 0;
              ids.forEach(function (id) {
                chain = chain.then(function () {
                  return DB.deleteWarehouse(id).then(function () { done++; });
                });
              });
              chain.then(function () {
                /* V.304: نمسح كل قواعد البيانات المحلية (الجهاز + كل الحسابات) —
                   قاعدة تانية كانت بترجّع المخازن تاني عند الدخول أو بعد الريفريش */
                var wipe = (DB && DB.wipeAll) ? DB.wipeAll() : Promise.resolve(null);
                return wipe.then(function (w) {
                  try { localStorage.setItem('wh_wiped', '1'); } catch (e) { void e; }
                  try { localStorage.removeItem('wh_last_uid'); } catch (e) { void e; }
                  try { if (state) { state.searchCorpus = null; state.searchCorpusLoading = null; state.warehouses = []; } } catch (e) { void e; }
                  toast('اتحذف ' + fmtInt(done) + ' مخزن');
                  renderWarehouses();
                  if (window.WHDiag && window.WHDiag.add) window.WHDiag.add('حذف الكل', 'WIPED ' + JSON.stringify(w || {}));
                });
              }).catch(function (e) { reportFailure('حذف كل المخازن', e); });
            });
        });
      }
      wireWarehouseUpload();

      DB.estimate().then(function (est) {
        var el = document.getElementById('storage-note');
        if (!el) return;
        if (est && est.usage !== undefined && est.quota) {
          el.textContent = 'المستخدم من مساحة المتصفح: ' + (est.usage / 1048576).toFixed(1) + ' م.ب من ' + (est.quota / 1048576).toFixed(0) + ' م.ب.';
        } else {
          el.textContent = 'البيانات محفوظة في المتصفح على الجهاز ده، وبتفضل موجودة بعد قفل الصفحة.';
        }
      });
    }).catch(function (e) { reportFailure('قراءة المخازن', e); });
  }

  /* توصيل قسم رفع الشيت اللي فوق صفحة المخازن */
  function wireWarehouseUpload() {
    var input = document.getElementById('wh-file');
    var picker = document.getElementById('wh-picker');
    var nameInput = document.getElementById('wh-name2');
    var readBtn = document.getElementById('wh-read');
    if (!input || !readBtn) return;
    var chosen = null;
    var chosenScan = false;
    var nameTouched2 = false;
    if (nameInput) nameInput.addEventListener('input', function () { nameTouched2 = true; });
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) return;
      chosen = f;
      var fmt = P.detectFormat(f.name);
      var kb = f.size / 1024;
      /* الشكل بيتحدد من الملف نفسه: PDF/صورة = مسار قراءة الصفحات (بلوكات أو عمود واحد)، والباقي شيت عادي */
      chosenScan = isPageFile(f);
      document.getElementById('wh-cta').textContent = f.name;
      document.getElementById('wh-hint').textContent = (chosenScan ? 'تقرير صفحات' : (fmt ? fmt.toUpperCase() : 'ملف')) + ' · ' +
        (kb >= 1024 ? (kb / 1024).toFixed(1) + ' م.ب' : Math.max(1, Math.round(kb)) + ' ك.ب');
      picker.classList.add('has-file');
      var nameWrap = document.getElementById('wh-name-wrap');
      var dblWrap = document.getElementById('wh-double-wrap');
      if (nameWrap) nameWrap.style.display = chosenScan ? 'none' : '';
      if (dblWrap) dblWrap.style.display = chosenScan ? 'flex' : 'none';
      readBtn.textContent = chosenScan ? 'اقرا التقرير' : 'اقرا الشيت';
      if (!chosenScan && !nameInput.value.trim()) nameInput.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      readBtn.disabled = false;
    });
    readBtn.addEventListener('click', function () {
      if (!chosen) { toast('اختار ملف الأول', true); return; }
      if (chosenScan) {
        var isPdf = /\.pdf$/i.test(String(chosen.name || ''));
        var nm = (nameInput && nameInput.value.trim()) || chosen.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'مخزن';
        if (!isPdf) { readBtn.disabled = false; runBlocksScan(chosen, false, null, true); return; }
        /* V.297: PDF — بنجرب النص الأول (أقل من ثانية). لو طلّع أصناف، خلاص؛ لو لأ، نروح لقراءة الصفحات */
        readBtn.disabled = true;
        runImport(chosen, nm, null, {
          nameTouched: function () { return nameTouched2; },
          setName: function (v) { if (nameInput) nameInput.value = v; }
        }).catch(function () {
          readBtn.disabled = false;
          hideBusy();
          runBlocksScan(chosen, false, null, true);
        });
        return;
      }
      var name = (nameInput.value || '').trim();
      if (!name) { toast('اكتب اسم المخزن', true); nameInput.focus(); return; }
      var dv = readDateInputs('wh-from', 'wh-to');
      if (dv.error) { toast(dv.error, true); return; }
      readBtn.disabled = true;
      runImport(chosen, name, { from: dv.from, to: dv.to }, {
        nameTouched: function () { return nameTouched2; },
        setName: function (v) { if (nameInput) nameInput.value = v; }
      }).catch(function (e) {
        hideBusy();
        readBtn.disabled = false;
        reportFailure('قراءة الشيت', e);
      });
    });
  }

  /* ---------- المقارنة ---------- */
  /* مفتاح كارت الدواء: العلامة بس، من غير التركيز ولا الشكل */
  function cardKeyOf(g) {
    if (g.key && g.key.indexOf('s:') === 0) {
      /* V.343: مفتاح المجموعة آخره «#رقم العنقود» — كان بيدخل في مفتاح الكارت
         فكل تركيز/شكل يطلع كارت لوحده بدل ما يتجمعوا تحت اسم دواء واحد */
      return 'c:' + g.key.slice(2).split('|')[0].split('#')[0];
    }
    return 'c:n:' + P.normalize(g.displayName || g.name).replace(/ /g, '');
  }

  /* اسم التركيز/الشكل جوه الكارت: اسم الصنف من غير كلمة العلامة.
     V.347: الصف المدمج عنوانه من اسم فيه الحجم/التركيز لو موجود في أي
     مخزن («15 جم كريم»)، مش من أرخص صنف لو شيتُه مش كاتب الحجم («كريم») */
  function variantLabelOf(g, cardName) {
    /* اسم مقلوب الأرقام («٥٫١٢/١٥٠») ما يبقاش عنوان لو فيه سليم */
    function nameLooksFlipped(name) {
      var raw = String(name || '');
      return /[٠-٩۰-۹]\s*[٫.]\s*[٠-٩۰-۹]/.test(raw) ||
        /(^|[^0-9])[0-9]\.[0-9]{2}\s*\//.test(raw);
    }
    var label = variantLabelOfName(String(g.displayName || g.name || '').trim(), cardName);
    if (!/[0-9]/.test(label) && g.byWh) {
      var best = '';
      Object.keys(g.byWh).forEach(function (wid) {
        var it = g.byWh[wid];
        if (!it || !it.name) return;
        if (nameLooksFlipped(it.name)) return;
        var l = variantLabelOfName(String(it.name).trim(), cardName);
        if (/[0-9]/.test(l) && (!best || l.length < best.length)) best = l;
      });
      if (best) return best;
    }
    return label;
  }
  function variantLabelOfName(nm, cardName) {
    var brandWords = P.normalize(cardName).split(' ').filter(function (w) { return !!w; });
    var rest = nm.split(/\s+/).filter(function (w) {
      var nw = P.normalize(w);
      if (brandWords.indexOf(nw) !== -1) return false;
      /* V.343: العلامة ملزوقة في الرقم («كتافلام50») — شيل العلامة وسيب الرقم،
         وإلا العنوان الفرعي بيكرر الاسم كله */
      return true;
    }).map(function (w) {
      var nw = P.normalize(w);
      for (var bi = 0; bi < brandWords.length; bi++) {
        if (nw.indexOf(brandWords[bi]) === 0 && /[0-9]/.test(nw.charAt(brandWords[bi].length))) {
          return nw.slice(brandWords[bi].length);
        }
      }
      return w;
    }).join(' ').trim();
    /* V.333: «شراب150مل» → «شراب 150 مل» — لزق الحروف بالأرقام هو اللي كان بيخلي الاسم يبان مشوّه */
    rest = rest.replace(/([^\s\d])(\d)/g, '$1 $2').replace(/(\d)([^\s\d])/g, '$1 $2')
               .replace(/\s+/g, ' ').trim();
    if (!/[\p{L}]/u.test(rest)) return 'نسخة';
    return rest || nm || 'نسخة';
  }

  /* V.346: كل صف مقارنة ياخد اسم الدواء مرقّم وتحته التركيز/الشكل،
     مش أول صف في الكارت بس — «١- كتافلام / 50 مجم 20 قرص»،
     «٢- كتافلام / 25 مجم 20 قرص»، «٣- كتافلام / 6 امبول» */
  function compareRowLabelHtml(cardName, variantLabel, rowNo) {
    var label = '<div class="mx-drug"><span class="mx-no-num">' + arNum(rowNo) + '- </span>' + esc(cardName) + '</div>';
    var vl = String(variantLabel || '').trim();
    if (vl) label += '<div class="mx-form">' + esc(vl) + '</div>';
    return label;
  }

  /* V.346: الترقيم على الصفوف كلها مش الكروت، فبنحسب صفوف الكروت اللي قبل
     الصفحة المعروضة عشان الترقيم يكمّل صح مع زرار «زوّد أصناف» */
  function compareRowsBefore(cards, upto) {
    var n = 0;
    for (var i = 0; i < upto && i < cards.length; i++) {
      var c = cards[i];
      n += (c.variants && c.variants.length) ? c.variants.length : (c.active ? 1 : 0);
    }
    return n;
  }

  function renderCompare() {
    setTopChip('');
    main.innerHTML =
      '<h1>خصم صنف</h1>' +
      '<p class="sub">اكتب اسم الصنف — الجدول بيوريك السعر النهائي بعد الخصم في كل مخزن، والأرخص بيتعلّم لوحده.</p>' +
      '<div class="searchbox">' + ICON_SEARCH +
      '<input id="q" type="search" placeholder="اسم الصنف" autocomplete="off" /></div>' +
      '<div id="cmp-forms" class="form-chips"></div>' +
      '<div id="cmp-recent" class="recent"></div>' +
      '<div id="cmp-queue" class="chips" hidden></div>' +
      '<div id="cmp-query" class="cmp-query" hidden></div>' +
      '<div id="cmp-body"></div>' +
      '<div id="cmp-summary" class="muted small"></div>';

    var input = document.getElementById('q');
    paintRecent();
    var run = debounce(function () { paintFormChips(); doCompare(input.value); }, 200);
    input.addEventListener('input', run);
    /* V.328: شريحة الشكل = فلتر بضغطة */
    function paintFormChips() {
      var box = document.getElementById('cmp-forms');
      if (!box) return;
      var cur = searchFormOf(input.value).form;
      box.innerHTML = SEARCH_FORM_CHIPS.map(function (c) {
        return '<button type="button" class="form-chip' + (cur === c[1] ? ' on' : '') +
          '" data-form="' + c[1] + '" data-word="' + c[0] + '">' + c[0] + '</button>';
      }).join('');
    }
    var chipsBox = document.getElementById('cmp-forms');
    if (chipsBox) chipsBox.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-form]') : null;
      if (!b) return;
      var code = b.getAttribute('data-form');
      var word = b.getAttribute('data-word');
      var cur = searchFormOf(input.value);
      var base = cur.form ? cur.base : String(input.value || '').trim();
      if (!base) { toast('اكتب اسم الصنف الأول'); return; }
      input.value = (cur.form === code) ? base : (base + ' ' + word);
      paintFormChips();
      doCompare(input.value);
    });
    paintFormChips();
    input.focus();
    var body = document.getElementById('cmp-body');
    body.innerHTML = '<div class="empty">اكتب حرفين على الأقل من اسم الصنف.</div>';
    /* V.356: لو مفيش مخازن أصلًا نقولها من الأول، مش بعد البحث */
    DB.listWarehouses().then(function (list) {
      state.warehouses = list;
      if (!input.value.trim() && emptyStateKind(list) === 'no-warehouses') body.innerHTML = noWarehousesHtml();
    }).catch(function () {});
    body.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-copy]') : null;
      if (!btn) return;
      var it = state.compare.itemsById[btn.getAttribute('data-copy')];
      if (!it) return;
      var f = finalPriceOf(it);
      var txt = it.name + ' — ' + (f === null ? fmtPrice(it.price) : fmtPrice(f)) + ' (خصم ' + fmtPct(it.discount) + ')';
      copyText(txt).then(function () { toast('اتنسخ: ' + it.name); })
        .catch(function () { toast('مقدرتش أنسخ', true); });
    });
  }

  /* اللي بيتنسخ للمخزن: اسم الصنف بس — من غير خصم ولا سعر */
  function lineFor(it) {
    return P.canonName(it.name);
  }

  function fallbackCopy(txt) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.left = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try { ta.setSelectionRange(0, txt.length); } catch (e) {}
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        ok ? resolve(true) : reject(new Error('copy failed'));
      } catch (e) { reject(e); }
    });
  }

  /* بيرجع Promise في كل الحالات — على iOS الـ clipboard API ساعات بيرجع undefined */
  function copyText(txt) {
    var s = String(txt == null ? '' : txt);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      var p = null;
      try { p = navigator.clipboard.writeText(s); } catch (e) { p = null; }
      if (p && typeof p.then === 'function') {
        return p.then(function () { return true; }).catch(function () { return fallbackCopy(s); });
      }
    }
    return fallbackCopy(s);
  }

  /* ---------- بحث تقريبي (fuzzy) عربي/إنجليزي ---------- */
  var LEV_CACHE = {};
  function lev(a, b, maxD) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    if (Math.abs(la - lb) > maxD) return maxD + 1;
    var prev = new Array(lb + 1);
    var cur = new Array(lb + 1);
    for (var j = 0; j <= lb; j++) prev[j] = j;
    for (var i = 1; i <= la; i++) {
      cur[0] = i;
      var best = cur[0];
      for (var k = 1; k <= lb; k++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(k - 1) ? 0 : 1;
        var v = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
        cur[k] = v;
        if (v < best) best = v;
      }
      if (best > maxD) return maxD + 1;
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[lb];
  }

  function maxDistFor(len) {
    if (len < 6) return 0;      // أقل من ٦ حروف: مطابقة حرفية بس
    if (len <= 8) return 1;     // ٦–٨ حروف: غلطة حرف واحدة
    return 2;                   // ٩ وأكتر: غلطتين بحد أقصى
  }

  /* V.361: شظية اسم محفوظة من شيت قديم (قبل التجاهل التلقائي) ما
     تدخلش البحث — «ي» و«جم 60» و«صنف جديد» مش أصناف تتطلب */
  function isFragmentItem(it) {
    if (!it || !P.junkReason) return false;
    var why = P.junkReason(it.name, it.price, it.discount);
    if (why === 'كلمة شكل بس' || why === 'أرقام بس' || why === 'مش اسم صنف') return true;
    if (why === 'اسم قصير أو مقطوع') {
      var letters = String(it.name || '').replace(/[^\p{L}]/gu, '');
      return letters.length <= 1;
    }
    return false;
  }

  /* بتحمّل كل أصناف المخازن المحفوظة مرة واحدة في الذاكرة عشان البحث التقريبي */
  function loadSearchCorpus() {
    if (state.searchCorpus && state.searchCorpus.length) return Promise.resolve(state.searchCorpus);
    if (state.searchCorpusLoading) return state.searchCorpusLoading;
    var corpus = [];
    var healSk = [];   /* V.338: أصناف قديمة من غير هيكل — بنحسبه ونحفظه من غير رفع تاني */
    state.searchCorpusLoading = DB.listWarehouses().then(function (list) {
      state.warehouses = list;
      /* الشيتات المنتهية أو اللي لسه مبدأتش مش بتدخل البحث */
      return list.filter(function (w) { return sheetIncluded(w); });
    }).then(function (saved) {
      return saved.reduce(function (chain, w) {
      return chain.then(function () {
        function page(from) {
          return DB.pageItems(w.id, { fromSeq: from, limit: 2000 }).then(function (rows) {
            if (!rows || !rows.length) return;
            rows.forEach(function (it) {
              /* V.361: مفتاح البحث من غير علامة السعر */
              var nm = P.normalize(P.stripPriceMark ? P.stripPriceMark(it.name) : it.name);
              if (!nm) return;
              /* V.338: الهيكل بيتحسب وقت الرفع ويتخزن — والقديم بيتحسب هنا ويتحفظ لوحده */
              var sk = it.sk;
              if (!sk) { sk = P.skeletonOf(it.name); healSk.push({ id: it.id, sk: sk }); }
              /* V.342: الصفوف اللي محتاجة مراجعة بتظهر في البحث معلَّمة، مش بتختفي.
                 V.361: شظايا الأسماء القديمة بره البحث دفاعيًا */
              if (isFragmentItem(it)) return;
              corpus.push({
                id: it.id,
                wid: it.wid,
                n: nm,
                rv: it.needsReview ? 1 : 0,
                raw: it.name || '',
                compact: nm.replace(/ /g, ''),
                words: nm.split(' ').filter(function (x) { return x.length >= 3; }),
                /* V.345: مرادفات كلمات الاسم جاهزة مرة واحدة لبحث الحروف المتقطعة */
                al: nm.split(' ').filter(function (x) { return x.length >= 3; })
                  .reduce(function (acc, x) { return acc.concat(P.aliasForms(x)); }, []),
                sk: sk,
                soft: P.translitSoft(nm),
                phon: P.translitPhon(nm),
                form: (P.signatureOf(nm) || {}).form || '',
                nums: (nm.match(/[0-9]+(?:[.][0-9]+)?/g) || []).map(Number),
                ws: nm.split(/[^\p{L}\p{N}]+/u).map(function (w) {
                  return { raw: w, sk: P.translitSkeleton(w), soft: P.translitSoft(w), phon: P.translitPhon(w) };
                }).filter(function (x) { return x.sk.length >= 3; })
              });
            });
            if (rows.length < 2000) return;
            return page(rows[rows.length - 1].seq + 1);
          });
        }
        return page(0);
      });
      }, Promise.resolve());
    }).then(function () {
      /* V.338: نحدّث الأصناف القديمة بالهيكل في الخلفية — من غير ما نوقف البحث */
      if (healSk.length && DB.setItemSk) {
        /* V.338: التحديث القديم بيمشي في الخلفية على دفعات صغيرة — مش دفعة واحدة
           (قياس: ١.٥ مليون صنف = ٦ ثواني حساب + كتابة؛ لو اتعملوا مرة واحدة بيهنّج) */
        (function drain(list) {
          var at = 0;
          function step() {
            var slice = list.slice(at, at + 300);
            at += 300;
            slice.forEach(function (h) { try { DB.setItemSk(h.id, h.sk).catch(function () {}); } catch (e) {} });
            if (at < list.length) setTimeout(step, 120);
          }
          setTimeout(step, 300);
        })(healSk);
      }
      state.searchCorpus = corpus.length ? corpus : null;
      state.searchCorpusLoading = null;
      return corpus;
    }).catch(function (e) {
      state.searchCorpusLoading = null;
      throw e;
    });
    return state.searchCorpusLoading;
  }

  /* كلمات البحث + مقابلها من القاموس (عربي ↔ إنجليزي) */
  function expandTokens(tokens) {
    var out = tokens.slice();
    var seen = {};
    out.forEach(function (t) { seen[t] = 1; });
    tokens.forEach(function (t) {
      var cands = [state.dict.byAr['b:' + t], state.dict.byEn['b:' + t]];
      cands.forEach(function (e) {
        if (!e) return;
        [e.arKey, e.enKey].forEach(function (k) {
          if (!k) return;
          var v = String(k).replace(/^b:/, '');
          if (v && !seen[v]) { seen[v] = 1; out.push(v); }
        });
      });
    });
    return out;
  }

  /* كلمات البحث الصوتية + أرقامه (التركيز/الجرعة) */
  function queryParts(rawQuery) {
    var norm = P.normalize(rawQuery);
    if (!norm) return { words: [], nums: [] };
    var nums = (norm.match(/[0-9]+(?:[.][0-9]+)?/g) || []).map(Number);
    var words = [];
    norm.split(' ').forEach(function (w) {
      if (!w || w.length < 2 || /^[0-9.]+$/.test(w)) return;
      var forms = [w].concat(P.aliasForms(w));
      var group = [];
      forms.forEach(function (f) {
        var sk = P.translitSkeleton(f);
        var sf = P.translitSoft(f);
        if (sk.length < 3) return;
        group.push({ raw: f, sk: sk, soft: sf, phon: P.translitPhon(f) });
      });
      if (group.length) words.push(group);
    });
    return { words: words, nums: nums };
  }

  /* الكلمة بتطابق لو أي شكل من أشكالها (نفسها أو مرادفها) طابق */
  function anyFormMatches(group, it) {
    for (var g = 0; g < group.length; g++) {
      var qw = group[g];
      if (it.n.indexOf(qw.raw) >= 0) return true;
      for (var w = 0; w < it.ws.length; w++) {
        if (wordMatches(qw, it.ws[w])) return true;
      }
    }
    return false;
  }

  /* مقارنة المفتاح الصوتي: نفس الحروف الساكنة (أو البحث بادئة منها) */
  function phonMatches(a, b) {
    if (!a || !b) return false;
    if (a.length < 4 || b.length < 4) return false;
    if (a === b) return true;
    if (b.indexOf(a) === 0) return true;
    /* تسامح حرف واحد للأسماء الطويلة بس — عشان «بروستينال» ما تطابقش «باراسيتامول» */
    if (a.length >= 7 && Math.abs(a.length - b.length) <= 1 && lev(a, b, 1) <= 1) return true;
    return false;
  }

  /* مقارنة كلمة بكلمة: الجذر الصوتي متساوي + الحركات قريبة أوي */
  function wordMatches(qw, w) {
    if (!w) return false;
    /* جسر عربي ↔ إنجليزي: «باراسيتامول» = «paracetamol» */
    /* V.327: المفتاح الصوتي بيشيل الحروف المتحركة، فكلمات مختلفة تمامًا بتطلع نفس المفتاح
       («اموكسيل» و«ميوكوسول» = mksl). لازم الحرف الأول يتطابق قبل ما نعتبرهم نفس الاسم. */
    if (qw.phon && w.phon && qw.soft && w.soft && qw.soft.charAt(0) === w.soft.charAt(0) && phonMatches(qw.phon, w.phon)) {
      /* V.372: علامتان عربيتان مختلفتان بنفس الهيكل الصوتي (ميلوكين/مالكون
         = mlkn) ما يتطابقوش — التهجئة الحقيقية لنفس العلامة قريبة في
         الحروف نفسها (مسافة ≤2)، والجسر العربي↔اللاتيني زي ما هو. */
      var bothAr = /[\u0600-\u06FF]/.test(qw.raw || '') && /[\u0600-\u06FF]/.test(w.raw || '');
      if (!bothAr || lev(qw.soft, w.soft, 3) <= 2) return true;
    }
    if (!w.sk) return false;
    if (w.sk.indexOf(qw.sk) !== 0) return false;
    if (w.soft.charAt(0) !== qw.soft.charAt(0)) return false;
    var d = lev(w.soft, qw.soft, 3);
    if (d <= 1) return true;
    if (d === 2 && w.soft.length === qw.soft.length) return true;
    return false;
  }

  /* قلب الاسم (العلامة + أي كلمة وصفية زي فورت/اكسترا) لازم يتطابق كلمة كلمة:
     كلمة زيادة في الصنف = خط تاني من نفس العلامة، مش نفس الصنف.
     المقارنة صوتية عشان العربي يطابق اللاتيني وغلطة حرف واحد تعدّي. */
  function coreWordsMatch(aName, bName) {
    var aCore = String((P.signatureOf(aName || '') || {}).core || '').trim();
    var bCore = String((P.signatureOf(bName || '') || {}).core || '').trim();
    if (!aCore || !bCore) return false;
    var aw = aCore.split(' ').filter(function (w) { return !!w; });
    var bw = bCore.split(' ').filter(function (w) { return !!w; });
    if (aw.length !== bw.length) return false;
    function mk(w) {
      return { raw: w, sk: P.translitSkeleton(w), soft: P.translitSoft(w), phon: P.translitPhon(w) };
    }
    for (var i = 0; i < aw.length; i++) {
      var forms = [aw[i]].concat(P.aliasForms(aw[i]));
      var hit = false;
      for (var f = 0; f < forms.length && !hit; f++) {
        if (wordMatches(mk(forms[f]), mk(bw[i]))) hit = true;
      }
      if (!hit) return false;
    }
    return true;
  }

  /* مطابقة اسم طلبية بصنف: نفس القلب، وشكل وتركيز متوافقين.
     الصنف الناقص التركيز يعدّي كمرشح (مش معروف)، والتركيز المختلف ممنوع. */
  function orderNameMatch(query, itemName) {
    if (!P.concSame(query, itemName)) return false;
    if (!P.formSame(query, itemName)) return false;
    if (!coreWordsMatch(query, itemName)) return false;
    /* لو السؤال فيه شكل، أي رقم زيادة عن التركيز ده عدد عبوة ولازم يطابق */
    var qa = P.attrsOf(query);
    if (qa.forms && qa.forms.length) {
      var qConc = P.concVals(qa.conc).map(Number);
      var qVals = numsParts(query).vals.map(Number);
      var iVals = numsParts(itemName).vals.map(Number);
      for (var i = 0; i < qVals.length; i++) {
        if (qConc.indexOf(qVals[i]) >= 0) continue;
        if (iVals.indexOf(qVals[i]) < 0) return false;
      }
    }
    return true;
  }

  /* V.349: كلمة العلامة من الاسم مهما الشيت كتبها فين: شركة قبل الاسم
     («نوفارتس كتافلام») أو شكل/رقم في الأول («كريم لاميفين» / «50 مجم
     كتافلام») كانوا بيحطوا الصنف في سلة تانية أو يوقعوه من المقارنة أصلًا.
     بنتخطى الشركات والأشكال والوحدات وكلمات الخط، وأول كلمة اسم حقيقية
     هي العلامة. بتستخدم في سلة paintCompare وفي groupSameName معًا. */
  function brandWordOf(name) {
    var SKIP = {};
    ('نوفارتس novartis سانوفي sanofi فايزر pfizer ايفا eva فاركو pharco امون amoun ' +
     'الحكمه hikma جلاكسو gsk استرازينيكا astrazeneca ميرك merck باير bayer روش roche ' +
     'ابوت abbott ليلي lilly سيديكو cidico النيل ميديزن medizen فارم pharma ' +
     'قرص اقراص تاب كبسول كبسوله كبسولة معلق شراب امبول فيال لبوس نقط قطره كريم مرهم محلول فوار بخاخ بخاخه ' +
     'جل جيل لوشن لوسيون شامبو غسول مضمضه تحاميل اقماع ساشيت بودره مسحوق حقن اكياس كيس سبراي اسبراي صابون معجون استنشاق ' +
     'سيرم سيروم بالم رول بلسم زيت اسبري اسبرى قلم اقلام خرطوشه خراطيش ' +
     'tab tabs tablet tablets cap caps capsule syr syrup supp amp ampoule vial drop drops ' +
     'oint ointment cream gel eff spray sol solution lotion shampoo wash mouthwash powder sachet ' +
     'مجم ملجم مج جم جرام غم غرام مل ملي مللي ميكروجرام وحده مليون شريط شرايط علبه باكت كرتونه عبوه ' +
     'mg mcg ml gm g iu ' +
     'فورت فورتي فورته forte fort اكسترا extra بلس بلاس بالس plus ماكس max ادفانس advance advanced جونيور junior اطفال kids children child ' +
     'مغلف').split(' ').forEach(function (w) { SKIP[w] = 1; });
    /* V.361: علامة السعر (س ج/س ق) بره مفتاح العلامة */
    var toks = P.normalize(P.canonName(P.stripPriceMark ? P.stripPriceMark(name) : name)).split(' ').filter(function (t) { return !!t; });
    for (var i = 0; i < toks.length; i++) {
      var w = toks[i].replace(/[0-9].*$/, '');
      if (w.length >= 2 && !SKIP[w] && !SKIP[toks[i]]) return w;
    }
    var core = String((P.signatureOf(name || '') || {}).core || '').trim();
    return core.split(' ')[0] || '';
  }

  /* V.344: قاعدة زياد للتجميع في جدول المقارنة — الاسم متشابه والتركيز واحد
     يبقى صف واحد، مهما المخزن كتب كلمات زيادة في الاسم (شركة/وصف/أي كلمة).
     اللي لسه بيفرّق الصف عشان أمان الفلوس:
     - كلمات الخط (فورت/اكسترا/بلس/ادفانس/جونيور/اطفال): بروفين غير بروفين فورت.
     - حرف واحد بعد الاسم (فيتامين ك غير فيتامين د).
     - الشكل المتعارض لو الاتنين مذكورين (شراب غير اقراص، محلول غير مرهم).
     - التركيز: لازم يتساوى، ولو طرف مفيهوش تركيز خالص والتاني فيه يبقى صفين.
     - V.347: حجم الأنبوبة/الزجاجة (15 جم كريم، 100 مل شراب، 15 مل نقط) ده
       حجم عبوة مش تركيز: الناقص في طرف يتجمع («لاميفين كريم» = «لاميفين
       15 جم كريم»)، والمختلف في الطرفين يفرّق (15 جم غير 30 جم). النسبة %
       والتركيز الحقيقي (125/250 مجم) يفضلوا يفرّقوا زي ما هما.
     - عدد العبوة: بيفرّق بس لو الاتنين مذكورين ومختلفين (20 ق غير 30 ق)،
       ولو طرف مش ذاكر العدد يتجمع عادي. عدد الشرايط من غير عدد كلي يفرّق
       لو الطرف التاني ذاكر عدد عبوة («2 شريط» مجهولة العدد الكلي).
     البحث ومطابقة الطلبية زي ما هما (coreWordsMatch الصارمة) — دي للتجميع بس. */
  function groupSameName(aName, bName, allowMissingConc) {
    /* V.351: allowMissingConc للمقارنة بس — تركيز مذكور في شيت وناقص في
       التاني («ميجاليز 3000 مجم 30 قرص» قصاد «ميجاليز 30 قرص») يتجمعوا
       لو الشكل والعبوة متطابقين، والحسم بالسعر والغموض في clusterItems */
    var QUALIFIERS = {
      'فورت': 'forte', 'فورتي': 'forte', 'فورته': 'forte', 'forte': 'forte', 'fort': 'forte',
      'اكسترا': 'extra', 'extra': 'extra',
      'بلس': 'plus', 'بلاس': 'plus', 'بالس': 'plus', 'plus': 'plus',  /* V.357: آسيا بتكتب «بلاس» */
      'ماكس': 'max', 'max': 'max',
      'ادفانس': 'advance', 'advance': 'advance', 'advanced': 'advance',
      'جونيور': 'junior', 'junior': 'junior',
      'اطفال': 'kids', 'children': 'kids', 'child': 'kids', 'kids': 'kids',
      /* V.357: خطوط مركبة حقيقية من الشيتات — «تريتاس» غير «تريتاس كومب»،
         «ايزابريل» غير «ايزابريل كو»، «جليبتوباك» غير «جليبتوباك مت» (ميتفورمين) */
      'كومب': 'comb', 'comb': 'comb', 'كو': 'co', 'co': 'co',
      'مت': 'met', 'met': 'met'
    };
    var FORM_WORDS = {};
    ('قرص اقراص ق تاب كبسول كب شراب شر امبول امب امبوله فيال لبوس لب نقط قطره قط كريم كر مرهم مر ' +
     'محلول فوار بخاخ بخاخه جل جيل لوشن لوسيون شامبو غسول مضمضه تحاميل اقماع ساشيت بودره مسحوق حقن اكياس كيس سبراي اسبراي صابون معجون معلق كبسوله شريط شرايط استنشاق ' +
     'سيرم سيروم بالم رول بلسم زيت اسبري قلم اقلام خرطوشه خراطيش برطمان ' +
     'tab tabs tablet tablets cap caps capsule syr syrup supp amp ampoule ' +
     'vial drop drops oint ointment cream gel eff spray sol solution lotion shampoo wash mouthwash powder sachet serum balm roll oil pen').split(' ')
      .forEach(function (w) { FORM_WORDS[w] = 1; });
    var STRIP_WORDS = { 'شريط': 1, 'شرايط': 1, 'علبه': 1, 'باكت': 1, 'كرتونه': 1 };
    /* V.347: أشكال الحجم فيها (جم/مل) حجم عبوة مش تركيز */
    /* V.349: حجم الامبول/الفيال بالمل وغسول/مضمضة/بودرة حجم عبوة برضه */
    var SIZE_FORMS = { cream: 1, oint: 1, gel: 1, syr: 1, drop: 1, sol: 1, spray: 1, lotion: 1, shampoo: 1, amp: 1, vial: 1, wash: 1, mouthwash: 1, powder: 1, soap: 1, eff: 1, paste: 1, serum: 1, balm: 1, roll: 1, balsam: 1, oil: 1 };  /* V.357/V.360: صابون/فوار/معجون/سيرم/بالم حجمهم بالجرام أو المل حجم عبوة */

    var TAIL_SKIP = {};
    ('نوفارتس novartis سانوفي sanofi فايزر pfizer ايفا eva فاركو pharco امون amoun ' +
     'الحكمه hikma جلاكسو gsk استرازينيكا astrazeneca ميرك merck باير bayer روش roche ' +
     'ابوت abbott ليلي lilly سيديكو cidico النيل ميديزن medizen فارم pharma ' +
     'مغلف فيلم كوتد coated fct للبشره للشعر للوجه للجسم جديد اصلي مستورد محلي رقم نمره ' +
     'فورت فورتي فورته forte اكسترا extra بلس بلاس بالس plus ماكس max ادفانس advance جونيور junior اطفال kids كومب comb كو co مت met')
      .split(' ').forEach(function (w) { TAIL_SKIP[w] = 1; });
    function tokensOf(name) {
      return P.normalize(P.canonName(name).replace(/([0-9])\.([0-9])/g, '$1ع$2'))
        .split(' ').filter(function (t) { return !!t; });
    }
    function sideOf(name) {
      /* V.361: علامة السعر بتتشال من مفتاح التجميع بس — «رول اون س ج»
         و«رول اون» نفس الصف، والاسم المعروض ما بيتلمسش */
      name = P.stripPriceMark ? P.stripPriceMark(name || '') : (name || '');
      var core = String((P.signatureOf(name || '') || {}).core || '').trim();
      var coreWords = core.split(' ').filter(function (w) { return !!w; });
      var attrs = P.attrsOf(name);
      var np = numsParts(name);
      var toks = tokensOf(name);
      /* كلمات الخط في الاسم كله، مش القلب بس («بانادول 500 اكسترا») */
      var quals = {};
      toks.forEach(function (t) {
        var w = t.replace(/[0-9ع\/]/g, '');
        if (QUALIFIERS[w]) quals[QUALIFIERS[w]] = 1;
      });
      /* حرف واحد بعد العلامة جزء من هوية الصنف (فيتامين ك/د) */
      var letters = {};
      coreWords.slice(1).forEach(function (w) { if (w.length === 1) letters[w] = 1; });
      /* V.347: الشكل من attrsOf، و«لوشن/شامبو» مش في خريطة الأشكال أصلًا
         فبنلقطهم من الكلمات عشان حجمهم يتعامل كحجم عبوة */
      /* V.359: معلق وشراب نفس عيلة الشكل (كيورام 457 معلق = 457 شراب) */
      var forms = (attrs.forms || []).map(function (f) { return f === 'susp' ? 'syr' : f; });
      toks.forEach(function (t) {
        var w = t.replace(/[0-9ع\/]/g, '');
        if ((w === 'لوشن' || w === 'لوسيون' || w === 'lotion') && forms.indexOf('lotion') < 0) forms.push('lotion');
        if ((w === 'شامبو' || w === 'shampoo') && forms.indexOf('shampoo') < 0) forms.push('shampoo');
      });
      var sizeForm = forms.some(function (f) { return !!SIZE_FORMS[f]; });
      /* V.347: أرقام بوحدة بوحدتها الأصلية — attrsOf بيحوّل «15 جم» لـ15000mg
         فبيبان تركيز، وبيقص التركيز عند مكوّنين فحجم الزجاجة بيضيع أصلًا.
         هنا بنقرا كل «رقم + وحدة» زي ما هي، والتصنيف تركيز/حجم وقت المقارنة. */
      var concE = [];
      (function () {
        var raw = P.canonName(name);
        var norm = P.normalize(raw.replace(/([0-9])\.([0-9])/g, '$1ع$2'))
          .replace(/([0-9])ع([0-9])/g, '$1.$2');
        if (!norm) return;
        /* النسبة % تركيز حقيقي دايمًا (1% غير 2% كريم) */
        var pm = String(raw).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
          .match(/([0-9]+(?:\.[0-9]+)?)\s*%/g) || [];
        pm.forEach(function (x) {
          var v = parseFloat(String(x).replace('%', '').trim());
          if (isFinite(v)) concE.push({ v: v, u: '%' });
        });
        /* نفس قطع الشظية اللي في attrsOf: أرقام قبل أول كلمة اسم حقيقية مش تركيز */
        var scan = norm;
        var toks0 = norm.split(' ');
        var cut = 0;
        for (var ti0 = 0; ti0 < toks0.length; ti0++) {
          var w0 = toks0[ti0].replace(/[^\p{L}]/gu, '');
          if (w0.length >= 4 && !/^(مجم|ملجم|مج|جم|مل|قرص|اقراص|شريط|كيس|كبسول|امبول|فيال|لبوس|نقط|قطره|كريم|مرهم|شراب|فوار|محلول)$/.test(w0)) { cut = ti0; break; }
        }
        /* V.349: تركيز واحد قبل الاسم («50 مجم كتافلام») تركيز حقيقي مش شظية؛
           الشظية أرقام كتير قبل الاسم فتتقطع زي ما هي */
        if (cut > 0 && (toks0.slice(0, cut).join(' ').match(/[0-9]+(?:\.[0-9]+)?/g) || []).length >= 2)
          scan = toks0.slice(cut).join(' ');
        var UNIT = {
          'مجم': 'mg', 'ملجم': 'mg', 'مج': 'mg', 'mg': 'mg',
          'ميكروجرام': 'mcg', 'mcg': 'mcg',
          'جم': 'g', 'جرام': 'g', 'غم': 'g', 'غرام': 'g', 'g': 'g', 'gm': 'g',
          'مل': 'ml', 'ملي': 'ml', 'مللي': 'ml', 'ml': 'ml',
          'iu': 'iu', 'وحده': 'iu', 'وحدة': 'iu', 'مليون': 'mu'
        };
        /* V.349: حد كلمة بعد الوحدة — «مليون» مش «مل» و«gel» مش جرام */
        var re = /([0-9]+(?:\.[0-9]+)?)(?:\s*\/\s*([0-9]+(?:\.[0-9]+)?))?\s*(مجم|ملجم|مج|ميكروجرام|mcg|جرام|غرام|جم|غم|gm|g|مللي|ملي|مل|ml|iu|وحده|وحدة|مليون|mg)(?![A-Za-z\u0600-\u06FF])/g;
        var m;
        while ((m = re.exec(scan)) !== null) {
          var a = parseFloat(m[1]);
          var b = (m[2] !== undefined && m[2] !== '') ? parseFloat(m[2]) : null;
          var u = UNIT[m[3]] || '';
          if (!u || !isFinite(a)) continue;
          if (b !== null && isFinite(b)) {
            /* تركيب 80/10 مجم، أو كسر 1/2 مجم — تركيز حقيقي */
            if (a < b && a === 1) concE.push({ v: a / b, u: u });
            else { concE.push({ v: a, u: u }); concE.push({ v: b, u: u }); }
            continue;
          }
          /* «250 مجم/5 مل»: الـ5 مل مقام التركيز مش حجم الزجاجة */
          var denom = /\/\s*$/.test(scan.slice(0, m.index));
          concE.push({ v: a, u: u, denom: denom ? 1 : 0 });
        }
      })();
      /* V.359: تركيز مقلوب في الاسم نفسه («كيورام 5.312 شراب» = 312.5) —
         رقم صغير وثلاث خانات بعد الفاصلة في شيت بيقلب الأرقام */
      if (!concE.some(function (e) { return e.u === 'mg'; })) {
        var rm = P.canonName(name).match(/(?:^|\s)([0-9])\s*\.\s*([0-9]{3})(?:\s|-|$)/);
        if (rm) concE.push({ v: parseFloat(rm[2] + '.' + rm[1]), u: 'mg' });
      }
      /* أرقام من غير وحدة: عدد عبوة أو تركيز مكتوب من غير وحدة */
      var bare = np.vals.filter(function (v) { return !np.units[v]; });
      /* عدد الشرايط: يتجاهل لو العدد الكلي مكتوب وبيتقسم عليه (V.342)،
         وغير كده عدد عبوة مجهول الكلي */
      var stripUnknown = [];
      bare = bare.filter(function (v) {
        if (!np.unitOf || np.unitOf[v] !== 'strip') return true;
        var sv = parseFloat(v);
        var total = np.vals.some(function (o) {
          var ov = parseFloat(o);
          return o !== v && !np.unitOf[o] && ov > sv && ov % sv === 0;
        });
        if (!total) stripUnknown.push(v);
        return false;
      });
      /* أرقام في مكان العبوة: قبل كلمة الشكل أو ملزوقة فيها أو بعدها */
      var pack = {};
      toks.forEach(function (t, ti) {
        var xm = t.match(/^([0-9]+)x([0-9]+)$/);
        if (xm) { pack[String(parseInt(xm[1], 10) * parseInt(xm[2], 10))] = 1; return; }
        var m = t.match(/^([0-9]+(?:ع[0-9]+)?)(.*)$/);
        if (!m) return;
        var v = String(parseFloat(m[1].replace('ع', '.')));
        var rest = m[2] || '';
        if (rest && FORM_WORDS[rest]) { pack[v] = 1; return; }
        if (!rest) {
          var next = toks[ti + 1] || '';
          var prev = toks[ti - 1] || '';
          /* V.359: العبوة عدد قبل شكل معدود («12 قرص») — رقم قبل كريم/شراب
             تركيز («1% كريم»)، ورقم بعد الشكل بونص/سعر («12 ق - 18»،
             «12 قرص 180 ج») إلا لو مفيش عبوة تانية مذكورة */
          var COUNTABLE = { 'قرص':1,'اقراص':1,'ق':1,'تاب':1,'كبسول':1,'كب':1,'كبسوله':1,'امبول':1,'امب':1,'فيال':1,'لبوس':1,'ساشيت':1,'اكياس':1,'كيس':1,'تحاميل':1,'اقماع':1,'قلم':1,'اقلام':1,'خرطوشه':1,'خراطيش':1,'ك':1 };  /* V.360: قلم/خرطوشة عدد عبوة صريح */
          if (COUNTABLE[next]) pack[v] = 1;
          else if (COUNTABLE[prev] && !Object.keys(pack).length && parseFloat(v) <= 60) pack[v] = 1;
        }
      });
      /* V.360: «قلم»/«خرطوشة» مفرد من غير رقم = عبوة واحدة صريحة، فتفرّق
         عن «5 اقلام»؛ ولو العدد مكتوب («5 اقلام») هو اللي بيتحسب */
      if (!Object.keys(pack).length &&
          toks.some(function (t) { return t === 'قلم' || t === 'خرطوشه' || t === 'بالقلم' || t === 'بالخرطوشه'; }))
        pack['1'] = 1;
      /* V.349: العلامة من brandWordOf (شركة/شكل/رقم في الأول ما يفصلوش) */
      var brand = brandWordOf(name);
      /* V.360: كلمات القلب بعد العلامة (الكلمة التانية وطالع) — دي هوية
         خط المنتج لما العلامة قصيرة أو مفيش تركيز («بيبي ناب» غير
         «بيبي فييت»، «ايزيس نعناع» غير «ايزيس قرفة»). الشركات وكلمات
         الوصف العامة مش هوية فبتتشال قبل المقارنة. */
      var brandAt = coreWords.indexOf(brand);
      /* V.364: كلمات الهوية من الاسم كله مش القلب بس — القلب بيقف عند
         أول رقم، فـ«بروفين فلو 60 مل» ذيلها [فلو] و«بروفين 60 مل فلو
         معلق» ذيلها فاضي وكانوا صفين لنفس الصنف. الترتيب ما يفرقش:
         أي كلمة هوية بعد العلامة في أي مكان بتتحسب، والشركات (ابوت/
         البوت) والوحدات والأشكال مش هوية. */
      var UNIT_WORDS = { 'مجم':1,'ملجم':1,'مج':1,'جم':1,'جرام':1,'مل':1,'ملي':1,'مللي':1,'قرص':1,'اقراص':1,'ق':1,'كبسول':1,'كبسوله':1,'كيس':1,'اكياس':1,'امبول':1,'فيال':1,'لبوس':1,'شريط':1,'علبه':1,'وحده':1,'مليون':1,'mg':1,'ml':1,'gm':1,'g':1 };
      var tail = (brandAt >= 0 ? coreWords.slice(brandAt + 1) : coreWords.slice(1))
        .filter(function (w) { return w.length >= 2 && !TAIL_SKIP[w] && !FORM_WORDS[w]; });
      /* V.364: كلمات الاسم كله بعد العلامة — القلب بيقف عند أول رقم،
         فـ«بروفين فلو 60 مل» ذيل قلبها [فلو] و«بروفين 60 مل فلو معلق»
         ذيل قلبها فاضي وكانوا صفين لنفس الصنف. كلمة خط في قلب طرف
         لازم تتلاقى في اسم الطرف التاني كله أياً كان مكانها؛ وكلمة
         زيادة بعد الرقم لوحدها (نكهة/وصف) ما تفصلش — دي بتتعلّم
         بفرق السعر في صف الثقة زي ما هي. */
      var fullSeen = {};
      var fullTail = [];
      var brandTokAt = toks.indexOf(brand);
      (brandTokAt >= 0 ? toks.slice(brandTokAt + 1) : toks.slice(1)).forEach(function (t) {
        var w = t.replace(/[0-9ع\/\-\*]/g, '');
        if (w.length < 2 || UNIT_WORDS[w] || FORM_WORDS[w]) return;
        if ({ 'معلق':1,'ملق':1,'نقطه':1,'نقط':1,'قطره':1,'مهبلي':1,'مهبليه':1,'عين':1,'اذن':1,'انف':1,'فم':1,'موضعي':1,'جلدي':1,'البوت':1 }[w]) return;
        if (TAIL_SKIP[w] || (w.indexOf('ال') === 0 && TAIL_SKIP[w.slice(2)])) return;
        if (fullSeen[w]) return;
        fullSeen[w] = 1;
        fullTail.push(w);
      });
      return {
        coreWords: coreWords.length ? coreWords : (brand ? [brand] : []),
        brand: brand, tail: tail,
        tailForms: tail.map(function (w) {
          return [w].concat(P.aliasForms(w)).map(function (f) {
            return { raw: f, sk: P.translitSkeleton(f), soft: P.translitSoft(f), phon: P.translitPhon(f) };
          });
        }),
        fullTailForms: fullTail.map(function (w) {
          return [w].concat(P.aliasForms(w)).map(function (f) {
            return { raw: f, sk: P.translitSkeleton(f), soft: P.translitSoft(f), phon: P.translitPhon(f) };
          });
        }),
        quals: quals, letters: letters,
        forms: forms, concE: concE, sizeForm: sizeForm, bare: bare,
        pack: pack, stripUnknown: stripUnknown.sort(),
        brandForms: brand
          ? [brand].concat(P.aliasForms(brand)).map(function (w) {
              return { raw: w, sk: P.translitSkeleton(w), soft: P.translitSoft(w), phon: P.translitPhon(w) };
            })
          : []
      };
    }
    function setEq(a, b) {
      var ka = Object.keys(a), kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      return ka.every(function (k) { return !!b[k]; });
    }
    function subset(a, b) {
      return a.every(function (v) { return b.indexOf(v) >= 0; });
    }
    /* الأرقام من غير وحدة متوافقة لو واحدة جزء من التانية:
       عدد عبوة ناقص في طرف يتجمع، و20 قصاد 30 لأ */
    function bareOk(a, b) { return subset(a, b) || subset(b, a); }

    /* بيانات الاسم دالة نقية وبتتكرر في مقارنات كتير جوه السلة — كاش محدود */
    var cache = groupSameName._sideCache || (groupSameName._sideCache = {});
    /* V.360: عدّاد بدل Object.keys في كل مقارنة — الفحص على ٢٧ ألف صنف
       كان بيعدّ مفاتيح الكاش كله مع كل زوج وبيعلّق */
    if ((groupSameName._sideCacheN || 0) > 30000) {
      cache = groupSameName._sideCache = {};
      groupSameName._sideCacheN = 0;
    }
    var A = cache[aName];
    if (!A) { A = cache[aName] = sideOf(aName); groupSameName._sideCacheN = (groupSameName._sideCacheN || 0) + 1; }
    var B = cache[bName];
    if (!B) { B = cache[bName] = sideOf(bName); groupSameName._sideCacheN = (groupSameName._sideCacheN || 0) + 1; }
    if (!A.coreWords.length || !B.coreWords.length) return false;
    /* العلامة: أول كلمة في القلب، بتسامح الكتابة واللغة (كتافلام/كاتافلام/Cataflam) */
    var brandHit = false;
    /* علامة قصيرة (٥ حروف أو أقل): التطابق الصوتي واسع زيادة («موسكو»
       قصاد «ميشكا» نفس السلة الصوتية) — لازم الاسم نفسه حرفياً أو
       بديل لا/الـ المعروف، من غير تسامح صوتي/حرف. الطويلة زي ما هي. */
    if ((A.brand && A.brand.length <= 5) || (B.brand && B.brand.length <= 5)) {
      brandHit = A.brandForms.some(function (f) { return f.raw === B.brand; }) ||
        B.brandForms.some(function (f) { return f.raw === A.brand; });
    } else {
      A.brandForms.forEach(function (f) { if (wordMatches(f, B.brandForms[0])) brandHit = true; });
      B.brandForms.forEach(function (f) { if (wordMatches(f, A.brandForms[0])) brandHit = true; });
    }
    if (!brandHit) return false;
    if (!setEq(A.quals, B.quals)) return false;
    /* V.351: حرف واحد ناقص في طرف ما يفصلش («ميجاليز ش شراب» قصاد
       «ميجاليز شراب») — الحرف بيفرّق بس لو موجود في الطرفين ومختلف
       (فيتامين ك غير فيتامين د) */
    if (Object.keys(A.letters).length && Object.keys(B.letters).length &&
        !setEq(A.letters, B.letters)) return false;
    /* الشكل المتعارض بيفرّق، والناقص يعدّي */
    if (A.forms.length && B.forms.length &&
        !A.forms.some(function (f) { return B.forms.indexOf(f) >= 0; })) return false;
    /* عدد شرايط من غير عدد كلي: يفرّق لو الطرف التاني ذاكر عدد عبوة،
       ولو الاتنين كده لازم عدد الشرايط نفسه */
    if (A.stripUnknown.length && B.stripUnknown.length) {
      if (A.stripUnknown.join('+') !== B.stripUnknown.join('+')) return false;
    } else if (A.stripUnknown.length && Object.keys(B.pack).length) return false;
    else if (B.stripUnknown.length && Object.keys(A.pack).length) return false;
    /* V.347: فصل التركيز الحقيقي عن حجم العبوة. الحجم (جم/مل) في شكل
       موضعي/شراب/نقط/محلول/بخاخ/لوشن حجم أنبوبة أو زجاجة، مش تركيز.
       التصنيف بيبص على شكل الطرفين: شيت ممكن يكتب «لاميفين 15 جم» من غير
       كلمة كريم والتاني «لاميفين كريم» — بس بحارس مقدار لو الشكل ناقص في
       طرف الحجم، عشان «اوجمنتين 1 جم» ما يبقاش حجم قصاد «اوجمنتين شراب». */
    var pairSizeForm = A.sizeForm || B.sizeForm;
    function splitConc(side) {
      var trueC = [], size = [];
      var hasStrength = side.concE.some(function (e) {
        return e.u === 'mg' || e.u === 'mcg' || e.u === '%';
      });
      var hasDenomMl = side.concE.some(function (e) { return e.u === 'ml' && e.denom; });
      var syrSol = side.forms.indexOf('syr') >= 0 || side.forms.indexOf('sol') >= 0 ||
        A.forms.indexOf('syr') >= 0 || A.forms.indexOf('sol') >= 0 ||
        B.forms.indexOf('syr') >= 0 || B.forms.indexOf('sol') >= 0;
      side.concE.forEach(function (e) {
        var isSize = false;
        /* V.357: جرام كبير (١٠٠+) حجم عبوة دايمًا — لبن أطفال 400 جم و
           كال بريج «640 جم» قرص مكتوبة بغلط وحدة، مش تركيز 400 ألف مجم.
           و«40 مجم كريم» قصاد «40 جم كريم» غلط وحدة في شيت: مجم كبير في
           شكل موضعي حجم أنبوبة، تركيز الكريم الحقيقي نسبة % أو مجم صغير. */
        if (!e.denom && e.u === 'g' && e.v >= 100) isSize = true;
        else if (!e.denom && e.u === 'mg' && e.v >= 10 && pairSizeForm &&
            ['cream', 'oint', 'gel', 'soap', 'paste', 'eff', 'shampoo', 'lotion', 'spray', 'wash', 'mouthwash', 'serum', 'balm', 'roll', 'balsam', 'oil'].some(function (f) {
              return A.forms.indexOf(f) >= 0 || B.forms.indexOf(f) >= 0;
            })) { size.push(String(e.v) + 'g'); return; }
        if (!isSize && pairSizeForm && !e.denom && (e.u === 'g' || e.u === 'ml')) {
          /* «اموكسيل 250مجم 5مل شراب» من غير شرطة: الـ5 مل مقام تركيز
             مش زجاجة 5 مل — مل صغير مع تركيز مجم في شراب/محلول يفضل تركيز.
             النقط مستثناة: مل النقط حجم زجاجة دايمًا. */
          var denomLike = e.u === 'ml' && e.v <= 10 && hasStrength && syrSol &&
            side.forms.indexOf('drop') < 0;
          /* «شراب 1 جم/5 مل»: الجرام الصغير مع مقام مل تركيز مش حجم */
          var strengthG = e.u === 'g' && e.v <= 2 && hasDenomMl && syrSol;
          /* V.349: الجرام حجم أنبوبة في كريم/مرهم/جل/بودرة بس — في فيال/امبول
             «1 جم» كمية الدوا نفسها (تركيز)، وحجمهم بالمل بس */
          var gSizeForm = ['cream', 'oint', 'gel', 'powder', 'soap', 'eff', 'shampoo', 'lotion', 'spray', 'wash', 'mouthwash', 'paste', 'serum', 'balm', 'roll', 'balsam', 'oil'].some(function (f) {  /* V.357 */
            return A.forms.indexOf(f) >= 0 || B.forms.indexOf(f) >= 0;
          });
          if (!denomLike && !strengthG) {
            if (e.u === 'g') isSize = gSizeForm && (side.sizeForm || e.v >= 5);
            else isSize = side.sizeForm || e.v >= 10;
          }
        }
        if (isSize) { size.push(String(e.v) + e.u); return; }
        var v = e.v, u = e.u;
        if (u === 'g') { v = v * 1000; u = 'mg'; }
        else if (u === 'mu') { v = v * 1000000; u = 'iu'; }
        trueC.push(String(Math.round(v * 1000) / 1000) + u);
      });
      function uniqSort(x) {
        return x.filter(function (v, i) { return x.indexOf(v) === i; }).sort();
      }
      return { trueC: uniqSort(trueC), size: uniqSort(size) };
    }
    var ca = splitConc(A), cb = splitConc(B);
    /* V.360: الكلمة التانية جزء من العلامة لما العلامة قصيرة (٣ حروف أو
       أقل: بي/باي/ثري/سي/فور/ابي) أو مفيش تركيز حقيقي مذكور في طرف
       («بيبي ناب كريم» غير «بيبي فييت كريم»، «ايزيس نعناع» غير «ايزيس
       قرفة»، «ثري زد» غير «ثري وان»). بنقارن كلمات القلب بعد العلامة
       كلمة كلمة بتسامح الكتابة، وكلمة هوية زيادة في طرف واحد بس تفصل
       برضه — عند الشك نفصل أحسن من ما ندمج، والصف بيظهر معلّم
       «ممكن يكون نفس الصنف» بدل اختيار صامت. */
    var shortBrand = (A.brand && A.brand.length <= 3) || (B.brand && B.brand.length <= 3);
    if (shortBrand || !ca.trueC.length || !cb.trueC.length) {
      /* V.364: كل كلمة خط في قلب طرف لازم تتلاقى في اسم الطرف التاني
         كله (قبل الرقم أو بعده) — «فلو» قبل الحجم هي «فلو» بعده */
      function tailCovered(side, other) {
        return side.tailForms.every(function (forms) {
          return other.fullTailForms.some(function (oForms) {
            return forms.some(function (f) { return wordMatches(f, oForms[0]); }) ||
              oForms.some(function (f) { return wordMatches(f, forms[0]); });
          });
        });
      }
      if (!tailCovered(A, B) || !tailCovered(B, A)) return false;
      /* V.364: كلمات خط معروفة بتفرّق في أي مكان في الاسم — «بروفين
         60 مل فلو» غير «بروفين 60 مل» حتى لو فلو بعد الرقم */
      /* بخار/فايبور/ريليز كلمات خط هنا: الاستنشاق والفوار مش مترادفات
         في التجميع الصارم — الدمج بالسعر بس بيجمعهم لما العلامة
         والسعر العام وعدد الأكياس يتطابقوا (تأكيد المالك لمجموعة 130) */
      var LINE_ANY = { 'فلو':1,'flu':1,'كولد':1,'cold':1,'نايت':1,'night':1,'بخار':1,'فايبور':1,'ريليز':1 };
      function lineWords(side) {
        return side.fullTailForms.map(function (f) { return f[0].raw; })
          .filter(function (w) { return LINE_ANY[w]; }).sort().join('+');
      }
      if (lineWords(A) !== lineWords(B)) return false;
    }
    /* V.360: عدد عبوة صريح مذكور في الطرفين ومختلف يفرّق دايمًا، حتى
       لو مفيش تركيز («قلم» عبوة واحدة قصاد «5 اقلام») */
    var packA = Object.keys(A.pack), packB = Object.keys(B.pack);
    if (packA.length && packB.length && packA.join('+') !== packB.join('+')) return false;
    /* الحجم مذكور في الطرفين ومختلف = عبوتين مختلفتين السعر (15 جم غير 30 جم،
       زجاجة 100 مل غير 200 مل). الناقص في طرف يتجمع زي عدد العبوة. */
    if (ca.size.length && cb.size.length && ca.size.join('+') !== cb.size.join('+')) return false;
    /* التركيز الحقيقي — V.359: تقريب الشيتات للتركيز (312 قصاد 312.5،
       457 قصاد 456.25) نفس الصنف، بسماحية نسبية صغيرة 0.5% */
    if (ca.trueC.length && cb.trueC.length) {
      if (ca.trueC.length !== cb.trueC.length) return false;
      for (var ci = 0; ci < ca.trueC.length; ci++) {
        var ma = ca.trueC[ci].match(/^([0-9.]+)(.*)$/), mb = cb.trueC[ci].match(/^([0-9.]+)(.*)$/);
        if (!ma || !mb || ma[2] !== mb[2]) return false;
        var va = parseFloat(ma[1]), vb = parseFloat(mb[1]);
        /* V.361: من غير حد أدنى 0.5 — 5 غير 5.2، و312 هي 312.5 تقريب شيت */
        if (Math.abs(va - vb) > Math.max(va, vb) * 0.005) return false;
      }
      /* V.359: أرقام زيادة من غير وحدة (بونص «-18»، سعر في الاسم «180 ج»،
         «س ج») ما تفصلش مدام التركيز واحد — اللي يفرّق عدد عبوة مذكور
         في الطرفين ومختلف بس */
      var pa = Object.keys(A.pack), pb = Object.keys(B.pack);
      if (pa.length && pb.length && pa.join('+') !== pb.join('+')) return false;
      return true;
    }
    if (!ca.trueC.length && !cb.trueC.length) {
      /* V.349: بخاخ/كريم/شراب... حجم بوحدة في طرف ورقم عاري في التاني
         («150 مل بخاخه» قصاد «بخاخه - 25») الرقم العاري تفصيلة حجم مكتوبة
         من غير وحدة (جرام/مل مختصرة) مش تركيز، فيتجمعوا وفلتر السعر
         >3 أضعاف هو الحارس. الرقمين العاريين المختلفين في الاتنين
         («بخاخه 25» قصاد «بخاخه 50») يفضلوا صفين: دول حجمين مختلفين
         مكتوبين بنفس الصيغة. */
      if (pairSizeForm && (!!ca.size.length) !== (!!cb.size.length)) {
        var bareSide = ca.size.length ? B : A;
        var sizeSide = ca.size.length ? A : B;
        return bareOk(sizeSide.bare, bareSide.bare) || bareOk(sizeSide.bare, []);
      }
      /* مفيش تركيز بوحدة في الاتنين: الرقم الزيادة لازم يكون عدد عبوة،
         غير كده ده تركيز مكتوب من غير وحدة في طرف واحد بس فيفرّق */
      if (!bareOk(A.bare, B.bare)) return false;
      var big = A.bare.length >= B.bare.length ? A : B;
      var small = big === A ? B : A;
      return big.bare.every(function (v) {
        /* V.364: بونص صغير بعد حجم متطابق مذكور في الطرفين ما يفصلش
           («بروفين شراب 150 مل-ابوت- 20» = «بروفين 150 مل شراب») —
           نفس قاعدة البونص مع التركيز، بحارس مقدار عشان تركيز مكتوب
           من غير وحدة (250/500) يفضل يفرّق */
        var bonus = ca.size.length && cb.size.length &&
          ca.size.join('+') === cb.size.join('+') && parseFloat(v) <= 30;
        return small.bare.indexOf(v) >= 0 || !!big.pack[v] || bonus;
      });
    }
    /* طرف فيه تركيز بوحدة والتاني لأ: التاني لازم يكون كاتب نفس التركيز
       من غير وحدة («بروفين 400 20 قرص» = «بروفين 400 مجم 20 قرص»)،
       ولو مش كاتبه خالص يبقى تركيز مجهول قصاد معروف = صفين */
    var withConc = ca.trueC.length ? A : B;
    var withTrue = ca.trueC.length ? ca.trueC : cb.trueC;
    var noConc = ca.trueC.length ? B : A;
    var rest = noConc.bare.slice();
    if (allowMissingConc) return bareOk(rest, withConc.bare);
    for (var i = 0; i < withTrue.length; i++) {
      var cv = parseFloat(withTrue[i]);
      var at = rest.indexOf(String(cv));
      if (at < 0 && cv >= 1000) at = rest.indexOf(String(cv / 1000));   /* 1 = 1 جم */
      /* V.359: تقريب تركيز من غير وحدة (312 قصاد 312.5 مجم) */
      if (at < 0) {
        for (var ri = 0; ri < rest.length; ri++) {
          var rv = parseFloat(rest[ri]);
          if (isFinite(rv) && Math.abs(rv - cv) <= cv * 0.005) { at = ri; break; }   /* V.361 */
        }
      }
      if (at < 0) return false;
      rest.splice(at, 1);
    }
    /* V.359: أرقام زيادة (بونص/سعر) ما تفصلش، عدد عبوة مختلف مذكور يفرّق */
    var pnc = Object.keys(noConc.pack), pwc = Object.keys(withConc.pack);
    if (pnc.length && pwc.length && pnc.join('+') !== pwc.join('+')) return false;
    return true;
  }

  /* V.351: التركيز الحقيقي المذكور بوحدة في الاسم (مجم/ميكروجرام/%/وحدة) —
     حجم الزجاجة والأنبوبة (مل/جم في شكل موضعي) مش تركيز */
  function statedConcOf(name) {
    var a = P.attrsOf(name);
    if (!a.conc) return '';
    var sizeForm = (a.forms || []).some(function (f) {
      return ['cream', 'oint', 'gel', 'syr', 'drop', 'sol', 'spray', 'lotion', 'shampoo', 'amp', 'vial', 'wash', 'mouthwash', 'powder', 'soap', 'eff', 'paste', 'serum', 'balm', 'roll', 'balsam', 'oil'].indexOf(f) >= 0;  /* V.357 */
    });
    var parts = String(a.conc).split('/').map(function (x) {
      var m = String(x).match(/^([0-9]+(?:\.[0-9]+)?)(mg|mcg|g|ml|iu|%)$/);
      if (!m) return '';
      var v = parseFloat(m[1]), u = m[2];
      if (u === 'ml') return '';
      if (u === 'g') { if (sizeForm) return ''; v = v * 1000; u = 'mg'; }
      /* V.357: attrsOf بيحوّل الجرام لمجم أصلًا («15 جم كريم» = 15000mg)
         فحجم الأنبوبة كان بيبان تركيز مذكور ويمنع دمج التركيز الناقص.
         في شكل موضعي، مجم كبير جاي من جرام (concG) = حجم عبوة مش تركيز. */
      if (u === 'mg' && sizeForm && a.concG && v >= 5000) return '';
      return String(Math.round(v * 1000) / 1000) + u;
    }).filter(function (x) { return !!x; });
    return parts.sort().join('+');
  }

  /* V.351: تجميع أصناف المقارنة في صفوف — نفس منطق paintCompare بالحرف،
     مستخرج عشان فحص الشيتات يستخدمه على كل الأصناف المحفوظة.
     مرحلتين: تجميع صارم (groupSameName)، وبعدين دمج التركيز الناقص:
     صف من غير تركيز مذكور يندمج في صف التركيز المذكور بس لو هو المرشح
     الوحيد (مفيش تركيزين مختلفين يتنازعوا عليه) وأسعار القائمة قريبة
     (نسبة ≤1.3) — الغامض يفضل صف لوحده وفحص الشيتات يعلمه. */
  function clusterItems(items, opts) {
    /* V.369: الدمج بالسعر شغال فعلياً بقرار المالك (راجع عيّنة الـ30
       وقال «شغّله») — العرض والطلب و«الأعلى خصم» على الصفوف المدمجة.
       opts.splitKeys: مفاتيح مجموعات فصلها المستخدم بدوسة واحدة،
       ما ترجعش تندمج على جهازه. */
    var splitKeys = {};
    ((opts && opts.splitKeys) || []).forEach(function (k) { splitKeys[k] = 1; });
    /* تركيز مركّب بمكوّنات مفصولة بشرطة مائلة («5 / 10 / 1000 مجم»،
       «١٠٠٠/٥/١٠» من غير وحدة): attrsOf بياخد آخر مكوّنين بس
       («10/1000mg») وstatedConcOf كان بيوقع المكوّن اللي من غير وحدة
       فيبقى «1000mg» للتركيزين 10 و25 معاً — تعارض صريح ما اتشافش
       واندمجوا بالسعر واثقين (عيّنة 30 صف #5). هنا بنقرا المكوّنات
       كلها من الاسم نفسه. الشرطة العارية بمكوّنين («٥٫١٢/١٥٠» مقلوبة)
       مش دليل كافي لوحدها؛ العارية بتلاتة أو أكتر، أو أي عدد بوحدة،
       دليل تركيز. مكوّن ساكت في طرف (مجموعة جزئية) مش تعارض. */
    function concComponentsOf(name) {
      /* «2 . 5» مكوّن واحد مش شرطة جديدة — النقطة بتتحمي من normalize */
      var norm = P.normalize(P.canonName(P.stripPriceMark ? P.stripPriceMark(name || '') : (name || ''))
        .replace(/([0-9])\s*\.\s*([0-9])/g, '$1ع$2')).replace(/([0-9])ع([0-9])/g, '$1.$2');
      /* مكوّنات بوحدة لكل مكوّن («10 مجم/ 2.5 مجم/ 5 مجم») */
      var unitVals = [];
      var ure = /([0-9]+(?:\.[0-9]+)?)\s*(?:مجم|ملجم|مج|ميكروجرام|mcg|mg|%)(?![A-Za-z\u0600-\u06FF])/g, um;
      while ((um = ure.exec(norm))) unitVals.push(parseFloat(um[1]));
      if (unitVals.length >= 2) return { vals: unitVals, slash: true, bare: false };
      var m = norm.match(/([0-9]+(?:\.[0-9]+)?(?:\s*\/\s*[0-9]+(?:\.[0-9]+)?)+)\s*(مجم|ملجم|مج|جرام|جم|مل|وحده|وحدة|mcg|mg|ml|gm|g|iu|%)?/);
      if (m) {
        var vals = m[1].split('/').map(function (x) { return parseFloat(x); })
          .filter(function (v) { return isFinite(v); });
        if (vals.length >= 2 && (m[2] || vals.length >= 3))
          return { vals: vals, slash: true, bare: !m[2] };
      }
      var k = statedConcOf(name);
      if (!k) return null;
      var vs = k.split('+').map(function (x) { return parseFloat(x); })
        .filter(function (v) { return isFinite(v); });
      return vs.length ? { vals: vs, slash: false, bare: false } : null;
    }
    function concConflictOf(aName, bName) {
      var A = concComponentsOf(aName), B = concComponentsOf(bName);
      if (!A || !B) return false;
      function subset(X, Y) {
        var rest = Y.vals.slice();
        return X.vals.every(function (v) {
          for (var i = 0; i < rest.length; i++) {
            if (Math.abs(v - rest[i]) <= Math.max(v, rest[i]) * 0.005) {
              rest.splice(i, 1); return true;
            }
          }
          return false;
        });
      }
      return !subset(A, B) && !subset(B, A);
    }

    /* أدوات تحليل الاسم المشتركة بين الدمج بالسعر وحكم الثقة —
       كلمات النسخة (بلس/عادة صريحة)، الهوية، العبوة والحجم بالجرام/مل،
       وكلمات العرض. «جم» حجم عبوة مش تركيز: statedConcOf بيوقعها في
       الأشكال الموضعية وpackInfo كان بياخد مل بس، فـ30 جم قصاد 40 جم
       عدّت من غير تعارض — هنا الحجم بيتقاس صراحة. */
    var VERSION = {
      'فورت': 'forte', 'فورتي': 'forte', 'فورته': 'forte', 'forte': 'forte', 'fort': 'forte',
      'اكسترا': 'extra', 'extra': 'extra',
      'بلس': 'plus', 'بلاس': 'plus', 'بالس': 'plus', 'plus': 'plus',
      'ماكس': 'max', 'max': 'max',
      'ادفانس': 'advance', 'advance': 'advance', 'advanced': 'advance',
      'جونيور': 'junior', 'junior': 'junior',
      'اطفال': 'kids', 'children': 'kids', 'child': 'kids', 'kids': 'kids',
      'كومب': 'comb', 'comb': 'comb', 'كو': 'co', 'co': 'co',
      'مت': 'met', 'met': 'met',
      'نايت': 'night', 'night': 'night', 'سينس': 'sens'
    };
    var SKIPW = {};
    ('اوبتيزورب اوبتیزورب عاده عادي العاده العادي ريجولار regular مغلف فيلم كوتد coated fct جديد اصلي مستورد محلي ' +
     'نوفارتس novartis سانوفي sanofi فايزر pfizer ايفا eva فاركو pharco امون amoun ' +
     'الحكمه hikma جلاكسو gsk استرازينيكا astrazeneca ميرك merck باير bayer روش roche ' +
     'ابوت abbott البوت ليلي lilly سيديكو cidico النيل ميديزن medizen فارم pharma ' +
     'قرص اقراص ق تاب كبسول كب كبسوله كبسولة شراب شر معلق امبول امب امبوله فيال لبوس لب ' +
     'نقط قطره قط كريم كر مرهم مر محلول فوار فواره بخاخ بخاخه جل جيل لوشن لوسيون شامبو ' +
     'غسول مضمضه تحاميل اقماع ساشيت ساشيه بودره بودرة مسحوق حقن حقنه اكياس كيس سبراي اسبراي ' +
     'صابون صابونه معجون سيرم سيروم بالم رول بلسم زيت اسبري قلم اقلام خرطوشه خراطيش برطمان ' +
     'شريط شرايط استنشاق بخار فايبور ريليز علبه باكت كرتونه عبوه للبشره للشعر للوجه للجسم رقم نمره ' +
     'مجم ملجم مج جم جرام غم غرام مل ملي مللي ميكروجرام وحده مليون ' +
     'tab tabs tablet tablets cap caps capsule syr syrup supp amp ampoule vial drop drops ' +
     'oint ointment cream gel eff spray sol solution lotion shampoo wash mouthwash powder ' +
     'sachet serum balm roll oil pen mg mcg ml gm g iu and اند').split(' ')
      .forEach(function (w) { SKIPW[w] = 1; });
    var FAM = { tab: 'solid', cap: 'solid', eff: 'eff', syr: 'syr', susp: 'syr' };
    function toksOf(name) {
      return P.normalize(P.canonName(P.stripPriceMark ? P.stripPriceMark(name || '') : (name || '')))
        .split(' ').filter(function (t) { return !!t; });
    }
    function versionSet(name) {
      var toks = toksOf(name), set = {};
      toks.forEach(function (t) {
        var w = t.replace(/[0-9]/g, '');
        if (VERSION[w]) set[VERSION[w]] = 1;
        /* «عادة/عادي/ريجولار» كلمة نسخة صريحة عكس ادفانس/بلس/فورت/
           اكسترا/ماكس (كورتوبكت ادفانس قصاد عادة اندمجوا واثقين) */
        if (w === 'عاده' || w === 'عادي' || w === 'العاده' || w === 'العادي' ||
            w === 'ريجولار' || w === 'regular') set.plain = 1;
      });
      var hasCold = toks.indexOf('كولد') >= 0 || toks.indexOf('cold') >= 0;
      var hasFlu = toks.indexOf('فلو') >= 0 || toks.indexOf('flu') >= 0;
      if (hasCold && hasFlu) set.coldflu = 1;
      else if (hasFlu) set.flu = 1;
      else if (hasCold) set.cold = 1;
      /* استثناء المالك: «عاده ادفانس» في اسم واحد — عادة هنا حشو
         مش نسخة عكسية، فبتتسقط ويفضل ادفانس بس (مجموعة بانادول) */
      if (set.plain && Object.keys(set).length > 1) delete set.plain;
      return set;
    }
    function identityWords(name) {
      var brand = brandWordOf(name);
      var seenBrand = false, outW = [], seen = {};
      toksOf(name).forEach(function (t) {
        var w = t.replace(/[0-9]/g, '');
        if (!seenBrand && w === brand) { seenBrand = true; return; }
        if (w.length < 2 || SKIPW[w] || VERSION[w]) return;
        if (w === 'كولد' || w === 'فلو' || w === 'cold' || w === 'flu') return;
        if (seen[w]) return;
        seen[w] = 1; outW.push(w);
      });
      return outW;
    }
    function packInfo(name) {
      var toks = toksOf(name);
      var COUNT = { 'قرص':1,'اقراص':1,'ق':1,'تاب':1,'كبسول':1,'كبسوله':1,'كبسولة':1,'كيس':1,'اكياس':1,'امبول':1,'فيال':1,'لبوس':1,'ساشيت':1,'تحاميل':1,'اقماع':1,'قلم':1,'اقلام':1,'خرطوشه':1,'خراطيش':1 };
      var total = '', strip = '';
      toks.forEach(function (t, ti) {
        var m = t.match(/^([0-9]+(?:\.[0-9]+)?)(.*)$/);
        if (!m) return;
        var v = String(parseFloat(m[1])), rest = m[2] || '', next = toks[ti + 1] || '';
        if (COUNT[rest] || COUNT[next]) { if (!total) total = v; }
        else if (rest === 'شريط' || rest === 'شرايط' || next === 'شريط' || next === 'شرايط') {
          if (!strip) strip = v;
        }
      });
      var a = P.attrsOf(name);
      var size = String(a.conc || '').split('/').filter(function (x) { return /ml$/.test(x); }).join('+');
      return { total: total, strip: strip, size: size };
    }
    function formFams(name) {
      var set = {};
      (P.attrsOf(name).forms || []).forEach(function (f) { set[FAM[f] || f] = 1; });
      return Object.keys(set);
    }
    function setKeysEq(a, b) {
      var ka = Object.keys(a), kb = Object.keys(b);
      return ka.length === kb.length && ka.every(function (k) { return !!b[k]; });
    }
    function wordIn(w, arr) {
      return arr.some(function (x) {
        return x === w || (w.length >= 5 && x.length >= 5 && lev(w, x) <= 1);
      });
    }
    /* التركيز المركّب بمكوّناته كلها — concConflictOf بره */
    function concConflict(aName, bName) { return concConflictOf(aName, bName); }
    /* كلمات العرض مفرّقة (المالك، عيّنة #20 «عرض خاص»): صف فيه
       عرض/بونص/هدية/1+1/مجاني ما يندمجش بالسعر مع صف عادي —
       العرض ممكن يكون عبوة أو كمية مختلفة بنفس السعر العام */
    var OFFERW = { 'عرض':1, 'بونص':1, 'هديه':1, 'مجاني':1, 'مجانيه':1, 'خاص':1 };
    function hasOffer(name) {
      if (/1\s*\+\s*1/.test(String(name || ''))) return true;
      return toksOf(name).some(function (t) {
        return !!OFFERW[t.replace(/[0-9]/g, '')];
      });
    }
    /* «عادة/عادي» نسخة صريحة قصاد بلس/فورت — سكوتها في شيت تاني
       حل (أ)، لكن جوه نفس المخزن بلس + عادة منتجين مختلفين */
    function versionSetStrict(name) { return versionSet(name); }
    function sizeAmountsOf(name) {
      var norm = P.normalize(P.canonName(P.stripPriceMark ? P.stripPriceMark(name || '') : (name || '')));
      var out = [], re = /([0-9]+(?:\.[0-9]+)?)\s*(جم|جرام|غرام|غم|مل|ملي|مللي|gm|ml)(?![A-Za-z\u0600-\u06FF])/g, m;
      while ((m = re.exec(norm))) {
        var u = (m[2] === 'مل' || m[2] === 'ملي' || m[2] === 'مللي' || m[2] === 'ml') ? 'ml' : 'g';
        out.push(String(parseFloat(m[1])) + u);
      }
      return out.sort();
    }
    function bareNumsOf(name) {
      /* أرقام من غير وحدة ولا عدد عبوة ولا مكوّن تركيز («ابتاميل 1»
         قصاد «2»): رقم عاري مختلف = منتج مختلف */
      var toks = toksOf(name), out = [];
      var UNIT = { 'مجم':1,'ملجم':1,'مج':1,'جم':1,'جرام':1,'مل':1,'وحده':1,'قرص':1,'اقراص':1,'ق':1,'كبسول':1,'كبسوله':1,'كيس':1,'اكياس':1,'امبول':1,'فيال':1,'لبوس':1,'شريط':1,'شرايط':1,'mg':1,'ml':1,'gm':1,'g':1,'iu':1,'%':1 };
      toks.forEach(function (t, ti) {
        if (!/^[0-9]+(?:\.[0-9]+)?$/.test(t)) return;
        var prev = toks[ti - 1] || '', next = toks[ti + 1] || '';
        if (UNIT[next] || prev === '/' || next === '/') return;
        out.push(String(parseFloat(t)));
      });
      return out.sort();
    }
    function identicalNameOf(aName, bName) {
      function k(n) {
        return P.normalize(P.canonName(P.stripPriceMark ? P.stripPriceMark(n || '') : (n || '')));
      }
      return k(aName) === k(bName);
    }
    /* اختلاف صريح بين اسمين: تركيز، حجم جم/مل، رقم عاري، كلمة نسخة
       (بلس/عادة/سكوت)، كلمات هوية، شكل، عرض، عبوة. جوه نفس المخزن
       أي اختلاف صريح = منتجين مختلفين (قاعدة المالك بعد عيّنة
       الأنماط) — الدمج بس للاسم المتطابق (تكرار حقيقي). */
    function explicitDiffOf(aName, bName) {
      if (identicalNameOf(aName, bName)) return false;
      if (concConflictOf(aName, bName)) return true;
      function arrEq(a, b) { return a.length === b.length && a.every(function (x, i) { return x === b[i]; }); }
      if (!arrEq(sizeAmountsOf(aName), sizeAmountsOf(bName))) return true;
      if (!arrEq(bareNumsOf(aName), bareNumsOf(bName))) return true;
      if (!setKeysEq(versionSetStrict(aName), versionSetStrict(bName))) return true;
      var ia = identityWords(aName).slice().sort(), ib = identityWords(bName).slice().sort();
      if (!arrEq(ia, ib)) return true;
      var fa = formFams(aName).sort(), fb = formFams(bName).sort();
      if (!arrEq(fa, fb)) return true;
      if (hasOffer(aName) !== hasOffer(bName)) return true;
      var pa = packInfo(aName), pb = packInfo(bName);
      if (pa.total !== pb.total || pa.strip !== pb.strip) return true;
      return false;
    }

    var byBase = {};
    (items || []).forEach(function (it) {
      if (!it || !it.name) return;
      var sig = P.signatureOf(it.name);
      if (!sig.core && !brandWordOf(it.name)) return;
      var brandWord = brandWordOf(it.name) || String(sig.core).split(' ')[0] || sig.core;
      var base = 's:' + (P.translitPhon(canonBrand(brandWord)) || canonBrand(brandWord));
      if (!byBase[base]) byBase[base] = [];
      byBase[base].push(it);
    });
    var out = [];
    /* V.351: سلة علامة ضخمة (فحص ٢٠ ألف صنف) تتقسم بالشكل والعبوة والحجم
       قبل المقارنات الزوجية، وإلا الفحص يعلّق على موبايل العميل */
    function subKeyOf(name) {
      var a = P.attrsOf(name);
      var size = String(a.conc || '').split('/').filter(function (x) { return /ml$/.test(x); }).join('+');
      return (a.forms || []).join('+') + '|' + (a.pack || '') + '|' + size;
    }
    Object.keys(byBase).forEach(function (base) {
      var bucket = byBase[base];
      var parts = [bucket];
      if (bucket.length > 250) {
        var bySub = {};
        bucket.forEach(function (it) {
          var k = subKeyOf(it.name);
          if (!bySub[k]) bySub[k] = [];
          bySub[k].push(it);
        });
        parts = Object.keys(bySub).map(function (k) { return bySub[k]; });
      }
      parts.forEach(function (arr) {
      if (arr.length > 250) {
        /* سلة لسه ضخمة بعد التقسيم: تجميع بالتوقيع الحرفي بس، من غير
           مقارنات زوجية — الفحص لازم يخلص على موبايل ضعيف */
        var bySig = {};
        arr.forEach(function (it) {
          var sig = P.signatureOf(it.name);
          var k = String(sig.core || '') + '|' + (sig.form || '') + '|' + (sig.nums || '');
          if (!bySig[k]) bySig[k] = { base: base, items: [] };
          bySig[k].items.push(it);
        });
        Object.keys(bySig).forEach(function (k) { out.push(bySig[k]); });
        return;
      }
      var parent = arr.map(function (_, i) { return i; });
      var members = arr.map(function (_, i) { return [i]; });
      function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
      var pairCache = {};
      function samePair(i, j, loose) {
        var a = arr[i].name, b = arr[j].name;
        var k = (loose ? 'L' : 'S') + '|' + (a < b ? a + '||' + b : b + '||' + a);
        if (!(k in pairCache)) pairCache[k] = groupSameName(a, b, !!loose);
        return pairCache[k];
      }
      function tryUnion(x, y) {
        var rx = find(x), ry = find(y);
        if (rx === ry) return false;
        /* V.360: حد الدمج بالتسلسل — العضو الجديد بيتقارن بقلب العنقود
           وبكل أعضائه، مش بأي عضو واحد يعدّيه (أ=ب وب=ج ما تخليش أ=ج
           لو أ وج مش نفس الصنف). الدمج الصارم والدمج التركيز الناقص
           الاتنين بيشترطوا توافق كل الأزواج عبر العنقودين. */
        for (var a = 0; a < members[rx].length; a++)
          for (var b = 0; b < members[ry].length; b++)
            if (!samePair(members[rx][a], members[ry][b], false)) return false;
        parent[ry] = rx;
        members[rx] = members[rx].concat(members[ry]);
        members[ry] = [];
        return true;
      }
      for (var i = 0; i < arr.length; i++)
        for (var j = i + 1; j < arr.length; j++)
          if (find(i) !== find(j) && samePair(i, j, false)) tryUnion(i, j);
      var clusters = [];
      var seenRoot = {};
      arr.forEach(function (it, idx) {
        var r = find(idx);
        if (!seenRoot[r]) { seenRoot[r] = { base: base, items: [] }; clusters.push(seenRoot[r]); }
        seenRoot[r].items.push(it);
      });
      /* دمج التركيز الناقص */
      function concKeyOf(cluster) {
        var keys = {};
        cluster.items.forEach(function (it) {
          var k = statedConcOf(it.name);
          if (k) keys[k] = 1;
        });
        var ks = Object.keys(keys);
        return ks.length === 1 ? ks[0] : (ks.length ? '*' : '');
      }
      function priceClose(a, b) {
        var pa = a.items.map(function (it) { return it.price; }).filter(function (v) { return typeof v === 'number' && v > 0; });
        var pb = b.items.map(function (it) { return it.price; }).filter(function (v) { return typeof v === 'number' && v > 0; });
        if (!pa.length || !pb.length) return true;
        var ma = pa.sort(function (x, y) { return x - y; })[Math.floor(pa.length / 2)];
        var mb = pb.sort(function (x, y) { return x - y; })[Math.floor(pb.length / 2)];
        return Math.max(ma, mb) / Math.min(ma, mb) <= 1.3;
      }
      function looseCompat(a, b) {
        for (var x = 0; x < a.items.length; x++)
          for (var y = 0; y < b.items.length; y++) {
            var ia = a.items[x], ib = b.items[y];
            var ok = groupSameName(ia.name, ib.name, true);
            if (!ok) return false;
          }
        return priceClose(a, b);
      }
      var changed = true;
      while (changed) {
        changed = false;
        for (var c = 0; c < clusters.length && !changed; c++) {
          if (concKeyOf(clusters[c]) !== '') continue;
          var cands = [];
          for (var d = 0; d < clusters.length; d++) {
            if (d === c || !concKeyOf(clusters[d]) || concKeyOf(clusters[d]) === '*') continue;
            if (looseCompat(clusters[c], clusters[d])) cands.push(d);
          }
          if (cands.length === 1) {
            clusters[cands[0]].items = clusters[cands[0]].items.concat(clusters[c].items);
            clusters.splice(c, 1);
            changed = true;
          }
        }
      }
      clusters.forEach(function (cl) { out.push(cl); });
      });
    });
    /* مرحلة الدمج بالسعر (بانادول، مرحلة 2 — قبل العنوان والشارة):
       صفوف منفصلة لنفس الصنف بصيغ كتابة مختلفة (شريط قصاد 48 قرص،
       500 مجم مذكورة في شيت وساكتة في تاني) بتتجمع لو: سعر القائمة
       متطابق ±1% + نفس عيلة الشكل + اسم متوافق + مفيش تعارض صريح.
       السمة الساكتة مش تعارض، و«N شريط» قصاد «M قرص» متوافقين لو
       السعر العام واحد. التعارض الصريح يمنع مهما كان السعر: تركيزان
       مذكوران مختلفان، أو كلمتا نسخة مختلفتان مذكورتان في الطرفين
       (حل أ: سكوت طرف عن النسخة مش تعارض)، أو شكلان مختلفان، أو
       عبوة كلية مذكورة في الطرفين ومختلفة.
       حد التسلسل: مكوّن المرشحين ما يندمجش إلا لو كل أزواجه متوافقة
       (clique) — اسم ساكت بيطابق مرشحين متنافسين (تركيزين/نسختين)
       يفضل منفصل. مجموعة 130 (استنشاق بخار / فوار 10 كيس / كولد اند
       فلو فايبور ريليز استنشاق 10 اكياس) المالك أكد إنها نفس الصنف:
       «فوار/استنشاق/بخار» مش مترادفات لكل الأدوية، بتتعامل كوصف شكل
       مش هوية جوه المرحلة دي بس، ولما العلامة وكلمات الهوية والسعر
       العام ±1% وعدد الأكياس المذكور يتطابقوا كلهم. الشارة «اتجمّع
       بالسعر» وزرار الفصل بيطبقوا عليها زي باقي الصفوف (V.369).
       العلامة القصيرة (≤3 حروف) بره المرحلة أصلاً. الثقة بتتحسب
       بعد الدمج زي ما هي (V.361) — الدمج لوحده ما يخليش الصف واثق. */
    (function priceMergeStage() {
      function itemCompat(aName, bName) {
        var ba = brandWordOf(aName), bb = brandWordOf(bName);
        if (!ba || !bb || ba.length <= 3 || bb.length <= 3) return false;
        /* علامة قصيرة (≤٥): الدمج بالسعر ما يعتمدش على تطابق صوتي —
           الاسم نفسه أو بديل لا/الـ بس («موسكو» غير «ميشكا») */
        if (ba.length <= 5 || bb.length <= 5) {
          var exactBrand = ba === bb ||
            (P.aliasForms && (P.aliasForms(ba).indexOf(bb) >= 0 ||
                              P.aliasForms(bb).indexOf(ba) >= 0));
          if (!exactBrand) return false;
        }
        /* V.372: العلامة نفسها لازم تتطابق — هيكل صوتي واحد لعلامتين
           عربيتين مختلفتين (ميلوكين/مالكون) مش دليل نفس الصنف */
        function mkBrand(w) {
          return { raw: w, sk: P.translitSkeleton(w), soft: P.translitSoft(w), phon: P.translitPhon(w) };
        }
        if (ba !== bb && !wordMatches(mkBrand(ba), mkBrand(bb)) &&
            !wordMatches(mkBrand(bb), mkBrand(ba))) return false;
        var va = versionSet(aName), vb = versionSet(bName);
        if (Object.keys(va).length && Object.keys(vb).length && !setKeysEq(va, vb)) return false;
        if (hasOffer(aName) !== hasOffer(bName)) return false;
        if (concConflict(aName, bName)) return false;
        var fa = formFams(aName), fb = formFams(bName);
        if (fa.length && fb.length && !fa.some(function (f) { return fb.indexOf(f) >= 0; })) return false;
        var pa = packInfo(aName), pb = packInfo(bName);
        if (pa.total && pb.total && pa.total !== pb.total) return false;
        if (pa.strip && pb.strip && pa.strip !== pb.strip) return false;
        if (pa.size && pb.size && pa.size !== pb.size) return false;
        /* حجم جم/مل مذكور في الطرفين ومختلف (30 جم ضد 40 جم) تعارض
           صريح، ورقم عاري مختلف (1 ضد 2) تعارض كمان — المالك */
        var sa = sizeAmountsOf(aName), sb = sizeAmountsOf(bName);
        if (sa.length && sb.length && sa.join('+') !== sb.join('+')) return false;
        var na = bareNumsOf(aName), nb = bareNumsOf(bName);
        if (na.length && nb.length && na.join('+') !== nb.join('+')) return false;
        var ia = identityWords(aName), ib = identityWords(bName);
        var subAB = ia.every(function (w) { return wordIn(w, ib); });
        var subBA = ib.every(function (w) { return wordIn(w, ia); });
        if (!subAB && !subBA) return false;
        return true;
      }
      function medianPrice(cl) {
        var ps = cl.items.filter(function (it) {
          return typeof it.price === 'number' && isFinite(it.price) && it.price > 0 &&
            !(P.priceMarkOf && P.priceMarkOf(it.name) === 'old');
        }).map(function (it) { return it.price; }).sort(function (x, y) { return x - y; });
        return ps.length ? ps[Math.floor(ps.length / 2)] : null;
      }
      function clusterCompat(a, b, priceTol) {
        var ma = medianPrice(a), mb = medianPrice(b);
        if (!ma || !mb || Math.max(ma, mb) / Math.min(ma, mb) > (priceTol || 1.01)) return false;
        for (var x = 0; x < a.items.length; x++)
          for (var y = 0; y < b.items.length; y++)
            if (!itemCompat(a.items[x].name, b.items[y].name)) return false;
        /* مخزن واحد بصنفين (قاعدة المالك بعد عيّنة الأنماط، بتلغي
           بند 7 القديم اللي كان بيسمح بنفس السعر والشكل): الدمج
           بالسعر ما يحطش صنفين من نفس المخزن في صف واحد إلا لو
           الاسم متطابق (تكرار حقيقي). أي اختلاف — حجم، رقم، كلمة
           نسخة، بلس/عادة — صفين منفصلين حتى لو نفس السعر والشكل. */
        var byWidB = {};
        b.items.forEach(function (it) { (byWidB[it.wid] = byWidB[it.wid] || []).push(it); });
        for (var i = 0; i < a.items.length; i++) {
          var over = byWidB[a.items[i].wid];
          if (!over) continue;
          for (var j = 0; j < over.length; j++) {
            if (!identicalNameOf(a.items[i].name, over[j].name)) return false;
          }
        }
        return true;
      }
      var stats = { mergedGroups: 0, mergedRows: 0, unresolvedComponents: 0, unresolvedRows: 0,
        confidentGroups: 0, sampleGroups: [],
        silentVersionGroups: 0 };
      /* مخزن واحد بتركيزين مختلفين جوه صف واحد ممنوع حتى لو نفس
         السعر والشكل (المالك، #5): صف صارم فيه التعارض ده أصلاً
         ما يدخلش دمج بالسعر، والمكوّن المدموج كله يتراجع زوج زوج
         جوه نفسه مش عبر العناقيد بس */
      function sameWhConcConflict(items) {
        for (var i = 0; i < items.length; i++)
          for (var j = i + 1; j < items.length; j++)
            if (items[i].wid === items[j].wid &&
                explicitDiffOf(items[i].name, items[j].name)) return true;
        return false;
      }
      function mergeReasonOf(comp) {
        var items = [];
        comp.forEach(function (i) { items = items.concat(out[i].items); });
        var reasons = ['سعر عام واحد ±1%'];
        var concSilent = items.some(function (it) { return !concComponentsOf(it.name); });
        var concStated = items.some(function (it) { return !!concComponentsOf(it.name); });
        if (concSilent && concStated) reasons.push('التركيز ساكت في طرف ومذكور في التاني');
        else if (concStated) reasons.push('التركيز المذكور متوافق');
        var verSilent = items.some(function (it) { return !Object.keys(versionSet(it.name)).length; });
        var verStated = items.filter(function (it) { return Object.keys(versionSet(it.name)).length; });
        if (verSilent && verStated.length) {
          var vw = {};
          verStated.forEach(function (it) {
            Object.keys(versionSet(it.name)).forEach(function (k) { vw[k] = 1; });
          });
          reasons.push('كلمة نسخة (' + Object.keys(vw).join('/') + ') مذكورة في طرف وساكتة في التاني');
        }
        var formWords = {};
        items.forEach(function (it) {
          toksOf(it.name).forEach(function (t) {
            if (['شريط','شرايط','قرص','اقراص','كبسول','كبسوله','استنشاق','فوار','كيس','اكياس','شراب','معلق','كريم','جل','جيل'].indexOf(t) >= 0)
              formWords[t] = 1;
          });
        });
        if (Object.keys(formWords).length > 1)
          reasons.push('صيغ شكل مختلفة لنفس العيلة (' + Object.keys(formWords).join(' قصاد ') + ')');
        var packSilent = items.some(function (it) { return !packInfo(it.name).total; });
        var packStated = items.some(function (it) { return !!packInfo(it.name).total; });
        if (packSilent && packStated) reasons.push('عدد العبوة ساكت في طرف ومذكور في التاني');
        var idSets = items.map(function (it) { return identityWords(it.name); });
        var extra = {};
        idSets.forEach(function (set) {
          set.forEach(function (w) {
            if (!idSets.every(function (o) { return wordIn(w, o); })) extra[w] = 1;
          });
        });
        if (Object.keys(extra).length)
          reasons.push('كلمات هوية زيادة في طرف (' + Object.keys(extra).slice(0, 3).join('، ') + ') والباقي متوافق');
        if (items.every(function (it) { return hasOffer(it.name); }) && items.length)
          reasons.push('كل الأطراف فيها كلمة عرض');
        return reasons.join(' + ');
      }
      var byBasePM = {};
      out.forEach(function (cl, idx) {
        cl.priceMerged = false;
        var p = medianPrice(cl);
        if (!p) return;
        (byBasePM[cl.base] = byBasePM[cl.base] || []).push(idx);
      });
      var absorbed = {};
      Object.keys(byBasePM).forEach(function (base) {
        var idxs = byBasePM[base].slice().sort(function (x, y) {
          return medianPrice(out[x]) - medianPrice(out[y]);
        });
        var adj = {};
        idxs.forEach(function (i) { adj[i] = {}; });
        for (var a = 0; a < idxs.length; a++) {
          for (var b = a + 1; b < idxs.length; b++) {
            var pa = medianPrice(out[idxs[a]]), pb = medianPrice(out[idxs[b]]);
            if (pb / pa > 1.01) break;
            if (clusterCompat(out[idxs[a]], out[idxs[b]])) {
              adj[idxs[a]][idxs[b]] = 1;
              adj[idxs[b]][idxs[a]] = 1;
            }
          }
        }
        var visited = {};
        idxs.forEach(function (start) {
          if (visited[start]) return;
          var comp = [], stack = [start];
          visited[start] = 1;
          while (stack.length) {
            var cur = stack.pop();
            comp.push(cur);
            Object.keys(adj[cur]).forEach(function (nb) {
              if (!visited[nb]) { visited[nb] = 1; stack.push(+nb); }
            });
          }
          if (comp.length < 2) return;
          var edges = 0;
          comp.forEach(function (i) { edges += Object.keys(adj[i]).length; });
          edges = edges / 2;
          var clique = edges === comp.length * (comp.length - 1) / 2;
          /* حارس المنافس: صف ساكت عن تركيز/نسخة ما يندمجش لو فيه صف
             بره المكوّن متوافق معاه وسعره قريب (≤1.3) — ده مرشح
             متنافس (تركيز تاني) حتى لو سعره مش متطابق ±1% */
          var hasCompetitor = false;
          if (clique && comp.length <= 12) {
            var inComp = {};
            comp.forEach(function (i) { inComp[i] = 1; });
            for (var ci2 = 0; ci2 < comp.length && !hasCompetitor; ci2++) {
              for (var oi = 0; oi < idxs.length; oi++) {
                if (inComp[idxs[oi]]) continue;
                if (clusterCompat(out[comp[ci2]], out[idxs[oi]], 1.3)) {
                  hasCompetitor = true; break;
                }
              }
            }
          }
          var compItems = [];
          comp.forEach(function (i) { compItems = compItems.concat(out[i].items); });
          if (!clique || comp.length > 12 || hasCompetitor ||
              sameWhConcConflict(compItems)) {
            stats.unresolvedComponents++;
            stats.unresolvedRows += comp.length;
            comp.forEach(function (i) { out[i].priceMergeCandidate = true; });
            return;
          }
          comp.sort(function (x, y) { return x - y; });
          /* مفتاح المجموعة للفصل بدوسة واحدة: العلامة + أسماء
             الأصناف المطبّعة — ثابت عبر البحث على نفس الشيتات */
          var mergeKey = base + '|' + compItems.map(function (it) {
            return P.normalize(P.canonName(it.name || ''));
          }).filter(function (v, i, arr) { return arr.indexOf(v) === i; })
            .sort().join('|');
          if (splitKeys[mergeKey]) {
            comp.forEach(function (i) { out[i].priceMergeSplit = true; });
            return;
          }
          stats.mergedGroups++;
          stats.mergedRows += comp.length - 1;
          /* مجموعة فيها كلمة نسخة مذكورة في طرف وساكتة في التاني
             (بعد توحيد التهجئة: فورتي=فورت، بالس=بلس) — للمالك */
          var verStatedAny = compItems.some(function (it) {
            return Object.keys(versionSet(it.name)).length; });
          var verSilentAny = compItems.some(function (it) {
            return !Object.keys(versionSet(it.name)).length; });
          if (verStatedAny && verSilentAny) stats.silentVersionGroups++;
          /* قياس المالك في «فحص الشيتات» على الدمج الشغال نفسه:
             مجموعات واثقة + عيّنة عشوائية ٣٠ مجموعة مدموجة
             (reservoir) من بيانات الجهاز */
          var ps = compItems.map(function (it) { return it.price; })
            .filter(function (v) { return typeof v === 'number' && v > 0; });
          var spread = ps.length > 1 ? Math.max.apply(null, ps) / Math.min.apply(null, ps) : 1;
          var whTwo = false;
          for (var wi = 0; wi < compItems.length && !whTwo; wi++)
            for (var wj = wi + 1; wj < compItems.length; wj++)
              if (compItems[wi].wid === compItems[wj].wid &&
                  (explicitDiffOf(compItems[wi].name, compItems[wj].name) ||
                   (typeof compItems[wi].price === 'number' && typeof compItems[wj].price === 'number' &&
                    Math.abs(compItems[wi].price - compItems[wj].price) /
                      Math.min(compItems[wi].price, compItems[wj].price) > 0.02))) whTwo = true;
          if (spread <= 1.02 && !whTwo) stats.confidentGroups++;
          var sampleEntry = {
            from: comp.length, reason: mergeReasonOf(comp),
            items: compItems.map(function (it) {
              return { wid: it.wid, name: it.name, price: it.price, discount: it.discount };
            })
          };
          if (stats.sampleGroups.length < 30) stats.sampleGroups.push(sampleEntry);
          else {
            var slot = Math.floor(Math.random() * stats.mergedGroups);
            if (slot < 30) stats.sampleGroups[slot] = sampleEntry;
          }
          var head = out[comp[0]];
          head.priceMerged = true;
          head.priceMergeFrom = comp.length;
          head.priceMergeReason = mergeReasonOf(comp);
          head.priceMergeKey = mergeKey;
          for (var k = 1; k < comp.length; k++) {
            head.items = head.items.concat(out[comp[k]].items);
            absorbed[comp[k]] = 1;
          }
        });
      });
      if (Object.keys(absorbed).length) {
        var kept = out.filter(function (_, idx) { return !absorbed[idx]; });
        out.length = 0;
        kept.forEach(function (cl) { out.push(cl); });
      }
      out.priceMergeStats = stats;
    })();
    /* V.361: ثقة الصف — سعر القائمة المطبوع واحد في كل المخازن، ففرق
       أكتر من ٢٪ بين المخازن أو مخزن واحد بصنفين مختلفين (سعر مختلف
       بأكتر من ٢٪ أو تركيز مذكور مختلف) معناه الصف مش مؤكد: بيظهر
       مكدّس بأسمائه وسبب من كلمتين، وبره «الأعلى خصم» الأخضر، من غير
       رسالة معطلة. علامات السعر بتتحسم قبل الحكم: «س ق» سعر قديم
       بيخرج من الحساب، و«س ج» سعر جديد يكسب، وقاعدة د: مخزن واحد
       بسعر جديد أعلى من الباقي بفرق لحد ٥٠٪ الصف واثق بملحوظة
       «سعر جديد X، والباقي لسه Y» — أكبر من كده أو جديد أقل يتعلم. */
    out.forEach(function (cl) {
      cl.confident = true;
      cl.confReason = '';
      cl.priceNote = '';
      cl.dupNote = '';
      cl.items.forEach(function (it) {
        it.priceMark = P.priceMarkOf ? P.priceMarkOf(it.name) : '';
        it.priceOld = '';
      });
      function validPrice(it) {
        return typeof it.price === 'number' && isFinite(it.price) && it.price > 0;
      }
      /* «س ق» سعر قديم معلن — يتعلم ويخرج من الأرخص والأعلى خصم */
      cl.items.forEach(function (it) {
        if (it.priceMark === 'old') it.priceOld = 'سعر قديم، اتأكد من المخزن';
      });
      /* صنف من غير علامة في نفس مخزن «س ج» وبسعر مختلف = الخاسر القديم */
      var newByWh = {};
      cl.items.forEach(function (it) {
        if (it.priceMark === 'new' && validPrice(it)) {
          (newByWh[it.wid] = newByWh[it.wid] || []).push(it.price);
        }
      });
      cl.items.forEach(function (it) {
        if (it.priceMark || !validPrice(it) || !newByWh[it.wid]) return;
        var differs = newByWh[it.wid].some(function (v) {
          return Math.abs(v - it.price) / Math.min(v, it.price) > 0.02;
        });
        if (differs) it.priceOld = 'سعر قديم؟';
      });
      var eff = cl.items.filter(function (it) { return validPrice(it) && !it.priceOld; });
      var ps = eff.map(function (it) { return it.price; });
      cl.priceSpread = ps.length > 1
        ? Math.max.apply(null, ps) / Math.min.apply(null, ps) : 1;
      /* مخزن بصنفين: سعرين مختلفين بأكتر من ٢٪، أو تركيزين مذكورين
         مختلفين، جوه نفس المخزن بعد استبعاد السعر القديم المعلن */
      /* التركيز المركّب بمكوّناته كلها — «5/10/1000» غير «5/25/1000»
         حتى لو statedConcOf شافهم «1000mg» الاتنين (#5) */
      function concDiffers(aName, bName) { return concConflictOf(aName, bName); }
      var sameWhTwo = false;
      var byWhEff = {};
      eff.forEach(function (it) { (byWhEff[it.wid] = byWhEff[it.wid] || []).push(it); });
      Object.keys(byWhEff).forEach(function (wid) {
        var arr = byWhEff[wid];
        for (var i = 0; i < arr.length; i++) {
          for (var j = i + 1; j < arr.length; j++) {
            var a = arr[i], b = arr[j];
            if (Math.abs(a.price - b.price) / Math.min(a.price, b.price) > 0.02) sameWhTwo = true;
            if (concDiffers(a.name, b.name)) sameWhTwo = true;
            /* قاعدة المالك: مخزن بمنتجين مختلفين بنفس السعر (حجم
               جم، رقم عاري، بلس/عادة، كلمة هوية) الصف مش واثق —
               الدمج بس للاسم المتطابق ويتعلم «مكرر في المخزن» */
            if (explicitDiffOf(a.name, b.name)) sameWhTwo = true;
            else if (identicalNameOf(a.name, b.name)) cl.dupNote = 'مكرر في المخزن';
          }
        }
      });
      /* قاعدة د: سعر جديد واحد أعلى من الباقي بفرق لحد ٥٠٪ */
      var newPrices = [];
      var restPrices = [];
      eff.forEach(function (it) {
        if (it.priceMark === 'new') { if (newPrices.indexOf(it.price) < 0) newPrices.push(it.price); }
        else restPrices.push(it.price);
      });
      var ruleD = false;
      if (newPrices.length === 1 && restPrices.length) {
        var np = newPrices[0];
        var restMax = Math.max.apply(null, restPrices);
        var restMin = Math.min.apply(null, restPrices);
        if (np > restMax && np / restMax <= 1.5 && restMax / restMin <= 1.02 && !sameWhTwo) {
          ruleD = true;
          function fmtN(v) { return String(Math.round(v * 100) / 100); }
          cl.priceNote = 'سعر جديد ' + fmtN(np) + '، والباقي لسه ' + fmtN(restMax);
        }
      }
      if (sameWhTwo) {
        cl.confident = false;
        cl.confReason = 'مخزن بصنفين';
      } else if (!ruleD && cl.priceSpread > 1.02) {
        cl.confident = false;
        cl.confReason = 'فرق سعر';
      }
    });
    return out;
  }

  /* V.351: فحص الشيتات الذاتي — التطبيق يراجع نفسه بعد رفع الشيتات ويوري
     المستخدم ملحوظات بسيطة بدل ما يكتشف الغلط صنف صنف في البحث:
     خصم مشكوك مقلوب، خصم بعيد عن باقي المخازن، صفين شبه بعض ما اتجمعوش،
     سعر/خصم ناقص، وصفوف محتاجة مراجعة. دالة نقية على البيانات المحفوظة،
     من غير سيرفر. المدخل: مخازن [{id,name}] وأصناف [{wid,name,price,discount,...}] */
  function auditSheets(warehouses, items) {
    var whName = {};
    (warehouses || []).forEach(function (w) { whName[w.id] = w.name || ''; });
    var findings = [];
    var list = (items || []).filter(function (it) { return it && it.name; });
    function add(kind, it, reason) {
      findings.push({
        kind: kind, wid: it.wid, whName: whName[it.wid] || '',
        name: it.name, itemId: it.id, reason: reason
      });
    }
    list.forEach(function (it) {
      var swap = discSwapOf(it.discount);
      if (swap !== null && !it.discountOk && !it.discountFixed)
        add('suspect', it, 'خصم مشكوك: ' + it.discount + '% — المقصود غالباً ' + swap + '%؟');
      if (it.price === null || it.price === undefined ||
          it.discount === null || it.discount === undefined)
        add('missing', it, 'ناقص ' + ((it.price === null || it.price === undefined) ? 'سعر' : 'خصم'));
      if (it.needsReview)
        add('review', it, 'محتاج مراجعة' + (it.flag ? ': ' + it.flag : ''));
    });
    var clusters = clusterItems(list, {
      splitKeys: (typeof priceSplitKeys === 'function') ? priceSplitKeys() : []
    });
    clusters.forEach(function (cl) {
      /* أحسن صنف من كل مخزن في الصف (زي جدول المقارنة) */
      var byWh = {};
      cl.items.forEach(function (it) {
        var cur = byWh[it.wid];
        /* V.361: السعر القديم ما يمثلش المخزن في الفحص */
        if (it.priceOld && cur && !cur.priceOld) return;
        var f = finalPriceOf(it), cf = cur ? finalPriceOf(cur) : null;
        if (!cur || (cur.priceOld && !it.priceOld) ||
            (f !== null && (cf === null || f < cf) && !(it.priceOld && !cur.priceOld)))
          byWh[it.wid] = it;
      });
      var row = Object.keys(byWh).map(function (wid) { return byWh[wid]; });
      var flags = rowDiscFlags(row.map(function (it) {
        return { discount: typeof it.discount === 'number' ? it.discount : null, suspect: !!(P.ambiguousCandidateOf(it, 'discount') || P.ambiguousCandidateOf(it, 'price')) };
      }));
      /* V.357: على الشيتات الحقيقية أغلب «خصم بعيد» حقيقي: خصم صفر في
         شيت آسيا وباقي المخازن ~٢٥٪، أو عرض خاص عند مخزن. اللي كان كاذب
         صف أسعاره بعيدة أصلًا (دمج غلط/عبوة مختلفة) — ده ما نعلّموش هنا.
         والصفر يتقال بصياغته الحقيقية بدل «بعيد» العامة. */
      var rowPrices = row.map(function (it) { return it.price; })
        .filter(function (v) { return typeof v === 'number' && v > 0; });
      var priceRatio = rowPrices.length > 1
        ? Math.max.apply(null, rowPrices) / Math.min.apply(null, rowPrices) : 1;
      /* V.360: حارس السعر في الفحص — صف فرق سعر قائمته أكتر من ٣ أضعاف
         دمج مشكوك أو عبوة مش موضحة، يتعلم بدل ما يعدي ساكت */
      if (cl.priceSpread > 3) {
        var repS = row[0] || cl.items[0];
        findings.push({
          kind: 'spread', wid: repS.wid, whName: whName[repS.wid] || '',
          name: repS.name, itemId: repS.id,
          reason: 'فرق سعر القائمة جوه الصف ' + (Math.round(cl.priceSpread * 10) / 10) +
            ' أضعاف — ممكن دمج غلط أو عبوة مختلفة، راجعه'
        });
      }
      if (priceRatio > 1.5) return;
      var rowDiscs = row.map(function (it) { return it.discount; })
        .filter(function (v) { return typeof v === 'number'; })
        .sort(function (x, y) { return x - y; });
      var medDisc = rowDiscs.length
        ? rowDiscs[Math.floor(rowDiscs.length / 2)] : null;
      row.forEach(function (it, i) {
        if (flags[i] !== 'anomaly') return;
        if (it.discount === 0 && medDisc !== null)
          add('far', it, 'خصم صفر في الشيت ده — باقي المخازن حوالي ' + medDisc + '%');
        else
          add('far', it, 'خصم ' + it.discount + '% بعيد عن باقي المخازن لنفس الصنف (حوالي ' + medDisc + '%)');
      });
    });
    /* صفين شبه بعض: نفس العلامة وشكل متوافق ومتوافقين بقاعدة التركيز
       الناقص، بس ما اتجمعوش (غموض تركيز أو سعر بعيد) */
    var byBase = {};
    clusters.forEach(function (cl, idx) {
      /* نفس الشكل والعبوة والحجم بس — وإلا مقارنة كل الصفوف ببعض تعلّق الفحص */
      var rep0 = cl.items[0];
      var a0 = P.attrsOf(rep0.name);
      var size0 = String(a0.conc || '').split('/').filter(function (x) { return /ml$/.test(x); }).join('+');
      var k = cl.base + '|' + (a0.forms || []).join('+') + '|' + (a0.pack || '') + '|' + size0;
      if (!byBase[k]) byBase[k] = [];
      byBase[k].push(idx);
    });
    Object.keys(byBase).forEach(function (base) {
      var idxs = byBase[base];
      if (idxs.length > 60) return;   /* سلة شاذة ضخمة: الفحص ما يعلّقش */
      for (var a = 0; a < idxs.length; a++) {
        for (var b = a + 1; b < idxs.length; b++) {
          var ca = clusters[idxs[a]], cb = clusters[idxs[b]];
          var compat = ca.items.every(function (ia) {
            return cb.items.every(function (ib) { return groupSameName(ia.name, ib.name, true); });
          });
          if (!compat) continue;
          /* V.352: تركيزين مذكورين مختلفين = صنفين مختلفين فعلًا، مش صفين
             شبه بعض — ما نعلّمهمش عشان الفحص ما يزحمش بملحوظات كاذبة */
          var concA = {}, concB = {};
          ca.items.forEach(function (x) { var k = statedConcOf(x.name); if (k) concA[k] = 1; });
          cb.items.forEach(function (x) { var k = statedConcOf(x.name); if (k) concB[k] = 1; });
          var ksA = Object.keys(concA), ksB = Object.keys(concB);
          if (ksA.length && ksB.length && !ksA.some(function (k) { return concB[k]; })) continue;
          /* V.357: على شيتات دلة/آسيا الحقيقية أغلب «صفين شبه بعض» كانت
             إنذارات كاذبة: صنفين مختلفين من نفس العلامة (بي اي ايه 300 قصاد
             بي اي ايه بیشنت كير) الشيت نفسه كاتبهم صفين، أو أسعارهم بعيدة
             فمش نفس الصنف أصلًا. الفحص ما يعلّمش إلا اللي شكله انفصال حقيقي:
             - مش الصفين من نفس المخزن لوحده (الشيت فاصلهم قصدًا)
             - وأسعار القائمة قريبة (نفس حد دمج التركيز الناقص ١٫٣) أو فيه
               سعر مشترك بالحرف بين الصفين */
          var whA = {}, whB = {};
          ca.items.forEach(function (x) { whA[x.wid] = 1; });
          cb.items.forEach(function (x) { whB[x.wid] = 1; });
          var ksWA = Object.keys(whA), ksWB = Object.keys(whB);
          if (ksWA.length === 1 && ksWB.length === 1 && ksWA[0] === ksWB[0]) continue;
          function medPrice(cl) {
            var p = cl.items.map(function (x) { return x.price; })
              .filter(function (v) { return typeof v === 'number' && v > 0; })
              .sort(function (x, y) { return x - y; });
            return p.length ? p[Math.floor(p.length / 2)] : null;
          }
          /* V.357: كلمة وصف تانية مختلفة في القلب («فور كراك» قصاد «فور
             لايت») = منتجين مختلفين من نفس العلامة، مش انفصال */
          var coreA = String((P.signatureOf(ca.items[0].name) || {}).core || '').split(' ').filter(Boolean);
          var coreB = String((P.signatureOf(cb.items[0].name) || {}).core || '').split(' ').filter(Boolean);
          if (coreA.length > 1 && coreB.length > 1 && coreA[1] !== coreB[1] &&
              lev(coreA[1], coreB[1]) > 1 &&
              coreA[1].indexOf(coreB[1]) !== 0 && coreB[1].indexOf(coreA[1]) !== 0) continue;
          var ma = medPrice(ca), mb = medPrice(cb);
          var sharedPrice = ca.items.some(function (x) {
            return x.price && cb.items.some(function (y) { return y.price === x.price; });
          });
          if (ma && mb && Math.max(ma, mb) / Math.min(ma, mb) > 1.3 && !sharedPrice) continue;
          var rep = ca.items[0], other = cb.items[0];
          findings.push({
            kind: 'split', wid: rep.wid, whName: whName[rep.wid] || '',
            name: rep.name, itemId: rep.id,
            reason: 'صفين شبه بعض ما اتجمعوش: «' + rep.name + '» و«' + other.name + '»'
          });
        }
      }
    });
    var counts = { suspect: 0, far: 0, split: 0, spread: 0, missing: 0, review: 0, total: findings.length };
    findings.forEach(function (f) { counts[f.kind]++; });
    /* V.352: شيتات ثبت إنها بتقلب الأرقام العشرية — بتتعرض كبطاقة واحدة
       بزرار إصلاح الكل بدل مئات الصفوف المشكوك فيها */
    var byWid = {};
    list.forEach(function (it) { (byWid[it.wid] = byWid[it.wid] || []).push(it); });
    var flipSheets = [];
    Object.keys(byWid).forEach(function (wid) {
      var st = flippedSheetStats(byWid[wid]);
      var nameSt = (typeof nameFlipStats === 'function') ? nameFlipStats(byWid[wid]) : null;
      if (st.flipped || (nameSt && nameSt.flipped)) flipSheets.push({
        wid: wid, whName: whName[wid] || '', suspect: st.suspect,
        suspectPrice: st.suspectPrice, weakSuspect: st.weakSuspect, decDisc: st.decDisc,
        /* V.358: أي عمود مقلوب بالظبط */
        priceFlipped: st.priceFlipped, discFlipped: st.discFlipped,
        weakPrice: st.weakPrice, decPrice: st.decPrice,
        nameFlipped: !!(nameSt && nameSt.flipped),
        decNames: nameSt ? nameSt.decNames : 0,
        /* V.355: بيانات «اعرضهم عليّ» — الاسم والقيمة المخزنة والمصححة */
        preview: flipPreviewItems(byWid[wid])
      });
    });
    /* قياس الدمج بالسعر من بيانات الجهاز نفسه (فحص الشيتات): كام صف
       اندمج، الثقة بعد الدمج، وكام صف فيه مخزن بصنفين. والتفتت
       (صفوف لكل سعر عام مختلف في عائلات ≥4 صفوف) مؤشر للمالك بس —
       العرض في الشاشة مقيد بوضع المالك، مش للعميل. */
    var pmStats = clusters.priceMergeStats ||
      { mergedGroups: 0, mergedRows: 0, unresolvedComponents: 0, unresolvedRows: 0 };
    var confAll = 0, confMulti = 0, multiRows = 0, whTwoRows = 0;
    var famRows = {}, famPrices = {};
    clusters.forEach(function (cl) {
      if (cl.confident !== false) confAll++;
      var wids = {};
      cl.items.forEach(function (it) { wids[it.wid] = 1; });
      if (Object.keys(wids).length >= 2) {
        multiRows++;
        if (cl.confident !== false) confMulti++;
      }
      if (cl.confReason === 'مخزن بصنفين') whTwoRows++;
      var ps = cl.items.map(function (it) { return it.price; })
        .filter(function (v) { return typeof v === 'number' && v > 0; })
        .sort(function (x, y) { return x - y; });
      if (!ps.length) return;
      var med = Math.round(ps[Math.floor(ps.length / 2)]);
      famRows[cl.base] = (famRows[cl.base] || 0) + 1;
      (famPrices[cl.base] = famPrices[cl.base] || {})[med] = 1;
    });
    var fragFams = 0, fragRows = 0, fragPrices = 0;
    Object.keys(famRows).forEach(function (base) {
      if (famRows[base] < 4) return;
      fragFams++;
      fragRows += famRows[base];
      fragPrices += Object.keys(famPrices[base]).length;
    });
    var mergeStats = {
      confidentGroups: pmStats.confidentGroups || 0,
      sampleGroups: pmStats.sampleGroups || [],
      silentVersionGroups: pmStats.silentVersionGroups || 0,
      mergedGroups: pmStats.mergedGroups, mergedRows: pmStats.mergedRows,
      unresolvedComponents: pmStats.unresolvedComponents,
      unresolvedRows: pmStats.unresolvedRows,
      rows: clusters.length,
      confidentRows: confAll,
      confidentRate: clusters.length ? confAll / clusters.length : 0,
      multiRows: multiRows, confidentMultiRows: confMulti,
      confidentMultiRate: multiRows ? confMulti / multiRows : 0,
      warehouseTwoRows: whTwoRows,
      fragmentation: {
        families: fragFams, rows: fragRows, distinctPrices: fragPrices,
        ratio: fragPrices ? fragRows / fragPrices : 0
      }
    };
    return {
      counts: counts, findings: findings, clusters: clusters.length,
      items: list.length, flipSheets: flipSheets, mergeStats: mergeStats
    };
  }

  /* ===== V.295: قاعدة زياد — التخصيص بيضيّق النتيجة وميوسّعهاش ===== */
  function querySpec(raw) {
    var sig = P.signatureOf(raw) || {};
    var core = String(sig.core || '').trim();
    var a = P.attrsOf(raw);
    var nums = (String(raw).match(/[0-9]+(?:[.][0-9]+)?/g) || []).map(Number);
    var unitNums = [];
    var re = /([0-9]+(?:[.][0-9]+)?)\s*(%|ملجم|مجم|مج|جرام|جم|مل|mcg|mg|ml|gm|g)/g, m;
    while ((m = re.exec(String(raw)))) {
      var v = Number(m[1]);
      /* الجرام يتحوّل لمجم عشان «1 جم» تطابق صنف مكتوب «1000 مجم» */
      if (m[2] === 'جم' || m[2] === 'جرام' || m[2] === 'g' || m[2] === 'gm') v = v * 1000;
      unitNums.push(v);
    }
    var concNums = unitNums.length ? unitNums : (nums.length === 1 ? nums.slice() : []);
    return {
      core: core,
      coreSk: P.skeletonOf(core),          /* V.338: هيكل الحروف بدل التطابق الحرفي */
      forms: a.forms || [],
      nums: nums,
      concNums: concNums
    };
  }

  function concNumsOf(name) {
    var a = P.attrsOf(name);
    if (!a.conc) return [];
    return P.concVals(a.conc).map(parseFloat).filter(function (x) { return isFinite(x); });
  }

  /* الصنف يطابق اللي المستخدم كتبه بالظبط: نفس العلامة، ونفس الشكل/التركيز لو اتكتبوا */
  function specMatch(spec, itemName) {
    if (!spec || !spec.coreSk) return true;
    /* V.338: بنقارن هيكل كلمات اسم الصنف — الشيت بيلزق الرقم في الاسم
       فـ signatureOf.core بيرجع فاضي، والمقارنة الحرفية كانت بترفض الصنف الصح. */
    /* القلب لازم يتطابق كله: «بروفين فورت» مش «بروفين»، واللاتيني يطابق العربي صوتيًا */
    var itemCore = String((P.signatureOf(itemName) || {}).core || '').trim();
    if (spec.core && itemCore) {
      if (!coreWordsMatch(spec.core, itemName)) return false;
    } else {
      var itemSk = P.skeletonOf(itemName).split(' ').filter(function (w) { return w; });
      var hitName = false;
      for (var wi = 0; wi < itemSk.length && !hitName; wi++) {
        var w = itemSk[wi];
        if (w === spec.coreSk) hitName = true;
        else if (lev(w, spec.coreSk) <= 1) hitName = true;
        else if (spec.coreSk.length >= 4 && w.length >= 4 && (w.indexOf(spec.coreSk) === 0 || spec.coreSk.indexOf(w) === 0)) hitName = true;
      }
      if (!hitName) return false;
    }
    if (spec.forms && spec.forms.length) {
      var f = P.attrsOf(itemName).forms || [];
      if (!f.length) return false;
      var hit = false;
      for (var i = 0; i < spec.forms.length; i++) { if (f.indexOf(spec.forms[i]) >= 0) hit = true; }
      if (!hit) return false;
    }
    if (spec.concNums && spec.concNums.length) {
      var at0 = P.attrsOf(itemName);
      var cn = concNumsOf(itemName);
      for (var j = 0; j < spec.concNums.length; j++) {
        var x = spec.concNums[j];
        /* V.338: «1» في السؤال = 1 جم = 1000 مجم لو الصنف متكتب بالجرام */
        if (cn.indexOf(x) >= 0) continue;
        if (at0.concG && cn.indexOf(x * 1000) >= 0) continue;
        return false;
      }
    }
    return true;
  }

  /* لو البحث فيه رقم: أي صنف اسمه فيه كلمات البحث وكل الأرقام دي يبقى مطابق */
  function textNumberIds(rawQuery) {
    var qp = queryParts(rawQuery);
    if (!qp.nums.length) return Promise.resolve([]);
    var words = [];
    P.normalize(rawQuery).split(' ').forEach(function (w) {
      if (w && w.length >= 2 && !/^[0-9.]+$/.test(w)) words.push(w);
    });
    if (!words.length) return Promise.resolve([]);
    return loadSearchCorpus().then(function (corpus) {
      var out = [];
      for (var i = 0; i < corpus.length; i++) {
        var it = corpus[i];
        var okN = true;
        for (var n = 0; n < qp.nums.length && okN; n++) {
          if (it.nums.indexOf(qp.nums[n]) < 0) okN = false;
        }
        if (!okN) continue;
        var okW = true;
        for (var w2 = 0; w2 < words.length && okW; w2++) {
          if (it.n.indexOf(words[w2]) < 0) okW = false;
        }
        if (okW) out.push(it.id);
        if (out.length >= 500) break;
      }
      return out;
    }).catch(function () { return []; });
  }

  /* مطابقة صوتية مباشرة على كل المخازن (عربي ↔ إنجليزي) + فلتر الأرقام */
  function skeletonIds(rawQuery) {
    var qp = queryParts(rawQuery);
    if (!qp.words.length) return Promise.resolve([]);
    return loadSearchCorpus().then(function (corpus) {
      var out = [];
      for (var i = 0; i < corpus.length; i++) {
        var it = corpus[i];
        if (qp.nums.length && !qp.nums.every(function (x) { return it.nums.indexOf(x) >= 0; })) continue;
        var ok = true;
        for (var j = 0; j < qp.words.length && ok; j++) {
          if (!anyFormMatches(qp.words[j], it)) ok = false;
        }
        if (ok) out.push(it.id);
        if (out.length >= 500) break;
      }
      return out;
    }).catch(function () { return []; });
  }

  /* لو البحث فيه أرقام، النتيجة مالهاش معنى من غيرها */
  /* V.315: أقرب مسافة بين كلمة في البحث وكلمة في اسم الصنف — بتسمح بغلطة حرف
     واحدة في الاسم الطويل، عشان صنف مكتوب «انتينال» يتلاقى لو المستخدم كتب «اتينال». */
  /* V.330: التسامح المفيد = حرف زيادة أو ناقص (اتينال ↔ انتينال، كونجستال ↔ كنجستال).
     الاستبدال (بروفين ↔ بروتين) مرفوض — ده اسم دوا تاني، مش غلطة كتابة. */
  function oneLetterEdit(a, b) {
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    if (la === lb) return false;                 // نفس الطول = استبدال
    var sh = la < lb ? a : b, lo = la < lb ? b : a;
    var i = 0, j = 0, skipped = 0;
    while (i < sh.length && j < lo.length) {
      if (sh.charAt(i) === lo.charAt(j)) { i++; j++; }
      else { skipped++; j++; if (skipped > 1) return false; }
    }
    return true;
  }

  function nearWordDist(rawQuery, name) {
    var q = P.normalize(rawQuery).replace(/ /g, '');
    var nm = P.normalize(name);
    if (!q || !nm) return 99;
    var md = maxDistFor(q.length);
    if (md <= 0) return 99;
    var best = md + 1;
    var words = nm.split(' ').filter(function (x) { return x.length >= 3; });
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (Math.abs(w.length - q.length) > md) continue;
      var d = lev(q, w, md);
      if (d < best && (d === 0 || oneLetterEdit(q, w))) best = d;
      if (best === 0) break;
    }
    return best;
  }

  function filterByNumbers(ids, rawQuery) {
    var qp = queryParts(rawQuery);
    var spec = querySpec(rawQuery);
    var sq = spacedQuery(rawQuery);   /* V.345 */
    if (!ids || !ids.length) return Promise.resolve(ids || []);
    // بنقرا الأصناف نفسها من التخزين بدل ما نعتمد على الكاش
    return DB.getItems(ids).then(function (items) {
      var ok = {};
      (items || []).forEach(function (it) {
        /* V.342: صف محتاج مراجعة بيظهر معلَّم في النتايج.
           V.361: شظية اسم قديمة ما تعدّيش حتى لو جت من فهرس البحث */
        if (isFragmentItem(it)) return;
        /* V.345: بحث الحروف المتقطعة — القرب من الاسم هو المعيار بدل القاعدة الصارمة،
           والتركيز والشكل والأرقام تحت لسه فلاتر زي ما هي */
        if (sq.spaced) {
          if (spacedNameScore(sq.letters, it.name) < 700) return;
        } else if (!specMatch(spec, it.name)) {
          /* V.315: استثناء واحد ضيّق — نفس الاسم بغلطة حرف واحدة بالكتير */
          if (nearWordDist(rawQuery, it.name) > maxDistFor(P.normalize(rawQuery).replace(/ /g, '').length)) return;
        }
        /* V.289: تركيز أو شكل مختلف = مش مطابق (حتى لو السؤال مفيهوش أرقام) */
        if (!P.concSame(rawQuery, it.name)) return;
        if (!P.formSame(rawQuery, it.name)) return;
        if (qp.nums.length) {
          /* V.338: الرقم توكن كامل — التركيز الأول، وبعده عدد العبوة، والباقي بره النتايج */
          var at = P.attrsOf(it.name);
          var cv = P.concVals(at.conc).map(Number);
          var pk = at.pack === '' ? null : Number(at.pack);
          /* V.338: «اوجمنتين 1» = 1 جم = 1000 مجم — بنقبل الضعف/العُشر لو الوحدة جرام */
          var cvHit = function (x) {
            if (cv.indexOf(x) >= 0) return true;
            if (at.concG && cv.indexOf(x * 1000) >= 0) return true;
            return false;
          };
          var concHit = cv.length > 0 && qp.nums.every(cvHit);
          /* V.343: التركيب (س/ص) بيتطابق بأي ترتيب، وبيتعلّم «الترتيب غير مؤكد» */
          var isComp = String(at.conc || '').indexOf('/') >= 0;
          var packHit = pk !== null && qp.nums.length === 1 && pk === qp.nums[0];
          if (!concHit && !packHit) return;
          /* V.338: التركيز الأول (أول مكوّن) قبل الجزء التاني من التركيب، وبعدهما عدد العبوة */
          var primary = concHit && qp.nums.every(function (x) { return String(cv[0]) === String(x) || (at.concG && String(cv[0]) === String(x * 1000)); });
          ok[it.id] = concHit ? (isComp ? 4 : (primary ? 1 : 3)) : 2;
        } else ok[it.id] = 1;
      });
      /* V.338: نتايج التركيز الأول، وبعدها نتايج عدد العبوة */
      var t1 = [], t2 = [], t3 = [], t4 = [];
      ids.forEach(function (id) {
        if (ok[id] === 1) t1.push(id);
        else if (ok[id] === 2) t2.push(id);
        else if (ok[id] === 3) t3.push(id);
        else if (ok[id] === 4) t4.push(id);
      });
      state.searchTiers = state.searchTiers || {};
      ids.forEach(function (id) { if (ok[id]) state.searchTiers[id] = ok[id]; });
      return t1.concat(t4, t3, t2);
    }).catch(function () { return ids; });
  }

  /* V.345: بحث بالحروف المتقطعة — فكرة زياد: المستخدم يكتب الاسم بحروف
     متفرقة ويسيب مسافة مكان الحرف اللي مش واضح («ك ف لام» أو «ك ت ف ل ا م»)،
     والبحث يطلّع أقرب الأسماء مرتبة من الأقرب. الكشف: حرفين مفردين على الأقل
     بين كلمات الاسم (أو كلمات قصيرة متقطعة)، والأرقام والوحدات وكلمات الشكل
     بتتفصل عن الحروف وبتفضل فلاتر زي ما هي. البحث العادي («كتافلام 50»،
     «بروفين شراب»، «فيتامين ك») مش بيعتبر متقطع ومش بيتغير. */
  function spacedQuery(rawQuery) {
    var out = { spaced: false, letters: '', nums: [] };
    var norm = P.normalize(rawQuery);
    if (!norm) return out;
    var SKIP = {
      'مجم': 1, 'ملجم': 1, 'مج': 1, 'جم': 1, 'جرام': 1, 'مل': 1, 'mg': 1, 'ml': 1, 'g': 1, 'gm': 1, 'mcg': 1,
      'شراب': 1, 'اقراص': 1, 'قرص': 1, 'كبسول': 1, 'امبول': 1, 'فيال': 1, 'لبوس': 1,
      'نقط': 1, 'قطره': 1, 'فوار': 1, 'كريم': 1, 'مرهم': 1, 'محلول': 1, 'بخاخ': 1,
      'tab': 1, 'tabs': 1, 'cap': 1, 'caps': 1, 'syrup': 1, 'amp': 1, 'vial': 1
    };
    var nameToks = [];
    norm.split(' ').forEach(function (t) {
      if (!t) return;
      if (/^[0-9]+(?:[.][0-9]+)?$/.test(t)) { out.nums.push(Number(t)); return; }
      var leadNum = t.match(/^([0-9]+(?:[.][0-9]+)?)(.*)$/);
      if (leadNum && leadNum[2] && SKIP[leadNum[2]]) { out.nums.push(Number(leadNum[1])); return; }
      if (SKIP[t]) return;
      nameToks.push(t);
    });
    if (nameToks.length < 2) return out;
    var singles = 0, letters = '';
    nameToks.forEach(function (t) { if (t.length === 1) singles++; letters += t; });
    /* مقاطع متقطعة بحرف مفرد واحد على الأقل («ك تا لام») — البحث العادي
       أبو حرف مفرد بيبقى كلمتين بس («فيتامين ك») فمش بيتلخبط معاه */
    var shortChunks = nameToks.length >= 3 && singles >= 1;
    if ((singles >= 2 || shortChunks) && letters.length >= 3) {
      out.spaced = true;
      out.letters = letters;
    }
    return out;
  }

  /* درجة قرب الحروف المتقطعة من كلمة واحدة: تطابق كامل، بادئة، حروف متتابعة
     مع فجوات (حرف ناقص/مش واضح)، أو غلطة حرف واحد. صفر = مش قريبة. */
  function spacedWordScore(letters, word) {
    var q = String(letters || ''), w = String(word || '');
    if (!q || !w || q.length < 3) return 0;
    if (q === w) return 1000;
    if (w.indexOf(q) === 0) return 950 - Math.min(40, (w.length - q.length) * 5);
    /* الحروف بالترتيب جوه الكلمة مع فجوات — كل فجوة وحرف زيادة بينقصوا الدرجة */
    var qi = 0, first = -1, last = -1;
    for (var i = 0; i < w.length && qi < q.length; i++) {
      if (w.charAt(i) === q.charAt(qi)) {
        if (first < 0) first = i;
        last = i; qi++;
      }
    }
    if (qi === q.length && first === 0) {
      var gaps = (last - first + 1) - q.length;
      var extra = w.length - q.length;
      if (gaps <= 3) return 900 - gaps * 30 - extra * 10;
    }
    /* غلطة حرف واحد (استبدال/زيادة/نقصان) في اسم طويل كفاية */
    if (q.length >= 4 && Math.abs(w.length - q.length) <= 1 && lev(q, w, 1) <= 1) return 760;
    /* بادئة طويلة مشتركة: اللي اتكتب أطول من الكلمة بحرف أو اتنين */
    if (w.length >= 4 && q.indexOf(w) === 0 && q.length - w.length <= 2) return 720;
    return 0;
  }

  /* أقرب درجة لاسم صنف كامل: كلماته + مرادفاتها عربي/إنجليزي + قلب الاسم ملزوق.
     المقارنة الصوتية (عربي↔لاتيني) درجتها أقل شوية من نفس اللغة. */
  function spacedNameScore(letters, name) {
    var nm = P.normalize(name);
    if (!letters || !nm) return 0;
    var cands = nm.split(' ').filter(function (w) { return w.length >= 3; });
    var core = String((P.signatureOf(name) || {}).core || '').replace(/ /g, '');
    if (core && core.length >= 3) cands.push(core);
    var best = 0;
    var qSoft = P.translitSoft(letters);
    for (var i = 0; i < cands.length; i++) {
      var forms = [cands[i]].concat(P.aliasForms(cands[i]));
      for (var f = 0; f < forms.length; f++) {
        var sc = spacedWordScore(letters, forms[f]);
        if (sc > best) best = sc;
        if (qSoft) {
          var scSoft = spacedWordScore(qSoft, P.translitSoft(forms[f]));
          if (scSoft > 0 && scSoft - 20 > best) best = scSoft - 20;
        }
      }
    }
    return best;
  }

  /* بيرجّع ids مرتبة بالأقرب */
  function fuzzyIds(rawQuery) {
    var q = P.normalize(rawQuery);
    if (!q) return Promise.resolve([]);
    var tokens = expandTokens(queryTokens(rawQuery));
    var compact = q.replace(/ /g, '');
    var qSoft = P.translitSoft(compact);
    var qCore = (P.signatureOf(rawQuery) || {}).core || '';
    var sq = spacedQuery(rawQuery);   /* V.345: بحث بالحروف المتقطعة */
    var sqSoft = sq.spaced ? P.translitSoft(sq.letters) : '';
    return loadSearchCorpus().then(function (corpus) {
      var scored = [];
      for (var i = 0; i < corpus.length; i++) {
        var it = corpus[i];
        /* V.289: تركيز/شكل مختلف = ممنوع يدخل النتايج، ومسموح في «أقرب حاجة» بس.
           V.345: في المتقطع بنحسبه بس للصنف القريب فعلًا — أسرع على الشيتات الكبيرة. */
        var concOk = sq.spaced ? null : (P.concSame(rawQuery, it.n) && P.formSame(rawQuery, it.n));
        if (sq.spaced) {
          /* V.345: الدرجة من أقرب كلمة/مرادف، والتركيز المختلف ينزّلها «أقرب حاجة» */
          var sBest = 0;
          var sCands = it.words.concat(it.al || []);
          for (var ci = 0; ci < sCands.length; ci++) {
            var sSc = spacedWordScore(sq.letters, sCands[ci]);
            if (sSc > sBest) sBest = sSc;
          }
          if (sqSoft) {
            for (var wi2 = 0; wi2 < it.ws.length; wi2++) {
              var sSoft = spacedWordScore(sqSoft, it.ws[wi2].soft);
              if (sSoft > 0 && sSoft - 20 > sBest) sBest = sSoft - 20;
            }
          }
          if (sBest >= 550) {
            concOk = P.concSame(rawQuery, it.n) && P.formSame(rawQuery, it.n);
            var sTier = (sBest >= 700 && concOk) ? 'match' : 'near';
            scored.push({ id: it.id, sc: concOk ? sBest : Math.min(sBest, 290), len: it.n.length, tier: sTier });
          }
          continue;
        }
        var sc = 0;
        if (it.n.indexOf(q) === 0) sc = 1000;
        else if ((' ' + it.n).indexOf(' ' + q) >= 0) sc = 900;
        else if (compact.length >= 3 && it.compact.indexOf(compact) >= 0) sc = 820;
        else {
          /* كل كلمة في البحث لازم تبدأ بكلمة من الاسم (أو تقرب منها) */
          var allPrefix = tokens.length > 0;
          for (var ti = 0; ti < tokens.length && allPrefix; ti++) {
            var t = tokens[ti];
            if (t.length < 2) continue;
            var okTok = false;
            if (it.n.indexOf(t) >= 0) { okTok = true; }
            for (var wi = 0; wi < it.words.length && !okTok; wi++) {
              if (it.words[wi].indexOf(t) === 0) okTok = true;
            }
            if (!okTok) allPrefix = false;
          }
          if (allPrefix) sc = 700;
        }
        var tier = sc > 0 ? 'match' : '';
        /* مطابقة عربي ↔ إنجليزي بالمفتاح الصوتي: «بروفين» = «Brufen» */
        if (!sc) {
          var qp0 = queryParts(rawQuery);
          if (qp0.words.length && (!qp0.nums.length || qp0.nums.every(function (x) { return it.nums.indexOf(x) >= 0; }))) {
            var allSk = true;
            for (var si = 0; si < qp0.words.length && allSk; si++) {
              if (!anyFormMatches(qp0.words[si], it)) allSk = false;
            }
            if (allSk) { sc = 680; tier = 'match'; }
          }
        }
        if (!sc && compact.length >= 4) {
          var md = maxDistFor(compact.length);
          var hardCap = md + 2;               // لسه بنحسب مسافة أكبر شوية لعرض «أقرب حاجة»
          var best = hardCap + 1;
          var bestOk = false;              /* V.330: مسموح يدخل النتايج بس لو حرف زيادة/ناقص */
          var dWhole = lev(compact, it.compact, hardCap);
          if (dWhole < best) { best = dWhole; bestOk = oneLetterEdit(compact, it.compact); }
          /* جسر عربي ↔ إنجليزي: «باراسيتامول» و«paracetamol» بيتقربوا صوتيًا */
          if (qSoft && it.soft) {
            var dSoft = lev(qSoft, it.soft, hardCap);
            if (dSoft < best) { best = dSoft; bestOk = oneLetterEdit(qSoft, it.soft); }
          }
          for (var wj = 0; wj < it.words.length && best > 0; wj++) {
            var w = it.words[wj];
            if (Math.abs(w.length - compact.length) > hardCap) continue;
            var d = lev(compact, w, Math.min(best - 1, hardCap));
            if (d < best) { best = d; bestOk = oneLetterEdit(compact, w); }
          }
          if (best <= md && bestOk) { sc = 600 - best * 40; tier = 'fuzzy'; }
          else if (best <= hardCap) { sc = 300 - best * 10; tier = 'near'; }
        }
        /* نفس العلامة بتركيز مختلف → تظهر في «أقرب حاجة» بتحذير، مش في النتايج */
        if (!sc && !concOk && qCore && it.n.indexOf(qCore) >= 0) { sc = 280; tier = 'near'; }
        if (sc > 0 && !concOk) { sc = Math.min(sc, 290); tier = 'near'; }
        if (sc > 0) scored.push({ id: it.id, sc: sc, len: it.n.length, tier: tier });
      }
      scored.sort(function (a, b) {
        if (b.sc !== a.sc) return b.sc - a.sc;
        return a.len - b.len;
      });
      var primary = scored.filter(function (x) { return x.tier === 'match' || x.tier === 'fuzzy'; });
      /* V.345: في بحث الحروف المتقطعة، لو فيه نتيجة قوية منغرقش في الضعيفة اللي بعدها */
      if (sq.spaced && primary.length) {
        var topSc = primary[0].sc;
        primary = primary.filter(function (x) { return x.sc >= Math.max(700, topSc - 120); });
      }
      var rest = scored.filter(function (x) { return x.tier === 'near'; });
      return {
        ids: primary.slice(0, 400).map(function (x) { return x.id; }),
        nearest: rest.slice(0, 5).map(function (x) { return x.id; })
      };
    });
  }

  /* ---------- آخر ما بحثت عنه ---------- */
  var RECENT_KEY = 'wh_recent_searches';
  function recentGet() {
    try {
      var raw = localStorage.getItem(RECENT_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(function (x) { return typeof x === 'string' && x.trim(); }) : [];
    } catch (e) { return []; }
  }
  function recentAdd(q) {
    var t = String(q || '').trim();
    if (t.length < 2) return;
    var key = P.normalize(t);
    var list = recentGet().filter(function (x) { return P.normalize(x) !== key; });
    list.unshift(t);
    list = list.slice(0, 6);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) {}
  }
  /* ترحيل مرة واحدة: شيل أي بحث قديم هو بادئة لكلمة أطول محفوظة (زي / زيلو / زيلون) */
  function recentMigrate() {
    var list = recentGet();
    if (list.length < 2) return;
    var keep = list.filter(function (x) {
      var nx = P.normalize(x);
      return !list.some(function (y) {
        var ny = P.normalize(y);
        return ny !== nx && ny.length > nx.length && ny.indexOf(nx) === 0;
      });
    });
    if (keep.length !== list.length) {
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(keep.slice(0, 6))); } catch (e) {}
    }
  }

  function recentClear() {
    try { localStorage.removeItem(RECENT_KEY); } catch (e) {}
  }
  function paintRecent() {
    var box = document.getElementById('cmp-recent');
    if (!box) return;
    var list = recentGet();
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="recent-head"><span>آخر ما بحثت عنه</span>' +
      '<button class="link recent-clear" type="button">مسح</button></div>' +
      '<div class="recent-chips">' + list.map(function (t, i) {
        return '<button class="chip-r" type="button" data-recent="' + i + '">' + esc(t) + '</button>';
      }).join('') + '</div>';
    box.querySelectorAll('[data-recent]').forEach(function (b) {
      b.addEventListener('click', function () {
        var q = document.getElementById('q');
        var val = list[parseInt(b.getAttribute('data-recent'), 10)];
        if (!q || !val) return;
        q.value = val;
        q.dispatchEvent(new Event('input'));
      });
    });
    var clr = box.querySelector('.recent-clear');
    if (clr) clr.addEventListener('click', function () { recentClear(); paintRecent(); });
  }

  /* V.326: كلمة الشكل بتتفصل عن الاسم قبل البحث — «بروفين شراب» تدوّر على «بروفين»
     وترتّب الشراب الأول، بدل ما تتطلب كلمة «شراب» حرفيًا في اسم الصنف. */
  var SEARCH_FORM_WORDS = {
    'شراب': 'syr', 'شربات': 'syr', 'syrup': 'syr',
    'اقراص': 'tab', 'أقراص': 'tab', 'قرص': 'tab', 'قراص': 'tab', 'tab': 'tab', 'tabs': 'tab',
    'كبسول': 'cap', 'كبسولة': 'cap', 'كبسولات': 'cap', 'cap': 'cap', 'caps': 'cap',
    'امبول': 'amp', 'أمبول': 'amp', 'امبولة': 'amp', 'امبولات': 'amp', 'amp': 'amp', 'ampoule': 'amp',
    'فيال': 'vial', 'فيالة': 'vial', 'vial': 'vial',
    'لبوس': 'supp', 'لبوسة': 'supp', 'لبوسه': 'supp', 'تحاميل': 'supp', 'اقماع': 'supp', 'أقماع': 'supp', 'اقماعة': 'supp', 'supp': 'supp',
    'نقط': 'drop', 'قطرة': 'drop', 'قطرات': 'drop', 'drop': 'drop', 'drops': 'drop',
    'فوار': 'eff', 'اكياس': 'eff', 'أكياس': 'eff', 'كيس': 'eff', 'eff': 'eff',
    'كريم': 'cream', 'cream': 'cream',
    'مرهم': 'oint', 'ointment': 'oint',
    'محلول': 'sol', 'solution': 'sol',
    'جل': 'gel', 'جيل': 'gel', 'gel': 'gel',
    'بخاخ': 'spray', 'سبراي': 'spray', 'سبراى': 'spray', 'spray': 'spray',
    'لوشن': 'lotion', 'شامبو': 'shampoo'
  };

  /* بيرجّع {base, form, word}: الاسم من غير كلمة الشكل + كود الشكل اللي اتشال */
  function searchFormOf(q) {
    var raw = String(q || '').trim();
    var out = { base: raw, form: '', word: '' };
    var parts = P.normalize(raw).split(' ').filter(function (s) { return s.length > 0; });
    if (parts.length < 2) return out;
    var keep = [], form = '', word = '';
    for (var i = 0; i < parts.length; i++) {
      var code = SEARCH_FORM_WORDS[parts[i]];
      if (code && !form) { form = code; word = parts[i]; continue; }
      keep.push(parts[i]);
    }
    if (!form) return out;
    var base = keep.join(' ').trim();
    if (!base || P.normalize(base).replace(/ /g, '').length < 2) return out;
    return { base: base, form: form, word: word };
  }

  /* V.328: شرائح الشكل تحت خانة البحث */
  var SEARCH_FORM_CHIPS = [
    ['شراب', 'syr'], ['أقراص', 'tab'], ['امبول', 'amp'], ['نقط', 'drop'],
    ['لبوس', 'supp'], ['فوار', 'eff'], ['كريم', 'cream'], ['مرهم', 'oint']
  ];

  /* الصنف بيطابق الشكل المطلوب؟ (كلمة الشكل، أو نوع الشكل، أو تركيز سائل زي 250 مجم/5 مل) */
  function formHitsItem(fw, name) {
    if (!fw || !fw.form) return true;
    var nm = P.normalize(name);
    if (fw.word && nm.indexOf(fw.word) >= 0) return true;
    var fs = (P.attrsOf(name) || {}).forms || [];
    if (fs.indexOf(fw.form) >= 0) return true;
    if (fw.form === 'syr' && /\/\s*[0-9.]+\s*مل/.test(nm)) return true;
    if (fw.form === 'syr' && /(معلق|سسبنشن|شربت)/.test(nm)) return true;
    if (fw.form === 'sol' && /(محلول|سولوشن)/.test(nm)) return true;
    if (fw.form === 'drop' && /(قطرة|قطرات)/.test(nm)) return true;
    return false;
  }

  function queryTokens(q) {
    var norm = P.normalize(q);
    if (!norm) return [];
    var parts = norm.split(' ').filter(function (s) { return s.length > 0; });
    if (!parts.length) return [];
    if (parts.length > 1 && parts.every(function (p) { return p.length === 1; })) {
      return [parts.join('')]; // حروف متفرقة: "ب ر و"
    }
    /* V.345: حروف متقطعة مع مقاطع («ك ف لام 50») — الحروف توكن واحد والأرقام زي ما هي */
    var sq = spacedQuery(q);
    if (sq.spaced) return [sq.letters].concat(sq.nums.map(String));
    return parts;
  }

  function doCompare(q) {
    var raw = String(q || '').trim();
    var summary = document.getElementById('cmp-summary');
    var body = document.getElementById('cmp-body');
    if (!body) return;
    state.compare.rawQuery = raw;
    state.compare.nearestIds = [];

    // باركود: أرقام بس ٦ خانات أو أكتر
    var digits = raw.replace(/\s/g, '');
    if (/^[0-9]{6,}$/.test(digits)) {
      summary.textContent = 'بيدور…';
      DB.findByCode(digits).then(function (items) {
        if (!items.length) {
          return paintSearchEmpty(body, summary);
        }
        return DB.listWarehouses().then(function (l) {
          state.warehouses = l;
          paintCompare(items, [raw], items.length);
        });
      }).catch(function (e) { reportFailure('البحث في الأصناف', e); });
      return;
    }

    /* V.326: البحث بالاسم من غير كلمة الشكل (الشكل بيرتّب النتايج بس) */
    var fw = searchFormOf(raw);
    var searchQ = fw.base || raw;
    var tokens = queryTokens(searchQ);
    state.compare.tokens = tokens;
    state.compare.cap = COMPARE_CAP;
    if (!tokens.length || P.normalize(raw).replace(/ /g, '').length < 2) {
      body.innerHTML = '<div class="empty">اكتب حرفين على الأقل من اسم الصنف.</div>';
      summary.textContent = '';
      return;
    }
    summary.textContent = 'بيدور…';
    DB.searchIds(tokens, 4000).then(function (ids) {
      if (ids.length) return ids;
      // لو البحث الصارم مالوش نتيجة: بنجرب الكلمات بس (من غير الأرقام والوحدات)
      var loose = tokens.filter(function (t) { return !/^[0-9]+$/.test(t) && t.length > 2; });
      if (!loose.length || loose.length === tokens.length) return ids;
      return DB.searchIds(loose, 4000);
    }).then(function (ids) {
      /* V.315: المطابقة التقريبية بتشتغل دايمًا مع المطابقة المضبوطة —
         قبل كده كانت بتشتغل بس لو مفيش نتيجة خالص، فصنف مكتوب بحرف زيادة
         في مخزن تاني كان يضيع لو مخزن واحد فيه الاسم بالظبط. */
      return fuzzyIds(searchQ).then(function (res) {
        state.compare.nearestIds = res.nearest || [];
        var out = (ids || []).slice();
        (res.ids || []).forEach(function (id) { if (out.indexOf(id) === -1) out.push(id); });
        return out;
      });
    }).then(function (ids) {
      // ضم نتايج المطابقة الصوتية (عربي ↔ إنجليزي) عشان مش تختفي ورا نتيجة واحدة
      return skeletonIds(searchQ).then(function (sk) {
        var out = (ids || []).slice();
        (sk || []).forEach(function (id) { if (out.indexOf(id) === -1) out.push(id); });
        return textNumberIds(searchQ).then(function (tn) {
          (tn || []).forEach(function (id) { if (out.indexOf(id) === -1) out.push(id); });
          return filterByNumbers(out, searchQ);
        });
      });
    }).then(function (ids) {
      if (!ids || !ids.length) {
        /* V.293: لو الفلترة (تركيز/شكل) هي اللي شالت النتايج، لسه بنجيب «أقرب حاجة» */
        var near = state.compare.nearestIds || [];
        var nearP = near.length ? Promise.resolve(near)
          : fuzzyIds(searchQ).then(function (res) { return (res && res.nearest) || []; });
        return nearP.then(function (nearIds) {
          if (!nearIds || !nearIds.length) {
            return paintSearchEmpty(body, summary);
          }
          return DB.getItems(nearIds).then(function (items) {
            return DB.listWarehouses().then(function (l) {
              state.warehouses = l;
              paintNearest(items, raw);
            });
          });
        });
      }
      state.compare.allIds = ids.slice();
      var capNow = state.compare.cap || COMPARE_CAP;
      if (fw.form && capNow < 400) capNow = 400;
      var capped = ids.slice(0, capNow);
      return Promise.all([DB.getItems(capped), DB.listWarehouses()]).then(function (res) {
        state.warehouses = res[1];
        var its = res[0] || [];
        /* V.328: الشكل فلتر مش ترتيب — «بروفين شراب» = الشراب بس.
           لو مفيش ولا صنف متسجل بالشكل ده، بنعرض كل الأنواع ونقولها بصراحة. */
        var note = '';
        if (fw.form) {
          var keepF = [];
          its.forEach(function (it) { if (formHitsItem(fw, it.name)) keepF.push(it); });
          if (keepF.length) { its = keepF; }
          else { note = 'مفيش ' + fw.word + ' متسجل للصنف ده — دي كل الأنواع.'; }
        }
        paintCompare(its, tokens, its.length);
        if (note) {
          var sm = document.getElementById('cmp-summary');
          if (sm) sm.textContent = note;
        }
      });
    }).catch(function (e) {
      reportFailure('البحث في الأصناف', e);
    });
  }

  /* السعر النهائي بعد الخصم */
  function finalPriceOf(it) {
    if (!it || it.price === null || it.price === undefined) return null;
    if (it.discount === null || it.discount === undefined) return null;
    return Math.round(it.price * (1 - it.discount / 100) * 100) / 100;
  }

  /* العلامة التجارية بالشكل الموحّد (إنجليزي لو القاموس عارفها) */
  function canonBrand(brand) {
    if (!brand) return '';
    var d = state.dict;
    var e = d.byAr['b:' + brand];
    if (e && e.enKey) return String(e.enKey).replace('b:', '');
    var e2 = d.byEn['b:' + brand];
    if (e2 && e2.enKey) return String(e2.enKey).replace('b:', '');
    return brand;
  }

  /* مفتاح التجميع — محافظ جدًا:
     علامة (عبر القاموس) + شكل + كل الأرقام. لو الشكل مش واضح أو مفيش أرقام،
     بنرجع لمطابقة الاسم بالحرف (مفيش دمج إلا لو الاسم نفسه). */
  function resolveKey(it, parts) {
    var sig = P.signatureOf(it.name);
    if (sig.core && sig.form) {
      var p = parts || numsParts(it.name);
      return 's:' + canonBrand(sig.core) + '|' + sig.form + '|' + (p && p.vals ? p.vals.join('+') : '');
    }
    return 'n:' + P.normalize(it.name).replace(/ /g, '');
  }

  /* أرقام الاسم: القيم نفسها + هل الرقم ده مذكور بوحدة (تركيز) ولا لأ (عدد في العلبة) */
  function numsParts(name) {
    /* V.343: النقطة العشرية في الاسم («50.0 مجم») كانت بتتمسح في normalize
       فالرقم يتفكك اتنين (50 و0) ويفصل الصف — بنحفظها بعلامة مؤقتة */
    /* V.361: علامة السعر بره أرقام الاسم */
    var n = P.normalize(P.canonName(P.stripPriceMark ? P.stripPriceMark(name) : name).replace(/([0-9])\.([0-9])/g, '$1ع$2'));
    /* V.342: «2x10 ق» هي نفس عبوة «20 قرص» — حاصل الضرب هو عدد العبوة */
    n = n.replace(/([0-9]+)\s*[x×]\s*([0-9]+)/g, function (m, a, b) {
      a = parseInt(a, 10); b = parseInt(b, 10);
      return (a >= 2 && b >= 2) ? String(a * b) : m;
    });
    var vals = [];
    var units = {};
    var unitOf = {};
    /* V.349: حد كلمة بعد الوحدة — «مليون» مش «مل» */
    var re = /([0-9]+(?:[.ع][0-9]+)?)(?:\s*(mg|mcg|ml|gm|g|جم|مجم|مل|iu)(?![A-Za-z\u0600-\u06FF]))?/g;
    var m;
    while ((m = re.exec(n)) !== null) {
      var num = parseFloat(m[1].replace('ع', '.'));
      if (!isFinite(num)) continue;
      var u = m[2] || '';
      /* الجرام يتحوّل لمجم: «1 جم» و«1000 مجم» نفس الرقم */
      if (u === 'جم' || u === 'g' || u === 'gm') { num = num * 1000; u = 'mg'; }
      else if (u === 'مجم') u = 'mg';
      else if (u === 'مل') u = 'ml';
      var v = String(num);
      if (vals.indexOf(v) === -1) vals.push(v);
      if (u) { units[v] = 1; unitOf[v] = u; }
    }
    /* V.342: رقم قبل «شريط/علبة» ده عدد شرايط مش عدد عبوة («2 شريط 20 ق») */
    var sre = /([0-9]+(?:[.][0-9]+)?)\s*(شريط|شرايط|علبه|باكت|كرتونه)/g;
    var sm;
    while ((sm = sre.exec(n)) !== null) {
      var sv = String(parseFloat(sm[1]));
      if (vals.indexOf(sv) >= 0 && !unitOf[sv]) unitOf[sv] = 'strip';
    }
    vals.sort();
    return { vals: vals, units: units, unitOf: unitOf };
  }

  /* V.294: هل التحذير «تركيز مختلف» لازم يظهر؟
     بيرجع true لو التركيز أو الشكل مختلف، أو لو البحث فيه رقم مش هو رقم التركيز */
  function concWarnNeeded(rawQuery, itemName) {
    if (!P.concSame(rawQuery, itemName)) return true;
    if (!P.formSame(rawQuery, itemName)) return true;
    var qp = queryParts(rawQuery);
    if (!qp.nums.length) return false;
    var a = P.attrsOf(itemName);
    if (!a.conc) return false;
    var nums = String(a.conc).split('/').map(function (x) {
      return parseFloat(String(x).replace(/[^0-9.]/g, ''));
    }).filter(function (x) { return isFinite(x); });
    if (!nums.length) return false;
    return !qp.nums.every(function (x) { return nums.indexOf(x) >= 0; });
  }

  /* مفيش مطابقة: بنعرض أقرب ٥ أصناف في قسم منفصل، مش في النتايج العادية */
  function paintNearest(items, rawQuery) {
    var body = document.getElementById('cmp-body');
    var summary = document.getElementById('cmp-summary');
    if (!body) return;
    if (summary) summary.textContent = '';
    var q = document.getElementById('cmp-query');
    if (q) { q.hidden = false; q.textContent = 'نتايج البحث عن: ' + rawQuery; }
    var list = (items || []).slice(0, 5);
    body.innerHTML = '<button type="button" class="near-toggle" id="near-toggle">مش لاقي؟ اعرض أقرب حاجة (' + arNum(list.length) + ')</button>' +
      '<div class="near-box" id="near-box" hidden>' +
      '<div class="near-head">مفيش نتيجة مطابقة — أقرب حاجة</div>' +
      list.map(function (it) {
        return '<div class="scan-row"><div class="scan-match">' + esc(P.canonName(it.name)) + '</div>' +
          '<div class="scan-prices"><span class="scan-price">خصم ' + esc(fmtPct(it.discount)) + ' · ' +
          esc(finalPriceOf(it) === null ? fmtPrice(it.price) : fmtPrice(finalPriceOf(it))) + '</span></div>' +
          '<button class="mx-copy-h soft" data-near="' + esc(it.name) + '">بحث بالاسم ده</button>' +
          (concWarnNeeded(rawQuery, it.name)
            ? '<div class="near-warn">تركيز مختلف — مش محسوب في الأعلى خصم ولا الأرخص</div>' : '') +
          '</div>';
      }).join('') + '</div>';
    var nt = document.getElementById('near-toggle');
    var nb = document.getElementById('near-box');
    if (nt && nb) {
      nt.addEventListener('click', function () {
        nb.hidden = !nb.hidden;
        nt.textContent = nb.hidden ? 'مش لاقي؟ اعرض أقرب حاجة (' + arNum(list.length) + ')' : 'اقفل الاقتراحات';
      });
    }
    body.querySelectorAll('[data-near]').forEach(function (b) {
      b.addEventListener('click', function () {
        var inp = document.getElementById('q');
        if (!inp) return;
        inp.value = b.getAttribute('data-near');
        inp.dispatchEvent(new Event('input'));
      });
    });
  }

  /* V.318: الاسم فيه حجم/تركيز؟ (رقم) — لو لأ، الخانة مش مؤكدة ومش بتدخل «أعلى خصم» ولا قوايم الطلب */
  function sizeKnown(it) {
    return /[0-9\u0660-\u0669\u06F0-\u06F9]/.test(String((it && it.name) || ''));
  }

  function paintCompare(items, tokens, totalIds) {
    var rawQuery = state.compare.rawQuery || '';
    var summary = document.getElementById('cmp-summary');
    var body = document.getElementById('cmp-body');
    if (!body) return;
    /* V.369: آخر رسم محفوظ عشان زرار فصل الصف المدموج يعيد التجميع
       من غير المجموعة المفصولة على نفس النتايج */
    state.compare.lastPaint = { items: items, tokens: tokens, totalIds: totalIds };

    var whById = {};
    // المسودات والسجلات المكسورة مش بتدخل المقارنة
    state.warehouses.forEach(function (w) {
      /* فلترة على مستوى المخزن، وبالتالي على مستوى الصنف: أي صنف تابع لشيت منتهي
         أو لسه مبدأش مش بيوصل لجدول المقارنة أصلاً (فمش بيأثر على «الأرخص») */
      if (!sheetIncluded(w)) return;
      whById[w.id] = w;
    });

    /* التجميع: العلامة + الشكل، وبعدين الأرقام.
       القاعدة: صف واحد لنفس (العلامة + الشكل)، والأرقام تتطابق أو الفرق يكون تركيز
       مذكور بوحدة (مجم/جم/مل) في شركة واحدة بس. تركيزين مختلفين مذكورين => صفين. */
    var itemsById = {};
    var compareItems = [];
    items.forEach(function (it) {
      if (!whById[it.wid]) return; // مسودة أو مخزن مكسور: مش داخل المقارنة
      itemsById[it.id] = it;
      compareItems.push(it);
    });

    /* V.351: التجميع كله في clusterItems (صارم + دمج تركيز ناقص غير غامض)
       V.369: الدمج بالسعر شغال، ومفاتيح الفصل المحلية بتستثني
       المجموعات اللي فصلها المستخدم */
    var groups = {};
    clusterItems(compareItems, { splitKeys: priceSplitKeys() }).forEach(function (cl, ci) {
      var gk = cl.base + '#' + ci;
      /* V.361: الصف شايل كل أصنافه (byWhAll) عشان المعلّم يتعرض مكدّس
         بأسمائه في خانة المخزن، وسبب الثقة وملحوظة السعر الجديد معاه */
      var g = groups[gk] = { key: gk, name: cl.items[0].name, byWh: {}, byWhAll: {},
        confident: cl.confident !== false, confReason: cl.confReason || '',
        priceNote: cl.priceNote || '', dupNote: cl.dupNote || '',
        priceMerged: !!cl.priceMerged, priceMergeFrom: cl.priceMergeFrom || 0,
        priceMergeReason: cl.priceMergeReason || '',
        priceMergeKey: cl.priceMergeKey || '',
        priceSpread: cl.priceSpread || 1 };
      cl.items.forEach(function (it) {
        (g.byWhAll[it.wid] = g.byWhAll[it.wid] || []).push(it);
        var cur = g.byWh[it.wid];
        /* V.361: السعر القديم (س ق / خاسر قدام س ج) ما يكسبش خانة المخزن */
        if (it.priceOld && cur && !cur.priceOld) return;
        var f = finalPriceOf(it);
        var cf = cur ? finalPriceOf(cur) : null;
        if (!cur || (cur.priceOld && !it.priceOld) ||
            (f !== null && (cf === null || f < cf) && !(it.priceOld && !cur.priceOld)))
          g.byWh[it.wid] = it;
      });
    });

    var list = Object.keys(groups).map(function (k) { return groups[k]; });

    /* V.361: مفيش رسالة معطلة «ممكن يكون نفس الصنف» — الصف غير الواثق
       بيظهر مكدّس بأسمائه وسبب من كلمتين (فرق سعر / مخزن بصنفين)
       وبره «الأعلى خصم» الأخضر، والطلب شغال عادي. */

    list.forEach(function (g) {
      g.whCount = Object.keys(g.byWh).length;
      /* اسم موحّد للصف: أطول جزء عربي بين أصناف المجموعة (أنضف اسم من الشيتات) */
      /* V.289: اسم الصف من الصنف اللي عليه أرخص سعر بعد الخصم — مش أطول اسم */
      var nameFrom = null;
      var bestF = null;
      /* اسم مقلوب الأرقام («٥٫١٢/١٥٠») ما يبقاش عنوان الصف لو فيه
         اسم سليم من مخزن تاني — العنوان من أرخص اسم سليم */
      var nameCands = Object.keys(g.byWh).map(function (wid) { return g.byWh[wid]; })
        .filter(function (it) { return !numAmbiguousOf(it) && !it.priceOld; });
      var cleanCands = nameCands.filter(function (it) {
        return !(/[٠-٩۰-۹]\s*[٫.]\s*[٠-٩۰-۹]/.test(String(it.name || '')) ||
          /(^|[^0-9])[0-9]\.[0-9]{2}\s*\//.test(String(it.name || '')));
      });
      (cleanCands.length ? cleanCands : nameCands).forEach(function (it) {
        var f = finalPriceOf(it);
        if (f !== null && (bestF === null || f < bestF)) { bestF = f; nameFrom = it; }
      });
      var bestName = '';
      var nameItem = nameFrom || g.byWh[Object.keys(g.byWh)[0]];
      if (nameItem) {
        var parts = P.langParts(nameItem.name);
        bestName = P.canonName(String((parts && parts.ar) || nameItem.name || ''));
      }
      g.displayName = bestName || String(g.name || '').trim();
      g.bestFinal = null;
      g.bestWh = null;
      Object.keys(g.byWh).forEach(function (wid) {
        if (numAmbiguousOf(g.byWh[wid])) return;   /* V.350/V.358 */
        if (g.byWh[wid].priceOld) return;          /* V.361: السعر القديم بره الأرخص */
        var f = finalPriceOf(g.byWh[wid]);
        if (f !== null && (g.bestFinal === null || f < g.bestFinal)) { g.bestFinal = f; g.bestWh = wid; }
      });
    });
    // الأرخص الأول، وبعده اللي موجود في مخازن أكتر
    list.sort(function (a, b) {
      if (b.whCount !== a.whCount) return b.whCount - a.whCount;
      if (a.bestFinal !== null && b.bestFinal !== null && a.bestFinal !== b.bestFinal) return a.bestFinal - b.bestFinal;
      return String(a.displayName || a.name).localeCompare(String(b.displayName || b.name), 'ar');
    });

    var cols = {};
    list.forEach(function (g) {
      Object.keys(g.byWh).forEach(function (wid) { if (whById[wid]) cols[wid] = 1; });
    });
    /* V.316: ترتيب الأعمدة بترتيب المخازن المحفوظة (زي ما زياد شافها)، مش أبجديًا */
    var orderIdx = {};
    /* المخازن بترجع الأحدث الأول، فبنعكسها عشان الأعمدة تبدأ بأول شيت رفعه */
    (state.warehouses || []).slice().reverse().forEach(function (w, i) { orderIdx[w.id] = i; });
    var colIds = Object.keys(cols).sort(function (a, b) {
      var ai = (a in orderIdx) ? orderIdx[a] : 999;
      var bi = (b in orderIdx) ? orderIdx[b] : 999;
      if (ai !== bi) return ai - bi;
      var an = whById[a] ? whById[a].name : '';
      var bn = whById[b] ? whById[b].name : '';
      return String(an).localeCompare(String(bn), 'ar');
    });
    /* V.316: أول ٤ مخازن أعمدة ثابتة، وأي مخزن زيادة بيتجمع في عمود «الباقي» */
    var MAX_STORE_COLS = 4;
    var mainCols = colIds.slice(0, MAX_STORE_COLS);
    var extraCols = colIds.slice(MAX_STORE_COLS);
    state.compare.mainCols = mainCols;
    state.compare.extraCols = extraCols;

    /* أعلى نسبة خصم في كل عمود (على كل النتايج، مش الصفحة المعروضة بس) */
    var topDiscount = {};
    list.forEach(function (g) {
      if (g.confident === false) return;   /* V.360: غير الواثق بره «الأعلى خصم» */
      Object.keys(g.byWh).forEach(function (wid) {
        var it = g.byWh[wid];
        if (!sizeKnown(it)) return;
        if (it.priceOld) return;   /* V.361: السعر القديم بره «الأعلى خصم» */
        if (it.needsReview || numAmbiguousOf(it)) return;   /* V.339/V.358: الغامض مايدخلش «الأعلى خصم» */
        var d = typeof it.discount === 'number' ? it.discount : null;
        if (d === null) return;
        if (!(wid in topDiscount) || d > topDiscount[wid]) topDiscount[wid] = d;
      });
    });
    state.compare.topDiscount = topDiscount;
    state.compare.groups = list;
    state.compare.cols = colIds;
    state.compare.shown = 0;
    state.compare.itemsById = itemsById;

    /* كارت واحد لكل دواء: كل التركيزات والأشكال بتتجمع تحت اسم واحد.
       جوه الكارت تشوف التركيزات، والافتراضي هو اللي زياد ثبّته، ولو مفيش تثبيت
       بنختار التركيز اللي متسجل في أكتر مخازن (وبعده الأرخص). */
    var cards = [];
    var byCard = {};
    list.forEach(function (g) {
      var ck = cardKeyOf(g);
      var c = byCard[ck];
      if (!c) { c = byCard[ck] = { key: ck, name: g.displayName || g.name, variants: [], whCount: 0 }; cards.push(c); }
      g.variantLabel = variantLabelOf(g, c.name);
      c.variants.push(g);
      if ((g.whCount || 0) > c.whCount) c.whCount = g.whCount || 0;
    });
    cards.forEach(function (c) {
      /* اسم الكارت = اسم الدواء بس (العلامة)، مش التركيز */
      var bestCore = '';
      c.variants.forEach(function (v) {
        var core = String(P.signatureOf(v.displayName || v.name).core || '').trim();
        if (core.length > bestCore.length) bestCore = core;
      });
      if (bestCore) c.name = bestCore;
      c.variants.forEach(function (v) { v.variantLabel = variantLabelOf(v, c.name); });
      c.variants.sort(function (a, b) {
        if ((b.whCount || 0) !== (a.whCount || 0)) return (b.whCount || 0) - (a.whCount || 0);
        if (a.bestFinal !== null && b.bestFinal !== null && a.bestFinal !== b.bestFinal) return a.bestFinal - b.bestFinal;
        return String(a.variantLabel || '').localeCompare(String(b.variantLabel || ''), 'ar');
      });
      var pin = state.compare.pins ? state.compare.pins[c.key] : null;
      var act = null;
      if (pin) {
        c.variants.forEach(function (v) { if (v.key === pin) act = v; });
      }
      if (!act) act = c.variants[0];
      c.active = act;
      c.activeKey = act.key;
      c.pinned = !!pin && pin === act.key;
    });
    state.compare.cards = cards;

    var qWrap = document.getElementById('cmp-queue');
    if (qWrap) {
      var queue = state.compare.queue || [];
      if (queue.length > 1) {
        qWrap.hidden = false;
        qWrap.innerHTML = queue.map(function (n) {
          var on = P.normalize(n) === P.normalize(rawQuery) ? ' on' : '';
          return '<button class="chip-q' + on + '" data-q="' + esc(n) + '">' + esc(n) + '</button>';
        }).join('');
        qWrap.querySelectorAll('[data-q]').forEach(function (b) {
          b.addEventListener('click', function () {
            var q = document.getElementById('q');
            q.value = b.getAttribute('data-q');
            q.dispatchEvent(new Event('input'));
          });
        });
      } else {
        qWrap.hidden = true;
      }
    }
    var qLine = document.getElementById('cmp-query');
    if (qLine) {
      if (rawQuery) { qLine.hidden = false; qLine.textContent = 'نتايج البحث عن: ' + rawQuery; }
      else { qLine.hidden = true; }
    }
    if (list.length && rawQuery) {
      clearTimeout(state.recentTimer);
      state.recentTimer = setTimeout(function () {
        var cur = (document.getElementById('q') || {}).value;
        if (cur && P.normalize(cur) === P.normalize(rawQuery)) { recentAdd(rawQuery); paintRecent(); }
      }, 900);
    }
    var cardsCount = (state.compare.cards || []).length || list.length;
    var drugPart = cardsCount === 1 ? 'صنف واحد' : (arNum(cardsCount) + ' أصناف');
    var whPart = colIds.length === 1 ? 'مخزن واحد' : (arNum(colIds.length) + ' مخازن');
    summary.textContent = 'لقيت ' + drugPart +
      (list.length > cardsCount ? ' (' + arNum(list.length) + ' تركيز/شكل)' : '') +
      (colIds.length ? ' في ' + whPart : '') +
      (totalIds > (state.compare.cap || COMPARE_CAP)
        ? ' · بنعرض أول ' + fmtInt(Math.min(totalIds, state.compare.cap || COMPARE_CAP)) + ' من ' + fmtInt(totalIds) + ' نتيجة'
        : '');

    if (!colIds.length) {
      body.innerHTML = '<div class="empty">الصنف موجود، بس مفيش مخزن محفوظ فيه خصمه.</div>';
      return;
    }

    var head = '<tr><th class="mx-label">المخزون / الدواء</th>' + mainCols.map(function (wid) {
      var nm = esc(whById[wid] ? whById[wid].name : 'مخزن');
      return '<th class="mx-store"><span class="mx-wh-name">' + nm + '</span></th>';
    }).join('') + '<th class="mx-store mx-extra-th">الباقي</th></tr>';

    var bars = '<div class="copy-bars">' + colIds.map(function (wid) {
      var nm2 = esc(whById[wid] ? whById[wid].name : 'مخزن');
      var has = list.some(function (g) { return !!g.byWh[wid]; });
      var dis = has ? '' : ' disabled';
      /* V.307: زرار «نسخ» واحد بقايمة بدل ٣ أزرار تزحم الشاشة */
      return '<div class="copy-bar"><span class="copy-wh">' + nm2 + '</span>' +
        '<button class="mx-copy-h" data-copymenu="' + esc(wid) + '"' + dis + '>نسخ ▾</button>' +
        '<div class="copy-menu" data-menu="' + esc(wid) + '" hidden>' +
        '<button data-copyord="' + esc(wid) + '"' + dis + '>نسخ الطلبية</button>' +
        '<button data-copytop="' + esc(wid) + '"' + dis + '>نسخ الأعلى خصم</button>' +
        '<button data-copyall="' + esc(wid) + '"' + dis + '>نسخ كل النواقص</button>' +
        '</div></div>';
    }).join('') + '</div>';

    /* V.316: أعمدة بنسب ثابتة عشان الجدول يدخل في شاشة الموبايل من غير زح */
    var storeColW = (mainCols.length + 1) ? (70 / (mainCols.length + 1)) : 14;
    var colgroup = '<colgroup><col style="width:30%">' +
      mainCols.map(function () { return '<col style="width:' + storeColW.toFixed(2) + '%">'; }).join('') +
      '<col style="width:' + storeColW.toFixed(2) + '%"></colgroup>';
    body.innerHTML = bars +
      '<div class="mx-wrap"><table class="mx">' + colgroup + '<thead>' + head + '</thead><tbody id="mx-body"></tbody></table></div>' +
      '<div class="sentinel" id="cmp-sentinel"></div>' +
      '<button class="btn soft small" id="cmp-more" hidden>زوّد أصناف</button>' +
      '<button class="btn soft small" id="cmp-cap-more" hidden>اعرض كمان ' + fmtInt(COMPARE_CAP) + '</button>';

    state.compare.whNames = {};
    state.compare.whDates = {};
    colIds.forEach(function (wid) {
      state.compare.whNames[wid] = whById[wid] ? whById[wid].name : 'مخزن';
      var w0 = whById[wid];
      state.compare.whDates[wid] = w0 ? ('رفع ' + fmtDate(w0.savedAt || w0.createdAt)) : '';
    });
    state.compare.copiedCols = {};
    /* نسخ من راس العمود: الأعلى خصم، أو كل أصناف المخزن */
    /* نسخ الطلبية: صنف من كل نوع + صافي الفاتورة بعد الخصم للمخزن ده */
    /* V.307: قايمة النسخ */
    function closeCopyMenus(except) {
      body.querySelectorAll('.copy-menu').forEach(function (m) {
        if (!except || m.getAttribute('data-menu') !== except) m.hidden = true;
      });
    }
    var capBtn = document.getElementById('cmp-cap-more');
    if (capBtn) {
      var allIdsNow = state.compare.allIds || [];
      var capNow2 = state.compare.cap || COMPARE_CAP;
      if (allIdsNow.length > capNow2) {
        capBtn.hidden = false;
        capBtn.textContent = 'اعرض كمان ' + fmtInt(Math.min(COMPARE_CAP, allIdsNow.length - capNow2)) + ' (' + fmtInt(allIdsNow.length - capNow2) + ' فاضل)';
        capBtn.addEventListener('click', function () {
          state.compare.cap = capNow2 + COMPARE_CAP;
          var slice = allIdsNow.slice(0, state.compare.cap);
          Promise.all([DB.getItems(slice), DB.listWarehouses()]).then(function (res2) {
            state.warehouses = res2[1];
            paintCompare(res2[0], state.compare.tokens || [], allIdsNow.length);
          });
        });
      }
    }
    body.querySelectorAll('[data-copymenu]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var wid = b.getAttribute('data-copymenu');
        var menu = body.querySelector('.copy-menu[data-menu="' + wid + '"]');
        var willOpen = menu ? menu.hidden : false;
        closeCopyMenus(wid);
        if (menu) menu.hidden = !willOpen;
      });
    });
    body.querySelectorAll('.copy-menu button').forEach(function (b) {
      b.addEventListener('click', function () { closeCopyMenus(null); });
    });

    body.querySelectorAll('[data-copyord]').forEach(function (b) {
      b.addEventListener('click', function () {
        var wid = b.getAttribute('data-copyord');
        var nm = (state.compare.whNames && state.compare.whNames[wid]) || 'مخزن';
        var lines = [], sum = 0, n = 0;
        (state.compare.groups || []).forEach(function (g) {
          var it = g.byWh[wid];
          if (!it) return;
          if (!sizeKnown(it)) return; /* V.318: اسم من غير حجم ميدخلش الطلبية */
          var f = finalPriceOf(it);
          if (f === null) return;
          n++;
          sum += f;
          lines.push('صنف ' + arNum(n) + ': ' + P.canonName(it.name) + ' — ' + fmtPrice(f));
        });
        if (!lines.length) { toast('مفيش أصناف للمخزن ده في النتايج', true); return; }
        var text = 'طلب من ' + nm + ' — ' + fmtDate(Date.now()) + '\n' + lines.join('\n') +
          '\n\nصافي الفاتورة بعد الخصم: ' + fmtPrice(sum);
        try {
          copyText(text).then(function () { toast('اتنسخت الطلبية — ' + arNum(n) + ' صنف · ' + fmtPrice(sum)); })
            .catch(function () { toast('مقدرتش أنسخ — جرّب تاني', true); });
        } catch (e) { toast('مقدرتش أنسخ — جرّب تاني', true); }
      });
    });

    body.querySelectorAll('[data-copytop]').forEach(function (b) {
      b.addEventListener('click', function () {
        var wid = b.getAttribute('data-copytop');
        var best = null;
        state.compare.groups.forEach(function (g) {
          if (g.confident === false) return;   /* V.360 */
          var it = g.byWh[wid];
          if (!it || typeof it.discount !== 'number') return;
          if (it.priceOld) return;   /* V.361 */
          if (!sizeKnown(it)) return; /* V.318 */
          if (!best || it.discount > best.discount) best = it;
        });
        if (!best) { toast('مفيش أصناف للمخزن ده في النتايج', true); return; }
        var f = finalPriceOf(best);
        try {
          copyText(lineFor(best, f)).then(function () { toast('اتنسخ أعلى خصم'); })
            .catch(function () { toast('مقدرتش أنسخ — جرّب تاني', true); });
        } catch (e) { toast('مقدرتش أنسخ — جرّب تاني', true); }
      });
    });
    body.querySelectorAll('[data-copyall]').forEach(function (b) {
      b.addEventListener('click', function () {
        var wid = b.getAttribute('data-copyall');
        var lines = [];
        state.compare.groups.forEach(function (g) {
          var it = g.byWh[wid];
          if (!it) return;
          if (!sizeKnown(it)) return; /* V.318 */
          lines.push((lines.length + 1) + '. ' + lineFor(it));
        });
        if (!lines.length) { toast('مفيش أصناف للمخزن ده في النتايج', true); return; }
        try {
          copyText(lines.join('\n')).then(function () { toast('اتنسخ ' + lines.length + ' صنف'); })
            .catch(function () { toast('مقدرتش أنسخ — جرّب تاني', true); });
        } catch (e) { toast('مقدرتش أنسخ — جرّب تاني', true); }
      });
    });
    /* تغيير التركيز جوه الكارت + تثبيت التركيز الافتراضي */
    body.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      /* V.369: فصل صف مدموج بالسعر بدوسة واحدة — يتسجل في العدّاد
         المحلي والمفتاح يتحفظ فما يرجعش يندمج على الجهاز ده */
      var sb = t.closest('[data-price-split]');
      if (sb) {
        addPriceSplitKey(sb.getAttribute('data-price-split'));
        recordPriceSplit();
        var lp = state.compare.lastPaint;
        if (lp) paintCompare(lp.items, lp.tokens, lp.totalIds);
        toast('اتفصل الصف — رجع صفوف منفصلة');
        return;
      }
      var vb = t.closest('[data-variant]');
      if (vb) {
        var ck = vb.getAttribute('data-card');
        var vk = vb.getAttribute('data-variant');
        var card = (state.compare.cards || []).filter(function (c) { return c.key === ck; })[0];
        if (!card) return;
        card.variants.forEach(function (v) {
          if (v.key === vk) { card.active = v; card.activeKey = vk; }
        });
        repaintCompareRows();
        return;
      }
      var pb = t.closest('[data-pin]');
      if (pb) {
        var ck2 = pb.getAttribute('data-pin');
        var card2 = (state.compare.cards || []).filter(function (c) { return c.key === ck2; })[0];
        if (!card2) return;
        var pins = state.compare.pins || (state.compare.pins = {});
        if (pins[ck2] === card2.activeKey) delete pins[ck2];
        else pins[ck2] = card2.activeKey;
        DB.metaSet('pins_v1', pins).catch(function () { /* مش مشكلة، التثبيت محفوظ في الذاكرة */ });
        repaintCompareRows();
      }
    });

    paintCompareRows(COMPARE_PAGE);
    document.getElementById('cmp-more').addEventListener('click', function () { paintCompareRows(COMPARE_PAGE); });
  }

  /* أسماء الأصناف اللي في الشيتات — تتعرض تحت الجدول كمعلومة، مش كعنوان صف */
  function namesLine(list) {
    var names = [];
    var seen = {};
    list.slice(0, 6).forEach(function (g) {
      var n = String(g.name || '').trim();
      if (n && !seen[n]) { seen[n] = 1; names.push(n); }
    });
    if (!names.length) return '';
    return ' · أسماء في الشيتات: ' + names.join(' / ');
  }

  /* إعادة رسم نفس عدد الصفوف المعروضة بعد تغيير التركيز أو التثبيت */
  function repaintCompareRows() {
    var tbody = document.getElementById('mx-body');
    if (!tbody) return;
    var shown = Math.max(state.compare.shown || 0, COMPARE_PAGE);
    state.compare.shown = 0;
    tbody.innerHTML = '';
    paintCompareRows(shown);
  }

  function paintCompareRows(n) {
    var tbody = document.getElementById('mx-body');
    if (!tbody) return;
    var rawQuery = state.compare.rawQuery || '';
    var list = state.compare.cards || [];
    var colIds = state.compare.cols;
    var from = state.compare.shown;
    var to = Math.min(list.length, from + n);
    var topD = state.compare.topDiscount || {};
    var copied = state.compare.copiedCols || (state.compare.copiedCols = {});
    var mainCols = state.compare.mainCols || colIds;
    var extraCols = state.compare.extraCols || [];
    var whName = function (wid) { return (state.compare.whNames && state.compare.whNames[wid]) || 'مخزن'; };

    /* V.361: صنف واحد مكدّس في الخانة باسمه زي الشيت وخصمه وسعره —
       السعر القديم باهت ومعلّم بسببه وبره الأخضر */
    function stackItemHtml(it, rowMax) {
      var d = typeof it.discount === 'number' ? it.discount : null;
      var f = finalPriceOf(it);
      var isTop = !it.priceOld && d !== null && rowMax !== null &&
        Math.abs(d - rowMax) < 0.005;
      return '<div class="mx-stack-item' + (it.priceOld ? ' mx-old' : '') +
        (isTop ? ' mx-stack-top' : '') + '">' +
        '<div class="mx-item-name">' + esc(it.name || '') + '</div>' +
        '<div class="mx-disc">' + esc(fmtPct(it.discount)) + '</div>' +
        '<div class="mx-psm">' + esc(f === null ? fmtPrice(it.price) : fmtPrice(f)) +
        (typeof it.price === 'number' ? ' · قائمة ' + esc(fmtPrice(it.price)) : '') + '</div>' +
        (it.priceOld ? '<div class="mx-flag mx-flag-old">' + esc(it.priceOld) + '</div>' : '') +
        '</div>';
    }

    /* V.316: خانة المخزن = نسبة الخصم كبيرة والسعر الصغير تحتها، أو «مش موجود» */
    function cellHtml(g, wid, rowMax, discFlag) {
      var it = g.byWh[wid];
      var all = (g.byWhAll && g.byWhAll[wid]) || (it ? [it] : []);
      /* V.361: الصف المعلّم (أو مخزن فيه أكتر من صنف: جديد وقديم)
         كل أصنافه تتكدس في الخانة بأسمائها، مفيش صنف بيستخبى */
      if (all.length && (g.confident === false || all.length > 1)) {
        return '<td class="mx-cell mx-stack-cell">' +
          all.map(function (x) { return stackItemHtml(x, rowMax); }).join('') + '</td>';
      }
      /* V.317: الصياغة المؤكدة الوحيدة = الصنف مش في الشيت اللي اترفع للمخزن ده.
         إحنا مش بنعرف إذا المخزن عنده الصنف ولا لأ. */
      if (!it) return '<td class="mx-cell"><span class="mx-no">مش في الشيت</span></td>';
      var d = typeof it.discount === 'number' ? it.discount : null;
      var f = finalPriceOf(it);
      /* V.361: السعر القديم الوحيد باهت وبره الأخضر */
      var isTop = !it.priceOld && d !== null && rowMax !== null && Math.abs(d - rowMax) < 0.005;
      /* V.350: needsReview بتتخزن ١ مش true — العلامة ما كانتش بتظهر أصلًا */
      var rev = !!it.needsReview || (d !== null && d >= 90);
      /* V.317: اسم من غير حجم/تركيز = الخانة مش مؤكدة */
      var noSize = !sizeKnown(it);
      /* V.350/V.358: قيمة غامضة بالقراءة المرجحة (خصم و/أو سعر)، أو
         خصم بعيد عن باقي المخازن — الصافي بيظهر مع علامة «راجع» */
      var discMark = '';
      if (discFlag === 'suspect') {
        var ambD = P.ambiguousCandidateOf(it, 'discount');
        var ambP = P.ambiguousCandidateOf(it, 'price');
        discMark = '<div class="mx-flag mx-flag-disc" title="رقم عشري غامض — راجعه من الشيت">راجع: ' +
          esc([ambD ? 'خصم ' + fmtPct(ambD.to) + '؟' : null,
               ambP ? 'سعر ' + fmtPrice(ambP.to) + '؟' : null].filter(Boolean).join(' · ') || 'مشكوك؟') +
          '</div>';
      } else if (discFlag === 'anomaly') {
        discMark = '<div class="mx-flag mx-flag-disc" title="الخصم بعيد عن باقي المخازن لنفس الصنف — راجعه">⚠ خصم مختلف</div>';
      }
      return '<td class="mx-cell' + (isTop ? ' mx-top' : '') + (it.priceOld ? ' mx-old' : '') + '">' +
        '<div class="mx-disc">' + esc(fmtPct(it.discount)) + '</div>' +
        '<div class="mx-psm">' + esc(f === null ? fmtPrice(it.price) : fmtPrice(f)) + '</div>' +
        (it.priceOld ? '<div class="mx-flag mx-flag-old">' + esc(it.priceOld) + '</div>' : '') +
        discMark +
        (rev && discFlag !== 'suspect' ? '<div class="mx-flag">راجع</div>' : '') +
        (noSize ? '<div class="mx-flag mx-flag-size">حجم؟</div>' : '') +
        (function () {
          /* V.338: وضوح إن الرقم اللي طابق هو عدد العبوة أو جزء تاني من التركيب */
          var tier = state.searchTiers && state.searchTiers[it.id];
          if (tier === 4) return '<div class="mx-flag mx-flag-tier">تركيب — الترتيب غير مؤكد</div>';
          if (tier === 2) return '<div class="mx-flag mx-flag-tier">عدد العبوة</div>';
          if (tier === 3) return '<div class="mx-flag mx-flag-tier">من التركيب</div>';
          return '';
        })() + '</td>';
    }
    function extraCellHtml(g, rowMax, flagsByWid) {
      var parts = [];
      extraCols.forEach(function (wid) {
        var it = g.byWh[wid];
        if (!it) return;
        var all = (g.byWhAll && g.byWhAll[wid]) || [it];
        /* V.361: المعلّم في عمود «الباقي» يتكدس بأسمائه زي الأعمدة الأساسية */
        if (g.confident === false || all.length > 1) {
          parts.push('<div class="mx-extra-stack"><span class="mx-extra-wh">' +
            esc(whName(wid)) + '</span>' +
            all.map(function (x) { return stackItemHtml(x, rowMax); }).join('') + '</div>');
          return;
        }
        var mark = flagsByWid && flagsByWid[wid] ? ' ⚠' : '';
        parts.push('<span class="mx-extra' + (it.priceOld ? ' mx-old' : '') + '">' +
          esc(whName(wid)) + ' ' + esc(fmtPct(it.discount)) + mark +
          (it.priceOld ? ' · ' + esc(it.priceOld) : '') + '</span>');
      });
      return '<td class="mx-cell mx-extra-cell">' + (parts.length ? parts.join('') : '') + '</td>';
    }

    var html = '';
    /* V.346: رقم لكل صف (تركيز/شكل)، بيكمّل عبر الصفحات */
    var rowNo = compareRowsBefore(list, from);
    for (var i = from; i < to; i++) {
      var card = list[i];
      var vars = (card.variants && card.variants.length) ? card.variants
        : (card.active ? [card.active] : []);
      for (var vi = 0; vi < vars.length; vi++) {
        var g = vars[vi];
        var rowMax = null;
        /* V.350: تنبيهات الخصم للصف كله، والمشكوك ما يدخلش «الأعلى خصم» */
        var allCols = mainCols.concat(extraCols);
        var rowFlags = rowDiscFlags(allCols.map(function (wid) {
          var it0 = g.byWh[wid];
          return it0 ? { discount: typeof it0.discount === 'number' ? it0.discount : null, suspect: numAmbiguousOf(it0) }
            : { discount: null, suspect: false };
        }));
        var flagsByWid = {};
        allCols.forEach(function (wid, ci) { flagsByWid[wid] = rowFlags[ci]; });
        if (g.confident !== false) allCols.forEach(function (wid) {
          /* V.360: الأخضر «الأعلى خصم» جوه المجموعات الواثقة بس */
          var it0 = g.byWh[wid];
          if (!it0 || typeof it0.discount !== 'number' || numAmbiguousOf(it0)) return;
          if (it0.priceOld) return;   /* V.361: السعر القديم بره الأخضر */
          if (rowMax === null || it0.discount > rowMax) rowMax = it0.discount;
        });
        rowNo++;
        /* V.361: سبب من كلمتين للمعلّم، وملحوظة السعر الجديد لقاعدة د —
           من غير رسالة معطلة */
        var label = compareRowLabelHtml(card.name, g.variantLabel, rowNo) +
          /* V.369: شارة الدمج بالسعر + سببه الحقيقي + فصل بدوسة واحدة */
          (g.priceMerged
            ? '<div class="mx-flag mx-flag-merge">اتجمّع بالسعر</div>' +
              (g.priceMergeReason
                ? '<div class="mx-merge-reason">' + esc(g.priceMergeReason) + '</div>' : '') +
              '<button type="button" class="mx-split-btn" data-price-split="' +
                esc(g.priceMergeKey) + '">فصل</button>'
            : '') +
          (g.confident === false && g.confReason
            ? '<div class="mx-flag mx-flag-conf">' + esc(g.confReason) + '</div>' : '') +
          (g.priceNote
            ? '<div class="mx-flag mx-flag-note">' + esc(g.priceNote) + '</div>' : '') +
          (g.dupNote
            ? '<div class="mx-flag mx-flag-note">' + esc(g.dupNote) + '</div>' : '');
        html += '<tr><td class="mx-label">' + label + '</td>';
        mainCols.forEach(function (wid) { html += cellHtml(g, wid, rowMax, flagsByWid[wid]); });
        html += extraCellHtml(g, rowMax, flagsByWid);
        html += '</tr>';
      }
    }
    tbody.insertAdjacentHTML('beforeend', html);
    state.compare.shown = to;
    var moreBtn = document.getElementById('cmp-more');
    if (moreBtn) {
      moreBtn.hidden = to >= list.length;
      moreBtn.textContent = 'زوّد أصناف (' + fmtInt(list.length - to) + ' فاضل)';
    }
  }

  /* ================= القاموس عربي ↔ إنجليزي ================= */
  function loadDict() {
    return DB.dictAll().then(function (entries) {
      state.dict.entries = entries || [];
      var byAr = {};
      var byEn = {};
      state.dict.entries.forEach(function (e) {
        if (e.arKey) byAr[e.arKey] = e;
        if (e.enKey) byEn[e.enKey] = e;
      });
      state.dict.byAr = byAr;
      state.dict.byEn = byEn;
    });
  }

  /* بيتعلم من الشيت نفسه:
     - ربط العلامة التجارية: «بروفين» ↔ «Brufen» (ده اللي بيخلي العربي والإنجليزي يتجمعوا)
     - ربط الاسم الكامل لو الاسم فيه اللغتين مع بعض */
  function learnFromItems(items) {
    var pairs = {};
    items.forEach(function (it) {
      var parts = P.langParts(it.name);
      var arWords = String(parts.ar || '').match(/[\u0600-\u06FF]{3,}/g) || [];
      var enWords = String(parts.en || '').match(/[A-Za-z]{3,}/g) || [];
      if (arWords.length && enWords.length) {
        // قلب الاسم العربي: الكلمات قبل أول رقم
        var arCore = [];
        for (var wi = 0; wi < arWords.length; wi++) {
          if (/[0-9]/.test(arWords[wi])) break;
          arCore.push(arWords[wi]);
          if (arCore.length >= 4) break;
        }
        var enCore = [];
        for (var ei = 0; ei < enWords.length; ei++) {
          if (/[0-9]/.test(enWords[ei])) break;
          enCore.push(enWords[ei]);
          if (enCore.length >= 4) break;
        }
        if (arCore.length && enCore.length) {
          var arKey2 = P.normalize(arCore.join(' '));
          var enKey2 = P.normalize(enCore.join(' ')).replace(/ /g, '');
          var bkey = 'b:' + arKey2;
          if (arKey2 && enKey2 && !state.dict.byAr[bkey] && !pairs[bkey]) {
            pairs[bkey] = {
              key: bkey, arKey: bkey, enKey: 'b:' + enKey2,
              arName: arCore.join(' '), enName: enCore.join(' '),
              kind: 'brand', source: 'auto', updatedAt: Date.now()
            };
          }
        }
      }
      var ar = P.arKeyOf(it.name);
      var en = P.enKeyOf(it.name);
      if (!ar || !en) return;
      if (state.dict.byAr[ar] || pairs[ar]) return; // متسجل قبل كده
      pairs[ar] = {
        key: ar,
        arKey: ar,
        enKey: en,
        arName: (parts.ar || it.name).trim(),
        enName: (parts.en || '').trim(),
        kind: 'name',
        source: 'auto',
        updatedAt: Date.now()
      };
    });
    var list = Object.keys(pairs).map(function (k) { return pairs[k]; });
    if (!list.length) return Promise.resolve(0);
    return DB.dictPutMany(list).then(function (n) {
      return loadDict().then(function () { return n; });
    });
  }

  function renderDict() {
    setTopChip('');
    main.innerHTML =
      '<h1>القاموس</h1>' +
      '<p class="sub">بيربط اسم الصنف العربي بالإنجليزي، عشان المخزن اللي بيسلّم بالإنجليزي والتاني بالعربي يطلعوا في صف واحد في المقارنة.</p>' +
      '<div class="searchbox">' + ICON_SEARCH + '<input id="dq" type="search" placeholder="دور في القاموس" autocomplete="off" /></div>' +
      '<div class="muted small" id="dict-count"></div>' +
      '<div class="rows" id="dict-list"></div>' +
      '<button class="btn soft small" id="dict-add">أضف ربط يدوي</button>';

    var input = document.getElementById('dq');
    input.addEventListener('input', debounce(function () { paintDict(input.value); }, 150));
    document.getElementById('dict-add').addEventListener('click', function () { openDictEditor(null); });
    paintDict('');
  }

  function paintDict(q) {
    var list = document.getElementById('dict-list');
    var count = document.getElementById('dict-count');
    if (!list) return;
    var norm = P.normalize(q || '');
    var all = state.dict.entries.slice().sort(function (a, b) {
      return String(a.arName || '').localeCompare(String(b.arName || ''), 'ar');
    });
    var filtered = norm
      ? all.filter(function (e) {
        return P.normalize(e.arName).indexOf(norm) !== -1 || P.normalize(e.enName).indexOf(norm) !== -1;
      })
      : all;
    count.textContent = fmtInt(filtered.length) + ' ربط' + (filtered.length > 80 ? ' — بيظهر أول 80' : '');
    if (!filtered.length) {
      list.innerHTML = '<div class="empty">مفيش روابط لسه.<br/>ارفع شيت فيه الاسم العربي والإنجليزي مع بعض وهو هيتعلم لوحده، أو ضيف ربط يدوي.</div>';
      return;
    }
    var html = '';
    filtered.slice(0, 80).forEach(function (e) {
      html += '<div class="row"><div class="row-main">' +
        '<span class="row-store">' + esc(e.arName || e.arKey) + '</span>' +
        '<span class="row-file">' + esc(e.enName || e.enKey || '') + '</span>' +
        '</div><div class="row-side">' +
        '<span class="chip-src' + (e.source === 'manual' ? ' man' : '') + '">' +
        (e.kind === 'brand' ? 'علامة' : 'اسم كامل') + ' · ' + (e.source === 'manual' ? 'يدوي' : 'تلقائي') + '</span>' +
        '<button class="link" data-edit="' + esc(e.key) + '">تعديل</button>' +
        '<button class="link" data-del="' + esc(e.key) + '">امسح</button>' +
        '</div></div>';
    });
    list.innerHTML = html;
    list.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-edit');
        var e = state.dict.entries.filter(function (x) { return x.key === key; })[0];
        openDictEditor(e);
      });
    });
    list.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-del');
        confirmDialog('تمسح الربط ده من القاموس؟', 'الأصناف هترجع تتجمع بالاسم بس.', 'امسح', 'بلاش')
          .then(function (yes) {
            if (!yes) return;
            DB.dictDelete(key).then(function () {
              return loadDict();
            }).then(function () {
              toast('اتمسح من القاموس');
              paintDict(document.getElementById('dq').value);
            }).catch(function (e) { reportFailure('مسح من القاموس', e); });
          });
      });
    });
  }

  function openDictEditor(entry) {
    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML =
      '<div class="sheet-card" role="dialog" aria-modal="true">' +
      '<div class="sheet-head"><div class="sheet-title">' + (entry ? 'تعديل ربط' : 'ربط جديد') + '</div>' +
      '<button class="sheet-close" data-close>إلغاء</button></div>' +
      '<div class="field"><span class="field-label">الاسم العربي</span>' +
      '<input class="rv-in" id="de-ar" value="' + esc(entry ? entry.arName || '' : '') + '" placeholder="مثال: كتافلام 50" /></div>' +
      '<div class="field"><span class="field-label">الاسم الإنجليزي</span>' +
      '<input class="rv-in" id="de-en" value="' + esc(entry ? entry.enName || '' : '') + '" placeholder="مثال: Cataflam 50" /></div>' +
      '<div class="btn-row"><button class="btn small" id="de-save">حفظ</button>' +
      '<button class="btn small soft" id="de-cancel">إلغاء</button></div>' +
      '</div>';
    modalRoot.appendChild(wrap);
    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.hasAttribute('data-close') || e.target.id === 'de-cancel') close();
    });
    document.getElementById('de-save').addEventListener('click', function () {
      var arName = document.getElementById('de-ar').value.trim();
      var enName = document.getElementById('de-en').value.trim();
      if (!arName || !enName) { toast('اكتب الاسمين العربي والإنجليزي', true); return; }
      var arKey = P.arKeyOf(arName);
      var enKey = P.enKeyOf(enName);
      if (!arKey) { toast('الاسم العربي مفيش فيه حروف عربية', true); return; }
      if (!enKey) { toast('الاسم الإنجليزي مفيش فيه حروف إنجليزية', true); return; }
      var rec = {
        key: entry ? entry.key : arKey,
        arKey: arKey,
        enKey: enKey,
        arName: arName,
        enName: enName,
        source: 'manual',
        updatedAt: Date.now()
      };
      DB.dictPut(rec).then(function () {
        // لو المفتاح اتغير، نشيل القديم
        if (entry && entry.key !== rec.key) return DB.dictDelete(entry.key);
        return null;
      }).then(function () {
        return loadDict();
      }).then(function () {
        close();
        toast('اتحفظ في القاموس');
        paintDict(document.getElementById('dq') ? document.getElementById('dq').value : '');
      }).catch(function (e) { reportFailure('حفظ ربط في القاموس', e); });
    });
  }

  /* ================= السلة ================= */
  function cartSave() {
    DB.metaSet('cart_v1', state.cart).catch(function (e) { reportFailure('حفظ السلة', e); });
  }

  function addToCart(it) {
    // مفتاح السطر = هوية الصنف (نفس الصنف من أي مخزن بيتجمع في سطر واحد)
    var key = resolveKey(it) || (it.wid + ':' + it.id);
    var found = state.cart.filter(function (l) { return l.key === key; })[0];
    if (found) {
      found.qty += 1;
      if (!found.id) { found.id = it.id; found.wid = it.wid; found.name = it.name; }
    } else {
      state.cart.push({ key: key, wid: it.wid, id: it.id, name: it.name, qty: 1 });
    }
    cartSave();
    paintHomeCounters();
    toast('اتضاف للسلة (' + fmtInt(state.cart.length) + ')');
  }

  /* بدائل الصنف في كل المخازن (نفس مفتاح القاموس) */
  function alternativesFor(it) {
    var sig = P.signatureOf(it.name);
    var firstWord = sig.core ? String(sig.core).split(' ')[0] : '';
    var tokens = firstWord ? [firstWord] : queryTokens(it.name).slice(0, 1);
    if (!tokens.length) return Promise.resolve([it]);
    return DB.searchIds(tokens, 4000).then(function (ids) {
      if (!ids.length) return [it];
      return DB.getItems(ids.slice(0, COMPARE_CAP));
    }).then(function (items) {
      var key = resolveKey(it);
      var out = items.filter(function (c) { return resolveKey(c) === key; });
      if (!out.length) out = [it];
      return out;
    });
  }

  function renderCart() {
    setTopChip('');
    main.innerHTML = '<h1>السلة</h1><p class="muted">بيحسب الأرخص في كل صنف…</p>';
    if (!state.cart.length) {
      DB.listWarehouses().then(function (list) {
        state.warehouses = list;
        if (emptyStateKind(list) === 'no-warehouses') {
          main.innerHTML = '<h1>السلة</h1>' + noWarehousesHtml();
          return;
        }
        main.innerHTML = '<h1>السلة</h1><div class="empty">السلة فاضية.<br/>من شاشة المقارنة اضغط «+ للسلة» جنب أي سعر.</div>' +
          '<button class="btn" id="to-cmp">روح للمقارنة</button>';
        document.getElementById('to-cmp').addEventListener('click', function () { go('compare'); });
      }).catch(function (e) { reportFailure('قراءة قائمة المخازن', e); });
      return;
    }
    var ids = state.cart.map(function (l) { return l.id; });
    DB.getItems(ids).then(function (items) {
      var byId = {};
      items.forEach(function (i) { byId[i.id] = i; });
      // دمج أي سطور مكررة لنفس الصنف (من سلات قديمة) بجمع الكميات
      var merged = {};
      var mergedList = [];
      state.cart.forEach(function (line) {
        var it = byId[line.id];
        var k = it ? (resolveKey(it) || line.key) : line.key;
        if (merged[k]) { merged[k].qty += (line.qty || 1); return; }
        var copy = { key: k, wid: line.wid, id: line.id, name: line.name, qty: line.qty || 1 };
        merged[k] = copy;
        mergedList.push(copy);
      });
      if (mergedList.length !== state.cart.length) {
        state.cart = mergedList;
        cartSave();
      }
      return Promise.all(state.cart.map(function (line) {
        var it = byId[line.id];
        if (!it) return { line: line, it: null };
        return alternativesFor(it).then(function (opts) {
          var best = null;
          var worst = null;
          opts.forEach(function (c) {
            var f = finalPriceOf(c);
            if (f === null) return;
            if (!best || f < best.f) best = { f: f, item: c };
            if (!worst || f > worst.f) worst = { f: f, item: c };
          });
          return { line: line, it: it, best: best, worst: worst };
        });
      }));
    }).then(function (rows) {
      return DB.listWarehouses().then(function (l) { state.warehouses = l; paintCart(rows); });
    }).catch(function (e) {
      reportFailure('حساب السلة', e);
    });
  }

  function paintCart(rows) {
    var whById = {};
    state.warehouses.forEach(function (w) { whById[w.id] = w; });
    var perWh = {};
    var savings = 0;
    var totalBest = 0;
    var html = '';

    rows.forEach(function (r) {
      var line = r.line;
      var it = r.it;
      var qty = line.qty || 1;
      var best = r.best;
      var name = it ? it.name : line.name;
      if (best) {
        totalBest += best.f * qty;
        if (r.worst && r.worst.f > best.f) savings += (r.worst.f - best.f) * qty;
        var wid = best.item.wid;
        if (!perWh[wid]) perWh[wid] = { n: 0, total: 0 };
        perWh[wid].n += qty;
        perWh[wid].total += best.f * qty;
      }
      var cheapestWh = best && whById[best.item.wid] ? whById[best.item.wid].name : '';
      var cheaper = best && it && best.item.wid !== it.wid;
      html += '<div class="cart-row">' +
        '<div class="cart-main">' +
        '<div class="rv-name">' + esc(name) + '</div>' +
        '<div class="rv-meta">' + (best ? 'أرخص: <b>' + esc(fmtPrice(best.f)) + '</b>' : '<b class="cart-warn">الخصم ناقص في الشيت</b>') +
        (cheapestWh ? ' من ' + esc(cheapestWh) : '') +
        (cheaper ? ' <span class="cart-hint">(أرخص من اللي انت واقف عليه)</span>' : '') +
        '</div></div>' +
        '<div class="cart-qty">' +
        '<button class="qbtn" data-dec="' + esc(line.key) + '">−</button>' +
        '<span>' + fmtInt(qty) + '</span>' +
        '<button class="qbtn" data-inc="' + esc(line.key) + '">+</button>' +
        '</div>' +
        '<button class="link" data-rm="' + esc(line.key) + '">امسح</button>' +
        '</div>';
    });

    var whKeys = Object.keys(perWh);
    var whHtml = '';
    whKeys.forEach(function (wid) {
      var w = whById[wid];
      whHtml += '<div class="row"><div class="row-main">' +
        '<span class="row-store">' + esc(w ? w.name : 'مخزن') + '</span>' +
        '<span class="row-file">' + fmtInt(perWh[wid].n) + ' وحدة · ' + esc(fmtPrice(perWh[wid].total)) + '</span>' +
        '</div><div class="row-side">' +
        '<button class="btn soft small" data-export="' + esc(wid) + '">صدّر طلب</button>' +
        '</div></div>';
    });

    main.innerHTML =
      '<h1>السلة</h1>' +
      '<div class="facts">' +
      '<div class="fact hi"><span class="k">أرخص إجمالي</span><span class="v">' + esc(fmtPrice(totalBest)) + '</span></div>' +
      '<div class="fact"><span class="k">توفير عن أغلى خيار</span><span class="v">' + esc(fmtPrice(savings)) + '</span></div>' +
      '</div>' +
      '<div class="rows">' + html + '</div>' +
      '<h3>التوزيع الأرخص على المخازن</h3>' +
      '<div class="rows">' + whHtml + '</div>' +
      '<div class="note">التوزيع بيختار لكل صنف أرخص مخزن عنده. التوفير محسوب مقارنة بأغلى سعر لنفس الصنف في المخازن اللي عندك.</div>';

    main.querySelectorAll('[data-inc]').forEach(function (b) {
      b.addEventListener('click', function () { bump(b.getAttribute('data-inc'), 1); });
    });
    main.querySelectorAll('[data-dec]').forEach(function (b) {
      b.addEventListener('click', function () { bump(b.getAttribute('data-dec'), -1); });
    });
    main.querySelectorAll('[data-rm]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-rm');
        state.cart = state.cart.filter(function (l) { return l.key !== key; });
        cartSave();
        renderCart();
      });
    });
    main.querySelectorAll('[data-export]').forEach(function (b) {
      b.addEventListener('click', function () { exportOrder(b.getAttribute('data-export'), rows); });
    });
    paintHomeCounters();
  }

  function bump(key, d) {
    var line = state.cart.filter(function (l) { return l.key === key; })[0];
    if (!line) return;
    line.qty = Math.max(1, (line.qty || 1) + d);
    cartSave();
    renderCart();
  }

  /* صفحة طلب داخل التطبيق: قابلة للطباعة/حفظ PDF من غير نوافذ منبثقة */
  function exportOrder(wid, rows) {
    var wh = state.warehouses.filter(function (w) { return w.id === wid; })[0];
    var lines = [];
    var seen = {};
    rows.forEach(function (r) {
      if (!r.best || r.best.item.wid !== wid) return;
      var nm = P.normalize(r.best.item.name);
      if (seen[nm]) { seen[nm].qty += (r.line.qty || 1); return; }
      var line = { name: r.best.item.name, qty: r.line.qty || 1, unit: r.best.f };
      seen[nm] = line;
      lines.push(line);
    });
    if (!lines.length) { toast('مفيش أصناف للمخزن ده في السلة', true); return; }
    /* صافي الفاتورة بعد الخصم في كل مخزن لنفس السلة */
    Promise.all(rows.map(function (r) {
      return alternativesFor(r.best.item).then(function (opts) { return { row: r, opts: opts }; })
        .catch(function () { return { row: r, opts: [r.best.item] }; });
    })).then(function (all) {
      var perWh = {};
      state.warehouses.forEach(function (w) {
        if (w.status === 'draft' || w.__broken) return;
        perWh[w.id] = { wid: w.id, name: w.name, total: 0, missing: 0 };
      });
      all.forEach(function (x) {
        var qty = (x.row.line && x.row.line.qty) || 1;
        var bestByWh = {};
        x.opts.forEach(function (c) {
          var f = finalPriceOf(c);
          if (f === null) return;
          if (bestByWh[c.wid] === undefined || f < bestByWh[c.wid]) bestByWh[c.wid] = f;
        });
        Object.keys(perWh).forEach(function (k) {
          if (bestByWh[k] === undefined) perWh[k].missing++;
          else perWh[k].total += bestByWh[k] * qty;
        });
      });
      var list = Object.keys(perWh).map(function (k) { return perWh[k]; })
        .sort(function (a, b) { return a.total - b.total; });
      state.order = { wid: wid, whName: wh ? wh.name : 'مخزن', lines: lines, perWh: list };
      go('order');
    }).catch(function () {
      state.order = { wid: wid, whName: wh ? wh.name : 'مخزن', lines: lines, perWh: [] };
      go('order');
    });
  }

  function renderOrder() {
    setTopChip('');
    var o = state.order;
    if (!o) { go('cart'); return; }
    var total = o.lines.reduce(function (s, l) { return s + l.unit * l.qty; }, 0);
    var body = '';
    o.lines.forEach(function (l, i) {
      body += '<tr><td class="ord-n">' + (i + 1) + '</td>' +
        '<td class="ord-nm">' + esc(l.name) + '</td>' +
        '<td>' + fmtInt(l.qty) + '</td>' +
        '<td>' + esc(fmtPrice(l.unit)) + '</td>' +
        '<td>' + esc(fmtPrice(l.unit * l.qty)) + '</td></tr>';
    });

    main.innerHTML =
      '<div class="no-print btn-row">' +
      '<button class="btn small" id="ord-print">اطبع / احفظ PDF</button>' +
      '<button class="btn soft small" id="ord-copy">انسخ الطلب</button>' +
      '</div>' +
      '<div id="order-sheet">' +
      '<h1>طلب من ' + esc(o.whName) + '</h1>' +
      '<p class="sub">' + esc(fmtDate(Date.now())) + ' · ' + fmtInt(o.lines.length) + ' صنف</p>' +
      '<div class="mx-wrap"><table class="ord"><thead><tr>' +
      '<th>#</th><th>الصنف</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="ord-total">الإجمالي: ' + esc(fmtPrice(total)) + '</div>' +
      (o.perWh && o.perWh.length ? '<div class="ord-whs"><b>صافي الفاتورة بعد الخصم في كل مخزن:</b><ul>' +
        o.perWh.map(function (w) {
          return '<li>' + esc(w.name) + ': ' + esc(fmtPrice(w.total)) +
            (w.missing ? ' <span class="small muted">(ناقص ' + arNum(w.missing) + ' صنف)</span>' : '') + '</li>';
        }).join('') + '</ul></div>' : '') +
      '<p class="small muted">الأسعار بعد الخصم حسب شيت المخزن المحفوظ عندك.</p>' +
      '</div>' +
      '<button class="btn soft small no-print" id="ord-back">ارجع للسلة</button>';

    document.getElementById('ord-print').addEventListener('click', function () {
      window.print();
    });
    document.getElementById('ord-copy').addEventListener('click', function () {
      var text = 'طلب من ' + o.whName + ' — ' + fmtDate(Date.now()) + '\n';
      o.lines.forEach(function (l, i) {
        text += 'صنف ' + arNum(i + 1) + ': ' + l.name + ' × ' + arNum(l.qty) + ' = ' + fmtPrice(l.unit * l.qty) + '\n';
      });
      text += 'الإجمالي: ' + fmtPrice(total);
      if (o.perWh && o.perWh.length) {
        text += '\n\nصافي الفاتورة بعد الخصم في كل مخزن:\n';
        o.perWh.forEach(function (w) {
          text += w.name + ': ' + fmtPrice(w.total) +
            (w.missing ? ' (ناقص ' + arNum(w.missing) + ' صنف)' : '') + '\n';
        });
      }
      copyText(text).then(function () {
        toast('اتنسخ الطلب — ابعته للمخزن زي ما هو');
      }).catch(function () {
        toast('مش قادر أنسخ تلقائيًا', true);
      });
    });
    document.getElementById('ord-back').addEventListener('click', function () { go('cart'); });
  }

  /* ================= رفع الطلبية (PDF / صورة / أي ملف) ================= */
  function renderOrderUpload() {
    setTopChip('');
    main.insertAdjacentHTML('beforeend',
      '<h1>ارفع الطلبية</h1>' +
      '<p class="sub">اختار الطلبية من الجهاز. لو PDF فيه نص، الأصناف بتتقري على طول وبتدخل على شاشة «خصم صنف».</p>' +
      '<div class="src-list">' +
      '<label class="src-card"><input type="file" id="src-pdf" accept=".pdf,application/pdf" hidden />' +
      '<b>PDF من الجهاز</b><span>أفضل حاجة — بيقرا الأصناف لوحده</span></label>' +
      '<label class="src-card"><input type="file" id="src-img" accept="image/*" capture="environment" hidden />' +
      '<b>صورة أو كاميرا</b><span>صوّر الطلبية من الموبايل</span></label>' +
      '<label class="src-card"><input type="file" id="src-any" accept=".xlsx,.xls,.csv,.txt,.json,.pdf,image/*" hidden />' +
      '<b>أي ملف</b><span>Excel · CSV · TXT · JSON · PDF · صورة</span></label>' +
      '</div>' +
      '<div id="ord-upload-note" class="note"></div>' +
      '<p class="sub small" style="margin-top:18px">عندك ملف نواقص وعايز تعرف خصم كل صنف في مخازنك؟ ' +
      '<button class="link" id="go-shortages">افتح نواقصي</button></p>');
    var gs = document.getElementById('go-shortages');
    if (gs) gs.addEventListener('click', function () { go('shortages'); });

    ['src-pdf', 'src-img', 'src-any'].forEach(function (id) {
      var input = document.getElementById(id);
      input.addEventListener('change', function () {
        var f = input.files && input.files[0];
        if (!f) return;
        handleOrderFile(f);
      });
    });
  }

  function handleOrderFile(file) {
    var note = document.getElementById('ord-upload-note');
    var fmt = P.detectFormat(file.name);
    if (/^image\//.test(file.type) || /\.(jpg|jpeg|png|heic|webp)$/i.test(file.name)) {
      runOrderOcr(file);
      return;
    }
    showBusy('بيقرا الطلبية…');
    var job;
    if (fmt === 'pdf') {
      job = readPdfNames(file);
    } else {
      job = P.readFile(file, function (st) { setBusyStage(st, 40); }).then(function (res) {
        var built = P.buildItems(res.rows);
        return built.items.map(function (x) { return x.name; }).filter(Boolean);
      });
    }
    job.then(function (names) {
      hideBusy();
      names = (names || []).filter(function (n) { return n && n.length > 2; }).slice(0, 40);
      if (!names.length) {
        showError('مفيش أصناف في الملف', 'مقدرتش أطلع أسماء أصناف من الملف ده. لو الطلبية صورة أو PDF مصوّر، محتاجين قراءة الصور (متأجلة).', '');
        return;
      }
      state.compare.queue = names;
      go('compare');
      setTimeout(function () {
        var q = document.getElementById('q');
        if (q) { q.value = names[0]; q.dispatchEvent(new Event('input')); }
      }, 120);
    }).catch(function (e) {
      hideBusy();
      reportFailure('قراءة الطلبية', e);
    });
  }

  /* ---------- قراءة صورة الطلبية (أسماء بس) ---------- */
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js';
      s.onload = function () { window.Tesseract ? resolve(window.Tesseract) : reject(new Error('محرك القراءة مش اتحمّل')); };
      s.onerror = function () { reject(new Error('مش قادر أجيب محرك قراءة الصور — تأكد من الإنترنت')); };
      document.head.appendChild(s);
    });
  }

  /* بنطلّع من كل سطر اسم الصنف بس: بنشيل الأرقام اللي قبله وبنقف عند أول رقم عشري (عمود السعر) */
  /* تنظيف اسم خارج من OCR: زوائد في الآخر + جرعة ملزوقة بالاسم */
  function cleanOcrName(t) {
    var s = String(t || '');
    s = s.replace(/[\s,،;:.\-_/\\|]+$/g, '').replace(/^[\s,،;:.\-_/\\|]+/g, '');
    /* حروف/رموز مفردة زايدة في الآخر (I · l · i · li · II · |) */
    s = s.replace(/(\s+(?:I|l|i|li|II|\|)\s*)+$/g, '');
    /* بعد شيل الحرف المفرد ممكن تفضل فاصلة في الآخر — بنشيلها تاني */
    s = s.replace(/[\s,،;:.\-_/\\|]+$/g, '');
    /* فصل الجرعة الملزوقة: DALACINC300MG10cAp -> DALACIN C 300 MG 10 c Ap */
    s = s.replace(/([A-Za-z\u0600-\u06FF])([0-9])/g, '$1 $2').replace(/([0-9])([A-Za-z\u0600-\u06FF])/g, '$1 $2');
    s = s.replace(/([0-9])\s*(MG|GM|ML|MCG|IU)\b/gi, '$1 $2');
    return s.replace(/\s+/g, ' ').trim();
  }

  function namesFromOcrText(text) {
    var lines = String(text || '').split(/\r?\n/);
    var out = [];
    var seen = {};
    lines.forEach(function (raw) {
      var t = String(raw || '').replace(/[|]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!t) return;
      if (!/[\u0600-\u06FF]|[A-Za-z]/.test(t)) return;
      // شيل رقم الصف في الأول
      t = t.replace(/^[0-9]{1,4}\s+/, '');
      // اقف عند أول رقم عشري أو رقم متبوع بمسافة بعد كلمة إنجليزية (عمود السعر)
      var cut = t.search(/[0-9]+\.[0-9]+/);
      if (cut > 0) t = t.slice(0, cut);
      t = t.replace(/[0-9]+:[0-9]+.*$/, '');
      // شيل أي أرقام خالصة في آخر السطر
      t = t.replace(/\s+[0-9.%]+\s*$/, '').trim();
      // تنظيف الزوائد والجرعة الملزوقة قبل المطابقة
      t = cleanOcrName(t);
      var letters = (t.match(/[\u0600-\u06FF]|[A-Za-z]/g) || []).length;
      if (letters < 4) return;
      if (t.length < 4 || t.length > 60) return;
      // كلمات عامة من واجهة البرنامج
      if (/^(drug name|qty|price|total|discount|item|code|name)$/i.test(t)) return;
      var k = P.normalize(t);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(t);
    });
    return out;
  }

  /* ---------- تجهيز صورة الطلبية قبل القراءة (كله على المتصفح) ---------- */
  function prepOrderImage(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        try {
          URL.revokeObjectURL(url);
          var SCALE = 2;
          var W = Math.max(1, Math.round(img.naturalWidth * SCALE));
          var H = Math.max(1, Math.round(img.naturalHeight * SCALE));
          var c = document.createElement('canvas');
          c.width = W; c.height = H;
          var ctx = c.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, W, H);

          var d = ctx.getImageData(0, 0, W, H);
          var px = d.data, n = W * H;
          var hist = new Uint32Array(256);
          var i, g;
          for (i = 0; i < px.length; i += 4) {
            g = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
            px[i] = px[i + 1] = px[i + 2] = g;
            hist[g]++;
          }
          /* نقطة 5% و95% للتباين */
          var acc = 0, lo = 0, hi = 255, k5 = n * 0.05, k95 = n * 0.95;
          for (var v = 0; v < 256; v++) { acc += hist[v]; if (acc >= k5) { lo = v; break; } }
          acc = 0;
          for (var v2 = 0; v2 < 256; v2++) { acc += hist[v2]; if (acc >= k95) { hi = v2; break; } }
          if (hi - lo < 24) { lo = 0; hi = 255; }
          var span = hi - lo;
          var lut = new Uint8Array(256);
          for (var v3 = 0; v3 < 256; v3++) {
            var t = (v3 - lo) / span;
            t = (t - 0.5) * 1.45 + 0.5;              /* تباين أعلى شوية */
            t = t < 0 ? 0 : (t > 1 ? 1 : t);
            lut[v3] = Math.round(t * 255);
          }
          for (i = 0; i < px.length; i += 4) {
            var nv = lut[px[i]];
            px[i] = px[i + 1] = px[i + 2] = nv;
          }
          ctx.putImageData(d, 0, 0);

          /* تصحيح الميل: بنجرب زوايا صغيرة ونختار اللي خطوطه الأفقية أوضح */
          var best = 0, bestScore = -1;
          var sample = document.createElement('canvas');
          var sw = Math.min(700, W), sh = Math.round(H * (sw / W));
          sample.width = sw; sample.height = sh;
          var sctx = sample.getContext('2d');
          var angles = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
          for (var ai = 0; ai < angles.length; ai++) {
            var a = angles[ai] * Math.PI / 180;
            sctx.save();
            sctx.fillStyle = '#fff';
            sctx.fillRect(0, 0, sw, sh);
            sctx.translate(sw / 2, sh / 2);
            sctx.rotate(a);
            sctx.drawImage(c, -sw / 2, -sh / 2, sw, sh);
            sctx.restore();
            var sd = sctx.getImageData(0, 0, sw, sh).data;
            var rowSums = new Float64Array(sh);
            for (var y = 0; y < sh; y++) {
              var s = 0;
              for (var x = 0; x < sw; x++) {
                if (sd[(y * sw + x) * 4] < 128) s++;
              }
              rowSums[y] = s;
            }
            var mean = 0;
            for (var r = 0; r < sh; r++) mean += rowSums[r];
            mean /= sh;
            var vari = 0;
            for (var r2 = 0; r2 < sh; r2++) { var dd = rowSums[r2] - mean; vari += dd * dd; }
            if (vari > bestScore) { bestScore = vari; best = angles[ai]; }
          }
          var out = c;
          if (best !== 0) {
            out = document.createElement('canvas');
            out.width = W; out.height = H;
            var octx = out.getContext('2d');
            octx.fillStyle = '#fff';
            octx.fillRect(0, 0, W, H);
            octx.translate(W / 2, H / 2);
            octx.rotate(best * Math.PI / 180);
            octx.drawImage(c, -W / 2, -H / 2);
          }
          resolve({ dataUrl: out.toDataURL('image/jpeg', 0.95), angle: best, width: out.width, height: out.height });
        } catch (e) { reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('الصورة مش بتتفتح')); };
      img.src = url;
    });
  }

  /* أسطر فيها رقم صنف في الأول + اسم لاتيني واضح */
  var OCR_JUNK = /(drug\s*name|كشف|جدول|ادوات|أدوات|تحرير|ترتيب|نواقص|الطريقة|الالية|الآلية|شهرى|شهري|مطلوب|رصيد|سعر|خصم|صحة|مخزن|اجمالي|إجمالي|صنف|الكود|الكمية|سطر|صورة)/i;

  function cleanOcrRow(s) {
    var t = String(s || '');
    t = t.replace(/[|_~^`\\]+/g, ' ');
    t = t.replace(/[^\x20-\x7E\u0600-\u06FF]+/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    return t;
  }

  /* بيعتمد على كلمات Tesseract: بياخد عمود Drug name بس، ويسيب الصفوف اللي فيها كود صنف */
  function namesFromOcrWords(words, fallbackText) {
    var out = [];
    if (!words || !words.length) return namesFromOcrText(fallbackText || '');
    var i, w;
    /* حدود عمود الاسم من عنوان Drug name */
    var colL = null, colR = null;
    for (i = 0; i < words.length; i++) {
      w = words[i];
      var tx = String(w.text || '');
      if (/^drug$/i.test(tx)) {
        for (var j = 0; j < words.length; j++) {
          var w2 = words[j];
          if (/^name/i.test(String(w2.text || '')) && Math.abs((w2.bbox ? w2.bbox.y0 : 0) - (w.bbox ? w.bbox.y0 : 0)) < 40) {
            colL = Math.min(w.bbox.x0, w2.bbox.x0) - 10;
            colR = Math.max(w.bbox.x1, w2.bbox.x1) + 10;
            break;
          }
        }
        if (colL !== null) break;
      }
    }
    /* تجميع الكلمات في سطور */
    var rows = [];
    var sorted = words.slice().sort(function (a, b) {
      var ya = a.bbox ? (a.bbox.y0 + a.bbox.y1) / 2 : 0;
      var yb = b.bbox ? (b.bbox.y0 + b.bbox.y1) / 2 : 0;
      return ya - yb;
    });
    for (i = 0; i < sorted.length; i++) {
      w = sorted[i];
      if (!w.bbox) continue;
      var cy = (w.bbox.y0 + w.bbox.y1) / 2;
      var row = null;
      for (var k = rows.length - 1; k >= 0 && k >= rows.length - 4; k--) {
        if (Math.abs(rows[k].cy - cy) < Math.max(12, (w.bbox.y1 - w.bbox.y0) * 0.6)) { row = rows[k]; break; }
      }
      if (!row) { row = { cy: cy, words: [] }; rows.push(row); }
      row.words.push(w);
    }
    rows.forEach(function (r) {
      r.words.sort(function (a, b) { return a.bbox.x0 - b.bbox.x0; });
      var full = r.words.map(function (x) { return String(x.text || ''); }).join(' ');
      /* لازم يبدأ بكود صنف رقمي */
      var firstNum = /^\D{0,4}(\d{1,4})\b/.test(full);
      if (!firstNum) return;
      /* اسم الصنف: الكلمات اللي بعد كود الصنف لحد أول كلمة عربي أو رقم طويل */
      var parts = [];
      var started = false;
      for (var wi = 0; wi < r.words.length; wi++) {
        var wt = String(r.words[wi].text || '');
        if (!started) {
          if (/^\d{1,4}$/.test(wt)) { started = true; }
          continue;
        }
        /* V.362: الاسم العربي صنف حقيقي — ما نكسرش السطر عنده */
        if (/^\d{1,4}([.,]\d+)?%?$/.test(wt)) break;       /* رقم/نسبة = عمود تاني */
        if (/%/.test(wt)) break;
        parts.push(wt);
        if (parts.join(' ').length > 46) break;
      }
      var name = cleanOcrRow(parts.join(' '));
      name = name.replace(/^[\d\s.,\-|]+/, '');
      if (!/[A-Za-z]{3}/.test(name) && !/[\u0600-\u06FF]{3}/.test(name)) return;
      if (OCR_JUNK.test(name)) return;
      if (name.length < 4) return;
      out.push(name);
    });
    /* لو الطريقة دي ما طلعتش حاجة، نرجع للطريقة النصية القديمة */
    return out.length ? out : namesFromOcrText(fallbackText || '');
  }

  /* ---------- قراءة أسماء الأصناف من صورة: نقطة واحدة ----------
     READ_API = عنوان السيرفر الوسيط. أي مفتاح (Gemini أو غيره) يبقى على السيرفر،
     ممنوع أي مفتاح جوه الصفحة. العقد: POST JSON {image: dataURL, kind:'order'}
     ويرجّع {names:[ "...", ... ]} أو {items:[{name}]} — أو {error:'...', detail:'...'}.
     لو READ_API فاضي: القراءة محليًا بمحرك المتصفح (tesseract). */
  var READ_API = 'https://script.google.com/macros/s/AKfycby_lKtfhSDAImkhUtAGOJhILML80p5E-XU6GtidFTQEwS8VEY_6Rc65hHpmY7Ee-OfmNQ/exec';

  /* صورة الكاميرا على الآيفون بتيجي ضخمة (HEIC/JPEG ٤-١٢ ميجا).
     الرفع الكامل اتقاس عليه ١٤٧ ثانية للصورة الواحدة، وبعد التصغير ٨ ثواني.
     فبصغّرها هنا قبل الرفع، وده كمان بيحوّل HEIC لـJPEG عشان السيرفر يقدر يقراها. */
  var READ_MAX_SIDE = 1280;
  var READ_QUALITY = 0.8;
  /* هدف الحجم: أقل من ٣٠٠ كيلوبايت — الصورة الأصغر بتاكل توكنز أقل وبتحافظ على الكوتة */
  var READ_MAX_BYTES = 300 * 1024;
  /* موديلين بالتبادل: الأول ياخد المحاولة، ولو رجّع 429 أو خد وقته، التاني ياخد مكانه
     فورًا من غير ما زياد يدوس حاجة. «جرّب تاني» للفشل الحقيقي بس. */
  var READ_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
  /* مهلة المحاولة الواحدة قصيرة: ١٥٠ ثانية كانت طويلة على المستخدم.
     المحاولة ٧٥ ثانية، والدفعة الصغيرة ٦٠ ثانية. */
  var READ_TIMEOUT_MS = 75000;
  var READ_SPLIT_TIMEOUT_MS = 60000;
  /* سقف كلي للقراءة: ١٥٠ ثانية وبعدها الرسالة على طول — مفيش انتظار ٤ دقايق */
  var READ_TOTAL_MS = 150000;
  var readAbort = null;            /* عشان زرار «إلغاء» يقدر يوقف الطلب */

  function imageToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result || '')); };
      fr.onerror = function () { reject(new Error('مش قادر أقرا الملف')); };
      fr.readAsDataURL(file);
    });
  }

  /* تصغير الصورة على الجهاز قبل الرفع (بترجّع JPEG دايماً) */
  function shrinkForApi(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      var done = function () { try { URL.revokeObjectURL(url); } catch (e) {} };
      img.onload = function () {
        try {
          var s = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
          var w = Math.max(1, Math.round((img.width || 1) * s));
          var h = Math.max(1, Math.round((img.height || 1) * s));
          var c = document.createElement('canvas');
          c.width = w; c.height = h;
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          var q = quality;
          var bytesOf = function (d) { return Math.round((String(d).length - 23) * 3 / 4); };
          var out = c.toDataURL('image/jpeg', q);
          /* نقلل الجودة لحد ما ننزل تحت الـ٣٠٠ كيلو */
          while (bytesOf(out) > READ_MAX_BYTES && q > 0.45) {
            q = Math.round((q - 0.1) * 100) / 100;
            out = c.toDataURL('image/jpeg', q);
          }
          /* لو لسه كبير: نصغّر الأبعاد خطوة كل مرة */
          var guard = 0;
          while (bytesOf(out) > READ_MAX_BYTES && guard < 3) {
            guard++;
            w = Math.max(1, Math.round(w * 0.85));
            h = Math.max(1, Math.round(h * 0.85));
            var c2 = document.createElement('canvas');
            c2.width = w; c2.height = h;
            var x2 = c2.getContext('2d');
            x2.fillStyle = '#fff';
            x2.fillRect(0, 0, w, h);
            x2.drawImage(img, 0, 0, w, h);
            out = c2.toDataURL('image/jpeg', q);
          }
          done();
          resolve({ dataUrl: out, width: w, height: h, origW: img.width, origH: img.height, bytes: bytesOf(out), quality: q });
        } catch (e) { done(); reject(e); }
      };
      img.onerror = function () {
        done();
        reject(new Error('المتصفح مش قادر يفتح الصورة دي (صيغة غير مدعومة)'));
      };
      img.src = url;
    });
  }

  /* بيحوّل خطأ السيرفر لنص عربي مفهوم + تفاصيل تقنية، بدل الرسالة العامة */
  function readApiError(body, httpStatus) {
    var msg = (body && typeof body === 'object' && body.error) ? String(body.error) : '';
    var e = new Error('');
    if (/license_limit/i.test(msg)) {
      e.message = 'وصلت حد قراءة الصور لترخيصك النهاردة (٢٠ صورة). جرّب تاني بكرة.';
      e.fatal = true;
    } else if (/unauthorized/i.test(msg)) {
      e.message = 'قراءة الصور محتاجة ترخيص مفعّل — فعّل التطبيق برقمك وكود التفعيل، ولو مفعّل كلّم صاحب التطبيق.';
      e.fatal = true;
    } else if (/daily limit/i.test(msg)) {
      e.message = 'خلص الحد اليومي لقراءة الصور النهاردة. جرّب تاني بكرة.';
      e.fatal = true;
    } else if (/server key missing/i.test(msg)) {
      e.message = 'القراءة مش متظبطة على السيرفر دلوقتي — بلّغني وأنا أظبطها.';
    } else if (/base64 data URL|image must/i.test(msg)) {
      e.message = 'صيغة الصورة مش مدعومة. جرّب صورة JPEG أو PNG.';
    } else if (/all models failed/i.test(msg)) {
      e.message = 'السيرفر مشغول دلوقتي — جرّب بعد دقيقة.';
      e.allDown = true;
      e.quota = true;
    } else if (/(gemini\s*)?(429|500|502|503|504)|UNAVAILABLE|high demand|overloaded|try again later/i.test(msg)) {
      e.message = 'السيرفر مشغول دلوقتي — جرّب بعد دقيقة.';
      e.transient = true;
      e.quota = /429|quota|rate/i.test(msg);
    } else if (httpStatus && httpStatus !== 200) {
      e.message = 'السيرفر مش راضي يقرا الصورة دلوقتي — جرّب بعد شوية.';
      e.transient = httpStatus >= 500;
    } else {
      e.message = 'السيرفر مش راضي يقرا الصورة دلوقتي — جرّب بعد شوية.';
      e.transient = true;
    }
    e.detail = '';
    return e;
  }

  /* V.373: توثيق طلبات القراءة برقم الترخيص والتوكن المشتق (من sync.js) —
     من غير ترخيص الطلب بيطلع legacy زي ما هو في مرحلة الانتقال. */
  function readAuthFields() {
    try {
      var a = (window.WHSync && window.WHSync.readAuth) ? window.WHSync.readAuth() : null;
      return (a && a.lic && a.tok) ? { lic: a.lic, tok: a.tok } : {};
    } catch (e) { return {}; }
  }

  /* طلب واحد للسيرفر — بيرجّع الجسم، أو بيرمي خطأ فيه .message عربي و .transient */
  function postReadApi(dataUrl, model, timeoutMs) {
    var wait = timeoutMs || READ_TIMEOUT_MS;
    var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
    readAbort = ctl;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, wait) : null;
    var clearT = function () { if (timer) clearTimeout(timer); readAbort = null; };
    var opts = {
      method: 'POST',
      /* text/plain مقصود: Apps Script مش بيعمل preflight للطلبات البسيطة */
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ image: dataUrl, kind: 'order', model: model || '' }, readAuthFields()))
    };
    if (ctl) opts.signal = ctl.signal;
    return fetch(READ_API, opts).then(function (r) {
      clearT();
      return r.text().then(function (txt) {
        var body = null;
        try { body = JSON.parse(txt); } catch (e) { body = null; }
        if (!r.ok) throw readApiError(body, r.status);
        if (body && body.error) throw readApiError(body, r.status);
        if (!body) {
          var e2 = new Error('السيرفر مش راضي يقرا الصورة دلوقتي — جرّب بعد شوية.');
          e2.transient = true;
          throw e2;
        }
        return body;
      });
    }, function (netErr) {
      clearT();
      var e;
      if (netErr && netErr.name === 'AbortError') {
        e = new Error('السيرفر مشغول دلوقتي — جرّب بعد دقيقة.');
        e.timeout = true;
        e.quota = true;
      } else {
        e = new Error('مش قادر أوصل لسيرفر القراءة — اتأكد من النت وجرّب تاني.');
      }
      e.detail = '';
      e.transient = true;
      throw e;
    });
  }

  function readOrderNames(file) {
    if (!READ_API) return readOrderNamesLocal(file);
    var deadlineAt = Date.now() + READ_TOTAL_MS;
    return shrinkForApi(file, READ_MAX_SIDE, READ_QUALITY).catch(function () {
      /* لو المتصفح مش قادر يفتحها (HEIC قديم مثلاً) نبعتها زي ما هي والسيرفر يقول السبب */
      return imageToDataUrl(file).then(function (d) { return { dataUrl: d, width: 0, height: 0 }; });
    }).then(function (img) {
      var dataUrl = img.dataUrl;
      /* مفيش وضع «دفعتين»: القراءة على دفعتين ضيّعت ٣ سطور من ١٦ في التجربة،
         والنتيجة الناقصة في صمت أخطر من الفشل الظاهر. لو الموديلين وقعوا، الرسالة تطلع. */
      return readWithModels(dataUrl, READ_TIMEOUT_MS, true, deadlineAt);
    });
  }

  /* موديل ورا موديل على نفس الصورة — من غير تدخل من المستخدم، وفي حدود السقف الزمني */
  /* محاولة واحدة لكل موديل، وبينهم فاصل ٤ ثواني — الحد المجاني ٥ طلبات في الدقيقة،
     فالتبديل ورا بعضه بياكل الحد ويولّد 429. */
  var READ_GAP_MS = 4000;
  function readWithModels(dataUrl, timeoutMs, showStage, deadlineAt) {
    var lastErr = null;
    function attempt(i) {
      if (i >= READ_MODELS.length) return Promise.reject(lastErr || readTimeoutErr());
      var left = deadlineAt - Date.now();
      if (left < 12000) return Promise.reject(lastErr || readTimeoutErr());
      if (showStage && i > 0) setBusyStage('السيرفر مشغول — بحاول بموديل تاني…', 45);
      return postReadApi(dataUrl, READ_MODELS[i], Math.min(timeoutMs, left)).then(function (body) {
        var list = body.names || body.items || [];
        var names = list.map(function (x) { return typeof x === 'string' ? x : ((x && x.name) || ''); })
          .filter(function (n) { return n && n.length > 2; });
        if (!names.length) {
          var e = new Error('السيرفر مش راضي يقرا الصورة دلوقتي — جرّب بعد شوية.');
          lastErr = e;
          return attempt(i + 1);
        }
        return names;
      }).catch(function (e) {
        lastErr = e;
        if (e && (e.transient || e.allDown || e.timeout || e.quota)) {
          /* فاصل حقيقي قبل المحاولة التانية بدل ما نضرب الحد فورًا */
          if (i + 1 < READ_MODELS.length && (deadlineAt - Date.now()) > READ_GAP_MS + 12000) {
            return new Promise(function (res) { setTimeout(res, READ_GAP_MS); }).then(function () { return attempt(i + 1); });
          }
        }
        throw e;
      });
    }
    return attempt(0);
  }

  function readTimeoutErr() {
    /* مهلة من غير رد معناها السيرفر مشغول — نفس رسالة الكوتة */
    var e = new Error('السيرفر مشغول دلوقتي — جرّب بعد دقيقة.');
    e.timeout = true;
    e.transient = true;
    e.quota = true;
    return e;
  }

  /* قسمة الصورة نصين بتداخل بسيط — للطوارئ لما الموديلين يقعوا */
  function splitDataUrl(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        try {
          var W = img.width, H = img.height;
          var cut = Math.round(H * 0.56), overlap = Math.round(H * 0.12);
          var rows = [[0, cut], [Math.max(0, cut - overlap), H]];
          var outs = rows.map(function (r) {
            var hh = r[1] - r[0];
            var c = document.createElement('canvas');
            c.width = W; c.height = hh;
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, hh);
            ctx.drawImage(img, 0, r[0], W, hh, 0, 0, W, hh);
            return c.toDataURL('image/jpeg', READ_QUALITY);
          });
          resolve(outs);
        } catch (e) { reject(e); }
      };
      img.onerror = function () { reject(new Error('مش قادر أقسم الصورة')); };
      img.src = dataUrl;
    });
  }

  /* دمج نتايج النصين من غير تكرار (في تداخل بين الدفعتين) */
  function mergeNames(a, b) {
    var out = [], seen = {};
    a.concat(b).forEach(function (n) {
      var k = String(n).toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, '');
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push(n);
    });
    return out;
  }

  function runOrderOcr(file) {
    var note = document.getElementById('ord-upload-note');
    var cancelled = false;
    var startedAt = Date.now();
    var ticker = null;
    function stopTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }
    showBusy('بنجهّز الصورة…', function () {
      cancelled = true;
      stopTicker();
      if (readAbort) { try { readAbort.abort(); } catch (e) {} }
      hideBusy();
      toast('اتلغت القراءة');
    });
    /* عدّاد ثواني — الشاشة تفضل حية ومفيش وقفة ساكتة */
    ticker = setInterval(function () {
      var el = document.getElementById('busy-text');
      if (!el) return;
      var sec = Math.round((Date.now() - startedAt) / 1000);
      el.textContent = busyStageText + ' · ' + arNum(sec) + ' ث';
    }, 1000);
    readOrderNames(file).then(function (names) {
      stopTicker();
      hideBusy();
      if (cancelled) return;
      if (!names.length) {
        showError('الصورة مش واضحة', 'مقدرتش أطلع أسماء أصناف من الصورة دي. صوّر أقرب أو أوضح، أو ارفع PDF فيه نص.', '');
        return;
      }
      return matchScannedNames(names).then(function (rows) {
        state.orderScan = { rows: rows, text: '' };
        go('order-scan');
      });
    }).catch(function (e) {
      stopTicker();
      hideBusy();
      if (cancelled) return;
      if (e && (e.allDown || e.transient)) {
        showRetrySheet('فشل: قراءة صورة الطلبية', e.message, e.detail, function () { runOrderOcr(file); });
        return;
      }
      reportFailure('قراءة صورة الطلبية', e);
    });
  }

  function readOrderNamesLocal(file) {
    var prepped = null;
    return prepOrderImage(file).then(function (prep) {
      prepped = prep;
      setBusyStage('بحمّل محرك قراءة الصور…', 10);
      return loadTesseract();
    }).then(function (T) {
      setBusyStage('بيقرا الصورة… (ممكن تاخد شوية)', 20);
      return T.recognize(prepped.dataUrl, 'eng', {
        logger: function (m) {
          if (m && m.status === 'recognizing text') {
            setBusyStage('بيقرا الصورة… ' + Math.round((m.progress || 0) * 100) + '%', 20 + (m.progress || 0) * 65);
          }
        }
      });
    }).then(function (res) {
      var text = (res && res.data && res.data.text) || '';
      var words = (res && res.data && (res.data.words || (res.data.blocks ? null : null))) || null;
      if (!words && res && res.data && res.data.blocks) {
        words = [];
        res.data.blocks.forEach(function (b) {
          (b.paragraphs || []).forEach(function (p) {
            (p.lines || []).forEach(function (ln) {
              (ln.words || []).forEach(function (wd) { words.push(wd); });
            });
          });
        });
      }
      return namesFromOcrWords(words, text);
    });
  }

  /* ===== مرحلة (ب): ذاكرة كل صيدلية على الجهاز =====
     تأكيد يدوي لاسم مقروء (إنجليزي غالبًا) بصنف من الشيتات، بيتحفظ
     بالاسم الكامل بتركيزه وشكله على الجهاز بس (localStorage)، وبيتطبق
     في الرفعات الجاية بشارة «طابق من ذاكرتك» وتراجع بلمسة.
     لو سعر الصنف أو عبوته اتغيّرت عن وقت التأكيد، بنسأل تاني.
     القاموس المشترك بين الصيدليات مش متنفذ — خطة مكتوبة بس
     (docs/memory-shared-dictionary-plan.md): عتبة 3 صيادلة + مراجعة المالك.
     مصمم يتركب فوق مرحلة (أ) لما تنزل: الذاكرة بتشتغل قبل المطابقة
     الحالية وبعدها، ومش معتمدة على تصنيف كلمات الوصف. */
  var MEM_KEY = 'wh_name_memory:v1';
  var MEM_VER = 1;
  function memKeyOf(raw) {
    /* الاسم الكامل بتركيزه وشكله: «CATAFLAM 50MG 20 TAB» غير 25MG */
    return P.normalize(P.canonName(String(raw || ''))).replace(/\s+/g, ' ').trim();
  }
  function memPackNums(name) {
    return (P.normalize(P.canonName(String(name || ''))).match(/[0-9]+(?:[.][0-9]+)?/g) || [])
      .map(Number).sort(function (a, b) { return a - b; });
  }
  function memRecordOf(raw, item) {
    if (!raw || !item || !item.name) return null;
    return {
      key: memKeyOf(raw), raw: String(raw), itemName: item.name,
      itemNorm: P.normalize(P.canonName(item.name)),
      groupKey: groupKeyOf(item),
      price: (item.price === undefined ? null : item.price),
      packNums: memPackNums(item.name),
      ts: Date.now(), ver: MEM_VER
    };
  }
  /* حكم الذاكرة على مرشحين حاليين [{name, price, groupKey}]:
     apply = طبّق، ask = اسأل تاني (سعر/عبوة اتغيّرت أو الصنف اختفى)، none = مفيش تأكيد */
  function memVerdict(memory, raw, candidates) {
    var rec = memory && memory[memKeyOf(raw)];
    if (!rec) return { status: 'none', record: null };
    var cands = (candidates || []).filter(function (c) {
      return c && (c.groupKey === rec.groupKey ||
        P.normalize(P.canonName(c.name || '')) === rec.itemNorm);
    });
    if (!cands.length) return { status: 'ask', why: 'gone', record: rec };
    var packOk = cands.some(function (c) {
      return JSON.stringify(memPackNums(c.name)) === JSON.stringify(rec.packNums || []);
    });
    if (!packOk) return { status: 'ask', why: 'pack', record: rec, candidate: cands[0] };
    if (rec.price !== null && rec.price !== undefined) {
      var priceOk = cands.some(function (c) {
        return c.price !== null && c.price !== undefined &&
          Math.abs(Number(c.price) - Number(rec.price)) < 0.005;
      });
      if (!priceOk) return { status: 'ask', why: 'price', record: rec, candidate: cands[0] };
    }
    return { status: 'apply', record: rec, candidate: cands[0] };
  }
  function memExportOf(memory, appEdits) {
    return {
      kind: 'warehouse-name-memory', ver: MEM_VER,
      exportedAt: new Date().toISOString(), appEdits: appEdits || null,
      records: Object.keys(memory || {}).map(function (k) { return memory[k]; })
    };
  }
  function memImportParse(obj) {
    if (!obj || obj.kind !== 'warehouse-name-memory' || !Array.isArray(obj.records)) return null;
    var out = {}, n = 0;
    obj.records.forEach(function (r) {
      if (!r || !r.key || !r.itemName) return;
      out[r.key] = {
        key: r.key, raw: String(r.raw || r.key), itemName: String(r.itemName),
        itemNorm: String(r.itemNorm || ''), groupKey: String(r.groupKey || ''),
        price: (r.price === undefined ? null : r.price),
        packNums: Array.isArray(r.packNums) ? r.packNums.map(Number) : memPackNums(r.itemName),
        ts: r.ts || Date.now(), ver: MEM_VER
      };
      n++;
    });
    return n ? out : null;
  }
  function memLoad() {
    try {
      var o = JSON.parse(localStorage.getItem(MEM_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function memSaveAll(memory) {
    try { localStorage.setItem(MEM_KEY, JSON.stringify(memory || {})); return true; }
    catch (e) { return false; }
  }
  function memConfirm(raw, item) {
    var rec = memRecordOf(raw, item);
    if (!rec || !rec.key) return null;
    var memory = memLoad();
    memory[rec.key] = rec;
    memSaveAll(memory);
    return rec;
  }
  function memUndo(raw) {
    var memory = memLoad();
    var k = memKeyOf(raw);
    if (!memory[k]) return false;
    delete memory[k];
    memSaveAll(memory);
    return true;
  }
  /* مسح الذاكرة لوحده من الإعدادات — «مسح كل الشيتات» ما بيمسحهاش */
  function memClearAll() {
    var n = Object.keys(memLoad()).length;
    try { localStorage.removeItem(MEM_KEY); } catch (e) { void e; }
    return n;
  }

  /* ===== «أكّد الكل» للاقتراحات الواضحة بس =====
     شروط صارمة (موافقة المالك): مرشح واحد واضح لكل سطر، والتركيز
     والشكل ونسخة الدوا (PLUS/FORTE/EXTRA/JUNIOR = بلس/فورت/اكسترا/جونيور)
     متطابقين تمامًا بين اسم الصورة والصنف المقترح. أي سطر فيه كلمة
     مفرّقة غامضة (INFANTILE/VAGINAL وأمثالهم) أو أكتر من مرشح يفضل
     لوحده يتأكد يدوي. قبل التأكيد القايمة كلها بتتعرض، وفيه تراجع
     جماعي بلمسة واحدة. */
  var MEM_AMBIG_WORDS = {
    'infantile': 1, 'vaginal': 1, 'rectal': 1, 'nasal': 1, 'ophthalmic': 1,
    'otic': 1, 'adult': 1, 'children': 1, 'child': 1, 'kids': 1,
    'pediatric': 1, 'paediatric': 1,
    'اطفال': 1, 'مهبلي': 1, 'مهبليه': 1, 'شرجي': 1, 'انفي': 1,
    'عين': 1, 'اذن': 1, 'كبار': 1
  };
  var MEM_VERSION_WORDS = {
    'plus': 'plus', 'بلس': 'plus', 'بلاس': 'plus',
    'forte': 'forte', 'فورت': 'forte',
    'extra': 'extra', 'اكسترا': 'extra',
    'junior': 'junior', 'جونيور': 'junior'
  };
  function memTokensOf(name) {
    return P.normalize(P.canonName(String(name || '')))
      .split(/[^0-9a-z\u0600-\u06FF]+/).filter(function (t) { return !!t; });
  }
  function memHasAmbigWord(name) {
    return memTokensOf(name).some(function (t) { return !!MEM_AMBIG_WORDS[t]; });
  }
  function memVersionOf(name) {
    var out = {};
    memTokensOf(name).forEach(function (t) {
      if (MEM_VERSION_WORDS[t]) out[MEM_VERSION_WORDS[t]] = 1;
    });
    return Object.keys(out).sort().join('+');
  }
  /* وحدة ملزوقة في الرقم بالإنجليزي («50MG») attrsOf ما بيقراهاش — نفصلها الأول */
  function memSpecOf(name) {
    var prep = String(name || '').replace(/([0-9])\s*(MG|MCG|ML|GM|IU|G)\b/gi, '$1 $2');
    var a = P.attrsOf(prep);
    var conc = String(a.conc || '').split('/').filter(Boolean).sort().join('/');
    return { conc: conc, form: a.form || '', forms: a.forms || [] };
  }
  function memExactSpec(raw, itemName) {
    var A = memSpecOf(raw), B = memSpecOf(itemName);
    if (!A.conc || !B.conc || A.conc !== B.conc) return false;
    if (!A.form || !B.form || A.form !== B.form) return false;
    if (memVersionOf(raw) !== memVersionOf(itemName)) return false;
    return true;
  }
  function memConfirmAllEligible(row) {
    if (!row || row.done || !row.review || !row.item || !row.item.name) return false;
    if (row.fromMemory || row.memoryAsk) return false;
    if (row.candCount !== 1) return false;
    if (memHasAmbigWord(row.raw) || memHasAmbigWord(row.item.name)) return false;
    return memExactSpec(row.raw, row.item.name);
  }
  function memConfirmAll(rows) {
    var done = [];
    (rows || []).forEach(function (r) {
      if (!memConfirmAllEligible(r)) return;
      memConfirm(r.raw, r.item);
      r.done = 'ok';
      r.review = false;
      r.confirmed = true;
      r.confirmedGroup = true;
      done.push(r.raw);
    });
    return done;
  }
  function memUndoAll(raws) {
    var n = 0;
    (raws || []).forEach(function (raw) { if (memUndo(raw)) n++; });
    return n;
  }

  /* ===== V.370: اختيار يدوي لصنف مفيش مطابقة أو اقتراحه ضعيف =====
     المستخدم يبحث بنفسه في أصناف الشيتات ويختار الصح — التطبيق ما
     يخمنش مكانه أبدًا. الاختيار يتأكد ويتحفظ في ذاكرة التأكيدات زي
     أي تأكيد، ويرجع بتراجع بدوسة واحدة. */
  function manualPickSearch(corpus, query, limit) {
    var q = P.normalize(P.canonName(String(query || ''))).replace(/\s+/g, ' ').trim();
    if (q.replace(/ /g, '').length < 2) return [];
    var toks = q.split(' ').filter(Boolean);
    if (toks.length > 1 && toks.every(function (t) { return t.length === 1; })) toks = [toks.join('')];
    var qCompact = q.replace(/ /g, '');
    var scored = [];
    (corpus || []).forEach(function (it) {
      if (!it || !it.n) return;
      var sc = 0;
      if (it.n === q) sc = 1000;
      else if (it.compact && it.compact.indexOf(qCompact) === 0) sc = 900;
      else if (it.compact && it.compact.indexOf(qCompact) >= 0) sc = 800;
      else {
        var all = toks.every(function (t) {
          return it.n.indexOf(t) >= 0 || (it.al || []).some(function (a) { return a.indexOf(t) >= 0; });
        });
        if (all) sc = 700;
      }
      if (sc) scored.push({ it: it, sc: sc });
    });
    scored.sort(function (x, y) {
      return (y.sc - x.sc) || (String(x.it.raw || '').length - String(y.it.raw || '').length);
    });
    return scored.slice(0, limit || 30).map(function (x) { return x.it; });
  }
  function manualPickApply(row, item, cells) {
    if (!row || !item || !item.name) return null;
    var rec = memConfirm(row.raw, item);
    if (!rec) return null;
    row.item = item;
    row.cells = cells || [];
    row.review = false;
    row.confirmed = true;
    row.manualPick = true;
    row.fromMemory = false;
    row.memoryAsk = false;
    row.why = '';
    return rec;
  }
  function manualPickUndo(row) {
    if (!row) return false;
    var had = memUndo(row.raw);
    row.manualPick = false;
    row.fromMemory = false;
    row.memoryAsk = false;
    row.confirmed = false;
    row.review = true;
    row.why = '';
    return had;
  }

  /* مطابقة كل اسم مقروء مع أقرب صنف في الشيتات + أسعاره في كل مخزن */
  function matchScannedNames(names) {
    return loadSearchCorpus().then(function (corpus) {
      return DB.listWarehouses().then(function (list) {
        state.warehouses = list;
        var saved = list.filter(function (w) { return w.status !== 'draft' && !w.__broken; });
        var whById = {};
        saved.forEach(function (w) { whById[w.id] = w; });
        var memory = memLoad();
        var work = names.map(function (n) {
          /* مرحلة (ب): ذاكرة الصيدلية الأول — تأكيد سابق بالاسم الكامل */
          var memRec = memory[memKeyOf(n)] || null;
          var memIds = [];
          if (memRec) {
            for (var mi = 0; mi < corpus.length; mi++) {
              var mc = corpus[mi];
              if (groupKeyOf({ name: mc.raw }) === memRec.groupKey ||
                  P.normalize(P.canonName(mc.raw)) === memRec.itemNorm) memIds.push(mc.id);
            }
          }
          /* اسم لاتيني من صورة الطلبية ضد شيتات عربية → جسر التهجئة */
          var br = brHasArabic(n) ? null : bridgeLookup(corpus, n);
          /* V.362: اسم عربي فيه كلمة مفرّقة/زيادة (مستورد/مهبلي/أطفال) —
             الكلمة تتشال من مفتاح التسجيل بس، والسكوت عنها في الشيت
             ينزّل النتيجة لاقتراح مراجعة (مش حذف صامت ومش واثق). */
          var qStrip = String(n).split(/\s+/).filter(function (t) {
            return t && !BR_DISTING[t] && !BR_ROUTE[t];
          }).join(' ') || n;
          var qDist = String(n).split(/\s+/).filter(function (t) { return BR_DISTING[t]; })
            .map(function (t) { return BR_DISTING[t]; });
          var q = P.normalize(P.canonName(qStrip));
          var best = null;
          var scored = [];
          for (var i = 0; i < corpus.length; i++) {
            var it = corpus[i];
            /* V.289: تركيز مختلف = مش مطابق، مهما كان الاسم قريب */
            if (!P.concSame(n, it.n) || !P.formSame(n, it.n)) continue;
            var sc = 0;
            if (it.n === q) sc = 1000;
            else if (it.n.indexOf(q) === 0) sc = 900;
            else if ((' ' + it.n).indexOf(' ' + q) >= 0) sc = 800;
            else {
              var md = maxDistFor(q.length);
              var d = lev(q, it.compact, md);
              for (var wj = 0; wj < it.words.length && d > 0; wj++) {
                var w = it.words[wj];
                if (Math.abs(w.length - q.length) > md) continue;
                var d2 = lev(q, w, d - 1);
                if (d2 < d) d = d2;
              }
              if (d <= md) sc = 600 - d * 40;
            }
            if (!sc && orderNameMatch(qStrip, it.raw || it.n)) sc = 850;
            if (!sc) {
              var qp2 = queryParts(qStrip);
              if (qp2.words.length && (!qp2.nums.length || qp2.nums.every(function (x) { return it.nums.indexOf(x) >= 0; }))) {
                var allSk2 = true;
                for (var s2 = 0; s2 < qp2.words.length && allSk2; s2++) {
                  if (!anyFormMatches(qp2.words[s2], it)) allSk2 = false;
                }
                if (allSk2) sc = 650;
              }
            }
            if (sc > 0) scored.push({ id: it.id, sc: sc });
          }
          scored.sort(function (x, y) { return (y.sc - x.sc) || (x.id < y.id ? -1 : (x.id > y.id ? 1 : 0)); });
          return { raw: n, ids: scored.slice(0, 40), best: scored[0] || null, br: br, qDist: qDist, memRec: memRec, memIds: memIds };
        });
        var allIds = [];
        work.forEach(function (w) {
          if (w.memIds) w.memIds.forEach(function (id) { if (allIds.indexOf(id) === -1) allIds.push(id); });
          if (w.br && w.br.ids) w.br.ids.forEach(function (id) { if (allIds.indexOf(id) === -1) allIds.push(id); });
          w.ids.forEach(function (x) { if (allIds.indexOf(x.id) === -1) allIds.push(x.id); });
        });
        return DB.getItems(allIds).then(function (items) {
          var byId = {};
          items.forEach(function (it) { byId[it.id] = it; });
          var rows = work.map(function (w) {
            /* مرحلة (ب): تأكيد من ذاكرة الصيدلية — يطبق بشارة، أو يسأل تاني لو السعر/العبوة اتغيّرت */
            if (w.memRec) {
              var memCands = (w.memIds || []).map(function (id) { return byId[id]; })
                .filter(function (it) { return it && whById[it.wid]; })
                .map(function (it) { return { name: it.name, price: it.price, groupKey: groupKeyOf(it), it: it }; });
              var verdict = memVerdict(memory, w.raw, memCands);
              if (verdict.status === 'apply' || verdict.candidate) {
                var pickedM = (verdict.candidate && verdict.candidate.it) || null;
                var cellsM = [], seenM = {};
                memCands.forEach(function (c) {
                  var itM = c.it, fM = finalPriceOf(itM);
                  if (!seenM[itM.wid]) {
                    seenM[itM.wid] = cellsM.length + 1;
                    cellsM.push({ wid: itM.wid, wh: whById[itM.wid].name, name: itM.name, final: fM, price: itM.price, disc: itM.discount });
                  } else {
                    var curM = cellsM[seenM[itM.wid] - 1];
                    if (fM !== null && (curM.final === null || fM < curM.final)) { curM.final = fM; curM.price = itM.price; curM.disc = itM.discount; curM.name = itM.name; }
                  }
                });
                cellsM.sort(function (x, y) {
                  if (x.final === null) return 1;
                  if (y.final === null) return -1;
                  return x.final - y.final;
                });
                var memGroups = {};
                memCands.forEach(function (c) { memGroups[c.groupKey] = 1; });
                return { raw: w.raw, key: P.normalize(w.raw) || w.raw, item: pickedM, score: 950,
                  candCount: Object.keys(memGroups).length,
                  cells: cellsM, review: verdict.status !== 'apply',
                  fromMemory: verdict.status === 'apply',
                  memoryAsk: verdict.status === 'ask',
                  why: verdict.status === 'ask' ? 'memory-changed' : '' };
              }
              return { raw: w.raw, key: P.normalize(w.raw) || w.raw, item: null, score: 0, cells: [],
                candCount: 0, review: true, memoryAsk: true, why: 'memory-changed' };
            }
            /* مسار الجسر (اسم لاتيني ↔ اسم عربي في الشيتات) */
            if (w.br) {
              var picked = null, cells2 = [], seenWh = {};
              var qB = w.br.q;
              var qDoses = Object.keys(brNumSet(qB.doses));
              var qVols = Object.keys(brNumSet(qB.vols || []));
              var qCounts = Object.keys(brNumSet(qB.counts || []));
              function itemOk(it2) {
                var ik = brKeysOf(it2.name || it2.n || '');
                var iD = Object.keys(brNumSet(ik.doses));
                var iV = Object.keys(brNumSet(ik.vols || []));
                var iC = Object.keys(brNumSet(ik.counts || []));
                /* الجرعة = تركيز المادة الفعالة بس. الحجم (مل) والعدد (قرص/كبسولة) مش جرعة،
                   ولو مفيش تركيز مكتوب فالجُرعة «مش معروفة» — مش متطابقة. */
                var doseState = 'unknown';
                if (qDoses.length) doseState = qDoses.every(function (x) { return iD.indexOf(x) >= 0; }) ? 'pass' : 'fail';
                var sizeState = 'na';
                if (qVols.length && iV.length) sizeState = qVols.every(function (x) { return iV.indexOf(x) >= 0; }) ? 'pass' : 'fail';
                else if (qVols.length || iV.length) sizeState = 'unknown';
                var countState = 'na';
                if (qCounts.length && iC.length) countState = qCounts.every(function (x) { return iC.indexOf(x) >= 0; }) ? 'pass' : 'fail';
                else if (qCounts.length || iC.length) countState = 'unknown';
                var formSame = qB.forms.length ? qB.forms.some(function (f) { return ik.forms.indexOf(f) >= 0; }) : true;
                /* شراب/معلق أو كريم/إيمولشن يتقبلوا بس لو العلامة قريبة والعلبة/العدد متطابقين —
                   مش قاعدة عامة على كل الأصناف. */
                var formClose = false;
                if (!formSame && qB.forms.length) {
                  var sameBrand = (qB.k === ik.k) || (brLev(qB.k, ik.k, 1) <= 1);
                  var packOk = (sizeState === 'pass' || countState === 'pass');
                  if (sameBrand && packOk) {
                    formClose = qB.forms.some(function (f) {
                      var fam = BR_FORM_FAMILY[f] || [];
                      return fam.some(function (x) { return ik.forms.indexOf(x) >= 0; });
                    });
                  }
                }
                var formPass = formSame || formClose;
                /* V.362: تصنيف كلمات الوصف.
                   نسخة: لازم تتطابق بالمثل بالحرف، أي فرق = كسر صريح.
                   زيادة/مفرّقة: تعارض صريح (oral قصاد topical، infant قصاد adult) يكسر؛
                   كلمة مفرّقة في الصورة والشيت ساكت = اقتراح مراجعة مش واثق. */
                function setEq(a, b) {
                  a = a || []; b = b || [];
                  return a.length === b.length && a.every(function (x) { return b.indexOf(x) >= 0; });
                }
                var versionOk = setEq(qB.versions, ik.versions);
                var routeConflict = (qB.routes || []).length && (ik.routes || []).length &&
                  !(qB.routes || []).some(function (x) { return (ik.routes || []).indexOf(x) >= 0; });
                var distConflict = (qB.dist || []).some(function (x) {
                  return (ik.dist || []).length && (ik.dist || []).indexOf(x) < 0 &&
                    !(x === 'imported' && (ik.dist || []).indexOf('local') < 0);
                }) || (ik.dist || []).some(function (x) {
                  return (qB.dist || []).length && (qB.dist || []).indexOf(x) < 0 &&
                    !(x === 'imported' && (qB.dist || []).indexOf('local') < 0);
                });
                var distSilent = (qB.dist || []).some(function (x) { return (ik.dist || []).indexOf(x) < 0; });
                var hardBreak = !versionOk || routeConflict || distConflict;
                var ok = !hardBreak && !distSilent && formPass && doseState !== 'fail' && sizeState !== 'fail' && countState !== 'fail' &&
                  (doseState === 'pass' || sizeState === 'pass' || countState === 'pass');
                return { dose: doseState === 'pass', form: formPass, ok: ok, doseState: doseState, sizeState: sizeState, countState: countState,
                  hardBreak: hardBreak, distSilent: distSilent };
              }
              var passing = [], pickedScore = -1;
              function pickScore(chk) {
                return (chk.dose ? 4 : 0) + (chk.form ? 2 : 0) +
                  (chk.sizeState === 'pass' ? 2 : 0) + (chk.countState === 'pass' ? 2 : 0) +
                  (chk.distSilent ? 0 : 2);
              }
              w.br.ids.forEach(function (id) {
                var it2 = byId[id];
                if (!it2 || !whById[it2.wid]) return;
                var chk = itemOk(it2);
                if (chk.ok) {
                  passing.push(it2);
                  var sc2 = pickScore(chk);
                  if (!picked || sc2 > pickedScore ||
                      (sc2 === pickedScore && String(it2.name).length < String(picked.name).length)) {
                    picked = it2; pickedScore = sc2;
                  }
                }
              });
              var anyDose = false;
              w.br.ids.forEach(function (id) {
                var it3 = byId[id];
                if (!it3 || !whById[it3.wid]) return;
                if (itemOk(it3).dose) anyDose = true;
              });
              var suggGroups = {};
              if (!picked) {
                /* الاقتراح المكتوب يظهر بس لو العلامة قريبة فعلًا (نفس العائلة الاسمية)
                   وفيه جرعة أو شكل متوافقين. غير كده مفيش اقتراح خالص —
                   «مفيش مطابقة» أأمن من إننا نعرض منتج تاني تمامًا. */
                w.br.ids.forEach(function (id) {
                  var it4 = byId[id];
                  if (!it4 || !whById[it4.wid]) return;
                  var chk4 = itemOk(it4);
                  if (chk4.hardBreak) return;
                  if (!(chk4.dose || chk4.form)) return;
                  suggGroups[groupKeyOf(it4)] = 1;
                  var sc4 = pickScore(chk4);
                  if (!picked || sc4 > pickedScore ||
                      (sc4 === pickedScore && String(it4.name).length < String(picked.name).length)) {
                    picked = it4; pickedScore = sc4;
                  }
                });
              }
              w.br.verdict = passing.length ? 'ok' : 'review';
              w.br.why = passing.length ? '' : (anyDose ? 'form' : 'dose');
              var useIds = passing.length ? passing.map(function (x) { return x.id; }) : (picked ? [picked.id] : []);
              useIds.forEach(function (id) {
                var it2 = byId[id];
                if (!it2 || !whById[it2.wid]) return;
                var f2 = finalPriceOf(it2);
                if (!seenWh[it2.wid]) {
                  seenWh[it2.wid] = cells2.length + 1;
                  cells2.push({ wid: it2.wid, wh: whById[it2.wid].name, name: it2.name, final: f2, price: it2.price, disc: it2.discount });
                } else {
                  var cur2 = cells2[seenWh[it2.wid] - 1];
                  if (f2 !== null && (cur2.final === null || f2 < cur2.final)) { cur2.final = f2; cur2.price = it2.price; cur2.disc = it2.discount; cur2.name = it2.name; }
                }
              });
              cells2.sort(function (x, y) {
                if (x.final === null) return 1;
                if (y.final === null) return -1;
                return x.final - y.final;
              });
              if (!picked) return { raw: w.raw, item: null, score: 0, cells: [], candCount: 0, review: true };
              var passGroups = {};
              passing.forEach(function (x) { passGroups[groupKeyOf(x)] = 1; });
              return { raw: w.raw, key: P.normalize(w.raw) || w.raw, item: picked, score: 900, cells: cells2,
                candCount: passing.length ? Object.keys(passGroups).length : Object.keys(suggGroups).length,
                review: w.br.verdict !== 'ok', viaBridge: true, why: w.br.why || '' };
            }
            var bestItem = w.best ? byId[w.best.id] : null;
            if (!bestItem) return { raw: w.raw, item: null, score: 0, cells: [], candCount: 0, review: true };
            // مجموعة نفس الصنف في كل المخازن
            var baseKey = groupKeyOf(bestItem);
            var cells = [];
            w.ids.forEach(function (x) {
              var it = byId[x.id];
              if (!it || !whById[it.wid]) return;
              if (groupKeyOf(it) !== baseKey) return;
              var cur = null;
              cells.forEach(function (c) { if (c.wid === it.wid) cur = c; });
              var f = finalPriceOf(it);
              if (!cur) cells.push({ wid: it.wid, wh: whById[it.wid].name, name: it.name, final: f, price: it.price, disc: it.discount });
              else if (f !== null && (cur.final === null || f < cur.final)) { cur.final = f; cur.price = it.price; cur.disc = it.discount; cur.name = it.name; }
            });
            cells.sort(function (x, y) {
              if (x.final === null) return 1;
              if (y.final === null) return -1;
              return x.final - y.final;
            });
            var itemDist = brKeysOf(bestItem.name || '').dist || [];
            var distSilentAr = (w.qDist || []).some(function (x) { return itemDist.indexOf(x) < 0; });
            var strong = w.best.sc >= 700 && !distSilentAr && strictSameName(w.raw, bestItem.name);
            /* مرشحين منافسين: مجموعات تانية بنتيجة قريبة من الأفضل */
            var candGroups = {};
            w.ids.forEach(function (x) {
              var itc = byId[x.id];
              if (!itc || !whById[itc.wid]) return;
              if (x.sc >= w.best.sc - 50) candGroups[groupKeyOf(itc)] = 1;
            });
            return { raw: w.raw, key: P.normalize(w.raw) || w.raw, item: bestItem, score: w.best.sc, cells: cells,
              candCount: Object.keys(candGroups).length, review: !strong };
          });
          return rows;
        });
      });
    });
  }


  /* ===== جسر التهجئة عربي↔لاتيني =====
     بيقارن اسم لاتيني (من صورة الطلبية) باسم عربي (في شيتات المخازن):
     تحويل حرفي للاتيني + مفتاح من غير حروف متحركة، والجرعة والشكل بيتقروا لوحدهم.
     مؤكد = تطابق تام أو نفس الهيكل الصامت مع جرعة وشكل متوافقين ومفيش بديل بيعادل.
     غير كده = «محتاج مراجعة» باقتراح مكتوب، ومفيش تخمين خالص. */
  /* جسر التهجئة عربي↔لاتيني — دوال خالصة (بتتنسخ زي ما هي جوه app.js) */
  var BR_AR2LAT = {
    'خ':'K','ث':'T','ش':'S','ص':'S','ض':'D','ط':'T','ظ':'Z','ع':'','غ':'G','ح':'H',
    'ة':'A','ه':'H','ي':'I','ى':'I','و':'U','ا':'A','أ':'A','إ':'A','آ':'A','ب':'B',
    'ت':'T','ج':'G','د':'D','ذ':'S','ر':'R','ز':'S','س':'S','ف':'F','ق':'K','ك':'K',
    'ل':'L','م':'M','ن':'N','پ':'B','ڤ':'F','گ':'G','چ':'S','ژ':'S','ئ':'I','ؤ':'U','ء':''
  };
  var BR_VOW = 'AEIOU';
  function brHasArabic(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }
  function brArToLat(w) {
    var out = '';
    for (var i = 0; i < w.length; i++) {
      var c = w.charAt(i);
      out += (BR_AR2LAT[c] !== undefined ? BR_AR2LAT[c] : (/[A-Za-z]/.test(c) ? c.toUpperCase() : ''));
    }
    return out;
  }
  function brEnCanon(w) {
    var s = String(w || '').toUpperCase();
    s = s.replace(/PH/g, 'F').replace(/TH/g, 'T').replace(/CH/g, 'K').replace(/SH/g, 'S')
         .replace(/CK/g, 'K').replace(/QU/g, 'K').replace(/GH/g, 'G').replace(/KH/g, 'K');
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i), nxt = s.charAt(i + 1);
      if (c === 'C') out += ('EIY'.indexOf(nxt) >= 0 ? 'S' : 'K');
      else if (c === 'Q') out += 'K';
      else if (c === 'X') out += 'KS';
      else if (c === 'V') out += 'F';
      else if (c === 'P') out += 'B';
      else if (c === 'J') out += 'G';
      else if (c === 'Z') out += 'S';
      else if (c === 'O') out += 'U';
      else if (c === 'E') out += 'I';
      else if (c === 'Y') out += 'I';
      else out += c;
    }
    return out;
  }
  function brClean(s) {
    var o = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (!/[A-Z]/.test(c)) continue;
      if (o && o.charAt(o.length - 1) === c) continue;
      o += c;
    }
    while (o && BR_VOW.indexOf(o.charAt(o.length - 1)) >= 0) o = o.slice(0, -1);
    return o;
  }
  function brSkel(k) {
    var o = '';
    for (var i = 0; i < k.length; i++) if (BR_VOW.indexOf(k.charAt(i)) < 0) o += k.charAt(i);
    return o;
  }
  /* مفتاح الاسم: بيشيل الأرقام وأشكال الجرعة، ويسيب العلامة بس */
  var BR_FORM_WORDS = {
    'ق':'tab','قرص':'tab','اقراص':'tab','أقراص':'tab','ك':'cap','كبسوله':'cap','كبسولة':'cap','كبسول':'cap','كبسولات':'cap','كبس':'cap',
    'ش':'syr','شراب':'syr','شرب':'syr','سيرب':'syr','سيروب':'syr','كريم':'cream','مرهم':'oint','دهان':'oint',
    'قطره':'drops','قطرة':'drops','قطرات':'drops','نقط':'drops','امبول':'amp','امبولات':'amp','فيال':'vial',
    'كيس':'sachet','اكياس':'sachet','لبوس':'supp','تحاميل':'supp','اقماع':'supp','أقماع':'supp','معلق':'susp','سبراي':'spray','بخاخ':'spray',
    'اسبراي':'spray','جل':'gel','محلول':'sol','لوشن':'lotion','لوسيون':'lotion','شامبو':'shampoo','بودر':'powder','مسحوق':'powder','فيلم':'film',
    'حقن':'amp','حقنة':'amp','امبوله':'amp','امبولة':'amp','لاصق':'patch','موس':'foam','بخاخه':'spray','بخاخة':'spray','ايفوهالر':'spray','ديسكس':'spray',
    'سيرم':'serum','زيت':'oil','زجاجه':'bottle','زجاجة':'bottle','عبوه':'bottle','عبوة':'bottle','ثلاجة':'fridge','ثلاجه':'fridge','ماسك':'mask','غسول':'wash','صابون':'soap','تونر':'toner','مقشر':'scrub','مرطب':'cream',
    'tab':'tab','tabs':'tab','tablet':'tab','tablets':'tab','cap':'cap','caps':'cap','capsule':'cap','capsules':'cap',
    'susp':'susp','suspension':'susp','syrp':'syr','syrup':'syr','syr':'syr','surup':'syr','sol':'sol','solution':'sol','cream':'cream','crm':'cream','creme':'cream',
    'oint':'oint','ointment':'oint','drops':'drops','drop':'drops','amp':'amp','ampoule':'amp','vial':'vial','inj':'amp','injection':'amp',
    'sachet':'sachet','sachets':'sachet','supp':'supp','suppository':'supp','spray':'spray','gel':'gel',
    'lotion':'lotion','shampoo':'shampoo','powder':'powder','film':'film','patch':'patch','foam':'foam',
    'fct':'tab','fc':'tab','dt':'tab','emul':'emul','emulsion':'emul','aerosol':'spray','soln':'sol','inhaler':'spray','evohaler':'spray','diskus':'spray','accuhaler':'spray'
  };
  /* أشكال متقاربة تتقبل بس لما العلامة والعلبة يتطابقوا (مش قاعدة عامة) */
  var BR_FORM_FAMILY = { 'syr':['susp'], 'susp':['syr'], 'cream':['emul'], 'emul':['cream'] };
  var BR_IGNORE = { 'F':1,'C':1,'S':1,'R':1,'LA':1,'MR':1,'XR':1,'ER':1,'CR':1,'DS':1,'SR':1,'TOP':1,'N':1,'MG':1,'ML':1,'GM':1,'G':1,'MCG':1,'IU':1 };
  /* V.362 مرحلة (أ): تصنيف كلمات الوصف — مش شيل بالجملة.
     زيادة (route): تتجاهل لو الشيت ساكت، والتعارض الصريح يكسر.
     مفرّقة (dist): تعارض صريح يكسر، وسكوت الشيت = اقتراح مراجعة.
     نسخة (version): حاجز صارم بالمثل — PLUS قصاد بلس بس. */
  var BR_ROUTE = { 'oral':'oral','topical':'topical','فم':'oral','فموي':'oral','بالفم':'oral','موضعي':'topical','خارجي':'topical' };
  var BR_DISTING = {
    'infantile':'infant','infant':'infant','baby':'infant','children':'infant','child':'infant','kids':'infant',
    'vaginal':'vaginal','eye':'eye','ear':'ear','nasal':'nasal','adult':'adult','nebulizer':'nebulizer','rectal':'rectal',
    'اطفال':'infant','أطفال':'infant','رضع':'infant','رضيع':'infant','بيبي':'infant',
    'مهبلي':'vaginal','مهبلية':'vaginal','عين':'eye','اذن':'ear','أذن':'ear','انف':'nasal','أنف':'nasal','انفي':'nasal','أنفي':'nasal',
    'كبار':'adult','شرجي':'rectal','شرجية':'rectal','مستورد':'imported','محلي':'local'
  };
  var BR_VERSION = {
    'plus':'plus','forte':'forte','extra':'extra','advance':'advance','advanced':'advance','junior':'junior','max':'max',
    'بلس':'plus','بلاس':'plus','فورت':'forte','اكسترا':'extra','إكسترا':'extra','ادفانس':'advance','جونيور':'junior','ماكس':'max'
  };
  /* «ان» في آخر الاسم = حرف N في الاسم اللاتيني — يتشال من الاتنين عشان الأسماء تتقابل */
  var BR_AR_IGNORE = { 'ان':1, 'أن':1, 'إن':1 };
  var BR_UNITS = ['ميكروجرام','مجم','مج','جم','مل','م','MG','MCG','ML','GM','G','IU'];
  /* الجرعة = تركيز المادة الفعالة بس (مجم/جم/IU). الحجم (مل) والعدد (قرص/كبسولة) مش جرعة */
  var BR_MASS_UNITS = ['ميكروجرام','مجم','مج','جم','م','MG','MCG','GM','G','IU'];
  var BR_VOL_UNITS = ['مل','ML','لتر','L'];

  function brSplit(name) {
    var isAr = brHasArabic(name);
    var s = String(name || '');
    s = s.replace(/[\u064B-\u0652\u0670\u0640]/g, '');
    s = s.replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); });
    s = s.replace(/\./g, ' ');
    s = s.replace(/(\d)\s+(ميكروجرام|مجم|مج|جم|مل|م)(?![\u0600-\u06FF])/g, '$1$2');
    s = s.replace(/(\d)\s+(MG|MCG|ML|GM|IU)\b/gi, '$1$2');
    s = s.replace(/[^0-9A-Za-z\u0600-\u06FF/+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
    var toks = s.split(' '), brand = [], forms = {}, nums = [], doses = [], vols = [], counts = [], routes = {}, dist = {}, versions = {};
    var concRe = new RegExp('^(\\d+(?:[.,]\\d+)?)(' + BR_MASS_UNITS.join('|') + ')?\\/(\\d+(?:[.,]\\d+)?)(' + BR_VOL_UNITS.join('|') + ')?$', 'i');
    var massRe = new RegExp('^(\\d+(?:[.,/]\\d+)?)(' + BR_MASS_UNITS.join('|') + ')?$', 'i');
    var volRe = new RegExp('^(\\d+(?:[.,]\\d+)?)(' + BR_VOL_UNITS.join('|') + ')$', 'i');
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i], tl = t.toLowerCase();
      if (/^\d+([.,/]\d+)?$/.test(t)) { nums.push(t.replace(',', '.')); counts.push(t.replace(',', '.')); continue; }
      /* تركيز زي 250مجم/5مل = جرعة + حجم، مش عدد */
      var mc = t.match(concRe);
      if (mc && t.indexOf('/') >= 0 && (mc[2] || mc[4])) {
        nums.push(mc[1].replace(',', '.'));
        if (mc[2]) doses.push(mc[1].replace(',', '.')); else counts.push(mc[1].replace(',', '.'));
        nums.push(mc[3].replace(',', '.'));
        if (mc[4]) vols.push(mc[3].replace(',', '.')); else counts.push(mc[3].replace(',', '.'));
        continue;
      }
      var mv = t.match(volRe);
      if (mv) { nums.push(mv[1].replace(',', '.')); vols.push(mv[1].replace(',', '.')); continue; }
      var m = t.match(massRe);
      if (m) {
        nums.push(m[1].replace(',', '.'));
        if (m[2]) doses.push(m[1].replace(',', '.')); else counts.push(m[1].replace(',', '.'));
        continue;
      }
      var m2 = t.match(/^(\d+(?:[.,/]\d+)?)(.+)$/);
      if (m2 && BR_FORM_WORDS[m2[2].toLowerCase()]) {
        nums.push(m2[1].replace(',', '.'));
        counts.push(m2[1].replace(',', '.'));
        forms[BR_FORM_WORDS[m2[2].toLowerCase()]] = 1;
        continue;
      }
      if (BR_FORM_WORDS[tl]) { forms[BR_FORM_WORDS[tl]] = 1; continue; }
      if (BR_ROUTE[tl]) { routes[BR_ROUTE[tl]] = 1; continue; }
      if (BR_DISTING[tl]) { dist[BR_DISTING[tl]] = 1; continue; }
      if (BR_VERSION[tl]) { versions[BR_VERSION[tl]] = 1; continue; }
      if (isAr && BR_AR_IGNORE[t]) continue;
      if (!isAr && (BR_IGNORE[t] || t.length === 1)) continue;
      brand.push(t);
    }
    return { isAr: isAr, brand: brand, forms: Object.keys(forms), nums: nums, doses: doses, vols: vols, counts: counts, routes: Object.keys(routes), dist: Object.keys(dist), versions: Object.keys(versions) };
  }
  function brKeysOf(name) {
    var p = brSplit(name);
    var w = p.brand.join('');
    if (!w) return { k: '', sk: '', isAr: p.isAr, forms: p.forms, nums: p.nums, doses: p.doses, vols: p.vols, counts: p.counts, routes: p.routes, dist: p.dist, versions: p.versions };
    var raw = p.isAr ? brArToLat(w) : brEnCanon(w);
    var k = brClean(raw);
    return { k: k, sk: brSkel(k), isAr: p.isAr, forms: p.forms, nums: p.nums, doses: p.doses, vols: p.vols, counts: p.counts, routes: p.routes, dist: p.dist, versions: p.versions };
  }
  function brLev(a, b, cap) {
    if (a === b) return 0;
    cap = (cap === undefined) ? 99 : cap;
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }
  function brNumSet(nums) {
    var out = {};
    for (var i = 0; i < (nums || []).length; i++) {
      var parts = String(nums[i]).split('/');
      for (var j = 0; j < parts.length; j++) {
        var v = parseFloat(parts[j]);
        if (!isNaN(v)) out[String(Math.round(v * 100) / 100)] = 1;
      }
    }
    return out;
  }

  /* فهرس الجسر: هيكل صامت → أصناف الشيتات اللي ليها نفس الهيكل */
  function bridgeIndexOf(corpus) {
    if (state.bridgeIndex && state.bridgeIndexLen === corpus.length) return state.bridgeIndex;
    var bySkel = {};
    function addKey(kk, id, doses, nums, forms) {
      if (!kk.k || !kk.sk || kk.sk.length < 3) return;
      var rec = bySkel[kk.sk];
      if (!rec) { rec = bySkel[kk.sk] = { sk: kk.sk, keys: {}, ids: [], doses: {}, nums: {}, forms: {} }; }
      rec.keys[kk.k] = 1;
      if (rec.ids.indexOf(id) === -1) rec.ids.push(id);
      for (var j = 0; j < doses.length; j++) rec.doses[doses[j]] = 1;
      for (var n = 0; n < nums.length; n++) rec.nums[nums[n]] = 1;
      for (var f = 0; f < forms.length; f++) rec.forms[forms[f]] = 1;
    }
    for (var i = 0; i < corpus.length; i++) {
      var it = corpus[i];
      var p2 = brSplit(it.n);
      addKey(brKeysOf(it.n), it.id, Object.keys(brNumSet(p2.doses)), Object.keys(brNumSet(p2.nums)), p2.forms);
    }
    state.bridgeIndex = bySkel;
    state.bridgeIndexLen = corpus.length;
    return bySkel;
  }

  /* نتيجة الجسر لاسم واحد:
     ok     = نفس الهيكل الصامت + فرق حرفين بالكتير + جرعة وشكل متوافقين
     review = فيه تقارب بس مش مؤكد (اقتراح مكتوب)
     null   = مفيش أي تقارب → «مفيش مطابقة» */
  function bridgeLookup(corpus, name) {
    var q = brKeysOf(name);
    if (!q.k || !q.sk || q.sk.length < 3) return null;
    var qDoses = Object.keys(brNumSet(q.doses));
    var idx = bridgeIndexOf(corpus);
    var rec = idx[q.sk];
    if (!rec) return null;
    var bestD = 99;
    for (var kk in rec.keys) {
      if (!Object.prototype.hasOwnProperty.call(rec.keys, kk)) continue;
      var d = brLev(q.k, kk, 3);
      if (d < bestD) bestD = d;
    }
    if (bestD > 2) return null;
    var kn = Object.keys(rec.doses || {});
    var kAll = Object.keys(rec.nums || {});
    var qAll = Object.keys(brNumSet(q.nums));
    var doseOk = false;
    if (qDoses.length) {
      doseOk = true;
      for (var i = 0; i < qDoses.length; i++) { if (kAll.indexOf(qDoses[i]) === -1) { doseOk = false; break; } }
    } else if (qAll.length) {
      for (var j = 0; j < qAll.length; j++) { if (kAll.indexOf(qAll[j]) >= 0) { doseOk = true; break; } }
    }
    var formOk = true;
    if (q.forms.length) {
      formOk = false;
      for (var f = 0; f < q.forms.length; f++) { if (rec.forms && rec.forms[q.forms[f]]) { formOk = true; break; } }
    }
    var verdict = (bestD <= 2 && doseOk && formOk) ? 'ok' : 'review';
    var why = (bestD <= 2 && !doseOk) ? 'dose' : ((bestD <= 2 && !formOk) ? 'form' : '');
    return { verdict: verdict, sk: q.sk, d: bestD, ids: rec.ids, q: q, why: why };
  }

  /* مطابقة متأكدة بس: نفس العلامة + نفس الشكل + نفس الأرقام — أي شك = مراجعة */
  function strictSameName(qRaw, itemName) {
    var a = P.signatureOf(qRaw || '');
    var b = P.signatureOf(itemName || '');
    if (!a || !b || !a.core || !b.core) return false;
    if (canonBrand(a.core) !== canonBrand(b.core)) return false;
    if (a.form && b.form && a.form !== b.form) return false;
    var qn = (numsParts(qRaw || '').vals) || [];
    var inN = (numsParts(itemName || '').vals) || [];
    if (qn.length) {
      for (var i = 0; i < qn.length; i++) {
        if (inN.indexOf(qn[i]) === -1) return false;
      }
    }
    return true;
  }

  function groupKeyOf(it) {
    var sig = P.signatureOf(it.name);
    if (sig.core && sig.form) return 's:' + canonBrand(sig.core) + '|' + sig.form + '|' + sig.nums;
    return 'n:' + P.normalize(it.name).replace(/ /g, '');
  }

  /* شاشة نتايج قراءة الطلبية */
  function renderOrderScan() {
    setTopChip('');
    var data = state.orderScan || { rows: [] };
    var rows = data.rows || [];
    var live = rows.filter(function (r) { return !r.done; });
    var ok = live.filter(function (r) { return !r.review; });
    var rev = live.filter(function (r) { return r.review; });
    if (rows.length && !live.length) { renderOrderDone(rows); return; }
    var html = dbBanner() + '<h1>أصناف الطلبية</h1>' +
      '<p class="sub">قريت ' + fmtInt(rows.length) + ' سطر من الصورة: ' +
        fmtInt(rows.filter(function (r) { return !r.review && r.done !== 'del'; }).length) + ' اتطابقوا · ' +
        fmtInt(rows.filter(function (r) { return r.review && r.item && r.done !== 'del'; }).length) + ' مطابقة ضعيفة · ' +
        fmtInt(rows.filter(function (r) { return r.review && !r.item && r.done !== 'del'; }).length) + ' مفيش ليهم مطابقة · ' +
        fmtInt(rows.filter(function (r) { return r.done === 'del'; }).length) + ' اتشالوا.</p>' +
      (live.length ? '<p class="sub small">فاضل ' + fmtInt(live.length) + ' لسه محتاجين قرار منك.</p>' : '');
    if (!rows.length) {
      html += '<div class="empty">مفيش أصناف.</div>';
      main.innerHTML = html;
      return;
    }
    function cellHtml(r) {
      var key = esc(r.key || r.raw);
      var btns = '<div class="scan-actions">' +
        '<button class="scan-ok" data-ok="' + key + '">تمام</button>' +
        '<button class="scan-del" data-del-scan="' + key + '">حذف</button></div>';
      /* V.370: مفيش مطابقة أو اقتراح ضعيف → ابحث واختار الصح بنفسك */
      var pickBtn = r.review
        ? '<button class="mx-copy" data-pick-scan="' + key + '">ابحث واختار</button>' : '';
      if (!r.item) return '<div class="scan-row" data-row="' + key + '"><div class="scan-raw">' + esc(r.raw) + '</div><div class="scan-none">مفيش مطابقة</div>' + pickBtn + btns + '</div>';
      var prices = r.cells.map(function (c) {
        return '<span class="scan-price">' + esc(c.wh) + ': خصم ' + esc(fmtPct(c.disc)) + ' · ' + esc(c.final === null ? fmtPrice(c.price) : fmtPrice(c.final)) + '</span>';
      }).join('');
      return '<div class="scan-row" data-row="' + key + '">' +
        '<div class="scan-raw">' + esc(r.raw) + '</div>' +
        '<div class="scan-match">' + (r.manualPick ? '<span class="mem-badge">اخترته بنفسك</span> ' :
          (r.fromMemory ? '<span class="mem-badge">طابق من ذاكرتك</span> ' :
          (r.memoryAsk ? 'اتغيّر عن تأكيدك اللي فات — راجعه: ' :
          (r.review ? (r.why === 'dose' ? 'محتاج تأكيد الجرعة: ' : (r.why === 'form' ? 'محتاج تأكيد الشكل: ' : 'اقتراح (مش مؤكد): ')) : '')))) + esc(P.canonName(r.item.name)) + '</div>' +
        ((r.fromMemory || r.memoryAsk || r.manualPick) ? '<button class="mx-copy" data-mem-undo="' + key + '">تراجع عن التأكيد</button>' : '') +
        '<div class="scan-prices">' + prices + '</div>' +
        '<button class="mx-copy" data-copy-scan="' + r.item.id + '">نسخ الصنف</button>' + pickBtn + btns +
        '</div>';
    }
    /* V.370: لوحة الاختيار اليدوي — بحث في الشيتات واختيار الصح بنفسك */
    var pickRow = state.pickFor
      ? live.filter(function (r) { return String(r.key || r.raw) === state.pickFor; })[0] : null;
    if (pickRow) {
      html += '<div class="scan-row" id="pick-panel">' +
        '<div class="scan-raw">' + esc(pickRow.raw) + '</div>' +
        '<p class="muted small">ابحث باسم الصنف زي ما هو مكتوب في الشيتات، ودوس على الصح. اختيارك هيتحفظ في ذاكرتك للمرة الجاية.</p>' +
        '<div class="searchbox"><input id="pick-q" type="search" placeholder="اسم الصنف بالعربي" autocomplete="off" /></div>' +
        '<div id="pick-results"></div>' +
        '<div class="scan-actions"><button class="scan-del" id="pick-cancel" type="button">إلغاء</button></div>' +
        '</div>';
    }
    if (ok.length) {
      html += '<div class="scan-bar">' +
        '<h3 class="scan-head">اتطابقت (' + fmtInt(ok.length) + ')</h3>' +
        '<button class="btn small" id="scan-ok-all" type="button">تمام للكل (' + fmtInt(ok.length) + ')</button>' +
        '</div>' + ok.map(cellHtml).join('');
    }
    if (state.confirmAllGroup && state.confirmAllGroup.length) {
      html += '<div class="scan-bar" style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:6px">' +
        '<span class="sub small">أكّدت ' + fmtInt(state.confirmAllGroup.length) + ' صنف مرة واحدة.</span>' +
        '<button class="btn soft small" id="scan-confirm-all-undo" type="button">تراجع جماعي</button></div>';
    }
    if (rev.length) {
      /* V.368: زرارين جماعيين جنب «محتاج مراجعة» بطلب المالك —
         «تمام للكل» نفس سلوك «تمام» الفردي على الكل، و«حذف الكل» يشيلهم كلهم. */
      html += '<div class="scan-bar">' +
        '<h3 class="scan-head scan-head-rev">محتاج مراجعة (' + fmtInt(rev.length) + ')</h3>' +
        '<div class="scan-bar-actions">' +
        '<button class="btn small" id="scan-rev-ok-all" type="button">تمام للكل (' + fmtInt(rev.length) + ')</button>' +
        '<button class="btn danger small" id="scan-rev-del-all" type="button">حذف الكل (' + fmtInt(rev.length) + ')</button>' +
        '</div></div>' +
        '<p class="muted small">الأسماء دي مطابقتها ضعيفة أو مفيش. راجعها بنفسك قبل ما تطلب.</p>';
      /* «أكّد الكل»: مرشح واحد واضح وتركيز وشكل ونسخة متطابقين تمامًا بس.
         القايمة كلها بتتعرض قبل التأكيد، والباقي يفضل يتأكد لوحده. */
      var eligibleAll = rev.filter(memConfirmAllEligible);
      if (eligibleAll.length >= 2) {
        html += '<div class="scan-bar" style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:6px">' +
          '<span class="sub small">' + fmtInt(eligibleAll.length) + ' اقتراح واضح بمرشح واحد وتركيز وشكل ونسخة متطابقين.</span>' +
          '<button class="btn small" id="scan-confirm-all-toggle" type="button">أكّد الكل (' + fmtInt(eligibleAll.length) + ')</button></div>';
        if (state.confirmAllOpen) {
          html += '<div class="scan-row">' + eligibleAll.map(function (r) {
            return '<div class="scan-raw">' + esc(r.raw) + ' ← ' + esc(P.canonName(r.item.name)) + '</div>';
          }).join('') +
            '<div class="scan-actions"><button class="scan-ok" id="scan-confirm-all-do" type="button">أكّد دول (' + fmtInt(eligibleAll.length) + ')</button></div></div>';
        }
      }
      html += rev.map(cellHtml).join('');
    }
    main.innerHTML = html;
    var okAllBtn = document.getElementById('scan-ok-all');
    if (okAllBtn) {
      okAllBtn.addEventListener('click', function () {
        var n = 0;
        rows.forEach(function (r) { if (!r.review && !r.done) { r.done = 'ok'; r.confirmed = true; if (r.item) memConfirm(r.raw, r.item); n++; } });
        go('order-scan');
        if (!n) { toast('مفيش أصناف مطابقة عشان تتضاف'); return; }
        var left = rows.filter(function (r) { return r.review && !r.done; }).length;
        toast('اتضاف ' + arNum(n) + (left ? '، و' + arNum(left) + ' محتاجين تأكيد الجرعة' : ''));
      });
    }
    var revOkAllBtn = document.getElementById('scan-rev-ok-all');
    if (revOkAllBtn) {
      revOkAllBtn.addEventListener('click', function () {
        var n = 0;
        rows.forEach(function (r) {
          if (r.review && !r.done) { r.done = 'ok'; r.review = false; r.confirmed = true; n++; }
        });
        go('order-scan');
        toast(n ? 'اتضاف ' + arNum(n) : 'مفيش أصناف محتاجة مراجعة عشان تتضاف');
      });
    }
    var revDelAllBtn = document.getElementById('scan-rev-del-all');
    if (revDelAllBtn) {
      revDelAllBtn.addEventListener('click', function () {
        var n = 0;
        rows.forEach(function (r) { if (r.review && !r.done) { r.done = 'del'; n++; } });
        var left = rows.filter(function (r) { return !r.done; }).length;
        go('order-scan');
        toast('اتشال ' + arNum(n) + ' من الطلبية · فاضل ' + fmtInt(left));
      });
    }
    var caToggle = document.getElementById('scan-confirm-all-toggle');
    if (caToggle) caToggle.addEventListener('click', function () {
      state.confirmAllOpen = !state.confirmAllOpen;
      go('order-scan');
    });
    var caDo = document.getElementById('scan-confirm-all-do');
    if (caDo) caDo.addEventListener('click', function () {
      var doneAll = memConfirmAll(rows);
      state.confirmAllOpen = false;
      state.confirmAllGroup = doneAll;
      go('order-scan');
      toast('اتأكد ' + arNum(doneAll.length) + ' صنف مرة واحدة');
    });
    var caUndo = document.getElementById('scan-confirm-all-undo');
    if (caUndo) caUndo.addEventListener('click', function () {
      var raws = state.confirmAllGroup || [];
      memUndoAll(raws);
      rows.forEach(function (r) {
        if (r.confirmedGroup && raws.indexOf(r.raw) >= 0) {
          r.done = undefined;
          r.review = true;
          r.confirmed = false;
          r.confirmedGroup = false;
        }
      });
      state.confirmAllGroup = null;
      go('order-scan');
      toast('اتلغى التأكيد الجماعي');
    });
    main.querySelectorAll('[data-ok]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-ok');
        var row = rows.filter(function (x) { return String(x.key || x.raw) === k; })[0];
        if (!row) return;
        row.done = 'ok';
        row.review = false;
        row.confirmed = true;
        /* مرحلة (ب): التأكيد يتحفظ في ذاكرة الصيدلية بالاسم الكامل */
        if (row.item) memConfirm(row.raw, row.item);
        go('order-scan');
        toast('تمت إضافة ' + P.canonName((row.item && row.item.name) || row.raw));
      });
    });
    main.querySelectorAll('[data-del-scan]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-del-scan');
        var row = rows.filter(function (x) { return String(x.key || x.raw) === k; })[0];
        if (!row) return;
        row.done = 'del';
        var left = rows.filter(function (x) { return !x.done; }).length;
        go('order-scan');
        toast('اتشال من الطلبية · فاضل ' + fmtInt(left));
      });
    });
    main.querySelectorAll('[data-mem-undo]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-mem-undo');
        var row = rows.filter(function (x) { return String(x.key || x.raw) === k; })[0];
        if (!row) return;
        /* تراجع بلمسة: التأكيد يتمسح والصف يرجع اقتراح محتاج مراجعة */
        if (row.manualPick) manualPickUndo(row);
        else {
          memUndo(row.raw);
          row.fromMemory = false;
          row.memoryAsk = false;
          row.review = true;
          row.why = '';
        }
        go('order-scan');
        toast('اتلغى التأكيد من ذاكرتك');
      });
    });
    main.querySelectorAll('[data-pick-scan]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.pickFor = b.getAttribute('data-pick-scan');
        go('order-scan');
        var q = document.getElementById('pick-q');
        if (q) q.focus();
      });
    });
    var pickCancel = document.getElementById('pick-cancel');
    if (pickCancel) pickCancel.addEventListener('click', function () {
      state.pickFor = null;
      go('order-scan');
    });
    var pickQ = document.getElementById('pick-q');
    if (pickQ && pickRow) {
      var paintPick = debounce(function () {
        var box = document.getElementById('pick-results');
        if (!box) return;
        if (pickQ.value.replace(/\s+/g, '').length < 2) { box.innerHTML = ''; return; }
        loadSearchCorpus().then(function (corpus) {
          var whName = {};
          (state.warehouses || []).forEach(function (w) { whName[w.id] = w.name; });
          var hits = manualPickSearch(corpus, pickQ.value, 30);
          box.innerHTML = hits.length ? hits.map(function (it) {
            return '<div class="scan-actions"><button class="scan-ok" data-pick-item="' + esc(String(it.id)) + '" type="button">' +
              esc(P.canonName(it.raw)) + (whName[it.wid] ? ' — ' + esc(whName[it.wid]) : '') + '</button></div>';
          }).join('') : '<p class="muted small">مفيش صنف بالاسم ده في الشيتات المحفوظة.</p>';
          box.querySelectorAll('[data-pick-item]').forEach(function (b) {
            b.addEventListener('click', function () {
              var id = b.getAttribute('data-pick-item');
              var entry = corpus.filter(function (x) { return String(x.id) === id; })[0];
              if (!entry) return;
              var gk = groupKeyOf({ name: entry.raw });
              var ids = corpus.filter(function (x) {
                return groupKeyOf({ name: x.raw }) === gk ||
                  P.normalize(P.canonName(x.raw)) === P.normalize(P.canonName(entry.raw));
              }).map(function (x) { return x.id; });
              DB.getItems(ids).then(function (items) {
                var whById = {};
                (state.warehouses || []).forEach(function (w) { whById[w.id] = w; });
                var pickedItem = items.filter(function (x) { return String(x.id) === id; })[0] || items[0];
                if (!pickedItem) { toast('الصنف مش موجود في الشيتات', true); return; }
                var cells = [], seen = {};
                items.forEach(function (it) {
                  if (!whById[it.wid]) return;
                  var f = finalPriceOf(it);
                  if (!seen[it.wid]) {
                    seen[it.wid] = cells.length + 1;
                    cells.push({ wid: it.wid, wh: whById[it.wid].name, name: it.name, final: f, price: it.price, disc: it.discount });
                  } else {
                    var cur = cells[seen[it.wid] - 1];
                    if (f !== null && (cur.final === null || f < cur.final)) { cur.final = f; cur.price = it.price; cur.disc = it.discount; cur.name = it.name; }
                  }
                });
                cells.sort(function (x, y) {
                  if (x.final === null) return 1;
                  if (y.final === null) return -1;
                  return x.final - y.final;
                });
                if (!manualPickApply(pickRow, pickedItem, cells)) { toast('مقدرتش أحفظ الاختيار', true); return; }
                state.pickFor = null;
                go('order-scan');
                toast('اتحفظ في ذاكرتك: ' + P.canonName(pickedItem.name));
              }).catch(function () { toast('مقدرتش أجيب الصنف — جرّب تاني', true); });
            });
          });
        }).catch(function () { box.innerHTML = '<p class="muted small">مقدرتش أبحث — جرّب تاني.</p>'; });
      }, 200);
      pickQ.addEventListener('input', paintPick);
    }
    main.querySelectorAll('[data-copy-scan]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = parseInt(b.getAttribute('data-copy-scan'), 10);
        var r = rows.filter(function (x) { return x.item && x.item.id === id; })[0];
        if (!r) return;
        try {
          copyText(P.canonName(r.item.name)).then(function () { toast('اتنسخ'); })
            .catch(function () { toast('مقدرتش أنسخ — جرّب تاني', true); });
        } catch (e) { toast('مقدرتش أنسخ — جرّب تاني', true); }
      });
    });
  }

  /* شاشة نهاية الطلبية: جدول عمود لكل مخزن + نسبة الخصم، وزرارين نسخ */
  function renderOrderDone(rows) {
    setTopChip('');
    var doneRows = rows.filter(function (r) { return r.done === 'ok'; });
    var whs = [];
    doneRows.forEach(function (r) {
      (r.cells || []).forEach(function (c) { if (whs.indexOf(c.wh) === -1) whs.push(c.wh); });
    });
    function cellOf(r, wh) {
      var c = (r.cells || []).filter(function (x) { return x.wh === wh; })[0];
      if (!c) return null;
      return c;
    }
    function bestOf(r) {
      var best = null;
      (r.cells || []).forEach(function (c) {
        var d = (c.disc === null || c.disc === undefined) ? null : Number(c.disc);
        if (d === null || isNaN(d)) return;
        if (!best || d > best.disc) best = { disc: d, wh: c.wh };
      });
      return best;
    }
    var head = '<tr><th class="mx-label">الصنف</th>' + whs.map(function (wh) {
      return '<th class="mx-store"><span class="mx-wh-name">' + esc(wh) + '</span></th>';
    }).join('') + '</tr>';
    var body = doneRows.map(function (r, i) {
      var nm = P.canonName((r.item && r.item.name) || r.raw);
      var cells = whs.map(function (wh) {
        var c = cellOf(r, wh);
        if (!c) return '<td class="mx-none">—</td>';
        var d = (c.disc === null || c.disc === undefined) ? null : Number(c.disc);
        return '<td>' + (d === null || isNaN(d) ? '—' : esc(fmtPct(d))) + '</td>';
      }).join('');
      return '<tr><td class="mx-name" style="width:44%;line-height:1.35">' +
        '<span class="mx-seq">' + fmtInt(i + 1) + '</span> ' +
        '<span title="' + esc(nm) + '" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(nm) + '</span></td>' + cells + '</tr>';
    }).join('');
    main.innerHTML = dbBanner() +
      '<h1>الطلبية جاهزة</h1>' +
      '<p class="sub">الطلبية جاهزة — ' + arNum(doneRows.length) + ' ' + (doneRows.length === 1 ? 'صنف' : 'أصناف') + '.</p>' +
      '<p class="sub small">من ' + arNum(rows.length) + ' سطر: ' +
        arNum(doneRows.length) + ' ' + (doneRows.length === 1 ? 'صنف جاهز' : 'أصناف جاهزة') + ' · ' +
        arNum(rows.filter(function (r) { return r.done === 'del'; }).length) + ' اتشالوا.</p>' +
      '<div class="btn-row" style="margin-bottom:10px">' +
      '<button class="btn small" id="ord-copy-all" type="button">انسخ كل صنف مع خصومات كل المخازن</button>' +
      '<button class="btn soft small" id="ord-copy-top" type="button">انسخ كل صنف مع أعلى خصم ليه</button></div>' +
      '<div class="mx-wrap"><table class="mx" style="table-layout:fixed;width:100%"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' +
      ((state.confirmAllGroup && state.confirmAllGroup.length)
        ? '<button class="btn soft small" id="ord-confirm-all-undo" type="button" style="margin-top:12px">تراجع جماعي عن تأكيد ' + fmtInt(state.confirmAllGroup.length) + ' صنف</button>'
        : '') +
      '<button class="btn soft small" id="ord-back" type="button" style="margin-top:12px">رجوع للأصناف</button>';

    function allText() {
      var lines = ['الطلبية — ' + fmtInt(doneRows.length) + ' صنف'];
      doneRows.forEach(function (r, i) {
        var nm = P.canonName((r.item && r.item.name) || r.raw);
        var parts = whs.map(function (wh) {
          var c = cellOf(r, wh);
          if (!c) return null;
          var d = (c.disc === null || c.disc === undefined) ? null : Number(c.disc);
          return d === null || isNaN(d) ? null : (wh + ': ' + fmtPct(d));
        }).filter(Boolean);
        lines.push(fmtInt(i + 1) + ') ' + nm + (parts.length ? ' — ' + parts.join(' · ') : ''));
      });
      return lines.join('\n');
    }
    function topText() {
      var lines = ['أعلى خصم — ' + fmtInt(doneRows.length) + ' صنف'];
      doneRows.forEach(function (r, i) {
        var nm = P.canonName((r.item && r.item.name) || r.raw);
        var b = bestOf(r);
        lines.push(fmtInt(i + 1) + ') ' + nm + (b ? ' — ' + b.wh + ': ' + fmtPct(b.disc) : ''));
      });
      return lines.join('\n');
    }
    function doCopy(fn, label) {
      try {
        copyText(fn()).then(function () { toast('اتنسخ: ' + label); })
          .catch(function () { toast('مقدرتش أنسخ — جرّب تاني', true); });
      } catch (e) { toast('مقدرتش أنسخ — جرّب تاني', true); }
    }
    document.getElementById('ord-copy-all').addEventListener('click', function () { doCopy(allText, 'الطلبية كلها'); });
    document.getElementById('ord-copy-top').addEventListener('click', function () { doCopy(topText, 'أعلى خصم'); });
    var ordCaUndo = document.getElementById('ord-confirm-all-undo');
    if (ordCaUndo) ordCaUndo.addEventListener('click', function () {
      var raws = state.confirmAllGroup || [];
      memUndoAll(raws);
      rows.forEach(function (r) {
        if (r.confirmedGroup && raws.indexOf(r.raw) >= 0) {
          r.done = undefined;
          r.review = true;
          r.confirmed = false;
          r.confirmedGroup = false;
        }
      });
      state.confirmAllGroup = null;
      go('order-scan');
      toast('اتلغى التأكيد الجماعي');
    });
    document.getElementById('ord-back').addEventListener('click', function () {
      rows.forEach(function (r) { r.done = null; });
      go('order-scan');
    });
  }

  /* ================= تقرير مخزون بأعمدة متجاورة (بلوكات) ================= */
  /* صفحات فيها ٢ أو ٣ بلوكات (اسم الصنف | الخصم | السعر) جنب بعض.
     كل صفحة بتتبعت للسيرفر بوضع kind='blocks' اللي بيرجّع الأصناف مقسومة على بلوكات،
     وممنوع أي دمج بين بلوكين. بعدها كل اسم بيتطابق مع كتالوج المخازن،
     وأي اسم مش لاقي مطابقة أو فيه خلط حروف/رموز غريبة بيتعلم «محتاج مراجعة». */

  var BLOCKS_MAX_PAGES = 5;

  function blkMixedScript(name) {
    var s = String(name || '');
    return /[\u0600-\u06FF]/.test(s) && /[A-Za-z]/.test(s);
  }

  function blkOddChars(name) {
    var s = String(name || '');
    /* المسموح: عربي، لاتيني، أرقام، مسافة، و % * - . ( ) + , : / */
    return /[^\u0600-\u06FFA-Za-z0-9\s%*\-\.\(\)\+,\/:]/.test(s);
  }

  function blkRuleWhy(name) {
    if (blkMixedScript(name)) return 'mixed';
    if (blkOddChars(name)) return 'chars';
    return '';
  }

  function blkLoadPdf() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
      s.onload = function () {
        if (!window.pdfjsLib) { reject(new Error('مكتبة PDF محمّلتش')); return; }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
        resolve(window.pdfjsLib);
      };
      s.onerror = function () { reject(new Error('مش قادر أحمل مكتبة قراءة PDF (محتاجة إنترنت)')); };
      document.head.appendChild(s);
    });
  }

  /* PDF → صورة لكل صفحة في المدى المطلوب (الطبقة النصية مشفرة، فبنقراها كصورة) */
  function blkPdfToImages(file, fromPage, count) {
    return blkLoadPdf().then(function (lib) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          lib.getDocument({ data: new Uint8Array(fr.result) }).promise.then(function (doc) {
            var start = Math.max(1, fromPage || 1);
            var total = Math.min(doc.numPages, start + (count || BLOCKS_MAX_PAGES) - 1);
            var out = [];
            function step(n) {
              if (n > total) return resolve({ pages: out, totalPages: doc.numPages });
              doc.getPage(n).then(function (page) {
                var vp = page.getViewport({ scale: 2 });
                var c = document.createElement('canvas');
                c.width = Math.round(vp.width);
                c.height = Math.round(vp.height);
                var ctx = c.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, c.width, c.height);
                return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                  out.push({ page: n, dataUrl: c.toDataURL('image/jpeg', 0.86) });
                  step(n + 1);
                });
              }).catch(reject);
            }
            step(start);
          }).catch(reject);
        };
        fr.onerror = function () { reject(new Error('مش قادر أقرا الملف')); };
        fr.readAsArrayBuffer(file);
      });
    });
  }

  /* طبقة النص في PDF: لو الصفحة نصها سليم بنقراها على طول من غير ما نبعت صورة للسيرفر.
     بيرجّع خريطة: رقم الصفحة => صفوف جاهزة (الصفحة مش بتتحط لو النص مش مفهوم). */
  function blkPdfTextPages(file, fromPage, count) {
    return blkLoadPdf().then(function (lib) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          lib.getDocument({ data: new Uint8Array(fr.result) }).promise.then(function (doc) {
            var start = Math.max(1, fromPage || 1);
            var total = Math.min(doc.numPages, start + (count || BLOCKS_MAX_PAGES) - 1);
            var out = {};
            var blocks = null;
            function step(n) {
              if (n > total) return resolve(out);
              return doc.getPage(n).then(function (page) {
                return page.getTextContent();
              }).then(function (tc) {
                var its = (tc.items || []).map(function (i) {
                  return { str: i.str, x: i.transform[4], y: i.transform[5] };
                });
                var res = P.pdfRowsFromItems(its, blocks);
                blocks = res.blocks;
                var rows = blkTextItems(res.rows, n);
                if (rows) out[n] = rows;
                try {
                  var dbg = (window.__pdfdbg = window.__pdfdbg || { file: file.name, pages: [] });
                  var built = [];
                  try { var bo = P.buildItems(res.rows); built = (bo && bo.items) ? bo.items : []; } catch (e2) { built = []; }
                  var good = built.filter(function (x) {
                    return x && x.name && x.price !== null && x.price !== undefined &&
                      x.discount !== null && x.discount !== undefined;
                  });
                  dbg.pages.push({ p: n, items: its.length, rows: (res.rows || []).length, built: built.length,
                    good: good.length, blocks: (blocks || []).length,
                    sample: (res.rows || []).slice(0, 3),
                    firstItems: its.slice(0, 8).map(function (i) { return String(i.str).slice(0, 18) + '@' + Math.round(i.x) + ',' + Math.round(i.y); }) });
                  try { localStorage.setItem('pdfdbg:v1', JSON.stringify(dbg.pages.slice(0, 8))); } catch (e3) { void 0; }
                } catch (e4) { void 0; }
                return step(n + 1);
              }).catch(function () { return step(n + 1); });
            }
            return step(start);
          }).catch(reject);
        };
        fr.onerror = function () { reject(new Error('مش قادر أقرا الملف')); };
        fr.readAsArrayBuffer(file);
      });
    }).catch(function () { return {}; });
  }

  /* فلتر أمان: صفوف طبقة النص بتتقبل بس لو أغلبها كامل (اسم + سعر + خصم) */
  function blkTextItems(rows, pageNo) {
    if (!rows || !rows.length) return null;
    var built = null;
    try { built = P.buildItems(rows); } catch (e) { return null; }
    var its = (built && built.items) ? built.items : [];
    if (!its.length) return null;
    var good = its.filter(function (x) {
      return x && x.name && x.price !== null && x.price !== undefined &&
        x.discount !== null && x.discount !== undefined;
    });
    if (!good.length) return null;
    /* V.288: خفّفنا الشرط من 60% لـ35% — صفحات كتير نصها سليم بس فيها شوية صفوف ناقصة، وكانت بتروح للسيرفر وتاخد دقايق */
    if (good.length < Math.ceil(its.length * 0.35)) return null;
    return good.map(function (x) {
      return { item_name: x.name, price: x.price, discount: x.discount, block: 0, page_number: pageNo };
    });
  }

  var BLK_STORE_KEY = 'whBlocksPartial:v1';

  function blkFp(file) {
    return [String(file.name || ''), String(file.size || 0), String(file.lastModified || 0)].join('|');
  }

  function blkLoadSaved() {
    try { return JSON.parse(localStorage.getItem(BLK_STORE_KEY) || 'null'); } catch (e) { return null; }
  }

  function blkSavePartial(obj) {
    try { localStorage.setItem(BLK_STORE_KEY, JSON.stringify(obj)); return true; }
    catch (e) { toast('مقدرتش أحفظ النتيجة على الجهاز — التخزين ممتلئ', true); return false; }
  }

  function blkDropSaved() {
    try { localStorage.removeItem(BLK_STORE_KEY); } catch (e) { void 0; }
  }

  /* نسخة واحدة من الكتالوج قبل ما القراءة تبدأ: نستنى المزامنة، نبني الكتالوج،
     ونرجع بصمة النسخة عشان تشغيلين يبقوا قابلين للمقارنة */
  function blkPrepareCorpus() {
    var canSync = !!(window.WHSync && typeof window.WHSync.syncNow === 'function' &&
      window.WHSync.status && window.WHSync.status().user);
    var p = canSync ? window.WHSync.syncNow().catch(function () { return null; }) : Promise.resolve(null);
    return p.then(function () {
      state.searchCorpus = null;
      state.bridgeIndex = null;
      state.bridgeIndexLen = 0;
      return loadSearchCorpus();
    }).then(function (corpus) {
      var ids = (corpus || []).map(function (c) { return String(c.id); }).sort();
      var s = ids.join(',');
      var h = 0;
      for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
      return { count: (corpus || []).length, hash: h, synced: canSync };
    }).catch(function () {
      return { count: 0, hash: 0, synced: false };
    });
  }

  /* الملف ده صفحات (PDF/صورة) ولا شيت جدولي؟ */
  function isPageFile(f) {
    if (!f) return false;
    var n = String(f.name || '').toLowerCase();
    if (/\.pdf$/.test(n)) return true;
    if (/^image\//.test(String(f.type || ''))) return true;
    return /\.(png|jpe?g|webp|heic)$/.test(n);
  }

  function blkSavedFor(file) {
    var s = blkLoadSaved();
    return (s && s.fp === blkFp(file)) ? s : null;
  }

  /* نفس الفكرة بس لصفحات محددة بالرقم — لإعادة محاولة الصفحات اللي فشلت */
  function blkPdfPages(file, pageNumbers) {
    return blkLoadPdf().then(function (lib) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          lib.getDocument({ data: new Uint8Array(fr.result) }).promise.then(function (doc) {
            var out = [];
            var list = pageNumbers.slice();
            function step(k) {
              if (k >= list.length) return resolve({ pages: out, totalPages: doc.numPages });
              var n = list[k];
              if (n < 1 || n > doc.numPages) { step(k + 1); return; }
              doc.getPage(n).then(function (page) {
                var vp = page.getViewport({ scale: 2 });
                var c = document.createElement('canvas');
                c.width = Math.round(vp.width);
                c.height = Math.round(vp.height);
                var ctx = c.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, c.width, c.height);
                return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                  out.push({ page: n, dataUrl: c.toDataURL('image/jpeg', 0.86) });
                  step(k + 1);
                });
              }).catch(reject);
            }
            step(0);
          }).catch(reject);
        };
        fr.onerror = function () { reject(new Error('مش قادر أقرا الملف')); };
        fr.readAsArrayBuffer(file);
      });
    });
  }

  function blkImageFromFile(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve([{ page: 1, dataUrl: String(fr.result) }]); };
      fr.onerror = function () { reject(new Error('مش قادر أقرا الصورة')); };
      fr.readAsDataURL(file);
    });
  }

  function blkPostPage(dataUrl, model) {
    var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 240000) : null;
    var payload = Object.assign({ image: dataUrl, kind: 'blocks' }, readAuthFields());
    /* نثبّت نفس الموديل لكل صفحات التشغيل — كل موديل بيقرا الصورة بنص مختلف */
    if (model) payload.model = model;
    var opts = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    };
    if (ctl) opts.signal = ctl.signal;
    return fetch(READ_API, opts).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text().then(function (txt) {
        var body = null;
        try { body = JSON.parse(txt); } catch (e) { body = null; }
        if (!r.ok || !body || body.error) {
          var e2 = body && body.error ? readApiError(body, r.status)
            : new Error('رد غير مفهوم من السيرفر');
          if (!e2.fatal) e2.transient = true;
          throw e2;
        }
        return body;
      });
    }, function (netErr) {
      if (timer) clearTimeout(timer);
      var e3 = new Error('مش قادر أوصل للسيرفر');
      e3.transient = true;
      throw e3;
    });
  }

  /* نفس فكرة مسار الطلبية: لو الموديل وقع (503/404) بنجرب اللي بعده بدل ما الصفحة تفشل كلها.
     من غير ده، قراءة الشيت من صورة/PDF كانت بتقع كلها لو موديل واحد وقع. */
  function blkPostPageAny(dataUrl, pinnedModel) {
    var order = [];
    if (pinnedModel) order.push(String(pinnedModel));
    READ_MODELS.forEach(function (m) { if (order.indexOf(m) === -1) order.push(m); });
    var lastErr = null;
    function attempt(i) {
      if (i >= order.length) return Promise.reject(lastErr || new Error('السيرفر مشغول دلوقتي — جرّب بعد دقيقة.'));
      return blkPostPage(dataUrl, order[i]).catch(function (e) {
        lastErr = e;
        if (e && e.fatal) throw e;
        if (i + 1 >= order.length) throw lastErr;
        return new Promise(function (r) { setTimeout(r, 3000); }).then(function () { return attempt(i + 1); });
      });
    }
    return attempt(0);
  }

  function renderBlocksUpload() {
    setTopChip('');
    main.innerHTML =
      '<h1>تقرير مخزون بأعمدة</h1>' +
      '<p class="sub">ارفع صفحات تقرير المخزون اللي فيها أكتر من بلوك أعمدة (اسم الصنف | الخصم | السعر) جنب بعض. ' +
      'بنقرا كل بلوك لوحده من غير دمج، وأي صنف مش واضح بيتعلم للمراجعة.</p>' +
      '<div class="pick-stack">' +
      '<button class="pick-btn" id="blk-pdf">PDF من الجهاز</button>' +
      '<button class="pick-btn" id="blk-img">صورة أو كاميرا</button>' +
      '</div>' +
      '<input type="file" id="blk-pdf-input" accept=".pdf,application/pdf" hidden />' +
      '<input type="file" id="blk-img-input" accept="image/*" hidden />' +
      '<p class="sub small" id="blk-note">بنقرا ٥ صفحات في المرة — كل صفحة بتاخد حوالي دقيقة، والنتيجة بتتحفظ على الجهاز فتكمّل من مكانك.</p>' +
      '<div id="blk-choice"></div>' +
      '<label class="sub small" style="display:flex;gap:8px;align-items:center;justify-content:center;margin:10px 0 0"><input type="checkbox" id="blk-double" /> دقة عالية: كل صفحة تتقري مرتين (أبطأ، أدق)</label>';
    var pdfBtn = document.getElementById('blk-pdf');
    var imgBtn = document.getElementById('blk-img');
    var pdfInp = document.getElementById('blk-pdf-input');
    var imgInp = document.getElementById('blk-img-input');
    pdfBtn.addEventListener('click', function () { pdfInp.click(); });
    imgBtn.addEventListener('click', function () { imgInp.click(); });
    function start(f) {
      if (!f) return;
      var saved = blkSavedFor(f);
      var box = document.getElementById('blk-choice');
      if (saved && saved.nextPage && saved.totalPages && saved.nextPage <= saved.totalPages) {
        var readN = (saved.donePages || []).length;
        var left = saved.totalPages - readN;
        var whyF = (saved.failed && saved.failed.length) ? ('<p class="sub small">صفحات فشلت: ' + esc(saved.failed.map(function (f) { return 'ص' + f.page + (f.msg ? (' (' + f.msg + ')') : ''); }).join('، ')) + '</p>') : '';
        if (box) {
          box.innerHTML = '<div class="card"><p class="sub small">عندك قراءة محفوظة للملف ده: قريت ' +
            arNum(readN) + ' صفحة، فاضل ' + arNum(left) + ' صفحة.</p>' + whyF +
            '<div class="scan-actions">' +
            '<button class="scan-ok" id="blk-resume">كمّل من صفحة ' + arNum(saved.nextPage) + '</button>' +
            '<button class="scan-del" id="blk-restart">ابدأ من الأول</button></div></div>';
          var rb = document.getElementById('blk-resume');
          var sb = document.getElementById('blk-restart');
          if (rb) rb.addEventListener('click', function () { box.innerHTML = ''; runBlocksScan(f, true); });
          if (sb) sb.addEventListener('click', function () { box.innerHTML = ''; blkDropSaved(); runBlocksScan(f, false); });
        }
        return;
      }
      runBlocksScan(f, false);
    }
    pdfInp.addEventListener('change', function () { start(pdfInp.files && pdfInp.files[0]); });
    imgInp.addEventListener('change', function () { start(imgInp.files && imgInp.files[0]); });
  }

  function runBlocksScan(file, resume, onlyPages, sheetMode) {
    if (!resume) { state.blkAuto = 0; state.blkLastRead = 0; }
    var startedAt = Date.now();
    var ticker = null;
    var stage = 'بنجهّز الصفحات…';
    showBusy(stage, function () { if (ticker) clearInterval(ticker); hideBusy(); toast('اتلغت القراءة'); });
    ticker = setInterval(function () {
      var el = document.getElementById('busy-text');
      if (!el) return;
      var sec = Math.round((Date.now() - startedAt) / 1000);
      el.textContent = stage + ' · ' + arNum(sec) + ' ث';
    }, 1000);

    state.blocksFile = file;
    var saved = resume ? blkSavedFor(file) : null;
    var cbDouble = document.getElementById('blk-double');
    if (cbDouble) state.blocksDouble = !!cbDouble.checked;
    /* الحفظ الجزئي هو الحاكم: تشغيل بدأ مزدوج بيفضل مزدوج في إعادة المحاولة */
    var double = (saved && saved.double !== undefined) ? !!saved.double : !!state.blocksDouble;
    var startPage = (saved && saved.nextPage) ? saved.nextPage : 1;
    var prevItems = (saved && saved.items) ? saved.items : [];
    var prevWarnings = (saved && saved.warnings) ? saved.warnings : [];
    /* الصفحات المقروءة بتتحسب من الصفوف المحفوظة نفسها — مش من عدّاد قد يكون بايت */
    var prevDone = (function () {
      var m = {};
      prevItems.forEach(function (x) { if (x && x.page) m[x.page] = 1; });
      return Object.keys(m).map(Number).sort(function (p, q) { return p - q; });
    })();
    var isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name || '');
    var retryPages = (onlyPages && onlyPages.length) ? onlyPages.slice() : null;
    var pagesP = isPdf
      ? (retryPages ? blkPdfPages(file, retryPages) : blkPdfToImages(file, startPage, BLOCKS_MAX_PAGES))
      : blkImageFromFile(file).then(function (p) { return { pages: p, totalPages: 1 }; });
    /* مسار سريع: صفحات PDF اللي نصها سليم مش بتبعت للسيرفر خالص */
    var textMapP = isPdf
      ? (retryPages ? Promise.resolve({}) : blkPdfTextPages(file, startPage, BLOCKS_MAX_PAGES))
      : Promise.resolve({});
    var textMap = {};

    var corpusInfo = null;
    blkPrepareCorpus().then(function (ci) { corpusInfo = ci; stage = 'بنجهّز الصفحات…'; return Promise.all([pagesP, textMapP]); }).then(function (both) {
      var res = both[0];
      textMap = both[1] || {};
      var pages = res.pages;
      /* نكمل بنفس الموديل المحفوظ — عشان إعادة المحاولة متغيّرش الموديل */
      var pinnedModel = (saved && saved.model) ? String(saved.model) : null;
      var modelsUsed = pinnedModel ? [pinnedModel] : [];
      var items = [];
      var warnings = [];
      var failedPages = [];
      var doublePages = [];
      var pageMs = {};
      function step(i) {
        if (i >= pages.length) return Promise.resolve();
        var pnum = pages[i].page;
        stage = 'بنقرا صفحة ' + arNum(pnum) + '…' + (double ? ' (قراءتين)' : '');
        var tPage = Date.now();
        var textRows = textMap[pnum];
        function one() {
          /* طبقة النص سليمة؟ مفيش داعي نبعت صورة الصفحة للسيرفر */
          if (textRows && textRows.length) return Promise.resolve({ items: textRows, model: 'نص PDF' });
          return blkPostPageAny(pages[i].dataUrl, pinnedModel);
        }
        var readsP = one().then(function (r1) {
          if (!double) return [r1];
          stage = 'بنقرا صفحة ' + arNum(pnum) + ' تاني (قراءة ٢ من ٢)…';
          return one().then(function (r2) { return [r1, r2]; }, function (e2) {
            warnings.push({ page: pnum, block: 0, raw: String((e2 && e2.message) || e2), why: 'القراءة التانية فشلت — كل صفوف الصفحة محتاجة مراجعة' });
            return [r1, null];
          });
        });
        return readsP.then(function (reads) {
          var body = reads[0];
          if (body && body.model === 'نص PDF') {
            if (modelsUsed.indexOf('نص PDF') < 0) modelsUsed.push('نص PDF');
          } else if (!pinnedModel && body && body.model) { pinnedModel = String(body.model); modelsUsed.push(pinnedModel); }
          var got = (body.items || []).length;
          if (!got) {
            /* صفحة رجعت صفر أصناف = فاشلة، مش مقروءة */
            failedPages.push({ page: pages[i].page, msg: 'الصفحة رجعت صفر أصناف' });
            return step(i + 1);
          }
          if (prevDone.indexOf(pages[i].page) < 0) prevDone.push(pages[i].page);
          var readA = (body.items || []);
          var readB = (reads[1] && reads[1].items) ? reads[1].items : null;
          function rowKey(x) {
            var nm = '';
            try { nm = P.normalize(String(x.item_name || x.name || '')); } catch (e) { nm = String(x.item_name || x.name || ''); }
            var pr = (x.price === null || x.price === undefined) ? '' : String(x.price);
            var di = (x.discount === null || x.discount === undefined) ? '' : String(x.discount);
            return nm + '~' + pr + '~' + di;
          }
          var agree = {};
          if (readB) {
            var bKeys = {};
            readB.forEach(function (x) { bKeys[rowKey(x)] = 1; });
            readA.forEach(function (x) { agree[rowKey(x)] = bKeys[rowKey(x)] ? 1 : 0; });
            /* صفوف ظهرت في القراءة التانية بس — بتدخل كمراجعة، مش بتضيع */
            var aKeys = {};
            readA.forEach(function (x) { aKeys[rowKey(x)] = 1; });
            readB.forEach(function (x) {
              if (!aKeys[rowKey(x)]) { readA = readA.concat([x]); agree[rowKey(x)] = 0; }
            });
            doublePages.push({ page: pnum, a: (body.items || []).length, b: readB.length, agreed: readA.filter(function (x) { return agree[rowKey(x)] === 1; }).length });
          }
          pageMs[pnum] = Date.now() - tPage;
          readA.forEach(function (it) {
            items.push({
              agree: readB ? (agree[rowKey(it)] === 1) : null,
              name: String(it.item_name || ''),
              price: (it.price === null || it.price === undefined) ? null : it.price,
              discount: (it.discount === null || it.discount === undefined) ? null : it.discount,
              block: it.block || 0,
              /* الصفحة بتتكتب من الصفحة اللي طلبناها فعلاً — رقم السيرفر للعرض والتشخيص بس */
              page: pages[i].page,
              pageReported: (it.page_number === null || it.page_number === undefined) ? null : it.page_number
            });
            if (it.page_number && Number(it.page_number) !== Number(pages[i].page)) {
              warnings.push({ page: pages[i].page, block: it.block || 0, raw: 'page_number=' + it.page_number, why: 'رقم صفحة مختلف من السيرفر — اتسجل رقم الصفحة المطلوبة' });
            }
          });
          (body.warnings || []).forEach(function (w) {
            warnings.push({ page: pages[i].page, block: (w && w.block) || 0, raw: String((w && w.raw) || ''), why: String((w && w.why) || '') });
          });
          return step(i + 1);
        }).catch(function (e) {
          diagAdd('قراءة صفحة من الطلبية', e);
          failedPages.push({ page: pages[i].page, msg: String((e && e.message) || e) });
          return step(i + 1);
        });
      }
      return step(0).then(function () {
        var retried = {};
        var gotPages = {};
        items.forEach(function (x) { gotPages[x.page] = 1; });
        (retryPages || []).forEach(function (p) { if (gotPages[p]) retried[p] = 1; });
        var baseItems = retryPages ? prevItems.filter(function (x) { return !retried[x.page]; }) : prevItems;
        /* منع التكرار: مفتاح فريد لكل صف */
        var seenKey = {};
        var allItems = [];
        baseItems.concat(items).forEach(function (x) {
          var k = [x.page, x.name, x.price, x.discount, x.block].join('~');
          if (seenKey[k]) return;
          seenKey[k] = 1;
          allItems.push(x);
        });
        /* الصفحة بتتحسب مقروءة لو واخدة صف واحد على الأقل — من البيانات نفسها مش من عدّاد */
        var pageSet = {};
        allItems.forEach(function (x) { pageSet[x.page] = 1; });
        var derivedDone = Object.keys(pageSet).map(Number).sort(function (p, q) { return p - q; });
        prevDone = derivedDone.slice();
        failedPages = failedPages.filter(function (f) { return !pageSet[f.page]; });
        var allWarn = prevWarnings.concat(warnings);
        var lastPage = pages.length ? pages[pages.length - 1].page : (startPage - 1);
        /* نكمّل من أول صفحة ناقصة — مش من بعد آخر صفحة، عشان صفحة فشلت في النص ماتتخطاش */
        var nextPage = res.totalPages + 1;
        for (var pp = 1; pp <= res.totalPages; pp++) {
          if (!pageSet[pp]) { nextPage = pp; break; }
        }
        var attempts = (saved && saved.attempts) ? saved.attempts : {};
        failedPages.forEach(function (f) { attempts[f.page] = (attempts[f.page] || 0) + 1; });
        blkSavePartial({
          fp: blkFp(file),
          name: String(file.name || ''),
          totalPages: res.totalPages,
          nextPage: nextPage,
          donePages: prevDone,
          double: double,
          failed: failedPages,
          model: pinnedModel,
          attempts: attempts,
          items: allItems,
          warnings: allWarn,
          updatedAt: Date.now()
        });
        var retryable = failedPages.filter(function (f) { return (attempts[f.page] || 0) < 2; });
        return {
          items: allItems,
          warnings: allWarn,
          corpus: corpusInfo,
          model: pinnedModel,
          double: !!double,
          doublePages: doublePages,
          pageMs: pageMs,
          failed: failedPages,
          retryable: retryable,
          totalPages: res.totalPages,
          readPages: derivedDone.length,
          nextPage: nextPage,
          done: derivedDone.length >= res.totalPages
        };
      });
    }).then(function (agg) {
      /* V.287: في رفع الشيتات بنكمّل تلقائيًا لحد آخر صفحة — من غير ما المستخدم يدوس كمّل */
      if (sheetMode && !agg.done && agg.nextPage && agg.totalPages && agg.nextPage <= agg.totalPages) {
        state.blkAuto = (state.blkAuto || 0) + 1;
        var progressed = agg.readPages > (state.blkLastRead || 0);
        state.blkLastRead = agg.readPages;
        if (state.blkAuto <= 20 && progressed) return runBlocksScan(file, true, null, true);
      }
      if (ticker) clearInterval(ticker);
      if (!agg.items.length) {
        hideBusy();
        var why = (agg.failed && agg.failed.length) ? String(agg.failed[0].msg || '') : '';
        showError(
          'مفيش أصناف',
          (why ? ('السيرفر رجّع: ' + why) : 'مقدرتش أطلع أصناف من الملف ده. اتأكد إن الصفحات واضحة وفيها بلوكات اسم/خصم/سعر.'),
          ''
        );
        return;
      }
      var names = agg.items.map(function (x) { return x.name; });
      /* المطابقة على دفعات — كل دفعة ١٢٠ اسم، عشان ماتقفلش الصفحة على ملفات كبيرة */
      var CHUNK = 120;
      var rowsAll = [];
      function matchChunk(from) {
        var part = names.slice(from, from + CHUNK);
        if (!part.length) return Promise.resolve(rowsAll);
        stage = 'بنطابق الأسماء ' + arNum(from + 1) + '–' + arNum(from + part.length) + ' من ' + arNum(names.length) + '…';
        return matchScannedNames(part).then(function (rows) {
          rowsAll = rowsAll.concat(rows || []);
          return matchChunk(from + part.length);
        });
      }
      return (sheetMode ? Promise.resolve([]) : matchChunk(0)).then(function (rows) {
        hideBusy();
        var byIdx = {};
        rows.forEach(function (r, i) { byIdx[i] = r; });
        var out = agg.items.map(function (it, i) {
          var row = byIdx[i] || {};
          var ruleWhy = blkRuleWhy(it.name);
          var why = '';
          if (it.agree === false) why = 'double';
          else if (!sheetMode && !row.item) why = 'nomatch';
          else if (row.review) why = row.why || 'weak';
          else if (ruleWhy) why = ruleWhy;
          return {
            name: it.name,
            price: it.price,
            discount: it.discount,
            block: it.block,
            page: it.page,
            item: row.item || null,
            cells: row.cells || [],
            review: !!why,
            why: why
          };
        });
        state.blocksScan = { rows: out, warnings: agg.warnings, corpus: agg.corpus, model: agg.model, double: agg.double, doublePages: agg.doublePages, pageMs: agg.pageMs, failed: agg.failed, retryable: agg.retryable, totalPages: agg.totalPages, readPages: agg.readPages, nextPage: agg.nextPage, done: agg.done, fp: blkFp(file), name: String(file.name || ''), ms: Date.now() - startedAt };
        go('blocks-scan');
      });
    }).catch(function (e) {
      if (ticker) clearInterval(ticker);
      hideBusy();
      showError('القراءة وقفت', String((e && e.message) || e), '');
    });
  }

  function blkWhyLabel(why) {
    if (why === 'double') return 'قراءتين مختلفتين';
    if (why === 'nomatch') return 'مفيش مطابقة';
    if (why === 'mixed') return 'خلط عربي/لاتيني';
    if (why === 'chars') return 'رموز غريبة';
    if (why === 'dose') return 'محتاج تأكيد الجرعة';
    if (why === 'form') return 'محتاج تأكيد الشكل';
    return 'مطابقة ضعيفة';
  }

  function renderBlocksScan() {
    setTopChip('');
    var data = state.blocksScan || { rows: [], warnings: [], failed: [], totalPages: 0, ms: 0 };
    var rows = data.rows || [];
    var rev = rows.filter(function (r) { return r.review; });
    var ok = rows.filter(function (r) { return !r.review; });
    var withPrice = rows.filter(function (r) { return r.price !== null && r.price !== undefined; }).length;
    var withDisc = rows.filter(function (r) { return r.discount !== null && r.discount !== undefined; }).length;
    var blocks = {};
    rows.forEach(function (r) { blocks[r.block] = (blocks[r.block] || 0) + 1; });
    var blocksTxt = Object.keys(blocks).sort().map(function (b) { return 'بلوك ' + arNum(Number(b)) + ': ' + fmtInt(blocks[b]); }).join(' · ');
    var html = '<h1>أصناف التقرير</h1>' +
      '<p class="sub">قريت ' + fmtInt(rows.length) + ' صنف من ' + fmtInt(data.readPages || data.totalPages) + ' صفحة' + ((data.totalPages && data.readPages && data.totalPages > data.readPages) ? (' (من أصل ' + fmtInt(data.totalPages) + ')') : '') + ': ' +
      fmtInt(ok.length) + ' واضحين · ' + fmtInt(rev.length) + ' محتاجين مراجعة · ' +
      fmtInt(withPrice) + ' لهم سعر · ' + fmtInt(withDisc) + ' لهم خصم.</p>' +
      ((data.totalPages && data.readPages && data.totalPages > data.readPages) ? ('<p class="sub small"><b>لسه فيه ' + fmtInt(data.totalPages - data.readPages) + ' صفحة ماتقرتش</b> — التقرير ده مش كامل.</p>') : '') +
      (data.done ? '<p class="sub small">خلصنا الملف كله — مفيش صفحات فاضلة.</p>' : '') +
      (blocksTxt ? '<p class="sub small">' + esc(blocksTxt) + '</p>' : '') +
      (data.model ? ('<p class="sub small">الموديل: ' + esc(data.model) + '</p>') : '') +
      (data.double ? ('<p class="sub small">دقة عالية: قراءتين لكل صفحة' + (function () {
        var dp = data.doublePages || [];
        if (!dp.length) return '';
        var agreed = 0, total = 0;
        dp.forEach(function (x) { agreed += x.agreed || 0; total += x.a || 0; });
        return ' — اتفقت القراءتين على ' + fmtInt(agreed) + ' من ' + fmtInt(total);
      })() + '</p>') : '') +
      (data.pageMs ? (function () {
        var ks = Object.keys(data.pageMs);
        if (!ks.length) return '';
        var sum = 0;
        ks.forEach(function (k) { sum += data.pageMs[k] || 0; });
        return '<p class="sub small">متوسط زمن الصفحة: ' + arNum(Math.round(sum / ks.length / 1000)) + ' ث</p>';
      })() : '') +
      (data.corpus ? ('<p class="sub small">الكتالوج المستخدم: ' + fmtInt(data.corpus.count) + ' صنف · بصمة ' + data.corpus.hash + '</p>') : '') +
      (data.failed && data.failed.length ? ('<p class="sub small">صفحات فشلت: ' + fmtInt(data.failed.length) + ' — ' + esc(data.failed.map(function (f) { return 'ص' + f.page + (f.msg ? (' (' + f.msg + ')') : ''); }).join('، ')) + '</p>') : '');
    if (rev.length) {
      html += '<h2 class="sec">محتاج مراجعة (' + fmtInt(rev.length) + ')</h2>' +
        '<p class="sub small">أسماء مش لاقية مطابقة في كتالوج المخازن، أو فيها خلط حروف أو رموز غريبة. راجعها قبل ما تعتمدها.</p>' +
        '<div class="sh-table"><table><thead><tr><th>الصنف</th><th>الخصم</th><th>السعر</th><th>السبب</th><th>صفحة</th></tr></thead><tbody>' +
        rev.map(function (r) {
          return '<tr><td class="sh-name">' + esc(r.name) + '</td><td>' + esc(r.discount === null ? '—' : fmtPct(r.discount)) + '</td><td>' + esc(r.price === null ? '—' : fmtPrice(r.price)) + '</td><td>' + esc(blkWhyLabel(r.why)) + '</td><td>' + arNum(r.page) + '</td></tr>';
        }).join('') +
        '</tbody></table></div>';
    }
    if (ok.length) {
      html += '<h2 class="sec">واضحين (' + fmtInt(ok.length) + ')</h2>' +
        '<div class="sh-table"><table><thead><tr><th>الصنف</th><th>الخصم</th><th>السعر</th><th>صفحة</th></tr></thead><tbody>' +
        ok.map(function (r) {
          return '<tr><td class="sh-name">' + esc(P.canonName((r.item && r.item.name) || r.name)) + '</td><td>' + esc(r.discount === null ? '—' : fmtPct(r.discount)) + '</td><td>' + esc(r.price === null ? '—' : fmtPrice(r.price)) + '</td><td>' + arNum(r.page) + '</td></tr>';
        }).join('') +
        '</tbody></table></div>';
    }
    if (!rows.length) html += '<div class="empty">مفيش أصناف.</div>';
    html += '<div class="scan-actions">' +
      ((data.retryable && data.retryable.length) ? '<button class="scan-ok" id="blk-retry">جرّب الصفحات اللي فشلت (' + fmtInt(data.retryable.length) + ')</button>' : '') +
      ((data.done || !data.nextPage) ? '' : '<button class="scan-ok" id="blk-continue">كمّل من صفحة ' + arNum(data.nextPage) + '</button>') +
      '<button class="scan-ok" id="blk-copy-csv">انسخ CSV</button></div>';
    main.innerHTML = html;
    var retryBtn = document.getElementById('blk-retry');
    if (retryBtn) {
      bindOnce(retryBtn, function () {
        var f = state.blocksFile;
        if (!f) { toast('ارفع نفس الملف تاني وهنجرّب الصفحات اللي فشلت', true); return; }
        var nums = (data.failed || []).map(function (x) { return x.page; });
        if (nums.length) runBlocksScan(f, true, nums);
      });
    }
    var contBtn = document.getElementById('blk-continue');
    if (contBtn) {
      bindOnce(contBtn, function () {
        var f = state.blocksFile;
        if (!f) { toast('ارفع نفس الملف تاني من «رفع شيتات المخازن» وهنكمّل من صفحة ' + arNum(data.nextPage), true); return; }
        runBlocksScan(f, true);
      });
    }
    var csvBtn = document.getElementById('blk-copy-csv');
    if (csvBtn) {
      bindOnce(csvBtn, function () {
        var head = 'item_name,price,discount,page_number';
        var lines = rows.map(function (r) {
          var nm = String(r.name).replace(/"/g, '""');
          return '"' + nm + '",' + (r.price === null ? '' : r.price) + ',' + (r.discount === null ? '' : r.discount) + ',' + r.page;
        });
        copyText([head].concat(lines).join('\n')).then(function () { toast('اتنسخ'); })
          .catch(function () { toast('مقدرتش أنسخ — جرّب تاني', true); });
      });
    }
  }

  /* قراءة أسماء الأصناف من PDF فيه نص (من غير OCR) */
  function readPdfNames(file) {
    function loadPdf() {
      if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
      return new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
        s.onload = function () {
          if (!window.pdfjsLib) { reject(new Error('مكتبة PDF محمّلتش')); return; }
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        };
        s.onerror = function () { reject(new Error('مش قادر أحمل مكتبة قراءة PDF (محتاجة إنترنت)')); };
        document.head.appendChild(s);
      });
    }
    return loadPdf().then(function (lib) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          lib.getDocument({ data: new Uint8Array(fr.result) }).promise.then(function (doc) {
            var pages = Math.min(doc.numPages, 6);
            var out = [];
            function step(n) {
              if (n > pages) return resolve(out);
              doc.getPage(n).then(function (page) {
                return page.getTextContent().then(function (content) {
                  var line = '';
                  content.items.forEach(function (it) { line += it.str + ' '; });
                  out.push(line);
                  step(n + 1);
                });
              }).catch(reject);
            }
            step(1);
          }).catch(reject);
        };
        fr.onerror = function () { reject(new Error('مش قادر أقرا الملف')); };
        fr.readAsArrayBuffer(file);
      });
    }).then(function (pageTexts) {
      var names = [];
      var seen = {};
      pageTexts.join('\n').split(/\n|\r/).forEach(function (raw) {
        var t = String(raw).replace(/\s+/g, ' ').trim();
        if (t.length < 4) return;
        if (!/[\u0600-\u06FF]{3,}|[A-Za-z]{3,}/.test(t)) return;
        if (/^(الصنف|الاسم|الكمية|السعر|الخصم|الاجمالي|الإجمالي|item|name|qty|price|total)/i.test(t)) return;
        // بنشيل الأرقام الزايدة في آخر السطر (كميات/أسعار)
        var cleaned = t.replace(/\s+[\d.,%٪]+\s*$/g, '').trim();
        if (cleaned.length < 4) return;
        var k = P.normalize(cleaned);
        if (seen[k]) return;
        seen[k] = 1;
        names.push(cleaned);
      });
      return names;
    });
  }

  /* ================= تنبيه تغيّر الخصم بين شيتين لنفس المخزن ================= */
  function allItemsOf(wid) {
    var out = [];
    var from = 0;
    var PAGE = 500;
    function step() {
      return DB.pageItems(wid, { fromSeq: from, limit: PAGE }).then(function (rows) {
        if (!rows.length) return out;
        rows.forEach(function (r) { out.push(r); });
        from = rows[rows.length - 1].seq + 1;
        if (rows.length < PAGE) return out;
        return step();
      });
    }
    return step();
  }

  function diffSheets(prevItems, newItems) {
    var prev = {};
    prevItems.forEach(function (it) {
      var k = resolveKey(it);
      if (!k) return;
      if (!prev[k] || (it.discount || 0) > (prev[k].discount || 0)) prev[k] = it;
    });
    var now = {};
    newItems.forEach(function (it) {
      var k = resolveKey(it);
      if (!k) return;
      if (!now[k] || (it.discount || 0) > (now[k].discount || 0)) now[k] = it;
    });
    var down = [];
    var up = [];
    var removed = [];
    var added = [];
    Object.keys(now).forEach(function (k) {
      var n = now[k];
      var p = prev[k];
      if (!p) { added.push({ name: n.name, discount: n.discount }); return; }
      var pd = p.discount === null || p.discount === undefined ? null : p.discount;
      var nd = n.discount === null || n.discount === undefined ? null : n.discount;
      if (pd !== null && nd !== null && nd < pd) down.push({ name: n.name, from: pd, to: nd });
      else if (pd !== null && nd !== null && nd > pd) up.push({ name: n.name, from: pd, to: nd });
    });
    Object.keys(prev).forEach(function (k) {
      if (!now[k]) removed.push({ name: prev[k].name, discount: prev[k].discount });
    });
    down.sort(function (a, b) { return (a.to - a.from) - (b.to - b.from); });
    up.sort(function (a, b) { return (b.to - b.from) - (a.to - a.from); });
    return { down: down, up: up, removed: removed, added: added };
  }

  function showDiff(wh) {
    var d = wh && wh.diff;
    if (!d) { toast('مفيش تغييرات محفوظة للشيت ده', true); return; }
    var html = '<div class="sheet-card" role="dialog" aria-modal="true">' +
      '<div class="sheet-head"><div class="sheet-title">تغيّر الخصم عن الشيت اللي قبله</div>' +
      '<button class="sheet-close" data-close>تمام</button></div>' +
      '<p class="muted small">مقارنة مع ' + esc(d.prevName || 'الشيت السابق') + ' · ' + esc(fmtDate(d.prevDate)) + '</p>';

    function list(title, arr, cls, line) {
      if (!arr || !arr.length) return '';
      var h = '<div class="diff-block ' + cls + '"><b>' + esc(title) + ' (' + fmtInt(arr.length) + ')</b>';
      arr.slice(0, 15).forEach(function (x) { h += '<div class="diff-line">' + line(x) + '</div>'; });
      if (arr.length > 15) h += '<div class="diff-line muted">و' + fmtInt(arr.length - 15) + ' غيرهم…</div>';
      return h + '</div>';
    }

    html += list('خصم نزل', d.down, 'dn', function (x) {
      return esc(x.name) + ' — من <b>' + esc(fmtPct(x.from)) + '</b> لـ <b>' + esc(fmtPct(x.to)) + '</b>';
    });
    html += list('خصم زاد', d.up, 'up', function (x) {
      return esc(x.name) + ' — من ' + esc(fmtPct(x.from)) + ' لـ <b>' + esc(fmtPct(x.to)) + '</b>';
    });
    html += list('اتشال من الشيت', d.removed, 'rm', function (x) {
      return esc(x.name) + ' — كان ' + esc(fmtPct(x.discount));
    });
    html += list('جديد في الشيت', d.added, 'ad', function (x) {
      return esc(x.name) + ' — ' + esc(fmtPct(x.discount));
    });
    if (!d.down.length && !d.up.length && !d.removed.length && !d.added.length) {
      html += '<p>مفيش أي تغيير في الخصومات بين الشيتين.</p>';
    }
    html += '<button class="btn soft small" data-close>اقفل</button></div>';

    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.innerHTML = html;
    modalRoot.appendChild(wrap);
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.hasAttribute('data-close')) {
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      }
    });
  }

  /* بيدور على الشيت المحفوظ اللي قبله بنفس اسم المخزن */
  function previousSheetFor(name, exceptId) {
    var norm = P.normalize(name);
    return DB.listWarehouses().then(function (list) {
      var cands = list.filter(function (w) {
        return w.status !== 'draft' && !w.__broken && w.id !== exceptId && P.normalize(w.name) === norm;
      });
      cands.sort(function (a, b) { return (b.savedAt || b.createdAt) - (a.savedAt || a.createdAt); });
      return cands[0] || null;
    });
  }

  /* ---------- شارة النسخة + زرار التحديث ----------
     V.329: الاتنين اتشالوا من الواجهة الرئيسية، وبقوا جوه شاشة الإعدادات.
     العنصرين بيفضلوا في الصفحة (عشان كل الأسلاك القديمة شغالة)، وبننقلهم
     جوه كارت الإعدادات وقت الفتح ونرجّعهم بره لما نسيب الشاشة. */
  var lastRefresh = { mode: 'ok', ver: '' };

  function parkAppInfo() {
    var els = [document.getElementById('vbadge'), document.getElementById('vrefresh')];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el) continue;
      el.classList.remove('in-settings');
      el.classList.add('park');
      if (el.parentNode !== document.body) document.body.appendChild(el);
    }
  }

  function mountAppInfo() {
    var slot = document.getElementById('set-app-slot');
    if (!slot) return;
    var b = document.getElementById('vbadge');
    var r = document.getElementById('vrefresh');
    if (b) { b.classList.remove('park'); b.classList.add('in-settings'); slot.appendChild(b); }
    if (r) { r.classList.remove('park'); r.classList.add('in-settings'); slot.appendChild(r); }
    paintBadge();
    paintRefresh(lastRefresh.mode, lastRefresh.ver);
  }

  /* ---------- شارة النسخة + زرار التحديث ---------- */
  function paintBadge() {
    vbadge.textContent = 'V.' + totalEdits();
    vbadge.title = 'إجمالي التعديلات على الأداة: ' + totalEdits();
  }

  /* مقارنة أرقام النسخ: «2.10.0» أكبر من «2.9.0» (مش مقارنة نص) */
  function versionParts(v) {
    return String(v || '').split(/[^0-9]+/).filter(function (x) { return x !== ''; }).map(Number);
  }
  function versionNewer(remote, local) {
    var a = versionParts(remote), b = versionParts(local);
    for (var i = 0; i < Math.max(a.length, b.length); i++) {
      var x = a[i] || 0, y = b[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }

  /* على الموبايل (APK) التطبيق شغال من ملفاته المحلية، فأي fetch نسبي بيرجع النسخة القديمة اللي جوه الـAPK.
     فحص التحديث لازم يضرب السيرفر الحقيقي بالعنوان الكامل، وإلا يقول «محدَّث» وهو متأخر. */
  var REMOTE_BASE = 'https://zeadadel830.github.io/warehouse-v2/';
  function remoteUrl(name) { return (isNativeApp() ? REMOTE_BASE : '') + name; }

  /* حالة زرار التحديث: أخضر = مفيش تحديث · أحمر = فيه تحديث · برتقالي = بيرفع التحديث · رمادي = مش متأكد */
  function paintRefresh(mode, ver) {
    lastRefresh.mode = mode;
    lastRefresh.ver = ver || '';
    if (!vrefresh) return;
    vrefresh.classList.toggle('red', mode === 'new');
    /* V.340: نقطة حمرا جنب ترس الإعدادات لما فيه تحديث جديد */
    var gear = document.getElementById('set-btn');
    if (gear) gear.classList.toggle('has-update', mode === 'new');
    vrefresh.classList.toggle('busy', mode === 'busy');
    vrefresh.classList.toggle('unknown', mode === 'unknown');
    var t = document.getElementById('vrefresh-txt');
    if (t) t.textContent = mode === 'busy' ? 'جاري رفع التحديث…' : (mode === 'new' ? 'يوجد تحديث جديد' : (mode === 'unknown' ? 'مش متأكد' : 'محدَّث'));
    vrefresh.title = mode === 'busy' ? 'بيجيب النسخة الجديدة…'
      : (mode === 'new' ? ('فيه تحديث ' + (ver || '') + ' — اضغط للتحديث')
      : (mode === 'unknown' ? 'مش قادر أتأكد من آخر نسخة — اضغط للمحاولة' : ('محدَّث — النسخة v' + APP_VERSION + ')')));
  }

  function checkVersion() {
    /* بنجيب رقم النسخة الحقيقي من السيرفر من غير كاش، وبنيقارن باللي شغال على الجهاز */
    fetch(remoteUrl('version.json') + '?_=' + Date.now(), { cache: 'no-store', mode: 'cors' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || (!v.version && typeof v.edits !== 'number')) {
          if (vrefresh && !vrefresh.classList.contains('busy')) paintRefresh('unknown');
          return;
        }
        if (vrefresh.classList.contains('busy')) return;
        /* المقارنة بعدد تعديلات الموقع نفسه — مش برقم نسخة الـAPK */
        var newer = (typeof v.edits === 'number') ? (v.edits > APP_EDITS) : versionNewer(v.version, APP_VERSION);
        paintRefresh(newer ? 'new' : 'ok', (typeof v.edits === 'number') ? ('V.' + (V1_EDITS + v.edits)) : v.version);
      })
      .catch(function () { if (vrefresh && !vrefresh.classList.contains('busy')) paintRefresh('unknown'); });
  }

  /* جوه تطبيق الأندرويد بس (Capacitor) — على الويب مفيش تنزيل ملفات */
  function isNativeApp() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }
  /* جوّه الـAPK اللي بيحمّل ملفاته من جوّاه (مش من السيرفر) */
  function isBundledNative() {
    return isNativeApp() && !/^https?:/i.test(String(location.protocol || ''));
  }

  vrefresh.addEventListener('click', function () {
    if (vrefresh.classList.contains('busy')) return;
    /* الزرار بيعمل التحديث بنفسه مهما كانت حالته: يلغي الـservice worker،
       يمسح الكاش، يجيب الملفات من السيرفر، ويعيد التحميل برابط فيه كسر كاش.
       صفر خطوات على المستخدم — مفيش «امسح الكاش» ولا «اقفل وافتح». */
    paintRefresh('busy');
    toast('بيجيب آخر نسخة…');
    if (isBundledNative()) {
      /* التطبيق شايل ملفاته جوّاه: تحديث الويب مستحيل من غير APK جديد.
         مصدر الحقيقة هنا update.json (نسخة الـAPK) — مش version.json. */
      var vt = document.getElementById('vrefresh-txt');
      if (vt) vt.textContent = 'بيدوّر على تحديث…';
      var nat = (window.NativeUpdate && typeof window.NativeUpdate.install === 'function') ? window.NativeUpdate : null;
      var inst = (nat && typeof nat.appVersion === 'function') ? String(nat.appVersion()) : null;
      fetch(remoteUrl('update.json') + '?_=' + Date.now(), { cache: 'no-store', mode: 'cors' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (u) {
          if (!u || !u.apkUrl) {
            paintRefresh('unknown');
            toast('مش لاقي رابط النسخة الجديدة. جرّب تاني.', true);
            return;
          }
          var v = u.version || '';
          if (inst && !versionNewer(v, inst)) {
            /* نسخة الـAPK على الجهاز هي الأحدث: نعيد فحص الموقع ونقول الحقيقة */
            return fetch(remoteUrl('version.json') + '?_=' + Date.now(), { cache: 'no-store', mode: 'cors' })
              .then(function (r) { return r.ok ? r.json() : null; })
              .then(function (j) {
                if (j && typeof j.edits === 'number' && j.edits > APP_EDITS) {
                  paintRefresh('unknown');
                  toast('فيه تحديث على الموقع لسه ماتبناش في نسخة جديدة — هجهزه.', true);
                } else {
                  paintRefresh('ok');
                  toast('انت على آخر نسخة (v' + inst + ')');
                }
              });
          }
          if (nat) {
            try {
              if (typeof nat.canInstall === 'function' && !nat.canInstall()) {
                toast('اسمح للتطبيق إنه يثبّت تطبيقات، وبعدين اضغط تحديث تاني', true);
                if (nat.requestPermission) nat.requestPermission();
                return;
              }
              nat.install(u.apkUrl, v, u.sha256 || '', u.size || 0);
              toast('بنزّل النسخة ' + v + '…');
              watchDownload(nat, v);
              return;
            } catch (e) { /* نكمل بالطريقة العادية */ }
          }
          window.location.href = u.apkUrl;
        })
        .catch(function () {
          paintRefresh('unknown');
          toast('مش قادر أوصل للتحديث — اتأكد من النت', true);
        });
      return;
    }
    hardReload();
  });

  /* متابعة تنزيل التحديث جوه الـAPK: نسبة التنزيل، التحقق، والانقطاع */
  function watchDownload(nat, ver) {
    var ticks = 0;
    var iv = setInterval(function () {
      ticks++;
      var p = null;
      try { p = JSON.parse(nat.progress()); } catch (e) { p = null; }
      if (!p) { if (ticks > 5) clearInterval(iv); return; }
      var t = document.getElementById('vrefresh-txt');
      if (p.state === 'downloading') {
        var pct = (p.total > 0) ? Math.min(99, Math.round(p.bytes * 100 / p.total)) : 0;
        if (t) t.textContent = pct > 0 ? ('بنزّل ' + pct + '%') : 'بنزّل…';
      } else if (p.state === 'verifying') {
        if (t) t.textContent = 'بنتحقق من الملف…';
      } else if (p.state === 'ready') {
        clearInterval(iv);
        if (t) t.textContent = 'افتح التثبيت';
        toast('الملف سليم — شاشة التثبيت هتفتح');
      } else if (p.state === 'failed') {
        clearInterval(iv);
        paintRefresh('unknown');
        var why = p.error === 'hash' ? 'الملف المنزّل مش مطابق للبصمة فاترفض'
          : (p.error === 'size' ? 'حجم الملف المنزّل مش مطابق فاترفض' : 'التنزيل اتقطع');
        toast(why + ' — جرّب تاني.', true);
      } else if (ticks > 900) {
        clearInterval(iv);
      }
    }, 800);
  }

  /* رسالة مرة واحدة بعد ما التطبيق يتحدّث فعليًا */
  function announceUpdate() {
    try {
      if (!isNativeApp() || !window.NativeUpdate || typeof window.NativeUpdate.appVersion !== 'function') return;
      var cur = String(window.NativeUpdate.appVersion() || '');
      var seen = '';
      try { seen = localStorage.getItem('wh_seen_apk_ver') || ''; } catch (e) { seen = ''; }
      if (!seen) { try { localStorage.setItem('wh_seen_apk_ver', cur); } catch (e2) { void e2; } return; }
      if (cur && cur !== seen) {
        try { localStorage.setItem('wh_seen_apk_ver', cur); } catch (e3) { void e3; }
        setTimeout(function () { toast('اتحدّثت للنسخة ' + cur); }, 1200);
      }
    } catch (e) { void 0; }
  }

  /* تحديث كامل من غير أي تدخل: كسر كاش + إلغاء SW + مسح الكاش + إعادة تحميل */
  function hardReload() {
    var files = ['index.html', 'styles.css', 'app.js', 'db.js', 'parse.js', 'sync.js', 'version.json'];
    var jobs = files.map(function (u) {
      return fetch(u + '?_=' + Date.now(), { cache: 'reload' }).catch(function () { return null; });
    });
    var swClear = Promise.resolve();
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      swClear = navigator.serviceWorker.getRegistrations().then(function (rs) {
        return Promise.all(rs.map(function (r) { return r.unregister(); }));
      }).catch(function () { return null; });
    }
    var cacheClear = Promise.resolve();
    if (window.caches && caches.keys) {
      cacheClear = caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      }).catch(function () { return null; });
    }
    return Promise.all([Promise.all(jobs), swClear, cacheClear]).then(function () {
      location.replace(location.pathname + '?v=' + Date.now());
    }).catch(function () {
      paintRefresh('unknown');
      toast('التحديث مكمّلش. جرّب تاني.', true);
    });
  }

  /* كل ما التطبيق يرجع للشاشة، نتأكد من النسخة تاني */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && vrefresh && !vrefresh.classList.contains('busy')) checkVersion();
  });

  /* ---------- أخطاء عامة ---------- */
  window.addEventListener('error', function (ev) {
    if (Date.now() - state.lastErrorAt < 1500) return;
    reportFailure('خطأ في الصفحة', ev.error || new Error(ev.message || 'خطأ غير معروف'));
  });
  window.addEventListener('unhandledrejection', function (ev) {
    if (Date.now() - state.lastErrorAt < 1500) return;
    reportFailure('خطأ غير متوقع', ev.reason || new Error('وعد فشل من غير سبب'));
  });

  /* ---------- بدء ---------- */
  /* بيندا من المزامنة لما يتغيّر الحساب: بنعيد تحميل المخازن ونرجع للرئيسية */
  window.WHAppReload = function () {
    state.searchCorpus = null;
    state.bridgeIndex = null;
    state.bridgeIndexLen = 0;
    state.searchCorpusLoading = null;
    state.warehouses = [];
    DB.listWarehouses().then(function (list) {
      state.warehouses = list;
      var s = DB.state();
      state.db = { readOnly: s.readOnly, reason: s.reason, schema: s.schemaVersion };
      go('home');
    }).catch(function () { go('home'); });
  };

  function init() {
    paintBadge();
    paintRefresh('ok');
    announceUpdate();
    recentMigrate();
    checkVersion();
    setInterval(checkVersion, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) checkVersion();
    });

    DB.open().then(function () {
      var s = DB.state();
      state.db = { readOnly: s.readOnly, reason: s.reason, schema: s.schemaVersion };
      if (s.readOnly) {
        showError('الحفظ مقفول على البيانات دي', 'التخزين في وضع القراءة فقط — البيانات محفوظة زي ما هي، بس مش هتتعدّل لحد ما تتظبط.', '');
      }
      return DB.listWarehouses();
    }).then(function (list) {
      state.warehouses = list;
      return Promise.all([loadDict(), DB.metaGet('cart_v1'), DB.metaGet('pins_v1')]);
    }).then(function (res) {
      state.cart = Array.isArray(res[1]) ? res[1] : [];
      state.compare.pins = (res[2] && typeof res[2] === 'object') ? res[2] : {};
      go('home');
    }).catch(function (e) {
      reportFailure('فتح التخزين', e);
      go('home');
    });
  }

  /* نقطة تحديث من المزامنة: الشاشات اللي بتقرا من التخزين تترسم تاني بعد أي تنزيل */
  window.WHRefresh = function () {
    if (state.view === 'warehouses' || state.view === 'home') {
      DB.listWarehouses().then(function (list) {
        state.warehouses = list;
        go(state.view);
      }).catch(function (e) { reportFailure('تحديث الشاشة', e); });
    }
  };

  init();
})();
