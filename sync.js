/* المزامنة بين الأجهزة: تسجيل دخول بجوجل + تخزين الشيتات في Firestore على حساب المستخدم.
   - كل مخزن بيتحفظ كـdocument في users/{uid}/wh/{wid} + دفعات أصناف في ch/{n}.
   - اللي بيتغير محليًا (رفع شيت، تعديل صنف، مسح صنف، حذف مخزن) بيتزامن لوحده بعد ثانية ونص.
   - أي تغيير جاي من جهاز تاني بيتنزّل ويتكتب في IndexedDB.
   - مفيش كتابة في وضع القراءة فقط، ومفيش مسح لبيانات مش مقروءة.
   - لو المزامنة وقعت، الشريط بيقول السبب بالعربي — مفيش فشل ساكت. */

(function () {
  'use strict';

  /* إعدادات مشروع Firebase: بتتجاب من الجهاز الأول (localStorage)،
     ولو مفيش، بنستخدم مشروع زياد على دومينه هو بس.
     أي نسخة بتتفتح على دومين تاني (نسخة عميل) لازم تحط إعداداتها بنفسها —
     عشان بيانات العميل ما تروحش لمشروع زياد. */
  var BUILTIN_HOSTS = ['zeadadel830.github.io', 'localhost', '127.0.0.1'];
  var CFG_KEY = 'wh_fb_cfg_v1';
  var AUTH_REDIRECT_KEY = 'wh_auth_redirect';

  var BUILTIN_CFG = {
    apiKey: 'AIzaSyBt2CF8_x9SE5vLo4oODKZ7lQ_KAZbAQ5M',
    authDomain: 'warehouse-discounts.firebaseapp.com',
    projectId: 'warehouse-discounts',
    storageBucket: 'warehouse-discounts.firebasestorage.app',
    messagingSenderId: '849050847120',
    appId: '1:849050847120:web:51ded58cac5abbedac5515'
  };

  function readStoredCfg() {
    try {
      var raw = localStorage.getItem(CFG_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (o && o.apiKey && o.projectId && o.appId) return o;
      return null;
    } catch (e) { return null; }
  }

  /* بناخد إعدادات من نص المستخدم: JSON خام أو كود const firebaseConfig = {...} */
  function parseCfgText(txt) {
    var t = String(txt || '').trim();
    if (!t) return null;
    var m = t.match(/\{[\s\S]*\}/);
    if (!m) return null;
    var body = m[0]
      .replace(/\/\/.*$/gm, '')
      .replace(/([{,}\s])([A-Za-z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'/g, '"')
      .replace(/,\s*}/g, '}');
    try {
      var o = JSON.parse(body);
      if (o && o.apiKey && o.projectId && o.appId) return o;
    } catch (e) { void e; }
    return null;
  }

  function activeCfg() {
    var s = readStoredCfg();
    if (s) return s;
    if (BUILTIN_HOSTS.indexOf(location.hostname) !== -1) return BUILTIN_CFG;
    return null;
  }

  var CFG = activeCfg();

  /* V.301: الشيتات محلية ١٠٠٪ — مفيش رفع ولا تنزيل مخازن على السحابة خلاص.
     الترخيص لوحده اللي بيفضل على Firestore (licenses/{phone}). */
  var SHEETS_LOCAL = true;
  var CHUNK = 500;          // عدد الأصناف في كل دفعة (حد Firestore للـdocument 1 ميجا)
  var DEBOUNCE = 1500;      // مهلة تجميع التعديلات قبل الرفع
  var DB = window.WHDB;

  var S = {
    auth: null, fs: null, user: null,
    started: false, pulling: false, syncing: false,
    index: {},              // { wid: { u: وقت آخر تعديل محلي, r: وقت آخر نسخة نزلت من السحابة } }
    pending: { push: {}, del: {} },  // تغييرات مستنية دوسة المستخدم
    busy: false,
    unsub: null,
    status: 'boot',         // boot | out | busy | ok | err
    msg: '',
    lastOk: 0
  };

  function now() { return Date.now(); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function msgOf(e) {
    var m = e && (e.message || e.code) ? (e.message || e.code) : String(e || 'خطأ غير معروف');
    if (/permission-denied/i.test(m)) return 'مفيش صلاحية للكتابة في قاعدة البيانات (الصلاحيات محتاجة مراجعة).';
    if (/unavailable|network|offline|failed to get document/i.test(m)) return 'مفيش اتصال بالإنترنت دلوقتي. تعديلاتك محفوظة على الجهاز.';
    if (/auth\/popup-closed/i.test(m)) return 'نافذة الدخول اتقفلت قبل ما تكمّل.';
    if (/auth\/popup-blocked/i.test(m)) return 'المتصفح منع نافذة الدخول. جرّب تاني.';
    if (/auth\/unauthorized-domain/i.test(m)) return 'الدومين مش مسموح في إعدادات جوجل (Authorized domains).';
    if (/auth\/redirect-cancelled|cancelled-popup-request/i.test(m)) return 'الدخول اتلغى قبل ما يكمّل. جرّب تاني.';
    if (/auth\/network-request-failed/i.test(m)) return 'النت فصل أثناء الدخول. جرّب تاني.';
    if (/GIS_LOAD/i.test(m)) return 'مش قادر أحمّل صفحة دخول جوجل. اتأكد من النت وجرّب تاني.';
    if (/GIS_NO_TOKEN|access_denied/i.test(m)) return 'دخول جوجل ماتمّش. جرّب تاني واختار حسابك.';
    if (/origin_mismatch/i.test(m)) return 'إعدادات جوجل للمشروع ناقصة (الدومين مش مسجّل عند جوجل).';
    return m;
  }

  /* ---------- الشريط في أعلى الشاشة ---------- */
  function slot() { return document.getElementById('sync-slot'); }

  function paint() {
    var el = slot();
    if (!el) return;
    /* V.279: المزامنة السحابية اتشالت من الواجهة — مفيش شريط سحابة ولا حساب جوجل للعميل.
       الشريط بيظهر لصاحب الأداة بس في وضع لينك المالك (?owner=1) عشان لوحة التراخيص والتشخيص. */
    if (!OWNER_MODE) { el.innerHTML = ''; return; }
    if (!window.firebase) {
      el.innerHTML = '<div class="sync-bar">' +
        '<div class="grow"><div class="sync-title"><span class="dot off"></span>المزامنة مش متاحة</div>' +
        '<div class="sync-sub err">مكتبة المزامنة محمّلتش. الشيتات بتتحفظ على الجهاز بس.</div></div></div>';
      return;
    }
    if (!CFG) {
      el.innerHTML = '<div class="sync-bar setup">' +
        '<div class="grow"><div class="sync-title"><span class="dot off"></span>لسه مربوط بمشروع Firebase</div>' +
        '<div class="sync-sub">حط إعدادات مشروعك (firebaseConfig) مرة واحدة، وبعدها كل شيتاتك بتتخزن في مشروعك انت.</div></div>' +
        '<button class="sync-btn" id="cfg-open" type="button">ربط المشروع</button></div>';
      var cb = document.getElementById('cfg-open');
      if (cb) cb.addEventListener('click', openCfgDialog);
      return;
    }
    if (S.status === 'boot') {
      el.innerHTML = '<div class="sync-bar"><div class="grow"><div class="sync-title">' +
        '<span class="dot busy"></span>بنجهّز المزامنة…</div></div></div>';
      return;
    }
    if (!S.user) {
      /* مفيش زرار جوجل للعامة:
         - صاحب الأداة: من لينك المالك (?owner=1) بس
         - عميل مفعّل ترخيصه على الجهاز: «اربط حساب جوجل للمزامنة»
         - أي حد تاني: مفيش زرار خالص */
      var licensed = false;
      try { licensed = !!licPhone(); } catch (e) { licensed = false; }
      var subTxt = 'مفيش حساب مربوط. الشيتات بتتحفظ على الجهاز ده.';
      var subCls = '';
      var btnHtml = '';
      if (S.ownerGesture) {
        subTxt = 'دخول صاحب الأداة.';
      }
      if (S.ownerGesture) {
        btnHtml += '<div class="em-form" id="em-form">' +
          '<input class="em-in" id="em-email" type="email" inputmode="email" autocomplete="username" placeholder="الإيميل" value="' + esc(OWNER_EMAIL) + '">' +
          '<input class="em-in" id="em-pass" type="password" autocomplete="current-password" placeholder="الباسورد">' +
          '<button class="sync-btn" id="em-go" type="button">دخول بالإيميل والباسورد</button>' +
          '</div>';
      }
      if (S.status === 'err' && S.msg) { subTxt = S.msg; subCls = ' err'; }
      el.innerHTML = '<div class="sync-bar">' +
        '<div class="grow"><div class="sync-title"><span class="dot off"></span>شيتاتك على الجهاز ده بس</div>' +
        '<div class="sync-sub' + subCls + '">' + esc(subTxt) + '</div></div>' +
        btnHtml +
        '</div>';
      var b = document.getElementById('sync-in');
      if (b) b.addEventListener('click', signIn);
      var eg = document.getElementById('em-go');
      var pwin = document.getElementById('em-pass');
      if (pwin) {
        if (EM_PW) pwin.value = EM_PW;
        pwin.addEventListener('input', function () { EM_PW = pwin.value; });
      }
      if (eg) eg.addEventListener('click', function () {
        var em = document.getElementById('em-email');
        var pw = document.getElementById('em-pass');
        signInEmail(em ? em.value : '', pw ? pw.value : '');
      });
      return;
    }
    /* V.279: شريط صاحب الأداة — أدوات إدارة بس. مفيش مزامنة ولا رفع ولا تنزيل. */
    el.innerHTML = '<div class="sync-bar">' +
      '<div class="grow"><div class="sync-title"><span class="dot"></span>صاحب الأداة</div>' +
      '<div class="sync-sub">' + esc(S.user.email || '') + '</div></div>' +
      (isOwnerUser()
        ? '<button class="sync-btn ghost" id="lic-admin-btn" type="button">التراخيص</button>' : '') +
      (isOwnerEmail()
        ? '<button class="sync-btn ghost" id="diag-btn" type="button">تشخيص</button>' : '') +
      '<button class="sync-btn ghost" id="sync-out" type="button">خروج</button></div>';
    var o = document.getElementById('sync-out');
    if (o) o.addEventListener('click', signOut);
    var la = document.getElementById('lic-admin-btn');
    if (la) la.addEventListener('click', openLicAdmin);
  }

  function clock(t) {
    var d = new Date(t);
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function setStatus(st, msg) {
    S.status = st;
    if (msg !== undefined) S.msg = msg;
    if (st === 'err') {
      try { if (window.WHDiag && window.WHDiag.add) window.WHDiag.add('مزامنة/دخول', window.WHDiag.errCode(String(msg || S.msg || ''))); } catch (e) { void 0; }
    }
    if (st === 'ok') S.lastOk = now();
    paint();
  }

  /* ---------- فهرس أوقات المزامنة ---------- */
  function loadIndex() {
    return DB.metaGet('sync_index_v1').then(function (v) {
      S.index = (v && typeof v === 'object') ? v : {};
      return S.index;
    }).catch(function () { S.index = {}; return S.index; });
  }

  function loadPending() {
    return DB.metaGet('sync_pending_v1').then(function (v) {
      S.pending = (v && v.push && v.del) ? v : { push: {}, del: {} };
      return S.pending;
    }).catch(function () { S.pending = { push: {}, del: {} }; return S.pending; });
  }

  function savePending() {
    DB.metaSet('sync_pending_v1', S.pending).catch(function () {});
  }

  var saveTimer = null;
  function saveIndex() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      DB.metaSet('sync_index_v1', S.index).catch(function () { /* مش مشكلة: الفهرس بيتبني تاني */ });
    }, 400);
  }

  /* ---------- مساعدات Firestore ---------- */
  function root() { return S.fs.collection('users').doc(S.user.uid).collection('wh'); }
  function whRef(wid) { return root().doc(wid); }
  function chRef(wid, i) { return whRef(wid).collection('ch').doc(String(i)); }

  function slim(r) {
    return {
      seq: r.seq,
      name: r.name,
      price: typeof r.price === 'number' ? r.price : null,
      discount: typeof r.discount === 'number' ? r.discount : null,
      oldPrice: typeof r.oldPrice === 'number' ? r.oldPrice : null,
      oldDiscount: typeof r.oldDiscount === 'number' ? r.oldDiscount : null,
      needsReview: r.needsReview ? 1 : 0,
      flag: r.flag || '',
      code: r.code || ''
    };
  }

  /* ---------- رفع مخزن ---------- */
  function pushWarehouse(wid) {
    if (SHEETS_LOCAL) return Promise.resolve();
    if (!S.user) return Promise.resolve();
    var stamp = now();
    var ref0 = whRef(wid);
    var idx0 = S.index[wid] || {};
    var prevMeta = null;   /* الحقول اللي على السحابة قبل الرفع — بنحافظ على اللي مش بنعرفه */
    /* حماية من الكتابة فوق الأحدث: لو السحابة اتغيرت بعد آخر تنزيل عندنا، منزلش فوقها */
    return ref0.get().then(function (cur) {
      if (cur.exists) {
        var cm = cur.data() || {};
        prevMeta = cm;
        if ((cm.updatedAt || 0) > (idx0.r || 0) && !S.forcePush) {
          S.forcePush = false;
          return pullWarehouse(wid).then(function () { return null; });
        }
      }
      return DB.getWarehouse(wid);
    }).then(function (wh) {
      if (!wh) return null;
      var items = [];
      function page(from) {
        return DB.pageItems(wid, { fromSeq: from, limit: 1000 }).then(function (rows) {
          if (!rows || !rows.length) return null;
          rows.forEach(function (r) { items.push(slim(r)); });
          return page(rows[rows.length - 1].seq + 1);
        });
      }
      return page(0).then(function () {
        var chunks = [];
        for (var i = 0; i < items.length; i += CHUNK) chunks.push(items.slice(i, i + CHUNK));
        var meta = {};
        /* دمج: أي حقل على السحابة مش من حقولنا بنحافظ عليه، عشان جهاز قديم
           (أو نسخة أقدم من التطبيق) ما يمسحش حقول جديدة زي تواريخ العرض.
           عدا علامة الحذف: دي مش بتتنقل لسجل شغال. */
        if (prevMeta && typeof prevMeta === 'object') {
          Object.keys(prevMeta).forEach(function (k) {
            if (k === 'deleted') return;
            meta[k] = prevMeta[k];
          });
        }
        meta.name = wh.name;
        meta.createdAt = wh.createdAt;
        meta.rowCount = items.length;
        meta.status = wh.status || 'saved';
        meta.hash = wh.hash || '';
        meta.schema = wh.schema || 2;
        meta.offerFrom = wh.offerFrom || null;
        meta.offerTo = wh.offerTo || null;
        meta.offerState = wh.offerState || 'auto';
        meta.chunks = chunks.length;
        meta.updatedAt = stamp;
        meta.device = deviceTag();
        var ref = whRef(wid);
        return ref.set(meta).then(function () {
          var jobs = chunks.map(function (c, i) { return chRef(wid, i).set({ items: c }); });
          return Promise.all(jobs);
        }).then(function () {
          return ref.collection('ch').get();
        }).then(function (snap) {
          var dels = [];
          snap.forEach(function (d) {
            if (Number(d.id) >= chunks.length) dels.push(d.ref.delete());
          });
          return Promise.all(dels);
        }).then(function () {
          S.index[wid] = { u: stamp, r: stamp };
          saveIndex();
          return true;
        });
      });
    });
  }

  /* ---------- تنزيل مخزن ---------- */
  function pullWarehouse(wid) {
    if (SHEETS_LOCAL) return Promise.resolve(null);
    /* V.300: ممنوع نرجّع مخزن عليه علامة مسح مستنية */
    if (S.pending && S.pending.del && S.pending.del[wid]) return Promise.resolve(null);
    var ref = whRef(wid);
    return ref.get().then(function (snap) {
      if (!snap.exists) return null;
      var meta = snap.data() || {};
      if (meta.deleted) {
        return DB.getWarehouse(wid).then(function (local) {
          /* علامة المسح ممنوعة تمسح بيانات موجودة على الجهاز — القرار للمستخدم */
          if (local && (local.rowCount || 0) > 0) {
            S.index[wid] = { u: (S.index[wid] || {}).u || 0, r: meta.updatedAt || 0 };
            saveIndex();
            return null;
          }
          if (!local) {
            S.index[wid] = { u: meta.updatedAt || 0, r: meta.updatedAt || 0, del: 1 };
            saveIndex();
            return null;
          }
          return removeLocal(wid).then(function () {
            S.index[wid] = { u: meta.updatedAt || 0, r: meta.updatedAt || 0, del: 1 };
            saveIndex();
            return null;
          });
        });
      }
      return ref.collection('ch').get().then(function (cs) {
        var parts = [];
        cs.forEach(function (d) { parts.push({ i: Number(d.id), items: (d.data() || {}).items || [] }); });
        parts.sort(function (a, b) { return a.i - b.i; });
        var items = [];
        parts.forEach(function (p) { p.items.forEach(function (it) { items.push(it); }); });
        return applyRemote(wid, meta, items);
      });
    });
  }

  function applyRemote(wid, meta, items) {
    S.pulling = true;
    var wh = {
      id: wid,
      name: String(meta.name || 'مخزن'),
      createdAt: typeof meta.createdAt === 'number' ? meta.createdAt : now(),
      rowCount: items.length,
      status: meta.status === 'draft' ? 'draft' : 'saved',
      hash: meta.hash || '',
      schema: meta.schema || 2,
      /* تواريخ العرض: لو مش موجودة (سجل قديم) بتبقى null = الشيت شغال زي الأول */
      offerFrom: (typeof meta.offerFrom === 'string' && meta.offerFrom) ? meta.offerFrom : null,
      offerTo: (typeof meta.offerTo === 'string' && meta.offerTo) ? meta.offerTo : null,
      offerState: meta.offerState === 'force' ? 'force' : 'auto'
    };
    return DB.clearItems(wid).then(function () {
      return DB.putWarehouse(wh);
    }).then(function () {
      return DB.importItems(wid, items, null);
    }).then(function () {
      S.index[wid] = { u: meta.updatedAt || 0, r: meta.updatedAt || 0 };
      saveIndex();
      S.pulling = false;
      return wh;
    }).catch(function (e) {
      S.pulling = false;
      throw e;
    });
  }

  function removeLocal(wid) {
    S.pulling = true;
    return DB.deleteWarehouse(wid).then(function () {
      delete S.index[wid];
      saveIndex();
      S.pulling = false;
    }).catch(function (e) { S.pulling = false; throw e; });
  }

  /* المسح بيسيب «علامة مسح» في السحابة بدل ما يشيل السجل.
     من غير العلامة دي، أي جهاز تاني لسه فيه المخزن بيرفعه تاني عند أول مزامنة. */
  function deleteRemote(wid) {
    if (!S.user) return Promise.resolve();
    var ref = whRef(wid);
    var stamp = now();
    return ref.collection('ch').get().then(function (snap) {
      var jobs = [];
      snap.forEach(function (d) { jobs.push(d.ref.delete()); });
      return Promise.all(jobs);
    }).then(function () {
      return ref.set({
        name: '',
        createdAt: stamp,
        rowCount: 0,
        chunks: 0,
        status: 'saved',
        hash: '',
        schema: 2,
        deleted: true,
        updatedAt: stamp,
        device: deviceTag()
      });
    }).then(function () {
      S.index[wid] = { u: stamp, r: stamp, del: 1 };
      saveIndex();
    });
  }

  /* ---------- المزامنة اليدوية ----------
     مفيش أي مزامنة تلقائية: مفيش رفع ولا تنزيل غير لما المستخدم يدوس الزرار. */
  function syncNow() {
    if (SHEETS_LOCAL) { S.pending = { push: {}, del: {} }; savePending(); return Promise.resolve(); }
    if (!S.user || S.busy) return Promise.resolve();
    S.busy = true;
    setStatus('busy', 'بيزامن…');
    var remote = {};
    return root().get().then(function (snap) {
      snap.forEach(function (d) { remote[d.id] = d.data() || {}; });
      return DB.listWarehouses();
    }).then(function (locals) {
      var arr = locals || [];
      var localIds = {};
      arr.forEach(function (w) { localIds[w.id] = true; });

      /* أول ربط: بنسأل قبل أي رفع */
      var pendingPush = Object.keys(S.pending.push || {});
      var firstLink = Object.keys(S.index || {}).length === 0;
      var decide = (firstLink && arr.length) ? askUploadChoice(arr.length) : Promise.resolve('upload');

      return decide.then(function (choice) {
        if (choice === 'skip') {
          arr.forEach(function (w) {
            var idx = S.index[w.id] || {};
            S.index[w.id] = { u: idx.u || 0, r: 0, noSync: 1 };
            delete S.pending.push[w.id];
          });
          saveIndex();
          savePending();
        }
        return runSync(remote, arr, localIds, choice);
      });
    }).catch(function (e) {
      S.busy = false;
      setStatus('err', msgOf(e));
    });
  }

  function runSync(remote, arr, localIds, choice) {
    var jobs = [];
    var conflicts = [];
    var resurrect = [];

    /* 1) المسوحات المستنية */
    Object.keys(S.pending.del || {}).forEach(function (wid) {
      jobs.push(deleteRemote(wid).then(function () {
        delete S.pending.del[wid];
        savePending();
      }));
    });

    /* 2) التنزيل: كل اللي في السحابة ومش عندنا، أو أحدث من آخر نسخة نزلناها */
    Object.keys(remote).forEach(function (wid) {
      var r = remote[wid] || {};
      var idx = S.index[wid] || {};
      /* V.300: اللي المستخدم مسحه ما ينزلش تاني قبل ما المسح يطلع للسحابة */
      if (S.pending.del && S.pending.del[wid]) return;
      if (r.deleted) {
        if (localIds[wid]) resurrect.push(wid); /* عندنا نسخة والمسح جاي من السحابة: نسأل */
        return;
      }
      var remoteNewer = (r.updatedAt || 0) > (idx.r || 0);
      var localChanged = !!S.pending.push[wid];
      if (localChanged && remoteNewer && localIds[wid]) { conflicts.push(wid); return; }
      if (!localIds[wid] || remoteNewer) jobs.push(pullWarehouse(wid));
    });

    /* 3) الرفع: بس اللي المستخدم عدّله أو رفعه */
    arr.forEach(function (w) {
      if (!S.pending.push[w.id]) return;
      var r = remote[w.id];
      if (r && r.deleted) return;
      if (conflicts.indexOf(w.id) !== -1) return;
      if (S.index[w.id] && S.index[w.id].noSync) return;
      if (choice === 'skip' && !r) return;
      jobs.push(pushWarehouse(w.id).then(function () {
        delete S.pending.push[w.id];
        savePending();
      }));
    });

    return Promise.all(jobs).then(function () {
      if (!resurrect.length) return null;
      /* المسح جاي من السحابة يعني اتحذف نهائي: بنمسح النسخة المحلية على طول
         من غير أي سؤال، والمخزن ما بيرجعش تاني على أي جهاز. */
      return Promise.all(resurrect.map(function (wid) {
        return removeLocal(wid).then(function () {
          delete S.pending.push[wid];
          delete S.index[wid];
          savePending();
          saveIndex();
        });
      })).then(function () { return null; });
    }).then(function () {
      if (!conflicts.length) {
        S.busy = false;
        setStatus('ok', '');
        refreshUi();
        return null;
      }
      /* تعارض: نسأل قبل أي كتابة — ومعانا تفاصيل كل مخزن (آخر تعديل في كل ناحية وعدد الأصناف) */
      var rows = [];
      return Promise.all(conflicts.map(function (wid) {
        var rm = remote[wid] || {};
        var idx = S.index[wid] || {};
        return DB.getWarehouse(wid).then(function (w) { return w; }, function () { return null; }).then(function (w) {
          rows.push({
            wid: wid,
            name: (w && w.name) || rm.name || '',
            lWhen: idx.u || 0,
            rWhen: rm.updatedAt || 0,
            lCount: (w && w.rowCount) || 0,
            rCount: rm.rowCount || 0
          });
        });
      })).then(function () {
        rows.sort(function (a, b) { return (b.lWhen || 0) - (a.lWhen || 0); });
        return askConflict(rows);
      }).then(function (answer) {
        if (answer === 'later') {
          S.busy = false;
          setStatus('conflict', 'فيه تعارض مستني قرارك — دوس «اضغط للمزامنة» لما تقرر');
          refreshUi();
          return;
        }
        var sub = [];
        conflicts.forEach(function (wid) {
          if (answer === 'pull') {
            sub.push(pullWarehouse(wid));
          } else {
            S.forcePush = true;
            sub.push(pushWarehouse(wid).then(function () {
              delete S.pending.push[wid];
              savePending();
            }));
          }
        });
        return Promise.all(sub).then(function () {
          S.busy = false;
          setStatus('ok', '');
          refreshUi();
        });
      });
    }).catch(function (e) {
      S.busy = false;
      setStatus('err', msgOf(e));
    });
  }

  function askResurrect(count) {
    return new Promise(function (resolve) {
      var rootEl = document.getElementById('modal-root') || document.body;
      var box = document.createElement('div');
      box.className = 'cfg-modal';
      box.innerHTML = '<div class="cfg-card">' +
        '<h3>' + count + ' مخزن موجود على جهازك ومتمسح من السحابة</h3>' +
        '<p class="small">يعني حد مسحه من جهاز تاني. تحب ترفعه تاني من نسخة الجهاز، ولا تمسحه من الجهاز كمان؟</p>' +
        '<div class="cfg-actions col">' +
        '<button class="sync-btn" id="rs-push" type="button">ارفع نسخة الجهاز (رجّعه للسحابة)</button>' +
        '<button class="sync-btn ghost" id="rs-del" type="button">امسحه من الجهاز كمان</button>' +
        '</div></div>';
      rootEl.appendChild(box);
      function done(v) { box.remove(); resolve(v); }
      document.getElementById('rs-push').addEventListener('click', function () { done('push'); });
      document.getElementById('rs-del').addEventListener('click', function () { done('del'); });
    });
  }

  function askConflict(rows) {
    rows = rows || [];
    return new Promise(function (resolve) {
      var rootEl = document.getElementById('modal-root') || document.body;
      var box = document.createElement('div');
      box.className = 'cfg-modal';
      var list = rows.map(function (r) {
        var lw = r.lWhen || 0;
        var rw = r.rWhen || 0;
        var newer = lw > rw ? 'local' : (rw > lw ? 'cloud' : 'same');
        function side(tag, label, when, count) {
          return '<div class="cf-side' + (newer === tag ? ' cf-new' : '') + '">' +
            '<div class="cf-where">' + esc(label) +
              (newer === tag ? ' <span class="cf-tag">الأحدث</span>' : '') + '</div>' +
            '<div class="cf-when">' + esc(editLabel(when)) + '</div>' +
            '<div class="cf-count">' + (count ? esc(String(count)) + ' صنف' : 'عدد الأصناف مش معروف') + '</div>' +
            '</div>';
        }
        return '<div class="cf-row">' +
          '<div class="cf-name">' + esc(r.name || 'مخزن من غير اسم') + '</div>' +
          '<div class="cf-cols">' + side('local', 'على الجهاز', lw, r.lCount) + side('cloud', 'في السحابة', rw, r.rCount) + '</div>' +
          '</div>';
      }).join('');
      box.innerHTML = '<div class="cfg-card">' +
        '<h3>' + (rows.length === 1 ? 'مخزن واحد اتغير في الجهاز وفي السحابة'
          : esc(String(rows.length)) + ' مخازن اتغيروا في الجهاز وفي السحابة') + '</h3>' +
        '<p class="small">مش هكتب فوق حاجة من غير قرارك. شوف مين الأحدث واختار:</p>' +
        (list ? '<div class="cf-list">' + list + '</div>' : '') +
        '<div class="cfg-actions col">' +
        '<button class="sync-btn" id="cf-pull" type="button">نزّل نسخة السحابة (هتستبدل تعديلات الجهاز)</button>' +
        '<button class="sync-btn ghost" id="cf-push" type="button">ارفع نسخة الجهاز (هتستبدل نسخة السحابة)</button>' +
        '<button class="sync-btn ghost" id="cf-later" type="button">بعدين — مش دلوقتي</button>' +
        '</div></div>';
      rootEl.appendChild(box);
      function done(v) { box.remove(); resolve(v); }
      document.getElementById('cf-pull').addEventListener('click', function () { done('pull'); });
      document.getElementById('cf-push').addEventListener('click', function () { done('push'); });
      document.getElementById('cf-later').addEventListener('click', function () { done('later'); });
    });
  }

  /* سؤال أول ربط: مفيش رفع تلقائي لشيتات الجهاز على الحساب */
  function askUploadChoice(count) {
    return new Promise(function (resolve) {
      var root = document.getElementById('modal-root') || document.body;
      var box = document.createElement('div');
      box.className = 'cfg-modal';
      box.innerHTML = '<div class="cfg-card">' +
        '<h3>عندك ' + count + ' مخزن على الجهاز</h3>' +
        '<p class="small">عايز ترفعهم على حسابك عشان يفتحوا من أي جهاز، ولا تبدأ نضيف وتحتفظ بيهم على الجهاز ده بس؟</p>' +
        '<div class="cfg-actions col">' +
        '<button class="sync-btn" id="up-yes" type="button">ارفعهم على حسابي</button>' +
        '<button class="sync-btn ghost" id="up-no" type="button">ابدأ نضيف — سيبهم على الجهاز</button>' +
        '</div></div>';
      root.appendChild(box);
      function done(v) { box.remove(); resolve(v); }
      document.getElementById('up-yes').addEventListener('click', function () { done('upload'); });
      document.getElementById('up-no').addEventListener('click', function () { done('skip'); });
    });
  }

  /* ---------- متابعة تغييرات الأجهزة التانية ---------- */
  function listen() {
    if (S.unsub) { try { S.unsub(); } catch (e) { void e; } S.unsub = null; }
    if (SHEETS_LOCAL) return;
    if (!S.user) return;
    S.unsub = root().onSnapshot(function (snap) {
      var jobs = [];
      snap.docChanges().forEach(function (ch) {
        var wid = ch.doc.id;
        var meta = ch.doc.data() || {};
        if (ch.type === 'removed') {
          DB.getWarehouse(wid).then(function (local) {
            if (local && !S.pulling) {
              return removeLocal(wid).then(refreshUi);
            }
          }).catch(function () { /* مخزن مش موجود أصلًا */ });
          return;
        }
        var idx = S.index[wid] || {};
        var rAt = meta.updatedAt || 0;
        if (meta.deleted) {
          if (rAt > (idx.r || 0) && !S.pulling && !S.syncing) jobs.push(pullWarehouse(wid));
          return;
        }
        if (rAt > (idx.r || 0) && !S.pulling && !S.syncing) {
          jobs.push(pullWarehouse(wid));
        }
      });
      if (!jobs.length) return;
      setStatus('busy', 'بيحدّث من جهاز تاني…');
      Promise.all(jobs).then(function () {
        setStatus('ok', '');
        refreshUi();
      }).catch(function (e) { setStatus('err', msgOf(e)); });
    }, function (e) { setStatus('err', msgOf(e)); });
  }

  function refreshUi() {
    try {
      if (typeof window.WHRefresh === 'function') window.WHRefresh();
    } catch (e) { void e; }
  }

  /* ---------- تسجيل التعديلات المحلية ---------- */
  function touch(wid) {
    if (SHEETS_LOCAL) return;
    if (!wid || S.pulling) return;
    var rec = S.index[wid] || { u: 0, r: 0 };
    if (rec.noSync) return; /* المستخدم اختار إن المخزن ده يفضل على الجهاز بس */
    rec.u = now();
    S.index[wid] = rec;
    saveIndex();
    if (!S.user) { paint(); return; }
    /* مش بنرفع حاجة لوحدنا — بنسجل إن فيه تغيير مستني دوسة الزرار */
    S.pending.push[wid] = 1;
    savePending();
    paint();
  }

  function deviceTag() {
    var t = /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop';
    return t;
  }

  function openCfgDialog() {
    var root = document.getElementById('modal-root') || document.body;
    var box = document.createElement('div');
    box.className = 'cfg-modal';
    box.innerHTML = '<div class="cfg-card">' +
      '<h3>ربط التطبيق بمشروع Firebase</h3>' +
      '<p class="small muted">من Firebase Console: Project settings ← Your apps ← Web app ← SDK setup and configuration ← Config. انسخ الكود كله والصقه هنا.</p>' +
      '<textarea id="cfg-text" rows="8" placeholder="{ apiKey: \"...\", authDomain: \"...\", projectId: \"...\", appId: \"...\" }"></textarea>' +
      '<div class="cfg-err" id="cfg-err" hidden></div>' +
      '<div class="cfg-actions"><button class="sync-btn ghost" id="cfg-cancel" type="button">إلغاء</button>' +
      '<button class="sync-btn" id="cfg-save" type="button">حفظ وإعادة تحميل</button></div></div>';
    root.appendChild(box);
    document.getElementById('cfg-cancel').addEventListener('click', function () { box.remove(); });
    document.getElementById('cfg-save').addEventListener('click', function () {
      var txt = document.getElementById('cfg-text').value;
      var cfg = parseCfgText(txt);
      var err = document.getElementById('cfg-err');
      if (!cfg) {
        err.hidden = false;
        err.textContent = 'الكود مش مفهوم. لازم يكون فيه apiKey و projectId و appId.';
        return;
      }
      try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {
        err.hidden = false;
        err.textContent = 'المتصفح رافض يحفظ الإعدادات.';
        return;
      }
      location.reload();
    });
  }

  /* ---------- الدخول والخروج ---------- */
  /* موبايل؟ (سفاري وكروم على الموبايل بيقفلوا نافذة الدخول ويرجعوا من غير جلسة) */
  function isMobileLike() {
    var ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod|Android|Mobile|Opera Mini|IEMobile|Windows Phone/i.test(ua)) return true;
    /* آيباد سفاري بيكتب نفسه Macintosh */
    if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
    return false;
  }

  /* ---------- جوجل: الدخول المباشر (Google Identity Services) ----------
     الطريقة القديمة (نافذة أو تحويل Firebase) بتعتمد على تخزين على دومين
     firebaseapp.com، والمتصفحات الحديثة بتعزله فالجلسة بتضيع. هنا جوجل بترجّع
     التوكن لصفحتنا نفسها، وبعدها بنسجّل الدخول في Firebase بيه. */
  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  /* نفس الـOAuth client بتاع مشروع Firebase */
  var GIS_CLIENT_ID = '849050847120-qe2740o90dm77b79eu3e9843cksmpvcs.apps.googleusercontent.com';
  var GIS_SCOPE = 'openid email profile';

  function gisClientId() {
    if (CFG && CFG.gisClientId) return CFG.gisClientId;
    return GIS_CLIENT_ID;
  }

  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    if (S.gisLoading) return S.gisLoading;
    S.gisLoading = new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = GIS_SRC;
      sc.async = true;
      sc.onload = function () { resolve(); };
      sc.onerror = function () { reject(new Error('GIS_LOAD')); };
      document.head.appendChild(sc);
    });
    return S.gisLoading;
  }

  /* تحويل توكن جوجل لتسجيل دخول في Firebase */
  function signInWithGoogleToken(accessToken) {
    var cred = window.firebase.auth.GoogleAuthProvider.credential(null, accessToken);
    return S.auth.signInWithCredential(cred);
  }

  /* رجوع من تحويل جوجل: التوكن بيبقى في الجزء اللي بعد # في الرابط */
  function takeTokenFromHash() {
    var h = location.hash || '';
    if (h.indexOf('access_token=') === -1 && h.indexOf('error=') === -1) return null;
    var q = {};
    h.replace(/^#/, '').split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) q[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (e) { void e; }
    return q;
  }

  function gisSignIn() {
    return loadGis().then(function () {
      return new Promise(function (resolve, reject) {
        var opts = {
          client_id: gisClientId(),
          scope: GIS_SCOPE,
          /* نافذة على كل المنصات — التحويل على iOS Safari بيضيع الجلسة (تقسيم التخزين) */
          ux_mode: 'popup',
          callback: function (r) {
            clearTimeout(to);
            if (!r || !r.access_token) { reject(new Error('GIS_NO_TOKEN')); return; }
            signInWithGoogleToken(r.access_token).then(resolve, reject);
          },
          error_callback: function () {
            clearTimeout(to);
            reject(new Error('GIS_POPUP_FAILED'));
          }
        };
        /* مهلة واقعية: المستخدم محتاج وقت يختار حسابه — ٦ ثواني كانت بتقطع الدخول */
        var to = setTimeout(function () { reject(new Error('GIS_TIMEOUT')); }, 120000);
        var tc = window.google.accounts.oauth2.initTokenClient(opts);
        try {
          tc.requestAccessToken();
        } catch (e) {
          clearTimeout(to);
          reject(new Error('GIS_REQUEST_FAILED'));
        }
      });
    });
  }

  /* المسار الموثوق على iOS/Safari: Google Identity Services بـID token
     (من غير تحويل ومن غير نافذة): id.initialize → prompt → credential → Firebase */
  function gisIdSignIn() {
    return loadGis().then(function () {
      var g = window.google && window.google.accounts ? window.google.accounts.id : null;
      if (!g) throw new Error('GIS_ID_UNAVAILABLE');
      return new Promise(function (resolve, reject) {
        var done = false;
        var to = setTimeout(function () { finish(reject, new Error('GIS_ID_TIMEOUT')); }, 45000);
        function finish(fn, arg) {
          if (done) return;
          done = true;
          clearTimeout(to);
          fn(arg);
        }
        g.initialize({
          client_id: gisClientId(),
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: function (resp) {
            if (!resp || !resp.credential) { finish(reject, new Error('GIS_ID_NO_TOKEN')); return; }
            var cred = window.firebase.auth.GoogleAuthProvider.credential(resp.credential);
            S.auth.signInWithCredential(cred).then(function (r) { finish(resolve, r); }, function (e) { finish(reject, e); });
          }
        });
        g.prompt(function (n) {
          /* لو المتصفح مش هيظهر الـprompt (مفيش جلسة جوجل مثلًا) منستناش ٤٥ ثانية */
          try {
            if (n && typeof n.isNotDisplayed === 'function' && n.isNotDisplayed()) finish(reject, new Error('GIS_ID_NOT_DISPLAYED'));
            else if (n && typeof n.isSkippedMoment === 'function' && n.isSkippedMoment()) finish(reject, new Error('GIS_ID_SKIPPED'));
          } catch (e) { void 0; }
        });
      });
    });
  }

  /* الطريقة القديمة — احتياطي لو جوجل المباشر مش متاح */
  function legacySignIn() {
    var auth = S.auth;
    var provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    /* نافذة الأول حتى على الموبايل: التحويل هو اللي بيرجع صفحة فاضية على iOS */
    return auth.signInWithPopup(provider).catch(function (e) {
      var code = (e && e.code) || '';
      if (/popup-blocked|operation-not-supported|web-storage-unsupported|cancelled-popup-request|auth\/internal-error/i.test(code)) {
        /* آخر حل: تحويل، وبنسجّل إننا جرّبناه عشان لو رجع من غير جلسة نقول له */
        try { localStorage.setItem(AUTH_REDIRECT_KEY, String(Date.now())); } catch (e2) { void 0; }
        return auth.signInWithRedirect(provider);
      }
      throw e;
    });
  }

  /* دخول بالإيميل والباسورد (مسار صاحب الأداة — من غير جوجل) */
  function signInEmail(email, pass, onMsg) {
    var say = function (st, m) {
      setStatus(st, m);
      if (onMsg) { try { onMsg(st, m); } catch (e) { void 0; } }
    };
    var em = String(email || '').trim().toLowerCase();
    var pw = String(pass || '');
    if (!em || pw.length < 6) { say('err', 'اكتب الإيميل والباسورد (٦ حروف على الأقل).'); return; }
    say('busy', 'بنسجّل الدخول…');
    var keep = S.auth.setPersistence
      ? S.auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL)
      : Promise.resolve();
    keep.catch(function () { void 0; }).then(function () {
      return S.auth.signInWithEmailAndPassword(em, pw);
    }).then(function (res) {
      return afterEmailAuth(res && res.user, onMsg);
    }).catch(function (e) {
      var code = String((e && e.code) || '');
      if (/user-not-found/i.test(code) && em === OWNER_EMAIL) {
        /* أول مرة: نعمل حساب صاحب الأداة بنفس الباسورد */
        say('busy', 'بنعمل حساب صاحب الأداة…');
        return S.auth.createUserWithEmailAndPassword(em, pw).then(function (res) {
          return afterEmailAuth(res && res.user, onMsg);
        });
      }
      authLogFail(code);
      say('err', 'الدخول مكملش (' + emailErrText(code) + ')');
    });
  }

  function emailErrText(code) {
    var c = String(code || '');
    if (/wrong-password|invalid-credential/i.test(c)) return 'الباسورد غلط';
    if (/user-not-found/i.test(c)) return 'مفيش حساب بالإيميل ده';
    if (/invalid-email/i.test(c)) return 'الإيميل مش مظبوط';
    if (/too-many-requests/i.test(c)) return 'محاولات كتير — استنى شوية وجرّب تاني';
    if (/operation-not-allowed/i.test(c)) return 'الدخول بالإيميل مش مفعّل في المشروع لسه';
    if (/weak-password/i.test(c)) return 'الباسورد ضعيف';
    if (/network/i.test(c)) return 'مشكلة في الاتصال';
    return 'سبب غير معروف';
  }

  /* بعد الدخول: لو الإيميل مش متأكد، نبعت إيميل تأكيد ونقول له */
  function afterEmailAuth(user, onMsg) {
    var say = function (st, m) {
      setStatus(st, m);
      if (onMsg) { try { onMsg(st, m); } catch (e) { void 0; } }
    };
    S.user = user || null;
    if (!user) { say('err', 'الدخول مكملش'); return; }
    purgeOwnerCloudOnce();
    if (user.emailVerified === false) {
      say('err', 'بعتنا إيميل تأكيد على ' + String(user.email || '') + ' — افتح اللينك وبعدها دخل تاني.');
      try {
        user.sendEmailVerification().catch(function () { void 0; });
      } catch (e) { void 0; }
      return;
    }
    EM_PW = '';
    say('ok', 'تم تسجيل الدخول · دوس «اضغط للمزامنة»');
  }

  function authLogFail(why) {
    try {
      if (window.WHDiag && window.WHDiag.add) window.WHDiag.add('دخول جوجل', 'GOOGLE_AUTH_FAILED');
    } catch (e) { void 0; }
    void why;
  }

  function signIn() {
    if (!S.auth) { paint(); return; }
    setStatus('busy', 'بنسجّل الدخول…');
    paint();
    var keep = S.auth.setPersistence
      ? S.auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL)
      : Promise.resolve();

    keep.catch(function () { /* لو المتصفح رفض، بنكمل عادي */ }).then(function () {
      return gisIdSignIn().catch(function (e0) {
        if (S.user) return null;
        /* الاحتياطي ١: توكن الوصول (نافذة) */
        return gisSignIn().catch(function (e) {
          if (S.user) return null;
          /* الاحتياطي ٢: طريقة Firebase القديمة */
          return legacySignIn().catch(function (e2) { throw e2 || e || e0; });
        });
      });
    }).then(function () {
      if (S.user) {
        try { localStorage.removeItem(AUTH_REDIRECT_KEY); } catch (e) { void 0; }
        setStatus('ok', 'تم تسجيل الدخول · دوس «اضغط للمزامنة»');
        paint();
        ownerOnlyNotice();
        return;
      }
      if (S.status === 'busy') {
        authLogFail('no-user');
        setStatus('err', 'الدخول مكملش — اضغط «دخول بحساب جوجل» تاني، ولو اتكرر جرّب من متصفح تاني.');
        paint();
      }
    }).catch(function (e) {
      authLogFail(e && e.message);
      setStatus('err', 'الدخول مكملش (' + authErrText(e) + ') — جرّب تاني.');
      paint();
    });
  }

  /* رسالة واضحة بدل ما الصفحة تفضل ساكتة */
  function authErrText(e) {
    var code = String((e && (e.code || e.message)) || '');
    if (/popup-closed|cancelled-popup|GIS_NO_TOKEN/i.test(code)) return 'نافذة جوجل اتقفلت قبل ما تختار الحساب';
    if (/popup-blocked/i.test(code)) return 'المتصفح منع نافذة جوجل — اسمح بالنوافذ وجرّب تاني';
    if (/network/i.test(code)) return 'مشكلة في الاتصال';
    if (/GIS_LOAD|GIS_POPUP_FAILED|GIS_REQUEST_FAILED/i.test(code)) return 'جوجل محمّلتش على المتصفح ده';
    if (/GIS_ID_NOT_DISPLAYED|GIS_ID_SKIPPED/i.test(code)) return 'جوجل مش لاقي حساب مسجل على المتصفح ده';
    if (/GIS_ID_NO_TOKEN/i.test(code)) return 'جوجل مرجّعش توكن دخول';
    if (/GIS_ID_UNAVAILABLE/i.test(code)) return 'مسار الدخول الجديد مش متاح على المتصفح ده';
    return 'سبب غير معروف';
  }

  /* لو اللي دخل مش صاحب الأداة ومش مرخّص — نقول له بصراحة */
  function ownerOnlyNotice() {
    if (isOwnerUser()) return;
    if (licPhone()) return;
    setTimeout(function () { licPaint('ask', 'الإيميل ده مش صاحب الأداة — لو انت مشترك، سجّل دخولك برقم موبايلك.'); }, 400);
  }

  function signOut() {
    if (!S.auth) return;
    if (S.unsub) { try { S.unsub(); } catch (e) { void e; } S.unsub = null; }
    S.auth.signOut().then(function () {
      S.user = null;
      setStatus('out', '');
    }).catch(function (e) { setStatus('err', msgOf(e)); });
  }

  /* ---------- قاعدة بيانات كل حساب على حدة ---------- */
  var UID_KEY = 'wh_last_uid_v1';

  function lastUid() {
    try { return localStorage.getItem(UID_KEY) || ''; } catch (e) { return ''; }
  }
  function setLastUid(uid) {
    try { localStorage.setItem(UID_KEY, uid || ''); } catch (e) { void e; }
  }

  function reloadUi() {
    if (typeof window.WHAppReload === 'function') {
      try { window.WHAppReload(); } catch (e) { void e; }
    }
  }

  /* بنبدّل قاعدة البيانات المحلية حسب الحساب، وبننقل بيانات الجهاز القديمة
     لأول حساب يدخل عليه (مرة واحدة) — القاعدة القديمة بتفضل زي ما هي. */
  function switchAccountDb(uid) {
    if (!DB || !DB.useAccount) return Promise.resolve({ switched: false });
    if (!uid) {
      return DB.useAccount(null);
    }
    var prev = lastUid();
    /* V.304: بعد «حذف الكل» ممنوع ننقل أي بيانات قديمة لقاعدة الحساب */
    var wiped = '';
    try { wiped = localStorage.getItem('wh_wiped') || ''; } catch (e) { void e; }
    var adopted = '';
    try { adopted = localStorage.getItem('wh_adopt_' + uid) || ''; } catch (e) { void e; }
    /* V.308: النقل التلقائي مرة واحدة بس لكل حساب — بعد كده ممنوع نهائيًا */
    var adoptGuest = (!prev || prev === uid) && wiped !== '1' && adopted !== '1';
    return DB.useAccount(uid).then(function (ch) {
      setLastUid(uid);
      try { localStorage.setItem('wh_adopt_' + uid, '1'); } catch (e) { void 0; }
      if (!ch.switched) return ch;
      if (!adoptGuest) return ch;
      /* لو قاعدة الحساب فاضية والجهاز فيه بيانات قديمة: ننقلها مرة واحدة */
      return DB.listWarehouses().then(function (list) {
        if (list && list.length) return ch;
        setStatus('busy', 'بننقل بيانات الجهاز لحسابك…');
        var prog = function (pct) { setStatus('busy', 'بننقل بيانات الجهاز لحسابك… ' + pct + '%'); };
        return DB.copyFromGuest(prog).then(function (r) {
          if (r && r.copied) return r;
          /* مفيش بيانات في قاعدة «الجهاز»: نجرّب قاعدة الحساب اللي كان مفتوح قبل كده
             (زي ما يحصل لو دخل بحساب إيميل/باسورد جديد بعد حساب جوجل) */
          var prevUid = lastUid();
          if (!prevUid || prevUid === uid || !DB.copyFromDb || !DB.nameFor) return r;
          setStatus('busy', 'بننقل شيتاتك من الحساب القديم…');
          return DB.copyFromDb(DB.nameFor(prevUid), prog);
        }).then(function () { return ch; });
      });
    });
  }

  /* ---------- الترخيص (تفعيل برقم الموبايل) ---------- */
  var OWNER_EMAIL = 'zeadadel830@gmail.com'; /* حساب جوجل الموثق للمالك — التحقق الحقيقي في قواعد Firestore */
  /* لينك المالك: ?owner=1 أو #owner — يفتح دخول الإيميل والباسورد من غير شاشة الترخيص */
  var OWNER_MODE = /(?:[?&#])owner=1(?:&|#|$)/.test(String(location.search || '') + String(location.hash || ''));
  var EM_PW = ''; /* الباسورد المكتوب — عشان ما يتمسحش لما الشريط يعيد الرسم */
  var SUPPORT_WA = '201091555008'; /* رقم التواصل للدعم — للتواصل بس، مش صلاحية */
  var LIC_KEY = 'lic_v1';
  var DEV_KEY = 'dev_id_v1';
  var LIC_DAYS = 7;
  var LAST_PHONE = ''; /* آخر رقم اتكتب في شاشة الدخول — عشان شاشة «مش مفعّل» تعرضه */

  function devId() {
    try {
      var d = localStorage.getItem(DEV_KEY);
      if (!d) {
        d = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(DEV_KEY, d);
      }
      return d;
    } catch (e) { return 'd0'; }
  }

  /* توحيد شكل الرقم: 01xxxxxxxxx */
  function normPhone(p) {
    var s = String(p || '').replace(/[^\d+]/g, '');
    if (s.indexOf('+20') === 0) s = '0' + s.slice(3);
    else if (s.indexOf('0020') === 0) s = '0' + s.slice(4);
    else if (s.indexOf('20') === 0 && s.length === 12) s = '0' + s.slice(2);
    else if (s.length === 10 && s.charAt(0) === '1') s = '0' + s;
    return s;
  }

  function licCacheGet() {
    try {
      var o = JSON.parse(localStorage.getItem(LIC_KEY) || 'null');
      return o && o.phone ? o : null;
    } catch (e) { return null; }
  }
  function licCacheSet(phone, tok) {
    try {
      var prev = licCacheGet() || {};
      var keep = tok || (prev.phone === phone ? (prev.tok || '') : '');
      localStorage.setItem(LIC_KEY, JSON.stringify({ phone: phone, ts: Date.now(), tok: keep }));
    } catch (e) { void e; }
  }
  /* V.373: توكن قراءة الصور = SHA-256 hex لصيغة phone|code — نفس licToken_
     في السكربت بالحرف. كود التفعيل نفسه ما يتخزنش على الجهاز؛ المشتق بس.
     SHA-256 مكتوبة هنا عشان تشتغل في أي سياق ومن غير اعتماد على subtle. */
  function licTokenOf(phone, code) {
    var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var msg = unescape(encodeURIComponent(String(phone || '') + '|' + String(code || '')));
    var bytes = [];
    for (var i = 0; i < msg.length; i++) bytes.push(msg.charCodeAt(i) & 0xff);
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (var b = 7; b >= 0; b--) bytes.push(Math.floor(bitLen / Math.pow(2, b * 8)) & 0xff);
    function rr(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }
    for (var off = 0; off < bytes.length; off += 64) {
      var w = new Array(64);
      for (var t = 0; t < 16; t++) {
        w[t] = ((bytes[off + t * 4] << 24) | (bytes[off + t * 4 + 1] << 16) |
          (bytes[off + t * 4 + 2] << 8) | bytes[off + t * 4 + 3]) >>> 0;
      }
      for (var t2 = 16; t2 < 64; t2++) {
        var s0 = (rr(w[t2 - 15], 7) ^ rr(w[t2 - 15], 18) ^ (w[t2 - 15] >>> 3)) >>> 0;
        var s1 = (rr(w[t2 - 2], 17) ^ rr(w[t2 - 2], 19) ^ (w[t2 - 2] >>> 10)) >>> 0;
        w[t2] = (w[t2 - 16] + s0 + w[t2 - 7] + s1) >>> 0;
      }
      var a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var t3 = 0; t3 < 64; t3++) {
        var S1 = (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var tmp1 = (h + S1 + ch + K[t3] + w[t3]) >>> 0;
        var S0 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) >>> 0;
        var maj = ((a & bb) ^ (a & c) ^ (bb & c)) >>> 0;
        var tmp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + tmp1) >>> 0;
        d = c; c = bb; bb = a; a = (tmp1 + tmp2) >>> 0;
      }
      H = [(H[0] + a) >>> 0, (H[1] + bb) >>> 0, (H[2] + c) >>> 0, (H[3] + d) >>> 0,
        (H[4] + e) >>> 0, (H[5] + f) >>> 0, (H[6] + g) >>> 0, (H[7] + h) >>> 0];
    }
    return H.map(function (x) { return ('0000000' + x.toString(16)).slice(-8); }).join('');
  }
  /* بيانات توثيق طلبات القراءة: رقم + توكن مشتق، أو فاضي (legacy) */
  function licReadAuth() {
    var c = licCacheGet();
    if (c && c.phone && c.tok) return { lic: c.phone, tok: c.tok };
    return {};
  }
  /* V.373: نص تصدير أكواد السكربت — خريطة رقم→كود JSON بالظبط زي ما
     السكربت بيقراها في LIC_CODES، للمفعّلين بس (الموقوف ما يقراش صور). */
  function licExportCodesText(rows) {
    var map = {};
    (rows || []).forEach(function (r) {
      if (r && r.active !== false && r.phone && r.code) map[String(r.phone)] = String(r.code);
    });
    return JSON.stringify(map);
  }
  function licCacheClear() {
    try { localStorage.removeItem(LIC_KEY); } catch (e) { void e; }
  }
  function licPhone() { var c = licCacheGet(); return c ? c.phone : ''; }
  /* V.348: تفعيل قفل الترخيص فعليًا. القرار دالة نقية عشان تتختبر لوحدها:
     مالك → يدخل. مستند مفعّل ونفس الجهاز (أو جهاز لسه ما اتربطش) → يدخل ويربط.
     مفيش مستند/موقوف/جهاز تاني → يقف. أوفلاين: كاش آخر تحقق ناجح أقل من
     LIC_DAYS (٧ أيام) → يدخل، أقدم من كده → لازم تحقق أونلاين. */
  function licDecide(o) {
    o = o || {};
    if (o.owner) return { allow: true, state: 'owner', bind: false };
    if (o.docState === 'ok') {
      if (o.docActive === false) return { allow: false, state: 'inactive', bind: false };
      if (o.docDevice && o.docDevice !== o.dev) return { allow: false, state: 'other', bind: false };
      return { allow: true, state: 'ok', bind: !o.docDevice };
    }
    if (o.docState === 'missing') return { allow: false, state: 'missing', bind: false };
    if (o.docState === 'denied') return { allow: false, state: 'denied', bind: false };
    /* أوفلاين أو لسه مفيش تحقق أونلاين: مهلة الكاش بس */
    if (o.cachePhone && o.cachePhone === o.phone && o.cacheTs &&
        (o.now - o.cacheTs) < LIC_DAYS * 86400000) {
      return { allow: true, state: 'grace', bind: false };
    }
    return { allow: false, state: o.docState === 'offline' ? 'offline' : 'ask', bind: false };
  }
  function licCacheFresh(phone) {
    var c = licCacheGet();
    return !!(c && c.phone === phone && c.ts && (Date.now() - c.ts) < LIC_DAYS * 86400000);
  }
  function licGenCode() {
    var abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', out = '';
    var buf = new Uint8Array(8);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(buf);
    else for (var i = 0; i < 8; i++) buf[i] = Math.floor(Math.random() * 256);
    for (var j = 0; j < 8; j++) out += abc[buf[j] % abc.length];
    return out;
  }
  /* V.371: كود الاسترجاع — المالك بيولّد كود جديد ويفك ربط الجهاز القديم
     في نفس التحديث، فالكود الجديد يتربط بأول جهاز يفعّل بيه ومفيش جهازين
     شغالين مع بعض. القواعد الحالية بتسمح للمالك بأي تحديث على مستند
     الترخيص، فمفيش تغيير قواعد مطلوب. العدد والتواريخ بيتسجلوا في المستند. */
  function licRecoveryPatch(rec, code, now) {
    rec = rec || {};
    var log = Array.isArray(rec.recoveryLog) ? rec.recoveryLog.slice(-19) : [];
    log.push(now);
    return {
      deviceId: '', uid: '', bindProof: '', code: code, updatedAt: now,
      recoveryCount: (Number(rec.recoveryCount) || 0) + 1,
      lastRecoveryAt: now, recoveryLog: log
    };
  }
  /* V.371: آيفون من غير إضافة للشاشة الرئيسية — سفاري بيمسح تخزين الموقع
     بعد ٧ أيام من غير تفاعل، فالشيتات والتفعيل يضيعوا من الجهاز.
     التنبيه بيظهر قبل التفعيل لآيفون بس، ومش بيقفل على اللي أضافها
     خلاص (standalone) ولا على أندرويد. */
  function licIosHomeHint(ua, standalone) {
    if (standalone) return false;
    return /(iPhone|iPad|iPod)/i.test(String(ua || ''));
  }
  function licIosHomeHtml() {
    var standalone = false;
    try {
      standalone = window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    } catch (e) { standalone = false; }
    if (!licIosHomeHint(window.navigator.userAgent || '', standalone)) return '';
    return '<div class="lic-home-hint" style="text-align:right;background:#fdf3dc;color:#5c4300;' +
      'border:1px solid #ecd9a8;border-radius:14px;padding:12px 14px;margin:0 0 14px;line-height:1.9">' +
      '<b>قبل ما تفعّل: ضيف التطبيق للشاشة الرئيسية</b><br>' +
      '١) دوس زرار المشاركة <b>⬆️</b> تحت في سفاري<br>' +
      '٢) اختار <b>«إضافة إلى الشاشة الرئيسية» ➕</b><br>' +
      '٣) افتح التطبيق من الأيقونة الجديدة 🏠 وفعّل من هناك<br>' +
      '<span>من غير الخطوة دي سفاري ممكن يمسح شيتاتك وتفعيلك بعد ٧ أيام من غير ما تفتح التطبيق.</span></div>';
  }
  /* المالك بقى من مستند admins/{uid} في السيرفر. القواعد هي اللي بتحمي فعليًا،
     والفحص ده للواجهة بس. لو المستند لسه مااتعملش، بنعتمد على حساب جوجل الموثق (bootstrap مؤقت). */
  /* المالك الحقيقي بس (بالإيميل) — زرار التشخيص بيظهر له هو بس */
  function isOwnerEmail() {
    return !!(S.user && String(S.user.email || '').toLowerCase() === OWNER_EMAIL);
  }

  function isOwnerUser() {
    if (!S.user) return false;
    if (S.isAdmin === true) return true;
    if (S.isAdmin === false) return false;
    return String(S.user.email || '').toLowerCase() === OWNER_EMAIL;
  }
  function refreshAdmin() {
    if (!S.user || !S.fs) { S.isAdmin = false; return Promise.resolve(false); }
    return S.fs.collection('admins').doc(S.user.uid).get()
      .then(function (snap) {
        if (snap && snap.exists) { S.isAdmin = true; return true; }
        var boot = String(S.user.email || '').toLowerCase() === OWNER_EMAIL;
        S.isAdmin = boot;
        if (boot) adminLog('bootstrap-owner');
        return boot;
      })
      .catch(function () { S.isAdmin = null; return isOwnerUser(); })
      .then(function (v) { try { paint(); } catch (e) { void e; } return v; });
  }
  /* سجل العمليات الإدارية — الكتابة فيه مسموحة للأدمن بس حسب القواعد */
  function adminLog(action, target) {
    try {
      if (!S.fs || !S.user) return;
      S.fs.collection('admin_log').add({
        uid: S.user.uid,
        email: String(S.user.email || ''),
        action: String(action || ''),
        target: String(target || ''),
        ts: Date.now()
      }).catch(function () { void 0; });
    } catch (e) { void 0; }
  }

  /* رابط واتساب مصمم التطبيق برسالة جاهزة */
  function waHref(phone) {
    var msg = 'التطبيق مش مفعّل عندي، عايز أفعّل حسابي';
    if (phone) msg += ' — رقمي: ' + phone;
    return 'https://wa.me/' + SUPPORT_WA + '?text=' + encodeURIComponent(msg);
  }

  function licCard(html) {
    var el = document.getElementById('lic-gate');
    if (!el) {
      el = document.createElement('div');
      el.id = 'lic-gate';
      document.body.appendChild(el);
    }
    el.innerHTML = '<div class="lic-card">' + html + '</div>';
    return el;
  }

  /* V.325: جوجل مش مضمون جوه متصفحات التطبيقات (واتساب/انستجرام) ولا جوه WebView.
     بنكتشف البيئة دي قبل ما نعرض زرار جوجل، عشان مانوعدش بحاجة مش شغالة. */
  function authEnvBlocked() {
    var ua = navigator.userAgent || '';
    if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|WhatsApp|Snapchat|musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'inapp';
    if (/(iPhone|iPad|iPod).*AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && !/CriOS/i.test(ua)) return 'ioswebview';
    if (/;\s*wv[;)]/i.test(ua)) return 'webview';
    return '';
  }

  /* دخول صاحب الأداة بالإيميل والباسورد جوه شاشة الترخيص (لينك المالك ?owner=1 بس) */
  function licOwnerForm() {
    licCard('<div class="lic-ico">🔑</div>' +
      '<h2>دخول صاحب الأداة</h2>' +
      '<p>دخول بضغطة واحدة بحساب جوجل، أو بالإيميل والباسورد.</p>' +
      '<button class="lic-btn" id="lic-own-google" type="button">دخول بحساب جوجل</button>' +
      '<input class="input plain" id="lic-em" type="email" inputmode="email" autocomplete="username" value="' + esc(OWNER_EMAIL) + '" />' +
      '<input class="input plain" id="lic-pw" type="password" autocomplete="current-password" placeholder="الباسورد" style="margin-top:8px" />' +
      '<div id="lic-res" class="small muted" style="min-height:18px"></div>' +
      '<button class="lic-btn" id="lic-own-go" type="button">دخول</button>' +
      '<button class="lic-btn ghost" id="lic-own-reset" type="button">تعيين باسورد جديد</button>' +
      '<button class="lic-btn ghost" id="lic-back" type="button">رجوع</button>');
    var em = document.getElementById('lic-em');
    var pw = document.getElementById('lic-pw');
    var res = document.getElementById('lic-res');
    if (pw) {
      if (EM_PW) pw.value = EM_PW;
      pw.addEventListener('input', function () { EM_PW = pw.value; });
    }
    var go = function () {
      var e2 = em ? em.value : '';
      var p2 = pw ? pw.value : '';
      EM_PW = p2;
      signInEmail(e2, p2, function (st, m) {
        if (!res) return;
        res.className = 'small ' + (st === 'err' ? 'err' : 'muted');
        res.textContent = m || '';
      });
    };
    /* V.323: دخول المالك بجوجل — ضغطة واحدة، والجلسة بتفضل محفوظة بعد كده */
    /* V.325: جوه متصفح تطبيق (واتساب/انستجرام) أو WebView جوجل مش شغال، فبنقولها بصراحة
       من الأول بدل ما نديله زرار بيفشل. */
    var gBtn = document.getElementById('lic-own-google');
    var envBlock = authEnvBlocked();
    if (gBtn && envBlock) {
      gBtn.style.display = 'none';
      if (res) {
        res.className = 'small muted';
        res.textContent = envBlock === 'inapp'
          ? 'دخول جوجل مش شغال جوه متصفح التطبيقات — افتح اللينك في سفاري أو كروم، أو سجّل بالإيميل والباسورد تحت.'
          : 'دخول جوجل مش شغال على المتصفح ده — سجّل بالإيميل والباسورد تحت.';
      }
    }
    if (gBtn) gBtn.addEventListener('click', function () {
      try {
        window.__authBusy = true;
        if (res) { res.className = 'small muted'; res.textContent = 'بنسجّل الدخول بجوجل…'; }
        signIn();
      } catch (e) {
        window.__authBusy = false;
        if (res) { res.className = 'small err'; res.textContent = 'دخول جوجل مش شغال على المتصفح ده — سجّل بالإيميل والباسورد تحت.'; }
        return;
      }
      setTimeout(function () {
        window.__authBusy = false;
        if (isOwnerUser()) { licPaint('ok'); paint(); }
        else if (res) { res.className = 'small muted'; res.textContent = 'لو النافذة قفلت من غير دخول، سجّل بالإيميل والباسورد تحت.'; }
      }, 6000);
    });
    document.getElementById('lic-own-go').addEventListener('click', go);
    /* V.321: نسيان الباسورد — لينك إعادة تعيين على إيميل صاحب الأداة */
    var resetBtn = document.getElementById('lic-own-reset');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      var em2 = String((em && em.value) || OWNER_EMAIL).trim().toLowerCase();
      if (!S.auth) { if (res) { res.className = 'small err'; res.textContent = 'محتاج نت عشان نبعت اللينك.'; } return; }
      if (res) { res.className = 'small muted'; res.textContent = 'بنبعت اللينك…'; }
      S.auth.sendPasswordResetEmail(em2).then(function () {
        if (!res) return;
        res.className = 'small ok';
        res.textContent = 'بعتنا لينك على إيميلك، افتحه وحدد باسورد جديد.';
      }).catch(function (e) {
        if (!res) return;
        var c = String((e && e.code) || '');
        res.className = 'small err';
        res.textContent = /user-not-found/i.test(c) ? 'مفيش حساب بالإيميل ده.'
          : (/too-many-requests/i.test(c) ? 'محاولات كتير — استنى شوية وجرّب تاني.'
          : ('مش قادر أبعت اللينك (' + emailErrText(c) + ')'));
      });
    });
    if (pw) pw.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    document.getElementById('lic-back').addEventListener('click', function () { licPaint('ask'); });
  }

  /* شاشة إدخال الرقم / شاشة القفل */
  function licPaint(state, msg) {
    /* V.348: لينك المالك (?owner=1) ما بقاش يعدّي من غير دخول — كان ثغرة:
       أي حد معاه اللينك يستخدم الأداة من غير ترخيص. البوابة بتتشال بس
       لما صاحب الأداة يسجّل دخوله فعلًا (state==='ok' من مسار المالك). */
    if (OWNER_MODE && state !== 'ok' && !isOwnerUser()) { licOwnerForm(); return; }
    if (state === 'ok') {
      var old = document.getElementById('lic-gate');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      return;
    }
    var ph = licPhone() || LAST_PHONE;

    if (state === 'ask') {
      if (msg) setTimeout(function () { var r0 = document.getElementById('lic-res'); if (r0) r0.textContent = msg; }, 0);
      licCard('<div class="lic-ico">📱</div>' +
        '<h2>تفعيل التطبيق</h2>' +
        licIosHomeHtml() +
        '<p>اكتب رقم موبايلك وكود التفعيل اللي وصلك من صاحب التطبيق.</p>' +
        '<input class="input plain" id="lic-phone" inputmode="tel" placeholder="01xxxxxxxxx" autocomplete="off" value="' + esc(ph) + '" />' +
        '<input class="input plain" id="lic-code" placeholder="كود التفعيل" autocomplete="off" style="margin-top:8px;text-transform:uppercase" />' +
        '<div id="lic-res" class="small muted" style="min-height:18px"></div>' +
        '<button class="lic-btn" id="lic-go" type="button">تفعيل ودخول</button>' +
        '<a class="lic-btn wa" id="lic-wa" href="' + waHref(ph) + '" target="_blank" rel="noopener" ' +
          'style="display:block;text-align:center;text-decoration:none;background:#25d366;color:#fff;line-height:1.6">تواصل مع مصمم التطبيق</a>');
      var inp = document.getElementById('lic-phone');
      var res = document.getElementById('lic-res');
      function go() {
        var v = normPhone(inp.value);
        if (v.length < 9) { res.textContent = 'اكتب رقم صح.'; return; }
        var cd = document.getElementById('lic-code');
        res.textContent = 'بنتأكد من التفعيل…';
        licCheck(v, cd ? String(cd.value || '').trim().toUpperCase() : '');
      }
      document.getElementById('lic-go').addEventListener('click', go);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
      try { inp.focus(); } catch (e) { void e; }
      return;
    }

    var title = state === 'other' ? 'الرقم مربوط بجهاز تاني' : 'الرقم ده مش مفعّل';
    var body = msg || (state === 'other'
      ? 'الرقم ده متسجل على موبايل تاني. كلم صاحب التطبيق عشان يفك الربط.'
      : 'كلم صاحب الأداة عشان يفعّل الرقم.');
    licCard('<div class="lic-ico">🔒</div>' +
      '<h2>' + esc(title) + '</h2>' +
      '<p>' + esc(body) + '</p>' +
      (ph ? '<p class="lic-mail">' + esc(ph) + '</p>' : '') +
      '<button class="lic-btn" id="lic-retry" type="button">حاول تاني</button>' +
      '<a class="lic-btn wa" id="lic-wa" href="' + waHref(ph) + '" target="_blank" rel="noopener" ' +
        'style="display:block;text-align:center;text-decoration:none;background:#25d366;color:#fff;line-height:1.6">تواصل مع مصمم التطبيق</a>' +
      '<button class="lic-btn ghost" id="lic-out" type="button">خروج من الحساب</button>');
    var r = document.getElementById('lic-retry');
    if (r) r.addEventListener('click', function () {
      setStatus('busy', 'بنراجع التفعيل…');
      licPaint('ask');
    });
    var o = document.getElementById('lic-out');
    if (o) o.addEventListener('click', function () {
      licCacheClear();
      licPaint('ask');
    });
  }

  /* V.348: قفل الترخيص مفعّل. المسار: جلسة (مجهولة لو مفيش حساب) → قراءة
     licenses/{phone} (القواعد بتسمح لصاحب المستند المربوط بس) → لو القراءة
     اترفضت ومع العميل كود التفعيل، الربط الأول بيتم بـbindProof زي ما القواعد
     مصممة: الكود الصحيح يربط uid+deviceId مرة واحدة، وبعدها القراءة تشتغل.
     الكاش المحلي مهلة أوفلاين ٧ أيام من آخر تحقق ناجح أونلاين، مش دخول أبدي. */
  var LIC_BUSY = false;
  /* V.373: المالك — لو فيه ترخيص برقمه في Firestore نشتق التوكن منه،
     وإلا الطلبات تطلع legacy من غير توكن ومفيش حاجة تتكسر. */
  var LIC_OWNER_TOK_TRIED = false;
  function licOwnerToken() {
    if (LIC_OWNER_TOK_TRIED || !S.fs || !isOwnerUser()) return;
    var c = licCacheGet();
    if (c && c.tok) return;
    LIC_OWNER_TOK_TRIED = true;
    var p = normPhone(SUPPORT_WA);
    S.fs.collection('licenses').doc(p).get().then(function (snap) {
      var d = snap && snap.exists ? (snap.data() || {}) : null;
      if (d && d.active !== false && d.code) licCacheSet(p, licTokenOf(p, String(d.code)));
    }).catch(function () { void 0; });
  }
  function licCheck(phone, code) {
    var p = normPhone(phone);
    LAST_PHONE = p || '';
    if (isOwnerUser()) { licPaint('ok'); paint(); licOwnerToken(); return Promise.resolve(true); }
    if (!p) {
      if (licCacheFresh(licPhone())) { licPaint('ok'); return Promise.resolve(true); }
      licPaint('ask'); return Promise.resolve(false);
    }
    var dev = devId();
    var cache = licCacheGet() || {};
    function offlineOrAsk() {
      var d = licDecide({ docState: 'offline', phone: p, dev: dev,
        cachePhone: cache.phone || '', cacheTs: cache.ts || 0, now: Date.now() });
      if (d.allow) { licPaint('ok'); paint(); return true; }
      licPaint('locked', 'محتاج نت مرة واحدة عشان نتأكد من التفعيل. جرّب تاني لما النت يرجع.');
      return false;
    }
    if (!S.auth || !S.fs) return Promise.resolve(offlineOrAsk());
    if (LIC_BUSY) return Promise.resolve(false);
    LIC_BUSY = true;
    var ensureUser = S.user ? Promise.resolve(S.user)
      : S.auth.signInAnonymously().then(function (r) { S.user = r.user; return r.user; });
    return ensureUser.then(function (user) {
      var ref = S.fs.collection('licenses').doc(p);
      function afterRead(snap) {
        var d = snap && snap.exists ? (snap.data() || {}) : null;
        var dec = licDecide({ docState: d ? 'ok' : 'missing', docActive: d ? d.active !== false : false,
          docDevice: d ? String(d.deviceId || '') : '', dev: dev, phone: p,
          cachePhone: cache.phone || '', cacheTs: cache.ts || 0, now: Date.now() });
        if (!dec.allow) {
          if (dec.state === 'other') licPaint('other');
          else { licCacheClear(); licPaint('locked', dec.state === 'inactive'
            ? 'الرقم ده موقوف — كلم صاحب التطبيق.' : 'الرقم ده مش مفعّل — كلم صاحب التطبيق.'); }
          return false;
        }
        licCacheSet(p, d && d.code ? licTokenOf(p, String(d.code)) : ''); licPaint('ok'); paint();
        var upd = { lastSeen: Date.now() };
        if (dec.bind) upd.deviceId = dev;
        ref.update(upd).catch(function () { void 0; });
        return true;
      }
      return ref.get().then(afterRead).catch(function (e) {
        var codeStr = String((e && (e.code || e.message)) || '');
        if (/permission-denied|insufficient/i.test(codeStr)) {
          /* مستند مش مربوط بالحساب ده: الربط الأول بكود التفعيل */
          if (!code) {
            licPaint('ask', 'اكتب كود التفعيل اللي وصلك من صاحب التطبيق.');
            return false;
          }
          return ref.update({ uid: user.uid, bindProof: code, deviceId: dev, lastSeen: Date.now() })
            .then(function () { return ref.get().then(afterRead); })
            .catch(function () {
              licPaint('locked', 'كود التفعيل مش صحيح أو الرقم مش مفعّل — كلم صاحب التطبيق.');
              return false;
            });
        }
        return offlineOrAsk();
      });
    }).catch(function (e) {
      var codeStr = String((e && (e.code || e.message)) || '');
      if (/operation-not-allowed/i.test(codeStr)) {
        licPaint('locked', 'التفعيل مش جاهز من ناحية صاحب التطبيق لسه — كلمه على واتساب.');
        return false;
      }
      return offlineOrAsk();
    }).then(function (v) { LIC_BUSY = false; return v; },
            function () { LIC_BUSY = false; return false; });
  }

  /* شاشة إدارة التراخيص — لصاحب الأداة بس */
  function editLabel(ts) {
    if (!ts) return 'مش معروف';
    var d = new Date(ts);
    var now = new Date();
    var hm = d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
    var sameDay = d.toDateString() === now.toDateString();
    var y = new Date(now.getTime() - 86400000);
    if (sameDay) return 'النهاردة ' + hm;
    if (d.toDateString() === y.toDateString()) return 'امبارح ' + hm;
    return d.toLocaleDateString('ar-EG') + ' · ' + hm;
  }

  function seenLabel(ts) {
    if (!ts) return 'لسه ما فتحش';
    var d = new Date(ts);
    var now = new Date();
    var hm = d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
    var sameDay = d.toDateString() === now.toDateString();
    var y = new Date(now.getTime() - 86400000);
    if (sameDay) return 'النهاردة الساعة ' + hm;
    if (d.toDateString() === y.toDateString()) return 'امبارح الساعة ' + hm;
    return d.toLocaleDateString('ar-EG');
  }

  function openLicAdmin() {
    if (!isOwnerUser()) { adminLog('admin-denied'); return; }
    adminLog('open-admin');
    var old = document.getElementById('lic-admin');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var wrap = document.createElement('div');
    wrap.id = 'lic-admin';
    wrap.className = 'sheet';
    wrap.innerHTML = '<div class="sheet-card">' +
      '<div class="sheet-head"><div class="sheet-title">التراخيص</div>' +
      '<button class="lic-btn ghost" id="lic-x" type="button">إغلاق</button></div>' +
      '<div id="lic-count" class="small muted" style="margin-bottom:8px">…</div>' +
      '<input class="input plain" id="lic-q" placeholder="دوّر بالاسم أو الرقم" autocomplete="off" style="margin-bottom:8px" />' +
      '<button class="btn small" id="lic-add" type="button" style="width:100%">إضافة صيدلية جديدة</button>' +
      '<button class="btn soft small" id="lic-export" type="button" style="width:100%;margin-top:8px">تصدير أكواد السكربت</button>' +
      '<div id="lic-export-box" style="display:none;margin-top:8px">' +
        '<div class="small muted" id="lic-export-count"></div>' +
        '<textarea class="input plain" id="lic-export-text" readonly rows="4" dir="ltr" style="width:100%;font-size:12px"></textarea>' +
        '<div class="small muted">انسخ النص ده والزقه في خاصية LIC_CODES في خصائص السكربت زي ما هو.</div>' +
      '</div>' +
      '<div id="lic-form" style="display:none;margin-top:10px">' +
        '<input class="input plain" id="lic-name" placeholder="اسم الصيدلية" autocomplete="off" />' +
        '<input class="input plain" id="lic-phone2" inputmode="tel" placeholder="رقم الصيدلية — 01xxxxxxxxx" autocomplete="off" />' +
        '<div class="btn-row"><button class="btn small" id="lic-save" type="button">حفظ وتفعيل</button>' +
        '<button class="btn soft small" id="lic-cancel2" type="button">إلغاء</button></div>' +
      '</div>' +
      '<div id="lic-res" class="small muted"></div>' +
      '<div id="lic-list" class="small"></div></div>';
    document.body.appendChild(wrap);
    function closeIt() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.querySelector('#lic-x').addEventListener('click', closeIt);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeIt(); });
    var res = wrap.querySelector('#lic-res');
    var form = wrap.querySelector('#lic-form');
    wrap.querySelector('#lic-add').addEventListener('click', function () {
      form.style.display = form.style.display === 'none' ? 'block' : 'none';
      try { wrap.querySelector('#lic-name').focus(); } catch (e) { void e; }
    });
    wrap.querySelector('#lic-cancel2').addEventListener('click', function () { form.style.display = 'none'; });

    var ALL = [];
    var Q = '';
    function renderList() {
      var box = wrap.querySelector('#lic-list');
      var cnt = wrap.querySelector('#lic-count');
      var on = ALL.filter(function (r) { return r.active; }).length;
      cnt.textContent = ALL.length + ' صيدلية · مفعّل ' + on + ' · موقوف ' + (ALL.length - on);
      var q = String(Q || '').trim().toLowerCase();
      var rows = q ? ALL.filter(function (r) {
        return String(r.name || '').toLowerCase().indexOf(q) !== -1 || String(r.phone || '').indexOf(q) !== -1;
      }) : ALL;
      if (!ALL.length) { box.textContent = 'مفيش صيدليات متسجلة.'; return; }
      if (!rows.length) { box.textContent = 'مفيش نتيجة للبحث ده.'; return; }
      box.innerHTML = rows.map(function (r) {
          return '<div style="padding:10px 0;border-bottom:1px solid #f0f4f2">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">' +
              '<div><b>' + esc(r.name || 'من غير اسم') + '</b>' +
                '<div class="muted" dir="ltr" style="text-align:right">' + esc(r.phone) + '</div>' +
                '<div class="muted">آخر ظهور: ' + esc(seenLabel(r.seen)) + '</div>' +
                '<div class="muted">' + (r.active ? 'مفعّل' : 'موقوف') + ' · جهاز: ' + esc(r.dev ? r.dev.slice(-6) : 'مش مربوط') + '</div>' +
                '<div class="muted">كود التفعيل: ' + esc(r.code || 'مفيش — ولّد كود') + '</div>' +
                (r.recoveryCount ? '<div class="muted">استرجاع: ' + esc(r.recoveryCount) + ' مرة · آخر مرة ' + esc(seenLabel(r.lastRecoveryAt)) + '</div>' : '') +
              '</div>' +
              '<div style="display:flex;flex-direction:column;gap:6px">' +
                '<button class="btn soft small" data-act="toggle" data-p="' + esc(r.phone) + '" data-a="' + (r.active ? '0' : '1') + '" type="button">' + (r.active ? 'إيقاف' : 'تفعيل') + '</button>' +
                '<button class="btn soft small" data-act="recover" data-p="' + esc(r.phone) + '" type="button">كود استرجاع</button>' +
                '<button class="btn soft small" data-act="code" data-p="' + esc(r.phone) + '" type="button">كود تفعيل جديد</button>' +
                '<button class="btn soft small" data-act="del" data-p="' + esc(r.phone) + '" type="button">حذف</button>' +
              '</div>' +
            '</div></div>';
        }).join('');
        Array.prototype.forEach.call(box.querySelectorAll('[data-act]'), function (b) {
          b.addEventListener('click', function () {
            var p = b.getAttribute('data-p');
            var act = b.getAttribute('data-act');
            if (act === 'del' && !window.confirm('تحذف ' + p + ' من التراخيص؟')) return;
            var rec0 = ALL.filter(function (x) { return x.phone === p; })[0] || {};
            if (act === 'recover' && !window.confirm('كود استرجاع لـ' + p + '؟ الجهاز الحالي هيتفك ربطه، وكود جديد هيتولد يتربط بأول جهاز يفعّل بيه.')) return;
            res.textContent = 'بننفذ…';
            var job;
            var newCode = '';
            /* V.371: كود الاسترجاع = فك ربط + كود جديد + تسجيل العدد والتاريخ
               في تحديث واحد، فمفيش لحظة فيها جهازين شغالين مع بعض */
            if (act === 'recover') {
              newCode = licGenCode();
              job = S.fs.collection('licenses').doc(p).update(licRecoveryPatch(rec0, newCode, Date.now()));
            }
            else if (act === 'code') job = S.fs.collection('licenses').doc(p).update({ code: licGenCode(), updatedAt: Date.now() });
            else if (act === 'toggle') job = S.fs.collection('licenses').doc(p).update({ active: b.getAttribute('data-a') === '1', updatedAt: Date.now() });
            else job = S.fs.collection('licenses').doc(p).delete();
            job.then(function () {
              adminLog(act === 'del' ? 'lic-delete' : (act === 'recover' ? 'lic-recovery' : 'lic-toggle'), p);
              res.textContent = act === 'del' ? 'اتحذف: ' + p : (act === 'recover' ? 'كود الاسترجاع لـ' + p + ': ' + newCode + ' — ابعته للعميل من رقمه المسجل' : (act === 'code' ? 'اتولّد كود جديد: ' + p : 'اتغيّرت الحالة: ' + p));
              paintList();
            }).catch(function (e) { res.textContent = 'مش قادر: ' + msgOf(e); });
          });
        });
    }

    function paintList() {
      var box = wrap.querySelector('#lic-list');
      box.textContent = 'بنقرا الأرقام…';
      S.fs.collection('licenses').get().then(function (qs) {
        var rows = [];
        qs.forEach(function (doc) {
          var d = doc.data() || {};
          rows.push({ phone: doc.id, name: d.name || '', active: d.active !== false, dev: d.deviceId || '', seen: d.lastSeen || 0, code: d.code || '', uid: d.uid || '', recoveryCount: Number(d.recoveryCount) || 0, lastRecoveryAt: d.lastRecoveryAt || 0, recoveryLog: Array.isArray(d.recoveryLog) ? d.recoveryLog : [] });
        });
        rows.sort(function (a, b) { return b.seen - a.seen; });
        ALL = rows;
        renderList();
      }).catch(function (e) { box.textContent = 'مش قادر أقرا الأرقام: ' + msgOf(e); });
    }

    /* V.373: تصدير خريطة الأكواد للسكربت — للمالك بس (الشاشة كلها للمالك) */
    wrap.querySelector('#lic-export').addEventListener('click', function () {
      var text = licExportCodesText(ALL);
      var n = Object.keys(JSON.parse(text)).length;
      var box = wrap.querySelector('#lic-export-box');
      var ta = wrap.querySelector('#lic-export-text');
      box.style.display = 'block';
      wrap.querySelector('#lic-export-count').textContent =
        'عدد الأكواد المصدّرة: ' + n + ' — قارنه بـcodes_known في رد السكربت بعد اللزق.';
      ta.value = text;
      try { ta.focus(); ta.select(); } catch (e) { void e; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          res.textContent = 'اتنسخ نص أكواد السكربت (' + n + ' كود) — الزقه في LIC_CODES.';
        }).catch(function () { res.textContent = 'انسخ النص اللي ظهر يدوياً والزقه في LIC_CODES.'; });
      } else {
        res.textContent = 'انسخ النص اللي ظهر يدوياً والزقه في LIC_CODES.';
      }
    });

    var qEl = wrap.querySelector('#lic-q');
    if (qEl) qEl.addEventListener('input', function () { Q = qEl.value; renderList(); });

    wrap.querySelector('#lic-save').addEventListener('click', function () {
      var nm = String(wrap.querySelector('#lic-name').value || '').trim();
      var p = normPhone(wrap.querySelector('#lic-phone2').value);
      if (!nm) { res.textContent = 'اكتب اسم الصيدلية.'; return; }
      if (!p || p.length < 9) { res.textContent = 'اكتب رقم صح.'; return; }
      res.textContent = 'بنحفظ…';
      /* V.348: كل صيدلية جديدة بكود تفعيل — العميل بيكتبه مرة واحدة مع رقمه */
      var newCode = licGenCode();
      var payload = { name: nm, phone: p, active: true, code: newCode, deviceId: '', uid: '', updatedAt: Date.now() };
      S.fs.collection('licenses').doc(p).set(payload, { merge: true }).then(function () {
        adminLog('lic-add', p);
        res.textContent = 'اتضافت: ' + nm + ' — ' + p + ' · كود التفعيل: ' + newCode;
        form.style.display = 'none';
        wrap.querySelector('#lic-name').value = '';
        wrap.querySelector('#lic-phone2').value = '';
        paintList();
      }).catch(function (e) { res.textContent = 'مش قادر أحفظ: ' + msgOf(e); });
    });
    paintList();
  }

  /* سطر التواصل في الفوتر: بيتعمر من رقم الدعم (مش من index.html) */
  function fillFooter() {
    try {
      var box = document.getElementById('foot-contact');
      var a = document.getElementById('foot-wa');
      if (!box || !a || !SUPPORT_WA) return;
      a.href = 'https://wa.me/' + SUPPORT_WA;
      a.textContent = '0' + SUPPORT_WA.replace(/^20/, '');
      box.hidden = false;
    } catch (e) { void 0; }
  }

  /* ---------- تشغيل ---------- */
  /* V.301: مسح شيتات المالك من السحابة مرة واحدة (بعد موافقته) */
  function purgeOwnerCloudOnce() {
    if (!SHEETS_LOCAL || !S.user) return Promise.resolve();
    var email = String(S.user.email || '').toLowerCase();
    if (email !== OWNER_EMAIL) return Promise.resolve();
    var done = '';
    try { done = localStorage.getItem('wh_cloud_purged') || ''; } catch (e) {}
    if (done === '1') return Promise.resolve();
    return purgeCloudSheets().then(function (r) {
      try { localStorage.setItem('wh_cloud_purged', '1'); } catch (e) {}
      try { if (window.WHDiag && window.WHDiag.add) window.WHDiag.add('مسح الشيتات من السحابة', 'CLOUD_PURGED ' + JSON.stringify(r)); } catch (e) {}
      return r;
    }).catch(function () { return null; });
  }

  function start() {
    if (S.started) return;
    S.started = true;
    /* V.301: مفيش شيتات على السحابة خلاص — بنفضّي أي علامات مزامنة قديمة */
    if (SHEETS_LOCAL) { try { S.pending = { push: {}, del: {} }; savePending(); } catch (e) {} }
    fillFooter();
    /* V.348: دخول صاحب الأداة من لينك المالك (?owner=1) بس — مفيش زرار ظاهر
       ولا إيماءة مخفية في الواجهة العادية، ومفيش علامة بتتساب في الجلسة. */
    S.ownerGesture = OWNER_MODE;
    try { sessionStorage.removeItem('wh_owner_gesture'); } catch (e) { void 0; }
    if (!window.firebase || !window.firebase.initializeApp) {
      paint();
      /* V.348: حتى لو مكتبة Firebase محمّلتش، البوابة شغالة بمهلة الكاش */
      if (!licCacheFresh(licPhone())) licPaint('ask');
      return;
    }
    try {
      if (!window.firebase.apps || !window.firebase.apps.length) window.firebase.initializeApp(CFG);
      S.auth = window.firebase.auth();
      S.fs = window.firebase.firestore();
      try { S.fs.enablePersistence({ synchronizeTabs: true }).catch(function () { /* مش مشكلة */ }); } catch (e) { void e; }
    } catch (e) {
      setStatus('err', 'المزامنة مش اشتغلت: ' + msgOf(e));
      return;
    }
    /* رجوع من تحويل جوجل المباشر: التوكن في الرابط */
    var hashTok = takeTokenFromHash();
    if (hashTok && hashTok.access_token) {
      setStatus('busy', 'بنسجّل الدخول…');
      signInWithGoogleToken(hashTok.access_token).then(function () {
        setStatus('ok', 'تم تسجيل الدخول · دوس «اضغط للمزامنة»');
        paint();
      }).catch(function (e) { setStatus('err', msgOf(e)); paint(); });
    }

    /* رجوع من التحويل (الموبايل): لازم يتقرا عند تحميل الصفحة عشان الجلسة تكمّل */
    S.auth.getRedirectResult().then(function (res) {
      if (res && res.user) {
        S.user = res.user;
        try { localStorage.removeItem(AUTH_REDIRECT_KEY); } catch (e) { void 0; }
        setStatus('ok', 'تم تسجيل الدخول · دوس «اضغط للمزامنة»');
        paint();
        return;
      }
      /* رجعنا من تحويل جوجل من غير جلسة: مانسيبش الصفحة ساكتة */
      var at = 0;
      try { at = Number(localStorage.getItem(AUTH_REDIRECT_KEY) || 0); } catch (e) { at = 0; }
      try { localStorage.removeItem(AUTH_REDIRECT_KEY); } catch (e) { void 0; }
      if (at && (Date.now() - at) < 10 * 60 * 1000) {
        authLogFail('redirect-empty');
        setStatus('err', 'الدخول مكملش — جوجل رجّعك من غير جلسة. اضغط «دخول بحساب جوجل» تاني.');
        paint();
      }
    }).catch(function (e) {
      authLogFail(e && e.message);
      setStatus('err', 'الدخول مكملش — اضغط «دخول بحساب جوجل» تاني.');
      paint();
    });

    Promise.all([loadIndex(), loadPending()]).then(function () {
      paint();
      /* V.348: البوابة من أول لحظة — مفيش استخدام قبل التفعيل. الاستثناء:
         كاش تحقق ناجح لسه في مهلة الـ٧ أيام (يدخل ويتحقق في الخلفية)،
         أو جلسة صاحب الأداة اللي بتترجع وبتشيل البوابة لوحدها. */
      if (OWNER_MODE) { if (!isOwnerUser()) licOwnerForm(); }
      else if (!licCacheFresh(licPhone())) licPaint('ask');
      S.auth.onAuthStateChanged(function (user) {
        S.user = user || null;
        /* V.303: مسح شيتات المالك من السحابة مرة واحدة — مع أي طريقة دخول (جوجل/إيميل/جلسة محفوظة) */
        if (user) { try { purgeOwnerCloudOnce(); } catch (e) { void 0; } }
        if (user && user.isAnonymous) { licCheck(licPhone()); return; }
        if (user && !isOwnerEmail() && !licPhone()) {
          /* إيميل مش بتاع صاحب الأداة ومفيش ترخيص على الجهاز: رسالة واضحة (مش خروج —
             عشان لو ده عميل عنده كود تفعيل يقدر يفعّل بنفس الحساب) */
          try { if (window.WHDiag && window.WHDiag.add) window.WHDiag.add('دخول جوجل', 'GOOGLE_AUTH_FAILED'); } catch (e) { void 0; }
          setStatus('err', 'الإيميل ده مش صاحب الأداة — لو انت مشترك، سجّل دخولك برقم موبايلك.');
          paint();
        }
        if (!user) {
          if (S.unsub) { try { S.unsub(); } catch (e) { void e; } S.unsub = null; }
          setStatus('out', '');
          switchAccountDb(null).then(function (ch) { if (ch && ch.switched) reloadUi(); });
          licCheck(licPhone());
          return;
        }
        switchAccountDb(user.uid).then(function (ch) {
          if (ch && ch.switched) reloadUi();
          return loadPending();
        }).then(function () {
          return refreshAdmin();
        }).then(function () {
          if (isOwnerUser()) { licPaint('ok'); return true; }
          return licCheck(licPhone());
        }).then(function (licensed) {
          if (!licensed) { return; }
          setStatus('ok', 'دوس «اضغط للمزامنة» لما تحب تزامن');
        }).catch(function (e) {
          setStatus('err', msgOf(e));
        });
      });
    });
  }

  /* ---------- ربط كل كتابة محلية بالمزامنة ---------- */
  function wrap() {
    if (!DB) return;

    var _putWarehouse = DB.putWarehouse;
    DB.putWarehouse = function (wh) {
      return _putWarehouse(wh).then(function (r) {
        if (wh && wh.id) touch(wh.id);
        return r;
      });
    };

    var _importItems = DB.importItems;
    DB.importItems = function (wid, items, onp) {
      return _importItems(wid, items, onp).then(function (r) {
        touch(wid);
        return r;
      });
    };

    var _updateItem = DB.updateItem;
    DB.updateItem = function (item) {
      return _updateItem(item).then(function (r) {
        if (item && item.wid) touch(item.wid);
        return r;
      });
    };

    var _deleteItem = DB.deleteItem;
    DB.deleteItem = function (id) {
      return DB.getItems([id]).then(function (rows) {
        var wid = rows && rows[0] ? rows[0].wid : null;
        return _deleteItem(id).then(function (r) {
          if (wid) touch(wid);
          return r;
        });
      });
    };

    var _deleteWarehouse = DB.deleteWarehouse;
    DB.deleteWarehouse = function (id) {
      return _deleteWarehouse(id).then(function (r) {
        if (!S.pulling && !SHEETS_LOCAL) {
          delete S.pending.push[id];
          if (S.user) { S.pending.del[id] = 1; savePending(); paint(); }
        }
        return r;
      });
    };
  }

  wrap();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  /* V.301: مسح كل شيتات المستخدم من السحابة (users/{uid}/wh + ch). الترخيص ما بيتلمسش. */
  function purgeCloudSheets() {
    if (!S.user || !S.fs) return Promise.resolve({ ok: false, reason: 'مفيش حساب مسجّل' });
    return root().get().then(function (snap) {
      var jobs = [], count = 0;
      snap.forEach(function (d) {
        count++;
        jobs.push(d.ref.collection('ch').get().then(function (cs) {
          var dels = [];
          cs.forEach(function (c) { dels.push(c.ref.delete()); });
          return Promise.all(dels);
        }).then(function () { return d.ref.delete(); }));
      });
      return Promise.all(jobs).then(function () { return { ok: true, deleted: count }; });
    });
  }

  window.WHSync = {
    readAuth: licReadAuth,
    openAdmin: openLicAdmin,
    purgeCloudSheets: purgeCloudSheets,
    start: start,
    signIn: signIn,
    signOut: signOut,
    syncNow: syncNow,
    status: function () { return { status: S.status, msg: S.msg, user: S.user ? S.user.email : null, lastOk: S.lastOk, index: S.index }; }
  };
})();
