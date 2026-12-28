/* V.352: كشف الشيت اللي بيقلب الأرقام العشرية وإصلاحه كله مرة واحدة.
   harness زي audit_cases: بيحمّل parse.js ودوال app.js الحقيقية. */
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
  'discSuspectOf', 'discWeakSwapOf', 'refreshNumFlags', 'flippedSheetStats', 'flipPreviewItems',
  'autoCorrectFlippedSheet', 'applySheetFlip', 'applyFlipOnImport', 'markAmbiguousNumbers',
  'undoSheetFlip', 'rowDiscFlags', 'finalPriceOf', 'auditSheets'];
let src = '';
for (const n of names) { const f = extractFn(n); if (!f) throw new Error('missing ' + n); src += f + '\n'; }
const stubs = `
var state = { dict: { byAr: {}, byEn: {} } };
function canonBrand(b){ return b; }
`;
const M = new Function('P', 'console', stubs + src +
  ';return {flippedSheetStats:flippedSheetStats,flipPreviewItems:flipPreviewItems,autoCorrectFlippedSheet:autoCorrectFlippedSheet,applySheetFlip:applySheetFlip,applyFlipOnImport:applyFlipOnImport,markAmbiguousNumbers:markAmbiguousNumbers,undoSheetFlip:undoSheetFlip,auditSheets:auditSheets,finalPriceOf:finalPriceOf};')(P, console);

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}

/* شيت مقلوب صناعي: ٥٠ صنف، خصومات «22.5» اتخزنت «5.22» وهكذا */
function flippedSheet(n, wid) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const real = 20 + (i % 25) + 0.5;               /* 20.5 .. 44.5 */
    const stored = parseFloat('5.' + String(Math.floor(real)).padStart(2, '0'));
    out.push({
      id: wid + '-' + i, wid: wid, name: 'صنف' + i + ' 20 قرص',
      price: 100, discount: stored, needsReview: 1,
      flag: 'خصم مشكوك: ' + stored + ' — المقصود غالباً ' + real + '؟'
    });
  }
  return out;
}
const dalla = flippedSheet(50, 'dalla');
const st = M.flippedSheetStats(dalla);
c('شيت مقلوب: مشكوك قوي ٤٤', st.suspect, 44);
c('شيت مقلوب: مشكوك ضعيف ٦ (20.5←5.2)', st.weakSuspect, 6);
c('شيت مقلوب: اتكشف', st.flipped, true);

const fr = M.applySheetFlip(dalla);
c('إصلاح الكل: ٥٠ خصم', fr.fixedDisc, 50);
c('إصلاح الكل: أول خصم بقى 20.5', dalla[0].discount, 20.5);
c('إصلاح الكل: الصافي صح', M.finalPriceOf(dalla[0]), 79.5);
c('إصلاح الكل: علامة المشكوك اتشالت', dalla.every(x => !/خصم مشكوك/.test(x.flag || '')), true);
c('إصلاح الكل: مفيش مراجعة متبقية', dalla.every(x => !x.needsReview), true);
c('بعد الإصلاح: الشيت مش مقلوب', M.flippedSheetStats(dalla).flipped, false);

const restored = M.undoSheetFlip(dalla, fr.backup);
c('تراجع: رجّع ٥٠', restored, 50);
c('تراجع: أول خصم رجع 5.20', dalla[0].discount, 5.2);
c('تراجع: علامة المشكوك رجعت', /خصم مشكوك/.test(dalla[0].flag || ''), true);

/* سعر مشكوك في شيت مقلوب بيتصلح مع الخصم */
const withPrice = flippedSheet(20, 'dalla');
withPrice[0].price = 5.22; withPrice[0].priceSwap = 22.5;
const fr2 = M.applySheetFlip(withPrice);
c('سعر مقلوب اتصلح', [fr2.fixedPrice, withPrice[0].price], [1, 22.5]);

/* شيت طبيعي: خصومات عشرية سليمة الشكل — ما يتلمسش */
const normal = [];
for (let i = 0; i < 50; i++)
  normal.push({ id: 'n' + i, wid: 'asia', name: 'صنف' + i + ' 20 قرص', price: 100, discount: 22.5 + (i % 10) });
c('شيت طبيعي: مش مقلوب', M.flippedSheetStats(normal).flipped, false);
c('شيت طبيعي: صفر مشكوك', M.flippedSheetStats(normal).suspect, 0);

/* مختلط تحت العتبة: مشكوك قليل وسط خصومات سليمة كتير — يفضل معلّم بس */
const mixed = normal.map(x => Object.assign({}, x, { wid: 'cloud' }));
for (let i = 0; i < 12; i++)
  mixed.push({ id: 'm' + i, wid: 'cloud', name: 'غريب' + i + ' 20 قرص', price: 100, discount: 5.22, needsReview: 1, flag: 'خصم مشكوك' });
c('مختلط تحت العتبة: مش مقلوب', M.flippedSheetStats(mixed).flipped, false);

/* مشكوك أقل من ١٠ حتى لو النسبة عالية — ما يتصلحش كله */
c('مشكوك قليل: مش مقلوب', M.flippedSheetStats(flippedSheet(8, 'x')).flipped, false);

/* الفحص بيجمع الشيت المقلوب في بطاقة واحدة */
const wh = [{ id: 'dalla', name: 'دلة' }, { id: 'asia', name: 'اسيا فارم' }];
const audit = M.auditSheets(wh, flippedSheet(50, 'dalla').concat(normal));
c('فحص: شيت مقلوب واحد', audit.flipSheets.length, 1);
c('فحص: بطاقة دلة ٤٤ مشكوك قوي', [audit.flipSheets[0].whName, audit.flipSheets[0].suspect], ['دلة', 44]);

/* V.355: الاستيراد الحاسم بيتصلح بصمت — من غير بوابة سؤال، والعدّادات
   اللي هتظهر في ملحوظة المراجعة جاية من نتيجة الإصلاح نفسها */
const autoSheet = flippedSheet(50, 'dalla');
autoSheet[0].price = 5.22; autoSheet[0].priceSwap = 22.5;
const preview = M.flipPreviewItems(autoSheet);
c('اعرضهم عليّ: ٥٠ خصم وسعر واحد', preview.length, 51);
c('اعرضهم عليّ: أول خصم قبل وبعد', [preview[0].name, preview[0].kind, preview[0].from, preview[0].to],
  ['صنف0 20 قرص', 'discount', 5.2, 20.5]);
c('اعرضهم عليّ: السعر قبل وبعد', [preview[1].kind, preview[1].from, preview[1].to], ['price', 5.22, 22.5]);
const auto = M.autoCorrectFlippedSheet(autoSheet);
c('إصلاح صامت: اتعمل من غير سؤال', !!auto, true);
c('إصلاح صامت: عدّادات الملحوظة', [auto.fixedDisc, auto.fixedPrice], [50, 1]);
c('إصلاح صامت: مفيش مراجعة متبقية', autoSheet.every(x => !x.needsReview), true);
c('إصلاح صامت: النسخة الاحتياطية فيها قبل وبعد',
  [auto.backup[0].discount, auto.backup[0].fixedDiscount, auto.backup[0].price, auto.backup[0].fixedPrice],
  [5.2, 20.5, 5.22, 22.5]);
const autoRestored = M.undoSheetFlip(autoSheet, auto.backup);
c('إصلاح صامت: التراجع بيرجع الكل', [autoRestored, autoSheet[0].discount, autoSheet[0].price], [50, 5.2, 5.22]);

/* V.355: تحت العتبة ما فيش إصلاح صامت والقيم والعلامات زي ما هي */
const below = normal.map(x => Object.assign({}, x, { wid: 'cloud' }));
for (let i = 0; i < 12; i++)
  below.push({ id: 'b' + i, wid: 'cloud', name: 'غريب' + i + ' 20 قرص', price: 100, discount: 5.22, needsReview: 1, flag: 'خصم مشكوك' });
c('تحت العتبة: مفيش إصلاح صامت', M.autoCorrectFlippedSheet(below), null);
c('تحت العتبة: المشكوك فضل معلّم', below.filter(x => x.discount === 5.22 && x.needsReview).length, 12);

/* V.355: بطاقة الفحص شايلة قائمة العرض للشيت المحفوظ */
c('فحص: قائمة العرض في البطاقة', audit.flipSheets[0].preview.length, 50);
c('فحص: أول قيمة في قائمة العرض',
  [audit.flipSheets[0].preview[0].from, audit.flipSheets[0].preview[0].to], [5.2, 20.5]);

/* V.363 ثابت: قلب حاسم بيتصلح تلقائياً وقت الرفع من غير سؤال للعميل —
   مفيش حوار «صلّحهم / سيبهم» في مسار الاستيراد أصلاً */
c('V.363: مفيش حوار تأكيد قلب في الكود', /confirmSheetFlip|نصلحهم زي ما هم مطبوعين/.test(appSrc), false);
const impSheet = flippedSheet(50, 'dalla');
const impBuilt = { items: impSheet };
const impFr = M.applyFlipOnImport(impBuilt);
c('V.363: إصلاح تلقائي وقت الرفع من غير سؤال', !!impFr, true);
c('V.363: عدّادات الملحوظة والتراجع محفوظة', [impBuilt.flipFixed, impBuilt.flipFixedDisc, impBuilt.flipAuto, impBuilt.flipBackup.length], [50, 50, 1, 50]);
c('V.363: القيم اتصلحت فعلاً', impSheet[0].discount, 20.5);
/* V.363: تحت العتبة مفيش إصلاح تلقائي والغامض يفضل «راجع» */
const ambSheet = normal.map(x => Object.assign({}, x, { wid: 'cloud' }));
ambSheet.push({ id: 'amb1', wid: 'cloud', name: 'غامض 20 قرص', price: 100, discount: 5.22, discountDoubt: 1, needsReview: 0, flag: '' });
const ambBuilt = { items: ambSheet };
c('V.363: غامض تحت العتبة ما اتصلحش تلقائي', M.applyFlipOnImport(ambBuilt), null);
M.markAmbiguousNumbers(ambSheet);
const amb = ambSheet[ambSheet.length - 1];
c('V.363: الغامض اتعلم راجع وقيمته زي ما هي', [amb.discount, amb.needsReview, /راجع: الخصم العشري غامض/.test(amb.flag)], [5.22, 1, true]);

console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
process.exit(fail ? 1 : 0);
