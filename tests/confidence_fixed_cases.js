/* مجموعة ثابتة — قواعد الثقة V.361 (أنماط من عيّنة صاحب المشروع،
   أسماء اصطناعية بنفس البنية) — لا تُعدَّل إلا بموافقته.
   فرق سعر قائمة >2% أو مخزن بصنفين مختلفين = صف غير واثق بره الأخضر.
   وقلب أرقام التركيز العشرية في الاسم، وتطبيع لا/الـ. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) { const i = appSrc.indexOf('function ' + n + '('); if (i < 0) throw new Error(n); let j = appSrc.indexOf('{', i), d = 0; for (let k = j; k < appSrc.length; k++) { const c = appSrc[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); } } throw new Error(n); }
const names = ['numsParts','maxDistFor','lev','phonMatches','wordMatches','brandWordOf',
  'groupSameName','statedConcOf','clusterItems','flipNameDecimals',
  'flippedSheetStats','applySheetFlip','autoCorrectFlippedSheet'];
let src = names.map(ex).join('\n');
const M = new Function('P', 'var state={dict:{byAr:{},byEn:{}}};function canonBrand(b){return b;}' +
  'function refreshNumFlags(){}\n' + src +
  ';return {clusterItems,groupSameName,flipNameDecimals,autoCorrectFlippedSheet};')(P);

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}
function items(list) { return list.map((x, i) => ({ id: i, wid: x[0], name: x[1], price: x[2], discount: x[3] })); }
function confOf(list) {
  const cl = M.clusterItems(items(list));
  return cl.map(x => x.confident);
}

/* لازم تتعلّم غير واثقة */
/* نمط ستراكوبينا: بعد قلب رقم الاسم وتضييق التسامح التركيزين
   بيتفصلوا صفين نضاف بدل صف واحد معلّم — الفصل أحسن من التعليم */
c('تركيزين بنفس السعر يتفصلوا (نمط ستراكوبينا)',
  confOf([['a','دوابينا 5 مجم 30 قرص',444,25],['b','دوابينا ٥ مجم ٣٠ قرص',444,28],
          ['b','دوابينا 2.5 مجم ٣٠ قرص',444,26],['c','دوابينا 2 . 5 مجم 30 قرص',444,24]]),
  [true, true]);
c('5 و5.2 صفين منفصلين', confOf([['a','دوابينا 5 مجم 30 قرص',444,25],['b','دوابينا 5.2 مجم 30 قرص',444,26]]), [true, true]);
c('نكهات مخزن واحد بأسعار مختلفة (نمط كولاجرا)',
  confOf([['a','رولينا رول اون جوز هند 1 + 1',239,32],['b','رولينا رول اون كوكونت 1 + 1 عرض',242,29],
          ['b','رولينا رول اون دهبي 1 + 1 عرض',239,31],['b','رولينا رول اون بينك 1 + 1 عرض',259,33]]),
  [false]);
c('غسول بامب/فرشة فرق سعر (نمط سالكوم)',
  confOf([['a','غسولينا غسول للبشرة فرشاه',245,27],['b','غسولينا غسول بامب',200,28],
          ['b','غسولينا غسول بفرشه',245,28]]), [false]);
c('شامبو/ماسك فرق سعر (نمط روستيفو)',
  confOf([['a','شامبينو شامبو كافيين وكرياتين',160,24],['b','شامبينو 250 مل ماسك للشعر',200,22],
          ['b','شامبينو شامبو بالكافايين 250 مل شامبو',160,21]]), [false]);
c('حجمين شراب مخزن واحد (نمط اومدرنك)',
  confOf([['a','شرابينا شراب 30 مل',89,27],['b','شرابينا ٣٠ ملي شراب',89,28],
          ['b','شرابينا ٦٠ ملل شراب',140,28]]), [false]);

/* لازم ما تتعلّمش */
c('نفس السعر 4 مخازن (نمط كالسيمات)',
  confOf([['a','كالسينا ٥٠٠ مج ١٢ كبسوله',20,26],['b','كالسينا 500 مجم 12 كبسوله',20,24],
          ['c','كالسينا 12 كبسوله',20,24],['d','كالسينا 12 كبسول',20,24]]), [true]);
c('شراب نفس السعر (نمط بارامول)',
  confOf([['a','بارينا 125 مل شراب',36,28],['b','بارينا ١٢٥ مل شراب',36,31],
          ['c','بارينا شراب',36,31],['d','بارينا 125 مل شراب',36,29]]), [true]);
c('أقراص نفس السعر (نمط سيرباس)',
  confOf([['a','سيرينا 50 مجم 30 قرص',102,29],['b','سيرينا 50 مجم قرص',102,28],
          ['c','سيرينا 50 مجم 30 قرص',102,29]]), [true]);

/* قلب أرقام الاسم + تسامح التركيز */
let flip = [{ name: 'دوابينا ٥٫٢ مجم ٣٠ قرص' }, { name: 'تريونا 5 . 12 / 40 / 5 قرص' },
            { name: 'دوابينا 5 مجم 30 قرص' }];
M.flipNameDecimals(flip);
c('٥٫٢ تبقى ٢.٥', flip[0].name, 'دوابينا ٢.٥ مجم ٣٠ قرص');
c('5 . 12 تبقى 12.5', flip[1].name, 'تريونا 12.5 / 40 / 5 قرص');
c('5 و5.2 ما يتجمعوش', M.groupSameName('دوابينا 5 مجم 30 قرص', 'دوابينا 5.2 مجم 30 قرص', false), false);
c('312 و312.5 يتجمعوا', M.groupSameName('كيورينا 312 مجم شراب 75 مل', 'كيورينا 312.5 مجم شراب 75 مل', false), true);

/* V.361: قلب أسماء ما بيشتغلش غير في شيت ثبت قلبه — Excel/PDF سليم
   واسم فيه عشري حقيقي يفضل زي ما هو */
let clean = [];
for (let i = 0; i < 30; i++) clean.push({ name: 'دوابينا 2.5 مجم ' + i, price: 100 + i, discount: 20 + (i % 10) });
c('شيت سليم: مفيش قلب', M.autoCorrectFlippedSheet(clean), null);
c('عشري حقيقي ثابت', clean[0].name, 'دوابينا 2.5 مجم 0');

/* لا/الـ */
c('لاسيكس = السيكس تجميع', M.groupSameName('لاسيكس 40 مجم 20 قرص', 'السيكس 40 مجم 20 قرص', false), true);
c('لاميفين = الميفين تجميع', M.groupSameName('لاميفين 125 مجم 14 قرص', 'الميفين 125 مجم 14 قرص', false), true);

/* شظايا الأسماء */
c('ي شظية', P.junkReason('ي', 100.5, 67), 'اسم قصير أو مقطوع');
c('جم 60 شظية', ['اسم قصير أو مقطوع','مش اسم صنف'].indexOf(P.junkReason('جم 60', 1, 98)) >= 0, true);

/* علامات السعر س ج/س ق — أسماء اصطناعية بنفس بنية سويفيسين/منتوفاج/كولاجرا */
function clOf(list) { return M.clusterItems(items(list)); }
let sw = clOf([['a','سويفينا كريم 30 جم س ق',140,30],['b','سويفينا كريم 30 جم س ج',165,30],
               ['c','سويفينا كريم 30 جم',165,28]]);
c('سويفيسين صف واحد واثق', sw.map(x => x.confident), [true]);
c('سويفيسين القديم معلّم', sw[0].items.filter(x => x.priceOld).map(x => x.priceOld),
  ['سعر قديم، اتأكد من المخزن']);
let mt = clOf([['a','منتوفينا 20 قرص س ج',90,30],['a','منتوفينا 20 قرص',75,30],
               ['b','منتوفينا 20 قرص',75,28],['c','منتوفينا 20 قرص',75,29]]);
c('منتوفاج واثق بقاعدة د', mt.map(x => x.confident), [true]);
c('منتوفاج ملحوظة سعر جديد', mt[0].priceNote, 'سعر جديد 90، والباقي لسه 75');
c('منتوفاج غير المعلّم سعر قديم؟', mt[0].items.filter(x => x.priceOld).map(x => x.priceOld),
  ['سعر قديم؟']);
let mtBig = clOf([['a','منتوفينا 20 قرص س ج',200,30],['b','منتوفينا 20 قرص',75,28]]);
c('حارس د: فرق أكتر من 50% يفضل معلّم', mtBig.map(x => x.confident), [false]);
let mtLow = clOf([['a','منتوفينا 20 قرص س ج',60,30],['b','منتوفينا 20 قرص',75,28]]);
c('حارس د: جديد أقل يفضل معلّم', mtLow.map(x => x.confident), [false]);
c('كولاجرا: العلامة ما تفصلش',
  M.groupSameName('رولينا رول اون س ج', 'رولينا رول اون', false), true);
c('صيغ العلامة', ['س ج','س.ج','س-ج','س/ج','س/ ج'].map(s => P.priceMarkOf('دوابينا ' + s)),
  ['new','new','new','new','new']);
c('صيغ ق', ['س ق','س.ق','س-ق','س/ق','س/ ق'].map(s => P.priceMarkOf('دوابينا ' + s)),
  ['old','old','old','old','old']);
c('سج ملزوقة مش علامة', P.priceMarkOf('دوابينا سج'), '');
c('الاسم المعروض ثابت والشيل للمفتاح بس',
  P.stripPriceMark('منتوفينا 20 قرص س ج'), 'منتوفينا 20 قرص');

console.log('TOTAL ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
