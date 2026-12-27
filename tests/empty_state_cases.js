/* V.356: حالة الفراغ — مفيش مخازن مرفوعة غير مفيش نتيجة بحث */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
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
const names = ['savedWarehouseStats', 'emptyStateKind', 'noWarehousesHtml'];
let src = '';
for (const n of names) { const f = extractFn(n); if (!f) throw new Error('missing ' + n); src += f + '\n'; }
const M = new Function(src + ';return {savedWarehouseStats:savedWarehouseStats,emptyStateKind:emptyStateKind,noWarehousesHtml:noWarehousesHtml};')();
let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}
c('مفيش مخازن خالص', M.emptyStateKind([]), 'no-warehouses');
c('مسودة بس', M.emptyStateKind([{ status: 'draft', rowCount: 100 }]), 'no-warehouses');
c('مخزن تالف بس', M.emptyStateKind([{ __broken: 'x', rowCount: 100 }]), 'no-warehouses');
c('مخزن فاضي', M.emptyStateKind([{ rowCount: 0 }]), 'no-warehouses');
c('مخزن فيه أصناف', M.emptyStateKind([{ rowCount: 4692 }]), 'has-data');
c('إحصائيات', M.savedWarehouseStats([{ rowCount: 10 }, { status: 'draft', rowCount: 5 }, { rowCount: 3 }]), { warehouses: 2, items: 13 });
c('الرسالة والزرار', /لسه ما رفعتش مخازن/.test(M.noWarehousesHtml()) && /data-go-warehouses/.test(M.noWarehousesHtml()) && /ارفع شيتات المخازن/.test(M.noWarehousesHtml()), true);
console.log('TOTAL ' + pass + '/' + (pass + fail) + ' = ' + Math.round(pass / (pass + fail) * 100) + '%');
process.exit(fail ? 1 : 0);
