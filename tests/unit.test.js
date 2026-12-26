// Pure unit tests: no server or database needed. Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os'), path = require('path'), fs = require('fs');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'av-unit-'));

const totp = require('../totp');
const sec = require('../security');
const schemes = require('../schemes');

test('TOTP matches the RFC 6238 test vectors (SHA-1, 6 digits)', () => {
  const secret = totp.base32Encode(Buffer.from('12345678901234567890'));
  const vectors = { 59: '287082', 1111111109: '081804', 1111111111: '050471', 1234567890: '005924', 2000000000: '279037', 20000000000: '353130' };
  for (const [t, code] of Object.entries(vectors)) assert.equal(totp.totpCode(secret, Number(t) * 1000), code, `time ${t}`);
});

test('base32 round-trips', () => {
  const buf = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 9, 8]);
  assert.deepEqual(totp.base32Decode(totp.base32Encode(buf)), buf);
  assert.equal(totp.base32Decode('gezd gnbv').length, 5); // lower case and spaces are tolerated
});

test('verifyTotp accepts neighbouring steps, rejects far ones, and refuses replay', () => {
  const secret = totp.generateSecret();
  const now = 1700000000000;
  const cur = totp.totpCode(secret, now);
  assert.ok(totp.verifyTotp(secret, cur, { nowMs: now }));
  assert.ok(totp.verifyTotp(secret, totp.totpCode(secret, now - 30000), { nowMs: now }), 'one step late');
  assert.equal(totp.verifyTotp(secret, totp.totpCode(secret, now - 120000), { nowMs: now }), null, 'two minutes old');
  const step = totp.verifyTotp(secret, cur, { nowMs: now });
  assert.equal(totp.verifyTotp(secret, cur, { nowMs: now, lastStep: step }), null, 'same code twice');
  assert.equal(totp.verifyTotp(secret, '12345', { nowMs: now }), null);
  assert.equal(totp.verifyTotp(secret, 'abcdef', { nowMs: now }), null);
});

test('otpauth URI is what authenticator apps expect', () => {
  const uri = totp.otpauthUri({ secret: 'ABCDEFGH', account: 'a@b.in', issuer: 'Arogya Vahini' });
  assert.match(uri, /^otpauth:\/\/totp\/Arogya%20Vahini:a%40b\.in\?secret=ABCDEFGH&issuer=Arogya%20Vahini/);
});

test('backup codes are unique, well-formed, and normalise', () => {
  const codes = totp.generateBackupCodes(8);
  assert.equal(new Set(codes).size, 8);
  for (const c of codes) { assert.match(c, /^[a-z2-9]{5}-[a-z2-9]{5}$/); assert.ok(totp.looksLikeBackupCode(c)); }
  assert.equal(totp.normalizeBackupCode(' ABCDE-fghjk '), 'abcdefghjk');
});

test('protect/reveal encrypt, round-trip and tolerate legacy plain values', () => {
  const dob = '1990-05-17';
  const p = sec.protect(dob);
  assert.ok(p.startsWith('enc1:') && !p.includes('1990'));
  assert.equal(sec.reveal(p), dob);
  assert.notEqual(sec.protect(dob), p, 'random IV: ciphertext differs each time');
  assert.equal(sec.reveal('plain legacy'), 'plain legacy');
  assert.equal(sec.protect(''), '');
  assert.equal(sec.protect(p), p, 'never double-encrypts');
  assert.equal(sec.reveal(p.slice(0, -3) + 'AAA'), '', 'tampered data is rejected, not returned');
});

test('phone index: stable, keyed, format-insensitive', () => {
  assert.equal(sec.phoneIndex('9845012345'), sec.phoneIndex('+91 98450-12345'));
  assert.notEqual(sec.phoneIndex('9845012345'), sec.phoneIndex('9845012346'));
  assert.equal(sec.phoneIndex('12345'), '');
  assert.notEqual(sec.phoneIndex('9845012345'), sec.sha256('9845012345'), 'not a plain hash');
});

test('file sealing round-trips, detects tampering, and reads legacy plain files', () => {
  const pdf = Buffer.from('%PDF-1.4 hello world');
  const sealed = sec.sealBuffer(pdf);
  assert.ok(!sealed.includes('hello world'));
  assert.deepEqual(sec.openBuffer(sealed), pdf);
  assert.deepEqual(sec.openBuffer(pdf), pdf);
  sealed[sealed.length - 1] ^= 1;
  assert.throws(() => sec.openBuffer(sealed));
});

test('sniffMime checks real file content', () => {
  assert.equal(sec.sniffMime(Buffer.from('%PDF-1.7')), 'application/pdf');
  assert.equal(sec.sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png');
  assert.equal(sec.sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sec.sniffMime(Buffer.from('<html><script>alert(1)</script>')), null);
});

test('password policy', () => {
  assert.ok(sec.passwordProblem('short1'));
  assert.ok(sec.passwordProblem('onlyletterslong'));
  assert.ok(sec.passwordProblem('1234567890123'));
  assert.ok(sec.passwordProblem('password123'));
  assert.ok(sec.passwordProblem('meera.kulkarni99x', { email: 'meera.kulkarni@x.in' }));
  assert.ok(sec.passwordProblem('Meerapass-2026x', { name: 'Dr. Meera Kulkarni' }));
  assert.equal(sec.passwordProblem('violet-Harbour-42'), '');
});

/* ---------- schemes ---------- */
test('scheme catalogue is well-formed', () => {
  const ids = new Set();
  for (const s of schemes.SCHEMES) {
    assert.ok(!ids.has(s.id), 'duplicate id ' + s.id); ids.add(s.id);
    for (const k of ['name', 'summary', 'level']) assert.ok(s[k], `${s.id} missing ${k}`);
    for (const k of ['benefits', 'eligibility', 'apply', 'documents']) assert.ok(Array.isArray(s[k]) && s[k].length, `${s.id} missing ${k}`);
    for (const c of s.categories) assert.ok(schemes.CATEGORIES.includes(c), `${s.id}: unknown category ${c}`);
    if (s.website) assert.match(s.website, /^https:\/\//);
    assert.equal(typeof schemes.matchSchemes({}).length, 'number');
  }
  assert.ok(schemes.SCHEMES.length >= 30);
});

const ids = (m, level) => m.filter((x) => !level || x.level === level).map((x) => x.id);

test('every scheme has search keywords, and common words find the right scheme', () => {
  for (const s of schemes.SCHEMES) assert.ok(s.keywords.length > 5, s.id + ' has no keywords');
  const find = (q) => schemes.SCHEMES.filter((s) => [s.name, s.summary, s.keywords].join(' ').toLowerCase().includes(q)).map((s) => s.id);
  assert.ok(find('tuberculosis').includes('ntep'));
  assert.ok(find('pregnancy').includes('pmmvy') && find('pregnancy').includes('jsy'));
  assert.ok(find('elderly').includes('vayvandana'));
  assert.ok(find('dialysis').includes('pmndp'));
});

test('70+ gets Vay Vandana; 69 does not', () => {
  assert.ok(ids(schemes.matchSchemes({ age: 70 }), 'likely').includes('vayvandana'));
  assert.ok(!ids(schemes.matchSchemes({ age: 69 })).includes('vayvandana'));
});
test('pregnant Karnataka woman gets maternal schemes', () => {
  const m = schemes.matchSchemes({ age: 24, gender: 'Female', state: 'Karnataka', pregnant: true });
  for (const id of ['jsy', 'jssk', 'pmsma', 'mathrupoorna', 'poshan']) assert.ok(ids(m, 'likely').includes(id), id);
  assert.ok(ids(m, 'check').includes('pmmvy'));
});
test('government employees are flagged for PMMVY exclusion, not told they qualify', () => {
  const m = schemes.matchSchemes({ age: 28, gender: 'Female', pregnant: true, employment: 'govt-karnataka' });
  assert.match(m.find((x) => x.id === 'pmmvy').reason, /excluded/);
  assert.ok(ids(m, 'likely').includes('jyothi'));
});
test('TB, dialysis and BPL rules', () => {
  const tb = schemes.matchSchemes({ age: 40, conditions: ['Tuberculosis (TB)'] });
  assert.ok(ids(tb, 'likely').includes('ntep'));
  assert.ok(!ids(schemes.matchSchemes({ age: 40, conditions: ['Obstructive'] })).includes('ntep'), '"tb" must not match inside other words');
  const k = schemes.matchSchemes({ age: 50, conditions: ['Chronic kidney disease'] });
  assert.equal(k.find((x) => x.id === 'pmndp').level, 'check');
  assert.equal(schemes.matchSchemes({ age: 50, conditions: ['Chronic kidney disease'], household: 'bpl' }).find((x) => x.id === 'pmndp').level, 'likely');
  assert.equal(schemes.matchSchemes({ household: 'bpl' }).find((x) => x.id === 'pmjay').level, 'likely');
  assert.equal(schemes.matchSchemes({ household: 'apl' }).find((x) => x.id === 'pmjay').level, 'check');
});
test('Karnataka schemes hidden for other states; open-to-all remain', () => {
  const m = schemes.matchSchemes({ age: 45, state: 'Kerala' });
  for (const id of ['abark', 'gruha', 'santwana', 'mathrupoorna']) assert.ok(!ids(m).includes(id), id);
  assert.ok(ids(m, 'open').includes('esanjeevani'));
});
test('results are ordered likely, then check, then open', () => {
  const rank = { likely: 0, check: 1, open: 2 };
  const m = schemes.matchSchemes({ age: 58, gender: 'Male', conditions: ['Hypertension'] });
  for (let i = 1; i < m.length; i++) assert.ok(rank[m[i - 1].level] <= rank[m[i].level]);
});
test('profile normalisation is defensive', () => {
  const p = schemes.normalizeProfile({ age: '-4', household: 'rich', employment: 'x', pregnant: 'on', conditions: 'Diabetes, HIV ' });
  assert.equal(p.age, null); assert.equal(p.household, ''); assert.equal(p.employment, ''); assert.equal(p.pregnant, true);
  assert.deepEqual(p.conditions, ['diabetes', 'hiv']);
  assert.equal(schemes.normalizeProfile({ age: 'abc' }).age, null);
});
