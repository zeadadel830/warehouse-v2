/* V.368: زرارين جماعيين جنب «محتاج مراجعة» في أصناف الطلبية —
   «تمام للكل» نفس سلوك «تمام» الفردي، و«حذف الكل» يشيل أصناف المراجعة.
   وشريط العنوان الثابت خلفيته صح نهاري وليلي (مش inline فاتحة). */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const app = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(CUR, 'styles.css'), 'utf8');
let pass = 0, fail = 0;
function c(label, ok) { if (ok) pass++; else { fail++; console.log('FAIL', label); } }

c('زرار تمام للكل للمراجعة موجود بعدده',
  /id="scan-rev-ok-all"[^>]*>تمام للكل \(' \+ fmtInt\(rev\.length\)/.test(app));
c('زرار حذف الكل للمراجعة موجود بعدده',
  /id="scan-rev-del-all"[^>]*>حذف الكل \(' \+ fmtInt\(rev\.length\)/.test(app));
c('عنوان محتاج مراجعة جوه شريط ثابت',
  /<div class="scan-bar">'\s*\+\s*'<h3 class="scan-head scan-head-rev">محتاج مراجعة/.test(app));
c('معالج تمام للكل: done ok وreview تتشال وconfirmed',
  /scan-rev-ok-all[\s\S]{0,400}r\.review && !r\.done\) \{ r\.done = 'ok'; r\.review = false; r\.confirmed = true;/.test(app));
c('معالج حذف الكل: done del لأصناف المراجعة الحية بس',
  /scan-rev-del-all[\s\S]{0,300}r\.review && !r\.done\) \{ r\.done = 'del';/.test(app));
/* V.372: الشريط بيقف تحت الهيدر الثابت مش فوقه (كان top: 0 فراكب) */
c('شريط العنوان كلاس في CSS ثابت تحت الهيدر',
  /\.scan-bar \{\s*position: sticky; top: calc\(64px \+ env\(safe-area-inset-top, 0px\)\); z-index: 6; background: #f3f5f3;/.test(css));
c('شريط العنوان ليلي غامق',
  /html\.dark \.scan-bar \{ background: #101614; \}/.test(css));
c('مفيش خلفية شريط inline فاتحة في app.js',
  app.indexOf('background:#f3f5f3') === -1);
console.log('TOTAL ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
