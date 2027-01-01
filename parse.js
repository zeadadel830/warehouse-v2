/* قراءة الشيتات وتوحيد الأسماء — كود عادي بدون أي باكدج.
   المدخلات: Excel (xlsx/xls) عن طريق SheetJS، أو CSV/TXT، أو JSON.
   المخرجات: مصفوفة صفوف بالشكل: { name, price, discount, oldPrice, oldDiscount, needsReview, flag } */
(function () {
  'use strict';

  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  /* توحيد النص العربي: شيل التشكيل، وحد الألف والياء والتاء المربوطة، وحّد الأرقام، صغّر الحروف. */
  function normalize(s) {
    if (s === null || s === undefined) return '';
    var t = String(s);
    /* V.338: NFKC بيحوّل أشكال العرض (ﺍﺳﯾﺎ) لحروف عادية */
    try { if (t.normalize) t = t.normalize('NFKC'); } catch (e) {}
    t = t.replace(/[\u064B-\u0652\u0670\u0640\u200c-\u200f]/g, ''); // تشكيل + تطويل + محارف اتجاه
    t = t.replace(/[إأآٱا]/g, 'ا');
    /* V.338: ھ (Heh Doachashmee) اللي بتطلع من طابعات التقارير بدل ه */
    t = t.replace(/[\u06BE\u06C1\u06D5\u06C0\u06D3]/g, 'ه');
    /* V.315: ی و ک الفارسية بتتكتب في شيتات كتير بدل ي و ك — من غير التوحيد
       ده الصنف بيفضل مش بيتلاقي لو المستخدم كتبه بالحرف العربي. */
    t = t.replace(/[ىئیۍ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه');
    t = t.replace(/[کڪ]/g, 'ك');
    t = t.replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); });
    t = t.replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); });
    t = t.toLowerCase();
    t = t.replace(/[^\p{L}\p{N}\s\/]/gu, ' ');   /* V.338: نسيب / عشان التركيز المركب 80/10 */
    t = t.replace(/\s+/g, ' ').trim();
    return t;
  }

  /* مفاتيح البحث للصنف: الاسم كامل، الاسم من غير مسافات، وكل كلمة. */
  function searchKeys(names) {
    var out = [];
    var seen = {};
    function add(k) {
      if (!k || k.length < 2) return;
      if (k.length > 120) k = k.slice(0, 120);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(k);
    }
    (names || []).forEach(function (n) {
      /* V.361: علامة السعر (س ج/س ق) مش جزء من مفتاح البحث،
         والاسم المعروض يفضل زي الشيت بالحرف */
      var norm = normalize(stripPriceMark(n));
      if (!norm) return;
      add(norm);
      add(norm.replace(/ /g, ''));
      norm.split(' ').forEach(function (w) {
        add(w);
        /* V.361: مفتاح بديل لا/الـ («لاسيكس» تتلاقى بـ«السيكس» والعكس) */
        aliasForms(w).forEach(add);
      });
    });
    return out;
  }

  /* ---------- أرقام ---------- */
  /* تجميع آلاف متسق: أول مجموعة ١-٣ أرقام والباقي ٣ أرقام بالظبط */
  function validThousands(str, sep) {
    var g = String(str).split(sep);
    if (g.length < 2) return false;
    if (!/^[1-9]\d{0,2}$/.test(g[0])) return false;
    for (var i = 1; i < g.length; i++) if (!/^\d{3}$/.test(g[i])) return false;
    return true;
  }

  /* النص فيه أرقام بس مش رقم مفهوم (تجميع فواصل غلط أو أكتر من علامة عشرية) */
  function isBadNumberText(v) {
    if (v === null || v === undefined) return false;
    var s = String(v).trim();
    if (!s) return false;
    if (!/[0-9\u0660-\u0669\u06F0-\u06F9]/.test(s)) return false;
    return toNumber(v) === null;
  }

  function toNumber(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(FA_DIGITS.indexOf(d)); })
      .replace(/[\u066B\u060C]/g, ',')
      .replace(/[^\d.,\-]/g, '');
    if (s === '' || s === '-' || s === '.' || s === ',') return null;
    var neg = s.charAt(0) === '-';
    s = s.replace(/-/g, '');
    if (!/\d/.test(s)) return null;

    var hasDot = s.indexOf('.') >= 0;
    var hasCom = s.indexOf(',') >= 0;
    var out = null;

    if (hasDot && hasCom) {
      /* الاتنين موجودين: الأخير علامة عشرية والتاني فاصل آلاف — ولازم التجميع يكون متسق */
      var decIsDot = s.lastIndexOf('.') > s.lastIndexOf(',');
      var decSep = decIsDot ? '.' : ',';
      var thouSep = decIsDot ? ',' : '.';
      var parts = s.split(decSep);
      if (parts.length !== 2) return null;
      var intPart = parts[0], decPart = parts[1];
      if (!/^\d+$/.test(decPart) || decPart.length > 3) return null;
      if (!validThousands(intPart, thouSep)) return null;
      out = intPart.split(thouSep).join('') + '.' + decPart;
    } else if (hasCom || hasDot) {
      var sep = hasCom ? ',' : '.';
      var groups = s.split(sep);
      if (groups.length > 2) {
        /* أكتر من فاصل = فواصل آلاف، ولازم كل مجموعة ٣ أرقام */
        if (!validThousands(s, sep)) return null;
        out = groups.join('');
      } else {
        var intP = groups[0], frac = groups[1];
        if (!/^\d+$/.test(frac)) return null;
        if (frac.length === 3) {
          /* 1,250 / 1.250 = ألف ومئتين وخمسين — بشرط الجزء الصحيح ١-٣ أرقام ومش صفر */
          if (!/^[1-9]\d{0,2}$/.test(intP)) return null;
          out = intP + frac;
        } else {
          out = (intP === '' ? '0' : intP) + '.' + frac;
        }
      }
    } else {
      out = s;
    }

    var n = parseFloat(out);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  }

  /* V.350: خصم مركب مكتوب في خلية الخصم («37/5» أو «37+5» أو «37 5») —
     الخصم الفعّال = ١ − (١−أ٪)(١−ب٪)، وهو متماثل فترتيب الجزأين مش بيفرق
     (قلب التركيب في طبقة نص PDF «5/37» بيطلع نفس النتيجة). قبل كده الشرطة
     كانت بتتشال في toNumber فالخلية تبقى 375 والخصم يضيع خالص. */
  function compoundDiscount(v) {
    if (v === null || v === undefined || typeof v === 'number') return null;
    var s = String(v)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(FA_DIGITS.indexOf(d)); })
      .replace(/[%٪]/g, ' ').trim();
    var m = s.match(/^(\d+(?:[.,]\d+)?)\s*[/+]\s*(\d+(?:[.,]\d+)?)(?:\s*[/+]\s*(\d+(?:[.,]\d+)?))?$/)
      || s.match(/^(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)$/);
    if (!m) return null;
    var parts = [m[1], m[2], m[3]].filter(function (x) { return x !== undefined; })
      .map(function (x) { return parseFloat(x.replace(',', '.')); });
    for (var i = 0; i < parts.length; i++) {
      if (!isFinite(parts[i]) || parts[i] <= 0 || parts[i] >= 100) return null;
    }
    var keep = 1;
    parts.forEach(function (p) { keep *= (1 - p / 100); });
    return Math.round((1 - keep) * 10000) / 100;
  }

  /* الخصم بيرجع كنسبة مئوية (35 يعني 35%). لو القيمة كسر صغير (0.35) بتتحول. */
  function toDiscount(v) {
    var comp = compoundDiscount(v);
    if (comp !== null) return comp;
    var n = toNumber(v);
    if (n === null) return null;
    if (n > 0 && n <= 1 && String(v).replace(/[^\d.]/g, '') !== '' && /[.٫]/.test(String(v))) n = n * 100;
    if (n < 0) return null;
    if (n > 100) return null;
    return Math.round(n * 100) / 100;
  }

  /* ===== V.358: قلب الأرقام العشرية بالنص الخام =====
     طبقة نص بعض ملفات PDF بتقلب الجزأين حوالين الفاصلة: المطبوع 220.5
     بيتخزن نص «5.220» و30.5 بيتخزن «5.30» و3.5 الحقيقية «5.3» و39.75
     «75.39». الصفر الأخير هو الدليل، وبيضيع أول ما النص يتحول لرقم
     (parseFloat('5.220') = 5.22 زي 22.5 المقلوبة بالحرف). عشان كده
     بنحفظ النص الخام قبل التحويل ونقلب بالنص نفسه: «5.220» ← 220.5،
     «5.30» ← 30.5، «5.3» ← 3.5 — من غير زرع صفر ومن غير تخمين. */
  var READER_VER = 2;   /* V.358: نسخة القارئ — الشيتات الأقدم تتعلم «أعد الرفع» */

  function rawDecimalText(v) {
    if (typeof v !== 'string') return null;
    var t = v.replace(/[\u0660-\u0669]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(FA_DIGITS.indexOf(d)); })
      .replace(/[\u066B]/g, '.').replace(/[\s%٪,]/g, '').trim();
    return /^[0-9]+\.[0-9]+$/.test(t) ? t : null;
  }

  /* قلب النص الخام نفسه: الجزء اللي بعد الفاصلة يبقى الصحيح والعكس،
     والصفر الأخير محفوظ لأنه جزء من النص («5.220» ← «220.5»). */
  function flipRawText(raw) {
    var t = rawDecimalText(raw);
    if (!t) return null;
    var i = t.indexOf('.');
    var cand = parseFloat(t.slice(i + 1) + '.' + t.slice(0, i));
    return isFinite(cand) ? cand : null;
  }

  /* شكل الرقم العشري: قوي = خانتين عشريتين أو أكتر (5.22 / 75.39 / 5.220)
     مهما كان عدد أرقام الصحيح، ضعيف = رقم واحد وخانة واحدة (5.3)،
     طبيعي = غير كده (22.5 / 134.5). */
  function decimalShapeText(t) {
    if (!t || !/^[0-9]+\.[0-9]+$/.test(t)) return null;
    var i = t.indexOf('.');
    var intPart = t.slice(0, i), fracPart = t.slice(i + 1);
    if (fracPart.length >= 2) return 'strong';
    if (intPart.length === 1 && fracPart.length === 1) return 'weak';
    return 'normal';
  }

  /* مرشّح القلب لخلية واحدة، أو null لو الشكل طبيعي.
     - فيه نص خام (PDF جديد): القلب بالنص بالحرف، مفيش زرع صفر أبدًا.
     - مفيش خام وشكل قوي (شيت قديم محفوظ): تبديل الجزأين، و«المزروع»
       (22.5 ← 220.5) مرشّح تاني محتاج دليل عيلة/اسم، مش اختيار صامت.
     - مفيش خام وشكل ضعيف: الزرع القديم (5.3 ← 30.5) للشيتات المحفوظة
       بس، لأن اختبارات/شيتات دلة القديمة اتبنت عليه؛ مسار PDF الجديد
       عنده الخام فبيفرّق 3.5 من 30.5 بالنص. */
  function flipCandidateOf(it, kind) {
    if (!it) return null;
    var v = it[kind];
    if (v === null || v === undefined || typeof v !== 'number' || !isFinite(v)) return null;
    var raw = rawDecimalText(kind === 'price' ? it.priceRaw : it.discountRaw);
    var text = raw || String(v);
    var shape = decimalShapeText(text);
    if (!shape || shape === 'normal') return null;
    var to = null, planted = null, alt = null, evidence = '';
    if (raw) {
      to = flipRawText(raw);
      evidence = 'raw';
    } else if (shape === 'strong') {
      var i = text.indexOf('.');
      to = parseFloat(text.slice(i + 1) + '.' + text.slice(0, i));
      var toText = String(to);
      var j = toText.indexOf('.');
      if (j > 0) planted = parseFloat(toText.slice(0, j) + '0' + toText.slice(j));
      evidence = 'strong';
    } else {
      to = parseFloat(text.charAt(2) + '0.' + text.charAt(0));
      alt = parseFloat(text.charAt(2) + '.' + text.charAt(0));
      evidence = 'weak-legacy';
    }
    function plausible(x) {
      if (x === null || x === undefined || !isFinite(x)) return false;
      return kind === 'discount' ? (x > 0 && x <= 90) : (x > 0 && x < 100000);
    }
    if (!plausible(to)) return null;
    if (!plausible(planted) || planted === to) planted = null;
    if (!plausible(alt) || alt === to) alt = null;
    return { to: to, raw: raw, shape: shape, evidence: evidence, planted: planted, alt: alt, suggestion: null };
  }

  /* V.358: قيمة غامضة فعلًا — ليها مرشّح قلب ولسه ما اتحسمتش بدليل
     (إصلاح عمود/OCR/مكرر/ثقة عمود) وعليها علامة شك أو جاية من PDF.
     دي اللي تتعلم «راجع» وتخرج من الأرخص والأعلى خصم، من غير اختيار صامت. */
  function ambiguousCandidateOf(it, kind) {
    if (!it) return null;
    var sure = kind === 'price' ? (it.priceOk || it.priceFixed) : (it.discountOk || it.discountFixed);
    if (sure) return null;
    var cand = flipCandidateOf(it, kind);
    if (!cand) return null;
    var flag = String(it.flag || '');
    var doubt = kind === 'price' ? it.priceDoubt : it.discountDoubt;
    if (cand.shape === 'strong') {
      if (it.pg || it.needsReview || doubt || /فاصلة|مشكوك|راجع: رقم/.test(flag)) return cand;
      return null;
    }
    if (doubt || /فاصلة|مشكوك|رقم عشري من PDF|راجع: رقم/.test(flag)) return cand;
    return null;
  }

  /* V.358: كشف القلب لكل عمود لوحده — شيت آسيا خصوماته صحيحة وأسعاره
     العشرية مقلوبة، فحكم الخصم ما ينفعش يحكم على السعر ولا العكس.
     العمود «بيقلب» لو المشكوك القوي ١٠ على الأقل و٢٥٪ على الأقل من
     عشريات العمود ووسيط القلب في مدى معقول للعمود. */
  function columnFlipStats(items) {
    function blank() {
      return { dec: 0, suspect: 0, weak: 0, normal: 0, medianSwap: null, flipped: false, swaps: [] };
    }
    var cols = { price: blank(), discount: blank() };
    (items || []).forEach(function (it) {
      if (!it) return;
      ['price', 'discount'].forEach(function (kind) {
        var v = it[kind];
        if (v === null || v === undefined || String(v).indexOf('.') < 0) return;
        var c = cols[kind];
        c.dec++;
        var sure = kind === 'price' ? (it.priceOk || it.priceFixed) : (it.discountOk || it.discountFixed);
        var cand = sure ? null : flipCandidateOf(it, kind);
        if (cand && cand.shape === 'strong') { c.suspect++; c.swaps.push(cand.to); }
        else if (cand && cand.shape === 'weak') c.weak++;
        else c.normal++;
      });
    });
    ['price', 'discount'].forEach(function (kind) {
      var c = cols[kind];
      c.swaps.sort(function (a, b) { return a - b; });
      c.medianSwap = c.swaps.length ? c.swaps[Math.floor(c.swaps.length / 2)] : null;
      var medianOk = kind === 'discount'
        ? (c.medianSwap !== null && c.medianSwap >= 10 && c.medianSwap <= 65)
        : (c.medianSwap !== null && c.medianSwap >= 5 && c.medianSwap <= 5000);
      c.flipped = c.suspect >= 10 && c.dec > 0 && c.suspect / c.dec >= 0.25 && medianOk;
      delete c.swaps;
    });
    return { price: cols.price, discount: cols.discount, flipped: cols.price.flipped || cols.discount.flipped };
  }

  /* V.358: خطة قلب الشيت — أي عمود يتقلب وأي قيمة تبقى كام، من غير ما
     نلمس البيانات. العمود اللي ما ثبتش قلبه ما يتقلبش، إلا لو العمود
     التاني ثبت وده مفيهوش ولا قيمة عشرية طبيعية الشكل تعارض (سعر وحيد
     مشكوك في شيت خصمه مقلوب). المزروع (220.5 من 5.22 من غير خام) ما
     بيختارش إلا بدليل: ترتيب تركيز العيلة (الأقل تركيزًا أرخص من
     المزروع والمبادَل أرخص من الأقل) أو الرقم المزروع مكتوب في الاسم
     بالحرف؛ غير كده يفضل اقتراح مراجعة بس. */
  function flipPlanOf(items) {
    var list = items || [];
    var stats = columnFlipStats(list);
    var apply = { price: false, discount: false };
    ['price', 'discount'].forEach(function (kind) {
      var other = kind === 'price' ? 'discount' : 'price';
      apply[kind] = stats[kind].flipped ||
        (stats[other].flipped && (stats[kind].suspect + stats[kind].weak) > 0 && stats[kind].normal === 0);
    });
    var plan = [];
    var byItem = new Map();
    list.forEach(function (it) {
      if (!it) return;
      var entry = { it: it, price: null, discount: null };
      ['price', 'discount'].forEach(function (kind) {
        if (!apply[kind]) return;
        var sure = kind === 'price' ? (it.priceOk || it.priceFixed) : (it.discountOk || it.discountFixed);
        if (sure) return;
        entry[kind] = flipCandidateOf(it, kind);
        /* V.358: في عمود ثبت قلبه، كل عشري خام بيتقلب حتى لو شكله
           طبيعي — المطبوع 7.75 خامُه «75.7» شكله سليم وهو مقلوب */
        if (!entry[kind]) {
          var rawN = rawDecimalText(kind === 'price' ? it.priceRaw : it.discountRaw);
          if (rawN && decimalShapeText(rawN) === 'normal') {
            var toN = flipRawText(rawN);
            var okN = kind === 'discount' ? (toN > 0 && toN <= 90) : (toN > 0 && toN < 100000);
            if (okN) entry[kind] = { to: toN, raw: rawN, shape: 'normal', evidence: 'raw', planted: null, alt: null, suggestion: null };
          }
        }
      });
      if (entry.price || entry.discount) { plan.push(entry); byItem.set(it, entry); }
    });
    /* حسم المزروع في الأسعار بدليل العيلة/الاسم */
    var plantedEntries = plan.filter(function (e) { return e.price && e.price.planted; });
    if (plantedEntries.length) {
      function coreOf(it) {
        try { return normalize((signatureOf(it.name) || {}).core || ''); } catch (e) { return ''; }
      }
      function concOf(it) {
        try {
          var vals = concVals(attrsOf(it.name).conc).map(Number).filter(function (x) { return isFinite(x); });
          return vals.length ? vals[0] : null;
        } catch (e) { return null; }
      }
      var cores = {};
      plantedEntries.forEach(function (e) { e._core = coreOf(e.it); e._conc = concOf(e.it); cores[e._core] = 1; });
      var family = {};
      list.forEach(function (it) {
        if (!it || typeof it.price !== 'number') return;
        var core = coreOf(it);
        if (!core || !cores[core]) return;
        (family[core] = family[core] || []).push({ it: it, conc: concOf(it) });
      });
      function knownPrice(x) {
        var e = byItem.get(x.it);
        if (e && e.price) return e.price.to;
        if (decimalShapeText(String(x.it.price)) === 'strong' && !x.it.priceOk && !x.it.priceFixed) return null;
        return x.it.price;
      }
      for (var pass = 0; pass < 3; pass++) {
        var ordered = plantedEntries.filter(function (e) { return e.price && e.price.planted; })
          .sort(function (a, b) { return (b._conc || 0) - (a._conc || 0); });
        if (!ordered.length) break;
        ordered.forEach(function (e) {
          var cand = e.price;
          if (!cand.planted) return;
          var lower = null, higher = null;
          if (e._core && e._conc !== null) {
            (family[e._core] || []).forEach(function (x) {
              if (x.it === e.it || x.conc === null || x.conc === e._conc) return;
              var p = knownPrice(x);
              if (p === null || p === undefined) return;
              if (x.conc < e._conc && (lower === null || p > lower)) lower = p;
              if (x.conc > e._conc && (higher === null || p < higher)) higher = p;
            });
          }
          if (lower !== null && cand.to < lower && cand.planted > lower &&
              (higher === null || cand.planted < higher)) {
            cand.to = cand.planted; cand.planted = null; cand.evidence += '+family';
          } else if (higher !== null && cand.planted > higher && cand.to < higher) {
            cand.planted = null; cand.evidence += '+family';
          } else {
            var nameNums = (String(e.it.name || '').match(/[0-9]+(?:\.[0-9]+)?/g) || []).map(Number);
            if (nameNums.indexOf(cand.planted) >= 0) {
              cand.to = cand.planted; cand.planted = null; cand.evidence += '+name';
            } else if (lower !== null && cand.to < lower) {
              cand.suggestion = cand.planted;
            }
          }
        });
      }
      plantedEntries.forEach(function (e) { delete e._core; delete e._conc; });
    }
    return { stats: stats, apply: apply, plan: plan };
  }

  /* ---------- أسماء الأعمدة ---------- */
  var CODE_WORDS = ['باركود', 'كود', 'رقم الصنف', 'كود الصنف', 'كود المنتج', 'barcode', 'bar code', 'code', 'item code', 'sku', 'ean'];
  var NAME_WORDS = ['صنف', 'اسم', 'الاسم', 'البيان', 'بيان', 'دواء', 'منتج', 'item', 'name', 'product', 'description', 'desc', 'brand'];
  var DISC_WORDS = ['خصم', 'الخصم', 'نسبه', 'نسبة', 'discount', 'disc', 'off', 'نسبه الخصم', 'خصم%', 'percent', 'pct'];
  var PRICE_WORDS = ['سعر', 'السعر', 'price', 'cost', 'سعر الجمهور', 'سعر البيع', 'public', 'retail'];
  var OLDDISC_WORDS = ['خصم قديم', 'الخصم القديم', 'خصم قبل', 'old discount', 'olddisc', 'discount old', 'خصم سابق'];
  var OLDPRICE_WORDS = ['سعر قديم', 'السعر القديم', 'سعر قبل', 'old price', 'oldprice', 'price old', 'سعر سابق'];

  function hit(header, words) {
    var h = normalize(header);
    if (!h) return false;
    for (var i = 0; i < words.length; i++) {
      var w = normalize(words[i]);
      if (w && h.indexOf(w) !== -1) return true;
    }
    return false;
  }

  /* بندور على صف العناوين في أول ١٢ صف: الصف اللي فيه كلمة خصم أو كلمة صنف. */
  function findHeaderRow(rows) {
    var best = { index: -1, score: 0, cols: null };
    var limit = Math.min(rows.length, 12);
    for (var i = 0; i < limit; i++) {
      var row = rows[i] || [];
      var cols = { name: -1, discount: -1, price: -1, oldDiscount: -1, oldPrice: -1, code: -1 };
      var score = 0;
      for (var c = 0; c < row.length; c++) {
        var cell = row[c];
        if (cell === null || cell === undefined || cell === '') continue;
        if (typeof cell === 'number') continue;
        if (cols.code < 0 && hit(cell, CODE_WORDS)) { cols.code = c; score++; continue; }
        if (cols.oldDiscount < 0 && hit(cell, OLDDISC_WORDS)) { cols.oldDiscount = c; score++; continue; }
        if (cols.oldPrice < 0 && hit(cell, OLDPRICE_WORDS)) { cols.oldPrice = c; score++; continue; }
        if (cols.discount < 0 && hit(cell, DISC_WORDS)) { cols.discount = c; score += 2; continue; }
        if (cols.price < 0 && hit(cell, PRICE_WORDS)) { cols.price = c; score++; continue; }
        if (cols.name < 0 && hit(cell, NAME_WORDS)) { cols.name = c; score += 2; continue; }
      }
      if (score > best.score) best = { index: i, score: score, cols: cols };
    }
    return best.score >= 3 ? best : { index: -1, score: 0, cols: null };
  }

  /* لو مفيش عناوين: بنخمّن الأعمدة من شكل البيانات — أطول عمود نصي = الاسم، عمود أرقام صغيرة = الخصم. */
  function guessColumns(rows) {
    var width = 0;
    rows.slice(0, 60).forEach(function (r) { if (r && r.length > width) width = r.length; });
    var textLen = [];
    var numHit = [];
    var numSmall = [];
    for (var c = 0; c < width; c++) { textLen[c] = 0; numHit[c] = 0; numSmall[c] = 0; }
    rows.slice(0, 60).forEach(function (r) {
      for (var c = 0; c < width; c++) {
        var v = r ? r[c] : null;
        if (v === null || v === undefined || v === '') continue;
        var n = toNumber(v);
        if (n !== null && String(v).replace(/[^\d.\-]/g, '').length >= 1 && /^\s*[\d٠-٩.,%٪\s-]+\s*$/.test(String(v))) {
          numHit[c]++;
          if (n >= 0 && n <= 100) numSmall[c]++;
        } else if (typeof v === 'string') {
          textLen[c] += v.length;
        }
      }
    });
    var nameCol = -1, bestLen = 0;
    for (var i = 0; i < width; i++) { if (textLen[i] > bestLen) { bestLen = textLen[i]; nameCol = i; } }
    var discCol = -1, bestSmall = 0;
    for (var j = 0; j < width; j++) {
      if (j === nameCol) continue;
      if (numSmall[j] > bestSmall && numSmall[j] >= Math.max(3, numHit[j] * 0.5)) { bestSmall = numSmall[j]; discCol = j; }
    }
    var priceCol = -1;
    for (var k = 0; k < width; k++) {
      if (k === nameCol || k === discCol) continue;
      if (numHit[k] > 0 && (priceCol < 0 || numHit[k] > numHit[priceCol])) priceCol = k;
    }
    /* لو أكتر من عمود شكله خصم (٥–٦٠) بنعتبر التخمين غير مؤكد */
    var discCands = 0;
    for (var q = 0; q < width; q++) {
      if (q === nameCol) continue;
      if (numSmall[q] >= Math.max(3, numHit[q] * 0.5)) discCands++;
    }
    var uncertain = (discCands > 1) || discCol < 0 || nameCol < 0;
    return { index: -1, score: 0, uncertain: uncertain,
      cols: { name: nameCol, discount: discCol, price: priceCol, oldDiscount: -1, oldPrice: -1, code: -1 } };
  }

  /* ---------- الصفوف ---------- */
  function looksLikeName(s) {
    if (!s) return false;
    var t = String(s).trim();
    if (t.length < 2) return false;
    if (/^[\d\s.,%٪\-+*/]+$/.test(t)) return false; // أرقام بس
    return true;
  }

  function looksCut(s) {
    var t = String(s || '').trim();
    /* V.313: شرطة في آخر الاسم مش دليل قطع لو الاسم فيه كلمتين على الأقل */
    t = t.replace(/[-_\u2013\u2014]+$/, '').trim();
    if (t.split(/\s+/).length >= 2) return /[.\/\\…]$/.test(t);
    if (!t) return false;
    if (/[.\-_/\\…]$/.test(t)) return true;
    if (t.length <= 3) return true;
    return false;
  }

  /* بيحوّل مصفوفة خام (صفوف خلايا) لصفوف أصناف + إحصائيات. */
  function buildItems(rawRows, opts) {
    opts = opts || {};
    var rows = (rawRows || []).filter(function (r) {
      if (!r) return false;
      for (var i = 0; i < r.length; i++) {
        var v = r[i];
        if (v !== null && v !== undefined && String(v).trim() !== '') return true;
      }
      return false;
    });

    var header = findHeaderRow(rows);
    var cols = header.cols;
    var startRow = header.index + 1;
    var headerFound = !!cols;

    var guessUncertain = false;
    if (!cols || cols.name < 0) {
      var guessed = guessColumns(rows);
      cols = guessed.cols;
      guessUncertain = !!guessed.uncertain;
      if (!headerFound) startRow = 0;
    }

    var items = [];
    var flagCount = 0;

    for (var i = startRow; i < rows.length; i++) {
      var row = rows[i] || [];
      var rawName = cols.name >= 0 ? row[cols.name] : null;
      var name = rawName === null || rawName === undefined ? '' : String(rawName).replace(/\s+/g, ' ').trim();

      var discountRaw = cols.discount >= 0 ? row[cols.discount] : null;
      var priceRaw = cols.price >= 0 ? row[cols.price] : null;
      var discount = cols.discount >= 0 ? toDiscount(discountRaw) : null;
      var price = cols.price >= 0 ? toNumber(priceRaw) : null;
      var code = cols.code >= 0 && row[cols.code] !== null && row[cols.code] !== undefined ? String(row[cols.code]).trim() : '';
      var oldDiscount = cols.oldDiscount >= 0 ? toDiscount(row[cols.oldDiscount]) : null;
      var oldPrice = cols.oldPrice >= 0 ? toNumber(row[cols.oldPrice]) : null;

      // صف فاضي تمامًا أو صف عناوين تاني (متكرر في نص الشيت)
      if (!name && discount === null && price === null) continue;
      if (!looksLikeName(name)) {
        if (discount === null && price === null) continue;
        if (!name) continue;
      }

      /* V.337: لزق الحروف بالأرقام من الـOCR («اتورستات 10ق») — بنفصلهم ونسيب علامة مراجعة */
      var gluedBefore = '';
      if (name) {
        var fixed = String(name)
          .replace(/([^\s\d])(\d)/g, '$1 $2')
          .replace(/(\d)([^\s\d])/g, '$1 $2')
          .replace(/\s+/g, ' ').trim();
        if (fixed !== name) { gluedBefore = name; name = fixed; }
      }

      /* V.315: «صنف جديد» علامة في الشيت مش جزء من اسم الصنف */
      if (name) name = String(name).replace(/\s*[-–—]*\s*صنف\s*جد[يی]د\s*$/,'').replace(/\s*[-–—]*\s*جد[يی]د\s*$/,'').trim();
      var flags = [];
      /* نص فيه أرقام بس مش رقم مفهوم (زي 1,25,000) — الصف يروح مراجعة بسبب واضح */
      var badPrice = isBadNumberText(priceRaw);
      var badDiscount = isBadNumberText(discountRaw);
      if (badPrice || badDiscount) flags.push('رقم غير مفهوم');
      if (discount === null && !badDiscount) flags.push('الخصم مش واضح');
      if (price === null && !badPrice) flags.push('السعر ناقص');
      if (looksCut(name)) flags.push('الاسم مقطوع');
      /* V.336: اسم مش كامل (شكل بس / أرقام بس) = مراجعة إجبارية، ومش بيظهر في البحث */
      var jr = junkReason(name, price, discount);
      if (jr === 'كلمة شكل بس') flags.push('اسم ناقص (شكل بس)');
      else if (jr === 'أرقام بس' || jr === 'مش اسم صنف') flags.push('اسم ناقص (أرقام بس)');
      /* V.337: علامات قراءة ضعيفة — الصف يروح مراجعة بدل ما يظهر كأنه سليم */
      /* V.338: «ی/ک/ھ» بقت متوحّدة، فمفيش داعي نعلّم عليها. الفارسي الحقيقي بس (پ چ ژ گ).
         ولزق الحروف بالأرقام أسلوب الشيت نفسه — مش عيب (قاعدة زياد). */
      if (/[پچژگ]/.test(name)) flags.push('حروف غريبة (OCR)');
      /* V.354: شظية في أول الاسم («20 - ادفانس صابونه» / «3 شريط- 20 اتوموكس…»)
         أسلوب كتابة الشيت نفسه (رقم بونص/عبوة اتنقل لأول السطر)، مش عيب قراءة.
         في شيت دلة الحقيقي ٨٦ من ٨٩ صف مراجعة كانوا شظية بس، والسعر والخصم
         سليمين وقلب الاسم واضح — والصيدلي مش هيراجع ٨٩ صف. المراجعة للفلوس
         بس: الشظية تتعلّم فقط لو قلب الاسم مش واضح أو السعر/الخصم ناقص أو
         مش مفهوم. الاسم نفسه بيفضل زي الشيت بالحرف، والتجميع بيقطع الشظية
         أصلًا في attrsOf. */
      var fragRe = /^[-–]?\s*[0-9]+([.,][0-9]+)?\s*(مجم|ملجم|مج|جم|مل|قرص|اقراص|شريط|كيس|كبسول|ق)?\s*[-–]?\s*/;
      var hasFrag = /^[-–]?\s*[0-9]+([.,][0-9]+)?\s*(مجم|ملجم|مج|جم|مل|قرص|اقراص|شريط|كيس|كبسول|ق)\b/.test(String(name).trim()) ||
          /^[0-9]+\s*[-–]/.test(String(name).trim());
      if (hasFrag) {
        var core = String(name).trim();
        for (var fi = 0; fi < 3; fi++) {
          var stripped = core.replace(fragRe, '').replace(/^[-–—.!$#\s]+/, '');
          if (stripped === core) break;
          core = stripped;
        }
        var coreLetters = (core.match(/[\p{L}]/gu) || []).length;
        var moneyClean = !badPrice && !badDiscount &&
          price !== null && price > 0 && discount !== null && discount >= 0 && discount < 90;
        if (coreLetters < 5 || !moneyClean) flags.push('شظية في الاسم');
      }
      /* V.338: الشرطات المتكررة أسلوب الشيت نفسه (زي «2 ق-- 25») — مش عيب قراءة */
      var lettersN = (name.match(/[\p{L}]/gu) || []).length;
      if (lettersN && lettersN < 5) flags.push('اسم قصير جدًا');
      /* V.309: أرقام مش منطقية — بتتعلّم «محتاج مراجعة» وبتظهر في تاب المراجعة قبل الحفظ */
      if (price !== null && price <= 0) flags.push('سعر صفر أو سالب');
      var rawDiscNum = toNumber(discountRaw);
      var discCompound = compoundDiscount(discountRaw);
      if (discCompound === null && rawDiscNum !== null && rawDiscNum > 100) flags.push('خصم أكبر من ١٠٠٪');
      else if (discount !== null && discount >= 90) flags.push('خصم عالي جدًا (٩٠٪ أو أكتر)');

      /* V.338: الفاصلة العشرية بتتقلب في طبقة نص بعض الملفات (22.5 → 5.22) —
         أي رقم بخانتين عشريتين بيتعلّم للمراجعة بدل ما يعدّي ساكت */
      var decOf = function (v) {
        var t = String(v === null || v === undefined ? '' : v);
        var i = t.indexOf('.');
        return i < 0 ? 0 : t.length - i - 1;
      };
      /* V.358: النص الخام للخليتين العشريتين قبل أي تحويل لرقم — من طبقة
         نص PDF (row.rawPrice/rawDisc) بس؛ Excel/CSV قيمهم حقيقية فمفيش
         خام ومفيش قلب. الخام هو اللي بيفرّق «5.220» (220.5) من «5.22»
         (22.5) و«5.30» (30.5) من «5.3» (3.5). */
      var priceRawText = rawDecimalText(row && row.rawPrice);
      var discRawText = discCompound === null ? rawDecimalText(row && row.rawDisc) : null;
      /* V.350: خصم شكله مقلوب («5.37» والمقصود غالبًا «37.5») — علامة صريحة
         بالقراءة المرجحة بدل العلامة العامة، ومش بيعدّي ساكت لأي مصدر.
         V.358: الشكل المشكوك خانتين عشريتين أو أكتر مهما كان الصحيح
         («75.39» مشكوك زي «5.22»)، والمرجّح من قلب الخام لو موجود.
         الخصم المركب المحسوب («37/5» = 40.15) نتيجته مؤكدة فمفيش علامة فاصلة. */
      var discSuspectSwap = null;
      if (discCompound === null && discount !== null &&
          decimalShapeText(discRawText || String(discount)) === 'strong') {
        var swp = discRawText ? flipRawText(discRawText)
          : parseFloat(String(discount).slice(String(discount).indexOf('.') + 1) + '.' +
              String(discount).slice(0, String(discount).indexOf('.')));
        if (isFinite(swp) && swp >= 10 && swp <= 90) discSuspectSwap = swp;
      }
      if (discSuspectSwap !== null) {
        flags.push('خصم مشكوك: ' + (discRawText || discount) + ' — المقصود غالباً ' + discSuspectSwap + '؟');
      } else if (discCompound === null && decOf(discount) >= 2) flags.push('فاصلة الخصم مش متأكدة');
      if (decOf(price) >= 2) flags.push('فاصلة السعر مش متأكدة');
      /* V.339 (حماية فورية): أي رقم عشري جاي من PDF = غير مؤكد لحد ما يتأكد من الصفحة */
      /* V.340/V.358: مرشّح «القلب» — من الخام بالحرف لو موجود، وإلا تبديل الجزأين */
      var swapOf = function (v) {
        if (v === null || v === undefined) return null;
        var t = String(v);
        if (!/^[0-9]+\.[0-9]+$/.test(t)) return null;
        var i = t.indexOf('.');
        var cand = parseFloat(t.slice(i + 1) + '.' + t.slice(0, i));
        return isFinite(cand) ? cand : null;
      };
      var priceSwap = priceRawText ? flipRawText(priceRawText) : swapOf(price);
      var discSwap = discCompound === null
        ? (discRawText ? flipRawText(discRawText) : swapOf(discount)) : null;
      var fromPdf = !!(row && row.page);
      if (fromPdf && (decOf(price) > 0 || (discCompound === null && decOf(discount) > 0))) {
        flags.push('رقم عشري من PDF — غير مؤكد');
      }
      /* V.338: «تخمين الأعمدة مش مؤكد» كان بيعلّم كل صفوف الشيتات ٣ أعمدة (٩٨٪)
         فبقى بلا معنى. بدله: فحص الأرقام نفسه تحت. */
      /* V.318: الصف جاي من PDF وفيه خانة سعر مش واضحة → مراجعة إجبارية */
      if (row && row.flag === 'price?') flags.push('خانة السعر مش واضحة');
      var needsReview = flags.length > 0;
      if (needsReview) flagCount++;

      items.push({
        name: name,
        price: price,
        discount: discount,
        oldPrice: oldPrice,
        oldDiscount: oldDiscount,
        code: code,
        priceSwap: priceSwap,
        discountSwap: discSwap,
        /* V.358: الخام بيتحفظ مع الصنف عشان القلب/المراجعة/العرض */
        priceRaw: priceRawText,
        discountRaw: discRawText,
        pg: row && row.page ? row.page : null,
        cellX: (row && row.cellX) ? row.cellX : null,
        bbox: (row && row.bbox) ? row.bbox : null,
        needsReview: needsReview ? 1 : 0,
        flag: flags.join(' · ')
      });
    }

    return {
      items: items,
      headerFound: headerFound,
      headerRow: header.index,
      columns: cols,
      flagged: flagCount
    };
  }

  /* ---------- CSV ---------- */
  function parseCSV(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var firstLine = text.split(/\r?\n/)[0] || '';
    var counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
    // عدّ الفواصل بره علامات التنصيص
    var inQ = false;
    for (var i = 0; i < firstLine.length; i++) {
      var ch = firstLine[i];
      if (ch === '"') inQ = !inQ;
      else if (!inQ && counts[ch] !== undefined) counts[ch]++;
    }
    var delim = ',';
    var bestN = -1;
    Object.keys(counts).forEach(function (d) { if (counts[d] > bestN) { bestN = counts[d]; delim = d; } });

    var rows = [];
    var row = [];
    var cell = '';
    inQ = false;
    for (var p = 0; p < text.length; p++) {
      var c = text[p];
      if (inQ) {
        if (c === '"') {
          if (text[p + 1] === '"') { cell += '"'; p++; } else { inQ = false; }
        } else cell += c;
      } else if (c === '"') {
        inQ = true;
      } else if (c === delim) {
        row.push(cell); cell = '';
      } else if (c === '\n') {
        row.push(cell); rows.push(row); row = []; cell = '';
      } else if (c === '\r') {
        // تجاهل
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  /* ---------- Excel ---------- */
  var xlsxPromise = null;
  // مكتبة SheetJS بتتحمل وقت الحاجة بس (لما تختار ملف Excel)، ومش بتتحمل مع فتح التطبيق.
  var XLSX_URLS = [
    'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
    'https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js'
  ];
  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url;
      s.onload = function () { if (window.XLSX) resolve(window.XLSX); else reject(new Error('loaded without XLSX')); };
      s.onerror = function () { reject(new Error('failed to load ' + url)); };
      document.head.appendChild(s);
    });
  }
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (xlsxPromise) return xlsxPromise;
    xlsxPromise = loadScript(XLSX_URLS[0]).catch(function () { return loadScript(XLSX_URLS[1]); })
      .catch(function () {
        var e = new Error('مش قادر أحمل مكتبة قراءة Excel. اتأكد إن فيه إنترنت، وجرب تاني. (لو الملف CSV أو JSON مفيش مشكلة، دول بيتقروا من غير المكتبة)');
        e.detail = 'XLSX_URLS failed: ' + XLSX_URLS.join(' , ');
        throw e;
      });
    return xlsxPromise;
  }

  function parseWorkbook(arrayBuffer) {
    return loadXLSX().then(function (XLSX) {
      var wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: false, cellText: false });
      var bestSheet = null;
      var bestRows = -1;
      var bestName = '';
      wb.SheetNames.forEach(function (n) {
        var ws = wb.Sheets[n];
        if (!ws || !ws['!ref']) return;
        var range = XLSX.utils.decode_range(ws['!ref']);
        var rowsCount = range.e.r - range.s.r + 1;
        if (rowsCount > bestRows) { bestRows = rowsCount; bestSheet = ws; bestName = n; }
      });
      if (!bestSheet) throw new Error('الملف مفيهوش أي شيت فيه بيانات');
      var rows = XLSX.utils.sheet_to_json(bestSheet, { header: 1, raw: true, defval: null, blankrows: false });
      return { rows: rows, sheetName: bestName, sheetCount: wb.SheetNames.length };
    });
  }

  /* ---------- JSON ---------- */
  function parseJSON(text) {
    var data;
    try { data = JSON.parse(text); }
    catch (e) { throw new Error('ملف JSON مش سليم: ' + e.message); }
    var list = null;
    var warehouseName = '';
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === 'object') {
      warehouseName = data.warehouse || data.warehouseName || data.store || data.storeName || data.name || '';
      list = data.items || data.rows || data.data || null;
    }
    if (!Array.isArray(list)) throw new Error('ملف JSON لازم يكون فيه مصفوفة items أو rows');

    var rows = [];
    list.forEach(function (it) {
      if (Array.isArray(it)) { rows.push(it); return; }
      if (!it || typeof it !== 'object') return;
      rows.push([
        it.name || it.item || it.itemName || it['الصنف'] || it['الاسم'] || '',
        it.discount !== undefined ? it.discount : (it['الخصم'] !== undefined ? it['الخصم'] : it.disc),
        it.price !== undefined ? it.price : (it['السعر'] !== undefined ? it['السعر'] : it.cost),
        it.oldPrice !== undefined ? it.oldPrice : it.priceOld,
        it.oldDiscount !== undefined ? it.oldDiscount : it.discountOld
      ]);
    });
    return { rows: rows, warehouseName: warehouseName, sheetName: 'JSON', sheetCount: 1, headerIndex: 0 };
  }

  /* ---------- البوابة الرئيسية ---------- */
  function detectFormat(fileName) {
    var n = String(fileName || '').toLowerCase();
    if (/\.xlsx$/.test(n)) return 'xlsx';
    if (/\.xls$/.test(n)) return 'xls';
    if (/\.csv$/.test(n)) return 'csv';
    if (/\.json$/.test(n)) return 'json';
    if (/\.txt$/.test(n) || /\.tsv$/.test(n)) return 'txt';
    if (/\.pdf$/.test(n)) return 'pdf';
    return '';
  }

  /* ---------- قارئ PDF ----------
     بياخد النص بإحداثياته من pdf.js، ويجمع السطور، ويحدد الأعمدة من سطر العناوين
     (سعر / خصم / اسم الصنف). بيدعم أكتر من بلوك في الصفحة (شيتات مطبوعة ٣ أعمدة).
     أي صف مش واضح بيتساب لـ buildItems يحطه «محتاج مراجعة» — مفيش تخمين صامت. */
  var pdfjsPromise = null;
  var PDFJS_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsPromise) return pdfjsPromise;
    pdfjsPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = PDFJS_URL;
      s.onload = function () {
        if (!window.pdfjsLib) return reject(new Error('مكتبة PDF محمّلتش'));
        try {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
        } catch (e) { void e; }
        resolve(window.pdfjsLib);
      };
      s.onerror = function () { reject(new Error('مش قادر أحمّل مكتبة PDF — اتأكد من النت')); };
      document.head.appendChild(s);
    });
    return pdfjsPromise;
  }

  function pdfClean(str) {
    return String(str == null ? '' : str)
      .replace(/[\u202a-\u202e\u200e\u200f\u2066-\u2069]/g, '')
      .normalize('NFKC')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pdfHeaderKind(t) {
    var x = t.replace(/\s/g, '');
    if (/^(السعر|سعر)$/.test(x)) return 'price';
    if (/^(الخصم|خصم)$/.test(x)) return 'discount';
    if (/^(الصنف|اسمالصنف)$/.test(x)) return 'name';
    return null;
  }

  function pdfBuildBlocks(cells) {
    var sorted = cells.slice().sort(function (a, b) { return a.x - b.x; });
    var blocks = [];
    var cur = null;
    sorted.forEach(function (c) {
      var k = pdfHeaderKind(c.s);
      if (!k) return;
      if (!cur || (k === 'price' && cur.name !== undefined)) { cur = {}; blocks.push(cur); }
      cur[k] = c.x;
    });
    blocks = blocks.filter(function (b) {
      return b.price !== undefined && b.discount !== undefined && b.name !== undefined;
    });
    blocks.forEach(function (b, i) {
      b.x0 = i === 0 ? -1e9 : (blocks[i - 1].name + b.price) / 2;
      b.x1 = i === blocks.length - 1 ? 1e9 : (b.name + blocks[i + 1].price) / 2;
      b.seq = 0;
    });
    return blocks;
  }

  function pdfNum(t) {
    var x = String(t).replace(/[^\d.,-]/g, '').replace(/,/g, '');
    if (!x) return null;
    var n = parseFloat(x);
    return isFinite(n) ? n : null;
  }

  /* V.318: قراءة خانة رقم من مكانها في الشيت.
     - بنجمّع الأرقام المتلاصقة (اللي بينها ١٢px أو أقل) في رقم واحد، فالعلامة العشرية بتفضل
     - بناخد الرقم اللي جوه نص المسافة لعمود الخانة
     - لو فيه أكتر من رقم جوه المسافة → مش بنختار، بنعلّم للمراجعة
     - لو مفيش → الخانة فاضية (null) */
  function pickValue(cells, anchor, gap) {
    var nums = (cells || []).filter(function (c) { return c.val !== null && c.val !== undefined; });
    function within(factor) {
      return nums.filter(function (c) { return Math.abs(c.x - anchor) <= gap * factor; });
    }
    var w = within(0.6);
    if (w.length === 1) return { value: w[0].val, raw: w[0].raw || null, ambiguous: false, x: w[0].x };
    if (w.length > 1) return { value: null, raw: null, ambiguous: true, x: null };
    var w2 = within(1.2);
    if (w2.length === 1) return { value: w2[0].val, raw: w2[0].raw || null, ambiguous: false, x: w2[0].x };
    if (w2.length > 1) return { value: null, raw: null, ambiguous: true, x: null };
    return { value: null, raw: null, ambiguous: false, x: null };
  }

  function pdfRowsFromItems(items, carryBlocks) {
    var raw = items.map(function (it) { return { x: it.x, y: it.y, s: pdfClean(it.str) }; })
      .filter(function (o) { return o.s; })
      .sort(function (a, b) { return b.y - a.y; });
    var lines = {};
    var ys = [];
    raw.forEach(function (o) {
      var key = ys.length ? ys[ys.length - 1] : null;
      if (key === null || Math.abs(key - o.y) > 6) { key = o.y; ys.push(key); lines[key] = []; }
      lines[key].push({ x: o.x, s: o.s });
    });

    var blocks = carryBlocks || [];
    var out = [];
    ys.forEach(function (y) {
      var line = lines[y];
      var headerCells = line.filter(function (c) { return pdfHeaderKind(c.s); });
      if (headerCells.length >= 2) {
        var nb = pdfBuildBlocks(headerCells);
        if (nb.length) blocks = nb;
        return;
      }
      if (!blocks.length) return;
      var numeric = line.filter(function (c) { return /^[\d.,]+$/.test(c.s); });
      var textual = line.filter(function (c) { return !/^[\d.,]+$/.test(c.s); });
      blocks.forEach(function (b) {
        var pz = [], dz = [], nz = [];
        numeric.forEach(function (c) {
          if (c.x < b.x0 || c.x >= b.x1) return;
          if (c.x > b.name + 30) return; /* عمود رقم الصف «م» */
          if (Math.abs(c.x - b.price) <= Math.abs(c.x - b.discount)) pz.push(c);
          else dz.push(c);
        });
        textual.forEach(function (c) {
          if (c.x < b.x0 || c.x >= b.x1 + 80) return;
          var mine = Math.abs(c.x - b.name);
          var closer = false;
          blocks.forEach(function (o) {
            if (o !== b && Math.abs(c.x - o.name) < mine) closer = true;
          });
          if (closer) return;
          nz.push(c);
        });
        if (!nz.length) return;
        /* الاسم عربي: بيتجمع من اليمين للشمال */
        var name = nz.sort(function (a, b2) { return b2.x - a.x; }).map(function (c) { return c.s; }).join(' ').trim();
        if (!name) return;
        b.seq++;
        var head = b.seq + ' ';
        var tail = ' ' + b.seq;
        if (name.slice(-tail.length) === tail) name = name.slice(0, -tail.length).trim();
        else if (name.slice(0, head.length) === head) name = name.slice(head.length).trim();
        /* V.313: ناخد أقرب رقم لكل عمود بس (بمسافة سماحية) — قبل كده كان بيلم أي رقم
           داخل نطاق البلوك، فكان رقم البلوك اللي جنبه بيلزق في الخصم (مثال: 25 + 32 = 2532) */
        /* V.318: حدود الخانة = نص المسافة بين عمودين، وجوه حدود البلوك.
           الرقم اللي بره الحدود مش بتاع الخانة، حتى لو قريب. */
        var gapPD = Math.abs(b.discount - b.price) / 2 || 30;
        var clusters = [];
        numeric.slice().sort(function (a2, b2) { return b2.x - a2.x; }).forEach(function (c) {
          var last = clusters[clusters.length - 1];
          if (last && Math.abs(last.x - c.x) <= 12) last.parts.push(c);
          else clusters.push({ x: c.x, parts: [c] });
        });
        clusters = clusters.map(function (cl) {
          /* V.358: النص الخام زي ما هو في طبقة النص قبل pdfNum — الصفر
             الأخير («5.220») بيضيع في الرقم وهو الدليل على القلب */
          var rawText = cl.parts.sort(function (a2, b2) { return b2.x - a2.x; })
            .map(function (q) { return q.s; }).join('');
          return { x: cl.x, val: pdfNum(rawText), raw: rawDecimalText(rawText) };
        });
        var pv = pickValue(clusters, b.price, gapPD);
        var dv = pickValue(clusters, b.discount, gapPD);
        var dzVal = dv.value;
        var pzVal = pv.value;
        var row = [name, dzVal, pzVal];
        row.rawPrice = pv.raw || null;   /* V.358 */
        row.rawDisc = dv.raw || null;
        /* V.338: مكان الصف على الصفحة — عشان نقص صورته في شاشة المراجعة */
        /* V.361: قصاصة المراجعة للبلوك بتاع الصف بس — اسم الصنف وخانتي
           سعره وخصمه، مش كل أرقام السطر من البلوكات اللي جنبه */
        var xs = nz.map(function (c) { return c.x; });
        if (pv.x !== null && pv.x !== undefined) xs.push(pv.x);
        if (dv.x !== null && dv.x !== undefined) xs.push(dv.x);
        row.cellX = { price: pv.x, disc: dv.x };   /* V.339: مكان الخانة لقراءتها من الصفحة */
        row.bbox = {
          x0: Math.min.apply(null, xs) - 6,
          x1: Math.max.apply(null, xs) + 14,
          y: y
        };
        /* V.318: خانة فيها أكتر من رقم = مش واضحة → تتعلم للمراجعة، من غير ما نختار رقم */
        if (pv.ambiguous) row.flag = 'price?';
        out.push(row);
      });
    });
    return { rows: out, blocks: blocks };
  }

  /* ===== V.296: كشف اسم المخزن من الشيت نفسه ===== */
  function normWhText(t) {
    var s = String(t === null || t === undefined ? '' : t);
    try { if (s.normalize) s = s.normalize('NFKC'); } catch (e) {}
    s = s.replace(/[\u064A]/g, 'ي').replace(/[\u06CC]/g, 'ي')
         .replace(/[\u0643]/g, 'ك').replace(/[\u06A9]/g, 'ك')
         .replace(/[\u06BE]/g, 'ه').replace(/[\u06C1]/g, 'ه').replace(/[\u06D2]/g, 'ي');
    s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '');
    return s.replace(/\s+/g, ' ').trim();
  }

  var WH_KW = /(فارم|فارما|شركه|شركة|تجاره|تجارة|ادويه|أدويه|مخازن|pharm|company)/i;

  function nameLooksLikeWarehouse(s) {
    var t = normWhText(s);
    /* حروف/رموز شاردة حوالين العنوان (زي «D» اللي بتطلع من طبقة النص) */
    t = t.replace(/^[A-Za-z0-9\s\-–—._*#|:;,،]+/, '').replace(/[\s\-–—._*#|:;,،]+$/, '').trim();
    if (t.length < 3 || t.length > 60) return '';
    if (!WH_KW.test(t)) return '';
    var nums = (t.match(/[0-9]/g) || []).length;
    if (nums > 2) return '';
    return t;
  }

  /* Excel/CSV: عمود عنوانه فيه «مخزن» → أشهر قيمة جواه */
  function nameFromGrid(rows) {
    if (!rows || !rows.length) return '';
    var headRow = -1, col = -1;
    for (var r = 0; r < Math.min(rows.length, 6) && headRow < 0; r++) {
      var row = rows[r] || [];
      for (var c = 0; c < row.length; c++) {
        if (/مخزن/.test(normWhText(row[c]))) { headRow = r; col = c; break; }
      }
    }
    if (headRow < 0) return '';
    var counts = {}, order = [];
    for (var i = headRow + 1; i < rows.length; i++) {
      var v = normWhText((rows[i] || [])[col]);
      if (!v || v.length < 3 || v.length > 60) continue;
      if (!(v in counts)) { counts[v] = 0; order.push(v); }
      counts[v]++;
    }
    var best = '', bestN = 0;
    order.forEach(function (v) { if (counts[v] > bestN) { best = v; bestN = counts[v]; } });
    return bestN >= 2 ? best : '';
  }

  /* PDF: أول سطور الصفحة الأولى فيها اسم الشركة */
  function nameFromLines(lines) {
    for (var i = 0; i < (lines || []).length; i++) {
      var hit = nameLooksLikeWarehouse(lines[i]);
      if (hit) return hit;
    }
    return '';
  }

  function detectWhName(res) {
    if (!res) return '';
    if (res.warehouseName) { var w = normWhText(res.warehouseName); if (w) return w; }
    var g = nameFromGrid(res.rows);
    if (g) return g;
    var l = nameFromLines(res.headLines);
    if (l) return l;
    return '';
  }

  /* أعلى سطور الصفحة: بيجمع العناصر اللي على نفس السطر */
  function topLines(items, n) {
    var byY = {};
    (items || []).forEach(function (it) {
      var s = String(it.str || '').trim();
      if (!s) return;
      var y = Math.round(it.y);
      (byY[y] = byY[y] || []).push(s);
    });
    var ys = Object.keys(byY).map(Number).sort(function (a, b) { return b - a; });
    var out = [];
    for (var i = 0; i < ys.length && out.length < (n || 8); i++) {
      var line = byY[ys[i]].join(' ').trim();
      if (line) out.push(line);
    }
    return out;
  }


  /* ===== V.297: فك جلِفات PDF اللي ToUnicode بتاعها ناقص أو غلط =====
     الخط المدمج جواه جدول cmap (حرف → جلِف). بنعكسه (جلِف → حرف) ونفك بيه النص. */
  function inflateU8(u8) {
    if (typeof DecompressionStream !== 'function') return Promise.resolve(null);
    return new Promise(function (resolve) {
      try {
        var ds = new DecompressionStream('deflate');
        var w = ds.writable.getWriter();
        w.write(u8).then(function () { return w.close(); }).catch(function () {});
        var r = ds.readable.getReader();
        var chunks = [], total = 0;
        (function pump() {
          r.read().then(function (res) {
            if (res.done) {
              var out = new Uint8Array(total), off = 0;
              chunks.forEach(function (c) { out.set(c, off); off += c.length; });
              resolve(total ? out : null);
              return;
            }
            chunks.push(res.value); total += res.value.length;
            pump();
          }).catch(function () { resolve(null); });
        })();
      } catch (e) { resolve(null); }
    });
  }

  function ttGlyphMap(u8) {
    if (!u8 || u8.length < 12) return null;
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var n = dv.getUint16(4);
    var t = {};
    for (var i = 0; i < n; i++) {
      var off = 12 + i * 16;
      if (off + 16 > u8.length) break;
      var tag = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
      t[tag] = dv.getUint32(off + 8);
    }
    if (!t.cmap) return null;
    var base = t.cmap;
    var cnt = dv.getUint16(base + 2);
    var g2u = {};
    for (var j = 0; j < cnt; j++) {
      var rec = base + 4 + j * 8;
      if (rec + 8 > u8.length) break;
      var sub = base + dv.getUint32(rec + 4);
      if (sub + 4 > u8.length) continue;
      var fmt = dv.getUint16(sub);
      if (fmt !== 4) continue;
      var segX2 = dv.getUint16(sub + 6), seg = segX2 / 2;
      var endo = sub + 14, starto = endo + segX2 + 2, deltao = starto + segX2, rangeo = deltao + segX2;
      for (var s = 0; s < seg; s++) {
        var end = dv.getUint16(endo + s * 2), start = dv.getUint16(starto + s * 2);
        var delta = dv.getInt16(deltao + s * 2), ro = dv.getUint16(rangeo + s * 2);
        if (start === 0xFFFF) continue;
        for (var c = start; c <= end && c - start < 3000; c++) {
          var g;
          if (ro === 0) g = (c + delta) & 0xFFFF;
          else {
            var ga = rangeo + s * 2 + ro + (c - start) * 2;
            if (ga + 2 > u8.length) continue;
            g = dv.getUint16(ga);
            if (g) g = (g + delta) & 0xFFFF;
          }
          if (g && g2u[g] === undefined) g2u[g] = c;
        }
      }
      break;
    }
    return g2u;
  }

  function latin1Of(u8) {
    var out = '', CH = 8192;
    for (var i = 0; i < u8.length; i += CH) {
      out += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + CH, u8.length)));
    }
    return out;
  }

  /* بيرجع صفحات: كل صفحة مصفوفة نصّات {str, x, y} بترتيب منطقي */
  function pdfGlyphPages(arrayBuffer) {
    var u8 = new Uint8Array(arrayBuffer);
    var latin = latin1Of(u8);
    var objs = {};
    var re = /(\d+)\s+0\s+obj/g, m;
    while ((m = re.exec(latin))) {
      var num = +m[1], st = m.index, en = latin.indexOf('endobj', st);
      if (en < 0) break;
      objs[num] = { start: st, end: en, body: latin.slice(st, en) };
    }
    function rawStream(o) {
      var si = o.body.indexOf('stream');
      if (si < 0) return null;
      var p = si + 6;
      if (o.body[p] === '\r') p++;
      if (o.body[p] === '\n') p++;
      var ei = o.body.indexOf('endstream', p);
      if (ei < 0) return null;
      /* V.297: لازم الطول بالظبط — زيادة بايت في الآخر بتخلّي فك الضغط يفشل */
      var lm = o.body.slice(0, si).match(/\/Length\s+(\d+)/);
      var start = o.start + p;
      if (lm) {
        var len = parseInt(lm[1], 10);
        if (len > 0 && start + len <= o.start + ei) return u8.subarray(start, start + len);
      }
      var end = o.start + ei;
      while (end > start && (u8[end - 1] === 10 || u8[end - 1] === 13 || u8[end - 1] === 32)) end--;
      return u8.subarray(start, end);
    }
    var nums = Object.keys(objs).sort(function (a, b) { return a - b; });
    var jobs = [];
    var glyphMap = {};
    nums.forEach(function (k) {
      var b = objs[k].body;
      var ff = b.match(/\/FontFile2\s+(\d+)\s+0\s+R/);
      if (!ff) return;
      var raw = rawStream(objs[+ff[1]]);
      if (!raw) return;
      jobs.push(inflateU8(raw).then(function (by) {
        if (!by) return;
        var g = ttGlyphMap(by);
        if (g) { for (var kk in g) { if (glyphMap[kk] === undefined) glyphMap[kk] = g[kk]; } }
      }));
    });
    return Promise.all(jobs).then(function () {
      if (!Object.keys(glyphMap).length) return [];
      var streams = [];
      nums.forEach(function (k) {
        var o = objs[k];
        if (o.body.indexOf('stream') < 0) return;
        var raw = rawStream(o);
        if (!raw) return;
        streams.push(inflateU8(raw).then(function (d) {
          if (!d) return null;
          var t = latin1Of(d);
          if (t.indexOf('Tj') < 0 && t.indexOf('TJ') < 0) return null;
          return t;
        }));
      });
      return Promise.all(streams).then(function (texts) {
        var pages = [];
        texts.forEach(function (txt) {
          if (!txt) return;
          var items = [], x = 0, y = 0;
          var tok = /BT|(-?[0-9.]+)\s+(-?[0-9.]+)\s+(-?[0-9.]+)\s+(-?[0-9.]+)\s+(-?[0-9.]+)\s+(-?[0-9.]+)\s+Tm|(-?[0-9.]+)\s+(-?[0-9.]+)\s+Td|\[(.*?)\]\s*TJ|<([0-9A-Fa-f]+)>\s*Tj/g;
          var mm;
          while ((mm = tok.exec(txt))) {
            if (mm[0] === 'BT') { x = 0; y = 0; continue; }
            if (mm[1] !== undefined) { x = parseFloat(mm[5]); y = parseFloat(mm[6]); continue; }
            if (mm[7] !== undefined) { x += parseFloat(mm[7]); y += parseFloat(mm[8]); continue; }
            var hexes = mm[9] !== undefined
              ? (mm[9].match(/<([0-9A-Fa-f]+)>/g) || []).map(function (h) { return h.slice(1, -1); })
              : [mm[10]];
            hexes.forEach(function (h) {
              if (!h) return;
              var s = '';
              for (var i = 0; i + 4 <= h.length; i += 4) {
                var cid = parseInt(h.substr(i, 4), 16);
                var cp = glyphMap[cid];
                if (cp) s += String.fromCharCode(cp);
              }
              if (!s) return;
              /* النص مخزّن بالترتيب البصري (معكوس) — بنعكسه، وبعدين نعكس الأرقام */
              s = s.split('').reverse().join('');
              s = s.replace(/[0-9]+/g, function (d) { return d.split('').reverse().join(''); });
              try { if (s.normalize) s = s.normalize('NFKC'); } catch (e) {}
              items.push({ str: s, x: x, y: y });
            });
          }
          if (items.length) pages.push(items);
        });
        return pages;
      });
    });
  }

  /* يبني صفوف من مسار الجلِفات — نفس منطق الأعمدة بتاع pdfRowsFromItems */
  function pdfGlyphRows(pages) {
    var rows = [['الصنف', 'الخصم', 'السعر']];
    var blocks = null;
    (pages || []).forEach(function (items, pi) {
      var res = pdfRowsFromItems(items, blocks);
      blocks = res.blocks;
      res.rows.forEach(function (r) {
        /* V.298: سطور العنوان/التاريخ/التليفون في رأس كل صفحة مش أصناف — بنشيلها */
        if (r[1] === null && r[2] === null) return;
        r.page = pi + 1;   /* V.338: رقم الصفحة لقصاصة المراجعة */
        rows.push(r);
      });
    });
    return { rows: rows, blocks: blocks };
  }


  /* ===== V.299: سطور مش أصناف (رأس/تذييل الصفحة) ===== */
  var JUNK_WORDS = /(مواعيد\s*العمل|تليفون|تليفونات|فاكس|ايميل|إيميل|بريد\s*الكترون|شركة|شركه|سوفت|واتس|الموقع\s*الالكترون)/;
  var TIME_RE = /[0-9]{1,2}\s*[:.]\s*[0-9]{2}(\s*[:.]\s*[0-9]{2})?/;
  var PHONE_RE = /[0-9]{7,}/;
  var DATE_WORD = /(السبت|الاحد|الأحد|الاثنين|الإثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|الجمعة|يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|اغسطس|أغسطس|سبتمبر|اكتوبر|أكتوبر|نوفمبر|ديسمبر)/;

  /* V.361: علامة السعر في اسم الصنف — «س ج» سعر جديد و«س ق» سعر قديم،
     بصيغ كتابة الشيتات (س ج / س.ج / س-ج / س/ج / س/ ج ونفسها للقاف).
     «سج» ملزوقة مش علامة. العلامة بتتشال من مفتاح المطابقة والبحث بس،
     والاسم المعروض يفضل زي ما الشيت كتبه بالحرف. */
  var PRICE_MARK_RE = /(^|[\s\-\u2013\u2014()\[\]\/.:])(?:س\s*[.\-\/]\s*([جق])|س\s+([جق]))(?=$|[\s\-\u2013\u2014()\[\].,\u060C:;\/])/g;
  function priceMarkOf(name) {
    var n = String(name || '');
    var mark = '';
    var m;
    PRICE_MARK_RE.lastIndex = 0;
    while ((m = PRICE_MARK_RE.exec(n)) !== null) {
      mark = (m[2] || m[3]) === 'ج' ? 'new' : 'old';
    }
    return mark;
  }
  function stripPriceMark(name) {
    var n = String(name === null || name === undefined ? '' : name);
    if (!priceMarkOf(n)) return n;
    PRICE_MARK_RE.lastIndex = 0;
    return n.replace(PRICE_MARK_RE, '$1')
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-\u2013\u2014\/]+|[\s\-\u2013\u2014\/]+$/g, '')
      .trim();
  }

  /* V.361: تصنيف السطر المتجاهل لعرضه في «اعرضهم» — شركة/تليفون/
     مواعيد/طابع زمني/شظية اسم/غيره */
  function ignoredCategoryOf(name, why) {
    var n = String(name || '');
    if (/مواعيد/.test(n)) return 'مواعيد';
    if (/تليفون|تليفونات|فاكس|موبايل|واتس|هاتف/.test(n) ||
        /[0-9]{7,}/.test(n)) return 'تليفون';
    if (/[0-9]{1,2}\s*:\s*[0-9]{2}/.test(n) ||
        /[0-9]{1,2}\s*\/\s*[0-9]{1,2}\s*\/\s*[0-9]{2,4}/.test(n) ||
        (DATE_WORD.test(n) && /[0-9]/.test(n))) return 'طابع زمني';
    if (/شركة|شركه|سوفت|company|soft/i.test(n)) return 'شركة';
    if (why === 'اسم قصير أو مقطوع' || why === 'مش اسم صنف' ||
        why === 'كلمة شكل بس' || why === 'أرقام بس' || why === 'اسم فاضي')
      return 'شظية اسم';
    return 'غيره';
  }

  /* بيرجع سبب الاستبعاد أو '' لو الصف صنف حقيقي */
  function junkReason(name, price, discount) {
    var n = String(name || '').trim();
    /* أرقام عربية/فارسية → إنجليزي عشان العدّ يشتغل */
    n = n.replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
         .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
    if (!n) return 'اسم فاضي';
    /* V.361: «صنف جديد» لوحدها علامة شيت مش اسم صنف — شظية تتجاهل
       حتى لو معاها سعر وخصم، وتظهر في «اعرضهم» للاسترجاع */
    if (/^(صنف\s+)?جد[ي\u06CC]د$/.test(n) || n === 'صنف') return 'مش اسم صنف';
    /* V.306: اسم من حرف أو حرفين = جزء صف اتقطع، مش صنف (زي «ي» و«# قرص») */
    var lettersOnly = n.replace(/[^\p{L}]/gu, '');
    if (lettersOnly.length < 3 && /^[^\p{L}]*[\p{L}]{0,2}[^\p{L}]*$/u.test(n)) return 'اسم قصير أو مقطوع';
    var hasUnit = /(مجم|ملجم|مج|جم|مل|mg|ml|قرص|اقراص|كبسول|امبول|فيال|لبوس|اقماع|تحاميل|قطرة|مرهم|كريم|شراب|فوار|بخاخ|وحده|وحدة|كيس|اكياس|نقط|جيل|لوشن|شامبو|سبراى|سبراي|مرطب)/.test(n);
    var noMoney = (price === null || price === undefined) && (discount === null || discount === undefined);
    /* ١) تليفونات: ٧ أرقام ورا بعض، أو سطر أرقام ورموز بس */
    if (/[0-9]{7,}/.test(n)) return 'تليفون';
    if (!hasUnit && /^[\s0-9+\-()\/.,]+$/.test(n) && n.replace(/[^0-9]/g, '').length >= 6) return 'أرقام بس';
    /* ٢) ساعة */
    if (!hasUnit && /[0-9]{1,2}:[0-9]{2}(:[0-9]{2})?/.test(n)) return 'ساعة';
    /* ٣) كلام رأس/تذييل (بس لو مش شكله صنف) */
    if (!hasUnit && JUNK_WORDS.test(n)) return 'كلام رأس/تذييل';
    if (!hasUnit && DATE_WORD.test(n) && /[0-9]/.test(n)) return 'تاريخ';
    /* ٤) من غير سعر ولا خصم = مش صنف، حتى لو فيه كلمة وحدة (V.306: قاعدة زياد)
       كان قبل كده بيعدّي لو فيه كلمة وحدة، فكانت سطور زي «قرص #» و«مواعيد العمل» توصل للمراجعة */
    if (noMoney) return 'من غير سعر وخصم';
    /* V.331: اسم مكوّن من كلمة شكل بس (فوار / اقراص / شراب) أو شكل مشوّه + أرقام = جزء سطر، مش صنف.
       الصفوف دي بتيجي لما اسم الدوا يكون في سطر والبيانات في السطر اللي بعده. */
    var FORMW = ['شراب','اقراص','أقراص','قرص','كبسول','كبسوله','كبسولة','امبول','أمبول','فيال','لبوس','لبوسه','لبوسة','تحاميل','اقماع','أقماع','نقط','قطره','قطرة','فوار','اكياس','أكياس','كيس','كريم','مرهم','محلول','جيل','بخاخ','سبراي','سبراى','لوشن','شامبو','معلق','شربان','شربت','حجم','اقراصه'];
    var UNITW = /^(مجم|ملجم|مج|جم|مل|mg|ml|gm|g|iu|مليون|وحده|وحدة)$/;
    function nearFormWord(w) {
      if (FORMW.indexOf(w) >= 0) return true;
      for (var i = 0; i < FORMW.length; i++) {
        var f = FORMW[i];
        if (f.length === w.length) {
          var diff = 0;
          for (var k = 0; k < f.length; k++) if (f.charAt(k) !== w.charAt(k)) diff++;
          if (diff <= 1) return true;
        } else if (Math.abs(f.length - w.length) === 1) {
          if (f.indexOf(w) >= 0 || w.indexOf(f) >= 0) return true;
        }
      }
      return false;
    }
    var toks = n.replace(/[\s\d.,\/\-+%؟?()]+/g, ' ').trim().split(' ').filter(Boolean);
    /* V.361: وحدة وأرقام بس («جم 60») شظية سطر مش اسم صنف */
    if (toks.length && toks.every(function (w) { return UNITW.test(w); })) return 'مش اسم صنف';
    if (toks.length && toks.every(function (w) { return nearFormWord(w) || UNITW.test(w); })) return 'كلمة شكل بس';
    /* V.315: اسم مكوّن من وحدات وأرقام بس (زي «جم 60») = جزء سطر، مش صنف */
    var bare = n.replace(/(مجم|ملجم|مج|جم|مل|mg|ml|gm|g|iu)/gi, '').replace(/[\s\d.,\/\-+%]+/g, '');
    if (!bare) return 'مش اسم صنف';
    return '';
  }

  /* V.344: سطر فوتر/هيدر — تليفون، ساعة، تاريخ، «مواعيد العمل»، شركة/سوفت */
  var FOOTER_PAT = [
    /تليفون|تليفونات|فاكس|موبايل|واتس|هاتف/,
    /\d{1,2}\s*[:.]\s*\d{2}\s*[:.]\s*\d{2}/,
    /\d{1,2}\s*[:.]\s*\d{2}\s*(ص|م|صباح|مساء)/,
    /مواعيد\s*العمل|مواعيد العمل/,
    /شركة|شركه|سوفت|company|soft/i,
    /(السبت|الاحد|الأحد|الاثنين|الإثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|الجمعة)\s*\/?\s*\d{1,2}\s*\/\s*\d{1,2}/,
    /\d{1,2}\s*\/\s*\d{1,2}\s*(يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)/
  ];

  function footerReason(name) {
    var n = String(name || '').trim();
    if (!n) return '';
    for (var i = 0; i < FOOTER_PAT.length; i++) { if (FOOTER_PAT[i].test(n)) return 'نمط فوتر'; }
    if (/^[\s0-9+\-()\/.,]+$/.test(n) && n.replace(/[^0-9]/g, '').length >= 7) return 'أرقام تليفون';
    return '';
  }

  /* بيرجّع {rows, footer} — الصفوف اللي مش أصناف بتتشال ومعاها سببها */
  function splitFooterRows(rows) {
    var list = (rows || []).filter(function (r) { return r && r.length; });
    var pages = {};
    list.forEach(function (r) { if (r.page) pages[r.page] = 1; });
    var pageCount = Object.keys(pages).length || 1;
    var seen = {};
    list.forEach(function (r) {
      if (r[1] !== null && r[2] !== null) return;   /* فيه سعر أو خصم = مش فوتر */
      var k = normalize(String(r[0] || ''));
      if (!k) return;
      (seen[k] = seen[k] || { n: 0, rows: [] }).n++;
      seen[k].rows.push(r);
    });
    var out = [], footer = [];
    list.forEach(function (r) {
      if (r[1] !== null && r[2] !== null) { out.push(r); return; }
      var k = normalize(String(r[0] || ''));
      var why = footerReason(r[0]);
      if (!why && seen[k] && seen[k].n >= Math.max(2, Math.ceil(pageCount * 0.7))) why = 'بيتكرر في كل صفحة';
      if (why) {
        r.footer = why;
        /* V.361: السطر المتجاهل بيتحفظ ببياناته (سعر/خصم/مكان القصاصة)
           عشان «اعرضهم» يعرضه ويقدر يرجّعه صنف مراجعة */
        footer.push({
          name: r[0], why: why,
          discount: (r[1] === undefined ? null : r[1]),
          price: (r[2] === undefined ? null : r[2]),
          pg: r.page || null, bbox: r.bbox || null, cellX: r.cellX || null,
          category: ignoredCategoryOf(r[0], why)
        });
        return;
      }
      out.push(r);   /* من غير سعر/خصم بس شكله اسم دوا → يفضل مراجعة */
    });
    return { rows: out, footer: footer };
  }

  function dropJunkItems(items) {
    var out = [], dropped = 0;
    (items || []).forEach(function (it) {
      if (junkReason(it.name, it.price, it.discount)) { dropped++; return; }
      out.push(it);
    });
    return { items: out, dropped: dropped };
  }

  /* بيرجع جدول [اسم, خصم, سعر] بعناوين، جاهز لـ buildItems */
  function parsePdf(file, onStage) {
    return loadPdfJs().then(function (pdfjs) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          /* V.297: pdf.js بياخد الـbuffer لنفسه (detach) — بنحتفظ بنسخة لمسار فك الجلِفات */
          var rawCopy = null;
          try { rawCopy = fr.result.slice(0); } catch (e) { rawCopy = null; }
          var task = pdfjs.getDocument({ data: new Uint8Array(fr.result) });
          task.promise.then(function (doc) {
            var rows = [['الصنف', 'الخصم', 'السعر']];
            var blocks = null;
            var headLines = [];
            var pageNo = 0;
            function next() {
              if (pageNo >= doc.numPages) return Promise.resolve();
              pageNo++;
              if (onStage) onStage('بيقرا صفحة ' + pageNo + ' من ' + doc.numPages + '…');
              return doc.getPage(pageNo).then(function (page) {
                return page.getTextContent();
              }).then(function (tc) {
                var items = tc.items.map(function (i) {
                  return { str: i.str, x: i.transform[4], y: i.transform[5] };
                });
                if (pageNo === 1 && !headLines.length) headLines = topLines(items, 8);
                var res = pdfRowsFromItems(items, blocks);
                blocks = res.blocks;
                res.rows.forEach(function (r) { r.page = pageNo; rows.push(r); });
                return next();
              });
            }
            return next().then(function () {
              /* V.344: نشيل سطور الهيدر/الفوتر قبل أي حساب */
              var sp = splitFooterRows(rows);
              rows = sp.rows;
              /* V.297: مسار فك الجلِفات — بيستخدم بس لو طلع منه صفوف أكتر */
              return pdfGlyphPages(rawCopy || new ArrayBuffer(0)).then(function (pages) {
                var alt = null, altFooter = [];
                try {
                  var gr = pdfGlyphRows(pages);
                  var sp2 = splitFooterRows(gr.rows);
                  alt = sp2.rows; altFooter = sp2.footer;
                } catch (e) { alt = null; }
                resolve({ rows: rows, glyphRows: alt, footerRows: sp.footer, glyphFooter: altFooter, headLines: headLines, sheetName: 'PDF', sheetCount: doc.numPages });
              }).catch(function () {
                resolve({ rows: rows, footerRows: sp.footer, headLines: headLines, sheetName: 'PDF', sheetCount: doc.numPages });
              });
            });
          }, reject).catch(reject);
        };
        fr.onerror = function () { reject(new Error('مش قادر أقرا الملف من الجهاز')); };
        fr.readAsArrayBuffer(file);
      });
    });
  }

  /* V.338: بيقص صورة الصف من صفحته — بترجع مصفوفة بنفس ترتيب الأصناف */
  function renderCrops(file, items, onStage) {
    return loadPdfJs().then(function (pdfjs) {
      return new Promise(function (resolve) {
        var fr = new FileReader();
        fr.onload = function () {
          var task = pdfjs.getDocument({ data: new Uint8Array(fr.result) });
          task.promise.then(function (doc) {
            var byPage = {};
            (items || []).forEach(function (it) {
              if (!it.pg || !it.bbox) return;
              (byPage[it.pg] = byPage[it.pg] || []).push(it);
            });
            var pages = Object.keys(byPage).map(Number).sort(function (a, b) { return a - b; });
            var out = new Array((items || []).length);
            var idxOf = new Map();
            (items || []).forEach(function (it, i) { idxOf.set(it, i); });
            var pi = 0;
            var SCALE = 2.4;   /* V.361: قصاصة مكبّرة للبلوك بتاع الصف بس، بعرض الشاشة */
            function next() {
              if (pi >= pages.length) return Promise.resolve();
              var pno = pages[pi++];
              if (onStage) onStage('بيقص صورة صفحة ' + pno + '…');
              return doc.getPage(pno).then(function (page) {
                var vp = page.getViewport({ scale: SCALE });
                var cv = document.createElement('canvas');
                cv.width = Math.round(vp.width);
                cv.height = Math.round(vp.height);
                var ctx = cv.getContext('2d');
                return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                  byPage[pno].forEach(function (it) {
                    try {
                      var b = it.bbox;
                      var x0 = Math.max(0, b.x0 * SCALE);
                      var x1 = Math.min(cv.width, b.x1 * SCALE);
                      var yTop = Math.max(0, vp.height - (b.y + 7.5) * SCALE);
                      var h = Math.min(cv.height - yTop, 15 * SCALE);
                      var w = Math.max(1, x1 - x0);
                      var cc = document.createElement('canvas');
                      cc.width = Math.round(w);
                      cc.height = Math.round(h);
                      cc.getContext('2d').drawImage(cv, x0, yTop, w, h, 0, 0, cc.width, cc.height);
                      out[idxOf.get(it)] = cc.toDataURL('image/jpeg', 0.6);
                    } catch (e) {}
                  });
                  return next();
                });
              });
            }
            return next().then(function () { resolve(out); });
          }, function () { resolve([]); });
        };
        fr.onerror = function () { resolve([]); };
        fr.readAsArrayBuffer(file);
      });
    }).catch(function () { return []; });
  }

  /* V.339: بيقص خانات الأرقام اللي محتاجة تتقرا من الصفحة المرسومة نفسها */
  function renderCells(file, items, onStage) {
    return loadPdfJs().then(function (pdfjs) {
      return new Promise(function (resolve) {
        var fr = new FileReader();
        fr.onload = function () {
          var task = pdfjs.getDocument({ data: new Uint8Array(fr.result) });
          task.promise.then(function (doc) {
            var byPage = {};
            (items || []).forEach(function (it) {
              if (!it.pg || !it.cellX) return;
              (byPage[it.pg] = byPage[it.pg] || []).push(it);
            });
            var pages = Object.keys(byPage).map(Number).sort(function (a, b) { return a - b; });
            var out = new Array((items || []).length);
            var idxOf = new Map();
            (items || []).forEach(function (it, i) { idxOf.set(it, i); });
            var pi = 0, SCALE = 2;   /* V.353: كان 3 — رسم الصفحة أسرع بكتير والأرقام لسه واضحة للـOCR */
            function next() {
              if (pi >= pages.length) return Promise.resolve();
              var pno = pages[pi++];
              if (onStage) onStage('بيقرا أرقام صفحة ' + pno + '…');
              return doc.getPage(pno).then(function (page) {
                var vp = page.getViewport({ scale: SCALE });
                var cv = document.createElement('canvas');
                cv.width = Math.round(vp.width);
                cv.height = Math.round(vp.height);
                return page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function () {
                  byPage[pno].forEach(function (it) {
                    try {
                      var y = it.bbox.y;
                      var yTop = Math.max(0, vp.height - (y + 8) * SCALE);
                      var h = Math.min(cv.height - yTop, 15 * SCALE);
                      var res = {};
                      ['price', 'disc'].forEach(function (k) {
                        var xc = it.cellX[k];
                        if (xc === null || xc === undefined) return;
                        var x0 = Math.max(0, (xc - 22) * SCALE);
                        var x1 = Math.min(cv.width, (xc + 26) * SCALE);
                        var w = Math.max(1, x1 - x0);
                        var cc = document.createElement('canvas');
                        cc.width = Math.round(w); cc.height = Math.round(h);
                        cc.getContext('2d').drawImage(cv, x0, yTop, w, h, 0, 0, cc.width, cc.height);
                        res[k] = cc.toDataURL('image/png');
                      });
                      out[idxOf.get(it)] = res;
                    } catch (e) {}
                  });
                  return next();
                });
              });
            }
            return next().then(function () { resolve(out); });
          }, function () { resolve([]); });
        };
        fr.onerror = function () { resolve([]); };
        fr.readAsArrayBuffer(file);
      });
    }).catch(function () { return []; });
  }

  /* بيقرا الملف ويرجع { rows, meta } — rows جاهزة لـ buildItems */
  function readFile(file, onStage) {
    var fmt = detectFormat(file.name);
    if (!fmt) {
      return Promise.reject(new Error('صيغة الملف مش مدعومة. المسموح: xlsx · xls · csv · txt · json · pdf'));
    }
    onStage && onStage('بيقرا الملف…');

    if (fmt === 'pdf') return parsePdf(file, onStage);

    if (fmt === 'xlsx' || fmt === 'xls') {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          onStage && onStage('بيفك شيت Excel…');
          parseWorkbook(fr.result).then(resolve, reject);
        };
        fr.onerror = function () { reject(new Error('مش قادر أقرا الملف من الجهاز')); };
        fr.readAsArrayBuffer(file);
      });
    }

    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var text = String(fr.result || '');
        try {
          if (fmt === 'json') {
            var j = parseJSON(text);
            resolve({ rows: j.rows, warehouseName: j.warehouseName, sheetName: j.sheetName, sheetCount: 1 });
          } else {
            onStage && onStage('بيقرا الصفوف…');
            resolve({ rows: parseCSV(text), sheetName: 'CSV', sheetCount: 1 });
          }
        } catch (e) { reject(e); }
      };
      fr.onerror = function () { reject(new Error('مش قادر أقرا الملف من الجهاز')); };
      fr.readAsText(file, 'utf-8');
    });
  }

  /* بصمة المحتوى: نفس الأصناف بنفس الخصم والسعر = نفس الشيت */
  function contentHash(items) {
    var lines = items.map(function (it) {
      return normalize(it.name) + '|' + (it.discount === null ? '' : it.discount) + '|' + (it.price === null ? '' : it.price);
    }).sort();
    var text = lines.join('\n');
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        var bytes = new Uint8Array(buf);
        var hex = '';
        for (var i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
        return hex;
      });
    }
    // بديل بسيط لو المتصفح مش داعم
    var h = 5381;
    for (var i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return Promise.resolve('djb2-' + h.toString(16) + '-' + text.length);
  }

  /* ---------- فصل العربي عن اللاتيني (للقاموس اللي بيتعلم لوحده) ---------- */
  var AR_RANGE = /[\u0600-\u06FF]/;
  var LAT_RANGE = /[A-Za-z]/;

  function langParts(name) {
    var s = String(name || '');
    // بنقسّم على الفواصل القوية، وكل جزء بيتحسب للغة اللي كلامها أكتر فيه
    var segs = s.split(/[-–—|/\\]+/);
    var ar = [];
    var en = [];
    segs.forEach(function (seg) {
      var arW = (seg.match(/[\u0600-\u06FF]{2,}/g) || []).length;
      var enW = (seg.match(/[A-Za-z]{2,}/g) || []).length;
      if (arW > enW) ar.push(seg.replace(/[A-Za-z]+/g, ' '));
      else if (enW > arW) en.push(seg.replace(/[\u0600-\u06FF]+/g, ' '));
    });
    if (!ar.length && !en.length) {
      if (AR_RANGE.test(s)) ar.push(s);
      else if (LAT_RANGE.test(s)) en.push(s);
    }
    return { ar: ar.join(' ').trim(), en: en.join(' ').trim() };
  }

  /* ---------- مفتاح صوتي موحّد عربي/لاتيني ----------
     بيحوّل الاسم لسلسلة حروف ساكنة عشان «بروفين» و«Brufen» يطلعوا نفس المفتاح.
     ده اللي بيخلّي البحث بالعربي يلاقي أصناف مكتوبة بالإنجليزي والعكس. */
  var AR2LAT = {
    'ا': 'a', 'ب': 'b', 'ت': 't', 'ث': 't', 'ج': 'g', 'ح': 'h', 'خ': 'k',
    'د': 'd', 'ذ': 'z', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 's', 'ص': 's',
    'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': '', 'غ': 'g', 'ف': 'f', 'ق': 'k',
    'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w', 'ي': 'y',
    'ة': 'h', 'ى': 'a', 'ء': '', 'ئ': 'y', 'ؤ': 'w', 'أ': 'a', 'إ': 'a', 'آ': 'a',
    'پ': 'b', 'ڤ': 'f', 'چ': 'g', 'ژ': 'z', 'گ': 'k'
  };
  var LAT_FIX = { p: 'b', v: 'f', c: 'k', q: 'k', j: 'g', x: 'ks', z: 's', y: 'i', w: 'u' };

  function translitSkeleton(s) {
    return translitSoft(s).replace(/[aeiou]/g, '');
  }

  /* مفتاح صوتي موحّد للعربي والإنجليزي: بيسيب الحروف الساكنة بس.
     «باراسيتامول» => brstml و«paracetamol» => brstml (نفس المفتاح). */
  function translitPhon(s) {
    if (!s) return '';
    var t = String(s).toLowerCase();
    t = t.replace(/[\u0600-\u06FF]/g, function (ch) {
      return AR2LAT[ch] === undefined ? '' : AR2LAT[ch];
    });
    t = t.replace(/[^a-z]/g, '');
    t = t.replace(/ph/g, 'f').replace(/ch/g, 'k').replace(/sh/g, 's')
         .replace(/th/g, 't').replace(/kh/g, 'k').replace(/gh/g, 'g');
    t = t.replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k');
    t = t.replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
         .replace(/p/g, 'b').replace(/v/g, 'f').replace(/j/g, 'g')
         .replace(/y/g, 'i').replace(/w/g, 'u');
    t = t.replace(/(.)\1+/g, '$1');
    t = t.replace(/[aeiou]/g, '');
    return t.replace(/(.)\1+/g, '$1');
  }

  /* نسخة بتحتفظ بالحركات — بتستخدم عشان نضيّق المطابقة الصوتية */
  function translitSoft(s) {
    if (!s) return '';
    var t = String(s).toLowerCase();
    t = t.replace(/[\u0600-\u06FF]/g, function (ch) {
      return AR2LAT[ch] === undefined ? '' : AR2LAT[ch];
    });
    t = t.replace(/[^a-z]/g, '');
    t = t.replace(/[a-z]/g, function (ch) { return LAT_FIX[ch] || ch; });
    t = t.replace(/(.)\1+/g, '$1');
    return t;
  }

  /* أسماء شائعة مكتوبة عربي وإنجليزي — مطابقة مضمونة بدون تخمين صوتي */
  var ALIAS_PAIRS = [
    ['بروفين', 'brufen'], ['بنادول', 'panadol'], ['كتافاست', 'catafast'],
    ['كتافست', 'catafast'], ['اوجمنتين', 'augmentin'], ['فولتارين', 'voltaren'],
    ['كونجستال', 'congestal'], ['انتينال', 'antinal'], ['فلاجيل', 'flagyl'],
    ['اموكسيل', 'amoxil'], ['زيثروماكس', 'zithromax'], ['تافانيك', 'tavanic'],
    ['سيبروكسين', 'ciproxin'], ['نيكسيوم', 'nexium'], ['كونترولوك', 'controloc'],
    ['موتيليوم', 'motilium'], ['دوجماتيل', 'dogmatil'], ['كتافلام', 'cataflam'],
    ['بروفين فلو', 'brufen flu'], ['بانادول اكسترا', 'panadol extra'],
    ['كلاريتين', 'claritine'], ['زيرتك', 'zyrtec'], ['فنتولين', 'ventolin'],
    ['لوسك', 'losec'], ['انتودين', 'antodine'], ['سبازمو', 'spasmo'],
    ['ديكلوفين', 'diclofen'], ['سيفوتاكس', 'cefotax'], ['اموكسان', 'amoxan'],
    ['فورت', 'forte'], ['اكسترا', 'extra']
  ];
  var ALIAS_AR2EN = {};
  var ALIAS_EN2AR = {};
  ALIAS_PAIRS.forEach(function (p) {
    ALIAS_AR2EN[p[0]] = p[1];
    if (!ALIAS_EN2AR[p[1]]) ALIAS_EN2AR[p[1]] = p[0];
  });

  /* بدائل الكلمة: نفسها + المرادف في اللغة التانية */
  function aliasForms(word) {
    var w = normalize(word);
    if (!w) return [];
    var out = [];
    if (ALIAS_AR2EN[w]) out.push(ALIAS_AR2EN[w]);
    if (ALIAS_EN2AR[w]) out.push(ALIAS_EN2AR[w]);
    /* V.361: مفتاح بديل لا/الـ — شيت يكتب «لاسيكس» وشيت تاني «السيكس»
       لنفس الصنف، فالمفتاح البديل بيبدّل البادئة بس والاسم المعروض ثابت */
    if (/^[\u0600-\u06FF]+$/.test(w) && w.length >= 5) {
      if (w.indexOf('لا') === 0 && w.length - 2 >= 3) out.push('ال' + w.slice(2));
      else if (w.indexOf('ال') === 0 && w.length - 2 >= 3) out.push('لا' + w.slice(2));
    }
    return out;
  }

  /* مفتاح عربي: «بروفين 1 جم أقراص» → «بروفين1جماقراص» */
  function arKeyOf(name) {
    var p = langParts(stripPriceMark(name));   /* V.361: العلامة بره المفتاح */
    if (!AR_RANGE.test(p.ar)) return '';
    return normalize(p.ar).replace(/ /g, '');
  }

  /* مفتاح لاتيني: «Brufen 1g Tab» → «brufen1gtab» */
  function enKeyOf(name) {
    var p = langParts(stripPriceMark(name));   /* V.361: العلامة بره المفتاح */
    if (!LAT_RANGE.test(p.en)) return '';
    return normalize(p.en).replace(/ /g, '');
  }

  /* ---------- بصمة الصنف: العلامة + القوة + الشكل ---------- */
  /* تنضيف اسم الصنف للعرض والتجميع: رموز شاردة، غلطات حروف شايعة، ووحدات الجرعة */
  var WORD_FIX = {
    'قراص': 'قرص', 'اقراصه': 'اقراص', 'اقراص': 'اقراص',
    'كبسوله': 'كبسول', 'كبسولات': 'كبسول',
    'ملجم': 'مجم', 'ملليجرام': 'مجم', 'مليجرام': 'مجم', 'ميلليجرام': 'مجم',
    'مج': 'مجم',
    'مجم': 'مجم', 'mg': 'مجم',
    'جرام': 'جم', 'جم': 'جم', 'gm': 'جم', 'غم': 'جم', 'غرام': 'جم',
    'مللي': 'مل', 'ملي': 'مل', 'مل': 'مل', 'ml': 'مل',
    'امبول': 'امبول', 'فيال': 'فيال',
    'قطرة': 'قطرة', 'قطره': 'قطرة'
  };
  function canonName(s) {
    if (s === null || s === undefined) return '';
    var t = String(s);
    t = t.replace(/[\u064B-\u0652\u0670\u0640]/g, '');       // تشكيل وتطويل
    t = t.replace(/[\u0660-\u0669]/g, function (d) { return String(AR_DIGITS.indexOf(d)); });
    t = t.replace(/[\u06F0-\u06F9]/g, function (d) { return String(FA_DIGITS.indexOf(d)); });
    /* V.349: فاصلة عشرية («0,5» / «0٫5») وعبوة مضروبة («2×10» / «2*10»)
       كانوا بيتمسحوا فيتقرا الرقم اتنين ويفصل الصف */
    t = t.replace(/([0-9])[,٫]([0-9])/g, '$1.$2');
    t = t.replace(/([0-9]+)\s*[×*]\s*([0-9]+)/g, '$1x$2');
    /* V.349: وحدة ملزوقة في الرقم بصيغة تانية («15غم» / «30جرام» / «100ملي») */
    t = t.replace(/([0-9]+(?:\.[0-9]+)?)(?:غم|غرام|جرام)(?=\s|$)/g, '$1 جم');
    t = t.replace(/([0-9]+(?:\.[0-9]+)?)(?:مللي|ملي)(?=\s|$)/g, '$1 مل');
    t = t.replace(/[\*\u066D\u2022\u00B7\u25C6\u25CF\u25A0#]+/g, ' '); // نجوم ورموز شاردة
    t = t.replace(/[\u060C\u061B;,]+/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    t = t.replace(/^[\-\u2013\u2014\s]+|[\-\u2013\u2014\s]+$/g, '');
    var words = t.split(' ').map(function (w) {
      var low = w.toLowerCase();
      return WORD_FIX[low] || WORD_FIX[w] || w;
    });
    return words.join(' ').replace(/\s+/g, ' ').trim();
  }

  var FORM_MAP = {
    'اقراص': 'tab', 'قرص': 'tab', 'tab': 'tab', 'tabs': 'tab', 'tablet': 'tab',
    'كبسول': 'cap', 'cap': 'cap', 'caps': 'cap', 'capsule': 'cap',
    'شراب': 'syr', 'syr': 'syr', 'syrup': 'syr',
    'لبوس': 'supp', 'supp': 'supp', 'suppository': 'supp',
    'امبول': 'amp', 'amp': 'amp', 'ampoule': 'amp',
    'فيال': 'vial', 'vial': 'vial',
    'قطره': 'drop', 'drop': 'drop', 'drops': 'drop',
    'مرهم': 'oint', 'oint': 'oint', 'ointment': 'oint',
    'كريم': 'cream', 'cream': 'cream',
    'جل': 'gel', 'gel': 'gel',
    'فوار': 'eff', 'eff': 'eff',
    'بخاخ': 'spray', 'spray': 'spray',
    'محلول': 'sol', 'solution': 'sol', 'sol': 'sol',
    'لبوسه': 'supp',
    /* V.342: صيغ واختصارات شايعة في شيتات المخازن كانت ناقصة فبتفصل الصف */
    'تاب': 'tab', 'tablets': 'tab', 'نقط': 'drop',
    'امبولات': 'amp', 'فيالات': 'vial', 'بخاخه': 'spray',
    'شرابات': 'syr', 'كريمات': 'cream', 'مراهم': 'oint', 'لبوسات': 'supp',
    /* اختصارات شايعة في شيتات المخازن */
    'ق': 'tab', 'قر': 'tab', 'اقر': 'tab', 'ت': 'tab',
    'ك': 'cap', 'كب': 'cap',
    'ش': 'syr', 'شر': 'syr',
    'امب': 'amp', 'امبوله': 'amp',
    'لب': 'supp',
    'قط': 'drop',
    'م': 'oint', 'مر': 'oint',
    'كري': 'cream', 'كر': 'cream',
    'فواره': 'eff', 'اكياس': 'eff', 'كيس': 'eff',
    /* V.349: أشكال كانت مش معروفة فحجمها يتقرا تركيز ويفصل الصف،
       أو الشكل المتعارض ما يفرّقش (تحاميل قصاد اقراص) */
    'تحاميل': 'supp', 'تحميله': 'supp', 'اقماع': 'supp', 'أقماع': 'supp', 'اقماعة': 'supp', 'قمع': 'supp',
    'ساشيت': 'eff', 'ساشيه': 'eff', 'sachet': 'eff',
    'بودره': 'powder', 'بودرة': 'powder', 'مسحوق': 'powder', 'powder': 'powder',
    'غسول': 'wash', 'wash': 'wash',
    'مضمضه': 'mouthwash', 'مضمضة': 'mouthwash', 'mouthwash': 'mouthwash',
    'حقن': 'amp', 'حقنه': 'amp', 'حقنة': 'amp',
    'لوشن': 'lotion', 'لوسيون': 'lotion', 'lotion': 'lotion',
    'شامبو': 'shampoo', 'shampoo': 'shampoo',
    /* V.357: صيغ كتابة حقيقية من شيتات دلة/آسيا كانت مش معروفة فحجمها
       بالجرام اتقرا تركيز وفصل الصف («ثرومبكس جيل» قصاد «40 جم جيل»،
       «ناترى صابون» قصاد «100 جرام صابون»)، أو الشكل المتعارض ما فرّقش
       («يونيفرسال اسبراى» قصاد «يونيفرسال جيل»، «اوركس سبراي» قصاد معجون) */
    'جيل': 'gel',
    'سبراي': 'spray', 'سبراى': 'spray', 'اسبراي': 'spray', 'اسبراى': 'spray',
    'صابون': 'soap', 'صابونه': 'soap', 'صابونة': 'soap', 'soap': 'soap',
    'معجون': 'paste', 'paste': 'paste',
    /* V.357: «معلق» و«كبسوله» صيغ آسيا — من غيرهم زيثروكان المعلق كان
       مرشح دمج غامض لأقراص/كبسولات زيثروكان فمنع الدمج الصح */
    'معلق': 'susp', 'susp': 'susp', 'كبسوله': 'cap', 'كبسولة': 'cap',
    /* V.360: أشكال كانت مش معروفة فالشكل المتعارض ما فرّقش الصف
       (سيرم قصاد ليب بالم قصاد رول اون تحت نفس العلامة القصيرة،
       وبلسم/زيت/اسبري بصيغ كتابة الشيتات) */
    'سيرم': 'serum', 'سيروم': 'serum', 'serum': 'serum',
    'بالم': 'balm', 'balm': 'balm',
    'رول': 'roll', 'roll': 'roll',
    'بلسم': 'balsam', 'زيت': 'oil', 'oil': 'oil',
    'اسبري': 'spray', 'اسبرى': 'spray',
    'قلم': 'pen', 'اقلام': 'pen', 'بالقلم': 'pen', 'خرطوشه': 'cart', 'خرطوشة': 'cart', 'خراطيش': 'cart', 'برطمان': 'jar',
    /* مرحلة بانادول (1): «شريط» شكل أقراص (العبوة بالشريط)، و«استنشاق»
       من عيلة الفوار/الأكياس — من غيرهم الشكل كان فاضي فالصف بيتفتت.
       «فوار» نفسه معروف أصلاً فوق ('eff'). */
    'شريط': 'tab', 'شرايط': 'tab', 'استنشاق': 'eff'
  };

  /* شكل الصنف من كلمة ممكن يكون ملزوق فيها رقم: «30قرص» أو «10كيس».
     V.342: الاختصار حرف واحد («ق» قرص، «ك» كبسول) مايتاخدش شكل إلا في مكان
     العبوة بعد رقم («20 ق») — «فيتامين ك» الحرف فيها اسم مش شكل. */
  function formOfToken(tok, prevTok) {
    if (!tok) return '';
    if (FORM_MAP[tok]) {
      if (String(tok).length === 1 && !/[0-9]/.test(String(prevTok || ''))) return '';
      return FORM_MAP[tok];
    }
    var stripped = String(tok).replace(/[0-9٠-٩.]+/g, '');
    if (stripped && stripped !== tok && FORM_MAP[stripped]) return FORM_MAP[stripped];
    /* كلمة ملزوقة في آخرها الشكل: «30قرص» / «10كيس» */
    var m = String(tok).match(/[0-9٠-٩.]+([\u0600-\u06FFA-Za-z]+)$/);
    if (m && FORM_MAP[m[1]]) return FORM_MAP[m[1]];
    return '';
  }

  function unitNorm(u) {
    if (!u) return '';
    var x = String(u).toLowerCase();
    if (x === 'جم' || x === 'g' || x === 'gm' || x === 'جرام') return 'g';
    if (x === 'مجم' || x === 'mg') return 'mg';
    if (x === 'مل' || x === 'ml') return 'ml';
    if (x === 'mcg' || x === 'ميكروجرام') return 'mcg';
    return x;
  }

  /* كل الأرقام مع وحداتها، كأرقام كاملة: "1 جم 10 أقراص" => 1g+10 */
  function numbersSignature(norm) {
    var out = [];
    /* V.349: الوحدة لازم تخلص عند حد كلمة — «مليون» مش «مل» و«gel» مش جرام */
    var re = /([0-9]+(?:[.][0-9]+)?)(?:\s*(mg|mcg|ml|gm|g|جم|مجم|مل|iu)(?![A-Za-z\u0600-\u06FF]))?/g;
    var m;
    while ((m = re.exec(norm)) !== null) {
      var num = parseFloat(m[1]);
      if (!isFinite(num)) continue;
      out.push(String(num) + unitNorm(m[2] || ''));
    }
    var uniq = {};
    out.forEach(function (x) { uniq[x] = 1; });
    return Object.keys(uniq).sort().join('+');
  }

  /* بصمة الصنف: العلامة + الشكل + كل الأرقام.
     الشكل لازم يكون واحد واضح، وإلا بيرجع فاضي (يعني ممنوع الدمج بالبصمة). */
  function signatureOf(name) {
    var norm = normalize(canonName(stripPriceMark(name)));   /* V.361 */
    if (!norm) return { core: '', brand: '', form: '', nums: '', forms: [] };
    var tokens = norm.split(' ').filter(function (t) { return t.length > 0; });
    // «قلب الاسم» = كل الكلمات اللي قبل أول رقم أو أول شكل
    // (بروفين فورت 1g أقراص => «بروفين فورت»، مش «بروفين» بس)
    var coreWords = [];
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (/[0-9]/.test(t)) {
        /* V.338: رقم ملزوق في الاسم («ابكسيدون2مجم») كان بيمسح الاسم الأساسي كله */
        var lead = t.replace(/[0-9].*$/, '');
        if (lead.length >= 2) coreWords.push(lead);
        break;
      }
      if (formOfToken(t, tokens[i - 1])) break;
      /* V.342: حرف واحد بعد الاسم جزء من الاسم («فيتامين ك» غير «فيتامين د») */
      if (t.length >= 2 || (t.length === 1 && coreWords.length)) coreWords.push(t);
      if (coreWords.length >= 4) break;
    }
    var core = coreWords.join(' ');
    var forms = {};
    tokens.forEach(function (t, ti) {
      var f = formOfToken(t, tokens[ti - 1]);
      if (f) forms[f] = 1;
    });
    var formKeys = Object.keys(forms);
    var form = formKeys.length === 1 ? formKeys[0] : '';
    return { core: core, brand: coreWords[0] || '', form: form, nums: numbersSignature(norm), forms: formKeys };
  }

  /* ===== V.289: التركيز والشكل والعبوة من اسم الصنف ===== */
  var UNIT_MAP = {
    'مجم': 'mg', 'ملجم': 'mg', 'مج': 'mg', 'mg': 'mg',
    'ميكروجرام': 'mcg', 'mcg': 'mcg',
    'جم': 'g', 'جرام': 'g', 'غم': 'g', 'غرام': 'g', 'g': 'g', 'gm': 'g',
    'مل': 'ml', 'ملي': 'ml', 'مللي': 'ml', 'ml': 'ml',
    'iu': 'iu', 'وحده': 'iu', 'وحدة': 'iu', 'مليون': 'mu'
  };

  /* V.338: استخراج التركيز بقوة أكبر — بيدوّر على «رقم + وحدة» جوه النص كله،
     مش لازم الرقم يبدأ التوكن (الشيتات بتكتب «بروفين400مجم» ملزوق)، وبيفهم التركيب 80/10 والكسر 1/2. */
  var UNIT_ALTS = 'مجم|ملجم|مج|ميكروجرام|mcg|جرام|غرام|جم|غم|gm|g|مللي|ملي|مل|ml|iu|وحده|وحدة|مليون';
  /* V.349: حد كلمة بعد الوحدة — «1.2 مليون» مش «1.2 مل» */
  var CONC_RE = new RegExp('([0-9]+(?:\\.[0-9]+)?)(?:\\s*\\/\\s*([0-9]+(?:\\.[0-9]+)?))?\\s*(' + UNIT_ALTS + ')(?![A-Za-z\\u0600-\\u06FF])', 'g');

  function round3(v) { return Math.round(v * 1000) / 1000; }

  function attrsOf(name) {
    var raw = canonName(stripPriceMark(name));   /* V.361: العلامة بره المطابقة */
    /* V.343: النقطة العشرية («50.0 مجم») كانت بتتمسح في normalize فيتقرا التركيز 0 */
    var norm = normalize(raw.replace(/([0-9])\.([0-9])/g, '$1ع$2'))
      .replace(/([0-9])ع([0-9])/g, '$1.$2');
    if (!norm) return { conc: '', concG: false, form: '', forms: [], pack: '' };
    var concs = [];
    var concG = false;
    var usedNums = {};
    var pm = String(raw).replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .match(/([0-9]+(?:\.[0-9]+)?)\s*%/g) || [];
    pm.forEach(function (x) {
      var v = parseFloat(String(x).replace('%', '').trim());
      if (isFinite(v)) concs.push(String(v) + '%');
    });
    /* V.342: شظية في أول الاسم («4 مجم- 100 مل - 25 - اتوموكس 25 مجم») مالهاش علاقة بالتركيز —
       بنبدأ العدّ من أول كلمة اسم حقيقية، ونسيب المقدمة. */
    var scan = norm;
    var toks0 = norm.split(' ');
    var cut = 0;
    for (var ti0 = 0; ti0 < toks0.length; ti0++) {
      var w0 = toks0[ti0].replace(/[^\p{L}]/gu, '');
      if (w0.length >= 4 && !UNIT_MAP[toks0[ti0]] && !formOfToken(toks0[ti0]) && !/^(مجم|ملجم|مج|جم|مل|قرص|اقراص|شريط|كيس|كبسول|امبول|فيال|لبوس|نقط|قطره|كريم|مرهم|شراب|فوار|محلول)$/.test(w0)) { cut = ti0; break; }
    }
    if (cut > 0) {
      var head = toks0.slice(0, cut).join(' ');
      /* V.349: تركيز واحد قبل الاسم («50 مجم كتافلام») حقيقي؛ الشظية أرقام كتير */
      if ((head.match(/[0-9]+(?:\.[0-9]+)?/g) || []).length >= 2) scan = toks0.slice(cut).join(' ');
    }
    var m;
    CONC_RE.lastIndex = 0;
    while ((m = CONC_RE.exec(scan))) {
      var a = parseFloat(m[1]);
      var b = (m[2] !== undefined && m[2] !== '') ? parseFloat(m[2]) : null;
      var u = UNIT_MAP[m[3]] || '';
      if (u === 'g') concG = true;
      usedNums[a] = 1; if (b !== null) usedNums[b] = 1;
      if (!u) continue;
      var conv = function (v) { return u === 'g' ? v * 1000 : (u === 'mu' ? v * 1000000 : v); };
      var uu = u === 'g' ? 'mg' : (u === 'mu' ? 'iu' : u);
      if (b === null) {
        concs.push(String(round3(conv(a))) + uu);
      } else if (a < b && a === 1) {
        concs.push(String(round3(conv(a) / b)) + uu);   /* 1/2 مجم = نص مجم */
      } else {
        concs.push(String(round3(conv(a))) + '/' + String(round3(conv(b))) + uu);
      }
    }
    var toks = norm.split(' ').filter(function (t) { return !!t; });
    var pack = '';
    var forms = {};
    var rest = (scan.match(/[0-9]+(?:[.][0-9]+)?/g) || []).map(parseFloat);   /* V.343: أرقام الشظية مش عبوة */
    for (var r = 0; r < rest.length; r++) {
      if (!isFinite(rest[r]) || usedNums[rest[r]]) continue;
      pack = String(rest[r]);
      break;
    }
    toks.forEach(function (x, xi) { var f = formOfToken(x, toks[xi - 1]); if (f) forms[f] = 1; });
    var fk = Object.keys(forms);
    if (concs.length > 2) concs = concs.slice(0, 2);
    return { conc: concs.join('/'), concG: concG, form: fk.length === 1 ? fk[0] : '', forms: fk, pack: pack };
  }
  function formSame(a, b) {
    var A = attrsOf(a).forms || [];
    var B = attrsOf(b).forms || [];
    if (!A.length || !B.length) return true;
    for (var i = 0; i < A.length; i++) { if (B.indexOf(A[i]) >= 0) return true; }
    return false;
  }

  /* V.338: التركيز يطابق لو كل مكوّن في السؤال موجود في الصنف (مش العكس) */
  function concVals(conc) {
    return String(conc || '').split('/').map(function (x) {
      return String(x).replace(/[^0-9.]/g, '');
    }).filter(function (x) { return x !== ''; });
  }

  function concSame(a, b) {
    var A = concVals(attrsOf(a).conc);
    var B = concVals(attrsOf(b).conc);
    if (A.length && B.length) {
      for (var i = 0; i < A.length; i++) { if (B.indexOf(A[i]) < 0) return false; }
      return true;
    }
    if (A.length) return true;   /* الصنف ناقص التركيز = مش معروف، مش مختلف */
    if (!B.length) return true;
    /* السؤال فيه رقم من غير وحدة («بروفين 400») والصنف تركيزه مكتوب بوحدة:
       الرقم ده تركيز مقصود، فلازم يطابق تركيز الصنف (أو يكون عدد العبوة
       المذكور في اسم الصنف، أو 1 = 1 جم = 1000 مجم). غير كده تركيز مختلف. */
    var bare = (normalize(canonName(a)).match(/[0-9]+(?:[.][0-9]+)?/g) || []).map(Number);
    if (!bare.length) return true;
    var bNums = (normalize(canonName(b)).match(/[0-9]+(?:[.][0-9]+)?/g) || []).map(Number);
    for (var j = 0; j < bare.length; j++) {
      var x = bare[j];
      if (B.indexOf(String(x)) >= 0) continue;
      if (B.indexOf(String(x * 1000)) >= 0) continue;
      if (bNums.indexOf(x) >= 0) continue;
      return false;
    }
    return true;
  }

  /* V.338: هيكل الحروف — بيشيل حروف العلة والتكرار عشان البحث يسامح «ابكسدون» و«ابيكسيدون» */
  function skeletonOf(s) {
    var t = normalize(stripPriceMark(s)).replace(/[^\p{L}\s]/gu, ' ');   /* V.361 */
    var out = [];
    t.split(/\s+/).forEach(function (w) {
      if (!w) return;
      var k = w.replace(/[اأإآوىيئؤهةھ]/g, '').replace(/(.)\1+/g, '$1');
      if (k) out.push(k);
    });
    return out.join(' ');
  }

  window.WHParse = {
    READER_VER: READER_VER,
    rawDecimalText: rawDecimalText,
    flipRawText: flipRawText,
    flipCandidateOf: flipCandidateOf,
    ambiguousCandidateOf: ambiguousCandidateOf,
    columnFlipStats: columnFlipStats,
    flipPlanOf: flipPlanOf,
    splitFooterRows: splitFooterRows,
    footerReason: footerReason,
    pickValue: pickValue,
    canonName: canonName,
    detectWhName: detectWhName,
    nameFromGrid: nameFromGrid,
    nameFromLines: nameFromLines,
    normWhText: normWhText,
    attrsOf: attrsOf,
    concSame: concSame,
    formSame: formSame,
    signatureOf: signatureOf,
    langParts: langParts,
    arKeyOf: arKeyOf,
    enKeyOf: enKeyOf,
    normalize: normalize,
    skeletonOf: skeletonOf,
    concVals: concVals,
    translitSkeleton: translitSkeleton,
    translitSoft: translitSoft,
    translitPhon: translitPhon,
    pdfRowsFromItems: pdfRowsFromItems,
    pdfGlyphPages: pdfGlyphPages,
    renderCrops: renderCrops,
    renderCells: renderCells,
    junkReason: junkReason,
    priceMarkOf: priceMarkOf,
    stripPriceMark: stripPriceMark,
    ignoredCategoryOf: ignoredCategoryOf,
    dropJunkItems: dropJunkItems,
    pdfGlyphRows: pdfGlyphRows,
    aliasForms: aliasForms,
    searchKeys: searchKeys,
    toNumber: toNumber,
    isBadNumberText: isBadNumberText,
    toDiscount: toDiscount,
    compoundDiscount: compoundDiscount,
    buildItems: buildItems,
    parseCSV: parseCSV,
    parseJSON: parseJSON,
    detectFormat: detectFormat,
    readFile: readFile,
    contentHash: contentHash,
    loadXLSX: loadXLSX,
    parsePdf: parsePdf
  };
})();
