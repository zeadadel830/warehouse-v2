// بيعمي كود الموقع جوه الـAPK (الأسماء والسلاسل النصية) عشان الكود ميتقريش بسهولة
import fs from 'fs';
import path from 'path';
import JavaScriptObfuscator from 'javascript-obfuscator';

const dir = process.argv[2] || 'www';
const files = ['app.js', 'db.js', 'parse.js', 'sync.js', 'lic.js', 'native-update.js'];
const opts = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.8,
  rotateStringArray: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  selfDefending: false,
  disableConsoleOutput: false,
  target: 'browser',
  sourceMap: false
};

for (const f of files) {
  const p = path.join(dir, f);
  if (!fs.existsSync(p)) continue;
  const src = fs.readFileSync(p, 'utf8');
  const out = JavaScriptObfuscator.obfuscate(src, opts).getObfuscatedCode();
  fs.writeFileSync(p, out);
  console.log(f, src.length, '->', out.length);
}
