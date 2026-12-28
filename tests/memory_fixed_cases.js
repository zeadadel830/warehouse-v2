/* مجموعة ثابتة — مرحلة (ب): ذاكرة كل صيدلية على الجهاز
   لا تُعدَّل إلا بموافقة صاحب المشروع.
   التأكيد بالاسم الكامل بتركيزه وشكله، تراجع بلمسة،
   وسعر/عبوة اتغيّرت = نسأل تاني ما نطبقش أعمى. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) { const i = appSrc.indexOf('function ' + n + '('); if (i < 0) throw new Error(n); let j = appSrc.indexOf('{', i), d = 0; for (let k = j; k < appSrc.length; k++) { const c = appSrc[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); } } throw new Error(n); }
const names = ['memKeyOf', 'memPackNums', 'memRecordOf', 'memVerdict',
  'memExportOf', 'memImportParse', 'memLoad', 'memSaveAll', 'memConfirm', 'memUndo'];
const store = {};
const M = new Function('P', 'localStorage', 'groupKeyOf',
  'var MEM_KEY="wh_name_memory:v1"; var MEM_VER=1;\n' + names.map(ex).join('\n') +
  ';return {memKeyOf,memRecordOf,memVerdict,memExportOf,memImportParse,memLoad,memConfirm,memUndo};')(
  P,
  { getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; } },
  it => 'g:' + P.normalize(P.canonName(it.name)).replace(/ /g, ''));

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}
function cand(name, price) {
  return { name, price, groupKey: 'g:' + P.normalize(P.canonName(name)).replace(/ /g, '') };
}

/* تأكيد عادي بيتطبق في الرفعة الجاية */
M.memConfirm('VENTOCOUGH SYRUP 125 ML', { name: 'فنتوكف 125 مل شراب', price: 52 });
let v = M.memVerdict(M.memLoad(), 'VENTOCOUGH SYRUP 125 ML', [cand('فنتوكف 125 مل شراب', 52)]);
c('تأكيد بيتطبق', v.status, 'apply');

/* تركيز تاني: التأكيد ما ينطبقش أبدًا */
v = M.memVerdict(M.memLoad(), 'VENTOCOUGH SYRUP 250 ML', [cand('فنتوكف 250 مل شراب', 90)]);
c('تركيز تاني مفيش تطبيق', v.status, 'none');
c('مفتاح التركيزين مختلف', M.memKeyOf('DRUGX 50MG 20 TAB') === M.memKeyOf('DRUGX 25MG 20 TAB'), false);
c('مفتاح الشكلين مختلف', M.memKeyOf('DRUGX SYRUP 125 ML') === M.memKeyOf('DRUGX DROPS 15 ML'), false);

/* سعر اتغيّر: نسأل تاني */
v = M.memVerdict(M.memLoad(), 'VENTOCOUGH SYRUP 125 ML', [cand('فنتوكف 125 مل شراب', 60)]);
c('سعر اتغيّر نسأل', [v.status, v.why], ['ask', 'price']);

/* عبوة اتغيّرت: نسأل تاني */
M.memConfirm('CETAL ORAL DROPS 15ML', { name: 'سيتال 15 مل نقط', price: 21 });
v = M.memVerdict(M.memLoad(), 'CETAL ORAL DROPS 15ML', [cand('سيتال 30 مل نقط', 35)]);
c('عبوة اتغيّرت نسأل', v.status, 'ask');

/* الصنف اختفى من الشيتات: نسأل، ما نخمنش */
v = M.memVerdict(M.memLoad(), 'VENTOCOUGH SYRUP 125 ML', []);
c('صنف اختفى نسأل', [v.status, v.why], ['ask', 'gone']);

/* تأكيد غلط يتلغي بلمسة ويرجع مفيش */
M.memConfirm('SUGARLO PLUS 50/1000MG 30', { name: 'صنف غلط 30 قرص', price: 100 });
c('تأكيد غلط موجود', M.memVerdict(M.memLoad(), 'SUGARLO PLUS 50/1000MG 30',
  [cand('صنف غلط 30 قرص', 100)]).status, 'apply');
c('تراجع بلمسة', M.memUndo('SUGARLO PLUS 50/1000MG 30'), true);
c('بعد التراجع مفيش تطبيق', M.memVerdict(M.memLoad(), 'SUGARLO PLUS 50/1000MG 30',
  [cand('صنف غلط 30 قرص', 100)]).status, 'none');

/* تصدير/استيراد بختم نسخة */
const exp = M.memExportOf(M.memLoad(), 247);
c('تصدير فيه ختم نسخة', [exp.kind, exp.ver, exp.appEdits], ['warehouse-name-memory', 1, 247]);
const imp = M.memImportParse(JSON.parse(JSON.stringify(exp)));
c('استيراد بيرجع التأكيدات', Object.keys(imp).length, exp.records.length);
c('استيراد ملف غلط يترفض', M.memImportParse({ kind: 'other', records: [] }), null);
c('استيراد فاضي يترفض', M.memImportParse({ kind: 'warehouse-name-memory', records: [] }), null);

/* شكل تاني: التأكيد ما ينطبقش أبدًا (حكم فعلي مش مفتاح بس) */
M.memConfirm('DRUGY SYRUP 125 ML', { name: 'دراجي 125 مل شراب', price: 40 });
v = M.memVerdict(M.memLoad(), 'DRUGY DROPS 15 ML', [cand('دراجي 15 مل نقط', 25)]);
c('شكل تاني مفيش تطبيق', v.status, 'none');
v = M.memVerdict(M.memLoad(), 'DRUGY SYRUP 125 ML', [cand('دراجي 125 مل شراب', 40)]);
c('نفس الشكل بيتطبق', v.status, 'apply');

/* تصدير/استيراد بيرجّع نفس الحالة بالحرف، والحكم بعد الاستيراد زي قبله */
const before = M.memLoad();
const exp2 = M.memExportOf(before, 247);
const imp2 = M.memImportParse(JSON.parse(JSON.stringify(exp2)));
c('استيراد نفس الحالة', imp2, before);
c('حكم بعد الاستيراد زي قبله',
  M.memVerdict(imp2, 'VENTOCOUGH SYRUP 125 ML', [cand('فنتوكف 125 مل شراب', 52)]).status,
  M.memVerdict(before, 'VENTOCOUGH SYRUP 125 ML', [cand('فنتوكف 125 مل شراب', 52)]).status);

console.log('TOTAL ' + pass + '/' + (pass + fail) + (fail ? ' — FAIL' : ' ALL PASS'));
process.exit(fail ? 1 : 0);
