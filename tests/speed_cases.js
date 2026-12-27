/* V.353: خطة OCR الأرقام — شيت مقلوب أو مشكوك كتير ما يعلّقش الرفع. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
function extractFn(name) {
  const idx = appSrc.indexOf('function ' + name + '(');
  let i = appSrc.indexOf('{', idx), d = 0;
  for (let j = i; j < appSrc.length; j++) {
    if (appSrc[j] === '{') d++;
    else if (appSrc[j] === '}') { d--; if (d === 0) return appSrc.slice(idx, j + 1); }
  }
  return null;
}
const ocrPlan = new Function(extractFn('ocrPlan') + ';return ocrPlan;')();
let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('FAIL', label, got, want); }
}
c('none', ocrPlan(0, false), { run: false, why: 'none' });
c('flipped 418', ocrPlan(418, true), { run: false, why: 'flipped' });
c('flipped small', ocrPlan(5, true), { run: false, why: 'flipped' });
c('too many', ocrPlan(81, false), { run: false, why: 'too-many' });
c('edge 80', ocrPlan(80, false), { run: true, why: 'ok' });
c('small', ocrPlan(3, false), { run: true, why: 'ok' });
console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
process.exit(fail ? 1 : 0);
