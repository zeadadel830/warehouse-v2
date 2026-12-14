/* التخزين: IndexedDB.
   كل شيت = مخزن (warehouse) وكل صنف صف في store اسمه items.
   القراءة دايمًا على دفعات: مش بنحمّل الشيت كله في الذاكرة. */
(function () {
  'use strict';

  var DB_NAME = 'wh_discounts_v2';
  var DB_VERSION = 1;
  var dbPromise = null;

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

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        var e = new Error('المتصفح ده مش بيدعم IndexedDB، ومش ممكن نحفظ الشيتات.');
        e.detail = 'indexedDB is undefined';
        reject(e);
        return;
      }
      var req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (ev) {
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
        void ev;
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { try { db.close(); } catch (e) { void e; } };
        resolve(db);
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

  /* ---------- مخازن ---------- */
  function putWarehouse(wh) {
    return run('warehouses', 'readwrite', function (t) { t.objectStore('warehouses').put(wh); return wh; });
  }

  function getWarehouse(id) {
    return store('warehouses').then(function (s) { return getOut(s.get(id)); });
  }

  function listWarehouses() {
    return run('warehouses', 'readonly', function (t) {
      return getOut(t.objectStore('warehouses').getAll());
    }).then(function (all) {
      return (all || []).sort(function (a, b) { return b.createdAt - a.createdAt; });
    });
  }

  function findByHash(hash) {
    if (!hash) return Promise.resolve(null);
    return run('warehouses', 'readonly', function (t) {
      return getOut(t.objectStore('warehouses').index('hash').getAll(hash));
    }).then(function (list) {
      var arr = list || [];
      // المسودات القديمة مش بتتحسب كتكرار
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

  /* ---------- أصناف ---------- */
  function importItems(wid, items, onProgress) {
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
            searchKeys: P.searchKeys([it.name])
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
        searchKeys: window.WHParse.searchKeys([item.name])
      };
      t.objectStore('items').put(rec);
      return rec;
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

  window.WHDB = {
    open: open,
    putWarehouse: putWarehouse,
    getWarehouse: getWarehouse,
    listWarehouses: listWarehouses,
    findByHash: findByHash,
    deleteWarehouse: deleteWarehouse,
    importItems: importItems,
    countItems: countItems,
    pageItems: pageItems,
    updateItem: updateItem,
    deleteItem: deleteItem,
    getItems: getItems,
    searchIds: searchIds,
    metaGet: metaGet,
    metaSet: metaSet,
    estimate: estimate
  };
})();
