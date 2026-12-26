// Central configuration: data directory and secrets.
// Secrets come from the environment if set, otherwise they are generated once and kept in DATA_DIR.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

function loadSecret(name, envVar) {
  if (process.env[envVar]) return process.env[envVar];
  const file = path.join(DATA_DIR, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

const flag = (v) => /^(1|true|yes|on)$/i.test(String(v || ''));

module.exports = {
  DATA_DIR,
  loadSecret,
  JWT_SECRET: loadSecret('jwt.key', 'JWT_SECRET'),
  APP_SECRET: loadSecret('enc.key', 'APP_SECRET'),
  // When true, every staff account must turn on two-step verification before using the system.
  REQUIRE_2FA: false,
  // Sessions are signed tokens that expire after this many hours.
  SESSION_HOURS: Math.min(Math.max(parseInt(process.env.SESSION_HOURS, 10) || 8, 1), 24),
  // The browser signs the user out after this many idle minutes.
  IDLE_MINUTES: Math.min(Math.max(parseInt(process.env.IDLE_MINUTES, 10) || 15, 2), 240),
  MAX_FAILED_LOGINS: 5,
  LOCKOUT_MINUTES: 15,
};
