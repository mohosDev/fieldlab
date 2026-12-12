// Shared, dependency-free helpers for بُعد activation codes.
// A code is Ed25519-signed, so testers can't forge or edit one, and the expiry travels inside it.
// Layout (bytes): [version=1][expiryDays BE u16][nameLen u8][name UTF-8][signature 64].
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; // RFC 4648 base32, no padding
const DAY = 86400_000;

function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}

/** Group into 5-char blocks joined by "-" so it's readable and easy to dictate. */
function pretty(code) { return code.match(/.{1,5}/g).join('-'); }

const toDays = (ms) => Math.floor(ms / DAY);
const fromDays = (days) => days * DAY;

function buildPayload(name, expiryMs) {
  const nameBuf = Buffer.from(name, 'utf8');
  if (nameBuf.length > 255) throw new Error('الاسم طويل جدًا');
  const head = Buffer.alloc(4);
  head.writeUInt8(1, 0);
  head.writeUInt16BE(toDays(expiryMs), 1);
  head.writeUInt8(nameBuf.length, 3);
  return Buffer.concat([head, nameBuf]);
}

/** Sign a code with the private key (Hosam's generator only). */
function makeCode(name, expiryMs, privateKey) {
  const payload = buildPayload(name, expiryMs);
  const sig = crypto.sign(null, payload, privateKey);
  return pretty(base32Encode(Buffer.concat([payload, sig])));
}

/** Verify a pasted code. Returns { ok, name, expiry } or { ok:false, reason }. */
function readCode(code, publicKey) {
  let raw;
  try { raw = base32Decode(code); } catch { return { ok: false, reason: 'format' }; }
  if (raw.length < 4 + 64) return { ok: false, reason: 'format' };
  if (raw.readUInt8(0) !== 1) return { ok: false, reason: 'version' };
  const nameLen = raw.readUInt8(3);
  const payloadLen = 4 + nameLen;
  if (raw.length !== payloadLen + 64) return { ok: false, reason: 'format' };
  const payload = raw.subarray(0, payloadLen), sig = raw.subarray(payloadLen);
  let valid = false;
  try { valid = crypto.verify(null, payload, publicKey, sig); } catch { valid = false; }
  if (!valid) return { ok: false, reason: 'invalid' };
  const expiry = fromDays(raw.readUInt16BE(1));
  const name = payload.subarray(4).toString('utf8');
  if (Date.now() > expiry + DAY) return { ok: false, reason: 'expired', name, expiry };
  return { ok: true, name, expiry };
}

module.exports = { base32Encode, base32Decode, makeCode, readCode, pretty };
