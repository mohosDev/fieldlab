#!/usr/bin/env node
// بُعد — activation code generator. This stays on Hosam's machine only; it holds the private key.
//
//   node desktop/tools/make-codes.mjs init                         → create the signing keypair (run once)
//   node desktop/tools/make-codes.mjs "اسم المختبر" 2027-03-12     → print one activation code
//   node desktop/tools/make-codes.mjs list 2027-03-12 < names.txt  → one code per line of names
//
// The private key is written to desktop/tools/signing-key.json (git-ignored). Keep it safe:
// anyone with it can mint codes. The matching public key is written into desktop/src/config.json,
// which ships inside the app so it can verify codes.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import url from 'url';
import readline from 'readline';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const KEY_FILE = path.join(here, 'signing-key.json');
const CONFIG_FILE = path.join(here, '..', 'app', 'config.json');
const { makeCode } = await import(url.pathToFileURL(path.join(here, '..', 'app', 'codec.cjs')).href).then(m => m.default ?? m);

function loadKeys() {
  if (!fs.existsSync(KEY_FILE)) {
    console.error('\n✖ لسه مفيش مفتاح. اعمل الأول:  node desktop/tools/make-codes.mjs init\n');
    process.exit(1);
  }
  const saved = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
  const privateKey = crypto.createPrivateKey({ key: Buffer.from(saved.private, 'base64'), format: 'der', type: 'pkcs8' });
  return privateKey;
}

function parseExpiry(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '');
  if (!m) { console.error('✖ التاريخ لازم يكون بالشكل YYYY-MM-DD، مثلًا 2027-03-12'); process.exit(1); }
  // end of that day, Riyadh time (UTC+3)
  return Date.UTC(+m[1], +m[2] - 1, +m[3], 20, 59, 59);
}

const [cmd, ...rest] = process.argv.slice(2);

if (cmd === 'init') {
  if (fs.existsSync(KEY_FILE)) { console.error('✖ المفتاح موجود بالفعل. امسح signing-key.json بإيدك لو متأكد إنك عايز تعمل واحد جديد (هيبطّل كل الأكواد القديمة).'); process.exit(1); }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(KEY_FILE, JSON.stringify({ private: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') }), { mode: 0o600 });
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const config = fs.existsSync(CONFIG_FILE) ? JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) : {};
  config.publicKey = pub;
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
  console.log('\n✓ اتعمل مفتاح جديد.');
  console.log('  • المفتاح السري:  desktop/tools/signing-key.json  (خليه عندك، متبعتهوش لحد)');
  console.log('  • المفتاح العام اتحط في:  desktop/src/config.json\n');
  process.exit(0);
}

const privateKey = loadKeys();

if (cmd === 'list') {
  const expiry = parseExpiry(rest[0]);
  const rl = readline.createInterface({ input: process.stdin });
  console.log(`\nأكواد تنتهي ${rest[0]}:\n`);
  for await (const line of rl) {
    const name = line.trim(); if (!name) continue;
    console.log(`${name.padEnd(24)}  ${makeCode(name, expiry, privateKey)}`);
  }
  console.log('');
} else if (cmd) {
  const name = cmd, expiry = parseExpiry(rest[0]);
  console.log(`\nالمختبر:   ${name}`);
  console.log(`ينتهي:     ${rest[0]}`);
  console.log(`الكود:     ${makeCode(name, expiry, privateKey)}\n`);
} else {
  console.log('الاستخدام:\n  node desktop/tools/make-codes.mjs init\n  node desktop/tools/make-codes.mjs "اسم المختبر" 2027-03-12\n  node desktop/tools/make-codes.mjs list 2027-03-12 < names.txt');
}
