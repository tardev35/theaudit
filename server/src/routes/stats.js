import { Router } from 'express';
import { db } from '../db.js';
import { txnWhere, whereSql, addDays, daysBetween, dateParam, todayLocal, toCsv, sendCsv, HttpError } from '../http.js';
import { TXN_SELECT, decorate } from './transactions.js';

const DEPARTMENTS = ['deposit', 'withdraw', 'marketing', 'other'];

// Aggregate expressions shared by dashboard and reports.
const AGG = `
  COUNT(*) AS total,
  COALESCE(SUM(t.result = 'MATCH'), 0) AS match,
  COALESCE(SUM(t.result = 'REVIEW'), 0) AS review,
  COALESCE(SUM(t.result = 'VIOLATION'), 0) AS violation,
  COALESCE(SUM(t.result = 'PENDING'), 0) AS pending,
  COALESCE(SUM(t.txn_type = 'ฝาก'), 0) AS depositCount,
  COALESCE(SUM(t.txn_type = 'ถอน'), 0) AS withdrawCount,
  COALESCE(SUM(t.txn_type = 'โอนทุน'), 0) AS capitalCount,
  COALESCE(SUM(CASE WHEN t.txn_type = 'ฝาก' THEN t.system_amount END), 0) AS depositAmount,
  COALESCE(SUM(CASE WHEN t.txn_type = 'ถอน' THEN t.system_amount END), 0) AS withdrawAmount,
  COALESCE(SUM(CASE WHEN t.txn_type = 'โอนทุน' THEN t.amount END), 0) AS capitalAmount,
  COALESCE(SUM(CASE WHEN t.result IN ('REVIEW','VIOLATION') THEN t.amount END), 0) AS exceptionAmount,
  COALESCE(SUM(t.case_status IN ('open','checking')), 0) AS openCases`;

function latestDate() {
  return db.prepare('SELECT MAX(txn_date) AS d FROM transactions').get().d;
}

/** Resolve from/to, defaulting to the newest day that has data. */
function resolveRange(q) {
  let from = dateParam(q.from, 'from');
  let to = dateParam(q.to, 'to');
  if (!from && !to) from = to = latestDate() || todayLocal();
  else if (!from) from = to;
  else if (!to) to = from;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) > 366) throw new HttpError(400, 'ช่วงวันที่ยาวเกิน 1 ปี');
  return { from, to };
}

export const statsRouter = Router();

statsRouter.get('/overview', (req, res) => {
  const { from, to } = resolveRange(req.query);
  const span = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(span - 1));
  const brand = req.query.brand || undefined;
  const side = req.query.side || undefined;

  const range = txnWhere({ brand, from, to, side });
  const w = whereSql(range.where);
  const totals = db.prepare(`SELECT ${AGG} FROM transactions t ${w}`).get(range.params);

  const prevQ = txnWhere({ brand, from: prevFrom, to: prevTo, side });
  const prev = db
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(result='MATCH'),0) AS match,
              COALESCE(SUM(result='REVIEW'),0) AS review, COALESCE(SUM(result='VIOLATION'),0) AS violation,
              COALESCE(SUM(result='PENDING'),0) AS pending
       FROM transactions t ${whereSql(prevQ.where)}`,
    )
    .get(prevQ.params);

  const deptRows = db
    .prepare(
      `SELECT t.department AS key, COUNT(*) AS total, SUM(t.result='MATCH') AS match,
              SUM(t.result='REVIEW') AS review, SUM(t.result='VIOLATION') AS violation, SUM(t.result='PENDING') AS pending
       FROM transactions t ${w} GROUP BY t.department`,
    )
    .all(range.params);
  const departments = DEPARTMENTS.map(
    (key) => deptRows.find((d) => d.key === key) || { key, total: 0, match: 0, review: 0, violation: 0, pending: 0 },
  );

  // Trend: the selected range when it is at least 7 days (max 62), otherwise the 7 days ending at `to`.
  const trendTo = to;
  const trendFrom = span >= 7 ? (span > 62 ? addDays(to, -61) : from) : addDays(to, -6);
  const tq = txnWhere({ brand, from: trendFrom, to: trendTo, side });
  const trendRows = db
    .prepare(
      `SELECT t.txn_date AS date, COUNT(*) AS total, SUM(t.result='MATCH') AS match,
              SUM(t.result='REVIEW') AS review, SUM(t.result='VIOLATION') AS violation, SUM(t.result='PENDING') AS pending
       FROM transactions t ${whereSql(tq.where)} GROUP BY t.txn_date`,
    )
    .all(tq.params);
  const byDate = new Map(trendRows.map((r) => [r.date, r]));
  const trend = [];
  for (let d = trendFrom; d <= trendTo; d = addDays(d, 1)) {
    trend.push(byDate.get(d) || { date: d, total: 0, match: 0, review: 0, violation: 0, pending: 0 });
  }

  const brands = db
    .prepare(
      `SELECT t.brand, COUNT(*) AS total, SUM(t.result='MATCH') AS match, SUM(t.result='REVIEW') AS review,
              SUM(t.result='VIOLATION') AS violation, SUM(t.result='PENDING') AS pending,
              SUM(t.txn_type='ฝาก') AS depositCount, SUM(t.txn_type='ถอน') AS withdrawCount,
              COALESCE(SUM(CASE WHEN t.txn_type='ฝาก' THEN t.system_amount END),0) AS depositAmount,
              COALESCE(SUM(CASE WHEN t.txn_type='ถอน' THEN t.system_amount END),0) AS withdrawAmount,
              MIN(t.txn_at) AS firstAt, MAX(t.txn_at) AS lastAt,
              COUNT(DISTINCT t.account_code) AS accounts
       FROM transactions t LEFT JOIN brands b ON b.code = t.brand
       ${w} GROUP BY t.brand ORDER BY COALESCE(b.sort, 999), t.brand`,
    )
    .all(range.params);

  const latestExceptions = db
    .prepare(`${TXN_SELECT} ${whereSql([...range.where, "t.result IN ('REVIEW','VIOLATION')"])} ORDER BY t.txn_at DESC, t.id DESC LIMIT 8`)
    .all(range.params)
    .map(decorate);

  res.json({ range: { from, to, prevFrom, prevTo }, totals, prev, departments, trend, brands, latestExceptions });
});

// ---------------------------------------------------------------- reports

export const reportsRouter = Router();

function maybeCsv(req, res, filename, columns, rows) {
  if (req.query.format === 'csv') return sendCsv(res, filename, toCsv(columns, rows));
  res.json({ rows });
}

const COUNT_COLUMNS = [
  { label: 'รายการทั้งหมด', key: 'total' },
  { label: 'MATCH', key: 'match' },
  { label: 'REVIEW', key: 'review' },
  { label: 'VIOLATION', key: 'violation' },
  { label: 'รอตรวจคลิป', key: 'pending' },
];

reportsRouter.get('/brands', (req, res) => {
  const { from, to } = resolveRange(req.query);
  const { where, params } = txnWhere({ from, to, department: req.query.department, side: req.query.side });
  const rows = db
    .prepare(
      `SELECT t.brand, ${AGG} FROM transactions t LEFT JOIN brands b ON b.code = t.brand
       ${whereSql(where)} GROUP BY t.brand ORDER BY COALESCE(b.sort, 999), t.brand`,
    )
    .all(params);
  maybeCsv(req, res, `report_brands_${from}_${to}.csv`, [
    { label: 'แบรนด์', key: 'brand' },
    ...COUNT_COLUMNS,
    { label: 'จำนวนฝาก', key: 'depositCount' },
    { label: 'ยอดฝาก', key: 'depositAmount' },
    { label: 'จำนวนถอน', key: 'withdrawCount' },
    { label: 'ยอดถอน', key: 'withdrawAmount' },
    { label: 'ยอดโอนทุน', key: 'capitalAmount' },
    { label: 'ยอดที่ต้องตรวจสอบ', key: 'exceptionAmount' },
    { label: 'เคสค้าง', key: 'openCases' },
  ], rows);
});

reportsRouter.get('/daily', (req, res) => {
  const { from, to } = resolveRange(req.query);
  const { where, params } = txnWhere({ brand: req.query.brand, from, to, department: req.query.department, side: req.query.side });
  const rows = db
    .prepare(
      `SELECT t.txn_date AS date, COUNT(*) AS total, SUM(t.result='MATCH') AS match,
              SUM(t.result='REVIEW') AS review, SUM(t.result='VIOLATION') AS violation, SUM(t.result='PENDING') AS pending,
              COALESCE(SUM(CASE WHEN t.txn_type='ฝาก' THEN t.system_amount END),0) AS depositAmount,
              COALESCE(SUM(CASE WHEN t.txn_type='ถอน' THEN t.system_amount END),0) AS withdrawAmount
       FROM transactions t ${whereSql(where)} GROUP BY t.txn_date ORDER BY t.txn_date`,
    )
    .all(params);
  maybeCsv(req, res, `report_daily_${req.query.brand || 'all'}_${from}_${to}.csv`, [
    { label: 'วันที่', key: 'date' },
    ...COUNT_COLUMNS,
    { label: 'ยอดฝาก', key: 'depositAmount' },
    { label: 'ยอดถอน', key: 'withdrawAmount' },
  ], rows);
});

reportsRouter.get('/accounts', (req, res) => {
  const { from, to } = resolveRange(req.query);
  const { where, params } = txnWhere({ brand: req.query.brand, from, to, department: req.query.department, side: req.query.side });
  const rows = db
    .prepare(
      `SELECT t.account_code, MAX(t.wallet_account) AS wallet_account, GROUP_CONCAT(DISTINCT t.brand) AS brand,
              COUNT(*) AS total,
              SUM(t.txn_type='ฝาก') AS depositCount,
              COALESCE(SUM(CASE WHEN t.txn_type='ฝาก' THEN t.system_amount END),0) AS depositAmount,
              SUM(t.txn_type='ถอน') AS withdrawCount,
              COALESCE(SUM(CASE WHEN t.txn_type='ถอน' THEN t.system_amount END),0) AS withdrawAmount,
              SUM(t.result='MATCH') AS match, SUM(t.result='REVIEW') AS review, SUM(t.result='VIOLATION') AS violation, SUM(t.result='PENDING') AS pending,
              a.status AS mappingStatus, a.brand AS mappingBrand
       FROM transactions t LEFT JOIN accounts a ON a.account_code = t.account_code
       ${whereSql(where)} GROUP BY t.account_code ORDER BY total DESC`,
    )
    .all(params);
  maybeCsv(req, res, `report_accounts_${req.query.brand || 'all'}_${from}_${to}.csv`, [
    { label: 'รหัสบัญชี', get: (r) => r.account_code ?? '(ไม่ระบุบัญชี)' },
    { label: 'บัญชี TrueMoney', key: 'wallet_account' },
    { label: 'แบรนด์', key: 'brand' },
    ...COUNT_COLUMNS,
    { label: 'จำนวนฝาก', key: 'depositCount' },
    { label: 'ยอดฝาก', key: 'depositAmount' },
    { label: 'จำนวนถอน', key: 'withdrawCount' },
    { label: 'ยอดถอน', key: 'withdrawAmount' },
    { label: 'สถานะใน Mapping', key: 'mappingStatus' },
    { label: 'แบรนด์ใน Mapping', key: 'mappingBrand' },
  ], rows);
});

export { latestDate };
