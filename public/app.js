/* Arogya Vahini — single-page client. All dynamic text is HTML-escaped by the h`` template. */
(() => {
'use strict';

/* ---------- tiny templating (escapes by default) ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Raw { constructor(s) { this.s = s; } }
const render = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(render).join('') : v === false || v == null ? '' : esc(v));
const h = (strings, ...vals) => new Raw(strings.reduce((o, s, i) => o + s + (i < vals.length ? render(vals[i]) : ''), ''));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const app = $('#app');

/* ---------- state + api ---------- */
const state = { user: null, token: localStorage.getItem('av_token') };
const ROLE = { PHC_DOCTOR: 'Primary health centre doctor', HOSPITAL_DOCTOR: 'District hospital doctor', ADMIN: 'Administrator' };

async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {};
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  let payload;
  if (form) payload = form; else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try { res = await fetch('/api' + path, { method, headers, body: payload }); }
  catch { throw new Error('Cannot reach the server. Check your connection and try again.'); }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && state.token) { signOut(false); }
    if (data?.code === 'SETUP_REQUIRED') location.hash = '#/setup';
    throw new Error(data?.error || 'Something went wrong.');
  }
  return data;
}
function toast(msg, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
  $('#toasts').append(t); setTimeout(() => t.remove(), 4200);
}
let idleTimer = null, idleMs = 0, lastActivity = 0;
function signOut(redirect = true) {
  if (state.token && redirect) fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + state.token } }).catch(() => {});
  clearTimeout(idleTimer); idleMs = 0;
  state.token = null; state.user = null; state.catalog = null; localStorage.removeItem('av_token');
  Object.keys(sessionStorage).filter((k) => k.startsWith('av_qr_')).forEach((k) => sessionStorage.removeItem(k)); // no leftover referral QR images
  if (redirect) location.hash = '#/login'; else if (!/^#\/(login|track|schemes)/.test(location.hash)) location.hash = '#/login';
}
// Sign out automatically after a period without activity, so a shared computer is not left open.
function bumpIdle(force) {
  if (!state.token || !idleMs) return;
  const now = Date.now(); if (!force && now - lastActivity < 1000) return;
  lastActivity = now; clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (state.token) { const m = Math.round(idleMs / 60000); signOut(true); toast(`You were signed out after ${m} minutes of inactivity.`); } }, idleMs);
}
function armIdle() {
  const mins = state.user?.security?.idle_minutes; if (!mins) return;
  idleMs = mins * 60000; bumpIdle(true);
  if (!armIdle.bound) { armIdle.bound = true; ['click', 'keydown', 'touchstart', 'scroll', 'mousemove'].forEach((ev) => window.addEventListener(ev, () => bumpIdle(false), { passive: true })); }
}

/* ---------- formatting ---------- */
const parse = (s) => new Date(s && !s.includes('T') ? s.replace(' ', 'T') + 'Z' : s);
const fmtDT = (s) => s ? parse(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const fmtD = (s) => s ? parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtDay = (s) => s ? new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const todayStr = () => new Date().toLocaleDateString('en-CA');
const slug = (s) => String(s).toLowerCase().replace(/\s+/g, '-');
const badge = (s) => h`<span class="badge b-${slug(s)}">${s}</span>`;
const urgency = (u) => h`<span class="urg ${u}">${u}</span>`;
const lines = (s) => s ? h`<p>${s}</p>` : h`<p class="muted">Not recorded</p>`;
const ICON = {
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 20a6 6 0 00-3-5.2"/>',
  swap: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>', scan: '<path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M4 12h16"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/>', log: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  heart: '<path d="M12 20s-7-4.4-9-9.2C1.8 7.6 3.9 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.1 0 5.2 3.1 4 6.3C19 15.6 12 20 12 20z"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
};
const icon = (n) => new Raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`);
const logoSvg = new Raw('<svg viewBox="0 0 24 24" fill="none" stroke="#e5eeec" stroke-width="3.2" stroke-linecap="round"><path d="M12 4v16M4 12h16"/></svg>');

/* ---------- layout ---------- */
function navFor(u) {
  const common = [['#/schemes', 'Health schemes', 'heart'], ['#/security', 'Password', 'lock']];
  if (u.role === 'PHC_DOCTOR') return [['#/', 'PHC dashboard', 'home'], ['#/patients', 'Patients', 'users'], ['#/doctors', 'Nearby doctors', 'users'], ['#/guides', 'Disease precautions', 'shield'], ['#/referrals', 'Referrals', 'swap'], ...common];
  if (u.role === 'HOSPITAL_DOCTOR') return [['#/', 'District dashboard', 'home'], ['#/scan', 'Scan QR code', 'scan'], ['#/doctors', 'Doctor directory', 'users'], ['#/guides', 'Disease precautions', 'shield'], ['#/referrals', 'Referrals', 'swap'], ['#/patients', 'Patients', 'users'], ...common];
  return [['#/', 'Dashboard', 'home'], ['#/admin', 'Staff and facilities', 'shield'], ['#/logs', 'Audit log', 'log'], ['#/add-scheme', 'Add a scheme', 'heart'], ['#/referrals', 'Referrals', 'swap'], ...common];
}
function shell(content, active) {
  const u = state.user;
  app.innerHTML = render(h`<div class="shell">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/"><span class="logo">${logoSvg}</span>Arogya Vahini</a>
      <nav class="nav" aria-label="Main">${navFor(u).map(([href, label, ic]) => h`<a href="${href}" ${active === href ? new Raw('aria-current="page"') : ''}>${icon(ic)}${label}</a>`)}</nav>
      <div class="me"><b>${u.name}</b><span class="muted small">${ROLE[u.role]}</span><span class="muted small">${u.facility_name || 'All facilities'}</span>
        <button class="btn sm quiet" id="signout">Sign out</button></div>
    </aside>
    <div>
      <div class="topbar"><button class="btn sm" id="menu" aria-label="Open menu">${icon('menu')}</button><b>Arogya Vahini</b></div>
      <main class="main" id="main">${content}</main>
    </div></div>`);
  $('#signout').onclick = () => signOut();
  $('#menu').onclick = () => document.body.classList.toggle('menu-open');
  $$('.nav a').forEach((a) => a.addEventListener('click', () => document.body.classList.remove('menu-open')));
}
const loading = () => { if (state.user) shell(h`<div class="loading">Loading…</div>`); else app.innerHTML = '<div class="loading">Loading…</div>'; };
const pageHead = (title, sub, actions) => h`<div class="page-head"><div><h1>${title}</h1>${sub ? h`<p class="muted">${sub}</p>` : ''}</div><div class="row">${actions || ''}</div></div>`;
const empty = (title, text) => h`<div class="empty"><b>${title}</b>${text}</div>`;
const fail = (e) => shell(h`<div class="card"><div class="notice warn">${e.message}</div><p style="margin-top:14px"><a href="#/">Back to dashboard</a></p></div>`);
const field = (label, input, hint) => h`<div class="field"><label>${label}</label>${input}${hint ? h`<span class="hint">${hint}</span>` : ''}</div>`;
async function guarded(btn, fn) {
  const label = btn.textContent; btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; btn.textContent = label; }
}

/* ---------- login ---------- */
const completeLogin = async (token) => {
  state.token = token; localStorage.setItem('av_token', token);
  state.user = (await api('/auth/me')).user;
  const sr = state.user.security.setup_required;
  const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
  if (sr.password || sr.twofa) return go('#/setup');
  const pending = sessionStorage.getItem('av_pending'); sessionStorage.removeItem('av_pending');
  const patientQR = sessionStorage.getItem('av_patient_qr');
  go(pending || (patientQR ? '#/p/' + patientQR : '#/'));
};

function loginPage() {
  const demos = [['phc@arogya.in', 'Health centre doctor'], ['hospital@arogya.in', 'District hospital doctor'], ['admin@arogya.in', 'Administrator']];
  app.innerHTML = render(h`<div class="auth">
    <section class="auth-art">
      <a class="brand" href="#/login" style="color:inherit"><span class="logo" style="background:rgba(255,255,255,.14)">${logoSvg}</span>Arogya Vahini</a>
      <div class="stack"><h1>Medical history that travels with the patient</h1>
        <p>A doctor at the health centre records the visit and issues a QR referral. The district hospital scans it and picks up treatment without repeating tests.</p></div>
      <div class="path">
        <div><span>1</span><p><b>Health centre records</b><small>History, diagnosis, prescriptions and reports</small></p></div>
        <div><span>2</span><p><b>Patient carries a QR code</b><small>Only a secure reference, never medical details</small></p></div>
        <div><span>3</span><p><b>Hospital doctor signs in and scans</b><small>Access is limited to the hospital named on the referral</small></p></div>
      </div>
    </section>
    <section class="auth-form"><div class="card stack" id="login-card"></div></section></div>`);

  const passwordStep = () => {
    $('#login-card').innerHTML = render(h`
      <div><h1 style="font-size:1.5rem">Sign in</h1><p class="muted">For authorised health professionals.</p></div>
      <form class="stack" id="login">
        ${field('Email', h`<input type="email" id="email" autocomplete="username" required>`)}
        ${field('Password', h`<input type="password" id="password" autocomplete="current-password" required>`)}
        <p class="error-text" id="err" hidden></p>
        <button class="btn primary" type="submit">Sign in</button>
      </form>
      <div class="demo"><span class="label">Try a demo account <span class="muted small">(password: demo123)</span></span>
        ${demos.map(([e, l]) => h`<button type="button" class="btn sm" data-email="${e}">${l}</button>`)}</div>
      <p class="small">Looking for help with a government health scheme? <a href="#/schemes">Browse health schemes</a></p>
      <p class="small">Patient or family member? <a href="#/track">Check a referral’s status</a></p>`);
    $$('[data-email]').forEach((b) => b.onclick = () => { $('#email').value = b.dataset.email; $('#password').value = 'demo123'; $('#login button[type=submit]').focus(); });
    $('#login').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#login button[type=submit]'); btn.disabled = true; $('#err').hidden = true;
      try {
        const r = await api('/auth/login', { method: 'POST', body: { email: $('#email').value, password: $('#password').value } });
        if (r.twoFactorRequired) return codeStep(r.challenge);
        await completeLogin(r.token);
      } catch (er) { $('#err').textContent = er.message; $('#err').hidden = false; btn.disabled = false; }
    };
  };

  const codeStep = (challenge) => {
    $('#login-card').innerHTML = render(h`
      <div><span class="eyebrow">STEP 2 OF 2</span><h1 style="font-size:1.5rem">Two-step verification</h1>
        <p class="muted">Open your authenticator app and enter the 6-digit code for Arogya Vahini.</p></div>
      <form class="stack" id="code-form">
        ${field('Verification code', h`<input class="otp" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="24" required autofocus placeholder="123 456">`, 'Lost your phone? Enter one of your backup codes instead.')}
        <p class="error-text" id="err" hidden></p>
        <button class="btn primary" type="submit">Verify and sign in</button>
        <button class="btn quiet" type="button" id="back">Use a different account</button>
      </form>`);
    $('#back').onclick = passwordStep;
    $('#code').focus();
    $('#code-form').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#code-form button[type=submit]'); btn.disabled = true; $('#err').hidden = true;
      try {
        const r = await api('/auth/2fa/verify', { method: 'POST', body: { challenge, code: $('#code').value } });
        await completeLogin(r.token);
      } catch (er) {
        $('#err').textContent = er.message; $('#err').hidden = false; btn.disabled = false;
        if (/timed out/i.test(er.message)) setTimeout(passwordStep, 1800);
      }
    };
  };
  passwordStep();
}

/* ---------- dashboard ---------- */
async function dashboard() {
  loading();
  const u = state.user;
  const [s, followups] = await Promise.all([api('/stats'), u.role === 'ADMIN' ? [] : api('/followups')]);
  const hr = new Date().getHours(); const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  const total = s.by_status.reduce((a, b) => a + b.c, 0) || 1;
  const order = ['Issued', 'Received', 'In Treatment', 'Completed', 'Cancelled'];
  const actions = u.role === 'PHC_DOCTOR' ? h`<a class="btn primary" href="#/patients/new">Register patient</a>` : u.role === 'HOSPITAL_DOCTOR' ? h`<a class="btn primary" href="#/scan">Scan QR code</a>` : '';
  shell(h`${pageHead(`${greet}, ${u.name.replace(/^Dr\.\s*/, 'Dr. ')}`, u.facility_name || 'Whole network', actions)}
    <div class="stack">
    <div class="grid-stats">${s.cards.map((c) => h`<div class="stat"><div class="n">${c.value}</div><div class="l">${c.label}</div></div>`)}</div>
    ${followups.length ? followupCard(followups) : ''}
    <div class="grid-2">
      <div class="card flush"><div class="card-head" style="padding:18px 20px 0;margin:0"><h2>Recent referrals</h2><a href="#/referrals" class="small">View all</a></div>
        ${s.recent.length ? referralTable(s.recent, u) : empty('No referrals yet', u.role === 'HOSPITAL_DOCTOR' ? 'Scan a patient’s QR code to receive your first referral.' : 'Referrals appear here once a patient is referred.')}</div>
      <div class="card"><h2 style="margin-bottom:14px">Referral status</h2>
        <div class="bars">${order.map((st) => { const c = s.by_status.find((x) => x.status === st)?.c || 0; return h`<div class="bar"><span>${st}</span><div><i style="width:${Math.round((c / total) * 100)}%"></i></div><b>${c}</b></div>`; })}</div></div>
    </div></div>`, '#/');
  bindRows();
  $$('[data-fdone]').forEach((b) => b.onclick = () => guarded(b, async () => { await api(`/encounters/${b.dataset.fdone}/followup-done`, { method: 'POST' }); toast('Follow-up marked as done'); dashboard(); }));
}
const followupCard = (rows) => h`<div class="card flush"><div class="card-head" style="padding:18px 20px 0;margin:0"><h2>Follow-ups due</h2><span class="muted small">Overdue and the next 14 days</span></div>
  <div class="table-wrap"><table><thead><tr><th>Patient</th><th>Due</th><th>Diagnosis</th><th>Phone</th><th></th></tr></thead><tbody>
  ${rows.map((r) => h`<tr><td><a href="#/patients/${r.patient_id}"><b>${r.name}</b></a><div class="muted small">${r.uid}</div></td>
    <td>${r.overdue ? h`<span class="due overdue">Overdue · ${fmtDay(r.due)}</span>` : r.due_today ? h`<span class="due today">Today</span>` : h`<span class="due">${fmtDay(r.due)}</span>`}</td>
    <td class="small">${r.diagnosis}</td><td class="small"><a href="tel:${r.phone.replace(/[^\d+]/g, '')}">${r.phone}</a></td>
    <td class="right"><button class="btn sm" data-fdone="${r.encounter_id}">Mark done</button></td></tr>`)}</tbody></table></div></div>`;
function referralTable(rows, u) {
  return h`<div class="table-wrap"><table><thead><tr><th>Referral</th><th>${u.role === 'ADMIN' ? 'Patient ID' : 'Patient'}</th><th>Route</th><th>Urgency</th><th>Status</th></tr></thead><tbody>
    ${rows.map((r) => h`<tr class="link" data-href="#/referrals/${r.id}"><td><b>${r.ref_no}</b><div class="muted small">${fmtD(r.created_at)}</div></td>
      <td>${u.role === 'ADMIN' ? r.patient_uid : r.patient_name}<div class="muted small">${r.department}</div></td>
      <td class="small">${r.from_name}<div class="muted">to ${r.to_name}</div></td><td>${urgency(r.urgency)}</td><td>${badge(r.status_effective)}</td></tr>`)}</tbody></table></div>`;
}
function bindRows() { $$('tr[data-href]').forEach((tr) => tr.onclick = () => (location.hash = tr.dataset.href)); }

/* ---------- patients ---------- */
async function patientsPage() {
  loading();
  const u = state.user;
  shell(h`${pageHead('Patients', u.role === 'PHC_DOCTOR' ? 'Everyone registered at your health centre.' : 'Patients whose referrals you have opened.', u.role === 'PHC_DOCTOR' ? h`<a class="btn primary" href="#/patients/new">Register patient</a>` : '')}
    <div class="card flush"><div style="padding:16px 20px;border-bottom:1px solid var(--line)"><input type="search" id="q" placeholder="Search by name, patient ID, village or full 10-digit phone" aria-label="Search patients"></div><div id="list"></div></div>`, '#/patients');
  let t;
  const load = async () => {
    const rows = await api('/patients?q=' + encodeURIComponent($('#q').value));
    $('#list').innerHTML = render(rows.length ? h`<div class="table-wrap"><table><thead><tr><th>Patient</th><th>Age and gender</th><th>Village</th><th>Phone</th><th>Visits</th><th>Referrals</th></tr></thead><tbody>
      ${rows.map((p) => h`<tr class="link" data-href="#/patients/${p.id}"><td><b>${p.name}</b><div class="muted small">${p.uid}</div></td><td>${p.age}, ${p.gender}</td><td>${p.village || '—'}</td><td>${p.phone}</td><td>${p.visits}</td><td>${p.referrals}</td></tr>`)}</tbody></table></div>`
      : empty('No patients found', u.role === 'PHC_DOCTOR' ? 'Try a different search, or register a new patient.' : 'Patients appear here after you scan their referral QR code.'));
    bindRows();
  };
  $('#q').oninput = () => { clearTimeout(t); t = setTimeout(() => load().catch((e) => toast(e.message, true)), 250); };
  await load();
}

// Prefill + date-of-birth behaviour for the registration / edit form (runs after the form is rendered).
const wirePatientForm = (existing) => {
  const f = $('#f'), dob = $('#dob'), age = $('#age'), out = $('#age-out');
  const calc = (s) => { const [y, m, d] = s.split('-').map(Number); const n = new Date(); let a = n.getFullYear() - y; if (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d)) a--; return a; };
  const sync = () => {
    if (dob.value) { const a = calc(dob.value); out.textContent = a >= 0 && a <= 120 ? `Age: ${a} year${a === 1 ? '' : 's'}` : 'Check this date'; age.disabled = true; age.required = false; age.value = ''; }
    else { out.textContent = ''; age.disabled = false; age.required = true; }
  };
  if (existing) {
    const e = existing;
    for (const k of ['name', 'phone', 'dob', 'gender', 'state', 'district', 'taluk', 'village', 'blood_group', 'allergies']) if (f.elements[k]) f.elements[k].value = e[k] || '';
    if (!e.age_from_dob) age.value = e.age;
    const dis = new Set(JSON.parse(e.diseases || '[]')); const chr = new Set(String(e.chronic_conditions || '').split(',').map((x) => x.trim()).filter(Boolean));
    $$('input[name=diseases]', f).forEach((c) => { c.checked = dis.has(c.value); });
    $$('input[name=chronic]', f).forEach((c) => { c.checked = chr.has(c.value); });
  }
  dob.addEventListener('input', sync); sync();
};

async function patientFormPage(editId) {
  loading();
  const [catalog, existing] = await Promise.all([api('/catalog'), editId ? api('/patients/' + editId) : null]);
  if (existing && !existing.can_edit) throw new Error('Only the registering health centre can edit this record.');
  shell(h`${pageHead(editId ? 'Edit patient details' : 'Register patient', editId ? `${existing.patient.name} · ${existing.patient.uid}` : 'Smart registration · searchable disease and location lists')}
    <form class="card stack" id="f"><div class="form-grid">
      ${field('Full name', h`<input type="text" name="name" required maxlength="120">`)}
      ${field('Mobile number', h`<input type="tel" name="phone" inputmode="numeric" required placeholder="10-digit number">`)}
      ${field('Date of birth', h`<input type="date" name="dob" id="dob" min="1900-01-01" max="${todayStr()}">`, h`<span id="age-out" class="age-out"></span> Stored encrypted.`)}
      ${field('Age in years', h`<input type="number" name="age" id="age" min="0" max="120" required>`, 'Only if the exact date of birth is not known.')}
      ${field('Gender', h`<select name="gender" required><option value="">Select</option><option>Male</option><option>Female</option><option>Other</option></select>`)}
      ${field('State', h`<select name="state" id="state" required><option value="">Select state</option>${catalog.states.map(x=>h`<option>${x}</option>`)}</select>`)}
      ${field('District', h`<input name="district" id="district" list="district-list" required placeholder="Search or enter district"><datalist id="district-list"><option>Bagalkote</option><option>Ballari</option><option>Belagavi</option><option>Bengaluru Rural</option><option>Bengaluru Urban</option><option>Bidar</option><option>Chamarajanagar</option><option>Chikkaballapur</option><option>Chikkamagaluru</option><option>Chitradurga</option><option> Dakshina Kannada</option><option>Davanagere</option><option>Dharwad</option><option>Gadag</option><option>Hassan</option><option>Haveri</option><option>Kalaburagi</option><option>Kodagu</option><option>Kolar</option><option>Koppal</option><option>Mandya</option><option>Mysuru</option><option>Raichur</option><option>Ramanagara</option><option>Shivamogga</option><option>Tumakuru</option><option>Udupi</option><option>Uttara Kannada</option><option>Vijayanagara</option><option>Vijayapura</option><option>Yadgir</option></datalist>`)}
      ${field('Taluk', h`<input name="taluk" required placeholder="Taluk">`)}
      ${field('Village', h`<input name="village" required placeholder="Village / town">`)}
      ${field('Blood group', h`<select name="blood_group"><option value="">Unknown</option>${['A+','A-','B+','B-','AB+','AB-','O+','O-'].map(b=>h`<option>${b}</option>`)}</select>`)}
      ${field('Known allergies', h`<input type="text" name="allergies" maxlength="300" placeholder="Enter known allergies">`)}
    </div>
    <div class="stack-sm"><h2>Diseases / current diagnoses</h2><p class="muted small">Select all that apply. This is a clinical record and must be confirmed by a qualified doctor.</p><input type="search" id="disease-filter" placeholder="Search diseases"><div class="choice-grid" id="diseases">${catalog.diseases.map(d=>h`<label class="choice"><input type="checkbox" name="diseases" value="${d}"> ${d}</label>`)}</div></div>
    <div class="stack-sm"><h2>Long-term conditions</h2><div class="choice-grid">${catalog.chronic.map(d=>h`<label class="choice"><input type="checkbox" name="chronic" value="${d}"> ${d}</label>`)}</div></div>
    <div class="row"><button class="btn primary" type="submit">${editId ? 'Save changes' : 'Save patient & generate QR'}</button><a class="btn quiet" href="#/patients${editId ? '/' + editId : ''}">Cancel</a></div></form>`, '#/patients');
  wirePatientForm(existing && existing.patient);
  $('#disease-filter').oninput = e => $$('#diseases .choice').forEach(el => el.hidden = !el.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
  $('#f').onsubmit = e => { e.preventDefault(); guarded($('button[type=submit]'), async () => {
    const fd = new FormData(e.target), body = Object.fromEntries(fd); body.diseases=fd.getAll('diseases'); body.chronic_conditions=fd.getAll('chronic').join(', ');
    delete body.chronic;
    if (editId) { const saved = await api('/patients/' + editId, { method: 'PUT', body }); toast('Patient details saved'); location.hash = '#/patients/' + saved.id; return; }
    const patient=await api('/patients',{method:'POST',body});
    toast(`Registered ${patient.name} as ${patient.uid}. Patient QR created.`); location.hash='#/patients/'+patient.id;
  }); };
}

async function guidesPage() {
  const guides = [
    ['Diabetes','Check blood glucose as advised, follow the clinician-prescribed meal and activity plan, take prescribed medicines, and attend routine foot, eye and kidney checks.','Seek urgent care for confusion, fainting, severe weakness, vomiting or very high/low glucose symptoms.'],
    ['Hypertension','Reduce excess salt, stay physically active as advised, avoid tobacco, limit alcohol, monitor blood pressure and take prescribed medicines consistently.','Urgent evaluation is needed for chest pain, severe breathlessness, sudden weakness, confusion or severe headache with visual changes.'],
    ['Dengue','Prevent mosquito bites, remove stagnant water, use mosquito nets/repellent and maintain hydration. Avoid self-medicating; a clinician should advise medicines.','Abdominal pain, repeated vomiting, bleeding, drowsiness, cold/clammy skin or breathing difficulty need urgent hospital assessment.'],
    ['Malaria','Use mosquito nets/repellent, remove stagnant water and seek testing promptly for fever after possible exposure. Complete only the treatment prescribed by a clinician.','Confusion, seizures, jaundice, breathing difficulty or inability to drink are emergency warning signs.'],
    ['Tuberculosis (TB)','Complete the full clinician-prescribed treatment, attend follow-ups, ensure good ventilation and follow local infection-control advice; cover coughs and use a mask as advised.','Worsening breathlessness, coughing blood or severe weakness needs prompt medical assessment.'],
    ['Asthma','Know personal triggers, avoid smoke, follow the written asthma action plan and use inhalers exactly as prescribed.','Severe breathlessness, blue lips, inability to speak full sentences or poor response to reliever medicine is an emergency.'],
    ['Heart disease','Follow the cardiology plan, take prescribed medicines, attend follow-ups, avoid tobacco and follow clinician advice on diet and activity.','Chest pressure/pain, sudden breathlessness, fainting or cold sweating requires emergency services.'],
    ['Chronic kidney disease','Attend kidney-function and blood-pressure checks, discuss medicines and diet with the care team, and avoid over-the-counter painkillers unless approved.','Markedly reduced urine, severe swelling, breathlessness or confusion requires urgent assessment.'],
    ['Anaemia','Follow the advised evaluation and treatment; include iron-, folate- or B12-containing foods as appropriate to the cause. Do not start supplements without clinical advice.','Chest pain, fainting, severe breathlessness or rapid deterioration requires urgent care.'],
    ['Diarrhoeal illness','Use safe drinking water and handwashing; oral rehydration solution can help prevent dehydration while arranging care.','Blood in stool, inability to drink, very little urine, lethargy or signs of severe dehydration needs urgent care.']
  ];
  shell(h`${pageHead('Disease precautions & awareness','General education only. A clinician must confirm diagnosis and individualise care.')}
    <div class="card stack"><input id="guide-q" type="search" placeholder="Search a disease or condition"><div id="guide-list" class="guide-grid"></div></div>`, '#/guides');
  const draw=()=>{const q=$('#guide-q').value.toLowerCase();$('#guide-list').innerHTML=render(guides.filter(g=>g[0].toLowerCase().includes(q)).map(g=>h`<article class="guide-card"><h3>${g[0]}</h3><p><b>Precautions</b><br>${g[1]}</p><p class="warning-copy"><b>When to seek urgent care</b><br>${g[2]}</p></article>`));};$('#guide-q').oninput=draw;draw();
}

async function doctorsPage() {
  loading(); shell(h`${pageHead('Doctor directory','Registered doctors and healthcare facilities across the network')}
    <div class="card"><input id="doctor-q" type="search" placeholder="Search doctor, specialty, facility or district"><div id="doctor-list" class="doctor-grid" style="margin-top:18px"></div></div>`, '#/doctors');
  const load=async()=>{const rows=await api('/doctors?q='+encodeURIComponent($('#doctor-q').value));$('#doctor-list').innerHTML=render(rows.length?rows.map(d=>h`<article class="doctor-card"><span class="doctor-icon">✚</span><div><b>${d.name}</b><p class="muted">${d.specialization||'General physician'}</p><p>${d.facility_name}</p><p class="muted small">${d.facility_type==='PHC'?'Primary Health Centre':'District Hospital'} · ${d.district}</p>${d.address?h`<p class="muted small">${d.address}</p>`:''}</div></article>`):empty('No registered doctors found','Try another search. Only verified network directory entries are displayed.'));};
  let t;$('#doctor-q').oninput=()=>{clearTimeout(t);t=setTimeout(()=>load().catch(e=>toast(e.message,true)),250)};await load();
}

function encounterCard(e, { focus, canRefer, label } = {}) {
  return h`<article class="encounter ${focus ? 'focus' : ''}">
    <header><div><h3>${label || 'Consultation'} · ${fmtDT(e.created_at)}</h3><span class="muted small">${e.facility_name} · ${e.doctor_name}</span></div></header>
    <div class="sec"><b>Symptoms</b>${lines(e.symptoms)}</div>
    ${e.history ? h`<div class="sec"><b>Medical history</b>${lines(e.history)}</div>` : ''}
    ${e.vitals ? h`<div class="sec"><b>Vitals</b>${lines(e.vitals)}</div>` : ''}
    <div class="sec"><b>Diagnosis</b><p><strong>${e.diagnosis}</strong></p></div>
    ${e.follow_up_date ? h`<div class="sec"><b>Follow-up</b><p>${fmtDay(e.follow_up_date)}${e.follow_up_done ? ' (marked done)' : ''}</p></div>` : ''}
    ${e.prescriptions.length ? h`<div class="sec"><b>Prescriptions</b><table class="mini-table"><thead><tr><th>Medicine</th><th>Dose</th><th>Frequency</th><th>Duration</th></tr></thead><tbody>
      ${e.prescriptions.map((m) => h`<tr><td>${m.medicine}${m.notes ? h`<div class="muted small">${m.notes}</div>` : ''}</td><td>${m.dosage}</td><td>${m.frequency}</td><td>${m.duration}</td></tr>`)}</tbody></table></div>` : ''}
    ${e.tests.length ? h`<div class="sec"><b>Test reports</b><table class="mini-table"><tbody>
      ${e.tests.map((t) => h`<tr><td><b>${t.name}</b></td><td>${t.result || '—'}</td><td class="right">${t.has_file ? h`<button class="btn sm" data-file="${t.id}">View file</button>` : ''}</td></tr>`)}</tbody></table></div>` : ''}
    ${canRefer ? h`<div class="sec"><a class="btn sm" href="#/patients/${e.patient_id}/refer/${e.id}">Refer from this consultation</a></div>` : ''}
  </article>`;
}
function bindFiles() {
  $$('[data-file]').forEach((b) => b.onclick = async () => {
    const w = window.open('', '_blank');
    try {
      const res = await fetch(`/api/reports/${b.dataset.file}/file`, { headers: { Authorization: 'Bearer ' + state.token } });
      if (!res.ok) throw new Error('This file could not be opened.');
      w.location = URL.createObjectURL(await res.blob());
    } catch (e) { w.close(); toast(e.message, true); }
  });
}

async function patientPage(id) {
  loading();
  const { patient: p, encounters, referrals, can_edit } = await api('/patients/' + id);
  const u = state.user, own = p.facility_id === u.facility_id;
  const ageText = `${p.age} years${p.age_from_dob ? '' : ' (approx.)'}`;
  shell(h`${pageHead(p.name, `${p.uid} · registered at ${p.facility_name}`, h`${can_edit ? h`<a class="btn" href="#/patients/${p.id}/edit">Edit details</a>` : ''}<a class="btn" href="#/patients/${p.id}/qr">Patient QR identity</a><a class="btn primary" href="#/patients/${p.id}/visit">New consultation</a>`)}
    <div class="patient-summary"><div class="patient-summary-main"><span class="eyebrow">LONGITUDINAL HEALTH RECORD</span><h2>${p.name}</h2><p>${p.uid} · ${ageText} · ${p.gender}${p.dob ? ` · Born ${fmtDay(p.dob)}` : ''}</p></div><div class="patient-metrics"><div><b>${encounters.length}</b><span>Consultations</span></div><div><b>${referrals.length}</b><span>Referrals</span></div><div><b>${p.blood_group || '—'}</b><span>Blood group</span></div></div></div>
    <div class="grid-2"><div class="stack">
      <section class="stack"><div class="history-head"><div><h2>Consultation history</h2><p class="muted small">Most recent visits first · all authorised facilities</p></div>${encounters.length ? h`<input id="history-filter" type="search" placeholder="Filter by diagnosis or symptom" aria-label="Filter consultation history">` : ''}</div>
        <div id="history-list" class="stack">${encounters.length ? encounters.map((e) => encounterCard(e, { canRefer: u.role === 'PHC_DOCTOR' && own && e.facility_id === u.facility_id })) : h`<div class="card">${empty('No consultations yet', 'Record the first consultation to start this patient’s history.')}</div>`}</div></section>
    </div><div class="stack side-col">
      <div class="card"><h2 style="margin-bottom:12px">Patient details</h2><dl class="kv">
        <dt>Date of birth</dt><dd>${p.dob ? h`${fmtDay(p.dob)} <span class="muted">(${p.age} years)</span>` : h`<span class="muted">Not recorded (age ${p.age}, approx.)</span>${can_edit ? h` <a href="#/patients/${p.id}/edit">Add date of birth</a>` : ''}`}</dd>
        <dt>Gender</dt><dd>${p.gender}</dd><dt>Phone</dt><dd>${p.phone}</dd><dt>Location</dt><dd>${[p.village, p.taluk, p.district, p.state].filter(Boolean).join(', ') || '—'}</dd><dt>Diseases</dt><dd>${(JSON.parse(p.diseases || '[]')).join(', ') || 'Not recorded'}</dd>
        <dt>Blood group</dt><dd>${p.blood_group || 'Unknown'}</dd>
        <dt>Allergies</dt><dd>${p.allergies ? h`<span class="allergy">${p.allergies}</span>` : 'None recorded'}</dd>
        <dt>Long-term conditions</dt><dd>${p.chronic_conditions || 'None recorded'}</dd></dl></div>
      <div class="card"><div class="card-head"><h2>Government schemes</h2><a class="small" href="#/schemes">Directory</a></div><div id="schemes-panel" class="stack-sm"><p class="muted small">Loading…</p></div></div>
      <div class="card"><h2 style="margin-bottom:12px">Referrals</h2>
        ${referrals.length ? h`<div class="stack-sm">${referrals.map((r) => h`<a href="#/referrals/${r.id}" style="color:inherit"><div class="row" style="justify-content:space-between"><span><b>${r.ref_no}</b><br><span class="muted small">${r.department} · ${r.to_name}</span></span>${badge(r.status_effective)}</div></a>`)}</div>` : h`<p class="muted">No referrals for this patient.</p>`}</div>
    </div></div>`, '#/patients');
  bindFiles();
  if ($('#history-filter')) $('#history-filter').oninput = (ev) => {
    const q = ev.target.value.toLowerCase();
    $$('#history-list .encounter').forEach((card) => { card.hidden = !card.textContent.toLowerCase().includes(q); });
  };
  loadSchemePanel(p).catch((e) => { const b = $('#schemes-panel'); if (b) b.textContent = e.message; });
}

/* ---------- scheme panel on the patient record ---------- */
const STATUS_CHOICES = ['Screened', 'Applied', 'Enrolled', 'Not eligible'];
async function loadSchemePanel(p) {
  const box = $('#schemes-panel');
  const [cat, first] = await Promise.all([schemeCatalog(), api(`/patients/${p.id}/schemes`)]);
  const byId = Object.fromEntries(cat.schemes.map((s) => [s.id, s]));
  let data = first, editing = null, showAll = false;
  const toggles = { pregnant: false, lactating: false, household: '', employment: '' };

  const form = (id) => {
    const cur = data.enrolments.find((x) => x.scheme_id === id);
    return h`<form class="enrol-form stack-sm" data-form="${id}">
      <div class="row"><select name="status" aria-label="Status">${STATUS_CHOICES.map((s) => h`<option ${cur && cur.status === s ? new Raw('selected') : ''}>${s}</option>`)}</select>
        <input name="reference" placeholder="Card / application no." maxlength="40" value="${cur ? cur.reference : ''}" aria-label="Card or application number"></div>
      <input name="note" placeholder="Note (optional)" maxlength="300" value="${cur ? cur.note : ''}" aria-label="Note">
      <div class="row"><button class="btn sm primary" type="submit">Save</button><button class="btn sm quiet" type="button" data-cancel>Cancel</button>${cur ? h`<button class="btn sm quiet danger" type="button" data-remove="${id}">Remove</button>` : ''}</div></form>`;
  };
  const draw = () => {
    const done = new Set(data.enrolments.map((e) => e.scheme_id));
    const sug = data.matches.filter((m) => m.level !== 'open' && !done.has(m.id));
    const shown = showAll ? sug : sug.slice(0, 5);
    const openCount = data.matches.filter((m) => m.level === 'open').length;
    box.innerHTML = render(h`
      <div class="stack-sm">${data.enrolments.length ? data.enrolments.map((e) => h`<div class="enrol">
          <div class="row" style="justify-content:space-between"><b>${e.scheme_name}</b>${badge(e.status)}</div>
          <div class="muted small">${e.reference ? h`Ref: <span class="mono">${e.reference}</span> · ` : ''}${e.updated_by_name}, ${fmtD(e.updated_at)}${e.note ? h` · ${e.note}` : ''}</div>
          ${editing === e.scheme_id ? form(e.scheme_id) : h`<button class="btn sm quiet" data-rec="${e.scheme_id}">Update</button>`}</div>`)
        : h`<p class="muted small">No scheme enrolments recorded yet.</p>`}</div>
      <details class="fold-sm" ${data.enrolments.length ? '' : new Raw('open')}><summary>Check eligibility (${data.profile.age != null ? `age ${data.profile.age}` : 'age unknown'}${data.profile.conditions.length ? ', ' + data.profile.conditions.length + ' condition(s) on file' : ''})</summary>
        <form class="stack-sm" id="sch-toggles">
          ${p.gender !== 'Male' ? h`<div class="row"><label class="choice"><input type="checkbox" name="pregnant" ${toggles.pregnant ? new Raw('checked') : ''}> Pregnant</label><label class="choice"><input type="checkbox" name="lactating" ${toggles.lactating ? new Raw('checked') : ''}> Breastfeeding</label></div>` : ''}
          <div class="row"><select name="household" aria-label="Ration card type"><option value="">Ration card: not sure</option><option value="bpl" ${toggles.household === 'bpl' ? new Raw('selected') : ''}>BPL / priority card</option><option value="apl" ${toggles.household === 'apl' ? new Raw('selected') : ''}>APL / general card</option></select>
            <select name="employment" aria-label="Work or membership">${EMPLOYMENT_OPTIONS.map(([v, l]) => h`<option value="${v}" ${toggles.employment === v ? new Raw('selected') : ''}>${l}</option>`)}</select></div>
          <button class="btn sm" type="submit">Update suggestions</button></form>
        ${shown.length ? h`<div class="stack-sm">${shown.map((m) => { const s = byId[m.id]; return h`<div class="sug"><div class="row" style="justify-content:space-between"><b>${s.name}</b><span class="pill m-${m.level}">${LEVEL_LABEL[m.level]}</span></div>
            <div class="muted small">${m.reason}</div>
            <div class="row">${editing === m.id ? '' : h`<button class="btn sm" data-rec="${m.id}">Record</button>`}<a class="small" href="#/schemes/${m.id}">Details</a></div>${editing === m.id ? form(m.id) : ''}</div>`; })}
          ${sug.length > 5 ? h`<button class="btn sm quiet" id="sch-more">${showAll ? 'Show fewer' : `Show all ${sug.length}`}</button>` : ''}</div>` : h`<p class="muted small">No further suggestions for these details.</p>`}
        ${openCount ? h`<p class="muted small">${openCount} more schemes are open to everyone. <a href="#/schemes">See the directory</a>.</p>` : ''}
        <p class="muted small">Suggestions are guidance only. Confirm eligibility with the official source before telling a family they qualify.</p>
      </details>`);
    $$('[data-rec]', box).forEach((b) => b.onclick = () => { editing = b.dataset.rec; draw(); });
    $$('[data-cancel]', box).forEach((b) => b.onclick = () => { editing = null; draw(); });
    $$('[data-remove]', box).forEach((b) => b.onclick = () => guarded(b, async () => { data.enrolments = (await api(`/patients/${p.id}/schemes/${b.dataset.remove}`, { method: 'DELETE' })).enrolments; editing = null; draw(); toast('Removed'); }));
    $$('.enrol-form', box).forEach((f) => f.onsubmit = (ev) => { ev.preventDefault(); guarded($('button[type=submit]', f), async () => {
      const body = Object.fromEntries(new FormData(f));
      data.enrolments = (await api(`/patients/${p.id}/schemes/${f.dataset.form}`, { method: 'PUT', body })).enrolments; editing = null; draw(); toast('Scheme record saved');
    }); });
    const t = $('#sch-toggles', box);
    if (t) t.onsubmit = (ev) => { ev.preventDefault(); guarded($('button[type=submit]', t), async () => {
      const fd = new FormData(t);
      toggles.pregnant = fd.has('pregnant'); toggles.lactating = fd.has('lactating'); toggles.household = fd.get('household') || ''; toggles.employment = fd.get('employment') || '';
      const r = await api(`/patients/${p.id}/schemes/match`, { method: 'POST', body: toggles });
      data = { ...data, profile: r.profile, matches: r.matches }; draw();
    }); };
    const more = $('#sch-more', box); if (more) more.onclick = () => { showAll = !showAll; draw(); };
  };
  draw();
}

async function patientQrPage(id) {
  loading(); const data = await api(`/patients/${id}/qr`); const c = data.card;
  shell(h`${pageHead('Patient digital health identity', `${data.uid} · Secure QR reference`)}
    <div class="qr-layout"><div class="card qr-panel"><div><span class="qr-kicker">DIGITAL HEALTH ID</span><h2>One QR. Complete patient history.</h2><p class="muted">A clinician scans this code, signs in, and the app opens the patient's longitudinal record. The QR contains no name, phone number, diagnosis or report.</p><img class="patient-qr" src="${data.qr}" alt="Secure patient QR code"><p class="patient-uid">${data.uid}</p><div class="row"><a class="btn primary" href="${data.qr}" download="${data.uid}-QR.png">Download QR</a><button class="btn" id="print-qr">Print health card</button><button class="btn" id="copy-qr-link">Copy secure link</button></div></div></div>
      <aside class="card qr-steps"><h3>How to retrieve history</h3><ol><li>Open Arogya Vahini on a phone or computer.</li><li>Sign in using an active PHC or hospital doctor account.</li><li>Choose <b>Scan QR code</b>, then scan this code or paste its secure link.</li><li>The patient's profile opens with consultations, diagnoses, prescriptions, reports and referrals.</li></ol>
        <div class="notice">If scanning from the phone's camera app, sign in when prompted. You will be returned to this patient record automatically.</div>
        <div class="notice warn" style="margin-top:10px">The printed health card shows the patient’s name, date of birth, blood group and allergy alert, so hand it only to the patient or their family.</div></aside></div>`, '#/patients');
  $('#print-qr').onclick = () => printHealthCard(data, c);
  $('#copy-qr-link').onclick = async () => { try { await navigator.clipboard.writeText(data.link); toast('Secure patient link copied'); } catch { toast('Clipboard unavailable. Use Download QR instead.', true); } };
}

function printHealthCard(data, c) {
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the card.', true);
  const dobLine = c.dob ? `Date of birth: <b>${esc(fmtDay(c.dob))}</b>` : `Age: <b>${esc(c.age)} years</b> (approx.)`;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(data.uid)} health card</title><style>
    body{font-family:system-ui,Segoe UI,Arial,sans-serif;margin:24px;color:#14302f}
    .card{width:86mm;border:1.5px solid #1f5f5b;border-radius:10px;overflow:hidden;page-break-inside:avoid}
    .top{background:#1f5f5b;color:#fff;padding:7px 12px;font-weight:700;font-size:13px;display:flex;justify-content:space-between}
    .body{display:flex;gap:10px;padding:10px 12px;align-items:center}.body img{width:28mm;height:28mm}
    .body h1{font-size:15px;margin:0 0 4px}.body p{margin:2px 0;font-size:11px}
    .alert{margin:0 12px 10px;padding:5px 8px;border:1px solid #b3261e;color:#b3261e;border-radius:6px;font-size:11px}
    .foot{padding:6px 12px;background:#eef4f3;font-size:9.5px;color:#4a6563}
    @media print{body{margin:0}}</style></head><body><div class="card">
    <div class="top"><span>Arogya Vahini</span><span>Health card</span></div>
    <div class="body"><img src="${esc(data.qr)}" alt="QR"><div><h1>${esc(c.name)}</h1><p>ID: <b>${esc(data.uid)}</b></p><p>${dobLine}</p><p>Gender: ${esc(c.gender)}${c.blood_group ? ' · Blood group: <b>' + esc(c.blood_group) + '</b>' : ''}</p></div></div>
    ${c.allergies ? `<div class="alert"><b>Allergy alert:</b> ${esc(c.allergies)}</div>` : ''}
    <div class="foot">Doctors: scan this QR in Arogya Vahini after signing in. The QR holds no medical details.</div></div></body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 400);
}

/* ---------- consultation form ---------- */
const rxRow = () => h`<div class="rx-row"><input type="text" data-k="medicine" placeholder="Medicine" aria-label="Medicine"><input type="text" data-k="dosage" placeholder="Dose" aria-label="Dose"><input type="text" data-k="frequency" placeholder="Frequency" aria-label="Frequency"><input type="text" data-k="duration" placeholder="Duration" aria-label="Duration"><button type="button" class="icon-btn" aria-label="Remove medicine" data-rm>×</button></div>`;
const testRow = () => h`<div class="test-row"><input type="text" data-k="name" placeholder="Test, for example ECG" aria-label="Test name"><input type="text" data-k="result" placeholder="Result" aria-label="Result"><input type="file" data-k="file" accept="application/pdf,image/png,image/jpeg" aria-label="Report file"><button type="button" class="icon-btn" aria-label="Remove test" data-rm>×</button></div>`;
function addRow(container, tpl) { container.insertAdjacentHTML('beforeend', render(tpl())); const row = container.lastElementChild; $('[data-rm]', row).onclick = () => row.remove(); }

async function visitPage(id) {
  loading();
  const { patient: p } = await api('/patients/' + id);
  shell(h`${pageHead('New consultation', `${p.name} · ${p.uid}`)}
    <form class="stack" id="f" style="max-width:860px">
      <div class="card stack"><h2>Visit</h2><div class="form-grid">
        ${field('Symptoms', h`<textarea name="symptoms" required></textarea>`)}
        ${field('Medical history', h`<textarea name="history"></textarea>`, p.chronic_conditions ? `On file: ${p.chronic_conditions}` : '')}
        ${field('Vitals', h`<input type="text" name="vitals" placeholder="BP, pulse, temperature, SpO2">`)}
        ${field('Diagnosis', h`<input type="text" name="diagnosis" required>`)}
        ${field('Follow-up date (optional)', h`<input type="date" name="follow_up_date" min="${todayStr()}">`, 'The patient will appear under Follow-ups due on your dashboard.')}</div></div>
      <div class="card stack"><div class="card-head" style="margin:0"><h2>Prescriptions</h2><button type="button" class="btn sm" id="addrx">Add medicine</button></div><div class="repeat" id="rx"></div></div>
      <div class="card stack"><div class="card-head" style="margin:0"><h2>Test reports</h2><button type="button" class="btn sm" id="addtest">Add test</button></div>
        <div class="repeat" id="tests"></div><p class="muted small">Attach a PDF, PNG or JPG up to 8 MB per report.</p></div>
      <div class="row"><button class="btn primary" type="submit">Save consultation</button><a class="btn quiet" href="#/patients/${p.id}">Cancel</a></div>
    </form>`, '#/patients');
  addRow($('#rx'), rxRow); addRow($('#tests'), testRow);
  $('#addrx').onclick = () => addRow($('#rx'), rxRow);
  $('#addtest').onclick = () => addRow($('#tests'), testRow);
  $('#f').onsubmit = (ev) => { ev.preventDefault(); guarded($('button[type=submit]'), async () => {
    const fd = new FormData(); const f = ev.target;
    ['symptoms', 'history', 'vitals', 'diagnosis', 'follow_up_date'].forEach((k) => fd.append(k, f.elements[k].value));
    const rx = $$('.rx-row').map((r) => Object.fromEntries($$('[data-k]', r).map((i) => [i.dataset.k, i.value]))).filter((m) => m.medicine.trim());
    const tests = [];
    $$('.test-row').forEach((r, i) => {
      const name = $('[data-k=name]', r).value.trim(); if (!name) return;
      const file = $('[data-k=file]', r).files[0]; const t = { name, result: $('[data-k=result]', r).value };
      if (file) { if (file.size > 8 * 1024 * 1024) throw new Error(`${file.name} is larger than 8 MB.`); t.fileKey = 'file' + i; fd.append(t.fileKey, file); }
      tests.push(t);
    });
    fd.append('prescriptions', JSON.stringify(rx)); fd.append('tests', JSON.stringify(tests));
    await api(`/patients/${p.id}/encounters`, { method: 'POST', form: fd });
    toast('Consultation saved'); location.hash = '#/patients/' + p.id;
  }); };
}

/* ---------- create referral ---------- */
async function referPage(pid, eid) {
  loading();
  const [{ patient: p, encounters }, hospitals] = await Promise.all([api('/patients/' + pid), api('/facilities?type=DISTRICT')]);
  const mine = encounters.filter((e) => e.facility_id === state.user.facility_id);
  if (!mine.length) return fail(new Error('Record a consultation before creating a referral.'));
  shell(h`${pageHead('Refer patient', `${p.name} · ${p.uid}`)}
    <form class="card stack" id="f" style="max-width:760px"><div class="form-grid">
      <div class="full">${field('Consultation to share', h`<select name="encounter_id">${mine.map((e) => h`<option value="${e.id}" ${String(e.id) === String(eid) ? new Raw('selected') : ''}>${fmtD(e.created_at)} · ${e.diagnosis}</option>`)}</select>`, 'The district doctor sees this consultation and the patient’s earlier history.')}</div>
      ${field('Refer to', h`<select name="to_facility_id" required><option value="">Choose a district hospital</option>${hospitals.map((f) => h`<option value="${f.id}">${f.name}</option>`)}</select>`)}
      ${field('Department or specialty', h`<input type="text" name="department" required placeholder="For example Cardiology">`)}
      <div class="field"><span class="label">Urgency</span><div class="seg" role="radiogroup">${['Routine', 'Urgent', 'Emergency'].map((u, i) => h`<label><input type="radio" name="urgency" value="${u}" ${i === 0 ? new Raw('checked') : ''}><span>${u}</span></label>`)}</div></div>
      ${field('QR code stays valid for', h`<select name="valid_days"><option value="3">3 days</option><option value="7">7 days</option><option value="14" selected>14 days</option><option value="30">30 days</option></select>`)}
      <div class="full">${field('Reason for referral', h`<textarea name="reason" required placeholder="What the district doctor should evaluate or treat"></textarea>`)}</div>
    </div><div class="row"><button class="btn primary" type="submit">Create referral and QR code</button><a class="btn quiet" href="#/patients/${p.id}">Cancel</a></div></form>`, '#/patients');
  $('#f').onsubmit = (ev) => { ev.preventDefault(); guarded($('button[type=submit]'), async () => {
    const body = Object.fromEntries(new FormData(ev.target)); body.patient_id = p.id;
    const r = await api('/referrals', { method: 'POST', body });
    sessionStorage.setItem('av_qr_' + r.referral.id, r.qr);
    toast('Referral created'); location.hash = '#/referrals/' + r.referral.id;
  }); };
}

/* ---------- referrals ---------- */
async function referralsPage() {
  loading();
  const u = state.user; let status = '';
  shell(h`${pageHead('Referrals', u.role === 'HOSPITAL_DOCTOR' ? 'Referrals you have opened by scanning a QR code.' : u.role === 'PHC_DOCTOR' ? 'Referrals issued from your health centre.' : 'Routing and status only. Medical details are not shown to administrators.', u.role === 'HOSPITAL_DOCTOR' ? h`<a class="btn primary" href="#/scan">Scan QR code</a>` : '')}
    <div class="card flush"><div class="row" style="padding:16px 20px;border-bottom:1px solid var(--line)">
      <input type="search" id="q" class="grow" style="max-width:340px" placeholder="Search by referral number or patient" aria-label="Search referrals">
      <div class="chips" id="chips">${['All', 'Issued', 'Received', 'In Treatment', 'Completed', 'Cancelled', 'Expired'].map((s) => h`<button class="chip" aria-pressed="${s === 'All'}" data-s="${s === 'All' ? '' : s}">${s}</button>`)}</div></div>
      <div id="list"></div></div>`, '#/referrals');
  const load = async () => {
    const rows = await api(`/referrals?q=${encodeURIComponent($('#q').value)}&status=${encodeURIComponent(status)}`);
    $('#list').innerHTML = render(rows.length ? referralTable(rows, u) : empty('No referrals found', 'Change the filter or search to see more.')); bindRows();
  };
  let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(() => load().catch((e) => toast(e.message, true)), 250); };
  $$('#chips .chip').forEach((c) => c.onclick = () => { status = c.dataset.s; $$('#chips .chip').forEach((x) => x.setAttribute('aria-pressed', x === c)); load().catch((e) => toast(e.message, true)); });
  await load();
}

async function referralPage(id) {
  loading();
  const d = await api('/referrals/' + id); const r = d.referral; const u = state.user;
  const st = r.status_effective; const active = st === 'Issued';
  let qr = sessionStorage.getItem('av_qr_' + id);
  if (u.role === 'PHC_DOCTOR' && active && !qr) { try { qr = (await api(`/referrals/${id}/qr`)).qr; } catch { /* inactive */ } }
  const slip = u.role === 'ADMIN' ? '' : h`<div class="slip">
    <div class="slip-top"><b>Arogya Vahini referral</b><span>${r.ref_no}</span></div>
    <div class="slip-route"><div><small>From</small><b>${r.from_name}</b></div><span class="arrow">→</span><div><small>To</small><b>${r.to_name}</b></div></div>
    <div class="slip-body">
      <div class="qr ${qr && active ? '' : 'off'}">${qr && active ? h`<img src="${qr}" alt="Referral QR code for ${r.ref_no}">` : h`<span>${u.role === 'PHC_DOCTOR' ? (r.accessed_at ? 'Opened by the hospital. This code can no longer be used.' : 'This code is not active.') : 'Opened at your hospital'}</span>`}</div>
      <dl class="kv" style="grid-template-columns:110px 1fr"><dt>Patient</dt><dd><b>${r.patient_name}</b> (${r.patient_uid})</dd><dt>Department</dt><dd>${r.department}</dd><dt>Urgency</dt><dd>${urgency(r.urgency)}</dd><dt>Status</dt><dd>${badge(st)}</dd><dt>Valid until</dt><dd>${fmtD(r.expires_at)}</dd><dt>Referred by</dt><dd>${r.referred_by_name}</dd></dl></div>
    <div class="slip-foot">Show this code at the ${r.to_name} registration desk. It holds only a secure reference, no medical details. Only the named hospital’s doctors can open it.</div></div>`;
  const timeline = h`<div class="card"><h2 style="margin-bottom:14px">Progress</h2><ol class="timeline">${d.events.map((ev) => h`<li><b>${ev.status}</b>${ev.note ? h`<p>${ev.note}</p>` : ''}<div class="when">${fmtDT(ev.created_at)}${ev.user_name ? ' · ' + ev.user_name : ''}</div></li>`)}</ol></div>`;
  const canUpdate = !['Completed', 'Cancelled', 'Expired'].includes(st) && ((u.role === 'HOSPITAL_DOCTOR' && r.accessed_at) || u.role === 'PHC_DOCTOR');
  const update = !canUpdate ? '' : h`<div class="card stack no-print"><h2>Update referral</h2><form class="stack" id="upd">
      ${field('Note', h`<textarea name="note" placeholder="${u.role === 'HOSPITAL_DOCTOR' ? 'Treatment progress, admission, outcome' : 'Message for the receiving hospital'}"></textarea>`)}
      <div class="row">${u.role === 'HOSPITAL_DOCTOR' ? h`<button class="btn" data-s="" type="submit">Add note</button>${st === 'Received' ? h`<button class="btn primary" data-s="In Treatment" type="submit">Start treatment</button>` : ''}<button class="btn primary" data-s="Completed" type="submit">Mark completed</button>` : h`<button class="btn" data-s="" type="submit">Add note</button>${st === 'Issued' ? h`<button class="btn danger" data-s="Cancelled" type="submit">Cancel referral</button>` : ''}`}</div></form></div>`;
  const phcTools = u.role === 'PHC_DOCTOR' && !r.accessed_at && st !== 'Cancelled' ? h`<div class="row no-print"><button class="btn" id="print">Print slip</button><button class="btn" id="reissue">Reissue QR code</button></div>` : u.role === 'PHC_DOCTOR' ? '' : '';
  const record = u.role === 'ADMIN' ? h`<div class="card"><div class="notice">Medical details are hidden from administrators. You can see routing, status and the audit trail.</div></div>`
    : h`<section class="stack record-col"><div class="card stack"><h2>Reason for referral</h2><p>${r.reason}</p></div>
      <div class="card"><h2 style="margin-bottom:12px">Patient</h2><dl class="kv"><dt>Name</dt><dd>${d.patient.name} (${d.patient.uid})</dd><dt>Age and gender</dt><dd>${d.patient.age}${d.patient.age_from_dob ? '' : ' (approx.)'}, ${d.patient.gender}</dd><dt>Date of birth</dt><dd>${d.patient.dob ? fmtDay(d.patient.dob) : 'Not recorded'}</dd><dt>Blood group</dt><dd>${d.patient.blood_group || 'Unknown'}</dd><dt>Phone</dt><dd>${d.patient.phone}</dd>
        <dt>Allergies</dt><dd>${d.patient.allergies ? h`<span class="allergy">${d.patient.allergies}</span>` : 'None recorded'}</dd><dt>Long-term conditions</dt><dd>${d.patient.chronic_conditions || 'None recorded'}</dd></dl></div>
      ${d.schemes && d.schemes.length ? h`<div class="card"><h2 style="margin-bottom:12px">Government scheme cards</h2><div class="stack-sm">${d.schemes.map((x) => h`<div class="row" style="justify-content:space-between"><span><b>${x.scheme_name}</b>${x.reference ? h`<br><span class="muted small">Ref: <span class="mono">${x.reference}</span></span>` : ''}</span>${badge(x.status)}</div>`)}</div></div>` : ''}
      ${encounterCard(d.encounter, { focus: true, label: 'Referred consultation' })}
      ${d.history.length ? h`<details class="fold"><summary>Earlier history (${d.history.length})</summary><div>${d.history.map((e) => encounterCard(e))}</div></details>` : ''}
      ${u.role === 'HOSPITAL_DOCTOR' ? h`<div><a class="btn" href="#/patients/${d.patient.id}/visit">Record a consultation here</a></div>` : ''}</section>`;
  shell(h`${pageHead(r.ref_no, u.role === 'ADMIN' ? `${r.from_name} to ${r.to_name}` : `${r.patient_name} · ${r.department}`, h`<a class="btn quiet" href="#/referrals">All referrals</a>`)}
    <div class="grid-2"><div class="stack">${slip}${phcTools}${record}</div><div class="stack side-col">${update}${timeline}</div></div>`, '#/referrals');
  bindFiles();
  const act = async (fn, msg) => { try { await fn(); toast(msg); referralPage(id); } catch (e) { toast(e.message, true); } };
  if ($('#upd')) $('#upd').onsubmit = (ev) => { ev.preventDefault(); const s = ev.submitter?.dataset.s || ''; const note = ev.target.note.value;
    if (s === 'Cancelled' && !confirm('Cancel this referral? The QR code will stop working.')) return;
    if (!s && !note.trim()) return toast('Write a note first.', true);
    act(() => api(`/referrals/${id}/update`, { method: 'POST', body: { status: s, note } }), s ? `Status set to ${s}` : 'Note added'); };
  if ($('#print')) $('#print').onclick = () => window.print();
  if ($('#reissue')) $('#reissue').onclick = async () => {
    if (!confirm('Reissue the QR code? The current code will stop working.')) return;
    try { const out = await api(`/referrals/${id}/reissue`, { method: 'POST', body: {} }); sessionStorage.setItem('av_qr_' + id, out.qr); toast('New QR code issued'); referralPage(id); } catch (e) { toast(e.message, true); }
  };
}

/* ---------- scanning ---------- */
let scanner = null;
async function stopScanner() { if (scanner) { try { await scanner.stop(); scanner.clear(); } catch { /* already stopped */ } scanner = null; } }
function decodeQrPayload(value) {
  const raw = String(value || '').trim();
  if (!raw) throw new Error('Scan a QR code or paste its link.');
  // QR readers may return the complete URL, a hash route, or just the opaque token.
  const patientMatch = raw.match(/(?:#\/p\/|[?&](?:patient|patient_token)=)([A-Za-z0-9_-]+)/i);
  if (patientMatch) return { kind: 'patient', token: patientMatch[1] };
  const referralMatch = raw.match(/#\/r\/([A-Za-z0-9_-]+)/i);
  if (referralMatch) return { kind: 'referral', token: referralMatch[1] };
  if (/^[A-Za-z0-9_-]{24,200}$/.test(raw)) return { kind: 'patient', token: raw };
  return { kind: 'referral', token: raw };
}
async function openToken(value) {
  const parsed = decodeQrPayload(value);
  if (parsed.kind === 'patient') {
    const result = await api('/patient-qr/scan', { method: 'POST', body: { token: parsed.token } });
    toast('Patient history opened'); location.hash = '#/patients/' + result.patient_id; return;
  }
  const { id } = await api('/referrals/scan', { method: 'POST', body: { token: parsed.token } });
  toast('Referral opened'); location.hash = '#/referrals/' + id;
}
function loadScannerLib() {
  return window.Html5Qrcode ? Promise.resolve() : new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
    s.onload = res; s.onerror = () => rej(new Error('The camera scanner could not be loaded. Paste the referral link below instead.')); document.head.append(s);
  });
}
function scanPage() {
  shell(h`${pageHead('Scan QR code', 'Scan a patient identity QR to open the full medical history, or scan a referral QR to open its transfer record. Sign in as a doctor first.')}
    <div class="grid-2"><div class="card stack"><div id="reader"></div><div class="row"><button class="btn primary" id="cam">Start camera</button><button class="btn" id="stop" hidden>Stop camera</button></div>
      <p class="muted small">Camera access needs a secure connection (https) or localhost.</p><p class="error-text" id="err" hidden></p></div>
      <div class="card stack"><h2>Enter manually</h2><form class="stack" id="manual">${field('Patient QR or referral link / code', h`<input type="text" id="code" required autocomplete="off">`, 'For example, copied from a phone that scanned the code.')}<button class="btn" type="submit">Open record</button></form></div></div>`, '#/scan');
  const show = (m) => { $('#err').textContent = m; $('#err').hidden = !m; };
  $('#manual').onsubmit = (e) => { e.preventDefault(); show(''); openToken($('#code').value).catch((er) => show(er.message)); };
  $('#cam').onclick = async () => {
    show('');
    try {
      await loadScannerLib(); scanner = new window.Html5Qrcode('reader'); let busy = false;
      await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 240 }, async (text) => {
        if (busy) return; busy = true;
        try { await stopScanner(); await openToken(text); } catch (er) { show(er.message); $('#cam').hidden = false; $('#stop').hidden = true; }
      });
      $('#cam').hidden = true; $('#stop').hidden = false;
    } catch (er) { show(typeof er === 'string' ? 'Camera could not start: ' + er : er.message); await stopScanner(); }
  };
  $('#stop').onclick = async () => { await stopScanner(); $('#cam').hidden = false; $('#stop').hidden = true; };
}
async function scanLink(token) {
  if (!state.user) { sessionStorage.setItem('av_pending', '#/r/' + token); location.hash = '#/login'; return; }
  loading();
  if (state.user.role !== 'HOSPITAL_DOCTOR') return fail(new Error('Only doctors at the receiving district hospital can open a referral code.'));
  try { await openToken(token); } catch (e) { fail(e); }
}

/* ---------- patient-facing tracking ---------- */
function trackPage() {
  app.innerHTML = render(h`<div class="auth-form" style="min-height:100vh"><div class="card stack" style="width:min(480px,100%)">
    <a class="brand" href="#/login" style="padding:0"><span class="logo">${logoSvg}</span>Arogya Vahini</a>
    <div><h1 style="font-size:1.5rem">Track a referral</h1><p class="muted">Enter the referral number printed on your slip and the mobile number given at the health centre. No medical details are shown.</p></div>
    <form class="stack" id="f">${field('Referral number', h`<input type="text" id="ref" placeholder="REF-20260101-1234" required autocomplete="off">`)}${field('Mobile number', h`<input type="tel" id="ph" inputmode="numeric" required>`)}
      <p class="error-text" id="err" hidden></p><button class="btn primary" type="submit">Check status</button></form>
    <div id="out"></div><a class="small" href="#/login">Staff sign in</a></div></div>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); $('#err').hidden = true; $('#out').innerHTML = '';
    try {
      const r = await api('/public/track', { method: 'POST', body: { ref_no: $('#ref').value, phone: $('#ph').value } });
      $('#out').innerHTML = render(h`<div class="stack"><div class="row" style="justify-content:space-between"><b>${r.ref_no}</b>${badge(r.status)}</div>
        <p>Referred from <b>${r.from}</b> to <b>${r.to}</b> for ${r.department}. ${r.status === 'Issued' ? `Take your QR code to the hospital before ${fmtD(r.valid_until)}.` : ''}</p>
        <ol class="timeline">${r.events.map((ev) => h`<li><b>${ev.status}</b><div class="when">${fmtDT(ev.created_at)}</div></li>`)}</ol></div>`);
    } catch (er) { $('#err').textContent = er.message; $('#err').hidden = false; }
  };
}

/* ---------- admin ---------- */
async function adminPage() {
  loading();
  const [users, facilities] = await Promise.all([api('/admin/users'), api('/facilities')]);
  shell(h`${pageHead('Staff and facilities', 'Create accounts for doctors and register health centres and hospitals.')}
    <div class="stack">
      <div class="card flush"><div class="card-head" style="padding:18px 20px 0;margin:0"><h2>Staff accounts</h2></div><div class="table-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Facility</th><th>Status</th><th>Security</th><th></th></tr></thead><tbody>
        ${users.map((x) => h`<tr><td><b>${x.name}</b><div class="muted small">${x.email}</div></td><td>${ROLE[x.role]}</td><td>${x.facility_name || '—'}</td><td><span class="badge ${x.active ? 'b-completed' : 'b-cancelled'}">${x.active ? 'Active' : 'Inactive'}</span></td>
          <td class="small">${x.locked ? h` <span class="badge b-cancelled">Locked</span>` : ''}${x.must_change_password ? h` <span class="badge b-received">Temp password</span>` : ''}<div class="muted small">${x.last_login_at ? 'Last in ' + fmtD(x.last_login_at) : 'Never signed in'}</div></td>
          <td class="right"><div class="row" style="justify-content:flex-end">${x.locked ? h`<button class="btn sm" data-unlock="${x.id}">Unlock</button>` : ''}${x.role !== 'ADMIN' ? h`<button class="btn sm" data-resetpw="${x.id}" data-name="${x.name}">Reset password</button><button class="btn sm" data-toggle="${x.id}">${x.active ? 'Deactivate' : 'Activate'}</button>` : ''}</div></td></tr>`)}</tbody></table></div></div>
      <div class="grid-2" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        <form class="card stack" id="uf"><h2>Add a doctor</h2>
          ${field('Full name', h`<input type="text" name="name" required>`)}${field('Email', h`<input type="email" name="email" required>`)}
          ${field('Role', h`<select name="role" id="role"><option value="PHC_DOCTOR">Primary health centre doctor</option><option value="HOSPITAL_DOCTOR">District hospital doctor</option></select>`)}
          ${field('Facility', h`<select name="facility_id" id="fac" required></select>`)}${field('Specialization', h`<input type="text" name="specialization">`)}
          ${field('Temporary password', h`<input type="password" name="password" minlength="10" required autocomplete="new-password">`, 'At least 10 characters with letters and numbers. The doctor must choose their own password at first sign-in.')}
          <button class="btn primary" type="submit">Create account</button></form>
        <div class="stack"><form class="card stack" id="ff"><h2>Add a facility</h2>
          ${field('Name', h`<input type="text" name="name" required>`)}${field('Type', h`<select name="type"><option value="PHC">Primary health centre</option><option value="DISTRICT">District hospital</option></select>`)}
          ${field('District', h`<input type="text" name="district" required>`)}${field('Address', h`<input type="text" name="address">`)}<button class="btn primary" type="submit">Add facility</button></form>
          <div class="card"><h2 style="margin-bottom:10px">Facilities (${facilities.length})</h2><div class="stack-sm small">${facilities.map((f) => h`<div class="row" style="justify-content:space-between"><span>${f.name}<br><span class="muted">${f.district}</span></span><span class="badge b-issued">${f.type === 'PHC' ? 'PHC' : 'District hospital'}</span></div>`)}</div></div></div></div></div>`, '#/admin');
  const syncFac = () => { const t = $('#role').value === 'PHC_DOCTOR' ? 'PHC' : 'DISTRICT'; $('#fac').innerHTML = render(facilities.filter((f) => f.type === t).map((f) => h`<option value="${f.id}">${f.name}</option>`)); };
  $('#role').onchange = syncFac; syncFac();
  $$('[data-unlock]').forEach((b) => b.onclick = () => guarded(b, async () => { await api(`/admin/users/${b.dataset.unlock}/unlock`, { method: 'POST' }); toast('Account unlocked'); adminPage(); }));
  $$('[data-reset2fa]').forEach((b) => b.onclick = () => { if (confirm('Reset two-step verification for this person? They will be signed out and must set it up again. Only do this after confirming their identity.')) guarded(b, async () => { await api(`/admin/users/${b.dataset.reset2fa}/reset-2fa`, { method: 'POST' }); toast('Two-step verification reset'); adminPage(); }); });
  $$('[data-resetpw]').forEach((b) => b.onclick = () => { const pw = prompt(`Temporary password for ${b.dataset.name} (at least 10 characters, letters and numbers). They must change it at next sign-in.`); if (pw) guarded(b, async () => { await api(`/admin/users/${b.dataset.resetpw}/reset-password`, { method: 'POST', body: { password: pw } }); toast('Temporary password set'); }); });
  $$('[data-toggle]').forEach((b) => b.onclick = () => guarded(b, async () => { await api(`/admin/users/${b.dataset.toggle}/toggle`, { method: 'POST' }); adminPage(); }));
  $('#uf').onsubmit = (e) => { e.preventDefault(); guarded($('#uf button[type=submit]'), async () => { await api('/admin/users', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Account created'); adminPage(); }); };
  $('#ff').onsubmit = (e) => { e.preventDefault(); guarded($('#ff button[type=submit]'), async () => { await api('/admin/facilities', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Facility added'); adminPage(); }); };
}
async function logsPage() {
  loading();
  const rows = await api('/admin/logs?limit=200');
  const NAMES = { LOGIN: 'Signed in', LOGIN_FAILED: 'Failed sign-in', SCAN_OK: 'Opened referral by QR', SCAN_INVALID: 'Invalid QR scanned', SCAN_DENIED: 'Scan blocked: wrong hospital', SCAN_EXPIRED: 'Expired QR scanned', VIEW_PATIENT: 'Viewed patient record', VIEW_REFERRAL: 'Viewed referral', VIEW_REPORT_FILE: 'Opened report file', CREATE_PATIENT: 'Registered patient', CREATE_ENCOUNTER: 'Recorded consultation', CREATE_REFERRAL: 'Created referral', REISSUE_QR: 'Reissued QR code', UPDATE_REFERRAL: 'Updated referral', CREATE_USER: 'Created account', CREATE_FACILITY: 'Added facility', DEACTIVATE_USER: 'Deactivated account', ACTIVATE_USER: 'Activated account', LOGOUT: 'Signed out', LOGIN_BLOCKED: 'Sign-in blocked (locked account)', LOGIN_2FA_FAILED: 'Wrong verification code', ACCOUNT_LOCKED: 'Account locked after failed attempts', TWO_STEP_ENABLED: 'Turned on two-step verification', TWO_STEP_DISABLED: 'Turned off two-step verification', BACKUP_CODE_USED: 'Signed in with a backup code', BACKUP_CODES_REGENERATED: 'Created new backup codes', PASSWORD_CHANGED: 'Changed password', PASSWORD_CHANGE_FAILED: 'Failed password change', ADMIN_RESET_2FA: 'Admin reset two-step verification', ADMIN_UNLOCK: 'Admin unlocked account', ADMIN_RESET_PASSWORD: 'Admin set temporary password', UPDATE_PATIENT: 'Edited patient details', UPDATE_PATIENT_SCHEME: 'Updated scheme record', REMOVE_PATIENT_SCHEME: 'Removed scheme record', FOLLOWUP_DONE: 'Marked follow-up done', PATIENT_QR_VIEW: 'Viewed patient QR', PATIENT_QR_SCAN: 'Scanned patient QR', PATIENT_QR_INVALID: 'Invalid patient QR' };
  shell(h`${pageHead('Audit log', 'Every sign-in, scan and record access is recorded. Showing the latest 200 events.')}
    <div class="card flush">${rows.length ? h`<div class="table-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Reference</th><th>IP</th></tr></thead><tbody>
      ${rows.map((l) => h`<tr><td class="nowrap">${fmtDT(l.created_at)}</td><td>${l.user_name || '—'}</td><td>${NAMES[l.action] || l.action}${l.detail ? h`<div class="muted small">${l.detail}</div>` : ''}</td><td class="small">${[l.ref_no, l.patient_uid].filter(Boolean).join(' · ') || '—'}</td><td class="muted small">${l.ip}</td></tr>`)}</tbody></table></div>` : empty('No activity yet', '')}</div>`, '#/logs');
}

/* ---------- account security: two-step verification, password ---------- */
function showBackupCodes(box, codes, onDone) {
  const text = `Arogya Vahini backup codes\nEach code works once. Keep them somewhere safe.\n\n${codes.join('\n')}\n`;
  box.innerHTML = render(h`<div class="stack">
    <div class="notice warn"><b>Save your backup codes now.</b> If you lose your phone, each of these codes lets you sign in once. They will not be shown again.</div>
    <div class="codes">${codes.map((c) => h`<code>${c}</code>`)}</div>
    <div class="row"><button class="btn sm" id="bc-copy" type="button">Copy</button><button class="btn sm" id="bc-dl" type="button">Download</button><button class="btn sm" id="bc-print" type="button">Print</button></div>
    <label class="choice"><input type="checkbox" id="bc-ok"> I have saved these codes somewhere safe</label>
    <button class="btn primary" id="bc-done" type="button" disabled>Continue</button></div>`);
  $('#bc-ok').onchange = (e) => { $('#bc-done').disabled = !e.target.checked; };
  $('#bc-copy').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Backup codes copied'); } catch { toast('Clipboard unavailable. Use Download.', true); } };
  $('#bc-dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'arogya-vahini-backup-codes.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  $('#bc-print').onclick = () => { const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print.', true); w.document.write(`<!doctype html><title>Backup codes</title><body style="font-family:monospace;font-size:16px"><h3>Arogya Vahini backup codes</h3><p>Each code works once.</p><pre>${esc(codes.join('\n'))}</pre>`); w.document.close(); setTimeout(() => w.print(), 300); };
  $('#bc-done').onclick = onDone;
}

async function twoStepEnroll(box, onDone) {
  box.innerHTML = '<p class="muted">Preparing your setup code…</p>';
  const s = await api('/auth/2fa/setup', { method: 'POST' });
  box.innerHTML = render(h`<ol class="steps">
    <li><b>Install an authenticator app</b> on your phone, such as Google Authenticator, Microsoft Authenticator or Authy.</li>
    <li><b>Scan this QR code</b> in the app, or type the key by hand.
      <div class="qr-setup"><img src="${s.qr}" width="200" height="200" alt="Two-step verification QR code"><div><span class="label">Or enter this key</span><code class="key">${s.secret}</code><span class="muted small">Time-based, 6 digits, 30 seconds</span></div></div></li>
    <li><b>Enter the 6-digit code</b> the app shows, to confirm it works.
      <form class="row" id="en-form" style="margin-top:8px"><input class="otp" id="en-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" required aria-label="6-digit code"><button class="btn primary" type="submit">Turn on</button></form>
      <p class="error-text" id="en-err" hidden></p></li></ol>`);
  $('#en-code').focus();
  $('#en-form').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('#en-form button'); btn.disabled = true; $('#en-err').hidden = true;
    try {
      const r = await api('/auth/2fa/enable', { method: 'POST', body: { code: $('#en-code').value } });
      showBackupCodes(box, r.backup_codes, onDone);
    } catch (er) { $('#en-err').textContent = er.message; $('#en-err').hidden = false; btn.disabled = false; }
  };
}

const passwordForm = (idPrefix, currentLabel) => h`
  ${field(currentLabel, h`<input type="password" name="current" autocomplete="current-password" required>`)}
  ${field('New password', h`<input type="password" name="next" autocomplete="new-password" minlength="10" required>`, 'At least 10 characters, with letters and numbers. Do not reuse a password from another site.')}
  ${field('Confirm new password', h`<input type="password" name="confirm" autocomplete="new-password" minlength="10" required>`)}`;

async function submitPasswordChange(form) {
  const fd = new FormData(form);
  if (fd.get('next') !== fd.get('confirm')) throw new Error('The two new passwords do not match.');
  const r = await api('/auth/password', { method: 'POST', body: { current: fd.get('current'), next: fd.get('next') } });
  state.token = r.token; localStorage.setItem('av_token', r.token);
  state.user = (await api('/auth/me')).user;
}

async function securityPage() {
  loading();
  const me = (await api('/auth/me')).user; state.user = me; const sec = me.security;
  const remaining = sec.totp_enabled ? (await api('/auth/2fa/backup-codes/remaining')).remaining : 0;
  shell(h`${pageHead('Password', 'Keep patient records safe with a strong password.')}
    <div class="stack" style="max-width:760px">
      <div class="card"><h2 style="margin-bottom:12px">Sign-in activity</h2><dl class="kv">
        <dt>This sign-in</dt><dd>${fmtDT(me.last_login_at) || '—'}</dd>
        <dt>Previous sign-in</dt><dd>${me.previous_login_at ? fmtDT(me.previous_login_at) : 'This is your first sign-in'} <span class="muted small">· if this was not you, change your password and tell an administrator</span></dd>
        <dt>Password changed</dt><dd>${me.password_changed_at ? fmtDT(me.password_changed_at) : 'Never'}</dd>
        <dt>Automatic sign-out</dt><dd>After ${sec.idle_minutes} minutes without activity</dd></dl></div>
      <form class="card stack" id="pw"><h2>Change password</h2>${passwordForm('pw', 'Current password')}<button class="btn primary" type="submit">Change password</button><p class="muted small">Changing your password signs you out on other devices.</p></form>
    </div>`, '#/security');

  $('#pw').onsubmit = (e) => { e.preventDefault(); guarded($('#pw button[type=submit]'), async () => { await submitPasswordChange(e.target); toast('Password changed'); securityPage(); }); };
}

// Shown (and enforced) when an account still has a temporary password, or the organisation requires two-step verification.
async function setupPage() {
  const sr = state.user.security.setup_required;
  if (!sr.password && !sr.twofa) { location.hash = '#/'; return; }
  app.innerHTML = render(h`<div class="auth-form" style="min-height:100vh"><div class="card stack setup-card">
    <a class="brand" href="#/setup" style="color:inherit"><span class="logo">${logoSvg}</span>Arogya Vahini</a>
    <div><span class="eyebrow">${sr.password && sr.twofa ? 'TWO QUICK STEPS' : 'ONE QUICK STEP'}</span><h1 style="font-size:1.5rem">Secure your account</h1>
      <p class="muted">${sr.password ? 'Choose your own password to replace the temporary one.' : 'Your organisation requires two-step verification before you can open patient records.'}</p></div>
    <div id="setup-body"></div><button class="btn quiet" id="setup-out" type="button">Sign out</button></div></div>`);
  $('#setup-out').onclick = () => signOut();
  const box = $('#setup-body');
  if (sr.password) {
    box.innerHTML = render(h`<form class="stack" id="setup-pw">${passwordForm('setup', 'Temporary password')}<p class="error-text" id="err" hidden></p><button class="btn primary" type="submit">Save new password</button></form>`);
    $('#setup-pw').onsubmit = async (e) => { e.preventDefault(); const btn = $('#setup-pw button'); btn.disabled = true; $('#err').hidden = true;
      try { await submitPasswordChange(e.target); toast('Password changed'); setupPage(); } catch (er) { $('#err').textContent = er.message; $('#err').hidden = false; btn.disabled = false; } };
  } else {
    twoStepEnroll(box, async () => { state.user = (await api('/auth/me')).user; toast('Two-step verification is on'); location.hash = '#/'; route(); }).catch((e) => toast(e.message, true));
  }
}

/* ---------- government health schemes (public directory + eligibility check) ---------- */
const STATES = ['Karnataka', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir', 'Ladakh'];
const EMPLOYMENT_OPTIONS = [['', 'Work or membership: not sure'], ['none', 'None of the options below'], ['govt-central', 'Central government employee or pensioner'], ['govt-karnataka', 'Karnataka government employee'], ['ex-serviceman', 'Ex-serviceman'], ['esic', 'Factory or organised-sector worker (ESIC)'], ['coop-member', 'Co-operative society member']];
const COND_OPTIONS = ['Diabetes', 'Hypertension', 'Tuberculosis', 'Cancer', 'Heart disease', 'Kidney disease', 'HIV', 'Hepatitis', 'Malaria or dengue', 'Anaemia', 'Eye problem or cataract', 'Mental health concern'];
const LEVEL_LABEL = { likely: 'Likely eligible', check: 'May qualify: verify', open: 'Open to everyone' };

async function schemeCatalog() { if (!state.catalog) state.catalog = await api('/public/schemes'); return state.catalog; }
const phoneLinks = (s) => new Raw(String(s).split('/').map((x) => x.trim()).filter(Boolean).map((n) => `<a href="tel:${esc(n.replace(/[^\d+]/g, ''))}">${esc(n)}</a>`).join(' / '));
const list = (arr, tag = 'ul') => new Raw(`<${tag}>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</${tag}>`);

function schemeCard(s, m, open) {
  return h`<article class="scheme-card" id="scheme-${s.id}">
    <h3>${s.name}</h3>
    <div class="pills"><span class="pill lvl-${s.level.toLowerCase()}">${s.level}</span>${s.categories.map((c) => h`<span class="pill">${c}</span>`)}${m ? h`<span class="pill m-${m.level}">${LEVEL_LABEL[m.level]}</span>` : ''}</div>
    <p>${s.summary}</p>
    ${m ? h`<p class="reason"><b>Why:</b> ${m.reason}</p>` : ''}
    <details ${open ? new Raw('open') : ''}><summary>Benefits, who can apply and how</summary><div class="scheme-body">
      <div><b>Benefits</b>${list(s.benefits)}</div><div><b>Who can apply</b>${list(s.eligibility)}</div>
      <div><b>How to apply</b>${list(s.apply, 'ol')}</div><div><b>Documents</b>${list(s.documents)}</div>
      <p class="small">${s.helpline ? h`Helpline: ${phoneLinks(s.helpline)}` : ''}${s.helpline && s.website ? ' · ' : ''}${s.website ? h`<a href="${s.website}" target="_blank" rel="noopener noreferrer">Official website</a>` : ''}</p>
    </div></details></article>`;
}

function publicShell(content) {
  app.innerHTML = render(h`<div class="public-wrap"><header class="public-top"><a class="brand" href="#/login" style="color:inherit"><span class="logo">${logoSvg}</span>Arogya Vahini</a>
    <nav class="row"><a href="#/track">Track a referral</a><a class="btn sm" href="#/login">Staff sign in</a></nav></header><main class="main public-main">${content}</main></div>`);
}

async function schemesPage(focusId) {
  if (state.token && !state.user) { try { state.user = (await api('/auth/me')).user; } catch { /* signed out */ } }
  if (state.user) { const sr = state.user.security.setup_required; if (sr.password || sr.twofa) { location.hash = '#/setup'; return; } }
  const cat = await schemeCatalog();
  const byId = Object.fromEntries(cat.schemes.map((s) => [s.id, s]));
  const ui = { tab: 'browse', q: '', cat: '', level: '' };
  const frame = (inner) => (state.user ? shell(inner, '#/schemes') : publicShell(inner));
  frame(h`${pageHead('Government health schemes', `Central and Karnataka programmes for treatment, medicines, mothers and children, and senior citizens. Information last reviewed ${fmtDay(cat.reviewed)}.`)}
    <div class="stack">
      <div class="notice">This is guidance, not an official decision. Benefits and rules change, so confirm with the official website, the helpline, or the nearest health centre before applying.</div>
      <div class="tabs" role="tablist"><button class="chip" data-tab="browse" role="tab">Browse all schemes</button><button class="chip" data-tab="check" role="tab">Check what I may get</button><button class="chip" data-tab="help" role="tab">Helplines</button></div>
      <div id="sch-body"></div></div>`);

  const body = $('#sch-body');
  const setTab = (t) => { ui.tab = t; $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t))); ({ browse: drawBrowse, check: drawCheck, help: drawHelp })[t](); };
  $$('[data-tab]').forEach((b) => b.onclick = () => setTab(b.dataset.tab));

  function drawBrowse() {
    body.innerHTML = render(h`<div class="stack"><div class="card stack">
      <input type="search" id="sq" placeholder="Search, for example TB, pregnancy, dialysis, cancer, senior" value="${ui.q}" aria-label="Search schemes">
      <div class="row"><select id="slevel" aria-label="Level"><option value="">Central and Karnataka</option><option value="Central" ${ui.level === 'Central' ? new Raw('selected') : ''}>Central government</option><option value="Karnataka" ${ui.level === 'Karnataka' ? new Raw('selected') : ''}>Karnataka government</option></select>
        <select id="scat" aria-label="Category"><option value="">All categories</option>${cat.categories.map((c) => h`<option ${ui.cat === c ? new Raw('selected') : ''}>${c}</option>`)}</select></div></div>
      <p class="muted small" id="scount"></p><div class="scheme-list" id="slist"></div></div>`);
    const draw = (open) => {
      const q = ui.q.toLowerCase();
      const rows = cat.schemes.filter((s) => (!ui.level || s.level === ui.level) && (!ui.cat || s.categories.includes(ui.cat))
        && (!q || [s.name, s.summary, s.keywords, ...s.categories, ...s.benefits].join(' ').toLowerCase().includes(q)));
      $('#scount').textContent = `${rows.length} scheme${rows.length === 1 ? '' : 's'}`;
      $('#slist').innerHTML = rows.length ? render(rows.map((s) => schemeCard(s, null, s.id === open))) : render(empty('No schemes match', 'Try a shorter search or clear the filters.'));
    };
    $('#sq').oninput = (e) => { ui.q = e.target.value; draw(); };
    $('#slevel').onchange = (e) => { ui.level = e.target.value; draw(); };
    $('#scat').onchange = (e) => { ui.cat = e.target.value; draw(); };
    draw(focusId);
    if (focusId && byId[focusId]) { const el = $('#scheme-' + focusId); if (el) el.scrollIntoView({ block: 'center' }); focusId = null; }
  }

  function drawCheck() {
    body.innerHTML = render(h`<div class="stack"><form class="card stack" id="chk"><div><h2>Answer a few questions</h2><p class="muted small">Nothing you enter here is saved or sent to anyone.</p></div>
      <div class="form-grid">
        ${field('Age in years', h`<input type="number" name="age" min="0" max="120" required>`)}
        ${field('Gender', h`<select name="gender"><option value="">Prefer not to say</option><option>Female</option><option>Male</option><option>Other</option></select>`)}
        ${field('State', h`<select name="state">${STATES.map((x) => h`<option>${x}</option>`)}</select>`)}
        ${field('Ration card', h`<select name="household"><option value="">Not sure</option><option value="bpl">BPL / priority card</option><option value="apl">APL / general card</option></select>`)}
        ${field('Work or membership', h`<select name="employment">${EMPLOYMENT_OPTIONS.map(([v, l]) => h`<option value="${v}">${l}</option>`)}</select>`)}</div>
      <div class="row"><label class="choice"><input type="checkbox" name="pregnant"> Pregnant</label><label class="choice"><input type="checkbox" name="lactating"> Breastfeeding a baby</label></div>
      <div class="stack-sm"><b class="small">Health conditions (select any)</b><div class="choice-grid">${COND_OPTIONS.map((c) => h`<label class="choice"><input type="checkbox" name="cond" value="${c}"> ${c}</label>`)}</div></div>
      <div class="row"><button class="btn primary" type="submit">Show schemes for me</button></div></form><div id="chk-out" class="stack"></div></div>`);
    $('#chk').onsubmit = (e) => { e.preventDefault(); guarded($('#chk button[type=submit]'), async () => {
      const fd = new FormData(e.target);
      const r = await api('/public/schemes/match', { method: 'POST', body: { age: fd.get('age'), gender: fd.get('gender'), state: fd.get('state'), household: fd.get('household'), employment: fd.get('employment'), pregnant: fd.has('pregnant'), lactating: fd.has('lactating'), conditions: fd.getAll('cond') } });
      const groups = [['likely', 'Likely eligible', 'These match the details you gave.'], ['check', 'May qualify: please verify', 'Eligibility depends on records or rules we cannot see. Ask the helpline or health centre.'], ['open', 'Open to everyone', 'No eligibility test.']];
      $('#chk-out').innerHTML = render(groups.map(([lv, title, sub]) => { const ms = r.matches.filter((m) => m.level === lv); return ms.length ? h`<section class="stack"><div><h2>${title} (${ms.length})</h2><p class="muted small">${sub}</p></div><div class="scheme-list">${ms.map((m) => schemeCard(byId[m.id], m))}</div></section>` : ''; }));
      $('#chk-out').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }); };
  }

  function drawHelp() {
    body.innerHTML = render(h`<div class="stack"><p class="muted">Calls to these numbers are free from most phones. In an emergency, call 112 or 108.</p>
      <div class="help-grid">${cat.helplines.map((x) => h`<a class="help-card" href="tel:${x.number.replace(/[^\d+]/g, '')}"><b class="help-num">${x.number}</b><span><b>${x.name}</b><br><span class="muted small">${x.note}</span></span></a>`)}</div></div>`);
  }
  setTab('browse');
}

/* ---------- router ---------- */
async function addSchemePage() {
  let data; try { data = await api('/public/schemes'); } catch (e) { return fail(e); }
  const mine = data.schemes.filter((s) => s.custom);
  const text = (id, label, req) => field(label, h`<input type="text" id="${id}" ${req ? 'required' : ''}>`);
  const area = (id, label) => field(label, h`<textarea id="${id}" rows="3"></textarea>`, 'One point per line');
  shell(h`${pageHead('Add a government scheme', 'It appears under Health schemes for everyone. Copy details from the official source.')}
    <form class="card stack" id="sf">${text('name', 'Scheme name', true)}${field('Summary', h`<textarea id="summary" rows="2" required></textarea>`)}
      <div class="form-grid">${field('Run by', h`<select id="level"><option>Central</option><option>Karnataka</option></select>`)}
      ${field('Category', h`<select id="category">${data.categories.map((c) => h`<option>${c}</option>`)}</select>`)}
      ${text('minAge', 'Minimum age')}${text('maxAge', 'Maximum age')}${text('website', 'Official website (https://)', true)}${text('helpline', 'Helpline')}</div>
      ${area('benefits', 'Benefits')}${area('eligibility', 'Who can apply')}${area('apply', 'How to apply')}${area('documents', 'Documents needed')}
      <button class="btn primary" type="submit">Add scheme</button></form>
    <div class="card stack" style="margin-top:20px"><h2>Schemes you added (${mine.length})</h2>${mine.map((s) => h`<div class="row"><span class="grow">${s.name}</span><button class="btn sm" data-del="${s.id}">Remove</button></div>`)}</div>`, '#/add-scheme');
  $('#sf').onsubmit = (e) => { e.preventDefault(); guarded($('#sf button'), async () => {
    const body = Object.fromEntries(['name', 'summary', 'level', 'category', 'minAge', 'maxAge', 'website', 'helpline', 'benefits', 'eligibility', 'apply', 'documents'].map((k) => [k, $('#' + k).value]));
    await api('/admin/schemes', { method: 'POST', body }); toast('Scheme added'); await addSchemePage(); }); };
  $$('[data-del]').forEach((b) => (b.onclick = () => guarded(b, async () => { await api('/admin/schemes/' + b.dataset.del, { method: 'DELETE' }); toast('Scheme removed'); await addSchemePage(); })));
}

async function route() {
  document.body.classList.remove('menu-open');
  await stopScanner();
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/').filter(Boolean);
  const [a, b, c, d] = parts;
  if (a === 'track') return trackPage();
  if (a === 'schemes') return schemesPage(b);
  if (a === 'r' && b) return scanLink(b);
  if (a === 'p' && b) {
    sessionStorage.setItem('av_patient_qr', b);
    if (!state.token) { location.hash = '#/login'; return; }
    if (!state.user) { try { state.user = (await api('/auth/me')).user; } catch { return; } }
    const sr0 = state.user.security.setup_required; if (sr0.password || sr0.twofa) { location.hash = '#/setup'; return; }
    try { const result = await api('/patient-qr/scan', { method: 'POST', body: { token: b } }); sessionStorage.removeItem('av_patient_qr'); location.hash = '#/patients/' + result.patient_id; }
    catch (e) { sessionStorage.removeItem('av_patient_qr'); toast(e.message, true); location.hash = '#/'; }
    return;
  }
  if (!state.token) return a === 'login' ? loginPage() : (location.hash = '#/login');
  if (!state.user) { try { state.user = (await api('/auth/me')).user; } catch { return; } }
  if (a === 'add-scheme' && state.user.role === 'ADMIN') return addSchemePage();
  if (a === 'login') { const pendingQR=sessionStorage.getItem('av_patient_qr'); if(pendingQR){sessionStorage.removeItem('av_patient_qr');location.hash='#/p/'+pendingQR;return;} return (location.hash = '#/'); }
  const role = state.user.role;
  armIdle();
  { const sr = state.user.security.setup_required;
    if ((sr.password || sr.twofa) && a !== 'setup') { location.hash = '#/setup'; return; } }
  try {
    if (a === 'setup') return await setupPage();
    if (a === 'security') return await securityPage();
    if (!a) return await dashboard();
    if (a === 'patients' && role !== 'ADMIN') {
      if (!b) return await patientsPage();
      if (b === 'new' && role === 'PHC_DOCTOR') return await patientFormPage();
      if (c === 'edit') return await patientFormPage(b);
      if (c === 'qr') return await patientQrPage(b);
      if (c === 'visit') return await visitPage(b);
      if (c === 'refer' && role === 'PHC_DOCTOR') return await referPage(b, d);
      return await patientPage(b);
    }
    if (a === 'referrals') return b ? await referralPage(b) : await referralsPage();
    if (a === 'doctors') return await doctorsPage();
    if (a === 'guides') return guidesPage();
    if (a === 'scan' && role === 'HOSPITAL_DOCTOR') return scanPage();
    if (a === 'admin' && role === 'ADMIN') return await adminPage();
    if (a === 'logs' && role === 'ADMIN') return await logsPage();
    location.hash = '#/';
  } catch (e) { fail(e); }
}
window.addEventListener('hashchange', route);
route();
})();
