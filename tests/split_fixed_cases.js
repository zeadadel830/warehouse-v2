/* مجموعة ثابتة — قواعد فصل التجميع V.360، لا تُعدَّل إلا بموافقة صاحب المشروع.
   أصلها مراجعة ٣٠٠ مدخل كتالوج فرق سعرهم أكتر من ٣ أضعاف من شيتات
   صاحب المشروع (٢٦٣ دمج غلط: خط منتج/نكهة تحت نفس العلامة، كلمة علامة
   قصيرة والكلمة التانية هي العلامة الحقيقية، شكل مختلف، تركيز مختلف).
   الأسماء هنا اصطناعية بنفس البنية اللغوية، والأصل الحقيقي محفوظ محليًا
   بره الريبو العام عند صاحب المشروع. الدمج الغلط لازم يفضل مفصول،
   ونفس الصنف بصيغ كتابة مختلفة لازم يفضل صف واحد. */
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
const names = ['numsParts', 'maxDistFor', 'lev', 'phonMatches', 'wordMatches',
  'brandWordOf', 'groupSameName', 'statedConcOf', 'clusterItems'];
let src = '';
for (const n of names) { const f = extractFn(n); if (f) src += f + '\n'; }
const stubs = `
var state = { dict: { byAr: {}, byEn: {} } };
function canonBrand(b){ return b; }
`;
const mod = new Function('P', 'console', stubs + src +
  ';return {groupSameName:groupSameName,clusterItems:clusterItems};')(P, console);

// [العيلة, اسم شيت أ, اسم شيت ب, يتجمعوا؟]
const pairs = [
  // خط منتج/نكهة تحت نفس العلامة من غير تركيز — الكلمة التانية هوية
  ['خط نكهة مختلف', 'عشبه نعناع', 'عشبه قرفه', false],
  ['خط نكهة نفسه', 'عشبه نعناع', 'عشبه نعناع', true],
  ['كريم خط مختلف حجم واحد', 'نونو رطب كريم 50 جم', 'نونو جاف كريم 50 جم', false],
  ['كريم خط نفسه صيغة كتابة', 'نونو رطب كريم 50 جم', 'نونو رطب 50 جم كريم', true],
  ['خط زيادة في طرف واحد شك يفصل', 'نونو رطب كريم 50 جم', 'نونو كريم 50 جم', false],
  // كلمة علامة قصيرة والكلمة التانية هي العلامة الحقيقية
  ['علامة قصيرة خط مختلف', 'بو كارب 30 كبسوله', 'بو ويل 30 كبسوله', false],
  ['علامة قصيرة حرف خط مختلف', 'تري زد 30 قرص', 'تري وان 30 قرص', false],
  ['علامة قصيرة خط نفسه', 'بو كارب 30 كبسوله', 'بو كارب 30 كبسول', true],
  ['علامة قصيرة كلمة تالتة مختلفة', 'جي ليت سيرم 30 مل', 'جي ليت ليب بالم', false],
  ['علامة قصيرة سيرم/رول', 'جي ليت سيرم 30 مل', 'جي ليت رول اون 50 مل', false],
  // شكل مختلف يفرّق دايمًا، حتى لو التركيز ناقص في طرف
  ['نقط/اقراص تركيز ناقص', 'زيلوكس نقط 15 مل', 'زيلوكس 10 مجم اقراص', false],
  ['كريم/مرهم من غير تركيز', 'زيلوكس كريم 30 جم', 'زيلوكس مرهم 30 جم', false],
  ['سيرم/بالم', 'جي ليت سيرم', 'جي ليت بالم', false],
  ['بلسم/شامبو', 'نوفا بلسم 100 مل', 'نوفا شامبو 100 مل', false],
  ['زيت/كريم', 'نوفا زيت 100 مل', 'نوفا كريم 100 جم', false],
  ['معلق/شراب نفس العيلة', 'زيلوكس 457 مجم 70 مل معلق', 'زيلوكس 457 شراب 70 مل', true],
  // تركيز مختلف
  ['تركيز مختلف شراب', 'زيلوكس 312 مجم شراب', 'زيلوكس 457 مجم شراب', false],
  // عدد عبوة صريح مذكور في الطرفين ومختلف يفرّق — قلم/خرطوشة
  ['قلم/5 اقلام', 'انسولينكس قلم', 'انسولينكس 5 اقلام', false],
  ['قلم واحد/قلم', 'انسولينكس 1 قلم', 'انسولينكس قلم', true],
  ['5 اقلام/5 اقلام', 'انسولينكس 5 اقلام', 'انسولينكس 5 قلم', true],
  ['خرطوشة/5 خراطيش', 'انسولينكس خرطوشه', 'انسولينكس 5 خراطيش', false],
  ['قلم/خرطوشة شكل مختلف', 'انسولينكس قلم', 'انسولينكس خرطوشه', false],
  ['عبوة كبسول مختلفة نفس التركيز', 'اتراكس 100 مجم 4 كبسوله', 'اتراكس 100 مجم 15 كبسوله', false],
  // ضوابط إيجابية: نفس الصنف ما يتفتتش
  ['شركة زيادة مع تركيز', 'كتالوكس نوفارتس 50 مجم 20 قرص', 'كتالوكس 50 مجم 20 قرص', true],
  ['مغلف وصف عام', 'بروفلوكس 400 مجم مغلف 20 قرص', 'بروفلوكس 400 مجم 20 قرص', true],
  ['خط نفسه حجم ناقص', 'نونو رطب كريم 50 جم', 'نونو رطب كريم', true],
  ['حجم ناقص طرف', 'لاموكس كريم', 'لاموكس 15 جم كريم', true]
];
let pass = 0;
const failed = [];
for (const [fam, a, b, exp] of pairs) {
  const got = mod.groupSameName(a, b);
  const got2 = mod.groupSameName(b, a);
  if (got === exp && got2 === exp) pass++;
  else failed.push('  ✗ ' + fam + ' | ' + a + ' ⟷ ' + b + ' | متوقع ' + exp + ' طلع ' + got + '/' + got2);
}

// حارس السعر: عنقود فرق سعره أكتر من ٣ أضعاف مش واثق
function clusterCheck(label, items, expRows, expConfident) {
  const cls = mod.clusterItems(items);
  const ok = cls.length === expRows &&
    (expConfident === null || cls.every(c => c.confident === expConfident));
  if (ok) pass++;
  else failed.push('  ✗ ' + label + ' | صفوف ' + cls.length + ' متوقع ' + expRows +
    ' واثق ' + cls.map(c => c.confident).join(',') + ' متوقع ' + expConfident);
  return cls;
}
let total = pairs.length;
clusterCheck('حارس سعر >3x مش واثق', [
  { wid: 'a', name: 'زيلوكس كريم 30 جم', price: 10, discount: 20 },
  { wid: 'b', name: 'زيلوكس كريم 30 جم', price: 100, discount: 20 }
], 1, false); total++;
/* V.361: «قريب» بقى فرق سعر قائمة لحد ٢٪ بس — 90 قصاد 100 فرق سعر
   يتعلم غير واثق بقاعدة الثقة المعتمدة، والقريب فعلًا 99 قصاد 100 */
clusterCheck('سعر قريب واثق', [
  { wid: 'a', name: 'زيلوكس كريم 30 جم', price: 99, discount: 20 },
  { wid: 'b', name: 'زيلوكس كريم 30 جم', price: 100, discount: 25 }
], 1, true); total++;
// حد الدمج بالتسلسل: خطين مختلفين ما يتجمعوش عبر اسم ناقص الخط
clusterCheck('تسلسل خطين عبر ناقص', [
  { wid: 'a', name: 'نونو نعناع كريم 50 جم', price: 50, discount: 20 },
  { wid: 'b', name: 'نونو كريم 50 جم', price: 52, discount: 20 },
  { wid: 'c', name: 'نونو قرفه كريم 50 جم', price: 51, discount: 20 }
], 3, true); total++;
// تركيز ناقص غامض بين تركيزين: يفضل صف لوحده
clusterCheck('تركيز ناقص غامض', [
  { wid: 'a', name: 'زيلوكس 312 مجم شراب 75 مل', price: 55, discount: 30 },
  { wid: 'b', name: 'زيلوكس شراب', price: 56, discount: 30 },
  { wid: 'c', name: 'زيلوكس 457 مجم شراب 70 مل', price: 57, discount: 30 }
], 3, null); total++;
// كيورام النمط: ٤ صفوف (625 / 1جم / 312.5 شراب / 457 شراب)
clusterCheck('نمط ٤ تركيزات', [
  { wid: 'a', name: 'كيولوكس 625 مجم 12 قرص', price: 106, discount: 22 },
  { wid: 'b', name: 'كيولوكس 625 مجم 12 ق - 18', price: 106, discount: 23 },
  { wid: 'a', name: 'كيولوكس 1 جم 12 قرص 180 ج', price: 180, discount: 34 },
  { wid: 'b', name: '18 - كيولوكس 1 جم 12 قرص - 18', price: 180, discount: 32 },
  { wid: 'a', name: 'كيولوكس 312 مجم شراب', price: 82, discount: 33 },
  { wid: 'b', name: '30 كبسوله كيولوكس 5.312 شراب 75 مل', price: 82, discount: 32 },
  { wid: 'a', name: 'كيولوكس 457 مجم 70 مل معلق', price: 97, discount: 41 },
  { wid: 'b', name: 'كيولوكس 457 شراب 70 مل - 18', price: 97, discount: 38 }
], 4, true); total++;

console.log('TOTAL ' + pass + '/' + total + ' = ' + Math.round(pass / total * 100) + '%');
console.log('\nFAILED:');
failed.forEach(f => console.log(f));
process.exit(failed.length ? 1 : 0);
