/* harness: بيحمّل كود الأداة الحقيقي (parse.js + دوال من app.js) من غير أي تعديل،
   ويشغّل ٦٠ حالة اختبار ببيانات وهمية على مسار البحث والمطابقة والتجميع. */
const fs = require('fs');
const path = require('path');
const CUR = path.join(__dirname, 'before');

/* أسماء الملفات على GitHub بتتغير لما تترفع من المتصفح (parse (2).js) — بندور بالبادئة */
function findIn(dir, prefix) {
  const f = fs.readdirSync(dir).find(x => x.startsWith(prefix) && x.endsWith('.js'));
  if (!f) throw new Error('مفيش ملف ' + prefix + '*.js في ' + dir);
  return path.join(dir, f);
}
const parseSrc = fs.readFileSync(findIn(CUR, 'parse'), 'utf8');
const win = {};
new Function('window', parseSrc)(win);
const P = win.WHParse;

const appSrc = fs.readFileSync(findIn(CUR, 'app'), 'utf8');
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
const names = ['numsParts', 'queryParts', 'maxDistFor', 'lev', 'strictSameName'];
let src = '';
for (const n of names) { const f = extractFn(n); if (f) src += f + '\n'; }
const stubs = `
var state = { dict: { byAr: {}, byEn: {} } };
function canonBrand(b){ return b; }
`;
const mod = new Function('P', 'console', stubs + src +
  ';return {numsParts:numsParts,queryParts:queryParts,maxDistFor:maxDistFor,lev:lev,strictSameName:strictSameName};')(P, console);

// نفس منطق filterByNumbers (بدون التخزين)
function searchKeep(query, itemName) {
  const qp = mod.queryParts(query);
  if (typeof P.concSame === 'function' && !P.concSame(query, itemName)) return false;
  if (typeof P.formSame === 'function' && !P.formSame(query, itemName)) return false;
  if (!qp.nums.length) return true;
  const ns = (P.normalize(itemName).match(/[0-9]+(?:[.][0-9]+)?/g) || []).map(Number);
  return qp.nums.every(x => ns.indexOf(x) >= 0);
}

// نفس منطق subsetMerge في paintCompare
function subsetMerge(a, b) {
  const A = a.np.vals, B = b.np.vals;
  const small = A.length <= B.length ? A : B;
  const large = A.length <= B.length ? B : A;
  const largeItem = A.length <= B.length ? b : a;
  for (let i = 0; i < small.length; i++) if (large.indexOf(small[i]) === -1) return false;
  for (let j = 0; j < large.length; j++) {
    if (small.indexOf(large[j]) !== -1) continue;
    if (!largeItem.np.units[large[j]]) return false;
  }
  return true;
}
function sameRow(aName, bName) {
  const sa = P.signatureOf(aName), sb = P.signatureOf(bName);
  if (!sa.core || !sb.core) return false;
  const baseA = 's:' + sa.core + '|' + (sa.form || 'any');
  const baseB = 's:' + sb.core + '|' + (sb.form || 'any');
  if (baseA !== baseB) return false;
  return subsetMerge({ np: mod.numsParts(aName) }, { np: mod.numsParts(bName) });
}

// مطابقة الطلبية الفعلية: نفس منطق matchScannedNames (مسافة تعديل + سماحية)
function orderMatch(query, itemName) {
  if (typeof P.concSame === 'function') {
    if (!P.concSame(query, itemName)) return false;
  }
  if (typeof P.formSame === 'function') {
    if (!P.formSame(query, itemName)) return false;
  }
  const a = P.normalize(P.canonName(query));
  const b = P.normalize(P.canonName(itemName));
  if (!a || !b) return false;
  if (b.indexOf(a) >= 0) return true;
  const md = mod.maxDistFor(a.length);
  return mod.lev(a, b, md) <= md;
}

const cases = [
  // ===== بحث (خصم صنف) =====
  ['تركيز مختلف 400/600', 'بحث', 'بروفين 400', 'بروفين 600 مجم 20 قرص', false],
  ['تركيز نفسه', 'بحث', 'بروفين 400', 'بروفين 400 مجم 20 قرص', true],
  ['أرقام عربية', 'بحث', 'بروفين ٤٠٠', 'بروفين 400 مجم 20 قرص', true],
  ['وحدة ملتصقة mg', 'بحث', 'بروفين 400mg', 'بروفين 400 مجم 20 قرص', true],
  ['سؤال 600 والصنف 400', 'بحث', 'بروفين 600', 'بروفين 400 مجم 30 قرص', false],
  ['اوجمنتين 1جم / 600', 'بحث', 'اوجمنتين 1 جم', 'اوجمنتين 600 مجم 14 قرص', false],
  ['اوجمنتين 1جم / 1جم', 'بحث', 'اوجمنتين 1 جم', 'اوجمنتين 1 جم 14 قرص', true],
  ['اوجمنتين بدون مسافة', 'بحث', 'اوجمنتين 1جم', 'اوجمنتين 1 جم 14 قرص', true],
  ['اموكسيل 250/500', 'بحث', 'اموكسيل 250', 'اموكسيل 500 مجم 12 كبسول', false],
  ['كونجستال بدون تركيز', 'بحث', 'كونجستال', 'كونجستال 20 قرص', true],
  ['فولتارين 50/75', 'بحث', 'فولتارين 50', 'فولتارين 75 مجم امبول', false],
  ['زيثروماكس 250/500', 'بحث', 'زيثروماكس 250', 'زيثروماكس 500 مجم 3 اقراص', false],
  ['ايزوتريتينوين 10/20', 'بحث', 'ايزوتريتينوين 20 مجم', 'ايزوتريتينوين 10 مجم 30 كبسول', false],
  ['كريم نسبة 2%/4%', 'بحث', 'هايدروكينون 2%', 'هايدروكينون 4% كريم', false],
  ['سيتال 500/650', 'بحث', 'سيتال 500', 'سيتال 650 مجم 20 قرص', false],
  ['سيتال أرقام عربية', 'بحث', 'سيتال ٥٠٠', 'سيتال 500 مجم 20 قرص', true],
  ['بنسلين 1.2/2.4', 'بحث', 'بنسلين 1.2 مليون وحدة', 'بنسلين 2.4 مليون وحدة', false],
  ['panadol 500/650', 'بحث', 'panadol 500', 'panadol 650 mg', false],
  ['panadol 500mg', 'بحث', 'panadol 500', 'panadol 500mg 24 tab', true],
  ['سؤال بلا تركيز والصنف 400', 'بحث', 'بروفين', 'بروفين 400 مجم 20 قرص', true],
  ['سؤال بلا تركيز والصنف 600', 'بحث', 'بروفين', 'بروفين 600 مجم 20 قرص', true],
  ['تركيز بلا وحدة', 'بحث', 'سيتال 500', 'سيتال 500 قرص', true],
  ['تركيز مختلف بلا وحدة', 'بحث', 'سيتال 500', 'سيتال 650 قرص', false],
  ['شكل مختلف شراب/أقراص', 'بحث', 'فنتولين بخاخ', 'فنتولين شراب', false],
  ['شراب بتركيز/حجم', 'بحث', 'اموكسيل 250 مجم/5 مل', 'اموكسيل 250 مجم/5 مل 100 مل شراب', true],

  // ===== تجميع (جدول المقارنة) =====
  ['نفس التركيز شكل مختلف: أقراص/شراب', 'تجميع', 'بروفين 400 اقراص', 'بروفين 400 شراب', false],
  ['نفس التركيز شكل مختلف: امبول/لبوس', 'تجميع', 'فولتارين 50 امبول', 'فولتارين 50 لبوس', false],
  ['عبوة مختلفة 20/30', 'تجميع', 'بروفين 400 20 قرص', 'بروفين 400 30 قرص', false],
  ['عبوة نفسها', 'تجميع', 'بروفين 400 20 قرص', 'بروفين 400 20 قرص', true],
  ['تركيز مختلف صفين', 'تجميع', 'كونجستال 20 قرص', 'كونجستال 30 قرص', false],
  ['نفس الدوا بكتابة مختلفة', 'تجميع', 'اوجمنتين 1 جم 14 قرص', 'اوجمنتين 1جم 14قرص', true],
  ['نفس الدوا مل/مجم', 'تجميع', 'اموكسيل 250 مجم/5 مل', 'اموكسيل 250مجم 5مل شراب', true],
  ['نفس الدوا لكن تركيز زيادة', 'تجميع', 'اموكسيل 250 مجم/5 مل', 'اموكسيل 500 مجم/5 مل', false],
  ['نفس الاسم أرقام عربية', 'تجميع', 'سيتال ٥٠٠ مجم', 'سيتال 500 مجم', true],
  ['نفس الدوا 100/200', 'تجميع', 'نيوروتون 100', 'نيوروتون 200', false],
  ['نفس الدوا نفس الجرعة', 'تجميع', 'نيوروتون 100 مجم', 'نيوروتون 100مجم امبول', true],
  ['تركيز مختلف 400/600 تجميع', 'تجميع', 'بروفين 400 مجم 20 قرص', 'بروفين 600 مجم 20 قرص', false],
  ['نفس التركيز مخازن مختلفة', 'تجميع', 'بروفين 400 مجم 20 قرص', 'بروفين 400 مجم 20 قرص', true],
  ['نسبة مختلفة 5%/10%', 'تجميع', 'بيتادين 10%', 'بيتادين 5%', false],
  ['نسبة نفسها', 'تجميع', 'بيتادين 10% محلول', 'بيتادين 10% مرهم', false],
  ['فوار تركيز مختلف', 'تجميع', 'سيلفربان 500', 'سيلفربان 1000', false],
  ['كبسول 20/40', 'تجميع', 'ايزوتريتينوين 20 كبسول', 'ايزوتريتينوين 40 كبسول', false],
  ['لبوس 250/500', 'تجميع', 'باراسيتامول 250 لبوس', 'باراسيتامول 500 لبوس', false],

  // ===== طلبية / نواقصي (مطابقة تقريبية) =====
  ['طلبية: تركيز مختلف', 'طلبية', 'بروفين 400', 'بروفين 600 مجم 20 قرص', false],
  ['طلبية: نفس التركيز', 'طلبية', 'بروفين 400', 'بروفين 400 مجم 20 قرص', true],
  ['طلبية: بلا تركيز في السؤال', 'طلبية', 'كونجستال', 'كونجستال 20 قرص', true],
  ['طلبية: تركيز زيادة في الصنف', 'طلبية', 'اموكسيل 250', 'اموكسيل 250 مجم 12 كبسول', true],
  ['طلبية: panadol 500/650', 'طلبية', 'panadol 500', 'panadol 650 mg', false],
  ['طلبية: الفرق حرف واحد (رقم)', 'طلبية', 'بروفين 400 مجم 20 قرص', 'بروفين 600 مجم 20 قرص', false],
  ['طلبية: الفرق حرف واحد (حرف)', 'طلبية', 'كونجستال', 'كنجستال 20 قرص', true],
  ['طلبية: سيتال 500/650', 'طلبية', 'سيتال 500 مجم 20 قرص', 'سيتال 650 مجم 20 قرص', false],
  ['طلبية: شكل مختلف', 'طلبية', 'فنتولين بخاخ', 'فنتولين شراب', false],
  ['طلبية: نفس الشكل والتركيز', 'طلبية', 'فولتارين 50 امبول', 'فولتارين 50 مجم امبول', true],
  ['طلبية: 1 جم / 1000 مجم', 'طلبية', 'اوجمنتين 1 جم', 'اوجمنتين 1000 مجم 14 قرص', true],
  ['طلبية: أرقام عربية', 'طلبية', 'سيتال ٥٠٠', 'سيتال 500 مجم', true],
  ['طلبية: تركيز مختلف كبير', 'طلبية', 'اموكسيل 250 مجم', 'اموكسيل 1000 مجم', false],
  ['طلبية: الاسم لاتيني', 'طلبية', 'panadol', 'بانادول 500 مجم 24 قرص', true],
  ['طلبية: تركيز ناقص في الصنف', 'طلبية', 'بروفين 400', 'بروفين 20 قرص', true],
  ['نسبة عشرية 0.5%/1%', 'بحث', 'بيتادين 0.5%', 'بيتادين 1% محلول', false],
  ['فيال 500/1000', 'بحث', 'سيفوتاكس 500 فيال', 'سيفوتاكس 1000 فيال', false],
  ['لبوس 80/170', 'تجميع', 'فولتارين 80 لبوس', 'فولتارين 170 لبوس', false],
  ['شراب 100مل/200مل نفس التركيز', 'تجميع', 'اموكسيل 250 مجم/5 مل 100 مل', 'اموكسيل 250 مجم/5 مل 200 مل', true]
];

const results = [];
for (const [desc, kind, q, item, expected] of cases) {
  let got;
  if (kind === 'بحث') got = searchKeep(q, item);
  else if (kind === 'تجميع') got = sameRow(q, item);
  else got = orderMatch(q, item);
  results.push({ desc, kind, q, item, expected, got, ok: got === expected });
}

const byKind = {};
for (const r of results) {
  byKind[r.kind] = byKind[r.kind] || { total: 0, pass: 0 };
  byKind[r.kind].total++;
  if (r.ok) byKind[r.kind].pass++;
}
const pass = results.filter(r => r.ok).length;
console.log('TOTAL ' + pass + '/' + results.length + ' = ' + Math.round(pass / results.length * 100) + '%');
for (const k of Object.keys(byKind)) {
  console.log('  ' + k + ': ' + byKind[k].pass + '/' + byKind[k].total + ' = ' + Math.round(byKind[k].pass / byKind[k].total * 100) + '%');
}
console.log('\nFAILED:');
for (const r of results) if (!r.ok) console.log('  ✗ [' + r.kind + '] ' + r.desc + ' | ' + r.q + ' ⟷ ' + r.item + ' | متوقع ' + r.expected + ' طلع ' + r.got);
