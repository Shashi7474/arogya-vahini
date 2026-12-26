// Time-based one-time passwords (RFC 6238 / RFC 4226), no external dependencies.
// Compatible with Google Authenticator, Microsoft Authenticator, Authy, 1Password and similar apps.
const crypto = require('crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('Invalid base32 character');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

// 160-bit secret, the size recommended by RFC 4226.
const generateSecret = () => base32Encode(crypto.randomBytes(20));

function hotp(secretBase32, counter, digits = 6) {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

const STEP_SECONDS = 30;
const stepOf = (nowMs = Date.now()) => Math.floor(nowMs / 1000 / STEP_SECONDS);
const totpCode = (secret, nowMs = Date.now()) => hotp(secret, stepOf(nowMs));

/**
 * Checks a code against the current time step and one step either side (clock drift).
 * Returns the matched step number, or null. Callers keep the last accepted step and reject any
 * step <= it, so a code can be used only once.
 */
function verifyTotp(secret, code, { nowMs = Date.now(), lastStep = 0, window = 1 } = {}) {
  const c = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = stepOf(nowMs);
  let matched = null;
  for (let s = now - window; s <= now + window; s++) {
    const expected = Buffer.from(hotp(secret, s));
    const given = Buffer.from(c);
    // Check every step (no early exit) so timing does not reveal which one matched.
    if (crypto.timingSafeEqual(expected, given) && s > lastStep && (matched === null || s > matched)) matched = s;
  }
  return matched;
}

function otpauthUri({ secret, account, issuer }) {
  const label = encodeURIComponent(issuer) + ':' + encodeURIComponent(account);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}

// Recovery codes: 10 characters from an alphabet without look-alike characters, shown as xxxxx-xxxxx.
const BACKUP_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function generateBackupCodes(n = 8) {
  return Array.from({ length: n }, () => {
    let s = '';
    for (let i = 0; i < 10; i++) s += BACKUP_ALPHABET[crypto.randomInt(BACKUP_ALPHABET.length)];
    return s.slice(0, 5) + '-' + s.slice(5);
  });
}
const normalizeBackupCode = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const looksLikeBackupCode = (c) => normalizeBackupCode(c).length === 10;

module.exports = {
  base32Encode, base32Decode, generateSecret, hotp, totpCode, stepOf, verifyTotp, otpauthUri,
  generateBackupCodes, normalizeBackupCode, looksLikeBackupCode, STEP_SECONDS,
};
