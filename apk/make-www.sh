#!/usr/bin/env bash
# يبني مجلد www من ريبو الموقع + مكتبات محلية، عشان الـAPK يشتغل أوفلاين
set -euo pipefail
REPO="${1:-https://github.com/zeadadel830/warehouse-v2}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; V="$TMP/vendor"; mkdir -p "$V"
if [ -d "$REPO" ]; then
  cp -r "$REPO" "$TMP/site"            # مجلد محلي (مثلاً نفس الـcheckout في Actions)
else
  git clone --depth 1 "$REPO" "$TMP/site"
fi

curl -sSL -o "$V/xlsx.full.min.js"      https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js
curl -sSL -o "$V/pdf.min.js"            https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js
curl -sSL -o "$V/pdf.worker.min.js"     https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js
for f in app auth firestore; do
  curl -sSL -o "$V/firebase-$f-compat.js" "https://www.gstatic.com/firebasejs/10.12.2/firebase-$f-compat.js"
done
curl -sSL -o "$V/tesseract.min.js"      https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js
curl -sSL -o "$V/worker.min.js"         https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/worker.min.js
curl -sSL -o "$V/core.tgz" "$(curl -sS https://registry.npmjs.org/tesseract.js-core | python3 -c "import json,sys;print(json.load(sys.stdin)['versions']['5.1.1']['dist']['tarball'])")"
mkdir -p "$TMP/core" && tar xzf "$V/core.tgz" -C "$TMP/core"
for l in ara eng; do
  curl -sSL -o "$V/$l.tgz" "$(curl -sS https://registry.npmjs.org/@tesseract.js-data/$l | python3 -c "import json,sys;print(json.load(sys.stdin)['versions']['1.0.0']['dist']['tarball'])")"
  mkdir -p "$TMP/lang_$l" && tar xzf "$V/$l.tgz" -C "$TMP/lang_$l"
done

rm -rf "$HERE/www"; mkdir -p "$HERE/www/vendor/"{pdfjs,xlsx,firebase,tesseract/core,tesseract/lang}
cp "$TMP/site"/{app.js,db.js,parse.js,sync.js,styles.css,version.json} "$HERE/www/"
cp "$V/xlsx.full.min.js" "$HERE/www/vendor/xlsx/"
cp "$V/pdf.min.js" "$V/pdf.worker.min.js" "$HERE/www/vendor/pdfjs/"
cp "$V"/firebase-*-compat.js "$HERE/www/vendor/firebase/"
cp "$V/tesseract.min.js" "$HERE/www/vendor/tesseract/"
cp "$TMP/core/package/tesseract-core-simd-lstm.wasm.js" "$HERE/www/vendor/tesseract/core/"
# gz bytes under the plain name: aapt2 unpacks .gz assets and would rename them
cp "$TMP/lang_ara/package/4.0.0_best_int/ara.traineddata.gz" "$HERE/www/vendor/tesseract/lang/ara.traineddata"
cp "$TMP/lang_eng/package/4.0.0_best_int/eng.traineddata.gz" "$HERE/www/vendor/tesseract/lang/eng.traineddata"
cp "$V/worker.min.js" "$HERE/www/vendor/tesseract/worker.min.js"

cat > "$HERE/www/vendor/pdfjs/worker-setup.js" <<'EOF'
(function () {
  if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = location.origin + '/vendor/pdfjs/pdf.worker.min.js';
  }
})();
EOF
cat > "$HERE/www/vendor/ocr-boot.js" <<'EOF'
(function () {
  var base = location.origin + '/vendor/tesseract/';
  var loading = null;
  function load() {
    if (!loading) {
      loading = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = base + 'tesseract.min.js';
        s.onload = function () {
          var T = window.Tesseract;
          if (!T || !T.recognize) { reject(new Error('engine not loaded')); return; }
          var real = T.recognize.bind(T);
          T.recognize = function (img, langs, opts) {
            var o = {};
            for (var k in (opts || {})) { o[k] = opts[k]; }
            o.workerPath = base + 'worker.min.js';
            o.corePath = base + 'core';
            o.langPath = base + 'lang';
            return real(img, langs, o);
          };
          resolve(T);
        };
        s.onerror = function () { reject(new Error('engine not loaded')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }
  window.Tesseract = {
    recognize: function (img, langs, opts) {
      return load().then(function (T) { return T.recognize(img, langs, opts); });
    }
  };
})();
EOF
python3 - "$HERE/www" <<'PY'
import sys
w = sys.argv[1]
p = w + '/vendor/tesseract/worker.min.js'
s = open(p, encoding='utf8').read()
old = '.concat(w?".gz":"")'
assert s.count(old) == 2
open(p, 'w', encoding='utf8').write(s.replace(old, ''))
PY
cp "$(dirname "$0")/www-extra/lic.js" "$HERE/www/lic.js"
cp "$(dirname "$0")/www-extra/native-update.js" "$HERE/www/native-update.js"

# index.html: نفس الماركب، مصادر سكربتات محلية
python3 - "$TMP/site/index.html" "$HERE/www/index.html" <<'PY'
import sys
src = open(sys.argv[1], encoding='utf8').read()
s = src.replace('<link rel="stylesheet" href="styles.css?v=68" />',
  '<link rel="stylesheet" href="styles.css?v=68" />\n'
  '<script src="vendor/pdfjs/pdf.min.js"></script>\n'
  '<script src="vendor/pdfjs/worker-setup.js"></script>\n'
  '<script src="vendor/xlsx/xlsx.full.min.js"></script>\n'
  '<script src="vendor/ocr-boot.js"></script>')
for f in ['app', 'auth', 'firestore']:
    s = s.replace('<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-%s-compat.js"></script>' % f,
                  '<script src="vendor/firebase/firebase-%s-compat.js"></script>' % f)
import re as _re
if 'lic.js' not in s:
    s = _re.sub(r'(<script src="parse\.js[^"]*"></script>)',
                '<script src="lic.js"></script>\n<script src="native-update.js"></script>\n\\1', s, count=1)
assert 'gstatic' not in s and 'jsdelivr' not in s
open(sys.argv[2], 'w', encoding='utf8').write(s)
PY
echo "www ready: $HERE/www"
