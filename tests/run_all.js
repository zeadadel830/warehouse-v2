#!/usr/bin/env node
/* بوابة النشر: بتشغّل كل مجموعات الاختبار بما فيها المجموعة الثابتة
   (reference_fixed_cases — مرجع صاحب المشروع، لا تُعدَّل إلا بموافقته).
   أي فشل = كود خروج ١ = ممنوع النشر.
   V.358: تخطي wipe_regression بيتحسب فشل، مش نجاح صامت — الاختبار ده
   لازم يشتغل على متصفح حقيقي، ولو المتصفح مش متاح أو محجوب البوابة
   تقع وتقول السبب بالعربي بدل ما تعدّي كأنها نجحت.
   الاستخدام: node tests/run_all.js  (لازم قبل أي رفع نسخة) */
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const here = __dirname;
const appDir = process.env.WH_APP_DIR || path.join(here, '..');
const suites = fs.readdirSync(here)
  .filter(f => /(_cases\.js|grouping_battery\.js|wipe_regression\.js)$/.test(f))
  .sort();

/* بندوّر على متصفح حقيقي في الأماكن المعروفة قبل ما نعلن التخطي */
function findChrome() {
  const candidates = [process.env.WH_CHROME, 'google-chrome', 'chromium',
    'chromium-browser', '/opt/meta-chromium/chrome'].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 10000 });
    if (r.status === 0) return bin;
  }
  return null;
}
const chromeBin = findChrome();

let failed = 0, skipped = 0;
const failedNames = [];
for (const file of suites) {
  const p = path.join(here, file);
  if (file === 'wipe_regression.js' && !chromeBin) {
    console.log('\n=== ' + file + ': FAIL — مفيش متصفح حقيقي متاح في البيئة دي، والتخطي بيتحسب فشل (V.358)');
    skipped++;
    failed++;
    failedNames.push(file + ' (متخطاة: مفيش متصفح)');
    continue;
  }
  const env = Object.assign({}, process.env, { WH_APP_DIR: appDir });
  if (file === 'wipe_regression.js') env.WH_CHROME = chromeBin;
  const r = spawnSync(process.execPath, [p], { cwd: here, env: env, encoding: 'utf8', timeout: 300000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0;
  const total = (out.match(/TOTAL .*/) || out.match(/ALL PASS .*/) || [''])[0];
  console.log('\n=== ' + file + ': ' + (ok ? 'PASS' : 'FAIL') + (total ? ' — ' + total : ''));
  if (!ok) {
    failed++;
    failedNames.push(file);
    console.log(out.trim().split('\n').filter(l => /FAIL|الفاشل|Error/.test(l)).slice(0, 20).join('\n'));
  }
}
console.log('\nبوابة النشر: ' + (suites.length - failed) + ' ناجحة، ' + failed + ' فاشلة' +
  (skipped ? ' (منها ' + skipped + ' متخطاة واتحسبت فشل)' : ''));
if (failed) {
  console.log('FAILED — ممنوع النشر لحد ما الفاشل يتصلح: ' + failedNames.join('، '));
} else {
  console.log('ALL SUITES PASS — النشر مسموح');
}
process.exit(failed ? 1 : 0);
