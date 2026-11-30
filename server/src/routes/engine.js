// Audit Engine API — jobs (brand-day-wallet), uploads, processing, review decisions, confirm, share.
// Mounted at /api/engine behind requireRole('viewer'); writes need auditor.
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { db, brandResolver, logActivity, SIDES } from '../db.js';
import { requireRole } from '../auth.js';
import { HttpError, dateParam, intParam } from '../http.js';
import { absPath, ensureJobDir, fileOf, removeJobFiles, replaceFile, saveChunk, saveRequestBody } from '../engine/storage.js';
import { cancel, engineStatus, enqueue, getJob, jobView, rematchJob, topicHints } from '../engine/runner.js';
import { confirmJob, loadRows, shareJob, unshareJob } from '../engine/confirm.js';
import { estimateCostThb } from '../engine/reader.js';
import { inspectExport, pickTopic } from '../engine/telegram.js';

export const engineRouter = Router();
const J = (s, fb = null) => { try { return s ? JSON.parse(s) : fb; } catch { return fb; } };
const MAX_VIDEO = 1024 * 1024 * 1024; // 1 GB
const MAX_EXPORT = 1536 * 1024 * 1024; // 1.5 GB (a whole-group export with photos)

function mustJob(id) {
  const job = getJob(Number(id));
  if (!job) throw new HttpError(404, 'ไม่พบงานตรวจ');
  return job;
}
/** PEDPRO rows of this wallet-day across every brand (deposits may be reported under another brand than the withdrawals). */
function pedproOf(job) {
  const rows = db.prepare('SELECT brand, dir, COUNT(*) AS count, ROUND(SUM(amount), 2) AS sum, MAX(received_at) AS received_at FROM pedpro_rows WHERE pedpro_date = ? AND wallet = ? GROUP BY brand, dir').all(job.job_date, job.wallet);
  const tot = (dir) => { const rs = rows.filter((r) => r.dir === dir); return rs.length ? { count: rs.reduce((s, r) => s + r.count, 0), sum: Math.round(rs.reduce((s, r) => s + r.sum, 0) * 100) / 100 } : null; };
  const brands = [...new Set(rows.map((r) => r.brand))].sort((a, b) => (a === job.brand ? -1 : b === job.brand ? 1 : a.localeCompare(b)));
  return {
    in: tot('in'), out: tot('out'), receivedAt: rows.map((r) => r.received_at).sort().at(-1) || null,
    byBrand: brands.map((b) => ({ brand: b, in: rows.find((r) => r.brand === b && r.dir === 'in')?.count || 0, out: rows.find((r) => r.brand === b && r.dir === 'out')?.count || 0 })),
  };
}
function fullView(job) {
  const v = jobView(job);
  const video = fileOf(job.id, 'video'), exp = fileOf(job.id, 'export');
  return {
    ...v,
    files: { video: video ? { size: video.size, name: J(video.meta)?.name || null } : null, export: exp ? { size: exp.size, name: J(exp.meta)?.name || null } : null },
    pedpro: pedproOf(job),
    costThb: estimateCostThb(v.usage, v.model),
    engine: engineStatus(),
  };
}

engineRouter.get('/status', (_req, res) => res.json(engineStatus()));

engineRouter.get('/jobs', (req, res) => {
  const where = [], params = {};
  if (req.query.brand) { where.push('brand = @brand'); params.brand = String(req.query.brand); }
  const from = dateParam(req.query.from, 'from'), to = dateParam(req.query.to, 'to');
  if (from) { where.push('job_date >= @from'); params.from = from; }
  if (to) { where.push('job_date <= @to'); params.to = to; }
  const limit = intParam(req.query.limit, 100, { max: 500 });
  const rows = db.prepare(`SELECT * FROM audit_jobs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY job_date DESC, id DESC LIMIT ${limit}`).all(params)
    .map((j) => ({ ...jobView(j), pedpro: pedproOf(j), hasVideo: !!fileOf(j.id, 'video'), hasExport: !!fileOf(j.id, 'export') }));
  res.json({ rows, engine: engineStatus() });
});

engineRouter.post('/jobs', requireRole('auditor'), (req, res) => {
  const b = req.body || {};
  const brand = brandResolver()(b.brand);
  if (!brand) throw new HttpError(400, 'ต้องระบุแบรนด์');
  const date = dateParam(b.date, 'date');
  if (!date) throw new HttpError(400, 'ต้องระบุวันที่');
  const wallet = String(b.wallet ?? '').replace(/\D/g, '').slice(-4);
  if (wallet.length !== 4) throw new HttpError(400, 'ต้องระบุเลขวอลเล็ท 4 ตัวท้าย');
  const side = b.side ?? 'front';
  if (!SIDES.includes(side)) throw new HttpError(400, 'side ต้องเป็น front หรือ back');
  const dup = db.prepare("SELECT id FROM audit_jobs WHERE brand = ? AND job_date = ? AND wallet = ? AND status NOT IN ('cancelled','failed')").get(brand, date, wallet);
  if (dup) throw new HttpError(409, `มีงานตรวจของ ${brand} ${date} วอลเล็ท *${wallet} อยู่แล้ว (งาน #${dup.id})`);
  const info = db.prepare('INSERT INTO audit_jobs (brand, job_date, side, wallet, account_code, shift, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(brand, date, side, wallet, b.account_code ? String(b.account_code).slice(0, 100) : null, b.shift ? String(b.shift).slice(0, 50) : null, req.user.username);
  const id = Number(info.lastInsertRowid);
  ensureJobDir(id);
  logActivity(req.user.username, 'engine.create', { job: id, brand, date, wallet });
  res.status(201).json(fullView(getJob(id)));
});

engineRouter.get('/jobs/:id', (req, res) => res.json(fullView(mustJob(req.params.id))));

engineRouter.delete('/jobs/:id', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  if (['queued', 'processing'].includes(job.status)) throw new HttpError(400, 'ยกเลิกการประมวลผลก่อนลบงาน');
  if (job.status === 'confirmed' && req.user.role !== 'admin') throw new HttpError(403, 'งานที่บันทึกผลแล้วลบได้เฉพาะผู้ดูแลระบบ (ผลใน transactions ยังอยู่)');
  if (job.report_slug) unshareJob(job, { actor: req.user.username });
  db.prepare('DELETE FROM audit_jobs WHERE id = ?').run(job.id);
  removeJobFiles(job.id);
  logActivity(req.user.username, 'engine.delete', { job: job.id, brand: job.brand, date: job.job_date, wallet: job.wallet });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- uploads (raw body streamed to disk)
const uploadable = (job) => { if (['queued', 'processing'].includes(job.status)) throw new HttpError(400, 'กำลังประมวลผลอยู่ — ยกเลิกก่อนอัปโหลดใหม่'); };
const nameParam = (req) => String(req.query.filename || '').slice(0, 200) || null;

/** Whole body in one request, or one piece of a chunked upload (returns { partial: true } until the last piece). */
async function receive(req, dest, max) {
  if (req.headers['x-upload-offset'] == null) return { done: true, size: await saveRequestBody(req, dest, max) };
  return saveChunk(req, dest, max);
}

engineRouter.put('/jobs/:id/video', requireRole('auditor'), async (req, res) => {
  const job = mustJob(req.params.id);
  uploadable(job);
  const name = nameParam(req);
  const ext = /\.(mov|m4v|webm)$/i.exec(name || '')?.[1]?.toLowerCase() || 'mp4';
  const rel = `video.${ext}`;
  const { done, size } = await receive(req, absPath(job.id, rel), MAX_VIDEO);
  if (!done) return res.json({ partial: true, size });
  const prev = fileOf(job.id, 'video');
  if (prev && prev.path !== rel) fs.rmSync(absPath(job.id, prev.path), { force: true });
  replaceFile(job.id, 'video', rel, { mediaType: req.get('content-type')?.split(';')[0] || 'video/mp4', size, meta: { name } });
  if (job.status !== 'created') db.prepare("UPDATE audit_jobs SET status = 'created', updated_at = datetime('now','localtime') WHERE id = ?").run(job.id);
  logActivity(req.user.username, 'engine.upload', { job: job.id, kind: 'video', size });
  res.json(fullView(getJob(job.id)));
});

/** Register export.zip of a job, then find the brand's topic now so the user can correct it before processing. */
async function attachExport(job, { size, meta }) {
  replaceFile(job.id, 'export', 'export.zip', { mediaType: 'application/zip', size, meta });
  try {
    const insp = await inspectExport(absPath(job.id, 'export.zip'));
    const pick = pickTopic(insp.topics, topicHints(job));
    const lastMessage = insp.topics.reduce((m, t) => (t.last && (!m || t.last > m) ? t.last : m), null);
    db.prepare("UPDATE audit_jobs SET telegram_topic = ?, status = 'created', progress = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(pick.topicId == null ? null : String(pick.topicId), JSON.stringify({ step: 'topic', needsTopic: pick.topicId == null, candidates: pick.candidates, message: pick.topicId == null ? 'เลือกห้องของแบรนด์ใน export' : `เลือกห้อง ${pick.topicId} อัตโนมัติ` }), job.id);
    if (lastMessage) db.prepare("UPDATE job_files SET meta = json_set(COALESCE(meta, '{}'), '$.lastMessage', ?) WHERE job_id = ? AND kind = 'export'").run(lastMessage, job.id);
    return { format: insp.format, messages: insp.messages.length, candidates: pick.candidates, auto: pick.topicId, lastMessage };
  } catch (e) {
    fs.rmSync(absPath(job.id, 'export.zip'), { force: true });
    db.prepare("DELETE FROM job_files WHERE job_id = ? AND kind = 'export'").run(job.id);
    throw e instanceof HttpError ? e : new HttpError(400, `อ่านไฟล์ zip ไม่ได้: ${e.message}`);
  }
}

engineRouter.put('/jobs/:id/export', requireRole('auditor'), async (req, res) => {
  const job = mustJob(req.params.id);
  uploadable(job);
  const name = nameParam(req);
  const { done, size } = await receive(req, absPath(job.id, 'export.zip'), MAX_EXPORT);
  if (!done) return res.json({ partial: true, size });
  const topics = await attachExport(job, { size, meta: { name } });
  logActivity(req.user.username, 'engine.upload', { job: job.id, kind: 'export', size, topic: topics?.auto ?? null });
  res.json({ ...fullView(getJob(job.id)), topics });
});

/** Telegram exports already uploaded to other jobs around a date — one export of the whole group serves every brand of that day. */
engineRouter.get('/exports', (req, res) => {
  const date = dateParam(req.query.date, 'date');
  if (!date) throw new HttpError(400, 'ต้องระบุ date');
  const except = intParam(req.query.except, 0, { min: 0 });
  const rows = db.prepare(
    `SELECT f.job_id, f.size, f.meta, f.created_at, j.brand, j.job_date, j.wallet
     FROM job_files f JOIN audit_jobs j ON j.id = f.job_id
     WHERE f.kind = 'export' AND j.id <> ? AND j.job_date BETWEEN date(?, '-1 day') AND date(?, '+1 day')
     ORDER BY f.created_at DESC`,
  ).all(except, date, date)
    .filter((r) => fs.existsSync(absPath(r.job_id, 'export.zip')))
    .map((r) => { const m = J(r.meta) || {}; return { jobId: r.job_id, brand: r.brand, jobDate: r.job_date, wallet: r.wallet, name: m.name || null, lastMessage: m.lastMessage || null, size: r.size, uploadedAt: r.created_at }; });
  res.json({ rows });
});

engineRouter.post('/jobs/:id/export/reuse', requireRole('auditor'), async (req, res) => {
  const job = mustJob(req.params.id);
  uploadable(job);
  const fromId = intParam(req.body?.fromJobId, 0, { min: 0 });
  const src = fromId ? fileOf(fromId, 'export') : null;
  if (!src || fromId === job.id) throw new HttpError(404, 'ไม่พบไฟล์ export ของงานนั้น');
  const srcPath = absPath(fromId, src.path);
  if (!fs.existsSync(srcPath)) throw new HttpError(404, 'ไฟล์ export ของงานนั้นถูกลบไปแล้ว');
  ensureJobDir(job.id);
  const dest = absPath(job.id, 'export.zip');
  fs.rmSync(dest, { force: true });
  try { fs.linkSync(srcPath, dest); } catch { fs.copyFileSync(srcPath, dest); } // hard link = no extra disk; survives deleting the other job
  const meta = J(src.meta) || {};
  const topics = await attachExport(job, { size: src.size, meta: { name: meta.name || null, fromJob: fromId } });
  logActivity(req.user.username, 'engine.upload', { job: job.id, kind: 'export', size: src.size, fromJob: fromId, topic: topics?.auto ?? null });
  res.json({ ...fullView(getJob(job.id)), topics });
});

engineRouter.post('/jobs/:id/topic', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  const topic = req.body?.topic;
  if (topic == null || !/^\d+$/.test(String(topic))) throw new HttpError(400, 'topic ต้องเป็นตัวเลข');
  const prog = J(job.progress, {}) || {};
  db.prepare("UPDATE audit_jobs SET telegram_topic = ?, progress = ?, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(String(topic), JSON.stringify({ ...prog, needsTopic: false, message: `เลือกห้อง ${topic}` }), job.id);
  res.json(fullView(getJob(job.id)));
});

engineRouter.patch('/jobs/:id', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  const b = req.body || {};
  const sets = {};
  if (b.shift !== undefined) sets.shift = b.shift ? String(b.shift).slice(0, 50) : null;
  if (b.account_code !== undefined) sets.account_code = b.account_code ? String(b.account_code).slice(0, 100) : null;
  if (b.geometry !== undefined) {
    if (b.geometry && typeof b.geometry === 'object') {
      for (const k of ['listY', 'listH', 'trackW', 'headerMargin']) if (b.geometry[k] != null && !(Number.isInteger(b.geometry[k]) && b.geometry[k] >= 0 && b.geometry[k] < 10000)) throw new HttpError(400, `geometry.${k} ไม่ถูกต้อง`);
    }
    sets.geometry = b.geometry ? JSON.stringify(b.geometry) : null;
  }
  const cols = Object.keys(sets);
  if (cols.length) db.prepare(`UPDATE audit_jobs SET ${cols.map((c) => `${c} = @${c}`).join(', ')}, updated_at = datetime('now','localtime') WHERE id = @id`).run({ ...sets, id: job.id });
  res.json(fullView(getJob(job.id)));
});

// ---------------------------------------------------------------- processing
engineRouter.post('/jobs/:id/run', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  if (job.status === 'confirmed' && req.user.role !== 'admin') throw new HttpError(400, 'งานนี้บันทึกผลแล้ว');
  enqueue(job.id);
  logActivity(req.user.username, 'engine.run', { job: job.id });
  res.json(fullView(getJob(job.id)));
});

engineRouter.post('/jobs/:id/cancel', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  cancel(job.id);
  logActivity(req.user.username, 'engine.cancel', { job: job.id, status: job.status, step: job.step });
  res.json(fullView(getJob(job.id)));
});

/** Re-match from stored evidence (no ffmpeg / Claude): after a rule change or a PEDPRO re-send. Resets row decisions. */
engineRouter.post('/jobs/:id/rematch', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  if (job.status === 'confirmed' && req.user.role !== 'admin') throw new HttpError(400, 'งานนี้บันทึกผลแล้ว');
  const r = rematchJob(job.id);
  logActivity(req.user.username, 'engine.rematch', { job: job.id, ...r });
  res.json({ ...fullView(getJob(job.id)), rematch: r });
});

// ---------------------------------------------------------------- review
engineRouter.get('/jobs/:id/rows', (req, res) => {
  const job = mustJob(req.params.id);
  const full = req.query.full === '1' && ['auditor', 'admin'].includes(req.user.role);
  const rows = loadRows(job.id).map((r) => ({ id: r.id, seq: r.seq, kind: r.kind, ...r.data, decision: r.decision, decision_note: r.decision_note, decided_by: r.decided_by, decided_at: r.decided_at, ...(full ? { priv: r.priv } : {}) }));
  res.json({ rows, summary: J(job.summary), status: job.status });
});

engineRouter.patch('/jobs/:id/rows/:rowId', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  if (!['ready', 'confirmed'].includes(job.status)) throw new HttpError(400, 'งานยังไม่พร้อมรีวิว');
  const row = db.prepare('SELECT id FROM job_rows WHERE id = ? AND job_id = ?').get(Number(req.params.rowId), job.id);
  if (!row) throw new HttpError(404, 'ไม่พบรายการ');
  const b = req.body || {};
  const decision = b.decision == null || b.decision === '' ? null : String(b.decision);
  if (decision && !['match', 'review', 'violation'].includes(decision)) throw new HttpError(400, 'decision ต้องเป็น match / review / violation');
  const note = b.note == null ? null : String(b.note).trim().slice(0, 500) || null;
  db.prepare(`UPDATE job_rows SET decision = ?, decision_note = ?, decided_by = ?, decided_at = CASE WHEN ? IS NULL THEN NULL ELSE datetime('now','localtime') END WHERE id = ?`)
    .run(decision, note, decision ? req.user.username : null, decision, row.id);
  logActivity(req.user.username, 'engine.decide', { job: job.id, row: row.id, decision, note });
  const r = loadRows(job.id).find((x) => x.id === row.id);
  res.json({ id: r.id, seq: r.seq, kind: r.kind, ...r.data, decision: r.decision, decision_note: r.decision_note, decided_by: r.decided_by, decided_at: r.decided_at });
});

engineRouter.get('/jobs/:id/evidence', (req, res) => {
  const job = mustJob(req.params.id);
  const kind = req.query.kind ? String(req.query.kind) : null;
  const rows = db.prepare(`SELECT id, kind, seq, data, file_id, sec FROM job_evidence WHERE job_id = ? ${kind ? 'AND kind = ?' : ''} ORDER BY kind, seq`).all(...(kind ? [job.id, kind] : [job.id]))
    .map((e) => ({ ...e, data: J(e.data, {}) }));
  const files = db.prepare("SELECT id, kind, path, meta FROM job_files WHERE job_id = ? AND kind IN ('frame','frame_extra')").all(job.id).map((f) => ({ id: f.id, kind: f.kind, name: path.basename(f.path), t: J(f.meta)?.t ?? null }));
  res.json({ rows, frames: files });
});

/** Frames near a clip second — the reviewer looks at these instead of scrubbing the video. */
engineRouter.get('/jobs/:id/frames', (req, res) => {
  const job = mustJob(req.params.id);
  const sec = Number(req.query.sec);
  if (!Number.isFinite(sec)) throw new HttpError(400, 'ต้องระบุ sec');
  const span = Math.min(10, Math.max(0.5, Number(req.query.span) || 2));
  const files = db.prepare("SELECT id, kind, path, meta FROM job_files WHERE job_id = ? AND kind IN ('frame','frame_extra')").all(job.id)
    .map((f) => ({ id: f.id, kind: f.kind, name: path.basename(f.path), t: J(f.meta)?.t ?? null })).filter((f) => f.t != null && Math.abs(f.t - sec) <= span).sort((a, b) => a.t - b.t);
  res.json({ sec, frames: files });
});

engineRouter.get('/jobs/:id/files/:fileId', (req, res) => {
  const job = mustJob(req.params.id);
  const f = db.prepare('SELECT * FROM job_files WHERE id = ? AND job_id = ?').get(Number(req.params.fileId), job.id);
  if (!f || f.kind === 'export') throw new HttpError(404, 'ไม่พบไฟล์');
  const p = absPath(job.id, f.path);
  if (!fs.existsSync(p)) throw new HttpError(404, 'ไฟล์ถูกลบแล้ว (วิดีโอเก็บไว้ชั่วคราวเท่านั้น)');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.type(f.media_type || 'application/octet-stream');
  res.sendFile(p);
});

// ---------------------------------------------------------------- confirm / share
engineRouter.post('/jobs/:id/confirm', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  res.json(confirmJob(job, { actor: req.user.username, dryRun: req.body?.dryRun === true }));
});

engineRouter.post('/jobs/:id/share', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  res.json(shareJob(job, { actor: req.user.username }));
});

engineRouter.delete('/jobs/:id/share', requireRole('auditor'), (req, res) => {
  const job = mustJob(req.params.id);
  res.json(unshareJob(job, { actor: req.user.username }));
});
