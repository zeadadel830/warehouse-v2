/* V.358: قلب الأرقام العشرية بالنص الخام — بيانات وهمية بالكامل.
   طبقة نص PDF بتقلب الجزأين: 220.5 خامها «5.220» و30.5 خامها «5.30»
   و3.5 الحقيقية خامها «5.3» و39.75 خامها «75.39». القلب بالنص نفسه
   من غير زرع صفر، وكشف القلب لكل عمود لوحده (سعر/خصم)، وشيت مش
   مقلوب وExcel وCSV ما يتلمسوش. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) {
  const i = appSrc.indexOf('function ' + n + '(');
  if (i < 0) return null;
  let j = appSrc.indexOf('{', i), d = 0;
  for (let k = j; k < appSrc.length; k++) {
    const c = appSrc[k];
    if (c === '{') d++;
    else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); }
  }
  return null;
}
const names = ['numSuspect', 'discSwapOf', 'discSuspectOf', 'priceSuspectOf',
  'numAmbiguousOf', 'discWeakSwapOf', 'refreshNumFlags', 'flippedSheetStats',
  'flipPreviewItems', 'autoCorrectFlippedSheet', 'applySheetFlip',
  'markAmbiguousNumbers', 'resolveDecimalDoubts'];
const parts = names.map(ex);
if (parts.some(x => !x)) { console.log('SKIP: دوال القلب بالخام مش موجودة'); process.exit(2); }
const M = new Function('P', parts.join('\n') +
  ';return {flippedSheetStats:flippedSheetStats,flipPreviewItems:flipPreviewItems,' +
  'autoCorrectFlippedSheet:autoCorrectFlippedSheet,markAmbiguousNumbers:markAmbiguousNumbers,' +
  'resolveDecimalDoubts:resolveDecimalDoubts,refreshNumFlags:refreshNumFlags,' +
  'discSuspectOf:discSuspectOf,priceSuspectOf:priceSuspectOf,numAmbiguousOf:numAmbiguousOf};')(P);

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}

/* صف PDF زي ما pdfRowsFromItems بيطلّعه: قيمة مخزنة رقم + خام محفوظ */
function pdfRow(name, discPrinted, pricePrinted) {
  const flipText = v => {
    const t = String(v), i = t.indexOf('.');
    return i < 0 ? null : t.slice(i + 1) + '.' + t.slice(0, i);
  };
  const row = [name,
    discPrinted === null ? null : (flipText(discPrinted) ? parseFloat(flipText(discPrinted)) : discPrinted),
    pricePrinted === null ? null : (flipText(pricePrinted) ? parseFloat(flipText(pricePrinted)) : pricePrinted)];
  row.page = 1;
  row.rawDisc = flipText(discPrinted);
  row.rawPrice = flipText(pricePrinted);
  return row;
}
function build(rows) {
  return P.buildItems([['الصنف', 'الخصم', 'السعر']].concat(rows)).items;
}
/* حشو خصومات مقلوبة قوية الشكل عشان عمود الخصم يعدّي عتبة الكشف */
function discFiller(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(pdfRow('صنف حشو خصم ' + i + ' 20 قرص', 20 + (i % 25) + 0.5, 100));
  return out;
}
/* حشو أسعار مقلوبة وخصومات صحيحة — نمط شيت آسيا */
function priceFiller(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(pdfRow('صنف حشو سعر ' + i + ' 20 قرص', 25, 40 + (i % 30) + 0.5));
  return out;
}

/* ===== ١. القيم الخمسة في شيت مقلوب: سعر وخصم بالخام ===== */
const FIVE = [3.5, 30.5, 220.5, 330.5, 39.75];
for (const v of FIVE) {
  const items = build(discFiller(50).concat([pdfRow('صنف قلب سعر ' + v, 25, v)]));
  const it = items[items.length - 1];
  c('خام السعر محفوظ: ' + v, it.priceRaw, String(v).split('.')[1] + '.' + String(v).split('.')[0]);
  const st = M.flippedSheetStats(items);
  c('عمود الخصم مقلوب: ' + v, st.discFlipped, true);
  M.autoCorrectFlippedSheet(items);
  c('قلب سعر بالخام: ' + v, it.price, v);
  console.log('قيمة ' + v + ': خام ' + it.priceRaw + ' ← معروض ' + it.price);
  if (v <= 90) {
    const items2 = build(discFiller(50).concat([pdfRow('صنف قلب خصم ' + v, v, 100)]));
    const it2 = items2[items2.length - 1];
    M.autoCorrectFlippedSheet(items2);
    c('قلب خصم بالخام: ' + v, it2.discount, v);
  }
}

/* ===== ٢. خصم حقيقي 3.5 و30.5 في نفس الشيت المقلوب ===== */
{
  const items = build(discFiller(50).concat([
    pdfRow('صنف خصم صغير حقيقي 10 قرص', 3.5, 100),
    pdfRow('صنف خصم كبير 10 قرص', 30.5, 100)
  ]));
  M.autoCorrectFlippedSheet(items);
  c('خصم 3.5 الحقيقي ما بقاش 30.5', items[50].discount, 3.5);
  c('خصم 30.5 صح', items[51].discount, 30.5);
  c('مفيش مراجعة متبقية على الاتنين', [items[50].needsReview, items[51].needsReview], [0, 0]);
}

/* ===== ٣. نمط آسيا: خصم صحيح وسعر مقلوب — الكشف للسعر بس ===== */
{
  const items = build(priceFiller(50).concat([pdfRow('صنف آسيا 10 قرص', 29, 220.5)]));
  const st = M.flippedSheetStats(items);
  c('آسيا: عمود السعر مقلوب', st.priceFlipped, true);
  c('آسيا: عمود الخصم مش مقلوب', st.discFlipped, false);
  const preview = M.flipPreviewItems(items);
  c('آسيا: العينة فيها خام السعر', preview.some(x => x.raw === '5.220' && x.to === 220.5), true);
  M.autoCorrectFlippedSheet(items);
  c('آسيا: السعر اتصلح بالخام', items[50].price, 220.5);
  c('آسيا: الخصم الصحيح ما اتلمسش', items[50].discount, 29);
  c('آسيا: أسعار الحشو اتصلحت', items[0].price, 40.5);
  /* مطبوع 7.75 خامُه «75.7» شكله طبيعي — في عمود مقلوب لازم يتقلب */
  const itemsN = build(priceFiller(50).concat([pdfRow('صنف آسيا صغير 10 قرص', 25, 7.75)]));
  c('آسيا: خام 75.7 محفوظ', itemsN[50].priceRaw, '75.7');
  M.autoCorrectFlippedSheet(itemsN);
  c('آسيا: 7.75 رجعت صح', itemsN[50].price, 7.75);
}

/* ===== ٤. شيت PDF مش مقلوب: 22.5 تفضل 22.5 ===== */
{
  const rows = [];
  for (let i = 0; i < 50; i++) {
    const row = ['صنف طبيعي ' + i + ' 20 قرص', 20 + (i % 20) + 0.5, 30 + (i % 40) + 0.5];
    row.page = 1;
    row.rawDisc = String(row[1]);
    row.rawPrice = String(row[2]);
    rows.push(row);
  }
  rows.push((() => { const r = ['صنف طبيعي مميز 20 قرص', 22.5, 22.5]; r.page = 1; r.rawDisc = '22.5'; r.rawPrice = '22.5'; return r; })());
  const items = build(rows);
  const st = M.flippedSheetStats(items);
  c('مش مقلوب: الكشف سلبي', [st.flipped, st.priceFlipped, st.discFlipped], [false, false, false]);
  c('مش مقلوب: مفيش إصلاح تلقائي', M.autoCorrectFlippedSheet(items), null);
  c('مش مقلوب: 22.5 زي ما هي سعر وخصم', [items[50].price, items[50].discount], [22.5, 22.5]);
  M.resolveDecimalDoubts(items);
  M.refreshNumFlags(items);
  c('مش مقلوب: العمود الموثوق بره المراجعة', items[50].needsReview, 0);
}

/* ===== ٥. Excel: قيم رقمية حقيقية ما تتقلبش ===== */
{
  const rows = [['الصنف', 'الخصم', 'السعر']];
  for (let i = 0; i < 50; i++) rows.push(['صنف اكسل ' + i + ' 20 قرص', 20 + (i % 20) + 0.5, 30 + (i % 40) + 0.5]);
  rows.push(['صنف اكسل مميز 20 قرص', 32.5, 154.5]);
  const items = P.buildItems(rows).items;
  c('Excel: مفيش خام', [items[50].priceRaw, items[50].discountRaw], [null, null]);
  c('Excel: الكشف سلبي', M.flippedSheetStats(items).flipped, false);
  c('Excel: مفيش إصلاح', M.autoCorrectFlippedSheet(items), null);
  c('Excel: القيم زي ما هي', [items[50].price, items[50].discount], [154.5, 32.5]);
}

/* ===== ٦. CSV: نفس حكم Excel — قيم حقيقية ما تتقلبش ===== */
{
  let text = 'الصنف,الخصم,السعر\n';
  for (let i = 0; i < 50; i++) text += 'صنف سي اس في ' + i + ' 20 قرص,' + (20 + (i % 20) + 0.5) + ',' + (30 + (i % 40) + 0.5) + '\n';
  text += 'صنف سي اس في مميز 20 قرص,22.5,220.5\n';
  const items = P.buildItems(P.parseCSV(text)).items;
  const it = items[items.length - 1];
  c('CSV: الكشف سلبي', M.flippedSheetStats(items).flipped, false);
  c('CSV: مفيش إصلاح', M.autoCorrectFlippedSheet(items), null);
  c('CSV: 220.5 و22.5 زي ما هم', [it.price, it.discount], [220.5, 22.5]);
}

/* ===== ٧. غامض من غير حسم: «راجع» وبره الأرخص/الأعلى خصم ===== */
{
  /* سعر 39.75 حقيقي الشكل في شيت مش مقلوب — غامض، ما يتقلبش صامت */
  const rows = [];
  for (let i = 0; i < 10; i++) {
    const row = ['صنف غموض ' + i + ' 20 قرص', 25, 100 + i];
    row.page = 1;
    rows.push(row);
  }
  const amb = ['صنف غامض مميز 20 قرص', 25, 39.75];
  amb.page = 1; amb.rawPrice = '39.75';
  rows.push(amb);
  const items = build(rows);
  const it = items[items.length - 1];
  c('غامض: مفيش إصلاح عمود', M.autoCorrectFlippedSheet(items), null);
  c('غامض: السعر ما اتغيرش', it.price, 39.75);
  M.markAmbiguousNumbers(items);
  c('غامض: اتعلم راجع', /راجع: السعر العشري غامض/.test(it.flag) && it.needsReview === 1, true);
  c('غامض: مشكوك سعر', M.priceSuspectOf(it), true);
  c('غامض: بره الأرخص والأعلى خصم', M.numAmbiguousOf(it), true);
  c('غامض: مرشّح القلب 75.39', P.flipCandidateOf(it, 'price').to, 75.39);
}

/* ===== ٨. ختم نسخة القارئ موجود ===== */
c('نسخة القارئ الحالية 2', P.READER_VER, 2);
c('ختم readerVer في الحفظ', /readerVer:\s*P\.READER_VER/.test(appSrc), true);
c('شارة أعد الرفع في قائمة المخازن', /أعد الرفع/.test(appSrc), true);

console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
process.exit(fail ? 1 : 0);
