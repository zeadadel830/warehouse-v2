/* V.350: قراءة الخصم المركب + الخصم المشكوك المقلوب + تنبيه البعيد عن الباقي.
   حالة زياد: كولد كنترول — آسيا 39٪، كلاود 37.50٪، الأندلس 38٪، دلة 5.37٪
   (سعر 32 ← صافي 30.28). 5.37 هي قلب 37.5 في طبقة نص PDF.
   بيشغّل parse.js الحقيقي + دوال الشك/التنبيه الحقيقية من app.js. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) { const i = appSrc.indexOf('function ' + n + '('); if (i < 0) return null; let j = appSrc.indexOf('{', i), d = 0; for (let k = j; k < appSrc.length; k++) { const c = appSrc[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); } } return null; }
const parts = ['numSuspect', 'discSwapOf', 'discSuspectOf', 'rowDiscFlags', 'resolveDecimalDoubts', 'refreshNumFlags'].map(ex);
if (parts.some(x => !x)) { console.log('SKIP: دوال الخصم المشكوك مش موجودة في النسخة دي'); process.exit(2); }
const M = new Function('P', parts.join('\n') + ';return {discSwapOf:discSwapOf,discSuspectOf:discSuspectOf,rowDiscFlags:rowDiscFlags,resolveDecimalDoubts:resolveDecimalDoubts,refreshNumFlags:refreshNumFlags};')(P);

const cases = [];
function c(name, got, want) { cases.push({ name, ok: got === want, got, want }); }
const eff = (a, b) => Math.round((1 - (1 - a / 100) * (1 - b / 100)) * 10000) / 100;

/* ١) الخصم المركب بكل صيغه — الفعّال متماثل فالترتيب مش بيفرق */
c('مركب 37/5', P.toDiscount('37/5'), eff(37, 5));
c('مركب مقلوب 5/37 نفس الفعّال', P.toDiscount('5/37'), eff(37, 5));
c('مركب 37+5', P.toDiscount('37+5'), eff(37, 5));
c('مركب بمسافة 37 5', P.toDiscount('37 5'), eff(37, 5));
c('مركب 80/10', P.toDiscount('80/10'), eff(80, 10));
c('مركب بأرقام عربية ٣٧/٥', P.toDiscount('٣٧/٥'), eff(37, 5));
c('مركب بعلامة %', P.toDiscount('37/5%'), eff(37, 5));
c('مركب مستحيل 120/5', P.toDiscount('120/5'), null);

/* ٢) الخصم العادي ما اتغيرش */
c('عادي 37.5', P.toDiscount('37.5'), 37.5);
c('عادي 25', P.toDiscount('25'), 25);
c('عادي 25%', P.toDiscount('25%'), 25);
c('كسر 0.35', P.toDiscount('0.35'), 35);
c('فوق 100', P.toDiscount('375'), null);

/* ٣) بناء الصفوف: المركب يعدّي من غير علامة، والمشكوك يتعلم بالاقتراح */
function built(discCell) {
  const rows = [['الصنف', 'الخصم', 'السعر'], ['كولد كنترول 20 قرص', discCell, 32]];
  return P.buildItems(rows).items[0];
}
{
  const it = built('37/5');
  c('صف مركب: الخصم الفعّال', it.discount, eff(37, 5));
  c('صف مركب: مفيش مراجعة', it.needsReview, 0);
}
{
  const it = built('5.37');
  c('صف مشكوك: القيمة ما اتقلبتش تلقائيًا', it.discount, 5.37);
  c('صف مشكوك: مراجعة إجبارية', it.needsReview, 1);
  c('صف مشكوك: العلامة فيها الاقتراح 37.5', /خصم مشكوك: 5\.37 — المقصود غالباً 37\.5؟/.test(it.flag), true);
}
{
  const it = built('37.5');
  c('صف سليم 37.5: مفيش مراجعة', it.needsReview, 0);
}

/* ٤) الشك ما يتأكدش لمجرد إن الملف مش PDF، وبيتشال بدليل حاسم */
{
  const it = built('5.37');
  it.pg = null; it.discountSwap = 37.5;
  M.resolveDecimalDoubts([it]); M.refreshNumFlags([it]);
  c('مشكوك غير PDF: يفضل مراجعة', it.needsReview, 1);
  it.discountOk = 1;
  M.refreshNumFlags([it]);
  c('مشكوك اتأكد: العلامة تتشال', it.needsReview, 0);
}

/* ٥) كشف المشكوك في المقارنة (شيت محفوظ قبل كده) */
c('قلب 5.37', M.discSwapOf(5.37), 37.5);
c('قلب 37.5 مش مشكوك', M.discSwapOf(37.5), null);
c('مشكوك غير مؤكد', M.discSuspectOf({ discount: 5.37, needsReview: 1, flag: 'فاصلة الخصم مش متأكدة' }), true);
c('مشكوك اتأكد بالـOCR', M.discSuspectOf({ discount: 5.37, needsReview: 1, discountOk: 1 }), false);
c('خصم عادي مش مشكوك', M.discSuspectOf({ discount: 25, needsReview: 0 }), false);

/* ٦) تنبيهات الصف: حالة كولد كنترول بالحرف */
{
  const flags = M.rowDiscFlags([
    { discount: 39, suspect: false },
    { discount: 37.5, suspect: false },
    { discount: 38, suspect: false },
    { discount: 5.37, suspect: true }
  ]);
  c('كولد كنترول: دلة مشكوك', flags[3], 'suspect');
  c('كولد كنترول: الباقي سليم', flags.slice(0, 3).join(','), ',,');
}
{
  /* خصم بعيد من غير شكل مشكوك = تنبيه مختلف، والقيمة ما تتغيرش */
  const flags = M.rowDiscFlags([
    { discount: 38, suspect: false }, { discount: 37.5, suspect: false },
    { discount: 39, suspect: false }, { discount: 10, suspect: false }
  ]);
  c('بعيد عن الباقي: تنبيه', flags[3], 'anomaly');
}
{
  /* فرق صغير أو مخزنين بس = مفيش تنبيه */
  c('فرق 10 نقاط: مفيش تنبيه',
    M.rowDiscFlags([{ discount: 38 }, { discount: 37 }, { discount: 28 }]).join(','), ',,');
  c('مخزنين بس: مفيش تنبيه',
    M.rowDiscFlags([{ discount: 38 }, { discount: 5 }]).join(','), ',');
}

let pass = 0;
cases.forEach(x => {
  if (x.ok) pass++;
  else console.log('FAIL', x.name, 'got', JSON.stringify(x.got), 'want', JSON.stringify(x.want));
});
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
process.exit(pass === cases.length ? 0 : 1);
