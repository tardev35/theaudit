import express, { Router } from 'express';
import { db, logActivity } from '../db.js';
import { requireRole } from '../auth.js';
import { HttpError, intParam } from '../http.js';
import { importWorkbook, importTable, importGoogleSheet, rowsToTable } from '../importer.js';

export const importsRouter = Router();
const truthy = (v) => v === true || v === '1' || v === 'true';

importsRouter.post('/gsheet', requireRole('auditor'), async (req, res) => {
  const result = await importGoogleSheet({ url: req.body?.url, dryRun: truthy(req.body?.dryRun), actor: req.user.username });
  res.json(result);
});

importsRouter.post(
  '/workbook',
  requireRole('auditor'),
  express.raw({ type: () => true, limit: '50mb' }),
  (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'ไม่พบไฟล์');
    const filename = String(req.query.filename || 'upload.xlsx').slice(0, 200);
    const source = /\.csv$/i.test(filename) ? 'csv' : 'xlsx';
    res.json(importWorkbook(req.body, { filename, source, dryRun: truthy(req.query.dryRun), actor: req.user.username }));
  },
);

importsRouter.post('/table', requireRole('auditor'), (req, res) => {
  const b = req.body || {};
  const table = b.table ?? (b.rows ? rowsToTable(b.rows) : null);
  const source = ['paste', 'csv', 'api'].includes(b.source) ? b.source : req.user.username === 'api' ? 'api' : 'paste';
  res.json(
    importTable(table, {
      source,
      sourceName: b.sourceName ? String(b.sourceName).slice(0, 200) : undefined,
      defaultBrand: b.defaultBrand || undefined,
      date: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : undefined,
      dryRun: truthy(b.dryRun),
      actor: req.user.username,
    }),
  );
});

importsRouter.get('/', requireRole('viewer'), (req, res) => {
  const page = intParam(req.query.page, 1);
  const pageSize = intParam(req.query.pageSize, 50, { max: 200 });
  const total = db.prepare('SELECT COUNT(*) AS n FROM import_batches').get().n;
  const rows = db
    .prepare(
      `SELECT b.*, COALESCE(s.current_rows, 0) AS current_rows, COALESCE(s.match, 0) AS match,
              COALESCE(s.review, 0) AS review, COALESCE(s.violation, 0) AS violation, COALESCE(s.pending, 0) AS pending
       FROM import_batches b
       LEFT JOIN (SELECT batch_id, COUNT(*) AS current_rows, SUM(result='MATCH') AS match,
                         SUM(result='REVIEW') AS review, SUM(result='VIOLATION') AS violation, SUM(result='PENDING') AS pending
                  FROM transactions GROUP BY batch_id) s ON s.batch_id = b.id
       ORDER BY b.id DESC LIMIT ? OFFSET ?`,
    )
    .all(pageSize, (page - 1) * pageSize)
    .map((r) => ({ ...r, errors: r.errors ? JSON.parse(r.errors) : [] }));
  res.json({ rows, total });
});

importsRouter.delete('/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const batch = db.prepare('SELECT * FROM import_batches WHERE id = ?').get(id);
  if (!batch) throw new HttpError(404, 'ไม่พบรอบนำเข้า');
  const deleted = db.transaction(() => {
    const info = db.prepare('DELETE FROM transactions WHERE batch_id = ?').run(id);
    db.prepare('DELETE FROM import_batches WHERE id = ?').run(id);
    return info.changes;
  })();
  logActivity(req.user.username, 'import.delete', { id, name: batch.source_name, brand: batch.brand, date: batch.audit_date, deleted });
  res.json({ deleted });
});
