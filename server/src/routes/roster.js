// ทะเบียนบัญชี — staff + TrueWallet accounts in use per day, and the daily summary card.
import express, { Router } from 'express';
import { db, brandResolver, logActivity, SIDES } from '../db.js';
import { requireRole } from '../auth.js';
import { HttpError, dateParam, todayLocal } from '../http.js';
import {
  cleanText, normalizeWallet, parseRosterTable, parseRosterFile, previewRosterRows, saveRosterImport,
} from '../importer.js';
import { readRosterImage } from '../vision.js';

export const rosterRouter = Router();

const ROSTER_SELECT = `
  SELECT r.*, a.status AS mapping_status, a.brand AS mapping_brand
  FROM roster r LEFT JOIN accounts a ON a.account_code = r.account_code`;
const EDITABLE = ['shift', 'brand', 'nickname', 'full_name', 'account_code', 'wallet', 'statement', 'check_status', 'note'];

function sideOf(value) {
  const side = value || 'front';
  if (!SIDES.includes(side)) throw new HttpError(400, 'side ต้องเป็น front หรือ back');
  return side;
}

function getRow(id) {
  const row = db.prepare(`${ROSTER_SELECT} WHERE r.id = ?`).get(id);
  if (!row) throw new HttpError(404, 'ไม่พบรายการในทะเบียนบัญชี');
  return row;
}

/** Validate/clean user input; `partial` = PATCH (only provided fields). */
function cleanInput(body, { partial }) {
  const b = body || {};
  const out = {};
  for (const f of EDITABLE) {
    if (b[f] === undefined) continue;
    const v = cleanText(b[f]);
    if (v && v.length > 300) throw new HttpError(400, `${f} ยาวเกินไป`);
    out[f] = f === 'wallet' ? normalizeWallet(v) : v;
  }
  if (!partial || b.brand !== undefined) {
    const brand = brandResolver()(out.brand);
    if (!brand) throw new HttpError(400, `ไม่รู้จักแบรนด์ "${out.brand ?? ''}"`);
    out.brand = brand;
  }
  if (!partial && !out.nickname && !out.full_name && !out.account_code) {
    throw new HttpError(400, 'กรอกชื่อเล่น ชื่อ-นามสกุล หรือรหัสบัญชี อย่างน้อย 1 ช่อง');
  }
  return out;
}

function newestDate(side) {
  return db.prepare('SELECT MAX(roster_date) AS d FROM roster WHERE side = ?').get(side).d;
}

rosterRouter.get('/', requireRole('viewer'), (req, res) => {
  const side = sideOf(req.query.side);
  const date = dateParam(req.query.date, 'date') || newestDate(side) || todayLocal();
  const rows = db
    .prepare(`${ROSTER_SELECT} WHERE r.roster_date = ? AND r.side = ?
              ORDER BY (SELECT sort FROM brands b WHERE b.code = r.brand), r.brand, r.id`)
    .all(date, side);
  const recentDates = db
    .prepare('SELECT DISTINCT roster_date AS d FROM roster WHERE side = ? ORDER BY roster_date DESC LIMIT 30')
    .all(side)
    .map((r) => r.d);
  res.json({ date, rows, recentDates });
});

rosterRouter.get('/summary', requireRole('viewer'), (req, res) => {
  const side = sideOf(req.query.side);
  const date =
    dateParam(req.query.date, 'date') ||
    newestDate(side) ||
    db.prepare('SELECT MAX(txn_date) AS d FROM transactions').get().d ||
    todayLocal();

  const roster = db
    .prepare('SELECT * FROM roster WHERE roster_date = ? AND side = ? ORDER BY id')
    .all(date, side);
  const txns = db
    .prepare(
      `SELECT brand, COUNT(*) AS total, SUM(result = 'MATCH') AS match,
              SUM(result = 'REVIEW') AS review, SUM(result = 'VIOLATION') AS violation,
              SUM(result = 'REVIEW' AND COALESCE(case_status, 'open') <> 'resolved') AS openReview,
              SUM(result = 'VIOLATION' AND COALESCE(case_status, 'open') <> 'resolved') AS openViolation,
              SUM(result = 'PENDING') AS pending
       FROM transactions WHERE txn_date = ? AND side = ? GROUP BY brand`,
    )
    .all(date, side);
  const byBrand = new Map(txns.map((t) => [t.brand, t]));
  const sortOf = new Map(db.prepare('SELECT code, sort FROM brands').all().map((b) => [b.code, b.sort]));
  const codes = [...new Set([...roster.map((r) => r.brand), ...txns.map((t) => t.brand)])].sort(
    (a, b) => (sortOf.get(a) ?? 999) - (sortOf.get(b) ?? 999) || a.localeCompare(b),
  );

  const groups = { pass: [], pending: [], review: [], violation: [], none: [] };
  const brands = codes.map((brand) => {
    const staff = roster
      .filter((r) => r.brand === brand)
      .map(({ nickname, full_name, account_code, wallet }) => ({ nickname, full_name, account_code, wallet }));
    const t = byBrand.get(brand) || { total: 0, match: 0, review: 0, violation: 0, openReview: 0, openViolation: 0, pending: 0 };
    // A brand passes once every exception of the day has been resolved by the team (case_status = resolved).
    // pending = no open exception but some rows still wait for the statement video (รอตรวจคลิป)
    const result = !t.total ? 'none' : t.openViolation ? 'violation' : t.openReview ? 'review' : t.pending ? 'pending' : 'pass';
    groups[result].push(brand);
    return {
      brand, staff, staffCount: staff.length,
      total: t.total, match: t.match ?? 0, review: t.review ?? 0, violation: t.violation ?? 0,
      openReview: t.openReview ?? 0, openViolation: t.openViolation ?? 0, pending: t.pending ?? 0, result,
    };
  });

  // Most common shift text of the day's roster, e.g. '07:00–19:00'.
  const shiftCount = new Map();
  for (const r of roster) if (r.shift) shiftCount.set(r.shift, (shiftCount.get(r.shift) || 0) + 1);
  const shift = [...shiftCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  res.json({ date, shift, side, brands, groups });
});

rosterRouter.post('/', requireRole('auditor'), (req, res) => {
  const date = dateParam(req.body?.roster_date, 'roster_date');
  if (!date) throw new HttpError(400, 'ต้องระบุ roster_date (YYYY-MM-DD)');
  const side = sideOf(req.body?.side);
  const input = cleanInput(req.body, { partial: false });
  const row = Object.fromEntries(EDITABLE.map((f) => [f, input[f] ?? null]));
  const info = db
    .prepare(
      `INSERT INTO roster (roster_date, side, source, updated_by, ${EDITABLE.join(', ')})
       VALUES (@roster_date, @side, 'manual', @updated_by, ${EDITABLE.map((f) => `@${f}`).join(', ')})`,
    )
    .run({ ...row, roster_date: date, side, updated_by: req.user.username });
  logActivity(req.user.username, 'roster.create', { date, brand: row.brand, account: row.account_code });
  res.status(201).json(getRow(Number(info.lastInsertRowid)));
});

rosterRouter.patch('/:id', requireRole('auditor'), (req, res) => {
  const id = Number(req.params.id);
  const before = getRow(id);
  const input = cleanInput(req.body, { partial: true });
  const fields = Object.keys(input);
  if (req.body?.roster_date !== undefined) {
    input.roster_date = dateParam(req.body.roster_date, 'roster_date');
    if (!input.roster_date) throw new HttpError(400, 'roster_date ไม่ถูกต้อง');
    fields.push('roster_date');
  }
  // Edited rows become manual so a later sheet/API import never overwrites the correction.
  const sets = [...fields.map((f) => `${f} = @${f}`), "source = 'manual'", 'updated_by = @updated_by',
    "updated_at = datetime('now','localtime')"];
  db.prepare(`UPDATE roster SET ${sets.join(', ')} WHERE id = @id`).run({ ...input, id, updated_by: req.user.username });
  logActivity(req.user.username, 'roster.update', { id, date: before.roster_date, brand: before.brand, fields });
  res.json(getRow(id));
});

rosterRouter.delete('/:id', requireRole('auditor'), (req, res) => {
  const id = Number(req.params.id);
  const before = getRow(id);
  db.prepare('DELETE FROM roster WHERE id = ?').run(id);
  logActivity(req.user.username, 'roster.delete', { id, date: before.roster_date, brand: before.brand, account: before.account_code });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- import: preview first, then save
// The three parse endpoints only read and return preview rows; nothing is saved until POST /import.

const previewResponse = (source, parsed, rows, extra = {}) => ({
  source,
  date: parsed.date ?? null,
  shift: parsed.shift ?? null,
  rows,
  unknownBrands: rows.filter((r) => !r.brand).length,
  ...extra,
});

/** Cells pasted from Google Sheets / Excel (TSV parsed in the browser). */
rosterRouter.post('/parse/table', requireRole('auditor'), (req, res) => {
  const table = req.body?.table;
  if (!Array.isArray(table) || !table.length || !table.every(Array.isArray)) throw new HttpError(400, 'ไม่มีข้อมูลตาราง');
  if (table.length > 3000) throw new HttpError(400, 'ข้อมูลยาวเกินไป');
  const parsed = parseRosterTable(table);
  if (!parsed) throw new HttpError(400, 'ไม่พบหัวตารางของทะเบียนบัญชี — คัดลอกให้ติดแถวหัวคอลัมน์ (แบรนด์, ชื่อเล่น, รหัสบัญชี …) มาด้วย');
  res.json(previewResponse('sheet', parsed, previewRosterRows(parsed.objects)));
});

/** .xlsx / .csv file (raw bytes). */
rosterRouter.post(
  '/parse/file',
  requireRole('auditor'),
  express.raw({ type: () => true, limit: '20mb' }),
  (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'ไม่พบไฟล์');
    const filename = String(req.query.filename || 'roster.xlsx').slice(0, 200);
    const parsed = parseRosterFile(req.body, filename);
    res.json(previewResponse('sheet', parsed, previewRosterRows(parsed.objects), { sheet: parsed.sheet }));
  },
);

/** Photo / screenshot (raw bytes, Content-Type image/*) read by Claude API. */
rosterRouter.post(
  '/parse/image',
  requireRole('auditor'),
  express.raw({ type: () => true, limit: '8mb' }),
  async (req, res) => {
    const type = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const out = await readRosterImage(req.body, type);
    logActivity(req.user.username, 'roster.read_image', { rows: out.rows.length, model: out.model, usage: out.usage });
    res.json(previewResponse('image', out, previewRosterRows(out.rows), { notes: out.notes, model: out.model, usage: out.usage }));
  },
);

/** Save the rows the user confirmed in the preview. */
rosterRouter.post('/import', requireRole('auditor'), (req, res) => {
  res.json(saveRosterImport(req.body, { actor: req.user.username }));
});

/** Start a new day from an earlier one: same staff/accounts, statement and check status cleared. */
rosterRouter.post('/copy', requireRole('auditor'), (req, res) => {
  const from = dateParam(req.body?.from, 'from');
  const to = dateParam(req.body?.to, 'to');
  if (!from || !to) throw new HttpError(400, 'ต้องระบุ from และ to (YYYY-MM-DD)');
  if (from === to) throw new HttpError(400, 'from และ to ต้องเป็นคนละวัน');
  const side = sideOf(req.body?.side);
  const existing = db.prepare('SELECT COUNT(*) AS n FROM roster WHERE roster_date = ? AND side = ?').get(to, side).n;
  if (existing) throw new HttpError(409, `วันที่ ${to} มีทะเบียนบัญชีอยู่แล้ว ${existing} รายการ`);
  const info = db
    .prepare(
      `INSERT INTO roster (roster_date, shift, side, brand, nickname, full_name, account_code, wallet, note, source, updated_by)
       SELECT @to, shift, side, brand, nickname, full_name, account_code, wallet, note, 'manual', @by
       FROM roster WHERE roster_date = @from AND side = @side ORDER BY id`,
    )
    .run({ from, to, side, by: req.user.username });
  logActivity(req.user.username, 'roster.copy', { from, to, side, copied: info.changes });
  res.json({ copied: info.changes });
});
