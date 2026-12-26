/* قاعدة زياد: التخصيص بيضيّق النتيجة وميوسّعهاش — بيانات وهمية بالكامل.
   بيشغّل querySpec + specMatch الحقيقية من app.js مع parse.js الحقيقي. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function ex(n) { const i = appSrc.indexOf('function ' + n + '('); if (i < 0) return null; let j = appSrc.indexOf('{', i), d = 0; for (let k = j; k < appSrc.length; k++) { const c = appSrc[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return appSrc.slice(i, k + 1); } } return null; }
const parts = ['lev', 'phonMatches', 'wordMatches', 'coreWordsMatch', 'querySpec', 'concNumsOf', 'specMatch'].map(ex);
if (parts.some(x => !x)) { console.log('SKIP: القاعدة الصارمة مش موجودة في النسخة دي'); process.exit(2); }
const M = new Function('P', parts.join('\n') + ';return {querySpec:querySpec,specMatch:specMatch,concNumsOf:concNumsOf};')(P);

const cases = [];
function c(name, got, want) { cases.push({ name, ok: got === want, got, want }); }
function m(q, item) { return M.specMatch(M.querySpec(q), item); }

// ١) اسم لوحده = كل أنواعه
c('كتافلام: أقراص ٢٥', m('كتافلام', 'كتافلام 25 مجم 30 قرص'), true);
c('كتافلام: أقراص ٥٠', m('كتافلام', 'كتافلام 50 مجم 30 قرص'), true);
c('كتافلام: أمبول', m('كتافلام', 'كتافلام 75 مجم 3 امبول'), true);
c('كتافلام: براند تاني ممنوع', m('كتافلام', 'كتافست 50 مجم 20 قرص'), false);

// ٢) اسم + شكل = الشكل ده بس
c('كتافلام أقراص: أقراص', m('كتافلام أقراص', 'كتافلام 25 مجم 30 قرص'), true);
c('كتافلام أقراص: أمبول ممنوع', m('كتافلام أقراص', 'كتافلام 75 مجم 3 امبول'), false);

// ٣) اسم + تركيز = التركيز ده بس
c('كتافلام ٥٠: ٥٠', m('كتافلام 50', 'كتافلام 50 مجم 30 قرص'), true);
c('كتافلام ٥٠: ٢٥ ممنوع', m('كتافلام 50', 'كتافلام 25 مجم 30 قرص'), false);
c('كتافلام ٥٠: براند قريب ممنوع', m('كتافلام 50', 'كتافست 50 مجم 20 قرص'), false);

// ٤) حالات زياد الحقيقية (أسماء وهمية بنفس الشكل)
c('بروفين ٤٠٠: ٤٠٠ أقراص', m('بروفين 400', 'بروفين 400 مجم 30 قرص'), true);
c('بروفين ٤٠٠: ٦٠٠ ممنوع', m('بروفين 400', 'بروفين 600 مجم 20 قرص'), false);
c('بروفين ٤٠٠: فورت ممنوع', m('بروفين 400', 'بروفين فورت 400 مجم 20 قرص'), false);
c('بروفين ٤٠٠: خط تاني ممنوع', m('بروفين 400', 'بروفن كريم مرطب 50 جم'), false);
c('بروفين ٤٠٠ مجم ٣٠ قرص', m('بروفين 400 مجم 30 قرص', 'بروفين 400 مجم 30 قرص'), true);
c('بروفين لوحده: ٦٠٠ مسموح', m('بروفين', 'بروفين 600 مجم 20 قرص'), true);

// ٤ب) قاعدة زياد النهائية: الاسم + رقم = أي شكل فيه الرقم ده
c('كتافلام ٥٠: أمبول ٥٠ مسموح', m('كتافلام 50', 'كتافلام 50 مجم 5 امبول'), true);
c('كتافلام ٥٠: أقراص ٥٠ مسموح', m('كتافلام 50', 'كتافلام 50 مجم 30 قرص'), true);
c('كتافلام ٥٠: أمبول ٧٥ ممنوع', m('كتافلام 50', 'كتافلام 75 مجم 5 امبول'), false);
c('كتافلام ٥٠: عبوة ٥٠ مش تركيز', m('كتافلام 50', 'كتافلام 25 مجم 50 قرص'), false);
c('كتافلام أقراص: كل التركيزات', m('كتافلام اقراص', 'كتافلام 100 مجم 20 قرص'), true);

// ٥) لاتيني مقابل عربي
c('brufen 400 → بروفين ٤٠٠', m('brufen 400', 'بروفين 400 مجم 30 قرص'), true);

// ٦) التركيز من غير وحدة في السؤال
c('ابيكوتيل ٥٠٠: ٥٠٠', m('ابيكوتيل 500', 'ابيكوتيل 500 مجم 20 قرص'), true);
c('ابيكوتيل ٥٠٠: ٢٠ ممنوع', m('ابيكوتيل 500', 'ابيكوتيل 20 مجم 30 قرص'), false);

const pass = cases.filter(x => x.ok).length;
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
if (process.argv[2] === '-v') cases.filter(x => !x.ok).forEach(x => console.log('FAIL ' + x.name + ' | got ' + x.got + ' want ' + x.want));
process.exit(pass === cases.length ? 0 : 1);
