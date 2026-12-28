/**
 * قراءة أسماء أصناف الطلبية من صورة — Google Apps Script
 * ------------------------------------------------------
 * بيرجّع { "names": ["BRUFEN 600MG 30 TAB", ...], "model": "...", "tried": [...] }
 *
 * الجديد (v2): لو الموديل الأساسي رجّع 503/429 (ضغط على السيرفر) أو 404 (مش متاح)،
 * بيجرّب اللي بعده في القائمة تلقائيًا ويرجّع أول رد فيه أسماء.
 * ترتيب الموديلات: Script property MODEL (لو موجود) → MODELS (قائمة بفاصلة) → FALLBACK_MODELS.
 *
 * Script properties: GEMINI_API_KEY (إجباري)، MODEL (اختياري)، MODELS (اختياري)، DAILY_LIMIT (اختياري).
 */

var PROMPT = [
  'أنت تقرأ صورة جدول نواقص من برنامج صيدلية (Titan).',
  'استخرج أسماء الأصناف من عمود اسم الصنف فقط، مهما كان عنوانه أو مكانه أو اتجاه الجدول.',
  'قواعد:',
  '- اكتب كل سطر زي ما هو في الصورة بالحرف، عربي أو إنجليزي: الاسم + التركيز + الشكل + العدد. مثال: BRUFEN 600MG 30 TAB ومثال: اختبار حمل مستورد',
  '- تجاهل أسماء الأعمدة وعناوين النوافذ وأرقام المخزون والأسعار والخصومات بس. الأسماء العربية أصناف حقيقية، ما تتجاهلهاش.',
  '- كل سطر في عمود الاسم يرجع، حتى لو مش دواء (اختبار حمل، مستلزمات). مفيش حذف صامت.',
  '- متخمّنش ومتكملش اسم ناقص.',
  '- رجّع JSON فقط بالشكل: {"names":["...","..."]}'
].join('\n');

/* بدائل بالترتيب — بتتجرّب بعد الموديل الأساسي */
var FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-2.5-flash'];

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
function callGemini(model, key, mimeType, b64) {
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
            { text: PROMPT },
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
    .filter(function (n) { return n.length > 3 && /[A-Za-z]{3}/.test(n); });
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

function licenseDoc_(phone) {
  var url = 'https://firestore.googleapis.com/v1/projects/warehouse-discounts/databases/(default)/documents/licenses/' + encodeURIComponent(phone);
  var res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return null;
  try {
    var doc = JSON.parse(res.getContentText());
    var f = doc.fields || {};
    return {
      code: (f.code && f.code.stringValue) || '',
      active: !(f.active && f.active.booleanValue === false)
    };
  } catch (err) { return null; }
}

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '{}';
    var payload = JSON.parse(body);
    var dataUrl = String(payload.image || '');
    var m = dataUrl.match(/^data:(image\/[a-z+]+);base64,([\s\S]+)$/i);
    if (!m) return out({ error: 'image must be a base64 data URL' });

    /* كل طلب لازم يكون معاه رقم ترخيص وتوكن مطابق — مفيش طلبات مفتوحة */
    var phone = normPhone_(payload.lic || '');
    var tok = String(payload.tok || '');
    if (!phone || !tok) return out({ error: 'unauthorized', code: 401, detail: 'الطلب مش موقّع بترخيص' });
    var lic = licenseDoc_(phone);
    if (!lic || !lic.code) return out({ error: 'unauthorized', code: 401, detail: 'الترخيص مش معروف أو مافيهوش كود' });
    if (licToken_(phone, lic.code) !== tok) return out({ error: 'unauthorized', code: 401, detail: 'التوكن مش مطابق' });
    if (!lic.active) return out({ error: 'license_inactive', code: 403, detail: 'الترخيص موقوف' });

    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('GEMINI_API_KEY');
    if (!key) return out({ error: 'server key missing' });

    var limit = parseInt(props.getProperty('DAILY_LIMIT') || '300', 10);
    var today = Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-MM-dd');
    var used = parseInt(props.getProperty('used_' + today) || '0', 10);
    if (used >= limit) return out({ error: 'daily limit reached', code: 429 });

    /* حد يومي لكل ترخيص — عشان ترخيص واحد ماياكلش الكوتة كلها */
    var perDay = parseInt(props.getProperty('PER_LICENSE_DAILY') || '60', 10);
    var licKey = 'lic_' + phone + '_' + today;
    var usedLic = parseInt(props.getProperty(licKey) || '0', 10);
    if (usedLic >= perDay) {
      return out({ error: 'license_limit', code: 429, detail: 'وصلت حد الاستخدام اليومي لترخيصك (' + perDay + ' صورة)' });
    }

    /* لو التطبيق بعت موديل معين، نستخدمه هو بس — التطبيق بيدوّر بين موديلين بنفسه */
    var wanted = String(payload.model || '').trim();
    var models = wanted ? [wanted] : modelList();
    var tried = [];
    for (var i = 0; i < models.length; i++) {
      var r = callGemini(models[i], key, m[1], m[2]);
      tried.push(models[i] + ':' + (r.code || 'err'));
      if (r.ok) {
        var names = parseNames(r.text);
        if (names.length) {
          props.setProperty('used_' + today, String(used + 1));
          props.setProperty(licKey, String(usedLic + 1));
          return out({ names: names, model: models[i], tried: tried });
        }
        /* رد فاضي من الموديل ده — بنجرّب اللي بعده */
        continue;
      }
      var retryable = (r.code === 0 || r.code === 403 || r.code === 404 || r.code === 429 ||
        r.code === 500 || r.code === 502 || r.code === 503 || r.code === 504);
      if (!retryable) {
        return out({ error: 'gemini ' + r.code, detail: String(r.detail || '').slice(0, 300), tried: tried });
      }
    }
    return out({ error: 'all models failed', detail: tried.join(', '), tried: tried });
  } catch (err) {
    return out({ error: String(err && err.message || err) });
  }
}

function doGet(e) {
  /* ?models=1 بيرجّع الموديلات المتاحة للمفتاح ده — للتشخيص بس، المفتاح مش بيطلع بره */
  if (e && e.parameter && e.parameter.models) {
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('GEMINI_API_KEY');
    var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': key },
      muteHttpExceptions: true
    });
    var info = { code: res.getResponseCode() };
    try {
      var data = JSON.parse(res.getContentText());
      info.models = (data.models || []).map(function (m) { return String(m.name || '').replace(/^models\//, ''); });
    } catch (err) {
      info.detail = String(res.getContentText()).slice(0, 300);
    }
    return out(info);
  }
  return out({ ok: true, hint: 'POST {image: dataURL} here', models: modelList() });
}

function out(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
