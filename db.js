/* التخزين: IndexedDB.
   كل شيت = مخزن (warehouse) وكل صنف صف في store اسمه items.
   القراءة دايمًا على دفعات: مش بنحمّل الشيت كله في الذاكرة.

   قواعد الأمان (عشان باج v110 اللي ضيّع مخزن «دلة» ما يتكررش):
   - فيه إصدار لشكل البيانات (SCHEMA_VERSION) متسجل جوه الـDB نفسه.
   - أي تغيير في الشكل لازم يكون معاه دالة ترحيل صريحة في MIGRATIONS.
   - لو الشكل مش مفهوم (ناقص store أو index، أو إصدار أحدث، أو ترحيل ناقص)
     بنقفل الكتابة خالص (read-only) ونطلع رسالة واضحة — ممنوع أي كتابة فوق بيانات مش مقروءة.
   - مفيش أي مكان في الكود بيمسح أو بيعيد إنشاء الـstores أوتوماتيك. */

(function () {
  'use strict';

  var DB_NAME = 'wh_discounts_v2';
  var DB_VERSION = 2;      // إصدار قاعدة البيانات نفسها (stores/indexes)
  var SCHEMA_VERSION = 2;  // إصدار شكل البيانات اللي التطبيق ده بيكتبه

  /* اللي لازم يكون موجود. لو ناقص أي حاجة → قراءة فقط. */
  var REQUIRED = {
    warehouses: ['hash', 'createdAt'],
    items: ['widSeq', 'widReviewSeq', 'sk', 'code'],
    meta: [],
    dict: ['arKey', 'enKey']
  };

  /* ترحيلات الشكل: المفتاح = الإصدار القديم، والدالة بتحوّل للإصدار اللي بعده.
     مثال لما نغيّر الشكل لـ2:
       MIGRATIONS[1] = function (db) { ... تحويل البيانات القديمة ... };
     ومن غير ما نكتب الترحيل ده، التطبيق هيقفل الكتابة ويقول السبب. */
  var MIGRATIONS = {
    // من شكل 1 (النسخة الأولى) لشكل 2: القاموس + الباركود.
    // الـstores والفهارس الجديدة بتتعمل في onupgradeneeded، وهنا بنظبط البيانات نفسها.
    1: function (db) {
      // كل المخازن القديمة بقت شكل 2؛ مفيش حقول إجبارية جديدة على السجلات القديمة
      return new Promise(function (resolve, reject) {
        var t = db.transaction('warehouses', 'readwrite');
        var st = t.objectStore('warehouses');
        var req = st.openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (!c) return;
          var w = c.value;
          if (w.schema === undefined) { w.schema = 1; st.put(w); }
          c.continue();
        };
        t.oncomplete = function () { resolve(true); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error); };
      });
    }
  };

  var dbPromise = null;
  var dbState = { schemaVersion: null, readOnly: false, reason: '', shapeOk: true };

  function fail(e) {
    var msg = 'مش قادر أوصل لتخزين المتصفح (IndexedDB).';
    var name = e && e.name ? e.name : '';
    if (name === 'QuotaExceededError') msg = 'المساحة على الجهاز خلصت. امسح شيت قديم من «المخازن المحفوظة» وجرب تاني.';
    else if (name === 'SecurityError' || name === 'InvalidStateError') msg = 'المتصفح مانع التخزين في الوضع الحالي. لو بتتصفح في نافذة خاصة (Incognito) افتح التطبيق في نافذة عادية.';
    else if (name === 'VersionError') msg = 'في نسخة أقدم من قاعدة البيانات مفتوحة في تاب تاني. اقفل التابات التانية وجرب تاني.';
    var err = new Error(msg);
    err.detail = e ? (name ? name + ': ' : '') + (e.message || String(e)) : '';
    return err;
  }

  function readOnlyError() {
    var e = new Error(dbState.reason || 'التخزين في وضع القراءة فقط، مفيش حفظ دلوقتي.');
    e.detail = 'read-only: schema=' + dbState.schemaVersion + ' shapeOk=' + dbState.shapeOk;
    return e;
  }

  /* ---------- فحص الشكل وإصدار البيانات ---------- */
  function indexNames(db, storeName) {
    var t = db.transaction(storeName, 'readonly');
    return Array.prototype.slice.call(t.objectStore(storeName).indexNames || []);
  }

  function checkShape(db) {
    var problems = [];
    Object.keys(REQUIRED).forEach(function (s) {
      if (!db.objectStoreNames.contains(s)) {
        problems.push('مخزن البيانات «' + s + '» مش موجود');
        return;
      }
      var have = indexNames(db, s);
      REQUIRED[s].forEach(function (idx) {
        if (have.indexOf(idx) === -1) problems.push('الفهرس «' + idx + '» في «' + s + '» مش موجود');
      });
    });
    if (problems.length) {
      dbState.shapeOk = false;
      dbState.readOnly = true;
      dbState.reason = 'شكل التخزين اللي على الجهاز مختلف عن اللي التطبيق بيعرفه: ' + problems.join(' · ') +
        '. مفيش أي حاجة هتتكتب فوق البيانات دي — حدّث التطبيق أو كلّم الدعم.';
    }
  }

  function readSchemaVersion(db) {
    return new Promise(function (resolve, reject) {
      var t = db.transaction('meta', 'readonly');
      var req = t.objectStore('meta').get('schema_version');
      req.onsuccess = function () { resolve(req.result ? req.result.v : null); };
      req.onerror = function () { reject(fail(req.error)); };
    });
  }

  function writeSchemaVersion(db, v) {
    return new Promise(function (resolve, reject) {
      var t = db.transaction('meta', 'readwrite');
      t.objectStore('meta').put({ k: 'schema_version', v: v });
      t.oncomplete = function () { resolve(v); };
      t.onerror = function () { reject(fail(t.error)); };
      t.onabort = function () { reject(fail(t.error)); };
    });
  }

  function boot(db) {
    checkShape(db);
    if (dbState.readOnly) return Promise.resolve();
    return readSchemaVersion(db).then(function (cur) {
      if (cur === null || cur === undefined) {
        // أول مرة (أو قاعدة من نسخة v2 قبل ما نسجل الإصدار): الشكل مطابق، بنسجله
        return writeSchemaVersion(db, SCHEMA_VERSION).then(function () { dbState.schemaVersion = SCHEMA_VERSION; });
      }
      dbState.schemaVersion = cur;
      if (cur === SCHEMA_VERSION) return null;
      if (cur > SCHEMA_VERSION) {
        dbState.readOnly = true;
        dbState.reason = 'البيانات اللي على الجهاز مكتوبة بشكل أحدث (شكل ' + cur + ') من التطبيق ده (شكل ' + SCHEMA_VERSION + '). حدّث التطبيق قبل أي حفظ — مفيش أي كتابة هتحصل دلوقتي.';
        return null;
      }
      var migrate = MIGRATIONS[cur];
      if (typeof migrate !== 'function') {
        dbState.readOnly = true;
        dbState.reason = 'شكل التخزين اتغير من غير ترحيل (من شكل ' + cur + ' لشكل ' + SCHEMA_VERSION + '). التطبيق مش هيكتب فوق البيانات القديمة.';
        return null;
      }
      return Promise.resolve(migrate(db)).then(function () {
        return writeSchemaVersion(db, SCHEMA_VERSION);
      }).then(function () {
        dbState.schemaVersion = SCHEMA_VERSION;
      }).catch(function (e) {
        dbState.readOnly = true;
        dbState.reason = 'ترحيل البيانات فشل (' + ((e && e.message) || e) + '). مفيش أي حاجة هتتكتب فوق البيانات القديمة.';
      });
    }).catch(function (e) {
      dbState.readOnly = true;
      dbState.reason = 'مش قادر أقرا إصدار شكل البيانات: ' + ((e && e.message) || e);
    });
  }

  /* اسم قاعدة البيانات بيتغيّر حسب الحساب: كل حساب له قاعدة لوحده على نفس الجهاز */
  var dbName = DB_NAME;

  function currentName() { return dbName; }

  function guestName() { return DB_NAME; }

  function nameFor(uid) { return uid ? (DB_NAME + '__' + String(uid).replace(/[^A-Za-z0-9_-]/g, '')) : DB_NAME; }

  /* فتح قاعدة حساب: بيقفل المفتوحة، بينضّف الحالة، وبيفتح الجديدة */
  function useAccount(uid) {
    var target = nameFor(uid);
    if (target === dbName && dbPromise) return Promise.resolve({ switched: false, name: dbName });
    var prev = dbPromise;
    dbName = target;
    dbPromise = null;
    dbState.schemaVersion = 0;
    dbState.readOnly = false;
    dbState.reason = '';
    dbState.shapeOk = true;
    var closePrev = prev ? prev.then(function (db) {
      try { db.close(); } catch (e) { void e; }
    }).catch(function () { /* لو فشل الفتح الأولاني مش مشكلة */ }) : Promise.resolve();
    return closePrev.then(function () { return open(); }).then(function () {
      return { switched: true, name: dbName };
    });
  }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        var e = new Error('المتصفح ده مش بيدعم IndexedDB، ومش ممكن نحفظ الشيتات.');
        e.detail = 'indexedDB is undefined';
        reject(e);
        return;
      }
      var req = window.indexedDB.open(dbName, DB_VERSION);
      req.onupgradeneeded = function () {
        // بنعمل الـstores بس لو مش موجودة — مفيش مسح ولا إعادة إنشاء
        var db = req.result;
        if (!db.objectStoreNames.contains('warehouses')) {
          var wh = db.createObjectStore('warehouses', { keyPath: 'id' });
          wh.createIndex('hash', 'hash', { unique: false });
          wh.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('items')) {
          var items = db.createObjectStore('items', { keyPath: 'id', autoIncrement: true });
          items.createIndex('widSeq', ['wid', 'seq'], { unique: false });
          items.createIndex('widReviewSeq', ['wid', 'needsReview', 'seq'], { unique: false });
          items.createIndex('sk', 'searchKeys', { unique: false, multiEntry: true });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'k' });
        }
        if (!db.objectStoreNames.contains('dict')) {
          var dict = db.createObjectStore('dict', { keyPath: 'key' });
          dict.createIndex('arKey', 'arKey', { unique: false });
          dict.createIndex('enKey', 'enKey', { unique: false });
        }
        // فهرس الباركود (إضافة بس — مفيش أي حذف)
        if (db.objectStoreNames.contains('items')) {
          var itStore = req.transaction.objectStore('items');
          var names = Array.prototype.slice.call(itStore.indexNames || []);
          if (names.indexOf('code') === -1) {
            itStore.createIndex('code', 'code', { unique: false });
          }
        }
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { try { db.close(); } catch (e) { void e; } };
        boot(db).then(function () { resolve(db); });
      };
      req.onerror = function () { reject(fail(req.error)); };
      req.onblocked = function () {
        var e = new Error('في تاب تاني فاتح التطبيق بيمنع تحديث قاعدة البيانات. اقفله وجرب تاني.');
        e.detail = 'onblocked';
        reject(e);
      };
    });
    return dbPromise;
  }

  function store(name, mode) {
    return open().then(function (db) { return db.transaction(name, mode || 'readonly').objectStore(name); });
  }

  /* معاملة كاملة: بنستنى oncomplete عشان نعرف إن الكتابة اتحفظت فعلًا */
  function run(storeNames, mode, work) {
    if (mode === 'readwrite' && dbState.readOnly) return Promise.reject(readOnlyError());
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(storeNames, mode);
        var out;
        t.oncomplete = function () { resolve(out); };
        t.onerror = function () { reject(fail(t.error)); };
        t.onabort = function () { reject(fail(t.error)); };
        try {
          out = work(t);
        } catch (e) {
          try { t.abort(); } catch (e2) { void e2; }
          reject(fail(e));
        }
      });
    });
  }

  function getOut(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(fail(req.error)); };
    });
  }

  /* ---------- فحص سجل المخزن ---------- */
  function warehouseProblems(wh) {
    var p = [];
    if (!wh || typeof wh !== 'object') return ['مفيش سجل'];
    if (typeof wh.id !== 'string' || !wh.id) p.push('المعرّف ناقص');
    if (typeof wh.name !== 'string' || !wh.name.trim()) p.push('الاسم ناقص');
    if (typeof wh.createdAt !== 'number') p.push('تاريخ الإنشاء ناقص');
    if (typeof wh.rowCount !== 'number') p.push('عدد الأصناف ناقص');
    if (wh.status && wh.status !== 'draft' && wh.status !== 'saved') p.push('حالة غير معروفة: ' + wh.status);
    return p;
  }

  function annotate(wh) {
    var p = warehouseProblems(wh);
    if (p.length) wh.__broken = p.join(' · ');
    return wh;
  }

  /* ---------- مخازن ---------- */
  function putWarehouse(wh) {
    var p = warehouseProblems(wh);
    if (p.length) {
      var e = new Error('مش هينفع نحفظ المخزن ده: ' + p.join(' · '));
      e.detail = 'invalid warehouse record';
      return Promise.reject(e);
    }
    return run('warehouses', 'readwrite', function (t) { t.objectStore('warehouses').put(wh); return wh; });
  }

  function getWarehouse(id) {
    return store('warehouses').then(function (s) { return getOut(s.get(id)); }).then(function (wh) {
      if (!wh) return null;
      annotate(wh);
      if (wh.__broken) {
        var e = new Error('سجل المخزن ده مش مقروء (' + wh.__broken + '). مش هنكتب فوقه ولا هنمسحه.');
        e.detail = 'broken warehouse ' + id;
        throw e;
      }
      return wh;
    });
  }

  function listWarehouses() {
    return run('warehouses', 'readonly', function (t) {
      return getOut(t.objectStore('warehouses').getAll());
    }).then(function (all) {
      return (all || []).map(annotate).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    });
  }

  function findByHash(hash) {
    if (!hash) return Promise.resolve(null);
    return run('warehouses', 'readonly', function (t) {
      return getOut(t.objectStore('warehouses').index('hash').getAll(hash));
    }).then(function (list) {
      var arr = (list || []).map(annotate);
      var saved = arr.filter(function (w) { return w.status !== 'draft'; });
      return saved.length ? saved[0] : (arr.length ? arr[0] : null);
    });
  }

  function deleteWarehouse(id) {
    return run(['warehouses', 'items'], 'readwrite', function (t) {
      var items = t.objectStore('items');
      var idx = items.index('widSeq');
      var range = IDBKeyRange.bound([id, -1], [id, Number.MAX_SAFE_INTEGER]);
      var cur = idx.openKeyCursor(range);
      var deleted = 0;
      cur.onsuccess = function () {
        var c = cur.result;
        if (!c) return;
        items.delete(c.primaryKey);
        deleted++;
        c.continue();
      };
      t.objectStore('warehouses').delete(id);
      return deleted;
    });
  }

  /* مسح أصناف مخزن واحد من غير ما نلمس سجله (بيستخدمه التنزيل من السحابة) */
  function clearItems(wid) {
    if (dbState.readOnly) return Promise.reject(readOnlyError());
    return run('items', 'readwrite', function (t) {
      var items = t.objectStore('items');
      var idx = items.index('widSeq');
      var range = IDBKeyRange.bound([wid, -1], [wid, Number.MAX_SAFE_INTEGER]);
      var cur = idx.openKeyCursor(range);
      var deleted = 0;
      cur.onsuccess = function () {
        var c = cur.result;
        if (!c) return;
        items.delete(c.primaryKey);
        deleted++;
        c.continue();
      };
      return deleted;
    });
  }

  /* ---------- أصناف ---------- */
  function importItems(wid, items, onProgress) {
    if (dbState.readOnly) return Promise.reject(readOnlyError());
    var CHUNK = 400;
    var i = 0;
    var P = window.WHParse;

    function step() {
      if (i >= items.length) return Promise.resolve(items.length);
      var slice = items.slice(i, i + CHUNK);
      var startAt = i;
      return run('items', 'readwrite', function (t) {
        var s = t.objectStore('items');
        for (var k = 0; k < slice.length; k++) {
          var it = slice[k];
          s.add({
            wid: wid,
            seq: startAt + k,
            name: it.name,
            price: it.price,
            discount: it.discount,
            oldPrice: it.oldPrice,
            oldDiscount: it.oldDiscount,
            needsReview: it.needsReview ? 1 : 0,
            flag: it.flag || '',
            code: it.code || '',
            arKey: P.arKeyOf(it.name),
            enKey: P.enKeyOf(it.name),
            searchKeys: P.searchKeys([it.name]),
            sk: P.skeletonOf(it.name),   /* V.338: هيكل الحروف وقت الرفع */
            crop: it.crop || ''          /* V.338: قصاصة صورة الصف للمراجعة */
          });
        }
      }).then(function () {
        i += slice.length;
        if (onProgress) onProgress(i, items.length);
        return step();
      });
    }
    return step();
  }

  /* إضافة صفوف لمخزن موجود بداية من seq معيّن (للدمج في الاسترجاع) */
  function appendItems(wid, items, startSeq, onProgress) {
    if (dbState.readOnly) return Promise.reject(readOnlyError());
    var CHUNK = 400;
    var i = 0;
    var P = window.WHParse;
    var base = typeof startSeq === 'number' ? startSeq : 0;

    function step() {
      if (i >= items.length) return Promise.resolve(items.length);
      var slice = items.slice(i, i + CHUNK);
      var at = base + i;
      return run('items', 'readwrite', function (t) {
        var s = t.objectStore('items');
        for (var k = 0; k < slice.length; k++) {
          var it = slice[k];
          s.add({
            wid: wid,
            seq: at + k,
            name: it.name,
            price: it.price,
            discount: it.discount,
            oldPrice: it.oldPrice,
            oldDiscount: it.oldDiscount,
            needsReview: it.needsReview ? 1 : 0,
            flag: it.flag || '',
            code: it.code || '',
            arKey: P.arKeyOf(it.name),
            enKey: P.enKeyOf(it.name),
            searchKeys: P.searchKeys([it.name]),
            sk: P.skeletonOf(it.name),   /* V.361: المسترجع من المتجاهل يدخل البحث بهيكله */
            crop: it.crop || ''          /* V.361: قصاصة الخلية تفضل معاه في المراجعة */
          });
        }
      }).then(function () {
        i += slice.length;
        if (onProgress) onProgress(i, items.length);
        return step();
      });
    }
    return step();
  }

  function countItems(wid, reviewOnly) {
    return store('items').then(function (s) {
      var idx = s.index(reviewOnly ? 'widReviewSeq' : 'widSeq');
      var range = reviewOnly
        ? IDBKeyRange.bound([wid, 1, -1], [wid, 1, Number.MAX_SAFE_INTEGER])
        : IDBKeyRange.bound([wid, -1], [wid, Number.MAX_SAFE_INTEGER]);
      return getOut(idx.count(range));
    });
  }

  /* دفعة صفوف بتبدأ من seq معيّن */
  function pageItems(wid, opts) {
    opts = opts || {};
    var from = typeof opts.fromSeq === 'number' ? opts.fromSeq : 0;
    var limit = opts.limit || 40;
    return store('items').then(function (s) {
      var idx = s.index(opts.reviewOnly ? 'widReviewSeq' : 'widSeq');
      var range = opts.reviewOnly
        ? IDBKeyRange.bound([wid, 1, from], [wid, 1, Number.MAX_SAFE_INTEGER])
        : IDBKeyRange.bound([wid, from], [wid, Number.MAX_SAFE_INTEGER]);
      return getOut(idx.getAll(range, limit));
    });
  }

  function updateItem(item) {
    return run('items', 'readwrite', function (t) {
      var rec = {
        id: item.id,
        wid: item.wid,
        seq: item.seq,
        name: item.name,
        price: item.price,
        discount: item.discount,
        oldPrice: item.oldPrice,
        oldDiscount: item.oldDiscount,
        needsReview: item.needsReview ? 1 : 0,
        flag: item.flag || '',
        code: item.code || '',
        arKey: window.WHParse.arKeyOf(item.name),
        enKey: window.WHParse.enKeyOf(item.name),
        searchKeys: window.WHParse.searchKeys([item.name]),
        sk: item.sk || window.WHParse.skeletonOf(item.name),   /* V.338 */
        crop: item.crop || ''
      };
      t.objectStore('items').put(rec);
      return rec;
    });
  }

  /* V.338: بيحسب الهيكل للأصناف القديمة ويحفظه من غير ما يمس باقي الحقول */
  function setItemSk(id, sk) {
    return run('items', 'readwrite', function (t) {
      var store = t.objectStore('items');
      var g = store.get(id);
      g.onsuccess = function () {
        var rec = g.result;
        if (!rec || !sk) return;
        rec.sk = sk;
        store.put(rec);
      };
      return true;
    });
  }

  function deleteItem(id) {
    return run('items', 'readwrite', function (t) { t.objectStore('items').delete(id); return true; });
  }

  function getItems(ids) {
    if (!ids || !ids.length) return Promise.resolve([]);
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction('items', 'readonly');
        var s = t.objectStore('items');
        var out = [];
        t.oncomplete = function () { resolve(out); };
        t.onerror = function () { reject(fail(t.error)); };
        ids.forEach(function (id) {
          var r = s.get(id);
          r.onsuccess = function () { if (r.result) out.push(r.result); };
        });
      });
    });
  }

  /* بحث: بنجيب مفاتيح الأصناف اللي فيها كلمة بتبدأ بالحرف/الكلمة المطلوبة */
  function searchIds(tokens, capPerToken) {
    capPerToken = capPerToken || 4000;
    if (!tokens || !tokens.length) return Promise.resolve([]);
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction('items', 'readonly');
        var idx = t.objectStore('items').index('sk');
        var sets = tokens.map(function () { return null; });
        var pending = tokens.length;

        t.onerror = function () { reject(fail(t.error)); };

        tokens.forEach(function (tok, ti) {
          var range = IDBKeyRange.bound(tok, tok + '\uffff');
          var req = idx.getAllKeys(range, capPerToken);
          req.onsuccess = function () {
            var set = new Set(req.result || []);
            sets[ti] = set;
            pending--;
            if (pending === 0) {
              // تقاطع: الصنف لازم يطابق كل الكلمات
              var first = sets[0] || new Set();
              var result = [];
              first.forEach(function (id) {
                for (var k = 1; k < sets.length; k++) {
                  if (!sets[k] || !sets[k].has(id)) return;
                }
                result.push(id);
              });
              resolve(result);
            }
          };
          req.onerror = function () { reject(fail(req.error)); };
        });
      });
    });
  }

  /* ---------- meta ---------- */
  function metaGet(k) {
    return store('meta').then(function (s) { return getOut(s.get(k)); }).then(function (r) { return r ? r.v : null; });
  }

  function metaSet(k, v) {
    return run('meta', 'readwrite', function (t) { t.objectStore('meta').put({ k: k, v: v }); return v; });
  }

  function estimate() {
    if (navigator.storage && navigator.storage.estimate) {
      return navigator.storage.estimate().catch(function () { return null; });
    }
    return Promise.resolve(null);
  }

  /* نقل بيانات القاعدة القديمة (اللي قبل فصل الحسابات) لقاعدة الحساب — مرة واحدة.
     القاعدة القديمة ما بتتمسحش ولا بتتعدل، بتفضل نسخة احتياطية. */
  /* V.304: مسح كل قواعد البيانات المحلية — قاعدة الجهاز وكل قواعد الحسابات.
     «حذف الكل» لازم يمسح كل حاجة، وإلا قاعدة تانية ترجّع البيانات عند الدخول. */
  function delDbByName(name) {
    return new Promise(function (resolve) {
      try {
        var r = window.indexedDB.deleteDatabase(name);
        r.onsuccess = function () { resolve({ name: name, ok: true }); };
        r.onerror = function () { resolve({ name: name, ok: false }); };
        r.onblocked = function () { resolve({ name: name, ok: false, blocked: true }); };
      } catch (e) { resolve({ name: name, ok: false }); }
    });
  }

  function wipeAll() {
    var closeCur = dbPromise ? dbPromise.then(function (db) { try { db.close(); } catch (e) { void e; } }).catch(function () {}) : Promise.resolve();
    return closeCur.then(function () {
      dbPromise = null;
      dbState.schemaVersion = 0;
      function del(names) {
        var uniq = [];
        (names || []).forEach(function (n) { if (n && uniq.indexOf(n) === -1) uniq.push(n); });
        return Promise.all(uniq.map(delDbByName)).then(function (res) {
          var okNames = res.filter(function (r) { return r.ok; }).map(function (r) { return r.name; });
          var badNames = res.filter(function (r) { return !r.ok; }).map(function (r) { return r.name; });
          return { deleted: okNames, failed: badNames };
        });
      }
      if (!window.indexedDB || !window.indexedDB.databases) {
        var known = [DB_NAME];
        try { var u = localStorage.getItem('wh_last_uid'); if (u) known.push(nameFor(u)); } catch (e) { void e; }
        return del(known);
      }
      return window.indexedDB.databases().then(function (list) {
        var names = (list || []).map(function (x) { return x && x.name; }).filter(function (n) { return n && n.indexOf(DB_NAME) === 0; });
        if (names.indexOf(DB_NAME) === -1) names.push(DB_NAME);
        return del(names);
      }).catch(function () {
        var known = [DB_NAME];
        try { var u2 = localStorage.getItem('wh_last_uid'); if (u2) known.push(nameFor(u2)); } catch (e) { void e; }
        return del(known);
      });
    });
  }

  function copyFromGuest(onProgress) {
    return copyFromDb(DB_NAME, onProgress);
  }

  /* نسخ بيانات قاعدة تانية (زي حساب قديم على نفس الجهاز) لقاعدة الحساب الحالي */
  function copyFromDb(srcName, onProgress) {
    var target = dbName;
    if (!srcName || target === srcName) return Promise.resolve({ copied: 0, skipped: 'same-db' });
    return new Promise(function (resolve, reject) {
      var req = window.indexedDB.open(srcName, DB_VERSION);
      req.onerror = function () { resolve({ copied: 0, skipped: 'no-source' }); };
      req.onupgradeneeded = function () { resolve({ copied: 0, skipped: 'no-source' }); };
      req.onsuccess = function () {
        var gdb = req.result;
        try {
          if (!gdb.objectStoreNames.contains('warehouses')) { gdb.close(); resolve({ copied: 0, skipped: 'no-guest' }); return; }
        } catch (e) { try { gdb.close(); } catch (e2) { void e2; } resolve({ copied: 0, skipped: 'no-guest' }); return; }
        var gt = gdb.transaction(['warehouses', 'items'], 'readonly');
        var whReq = gt.objectStore('warehouses').getAll();
        var itemReq = gt.objectStore('items').getAll();
        gt.oncomplete = function () {
          var whs = whReq.result || [];
          var items = itemReq.result || [];
          try { gdb.close(); } catch (e) { void e; }
          if (!whs.length) { resolve({ copied: 0, skipped: 'empty-guest' }); return; }
          /* بنكتب في قاعدة الحساب: المخازن الأول، وبعدها الأصناف على دفعات */
          var i = 0;
          var CHUNK = 1500;
          function step() {
            if (i >= items.length) return Promise.resolve();
            var slice = items.slice(i, i + CHUNK);
            i += CHUNK;
            return run(['items'], 'readwrite', function (t) {
              var st = t.objectStore('items');
              slice.forEach(function (it) { st.put(it); });
            }).then(function () {
              if (onProgress) onProgress(Math.min(100, Math.round(i / items.length * 100)));
              return step();
            });
          }
          run(['warehouses'], 'readwrite', function (t) {
            var st = t.objectStore('warehouses');
            whs.forEach(function (w) { st.put(w); });
          }).then(step).then(function () {
            resolve({ copied: whs.length, items: items.length });
          }).catch(reject);
        };
        gt.onerror = function () { try { gdb.close(); } catch (e) { void e; } resolve({ copied: 0, skipped: 'guest-read-error' }); };
      };
    });
  }

  function state() {
    return {
      schemaVersion: dbState.schemaVersion,
      expectedSchema: SCHEMA_VERSION,
      readOnly: dbState.readOnly,
      reason: dbState.reason,
      shapeOk: dbState.shapeOk
    };
  }

  /* ---------- القاموس عربي ↔ إنجليزي ---------- */
  function dictAll() {
    return run('dict', 'readonly', function (t) {
      return getOut(t.objectStore('dict').getAll());
    }).then(function (list) { return list || []; });
  }

  function dictPut(entry) {
    return run('dict', 'readwrite', function (t) { t.objectStore('dict').put(entry); return entry; });
  }

  function dictPutMany(entries) {
    if (!entries || !entries.length) return Promise.resolve(0);
    return run('dict', 'readwrite', function (t) {
      var st = t.objectStore('dict');
      entries.forEach(function (e) { st.put(e); });
      return entries.length;
    });
  }

  function dictDelete(key) {
    return run('dict', 'readwrite', function (t) { t.objectStore('dict').delete(key); return true; });
  }

  /* ---------- البحث بالباركود ---------- */
  function findByCode(code) {
    var c = String(code || '').trim();
    if (!c) return Promise.resolve([]);
    return run('items', 'readonly', function (t) {
      return getOut(t.objectStore('items').index('code').getAll(c));
    }).then(function (l) { return l || []; });
  }

  window.WHDB = {
    dictAll: dictAll,
    dictPut: dictPut,
    dictPutMany: dictPutMany,
    dictDelete: dictDelete,
    findByCode: findByCode,
    open: open,
    useAccount: useAccount,
    nameFor: nameFor,
    currentName: currentName,
    guestName: guestName,
    copyFromGuest: copyFromGuest,
    wipeAll: wipeAll,
    copyFromDb: copyFromDb,
    nameFor: nameFor,
    state: state,
    schemaVersion: SCHEMA_VERSION,
    putWarehouse: putWarehouse,
    getWarehouse: getWarehouse,
    listWarehouses: listWarehouses,
    findByHash: findByHash,
    deleteWarehouse: deleteWarehouse,
    clearItems: clearItems,
    importItems: importItems,
    appendItems: appendItems,
    countItems: countItems,
    pageItems: pageItems,
    updateItem: updateItem,
    setItemSk: setItemSk,
    deleteItem: deleteItem,
    getItems: getItems,
    searchIds: searchIds,
    metaGet: metaGet,
    metaSet: metaSet,
    estimate: estimate
  };
})();
