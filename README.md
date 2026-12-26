# Arogya Vahini

QR code-based patient referral and medical record system that connects Primary Health Centres (PHCs) with district hospitals.

## Run it

Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. The first start creates a SQLite database in `data/` with demo facilities, users and one patient. For QR links used from another device, set `PUBLIC_URL` to the externally reachable HTTPS origin (for example `https://your-domain.example`) before starting the server.

| Role | Email | Password |
|---|---|---|
| PHC doctor | phc@arogya.in | demo123 |
| District hospital doctor | hospital@arogya.in | demo123 |
| Administrator | admin@arogya.in | demo123 |

Change these passwords (or delete `data/` and remove the seed call in `server.js`) before any real use. The demo accounts do not have two-step verification on: sign in and open **Account security** to turn it on, or start with `REQUIRE_2FA=true`.

## The flow

1. **PHC doctor** registers the patient (unique ID like `AV-000001`) and records a consultation: symptoms, history, vitals, diagnosis, prescriptions, test results with optional PDF or image attachments.
2. **PHC doctor** creates a referral to a district hospital. The system generates a QR code and a printable slip.
3. **Patient** carries the slip. They can also check progress at `#/track` using the referral number and mobile number.
4. **Hospital doctor** signs in and scans the code (camera or pasted link). Scanning a code with a phone camera opens the link, asks for sign-in, then opens the referral.
5. The hospital doctor reviews the referred consultation and earlier history, starts treatment, adds notes and marks the referral completed. The PHC sees every update in the timeline.

## Security design

**Sign-in and accounts**
- **Two-step verification (2FA).** Staff can turn on time-based one-time codes (TOTP, RFC 6238) from *Account security*. It works with Google Authenticator, Microsoft Authenticator, Authy, 1Password and similar apps. After the password, the doctor enters the 6-digit code. Each code works once. Eight single-use backup codes are issued for a lost phone, and an administrator can reset 2FA after confirming the person's identity.
- Set `REQUIRE_2FA=true` to make it mandatory: accounts without it can do nothing except enrol.
- **Account lockout.** Five wrong passwords or codes lock the account for 15 minutes (an administrator can unlock it sooner).
- **Temporary passwords.** Accounts created or reset by an administrator must choose their own password before anything else. Passwords need 10+ characters with letters and numbers, and may not be common or contain the user's name or email.
- Changing a password, or an administrator resetting 2FA or a password, signs the user out everywhere. Sessions also end after 15 idle minutes in the browser (`IDLE_MINUTES`).
- Each user can see their *previous sign-in* time, to spot someone else using their account.

**Patient data**
- **Encrypted at rest (AES-256-GCM):** date of birth, phone number, allergies, long-term conditions, disease list, scheme card numbers, 2FA secrets, and every uploaded report file. Phone numbers stay searchable by exact match through a keyed hash. Existing databases are encrypted automatically on first start.
- Not encrypted, because they are searched and sorted: names, patient IDs, village and district, consultation notes and diagnoses. Protect these with full-disk encryption on the server (or move to SQLCipher) and keep `data/` out of backups that leave your control.
- Uploads are checked by their real content (PDF, PNG or JPG), not the type the browser claims.
- The audit log records *which* patient fields were edited, never their values. API responses are sent with `no-store` so browsers and proxies do not cache patient data.

**Referral QR codes**
- The QR code holds a link with a random 192-bit token. No medical data is in the code.
- Tokens are stored hashed (SHA-256) for lookup and encrypted (AES-256-GCM) so the PHC can reprint the slip. Reissuing a code invalidates the old one.
- Opening a referral needs a signed-in doctor **at the hospital named on the referral**. Other hospitals are refused and logged.
- Codes expire (3 to 30 days) until first scanned, and stop working once cancelled.
- Hospital doctors only see patients whose referrals they have opened. Administrators manage staff and facilities but never see patient names or medical details.
- Every sign-in, failed attempt, scan, denied scan, record view and security change is written to the audit log.
- Passwords are bcrypt-hashed, sessions are signed tokens (`SESSION_HOURS`, default 8), and login, 2FA, scan and tracking attempts are rate limited.

> **Keep `data/enc.key` and `data/jwt.key` (or your `APP_SECRET` / `JWT_SECRET`) safe and backed up separately.** Without `APP_SECRET`, encrypted fields and report files cannot be read, so back it up. Changing it makes existing encrypted data unreadable.

## Run it on GitHub (Codespaces)

1. Push this project to a GitHub repository.
2. On the repo page click **Code → Codespaces → Create codespace on main**.
3. Wait about a minute. It installs everything and starts the app, then opens it in a browser tab. If the tab does not open, use the **Ports** tab and click the globe icon next to port 3000.
4. Sign in with a demo account (password `demo123`).

Notes: the app is live only while the codespace is running (it stops after a period of inactivity, and your data stays until you delete the codespace). Port 3000 is private by default, so only you can open the link. To show it to others, right-click the port in the **Ports** tab and set **Port Visibility → Public**, then share the link. Never put real patient data in a codespace.

## Features added in this version

- **Date of birth** on registration (age is calculated from it and stays correct over time), with an *approximate age* option when the exact date is unknown, an **Edit patient** screen to add or correct it later, and DOB shown on the record, the referral and the printable card.
- **Government health schemes** (`/#/schemes`, public, no sign-in): 34 central and Karnataka schemes with benefits, who can apply, how to apply, documents, official links and helplines; a search and filter; an *eligibility checker* for families; and a helplines page. Inside a patient record, a **Government schemes** panel suggests schemes from the patient's DOB-derived age, gender, state and conditions, and lets staff record *Screened / Applied / Enrolled / Not eligible* with the card number. Hospitals see those cards on the referral.
- **Follow-up reminders:** set a follow-up date on a consultation. Patients who are due or overdue appear on the doctor's dashboard with a tap-to-call number, and clear automatically when a later consultation is recorded.
- **Printable health card** with name, ID, DOB, blood group, allergy alert and the identity QR.

### Keeping scheme information current

Scheme text lives in `schemes.js` (`SCHEMES`, `HELPLINES`, `KEYWORDS`, and the matching `RULES`). Benefit amounts and rules change, so review the file regularly and update `REVIEWED`. Every entry names its official source. The eligibility results are **guidance, not decisions**, and say so on screen. Amounts were verified against government sources in November 2026 where stated (for example PM-JAY ₹5 lakh, Ni-kshay Poshan Yojana ₹1,000 a month, PMMVY ₹5,000/₹6,000); entries without figures deliberately point to the official source instead.

## Configuration

| Variable | Purpose |
|---|---|
| `PORT` | Server port (default 3000) |
| `PUBLIC_URL` | Public address embedded in QR codes, for example `https://arogya.example.org` |
| `JWT_SECRET`, `APP_SECRET` | Signing and encryption secrets. Generated into `data/` if not set |
| `DATA_DIR` | Where the database and uploads live (default `./data`) |
| `REQUIRE_2FA` | `true` forces every staff account to set up two-step verification |
| `SESSION_HOURS` | Session length, 1 to 24 (default 8) |
| `IDLE_MINUTES` | Browser auto sign-out after this many idle minutes, 2 to 240 (default 15) |

Serve it over HTTPS in production (a reverse proxy is fine). Phone cameras only allow scanning on HTTPS or localhost. Also change the demo passwords, and turn on `REQUIRE_2FA`.

## Tests

```bash
npm test
```

Runs unit tests (TOTP against the official RFC 6238 test vectors, encryption, password rules, scheme matching) and end-to-end tests that start the server on a temporary database and exercise sign-in, 2FA, lockout, DOB, encryption at rest, schemes, follow-ups, uploads and upgrades from an older database.

## Structure

```
server.js     Express API, access rules, audit logging
config.js     Data directory, secrets and settings
security.js   Field/file encryption, phone lookup index, password rules
totp.js       Two-step verification (TOTP) and backup codes, no dependencies
schemes.js    Government scheme catalogue, helplines and eligibility matcher
db.js         SQLite schema, upgrades and encryption of older data
seed.js       Demo data
public/       Single-page interface (index.html, styles.css, app.js)
tests/        Unit and end-to-end tests
```

## API summary

| Endpoint | Who | What |
|---|---|---|
| `POST /api/auth/login`, `POST /api/auth/2fa/verify`, `GET /api/auth/me`, `POST /api/auth/logout` | all | Sign in (with second step), current user |
| `POST /api/auth/password`, `POST /api/auth/2fa/{setup,enable,disable,backup-codes}` | signed in | Password and two-step verification |
| `GET/POST /api/patients`, `GET/PUT /api/patients/:id` | doctors | Search, register, view, edit (registering facility) |
| `GET /api/patients/:id/schemes`, `POST .../schemes/match`, `PUT/DELETE .../schemes/:schemeId` | doctors | Scheme suggestions and enrolment records |
| `GET /api/followups`, `POST /api/encounters/:id/followup-done` | doctors | Follow-up reminders |
| `GET /api/public/schemes`, `POST /api/public/schemes/match` | public | Scheme directory and anonymous eligibility check |
| `POST /api/patients/:id/encounters` | doctors | Record consultation (multipart) |
| `POST /api/referrals` | PHC | Create referral and QR |
| `GET /api/referrals`, `GET /api/referrals/:id` | role-scoped | List and view |
| `GET /api/referrals/:id/qr`, `POST .../reissue` | PHC | Show or replace QR |
| `POST /api/referrals/scan` | hospital | Open a referral from a token or link |
| `POST /api/referrals/:id/update` | PHC, hospital | Add note or change status |
| `POST /api/public/track` | public | Status only, no medical data |
| `/api/admin/*` | admin | Staff, facilities, audit log, unlock, reset password or 2FA |

## Expanded Arogya Vahini features

- Smart patient registration with searchable disease categories, long-term condition selections, and state/district/taluk/village fields.
- A permanent patient identity QR is generated at registration. It contains only a random secure link, not patient data. The QR can be downloaded or printed from the patient profile.
- A signed-in doctor can scan the patient QR from the camera scanner or paste the full secure URL. The scan grants that doctor record access and routes directly to the patient profile, where all consultations, prescriptions, test reports and referrals are shown in reverse chronological order. QR access and invalid scans are audited and rate limited. Referral QR workflows remain separate and retain their destination-hospital restrictions.
- Registered doctor directory searchable by doctor, specialty, facility and district. This directory only displays active registered staff and facilities.
- Disease precautions and urgent warning signs for common conditions.
- Separate PHC and district-hospital navigation/dashboard labels, with a royal navy, white and gold visual theme.
- Existing referral workflow, QR referrals, consultation history, prescriptions, report attachments, patient tracking, administration and audit logging are retained.

### Important deployment notes

The district/taluk/village values are captured as searchable/free-entry fields so local administrative names can be entered even when the built-in list does not contain them. The doctor directory is based on facilities and doctors registered by the administrator. Actual distance-based nearby sorting requires verified latitude/longitude coordinates for each facility; this starter project does not fabricate distances. Disease guidance is general educational content and must not replace clinician assessment or local clinical protocols. Before production use, configure HTTPS, change demo passwords, use strong environment secrets, and complete a privacy/security and clinical review.


### Patient history QR troubleshooting

- Use **Patient QR identity** from a patient's profile; this is different from the referral QR printed on a transfer slip.
- In the hospital account, open **Scan QR code** and scan the patient identity QR or paste its full link.
- If a phone camera opens the link, sign in with a doctor account; the app returns to the scanned patient's record after login.
- The QR is only a secure random reference. Patient history is fetched from the authenticated API after the scan is validated. A clinician must have been granted access by scanning, or be at the registering facility.
- For phones on another network, configure `PUBLIC_URL` to the deployed HTTPS address. Camera access requires HTTPS (or localhost).
- If an old QR has been replaced or its token is invalid, generate/open the current Patient QR identity from the profile again.
