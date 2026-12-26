const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const QRCode = require('qrcode');
const cfg = require('./config');
const { db, DATA_DIR } = require('./db');
const { seed } = require('./seed');
const sec = require('./security');
const totp = require('./totp');
const schemes = require('./schemes');

const { encrypt, decrypt, sha256, protect, reveal } = sec;
const { JWT_SECRET, REQUIRE_2FA, SESSION_HOURS, IDLE_MINUTES, MAX_FAILED_LOGINS, LOCKOUT_MINUTES } = cfg;
const ISSUER = 'Arogya Vahini';

if (seed()) console.log('Demo data created (password for all demo users: demo123).');

const app = express();
// Respect the single HTTPS reverse proxy commonly used for production deployments.
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self)',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'",
  });
  next();
});
// API responses can contain patient data: never let a browser or proxy cache them.
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

/* ---------- helpers ---------- */
const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
const wrap = (fn) => (req, res, next) => { try { Promise.resolve(fn(req, res, next)).catch(next); } catch (e) { next(e); } };
const clean = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
// QR links must point at the address people actually open. In GitHub Codespaces that address is derived from the environment.
const CODESPACES_URL = process.env.CODESPACE_NAME ? `https://${process.env.CODESPACE_NAME}-${process.env.PORT || 3000}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'}` : '';
const baseUrl = (req) => (process.env.PUBLIC_URL || CODESPACES_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
const ipOf = (req) => req.ip || req.socket.remoteAddress || '';
const log = (req, action, { referral_id = null, patient_id = null, detail = '' } = {}) =>
  db.prepare('INSERT INTO access_logs (user_id,referral_id,patient_id,action,detail,ip) VALUES (?,?,?,?,?,?)')
    .run(req.user ? req.user.id : null, referral_id, patient_id, action, detail, ipOf(req));
// Today's date in the server's local time zone (YYYY-MM-DD).
const localDate = (offsetDays = 0) => { const d = new Date(Date.now() + offsetDays * 864e5); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

const attempts = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  const e = attempts.get(key);
  if (!e || e.reset < now) { attempts.set(key, { count: 1, reset: now + windowMs }); return; }
  if (++e.count > max) throw httpError(429, 'Too many attempts. Please wait a few minutes and try again.');
}
setInterval(() => { const n = Date.now(); for (const [k, v] of attempts) if (v.reset < n) attempts.delete(k); }, 60000).unref();

/* ---------- authentication ---------- */
const USER_SQL = `SELECT u.id,u.name,u.email,u.role,u.facility_id,u.specialization,u.active,u.token_version,u.must_change_password,
  u.totp_enabled,u.last_login_at,u.previous_login_at,u.password_changed_at,f.name facility_name,f.type facility_type
  FROM users u LEFT JOIN facilities f ON f.id=u.facility_id WHERE u.id=?`;
const needsSetup = (u) => !!u.must_change_password || (REQUIRE_2FA && !u.totp_enabled);
const sessionToken = (u) => jwt.sign({ sub: u.id, tv: u.token_version, typ: 'session' }, JWT_SECRET, { expiresIn: `${SESSION_HOURS}h` });
const isLocked = (u) => !!u.locked_until && new Date(u.locked_until) > new Date();
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // keeps timing similar when the email is unknown

/**
 * Express middleware factory. `allowSetup` endpoints work while an account still has to change its temporary
 * password or enrol in two-step verification; everything else is blocked until that is done.
 */
function makeAuth(roles, allowSetup) {
  return (req, res, next) => {
    const h = req.get('authorization') || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return next(httpError(401, 'Please sign in to continue.'));
    let payload;
    try { payload = jwt.verify(token, JWT_SECRET); } catch { return next(httpError(401, 'Your session has expired. Please sign in again.')); }
    if (payload.typ !== 'session') return next(httpError(401, 'Your session has expired. Please sign in again.'));
    const user = db.prepare(USER_SQL).get(payload.sub);
    if (!user || !user.active) return next(httpError(401, 'This account is not active.'));
    if (user.token_version !== payload.tv) return next(httpError(401, 'You were signed out because your security settings changed. Please sign in again.'));
    if (!allowSetup && needsSetup(user)) return next(httpError(403, 'Finish securing your account first.', 'SETUP_REQUIRED'));
    if (roles.length && !roles.includes(user.role)) return next(httpError(403, 'Your role does not have access to this action.'));
    req.user = user;
    next();
  };
}
const auth = (...roles) => makeAuth(roles, false);
const authSetup = makeAuth([], true);

function publicUser(u) {
  const { token_version, must_change_password, totp_enabled, ...rest } = u; // eslint-disable-line no-unused-vars
  return {
    ...rest,
    security: {
      totp_enabled: !!totp_enabled, must_change_password: !!must_change_password, require_2fa: REQUIRE_2FA,
      setup_required: { password: !!must_change_password, twofa: REQUIRE_2FA && !totp_enabled },
      idle_minutes: IDLE_MINUTES,
    },
  };
}

function registerFailure(req, u, action) {
  const n = u.failed_attempts + 1;
  req.user = u;
  if (n >= MAX_FAILED_LOGINS) {
    db.prepare('UPDATE users SET failed_attempts=0, locked_until=? WHERE id=?').run(new Date(Date.now() + LOCKOUT_MINUTES * 60000).toISOString(), u.id);
    log(req, 'ACCOUNT_LOCKED', { detail: `after repeated failed ${action}` });
  } else {
    db.prepare('UPDATE users SET failed_attempts=? WHERE id=?').run(n, u.id);
  }
}
const lockedError = () => httpError(423, `This account is temporarily locked after repeated failed attempts. Try again in ${LOCKOUT_MINUTES} minutes, or ask an administrator to unlock it.`);

function finishLogin(req, res, u) {
  db.prepare(`UPDATE users SET failed_attempts=0, locked_until='', previous_login_at=last_login_at, last_login_at=datetime('now') WHERE id=?`).run(u.id);
  req.user = u;
  log(req, 'LOGIN');
  const fresh = db.prepare(USER_SQL).get(u.id);
  res.json({ token: sessionToken(fresh) });
}

/**
 * Checks a six-digit authenticator code or a one-time backup code for a user. Authenticator codes can be used
 * only once (the accepted time step is remembered); backup codes are burned on use.
 */
function checkSecondFactor(u, rawCode) {
  const code = clean(rawCode, 40);
  if (/^\d{3}\s?\d{3}$/.test(code)) {
    if (!u.totp_secret_enc) return { ok: false };
    const step = totp.verifyTotp(decrypt(u.totp_secret_enc), code, { lastStep: u.totp_last_step });
    if (step == null) return { ok: false };
    db.prepare('UPDATE users SET totp_last_step=? WHERE id=?').run(step, u.id);
    return { ok: true };
  }
  if (totp.looksLikeBackupCode(code)) {
    const r = db.prepare('UPDATE backup_codes SET used_at=datetime(\'now\') WHERE user_id=? AND code_hash=? AND used_at IS NULL')
      .run(u.id, sha256(totp.normalizeBackupCode(code)));
    return r.changes === 1 ? { ok: true, backup: true } : { ok: false };
  }
  return { ok: false };
}

app.post('/api/auth/login', wrap((req, res) => {
  limit('login:' + ipOf(req), 20, 10 * 60 * 1000);
  const email = clean(req.body.email, 200).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!u || !u.active) {
    bcrypt.compareSync(password, DUMMY_HASH);
    req.user = u || null;
    log(req, 'LOGIN_FAILED', { detail: email });
    throw httpError(401, 'Email or password is incorrect.');
  }
  if (isLocked(u)) { req.user = u; log(req, 'LOGIN_BLOCKED', { detail: 'account locked' }); throw lockedError(); }
  if (!bcrypt.compareSync(password, u.password_hash)) {
    registerFailure(req, u, 'sign-ins');
    log(req, 'LOGIN_FAILED', { detail: email });
    throw httpError(401, 'Email or password is incorrect.');
  }
  finishLogin(req, res, u);
}));

app.get('/api/auth/me', authSetup, (req, res) => res.json({ user: publicUser(req.user) }));
app.post('/api/auth/logout', authSetup, (req, res) => { log(req, 'LOGOUT'); res.json({ ok: true }); });

app.post('/api/auth/password', authSetup, wrap((req, res) => {
  limit('pw:' + req.user.id, 10, 15 * 60 * 1000);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  const current = typeof req.body.current === 'string' ? req.body.current : '';
  const next = typeof req.body.next === 'string' ? req.body.next : '';
  if (!bcrypt.compareSync(current, u.password_hash)) { log(req, 'PASSWORD_CHANGE_FAILED'); throw httpError(400, 'Your current password is not correct.'); }
  const problem = sec.passwordProblem(next, { email: u.email, name: u.name });
  if (problem) throw httpError(400, problem);
  if (bcrypt.compareSync(next, u.password_hash)) throw httpError(400, 'Choose a password different from your current one.');
  const tv = u.token_version + 1;
  db.prepare(`UPDATE users SET password_hash=?, must_change_password=0, password_changed_at=datetime('now'), token_version=? WHERE id=?`)
    .run(bcrypt.hashSync(next, 10), tv, u.id);
  log(req, 'PASSWORD_CHANGED');
  res.json({ token: sessionToken({ id: u.id, token_version: tv }) }); // other devices are signed out
}));

/* ----- two-step verification setup ----- */
async function newBackupCodes(userId) {
  const codes = totp.generateBackupCodes(8);
  db.transaction(() => {
    db.prepare('DELETE FROM backup_codes WHERE user_id=?').run(userId);
    for (const c of codes) db.prepare('INSERT INTO backup_codes (user_id, code_hash) VALUES (?,?)').run(userId, sha256(totp.normalizeBackupCode(c)));
  })();
  return codes;
}
const fullUser = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);
const confirmPassword = (u, pw) => { if (typeof pw !== 'string' || !bcrypt.compareSync(pw, u.password_hash)) throw httpError(400, 'Your password is not correct.'); };

/* ---------- patient data: dates of birth, protected fields ---------- */
function ageFromDob(dob, now = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age;
}
/** Returns the date in YYYY-MM-DD form if it is a real calendar date, not in the future, and within 120 years. */
function validDob(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  if (dt > new Date()) return null;
  return ageFromDob(str) <= 120 ? str : null;
}
/** Turns a stored patient row into what the API returns: decrypts protected fields and computes age from DOB. */
function shapePatient(row) {
  if (!row) return row;
  const { phone_idx, ...p } = row; // eslint-disable-line no-unused-vars
  p.phone = reveal(p.phone);
  p.dob = reveal(p.dob);
  p.allergies = reveal(p.allergies);
  p.chronic_conditions = reveal(p.chronic_conditions);
  p.diseases = reveal(p.diseases);
  p.age_from_dob = !!p.dob;
  if (p.dob) p.age = ageFromDob(p.dob);
  return p;
}
const diseaseList = (p) => { try { const a = JSON.parse(p.diseases || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

/** Validates the registration / edit form and returns clean values. Throws a friendly 400 on bad input. */
function patientInput(b) {
  const name = clean(b.name, 120), gender = clean(b.gender, 20), phone = clean(b.phone, 20).replace(/[\s-]+/g, '');
  if (name.length < 2) throw httpError(400, 'Enter the patient’s full name.');
  if (!['Male', 'Female', 'Other'].includes(gender)) throw httpError(400, 'Select the patient’s gender.');
  if (!/^\+?\d{10,13}$/.test(phone)) throw httpError(400, 'Enter a valid 10-digit mobile number.');
  let dob = '', age;
  const rawDob = clean(b.dob, 10);
  if (rawDob) {
    dob = validDob(rawDob);
    if (!dob) throw httpError(400, 'Enter a valid date of birth. It cannot be in the future.');
    age = ageFromDob(dob);
  } else {
    age = parseInt(b.age, 10);
    if (!Number.isInteger(age) || age < 0 || age > 120) throw httpError(400, 'Enter the date of birth, or an approximate age (0 to 120) if the exact date is not known.');
  }
  const diseases = Array.isArray(b.diseases) ? b.diseases.map((x) => clean(x, 100)).filter(Boolean).slice(0, 20) : [];
  return {
    name, gender, phone, dob, age, diseases,
    village: clean(b.village, 120), blood_group: clean(b.blood_group, 5), allergies: clean(b.allergies, 300),
    chronic_conditions: clean(b.chronic_conditions, 1000), state: clean(b.state, 80), district: clean(b.district, 100), taluk: clean(b.taluk, 100),
  };
}

/* ---------- access rules ---------- */
function canViewPatient(user, patient) {
  if (!patient || user.role === 'ADMIN') return false; // admins manage the system, not medical records
  if (patient.facility_id === user.facility_id) return true;
  if (db.prepare('SELECT 1 FROM patient_access_grants WHERE patient_id=? AND user_id=?').get(patient.id, user.id)) return true;
  if (user.role !== 'HOSPITAL_DOCTOR') return false;
  return !!db.prepare(`SELECT 1 FROM referrals WHERE patient_id=? AND to_facility_id=? AND accessed_at IS NOT NULL AND status!='Cancelled'`)
    .get(patient.id, user.facility_id);
}
const effectiveStatus = (r) => (r.status === 'Issued' && new Date(r.expires_at) < new Date() ? 'Expired' : r.status);

const REF_SELECT = `SELECT r.*, p.uid patient_uid, p.name patient_name,
  ff.name from_name, tf.name to_name, ub.name referred_by_name, ua.name accessed_by_name
  FROM referrals r JOIN patients p ON p.id=r.patient_id
  JOIN facilities ff ON ff.id=r.from_facility_id JOIN facilities tf ON tf.id=r.to_facility_id
  JOIN users ub ON ub.id=r.referred_by LEFT JOIN users ua ON ua.id=r.accessed_by`;

function shapeReferral(r, user) {
  const out = { ...r, status_effective: effectiveStatus(r) };
  delete out.token_hash; delete out.token_enc;
  if (user.role === 'ADMIN') { delete out.patient_name; delete out.reason; } // admins see routing metadata only
  return out;
}
function canSeeReferral(user, r) {
  if (user.role === 'ADMIN') return true;
  if (user.role === 'PHC_DOCTOR') return r.from_facility_id === user.facility_id;
  if (user.role === 'HOSPITAL_DOCTOR') return r.to_facility_id === user.facility_id && !!r.accessed_at;
  return false;
}
function encounterBundle(encId) {
  const e = db.prepare(`SELECT e.*, u.name doctor_name, f.name facility_name FROM encounters e
    JOIN users u ON u.id=e.doctor_id JOIN facilities f ON f.id=e.facility_id WHERE e.id=?`).get(encId);
  if (!e) return null;
  e.prescriptions = db.prepare('SELECT * FROM prescriptions WHERE encounter_id=?').all(encId);
  e.tests = db.prepare('SELECT id,encounter_id,name,result,file_name,file_mime, (file_path IS NOT NULL) has_file FROM test_reports WHERE encounter_id=?').all(encId);
  return e;
}

/* ---------- reference data ---------- */
app.get('/api/facilities', auth(), (req, res) => {
  const type = req.query.type === 'DISTRICT' || req.query.type === 'PHC' ? req.query.type : null;
  res.json(type ? db.prepare('SELECT * FROM facilities WHERE type=? ORDER BY name').all(type) : db.prepare('SELECT * FROM facilities ORDER BY type,name').all());
});

/* ---------- dashboard ---------- */
app.get('/api/stats', auth(), (req, res) => {
  const u = req.user;
  const count = (sql, ...a) => db.prepare(sql).get(...a).c;
  let cards = [], where = '1=0', params = [];
  if (u.role === 'PHC_DOCTOR') {
    where = 'r.from_facility_id=?'; params = [u.facility_id];
    cards = [
      { label: 'Patients registered', value: count('SELECT COUNT(*) c FROM patients WHERE facility_id=?', u.facility_id) },
      { label: 'Consultations recorded', value: count('SELECT COUNT(*) c FROM encounters WHERE facility_id=?', u.facility_id) },
      { label: 'Referrals issued', value: count('SELECT COUNT(*) c FROM referrals WHERE from_facility_id=?', u.facility_id) },
      { label: 'Waiting to be scanned', value: count(`SELECT COUNT(*) c FROM referrals WHERE from_facility_id=? AND status='Issued' AND expires_at>?`, u.facility_id, new Date().toISOString()) },
    ];
  } else if (u.role === 'HOSPITAL_DOCTOR') {
    where = 'r.to_facility_id=? AND r.accessed_at IS NOT NULL'; params = [u.facility_id];
    cards = [
      { label: 'Referrals received', value: count('SELECT COUNT(*) c FROM referrals WHERE to_facility_id=? AND accessed_at IS NOT NULL', u.facility_id) },
      { label: 'In treatment', value: count(`SELECT COUNT(*) c FROM referrals WHERE to_facility_id=? AND status IN ('Received','In Treatment')`, u.facility_id) },
      { label: 'Completed', value: count(`SELECT COUNT(*) c FROM referrals WHERE to_facility_id=? AND status='Completed'`, u.facility_id) },
      { label: 'Emergency cases', value: count(`SELECT COUNT(*) c FROM referrals WHERE to_facility_id=? AND urgency='Emergency' AND accessed_at IS NOT NULL`, u.facility_id) },
    ];
  } else {
    where = '1=1';
    cards = [
      { label: 'Facilities', value: count('SELECT COUNT(*) c FROM facilities') },
      { label: 'Active staff accounts', value: count('SELECT COUNT(*) c FROM users WHERE active=1') },
      { label: 'Staff with two-step verification', value: count('SELECT COUNT(*) c FROM users WHERE active=1 AND totp_enabled=1') },
      { label: 'Referrals in the system', value: count('SELECT COUNT(*) c FROM referrals') },
      { label: 'Record accesses logged', value: count(`SELECT COUNT(*) c FROM access_logs WHERE action LIKE 'SCAN%' OR action LIKE 'VIEW%'`) },
      { label: 'Scheme enrolments recorded', value: count(`SELECT COUNT(*) c FROM patient_schemes WHERE status='Enrolled'`) },
    ];
  }
  const by_status = db.prepare(`SELECT r.status, COUNT(*) c FROM referrals r WHERE ${where} GROUP BY r.status`).all(...params);
  const recent = db.prepare(`${REF_SELECT} WHERE ${where.replace(/\br\./g, 'r.')} ORDER BY r.created_at DESC, r.id DESC LIMIT 6`).all(...params).map((r) => shapeReferral(r, u));
  res.json({ cards, by_status, recent });
});

/* ---------- patients ---------- */
app.get('/api/patients', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), (req, res) => {
  const raw = clean(req.query.q, 100);
  const rows = db.prepare(`SELECT p.*, f.name facility_name,
      (SELECT COUNT(*) FROM encounters e WHERE e.patient_id=p.id) visits,
      (SELECT COUNT(*) FROM referrals r WHERE r.patient_id=p.id) referrals
    FROM patients p JOIN facilities f ON f.id=p.facility_id
    WHERE (p.facility_id=@fid OR p.id IN (SELECT patient_id FROM referrals WHERE to_facility_id=@fid AND accessed_at IS NOT NULL AND status!='Cancelled'))
      AND (p.name LIKE @q OR p.uid LIKE @q OR p.village LIKE @q OR (@idx != '' AND p.phone_idx=@idx))
    ORDER BY p.created_at DESC, p.id DESC LIMIT 200`).all({ fid: req.user.facility_id, q: `%${raw}%`, idx: sec.phoneIndex(raw) });
  res.json(rows.map(shapePatient));
});

app.post('/api/patients', auth('PHC_DOCTOR'), wrap((req, res) => {
  const v = patientInput(req.body);
  const dup = db.prepare('SELECT uid FROM patients WHERE phone_idx=? AND lower(name)=lower(?) AND facility_id=?').get(sec.phoneIndex(v.phone), v.name, req.user.facility_id);
  if (dup) throw httpError(409, `This patient is already registered as ${dup.uid}.`);
  const id = db.transaction(() => {
    const pid = db.prepare(`INSERT INTO patients (uid,name,age,gender,phone,phone_idx,dob,village,blood_group,allergies,chronic_conditions,state,district,taluk,diseases,facility_id,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run('tmp' + crypto.randomBytes(6).toString('hex'), v.name, v.age, v.gender, protect(v.phone), sec.phoneIndex(v.phone), protect(v.dob),
      v.village, v.blood_group, protect(v.allergies), protect(v.chronic_conditions), v.state, v.district, v.taluk, protect(JSON.stringify(v.diseases)), req.user.facility_id, req.user.id).lastInsertRowid;
    db.prepare('UPDATE patients SET uid=? WHERE id=?').run('AV-' + String(pid).padStart(6, '0'), pid);
    const patientToken = crypto.randomBytes(24).toString('base64url');
    db.prepare('INSERT INTO patient_qr_tokens (patient_id,token_hash,token_enc) VALUES (?,?,?)').run(pid, sha256(patientToken), encrypt(patientToken));
    return pid;
  })();
  log(req, 'CREATE_PATIENT', { patient_id: id });
  res.status(201).json(shapePatient(db.prepare('SELECT * FROM patients WHERE id=?').get(id)));
}));

// Correct a patient's details (for example to add or fix a date of birth). Only the registering facility may edit.
app.put('/api/patients/:id', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), wrap((req, res) => {
  const before = db.prepare('SELECT * FROM patients WHERE id=?').get(req.params.id);
  if (!before || before.facility_id !== req.user.facility_id) throw httpError(404, 'Patient not found, or only the registering facility can edit this record.');
  const old = shapePatient(before);
  const v = patientInput(req.body);
  const dup = db.prepare('SELECT uid FROM patients WHERE phone_idx=? AND lower(name)=lower(?) AND facility_id=? AND id!=?').get(sec.phoneIndex(v.phone), v.name, req.user.facility_id, before.id);
  if (dup) throw httpError(409, `Another patient with this name and phone is already registered as ${dup.uid}.`);
  db.prepare(`UPDATE patients SET name=?,age=?,gender=?,phone=?,phone_idx=?,dob=?,village=?,blood_group=?,allergies=?,chronic_conditions=?,state=?,district=?,taluk=?,diseases=? WHERE id=?`)
    .run(v.name, v.age, v.gender, protect(v.phone), sec.phoneIndex(v.phone), protect(v.dob), v.village, v.blood_group, protect(v.allergies), protect(v.chronic_conditions),
      v.state, v.district, v.taluk, protect(JSON.stringify(v.diseases)), before.id);
  // The audit log records WHICH fields changed, never the values.
  const changed = ['name', 'gender', 'phone', 'dob', 'village', 'blood_group', 'allergies', 'chronic_conditions', 'state', 'district', 'taluk'].filter((k) => (old[k] || '') !== (v[k] || ''));
  if (JSON.stringify(diseaseList(old)) !== JSON.stringify(v.diseases)) changed.push('diseases');
  log(req, 'UPDATE_PATIENT', { patient_id: before.id, detail: changed.join(', ') || 'no changes' });
  res.json(shapePatient(db.prepare('SELECT * FROM patients WHERE id=?').get(before.id)));
}));

// Reference catalog for forms.
app.get('/api/catalog', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), (req, res) => {
  res.json({ diseases: ['Diabetes','Hypertension','Tuberculosis (TB)','Malaria','Dengue','Typhoid','Asthma','COPD','Pneumonia','Heart disease','Heart attack','Chronic kidney disease','Kidney stones','Stroke','Epilepsy','Anaemia','Thyroid disorder','Cancer','Arthritis','Eczema','Psoriasis','Gastritis','Peptic ulcer','Hepatitis','HIV','Other'], chronic: ['Diabetes','Hypertension','Heart disease','Chronic kidney disease','Asthma','COPD','Thyroid disorder','Cancer','Epilepsy','Arthritis','HIV','Other'], states: ['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Delhi','Jammu and Kashmir','Ladakh'] });
});
app.get('/api/doctors', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), (req, res) => {
  const q = `%${clean(req.query.q, 80)}%`;
  res.json(db.prepare(`SELECT u.id,u.name,u.specialization,f.name facility_name,f.type facility_type,f.district,f.address
    FROM users u JOIN facilities f ON f.id=u.facility_id WHERE u.active=1 AND u.role IN ('PHC_DOCTOR','HOSPITAL_DOCTOR')
    AND (u.name LIKE ? OR u.specialization LIKE ? OR f.name LIKE ? OR f.district LIKE ?) ORDER BY f.district,f.name,u.name LIMIT 150`).all(q, q, q, q));
});
app.get('/api/patients/:id/qr', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), wrap(async (req, res) => {
  const patient = db.prepare('SELECT * FROM patients WHERE id=?').get(req.params.id);
  if (!patient || !canViewPatient(req.user, patient)) throw httpError(404, 'Patient not found or access denied.');
  let row = db.prepare('SELECT * FROM patient_qr_tokens WHERE patient_id=?').get(patient.id);
  if (!row) { const t = crypto.randomBytes(24).toString('base64url'); db.prepare('INSERT INTO patient_qr_tokens(patient_id,token_hash,token_enc) VALUES(?,?,?)').run(patient.id, sha256(t), encrypt(t)); row = db.prepare('SELECT * FROM patient_qr_tokens WHERE patient_id=?').get(patient.id); }
  const link = `${baseUrl(req)}/#/p/${decrypt(row.token_enc)}`;
  log(req, 'PATIENT_QR_VIEW', { patient_id: patient.id });
  const p = shapePatient(patient);
  res.json({ qr: await QRCode.toDataURL(link, { width: 280, margin: 2 }), link, uid: patient.uid,
    card: { name: p.name, dob: p.dob, age: p.age, age_from_dob: p.age_from_dob, blood_group: p.blood_group, allergies: p.allergies, gender: p.gender } });
}));
app.post('/api/patient-qr/scan', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), wrap((req, res) => {
  limit('patient-qr:' + req.user.id + ':' + ipOf(req), 30, 5 * 60 * 1000);
  const token = clean(req.body.token, 200);
  if (!/^[A-Za-z0-9_-]{24,200}$/.test(token)) { log(req, 'PATIENT_QR_INVALID'); throw httpError(400, 'This is not a valid patient identity QR. Scan the original QR or paste its complete secure link.'); }
  const row = db.prepare('SELECT patient_id FROM patient_qr_tokens WHERE token_hash=?').get(sha256(token));
  const patient = row && db.prepare('SELECT * FROM patients WHERE id=?').get(row.patient_id);
  if (!patient) { log(req, 'PATIENT_QR_INVALID'); throw httpError(404, 'Patient QR code is invalid or has been replaced. Ask the registering health centre for a fresh QR.'); }
  db.prepare('INSERT OR IGNORE INTO patient_access_grants(patient_id,user_id) VALUES(?,?)').run(patient.id, req.user.id);
  log(req, 'PATIENT_QR_SCAN', { patient_id: patient.id }); res.json({ patient_id: patient.id, patient_uid: patient.uid });
}));

app.get('/api/patients/:id', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), wrap((req, res) => {
  const p = db.prepare('SELECT p.*, f.name facility_name FROM patients p JOIN facilities f ON f.id=p.facility_id WHERE p.id=?').get(req.params.id);
  if (!p || !canViewPatient(req.user, p)) throw httpError(404, 'Patient not found, or you do not have access to this record.');
  const encounters = db.prepare('SELECT id FROM encounters WHERE patient_id=? ORDER BY created_at DESC, id DESC').all(p.id).map((e) => encounterBundle(e.id));
  const referrals = db.prepare(`${REF_SELECT} WHERE r.patient_id=? ORDER BY r.created_at DESC, r.id DESC`).all(p.id)
    .filter((r) => canSeeReferral(req.user, r)).map((r) => shapeReferral(r, req.user));
  if (p.facility_id !== req.user.facility_id) log(req, 'VIEW_PATIENT', { patient_id: p.id });
  res.json({ patient: shapePatient(p), encounters, referrals, can_edit: p.facility_id === req.user.facility_id });
}));

/* ---------- government health schemes ---------- */
const publicScheme = (s) => s;
db.exec('CREATE TABLE IF NOT EXISTS custom_schemes (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
for (const row of db.prepare('SELECT data FROM custom_schemes').all()) schemes.SCHEMES.push(JSON.parse(row.data));

app.post('/api/admin/schemes', auth('ADMIN'), wrap((req, res) => {
  const b = req.body || {};
  const lines = (v) => String(v || '').split('\n').map((x) => clean(x, 300)).filter(Boolean).slice(0, 12);
  const name = clean(b.name, 120), summary = clean(b.summary, 600), website = clean(b.website, 200);
  if (!name || !summary) throw httpError(400, 'Enter the scheme name and a short summary.');
  if (!/^https:\/\/[^\s"'<>]+$/.test(website)) throw httpError(400, 'Enter the official https:// website.');
  if (!schemes.CATEGORIES.includes(b.category)) throw httpError(400, 'Choose a category.');
  const s = { id: 'custom-' + crypto.randomBytes(5).toString('hex'), custom: true,
    level: b.level === 'Central' ? 'Central' : 'Karnataka', categories: [b.category], name, summary, website,
    helpline: clean(b.helpline, 30), benefits: lines(b.benefits), eligibility: lines(b.eligibility),
    apply: lines(b.apply), documents: lines(b.documents),
    minAge: Number(b.minAge) || 0, maxAge: Number(b.maxAge) || 130 };
  db.prepare('INSERT INTO custom_schemes (id, data) VALUES (?, ?)').run(s.id, JSON.stringify(s));
  schemes.SCHEMES.push(s);
  res.status(201).json(s);
}));
app.delete('/api/admin/schemes/:id', auth('ADMIN'), wrap((req, res) => {
  const i = schemes.SCHEMES.findIndex((s) => s.custom && s.id === req.params.id);
  if (i < 0) throw httpError(404, 'Only schemes you added can be removed.');
  if (db.prepare('SELECT 1 FROM patient_schemes WHERE scheme_id=?').get(req.params.id))
    throw httpError(409, 'Patients are recorded under this scheme, so it cannot be removed.');
  db.prepare('DELETE FROM custom_schemes WHERE id=?').run(req.params.id);
  schemes.SCHEMES.splice(i, 1);
  res.json({ ok: true });
}));
app.get('/api/public/schemes', (req, res) => res.json({ reviewed: schemes.REVIEWED, categories: schemes.CATEGORIES, schemes: schemes.SCHEMES.map(publicScheme), helplines: schemes.HELPLINES }));
// Anonymous eligibility check. Nothing is stored and no patient data is involved.
app.post('/api/public/schemes/match', wrap((req, res) => {
  limit('schemes:' + ipOf(req), 60, 10 * 60 * 1000);
  const profile = schemes.normalizeProfile(req.body || {});
  res.json({ profile, matches: schemes.matchSchemes(profile) });
}));

const OVERRIDE_KEYS = ['pregnant', 'lactating', 'household', 'employment', 'disability'];
function patientProfile(p, overrides = {}) {
  const conditions = [...diseaseList(p), ...String(p.chronic_conditions || '').split(',')];
  const o = {}; for (const k of OVERRIDE_KEYS) if (overrides[k] !== undefined) o[k] = overrides[k];
  return schemes.normalizeProfile({ age: p.age, gender: p.gender, state: p.state || 'Karnataka', conditions, ...o });
}
function enrolmentsFor(patientId) {
  return db.prepare(`SELECT s.*, u.name updated_by_name FROM patient_schemes s JOIN users u ON u.id=s.updated_by WHERE s.patient_id=? ORDER BY s.updated_at DESC, s.id DESC`).all(patientId)
    .map((r) => ({ ...r, reference: reveal(r.reference), scheme_name: (schemes.schemeById(r.scheme_id) || {}).name || r.scheme_id }));
}
function accessiblePatient(req) {
  const p = db.prepare('SELECT * FROM patients WHERE id=?').get(req.params.id);
  if (!p || !canViewPatient(req.user, p)) throw httpError(404, 'Patient not found, or you do not have access to this record.');
  return p;
}
const DOCTORS = ['PHC_DOCTOR', 'HOSPITAL_DOCTOR'];
app.get('/api/patients/:id/schemes', auth(...DOCTORS), wrap((req, res) => {
  const p = shapePatient(accessiblePatient(req));
  const profile = patientProfile(p);
  res.json({ profile, matches: schemes.matchSchemes(profile), enrolments: enrolmentsFor(p.id) });
}));
app.post('/api/patients/:id/schemes/match', auth(...DOCTORS), wrap((req, res) => {
  const p = shapePatient(accessiblePatient(req));
  const profile = patientProfile(p, req.body || {});
  res.json({ profile, matches: schemes.matchSchemes(profile) });
}));
const ENROL_STATUS = ['Screened', 'Applied', 'Enrolled', 'Not eligible'];
app.put('/api/patients/:id/schemes/:schemeId', auth(...DOCTORS), wrap((req, res) => {
  const p = accessiblePatient(req);
  const s = schemes.schemeById(req.params.schemeId);
  if (!s) throw httpError(404, 'Unknown scheme.');
  const status = clean(req.body.status, 20);
  if (!ENROL_STATUS.includes(status)) throw httpError(400, 'Choose a status.');
  const reference = clean(req.body.reference, 40), note = clean(req.body.note, 300);
  db.prepare(`INSERT INTO patient_schemes (patient_id,scheme_id,status,reference,note,updated_by) VALUES (?,?,?,?,?,?)
    ON CONFLICT(patient_id,scheme_id) DO UPDATE SET status=excluded.status, reference=excluded.reference, note=excluded.note, updated_by=excluded.updated_by, updated_at=datetime('now')`)
    .run(p.id, s.id, status, protect(reference), note, req.user.id);
  log(req, 'UPDATE_PATIENT_SCHEME', { patient_id: p.id, detail: `${s.name}: ${status}` });
  res.json({ enrolments: enrolmentsFor(p.id) });
}));
app.delete('/api/patients/:id/schemes/:schemeId', auth(...DOCTORS), wrap((req, res) => {
  const p = accessiblePatient(req);
  const r = db.prepare('DELETE FROM patient_schemes WHERE patient_id=? AND scheme_id=?').run(p.id, req.params.schemeId);
  if (r.changes) log(req, 'REMOVE_PATIENT_SCHEME', { patient_id: p.id, detail: req.params.schemeId });
  res.json({ enrolments: enrolmentsFor(p.id) });
}));

/* ---------- consultations (history, diagnosis, prescriptions, test reports) ---------- */
const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(DATA_DIR, 'uploads'),
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex')),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => cb(null, ['application/pdf', 'image/png', 'image/jpeg'].includes(file.mimetype)),
});

app.post('/api/patients/:id/encounters', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), upload.any(), wrap((req, res) => {
  const cleanup = () => (req.files || []).forEach((f) => fs.unlink(f.path, () => {}));
  try {
    const p = db.prepare('SELECT * FROM patients WHERE id=?').get(req.params.id);
    if (!p || !canViewPatient(req.user, p)) throw httpError(404, 'Patient not found, or you do not have access to this record.');
    const b = req.body;
    const symptoms = clean(b.symptoms), diagnosis = clean(b.diagnosis);
    if (!symptoms) throw httpError(400, 'Describe the symptoms.');
    if (!diagnosis) throw httpError(400, 'Enter a diagnosis.');
    const followUp = clean(b.follow_up_date, 10);
    if (followUp && (!validFutureDate(followUp))) throw httpError(400, 'Enter a valid follow-up date within the next two years.');
    let rx = [], tests = [];
    try { rx = JSON.parse(b.prescriptions || '[]'); tests = JSON.parse(b.tests || '[]'); } catch { throw httpError(400, 'Prescriptions or tests could not be read.'); }
    if (!Array.isArray(rx) || !Array.isArray(tests) || rx.length > 30 || tests.length > 20) throw httpError(400, 'Too many prescription or test entries.');
    // Check what the files really are, then encrypt them on disk before anything is saved.
    for (const f of req.files || []) {
      const buf = fs.readFileSync(f.path);
      if (sec.sniffMime(buf) !== f.mimetype) throw httpError(400, `${path.basename(f.originalname)} is not a genuine PDF, PNG or JPG file.`);
      fs.writeFileSync(f.path, sec.sealBuffer(buf));
    }
    const files = Object.fromEntries((req.files || []).map((f) => [f.fieldname, f]));
    const id = db.transaction(() => {
      const eid = db.prepare(`INSERT INTO encounters (patient_id,facility_id,doctor_id,symptoms,history,vitals,diagnosis,follow_up_date) VALUES (?,?,?,?,?,?,?,?)`)
        .run(p.id, req.user.facility_id, req.user.id, symptoms, clean(b.history), clean(b.vitals, 400), diagnosis, followUp).lastInsertRowid;
      for (const m of rx) {
        const medicine = clean(m.medicine, 150);
        if (!medicine) continue;
        db.prepare('INSERT INTO prescriptions (encounter_id,medicine,dosage,frequency,duration,notes) VALUES (?,?,?,?,?,?)')
          .run(eid, medicine, clean(m.dosage, 80), clean(m.frequency, 80), clean(m.duration, 80), clean(m.notes, 300));
      }
      for (const t of tests) {
        const name = clean(t.name, 150);
        if (!name) continue;
        const f = t.fileKey ? files[t.fileKey] : null;
        db.prepare('INSERT INTO test_reports (encounter_id,name,result,file_path,file_name,file_mime) VALUES (?,?,?,?,?,?)')
          .run(eid, name, clean(t.result, 600), f ? f.filename : null, f ? path.basename(f.originalname).slice(0, 150) : null, f ? f.mimetype : null);
        if (f) delete files[t.fileKey];
      }
      return eid;
    })();
    Object.values(files).forEach((f) => fs.unlink(f.path, () => {})); // files not attached to any test
    log(req, 'CREATE_ENCOUNTER', { patient_id: p.id, detail: `encounter ${id}` });
    res.status(201).json(encounterBundle(id));
  } catch (e) { cleanup(); throw e; }
}));
function validFutureDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return false;
  return s >= localDate(-1) && s <= localDate(731);
}

app.get('/api/reports/:id/file', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), wrap((req, res) => {
  const t = db.prepare(`SELECT t.*, e.patient_id FROM test_reports t JOIN encounters e ON e.id=t.encounter_id WHERE t.id=?`).get(req.params.id);
  const p = t && db.prepare('SELECT * FROM patients WHERE id=?').get(t.patient_id);
  if (!t || !t.file_path || !canViewPatient(req.user, p)) throw httpError(404, 'Report file not found.');
  const file = path.join(DATA_DIR, 'uploads', path.basename(t.file_path));
  if (!fs.existsSync(file)) throw httpError(404, 'Report file not found.');
  log(req, 'VIEW_REPORT_FILE', { patient_id: p.id, detail: t.name });
  res.set({ 'Content-Type': t.file_mime, 'Content-Disposition': `inline; filename="${encodeURIComponent(t.file_name || 'report')}"`, 'Cache-Control': 'no-store' });
  res.send(sec.openBuffer(fs.readFileSync(file)));
}));

/* ---------- follow-up reminders ---------- */
app.get('/api/followups', auth(...DOCTORS), (req, res) => {
  const today = localDate();
  const rows = db.prepare(`SELECT e.id encounter_id, e.follow_up_date due, e.diagnosis, p.id patient_id, p.uid, p.name, p.phone
    FROM encounters e JOIN patients p ON p.id=e.patient_id
    WHERE e.facility_id=? AND e.follow_up_date!='' AND e.follow_up_done=0 AND e.follow_up_date<=?
      AND NOT EXISTS (SELECT 1 FROM encounters e2 WHERE e2.patient_id=e.patient_id AND e2.facility_id=e.facility_id AND e2.id>e.id)
    ORDER BY e.follow_up_date, e.id LIMIT 50`).all(req.user.facility_id, localDate(14));
  res.json(rows.map((r) => ({ ...r, phone: reveal(r.phone), overdue: r.due < today, due_today: r.due === today })));
});
app.post('/api/encounters/:id/followup-done', auth(...DOCTORS), wrap((req, res) => {
  const e = db.prepare('SELECT * FROM encounters WHERE id=?').get(req.params.id);
  if (!e || e.facility_id !== req.user.facility_id) throw httpError(404, 'Consultation not found at your facility.');
  db.prepare('UPDATE encounters SET follow_up_done=1 WHERE id=?').run(e.id);
  log(req, 'FOLLOWUP_DONE', { patient_id: e.patient_id });
  res.json({ ok: true });
}));

/* ---------- referrals ---------- */
function newRefNo() {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  for (;;) {
    const n = `REF-${d}-${crypto.randomInt(1000, 9999)}`;
    if (!db.prepare('SELECT 1 FROM referrals WHERE ref_no=?').get(n)) return n;
  }
}
const newToken = () => crypto.randomBytes(24).toString('base64url');
async function qrFor(req, token) {
  const url = `${baseUrl(req)}/#/r/${token}`;
  return QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 360, color: { dark: '#1f3a3d', light: '#ffffff' } });
}
const getReferralRow = (id) => db.prepare(`${REF_SELECT} WHERE r.id=?`).get(id);
const addEvent = (rid, uid, status, note = '') =>
  db.prepare('INSERT INTO referral_events (referral_id,user_id,status,note) VALUES (?,?,?,?)').run(rid, uid, status, note);

app.post('/api/referrals', auth('PHC_DOCTOR'), wrap(async (req, res) => {
  const b = req.body;
  const p = db.prepare('SELECT * FROM patients WHERE id=?').get(b.patient_id);
  if (!p || p.facility_id !== req.user.facility_id) throw httpError(404, 'Patient not found at your health centre.');
  const enc = db.prepare('SELECT * FROM encounters WHERE id=? AND patient_id=?').get(b.encounter_id, p.id);
  if (!enc) throw httpError(400, 'Choose the consultation this referral is based on.');
  const to = db.prepare(`SELECT * FROM facilities WHERE id=? AND type='DISTRICT'`).get(b.to_facility_id);
  if (!to) throw httpError(400, 'Choose a district hospital to refer to.');
  const department = clean(b.department, 100), reason = clean(b.reason);
  if (!department) throw httpError(400, 'Enter the department or specialty.');
  if (!reason) throw httpError(400, 'Enter the reason for referral.');
  const urgency = ['Routine', 'Urgent', 'Emergency'].includes(b.urgency) ? b.urgency : 'Routine';
  const days = Math.min(Math.max(parseInt(b.valid_days, 10) || 14, 1), 90);
  const token = newToken();
  const id = db.transaction(() => {
    const rid = db.prepare(`INSERT INTO referrals (ref_no,patient_id,encounter_id,from_facility_id,to_facility_id,referred_by,department,urgency,reason,token_hash,token_enc,expires_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(newRefNo(), p.id, enc.id, req.user.facility_id, to.id, req.user.id, department, urgency, reason,
      sha256(token), encrypt(token), new Date(Date.now() + days * 864e5).toISOString()).lastInsertRowid;
    addEvent(rid, req.user.id, 'Issued', `Referred to ${to.name} (${department})`);
    return rid;
  })();
  log(req, 'CREATE_REFERRAL', { referral_id: id, patient_id: p.id });
  res.status(201).json({ referral: shapeReferral(getReferralRow(id), req.user), qr: await qrFor(req, token) });
}));

app.get('/api/referrals', auth(), (req, res) => {
  const u = req.user;
  const status = clean(req.query.status, 20);
  const q = `%${clean(req.query.q, 100)}%`;
  let rows = db.prepare(`${REF_SELECT} WHERE (r.ref_no LIKE @q OR p.name LIKE @q OR p.uid LIKE @q) ORDER BY r.created_at DESC, r.id DESC LIMIT 500`).all({ q });
  rows = rows.filter((r) => canSeeReferral(u, r));
  if (status) rows = rows.filter((r) => effectiveStatus(r) === status);
  res.json(rows.map((r) => shapeReferral(r, u)));
});

app.get('/api/referrals/:id', auth(), wrap((req, res) => {
  const r = getReferralRow(req.params.id);
  if (!r || !canSeeReferral(req.user, r)) throw httpError(404, 'Referral not found, or you do not have access to it.');
  const events = db.prepare(`SELECT e.*, u.name user_name FROM referral_events e LEFT JOIN users u ON u.id=e.user_id WHERE referral_id=? ORDER BY e.created_at, e.id`).all(r.id);
  const out = { referral: shapeReferral(r, req.user), events };
  if (req.user.role !== 'ADMIN') {
    const p = db.prepare('SELECT p.*, f.name facility_name FROM patients p JOIN facilities f ON f.id=p.facility_id WHERE p.id=?').get(r.patient_id);
    out.patient = shapePatient(p);
    out.encounter = encounterBundle(r.encounter_id);
    out.history = db.prepare('SELECT id FROM encounters WHERE patient_id=? AND id!=? ORDER BY created_at DESC, id DESC').all(p.id, r.encounter_id).map((e) => encounterBundle(e.id));
    out.schemes = enrolmentsFor(p.id); // lets the hospital see which insurance/scheme cards the patient holds
    if (req.user.role === 'HOSPITAL_DOCTOR') log(req, 'VIEW_REFERRAL', { referral_id: r.id, patient_id: p.id });
  }
  res.json(out);
}));

app.get('/api/referrals/:id/qr', auth('PHC_DOCTOR'), wrap(async (req, res) => {
  const r = getReferralRow(req.params.id);
  if (!r || r.from_facility_id !== req.user.facility_id) throw httpError(404, 'Referral not found.');
  if (effectiveStatus(r) !== 'Issued') throw httpError(410, 'This QR code is no longer active. Reissue the referral if the patient still needs it.');
  res.json({ qr: await qrFor(req, decrypt(r.token_enc)) });
}));

app.post('/api/referrals/:id/reissue', auth('PHC_DOCTOR'), wrap(async (req, res) => {
  const r = getReferralRow(req.params.id);
  if (!r || r.from_facility_id !== req.user.facility_id) throw httpError(404, 'Referral not found.');
  if (r.accessed_at || r.status === 'Cancelled') throw httpError(409, 'This referral has already been opened or cancelled. Create a new referral instead.');
  const token = newToken();
  const days = Math.min(Math.max(parseInt(req.body.valid_days, 10) || 14, 1), 90);
  db.prepare(`UPDATE referrals SET token_hash=?, token_enc=?, expires_at=?, status='Issued', updated_at=datetime('now') WHERE id=?`)
    .run(sha256(token), encrypt(token), new Date(Date.now() + days * 864e5).toISOString(), r.id);
  addEvent(r.id, req.user.id, 'Issued', `QR code reissued, valid for ${days} days. The previous code no longer works.`);
  log(req, 'REISSUE_QR', { referral_id: r.id, patient_id: r.patient_id });
  res.json({ referral: shapeReferral(getReferralRow(r.id), req.user), qr: await qrFor(req, token) });
}));

app.post('/api/referrals/scan', auth('HOSPITAL_DOCTOR'), wrap((req, res) => {
  limit('scan:' + req.user.id, 40, 10 * 60 * 1000);
  let token = clean(req.body.token, 500);
  token = token.split('/').pop().split('#').pop().trim();
  const r = token ? db.prepare(`${REF_SELECT} WHERE r.token_hash=?`).get(sha256(token)) : null;
  if (!r) { log(req, 'SCAN_INVALID'); throw httpError(404, 'This QR code is not valid. Ask the patient to return to the health centre for a new code.'); }
  if (r.to_facility_id !== req.user.facility_id) {
    log(req, 'SCAN_DENIED', { referral_id: r.id, detail: 'Addressed to another hospital' });
    throw httpError(403, 'This referral is addressed to a different hospital, so it cannot be opened here.');
  }
  if (r.status === 'Cancelled') throw httpError(410, 'This referral was cancelled by the referring health centre.');
  if (!r.accessed_at && new Date(r.expires_at) < new Date()) { log(req, 'SCAN_EXPIRED', { referral_id: r.id }); throw httpError(410, 'This QR code has expired. The health centre can reissue it.'); }
  db.transaction(() => {
    if (!r.accessed_at) {
      db.prepare(`UPDATE referrals SET accessed_at=datetime('now'), accessed_by=?, status='Received', updated_at=datetime('now') WHERE id=?`).run(req.user.id, r.id);
      addEvent(r.id, req.user.id, 'Received', `QR scanned and referral opened by ${req.user.name}`);
    }
  })();
  log(req, 'SCAN_OK', { referral_id: r.id, patient_id: r.patient_id });
  res.json({ id: r.id });
}));

app.post('/api/referrals/:id/update', auth('PHC_DOCTOR', 'HOSPITAL_DOCTOR'), wrap((req, res) => {
  const r = getReferralRow(req.params.id);
  if (!r || !canSeeReferral(req.user, r)) throw httpError(404, 'Referral not found, or you do not have access to it.');
  const note = clean(req.body.note, 1000), status = clean(req.body.status, 20);
  if (!note && !status) throw httpError(400, 'Add a note or choose a new status.');
  if (r.status === 'Completed' || r.status === 'Cancelled') throw httpError(409, `This referral is ${r.status.toLowerCase()} and can no longer be updated.`);
  let next = r.status;
  if (status) {
    const allowed = req.user.role === 'HOSPITAL_DOCTOR' ? ['In Treatment', 'Completed'] : ['Cancelled'];
    if (!allowed.includes(status)) throw httpError(403, 'You cannot set that status.');
    if (status === 'Cancelled' && r.accessed_at) throw httpError(409, 'The hospital has already opened this referral, so it cannot be cancelled.');
    next = status;
  }
  db.prepare(`UPDATE referrals SET status=?, updated_at=datetime('now') WHERE id=?`).run(next, r.id);
  addEvent(r.id, req.user.id, next, note);
  log(req, 'UPDATE_REFERRAL', { referral_id: r.id, patient_id: r.patient_id, detail: next });
  res.json({ referral: shapeReferral(getReferralRow(r.id), req.user) });
}));

/* ---------- patient-facing tracking (no medical data) ---------- */
function trackDetails(r) {
  const events = db.prepare('SELECT status, created_at FROM referral_events WHERE referral_id=? ORDER BY created_at, id').all(r.id);
  return ({ ref_no: r.ref_no, status: effectiveStatus(r), from: r.from_name, to: r.to_name, department: r.department, urgency: r.urgency, created_at: r.created_at, valid_until: r.expires_at, events });

}
app.post('/api/public/track', wrap((req, res) => {
  limit('track:' + ipOf(req), 20, 10 * 60 * 1000);
  const refNo = clean(req.body.ref_no, 40).toUpperCase();
  const idx = sec.phoneIndex(clean(req.body.phone, 20));
  const r = db.prepare(`${REF_SELECT} WHERE r.ref_no=?`).get(refNo);
  const owner = r && db.prepare('SELECT phone_idx FROM patients WHERE id=?').get(r.patient_id);
  if (!r || !idx || !owner || owner.phone_idx !== idx)
    throw httpError(404, 'No referral matches those details. Check the referral number and mobile number.');
  res.json(trackDetails(r));
}));

/* ---------- administration ---------- */
app.get('/api/admin/users', auth('ADMIN'), (req, res) =>
  res.json(db.prepare(`SELECT u.id,u.name,u.email,u.role,u.specialization,u.active,u.created_at,u.totp_enabled,u.must_change_password,u.last_login_at,u.locked_until,f.name facility_name
    FROM users u LEFT JOIN facilities f ON f.id=u.facility_id ORDER BY u.id`).all()
    .map(({ locked_until, ...u }) => ({ ...u, locked: isLocked({ locked_until }) }))));

app.post('/api/admin/users', auth('ADMIN'), wrap((req, res) => {
  const b = req.body;
  const name = clean(b.name, 120), email = clean(b.email, 200).toLowerCase(), role = b.role, password = typeof b.password === 'string' ? b.password : '';
  if (name.length < 2) throw httpError(400, 'Enter the doctor’s name.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, 'Enter a valid email address.');
  if (!['PHC_DOCTOR', 'HOSPITAL_DOCTOR'].includes(role)) throw httpError(400, 'Choose a role.');
  const problem = sec.passwordProblem(password, { email, name });
  if (problem) throw httpError(400, 'Temporary password: ' + problem);
  const f = db.prepare('SELECT * FROM facilities WHERE id=?').get(b.facility_id);
  if (!f || (role === 'PHC_DOCTOR' && f.type !== 'PHC') || (role === 'HOSPITAL_DOCTOR' && f.type !== 'DISTRICT'))
    throw httpError(400, role === 'PHC_DOCTOR' ? 'Assign PHC doctors to a Primary Health Centre.' : 'Assign hospital doctors to a district hospital.');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw httpError(409, 'An account with this email already exists.');
  // New accounts must choose their own password on first sign-in.
  const id = db.prepare('INSERT INTO users (name,email,password_hash,role,facility_id,specialization,must_change_password) VALUES (?,?,?,?,?,?,1)')
    .run(name, email, bcrypt.hashSync(password, 10), role, f.id, clean(b.specialization, 100)).lastInsertRowid;
  log(req, 'CREATE_USER', { detail: email });
  res.status(201).json({ id });
}));

const targetUser = (req) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) throw httpError(404, 'User not found.');
  return u;
};
app.post('/api/admin/users/:id/toggle', auth('ADMIN'), wrap((req, res) => {
  const u = targetUser(req);
  if (u.id === req.user.id) throw httpError(400, 'You cannot deactivate your own account.');
  db.prepare('UPDATE users SET active=? WHERE id=?').run(u.active ? 0 : 1, u.id);
  log(req, u.active ? 'DEACTIVATE_USER' : 'ACTIVATE_USER', { detail: u.email });
  res.json({ active: !u.active });
}));
// For a doctor who lost their phone and backup codes. They must set up two-step verification again.
app.post('/api/admin/users/:id/unlock', auth('ADMIN'), wrap((req, res) => {
  const u = targetUser(req);
  db.prepare(`UPDATE users SET failed_attempts=0, locked_until='' WHERE id=?`).run(u.id);
  log(req, 'ADMIN_UNLOCK', { detail: u.email });
  res.json({ ok: true });
}));
app.post('/api/admin/users/:id/reset-password', auth('ADMIN'), wrap((req, res) => {
  const u = targetUser(req);
  if (u.id === req.user.id) throw httpError(400, 'Change your own password from the Account security page.');
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const problem = sec.passwordProblem(password, { email: u.email, name: u.name });
  if (problem) throw httpError(400, 'Temporary password: ' + problem);
  db.prepare(`UPDATE users SET password_hash=?, must_change_password=1, token_version=token_version+1, failed_attempts=0, locked_until='' WHERE id=?`).run(bcrypt.hashSync(password, 10), u.id);
  log(req, 'ADMIN_RESET_PASSWORD', { detail: u.email });
  res.json({ ok: true });
}));

app.post('/api/admin/facilities', auth('ADMIN'), wrap((req, res) => {
  const b = req.body;
  const name = clean(b.name, 150), district = clean(b.district, 100);
  if (name.length < 3 || !district) throw httpError(400, 'Enter the facility name and district.');
  if (!['PHC', 'DISTRICT'].includes(b.type)) throw httpError(400, 'Choose a facility type.');
  const id = db.prepare('INSERT INTO facilities (name,type,district,address) VALUES (?,?,?,?)').run(name, b.type, district, clean(b.address, 250)).lastInsertRowid;
  log(req, 'CREATE_FACILITY', { detail: name });
  res.status(201).json({ id });
}));

app.get('/api/admin/logs', auth('ADMIN'), (req, res) => {
  const limitN = Math.min(parseInt(req.query.limit, 10) || 100, 500);
  res.json(db.prepare(`SELECT l.*, u.name user_name, r.ref_no, p.uid patient_uid FROM access_logs l
    LEFT JOIN users u ON u.id=l.user_id LEFT JOIN referrals r ON r.id=l.referral_id LEFT JOIN patients p ON p.id=l.patient_id
    ORDER BY l.id DESC LIMIT ?`).all(limitN));
});

/* ---------- static app + errors ---------- */
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use((err, req, res, next) => { // eslint-disable-line
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Each report file must be under 8 MB.' : 'The upload could not be processed.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request could not be read.' });
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Something went wrong on the server. Please try again.' : err.message, ...(err.code && status !== 500 ? { code: err.code } : {}) });
});

app.listen(PORT, () => console.log(`Arogya Vahini running at http://localhost:${PORT}` + (REQUIRE_2FA ? ' (two-step verification required for all staff)' : '')));
