/* مجموعة ثابتة — مرحلة (أ) تصنيف كلمات الوصف (V.362).
   لا تُعدَّل إلا بموافقة صاحب المشروع. أسماء اصطناعية بنفس بنية الحالات الحقيقية
   ما عدا الحالات اللي صاحب المشروع سمّاها بنفسه. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.WH_APP_DIR || path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
const start = appSrc.indexOf('var BR_AR2LAT');
const end = appSrc.indexOf('function strictSameName');
if (start < 0 || end < 0) { console.log('FAIL bridge segment not found'); process.exit(1); }
const seg = appSrc.slice(start, end);
const mod = new Function('var state = {}; ' + seg +
  ';return {brKeysOf:brKeysOf, bridgeLookup:bridgeLookup, BR_DISTING:BR_DISTING, BR_ROUTE:BR_ROUTE};')();

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want)); }
}
function ok(name, cond) { eq(name, !!cond, true); }

/* CATAFLAM يطابق كتافلام: نفس الهيكل، شكل tab، جرعة 50، عدد 20 */
const q1 = mod.brKeysOf('CATAFLAM 50MG 20 TAB');
const i1 = mod.brKeysOf('كتافلام 50 مجم 20 قرص');
eq('CATAFLAM skeleton = كتافلام', q1.sk, i1.sk);
eq('CATAFLAM form tab', q1.forms, ['tab']);
eq('كتافلام form tab', i1.forms, ['tab']);
eq('CATAFLAM dose 50', q1.doses, ['50']);
eq('CATAFLAM count 20', q1.counts, ['20']);

/* كلمة زيادة ORAL: route مش جزء من العلامة */
const q2 = mod.brKeysOf('CETAL ORAL DROPS 15ML');
const i2 = mod.brKeysOf('سيتال 15 مل نقط فم');
eq('ORAL route', q2.routes, ['oral']);
eq('فم route oral', i2.routes, ['oral']);
eq('ORAL skeleton = سيتال', q2.sk, i2.sk);
eq('DROPS form', q2.forms, ['drops']);

/* كلمة مفرّقة INFANTILE = أطفال */
const q3 = mod.brKeysOf('CETAL 120MG INFANTILE 5');
const i3 = mod.brKeysOf('سيتال 120 مجم لبوس أطفال 5');
eq('INFANTILE dist infant', q3.dist, ['infant']);
eq('أطفال dist infant', i3.dist, ['infant']);
eq('INFANTILE skeleton = سيتال', q3.sk, i3.sk);

/* VAGINAL = مهبلي */
eq('VAGINAL dist', mod.brKeysOf('VAGICLIND 2% VAGINAL CREAM').dist, ['vaginal']);
eq('مهبلي dist', mod.brKeysOf('فاجيكلند كريم مهبلي 20 جم').dist, ['vaginal']);

/* AEROSOL شكل spray، وNEBULIZER/SOLN مفرّقة/شكل */
ok('AEROSOL spray form', mod.brKeysOf('BIVATRACIN AEROSOL POWDER').forms.indexOf('spray') >= 0);
eq('NEBULIZER dist', mod.brKeysOf('SWABIVENT NEBULIZER SOLN').dist, ['nebulizer']);
eq('SOLN form sol', mod.brKeysOf('SWABIVENT NEBULIZER SOLN').forms, ['sol']);

/* نسخة حاجز صارم بالمثل: PLUS = بلس، والسكوت فرق */
eq('PLUS version', mod.brKeysOf('SUGARLO PLUS 50/1000MG 30').versions, ['plus']);
eq('بلس version', mod.brKeysOf('شوجارلو بلس 50/1000 30 قرص').versions, ['plus']);
eq('PLUS skeleton = بلس skeleton',
  mod.brKeysOf('SUGARLO PLUS 50/1000MG 30').sk,
  mod.brKeysOf('شوجارلو بلس 50/1000 30 قرص').sk);
eq('FORTE version', mod.brKeysOf('BRUFEN FORTE 600MG').versions, ['forte']);
eq('فورت version', mod.brKeysOf('بروفين فورت 600 مجم').versions, ['forte']);
eq('من غير نسخة = فاضية', mod.brKeysOf('BRUFEN 600MG').versions, []);

/* اختبار حمل: مستورد مفرّقة، والقلب بعد شيلها يطابق الشيت */
const arStrip = 'اختبار حمل مستورد'.split(/\s+/)
  .filter(t => t && !mod.BR_DISTING[t] && !mod.BR_ROUTE[t]).join(' ');
eq('اختبار حمل بعد شيل مستورد', arStrip, 'اختبار حمل');
eq('مستورد dist imported', mod.BR_DISTING['مستورد'], 'imported');

/* صنف في الصورة غايب من الشيتات: bridgeLookup = null → الصف يظهر «مفيش» مش بيتحذف */
const corpus = [{ id: 1, n: 'كتافلام 50 مجم 20 قرص' }];
eq('غايب من الشيتات = null', mod.bridgeLookup(corpus, 'LACTAS 750 ORAL DRPOS'), null);
ok('موجود = نتيجة', !!mod.bridgeLookup(corpus, 'CATAFLAM 50MG 20 TAB'));

console.log('TOTAL ' + pass + '/' + (pass + fail) + (fail ? ' FAILED' : ' ALL PASS'));
process.exit(fail ? 1 : 0);
