#!/usr/bin/env node
/* بيشغّل كل الاختبارات. أي فشل = كود خروج ١، يعني ممنوع نشر.
   الاستخدام: node tests/run_all.js  (وبيتشغل قبل أي رفع نسخة) */
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const here = __dirname;
const appDir = process.env.WH_APP_DIR || path.join(here, '..');
const suites = [
  { name: 'مطابقة الأسماء', file: 'match_cases.js', needsChrome: false },
  { name: 'اختيار التركيز بلمسة', file: 'conc_pick_cases.js', needsChrome: false },
  { name: 'قاعدة التخصيص', file: 'spec_cases.js', needsChrome: false },
  { name: 'كشف اسم المخزن', file: 'detect_cases.js', needsChrome: false },
  { name: 'حذف الكل + حارس السحابة', file: 'wipe_regression.js', needsChrome: true }
];

let failed = 0;
for (const s of suites) {
  const p = path.join(here, s.file);
  if (!fs.existsSync(p)) { console.log('SKIP ' + s.name + ' — ' + s.file + ' مش موجود'); continue; }
  const r = spawnSync(process.execPath, [p], { cwd: here, env: Object.assign({}, process.env, { WH_APP_DIR: appDir }), encoding: 'utf8', timeout: 300000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0;
  console.log('\n=== ' + s.name + ' (' + s.file + '): ' + (ok ? 'PASS' : 'FAIL'));
  console.log(out.trim().split('\n').slice(-6).join('\n'));
  if (!ok) failed++;
}
console.log('\n' + (failed ? ('FAILED ' + failed + ' suite(s) — ممنوع النشر') : 'ALL SUITES PASS — النشر مسموح'));
process.exit(failed ? 1 : 0);
