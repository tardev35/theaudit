// Job storage: data/jobs/<id>/ holds the uploaded video + export and everything the engine derives from them.
// The directory is private (700); files are served only through /api/engine/jobs/:id/files/:fileId.
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { config } from '../config.js';
import { db } from '../db.js';
import { HttpError } from '../http.js';

export const jobDir = (jobId) => path.join(config.jobsDir, String(jobId));

export function ensureJobDir(jobId, ...sub) {
  const dir = path.join(jobDir(jobId), ...sub);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** Stream a request body to disk with a hard size cap. Resolves to the number of bytes written. */
export async function saveRequestBody(req, dest, maxBytes) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > maxBytes) throw new HttpError(413, `ไฟล์ใหญ่เกิน ${Math.round(maxBytes / 1024 / 1024)} MB`);
  let size = 0;
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      size += chunk.length;
      if (size > maxBytes) cb(new HttpError(413, `ไฟล์ใหญ่เกิน ${Math.round(maxBytes / 1024 / 1024)} MB`));
      else cb(null, chunk);
    },
  });
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  const tmp = `${dest}.part`;
  try {
    await pipeline(req, limiter, fs.createWriteStream(tmp, { mode: 0o600 }));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  if (!size) {
    fs.rmSync(tmp, { force: true });
    throw new HttpError(400, 'ไม่พบไฟล์');
  }
  fs.renameSync(tmp, dest);
  return size;
}

/**
 * Chunked variant for uploads that must pass a proxy with a per-request body limit (Cloudflare: 100 MB).
 * The client sends consecutive pieces with `X-Upload-Offset` (bytes already stored) and `X-Upload-Last: 1` on the
 * final piece. Pieces append to `<dest>.part`; the file is renamed to `dest` when the last piece lands.
 * Returns { done, size }.
 */
export async function saveChunk(req, dest, maxBytes) {
  const offset = Number(req.headers['x-upload-offset'] || 0);
  const last = req.headers['x-upload-last'] === '1';
  const tmp = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  const have = offset === 0 ? 0 : bytesOf(tmp);
  if (offset === 0) fs.rmSync(tmp, { force: true });
  else if (have !== offset) throw new HttpError(409, `ลำดับชิ้นส่วนไม่ตรง (เซิร์ฟเวอร์มี ${have} ไบต์ แต่ส่ง offset ${offset}) — เริ่มอัปโหลดใหม่`);
  let size = offset;
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      size += chunk.length;
      if (size > maxBytes) cb(new HttpError(413, `ไฟล์ใหญ่เกิน ${Math.round(maxBytes / 1024 / 1024)} MB`));
      else cb(null, chunk);
    },
  });
  try {
    await pipeline(req, limiter, fs.createWriteStream(tmp, { flags: offset === 0 ? 'w' : 'a', mode: 0o600 }));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  if (!last) return { done: false, size };
  if (!size) { fs.rmSync(tmp, { force: true }); throw new HttpError(400, 'ไม่พบไฟล์'); }
  fs.renameSync(tmp, dest);
  return { done: true, size };
}

export function addFile(jobId, kind, relPath, { mediaType = null, size = null, meta = null } = {}) {
  const info = db
    .prepare('INSERT INTO job_files (job_id, kind, path, media_type, size, meta) VALUES (?, ?, ?, ?, ?, ?)')
    .run(jobId, kind, relPath, mediaType, size, meta ? JSON.stringify(meta) : null);
  return Number(info.lastInsertRowid);
}

export function replaceFile(jobId, kind, relPath, opts) {
  db.prepare('DELETE FROM job_files WHERE job_id = ? AND kind = ?').run(jobId, kind);
  return addFile(jobId, kind, relPath, opts);
}

export function fileOf(jobId, kind) {
  return db.prepare('SELECT * FROM job_files WHERE job_id = ? AND kind = ? ORDER BY id DESC LIMIT 1').get(jobId, kind) || null;
}

export function absPath(jobId, relPath) {
  const p = path.resolve(jobDir(jobId), relPath);
  if (!p.startsWith(path.resolve(jobDir(jobId)))) throw new HttpError(400, 'path ไม่ถูกต้อง');
  return p;
}

/** Drop derived files (frames, slips, reads) so a job can be re-run from the uploads. */
export function clearDerived(jobId) {
  for (const sub of ['frames', 'extra', 'slips']) fs.rmSync(path.join(jobDir(jobId), sub), { recursive: true, force: true });
  db.prepare("DELETE FROM job_files WHERE job_id = ? AND kind IN ('frame','frame_extra','slip')").run(jobId);
  db.prepare('DELETE FROM job_rows WHERE job_id = ?').run(jobId);
  db.prepare('DELETE FROM job_evidence WHERE job_id = ?').run(jobId);
}

export function removeJobFiles(jobId) {
  fs.rmSync(jobDir(jobId), { recursive: true, force: true });
}

/** Videos are large and only needed until the frames exist: delete them `days` after the job was created. */
export function cleanupOldVideos(days) {
  if (!(days > 0)) return 0;
  const rows = db
    .prepare(
      `SELECT f.id, f.job_id, f.path FROM job_files f JOIN audit_jobs j ON j.id = f.job_id
       WHERE f.kind = 'video' AND j.status IN ('ready','confirmed','failed','cancelled')
         AND j.updated_at < datetime('now','localtime', ?)`,
    )
    .all(`-${Math.floor(days)} days`);
  for (const r of rows) {
    fs.rmSync(absPath(r.job_id, r.path), { force: true });
    db.prepare('DELETE FROM job_files WHERE id = ?').run(r.id);
  }
  return rows.length;
}

export const bytesOf = (file) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
};
