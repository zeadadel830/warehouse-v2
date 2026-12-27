/* V.354: المراجعة للفلوس بس — شظية الاسم لوحدها مش سبب مراجعة لو السعر
   والخصم سليمين وقلب الاسم واضح (شيت دلة: ٨٦ من ٨٩ مراجعة كانوا شظية بس).
   وتركيب مقلوب ما يتعلّمش إلا بدليل عيلة قوي. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) { const i = appSrc.indexOf('function ' + n + '('); if (i < 0) return null; let j = appSrc.indexOf('{', i), d = 0; for (let k = j; k < appSrc.length; k++) { const c = appSrc[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); } } return null; }
const M = new Function('P', ex('fixCompositeSwaps') + ';return {fixCompositeSwaps:fixCompositeSwaps};')(P);

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}
function build(rows) {
  return P.buildItems([['الصنف', 'الخصم', 'السعر']].concat(rows)).items;
}

/* أصناف مشهورة من سكرين شوت زياد — ما تدخلش مراجعة */
let items = build([
  ['20 - ادفانس صابونه', 28, 65],
  ['20 - ادول 500 مجم* 24 قرص', 28, 32],
  ['25 - بانادول بيبي باراستامول ش', 34, 53],
  ['10 مل_ثلاجه - - 20 بليمباب جل مساج - 50 جم', 41, 49.5],
  ['3 شريط- 20 اتوموكس ايبكس-شراب', 27, 120]
]);
c('شظية + فلوس سليمة = مفيش مراجعة', items.map(i => i.needsReview), [0, 0, 0, 0, 0]);
c('الاسم يفضل زي الشيت', items[0].name, '20 - ادفانس صابونه');

/* شظية + فلوس ناقصة/مش واضحة = مراجعة لسه */
items = build([
  ['20 - ادفانس صابونه', null, 65],
  ['20 - ادول 500 مجم 24 قرص', 28, null],
  ['20 - اب', 28, 65]
]);
c('شظية + خصم ناقص = مراجعة', items[0].needsReview, 1);
c('شظية + سعر ناقص = مراجعة', items[1].needsReview, 1);
c('شظية + قلب اسم مش واضح = مراجعة', items[2].needsReview, 1);

/* أسباب فلوس حقيقية ما اتلمستش */
items = build([
  ['كتافلام 50 مجم 20 قرص', 95, 100],
  ['كتافلام 25 مجم 20 قرص', null, 100],
  ['كتافلام 6 امبول', 30, null]
]);
c('خصم عالي جدًا = مراجعة', items[0].needsReview, 1);
c('خصم ناقص = مراجعة', items[1].needsReview, 1);
c('سعر ناقص = مراجعة', items[2].needsReview, 1);

/* تركيب مقلوب: دليل قوي بس */
function fam(names) { return names.map(n => ({ name: n, price: 100, discount: 25, needsReview: 0, flag: '' })); }
let f = fam(['اتروزيمب 10 / 10 مجم 30 قرص', 'اتروزيمب 20 / 10 مجم 30 قرص',
             'اتروزيمب 40 / 10 مجم 30 قرص', 'اتروزيمب 10 / 80 مجم 30 قرص']);
M.fixCompositeSwaps(f);
c('عيلة قوية + مقلوب = مراجعة', f.map(i => i.needsReview), [0, 0, 0, 1]);

f = fam(['كوفيرام 5 / 10 مجم 30 قرص', 'كوفيرام 10 / 5 مجم 15 قرص', 'كوفيرام 5 / 5 مجم 30 ق']);
M.fixCompositeSwaps(f);
c('كوفيرام الاتنين حقيقيين = مفيش مراجعة', f.map(i => i.needsReview), [0, 0, 0]);

f = fam(['زيروفازيت 10 / 10 - 30 ق', 'زيروفازيت 20 / 10 - 30 ق',
         'زيروفازيت 10 / 40 مجم - 30 ق', 'زيروفازيت 10 / 5 مجم - 30 ق']);
M.fixCompositeSwaps(f);
c('زيروفازيت دليل ضعيف = مفيش مراجعة', f.map(i => i.needsReview), [0, 0, 0, 0]);

f = fam(['شارتوريج بلس 12.5 / 40 مجم', 'شارتوريج بلس 12.5 / 80 مجم',
         'شارتوريج كو 10 / 80 مجم', 'شارتوريج تريو 80 / 12.5 / 5 مجم']);
M.fixCompositeSwaps(f);
c('تركيب ثلاثي = مفيش مراجعة', f.map(i => i.needsReview), [0, 0, 0, 0]);

console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
process.exit(fail ? 1 : 0);
