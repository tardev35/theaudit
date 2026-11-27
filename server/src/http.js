export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function dateParam(value, name) {
  if (value == null || value === '') return null;
  if (!DATE_RE.test(String(value))) throw new HttpError(400, `${name} ต้องอยู่ในรูปแบบ YYYY-MM-DD`);
  return String(value);
}

export function listParam(value) {
  if (value == null || value === '') return [];
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function intParam(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Shared WHERE builder for transaction queries. Only whitelisted filters, always parameterized. */
export function txnWhere(q, { dates = true } = {}) {
  const where = [];
  const params = {};
  if (q.brand) {
    where.push('t.brand = @brand');
    params.brand = String(q.brand);
  }
  if (dates) {
    const from = dateParam(q.from, 'from');
    const to = dateParam(q.to, 'to');
    if (from) {
      where.push('t.txn_date >= @from');
      params.from = from;
    }
    if (to) {
      where.push('t.txn_date <= @to');
      params.to = to;
    }
  }
  if (q.department) {
    where.push('t.department = @department');
    params.department = String(q.department);
  }
  if (q.side) {
    if (!['front', 'back'].includes(String(q.side))) throw new HttpError(400, 'side ต้องเป็น front หรือ back');
    where.push('t.side = @side');
    params.side = String(q.side);
  }
  return { where, params };
}

export function whereSql(where) {
  return where.length ? `WHERE ${where.join(' AND ')}` : '';
}

/** Add an IN (...) clause with numbered params. */
export function addIn(where, params, column, values, prefix) {
  if (!values.length) return;
  const names = values.map((v, i) => {
    params[`${prefix}${i}`] = v;
    return `@${prefix}${i}`;
  });
  where.push(`${column} IN (${names.join(', ')})`);
}

export function toCsv(columns, rows) {
  const esc = (v) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => esc(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','));
  return '﻿' + lines.join('\r\n');
}

export function sendCsv(res, filename, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(csv);
}

/** Shift a YYYY-MM-DD string by n days (pure date math, no timezone). */
export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export function todayLocal() {
  // Server is expected to run in Asia/Bangkok; format local date without UTC shift.
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
