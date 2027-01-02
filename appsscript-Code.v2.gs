/**
 * قراءة أسماء أصناف الطلبية من صورة — Google Apps Script
 * ------------------------------------------------------
 * v2 (من المنشور v9b) — blocks + نواقص عربي/إنجليزي + حد لكل ترخيص. مرحلة انتقال: التوكن اختياري لحد ما خاصية ENFORCE_TOKEN تتفعل يدوياً بعد التجربة.
 *   - طلب فيه lic + tok صح  → يعدي، ويتسجل في عدّاد token_total.
 *   - طلب من غير توكن      → يعدي زي الأول، ويتسجل في عدّاد legacy_total.
 *   - توكن غلط              → مرفوض (unauthorized).
 * الفرض: خاصية ENFORCE_TOKEN=1 في خصائص السكربت (افتراضياً مطفية) — آخر خطوة بعد نشر التطبيق اللي بيبعت التوكن والتجربة على نشر منفصل.
 * الحد: 20 صورة/ترخيص/يوم، والإجمالي = عدد الأكواد المعروفة × 20. legacy له حد منفصل LEGACY_DAILY_LIMIT (افتراضي 100).
 *
 * قراءة العدّاد: GET <webapp-url>?stats=1&k=<STATS_KEY>
 *
 * Script properties: GEMINI_API_KEY (إجباري)، LIC_CODES (إجباري للتوكن — خريطة رقم→كود JSON من زر التصدير في التطبيق)،
 *                    STATS_KEY (إجباري للإحصاء/الأدمن — من غيره مرفوض، ولازم يتغير عن القديم)،
 *                    MODEL/MODELS وPER_LICENSE_DAILY وLEGACY_DAILY_LIMIT وENFORCE_TOKEN (اختياري).
 */

var PROMPT = [
  'أنت تقرأ صورة جدول نواقص من برنامج صيدلية (Titan أو OrgaSoft أو B.Connect أو غيره).',
  'استخرج أسماء الأصناف من عمود اسم الصنف فقط، أياً كان مكانه أو اتجاه الجدول.',
  'قواعد:',
  '- اكتب كل سطر زي ما هو في الصورة بالظبط، عربي أو إنجليزي: الاسم + التركيز + الشكل + العدد. مثال: BRUFEN 600MG 30 TAB ومثال: اختبار حمل مستورد.',
  '- تجاهل أسماء الأعمدة وعناوين النوافذ وأرقام الصفوف والمخزون والأسعار والخصومات والكميات.',
  '- تجاهل أي سطر مش فيه اسم صنف حقيقي.',
  '- متخمّنش ومتكملش اسم ناقص ومتترجمش الاسم.',
  '- رجّع JSON فقط بالشكل: {"names":["...","..."]}'
].join('\n');


/* ---------- مسار جديد: صفحات فيها أكتر من بلوك أعمدة جنب بعض ---------- */
var PROMPT_BLOCKS = [
  'أنت تقرأ صفحة من تقرير مخزون صيدلية (Titan / FastReport).',
  'الصفحة ممكن يكون فيها ٢ أو ٣ بلوكات أعمدة مستقلة جنب بعض. كل بلوك فيه ٣ أعمدة بالترتيب من اليمين للشمال: اسم الصنف، الخصم، السعر.',
  'اقرا كل بلوك لوحده من فوق لتحت، ورتّب البلوكات من الشمال لليمين: البلوك الشمال = block 1، اللي بعده على يمينه = 2، ثم 3.',
  'ممنوع تدمج أو تزحلق قيم بين بلوكين متجاورين. كل خلية تخص البلوك اللي هي جواه بس.',
  'لكل صنف رجّع: page_number (رقم الصفحة اللي جاية في الطلب)، وبعده item_name (الاسم والقوة والشكل زي ما هو مطبوع بالحروف والأرقام)، price (رقم بس، بالعشرية لو موجودة، وnull لو الخلية فاضية)، discount (زي ما هو مطبوع، رقم، وnull لو فاضي أو صفر أو شرطة).',
  'تجاهل: الهيدر، الفوتر، التاريخ، رقم الصفحة، أرقام التليفونات، بانرات الشركة، إجماليات الصفحة، والخلايا الفاضية.',
  'لو صف مش واضح أو ثقة القراءة ضعيفة (اسم مقطوع، رقمين ملزوقين، عمود مش متطابق): حطه في warnings وماتخمّنش قيمته.',
  'رجّع JSON فقط بالشكل: {"items":[{"page_number":1,"block":1,"item_name":"...","price":56,"discount":32}],"warnings":[{"page_number":1,"block":1,"raw":"...","why":"..."}]}'
].join('\n');

/* بدائل بالترتيب — بتتجرّب بعد الموديل الأساسي */
var FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-2.5-flash'];

/* لا أسرار في الكود: LIC_CODES وSTATS_KEY من خصائص السكربت فقط. */



function modelList() {
  var props = PropertiesService.getScriptProperties();
  var list = [];
  var primary = props.getProperty('MODEL');
  if (primary) list.push(primary);
  String(props.getProperty('MODELS') || '').split(',').forEach(function (m) {
    m = m.trim();
    if (m) list.push(m);
  });
  FALLBACK_MODELS.forEach(function (m) { list.push(m); });
  var out = [];
  list.forEach(function (m) { if (out.indexOf(m) < 0) out.push(m); });
  return out;
}

/* نداء واحد لموديل واحد — بيرجّع {ok, code, text|detail} ومش بيرمي استثناء */
function callGemini(model, key, mimeType, b64, prompt) {
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
  try {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': key },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { text: prompt || PROMPT },
            { inline_data: { mime_type: mimeType, data: b64 } }
          ]
        }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' }
      })
    });
    var code = res.getResponseCode();
    var body = res.getContentText();
    if (code !== 200) return { ok: false, code: code, detail: String(body).slice(0, 300) };
    var data = JSON.parse(body);
    var cands = data.candidates || [];
    var parts = (cands[0] && cands[0].content && cands[0].content.parts) || [];
    var text = parts.map(function (p) { return p.text || ''; }).join('\n').trim();
    return { ok: true, code: 200, text: text };
  } catch (err) {
    return { ok: false, code: 0, detail: String(err && err.message || err) };
  }
}

function parseBlocks_(text, pageNo) {
  var obj = null;
  try { obj = JSON.parse(text); } catch (err) { return null; }
  if (!obj || typeof obj !== 'object') return null;
  var items = Array.isArray(obj.items) ? obj.items : [];
  var warnings = Array.isArray(obj.warnings) ? obj.warnings : [];
  var clean = [];
  items.forEach(function (it) {
    var nm = String((it && it.item_name) || '').replace(/\s+/g, ' ').trim();
    if (nm.length < 3 || !/[A-Za-z\u0600-\u06FF]{2}/.test(nm)) { return; }
    var pr = (it.price === null || it.price === undefined || it.price === '') ? null : Number(it.price);
    var dc = (it.discount === null || it.discount === undefined || it.discount === '') ? null : Number(it.discount);
    clean.push({
      page_number: parseInt(it.page_number || 0, 10) || (pageNo || 0),
      block: parseInt(it.block || 0, 10) || 0,
      item_name: nm,
      price: (pr === null || isNaN(pr)) ? null : pr,
      discount: (dc === null || isNaN(dc)) ? null : dc
    });
  });
  return { items: clean, warnings: warnings };
}

function parseNames(text) {
  var names = [];
  try {
    var parsed = JSON.parse(text);
    names = Array.isArray(parsed) ? parsed : (parsed.names || parsed.items || []);
  } catch (err) {
    names = String(text || '').split(/\r?\n/).map(function (s) { return s.replace(/^[\s\-*0-9.)]+/, '').trim(); });
  }
  return names
    .map(function (n) { return typeof n === 'string' ? n : (n && n.name) || ''; })
    .map(function (n) { return n.replace(/\s+/g, ' ').trim(); })
    .filter(function (n) { return n.length > 2 && (/[A-Za-z]{3}/.test(n) || /[\u0600-\u06FF]{3}/.test(n)); });
}

/* ---------- الترخيص والتوكن ---------- */
function normPhone_(p) {
  var s = String(p || '').replace(/[^\d+]/g, '');
  if (s.indexOf('+20') === 0) s = '0' + s.slice(3);
  else if (s.indexOf('0020') === 0) s = '0' + s.slice(4);
  else if (s.indexOf('20') === 0 && s.length === 12) s = '0' + s.slice(2);
  else if (s.length === 10 && s.charAt(0) === '1') s = '0' + s;
  return s;
}

function licToken_(phone, code) {
  var raw = String(phone || '') + '|' + String(code || '');
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return d.map(function (b) { return ('0' + ((b & 0xFF).toString(16))).slice(-2); }).join('');
}

function codeMap_(props) {
  var raw = props.getProperty('LIC_CODES');
  if (raw) {
    try {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (err) { /* خريطة تالفة = مفيش أكواد معروفة، والرد بيقول codes_known */ }
  }
  return {};
}
function codesKnown_(props) { return Object.keys(codeMap_(props)).length; }
function enforceToken_(props) {
  var v = String(props.getProperty('ENFORCE_TOKEN') || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}
/* قرار الحد — دالة نقية للاختبار: لكل ترخيص 20، والإجمالي يكبر مع العملاء،
   وlegacy له سقف منفصل محافظ في مرحلة الانتقال. */
function licLimitDecide_(o) {
  o = o || {};
  var per = Math.max(1, parseInt(o.perLicense || 20, 10) || 20);
  var codes = Math.max(0, parseInt(o.codesKnown || 0, 10) || 0);
  if (o.kind === 'token') {
    if ((o.usedLicense || 0) >= per) return { allow: false, error: 'license_limit', limit: per };
    var totalCap = Math.max(per, codes * per);
    if ((o.usedTotal || 0) >= totalCap) return { allow: false, error: 'daily limit reached', limit: totalCap };
    return { allow: true, limit: per, totalCap: totalCap };
  }
  var legacyCap = Math.max(1, parseInt(o.legacyCap || 100, 10) || 100);
  if ((o.usedLegacy || 0) >= legacyCap) return { allow: false, error: 'daily limit reached', limit: legacyCap };
  return { allow: true, limit: legacyCap };
}

function statsKey_(props) {
  return String(props.getProperty('STATS_KEY') || '');
}
function statsKeyOk_(props, given) {
  var k = statsKey_(props);
  return !!k && String(given || '') === k;
}

/* ---------- العدّادات: بتتزايد للأبد، ومفيش أي مسح ---------- */
/* القياس بيتم بفلتر تاريخ بداية (COUNT_SINCE). كل العدادات اليومية بتفضل محفوظة كأرشيف. */
function todayKey_() {
  return Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-MM-dd');
}

function nowStamp_() {
  return Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-MM-dd HH:mm');
}

function since_(props) {
  return props.getProperty('COUNT_SINCE') || '1970-01-01 00:00';
}

function bump_(props, key) {
  var v = parseInt(props.getProperty(key) || '0', 10) + 1;
  props.setProperty(key, String(v));
  return v;
}

function noteDay_(props, kind) {
  var raw = props.getProperty('days_' + kind);
  var map = {};
  if (raw) { try { map = JSON.parse(raw) || {}; } catch (err) { map = {}; } }
  var d = todayKey_();
  map[d] = (map[d] || 0) + 1;
  props.setProperty('days_' + kind, JSON.stringify(map));
}

function noteRecent_(props, kind, phone) {
  var raw = props.getProperty('recent_' + kind);
  var arr = [];
  if (raw) { try { arr = JSON.parse(raw) || []; } catch (err) { arr = []; } }
  arr.push({ t: nowStamp_(), ph: String(phone || '') });
  if (arr.length > 200) arr = arr.slice(arr.length - 200);
  props.setProperty('recent_' + kind, JSON.stringify(arr));
}

function record_(props, kind, phone) {
  var ts = nowStamp_();
  bump_(props, kind + '_total');
  noteDay_(props, kind);
  noteRecent_(props, kind, phone);
  /* عدّاد القياس: بيتزايد بس لو الطلب بعد تاريخ البداية بالظبط (دقة الدقيقة) */
  if (ts >= since_(props)) bump_(props, kind + '_since');
}

/* إعادة حساب عدّاد القياس من الأرشيف المحفوظ بعد تغيير تاريخ البداية */
function recount_(props, kind, since) {
  var arr = readJson_(props, 'recent_' + kind, []);
  var n = 0;
  for (var i = 0; i < arr.length; i++) {
    if (String((arr[i] && arr[i].t) || '') >= since) n++;
  }
  props.setProperty(kind + '_since', String(n));
  return n;
}

function readJson_(props, key, fallback) {
  var raw = props.getProperty(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch (err) { return fallback; }
}

/* مجموع الأيام من تاريخ البداية بس — من غير أي مسح */
function sumSince_(daysMap, sinceDay) {
  var total = 0;
  for (var d in daysMap) {
    if (String(d) >= String(sinceDay)) total += parseInt(daysMap[d] || 0, 10);
  }
  return total;
}

function filterRecent_(arr, sinceStamp) {
  return (arr || []).filter(function (e) { return String(e && e.t || '') >= String(sinceStamp); });
}

/* ---------- الإدخال ---------- */
function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '{}';
    var payload = JSON.parse(body);
    var props = PropertiesService.getScriptProperties();

    /* إضافة/تحديث كود ترخيص — للأدمن بس، بمفتاح العدّاد */
    if (payload.admin) {
      if (!statsKeyOk_(props, payload.k)) return out({ error: 'unauthorized' }, props);
      /* مش بيمسح حاجة: بيحدّد تاريخ بداية القياس بس */
      if (payload.reset || payload.since) {
        var stamp = String(payload.since || '').trim() || nowStamp_();
        props.setProperty('COUNT_SINCE', stamp);
        var lN = recount_(props, 'legacy', stamp);
        var tN = recount_(props, 'token', stamp);
        var buf = readJson_(props, 'recent_legacy', []);
        return out({
          ok: true,
          count_since: stamp,
          legacy_since: lN,
          token_since: tN,
          buffer_oldest: buf.length ? String(buf[0].t) : null,
          note: 'no logs were deleted; counting starts from this timestamp'
        });
      }
      var map = codeMap_(props);
      var ph = normPhone_(payload.phone);
      var cd = String(payload.code || '').trim();
      if (!ph || cd.length < 4) return out({ error: 'bad phone or code' }, props);
      map[ph] = cd;
      props.setProperty('LIC_CODES', JSON.stringify(map));
      return out({ ok: true, phone: ph, codes: Object.keys(map).length });
    }

    var dataUrl = String(payload.image || '');
    var m = dataUrl.match(/^data:(image\/[a-z+]+);base64,([\s\S]+)$/i);
    if (!m) return out({ error: 'image must be a base64 data URL' }, props);

    /* ---- التحقق: توكن صح يعدي، من غير توكن يعدي كـlegacy لحد الفرض، توكن غلط مرفوض ---- */
    var lic = normPhone_(payload.lic || '');
    var tok = String(payload.tok || '').trim().toLowerCase();
    var authKind = 'legacy';
    if (lic || tok) {
      if (!lic || !tok) return out({ error: 'unauthorized' }, props);
      var codes = codeMap_(props);
      var code = codes[lic];
      if (!code) return out({ error: 'unauthorized' }, props);
      if (licToken_(lic, String(code)) !== tok) return out({ error: 'unauthorized' }, props);
      authKind = 'token';
      record_(props, 'token', lic);
    } else {
      if (enforceToken_(props)) return out({ error: 'unauthorized' }, props);
      record_(props, 'legacy', '');
    }

    var key = props.getProperty('GEMINI_API_KEY');
    if (!key) return out({ error: 'server key missing' }, props);

    var today = todayKey_();
    var used = parseInt(props.getProperty('used_' + today) || '0', 10);
    var usedLic = authKind === 'token' ? parseInt(props.getProperty('used_' + today + '_' + lic) || '0', 10) : 0;
    var usedLegacy = parseInt(props.getProperty('used_legacy_' + today) || '0', 10);
    var lim = licLimitDecide_({
      kind: authKind, usedLicense: usedLic, usedTotal: used, usedLegacy: usedLegacy,
      codesKnown: codesKnown_(props),
      perLicense: props.getProperty('PER_LICENSE_DAILY'),
      legacyCap: props.getProperty('LEGACY_DAILY_LIMIT')
    });
    if (!lim.allow) return out({ error: lim.error, limit: lim.limit }, props);
    function bumpUsed_() {
      bumpUsed_();
      if (authKind === 'token') props.setProperty('used_' + today + '_' + lic, String(usedLic + 1));
      else props.setProperty('used_legacy_' + today, String(usedLegacy + 1));
    }

    /* لو التطبيق بعت موديل معين، نستخدمه هو بس — التطبيق بيدوّر بين موديلين بنفسه */
    var isBlocks = String(payload.kind || '') === 'blocks';
    var wanted = String(payload.model || '').trim();
    var models = wanted ? [wanted] : modelList();
    var tried = [];
    for (var i = 0; i < models.length; i++) {
      var r = callGemini(models[i], key, m[1], m[2], isBlocks ? PROMPT_BLOCKS : PROMPT);
      tried.push(models[i] + ':' + (r.code || 'err'));
      if (r.ok) {
        if (isBlocks) {
          var parsed = parseBlocks_(r.text, parseInt(payload.page || 0, 10) || 0);
          if (parsed && parsed.items.length) {
            bumpUsed_();
            return out({
              items: parsed.items,
              warnings: parsed.warnings,
              counts: {
                items: parsed.items.length,
                with_price: parsed.items.filter(function (x) { return x.price !== null; }).length,
                with_discount: parsed.items.filter(function (x) { return x.discount !== null; }).length,
                warnings: parsed.warnings.length
              },
              model: models[i], tried: tried, auth: authKind
            });
          }
          continue;
        }
        var names = parseNames(r.text);
        if (names.length) {
          bumpUsed_();
          return out({ names: names, model: models[i], tried: tried, auth: authKind });
        }
        continue;
      }
      var retryable = (r.code === 0 || r.code === 403 || r.code === 404 || r.code === 429 ||
        r.code === 500 || r.code === 502 || r.code === 503 || r.code === 504);
      if (!retryable) {
        return out({ error: 'gemini ' + r.code, detail: String(r.detail || '').slice(0, 300), tried: tried, auth: authKind });
      }
    }
    return out({ error: 'all models failed', detail: tried.join(', '), tried: tried, auth: authKind });
  } catch (err) {
    return out({ error: String(err && err.message || err) });
  }
}

function doGet(e) {
  var props = PropertiesService.getScriptProperties();
  var p = (e && e.parameter) || {};

  /* عدّاد الانتقال: ?stats=1&k=<STATS_KEY> */
  if (p.stats) {
    if (!statsKeyOk_(props, p.k)) return out({ error: 'unauthorized' }, props);
    var since = since_(props);
    var sinceDay = since.slice(0, 10);
    var lDays = readJson_(props, 'days_legacy', {});
    var tDays = readJson_(props, 'days_token', {});
    return out({
      ok: true,
      version: 'v2 transition+blocks+arabic',
      count_since: since,
      legacy_since: parseInt(props.getProperty('legacy_since') || '0', 10),
      token_since: parseInt(props.getProperty('token_since') || '0', 10),
      legacy_total_lifetime: parseInt(props.getProperty('legacy_total') || '0', 10),
      token_total_lifetime: parseInt(props.getProperty('token_total') || '0', 10),
      legacy_days: lDays,
      token_days: tDays,
      legacy_recent: filterRecent_(readJson_(props, 'recent_legacy', []), since),
      token_recent: filterRecent_(readJson_(props, 'recent_token', []), since),
      today: todayKey_()
    });
  }

  /* ?models=1 بيرجّع الموديلات المتاحة للمفتاح ده — للتشخيص بس */
  if (p.models) {
    var key = props.getProperty('GEMINI_API_KEY');
    var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': key },
      muteHttpExceptions: true
    });
    var info = { code: res.getResponseCode() };
    try {
      var data = JSON.parse(res.getContentText());
      info.models = (data.models || []).map(function (mm) { return String(mm.name || '').replace(/^models\//, ''); });
    } catch (err) {
      info.detail = String(res.getContentText()).slice(0, 300);
    }
    return out(info);
  }
  return out({ ok: true, version: 'v2 transition+blocks+arabic', hint: 'POST {image: dataURL} here', models: modelList() });
}

function out(obj, props) {
  try {
    if (obj && typeof obj === 'object' && obj.codes_known === undefined) {
      obj.codes_known = codesKnown_(props || PropertiesService.getScriptProperties());
    }
  } catch (err) { /* الرد يطلع حتى لو عدّ الأكواد فشل */ }
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
