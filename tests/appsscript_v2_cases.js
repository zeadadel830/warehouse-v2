/* V.373: Apps Script v2 + توكن القراءة — بيانات صناعية بالكامل.
   بيختبر: اشتقاق التوكن مطابق لصيغة السكربت (SHA-256 لـphone|code)،
   شكل تصدير LIC_CODES، حد لكل ترخيص من منطق السكربت نفسه،
   parseNames يقبل العربي، ومفيش أسرار مدمجة في كود السكربت. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const syncSrc = fs.readFileSync(path.join(CUR, 'sync.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
const gsSrc = fs.readFileSync(path.join(CUR, 'appsscript-Code.v2.gs'), 'utf8');

function ex(src, n) {
  const i = src.indexOf('function ' + n + '(');
  if (i < 0) return null;
  let j = src.indexOf('{', i), d = 0;
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); }
  }
  return null;
}
const cases = [];
function c(name, got, want) { cases.push({ name, ok: got === want, got, want }); }

/* التوكن: نفس صيغة licToken_ في السكربت */
const licTokenOf = new Function(ex(syncSrc, 'licTokenOf') + ';return licTokenOf;')();
[['01012345678', 'ABCD2345'], ['01000000000', 'WXYZ6789'], ['01055555555', 'a']].forEach(([p, code]) => {
  const want = crypto.createHash('sha256').update(p + '|' + code).digest('hex');
  c('توكن ' + p + ' مطابق SHA-256', licTokenOf(p, code), want);
});
c('السكربت بيحسب نفس الصيغة phone|code', /licToken_\(lic, String\(code\)\)/.test(gsSrc), true);
c('التطبيق ما بيخزنش كود التفعيل', /localStorage\.setItem\([^)]*code/.test(syncSrc), false);

/* تصدير LIC_CODES: خريطة رقم→كود JSON بالظبط، مفعّلين بس */
const licExportCodesText = new Function(ex(syncSrc, 'licExportCodesText') + ';return licExportCodesText;')();
const rows = [
  { phone: '01011111111', code: 'AAAA2222', active: true },
  { phone: '01022222222', code: 'BBBB3333', active: false },
  { phone: '01033333333', code: '', active: true },
  { phone: '01044444444', code: 'CCCC4444' }
];
const text = licExportCodesText(rows);
c('التصدير JSON خريطة صافية', text, '{"01011111111":"AAAA2222","01044444444":"CCCC4444"}');
c('الموقوف مش في التصدير', text.includes('01022222222'), false);
c('زر التصدير في شاشة التراخيص', syncSrc.includes('تصدير أكواد السكربت'), true);

/* حد لكل ترخيص — منطق السكربت نفسه */
const licLimitDecide_ = new Function(ex(gsSrc, 'licLimitDecide_') + ';return licLimitDecide_;')();
c('ترخيص تحت الحد يعدي', licLimitDecide_({ kind: 'token', usedLicense: 19, usedTotal: 19, codesKnown: 1 }).allow, true);
c('ترخيص وصل 20 يقف برسالة الحد', licLimitDecide_({ kind: 'token', usedLicense: 20, usedTotal: 20, codesKnown: 5 }).error, 'license_limit');
c('حد ترخيص ما يوقفش التاني', licLimitDecide_({ kind: 'token', usedLicense: 0, usedTotal: 20, codesKnown: 5 }).allow, true);
c('الإجمالي يكبر مع العملاء (5×20)', licLimitDecide_({ kind: 'token', usedLicense: 1, usedTotal: 99, codesKnown: 5 }).allow, true);
c('الإجمالي يقف عند عدد الأكواد×20', licLimitDecide_({ kind: 'token', usedLicense: 1, usedTotal: 100, codesKnown: 5 }).allow, false);
c('legacy له سقف منفصل', licLimitDecide_({ kind: 'legacy', usedLegacy: 100 }).allow, false);
c('legacy تحت السقف يعدي', licLimitDecide_({ kind: 'legacy', usedLegacy: 3 }).allow, true);

/* parseNames يقبل العربي والإنجليزي */
const parseNames = new Function(ex(gsSrc, 'parseNames') + ';return parseNames;')();
const names = parseNames(JSON.stringify({ names: ['BRUFEN 600MG 30 TAB', 'اختبار حمل مستورد', 'كاليولا', 'x', ''] }));
c('parseNames إنجليزي يعدي', names.includes('BRUFEN 600MG 30 TAB'), true);
c('parseNames عربي يعدي', names.includes('اختبار حمل مستورد'), true);
c('parseNames عربي قصير يعدي', names.includes('كاليولا'), true);
c('البرومبت ما بيقولش تجاهل العربي', /تجاهل[^']*عربي/.test(gsSrc), false);

/* أسرار وفرض وحقول الرد */
c('مفيش أكواد مدمجة في السكربت', /SEED_CODES|SEED_STATS_KEY/.test(gsSrc), false);
c('STATS_KEY من الخصائص بس', gsSrc.includes("getProperty('STATS_KEY')"), true);
c('الفرض اختياري ENFORCE_TOKEN', gsSrc.includes('ENFORCE_TOKEN'), true);
c('الرد فيه codes_known', gsSrc.includes('codes_known'), true);
c('blocks لسه موجودة', gsSrc.includes('PROMPT_BLOCKS') && gsSrc.includes('parseBlocks_'), true);
c('التطبيق بيبعت lic/tok في النواقص', appSrc.includes("kind: 'order'" ) && appSrc.includes('readAuthFields()'), true);
c('التطبيق بيبعت lic/tok في blocks', appSrc.includes("kind: 'blocks'") && appSrc.split('readAuthFields()').length >= 3, true);
c('رسالة عربية لحد الترخيص', appSrc.includes('وصلت حد قراءة الصور لترخيصك'), true);
c('رسالة عربية لغير المفعّل', appSrc.includes('قراءة الصور محتاجة ترخيص مفعّل'), true);

let pass = 0;
for (const t of cases) { if (t.ok) pass++; else console.log('FAIL:', t.name, 'got', t.got, 'want', t.want); }
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
process.exit(pass === cases.length ? 0 : 1);
