/* مجموعة ثابتة بمرجع صاحب المشروع المكتوب بإيده — لا تُعدَّل إلا بموافقته.
   المرجع: ١٣ صف من صفحة ١ شيت دلة كتبهم صاحب المشروع بنفسه (الاسم والسعر
   والخصم زي ما هم مطبوعين على الصفحة). البيانات هنا وهمية على نمط الشيت:
   بنحاكي شكل طبقة نص PDF المقلوبة (220.5 بتتخزن 5.22 والصفر بيضيع،
   39.75 بتتخزن 75.39) وبنعدّيها على دوال التطبيق الحقيقية، والمتوقع
   هو قيمة المرجع بالحرف. مفيش أي شيت حقيقي في الريبو.
   ملحوظة مقصودة: ٣ قيم بتفشل حاليًا (ابليفاى ١٠ و١٥ واتاكاند) — ده
   الصح، الاختبار بيكشف الغلط ومش بيضعّف التأكيد عشان يعدّي. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');

const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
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
  'discSuspectOf', 'discWeakSwapOf', 'refreshNumFlags', 'flippedSheetStats',
  'autoCorrectFlippedSheet', 'applySheetFlip', 'rowDiscFlags', 'finalPriceOf',
  'queryParts', 'querySpec', 'specMatch', 'nearWordDist', 'maxDistFor', 'coreWordsMatch', 'concNumsOf', 'concKeyOf', 'oneLetterEdit',
  'spacedQuery', 'spacedNameScore', 'spacedWordScore', 'queryTokens'];
let src = '';
for (const n of names) { const f = extractFn(n); if (!f) throw new Error('missing ' + n); src += f + '\n'; }
const stubs = `\nvar state = { dict: { byAr: {}, byEn: {} } };\nfunction canonBrand(b){ return b; }\n`;
const M = new Function('P', 'console', stubs + src +
  ';return {autoCorrectFlippedSheet:autoCorrectFlippedSheet,flippedSheetStats:flippedSheetStats,' +
  'queryParts:queryParts,querySpec:querySpec,specMatch:specMatch,nearWordDist:nearWordDist,' +
  'maxDistFor:maxDistFor,spacedQuery:spacedQuery,spacedNameScore:spacedNameScore};')(P, console);

let pass = 0, fail = 0;
const failures = [];
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; failures.push(label); console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}

/* شكل القلب في طبقة النص: الجزءين حوالين الفاصلة بيتبدلوا، والصفر الأخير
   في الجزء الصحيح بيضيع (220.5 → 5.22 مش 5.220). */
function storedForm(real) {
  const t = String(real);
  const i = t.indexOf('.');
  if (i < 0) return real;
  const intPart = t.slice(0, i).replace(/0$/, '');
  return parseFloat(t.slice(i + 1) + '.' + intPart);
}
/* priceSwap زي ما parse.js بيحسبه: تبديل الجزءين بس */
function swapOf(v) {
  const t = String(v);
  const i = t.indexOf('.');
  if (i < 0) return null;
  const cand = parseFloat(t.slice(i + 1) + '.' + t.slice(0, i));
  return isFinite(cand) ? cand : null;
}
function mkItem(name, realPrice, realDisc) {
  const price = realPrice == null ? 100 : storedForm(realPrice);
  const discount = realDisc == null ? 25 : storedForm(realDisc);
  return {
    id: name, wid: 'ref', name: name,
    price: price, discount: discount,
    priceSwap: swapOf(price), discountSwap: swapOf(discount),
    needsReview: 1, flag: 'رقم عشري من PDF — غير مؤكد'
  };
}
/* حشو وهمي عشان الشيت يعدّي عتبة كشف القلب زي شيت دلة الحقيقي */
function filler(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const real = 20 + (i % 25) + 0.5;
    out.push(mkItem('صنف وهمي ' + i + ' 20 قرص', 100, real));
  }
  return out;
}

/* ===== ١. مرجع صاحب المشروع: ١٣ صف من صفحة ١ دلة ===== */
const REF = [
  { name: 'ابليفاى 5 مجم', price: 134.5 },
  { name: 'ابليفاى 10 مجم', price: 220.5 },
  { name: 'ابليفاى 15 مجم', price: 330.5 },
  { name: 'ابيكسيدون 2 مجم', discount: 22.5 },
  { name: 'ابياموكس 400 شراب', discount: 38.5 },
  { name: 'ابيلات ريتارد 20 قرص', discount: 34.5 },
  { name: 'اجيرا كريم حب الشباب', discount: 30.5, price: 199 },
  { name: 'اتكوكوسيب 90 مجم', price: 241.5, discount: 39.5 },
  { name: 'ابيكسجارد 2.5 مجم', price: 316.5 },
  { name: 'ار اكس كريم مساج 50 مجم', price: 89.9 },
  { name: 'ابيكسيدون 1/2 مجم', price: 49.5 },
  { name: 'اربيدرين 150', price: 13.2 },
  { name: 'اتاكاند 4 مجم 14 قرص', price: 39.75 }
];
const sheet = filler(50).concat(REF.map(r => mkItem(r.name, r.price, r.discount)));
c('مرجع: الشيت اتكشف إنه بيقلب', M.flippedSheetStats(sheet).flipped, true);
M.autoCorrectFlippedSheet(sheet);
for (const r of REF) {
  const it = sheet.find(x => x.name === r.name);
  if (r.price != null) c('مرجع سعر: ' + r.name, it.price, r.price);
  if (r.discount != null) c('مرجع خصم: ' + r.name, it.discount, r.discount);
}

/* ===== ٢. حالات القلب الثابتة ===== */
const FLIP_VALS = [22.5, 134.5, 220.5, 330.5, 30.5, 38.5, 34.5, 39.75];
for (const v of FLIP_VALS) {
  const s = filler(50);
  const it = mkItem('صنف قلب سعر ' + v, v, 25);
  s.push(it);
  M.autoCorrectFlippedSheet(s);
  c('قلب سعر: ' + v, it.price, v);
  if (v <= 90) {
    const s2 = filler(50);
    const it2 = mkItem('صنف قلب خصم ' + v, 100, v);
    s2.push(it2);
    M.autoCorrectFlippedSheet(s2);
    c('قلب خصم: ' + v, it2.discount, v);
  }
}

/* ===== ٣. اختبارات البحث الثابتة ===== */
const SHELF = [
  { id: 'a80', name: 'اتوريزا 80/10 مجم 30 قرص', price: 210, discount: 29 },
  { id: 'a40', name: 'اتوريزا 40/10 مجم 30 قرص', price: 170, discount: 29 },
  { id: 'a20', name: 'اتوريزا 20/10 مجم 30 قرص', price: 140, discount: 29 },
  { id: 'a10', name: 'اتوريزا 10/10 مجم 30 قرص', price: 110, discount: 29 },
  { id: 'm25', name: 'اتوموكس 25 مجم 30 كبسول', price: 95, discount: 25 },
  { id: 'm40', name: 'اتوموكس 40 مجم 30 كبسول', price: 120, discount: 25 },
  { id: 'c50', name: 'كتافلام 50 مجم 20 قرص', price: 86, discount: 28 },
  { id: 'c25', name: 'كتافلام 25 مجم 20 قرص', price: 55, discount: 28 }
];
/* نفس منطق filterByNumbers في app.js من غير التخزين: مطابقة الاسم،
   فلتر التركيز/الشكل، ورقم السؤال توكن كامل (تركيز أول ثم عبوة) */
function search(rawQuery) {
  const qp = M.queryParts(rawQuery);
  const spec = M.querySpec(rawQuery);
  const sq = M.spacedQuery(rawQuery);
  const hits = [];
  for (const it of SHELF) {
    if (sq.spaced) {
      if (M.spacedNameScore(sq.letters, it.name) < 700) continue;
    } else if (!M.specMatch(spec, it.name)) {
      if (M.nearWordDist(rawQuery, it.name) > M.maxDistFor(P.normalize(rawQuery).replace(/ /g, '').length)) continue;
    }
    if (!P.concSame(rawQuery, it.name)) continue;
    if (!P.formSame(rawQuery, it.name)) continue;
    let tier = 1;
    if (qp.nums.length) {
      const at = P.attrsOf(it.name);
      const cv = P.concVals(at.conc).map(Number);
      const pk = at.pack === '' ? null : Number(at.pack);
      const cvHit = x => cv.indexOf(x) >= 0 || (at.concG && cv.indexOf(x * 1000) >= 0);
      const concHit = cv.length > 0 && qp.nums.every(cvHit);
      const isComp = String(at.conc || '').indexOf('/') >= 0;
      const packHit = pk !== null && qp.nums.length === 1 && pk === qp.nums[0];
      if (!concHit && !packHit) continue;
      const primary = concHit && qp.nums.every(x => String(cv[0]) === String(x) || (at.concG && String(cv[0]) === String(x * 1000)));
      tier = concHit ? (isComp ? 4 : (primary ? 1 : 3)) : 2;
    }
    hits.push({ id: it.id, name: it.name, price: it.price, discount: it.discount, tier: tier });
  }
  return hits.sort((a, b) => a.tier - b.tier);
}
const r80 = search('اتوريزا 80');
c('بحث «اتوريزا 80»: أول نتيجة 80/10', r80.length && r80[0].id, 'a80');
c('بحث «اتوريزا 80»: سعر 210 وخصم 29', r80.length && [r80[0].price, r80[0].discount], [210, 29]);
const r10 = search('اتوريزا 10');
c('بحث «اتوريزا 10»: بيلاقي عيلة اتوريزا', r10.length > 0 && r10.every(h => h.name.indexOf('اتوريزا') === 0), true);
console.log('بحث «اتوريزا 10» أول نتيجة:', r10.length ? r10[0].name : 'لا شيء');
c('بحث «اتوموكس 4»: مفيش نتيجة مؤكدة', search('اتوموكس 4').length, 0);
const r25 = search('اتوموكس 25');
c('بحث «اتوموكس 25»: أول نتيجة 25', r25.length && r25[0].id, 'm25');
const rc1 = search('كتافلام').map(h => h.id).sort();
const rc2 = search('كتافالم').map(h => h.id).sort();
c('بحث «كتافلام» و«كتافالم» نفس الصنف', rc2, rc1);
c('بحث «كتافلام»: بيلاقي كتافلام', rc1, ['c25', 'c50']);

console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
if (failures.length) console.log('الفاشل: ' + failures.join(' | '));
process.exit(fail ? 1 : 0);
