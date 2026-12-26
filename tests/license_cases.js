/* V.348: قرار قفل الترخيص — بيشغّل licDecide الحقيقية من sync.js.
   القاعدة: مالك يدخل، مفعّل ونفس الجهاز يدخل، غير كده يقف،
   والأوفلاين مهلة ٧ أيام من آخر تحقق ناجح بس. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const src = fs.readFileSync(path.join(CUR, 'sync.js'), 'utf8');
function ex(n) { const i = src.indexOf('function ' + n + '('); if (i < 0) return null; let j = src.indexOf('{', i), d = 0; for (let k = j; k < src.length; k++) { const c = src[k]; if (c === '{') d++; else if (c === '}') { d--; if (!d) return src.slice(i, k + 1); } } return null; }
const fn = ex('licDecide');
if (!fn) { console.log('SKIP: licDecide مش موجودة في النسخة دي'); process.exit(2); }
const licDecide = new Function('LIC_DAYS', fn + ';return licDecide;')(7);

const cases = [];
function c(name, got, want) { cases.push({ name, ok: got === want, got, want }); }
const NOW = 1798300000000, DAY = 86400000;
const base = { phone: '01012345678', dev: 'dAAA', cachePhone: '', cacheTs: 0, now: NOW };

c('مالك يدخل من غير مستند', licDecide({ ...base, owner: true }).allow, true);
c('مفعّل ونفس الجهاز يدخل', licDecide({ ...base, docState: 'ok', docActive: true, docDevice: 'dAAA' }).allow, true);
c('مفعّل وجهاز لسه ما اتربطش يدخل ويربط', licDecide({ ...base, docState: 'ok', docActive: true, docDevice: '' }).bind, true);
c('موقوف يقف', licDecide({ ...base, docState: 'ok', docActive: false, docDevice: 'dAAA' }).allow, false);
c('جهاز تاني يقف', licDecide({ ...base, docState: 'ok', docActive: true, docDevice: 'dBBB' }).state, 'other');
c('مفيش مستند يقف', licDecide({ ...base, docState: 'missing' }).allow, false);
c('قراءة مرفوضة تقف (محتاج كود)', licDecide({ ...base, docState: 'denied' }).allow, false);
c('أوفلاين جوه المهلة يدخل', licDecide({ ...base, docState: 'offline', cachePhone: base.phone, cacheTs: NOW - 3 * DAY }).allow, true);
c('أوفلاين بعد المهلة يقف', licDecide({ ...base, docState: 'offline', cachePhone: base.phone, cacheTs: NOW - 8 * DAY }).allow, false);
c('كاش برقم تاني ما يدخّلش', licDecide({ ...base, docState: 'offline', cachePhone: '01099999999', cacheTs: NOW - DAY }).allow, false);
c('مفيش كاش ومفيش تحقق يقف', licDecide({ ...base }).allow, false);
c('كاش قديم ما يعدّيش مستند موقوف', licDecide({ ...base, docState: 'ok', docActive: false, docDevice: 'dAAA', cachePhone: base.phone, cacheTs: NOW - DAY }).allow, false);

/* V.348: دخول صاحب الأداة مش ظاهر للعامة — لينك المالك (?owner=1) بس.
   فحص مصدر: مفيش زرار مالك في شاشات التفعيل/القفل، مفيش إيماءة مخفية،
   وlicOwnerForm ما بتتناداش إلا تحت OWNER_MODE. */
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
c('مفيش زرار دخول مالك في شاشة القفل', src.includes('lic-own-open'), false);
c('مفيش إيماءة ٥ دوسات على الأيقونة', /taps >= 5/.test(src), false);
c('مفيش إيماءة دوسات على رقم النسخة', /gTaps|ownerGesture\(\)/.test(appSrc), false);
c('علامة الجلسة ما بتتزرعش', src.includes("sessionStorage.setItem('wh_owner_gesture'"), false);
const ownerCalls = src.split('\n').filter(l => /licOwnerForm\(\)/.test(l) && !/function licOwnerForm/.test(l));
c('licOwnerForm تحت OWNER_MODE بس', ownerCalls.length > 0 && ownerCalls.every(l => l.includes('OWNER_MODE')), true);

let pass = 0;
for (const t of cases) { if (t.ok) pass++; else console.log('FAIL:', t.name, 'got', t.got, 'want', t.want); }
console.log('TOTAL ' + pass + '/' + cases.length + ' = ' + Math.round(pass / cases.length * 100) + '%');
process.exit(pass === cases.length ? 0 : 1);
