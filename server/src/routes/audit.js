// Audit API — for the audit team (Claude in Chrome / Claude Code / scripts) to write results straight into
// the database instead of a Google Sheet. Accepts the session cookie or `Authorization: Bearer <IMPORT_TOKEN>`.
// Contract: docs/AUDIT-API.md
import { Router } from 'express';
import { db, brandResolver } from '../db.js';
import { requireRole } from '../auth.js';
import { HttpError, listParam, intParam } from '../http.js';
import { importAuditResults, importAccountsApi, importRulesApi, importRosterApi, importPedproApi } from '../importer.js';
import { TXN_SELECT, decorate } from './transactions.js';

export const auditRouter = Router();

auditRouter.post('/results', requireRole('auditor'), (req, res) => {
  res.json(importAuditResults(req.body, { actor: req.user.username }));
});

/** Read back what is stored for one brand-day, e.g. to re-audit only the REVIEW rows. */
auditRouter.get('/results', requireRole('viewer'), (req, res) => {
  const brand = brandResolver()(req.query.brand);
  if (!brand) throw new HttpError(400, 'ต้องระบุ brand');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))) throw new HttpError(400, 'date ต้องเป็นรูปแบบ YYYY-MM-DD');
  const params = { brand, date: req.query.date };
  const where = ['t.brand = @brand', 't.txn_date = @date'];
  const results = listParam(req.query.result).filter((r) => ['PENDING', 'MATCH', 'REVIEW', 'VIOLATION'].includes(r));
  if (results.length) {
    results.forEach((r, i) => (params[`r${i}`] = r));
    where.push(`t.result IN (${results.map((_, i) => `@r${i}`).join(', ')})`);
  }
  const limit = intParam(req.query.limit, 5000, { max: 20000 });
  const rows = db
    .prepare(`${TXN_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.txn_at, t.id LIMIT ${limit}`)
    .all(params)
    .map(decorate);
  res.json({ brand, date: req.query.date, total: rows.length, rows });
});

/** PEDPRO รายงานการเงิน of one wallet-day (input of the Audit Engine). */
auditRouter.post('/pedpro', requireRole('auditor'), (req, res) => {
  res.json(importPedproApi(req.body, { actor: req.user.username }));
});

auditRouter.get('/pedpro', requireRole('viewer'), (req, res) => {
  const brand = brandResolver()(req.query.brand);
  if (!brand) throw new HttpError(400, 'ต้องระบุ brand');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))) throw new HttpError(400, 'date ต้องเป็นรูปแบบ YYYY-MM-DD');
  const rows = db.prepare(`SELECT wallet, dir, COUNT(*) AS count, ROUND(SUM(amount), 2) AS sum, MAX(received_at) AS received_at, MIN(t) AS first, MAX(t) AS last
                           FROM pedpro_rows WHERE brand = ? AND pedpro_date = ? GROUP BY wallet, dir ORDER BY wallet, dir`).all(brand, req.query.date);
  res.json({ brand, date: req.query.date, wallets: rows });
});

/** ทะเบียนบัญชีประจำวัน (replaces the sheet tab "Roster DD-MM"). */
auditRouter.put('/roster', requireRole('auditor'), (req, res) => {
  res.json(importRosterApi(req.body, { actor: req.user.username }));
});

auditRouter.get('/roster', requireRole('viewer'), (req, res) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))) throw new HttpError(400, 'date ต้องเป็นรูปแบบ YYYY-MM-DD');
  const side = req.query.side || 'front';
  if (!['front', 'back'].includes(side)) throw new HttpError(400, 'side ต้องเป็น front หรือ back');
  const rows = db
    .prepare(
      `SELECT r.*, a.status AS mapping_status, a.brand AS mapping_brand
       FROM roster r LEFT JOIN accounts a ON a.account_code = r.account_code
       WHERE r.roster_date = ? AND r.side = ? ORDER BY r.brand, r.id`,
    )
    .all(req.query.date, side);
  res.json({ date: req.query.date, rows });
});

auditRouter.put('/accounts', requireRole('auditor'), (req, res) => {
  res.json(importAccountsApi(req.body, { actor: req.user.username }));
});

auditRouter.put('/rules', requireRole('auditor'), (req, res) => {
  res.json(importRulesApi(req.body, { actor: req.user.username }));
});

/** Everything the auditor needs before starting: brand codes/aliases, account whitelist, rules. */
auditRouter.get('/reference', requireRole('viewer'), (_req, res) => {
  res.json({
    brands: db.prepare('SELECT code, name, aliases FROM brands WHERE active = 1 ORDER BY sort, code').all(),
    accounts: db.prepare('SELECT account_code, brand, wallet, owner, status, txn_type, note FROM accounts ORDER BY brand, status, account_code').all(),
    rules: db.prepare('SELECT name, condition, result FROM rules ORDER BY sort').all(),
    results: {
      PENDING: 'รอตรวจคลิป — ตรวจ PEDPRO + สลิปแล้ว รอเทียบวิดีโอ Statement (ไม่เปิดเคส)',
      MATCH: 'ถูกต้อง',
      REVIEW: 'มีข้อสงสัย / ต้องตรวจเพิ่ม (รวม "บัญชีอื่น" และคำที่ระบบไม่รู้จัก)',
      VIOLATION: 'ผิดกฎ เช่น โอนออกนอกระบบ / บัญชีผิดแบรนด์ / "ไม่ได้โอน"',
    },
  });
});
