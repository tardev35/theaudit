import crypto from 'node:crypto';
import { db, logActivity } from './db.js';
import { config } from './config.js';
import { HttpError } from './http.js';

export const SESSION_COOKIE = 'ac_session';
const ROLE_RANK = { viewer: 1, auditor: 2, admin: 3 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltB64, hashB64] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function publicUser(u) {
  return u && { id: u.id, username: u.username, display_name: u.display_name, role: u.role };
}

export function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + config.sessionDays * 86400_000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: config.sessionDays * 86400_000,
    path: '/',
  });
}

export function destroySession(req, res) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Attach req.user from the session cookie (or the import bearer token on import routes). */
export function authenticate(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    const row = db
      .prepare(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
      )
      .get(sha256(token), Date.now());
    if (row) req.user = publicUser(row);
  }
  next();
}

/** Bearer IMPORT_TOKEN acts as an 'auditor' named 'api' — only mounted on /api/imports. */
export function allowImportToken(req, _res, next) {
  if (req.user || !config.importToken) return next();
  const header = req.get('authorization') || '';
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (m) {
    const a = Buffer.from(m[1].trim());
    const b = Buffer.from(config.importToken);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      req.user = { id: 0, username: 'api', display_name: 'API token', role: 'auditor' };
    }
  }
  next();
}

export function requireRole(role = 'viewer') {
  return (req, _res, next) => {
    if (!req.user) throw new HttpError(401, 'กรุณาเข้าสู่ระบบ');
    if (ROLE_RANK[req.user.role] < ROLE_RANK[role]) throw new HttpError(403, 'สิทธิ์ไม่เพียงพอสำหรับการทำรายการนี้');
    next();
  };
}

// Naive in-memory throttle: 10 failed logins per username+IP per 15 minutes.
const failures = new Map();
export function checkLoginThrottle(key) {
  const now = Date.now();
  const entry = failures.get(key);
  if (entry && entry.until > now && entry.count >= 10) {
    throw new HttpError(429, 'พยายามเข้าสู่ระบบผิดหลายครั้ง กรุณารอ 15 นาที');
  }
}
export function recordLoginFailure(key) {
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || entry.until < now) failures.set(key, { count: 1, until: now + 15 * 60_000 });
  else entry.count++;
}
export function clearLoginFailures(key) {
  failures.delete(key);
}

/** Create the first admin when the users table is empty. */
export function ensureAdmin() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (n > 0) return;
  let password = config.adminPassword;
  let generated = false;
  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    generated = true;
  }
  db.prepare(
    "INSERT INTO users (username, display_name, role, password_hash) VALUES (?, 'Administrator', 'admin', ?)",
  ).run(config.adminUser, hashPassword(password));
  logActivity('system', 'user.create', { username: config.adminUser, role: 'admin' });
  console.log(`\n[auth] สร้างผู้ใช้ผู้ดูแลระบบ "${config.adminUser}" แล้ว`);
  if (generated) console.log(`[auth] รหัสผ่านเริ่มต้น: ${password}  (เปลี่ยนได้ที่เมนูผู้ใช้หลังเข้าสู่ระบบ)\n`);
}
