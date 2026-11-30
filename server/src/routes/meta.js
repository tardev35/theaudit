import { Router } from 'express';
import { db, getSetting, setSetting, logActivity, SIDES, normalizeTxnType } from '../db.js';
import { requireRole } from '../auth.js';
import { config } from '../config.js';
import { HttpError, intParam } from '../http.js';
import {
  googleSheetExportUrl, canonicalBrandText, cleanText, normalizeWallet, nicknameFromAccountCode,
} from '../importer.js';
import { latestDate } from './stats.js';
import { visionEnabled } from '../vision.js';
import { engineParallel, engineStatus } from '../engine/runner.js';
import { pedproSyncStatus, startPedproSync } from '../accounts-sync.js';
import { closePedproSession, ensurePedproSession, pedproSessionStatus, submitPedproOtp } from '../pedpro.js';
import { ENGINE_MODELS, engineConcurrency, engineModel } from '../engine/reader.js';

export const metaRouter = Router();

metaRouter.get('/meta', (req, res) => {
  const brands = db.prepare('SELECT * FROM brands WHERE active = 1 ORDER BY sort, code').all();
  const openCases = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE case_status IN ('open','checking')").get().n;
  res.json({ user: req.user, brands, latestDate: latestDate(), openCases, features: { rosterImage: visionEnabled(), engine: engineStatus().enabled } });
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
    engine: {
      ...engineStatus(),
      model: engineModel(),
      models: Object.entries(ENGINE_MODELS).map(([value, label]) => ({ value, label })),
      concurrency: engineConcurrency(),
      parallel: engineParallel(),
      keepVideoDays: Number(getSetting('engine.keepVideoDays', 3)),
    },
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
  if (b.engineModel !== undefined) {
    if (!ENGINE_MODELS[b.engineModel]) throw new HttpError(400, 'โมเดลไม่ถูกต้อง');
    setSetting('engine.model', b.engineModel);
  }
  if (b.engineConcurrency !== undefined) {
    const n = Number(b.engineConcurrency);
    if (!Number.isInteger(n) || n < 1 || n > 8) throw new HttpError(400, 'จำนวนภาพที่อ่านพร้อมกันต้องเป็น 1–8');
    setSetting('engine.concurrency', n);
  }
  if (b.engineKeepVideoDays !== undefined) {
    const n = Number(b.engineKeepVideoDays);
    if (!Number.isInteger(n) || n < 0 || n > 30) throw new HttpError(400, 'จำนวนวันเก็บวิดีโอต้องเป็น 0–30');
    setSetting('engine.keepVideoDays', n);
  }
  if (b.engineParallel !== undefined) {
    const n = Number(b.engineParallel);
    if (!Number.isInteger(n) || n < 1 || n > 3) throw new HttpError(400, 'จำนวนงานที่ประมวลผลพร้อมกันต้องเป็น 1–3');
    setSetting('engine.parallel', n);
  }
  logActivity(req.user.username, 'settings.update', { gsheetUrl: b.gsheetUrl !== undefined, syncIntervalMin: b.syncIntervalMin, engineModel: b.engineModel, engineConcurrency: b.engineConcurrency, engineKeepVideoDays: b.engineKeepVideoDays, engineParallel: b.engineParallel });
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
// ---------------------------------------------------------------- Master Mapping (บัญชีที่อนุญาต) CRUD
const ACCOUNT_FIELDS = ['account_code', 'brand', 'wallet', 'nickname', 'owner', 'status', 'txn_type', 'side', 'note'];

// ---------------------------------------------------------------- ซิงก์จาก PEDPRO (headless Playwright, admin)
metaRouter.get('/accounts/sync-pedpro', requireRole('admin'), (_req, res) => res.json(pedproSyncStatus()));
metaRouter.post('/accounts/sync-pedpro', requireRole('admin'), (req, res) => {
  const st = startPedproSync({ actor: req.user.username, dryRun: req.body?.dryRun === true });
  logActivity(req.user.username, 'accounts.sync.start', { dryRun: req.body?.dryRun === true });
  res.status(202).json(st);
});
// PEDPRO session (long-lived headless browser): log in ahead of time, pass the Authenticator code, or drop the session
metaRouter.get('/pedpro/session', requireRole('admin'), (_req, res) => res.json(pedproSessionStatus()));
metaRouter.post('/pedpro/login', requireRole('admin'), (req, res) => {
  const st = pedproSessionStatus();
  if (st.loggingIn) return res.status(202).json(st);
  ensurePedproSession().catch(() => {}); // progress/error land in the session status
  logActivity(req.user.username, 'pedpro.login', {});
  res.status(202).json(pedproSessionStatus());
});
metaRouter.post('/pedpro/otp', requireRole('admin'), (req, res) => res.json(submitPedproOtp(req.body?.code)));
metaRouter.post('/pedpro/logout', requireRole('admin'), async (req, res) => {
  await closePedproSession();
  logActivity(req.user.username, 'pedpro.logout', {});
  res.json(pedproSessionStatus());
});

metaRouter.get('/accounts', (req, res) => {
  const side = req.query.side;
  if (side && !SIDES.includes(side)) throw new HttpError(400, 'side ต้องเป็น front หรือ back');
  const rows = side
    ? db.prepare('SELECT * FROM accounts WHERE side = ? ORDER BY brand, status, account_code').all(side)
    : db.prepare('SELECT * FROM accounts ORDER BY brand, status, account_code').all();
  res.json({ rows });
});

function getAccount(id) {
  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!row) throw new HttpError(404, 'ไม่พบบัญชี');
  return row;
}

function cleanAccount(body, { partial }) {
  const b = body || {};
  const out = {};
  for (const f of ACCOUNT_FIELDS) {
    if (b[f] === undefined) continue;
    const v = cleanText(b[f]);
    if (v && v.length > 200) throw new HttpError(400, `${f} ยาวเกินไป`);
    out[f] = v;
  }
  if (!partial || out.account_code !== undefined) {
    if (!out.account_code) throw new HttpError(400, 'ต้องกรอกรหัสบัญชี');
  }
  if (!partial || out.brand !== undefined) {
    out.brand = canonicalBrandText(out.brand);
    if (!out.brand) throw new HttpError(400, 'ต้องระบุแบรนด์');
  }
  if (out.wallet !== undefined) out.wallet = normalizeWallet(out.wallet);
  if (out.txn_type !== undefined) out.txn_type = normalizeTxnType(out.txn_type);
  if (out.side !== undefined || !partial) {
    out.side = out.side ?? 'front';
    if (!SIDES.includes(out.side)) throw new HttpError(400, 'side ต้องเป็น front หรือ back');
  }
  if (!partial && !out.nickname) out.nickname = nicknameFromAccountCode(out.account_code);
  return out;
}

const accountTaken = (code, exceptId = 0) =>
  !!db.prepare('SELECT 1 FROM accounts WHERE account_code = ? AND id <> ?').get(code, exceptId);

metaRouter.post('/accounts', requireRole('admin'), (req, res) => {
  const a = cleanAccount(req.body, { partial: false });
  if (accountTaken(a.account_code)) throw new HttpError(409, `รหัสบัญชี ${a.account_code} มีอยู่แล้ว`);
  const row = Object.fromEntries(ACCOUNT_FIELDS.map((f) => [f, a[f] ?? null]));
  const info = db
    .prepare(`INSERT INTO accounts (${ACCOUNT_FIELDS.join(', ')}) VALUES (${ACCOUNT_FIELDS.map((f) => `@${f}`).join(', ')})`)
    .run(row);
  logActivity(req.user.username, 'account.create', { account_code: a.account_code, brand: a.brand, status: a.status });
  res.status(201).json(getAccount(Number(info.lastInsertRowid)));
});

metaRouter.patch('/accounts/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const before = getAccount(id);
  const a = cleanAccount(req.body, { partial: true });
  if (a.account_code && accountTaken(a.account_code, id)) throw new HttpError(409, `รหัสบัญชี ${a.account_code} มีอยู่แล้ว`);
  const fields = Object.keys(a);
  if (fields.length) {
    db.prepare(
      `UPDATE accounts SET ${fields.map((f) => `${f} = @${f}`).join(', ')}, updated_at = datetime('now','localtime') WHERE id = @id`,
    ).run({ ...a, id });
  }
  logActivity(req.user.username, 'account.update', {
    account_code: before.account_code,
    changes: Object.fromEntries(fields.filter((f) => (before[f] ?? null) !== (a[f] ?? null)).map((f) => [f, [before[f], a[f]]])),
  });
  res.json(getAccount(id));
});

metaRouter.delete('/accounts/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const before = getAccount(id);
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  logActivity(req.user.username, 'account.delete', { account_code: before.account_code, brand: before.brand, status: before.status });
  res.json({ ok: true });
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
