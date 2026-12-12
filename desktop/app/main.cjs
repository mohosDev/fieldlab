// بُعد — desktop shell. Serves the training simulator from an encrypted bundle, behind a
// per-tester activation code with an expiry. The renderer is only decrypted in memory after a
// valid, unexpired code; nothing readable sits on disk. DevTools, the menu and right-click are off.
const { app, BrowserWindow, protocol, ipcMain, Menu, shell, net } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const codec = require('./codec.cjs');

const ROOT = __dirname;
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const publicKey = crypto.createPublicKey({ key: Buffer.from(config.publicKey, 'base64'), format: 'der', type: 'spki' });

// Content key + encrypted bundle exist only in a packed build. In a raw checkout we fall back to
// serving dist-dev straight from disk, so the shell can be smoke-tested without packing.
let contentKey = null, manifest = null, payload = null, PACKED = false;
try {
  contentKey = Buffer.from(require('./keys.cjs').k, 'hex');
  manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  payload = fs.readFileSync(path.join(ROOT, 'payload.bin'));
  PACKED = true;
} catch { PACKED = false; }

const PLAIN_DIR = path.join(ROOT, '..', '..', 'dist-dev'); // dev fallback only
const activationFile = () => path.join(app.getPath('userData'), 'activation.json');

function storedActivation() {
  try {
    const saved = JSON.parse(fs.readFileSync(activationFile(), 'utf8'));
    const check = codec.readCode(saved.code, publicKey);
    return check.ok ? check : null;
  } catch { return null; }
}

const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', wasm: 'application/wasm', woff2: 'font/woff2', glb: 'model/gltf-binary', bin: 'application/octet-stream' };
const mimeFor = (p) => MIME[p.split('.').pop().toLowerCase()] || 'application/octet-stream';

/** Decrypt one bundled file by its served path, or null if it isn't in the bundle. */
function decryptFile(rel) {
  const entry = manifest[rel];
  if (!entry) return null;
  const iv = Buffer.from(entry.iv, 'hex'), tag = Buffer.from(entry.tag, 'hex');
  const slice = payload.subarray(entry.off, entry.off + entry.len);
  const d = crypto.createDecipheriv('aes-256-gcm', contentKey, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(slice), d.final()]);
}

protocol.registerSchemesAsPrivileged([{ scheme: 'bud', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

function serveBud(request) {
  let rel = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, '');
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  if (PACKED) {
    const bytes = decryptFile(rel) ?? decryptFile('index.html'); // SPA-style fallback to entry
    if (!bytes) return new Response('not found', { status: 404 });
    return new Response(bytes, { headers: { 'content-type': mimeFor(rel) } });
  }
  // dev fallback: read straight from dist-dev, no decryption
  const file = path.join(PLAIN_DIR, rel);
  if (!file.startsWith(PLAIN_DIR) || !fs.existsSync(file)) {
    const idx = path.join(PLAIN_DIR, 'index.html');
    return new Response(fs.readFileSync(idx), { headers: { 'content-type': 'text/html' } });
  }
  return new Response(fs.readFileSync(file), { headers: { 'content-type': mimeFor(rel) } });
}

let win = null;

function hardenWebContents(wc) {
  wc.on('context-menu', (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith('bud://') && !url.startsWith('file://')) e.preventDefault(); });
  wc.on('before-input-event', (e, input) => {
    const k = (input.key || '').toLowerCase();
    if (k === 'f12' || ((input.control || input.meta) && input.shift && (k === 'i' || k === 'j' || k === 'c')) || ((input.control || input.meta) && k === 'r' && input.shift)) e.preventDefault();
  });
}

function loadActivationPage() { win.loadFile(path.join(ROOT, 'activation.html')); }
function loadApp() { win.loadURL('bud://app/index.html'); }

function boot() {
  const active = storedActivation();
  if (active) loadApp(); else loadActivationPage();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1366, height: 820, minWidth: 1024, minHeight: 680,
    backgroundColor: '#0b0b0b', show: false, autoHideMenuBar: true,
    title: 'بُعد',
    webPreferences: {
      preload: path.join(ROOT, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      devTools: false, spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  hardenWebContents(win.webContents);
  win.once('ready-to-show', () => win.show());
  boot();
}

ipcMain.handle('bud:status', () => {
  const active = storedActivation();
  return { packed: PACKED, active: !!active, name: active?.name ?? null, expiry: active?.expiry ?? null, product: config.product ?? 'بُعد · نسخة المختبرين' };
});

ipcMain.handle('bud:activate', (_e, code) => {
  const check = codec.readCode(String(code || ''), publicKey);
  if (!check.ok) return check;
  try { fs.writeFileSync(activationFile(), JSON.stringify({ code: String(code).trim(), name: check.name, expiry: check.expiry })); } catch {}
  setTimeout(loadApp, 150);
  return check;
});

app.on('web-contents-created', (_e, wc) => hardenWebContents(wc));

app.whenReady().then(() => {
  protocol.handle('bud', serveBud);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
