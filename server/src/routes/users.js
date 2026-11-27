import { Router } from 'express';
import { db, logActivity } from '../db.js';
import {
  hashPassword, verifyPassword, publicUser, createSession, destroySession, requireRole,
  checkLoginThrottle, recordLoginFailure, clearLoginFailures,
} from '../auth.js';
import { HttpError } from '../http.js';

const ROLES = ['admin', 'auditor', 'viewer'];
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
  if (pw.length > 200) throw new HttpError(400, 'รหัสผ่านยาวเกินไป');
}

// ---------------------------------------------------------------- /api/auth
export const authRouter = Router();

authRouter.post('/login', (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  const key = `${username.toLowerCase()}|${req.ip}`;
  checkLoginThrottle(key);
  const user = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
  if (!user || !verifyPassword(password, user.password_hash)) {
    recordLoginFailure(key);
    throw new HttpError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  clearLoginFailures(key);
  createSession(res, user.id);
  db.prepare("UPDATE users SET last_login_at = datetime('now','localtime') WHERE id = ?").run(user.id);
  logActivity(user.username, 'auth.login', null);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

authRouter.get('/me', requireRole('viewer'), (req, res) => {
  res.json({ user: req.user });
});

authRouter.post('/password', requireRole('viewer'), (req, res) => {
  if (!req.user.id) throw new HttpError(400, 'บัญชีนี้เปลี่ยนรหัสผ่านไม่ได้');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(req.body?.currentPassword ?? ''), user.password_hash)) {
    throw new HttpError(400, 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  }
  checkPassword(req.body?.newPassword);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(req.body.newPassword), user.id);
  // Sign out other devices, keep this one.
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  createSession(res, user.id);
  logActivity(user.username, 'auth.password_change', null);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- /api/users (admin)
export const usersRouter = Router();
usersRouter.use(requireRole('admin'));

const activeAdmins = () => db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").get().n;

usersRouter.get('/', (_req, res) => {
  const rows = db
    .prepare('SELECT id, username, display_name, role, active, created_at, last_login_at FROM users ORDER BY id')
    .all();
  res.json({ rows });
});

usersRouter.post('/', (req, res) => {
  const { username, display_name, role, password } = req.body || {};
  if (!USERNAME_RE.test(String(username || ''))) {
    throw new HttpError(400, 'ชื่อผู้ใช้ต้องเป็น a-z, 0-9, . _ - ยาว 3–32 ตัวอักษร');
  }
  if (!ROLES.includes(role)) throw new HttpError(400, 'สิทธิ์ไม่ถูกต้อง');
  checkPassword(password);
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'ชื่อผู้ใช้นี้มีอยู่แล้ว');
  const info = db
    .prepare('INSERT INTO users (username, display_name, role, password_hash) VALUES (?, ?, ?, ?)')
    .run(username, display_name?.trim() || null, role, hashPassword(password));
  logActivity(req.user.username, 'user.create', { username, role });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

usersRouter.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) throw new HttpError(404, 'ไม่พบผู้ใช้');
  const b = req.body || {};
  const next = {
    display_name: b.display_name !== undefined ? String(b.display_name).trim() || null : user.display_name,
    role: b.role !== undefined ? b.role : user.role,
    active: b.active !== undefined ? (b.active ? 1 : 0) : user.active,
  };
  if (!ROLES.includes(next.role)) throw new HttpError(400, 'สิทธิ์ไม่ถูกต้อง');
  if (id === req.user.id && (next.role !== 'admin' || !next.active)) {
    throw new HttpError(400, 'ไม่สามารถลดสิทธิ์หรือปิดใช้งานบัญชีของตัวเองได้');
  }
  const losesAdmin = user.role === 'admin' && user.active && (next.role !== 'admin' || !next.active);
  if (losesAdmin && activeAdmins() <= 1) throw new HttpError(400, 'ต้องมีผู้ดูแลระบบอย่างน้อย 1 คน');

  db.transaction(() => {
    db.prepare('UPDATE users SET display_name = ?, role = ?, active = ? WHERE id = ?').run(
      next.display_name, next.role, next.active, id,
    );
    if (b.password) {
      checkPassword(b.password);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(b.password), id);
    }
    if (b.password || !next.active || next.role !== user.role) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
  })();
  logActivity(req.user.username, 'user.update', {
    username: user.username, role: next.role, active: !!next.active, passwordReset: !!b.password,
  });
  res.json({ ok: true });
});

usersRouter.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) throw new HttpError(404, 'ไม่พบผู้ใช้');
  if (id === req.user.id) throw new HttpError(400, 'ไม่สามารถลบบัญชีของตัวเองได้');
  if (user.role === 'admin' && user.active && activeAdmins() <= 1) throw new HttpError(400, 'ต้องมีผู้ดูแลระบบอย่างน้อย 1 คน');
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logActivity(req.user.username, 'user.delete', { username: user.username });
  res.json({ ok: true });
});
