/* واجهة التطبيق — كود عادي، من غير أي باكدج أو بناء. */
(function () {
  'use strict';

  var P = window.WHParse;
  var DB = window.WHDB;

  var APP_VERSION = '2.0.5';
  var APP_EDITS = 8;
  var PAGE_SIZE = 40;        // عدد الصفوف اللي بتترسم في المرة
  var COMPARE_PAGE = 30;     // عدد أصناف المقارنة اللي بتترسم في المرة
  var COMPARE_CAP = 1500;    // أقصى عدد صفوف بتتقري للمقارنة الواحدة

  var state = {
    view: 'home',
    warehouses: [],
    db: { readOnly: false, reason: '', schema: null },
    review: { wid: null, wh: null, tab: 'review', counts: { all: 0, review: 0 }, fromSeq: 0, busy: false, done: false, loading: false },
    compare: { q: '', groups: [], shown: 0, cols: [], ids: 0 },
    file: null,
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

  /* ---------- تنبيهات وأخطاء ---------- */
  var toastTimer = null;
  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = 'toast' + (bad ? ' bad' : '');
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 3200);
  }

  function showError(title, message, detail) {
    state.lastErrorAt = Date.now();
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
    var msg = (err && err.message) ? err.message : 'حصل خطأ مش معروف.';
    var detail = (err && err.detail) ? err.detail : (err && err.stack ? String(err.stack).split('\n').slice(0, 4).join('\n') : String(err));
    showError('فشل: ' + where, msg, detail);
  }

  function confirmDialog(title, text, yesLabel, noLabel) {
    return new Promise(function (resolve) {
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
  function showBusy(text) {
    var wrap = document.createElement('div');
    wrap.className = 'sheet';
    wrap.id = 'busy';
    wrap.innerHTML =
      '<div class="sheet-card">' +
      '<div class="sheet-title">لحظة…</div>' +
      '<p id="busy-text">' + esc(text || '') + '</p>' +
      '<div class="progress"><i id="busy-bar" style="width:6%"></i></div>' +
      '</div>';
    modalRoot.appendChild(wrap);
  }
  function setBusyStage(text, pct) {
    var t = document.getElementById('busy-text');
    var b = document.getElementById('busy-bar');
    if (t && text) t.textContent = text;
    if (b && typeof pct === 'number') b.style.width = Math.max(6, Math.min(100, pct)) + '%';
  }
  function hideBusy() {
    var b = document.getElementById('busy');
    if (b && b.parentNode) b.parentNode.removeChild(b);
  }

  /* ---------- التنقل ---------- */
  function go(view, opts) {
    opts = opts || {};
    state.view = view;
    homeBtn.hidden = (view === 'home');
    main.innerHTML = '';
    if (view === 'home') return renderHome();
    if (view === 'upload') return renderUpload();
    if (view === 'review') return renderReview(opts.wid);
    if (view === 'compare') return renderCompare();
    if (view === 'warehouses') return renderWarehouses();
    return renderHome();
  }
  homeBtn.addEventListener('click', function () { go('home'); });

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
      '<h1>خصومات المخازن</h1>' +
      '<p class="sub">ارفع شيت المخزن، راجع القراءة قبل الحفظ، واسأل عن أي صنف يطلعلك خصمه في كل المخازن.</p>' +
      '<button class="card big" data-go="upload">' +
      '<span class="icon">' + ICON_UPLOAD + '</span>' +
      '<h2>ارفع شيت مخزن</h2>' +
      '<p>Excel · CSV · JSON — كل شيت بيتسجل بمخزنه.</p></button>' +
      '<button class="card big" data-go="compare">' +
      '<span class="icon">' + ICON_SEARCH + '</span>' +
      '<h2>خصم صنف</h2>' +
      '<p>اكتب اسم الصنف، تشوف خصمه في كل المخازن.</p></button>' +
      '<button class="card big" data-go="warehouses">' +
      '<span class="icon">' + ICON_BOX + '</span>' +
      '<h2>المخازن المحفوظة</h2>' +
      '<p id="home-counts">…</p></button>' +
      '<p class="foot">كل حاجة بتتحصل جوه المتصفح على الجهاز ده. مفيش ملفات بتترفع على سيرفر، والمخازن اللي ترفعها بتفضل عندك انت بس.</p>';

    main.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });

    DB.listWarehouses().then(function (list) {
      state.warehouses = list;
      var saved = list.filter(function (w) { return w.status !== 'draft' && !w.__broken; });
      var items = saved.reduce(function (s, w) { return s + (typeof w.rowCount === 'number' ? w.rowCount : 0); }, 0);
      var el = document.getElementById('home-counts');
      if (el) {
        el.textContent = saved.length
          ? (fmtInt(saved.length) + ' مخزن · ' + fmtInt(items) + ' صنف')
          : 'لسه مفيش شيتات — ابدأ برفع أول شيت.';
      }
    }).catch(function (e) { reportFailure('قراءة قائمة المخازن', e); });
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
      '<input type="file" id="file-input" accept=".xlsx,.xls,.csv,.txt,.json" />' +
      '<span class="picker-cta" id="picker-cta">اختار ملف الشيت</span>' +
      '<span class="picker-hint" id="picker-hint">Excel (xlsx أو xls) · CSV · TXT · JSON</span>' +
      '</label>' +
      '<div class="field"><span class="field-label">اسم المخزن</span>' +
      '<input class="input plain" id="wh-name" placeholder="مثال: كلاود" /></div>' +
      '<button class="btn" id="read-btn" disabled>اقرا الشيت</button>' +
      '<div class="note">الشيت بيتقري ويتراجع قبل الحفظ. لو نفس الشيت اترفع قبل كده، التطبيق هيسألك تحبه ترفعه تاني ولا لأ.</div>';

    var input = document.getElementById('file-input');
    var picker = document.getElementById('picker');
    var nameInput = document.getElementById('wh-name');
    var readBtn = document.getElementById('read-btn');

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
      runImport(f, name).catch(function (e) {
        hideBusy();
        readBtn.disabled = false;
        reportFailure('قراءة الشيت', e);
      });
    });
  }

  function runImport(file, whName) {
    var t0 = performance.now();
    showBusy('بيقرا الملف…');
    return P.readFile(file, function (stage) { setBusyStage(stage, 12); })
      .then(function (res) {
        setBusyStage('بيقرا الصفوف ويتأكد من الخصم والسعر…', 30);
        return raf().then(function () {
          var built = P.buildItems(res.rows);
          if (!built.items.length) {
            var err = new Error('مفيش أصناف اتقريت من الملف. اتأكد إن الشيت فيه عمود بأسماء الأصناف وعمود خصم.');
            err.detail = 'rows=' + (res.rows ? res.rows.length : 0) + ' headerFound=' + built.headerFound;
            throw err;
          }
          var readMs = Math.round(performance.now() - t0);
          return P.contentHash(built.items).then(function (hash) {
            return DB.findByHash(hash).then(function (dup) {
              if (!dup) return { ok: true };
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
              return saveDraft(whName, file, built, hash, readMs);
            });
          });
        });
      });
  }

  function saveDraft(whName, file, built, hash, readMs) {
    var wh = {
      id: uid(),
      name: whName,
      fileName: file.name,
      format: P.detectFormat(file.name),
      hash: hash,
      createdAt: Date.now(),
      status: 'draft',
      rowCount: built.items.length,
      reviewCount: built.flagged,
      readMs: readMs,
      headerFound: built.headerFound
    };
    var t0 = performance.now();
    return DB.importItems(wh.id, built.items, function (done, total) {
      setBusyStage('بيحفظ ' + fmtInt(done) + ' من ' + fmtInt(total) + ' صنف…', 45 + (done / total) * 50);
    }).then(function () {
      wh.writeMs = Math.round(performance.now() - t0);
      return DB.putWarehouse(wh);
    }).then(function () {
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
        paintReview();
      });
    }).catch(function (e) {
      reportFailure('فتح الشيت', e);
      go('home');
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
      '<div class="rv-list" id="rv-list"></div>' +
      '<div class="sentinel" id="sentinel"></div>' +
      '<div class="loading-line" id="load-line"></div>' +
      '<button class="btn soft small" id="more-btn" hidden>زوّد صفوف</button>' +
      '<button class="btn save-bar" id="save-btn">' + (isDraft ? 'حفظ الشيت' : 'تم الحفظ — ارجع للمخازن') + '</button>';

    var note = document.getElementById('read-note');
    if (state.lastImport) {
      note.textContent = 'اتقري في ' + fmtMs(state.lastImport.readMs) + ' · اتحفظ في ' + fmtMs(state.lastImport.writeMs) +
        ' · بيترسم ' + PAGE_SIZE + ' صف كل مرة وانت بتنزل.';
    } else {
      note.textContent = 'بيترسم ' + PAGE_SIZE + ' صف كل مرة وانت بتنزل — الباقي بيتقري من التخزين وقت الحاجة.';
    }

    main.querySelectorAll('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
    });

    document.getElementById('save-btn').addEventListener('click', function () {
      if (isDraft) saveWarehouse(); else go('warehouses');
    });

    document.getElementById('more-btn').addEventListener('click', function () { loadMore(false); });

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
          if (line) line.textContent = 'خلصت الصفوف (' + fmtInt(r.fromSeq) + ' صف).';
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

  function buildRow(it) {
    var div = document.createElement('div');
    div.className = 'rv-row' + (it.needsReview ? ' bad' : '');
    div.setAttribute('data-id', String(it.id));
    div.innerHTML =
      '<div class="rv-i">' + (it.seq + 1) + '</div>' +
      '<div class="rv-main">' +
      '<div class="rv-name">' + esc(it.name || '—') + '</div>' +
      '<div class="rv-meta">خصم <b>' + esc(fmtPct(it.discount)) + '</b> · سعر ' + esc(fmtPrice(it.price)) + '</div>' +
      (it.flag ? '<div class="rv-flag">' + esc(it.flag) + '</div>' : '') +
      '</div>' +
      '<button class="link" data-edit>تعديل</button>';
    div.querySelector('[data-edit]').addEventListener('click', function () { openItemEditor(it); });
    return div;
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
      var f = computeFlag(name, disc, price);
      var updated = {
        id: it.id, wid: it.wid, seq: it.seq, name: name, price: price, discount: disc,
        oldPrice: it.oldPrice, oldDiscount: it.oldDiscount,
        needsReview: f.needsReview, flag: f.flag
      };
      DB.updateItem(updated).then(function () {
        close();
        it.name = name; it.price = price; it.discount = disc; it.needsReview = f.needsReview; it.flag = f.flag;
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
        return DB.putWarehouse(r.wh).then(function () {
          if (navigator.storage && navigator.storage.persist) {
            navigator.storage.persist().catch(function () { return false; });
          }
          hideBusy();
          toast('اتحفظ الشيت: ' + fmtInt(all) + ' صنف');
          go('warehouses');
        });
      });
    }).catch(function (e) {
      hideBusy();
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ الشيت'; }
      reportFailure('حفظ الشيت', e);
    });
  }

  /* ---------- المخازن المحفوظة ---------- */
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
    var html = dbBanner() + '<h1>المخازن المحفوظة</h1>' +
      '<div class="facts"><div class="fact hi"><span class="k">مخازن</span><span class="v">' + fmtInt(saved.length) + '</span></div>' +
      '<div class="fact"><span class="k">أصناف</span><span class="v">' + fmtInt(items) + '</span></div></div>';

      if (!list.length) {
        html += '<div class="empty">لسه مفيش شيتات محفوظة.<br/>ارفع أول شيت وابدأ.</div>';
      } else {
        html += '<div class="rows">';
        if (drafts.length) {
          html += '<h3>مسودات لسه متحفظتش</h3>';
          drafts.forEach(function (w) {
            html += '<div class="row"><div class="row-main">' +
              '<span class="row-store">' + esc(w.name) + '</span>' +
              '<span class="row-file">مسودة · ' + fmtInt(w.rowCount) + ' صنف · ' + esc(w.fileName || '') + '</span>' +
              '</div><div class="row-side">' +
              '<button class="btn soft small" data-open="' + esc(w.id) + '">كمّل المراجعة</button>' +
              '<button class="link" data-del="' + esc(w.id) + '">امسح</button></div></div>';
          });
        }
        allSaved.forEach(function (w) {
          if (w.__broken) {
            html += '<div class="row"><div class="row-main">' +
              '<span class="row-store">' + esc(w.name || 'سجل من غير اسم') + '</span>' +
              '<span class="row-file" style="color:#a4483c">مش مقروء: ' + esc(w.__broken) + ' — مش هنكتب فوقه</span>' +
              '</div><div class="row-side">' +
              '<button class="link" data-del="' + esc(w.id) + '">امسح</button></div></div>';
            return;
          }
          html += '<div class="row"><div class="row-main">' +
            '<span class="row-store">' + esc(w.name) + '</span>' +
            '<span class="row-file">' + fmtInt(w.rowCount) + ' صنف · ' + fmtDate(w.savedAt || w.createdAt) +
            (w.reviewCount ? ' · ' + fmtInt(w.reviewCount) + ' محتاج مراجعة' : '') + '</span>' +
            '</div><div class="row-side">' +
            '<button class="btn soft small" data-open="' + esc(w.id) + '">افتح</button>' +
            '<button class="link" data-del="' + esc(w.id) + '">امسح</button></div></div>';
        });
        html += '</div>';
      }
      html += '<button class="btn" id="new-upload">ارفع شيت جديد</button>';
      html += '<div class="note" id="storage-note"></div>';
      main.innerHTML = html;

      main.querySelectorAll('[data-open]').forEach(function (b) {
        b.addEventListener('click', function () { go('review', { wid: b.getAttribute('data-open') }); });
      });
      main.querySelectorAll('[data-del]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-del');
          var w = list.filter(function (x) { return x.id === id; })[0];
          confirmDialog('تمسح شيت «' + (w ? w.name : '') + '»؟', 'هيتشال من التخزين على الجهاز نهائي.', 'امسح', 'بلاش')
            .then(function (yes) {
              if (!yes) return;
              DB.deleteWarehouse(id).then(function () {
                toast('اتمسح الشيت');
                renderWarehouses();
              }).catch(function (e) { reportFailure('مسح الشيت', e); });
            });
        });
      });
      document.getElementById('new-upload').addEventListener('click', function () { go('upload'); });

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

  /* ---------- المقارنة ---------- */
  function renderCompare() {
    setTopChip('');
    main.innerHTML =
      '<h1>خصم صنف</h1>' +
      '<p class="sub">اكتب اسم الصنف — بيظهر خصمه في كل مخزن، وأعلى خصم بيتعلّم لوحده.</p>' +
      '<div class="searchbox">' + ICON_SEARCH +
      '<input id="q" type="search" placeholder="مثال: بروفين شراب" autocomplete="off" /></div>' +
      '<div id="cmp-body"></div>' +
      '<div id="cmp-summary" class="muted small"></div>';

    var input = document.getElementById('q');
    var run = debounce(function () { doCompare(input.value); }, 200);
    input.addEventListener('input', run);
    input.focus();
    document.getElementById('cmp-body').innerHTML = '<div class="empty">اكتب حرفين على الأقل من اسم الصنف.</div>';
  }

  function queryTokens(q) {
    var norm = P.normalize(q);
    if (!norm) return [];
    var parts = norm.split(' ').filter(function (s) { return s.length > 0; });
    if (!parts.length) return [];
    if (parts.length > 1 && parts.every(function (p) { return p.length === 1; })) {
      return [parts.join('')]; // حروف متفرقة: "ب ر و"
    }
    return parts;
  }

  function doCompare(q) {
    var tokens = queryTokens(q);
    var summary = document.getElementById('cmp-summary');
    var body = document.getElementById('cmp-body');
    if (!body) return;
    if (!tokens.length) {
      body.innerHTML = '<div class="empty">اكتب حرفين على الأقل من اسم الصنف.</div>';
      summary.textContent = '';
      return;
    }
    summary.textContent = 'بيدور…';
    state.compare.rawQuery = q;
    DB.searchIds(tokens, 4000).then(function (ids) {
      if (!ids.length) {
        summary.textContent = '';
        body.innerHTML = '<div class="empty">مفيش صنف بالاسم ده في الشيتات المحفوظة.<br/>جرب كلمة أقصر، أو اسم تاني للصنف.</div>';
        return;
      }
      var capped = ids.slice(0, COMPARE_CAP);
      return Promise.all([DB.getItems(capped), DB.listWarehouses()]).then(function (res) {
        state.warehouses = res[1];
        paintCompare(res[0], tokens, ids.length);
      });
    }).catch(function (e) {
      reportFailure('البحث في الأصناف', e);
    });
  }

  function paintCompare(items, tokens, totalIds) {
    var summary = document.getElementById('cmp-summary');
    var body = document.getElementById('cmp-body');
    if (!body) return;

    var whById = {};
    state.warehouses.forEach(function (w) { whById[w.id] = w; });

    var groups = {};
    items.forEach(function (it) {
      // المفتاح من غير مسافات: «بروفين 1 جم» و«بروفين 1جم» يبقوا نفس الصنف
      var key = groupKeyOf(it.name);
      if (!key) return;
      if (!groups[key]) groups[key] = { key: key, name: it.name, byWh: {} };
      var g = groups[key];
      var cur = g.byWh[it.wid];
      // لو نفس الصنف مكرر في نفس المخزن، بناخد أعلى خصم
      var d = it.discount === null || it.discount === undefined ? -1 : it.discount;
      if (!cur || d > (cur.discount === null || cur.discount === undefined ? -1 : cur.discount)) {
        g.byWh[it.wid] = it;
      }
    });

    var list = Object.keys(groups).map(function (k) { return groups[k]; });
    list.forEach(function (g) {
      g.whCount = Object.keys(g.byWh).length;
      g.best = -1;
      Object.keys(g.byWh).forEach(function (wid) {
        var d = g.byWh[wid].discount;
        if (d !== null && d !== undefined && d > g.best) g.best = d;
      });
    });
    list.sort(function (a, b) {
      if (b.whCount !== a.whCount) return b.whCount - a.whCount;
      return String(a.name).localeCompare(String(b.name), 'ar');
    });

    var cols = {};
    list.forEach(function (g) { Object.keys(g.byWh).forEach(function (wid) { cols[wid] = 1; }); });
    var colIds = Object.keys(cols).sort(function (a, b) {
      var an = whById[a] ? whById[a].name : '';
      var bn = whById[b] ? whById[b].name : '';
      return String(an).localeCompare(String(bn), 'ar');
    });

    state.compare.groups = list;
    state.compare.cols = colIds;
    state.compare.shown = 0;

    summary.textContent = 'لقيت ' + fmtInt(list.length) + ' صنف' + (colIds.length ? ' في ' + fmtInt(colIds.length) + ' مخزن' : '') +
      (totalIds > COMPARE_CAP ? ' · النتايج كتير، قرّب الاسم أكتر.' : '') + namesLine(list);

    if (!colIds.length) {
      body.innerHTML = '<div class="empty">الصنف موجود، بس مفيش مخزن محفوظ فيه خصمه.</div>';
      return;
    }

    var head = '<tr><th class="mx-label">الصنف</th>' + colIds.map(function (wid) {
      return '<th class="mx-store">' + esc(whById[wid] ? whById[wid].name : 'مخزن') + '</th>';
    }).join('') + '</tr>';

    body.innerHTML =
      '<div class="mx-wrap"><table class="mx"><thead>' + head + '</thead><tbody id="mx-body"></tbody></table></div>' +
      '<div class="sentinel" id="cmp-sentinel"></div>' +
      '<button class="btn soft small" id="cmp-more" hidden>زوّد أصناف</button>';

    paintCompareRows(COMPARE_PAGE);
    var moreBtn = document.getElementById('cmp-more');
    moreBtn.addEventListener('click', function () { paintCompareRows(COMPARE_PAGE); });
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

  /* مفتاح التجميع: الجزء العربي قبل الاسم العلمي، من غير مسافات.
     «بروفين 1 جم أقراص» و«بروفين 1جم أقراص - Brufen 1g Tab» يبقوا نفس الصنف. */
  function groupKeyOf(name) {
    var base = String(name || '').split(/\s+[-–—|/]\s+/)[0];
    return P.normalize(base).replace(/ /g, '');
  }

  function paintCompareRows(n) {
    var tbody = document.getElementById('mx-body');
    if (!tbody) return;
    var rawQuery = state.compare.rawQuery || '';
    var list = state.compare.groups;
    var colIds = state.compare.cols;
    var from = state.compare.shown;
    var to = Math.min(list.length, from + n);
    var html = '';
    for (var i = from; i < to; i++) {
      var g = list[i];
      // عنوان الصف = نفس اللي المستخدم كتبه بالحرف (مش اسم من الملف)
      html += '<tr><td class="mx-label">' + esc(rawQuery || g.name) + '</td>';
      colIds.forEach(function (wid) {
        var it = g.byWh[wid];
        if (!it) { html += '<td class="mx-cell"><span class="mx-none">—</span></td>'; return; }
        var isBest = it.discount !== null && it.discount !== undefined && it.discount === g.best;
        var showName = P.normalize(it.name) !== P.normalize(rawQuery || '');
        html += '<td class="mx-cell' + (isBest ? ' best' : '') + '"><div class="mx-btn">' +
          '<span class="mx-disc">' + esc(fmtPct(it.discount)) + '</span>' +
          '<span class="mx-price">' + esc(fmtPrice(it.price)) + '</span>' +
          (showName ? '<span class="mx-old">' + esc(String(it.name).slice(0, 26)) + '</span>' : '') +
          (it.oldDiscount !== null && it.oldDiscount !== undefined ? '<span class="mx-old">قبل: ' + esc(fmtPct(it.oldDiscount)) + '</span>' : '') +
          (isBest ? '<span class="mx-badge">أعلى خصم</span>' : '') +
          '</div></td>';
      });
      html += '</tr>';
    }
    tbody.insertAdjacentHTML('beforeend', html);
    state.compare.shown = to;
    var moreBtn = document.getElementById('cmp-more');
    if (moreBtn) {
      moreBtn.hidden = to >= list.length;
      moreBtn.textContent = 'زوّد أصناف (' + fmtInt(list.length - to) + ' فاضل)';
    }
  }

  /* ---------- شارة النسخة + زرار التحديث ---------- */
  function paintBadge() {
    vbadge.textContent = 'v' + APP_VERSION + ' · ' + APP_EDITS + ' تعديلات';
    vbadge.title = 'نسخة التطبيق v' + APP_VERSION + ' — ' + APP_EDITS + ' تعديلات';
  }

  function checkVersion() {
    fetch('version.json?_=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.version) return;
        var newer = String(v.version) !== APP_VERSION;
        vrefresh.classList.toggle('red', newer);
        vrefresh.title = newer ? ('فيه تحديث ' + v.version + ' — اضغط للتحديث') : 'انت على آخر نسخة (' + APP_VERSION + ')';
      })
      .catch(function () { /* فحص التحديث مش حرج: بيسيب الزرار زي ما هو */ });
  }

  vrefresh.addEventListener('click', function () {
    if (vrefresh.classList.contains('red')) {
      // بنجبر المتصفح يجيب ملفات النسخة الجديدة من السيرفر بدل الكاش
      var files = ['index.html', 'styles.css', 'app.js', 'db.js', 'parse.js', 'version.json'];
      toast('بيجيب النسخة الجديدة…');
      Promise.all(files.map(function (u) {
        return fetch(u, { cache: 'reload' }).catch(function () { return null; });
      })).then(function () {
        location.replace(location.pathname + '?v=' + Date.now());
      });
    } else {
      toast('انت على آخر نسخة (v' + APP_VERSION + ')');
      checkVersion();
    }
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
  function init() {
    paintBadge();
    checkVersion();
    setInterval(checkVersion, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) checkVersion();
    });

    DB.open().then(function () {
      var s = DB.state();
      state.db = { readOnly: s.readOnly, reason: s.reason, schema: s.schemaVersion };
      if (s.readOnly) {
        showError('الحفظ مقفول على البيانات دي', s.reason || 'التخزين في وضع القراءة فقط.',
          'schema=' + s.schemaVersion + ' expected=' + s.expectedSchema + ' shapeOk=' + s.shapeOk);
      }
      return DB.listWarehouses();
    }).then(function (list) {
      state.warehouses = list;
      go('home');
    }).catch(function (e) {
      reportFailure('فتح التخزين', e);
      go('home');
    });
  }

  init();
})();
