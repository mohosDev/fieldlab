#!/usr/bin/env node
// Build the simulator, encrypt it, obfuscate the loader, and assemble desktop/build/ ready for
// electron-builder. Run from the project root:  node desktop/pack.mjs
import { execSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import url from 'url';
import JavaScriptObfuscator from 'javascript-obfuscator';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SRC = path.join(HERE, 'src');
const DIST = path.join(ROOT, 'dist-dev');
const BUILD = path.join(HERE, 'build');

const log = (m) => console.log(`\x1b[36m›\x1b[0m ${m}`);

// 1) Fresh offline build of the renderer (keeps bundled fonts — no CDN, works with no internet).
log('بناء المحاكي (نسخة أوفلاين بالخطوط)…');
execSync('npm run build:dev', { cwd: ROOT, stdio: 'inherit' });

// 2) Collect every built file.
function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}
const files = walk(DIST);
log(`${files.length} ملف جاهز للتشفير.`);

// 3) AES-256-GCM encrypt each file into one container (payload.bin + manifest.json).
const key = crypto.randomBytes(32);
const chunks = [];
const manifest = {};
let offset = 0;
for (const rel of files) {
  const data = fs.readFileSync(path.join(DIST, rel));
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(data), c.final()]);
  const tag = c.getAuthTag();
  manifest[rel] = { iv: iv.toString('hex'), tag: tag.toString('hex'), off: offset, len: enc.length };
  chunks.push(enc); offset += enc.length;
}
const payload = Buffer.concat(chunks);

// 4) Assemble build/ and obfuscate the loader (main/preload/codec + the content key).
fs.rmSync(BUILD, { recursive: true, force: true });
fs.mkdirSync(BUILD, { recursive: true });
fs.writeFileSync(path.join(BUILD, 'payload.bin'), payload);
fs.writeFileSync(path.join(BUILD, 'manifest.json'), JSON.stringify(manifest));
fs.copyFileSync(path.join(SRC, 'config.json'), path.join(BUILD, 'config.json'));
fs.copyFileSync(path.join(SRC, 'activation.html'), path.join(BUILD, 'activation.html'));

const obfuscate = (code, strong) => JavaScriptObfuscator.obfuscate(code, {
  compact: true, target: 'node',
  stringArray: true, stringArrayThreshold: 1, stringArrayEncoding: strong ? ['rc4'] : ['base64'],
  splitStrings: strong, splitStringsChunkLength: 6,
  controlFlowFlattening: strong, controlFlowFlatteningThreshold: strong ? 0.6 : 0,
  deadCodeInjection: false, numbersToExpressions: strong, simplify: true,
  identifierNamesGenerator: 'mangled', selfDefending: false,
}).getObfuscatedCode();

// keys.cjs carries the content key; obfuscate it hardest.
fs.writeFileSync(path.join(BUILD, 'keys.cjs'), obfuscate(`module.exports = { k: ${JSON.stringify(key.toString('hex'))} };`, true));
for (const f of ['main.cjs', 'preload.cjs', 'codec.cjs']) {
  fs.writeFileSync(path.join(BUILD, f), obfuscate(fs.readFileSync(path.join(SRC, f), 'utf8'), f !== 'main.cjs' ? true : false));
}

// 5) Electron entry package.json (main + minimal metadata).
const product = JSON.parse(fs.readFileSync(path.join(SRC, 'config.json'), 'utf8'));
fs.writeFileSync(path.join(BUILD, 'package.json'), JSON.stringify({
  name: 'bud-field-simulator', productName: 'بُعد', version: product.version ?? '1.0.0',
  description: 'محاكي المسح الميداني — نسخة المختبرين', main: 'main.cjs', author: product.author ?? 'بُعد',
}, null, 2));

const mb = (n) => (n / 1048576).toFixed(1);
log(`تم. build/ فيه payload.bin (${mb(payload.length)} MB) واللودر متشفّر ومتلخبط.`);
console.log('\nالخطوة الجاية:  node desktop/build-app.mjs  (لبناء نسخة التطبيق)\n');
