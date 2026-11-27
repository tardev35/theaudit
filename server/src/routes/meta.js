import { Router } from 'express';
import { db, getSetting, setSetting, logActivity } from '../db.js';
import { requireRole } from '../auth.js';
import { config } from '../config.js';
import { HttpError, intParam } from '../http.js';
import { googleSheetExportUrl } from '../importer.js';
import { latestDate } from './stats.js';

export const metaRouter = Router();

metaRouter.get('/meta', (req, res) => {
  const brands = db.prepare('SELECT * FROM brands WHERE active = 1 ORDER BY sort, code').all();
  const openCases = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE case_status IN ('open','checking')").get().n;
  res.json({ user: req.user, brands, latestDate: latestDate(), openCases });
});

// ---------------------------------------------------------------- settings
function settingsPayload() {
  const summary = getSetting('last_sync_summary');
  return {
    gsheetUrl: getSetting('gsheet_url', ''),
    syncIntervalMin: Number(getSetting('sync_interval_min', 0)),
    lastSyncAt: getSetting('last_sync_at'),
    lastSyncSummary: summary ? JSON.parse(summary) : null,
    lastSyncError: getSetting('last_sync_error'),
    importTokenConfigured: !!config.importToken,
  };
}

metaRouter.get('/settings', (_req, res) => res.json(settingsPayload()));

metaRouter.put('/settings', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (b.gsheetUrl !== undefined) {
    const url = String(b.gsheetUrl).trim();
    if (url) googleSheetExportUrl(url); // validates
    setSetting('gsheet_url', url);
  }
  if (b.syncIntervalMin !== undefined) {
    const n = Number(b.syncIntervalMin);
    if (!Number.isInteger(n) || n < 0 || n > 1440) throw new HttpError(400, 'ช่วงเวลาซิงก์ต้องเป็น 0–1440 นาที');
    setSetting('sync_interval_min', n);
  }
  logActivity(req.user.username, 'settings.update', { gsheetUrl: b.gsheetUrl !== undefined, syncIntervalMin: b.syncIntervalMin });
  res.json(settingsPayload());
});

// ---------------------------------------------------------------- brands
metaRouter.get('/brands', (_req, res) => {
  res.json({ rows: db.prepare('SELECT * FROM brands ORDER BY sort, code').all() });
});

metaRouter.patch('/brands/:code', requireRole('admin'), (req, res) => {
  const brand = db.prepare('SELECT * FROM brands WHERE code = ?').get(req.params.code);
  if (!brand) throw new HttpError(404, 'ไม่พบแบรนด์');
  const b = req.body || {};
  const name = b.name !== undefined ? String(b.name).trim() || null : brand.name;
  const active = b.active !== undefined ? (b.active ? 1 : 0) : brand.active;
  let aliases = brand.aliases;
  if (b.aliases !== undefined) {
    const list = [...new Set(String(b.aliases).split(/[,\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))];
    for (const alias of list) {
      if (!/^[A-Z0-9]{1,10}$/.test(alias)) throw new HttpError(400, `alias "${alias}" ไม่ถูกต้อง`);
      const clash = db
        .prepare('SELECT code, aliases FROM brands WHERE code <> ?')
        .all(brand.code)
        .find((o) => o.code === alias || o.aliases.split(',').includes(alias));
      if (clash) throw new HttpError(409, `alias "${alias}" ซ้ำกับแบรนด์ ${clash.code}`);
    }
    aliases = list.filter((a) => a !== brand.code).join(',');
  }
  db.prepare('UPDATE brands SET name = ?, aliases = ?, active = ? WHERE code = ?').run(name, aliases, active, brand.code);
  logActivity(req.user.username, 'brand.update', { code: brand.code, name, aliases, active });
  res.json(db.prepare('SELECT * FROM brands WHERE code = ?').get(brand.code));
});

// ---------------------------------------------------------------- reference data from the sheet
metaRouter.get('/accounts', (_req, res) => {
  res.json({ rows: db.prepare('SELECT * FROM accounts ORDER BY brand, status, account_code').all() });
});

metaRouter.get('/rules', (_req, res) => {
  res.json({ rows: db.prepare('SELECT * FROM rules ORDER BY sort').all() });
});

metaRouter.get('/activity', (req, res) => {
  const page = intParam(req.query.page, 1);
  const pageSize = intParam(req.query.pageSize, 50, { max: 200 });
  const total = db.prepare('SELECT COUNT(*) AS n FROM activity_log').get().n;
  const rows = db
    .prepare('SELECT * FROM activity_log ORDER BY id DESC LIMIT ? OFFSET ?')
    .all(pageSize, (page - 1) * pageSize);
  res.json({ rows, total });
});
