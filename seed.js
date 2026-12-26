// Seeds demo facilities, users and one sample patient. Safe to run repeatedly.
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const { protect, phoneIndex, encrypt, sha256 } = require('./security');

// A fixed demo date of birth that gives an age in the late 50s for years to come.
const DEMO_DOB = '1968-03-14';
function ageFromDob(dob, now = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age--;
  return age;
}
const demoToken = require('crypto').randomBytes(24).toString('base64url');

function seed() {
  if (db.prepare('SELECT COUNT(*) c FROM facilities').get().c > 0) return false;
  const addF = db.prepare('INSERT INTO facilities (name,type,district,address) VALUES (?,?,?,?)');
  const phc1 = addF.run('Hulkoti Primary Health Centre', 'PHC', 'Gadag', 'Hulkoti, Gadag District').lastInsertRowid;
  addF.run('Amminabhavi Primary Health Centre', 'PHC', 'Dharwad', 'Amminabhavi, Dharwad District');
  const dh1 = addF.run('District Hospital Dharwad', 'DISTRICT', 'Dharwad', 'Lamington Road, Dharwad').lastInsertRowid;
  addF.run('District Hospital Gadag', 'DISTRICT', 'Gadag', 'Mulgund Road, Gadag');

  const hash = bcrypt.hashSync('demo123', 10);
  const addU = db.prepare('INSERT INTO users (name,email,password_hash,role,facility_id,specialization) VALUES (?,?,?,?,?,?)');
  addU.run('Administrator', 'admin@arogya.in', hash, 'ADMIN', null, '');
  const phcDoc = addU.run('Dr. Meera Kulkarni', 'phc@arogya.in', hash, 'PHC_DOCTOR', phc1, 'General Medicine').lastInsertRowid;
  addU.run('Dr. Rohan Patil', 'hospital@arogya.in', hash, 'HOSPITAL_DOCTOR', dh1, 'Internal Medicine');

  const pid = db.prepare(`INSERT INTO patients (uid,name,age,gender,phone,phone_idx,dob,village,blood_group,allergies,chronic_conditions,state,district,taluk,diseases,facility_id,created_by)
    VALUES ('AV-000001','Basavaraj Hiremath',?,'Male',?,?,?,'Hulkoti','B+',?,?,'Karnataka','Gadag','Gadag',?,?,?)`).run(
    ageFromDob(DEMO_DOB), protect('9845012345'), phoneIndex('9845012345'), protect(DEMO_DOB), protect('Penicillin'), protect('Hypertension'),
    protect(JSON.stringify(['Hypertension'])), phc1, phcDoc).lastInsertRowid;
  db.prepare(`INSERT INTO patient_qr_tokens (patient_id,token_hash,token_enc) VALUES (?,?,?)`)
    .run(pid, sha256(demoToken), encrypt(demoToken));
  const enc = db.prepare(`INSERT INTO encounters (patient_id,facility_id,doctor_id,symptoms,history,vitals,diagnosis,follow_up_date)
    VALUES (?,?,?,?,?,?,?,?)`).run(pid, phc1, phcDoc,
      'Chest discomfort on exertion for 3 days, mild breathlessness',
      'Hypertension for 8 years, irregular medication',
      'BP 168/102 mmHg, Pulse 96/min, SpO2 96%, Temp 98.4 F',
      'Suspected unstable angina; needs cardiology evaluation', new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10)).lastInsertRowid;
  db.prepare('INSERT INTO prescriptions (encounter_id,medicine,dosage,frequency,duration,notes) VALUES (?,?,?,?,?,?)')
    .run(enc, 'Aspirin', '75 mg', 'Once daily', '7 days', 'After food');
  db.prepare('INSERT INTO prescriptions (encounter_id,medicine,dosage,frequency,duration,notes) VALUES (?,?,?,?,?,?)')
    .run(enc, 'Amlodipine', '5 mg', 'Once daily', '30 days', '');
  db.prepare('INSERT INTO test_reports (encounter_id,name,result) VALUES (?,?,?)').run(enc, 'ECG', 'ST depression in V4-V6');
  db.prepare('INSERT INTO test_reports (encounter_id,name,result) VALUES (?,?,?)').run(enc, 'Random blood sugar', '142 mg/dL');
  return true;
}

if (require.main === module) {
  console.log(seed() ? 'Seeded demo data.' : 'Data already present, nothing to seed.');
}
module.exports = { seed };
