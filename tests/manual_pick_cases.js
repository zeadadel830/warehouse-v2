/* مجموعة ثابتة — V.370: اختيار يدوي لصنف مفيش مطابقة أو اقتراحه ضعيف
   المستخدم يبحث ويختار الصح بنفسه، الاختيار يتأكد ويتحفظ في ذاكرة
   التأكيدات ويتطابق المرة الجاية، والتراجع يرجعه مراجعة.
   أسماء synthetic بس — مفيش شيت حقيقي. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) { const i = appSrc.indexOf('function ' + n + '('); if (i < 0) throw new Error(n); let j = appSrc.indexOf('{', i), d = 0; for (let k = j; k < appSrc.length; k++) { const c = appSrc[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); } } throw new Error(n); }
const names = ['memKeyOf', 'memPackNums', 'memRecordOf', 'memVerdict',
  'memLoad', 'memSaveAll', 'memConfirm', 'memUndo',
  'manualPickSearch', 'manualPickApply', 'manualPickUndo'];
const store = {};
const M = new Function('P', 'localStorage', 'groupKeyOf',
  'var MEM_KEY="wh_name_memory:v1"; var MEM_VER=1;\n' +
  names.map(ex).join('\n') +
  ';return {memVerdict,memLoad,manualPickSearch,manualPickApply,manualPickUndo};')(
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
function entry(id, wid, raw) {
  const n = P.normalize(P.canonName(raw));
  return { id, wid, raw, n, compact: n.replace(/ /g, ''),
    al: n.split(' ').filter(x => x.length >= 3)
      .reduce((acc, x) => acc.concat(P.aliasForms(x)), []) };
}
const corpus = [
  entry(1, 'a', 'دراج اكس 50 مجم 20 قرص'),
  entry(2, 'b', 'دراج اكس 50 مجم 20 قرص'),
  entry(3, 'a', 'دراج اكس 25 مجم 20 قرص'),
  entry(4, 'a', 'صنف تاني 10 مجم 30 كبسولة')
];
function cand(name, price) {
  return { name, price, groupKey: 'g:' + P.normalize(P.canonName(name)).replace(/ /g, '') };
}

/* البحث اليدوي يلاقي التركيزين، والمستخدم هو اللي يختار */
let hits = M.manualPickSearch(corpus, 'دراج اكس', 30);
c('بحث يدوي يلاقي الصنف', hits.length >= 3, true);
c('بحث قصير قوي مفيش نتايج', M.manualPickSearch(corpus, 'د', 30), []);
hits = M.manualPickSearch(corpus, 'د ر ا ج', 30);
c('بحث حروف متقطعة يلاقي', hits.length >= 1, true);

/* اختيار صنف لاسم مفيش مطابقة → يتأكد ويتحفظ */
const row = { raw: 'DRUGX 50MG 20 TAB', item: null, cells: [], review: true };
const picked = { id: 1, wid: 'a', name: 'دراج اكس 50 مجم 20 قرص', price: 80, discount: 25 };
const cells = [{ wid: 'a', wh: 'مخزن أ', name: picked.name, final: 60, price: 80, disc: 25 }];
const rec = M.manualPickApply(row, picked, cells);
c('اختيار يدوي اتحفظ', !!rec, true);
c('الصف بقى مؤكد مش مراجعة', [row.review, row.confirmed, row.manualPick], [false, true, true]);
c('الصنف المختار هو المعروض', row.item.name, picked.name);

/* المرة الجاية يتطابق من الذاكرة (شارة «طابق من ذاكرتك») */
let v = M.memVerdict(M.memLoad(), 'DRUGX 50MG 20 TAB', [cand('دراج اكس 50 مجم 20 قرص', 80)]);
c('المرة الجاية من الذاكرة', v.status, 'apply');

/* تركيز مختلف ما يتلخبطش أبدًا */
v = M.memVerdict(M.memLoad(), 'DRUGX 25MG 20 TAB', [cand('دراج اكس 25 مجم 20 قرص', 50)]);
c('تركيز تاني مفيش تطبيق', v.status, 'none');

/* التراجع يرجعه مراجعة ويمسح التأكيد */
c('تراجع بدوسة', M.manualPickUndo(row), true);
c('بعد التراجع مراجعة تاني', [row.review, row.confirmed, row.manualPick], [true, false, false]);
v = M.memVerdict(M.memLoad(), 'DRUGX 50MG 20 TAB', [cand('دراج اكس 50 مجم 20 قرص', 80)]);
c('بعد التراجع مفيش تطبيق من الذاكرة', v.status, 'none');

/* واجهة الاختيار موجودة في الشاشة */
c('زرار ابحث واختار موجود', appSrc.includes('ابحث واختار'), true);
c('شارة اخترته بنفسك موجودة', appSrc.includes('اخترته بنفسك'), true);

console.log('TOTAL ' + pass + '/' + (pass + fail) + (fail ? ' — FAIL' : ' ALL PASS'));
process.exit(fail ? 1 : 0);
