/* V.357: تقليل ملحوظات فحص الشيتات على شيتات دلة/آسيا الحقيقية.
   قبل: ٤٨ زوج «صفين شبه بعض» + ٦ ناقص + ١٠ مراجعة = ٦٤ ملحوظة.
   بعد: صفر زوج + ٤ مراجعة حقيقية (أصناف من غير اسم فيها فلوس). */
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
  'discSuspectOf', 'discWeakSwapOf', 'flippedSheetStats', 'flipPreviewItems',
  'rowDiscFlags', 'finalPriceOf', 'auditSheets', 'dropNoMoneyItems'];
let src = '';
for (const n of names) { const f = extractFn(n); if (!f) throw new Error('missing ' + n); src += f + '\n'; }
const stubs = `\nvar state = { dict: { byAr: {}, byEn: {} } };\nfunction canonBrand(b){ return b; }\n`;
const M = new Function('P', 'console', stubs + src +
  ';return {groupSameName:groupSameName,clusterItems:clusterItems,auditSheets:auditSheets,statedConcOf:statedConcOf,dropNoMoneyItems:dropNoMoneyItems};')(P, console);

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}

/* أشكال حقيقية كانت ناقصة: جيل/سبراي/صابون/معلق/كبسوله */
c('جيل = جل بحجم', M.groupSameName('ثرومبكس جيل', 'ثرومبكس 40 جم جيل'), true);
c('غلط وحدة مجم/جم في كريم', M.groupSameName('داكى كريم 60 مجم للتفتيح', 'داكي 60 جم كريم تفتيح'), true);
c('صابون بحجم ناقص', M.groupSameName('ناترى صابون', 'ناترى 100 جرام صابون'), true);
c('صابون حجمين مختلفين يفرّق', M.groupSameName('ناترى 100 جم صابون', 'ناترى 50 جم صابون'), false);
c('اسبراي غير جيل', M.groupSameName('يونيفرسال اسبراى', 'يونيفرسال جيل 100 جم'), false);
c('سبراي غير معجون', M.groupSameName('اوركس سبراي للفم', 'اوركس معجون اسنان 50 جم'), false);
c('معلق غير كبسول', M.groupSameName('زيثروكان 200 مج معلق', 'زيثروكان 500 مج 3 كبسوله'), false);
c('فوار بحجم جرام', M.groupSameName('كولى يورينال فوار', 'كولي يورينال 60 جم فوار'), true);
c('لبن 400 جم حجم مش تركيز', M.groupSameName('نستوجين رقم 2', 'نستوجين 2 400 جم لبن'), true);
c('اوجمنتين 1 جم لسه تركيز', M.groupSameName('اوجمنتين 1 جم 14 قرص', 'اوجمنتين 625 مجم 14 قرص'), false);

/* كلمات خط مركبة */
c('تريتاس غير كومب', M.groupSameName('تريتاس 5 مجم 14 ق', 'تريتاس كومب 14 ق'), false);
c('ايزابريل غير كو', M.groupSameName('ايزابريل 10 مج 30 قرص', 'ايزابريل كو 30 قرص'), false);
c('جليبتوباك غير مت', M.groupSameName('جليبتوباك 30 قرص', 'جليبتوباك مت 1000/12.5 مجم 30 قرص'), false);
c('بلس = بلاس', M.groupSameName('ال كارنتين 20 كبسول', 'ال كارنتين بلاس 20 كبسول'), false);
c('بلاس = بلاس', M.groupSameName('ال كارنتين بلاس 20 كبسول', 'ال كارنتين بلاس 20 كبسوله'), true);

/* statedConcOf: حجم الأنبوبة مش تركيز مذكور */
c('كريم 15 جم مش تركيز', M.statedConcOf('لاميفين 15 جم كريم'), '');
c('كريم 1% تركيز', M.statedConcOf('لاميفين 1% كريم 15 جم'), '1%');
c('قرص 500 مجم تركيز', M.statedConcOf('بانادول 500 مجم 20 قرص'), '500mg');

/* حذف الصفوف من غير سعر وخصم بس */
const dm = M.dropNoMoneyItems([
  { name: '# قرص', price: null, discount: null },
  { name: 'والرقبه 50 مل', price: null, discount: null },
  { name: 'ي', price: 21, discount: 31 },
  { name: 'كتافلام 50 مجم', price: 86, discount: null }
]);
c('من غير فلوس يتحذف', dm.dropped, 2);
c('اللي فيه فلوس يفضل', dm.items.map(i => i.name), ['ي', 'كتافلام 50 مجم']);

/* فحص الشيتات: إنذارات كاذبة ما تطلعش، والحقيقي يفضل */
const wh = [{ id: 'dalla', name: 'دلة' }, { id: 'asia', name: 'اسيا' }, { id: 'x', name: 'س' }];
function auditOf(items) { return M.auditSheets(wh, items).counts; }
/* صنفين مختلفين من نفس المخزن لوحده = الشيت فاصلهم قصدًا */
c('نفس المخزن ما يعلّمش', auditOf([
  { id: 1, wid: 'asia', name: 'بي اي ايه 300 مج 30 قرص', price: 120, discount: 23 },
  { id: 2, wid: 'asia', name: 'بي اي ايه بیشنت كير 30 قرص', price: 175, discount: 25 }
]).split, 0);
/* أسعار بعيدة = مش نفس الصنف */
c('سعر بعيد ما يعلّمش', auditOf([
  { id: 1, wid: 'dalla', name: 'سانسو فوليك اسيد 800 مجم 28 ق', price: 300, discount: 30 },
  { id: 2, wid: 'asia', name: 'سانسو هيماتنيك 28 ق', price: 90, discount: 30 }
]).split, 0);
/* انفصال حقيقي لسه يتعلم: تركيز ناقص غامض بين تركيزين */
c('غموض تركيز يتعلم', auditOf([
  { id: 1, wid: 'dalla', name: 'ميجاليز 30 قرص', price: 72, discount: 40 },
  { id: 2, wid: 'asia', name: 'ميجاليز 1000 مجم 30 قرص', price: 72, discount: 42 },
  { id: 3, wid: 'x', name: 'ميجاليز 3000 مجم 30 قرص', price: 74, discount: 41 }
]).split >= 1, true);
/* خصم بعيد: صفر حقيقي بصياغة واضحة، وسعر بعيد ما يعلّمش */
const farRes = M.auditSheets(wh, [
  { id: 1, wid: 'dalla', name: 'اتلاكير 20 قرص', price: 220, discount: 31 },
  { id: 2, wid: 'asia', name: 'اتلاكير 20 قرص', price: 220, discount: 0 },
  { id: 3, wid: 'x', name: 'اتلاكير 20 قرص', price: 220, discount: 32 }
]);
c('خصم صفر يتعلم', farRes.counts.far, 1);
c('صياغة الصفر', /خصم صفر/.test(farRes.findings.find(f => f.kind === 'far').reason), true);
c('سعر بعيد ما يعلّمش خصم', auditOf([
  { id: 1, wid: 'dalla', name: 'بيبي تشك اختبار حمل', price: 25, discount: 83 },
  { id: 2, wid: 'asia', name: 'بيبي تشك اختبار حمل', price: 90, discount: 23 },
  { id: 3, wid: 'x', name: 'بيبي تشك اختبار حمل', price: 95, discount: 24 }
]).far, 0);

console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
if (fail) process.exit(1);
