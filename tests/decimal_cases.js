/* V.341: حسم شك الفاصلة العشرية المقلوبة بأدلة من الشيت — بيانات وهمية بالكامل.
   بيشغّل numSuspect + resolveDecimalDoubts + refreshNumFlags الحقيقية من app.js
   مع parse.js الحقيقي. القاعدة: مفيش قيمة تتقلب تلقائيًا من غير دليل حاسم،
   والغامض يفضل «محتاج مراجعة». */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) { const i = appSrc.indexOf('function ' + n + '('); if (i < 0) return null; let j = appSrc.indexOf('{', i), d = 0; for (let k = j; k < appSrc.length; k++) { const c = appSrc[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); } } return null; }
const parts = ['numSuspect', 'resolveDecimalDoubts', 'refreshNumFlags'].map(ex);
if (parts.some(x => !x)) { console.log('SKIP: دوال حسم الفاصلة مش موجودة في النسخة دي'); process.exit(2); }
const M = new Function('P', parts.join('\n') + ';return {numSuspect:numSuspect,resolveDecimalDoubts:resolveDecimalDoubts,refreshNumFlags:refreshNumFlags};')(P);

const cases = [];
function c(name, got, want) { cases.push({ name, ok: got === want, got, want }); }

/* صنف زي ما buildItems بيطلّعه: pg موجود = جاي من PDF */
function swapOf(v) {
  if (v === null || v === undefined) return null;
  const t = String(v);
  if (!/^[0-9]+\.[0-9]+$/.test(t)) return null;
  const i = t.indexOf('.');
  return parseFloat(t.slice(i + 1) + '.' + t.slice(0, i));
}
function item(name, price, discount, pg) {
  const flags = [];
  const dec = v => { const t = String(v == null ? '' : v); const i = t.indexOf('.'); return i < 0 ? 0 : t.length - i - 1; };
  if (dec(discount) >= 2) flags.push('فاصلة الخصم مش متأكدة');
  if (dec(price) >= 2) flags.push('فاصلة السعر مش متأكدة');
  if (pg && (dec(price) > 0 || dec(discount) > 0)) flags.push('رقم عشري من PDF — غير مؤكد');
  return {
    name, price, discount, pg: pg || null,
    priceSwap: swapOf(price), discountSwap: swapOf(discount),
    flag: flags.join(' · '), needsReview: flags.length ? 1 : 0
  };
}
function run(items) { M.resolveDecimalDoubts(items); M.refreshNumFlags(items); return items; }

/* ١) شكل الرقم المشكوك */
c('مشكوك: 5.22', M.numSuspect(5.22), true);
c('سليم الشكل: 22.5', M.numSuspect(22.5), false);
c('صحيح: 144', M.numSuspect(144), false);

/* ٢) عمود موثوق: عشرية طبيعية كتير ومفيش مشكوك → العلامات تتشال والقيم زي ما هي */
{
  const items = run([
    item('أ', 144.5, 22.5, 1), item('ب', 90.25, 17.5, 1), item('ج', 60.75, 32.5, 1),
    item('د', 210.5, 12.5, 1), item('هـ', 45.25, 27.5, 1), item('و', 99.5, 20.5, 1)
  ]);
  c('عمود موثوق: مفيش مراجعة', items.every(x => x.needsReview === 0), true);
  c('عمود موثوق: القيم ما اتغيرتش', items[0].price === 144.5 && items[0].discount === 22.5, true);
}

/* ٣) عمود فيه مشكوك غير محسوم → الطبيعي كمان يفضل مراجعة (ممكن يكون هو المقلوب) */
{
  const items = run([
    item('أ', 144.5, 22.5, 1), item('ب', 90.25, 17.5, 1), item('ج', 60.75, 32.5, 1),
    item('د', 210.5, 12.5, 1), item('هـ', 45.25, 27.5, 1), item('و', 5.22, 20.5, 1)
  ]);
  c('مشكوك غير محسوم: صف السعر الطبيعي يفضل مراجعة', items[0].needsReview, 1);
  c('مشكوك غير محسوم: صف المشكوك يفضل مراجعة', items[5].needsReview, 1);
  c('مشكوك غير محسوم: القيمة ما اتقلبتش', items[5].price, 5.22);
}

/* ٤) خصم مشكوك قلبه فوق ٩٠٪: القلب مستحيل فالقراءة صح (5.98 مش 98.5٪) */
{
  const items = run([item('أ', 100, 5.98, 1)]);
  c('قلب مستحيل: الخصم اتحسم', items[0].discountOk, 1);
  c('قلب مستحيل: القيمة زي ما هي', items[0].discount, 5.98);
  c('قلب مستحيل: مفيش مراجعة', items[0].needsReview, 0);
}

/* ٥) خصم مشكوك قلبه معقول (5.22 ↔ 22.5): غامض، يفضل مراجعة من غير قلب */
{
  const items = run([item('أ', 100, 5.22, 1)]);
  c('غامض: يفضل مراجعة', items[0].needsReview, 1);
  c('غامض: القيمة ما اتقلبتش', items[0].discount, 5.22);
}

/* ٦) نفس الصنف مكرر بقيمة واضحة = القلب: يتصلح بالمكرر */
{
  const items = run([item('بانادول 500', 5.22, 20, 1), item('بانادول 500', 22.5, 20, 2)]);
  c('مكرر يحسم القلب: السعر اتصلح', items[0].price, 22.5);
  c('مكرر يحسم القلب: مفيش مراجعة', items[0].needsReview, 0);
}

/* ٧) نفس الصنف مكرر بنفس القيمة المشكوك فيها كقيمة واضحة في صف تاني؟ مستحيل شكليًا —
      المكرر الواضح بنفس الرقم يعني القراءة صح */
{
  const items = run([item('أ', 100, 5.22, 1), item('أ', 100, 22.5, 2), item('ب', 50, 10, 1)]);
  c('مكرر خصم يحسم: الخصم بقى 22.5', items[0].discount, 22.5);
}

/* ٨) مكرر بقيمتين واضحتين مختلفتين: مفيش حسم */
{
  const items = run([item('أ', 5.22, 20, 1), item('أ', 22.5, 20, 2), item('أ', 30.5, 20, 3)]);
  c('مكرر متضارب: يفضل مراجعة', items[0].needsReview, 1);
  c('مكرر متضارب: القيمة ما اتغيرتش', items[0].price, 5.22);
}

/* ٩) ملف غير PDF (Excel): العشرية الطبيعية قيم حقيقية.
   V.350: خصم شكله مقلوب («5.22») يفضل مراجعة حتى من Excel — خصم حقيقي
   برقم واحد وخانتين عشريتين نادر، والمقلوب «22.5» أرجح (حالة كولد كنترول).
   السعر بنفس الشكل يفضل موثوق زي ما هو. */
{
  const items = run([item('أ', 5.22, 5.22, null), item('ب', 100.25, 22.25, null)]);
  c('Excel: الخصم المشكوك يفضل مراجعة', items[0].needsReview, 1);
  c('Excel: الطبيعي مفيش مراجعة', items[1].needsReview, 0);
  c('Excel: القيم زي ما هي', items[0].price === 5.22 && items[0].discount === 5.22, true);
}

/* ١٠) شيت صغير: عشرية طبيعية قليلة (<٥) من PDF → مفيش ثقة عمود، يفضل مراجعة */
{
  const items = run([item('أ', 144.5, 22.5, 1), item('ب', 90.5, 17.5, 1)]);
  c('شيت صغير: يفضل مراجعة', items[0].needsReview, 1);
}

/* ١١) مشكوك محسوم بالـOCR قبل كده + طبيعي كتير → العمود موثوق والباقي يتحسم */
{
  const items = [
    item('أ', 144.5, 22.5, 1), item('ب', 90.25, 17.5, 1), item('ج', 60.75, 32.5, 1),
    item('د', 210.5, 12.5, 1), item('هـ', 45.25, 27.5, 1), item('و', 5.22, 20.5, 1)
  ];
  items[5].priceOk = 1; /* الـOCR أكّد إن 5.22 هي المكتوبة فعلًا */
  run(items);
  c('OCR حسم المشكوك: الكل بره المراجعة', items.every(x => x.needsReview === 0), true);
}

const pass = cases.filter(x => x.ok).length;
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
cases.filter(x => !x.ok).forEach(x => console.log('  ✗ ' + x.name + ' | متوقع ' + x.want + ' طلع ' + x.got));
process.exit(pass === cases.length ? 0 : 1);
