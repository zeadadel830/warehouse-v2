/* V.351: تجميع التركيز الناقص (حالة ميجاليز) + فحص الشيتات الذاتي.
   harness زي grouping_battery: بيحمّل parse.js ودوال app.js الحقيقية. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');

const parseSrc = fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8');
const win = {};
new Function('window', parseSrc)(win);
const P = win.WHParse;

const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function extractFn(name) {
  const idx = appSrc.indexOf('function ' + name + '(');
  if (idx < 0) return null;
  let i = appSrc.indexOf('{', idx), d = 0;
  for (let j = i; j < appSrc.length; j++) {
    const c = appSrc[j];
    if (c === '{') d++;
    else if (c === '}') { d--; if (d === 0) return appSrc.slice(idx, j + 1); }
  }
  return null;
}
const names = ['numsParts', 'lev', 'phonMatches', 'wordMatches', 'brandWordOf',
  'groupSameName', 'statedConcOf', 'clusterItems', 'numSuspect', 'discSwapOf',
  'discSuspectOf', 'discWeakSwapOf', 'flippedSheetStats', 'rowDiscFlags', 'finalPriceOf', 'auditSheets'];
let src = '';
for (const n of names) { const f = extractFn(n); if (!f) throw new Error('missing ' + n); src += f + '\n'; }
const stubs = `
var state = { dict: { byAr: {}, byEn: {} } };
function canonBrand(b){ return b; }
`;
const M = new Function('P', 'console', stubs + src +
  ';return {groupSameName:groupSameName,clusterItems:clusterItems,auditSheets:auditSheets,statedConcOf:statedConcOf};')(P, console);

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}

/* حالة زياد: ميجاليز — شراب وأقراص، دلة بس اللي كاتبة التركيز 3000 */
const wh = [
  { id: 'dalla', name: 'دلة' }, { id: 'andalus', name: 'الأندلس' },
  { id: 'cloud', name: 'كلاود' }, { id: 'asia', name: 'اسيا فارم' }
];
const megaliz = [
  { id: 1, wid: 'asia', name: 'ميجاليز ش شراب 125 مل', price: 31, discount: 33 },
  { id: 2, wid: 'cloud', name: 'ميجاليز ش شراب 125 مل', price: 31, discount: 31.5 },
  { id: 3, wid: 'andalus', name: 'ميجاليز ش شراب', price: 31, discount: 32 },
  { id: 4, wid: 'dalla', name: 'ميجاليز شراب 125 مل', price: 31, discount: 5.29, needsReview: 1, flag: 'خصم مشكوك' },
  { id: 5, wid: 'asia', name: 'ميجاليز ش 30 قرص', price: 72, discount: 42 },
  { id: 6, wid: 'cloud', name: 'ميجاليز ش 30 قرص', price: 72, discount: 42.5 },
  { id: 7, wid: 'andalus', name: 'ميجاليز ش 30 قرص', price: 72, discount: 41 },
  { id: 8, wid: 'dalla', name: 'ميجاليز ش 3000 مجم 30 قرص', price: 72, discount: 40 }
];
c('ميجاليز صفين بس (شراب/أقراص)', M.clusterItems(megaliz).length, 2);
c('حرف ش ناقص ما يفصلش', M.groupSameName('ميجاليز ش شراب 125 مل', 'ميجاليز شراب 125 مل'), true);
c('فيتامين ك غير د', M.groupSameName('فيتامين ك 10 مجم 20 قرص', 'فيتامين د 10 مجم 20 قرص'), false);
c('تركيز ناقص صارم يفصل', M.groupSameName('ميجاليز ش 30 قرص', 'ميجاليز ش 3000 مجم 30 قرص'), false);
c('تركيز ناقص مرن يجمع', M.groupSameName('ميجاليز ش 30 قرص', 'ميجاليز ش 3000 مجم 30 قرص', true), true);

/* غموض: تركيزين مذكورين وصف من غير تركيز — ما يندمجش في أي واحد */
const amb = [
  { id: 1, wid: 'a', name: 'بروفين 400 مجم 20 قرص', price: 50, discount: 30 },
  { id: 2, wid: 'b', name: 'بروفين 600 مجم 20 قرص', price: 55, discount: 30 },
  { id: 3, wid: 'c', name: 'بروفين 20 قرص', price: 52, discount: 30 }
];
c('غامض يفضل 3 صفوف', M.clusterItems(amb).length, 3);

/* سعر بعيد: تركيز ناقص بس السعر مختلف جدًا — ما يندمجش */
const farPrice = [
  { id: 1, wid: 'a', name: 'ميجاليز ش 30 قرص', price: 72, discount: 42 },
  { id: 2, wid: 'b', name: 'ميجاليز ش 3000 مجم 30 قرص', price: 150, discount: 40 }
];
c('سعر بعيد ما يندمجش', M.clusterItems(farPrice).length, 2);

/* فحص الشيتات على حالة ميجاليز */
const audit = M.auditSheets(wh, megaliz);
c('فحص: خصم مشكوك واحد', audit.counts.suspect, 1);
c('فحص: مفيش صفين شبه بعض', audit.counts.split, 0);
c('فحص: محتاج مراجعة واحد', audit.counts.review, 1);

/* خصم بعيد عن باقي المخازن */
const farDisc = [
  { id: 1, wid: 'a', name: 'كتافلام 50 مجم 20 قرص', price: 86, discount: 30 },
  { id: 2, wid: 'b', name: 'كتافلام 50 مجم 20 قرص', price: 86, discount: 31 },
  { id: 3, wid: 'c', name: 'كتافلام 50 مجم 20 قرص', price: 86, discount: 5 }
];
c('فحص: خصم بعيد واحد', M.auditSheets(wh, farDisc).counts.far, 1);

/* صفين شبه بعض (غموض التركيز) */
c('فحص: صفين شبه بعض', M.auditSheets(wh, amb).counts.split >= 1, true);

/* ناقص سعر/خصم */
const missing = [{ id: 1, wid: 'a', name: 'كتافلام 50 مجم 20 قرص', price: null, discount: 30 }];
c('فحص: ناقص سعر', M.auditSheets(wh, missing).counts.missing, 1);

/* شيت نضيف = صفر ملحوظات */
const clean = [
  { id: 1, wid: 'a', name: 'كتافلام 50 مجم 20 قرص', price: 86, discount: 30 },
  { id: 2, wid: 'b', name: 'كتافلام 50 مجم 20 قرص', price: 86, discount: 31 },
  { id: 3, wid: 'c', name: 'كتافلام 50 مجم 20 قرص', price: 86, discount: 29 }
];
c('فحص: نضيف صفر', M.auditSheets(wh, clean).counts.total, 0);

console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
process.exit(fail ? 1 : 0);
