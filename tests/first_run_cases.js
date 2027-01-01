/* V.372: أول تشغيل بسيط + هيدر ثابت صلب + لبوس/أقماع/تحاميل شكل واحد.
   أسماء اصطناعية بنفس بنية حالة سيتال الحقيقية. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(CUR, 'styles.css'), 'utf8');
function ex(n) {
  const i = appSrc.indexOf('function ' + n + '(');
  if (i < 0) throw new Error(n);
  let j = appSrc.indexOf('{', i), d = 0;
  for (let k = j; k < appSrc.length; k++) {
    if (appSrc[k] === '{') d++;
    else if (appSrc[k] === '}') { d--; if (!d) return appSrc.slice(i, k + 1); }
  }
  throw new Error(n);
}
const names = ['savedWarehouseStats', 'emptyStateKind', 'firstRunHtml',
  'numsParts', 'maxDistFor', 'lev', 'phonMatches', 'wordMatches', 'brandWordOf',
  'groupSameName', 'statedConcOf', 'clusterItems'];
const M = new Function('P', 'var state={dict:{byAr:{},byEn:{}}};function canonBrand(b){return b;}' +
  'function refreshNumFlags(){}\n' + names.map(ex).join('\n') +
  ';return {firstRunHtml,clusterItems,wordMatches};')(P);

let pass = 0, fail = 0;
function c(label, ok) { if (ok) pass++; else { fail++; console.log('FAIL', label); } }

/* أول تشغيل */
const fr = M.firstRunHtml([]);
c('من غير شيتات: خطوات البداية', /ارفع شيتات المخازن/.test(fr) && /ابحث عن صنف وقارن الخصم/.test(fr) && /اعمل طلبيتك/.test(fr));
c('من غير شيتات: زرار رفع بارز', /first-run-cta/.test(fr) && /data-go-warehouses/.test(fr));
c('من غير شيتات: مفيش أدوات مالك', !/مالك|تراخيص|فحص الشيتات/.test(fr));
c('عنده شيتات: مفيش شاشة بداية', M.firstRunHtml([{ rowCount: 4692 }]) === '');
c('مسودة بس: شاشة بداية', M.firstRunHtml([{ status: 'draft', rowCount: 100 }]) !== '');

/* الهيدر الثابت */
c('هيدر نهاري صلب وz-index عالي', /\.top \{[^}]*z-index: 999;[^}]*background: #f3f5f3;/.test(css));
c('هيدر ليلي صلب مش شفاف', /html\.dark \.top \{ background: #101614; \}/.test(css) &&
  !/html\.dark[^{]*\.top \{ background: transparent/.test(css));
c('شريط الطلبية تحت الهيدر مش فوقه', /\.scan-bar \{\s*position: sticky; top: calc\(64px/.test(css));
c('شريط الرجوع من غير حشو مضاعف', /\.bar-slot \{ padding: 6px 0 0; \}/.test(css));

/* لبوس = أقماع = تحاميل */
c('اقماع شكل لبوس', JSON.stringify(P.attrsOf('دوابينا اقماع').forms) === '["supp"]');
c('أقماع شكل لبوس', JSON.stringify(P.attrsOf('دوابينا أقماع').forms) === '["supp"]');
c('تحاميل شكل لبوس', JSON.stringify(P.attrsOf('دوابينا تحاميل').forms) === '["supp"]');
c('كلمة بحث اقماع معروفة', /'اقماع': 'supp'/.test(appSrc));
function rows(list) {
  return M.clusterItems(list.map((x, i) => ({ id: i, wid: x[0], name: x[1], price: x[2], discount: x[3] }))).length;
}
c('لبوس وأقماع نفس السعر صف واحد مخزنين', rows([
  ['a', 'دوابينا 120 مجم لبوس اطفال 5 لبوس ثلاجة', 13, 41],
  ['b', 'دوابينا اقماع', 13, 42]]) === 1);
c('لبوس وتحاميل صف واحد', rows([
  ['a', 'دوابينا 120 مجم لبوس 5 لبوس', 13, 41],
  ['b', 'دوابينا 120 مجم تحاميل 5 تحاميل', 13, 42]]) === 1);
c('شراب ضد لبوس يفضل منفصل', rows([
  ['a', 'دوابينا 120 مجم لبوس 5 لبوس', 13, 41],
  ['b', 'دوابينا شراب 60 مل', 13, 42]]) === 2);

/* علامتان متشابهتان حرفياً صنفين مختلفين (بنية ميلوكين/مالكون) */
function mk(w) { return { raw: w, sk: P.translitSkeleton(w), soft: P.translitSoft(w), phon: P.translitPhon(w) }; }
c('ميلوبين ضد مالبون ما يتطابقوش', M.wordMatches(mk('ميلوبين'), mk('مالبون')) === false);
c('تهجئة حقيقية لنفس العلامة تتطابق', M.wordMatches(mk('ميجاليز'), mk('ميجاليس')) === true);
c('علامتين متشابهتين نفس الشكل والسعر القريب صفين', rows([
  ['a', 'ميلوبين 4% كريم 20 جم', 70, 32.5],
  ['b', 'مالبون كريم', 60, 27.5],
  ['c', 'مالبون كريم', 70, 29]]) === 2);
c('نفس العلامة بتهجئة قريبة صف واحد', rows([
  ['a', 'ميجاليز 4% كريم 20 جم', 70, 32.5],
  ['b', 'ميجاليس كريم 20 جم', 70, 34]]) === 1);
c('مكدّس: كل صنف بلوك لوحده من غير ركوب', /\.mx-stack-item \{ display: flex; flex-direction: column; gap: 2px;/.test(css) &&
  /\.mx-stack-item \.mx-psm \{ white-space: normal;/.test(css));

console.log('TOTAL ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
