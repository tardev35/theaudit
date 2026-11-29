import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { db, getSetting, setSetting, logActivity } from './db.js';
import { authenticate, allowImportToken, requireRole, ensureAdmin } from './auth.js';
import { authRouter, usersRouter } from './routes/users.js';
import { metaRouter } from './routes/meta.js';
import { statsRouter, reportsRouter } from './routes/stats.js';
import { transactionsRouter } from './routes/transactions.js';
import { importsRouter } from './routes/imports.js';
import { auditRouter } from './routes/audit.js';
import { rosterRouter } from './routes/roster.js';
import { publicRouter } from './routes/public.js';
import { engineRouter } from './routes/engine.js';
import { checkTools, resumeOnBoot } from './engine/runner.js';
import { cleanupOldVideos } from './engine/storage.js';
import { importGoogleSheet, migrateRowKeys } from './importer.js';
import { HttpError } from './http.js';

migrateRowKeys();
ensureAdmin();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
// Uptime check for the reverse proxy / monitoring — no auth, no data.
app.get('/api/health', (_req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ ok: true });
});

app.use(cookieParser());
app.use(express.json({ limit: '20mb' }));
app.use(authenticate);

app.use('/api/auth', authRouter);
app.use('/api/imports', allowImportToken, importsRouter);
app.use('/api/audit', allowImportToken, auditRouter);
app.use('/api/users', usersRouter);
app.use('/api/stats', requireRole('viewer'), statsRouter);
app.use('/api/reports', requireRole('viewer'), reportsRouter);
app.use('/api/transactions', requireRole('viewer'), transactionsRouter);
app.use('/api/roster', rosterRouter);
app.use('/api/public', publicRouter); // no login — prepared, privacy-safe report files only
app.use('/api/engine', requireRole('viewer'), engineRouter);
app.use('/api', requireRole('viewer'), metaRouter);
app.use('/api', (_req, res) => res.status(404).json({ error: 'ไม่พบ API' }));

// Production: serve the built React app.
if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
  app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
  // a hashed asset that no longer exists (tab opened before a deploy) must 404, not get the SPA page as "JavaScript"
  app.get('/assets/{*splat}', (_req, res) => res.status(404).type('text/plain').send('asset not found'));
  app.get('/{*splat}', (req, res) => {
    // public report pages (/r/<slug>) are shared by link only — keep them out of search engines
    if (req.path.startsWith('/r/')) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.sendFile(path.join(config.clientDist, 'index.html'));
  });
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  // HttpError messages are written for the user (e.g. 503 "API key not configured"); anything else 5xx is hidden.
  const intended = err instanceof HttpError;
  if (status >= 500 && !intended) console.error(err);
  const message =
    err.type === 'entity.too.large' ? 'ข้อมูลใหญ่เกินกำหนด' :
    err.type === 'entity.parse.failed' ? 'รูปแบบ JSON ไม่ถูกต้อง' :
    status >= 500 && !intended ? 'เกิดข้อผิดพลาดในระบบ' : err.message;
  res.status(status).json({ error: message });
});

const server = app.listen(config.port, config.host, () => {
  console.log(`[server] Central Audit API → http://${config.host || 'localhost'}:${config.port}  (db: ${config.dbPath})`);
  if (config.production) {
    if (!config.cookieSecure) console.warn('[warn] NODE_ENV=production แต่ COOKIE_SECURE ไม่ใช่ true — ตั้งเป็น true เมื่อใช้ผ่าน HTTPS');
    if (!config.host) console.warn('[warn] ไม่ได้ตั้ง HOST — พอร์ตนี้เปิดทุก interface ควรตั้ง HOST=127.0.0.1 เมื่ออยู่หลัง reverse proxy');
    if (config.importToken && config.importToken.length < 32) console.warn('[warn] IMPORT_TOKEN สั้นเกินไป ควรยาวอย่างน้อย 32 ตัวอักษร');
  }
  // Audit Engine: check ffmpeg, then resume queued jobs
  checkTools().then((ok) => {
    console.log(`[engine] ffmpeg ${ok ? 'ok' : 'not found'} · Claude API key ${config.anthropicApiKey ? 'set' : 'missing'}`);
    resumeOnBoot();
  });
});

// Videos are only needed until their frames exist — remove old ones (setting engine.keepVideoDays, default 3).
const videoTimer = setInterval(() => {
  try {
    const n = cleanupOldVideos(Number(getSetting('engine.keepVideoDays', 3)));
    if (n) console.log(`[engine] removed ${n} old video file(s)`);
  } catch (e) {
    console.error('[engine] cleanup failed:', e.message);
  }
}, 6 * 60 * 60_000);

// ---------------------------------------------------------------- Google Sheet auto-sync
const timer = setInterval(async () => {
  const every = Number(getSetting('sync_interval_min', 0));
  if (!every || !getSetting('gsheet_url')) return;
  const last = Date.parse(getSetting('last_sync_at') || 0) || 0;
  if (Date.now() - last < every * 60_000) return;
  try {
    const r = await importGoogleSheet({ actor: 'auto-sync' });
    setSetting('last_sync_error', null);
    console.log(`[sync] ${new Date().toLocaleString()} rows=${r.totals.rows} +${r.totals.inserted} ~${r.totals.updated} -${r.totals.removed}`);
  } catch (e) {
    if (e.status === 409) return;
    setSetting('last_sync_at', new Date().toISOString()); // back off until the next interval
    setSetting('last_sync_error', e.message);
    logActivity('auto-sync', 'import.error', e.message);
    console.error('[sync] failed:', e.message);
  }
}, 60_000);

function shutdown() {
  clearInterval(timer);
  clearInterval(videoTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
