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
  'discSuspectOf', 'discWeakSwapOf', 'refreshNumFlags', 'flippedSheetStats', 'applySheetFlip',
  'undoSheetFlip', 'rowDiscFlags', 'finalPriceOf', 'auditSheets'];
let src = '';
for (const n of names) { const f = extractFn(n); if (!f) throw new Error('missing ' + n); src += f + '\n'; }
const stubs = `
var state = { dict: { byAr: {}, byEn: {} } };
function canonBrand(b){ return b; }
`;
const M = new Function('P', 'console', stubs + src +
  ';return {flippedSheetStats:flippedSheetStats,applySheetFlip:applySheetFlip,undoSheetFlip:undoSheetFlip,auditSheets:auditSheets,finalPriceOf:finalPriceOf};')(P, console);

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

console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
process.exit(fail ? 1 : 0);
