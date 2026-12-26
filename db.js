const Database = require('better-sqlite3');
const path = require('path');
const { DATA_DIR } = require('./config');
const { protect, isProtected, phoneIndex } = require('./security');

const db = new Database(path.join(DATA_DIR, 'arogya.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS facilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('PHC','DISTRICT')),
  district TEXT NOT NULL,
  address TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('PHC_DOCTOR','HOSPITAL_DOCTOR','ADMIN')),
  facility_id INTEGER REFERENCES facilities(id),
  specialization TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL,
  phone TEXT NOT NULL,
  village TEXT DEFAULT '',
  blood_group TEXT DEFAULT '',
  allergies TEXT DEFAULT '',
  chronic_conditions TEXT DEFAULT '',
  facility_id INTEGER NOT NULL REFERENCES facilities(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(name);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients(phone);
CREATE TABLE IF NOT EXISTS patient_access_grants (patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), granted_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(patient_id,user_id));
CREATE TABLE IF NOT EXISTS patient_qr_tokens (
  patient_id INTEGER PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  token_enc TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS encounters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  facility_id INTEGER NOT NULL REFERENCES facilities(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  symptoms TEXT NOT NULL,
  history TEXT DEFAULT '',
  vitals TEXT DEFAULT '',
  diagnosis TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS prescriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  medicine TEXT NOT NULL,
  dosage TEXT DEFAULT '',
  frequency TEXT DEFAULT '',
  duration TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS test_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  encounter_id INTEGER NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  result TEXT DEFAULT '',
  file_path TEXT,
  file_name TEXT,
  file_mime TEXT
);
CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref_no TEXT NOT NULL UNIQUE,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  encounter_id INTEGER NOT NULL REFERENCES encounters(id),
  from_facility_id INTEGER NOT NULL REFERENCES facilities(id),
  to_facility_id INTEGER NOT NULL REFERENCES facilities(id),
  referred_by INTEGER NOT NULL REFERENCES users(id),
  department TEXT NOT NULL,
  urgency TEXT NOT NULL CHECK (urgency IN ('Routine','Urgent','Emergency')),
  reason TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_enc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued','Received','In Treatment','Completed','Cancelled')),
  expires_at TEXT NOT NULL,
  accessed_at TEXT,
  accessed_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ref_patient ON referrals(patient_id);
CREATE INDEX IF NOT EXISTS idx_ref_to ON referrals(to_facility_id);
CREATE INDEX IF NOT EXISTS idx_ref_from ON referrals(from_facility_id);

CREATE TABLE IF NOT EXISTS referral_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  referral_id INTEGER NOT NULL REFERENCES referrals(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS access_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  referral_id INTEGER REFERENCES referrals(id),
  patient_id INTEGER REFERENCES patients(id),
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Backward-compatible schema upgrades for existing installations (safe to run on every start).
function ensureColumns(table, cols) {
  const have = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  for (const [name, ddl] of cols) if (!have.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
}
ensureColumns('patients', [
  ['state', "TEXT DEFAULT ''"], ['district', "TEXT DEFAULT ''"], ['taluk', "TEXT DEFAULT ''"], ['diseases', "TEXT DEFAULT ''"],
  ['dob', "TEXT DEFAULT ''"],        // date of birth, stored encrypted ("enc1:...")
  ['phone_idx', "TEXT DEFAULT ''"],  // keyed hash of the phone number, for exact-match search
]);
ensureColumns('users', [
  ['totp_secret_enc', "TEXT DEFAULT ''"], ['totp_pending_enc', "TEXT DEFAULT ''"],
  ['totp_enabled', 'INTEGER NOT NULL DEFAULT 0'], ['totp_last_step', 'INTEGER NOT NULL DEFAULT 0'],
  ['failed_attempts', 'INTEGER NOT NULL DEFAULT 0'], ['locked_until', "TEXT DEFAULT ''"],
  ['token_version', 'INTEGER NOT NULL DEFAULT 0'], ['must_change_password', 'INTEGER NOT NULL DEFAULT 0'],
  ['last_login_at', "TEXT DEFAULT ''"], ['previous_login_at', "TEXT DEFAULT ''"], ['password_changed_at', "TEXT DEFAULT ''"],
]);
ensureColumns('encounters', [['follow_up_date', "TEXT DEFAULT ''"], ['follow_up_done', 'INTEGER NOT NULL DEFAULT 0']]);

db.exec(`
CREATE TABLE IF NOT EXISTS backup_codes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TEXT,
  PRIMARY KEY (user_id, code_hash)
);
CREATE TABLE IF NOT EXISTS patient_schemes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  scheme_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Screened','Applied','Enrolled','Not eligible')),
  reference TEXT DEFAULT '',          -- card or application number, stored encrypted
  note TEXT DEFAULT '',
  updated_by INTEGER NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (patient_id, scheme_id)
);
CREATE INDEX IF NOT EXISTS idx_patients_phone_idx ON patients(phone_idx);
CREATE INDEX IF NOT EXISTS idx_enc_followup ON encounters(follow_up_date);
`);

// Encrypt any plain-text sensitive patient fields left over from earlier versions. Idempotent.
(function protectExistingPatients() {
  const rows = db.prepare('SELECT id, phone, phone_idx, allergies, chronic_conditions, diseases FROM patients').all();
  const upd = db.prepare('UPDATE patients SET phone=?, phone_idx=?, allergies=?, chronic_conditions=?, diseases=? WHERE id=?');
  let n = 0;
  db.transaction(() => {
    for (const r of rows) {
      const needs = [r.phone, r.allergies, r.chronic_conditions, r.diseases].some((v) => v && !isProtected(v));
      if (!needs) continue;
      const plainPhone = isProtected(r.phone) ? null : r.phone;
      upd.run(protect(r.phone), plainPhone != null ? phoneIndex(plainPhone) : r.phone_idx, protect(r.allergies), protect(r.chronic_conditions), protect(r.diseases), r.id);
      n++;
    }
  })();
  if (n) console.log(`Encrypted sensitive fields for ${n} existing patient record(s).`);
})();

module.exports = { db, DATA_DIR };
