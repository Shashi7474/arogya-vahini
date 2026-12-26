// End-to-end tests: starts the real server on a temporary database and drives it over HTTP. Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const os = require('os'), path = require('path'), fs = require('fs');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'av-e2e-'));
process.env.DATA_DIR = DATA_DIR; // so this process shares the server's keys
const sec = require('../security');
const totp = require('../totp');
let sqlite = null; try { sqlite = require('node:sqlite'); } catch { /* older Node: raw-database checks are skipped */ }

const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
let server, ipCounter = 1;
const newIp = () => `10.1.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`;

let lastOtp;
function startServer(extraEnv = {}, dir = DATA_DIR, port = PORT) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, REQUIRE_2FA: 'false', ...extraEnv } });
    let out = '';
    child.stdout.on('data', (d) => { const m = String(d).match(/code: (\d{6})/); if (m) lastOtp = m[1]; out += d; if (out.includes('running at')) resolve(child); });
    child.stderr.on('data', (d) => { if (!/ExperimentalWarning|trace-warnings/.test(String(d))) out += d; });
    child.on('exit', (c) => reject(new Error('server exited early: ' + c + '\n' + out)));
    setTimeout(() => reject(new Error('server start timeout\n' + out)), 15000);
  });
}
async function api(method, url, { token, body, form, ip, port = PORT } = {}) {
  const headers = { 'x-forwarded-for': ip || newIp() };
  if (token) headers.authorization = 'Bearer ' + token;
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`http://127.0.0.1:${port}/api${url}`, { method, headers, body: payload });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
const login = async (email, password = 'demo123') => { const r = await api('POST', '/auth/login', { body: { email, password } }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.token; };
const rawDb = (dir = DATA_DIR) => new sqlite.DatabaseSync(path.join(dir, 'arogya.db'));

const T = {}; // shared state across the ordered tests below

test.before(async () => { server = await startServer(); });
test.after(() => { server && server.kill(); });

test('demo login works and /me reports security status', async () => {
  T.phc = await login('phc@arogya.in'); T.hosp = await login('hospital@arogya.in'); T.admin = await login('admin@arogya.in');
  const me = await api('GET', '/auth/me', { token: T.phc });
  assert.equal(me.body.user.role, 'PHC_DOCTOR');
  assert.equal(me.body.user.security.totp_enabled, false);
  assert.ok(!('password_hash' in me.body.user) && !('totp_secret_enc' in me.body.user));
  assert.equal((await api('GET', '/stats')).status, 401);
});

test('security headers and no-store on API responses', async () => {
  const r = await fetch(`${BASE}/api/public/schemes`);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

/* ---------- passwords ---------- */
test('password change enforces policy, signs out other sessions, and works', async () => {
  const other = await login('hospital@arogya.in'); // a second session for the same account
  assert.equal((await api('POST', '/auth/password', { token: T.hosp, body: { current: 'wrong', next: 'Lantern-Orchard-77' } })).status, 400);
  const weak = await api('POST', '/auth/password', { token: T.hosp, body: { current: 'demo123', next: 'short1' } });
  assert.equal(weak.status, 400); assert.match(weak.body.error, /10 characters/);
  const ok = await api('POST', '/auth/password', { token: T.hosp, body: { current: 'demo123', next: 'Lantern-Orchard-77' } });
  assert.equal(ok.status, 200);
  assert.equal((await api('GET', '/auth/me', { token: other })).status, 401, 'old session is revoked');
  assert.equal((await api('GET', '/auth/me', { token: T.hosp })).status, 401, 'token from before the change is revoked');
  T.hosp = ok.body.token;
  assert.equal((await api('GET', '/auth/me', { token: T.hosp })).status, 200);
  assert.equal((await api('POST', '/auth/login', { body: { email: 'hospital@arogya.in', password: 'demo123' } })).status, 401);
  T.hospPw = 'Lantern-Orchard-77';
});

/* ---------- two-step verification ---------- */
/* ---------- lockout and admin controls ---------- */
test('account locks after repeated failures; admin can unlock', async () => {
  const ip = newIp();
  await login('hospital@arogya.in', T.hospPw); // a successful sign-in resets the failure counter
  for (let i = 0; i < 5; i++) assert.equal((await api('POST', '/auth/login', { ip, body: { email: 'hospital@arogya.in', password: 'nope-nope-1' } })).status, 401, 'attempt ' + (i + 1));
  const locked = await api('POST', '/auth/login', { ip, body: { email: 'hospital@arogya.in', password: T.hospPw } });
  assert.equal(locked.status, 423, 'correct password is refused while locked');
  const users = await api('GET', '/admin/users', { token: T.admin });
  const row = users.body.find((u) => u.email === 'hospital@arogya.in');
  assert.equal(row.locked, true);
  assert.ok(!('password_hash' in row) && !('locked_until' in row));
  assert.equal((await api('POST', `/admin/users/${row.id}/unlock`, { token: T.admin })).status, 200);
  assert.equal((await api('POST', '/auth/login', { body: { email: 'hospital@arogya.in', password: T.hospPw } })).status, 200);
  assert.equal((await api('POST', `/admin/users/${row.id}/unlock`, { token: T.phc })).status, 403, 'only admins');
});

test('new accounts must change their temporary password before doing anything else', async () => {
  const fac = (await api('GET', '/facilities?type=PHC', { token: T.admin })).body[0];
  const weak = await api('POST', '/admin/users', { token: T.admin, body: { name: 'Dr. New Doctor', email: 'new@arogya.in', role: 'PHC_DOCTOR', facility_id: fac.id, password: 'abc12345' } });
  assert.equal(weak.status, 400);
  const mk = await api('POST', '/admin/users', { token: T.admin, body: { name: 'Dr. New Doctor', email: 'new@arogya.in', role: 'PHC_DOCTOR', facility_id: fac.id, password: 'Temporary-Pass-9' } });
  assert.equal(mk.status, 201);
  const tok = await login('new@arogya.in', 'Temporary-Pass-9');
  const me = await api('GET', '/auth/me', { token: tok });
  assert.equal(me.body.user.security.setup_required.password, true);
  const blocked = await api('GET', '/patients', { token: tok });
  assert.equal(blocked.status, 403); assert.equal(blocked.body.code, 'SETUP_REQUIRED');
  const done = await api('POST', '/auth/password', { token: tok, body: { current: 'Temporary-Pass-9', next: 'Mango-Lantern-2026' } });
  assert.equal(done.status, 200);
  assert.equal((await api('GET', '/patients', { token: done.body.token })).status, 200);
});

/* ---------- patients: DOB and encryption ---------- */
test('registration validates date of birth and computes age', async () => {
  const base = { name: 'Lakshmi Naik', gender: 'Female', phone: '9900112233', state: 'Karnataka', district: 'Dharwad', taluk: 'Hubballi', village: 'Kusugal', blood_group: 'O+', allergies: 'Sulfa drugs', chronic_conditions: 'Diabetes', diseases: ['Diabetes'] };
  for (const dob of ['2999-01-01', '1990-02-30', '31/12/1990', '1800-01-01'])
    assert.equal((await api('POST', '/patients', { token: T.phc, body: { ...base, dob } })).status, 400, dob);
  assert.equal((await api('POST', '/patients', { token: T.phc, body: { ...base } })).status, 400, 'neither DOB nor age');
  const dob = '1985-07-20';
  const r = await api('POST', '/patients', { token: T.phc, body: { ...base, dob } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.dob, dob);
  const now = new Date(); let expected = now.getFullYear() - 1985; if (now < new Date(now.getFullYear(), 6, 20)) expected--;
  assert.equal(r.body.age, expected); assert.equal(r.body.age_from_dob, true);
  assert.ok(!('phone_idx' in r.body));
  T.pat = r.body;
  // approximate age is allowed when the exact date is unknown
  const ap = await api('POST', '/patients', { token: T.phc, body: { ...base, name: 'Gowramma', phone: '9900112244', age: 71 } });
  assert.equal(ap.status, 201); assert.equal(ap.body.age, 71); assert.equal(ap.body.age_from_dob, false); assert.equal(ap.body.dob, '');
  T.old = ap.body;
  assert.equal((await api('POST', '/patients', { token: T.phc, body: { ...base, dob } })).status, 409, 'duplicate');
});

test('DOB, phone and health fields are encrypted in the database file', { skip: !sqlite }, async () => {
  const db = rawDb();
  const row = db.prepare('SELECT phone, dob, allergies, chronic_conditions, diseases, phone_idx FROM patients WHERE id=?').get(T.pat.id);
  for (const k of ['phone', 'dob', 'allergies', 'chronic_conditions', 'diseases']) assert.ok(row[k].startsWith('enc1:'), k + ' should be encrypted');
  assert.ok(!JSON.stringify(row).includes('9900112233') && !JSON.stringify(row).includes('1985-07-20') && !JSON.stringify(row).includes('Sulfa'));
  assert.equal(row.phone_idx.length, 64);
  // also nothing in the raw bytes of the database file (and its WAL)
  db.exec('PRAGMA wal_checkpoint(FULL)');
  for (const f of fs.readdirSync(DATA_DIR).filter((n) => n.startsWith('arogya.db'))) {
    const bytes = fs.readFileSync(path.join(DATA_DIR, f)).toString('latin1');
    assert.ok(!bytes.includes('9900112233'), 'phone found in ' + f);
    assert.ok(!bytes.includes('1985-07-20'), 'dob found in ' + f);
  }
});

test('patient search: by name, id, village and exact phone', async () => {
  const find = async (q) => (await api('GET', '/patients?q=' + encodeURIComponent(q), { token: T.phc })).body.map((p) => p.uid);
  assert.ok((await find('Lakshmi')).includes(T.pat.uid));
  assert.ok((await find(T.pat.uid)).includes(T.pat.uid));
  assert.ok((await find('Kusugal')).includes(T.pat.uid));
  assert.ok((await find('9900112233')).includes(T.pat.uid));
  assert.ok((await find('+91 99001 12233')).includes(T.pat.uid));
  assert.ok(!(await find('9900112299')).includes(T.pat.uid));
  const list = (await api('GET', '/patients', { token: T.phc })).body;
  assert.equal(list.find((p) => p.uid === T.pat.uid).phone, '9900112233', 'decrypted for authorised staff');
});

test('editing a patient: add DOB, audit log records field names but not values', async () => {
  const body = { name: 'Gowramma', gender: 'Female', phone: '9900112244', dob: '1954-11-02', state: 'Karnataka', district: 'Dharwad', taluk: 'Hubballi', village: 'Kusugal', blood_group: 'O+', allergies: '', chronic_conditions: '', diseases: [] };
  const r = await api('PUT', `/patients/${T.old.id}`, { token: T.phc, body });
  assert.equal(r.status, 200); assert.equal(r.body.dob, '1954-11-02'); assert.equal(r.body.age_from_dob, true);
  assert.equal((await api('PUT', `/patients/${T.old.id}`, { token: T.phc, body: { ...body, dob: '2999-01-01' } })).status, 400);
  const logs = (await api('GET', '/admin/logs?limit=50', { token: T.admin })).body;
  const entry = logs.find((l) => l.action === 'UPDATE_PATIENT');
  assert.match(entry.detail, /dob/); assert.ok(!entry.detail.includes('1954'));
  // another facility's doctor cannot edit
  assert.equal((await api('PUT', `/patients/${T.old.id}`, { token: T.hosp, body })).status, 404);
  assert.equal((await api('GET', '/patients', { token: T.admin })).status, 403, 'admins never see patients');
});

/* ---------- consultation, files, follow-ups ---------- */
test('consultation with follow-up and an encrypted report file', async () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\nSECRET-REPORT-CONTENT\n%%EOF');
  const mk = (bytes, mime, name, extra = {}) => {
    const fd = new FormData();
    fd.append('symptoms', 'Fever and cough'); fd.append('history', ''); fd.append('vitals', 'BP 120/80'); fd.append('diagnosis', 'Viral fever');
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    fd.append('prescriptions', JSON.stringify([{ medicine: 'Paracetamol', dosage: '500 mg' }]));
    fd.append('tests', JSON.stringify([{ name: 'Blood test', result: 'Normal', fileKey: 'file0' }]));
    fd.append('file0', new Blob([bytes], { type: mime }), name);
    return fd;
  };
  const fake = await api('POST', `/patients/${T.pat.id}/encounters`, { token: T.phc, form: mk(Buffer.from('<html><script>alert(1)</script></html>'), 'application/pdf', 'x.pdf') });
  assert.equal(fake.status, 400); assert.match(fake.body.error, /genuine/);
  const badDate = await api('POST', `/patients/${T.pat.id}/encounters`, { token: T.phc, form: mk(pdf, 'application/pdf', 'r.pdf', { follow_up_date: '2001-01-01' }) });
  assert.equal(badDate.status, 400);
  const due = new Date(Date.now() + 3 * 864e5); due.setMinutes(due.getMinutes() - due.getTimezoneOffset());
  T.due = due.toISOString().slice(0, 10);
  const ok = await api('POST', `/patients/${T.pat.id}/encounters`, { token: T.phc, form: mk(pdf, 'application/pdf', 'r.pdf', { follow_up_date: T.due }) });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.follow_up_date, T.due);
  const test0 = ok.body.tests[0]; assert.equal(test0.has_file, 1);
  // on disk: sealed, not plain
  const onDisk = fs.readdirSync(path.join(DATA_DIR, 'uploads')).map((f) => fs.readFileSync(path.join(DATA_DIR, 'uploads', f)));
  assert.equal(onDisk.length, 1, 'rejected uploads are cleaned up');
  assert.ok(onDisk[0].subarray(0, 6).toString() === 'AVENC1' && !onDisk[0].includes('SECRET-REPORT-CONTENT'));
  // served decrypted to authorised staff
  const file = await api('GET', `/reports/${test0.id}/file`, { token: T.phc });
  assert.equal(file.status, 200); assert.deepEqual(file.body, pdf);
  assert.equal((await api('GET', `/reports/${test0.id}/file`, { token: T.hosp })).status, 404, 'no access without a referral or scan');
  T.enc = ok.body;
});

test('follow-up reminders: listed, then cleared by a later visit or by marking done', async () => {
  const list = (await api('GET', '/followups', { token: T.phc })).body;
  const mine = list.find((f) => f.patient_id === T.pat.id);
  assert.ok(mine && mine.due === T.due && mine.overdue === false);
  assert.equal(mine.phone, '9900112233');
  assert.ok(list.some((f) => f.uid === 'AV-000001'), 'seeded demo follow-up');
  assert.deepEqual((await api('GET', '/followups', { token: T.hosp })).body.filter((f) => f.patient_id === T.pat.id), [], 'other facility sees nothing');
  assert.equal((await api('POST', `/encounters/${T.enc.id}/followup-done`, { token: T.hosp })).status, 404);
  assert.equal((await api('POST', `/encounters/${T.enc.id}/followup-done`, { token: T.phc })).status, 200);
  assert.ok(!(await api('GET', '/followups', { token: T.phc })).body.some((f) => f.patient_id === T.pat.id));
  // a later consultation also clears an open follow-up (seeded patient AV-000001)
  const seeded = (await api('GET', '/patients?q=AV-000001', { token: T.phc })).body[0];
  const fd = new FormData(); fd.append('symptoms', 'Review'); fd.append('diagnosis', 'Improving'); fd.append('prescriptions', '[]'); fd.append('tests', '[]');
  assert.equal((await api('POST', `/patients/${seeded.id}/encounters`, { token: T.phc, form: fd })).status, 201);
  assert.ok(!(await api('GET', '/followups', { token: T.phc })).body.some((f) => f.uid === 'AV-000001'));
});

/* ---------- schemes ---------- */
test('public scheme directory and anonymous eligibility check', async () => {
  const r = await fetch(`${BASE}/api/public/schemes`); const d = await r.json();
  assert.ok(d.schemes.length >= 30 && d.helplines.some((h) => h.number === '14555') && d.reviewed);
  assert.ok(d.schemes.every((s) => !('match' in s)));
  const m = await api('POST', '/public/schemes/match', { body: { age: 72, gender: 'Female', state: 'Karnataka', household: 'bpl', conditions: ['Hypertension'] } });
  assert.equal(m.status, 200);
  const likely = m.body.matches.filter((x) => x.level === 'likely').map((x) => x.id);
  for (const id of ['pmjay', 'vayvandana', 'abark', 'nphce', 'npncd', 'gruha']) assert.ok(likely.includes(id), id);
});

test('patient scheme panel: matches use DOB-derived age; enrolment tracking with encrypted reference', async () => {
  const s = await api('GET', `/patients/${T.old.id}/schemes`, { token: T.phc });
  assert.equal(s.status, 200);
  assert.equal(s.body.profile.age, new Date().getFullYear() - 1954 - (new Date() < new Date(new Date().getFullYear(), 10, 2) ? 1 : 0));
  assert.ok(s.body.matches.some((m) => m.id === 'vayvandana' && m.level === 'likely'));
  const o = await api('POST', `/patients/${T.old.id}/schemes/match`, { token: T.phc, body: { household: 'bpl', pregnant: true, employment: 'hacker' } });
  assert.equal(o.body.profile.household, 'bpl'); assert.equal(o.body.profile.employment, '', 'invalid override ignored');
  assert.ok(o.body.matches.some((m) => m.id === 'jsy'));

  assert.equal((await api('PUT', `/patients/${T.old.id}/schemes/nonsense`, { token: T.phc, body: { status: 'Enrolled' } })).status, 404);
  assert.equal((await api('PUT', `/patients/${T.old.id}/schemes/pmjay`, { token: T.phc, body: { status: 'Bogus' } })).status, 400);
  const put = await api('PUT', `/patients/${T.old.id}/schemes/vayvandana`, { token: T.phc, body: { status: 'Enrolled', reference: 'VV-12345-678', note: 'Card issued at CSC' } });
  assert.equal(put.status, 200); assert.equal(put.body.enrolments[0].reference, 'VV-12345-678'); assert.equal(put.body.enrolments[0].scheme_name, 'Ayushman Vay Vandana (age 70 and above)');
  await api('PUT', `/patients/${T.old.id}/schemes/vayvandana`, { token: T.phc, body: { status: 'Enrolled', reference: 'VV-99999', note: '' } });
  const after = (await api('GET', `/patients/${T.old.id}/schemes`, { token: T.phc })).body.enrolments;
  assert.equal(after.length, 1, 'upsert, not duplicate'); assert.equal(after[0].reference, 'VV-99999');
  if (sqlite) assert.ok(rawDb().prepare('SELECT reference FROM patient_schemes').get().reference.startsWith('enc1:'));
  assert.equal((await api('GET', `/patients/${T.old.id}/schemes`, { token: T.hosp })).status, 404, 'no access without referral/scan');
  assert.equal((await api('GET', `/patients/${T.old.id}/schemes`, { token: T.admin })).status, 403);
  const stats = (await api('GET', '/stats', { token: T.admin })).body.cards;
  assert.equal(stats.find((c) => c.label === 'Scheme enrolments recorded').value, 1);
});

/* ---------- referral flow shows DOB and schemes to the hospital; tracking uses the phone index ---------- */
test('referral: hospital sees DOB, age and scheme cards; patient tracking works with the phone number', async () => {
  const hosp = (await api('GET', '/facilities?type=DISTRICT', { token: T.phc })).body.find((f) => f.name.includes('Dharwad'));
  const enc = (await api('GET', `/patients/${T.old.id}`, { token: T.phc })).body.encounters;
  const fd = new FormData(); fd.append('symptoms', 'Weakness'); fd.append('diagnosis', 'Anaemia'); fd.append('prescriptions', '[]'); fd.append('tests', '[]');
  const e = await api('POST', `/patients/${T.old.id}/encounters`, { token: T.phc, form: fd });
  assert.equal(e.status, 201); assert.equal(enc.length, 0);
  const ref = await api('POST', '/referrals', { token: T.phc, body: { patient_id: T.old.id, encounter_id: e.body.id, to_facility_id: hosp.id, department: 'Medicine', urgency: 'Urgent', reason: 'Needs work-up', valid_days: 7 } });
  assert.equal(ref.status, 201, JSON.stringify(ref.body));
  assert.equal((await api('GET', `/referrals/${ref.body.referral.id}`, { token: T.hosp })).status, 404, 'not visible until scanned');
  let token = null;
  if (sqlite) token = sec.decrypt(rawDb().prepare('SELECT token_enc FROM referrals WHERE id=?').get(ref.body.referral.id).token_enc);
  if (token) {
    assert.equal((await api('POST', '/referrals/scan', { token: T.hosp, body: { token } })).status, 200);
    const view = await api('GET', `/referrals/${ref.body.referral.id}`, { token: T.hosp });
    assert.equal(view.body.patient.dob, '1954-11-02'); assert.ok(view.body.patient.age >= 71);
    assert.equal(view.body.schemes[0].scheme_id, 'vayvandana'); assert.equal(view.body.schemes[0].reference, 'VV-99999');
    assert.ok(!('phone_idx' in view.body.patient));
    // the scan also lets the hospital open the schemes panel
    assert.equal((await api('GET', `/patients/${T.old.id}/schemes`, { token: T.hosp })).status, 200);
  }
  const tr = await api('POST', '/public/track', { body: { ref_no: ref.body.referral.ref_no, phone: '99001 12244' } });
  assert.equal(tr.status, 200); assert.equal(tr.body.ref_no, ref.body.referral.ref_no);
  assert.ok(!JSON.stringify(tr.body).includes('1954'), 'tracking exposes no DOB');
  assert.equal((await api('POST', '/public/track', { body: { ref_no: ref.body.referral.ref_no, phone: '9900112233' } })).status, 404, "another patient's phone");
  // admin sees routing only
  const adm = await api('GET', `/referrals/${ref.body.referral.id}`, { token: T.admin });
  assert.ok(!adm.body.patient && !adm.body.schemes);
});

test('patient identity QR link opens the record; health card data is returned', async () => {
  const q = await api('GET', `/patients/${T.pat.id}/qr`, { token: T.phc });
  assert.equal(q.body.card.dob, '1985-07-20'); assert.equal(q.body.card.blood_group, 'O+');
  const tok = q.body.link.split('/#/p/')[1];
  const sc = await api('POST', '/patient-qr/scan', { token: T.hosp, body: { token: tok } });
  assert.equal(sc.status, 200);
  assert.equal((await api('GET', `/patients/${T.pat.id}`, { token: T.hosp })).body.patient.dob, '1985-07-20');
});

test('audit log records the new security events', async () => {
  const actions = new Set((await api('GET', '/admin/logs?limit=500', { token: T.admin })).body.map((l) => l.action));
  for (const a of ['ACCOUNT_LOCKED', 'ADMIN_UNLOCK', 'PASSWORD_CHANGED', 'UPDATE_PATIENT', 'UPDATE_PATIENT_SCHEME', 'FOLLOWUP_DONE'])
    assert.ok(actions.has(a), 'missing ' + a);
});

/* ---------- upgrading an existing database ---------- */
test('an older database with plain-text patients is encrypted on startup and stays searchable', { skip: !sqlite }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'av-legacy-'));
  const port = PORT + 1;
  let s = await startServer({}, dir, port); s.kill(); await new Promise((r) => s.on('exit', r)); // creates schema + seed
  const db = new sqlite.DatabaseSync(path.join(dir, 'arogya.db'));
  db.prepare(`INSERT INTO patients (uid,name,age,gender,phone,village,allergies,chronic_conditions,diseases,facility_id,created_by) VALUES ('AV-000099','Old Record',64,'Male','9811122233','Hulkoti','Penicillin','Asthma','["Asthma"]',1,2)`).run();
  db.close();
  s = await startServer({}, dir, port);
  try {
    const row = new sqlite.DatabaseSync(path.join(dir, 'arogya.db')).prepare("SELECT phone,allergies,chronic_conditions,diseases,phone_idx,dob FROM patients WHERE uid='AV-000099'").get();
    assert.ok(row.phone.startsWith('enc1:') && row.allergies.startsWith('enc1:') && row.diseases.startsWith('enc1:') && row.phone_idx.length === 64);
    assert.equal(row.dob, '');
    const t = (await api('POST', '/auth/login', { port, body: { email: 'phc@arogya.in', password: 'demo123' } })).body.token;
    const found = (await api('GET', '/patients?q=9811122233', { token: t, port })).body;
    assert.equal(found.length, 1); assert.equal(found[0].phone, '9811122233'); assert.equal(found[0].allergies, 'Penicillin'); assert.equal(found[0].age, 64); assert.equal(found[0].age_from_dob, false);
    const sch = await api('GET', `/patients/${found[0].id}/schemes`, { token: t, port });
    assert.ok(sch.body.matches.some((m) => m.id === 'asthma') === false);
    assert.equal(sch.status, 200);
  } finally { s.kill(); }
});

/* ---------- REQUIRE_2FA mode ---------- */
