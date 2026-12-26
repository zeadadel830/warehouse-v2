/* harness: بيحمّل كود الأداة الحقيقي (parse.js + دوال البحث المتقطع من app.js)
   ويشغّل حالات V.345 — بحث بالحروف المتقطعة ومسافة مكان الحرف المش واضح. */
const fs = require('fs');
const path = require('path');
const CUR = process.env.CUR_DIR || process.env.WH_APP_DIR || path.join(__dirname, '..');

const parseSrc = fs.readFileSync(path.join(CUR, 'parse.js'), 'utf8');
const win = {};
new Function('window', parseSrc)(win);
const P = win.WHParse;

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
const names = ['lev', 'spacedQuery', 'spacedWordScore', 'spacedNameScore', 'queryTokens'];
let src = '';
for (const n of names) { const f = extractFn(n); if (f) src += f + '\n'; }
const mod = new Function('P', src +
  ';return {spacedQuery:spacedQuery,spacedWordScore:spacedWordScore,spacedNameScore:spacedNameScore,queryTokens:queryTokens};')(P);

/* نفس منطق مسار البحث: كشف المتقطع + درجة القرب + فلتر التركيز، وترتيب الأقرب أولًا.
   عتبة القبول 700 زي filterByNumbers، والضعيف تحتها «أقرب حاجة» بس. */
const ACCEPT = 700;
function search(query, items) {
  const sq = mod.spacedQuery(query);
  if (!sq.spaced) return { spaced: false, hits: [] };
  const hits = items
    .map(name => ({ name, sc: mod.spacedNameScore(sq.letters, name) }))
    .filter(h => h.sc >= ACCEPT && P.concSame(query, h.name) && P.formSame(query, h.name))
    .sort((a, b) => b.sc - a.sc || a.name.length - b.name.length);
  const top = hits.length ? hits[0].sc : 0;
  return { spaced: true, letters: sq.letters, hits: hits.filter(h => h.sc >= Math.max(ACCEPT, top - 120)) };
}

const SHELF = [
  'كتافلام 50 مجم 20 قرص',
  'كتافلام 25 مجم 20 قرص',
  'كتافست 50 مجم 9 اكياس',
  'بروفين 400 مجم 20 قرص',
  'بروفين 600 مجم 20 قرص',
  'بروتين 500 مجم',
  'بانادول 500 مجم 24 قرص',
  'بانادول اكسترا 500 مجم 24 قرص',
  'اموكسيل 250 مجم 12 كبسول',
  'فيتامين ك 10 مجم 20 قرص',
  'Cataflam 50 mg 20 tab',
  'Brufen 400 mg 20 tab'
];

const results = [];
function check(desc, ok) { results.push({ desc, ok: !!ok }); }
function topName(query, items) {
  const r = search(query, items || SHELF);
  return r.hits.length ? r.hits[0].name : '';
}
function hitNames(query, items) {
  return search(query, items || SHELF).hits.map(h => h.name);
}

// ===== أمثلة زياد =====
check('«ك ف لام» أول نتيجة كتافلام', topName('ك ف لام').indexOf('كتافلام') === 0);
check('«ك ت ف ل ا م» أول نتيجة كتافلام', topName('ك ت ف ل ا م').indexOf('كتافلام') === 0);
check('«ك ف لام» مش بتجيب كتافست', hitNames('ك ف لام').every(n => n.indexOf('كتافست') !== 0));

// ===== حرف ناقص / غلط / كتابة مختلفة =====
check('حرف ناقص في النص «ك تا لام»', topName('ك تا لام').indexOf('كتافلام') === 0);
check('حرف غلط «ك ت ا ف ل ا ن»', topName('ك ت ا ف ل ا ن').indexOf('كتافلام') === 0);
check('كاتافلام كتابة مختلفة «ك ا ت ا ف ل ا م»', topName('ك ا ت ا ف ل ا م').indexOf('كتافلام') === 0);
check('ة/ه وي/ى متوحدة «ب ا ن ا د و ل»', topName('ب ا ن ا د و ل').indexOf('بانادول') === 0);

// ===== لاتيني ↔ عربي =====
check('«c a t a» بتجيب كتافلام أو Cataflam', /^(كتافلام|Cataflam)/.test(topName('c a t a')));
check('«c a t a f l a m» كاملة', /^(كتافلام|Cataflam)/.test(topName('c a t a f l a m')));
check('«ب ر و ف ي ن» بتجيب بروفين مش بروتين', /^(بروفين|Brufen)/.test(topName('ب ر و ف ي ن')) &&
  hitNames('ب ر و ف ي ن').every(n => n.indexOf('بروتين') !== 0));

// ===== التركيز فلتر زي ما هو =====
check('«ك ف لام 50» كتافلام 50 بس', hitNames('ك ف لام 50').every(n => n.indexOf('50') >= 0) && hitNames('ك ف لام 50').length >= 1);
check('«ك ف لام 50» مش بتجيب 25', hitNames('ك ف لام 50').every(n => n.indexOf('25') < 0));
check('«ب ر و ف ي ن 600» بروفين 600 بس', hitNames('ب ر و ف ي ن 600').join() === 'بروفين 600 مجم 20 قرص');

// ===== بحث عادي مش بيعتبر متقطع =====
check('«كتافلام 50» عادي', mod.spacedQuery('كتافلام 50').spaced === false);
check('«بروفين شراب» عادي', mod.spacedQuery('بروفين شراب').spaced === false);
check('«فيتامين ك» عادي', mod.spacedQuery('فيتامين ك').spaced === false);
check('«بانادول اكسترا» عادي', mod.spacedQuery('بانادول اكسترا').spaced === false);
check('توكنات العادي زي ما هي', mod.queryTokens('كتافلام 50').join('|') === 'كتافلام|50');
check('توكنات المتقطع حروف ملزوقة + رقم', mod.queryTokens('ك ف لام 50').join('|') === 'كفلام|50');

// ===== ترتيب: مضبوط > قريب > بعيد، ومفيش غرق في الضعيف =====
const rankItems = ['كتافلام 50 مجم 20 قرص', 'كتافلامين 50 مجم', 'كفلام 50 مجم', 'كلورامفينيكول 250 مجم'];
const rankHits = hitNames('ك ت ا ف ل ا م', rankItems);
check('المضبوط الأول في الترتيب', rankHits[0] === 'كتافلام 50 مجم 20 قرص');
check('الأقرب قبل الأبعد', mod.spacedNameScore('كتافلام', 'كتافلام 50 مجم') >
  mod.spacedNameScore('كفلام', 'كتافلام 50 مجم') &&
  mod.spacedNameScore('كفلام', 'كتافلام 50 مجم') >= ACCEPT);

// ===== قمامة مالهاش نتيجة قوية =====
check('«ز ز ز ز» مفيش نتايج مقبولة', hitNames('ز ز ز ز').length === 0);
check('«خ خ خ خ» مفيش نتايج مقبولة', hitNames('خ خ خ خ').length === 0);
check('حروف قصيرة أوي مش متقطعة', mod.spacedQuery('ك ف').spaced === false);

const pass = results.filter(r => r.ok).length;
console.log('TOTAL ' + pass + '/' + results.length + ' = ' + Math.round(pass / results.length * 100) + '%');
console.log('\nFAILED:');
for (const r of results) if (!r.ok) console.log('  ✗ ' + r.desc);
