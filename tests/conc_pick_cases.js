/* اختبارات «اختار التركيز» (نقطة ٢ في قايمة زياد) — بيانات وهمية بس.
   بتشغّل دالة concNameFor الحقيقية من app.js + منطق تجميع التراكيز نفسه
   (signatureOf + attrsOf من parse.js) على قايمة أصناف وهمية. */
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
const fnSrc = extractFn('concNameFor');
const CONC_RE_SRC = appSrc.match(/var CONC_RE = .*;/);
if (!fnSrc) { console.log('SKIP: concNameFor مش موجودة في النسخة دي'); process.exit(2); }
const mod = new Function('P',
  (CONC_RE_SRC ? CONC_RE_SRC[0] : 'var CONC_RE = /x/;') + '\n' + fnSrc +
  ';return {concNameFor: concNameFor};')(P);

/* نفس منطق concVariants: كل التركيزات المتاحة لنفس الاسم */
function variantsOf(name, corpus) {
  const core = String((P.signatureOf(name) || {}).core || '').trim();
  const byKey = {};
  corpus.forEach(raw => {
    if (String((P.signatureOf(raw) || {}).core || '').trim() !== core) return;
    const a = P.attrsOf(raw);
    if (!a.conc) return;
    const m = raw.match(/[0-9]+(?:[.][0-9]+)?\s*(?:%|ملجم|مجم|مج|جرام|جم|مل|mcg|mg|ml|gm|g)/);
    if (!m) return;
    const disp = m[0].replace(/\s+/g, ' ').trim();
    const key = disp.replace(/\s+/g, '') + '|' + (a.form || '');
    if (!byKey[key]) byKey[key] = { conc: a.conc, form: a.form || '', disp: disp, count: 0 };
    byKey[key].count++;
  });
  return Object.keys(byKey).map(k => byKey[k]);
}

/* ===== بيانات وهمية (مش من شيتات حقيقية) ===== */
const CORPUS = [
  'ابيكوتيل 500 مجم 20 قرص',
  'ابيكوتيل 250 مجم 20 قرص',
  'ابيكوتيل 20 مجم 30 قرص',
  'ابيكوتيل 120 مل شراب',
  'ابيكوتيل 500 مجم 20 قرص',
  'بروفين 400 مجم 20 قرص',
  'بروفين 600 مجم 20 قرص',
  'بروفين فورت 400 مجم 20 قرص',
  'بانادول 500 مجم 24 قرص',
  'بانادول اكسترا 500 مجم 24 قرص',
  'كريم تيست 1 % 30 جم',
  'كريم تيست 2 % 30 جم'
];

const cases = [];
function c(name, got, want) { cases.push({ name, got, want, ok: String(got) === String(want) }); }

/* ١) اسم فيه تركيز: بيتبدّل مش بيتكرر */
c('تبديل تركيز موجود', mod.concNameFor('ابيكوتيل 20 مجم 30 قرص', '500 مجم'), 'ابيكوتيل 500 مجم 30 قرص');
c('تبديل تركيز ملزوق', mod.concNameFor('ابيكوتيل 20مجم 30 قرص', '250 مجم'), 'ابيكوتيل 250 مجم 30 قرص');
c('تبديل في نص الاسم', mod.concNameFor('بروفين فورت 400 مجم 20 قرص', '600 مجم'), 'بروفين فورت 600 مجم 20 قرص');
c('نسبة مئوية', mod.concNameFor('كريم تيست 1 % 30 جم', '2 %'), 'كريم تيست 2 % 30 جم');
c('سائل 250/5', mod.concNameFor('شراب تيست 250 مجم/5 مل 100 مل', '125 مجم'), 'شراب تيست 125 مجم/5 مل 100 مل');

/* ٢) اسم ناقص التركيز: بيتحط بعد اسم العلامة */
c('ناقص: علامة + عبوة', mod.concNameFor('ابيكوتيل 30 قرص', '500 مجم'), 'ابيكوتيل 500 مجم 30 قرص');
c('ناقص: علامة بس', mod.concNameFor('ابيكوتيل', '500 مجم'), 'ابيكوتيل 500 مجم');
c('ناقص: علامتين', mod.concNameFor('بروفين فورت 20 قرص', '600 مجم'), 'بروفين فورت 600 مجم 20 قرص');
c('ناقص: علامة عربي ورقم ملزوق', mod.concNameFor('بانادول 24قرص', '500 مجم'), 'بانادول 500 مجم 24قرص');
c('اسم فاضي', mod.concNameFor('', '500 مجم'), '');
c('تركيز فاضي', mod.concNameFor('ابيكوتيل 30 قرص', ''), '');

/* ٣) قايمة التراكيز المتاحة لنفس الاسم */
function labels(name) {
  return variantsOf(name, CORPUS).map(v => v.disp.replace(/\s+/g, ' ') + '|' + v.form).sort().join(',');
}
c('تراكيز ابيكوتيل (٤ أشكال)', labels('ابيكوتيل'), '120 مل|syr,20 مجم|tab,250 مجم|tab,500 مجم|tab');
c('تراكيز بروفين (٣)', labels('بروفين'), '400 مجم|tab,600 مجم|tab');
c('بروفين فورت لوحده', labels('بروفين فورت'), '400 مجم|tab');
c('بانادول لوحده (مش اكسترا)', labels('بانادول'), '500 مجم|tab');
c('كريم تيست نسبتين', labels('كريم تيست'), '1 %|cream,2 %|cream');
c('اسم غريب مالوش تراكيز', labels('حاجة مش موجودة'), '');

/* ٤) اختيار التركيز بيمنع الخلط في البحث بعد كده */
c('بعد الاختيار: concSame صح', P.concSame('ابيكوتيل 500 مجم', mod.concNameFor('ابيكوتيل 20 مجم 30 قرص', '500 مجم')), true);
c('بعد الاختيار: مش بيطابق تركيز تاني', P.concSame('ابيكوتيل 250 مجم', mod.concNameFor('ابيكوتيل 20 مجم 30 قرص', '500 مجم')), false);

const pass = cases.filter(x => x.ok).length;
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
const groups = {};
cases.forEach(x => {
  const g = x.name.indexOf('تراكيز') >= 0 || x.name.indexOf('لوحده') >= 0 || x.name.indexOf('نسبتين') >= 0 || x.name.indexOf('غريب') >= 0 ? 'قايمة التراكيز'
    : x.name.indexOf('بعد الاختيار') >= 0 ? 'بعد الاختيار' : 'بناء الاسم';
  groups[g] = groups[g] || [0, 0];
  groups[g][1]++; if (x.ok) groups[g][0]++;
});
Object.keys(groups).forEach(g => console.log('  ' + g + ': ' + groups[g][0] + '/' + groups[g][1] + ' = ' + Math.round(groups[g][0] / groups[g][1] * 100) + '%'));
if (process.argv[2] === '-v') cases.filter(x => !x.ok).forEach(x => console.log('FAIL ' + x.name + ' | got: ' + x.got + ' | want: ' + x.want));
process.exit(pass === cases.length ? 0 : 1);
