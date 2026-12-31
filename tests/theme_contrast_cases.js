/* تباين الوضعين: جدول الطلبية/المقارنة ما يبقاش نص قريب من الأبيض
   على خلفية بيضا في أي وضع — لون صريح نهاري وخلفيات غامقة ليلي. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const css = fs.readFileSync(path.join(CUR, 'styles.css'), 'utf8');
let pass = 0, fail = 0;
function c(label, ok) { if (ok) pass++; else { fail++; console.log('FAIL', label); } }
c('نهاري: نص الجدول صريح غامق', /\.mx td, \.mx th, table\.ord td, \.sh-table td \{ color: #16211c; \}/.test(css));
c('ليلي: خلفية جدول المقارنة غامقة', /html\.dark \.mx-wrap, html\.dark \.sh-wrap \{ background: #17201d/.test(css));
c('ليلي: راس الجدول غامق', /html\.dark \.mx thead th/.test(css) && /background: #1d2a26; color: #7fd9c1/.test(css));
c('ليلي: خلية الاسم غامقة', /html\.dark \.mx \.mx-label \{ background: #17201d/.test(css));
c('ليلي: كروت الطلبية والفحص غامقة', /html\.dark \.rv-row, html\.dark \.scan-row/.test(css));
c('ليلي: أعلى خصم/أقل خصم غامقين', /html\.dark \.mx-cell\.mx-top \{ background: #123528/.test(css) &&
  /html\.dark \.mx-cell\.mx-low \{ background: #2c1d1d/.test(css));
console.log('TOTAL ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
