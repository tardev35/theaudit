// Import pipeline: workbook / table -> normalized records -> upsert into SQLite.
import * as XLSX from 'xlsx';
import { db, brandResolver, logActivity, setSetting, getSetting, SIDES, normalizeTxnType } from './db.js';
import { normalizeTable, normHeader, mapHeaders, parseTitle, rowKeyBase, rowKey, ROW_KEY_VERSION } from './normalize.js';
import { HttpError } from './http.js';

// "SF 21-11", "TDD 21-11", "KB 2-12"
const BRAND_TAB = /^\s*([A-Za-z]{1,6})\s+(\d{1,2})-(\d{1,2})\s*$/;
const SAMPLE_SIZE = 20;

const upsertSql = db.prepare(`
INSERT INTO transactions (
  row_key, batch_id, source_key, brand, department, txn_type, txn_at, txn_date,
  account_code, wallet_account, system_amount, slip_amount, slip_info, slip_ref, clip_amount, amount,
  username, customer_name, channel, result, result_label, detail, extra, side, case_status
) VALUES (
  @row_key, @batch_id, @source_key, @brand, @department, @txn_type, @txn_at, @txn_date,
  @account_code, @wallet_account, @system_amount, @slip_amount, @slip_info, @slip_ref, @clip_amount, @amount,
  @username, @customer_name, @channel, @result, @result_label, @detail, @extra, @side,
  CASE WHEN @result IN ('MATCH', 'PENDING') THEN NULL ELSE 'open' END
)
ON CONFLICT(row_key) DO UPDATE SET
  batch_id = excluded.batch_id,
  source_key = COALESCE(excluded.source_key, transactions.source_key),
  department = excluded.department,
  side = excluded.side,
  -- fields auditors fill in / correct while re-auditing (not part of row_key)
  account_code = excluded.account_code,
  wallet_account = excluded.wallet_account,
  slip_amount = excluded.slip_amount,
  slip_info = excluded.slip_info,
  slip_ref = excluded.slip_ref,
  clip_amount = excluded.clip_amount,
  amount = excluded.amount,
  customer_name = excluded.customer_name,
  -- A final verdict never falls back to PENDING (e.g. the daytime batch re-sent after the shift-end video check):
  -- keep result / label / detail / case as they are; slip and clip fields above still update.
  result = CASE WHEN excluded.result = 'PENDING' AND transactions.result <> 'PENDING' THEN transactions.result ELSE excluded.result END,
  result_label = CASE WHEN excluded.result = 'PENDING' AND transactions.result <> 'PENDING' THEN transactions.result_label ELSE excluded.result_label END,
  detail = CASE WHEN excluded.result = 'PENDING' AND transactions.result <> 'PENDING' THEN transactions.detail ELSE excluded.detail END,
  extra = excluded.extra,
  -- keep the auditor's case work; open a case only when a row becomes REVIEW / VIOLATION
  case_status = CASE
    WHEN excluded.result = 'PENDING' AND transactions.result <> 'PENDING' THEN transactions.case_status
    WHEN excluded.result IN ('MATCH', 'PENDING') THEN NULL
    WHEN transactions.case_status IS NULL THEN 'open'
    ELSE transactions.case_status END,
  updated_at = datetime('now','localtime')
`);
const CHANGE_FIELDS = [
  'department', 'account_code', 'wallet_account', 'slip_amount', 'slip_info', 'clip_amount', 'amount',
  'customer_name', 'result', 'result_label', 'detail', 'extra', 'side', 'slip_ref',
];
const existingSql = db.prepare(`SELECT ${CHANGE_FIELDS.join(', ')} FROM transactions WHERE row_key = ?`);

/**
 * Recompute stored row_keys when the key definition (normalize.rowKeyBase) changes, so existing rows
 * — and the case work attached to them — keep matching the sheet. Runs once per ROW_KEY_VERSION.
 */
export function migrateRowKeys() {
  if (getSetting('row_key_version') === ROW_KEY_VERSION) return;
  const rows = db
    .prepare(
      `SELECT id, brand, txn_at, txn_type, system_amount, username, channel, clip_amount, slip_amount, account_code
       FROM transactions ORDER BY id`,
    )
    .all();
  db.transaction(() => {
    const seen = new Map();
    const tmp = db.prepare("UPDATE transactions SET row_key = 'migrating:' || id WHERE id = ?");
    const set = db.prepare('UPDATE transactions SET row_key = ? WHERE id = ?');
    for (const r of rows) tmp.run(r.id);
    for (const r of rows) {
      const base = rowKeyBase(r);
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      set.run(rowKey(base, n), r.id);
    }
    setSetting('row_key_version', ROW_KEY_VERSION);
  })();
  if (rows.length) console.log(`[db] row_key v${ROW_KEY_VERSION}: re-keyed ${rows.length} rows`);
}

function countResults(records) {
  const counts = { pending: 0, match: 0, review: 0, violation: 0 };
  for (const r of records) counts[r.result.toLowerCase()]++;
  return counts;
}

function emptySheetResult(name, kind) {
  return {
    name, kind, brand: null, date: null, shift: null, title: null, rows: 0,
    counts: { pending: 0, match: 0, review: 0, violation: 0 },
    inserted: 0, updated: 0, unchanged: 0, removed: 0, errors: [], warnings: [], sample: [], batchId: null,
  };
}

/**
 * Import one table of transactions (one sheet tab, one CSV, one paste, one API call).
 * opts: { name, source, defaultBrand?, date?, shift?, title?, dryRun, actor, resolveBrand,
 *         replaceScope: false | true (derive 'BRAND|DATE') | string (explicit key) }
 */
function importTransactionsTable(table, opts) {
  const out = emptySheetResult(opts.name, 'transactions');
  const norm = normalizeTable(table, {
    date: opts.date,
    defaultBrand: opts.defaultBrand,
    resolveBrand: opts.resolveBrand,
    headerRow: opts.headerRow,
  });
  out.errors = norm.errors;
  out.warnings = norm.warnings.slice(0, 50);
  if (norm.warnings.length > 50) out.warnings.push(`… และอีก ${norm.warnings.length - 50} รายการ`);
  out.title = opts.title || norm.titleInfo.title || null;
  out.shift = opts.shift || norm.titleInfo.shift || null;
  const recs = norm.records;
  const side = opts.side || 'front'; // everything imported so far is TrueWallet หน้าบ้าน
  for (const r of recs) r.side = side;
  out.rows = recs.length;
  out.counts = countResults(recs);

  const brands = [...new Set(recs.map((r) => r.brand))];
  const dates = [...new Set(recs.map((r) => r.txn_date))].sort();
  out.brand = brands.length === 1 ? brands[0] : brands.join(',') || null;
  out.date = opts.date || norm.titleInfo.date || dates[0] || null;

  // A brand-day is a replace scope: rows that disappeared from the source get removed on re-sync.
  const sourceKey =
    typeof opts.replaceScope === 'string'
      ? opts.replaceScope
      : opts.replaceScope && brands.length === 1 && out.date
        ? `${brands[0]}|${out.date}`
        : null;
  // If some rows could not be read, we cannot tell "removed from the source" from "unreadable",
  // so keep everything that is stored and only upsert the readable rows.
  const allowRemoval = !!sourceKey && norm.errors.length === 0;
  if (sourceKey && !allowRemoval) {
    out.warnings.unshift('มีแถวที่อ่านไม่ได้ จึงยังไม่ลบแถวเดิมที่ไม่อยู่ในข้อมูลชุดนี้ — แก้แถวที่ผิดแล้วส่ง/ซิงก์ใหม่');
  }

  if (opts.dryRun) {
    out.sample = recs.slice(0, SAMPLE_SIZE).map(({ row_key, ...r }) => ({
      ...r,
      extra: r.extra ? JSON.parse(r.extra) : null,
    }));
    return out;
  }
  if (!recs.length) return out;

  db.transaction(() => {
    // Diff first: an unchanged re-sync (e.g. auto-sync every few minutes) writes nothing and creates no batch.
    const changed = [];
    let keptFinal = 0;
    for (const rec of recs) {
      const before = existingSql.get(rec.row_key);
      // Mirrors the upsert: PENDING never overwrites a final verdict, so compare against what will really be stored.
      const keep = before && rec.result === 'PENDING' && before.result !== 'PENDING';
      if (keep) keptFinal++;
      const eff = keep ? { ...rec, result: before.result, result_label: before.result_label, detail: before.detail } : rec;
      if (!before) {
        out.inserted++;
        changed.push(rec);
      } else if (CHANGE_FIELDS.some((f) => (before[f] ?? null) !== (eff[f] ?? null))) {
        out.updated++;
        changed.push(rec);
      } else out.unchanged++;
    }
    if (keptFinal) {
      out.warnings.unshift(`${keptFinal} แถวมีผลตรวจสุดท้ายแล้ว — ระบบคงผลเดิมไว้ ไม่ย้อนกลับเป็น "รอตรวจคลิป"`);
    }
    let stale = [];
    if (allowRemoval) {
      const keep = new Set(recs.map((r) => r.row_key));
      stale = db
        .prepare('SELECT id, row_key FROM transactions WHERE source_key = ?')
        .all(sourceKey)
        .filter((r) => !keep.has(r.row_key));
      out.removed = stale.length;
    }
    if (!changed.length && !stale.length) return;

    const batch = db
      .prepare(
        `INSERT INTO import_batches (source, source_name, source_key, brand, audit_date, shift, title, row_count,
                                     inserted, updated, removed, errors, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        opts.source, opts.name, sourceKey, out.brand, out.date, out.shift, out.title, recs.length,
        out.inserted, out.updated, out.removed, JSON.stringify(out.errors), opts.actor,
      );
    out.batchId = Number(batch.lastInsertRowid);
    // Every row of the tab is attributed to the newest batch that changed it, so deleting that batch
    // removes the brand-day as a whole.
    for (const rec of recs) upsertSql.run({ ...rec, batch_id: out.batchId, source_key: sourceKey });
    const del = db.prepare('DELETE FROM transactions WHERE id = ?');
    for (const r of stale) del.run(r.id);
  })();
  return out;
}

/** "Master Mapping" tab: brand ↔ TrueMoney account whitelist. */
function importAccounts(table, { name, dryRun }) {
  const out = emptySheetResult(name, 'accounts');
  const hIdx = table.findIndex((r) => (r || []).some((c) => normHeader(c) === 'รหัสบัญชี'));
  if (hIdx < 0) {
    out.kind = 'skipped';
    out.errors.push('ไม่พบหัวคอลัมน์ "รหัสบัญชี"');
    return out;
  }
  const header = table[hIdx].map(normHeader);
  const col = (n) => header.indexOf(n); // first occurrence = the mapping table (left block)
  const c = {
    brand: col('แบรนด์'), code: col('รหัสบัญชี'), wallet: col('บัญชีtruemoney'),
    owner: col('เจ้าของบัญชี'), status: col('สถานะ'), note: col('หมายเหตุ'), txnType: col('ประเภท'),
  };
  const rows = [];
  for (const r of table.slice(hIdx + 1)) {
    const code = String(r?.[c.code] ?? '').trim();
    if (!code) continue;
    const get = (i) => (i >= 0 ? String(r[i] ?? '').trim() || null : null);
    let txn_type;
    try {
      txn_type = normalizeTxnType(get(c.txnType));
    } catch (e) {
      out.errors.push(`${code}: ${e.message}`);
      txn_type = null;
    }
    rows.push({
      account_code: code, brand: get(c.brand), wallet: get(c.wallet),
      owner: get(c.owner), status: get(c.status), note: get(c.note), txn_type,
    });
  }
  return saveAccounts(rows, { out, dryRun, replace: false });
}

/** "WE" -> "WP", "SM / WE" -> "SM / WP"; unknown codes are kept as written (upper-cased). */
export function canonicalBrandText(text, resolveBrand = brandResolver()) {
  return text
    ? String(text).split(/\s*[/,]\s*/).filter(Boolean).map((b) => resolveBrand(b) || b.trim().toUpperCase()).join(' / ')
    : null;
}

export const cleanText = (v) => (v == null ? null : String(v).trim() || null);

/** "1234" -> "*1234"; keeps "*1234" and anything non-numeric as written. */
export function normalizeWallet(v) {
  const s = cleanText(v);
  return s && /^\d{3,6}$/.test(s) ? `*${s}` : s;
}

/** Nickname from an account code like "TW-ยี่-สมหญิง-1234" ("รอระบุ" = not known yet). */
export function nicknameFromAccountCode(code) {
  const parts = String(code || '').split('-');
  const nick = parts.length >= 3 ? parts[1].trim() : '';
  return nick && nick !== 'รอระบุ' ? nick : null;
}

/** Upsert accounts (Master Mapping). replace=true also deletes accounts not in the list. */
function saveAccounts(input, { out, dryRun, replace }) {
  const resolveBrand = brandResolver();
  const rows = input.map((a) => ({
    account_code: String(a.account_code).trim(),
    brand: canonicalBrandText(cleanText(a.brand), resolveBrand) || '-',
    wallet: normalizeWallet(a.wallet), owner: cleanText(a.owner), status: cleanText(a.status), note: cleanText(a.note),
    nickname: cleanText(a.nickname) ?? nicknameFromAccountCode(a.account_code),
    side: SIDES.includes(a.side) ? a.side : null, // null = keep what is stored (sheets don't carry it)
    txn_type: normalizeTxnType(a.txn_type), // null = keep what is stored
  }));
  out.rows = rows.length;
  if (dryRun) {
    out.sample = rows.slice(0, SAMPLE_SIZE);
    return out;
  }
  db.transaction(() => {
    const up = db.prepare(`
      INSERT INTO accounts (account_code, brand, wallet, owner, status, note, nickname, side, txn_type, updated_at)
      VALUES (@account_code, @brand, @wallet, @owner, @status, @note, @nickname, COALESCE(@side, 'front'), @txn_type, datetime('now','localtime'))
      ON CONFLICT(account_code) DO UPDATE SET brand = excluded.brand, wallet = excluded.wallet,
        owner = excluded.owner, status = excluded.status, note = excluded.note,
        nickname = COALESCE(excluded.nickname, accounts.nickname),
        side = CASE WHEN @side IS NULL THEN accounts.side ELSE excluded.side END,
        txn_type = COALESCE(excluded.txn_type, accounts.txn_type),
        updated_at = excluded.updated_at`);
    const exists = db.prepare('SELECT 1 FROM accounts WHERE account_code = ?');
    for (const row of rows) {
      const existed = exists.get(row.account_code);
      up.run(row);
      existed ? out.updated++ : out.inserted++;
    }
    if (replace) {
      const keep = new Set(rows.map((r) => r.account_code));
      const del = db.prepare('DELETE FROM accounts WHERE id = ?');
      for (const a of db.prepare('SELECT id, account_code FROM accounts').all()) {
        if (!keep.has(a.account_code)) {
          del.run(a.id);
          out.removed++;
        }
      }
    }
  })();
  return out;
}

/** "Rule Setting" tab: the rule table (กฎ / เงื่อนไข / ผลตรวจ) up to the next section. */
function importRules(table, { name, dryRun }) {
  const out = emptySheetResult(name, 'rules');
  const hIdx = table.findIndex((r) => normHeader(r?.[0]) === 'กฎ');
  if (hIdx < 0) {
    out.kind = 'skipped';
    out.errors.push('ไม่พบหัวคอลัมน์ "กฎ"');
    return out;
  }
  const rules = [];
  for (const r of table.slice(hIdx + 1)) {
    const nameCell = String(r?.[0] ?? '').trim();
    const cond = String(r?.[1] ?? '').trim();
    const result = String(r?.[2] ?? '').trim();
    if (!nameCell && !cond) {
      if (rules.length) break;
      continue;
    }
    if (!cond && !result) break; // next section title, e.g. "Whitelist ปลายทางโอนทุน"
    rules.push({ name: nameCell, condition: cond, result });
  }
  return saveRules(rules, { out, dryRun });
}

/** Replace the whole rule list. */
function saveRules(input, { out, dryRun }) {
  const rules = input.map((r, i) => ({
    sort: i + 1,
    name: String(r.name ?? '').trim(),
    condition: String(r.condition ?? '').trim() || null,
    result: String(r.result ?? '').trim() || null,
  }));
  out.rows = rules.length;
  if (dryRun) {
    out.sample = rules;
    return out;
  }
  db.transaction(() => {
    out.removed = db.prepare('DELETE FROM rules').run().changes;
    const ins = db.prepare('INSERT INTO rules (sort, name, condition, result) VALUES (@sort, @name, @condition, @result)');
    rules.forEach((r) => ins.run(r));
  })();
  out.inserted = rules.length;
  return out;
}

// ---------------------------------------------------------------- Audit API (direct writes, no sheet)

const API_MAX_ROWS = 20000;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

/**
 * POST /api/audit/results — the audit team (Claude) writes one brand-day (optionally one shift) directly.
 * mode 'upsert' (default) adds/updates rows; mode 'replace' = the payload is the complete brand-day(-shift),
 * so stored rows of that scope that are not in the payload are removed (same semantics as a sheet tab).
 */
/** Compact form: column names once + rows as arrays (far fewer tokens for Claude to write than objects). */
function expandCompactRows(b) {
  if (b.columns === undefined) return;
  if (!Array.isArray(b.columns) || !b.columns.length || b.columns.some((c) => typeof c !== 'string')) {
    throw new HttpError(400, 'columns ต้องเป็น array ของชื่อคอลัมน์ (ข้อความ)');
  }
  if (!Array.isArray(b.rows)) throw new HttpError(400, 'rows ต้องเป็น array');
  b.rows = b.rows.map((row, i) => {
    if (!Array.isArray(row)) throw new HttpError(400, `rows[${i}] ต้องเป็น array เมื่อส่ง columns`);
    if (row.length > b.columns.length) throw new HttpError(400, `rows[${i}] มี ${row.length} ช่อง แต่ columns มี ${b.columns.length}`);
    return Object.fromEntries(b.columns.map((c, j) => [c, row[j] ?? null]));
  });
}

function sideParam(value) {
  const side = value ?? 'front';
  if (!SIDES.includes(side)) throw new HttpError(400, 'side ต้องเป็น "front" (หน้าบ้าน) หรือ "back" (หลังบ้าน)');
  return side;
}

export function importAuditResults(body, { actor, source = 'api' }) {
  const b = { ...(body || {}) };
  expandCompactRows(b);
  const side = sideParam(b.side);
  const resolveBrand = brandResolver();
  const brand = resolveBrand(b.brand);
  if (!brand) throw new HttpError(400, `ไม่รู้จักแบรนด์ "${b.brand ?? ''}" — ใช้รหัสแบรนด์ เช่น SF, TD หรือ alias ที่ตั้งไว้`);
  if (!isDate(b.date)) throw new HttpError(400, 'date ต้องเป็นรูปแบบ YYYY-MM-DD (วันที่ของงานตรวจ)');
  const mode = b.mode ?? 'upsert';
  if (!['upsert', 'replace'].includes(mode)) throw new HttpError(400, 'mode ต้องเป็น "upsert" หรือ "replace"');
  if (!Array.isArray(b.rows) || !b.rows.length) throw new HttpError(400, 'rows ต้องเป็น array ที่มีอย่างน้อย 1 แถว');
  if (b.rows.length > API_MAX_ROWS) throw new HttpError(400, `ส่งได้ไม่เกิน ${API_MAX_ROWS} แถวต่อครั้ง`);
  const shift = b.shift ? String(b.shift).trim().slice(0, 50) : null;

  // A row may carry its own brand; in one call every row must belong to the requested brand.
  b.rows.forEach((row, i) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new HttpError(400, `rows[${i}] ต้องเป็น object`);
    const own = row.brand ?? row['แบรนด์'];
    if (own != null && own !== '' && resolveBrand(own) !== brand) {
      throw new HttpError(400, `rows[${i}].brand = "${own}" ไม่ตรงกับ brand ของคำขอ (${brand}) — ส่งแยกทีละแบรนด์`);
    }
  });

  // หน้าบ้าน keeps the original 'BRAND|DATE[|SHIFT]' key so existing replace scopes stay valid.
  const scope = mode === 'replace' ? [side === 'back' ? 'back' : null, brand, b.date, shift].filter(Boolean).join('|') : false;
  const res = importTransactionsTable(rowsToTable(b.rows), {
    name: String(b.sourceName || `${source === 'engine' ? 'ตรวจอัตโนมัติ' : 'API'} ${brand} ${b.date}${shift ? ` ${shift}` : ''}`).slice(0, 200),
    source,
    side,
    defaultBrand: brand,
    date: b.date,
    shift,
    title: b.title ? String(b.title).slice(0, 300) : null,
    dryRun: b.dryRun === true,
    actor,
    resolveBrand,
    replaceScope: scope,
    headerRow: 0,
  });
  const result = summarize([res], b.dryRun === true);
  if (!result.dryRun) logActivity(actor, 'import', { source, brand, date: b.date, shift, mode, ...result.totals });
  return result;
}

/**
 * POST /api/audit/pedpro — Claude in Chrome posts one wallet-day of PEDPRO's รายงานการเงิน (inflow + outflow),
 * replacing what was stored for that (brand, date, wallet). `totals` (from the page footer) must match the rows.
 */
export function importPedproApi(body, { actor }) {
  const b = body || {};
  const resolveBrand = brandResolver();
  const brand = resolveBrand(b.brand);
  if (!brand) throw new HttpError(400, `ไม่รู้จักแบรนด์ "${b.brand ?? ''}"`);
  if (!isDate(b.date)) throw new HttpError(400, 'date ต้องเป็นรูปแบบ YYYY-MM-DD');
  const wallet = String(b.wallet ?? '').replace(/\D/g, '').slice(-4);
  if (wallet.length !== 4) throw new HttpError(400, 'wallet ต้องมีเลขวอลเล็ทอย่างน้อย 4 ตัวท้าย เช่น "7351" หรือ "0958597351"');
  const parseRows = (list, dir) => {
    if (list == null) return [];
    if (!Array.isArray(list)) throw new HttpError(400, `${dir === 'in' ? 'inflow' : 'outflow'} ต้องเป็น array`);
    return list.map((row, i) => {
      const r = Array.isArray(row) ? { t: row[0], username: row[1], amount: row[2], acct: row[3] } : row || {};
      const tm = String(r.t ?? r.time ?? '').match(/(\d{1,2}):(\d{2})/);
      if (!tm) throw new HttpError(400, `${dir}[${i}]: เวลาไม่ถูกต้อง (ต้องมี HH:MM)`);
      const amount = Number(String(r.amount ?? '').replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, `${dir}[${i}]: ยอดไม่ถูกต้อง`);
      const username = cleanText(r.username ?? r.user);
      let acct = cleanText(r.acct ?? r.customer_acct ?? r.account);
      if (acct === '=' || acct === '') acct = username;
      if (acct) acct = acct.replace(/^TRUEW\s*/i, '').replace(/\s*\n.*$/s, '').trim();
      return { dir, t: `${tm[1].padStart(2, '0')}:${tm[2]}`, username, amount, acct: acct || null, note: cleanText(r.note) };
    });
  };
  const rows = [...parseRows(b.inflow, 'in'), ...parseRows(b.outflow, 'out')];
  if (!rows.length) throw new HttpError(400, 'ต้องมี inflow หรือ outflow อย่างน้อย 1 แถว');
  const tot = b.totals || {};
  const sum = (dir) => Math.round(rows.filter((r) => r.dir === dir).reduce((s, r) => s + r.amount, 0) * 100) / 100;
  const cnt = (dir) => rows.filter((r) => r.dir === dir).length;
  const check = (key, got, label) => {
    if (tot[key] == null) return;
    const want = Number(String(tot[key]).replace(/[^0-9.]/g, ''));
    if (Number.isFinite(want) && Math.abs(want - got) > 0.005) throw new HttpError(400, `${label} ไม่ตรง: หน้าเว็บบอก ${want} แต่ส่งมา ${got} — เก็บให้ครบทุกหน้าแล้วส่งใหม่`);
  };
  check('inCount', cnt('in'), 'จำนวนเงินเข้า'); check('inSum', sum('in'), 'ยอดรวมเงินเข้า');
  check('outCount', cnt('out'), 'จำนวนเงินออก'); check('outSum', sum('out'), 'ยอดรวมเงินออก');
  const dirs = [...new Set(rows.map((r) => r.dir))];
  db.transaction(() => {
    for (const d of dirs) db.prepare('DELETE FROM pedpro_rows WHERE brand = ? AND pedpro_date = ? AND wallet = ? AND dir = ?').run(brand, b.date, wallet, d);
    const ins = db.prepare('INSERT INTO pedpro_rows (brand, pedpro_date, wallet, dir, t, username, amount, customer_acct, note, actor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const r of rows) ins.run(brand, b.date, wallet, r.dir, r.t, r.username, r.amount, r.acct, r.note, actor);
  })();
  // withdrawals whose "บัญชีลูกค้า" is just the (non-phone) username cannot be matched to a slip by number — tell the sender
  const noAcct = rows.filter((r) => r.dir === 'out' && (!r.acct || r.acct === r.username) && !/^\d{9,12}$/.test(r.username || '')).length;
  const warnings = noAcct ? [`${noAcct} รายการถอนไม่มีเลขบัญชีลูกค้า (ได้แต่ username) — คัดลอกให้ติดคอลัมน์ "บัญชีลูกค้า" ด้วย ไม่งั้นระบบจับคู่สลิปด้วยเบอร์ไม่ได้`] : [];
  logActivity(actor, 'pedpro.import', { brand, date: b.date, wallet, in: cnt('in'), out: cnt('out'), inSum: sum('in'), outSum: sum('out'), noAcct });
  return { brand, date: b.date, wallet, in: { count: cnt('in'), sum: sum('in') }, out: { count: cnt('out'), sum: sum('out') }, noAcct, warnings };
}

/** PUT /api/audit/accounts — Master Mapping (whitelist). mode 'replace' removes accounts not listed. */
export function importAccountsApi(body, { actor }) {
  const b = body || {};
  if (!Array.isArray(b.accounts) || !b.accounts.length) throw new HttpError(400, 'accounts ต้องเป็น array ที่มีอย่างน้อย 1 รายการ');
  const mode = b.mode ?? 'upsert';
  if (!['upsert', 'replace'].includes(mode)) throw new HttpError(400, 'mode ต้องเป็น "upsert" หรือ "replace"');
  b.accounts.forEach((a, i) => {
    if (!a || !String(a.account_code ?? '').trim()) throw new HttpError(400, `accounts[${i}].account_code ห้ามว่าง`);
  });
  const out = saveAccounts(b.accounts, { out: emptySheetResult('API accounts', 'accounts'), dryRun: b.dryRun === true, replace: mode === 'replace' });
  if (b.dryRun !== true) logActivity(actor, 'accounts.update', { mode, rows: out.rows, inserted: out.inserted, updated: out.updated, removed: out.removed });
  return summarize([out], b.dryRun === true, 'accounts');
}

/** PUT /api/audit/rules — replaces the rule list. */
export function importRulesApi(body, { actor }) {
  const b = body || {};
  if (!Array.isArray(b.rules) || !b.rules.length) throw new HttpError(400, 'rules ต้องเป็น array ที่มีอย่างน้อย 1 รายการ');
  b.rules.forEach((r, i) => {
    if (!r || !String(r.name ?? '').trim()) throw new HttpError(400, `rules[${i}].name ห้ามว่าง`);
  });
  const out = saveRules(b.rules, { out: emptySheetResult('API rules', 'rules'), dryRun: b.dryRun === true });
  if (b.dryRun !== true) logActivity(actor, 'rules.update', { rows: out.rows });
  return summarize([out], b.dryRun === true, 'rules');
}

// ---------------------------------------------------------------- ทะเบียนบัญชี (daily roster)

const ROSTER_ALIASES = {
  brand: ['แบรนด์', 'brand'],
  nickname: ['ชื่อเล่น', 'nickname'],
  full_name: ['ชื่อนามสกุล', 'ชื่อสกุล', 'fullname', 'พนักงาน', 'ชื่อ', 'name'],
  account_code: ['รหัสบัญชี', 'accountcode'],
  wallet: ['wallet4ตัวท้าย', 'wallet', 'บัญชีtruemoney', 'เลขบัญชี'],
  statement: ['statementที่ส่ง', 'statement'],
  check_status: ['สถานะตรวจ', 'checkstatus', 'สถานะ'],
  note: ['หมายเหตุ', 'note'],
};
export const ROSTER_FIELDS = Object.keys(ROSTER_ALIASES);
const ROSTER_INDEX = Object.entries(ROSTER_ALIASES).flatMap(([field, aliases]) =>
  aliases.map((a) => ({ field, alias: normHeader(a) })),
);

/** Header text (Thai sheet header or field name) -> roster field, exact match first, then longest prefix. */
function rosterFieldOf(header) {
  const h = normHeader(header);
  if (!h) return null;
  const exact = ROSTER_INDEX.find((a) => a.alias === h);
  if (exact) return exact.field;
  const prefix = ROSTER_INDEX.filter((a) => h.startsWith(a.alias)).sort((x, y) => y.alias.length - x.alias.length)[0];
  return prefix?.field ?? null;
}

/** Objects keyed by any header spelling -> validated roster rows. */
function normalizeRosterObjects(objects, resolveBrand) {
  const rows = [];
  const errors = [];
  objects.forEach((obj, i) => {
    const r = {};
    for (const [k, v] of Object.entries(obj || {})) {
      const f = rosterFieldOf(k);
      if (f && (r[f] == null || r[f] === '')) r[f] = v;
    }
    const filled = ROSTER_FIELDS.some((f) => cleanText(r[f]));
    if (!filled) return;
    const brand = resolveBrand(r.brand);
    if (!brand) {
      errors.push(`แถว ${i + 1}: แบรนด์ "${cleanText(r.brand) ?? ''}" ไม่อยู่ในรายการ`);
      return;
    }
    rows.push({
      brand,
      nickname: cleanText(r.nickname),
      full_name: cleanText(r.full_name),
      account_code: cleanText(r.account_code),
      wallet: normalizeWallet(r.wallet),
      statement: cleanText(r.statement),
      check_status: cleanText(r.check_status),
      note: cleanText(r.note),
    });
  });
  return { rows, errors };
}

const rosterKey = (r) => `${r.brand}|${(r.account_code || r.nickname || r.full_name || '').toLowerCase()}`;
const ROSTER_CHANGE = ['nickname', 'full_name', 'account_code', 'wallet', 'statement', 'check_status', 'note', 'shift'];

/**
 * Save one day's roster from an import source ('sheet' | 'api').
 * Manual rows are never touched: an incoming row whose brand + account matches a manual row is skipped.
 * mode 'replace' also removes this source's rows for the day that are not in the payload.
 */
function saveRoster(rows, { date, shift, side, source, mode, dryRun, actor }) {
  const out = { inserted: 0, updated: 0, unchanged: 0, removed: 0, keptManual: 0 };
  db.transaction(() => {
    const existing = db
      .prepare('SELECT * FROM roster WHERE roster_date = ? AND side = ?')
      .all(date, side);
    const manual = new Set(existing.filter((r) => r.source === 'manual').map(rosterKey));
    const mine = new Map(existing.filter((r) => r.source === source).map((r) => [rosterKey(r), r]));
    const seen = new Set();
    const ins = db.prepare(`
      INSERT INTO roster (roster_date, shift, side, brand, nickname, full_name, account_code, wallet, statement, check_status, note, source, updated_by)
      VALUES (@roster_date, @shift, @side, @brand, @nickname, @full_name, @account_code, @wallet, @statement, @check_status, @note, @source, @updated_by)`);
    const upd = db.prepare(`
      UPDATE roster SET shift = @shift, nickname = @nickname, full_name = @full_name, account_code = @account_code, wallet = @wallet,
        statement = @statement, check_status = @check_status, note = @note, updated_by = @updated_by,
        updated_at = datetime('now','localtime') WHERE id = @id`);
    for (const r of rows) {
      const key = rosterKey(r);
      if (manual.has(key)) {
        out.keptManual++;
        continue;
      }
      seen.add(key);
      const row = { ...r, roster_date: date, shift: shift ?? null, side, source, updated_by: actor };
      const prev = mine.get(key);
      if (!prev) {
        if (!dryRun) ins.run(row);
        out.inserted++;
      } else if (ROSTER_CHANGE.some((f) => (prev[f] ?? null) !== (row[f] ?? null))) {
        if (!dryRun) upd.run({ ...row, id: prev.id });
        out.updated++;
      } else out.unchanged++;
    }
    if (mode === 'replace') {
      const del = db.prepare('DELETE FROM roster WHERE id = ?');
      for (const [key, r] of mine) {
        if (seen.has(key)) continue;
        if (!dryRun) del.run(r.id);
        out.removed++;
      }
    }
  })();
  return out;
}

const TIME_RANGE = /(\d{1,2}[:.]\d{2})\s*[–—-]\s*(\d{1,2}[:.]\d{2})/;

/**
 * Find a roster table in sheet cells (a "Roster DD-MM" tab, any uploaded sheet, or a paste):
 * title rows (date "26/11/2026", shift "(07:00–19:00)") + header row + data rows keyed by header text.
 * Returns null when no roster header is found.
 */
export function parseRosterTable(table, { name = '' } = {}) {
  const hIdx = table.slice(0, 15).findIndex((r) => {
    const fields = (r || []).map(rosterFieldOf).filter(Boolean);
    return fields.includes('brand') && new Set(fields).size >= 3;
  });
  if (hIdx < 0) return null;
  const titleRows = table.slice(0, hIdx);
  const titleText = titleRows.flat().map((c) => String(c ?? '')).join(' ');
  const info = parseTitle(titleRows);
  let date = info.date || null;
  if (!date) {
    const m = String(name).match(/(\d{1,2})-(\d{1,2})\s*$/);
    if (m) date = `${new Date().getFullYear()}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const tr = titleText.match(TIME_RANGE);
  const shift = info.shift || (tr ? `${tr[1].replace('.', ':')}–${tr[2].replace('.', ':')}` : null);
  const header = table[hIdx];
  const objects = table
    .slice(hIdx + 1)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r?.[i] ?? ''])));
  return { date, shift, title: info.title || null, objects };
}

/**
 * Lenient rows for an import preview: fields mapped, wallet normalized, brand resolved (null when unknown,
 * the text kept in brand_raw so the user can fix it), plus the Master Mapping status of the account.
 */
export function previewRosterRows(objects) {
  const resolveBrand = brandResolver();
  const mapping = db.prepare('SELECT status, brand FROM accounts WHERE account_code = ?');
  const rows = [];
  for (const obj of objects) {
    const r = {};
    for (const [k, v] of Object.entries(obj || {})) {
      const f = ROSTER_FIELDS.includes(k) ? k : rosterFieldOf(k);
      if (f && (r[f] == null || r[f] === '')) r[f] = v;
    }
    if (!ROSTER_FIELDS.some((f) => cleanText(r[f]))) continue;
    const row = {
      brand: resolveBrand(r.brand),
      brand_raw: cleanText(r.brand),
      nickname: cleanText(r.nickname),
      full_name: cleanText(r.full_name),
      account_code: cleanText(r.account_code),
      wallet: normalizeWallet(r.wallet),
      statement: cleanText(r.statement),
      check_status: cleanText(r.check_status),
      note: cleanText(r.note),
    };
    const m = row.account_code ? mapping.get(row.account_code) : null;
    rows.push({ ...row, mapping_status: m?.status ?? null, mapping_brand: m?.brand ?? null });
  }
  return rows;
}

/** POST /api/roster/import — save rows confirmed in the import preview (file, paste or image). */
export function saveRosterImport(body, { actor }) {
  const b = body || {};
  if (!isDate(b.date)) throw new HttpError(400, 'ต้องระบุวันที่ของทะเบียน (YYYY-MM-DD)');
  const side = sideParam(b.side);
  const source = ['sheet', 'image'].includes(b.source) ? b.source : 'sheet';
  const mode = b.mode ?? 'replace';
  if (!['upsert', 'replace'].includes(mode)) throw new HttpError(400, 'mode ต้องเป็น "upsert" หรือ "replace"');
  if (!Array.isArray(b.rows) || !b.rows.length) throw new HttpError(400, 'ไม่มีรายชื่อให้บันทึก');
  if (b.rows.length > 2000) throw new HttpError(400, 'บันทึกได้ไม่เกิน 2000 แถวต่อครั้ง');
  const shift = b.shift ? String(b.shift).trim().slice(0, 50) : null;
  const { rows, errors } = normalizeRosterObjects(b.rows, brandResolver());
  if (errors.length) throw new HttpError(400, `แก้แบรนด์ให้ถูกก่อนบันทึก — ${errors.slice(0, 3).join(' · ')}`);
  const res = saveRoster(rows, { date: b.date, shift, side, source, mode, dryRun: false, actor });
  logActivity(actor, 'roster.import', { date: b.date, side, source, mode, rows: rows.length, ...res });
  return { date: b.date, side, source, rows: rows.length, ...res };
}

/** Sheet tab "Roster DD-MM": title row "รายชื่อพนักงานเข้ากะ 26/11/2026 (07:00–19:00) แยกตามแบรนด์" + header + rows. */
function importRosterSheet(table, { name, dryRun, actor }) {
  const out = emptySheetResult(name, 'roster');
  const parsed = parseRosterTable(table, { name });
  if (!parsed) {
    out.kind = 'skipped';
    out.errors.push('ไม่พบหัวตารางของทะเบียนบัญชี (ต้องมี "แบรนด์" และคอลัมน์อื่นอย่างน้อย 2 คอลัมน์)');
    return out;
  }
  const { date, shift, objects } = parsed;
  const info = { title: parsed.title };
  if (!date) {
    out.errors.push('ไม่พบวันที่ของทะเบียนบัญชี (ใส่วันที่แบบ 26/11/2026 ในแถวหัวเรื่อง หรือชื่อแท็บ "Roster 26-11")');
    return out;
  }
  const { rows, errors } = normalizeRosterObjects(objects, brandResolver());
  Object.assign(out, { date, shift, title: info.title || null, rows: rows.length, errors });
  const res = saveRoster(rows, { date, shift, side: 'front', source: 'sheet', mode: 'replace', dryRun, actor });
  if (dryRun) out.sample = rows.slice(0, SAMPLE_SIZE);
  else Object.assign(out, { inserted: res.inserted, updated: res.updated, unchanged: res.unchanged, removed: res.removed });
  if (res.keptManual) out.warnings.push(`${res.keptManual} แถวไม่ถูกเขียนทับ เพราะมีการแก้ไขในระบบแล้ว`);
  return out;
}

/** PUT /api/audit/roster — Cowork sends the day's staff/accounts (replaces the sheet tab "Roster DD-MM"). */
export function importRosterApi(body, { actor }) {
  const b = { ...(body || {}) };
  expandCompactRows(b);
  if (!isDate(b.date)) throw new HttpError(400, 'date ต้องเป็นรูปแบบ YYYY-MM-DD');
  const side = sideParam(b.side);
  const mode = b.mode ?? 'replace';
  if (!['upsert', 'replace'].includes(mode)) throw new HttpError(400, 'mode ต้องเป็น "upsert" หรือ "replace"');
  if (!Array.isArray(b.rows) || !b.rows.length) throw new HttpError(400, 'rows ต้องเป็น array ที่มีอย่างน้อย 1 แถว');
  if (b.rows.length > 2000) throw new HttpError(400, 'ส่งได้ไม่เกิน 2000 แถวต่อครั้ง');
  const shift = b.shift ? String(b.shift).trim().slice(0, 50) : null;
  const { rows, errors } = normalizeRosterObjects(b.rows, brandResolver());
  const dryRun = b.dryRun === true;
  // Never let a half-readable payload remove rows that are already stored.
  const res = saveRoster(rows, { date: b.date, shift, side, source: 'api', mode: errors.length ? 'upsert' : mode, dryRun, actor });
  if (!dryRun) logActivity(actor, 'roster.import', { date: b.date, side, mode, rows: rows.length, ...res });
  return { dryRun, date: b.date, side, rows: rows.length, ...res, errors };
}

function sheetToTable(ws) {
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: false });
}

function summarize(sheets, dryRun, kind = 'transactions') {
  const totals = { rows: 0, inserted: 0, updated: 0, unchanged: 0, removed: 0, errors: 0 };
  for (const s of sheets) {
    if (s.kind !== kind) continue;
    totals.rows += s.rows;
    totals.inserted += s.inserted;
    totals.updated += s.updated;
    totals.unchanged += s.unchanged;
    totals.removed += s.removed;
  }
  totals.errors = sheets.reduce((n, s) => n + s.errors.length, 0);
  return { dryRun: !!dryRun, sheets, totals };
}

/** xlsx / csv bytes -> SheetJS workbook. CSV is read as UTF-8 text with raw cells (no date guessing). */
function readWorkbook(buffer, filename) {
  try {
    return /\.(csv|tsv|txt)$/i.test(filename)
      ? XLSX.read(buffer.toString('utf8').replace(/^﻿/, ''), { type: 'string', raw: true })
      : XLSX.read(buffer, { type: 'buffer', cellDates: false });
  } catch (e) {
    throw new HttpError(400, `อ่านไฟล์ไม่ได้: ${e.message}`);
  }
}

/**
 * Roster from an uploaded file (any sheet layout): prefers a tab named "Roster…", otherwise the first tab
 * that has a roster header. Returns { sheet, date, shift, title, objects } or throws 400.
 */
export function parseRosterFile(buffer, filename) {
  const wb = readWorkbook(buffer, filename);
  const names = [...wb.SheetNames].sort((a, b) => Number(!/^roster/i.test(a.trim())) - Number(!/^roster/i.test(b.trim())));
  for (const name of names) {
    const parsed = parseRosterTable(sheetToTable(wb.Sheets[name]), { name });
    if (parsed) return { sheet: name, ...parsed };
  }
  throw new HttpError(400, 'ไม่พบตารางทะเบียนบัญชีในไฟล์ (ต้องมีหัวคอลัมน์ "แบรนด์" และคอลัมน์อื่น เช่น ชื่อเล่น, รหัสบัญชี)');
}

/** Parse a whole workbook (xlsx / csv bytes). Brand-day tabs, Master Mapping and Rule Setting are recognised. */
export function importWorkbook(buffer, { filename = 'upload', source = 'xlsx', dryRun = false, actor }) {
  const wb = readWorkbook(buffer, filename);
  const resolveBrand = brandResolver();
  const sheets = [];
  const single = wb.SheetNames.length === 1;

  for (const name of wb.SheetNames) {
    const table = sheetToTable(wb.Sheets[name]);
    const tab = name.match(BRAND_TAB);
    const n = normHeader(name);
    // "Roster 26-11" also looks like a brand-day tab, so it must be checked first.
    if (n.startsWith('roster')) {
      sheets.push(importRosterSheet(table, { name, dryRun, actor }));
    } else if (n.startsWith('mastermapping') || n.includes('mapping')) {
      sheets.push(importAccounts(table, { name, dryRun }));
    } else if (n.startsWith('rulesetting') || n === 'rules') {
      sheets.push(importRules(table, { name, dryRun }));
    } else if (tab || single) {
      const defaultBrand = tab ? tab[1] : undefined;
      const res = importTransactionsTable(table, {
        name: single && !tab ? filename : name,
        source, defaultBrand, dryRun, actor, resolveBrand,
        replaceScope: !!tab,
      });
      // A tab named like a brand-day but whose header can't be found is still reported, not silently skipped.
      sheets.push(res);
    } else {
      sheets.push({ ...emptySheetResult(name, 'skipped') });
    }
  }
  const result = summarize(sheets, dryRun);
  const { inserted, updated, removed } = result.totals;
  // Quiet auto-syncs that found nothing new stay out of the activity log.
  if (!dryRun && (actor !== 'auto-sync' || inserted + updated + removed > 0)) {
    logActivity(actor, 'import', {
      source, filename, sheets: sheets.filter((s) => s.kind !== 'skipped').length, ...result.totals,
    });
  }
  return result;
}

/** Import a 2-D table (paste / csv parsed on the client / JSON API). */
export function importTable(table, { source = 'paste', sourceName, defaultBrand, date, dryRun = false, actor }) {
  if (!Array.isArray(table) || !table.length) throw new HttpError(400, 'ไม่มีข้อมูลให้นำเข้า');
  const res = importTransactionsTable(
    table.map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? '' : c)) : [])),
    {
      name: sourceName || (source === 'paste' ? 'วางจากชีท' : source),
      source, defaultBrand, date, dryRun, actor,
      resolveBrand: brandResolver(),
      replaceScope: false,
    },
  );
  const result = summarize([res], dryRun);
  if (!dryRun) logActivity(actor, 'import', { source, name: res.name, ...result.totals });
  return result;
}

/**
 * Objects -> 2-D table. Keys may be field names (txn_at, system_amount…) or sheet headers (วันเวลาระบบ, ยอดระบบ…),
 * even mixed between rows; each key is canonicalized to its field name first so both spellings land in one column.
 */
export function rowsToTable(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'ไม่มีข้อมูลให้นำเข้า');
  const fieldCache = new Map();
  const fieldOf = (key) => {
    if (!fieldCache.has(key)) fieldCache.set(key, mapHeaders([key])[0] ?? key);
    return fieldCache.get(key);
  };
  const canon = rows.map((r) => {
    const out = {};
    for (const [k, v] of Object.entries(r || {})) {
      const f = fieldOf(k);
      if (out[f] == null || out[f] === '') out[f] = v;
    }
    return out;
  });
  const headers = [...new Set(canon.flatMap((r) => Object.keys(r)))];
  return [headers, ...canon.map((r) => headers.map((h) => r[h] ?? ''))];
}

export function googleSheetExportUrl(url) {
  const m = String(url || '').match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (!m) throw new HttpError(400, 'ลิงก์ Google Sheet ไม่ถูกต้อง');
  // Build the URL ourselves so the server only ever fetches docs.google.com.
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=xlsx`;
}

let syncRunning = false;

export async function importGoogleSheet({ url, dryRun = false, actor }) {
  const sheetUrl = url || getSetting('gsheet_url');
  if (!sheetUrl) throw new HttpError(400, 'ยังไม่ได้ตั้งค่าลิงก์ Google Sheet');
  const exportUrl = googleSheetExportUrl(sheetUrl);
  if (!dryRun) {
    if (syncRunning) throw new HttpError(409, 'กำลังซิงก์อยู่ กรุณารอสักครู่');
    syncRunning = true;
  }
  try {
    const res = await fetch(exportUrl, { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.includes('spreadsheetml')) {
      throw new HttpError(
        400,
        'ดาวน์โหลดชีทไม่ได้ — ตรวจสอบว่าแชร์แบบ "ทุกคนที่มีลิงก์ดูได้" (Anyone with the link: Viewer)',
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const result = importWorkbook(buf, { filename: 'Google Sheet', source: 'gsheet', dryRun, actor });
    if (!dryRun) {
      setSetting('last_sync_at', new Date().toISOString());
      setSetting('last_sync_summary', JSON.stringify({ ...result.totals, by: actor }));
    }
    return result;
  } finally {
    if (!dryRun) syncRunning = false;
  }
}
