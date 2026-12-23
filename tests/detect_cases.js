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
c('اسيا Excel (عمود المخزن)', P.detectWhName(fx.asia_xlsx), 'اسيا فارم');
c('دلة Excel (عمود المخزن)', P.detectWhName(fx.dala_xlsx), 'دله فارم 2');
c('كلاود Excel (أرقام بس)', P.detectWhName(fx.cloud_xlsx), '');
c('اسيا PDF (عنوان فوق)', P.detectWhName(fx.asia_pdf), 'اسيا فارم لتجاره الادويه');
c('الأندلس PDF (مفيش اسم)', P.detectWhName(fx.andalus_pdf), '');
c('دلة PDF (نص مشوّش)', P.detectWhName(fx.dala_pdf), '');
// حالات زيادة بقاعدة «لو مش واضح خده من اسم الملف» — دي بتتعمل في الواجهة مش هنا
c('اسم من JSON', P.detectWhName({ warehouseName: 'كلاود' }), 'كلاود');
c('فاضي', P.detectWhName({}), '');
const pass = cases.filter(x => x.ok).length;
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
cases.forEach(x => console.log((x.ok ? 'PASS ' : 'FAIL ') + x.name + ' → «' + x.got + '»' + (x.ok ? '' : ' (متوقع «' + x.want + '»)')));
process.exit(pass === cases.length ? 0 : 1);
