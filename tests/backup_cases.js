/* V.371: النسخ الاحتياطي — تصدير/استرجاع دمج، فحص ملف فاسد/قديم/كبير،
   اسم فيه HTML يتعرض كنص، تنبيه آيفون، وكود استرجاع الترخيص.
   بيانات synthetic بس، والدوال الحقيقية بتتاخد من app.js وsync.js. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8'))(win);
const P = win.WHParse;
const appSrc = fs.readFileSync(path.join(CUR, 'app.js'), 'utf8');
const syncSrc = fs.readFileSync(path.join(CUR, 'sync.js'), 'utf8');
function ex(src, n) {
  const i = src.indexOf('function ' + n + '(');
  if (i < 0) throw new Error(n);
  let j = src.indexOf('{', i), d = 0;
  for (let k = j; k < src.length; k++) {
    const c = src[k];
    if (c === '{') d++;
    else if (c === '}') { d--; if (!d) return src.slice(i, k + 1); }
  }
  throw new Error(n);
}
const appNames = ['esc', 'bkNumOrNull', 'bkStr', 'bkSheetTime', 'bkNameKey',
  'bkExportOf', 'bkParse', 'bkMergePlan', 'bkShouldRemind', 'bkPersistLabel'];
const M = new Function('P',
  'var BK_VER=1; var BK_MAX_BYTES=64*1024*1024; var BK_MAX_SHEETS=200;' +
  'var BK_MAX_ITEMS_SHEET=50000; var BK_MAX_ITEMS_TOTAL=300000;\n' +
  appNames.map(n => ex(appSrc, n)).join('\n') +
  ';return {' + appNames.join(',') + '};')(P);
const S = new Function(
  ['licRecoveryPatch', 'licIosHomeHint'].map(n => ex(syncSrc, n)).join('\n') +
  ';return {licRecoveryPatch, licIosHomeHint};')();

let pass = 0, fail = 0;
function c(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('FAIL', label, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
}

const T1 = 1798300000000, T2 = T1 + 86400000;
const sheets = [
  { wh: { name: 'مخزن أ', fileName: 'a.pdf', format: 'pdf', hash: 'h1', createdAt: T1, savedAt: T2, readerVer: 2, code: 'SECRET-CODE', license: 'x' },
    items: [
      { name: 'صنف تجريبي 500 مجم 20 قرص', price: 100, discount: 30, oldPrice: null, oldDiscount: null, needsReview: 0, flag: '', code: '123', crop: 'data:image/png;base64,AAAA' },
      { name: 'صنف تاني 10 مل شراب', price: 50.5, discount: 22.5, oldPrice: 45, oldDiscount: 20, needsReview: 1, flag: 'راجع', code: '' }
    ] },
  { wh: { name: 'مخزن ب', createdAt: T1, savedAt: T1, readerVer: 2 },
    items: [{ name: 'صنف ثالث كريم 30 جم', price: 80, discount: 25, needsReview: 0, flag: '', code: '' }] }
];

/* تصدير → استيراد يرجع نفس الشيتات، من غير ترخيص ولا قصاصات */
const payload = M.bkExportOf(sheets, 257, '2027-01-01T00:00:00.000Z');
c('نوع الملف وختم النسخة', [payload.kind, payload.ver, payload.appEdits], ['warehouse-backup', 1, 257]);
c('مفيش بيانات ترخيص في التصدير', JSON.stringify(payload).includes('SECRET-CODE'), false);
c('مفيش قصاصات صور في التصدير', JSON.stringify(payload).includes('base64'), false);
const back = M.bkParse(JSON.parse(JSON.stringify(payload)), 1000);
c('الاسترجاع ناجح', !!back.sheets, true);
c('نفس الشيتات والأصناف', back.sheets.map(s => [s.name, s.items.length, s.readerVer]),
  [['مخزن أ', 2, 2], ['مخزن ب', 1, 2]]);
c('نفس الأسعار والخصومات', [back.sheets[0].items[0].price, back.sheets[0].items[0].discount,
  back.sheets[0].items[1].oldPrice, back.sheets[0].items[1].needsReview], [100, 30, 45, 1]);

/* ملف فاسد يترفض برسالة عربي، والموجود ما يتلمسش (الفحص قبل أي كتابة) */
c('مش JSON نسخة', !!M.bkParse({ kind: 'other', sheets: [] }, 10).error, true);
c('نسخة فاضية', !!M.bkParse({ kind: 'warehouse-backup', ver: 1, sheets: [] }, 10).error, true);
c('صنف من غير اسم', !!M.bkParse({ kind: 'warehouse-backup', ver: 1,
  sheets: [{ name: 'مخزن أ', items: [{ price: 10 }] }] }, 10).error, true);
c('خصم فوق 100', !!M.bkParse({ kind: 'warehouse-backup', ver: 1,
  sheets: [{ name: 'مخزن أ', items: [{ name: 'صنف', price: 10, discount: 150 }] }] }, 10).error, true);
c('سعر سالب', !!M.bkParse({ kind: 'warehouse-backup', ver: 1,
  sheets: [{ name: 'مخزن أ', items: [{ name: 'صنف', price: -5, discount: 10 }] }] }, 10).error, true);

/* ملف كبير زيادة يترفض بالحجم قبل القراءة */
c('ملف أكبر من الحد', !!M.bkParse(payload, 65 * 1024 * 1024).error, true);
c('شيت أصنافه فوق الحد', !!M.bkParse({ kind: 'warehouse-backup', ver: 1,
  sheets: [{ name: 'مخزن أ', items: new Array(50001).fill({ name: 'صنف', price: 1, discount: 1 }) }] }, 10).error, true);

/* ملف قديم: appEdits وreaderVer أقدم بيعدي والختم بيتحفظ */
const oldFile = M.bkParse({ kind: 'warehouse-backup', ver: 1, appEdits: 200,
  exportedAt: '2026-12-20T00:00:00.000Z',
  sheets: [{ name: 'مخزن قديم', createdAt: T1, savedAt: T1, readerVer: 1,
    items: [{ name: 'صنف قديم 5 مجم', price: 20, discount: 15 }] }] }, 500);
c('ملف قديم بيعدي وختمه محفوظ', [!!oldFile.sheets, oldFile.sheets[0].readerVer], [true, 1]);
c('نسخة من تطبيق أحدث تترفض', !!M.bkParse({ kind: 'warehouse-backup', ver: 99,
  sheets: [{ name: 'مخزن أ', items: [] }] }, 10).error, true);

/* دمج: الأحدث رفعًا لنفس الاسم يكسب، والجديد يضاف، والأقدم يتساب */
const existing = [
  { id: 'w1', name: 'مخزن أ', status: 'saved', createdAt: T1, savedAt: T2 },
  { id: 'w2', name: 'مخزن ب', status: 'saved', createdAt: T2, savedAt: T2 }
];
const incoming = [
  { name: 'مخزن أ', savedAt: T2 + 1000, items: [] },
  { name: 'مخزن ب', savedAt: T1, items: [] },
  { name: 'مخزن ج', savedAt: T1, items: [] }
];
c('خطة الدمج', M.bkMergePlan(existing, incoming).map(x => x.action),
  ['replace', 'skip', 'add']);
c('نفس الوقت ما يستبدلش', M.bkMergePlan(existing,
  [{ name: 'مخزن أ', savedAt: T2, items: [] }])[0].action, 'skip');

/* اسم فيه HTML: بيتحفظ كنص وبيتعرض مهروب، مش كود بيتنفذ */
const htmlFile = M.bkParse({ kind: 'warehouse-backup', ver: 1,
  sheets: [{ name: 'مخزن <b>أ</b>', savedAt: T1,
    items: [{ name: '<img src=x onerror=alert(1)> صنف', price: 10, discount: 10 }] }] }, 500);
c('اسم HTML عدى كنص', htmlFile.sheets[0].items[0].name.includes('<img'), true);
c('العرض بيهرب HTML', M.esc(htmlFile.sheets[0].items[0].name).includes('<img'), false);
c('العرض فيه النص المهروب', M.esc(htmlFile.sheets[0].items[0].name).includes('&lt;img'), true);

/* تذكير النسخ: خفيف ومش مزعج */
const DAY = 86400000, NOW = T2 + 30 * DAY;
c('مفيش شيتات مفيش تذكير', M.bkShouldRemind(0, 0, NOW, false), false);
c('نسخة قريبة مفيش تذكير', M.bkShouldRemind(NOW - DAY, 0, NOW, true), false);
c('نسخة قديمة يفكر', M.bkShouldRemind(NOW - 20 * DAY, 0, NOW, true), true);
c('لسه مفكر قريب ما يزعجش', M.bkShouldRemind(NOW - 20 * DAY, NOW - DAY, NOW, true), false);
c('ما عملش نسخة أبدًا يفكر', M.bkShouldRemind(0, 0, NOW, true), true);

/* حماية التخزين: النتيجة بتتقال بصراحة في الحالات التلاتة */
c('persist مقبول', M.bkPersistLabel(true, true).includes('محمي'), true);
c('persist مرفوض', M.bkPersistLabel(true, false).includes('رفض'), true);
c('persist مش مدعوم', M.bkPersistLabel(false, false).includes('ما بيدعمش'), true);

/* آيفون: التنبيه قبل التفعيل لآيفون بس، ومش للي أضافها ولا أندرويد */
c('آيفون سفاري يتنبه', S.licIosHomeHint('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Safari/604.1', false), true);
c('آيفون أضافها خلاص ما يتنبهش', S.licIosHomeHint('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Safari/604.1', true), false);
c('أندرويد ما يتنبهش', S.licIosHomeHint('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36', false), false);

/* كود الاسترجاع: فك ربط + كود جديد + عد وتاريخ في تحديث واحد */
const patch = S.licRecoveryPatch({ recoveryCount: 2, recoveryLog: [T1] }, 'NEWCODE1', T2);
c('الاسترجاع بيفك الجهاز والحساب', [patch.deviceId, patch.uid, patch.bindProof], ['', '', '']);
c('الاسترجاع بكود جديد', patch.code, 'NEWCODE1');
c('الاسترجاع بيعد ويسجل التاريخ', [patch.recoveryCount, patch.lastRecoveryAt, patch.recoveryLog], [3, T2, [T1, T2]]);
c('أول استرجاع من الصفر', S.licRecoveryPatch({}, 'CODE2', T1).recoveryCount, 1);

/* الواجهة: الزرارين موجودين، والاسترجاع بيأكد قبل التنفيذ */
c('زرار حفظ نسخة في الإعدادات', appSrc.includes('احفظ نسخة احتياطية'), true);
c('زرار استرجاع نسخة في الإعدادات', appSrc.includes('استرجع نسخة احتياطية'), true);
c('طلب persist في الإعدادات', appSrc.includes('navigator.storage.persist()'), true);
c('زرار كود استرجاع للمالك', syncSrc.includes('كود استرجاع'), true);
c('تنبيه الشاشة الرئيسية في شاشة التفعيل', syncSrc.includes('licIosHomeHtml()'), true);

console.log('TOTAL ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
