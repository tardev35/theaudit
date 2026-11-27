import { Router } from 'express';
import { db, logActivity } from '../db.js';
import { requireRole } from '../auth.js';
import { HttpError, txnWhere, whereSql, addIn, listParam, intParam, toCsv, sendCsv } from '../http.js';

export const TXN_SELECT = `
  SELECT t.id, t.brand, t.department, t.txn_type, t.txn_at, t.txn_date, t.account_code, t.wallet_account,
         t.system_amount, t.slip_amount, t.slip_info, t.slip_ref, t.clip_amount, t.amount, t.username, t.customer_name,
         t.channel, t.result, t.result_label, t.detail, t.extra, t.case_status, t.case_note, t.case_by,
         t.case_at, t.batch_id, t.source_key, t.side, a.status AS account_status,
         CASE WHEN t.slip_ref IS NULL THEN 0
              ELSE (SELECT COUNT(*) FROM transactions s WHERE s.slip_ref = t.slip_ref) END AS slip_ref_count
  FROM transactions t
  LEFT JOIN accounts a ON a.account_code = t.account_code`;

export function decorate(row) {
  if (!row) return row;
  return { ...row, extra: row.extra ? safeJson(row.extra) : null };
}
const safeJson = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

const SORTS = {
  txn_at: 't.txn_at',
  brand: 't.brand',
  amount: 't.amount',
  system_amount: 't.system_amount',
  clip_amount: 't.clip_amount',
  result: 't.result',
  case_status: 't.case_status',
};
const CASE_STATUSES = ['open', 'checking', 'resolved'];
const RESULTS = ['PENDING', 'MATCH', 'REVIEW', 'VIOLATION'];
// Exceptions = rows that need a person: REVIEW / VIOLATION. PENDING (รอตรวจคลิป) is not judged yet.
export const EXCEPTION_SQL = "t.result IN ('REVIEW','VIOLATION')";

/** Full filter set for the transaction list / export. */
export function buildTxnFilter(q) {
  const { where, params } = txnWhere(q);
  if (q.type) {
    where.push('t.txn_type = @type');
    params.type = String(q.type);
  }
  addIn(where, params, 't.result', listParam(q.result).filter((r) => RESULTS.includes(r)), 'res');
  if (q.exceptions === '1' || q.exceptions === 'true') where.push(EXCEPTION_SQL);
  addIn(where, params, 't.case_status', listParam(q.case).filter((c) => CASE_STATUSES.includes(c)), 'cs');
  if (q.account) {
    if (q.account === '__none__') where.push('t.account_code IS NULL');
    else {
      where.push('t.account_code = @account');
      params.account = String(q.account);
    }
  }
  if (q.slip_ref) {
    // every row claiming the same slip (fake-slip check)
    where.push('t.slip_ref = @slip_ref');
    params.slip_ref = String(q.slip_ref);
  }
  if (q.channel) {
    where.push('t.channel = @channel');
    params.channel = String(q.channel);
  }
  const search = String(q.q ?? '').trim();
  if (search) {
    params.q = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const cols = ['username', 'customer_name', 'account_code', 'wallet_account', 'detail', 'slip_info', 'slip_ref', 'channel', 'result_label'];
    const parts = cols.map((c) => `t.${c} LIKE @q ESCAPE '\\'`);
    const num = Number(search.replace(/,/g, ''));
    if (search && Number.isFinite(num)) {
      params.qnum = num;
      parts.push('t.system_amount = @qnum', 't.clip_amount = @qnum', 't.slip_amount = @qnum');
    }
    where.push(`(${parts.join(' OR ')})`);
  }
  return { where, params };
}

function orderBy(q) {
  const col = SORTS[q.sort] || 't.txn_at';
  const dir = String(q.dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  return `ORDER BY ${col} ${dir} NULLS LAST, t.txn_at ${dir}, t.id ${dir}`;
}

const CSV_COLUMNS = [
  { label: 'วันเวลาระบบ', key: 'txn_at' },
  { label: 'แบรนด์', key: 'brand' },
  { label: 'ฝ่าย', get: (r) => ({ deposit: 'ฝาก', withdraw: 'ถอน', marketing: 'การตลาด', other: 'อื่นๆ' })[r.department] },
  { label: 'รหัสบัญชี', key: 'account_code' },
  { label: 'บัญชี TrueMoney', key: 'wallet_account' },
  { label: 'ประเภท', key: 'txn_type' },
  { label: 'ยอดระบบ', key: 'system_amount' },
  { label: 'ยอดในสลิป Telegram', key: 'slip_amount' },
  { label: 'เวลาสลิป / บัญชีผู้โอน', key: 'slip_info' },
  { label: 'เลขอ้างอิงสลิป', key: 'slip_ref' },
  { label: 'ยอดในคลิป', key: 'clip_amount' },
  { label: 'Username', key: 'username' },
  { label: 'ชื่อลูกค้า / ผู้รับ', key: 'customer_name' },
  { label: 'ช่องทาง / คิว', key: 'channel' },
  { label: 'ผลตรวจ', key: 'result_label' },
  { label: 'รายละเอียด', key: 'detail' },
  { label: 'สถานะเคส', get: (r) => ({ open: 'รอดำเนินการ', checking: 'กำลังตรวจสอบ', resolved: 'ปิดเคสแล้ว' })[r.case_status] ?? '' },
  { label: 'บันทึกเคส', key: 'case_note' },
  { label: 'ผู้ปิด/อัปเดตเคส', key: 'case_by' },
  { label: 'สถานะบัญชีใน Mapping', key: 'account_status' },
];

export const transactionsRouter = Router();

transactionsRouter.get('/', (req, res) => {
  const q = req.query;
  const page = intParam(q.page, 1);
  const pageSize = intParam(q.pageSize, 50, { max: 500 });
  const { where, params } = buildTxnFilter(q);
  const w = whereSql(where);

  const summary = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(t.result = 'MATCH'), 0) AS match,
              COALESCE(SUM(t.result = 'REVIEW'), 0) AS review,
              COALESCE(SUM(t.result = 'VIOLATION'), 0) AS violation,
              COALESCE(SUM(t.result = 'PENDING'), 0) AS pending,
              COALESCE(SUM(t.system_amount), 0) AS systemAmount,
              COALESCE(SUM(t.clip_amount), 0) AS clipAmount
       FROM transactions t ${w}`,
    )
    .get(params);

  const rows = db
    .prepare(`${TXN_SELECT} ${w} ${orderBy(q)} LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: pageSize, offset: (page - 1) * pageSize })
    .map(decorate);

  // Facets ignore the narrowing filters so dropdowns keep all options for the brand/date/department slice.
  const base = txnWhere(q);
  const bw = whereSql(base.where);
  const facet = (col) =>
    db
      .prepare(
        `SELECT ${col} AS value, COUNT(*) AS count FROM transactions t ${bw}
         GROUP BY ${col} ORDER BY count DESC LIMIT 200`,
      )
      .all(base.params)
      .map((r) => ({ value: r.value ?? '__none__', count: r.count }));

  res.json({
    rows,
    total: summary.total,
    page,
    pageSize,
    summary,
    facets: { accounts: facet('t.account_code'), channels: facet('t.channel').filter((f) => f.value !== '__none__'), types: facet('t.txn_type') },
  });
});

transactionsRouter.get('/export', (req, res) => {
  const { where, params } = buildTxnFilter(req.query);
  const rows = db.prepare(`${TXN_SELECT} ${whereSql(where)} ${orderBy(req.query)} LIMIT 200000`).all(params);
  const q = req.query;
  const name = ['audit', q.department, q.brand, q.from, q.to].filter(Boolean).join('_');
  sendCsv(res, `${name || 'audit'}.csv`, toCsv(CSV_COLUMNS, rows));
});

function getTxn(id) {
  const row = db.prepare(`${TXN_SELECT} WHERE t.id = ?`).get(id);
  if (!row) throw new HttpError(404, 'ไม่พบรายการ');
  return decorate(row);
}

transactionsRouter.get('/:id', (req, res) => {
  res.json(getTxn(Number(req.params.id)));
});

function validateCase(body) {
  const status = body.case_status;
  if (status !== undefined && !CASE_STATUSES.includes(status)) throw new HttpError(400, 'สถานะเคสไม่ถูกต้อง');
  if (body.case_note != null && String(body.case_note).length > 2000) throw new HttpError(400, 'บันทึกยาวเกิน 2000 ตัวอักษร');
  return { status, note: body.case_note === undefined ? undefined : String(body.case_note ?? '').trim() || null };
}

transactionsRouter.patch('/:id', requireRole('auditor'), (req, res) => {
  const id = Number(req.params.id);
  const txn = getTxn(id);
  if (txn.result === 'MATCH') throw new HttpError(400, 'รายการ MATCH ไม่มีเคสให้อัปเดต');
  if (txn.result === 'PENDING') throw new HttpError(400, 'รายการนี้ยังรอตรวจคลิป — ยังไม่มีเคส');
  const { status, note } = validateCase(req.body || {});
  db.prepare(
    `UPDATE transactions SET
       case_status = COALESCE(@status, case_status),
       case_note = CASE WHEN @setNote THEN @note ELSE case_note END,
       case_by = @by, case_at = datetime('now','localtime'), updated_at = datetime('now','localtime')
     WHERE id = @id`,
  ).run({ id, status: status ?? null, setNote: note === undefined ? 0 : 1, note: note ?? null, by: req.user.username });
  logActivity(req.user.username, 'case.update', { id, brand: txn.brand, txn_at: txn.txn_at, status, note });
  res.json(getTxn(id));
});

transactionsRouter.post('/bulk-case', requireRole('auditor'), (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
  if (!ids.length) throw new HttpError(400, 'ไม่ได้เลือกรายการ');
  if (ids.length > 5000) throw new HttpError(400, 'เลือกได้ไม่เกิน 5000 รายการต่อครั้ง');
  const { status, note } = validateCase(req.body);
  if (!status) throw new HttpError(400, 'กรุณาเลือกสถานะเคส');
  const info = db
    .prepare(
      `UPDATE transactions SET case_status = @status,
         case_note = CASE WHEN @setNote THEN @note ELSE case_note END,
         case_by = @by, case_at = datetime('now','localtime'), updated_at = datetime('now','localtime')
       WHERE id IN (SELECT value FROM json_each(@ids)) AND result IN ('REVIEW','VIOLATION')`,
    )
    .run({ ids: JSON.stringify(ids), status, setNote: note === undefined ? 0 : 1, note: note ?? null, by: req.user.username });
  logActivity(req.user.username, 'case.bulk_update', { count: info.changes, status, note });
  res.json({ updated: info.changes });
});
