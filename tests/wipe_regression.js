#!/usr/bin/env node
/* اختبار ثابت: «حذف الكل» يفضل صفر بعد الريفريش وبعد قفل وفتح + ممنوع أي قراءة لبيانات المخازن من السحابة.
   بيشتغل على ملفات التطبيق نفسها (APP_DIR). مفيش أي بيانات حقيقية — كل البيانات وهمية. */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const APP_DIR = process.env.WH_APP_DIR || path.join(__dirname, '..');
const PORT = Number(process.env.WH_TEST_PORT || 8790);
const CDP = Number(process.env.WH_TEST_CDP || 9340);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'whwipe-'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let p = path.join(APP_DIR, u === '/' ? '/index.html' : u);
  if (!p.startsWith(APP_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (e, d) => {
    if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(d);
  });
});
const get = url => new Promise((res, rej) => { http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail || '' }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); }

(async () => {
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const chrome = spawn(process.env.WH_CHROME || 'google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + PROFILE, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 40 && !target; i++) { try { const l = JSON.parse(await get('http://127.0.0.1:' + CDP + '/json/list')); target = l.find(t => t.type === 'page'); } catch (e) {} if (!target) await sleep(500); }
  if (!target) { console.log('FAIL no chrome'); chrome.kill(); srv.close(); process.exit(1); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const send = (m, p) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } });
  await send('Page.enable', {}); await send('Runtime.enable', {});
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r && r.exceptionDetails) return { err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
    return r && r.result ? r.result.value : null;
  };
  const openApp = async (q) => {
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' + (q || '') });
    for (let i = 0; i < 60; i++) { await sleep(300); if (await ev('!!document.querySelector("[data-go=\\"warehouses\\"]")')) return true; }
    return false;
  };
  const dbCount = (name) => ev(`(function(){
    return new Promise(function(res){
      var rq = indexedDB.open(${JSON.stringify(name)});
      rq.onerror = function(){ res({ exists:false, warehouses:0, items:0 }); };
      rq.onsuccess = function(){ var db = rq.result;
        if (!db.objectStoreNames.contains('warehouses')) { db.close(); return res({ exists:true, warehouses:0, items:0 }); }
        var t = db.transaction(['warehouses','items'],'readonly');
        var w = t.objectStore('warehouses').count(); var it = t.objectStore('items').count();
        t.oncomplete = function(){ var o = { exists:true, warehouses:w.result, items:it.result }; db.close(); res(o); };
      };
    });
  })()`);

  // ---------- ١) سيناريو الحذف ----------
  check('التطبيق بيفتح', await openApp(), '');
  const seed = await ev(`(async function(){
    async function mk(id, nm, n) {
      await WHDB.putWarehouse({ id:id, name:nm, createdAt:Date.now(), savedAt:Date.now(), rowCount:n, status:'saved', file:nm+'.xlsx', hash:'h'+id });
      var items = []; for (var i=0;i<n;i++) items.push({ wid:id, seq:i, name:'صنف '+nm+' '+i, price:10+i, discount:i%5, unit:'علبة' });
      await WHDB.importItems(id, items);
    }
    await WHDB.useAccount(null);
    await mk('w1','مخزن أ',20); await mk('w2','مخزن ب',15); await mk('w3','مخزن ج',10);
    await WHDB.useAccount('uidTEST');
    await mk('x1','مخزن حساب ١',25); await mk('x2','مخزن حساب ٢',5);
    return { ok:true };
  })()`);
  check('تجهيز ٣ مخازن في قاعدة الجهاز + ٢ في قاعدة حساب', seed && seed.ok, JSON.stringify(seed));
  const before = await dbCount('wh_discounts_v2');
  check('قبل الحذف: قاعدة الجهاز فيها ٣ مخازن / ٤٥ صنف', before && before.warehouses === 3 && before.items === 45, JSON.stringify(before));

  // نرجع لقاعدة الجهاز ونضغط «حذف الكل» من الواجهة
  await openApp();
  const ui = await ev(`(async function(){
    document.querySelector('[data-go="warehouses"]').click();
    await new Promise(function(r){ setTimeout(r,900); });
    var btn = document.getElementById('del-all');
    if (!btn) return { err:'مفيش زرار حذف الكل' };
    btn.click();
    await new Promise(function(r){ setTimeout(r,500); });
    var yes = document.querySelector('[data-yes]');
    if (!yes) return { err:'مفيش تأكيد' };
    yes.click();
    await new Promise(function(r){ setTimeout(r,3000); });
    return { ok:true };
  })()`);
  check('«حذف الكل» من الواجهة', ui && ui.ok, JSON.stringify(ui));

  const afterDelete = await dbCount('wh_discounts_v2');
  check('بعد الحذف: ٠ مخزن / ٠ صنف', afterDelete && afterDelete.warehouses === 0 && afterDelete.items === 0, JSON.stringify(afterDelete));
  const otherDb = await dbCount('wh_discounts_v2__uidTEST');
  check('قاعدة الحساب ات مسحت كمان (٠/٠)', otherDb && otherDb.warehouses === 0 && otherDb.items === 0, JSON.stringify(otherDb));

  await openApp();
  const afterReload = await dbCount('wh_discounts_v2');
  check('بعد ريفريش: ٠ مخزن / ٠ صنف', afterReload && afterReload.warehouses === 0 && afterReload.items === 0, JSON.stringify(afterReload));
  const afterReload2 = await dbCount('wh_discounts_v2__uidTEST');
  check('بعد ريفريش: قاعدة الحساب ٠/٠', afterReload2 && afterReload2.warehouses === 0 && afterReload2.items === 0, JSON.stringify(afterReload2));

  // قفل وفتح: تاب جديد بنفس الأصل
  const nt = await send('Target.createTarget', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  await sleep(3500);
  const list = JSON.parse(await get('http://127.0.0.1:' + CDP + '/json/list'));
  const t2 = list.find(t => t.id === (nt && nt.targetId));
  let afterReopen = null;
  if (t2) {
    const ws2 = new WebSocket(t2.webSocketDebuggerUrl);
    await new Promise(r => ws2.addEventListener('open', r));
    let id2 = 0; const p2 = new Map();
    const s2 = (m, p) => new Promise(res => { const i = ++id2; p2.set(i, res); ws2.send(JSON.stringify({ id: i, method: m, params: p })); });
    ws2.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && p2.has(m.id)) { p2.get(m.id)(m.result); p2.delete(m.id); } });
    await s2('Runtime.enable', {});
    const r = await s2('Runtime.evaluate', { expression: `(function(){ return new Promise(function(res){ var rq = indexedDB.open('wh_discounts_v2'); rq.onerror=function(){res({warehouses:0,items:0});}; rq.onsuccess=function(){ var db=rq.result; if(!db.objectStoreNames.contains('warehouses')){db.close();return res({warehouses:0,items:0});} var t=db.transaction(['warehouses','items'],'readonly'); var w=t.objectStore('warehouses').count(); var it=t.objectStore('items').count(); t.oncomplete=function(){var o={warehouses:w.result,items:it.result};db.close();res(o);}; }; }); })()`, awaitPromise: true, returnByValue: true });
    afterReopen = r && r.result ? r.result.value : null;
    ws2.close();
  }
  check('بعد قفل وفتح: ٠ مخزن / ٠ صنف', afterReopen && afterReopen.warehouses === 0 && afterReopen.items === 0, JSON.stringify(afterReopen));

  // ---------- ٢) حارس السحابة: ممنوع أي قراءة لبيانات المخازن ----------
  const guardStub = `(function(){
    window.__WH_READS = { wh: 0, whGet: 0, any: 0 };
    function fakeDoc(){ return { get: function(){ window.__WH_READS.whGet++; return Promise.resolve({ exists:false, data:function(){return {};}, forEach:function(){} }); }, set: function(){ return Promise.resolve(); }, update: function(){ return Promise.resolve(); }, collection: function(){ return fakeColl(''); } }; }
    function fakeColl(name){
      if (String(name) === 'wh') window.__WH_READS.wh++;
      return {
        doc: function(){ return fakeDoc(); },
        get: function(){ if (String(name) === 'wh') window.__WH_READS.wh++; return Promise.resolve({ forEach: function(){}, size:0, docs:[], exists:false }); },
        add: function(){ return Promise.resolve(); },
        onSnapshot: function(){ return function(){}; }
      };
    }
    window.firebase = {
      apps: [], initializeApp: function(){},
      auth: function(){ return { onAuthStateChanged: function(cb){ setTimeout(function(){ cb(null); }, 100); }, getRedirectResult: function(){ return Promise.resolve(null); }, signOut: function(){ return Promise.resolve(); }, currentUser: null }; },
      firestore: function(){ return { collection: function(n){ return fakeColl(n); }, enablePersistence: function(){ return Promise.resolve(); } }; }
    };
  })();`;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: guardStub });
  await send('Network.enable', {});
  await send('Network.setBlockedURLs', { urls: ['*gstatic.com/firebasejs*'] });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  await sleep(4000);
  const guard = await ev(`(async function(){
    try { if (window.WHSync && window.WHSync.syncNow) await window.WHSync.syncNow(); } catch (e) {}
    try { if (window.WHSync && window.WHSync.start) window.WHSync.start(); } catch (e) {}
    await new Promise(function(r){ setTimeout(r,800); });
    return window.__WH_READS || { missing:true };
  })()`);
  check('مفيش أي قراءة لمجموعة wh من السحابة بعد syncNow/start', guard && !guard.missing && guard.wh === 0 && guard.whGet === 0, JSON.stringify(guard));

  // ---------- ٣) حارس الكود: SHEETS_LOCAL موجود ----------
  let syncSrc = '';
  try { syncSrc = fs.readFileSync(path.join(APP_DIR, 'sync.js'), 'utf8'); } catch (e) { syncSrc = ''; }
  check('sync.js فيه SHEETS_LOCAL = true', /var\s+SHEETS_LOCAL\s*=\s*true/.test(syncSrc), '');
  check('pushWarehouse/pullWarehouse متوقفين بـSHEETS_LOCAL', /function pushWarehouse\(wid\) \{\s*\n\s*if \(SHEETS_LOCAL\) return Promise\.resolve\(\);/.test(syncSrc) && /function pullWarehouse\(wid\) \{[\s\S]{0,120}if \(SHEETS_LOCAL\) return Promise\.resolve\(null\);/.test(syncSrc), '');
  check('نقل بيانات قديمة مقفول بـwh_wiped', /wh_wiped/.test(syncSrc), '');

  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED ' : 'ALL PASS ') + results.length + ' checks, ' + failed.length + ' failed');
  try { await send('Browser.close', {}); } catch (e) {}
  await sleep(800);
  try { chrome.kill(); } catch (e) {}
  srv.close();
  process.exit(failed.length ? 1 : 0);
})();
