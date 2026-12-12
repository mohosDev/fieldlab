#!/usr/bin/env node
// Package desktop/build/ into distributables with electron-builder.
//   node desktop/build-app.mjs          → Mac (.dmg, arm64 + x64) and Windows (.zip, x64)
//   node desktop/build-app.mjs mac      → Mac only
//   node desktop/build-app.mjs win      → Windows only
// Windows ships as a .zip (no installer) so it cross-builds from macOS without wine.
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import url from 'url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const BUILD = path.join(HERE, 'build');
if (!fs.existsSync(path.join(BUILD, 'payload.bin'))) { console.error('✖ شغّل node desktop/pack.mjs الأول.'); process.exit(1); }

const electronVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/electron/package.json'), 'utf8')).version;
const which = (process.argv[2] || 'all').toLowerCase();

const config = {
  appId: 'sa.bud.fieldsimulator',
  productName: 'بُعد',
  electronVersion,
  copyright: 'بُعد',
  directories: { output: path.join(HERE, 'dist'), app: BUILD },
  files: ['**/*', '!node_modules', '!node_modules/**/*'],
  artifactName: 'BUD-field-simulator-${version}-${arch}.${ext}',
  mac: { target: [{ target: 'dmg', arch: ['arm64', 'x64'] }], category: 'public.app-category.education', identity: null },
  win: { target: [{ target: 'zip', arch: ['x64'] }], executableName: 'BUD' },
  dmg: { title: 'بُعد' },
  compression: 'maximum',
};
const configFile = path.join(HERE, 'electron-builder.json');
fs.writeFileSync(configFile, JSON.stringify(config, null, 2));

const flag = which === 'mac' ? '--mac' : which === 'win' ? '--win' : '--mac --win';
console.log(`\x1b[36m›\x1b[0m بناء (${which}) على electron ${electronVersion}…`);
execSync(`npx electron-builder ${flag} --config "${configFile}"`, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });

const out = fs.readdirSync(path.join(HERE, 'dist')).filter((f) => /\.(dmg|zip)$/.test(f));
console.log('\n\x1b[32m✓\x1b[0m النسخ جاهزة في desktop/dist:');
for (const f of out) console.log('  •', f, `(${(fs.statSync(path.join(HERE, 'dist', f)).size / 1048576).toFixed(0)} MB)`);
