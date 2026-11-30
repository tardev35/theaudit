// Job runner: one job at a time, each step writes its progress to audit_jobs so the UI can poll.
//   frames → read_frames → seams (re-extract where frames do not overlap) → recover (amounts hidden by the
//   floating button) → slips → match → ready
import fs from 'node:fs';
import path from 'node:path';
import { db, getSetting, logActivity } from '../db.js';
import { HttpError } from '../http.js';
import { absPath, addFile, clearDerived, ensureJobDir, fileOf, jobDir } from './storage.js';
import { extractFrames, ffmpegAvailable, pickFrames, shrinkImage } from './video.js';
import { engineConcurrency, engineEnabled, engineModel, readFrame, readSlip } from './reader.js';
import { applyRecovered, stitch } from './stitch.js';
import { extractTopic, inspectExport, pickTopic } from './telegram.js';
import { matchJob } from './match.js';
import { last4, mapLimit, mins } from './text.js';

/** What identifies the brand's room in a Telegram export: brand codes/names, the brand's wallets, and its staff names. */
export function topicHints(job) {
  const brand = db.prepare('SELECT code, name, aliases FROM brands WHERE code = ?').get(job.brand);
  const roster = db.prepare('SELECT nickname, full_name FROM roster WHERE roster_date = ? AND brand = ?').all(job.job_date, job.brand);
  const mapping = db.prepare('SELECT wallet, nickname, owner FROM accounts WHERE brand = ? OR brand LIKE ? OR brand LIKE ? OR brand LIKE ?')
    .all(job.brand, `${job.brand} /%`, `% / ${job.brand}`, `% / ${job.brand} /%`);
  return {
    codes: [brand?.code, brand?.name, ...String(brand?.aliases || '').split(',')].map((s) => String(s || '').trim()).filter(Boolean),
    wallets: [job.wallet, ...mapping.map((a) => last4(a.wallet))].filter(Boolean),
    names: [...roster.flatMap((r) => [r.nickname, r.full_name]), ...mapping.flatMap((a) => [a.nickname, a.owner])].filter(Boolean),
  };
}

let ffmpegOk = null;
export async function checkTools() {
  ffmpegOk = await ffmpegAvailable();
  return ffmpegOk;
}
export const engineStatus = () => ({ enabled: engineEnabled() && ffmpegOk === true, apiKey: engineEnabled(), ffmpeg: ffmpegOk === true, model: engineModel(), running: running.size, queued: queue.length, parallel: engineParallel() });

const queue = [];
const running = new Set();
export const engineParallel = () => Math.min(3, Math.max(1, Number(getSetting('engine.parallel', 1)) || 1));
const cancelled = new Set();
const controllers = new Map(); // job id → AbortController: cancel kills the running ffmpeg/worker at once

export const getJob = (id) => db.prepare('SELECT * FROM audit_jobs WHERE id = ?').get(id);
const J = (s, fb = null) => { try { return s ? JSON.parse(s) : fb; } catch { return fb; } };
export function jobView(job) {
  if (!job) return null;
  return { ...job, progress: J(job.progress), usage: J(job.usage), summary: J(job.summary), geometry: J(job.geometry) };
}

function setProgress(id, step, done, total, message) {
  db.prepare("UPDATE audit_jobs SET step = ?, progress = ?, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(step, JSON.stringify({ step, done, total, message, at: new Date().toISOString() }), id);
}
const setStatus = (id, status, extra = {}) => {
  const cols = Object.keys(extra);
  db.prepare(`UPDATE audit_jobs SET status = ?${cols.map((c) => `, ${c} = @${c}`).join('')}, updated_at = datetime('now','localtime') WHERE id = @id`)
    .run(status, { ...extra, id });
};
const checkCancel = (id) => { if (cancelled.has(id)) throw new HttpError(499, 'ยกเลิกแล้ว'); };

export function enqueue(id) {
  const job = getJob(id);
  if (!job) throw new HttpError(404, 'ไม่พบงาน');
  if (['queued', 'processing'].includes(job.status)) return;
  if (!engineStatus().enabled) throw new HttpError(503, ffmpegOk ? 'ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY' : 'ไม่พบ ffmpeg บนเซิร์ฟเวอร์');
  if (!fileOf(id, 'video')) throw new HttpError(400, 'ยังไม่ได้อัปโหลดวิดีโอ Statement');
  if (!fileOf(id, 'export')) throw new HttpError(400, 'ยังไม่ได้อัปโหลด export ของ Telegram');
  // every brand that used this wallet that day (a wallet can take deposits under one brand and pay withdrawals under another)
  const pedpro = db.prepare('SELECT COUNT(*) AS n FROM pedpro_rows WHERE pedpro_date = ? AND wallet = ?').get(job.job_date, job.wallet).n;
  if (!pedpro) throw new HttpError(400, 'ยังไม่มีข้อมูล PEDPRO ของวอลเล็ทนี้ — ให้ Claude in Chrome ส่งเข้า POST /api/audit/pedpro ก่อน');
  cancelled.delete(id);
  controllers.set(id, new AbortController());
  setStatus(id, 'queued', { error: null });
  setProgress(id, 'queued', 0, 0, 'รอคิว');
  queue.push(id);
  pump();
}

export function cancel(id) {
  const job = getJob(id);
  if (!job) throw new HttpError(404, 'ไม่พบงาน');
  const qi = queue.indexOf(id);
  if (qi >= 0) { queue.splice(qi, 1); setStatus(id, 'cancelled'); return; }
  if (job.status === 'processing') {
    cancelled.add(id);
    controllers.get(id)?.abort(); // stops ffmpeg / the tracking worker immediately; Claude calls stop at the next item
    setProgress(id, job.step || 'cancel', 0, 0, 'กำลังยกเลิก…');
  }
}

function pump() {
  // up to engine.parallel jobs at once (default 1: ffmpeg is CPU-heavy on the shared VPS; 2–3 when the box has room)
  while (queue.length && running.size < engineParallel()) {
    const id = queue.shift();
    running.add(id);
    if (!controllers.has(id)) controllers.set(id, new AbortController()); // jobs re-queued on boot
    processJob(id).finally(() => { running.delete(id); pump(); });
  }
}

/** On boot: jobs left 'processing' by a restart fail (they can be re-run); queued ones start again. */
export function resumeOnBoot() {
  db.prepare("UPDATE audit_jobs SET status = 'failed', error = 'เซิร์ฟเวอร์รีสตาร์ทระหว่างประมวลผล — กดเริ่มใหม่ได้' WHERE status = 'processing'").run();
  for (const r of db.prepare("SELECT id FROM audit_jobs WHERE status = 'queued' ORDER BY id").all()) queue.push(r.id);
  pump();
}

const windowOf = (pedpro) => {
  const ts = pedpro.map((p) => mins(p.t)).filter((t) => t != null);
  if (!ts.length) return { fromMin: 0, toMin: 1439 };
  return { fromMin: Math.max(0, Math.min(...ts) - 90), toMin: Math.min(1439, Math.max(...ts) + 90) };
};

async function processJob(id) {
  const job = getJob(id);
  if (!job) return;
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0 };
  const model = engineModel();
  const conc = engineConcurrency();
  setStatus(id, 'processing', { model, error: null, usage: JSON.stringify(usage) });
  const saveUsage = () => db.prepare('UPDATE audit_jobs SET usage = ? WHERE id = ?').run(JSON.stringify(usage), id);
  try {
    clearDerived(id);
    const video = absPath(id, fileOf(id, 'video').path);
    const zip = absPath(id, fileOf(id, 'export').path);
    // all brands of this wallet-day: deposits may sit under another brand's PEDPRO than the withdrawals
    const pedproRows = db.prepare('SELECT * FROM pedpro_rows WHERE pedpro_date = ? AND wallet = ? ORDER BY dir, t').all(job.job_date, job.wallet);
    const pedproIn = pedproRows.filter((r) => r.dir === 'in').map((r) => ({ t: r.t, username: r.username, amount: r.amount, acct: r.customer_acct, brand: r.brand }));
    const pedproOut = pedproRows.filter((r) => r.dir === 'out').map((r) => ({ t: r.t, username: r.username, amount: r.amount, acct: r.customer_acct, brand: r.brand }));
    const pedproBrands = [...new Set([job.brand, ...pedproRows.map((r) => r.brand)])];

    // 1. frames
    setProgress(id, 'frames', 0, 1, 'วิเคราะห์การเลื่อนของวิดีโอและตัดเฟรม');
    const framesDir = ensureJobDir(id, 'frames');
    const signal = controllers.get(id)?.signal ?? null;
    const picked = await pickFrames(video, framesDir, J(job.geometry), { signal });
    checkCancel(id);
    const frameFiles = new Map(); // name -> file id
    for (const p of picked.picks) frameFiles.set(p.name, addFile(id, 'frame', path.join('frames', p.name), { mediaType: 'image/jpeg', meta: { t: p.t } }));
    db.prepare('UPDATE audit_jobs SET geometry = ? WHERE id = ?').run(JSON.stringify(picked.geometry), id);

    // 2. read frames
    const reads = [];
    const readList = async (list, label) => {
      let done = 0;
      setProgress(id, 'read_frames', 0, list.length, label);
      const out = await mapLimit(list, conc, async (p) => {
        checkCancel(id);
        const r = await readFrame(p.file, { usage, model });
        done++;
        if (done % 5 === 0 || done === list.length) { setProgress(id, 'read_frames', done, list.length, label); saveUsage(); }
        return { name: p.name, t: p.t, rows: r?.rows || [], notList: r?.notList ?? r == null };
      });
      reads.push(...out);
      return out;
    };
    await readList(picked.picks, `อ่านเฟรมวิดีโอ (${picked.picks.length} ภาพ)`);

    // 3. seams: where neighbouring frames share no row, extract frames in between and read them
    let st = stitch(reads);
    for (let round = 0; round < 2 && (st.gaps.length || st.thin.length); round++) {
      const times = [];
      for (const g of st.gaps) if (g.prevT != null) for (const f of [0.25, 0.5, 0.75]) times.push(g.prevT + (g.t - g.prevT) * f);
      for (const g of st.thin) times.push(g.t - 0.4, g.t + 0.4);
      const have = new Set(reads.map((r) => Math.round(r.t * 10)));
      const fresh = times.filter((t) => t >= 0 && !have.has(Math.round(t * 10)));
      if (!fresh.length) break;
      setProgress(id, 'seams', 0, fresh.length, `ปิดรอยต่อ ${st.gaps.length} จุด (ดึงเฟรมเพิ่ม ${fresh.length} ภาพ)`);
      const extra = await extractFrames(video, ensureJobDir(id, 'extra'), fresh, picked.geometry, { prefix: `s${round}`, signal });
      for (const p of extra) frameFiles.set(p.name, addFile(id, 'frame_extra', path.join('extra', p.name), { mediaType: 'image/jpeg', meta: { t: p.t, why: 'seam' } }));
      await readList(extra, `อ่านเฟรมรอยต่อ (${extra.length} ภาพ)`);
      st = stitch(reads);
    }

    // 4. recover amounts hidden by the floating button: read frames 0.3 / 0.6 s around the row
    const hidden = st.rows.filter((r) => r.amount == null && r.time && r.dir);
    if (hidden.length) {
      const times = hidden.flatMap((r) => [r.sec - 0.6, r.sec - 0.3, r.sec + 0.3, r.sec + 0.6]).filter((t) => t >= 0);
      const have = new Set(reads.map((r) => Math.round(r.t * 10)));
      const fresh = [...new Set(times.map((t) => Math.round(t * 10)))].filter((k) => !have.has(k)).map((k) => k / 10);
      setProgress(id, 'recover', 0, fresh.length, `กู้ยอดที่ถูกปุ่มลอยบัง ${hidden.length} แถว (ดึงเฟรมเพิ่ม ${fresh.length} ภาพ)`);
      const extra = await extractFrames(video, ensureJobDir(id, 'extra'), fresh, picked.geometry, { prefix: 'h', signal });
      for (const p of extra) frameFiles.set(p.name, addFile(id, 'frame_extra', path.join('extra', p.name), { mediaType: 'image/jpeg', meta: { t: p.t, why: 'hidden' } }));
      const rr = await readList(extra, `อ่านเฟรมกู้ยอด (${extra.length} ภาพ)`);
      applyRecovered(st.rows, rr);
    }
    fs.writeFileSync(path.join(jobDir(id), 'reads.json'), JSON.stringify(reads), { mode: 0o600 });

    // 5. slips from the Telegram export
    setProgress(id, 'slips', 0, 1, 'แยกรูปสลิปของห้องแบรนด์จาก export');
    const insp = await inspectExport(zip);
    let topicId = job.telegram_topic != null && job.telegram_topic !== '' ? Number(job.telegram_topic) : null;
    if (topicId == null) {
      const pick = pickTopic(insp.topics, topicHints(job));
      if (pick.topicId == null) {
        setStatus(id, 'created', { progress: JSON.stringify({ step: 'topic', needsTopic: true, candidates: pick.candidates, message: 'เลือกห้องของแบรนด์ใน export แล้วกดเริ่มใหม่' }) });
        return;
      }
      topicId = pick.topicId;
      db.prepare('UPDATE audit_jobs SET telegram_topic = ? WHERE id = ?').run(String(topicId), id);
    }
    const tg = await extractTopic(zip, insp, topicId, windowOf(pedproRows), ensureJobDir(id, 'slips'));
    checkCancel(id);
    const slipFiles = [];
    for (const p of tg.photos) {
      let rel = path.join('slips', p.file);
      if (p.size > 3.5 * 1024 * 1024) { // Claude's per-image limit is 5 MB; camera photos can exceed it
        const small = path.join('slips', p.file.replace(/\.\w+$/, '') + '.small.jpg');
        await shrinkImage(absPath(id, rel), absPath(id, small));
        rel = small;
      }
      slipFiles.push({ ...p, rel, fileId: addFile(id, 'slip', rel, { mediaType: 'image/jpeg', size: p.size, meta: { msgId: p.msgId, sent: p.sent, caption: p.caption } }) });
    }
    let done = 0;
    setProgress(id, 'slips', 0, slipFiles.length, `อ่านสลิป (${slipFiles.length} รูป)`);
    const slipReads = await mapLimit(slipFiles, conc, async (p) => {
      checkCancel(id);
      const r = await readSlip(absPath(id, p.rel), { usage, model });
      done++;
      if (done % 5 === 0 || done === slipFiles.length) { setProgress(id, 'slips', done, slipFiles.length, `อ่านสลิป (${slipFiles.length} รูป)`); saveUsage(); }
      return { ...p, read: r };
    });
    const slips = [];
    slipReads.forEach((p, i) => { for (const s of p.read?.slips || []) slips.push({ idx: i, msgId: p.msgId, sent: p.sent, fileId: p.fileId, ...s }); });
    const requests = tg.requests.map((q, i) => ({ ...q, idx: i }));

    // 6. match
    setProgress(id, 'match', 0, 1, 'จับคู่ PEDPRO ↔ สลิป ↔ วิดีโอ');
    const existing = db.prepare(`SELECT id, brand, txn_at, txn_type, system_amount, username, channel, account_code, clip_amount, slip_amount, customer_name, result, result_label, detail, extra
                                 FROM transactions WHERE brand IN (${pedproBrands.map(() => '?').join(',')}) AND txn_date = ? AND side = ?`).all(...pedproBrands, job.job_date, job.side)
      .map((r) => ({ ...r, extra: J(r.extra, {}) }));
    // when the export was made before the day's last transaction, slips after that moment cannot be in the file
    const exportLast = insp.topics.reduce((m, t) => (t.last && (!m || t.last > m) ? t.last : m), null);
    const exportCut = exportLast && String(exportLast).slice(0, 10) === job.job_date ? String(exportLast).slice(11, 16)
      : exportLast && String(exportLast).slice(0, 10) < job.job_date ? '00:00' : null;
    const result = matchJob({ wallet: job.wallet, pedproIn, pedproOut, video: st.rows, slips, requests, existing, exportCut });

    const writeAll = db.transaction(() => {
      const insEv = db.prepare('INSERT INTO job_evidence (job_id, kind, seq, data, file_id, sec) VALUES (?, ?, ?, ?, ?, ?)');
      for (const v of st.rows) insEv.run(id, 'video', v.vi, JSON.stringify({ dir: v.dir, name: v.name, time: v.time, amount: v.amount, obs: v.obs, frames: v.frames, recovered: v.recovered || null }), frameFiles.get(v.frames[0]) ?? null, v.sec);
      slipReads.forEach((p, i) => insEv.run(id, 'slip', i, JSON.stringify({ msgId: p.msgId, sent: p.sent, caption: p.caption, read: p.read }), p.fileId, null));
      requests.forEach((q) => insEv.run(id, 'request', q.idx, JSON.stringify(q), null, null));
      const insRow = db.prepare('INSERT INTO job_rows (job_id, seq, kind, data, priv) VALUES (?, ?, ?, ?, ?)');
      for (const r of result.rows) insRow.run(id, r.seq, r.kind, JSON.stringify(r.data), JSON.stringify(r.priv));
      const summary = {
        ...result.summary, sources: { ...result.sources, video: { ...result.sources.video, seconds: picked.info.duration, frames: reads.length, gaps: st.gaps.length, backwards: picked.tracking.backwards } },
        extras: result.extras, telegram: { topic: topicId, photos: tg.photos.length, texts: tg.texts.length, missingPhotos: tg.missingPhotos, lastMessage: exportLast },
      };
      db.prepare("UPDATE audit_jobs SET status = 'ready', step = 'ready', progress = ?, summary = ?, usage = ?, model = ?, error = NULL, updated_at = datetime('now','localtime') WHERE id = ?")
        .run(JSON.stringify({ step: 'ready', done: 1, total: 1, message: 'พร้อมรีวิว' }), JSON.stringify(summary), JSON.stringify(usage), model, id);
    });
    writeAll();
    logActivity(job.created_by, 'engine.ready', { job: id, brand: job.brand, date: job.job_date, wallet: job.wallet, rows: result.rows.length, must: result.summary.must, usage });
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : `ประมวลผลไม่สำเร็จ: ${e.message}`;
    if (e?.status !== 499) console.error(`[engine] job ${id} failed:`, e);
    setStatus(id, e?.status === 499 ? 'cancelled' : 'failed', { error: msg, usage: JSON.stringify(usage) });
    setProgress(id, 'failed', 0, 0, msg);
  } finally {
    cancelled.delete(id);
    controllers.delete(id);
  }
}

/**
 * Re-run only the matching step from the evidence already stored (video rows, slips, requests) — no ffmpeg, no Claude calls.
 * Used after a matching-rule change or a PEDPRO re-send. Decisions on the old rows are dropped (the rows are rebuilt).
 */
export function rematchJob(id) {
  const job = getJob(id);
  if (!job) throw new HttpError(404, 'ไม่พบงาน');
  if (!['ready', 'confirmed'].includes(job.status)) throw new HttpError(400, 'จับคู่ใหม่ได้เฉพาะงานที่ประมวลผลเสร็จแล้ว');
  const ev = db.prepare('SELECT kind, seq, data, file_id, sec FROM job_evidence WHERE job_id = ? ORDER BY kind, seq').all(id);
  if (!ev.length) throw new HttpError(400, 'งานนี้ไม่มีหลักฐานที่เก็บไว้ — กดประมวลผลใหม่แทน');
  const video = ev.filter((e) => e.kind === 'video').map((e) => { const d = J(e.data, {}); return { vi: e.seq, ...d, t: mins(d.time), sec: e.sec }; });
  const slips = [];
  for (const e of ev.filter((x) => x.kind === 'slip')) {
    const d = J(e.data, {});
    for (const s of d.read?.slips || []) slips.push({ idx: e.seq, msgId: d.msgId, sent: d.sent, fileId: e.file_id, ...s });
  }
  const requests = ev.filter((e) => e.kind === 'request').map((e) => ({ ...J(e.data, {}), idx: e.seq }));
  const pedproRows = db.prepare('SELECT * FROM pedpro_rows WHERE pedpro_date = ? AND wallet = ? ORDER BY dir, t').all(job.job_date, job.wallet);
  const pedproIn = pedproRows.filter((r) => r.dir === 'in').map((r) => ({ t: r.t, username: r.username, amount: r.amount, acct: r.customer_acct, brand: r.brand }));
  const pedproOut = pedproRows.filter((r) => r.dir === 'out').map((r) => ({ t: r.t, username: r.username, amount: r.amount, acct: r.customer_acct, brand: r.brand }));
  const pedproBrands = [...new Set([job.brand, ...pedproRows.map((r) => r.brand)])];
  const existing = db.prepare(`SELECT id, brand, txn_at, txn_type, system_amount, username, channel, account_code, clip_amount, slip_amount, customer_name, result, result_label, detail, extra
                               FROM transactions WHERE brand IN (${pedproBrands.map(() => '?').join(',')}) AND txn_date = ? AND side = ?`).all(...pedproBrands, job.job_date, job.side)
    .map((r) => ({ ...r, extra: J(r.extra, {}) }));
  const old = J(job.summary, {});
  const exportLast = old.telegram?.lastMessage || null;
  const exportCut = exportLast && String(exportLast).slice(0, 10) === job.job_date ? String(exportLast).slice(11, 16)
    : exportLast && String(exportLast).slice(0, 10) < job.job_date ? '00:00' : null;
  const result = matchJob({ wallet: job.wallet, pedproIn, pedproOut, video, slips, requests, existing, exportCut });
  db.transaction(() => {
    db.prepare('DELETE FROM job_rows WHERE job_id = ?').run(id);
    const insRow = db.prepare('INSERT INTO job_rows (job_id, seq, kind, data, priv) VALUES (?, ?, ?, ?, ?)');
    for (const r of result.rows) insRow.run(id, r.seq, r.kind, JSON.stringify(r.data), JSON.stringify(r.priv));
    const summary = {
      ...result.summary,
      sources: { ...result.sources, video: { ...result.sources.video, seconds: old.sources?.video?.seconds, frames: old.sources?.video?.frames, gaps: old.sources?.video?.gaps, backwards: old.sources?.video?.backwards } },
      extras: result.extras, telegram: old.telegram || null, rematchedAt: new Date().toISOString(),
    };
    db.prepare("UPDATE audit_jobs SET status = 'ready', step = 'ready', progress = ?, summary = ?, error = NULL, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(JSON.stringify({ step: 'ready', done: 1, total: 1, message: 'จับคู่ใหม่แล้ว · พร้อมรีวิว' }), JSON.stringify(summary), id);
  })();
  return { rows: result.rows.length, match: result.summary.match, must: result.summary.must };
}
