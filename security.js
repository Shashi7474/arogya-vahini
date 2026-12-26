// Encryption at rest, searchable-but-private phone lookups and password rules.
const crypto = require('crypto');
const { APP_SECRET } = require('./config');

const ENC_KEY = crypto.createHash('sha256').update(APP_SECRET).digest();
// A separate key for the phone-number lookup index, derived so no extra secret file is needed.
const INDEX_KEY = crypto.createHmac('sha256', ENC_KEY).update('arogya-vahini/blind-index/v1').digest();

/* ---------- AES-256-GCM for short strings ---------- */
const encrypt = (text) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
};
const decrypt = (blob) => {
  const [iv, tag, enc] = blob.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
};
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/* ---------- field-level protection ----------
 * Protected values are stored as "enc1:<ciphertext>". Plain legacy values (from before encryption was
 * added) are still readable and get encrypted by the startup migration, so this is safe to roll out
 * on an existing database. */
const PREFIX = 'enc1:';
const isProtected = (v) => typeof v === 'string' && v.startsWith(PREFIX);
const protect = (v) => {
  const s = v == null ? '' : String(v);
  return s === '' || isProtected(s) ? s : PREFIX + encrypt(s);
};
const reveal = (v) => {
  if (!v) return '';
  if (!isProtected(v)) return v;
  try { return decrypt(v.slice(PREFIX.length)); }
  catch (e) { console.error('Could not decrypt a protected field. Was APP_SECRET changed?'); return ''; }
};

/* ---------- phone numbers: encrypted, but findable by exact match ---------- */
const normalizePhone = (p) => String(p || '').replace(/\D/g, '').slice(-10);
// Keyed hash (HMAC) of the last 10 digits. Without the key, the 10-digit space cannot be brute-forced offline.
const phoneIndex = (p) => {
  const n = normalizePhone(p);
  return n.length === 10 ? crypto.createHmac('sha256', INDEX_KEY).update(n).digest('hex') : '';
};

/* ---------- uploaded report files ----------
 * Files are sealed on disk: "AVENC1" + iv(12) + tag(16) + ciphertext. Older plain files stay readable. */
const MAGIC = Buffer.from('AVENC1');
const sealBuffer = (buf) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), enc]);
};
const openBuffer = (buf) => {
  if (buf.length < MAGIC.length + 28 || !buf.subarray(0, MAGIC.length).equals(MAGIC)) return buf; // legacy plain file
  const iv = buf.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = buf.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const d = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(MAGIC.length + 28)), d.final()]);
};

/* Check the real content of an upload rather than trusting the browser's claimed type. */
function sniffMime(buf) {
  if (buf.length >= 4 && buf.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

/* ---------- passwords ---------- */
const COMMON = new Set(['password', 'password1', 'password123', '1234567890', 'qwerty123', 'qwertyuiop', 'iloveyou1', 'admin12345', 'welcome123', 'letmein123', 'arogya123', 'demo123456']);
function passwordProblem(pw, { email = '', name = '' } = {}) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 128) return 'Use at most 128 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Include at least one letter and one number.';
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) return 'That password is too common. Choose something less guessable.';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return 'The password should not contain your email name.';
  const first = String(name).toLowerCase().replace(/^dr\.?\s*/, '').split(/\s+/)[0];
  if (first.length >= 4 && lower.includes(first)) return 'The password should not contain your name.';
  return '';
}

module.exports = {
  ENC_KEY, encrypt, decrypt, sha256, protect, reveal, isProtected,
  normalizePhone, phoneIndex, sealBuffer, openBuffer, sniffMime, passwordProblem,
};
