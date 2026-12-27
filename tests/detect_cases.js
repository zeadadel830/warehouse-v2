/* اختبار كشف اسم المخزن — على بيانات مأخوذة من شكل الملفات الحقيقية (بدون بيانات أصناف) */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'detect_fixtures.json'), 'utf8'));
const cases = [];
function c(name, res, want) { cases.push({ name, got: res, want, ok: res === want }); }
c('وهمي Excel (عمود المخزن)', P.detectWhName(fx.asia_xlsx), 'النور فارم');
c('وهمي2 Excel (عمود المخزن)', P.detectWhName(fx.dala_xlsx), 'الشفا فارم 2');
c('أرقام Excel (أرقام بس)', P.detectWhName(fx.cloud_xlsx), '');
c('وهمي PDF (عنوان فوق)', P.detectWhName(fx.asia_pdf), 'النور فارم لتجاره الادويه');
c('بدون اسم PDF (مفيش اسم)', P.detectWhName(fx.andalus_pdf), '');
c('مشوش PDF (نص مشوّش)', P.detectWhName(fx.dala_pdf), '');
// حالات زيادة بقاعدة «لو مش واضح خده من اسم الملف» — دي بتتعمل في الواجهة مش هنا
c('اسم من JSON', P.detectWhName({ warehouseName: 'مخزن وهمي' }), 'مخزن وهمي');
c('فاضي', P.detectWhName({}), '');
const pass = cases.filter(x => x.ok).length;
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
cases.forEach(x => console.log((x.ok ? 'PASS ' : 'FAIL ') + x.name + ' → «' + x.got + '»' + (x.ok ? '' : ' (متوقع «' + x.want + '»)')));
process.exit(pass === cases.length ? 0 : 1);
