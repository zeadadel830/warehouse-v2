# Warehouse Discounts - Android APK project

Static site wrapped with Capacitor 6 (Android WebView). Site files are bundled inside the APK
(assets/public) and served from https://localhost, so the app runs with no internet.

## Build (GitHub Actions)
Workflow: `.github/workflows/android.yml`. Add repo secrets:
- `KEYSTORE_BASE64`: `base64 -w0 android/keystore/release.keystore`
- `KEYSTORE_PASSWORD`: the password in `android/keystore.properties`

## Build (local, JDK 17 + Android SDK 34)
    npm install
    bash tools/make-www.sh https://github.com/zeadadel830/warehouse-v2
    npx cap sync android
    cd android && ./gradlew assembleRelease
APK: `android/app/build/outputs/apk/release/app-release.apk`

## What changed vs the website
- `app.js`, `db.js`, `parse.js`, `sync.js`, `styles.css` are byte-identical to the repo.
- `index.html`: only the <script> sources - the CDN copies (firebase, pdf.js, SheetJS, tesseract.js)
  are replaced by local copies under `vendor/` so nothing is downloaded at runtime.
- `vendor/pdfjs/worker-setup.js` and `vendor/ocr-boot.js` point pdf.js and tesseract.js at those
  local files (worker + wasm core + ara/eng traineddata).
- `MainActivity.java`: hardware back button returns to the home screen, and exits from home.
- Sync is still button-only, exactly like V.172.

## Obfuscation
`node tools/obfuscate.mjs www` runs javascript-obfuscator (hex identifiers, base64 string array,
rotation) on app.js, db.js, parse.js, sync.js, lic.js, native-update.js. Vendor libraries are left
untouched. The obfuscated bundle was re-tested end to end (upload -> parse -> review -> save) and
behaves the same as the plain one. Obfuscation raises the effort for a copier; it is not a lock -
any APK can still be decompiled, patched and re-signed by its owner.

## License gate (off by default)
`www/lic.js` (source in `tools/www-extra/lic.js`) blocks the UI until a license key is entered.
Enable it by setting, before lic.js runs (a small inline <script> in index.html or in the build):

    window.__LICENSE__ = { endpoint: 'https://.../license.json', graceDays: 30, appId: 'warehouse' };

`endpoint` can be either
 - a server returning `{"ok":true}` / `{"ok":false,"msg":"..."}` for `?key=...&app=warehouse`, or
 - a static JSON file with `{"hashes":["<sha256 of key>", ...]}` (keys are never published in clear).
The key is cached on the device and re-checked only after `graceDays` of offline use.

## In-app update button
The ⟳ button checks `update.json` next to the site (default
https://zeadadel830.github.io/warehouse-v2/update.json), compares with the installed versionName, then
downloads the APK with DownloadManager and opens the system installer (asks for the "install unknown
apps" permission first). Manifest contract:

    { "version": "2.19.0", "apkUrl": "https://.../warehouse-discounts-2.19.0.apk" }

Without update.json the button just says there is no update.
