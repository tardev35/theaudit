// Turn reviewed job rows into an Audit API payload and write them through the normal import path, so the
// dashboard, cases and history behave exactly as for results sent by Cowork.
// Row identity: when the brand-day already has the row (PROMPT 1 / sheet), its own txn_at/type/amount/username/
// channel are re-sent unchanged so the existing row (and its case) is updated instead of duplicated.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, logActivity } from '../db.js';
import { HttpError } from '../http.js';
import { importAuditResults } from '../importer.js';
import { REPORTS_DIR } from '../routes/public.js';

const J = (s, fb = null) => { try { return s ? JSON.parse(s) : fb; } catch { return fb; } };

export function loadRows(jobId) {
  return db.prepare('SELECT * FROM job_rows WHERE job_id = ? ORDER BY seq').all(jobId).map((r) => ({ ...r, data: J(r.data, {}), priv: J(r.priv, {}) }));
}

/** Final result of one row after the reviewer's decision (or lack of one). */
export function finalOf(row) {
  const d = row.data, p = row.priv || {};
  let result, label;
  if (row.decision === 'match') { result = 'MATCH'; label = 'MATCH'; }
  else if (row.decision === 'violation') { result = 'VIOLATION'; label = p.slip_ref ? 'VIOLATION' : 'ไม่ได้โอน'; }
  else if (row.decision === 'review') { result = 'REVIEW'; label = d.label && d.label !== 'MATCH' ? d.label : 'REVIEW'; }
  else if (d.check === 'must') { result = 'REVIEW'; label = d.label || 'REVIEW'; }
  else { result = d.result; label = d.result === 'MATCH' ? 'MATCH' : d.label || d.result; }
  const detail = [d.note, row.decision_note ? `ผู้ตรวจ: ${row.decision_note}` : null, row.decision ? `(ยืนยันโดย ${row.decided_by})` : null].filter(Boolean).join(' · ') || null;
  return { result, label, detail };
}

/**
 * One import payload per brand: a wallet can take deposits under brand A and pay withdrawals under brand B, and every
 * row is written under the brand PEDPRO reported it for (priv.brand); rows without one (clip-only) go under the job's brand.
 */
export function buildPayloads(job, rows) {
  const groups = new Map();
  for (const row of rows) {
    const brand = row.priv?.brand || job.brand;
    if (!groups.has(brand)) groups.set(brand, []);
    groups.get(brand).push(row);
  }
  // the job's own brand first so its batch id is the one stored on the job
  return [...groups.entries()].sort(([a], [b]) => (a === job.brand ? -1 : b === job.brand ? 1 : a.localeCompare(b)))
    .map(([brand, rs]) => buildPayload({ ...job, brand }, rs));
}

export function buildPayload(job, rows) {
  const typeOf = { ฝาก: 'ฝาก', ถอน: 'ถอน', โอนทุน: 'โอนทุน' };
  const out = rows.map((row) => {
    const d = row.data, p = row.priv || {};
    const f = finalOf(row);
    const base = p.txn
      ? { txn_at: p.txn.txn_at, type: p.txn.txn_type, system_amount: p.txn.system_amount, username: p.txn.username, channel: p.txn.channel, account_code: p.txn.account_code || job.account_code }
      : {
          txn_at: `${job.job_date} ${(d.kind === 'ถอน' ? d.done : d.time) || d.time || '00:00'}:00`,
          type: typeOf[d.kind] || d.kind,
          system_amount: d.kind === 'โอนทุน' ? null : d.amount,
          username: d.kind === 'โอนทุน' ? null : p.username,
          channel: d.kind === 'ถอน' ? 'โอนมือ' : d.kind === 'ฝาก' ? 'TrueWallet' : 'คลิป',
          account_code: job.account_code,
        };
    const clipOnly = !!p.txn?.clipOnly;
    return {
      ...base,
      wallet_account: job.wallet ? `*${job.wallet}` : null,
      customer_name: p.name || null,
      // a clip-only row's identity includes clip/slip amounts: keep the stored values so the row is updated, not duplicated
      slip_amount: clipOnly ? p.txn.slip_amount : p.slip_amount ?? null,
      slip_info: p.slip_info ?? null,
      slip_ref: p.slip_ref ?? null,
      clip_amount: clipOnly ? p.txn.clip_amount : p.clip_amount ?? null,
      result: f.label === 'MATCH' ? 'MATCH' : f.result === 'VIOLATION' && f.label === 'VIOLATION' ? 'VIOLATION' : f.result === 'REVIEW' && f.label === 'REVIEW' ? 'REVIEW' : f.label,
      detail: f.detail,
    };
  });
  return {
    brand: job.brand, date: job.job_date, side: job.side, shift: job.shift || undefined, mode: 'upsert',
    title: `ตรวจอัตโนมัติ งาน #${job.id} วอลเล็ท *${job.wallet}`,
    sourceName: `ตรวจอัตโนมัติ #${job.id} ${job.brand} ${job.job_date}`,
    rows: out,
  };
}

export function confirmJob(job, { actor, dryRun = false }) {
  if (!['ready', 'confirmed'].includes(job.status)) throw new HttpError(400, 'งานยังไม่พร้อมบันทึก (ต้องประมวลผลเสร็จก่อน)');
  const rows = loadRows(job.id);
  if (!rows.length) throw new HttpError(400, 'งานนี้ไม่มีรายการ');
  const payloads = buildPayloads(job, rows);
  const results = payloads.map((payload) => ({ brand: payload.brand, rows: payload.rows.length, ...importAuditResults({ ...payload, dryRun }, { actor, source: 'engine' }) }));
  const result = {
    ...results[0],
    sheets: results.flatMap((r) => r.sheets || []),
    totals: results.reduce((m, r) => { for (const [k, v] of Object.entries(r.totals || {})) m[k] = (m[k] || 0) + (Number(v) || 0); return m; }, {}),
    byBrand: results.map((r) => ({ brand: r.brand, rows: r.rows, totals: r.totals })),
  };
  if (!dryRun) {
    const batchId = results[0]?.sheets?.[0]?.batchId ?? null;
    db.prepare("UPDATE audit_jobs SET status = 'confirmed', confirmed_at = datetime('now','localtime'), confirmed_by = ?, batch_id = COALESCE(?, batch_id), updated_at = datetime('now','localtime') WHERE id = ?")
      .run(actor, batchId, job.id);
    logActivity(actor, 'engine.confirm', { job: job.id, brand: job.brand, brands: results.map((r) => r.brand), date: job.job_date, wallet: job.wallet, ...result.totals, counts: result.sheets?.map((s) => s.counts) });
  }
  const pending = rows.filter((r) => r.data.check === 'must' && !r.decision).length;
  const reuse = rows.filter((r) => r.priv?.txn).length;
  const byResult = rows.reduce((m, r) => { const f = finalOf(r); m[f.result] = (m[f.result] || 0) + 1; return m; }, {});
  return { ...result, pending, rows: rows.length, reuse, newRows: rows.length - reuse, byResult };
}

/** Write a privacy-safe copy of the job as a public report file (served at /r/<slug>). */
export function shareJob(job, { actor }) {
  if (!['ready', 'confirmed'].includes(job.status)) throw new HttpError(400, 'งานยังไม่พร้อมแชร์');
  const rows = loadRows(job.id);
  const summary = J(job.summary, {});
  const slug = job.report_slug || `tw-${job.brand.toLowerCase()}-${job.job_date.replace(/-/g, '')}-${crypto.randomBytes(6).toString('hex')}`;
  const day = {
    key: `${job.brand}-${job.job_date}`, brand: job.brand, date: job.job_date,
    wallet: { last4: job.wallet, nickname: null, shift: job.shift || null },
    pedproNote: 'PEDPRO: หน้ารายงานการเงิน แยกตามบัญชี (Claude in Chrome ส่งเข้า API)',
    sources: { ...summary.sources, slips: { read: summary.sources?.slips?.read ?? 0, unclear: 0, photos: summary.telegram?.photos ?? 0 }, requests: summary.sources?.requests ?? 0 },
    summary, findings: [], extras: (summary.extras || []).map(({ slipIdx, requestIdx, vi, ...e }) => e),
    rows: rows.map((r) => {
      const f = finalOf(r);
      const { request, ...d } = r.data;
      return { ...d, slip: d.slip ? { time: d.slip.time, from4: d.slip.from4, ref4: d.slip.ref4 } : null, video: d.video ? { time: d.video.time, sec: d.video.sec } : null,
        result: f.result, label: f.label, check: r.decision ? null : d.check, note: f.detail, agree: d.agree ?? (r.decision ? 'yes' : null), decided: !!r.decision };
    }),
  };
  const out = {
    title: `ผลตรวจอัตโนมัติ · ${job.brand} ${job.job_date} · วอลเล็ท *${job.wallet}`,
    generatedAt: new Date().toISOString(),
    method: [
      { step: 'เก็บรายการจาก PEDPRO', detail: 'Claude in Chrome เก็บหน้ารายงานการเงิน แยกตามบัญชี ครบทุกหน้า แล้วส่งเข้า theaudit' },
      { step: 'อ่านสลิป', detail: 'อัปโหลด export ของกลุ่ม Telegram ระบบแยกห้องของแบรนด์และอ่านสลิปทีละใบ' },
      { step: 'อ่านวิดีโอ Statement', detail: 'ระบบวัดการเลื่อนหน้าจอ เลือกเฟรมให้ทุกแถวถูกเห็น 2 ครั้ง ปิดรอยต่อและกู้ยอดที่ถูกบังอัตโนมัติ' },
      { step: 'จับคู่', detail: 'โค้ดจับคู่ด้วยเวลา + ยอด + เบอร์ผู้รับ ชื่อเป็นตัวยืนยัน' },
      { step: 'คนตรวจขั้นสุดท้าย', detail: 'ผู้ตรวจดูเฉพาะรายการที่ติดป้าย แล้วยืนยันในระบบ' },
    ],
    privacy: 'ไม่แสดง username · ชื่อลูกค้าแสดงแบบย่อเหมือนในแอป TrueMoney · เบอร์/บัญชีแสดง 4 ตัวท้าย',
    days: [day],
  };
  const text = JSON.stringify(out);
  if (/0\d{9}/.test(text)) throw new HttpError(500, 'พบเบอร์เต็มในรายงาน — ยกเลิกการแชร์');
  fs.mkdirSync(REPORTS_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(REPORTS_DIR, `${slug}.json`), text, { mode: 0o600 });
  db.prepare('UPDATE audit_jobs SET report_slug = ? WHERE id = ?').run(slug, job.id);
  logActivity(actor, 'engine.share', { job: job.id, slug });
  return { slug, url: `/r/${slug}` };
}

export function unshareJob(job, { actor }) {
  if (!job.report_slug) return { ok: true };
  fs.rmSync(path.join(REPORTS_DIR, `${job.report_slug}.json`), { force: true });
  db.prepare('UPDATE audit_jobs SET report_slug = NULL WHERE id = ?').run(job.id);
  logActivity(actor, 'engine.unshare', { job: job.id, slug: job.report_slug });
  return { ok: true };
}
