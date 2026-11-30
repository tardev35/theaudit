import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config, DEFAULT_BRANDS } from './config.js';
import { HttpError } from './http.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS brands (
  code    TEXT PRIMARY KEY,
  name    TEXT,
  aliases TEXT NOT NULL DEFAULT '',          -- comma separated, e.g. 'TDD'
  active  INTEGER NOT NULL DEFAULT 1,
  sort    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT,
  role          TEXT NOT NULL CHECK (role IN ('admin','auditor','viewer')),
  password_hash TEXT NOT NULL,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS import_batches (
  id          INTEGER PRIMARY KEY,
  source      TEXT NOT NULL,                 -- gsheet | xlsx | csv | paste | api
  source_name TEXT,                          -- file name or sheet tab name
  source_key  TEXT,                          -- 'BRAND|YYYY-MM-DD' for per-tab imports (replace scope)
  brand       TEXT,
  audit_date  TEXT,
  shift       TEXT,
  title       TEXT,
  row_count   INTEGER NOT NULL DEFAULT 0,
  inserted    INTEGER NOT NULL DEFAULT 0,
  updated     INTEGER NOT NULL DEFAULT 0,
  removed     INTEGER NOT NULL DEFAULT 0,
  errors      TEXT,                          -- JSON array of strings
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id             INTEGER PRIMARY KEY,
  row_key        TEXT NOT NULL UNIQUE,       -- stable hash -> re-imports upsert instead of duplicating
  batch_id       INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  source_key     TEXT,
  brand          TEXT NOT NULL,
  department     TEXT NOT NULL,              -- deposit | withdraw | marketing | other
  txn_type       TEXT NOT NULL,              -- ฝาก | ถอน | โอนทุน | ...
  txn_at         TEXT NOT NULL,              -- 'YYYY-MM-DD HH:MM:SS' local time, as written in the sheet
  txn_date       TEXT NOT NULL,              -- 'YYYY-MM-DD'
  account_code   TEXT,
  wallet_account TEXT,
  system_amount  REAL,
  slip_amount    REAL,
  slip_info      TEXT,
  clip_amount    REAL,
  amount         REAL,                       -- COALESCE(system, slip, clip) for totals
  username       TEXT,
  customer_name  TEXT,
  channel        TEXT,
  result         TEXT NOT NULL CHECK (result IN ('PENDING','MATCH','REVIEW','VIOLATION')), -- PENDING = รอตรวจคลิป
  result_label   TEXT NOT NULL,              -- label exactly as in the sheet, e.g. 'ไม่ได้โอน'
  detail         TEXT,
  extra          TEXT,                       -- JSON of unmapped columns
  case_status    TEXT CHECK (case_status IN ('open','checking','resolved')),
  case_note      TEXT,
  case_by        TEXT,
  case_at        TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_txn_date_brand ON transactions(txn_date, brand);
CREATE INDEX IF NOT EXISTS ix_txn_dept_date  ON transactions(department, txn_date);
CREATE INDEX IF NOT EXISTS ix_txn_case       ON transactions(case_status, txn_date);
CREATE INDEX IF NOT EXISTS ix_txn_source     ON transactions(source_key);
CREATE INDEX IF NOT EXISTS ix_txn_batch      ON transactions(batch_id);

CREATE TABLE IF NOT EXISTS accounts (
  id           INTEGER PRIMARY KEY,
  account_code TEXT NOT NULL UNIQUE,
  brand        TEXT NOT NULL,                -- raw text from Master Mapping, may be 'SM / WE'
  wallet       TEXT,
  owner        TEXT,
  status       TEXT,                         -- หลัก | สำรอง | ห้ามใช้
  note         TEXT,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS rules (
  id        INTEGER PRIMARY KEY,
  sort      INTEGER NOT NULL,
  name      TEXT NOT NULL,
  condition TEXT,
  result    TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS activity_log (
  id     INTEGER PRIMARY KEY,
  at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  actor  TEXT,
  action TEXT NOT NULL,
  detail TEXT
);

-- ทะเบียนบัญชี: staff + TrueWallet accounts in use per day (sheet tab "Roster DD-MM", Audit API, or manual CRUD)
CREATE TABLE IF NOT EXISTS roster (
  id           INTEGER PRIMARY KEY,
  roster_date  TEXT NOT NULL,                -- YYYY-MM-DD
  shift        TEXT,                         -- '07:00–19:00' | 'กะเช้า'
  side         TEXT NOT NULL DEFAULT 'front',
  brand        TEXT NOT NULL,                -- canonical brand code
  nickname     TEXT,
  full_name    TEXT,
  account_code TEXT,
  wallet       TEXT,
  statement    TEXT,                         -- what statement was sent, e.g. 'คลิป ส่ง 18:40'
  check_status TEXT,                         -- e.g. 'ตรวจแล้ว (PEDPRO+คลิป)'
  note         TEXT,
  source       TEXT NOT NULL DEFAULT 'manual', -- manual | sheet | api — imports only replace their own source
  updated_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_roster_date ON roster(roster_date, side, brand);

-- ---------------------------------------------------------------- Audit Engine (ตรวจอัตโนมัติ)
-- PEDPRO "จัดการธนาคาร" snapshot (all brands the service account can see), replaced on every "ซิงก์จาก PEDPRO" (accounts-sync.js).
CREATE TABLE IF NOT EXISTS pedpro_accounts (
  id           INTEGER PRIMARY KEY,
  brand        TEXT NOT NULL,                 -- canonical theaudit code
  agent_code   TEXT NOT NULL,                 -- PEDPRO code (sb, tdd, …)
  kind         TEXT NOT NULL,                 -- wallet | bank
  bank_code    TEXT,
  account_no   TEXT NOT NULL,
  account_name TEXT,
  dir          TEXT,                          -- ฝาก | ถอน
  owner_type   TEXT,
  active       INTEGER NOT NULL DEFAULT 0,
  grp          TEXT,
  sms_number   TEXT,
  remark       TEXT,
  webhook      INTEGER NOT NULL DEFAULT 0,
  pedpro_id    INTEGER,
  synced_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_pedpro_accounts ON pedpro_accounts(brand, kind, active);

-- PEDPRO "รายงานการเงิน" per wallet-day, posted by Claude in Chrome (POST /api/audit/pedpro). Replaced per (brand, date, wallet, dir).
CREATE TABLE IF NOT EXISTS pedpro_rows (
  id            INTEGER PRIMARY KEY,
  brand         TEXT NOT NULL,
  pedpro_date   TEXT NOT NULL,                -- YYYY-MM-DD
  wallet        TEXT NOT NULL,                -- last 4 digits of the TrueWallet account
  dir           TEXT NOT NULL CHECK (dir IN ('in','out')),
  t             TEXT NOT NULL,                -- HH:MM (ฝาก: เวลาลูกค้าโอน · ถอน: เวลาถอนสำเร็จ)
  username      TEXT,
  amount        REAL NOT NULL,
  customer_acct TEXT,                         -- บัญชีลูกค้า (TrueWallet number the money went to / came from)
  note          TEXT,
  received_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  actor         TEXT
);
CREATE INDEX IF NOT EXISTS ix_pedpro_key ON pedpro_rows(brand, pedpro_date, wallet, dir);

-- One job = one brand-day-wallet: video + Telegram export in, reviewed rows out. Files live in data/jobs/<id>/.
CREATE TABLE IF NOT EXISTS audit_jobs (
  id             INTEGER PRIMARY KEY,
  brand          TEXT NOT NULL,
  job_date       TEXT NOT NULL,
  side           TEXT NOT NULL DEFAULT 'front',
  wallet         TEXT NOT NULL,               -- last 4 digits
  account_code   TEXT,
  shift          TEXT,
  status         TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','queued','processing','ready','confirmed','failed','cancelled')),
  step           TEXT,
  progress       TEXT,                        -- JSON {step, done, total, message}
  telegram_topic TEXT,
  geometry       TEXT,                        -- JSON crop geometry override
  model          TEXT,
  usage          TEXT,                        -- JSON {input_tokens, output_tokens, calls}
  summary        TEXT,                        -- JSON summary of the result (same shape as the public report day)
  error          TEXT,
  created_by     TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  confirmed_at   TEXT,
  confirmed_by   TEXT,
  batch_id       INTEGER,
  report_slug    TEXT
);
CREATE INDEX IF NOT EXISTS ix_jobs_date ON audit_jobs(job_date, brand);

CREATE TABLE IF NOT EXISTS job_files (
  id         INTEGER PRIMARY KEY,
  job_id     INTEGER NOT NULL REFERENCES audit_jobs(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,                   -- video | export | frame | frame_extra | slip
  path       TEXT NOT NULL,                   -- relative to the job directory
  media_type TEXT,
  size       INTEGER,
  meta       TEXT,                            -- JSON (frame time, telegram message id/sent/caption, …)
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_job_files ON job_files(job_id, kind);

-- Result rows awaiting review. data = the row as shown (masked); priv = fields needed to write transactions.
CREATE TABLE IF NOT EXISTS job_rows (
  id            INTEGER PRIMARY KEY,
  job_id        INTEGER NOT NULL REFERENCES audit_jobs(id) ON DELETE CASCADE,
  seq           INTEGER NOT NULL,
  kind          TEXT NOT NULL,                -- ฝาก | ถอน | โอนทุน
  data          TEXT NOT NULL,
  priv          TEXT,
  decision      TEXT CHECK (decision IN ('match','review','violation')),
  decision_note TEXT,
  decided_by    TEXT,
  decided_at    TEXT
);
CREATE INDEX IF NOT EXISTS ix_job_rows ON job_rows(job_id, seq);

-- What the engine read: stitched video rows, slips, request messages — the evidence a reviewer opens.
CREATE TABLE IF NOT EXISTS job_evidence (
  id      INTEGER PRIMARY KEY,
  job_id  INTEGER NOT NULL REFERENCES audit_jobs(id) ON DELETE CASCADE,
  kind    TEXT NOT NULL,                      -- video | slip | request
  seq     INTEGER NOT NULL,
  data    TEXT NOT NULL,
  file_id INTEGER,
  sec     REAL
);
CREATE INDEX IF NOT EXISTS ix_job_evidence ON job_evidence(job_id, kind, seq);
`);

// Additive migrations for databases created before a column existed.
function addColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}
addColumn('transactions', 'side', "TEXT NOT NULL DEFAULT 'front'"); // TrueWallet หน้าบ้าน | หลังบ้าน
addColumn('transactions', 'slip_ref', 'TEXT'); // เลขอ้างอิงบนสลิป — the same ref on 2+ rows = one slip claimed twice
addColumn('accounts', 'nickname', 'TEXT');
addColumn('accounts', 'side', "TEXT NOT NULL DEFAULT 'front'");
addColumn('accounts', 'txn_type', 'TEXT'); // ประเภทที่ใช้บัญชีนี้: ฝาก | ถอน | ฝาก+ถอน (null = ไม่ระบุ)

/**
 * transactions.result gained 'PENDING' (รอตรวจคลิป). SQLite cannot alter a CHECK constraint, so a database created
 * before that is rebuilt once: same columns (taken from the stored CREATE statement), all rows copied, in one transaction.
 */
function allowPendingResult() {
  const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'transactions'").get()?.sql;
  if (!sql || sql.includes("'PENDING'")) return;
  const OLD = "CHECK (result IN ('MATCH','REVIEW','VIOLATION'))";
  if (!sql.includes(OLD)) throw new Error('transactions: unexpected result CHECK — migrate manually');
  const createNew = sql
    .replace(OLD, "CHECK (result IN ('PENDING','MATCH','REVIEW','VIOLATION'))")
    .replace(/^CREATE TABLE\s+("?)transactions\1/, 'CREATE TABLE transactions_new');
  const cols = db.prepare('PRAGMA table_info(transactions)').all().map((c) => c.name).join(', ');
  const before = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(createNew);
      db.exec(`INSERT INTO transactions_new (${cols}) SELECT ${cols} FROM transactions`);
      const copied = db.prepare('SELECT COUNT(*) AS n FROM transactions_new').get().n;
      if (copied !== before) throw new Error(`transactions rebuild copied ${copied} of ${before} rows`);
      db.exec('DROP TABLE transactions');
      db.exec('ALTER TABLE transactions_new RENAME TO transactions');
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  console.log(`[db] transactions rebuilt to allow PENDING (${before} rows kept)`);
}
allowPendingResult();

// (Re)create indexes — after a rebuild the old ones are gone.
db.exec(`
CREATE INDEX IF NOT EXISTS ix_txn_date_brand ON transactions(txn_date, brand);
CREATE INDEX IF NOT EXISTS ix_txn_dept_date  ON transactions(department, txn_date);
CREATE INDEX IF NOT EXISTS ix_txn_case       ON transactions(case_status, txn_date);
CREATE INDEX IF NOT EXISTS ix_txn_source     ON transactions(source_key);
CREATE INDEX IF NOT EXISTS ix_txn_batch      ON transactions(batch_id);
CREATE INDEX IF NOT EXISTS ix_txn_side_date  ON transactions(side, txn_date);
CREATE INDEX IF NOT EXISTS ix_txn_slip_ref   ON transactions(slip_ref) WHERE slip_ref IS NOT NULL;
`);

export const SIDES = ['front', 'back'];
/** accounts.txn_type — what the wallet is used for in PEDPRO. */
export const ACCOUNT_TXN_TYPES = ['ฝาก', 'ถอน', 'ฝาก+ถอน'];
/** "ฝาก/ถอน", "ถอน+ฝาก", "deposit" … → canonical txn_type; null when empty, throws on anything else. */
export function normalizeTxnType(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const parts = s.toLowerCase().split(/[\s+/,&]+/).filter(Boolean);
  const set = new Set(parts.map((p) => (/^(ฝาก|deposit|d|in)$/.test(p) ? 'ฝาก' : /^(ถอน|withdraw|w|out)$/.test(p) ? 'ถอน' : p)));
  const out = set.has('ฝาก') && set.has('ถอน') ? 'ฝาก+ถอน' : set.size === 1 && (set.has('ฝาก') || set.has('ถอน')) ? [...set][0] : null;
  if (!out) throw new HttpError(400, `ประเภทบัญชี "${s}" ไม่ถูกต้อง (ใช้ ฝาก / ถอน / ฝาก+ถอน)`);
  return out;
}

// Seed the brand list once; never overwrite edits made in Settings.
const insertBrand = db.prepare(
  'INSERT OR IGNORE INTO brands (code, aliases, sort) VALUES (?, ?, ?)',
);
DEFAULT_BRANDS.forEach(([code, ...aliases], i) => insertBrand.run(code, aliases.join(','), i));

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value == null ? null : String(value));
}

export function logActivity(actor, action, detail) {
  db.prepare('INSERT INTO activity_log (actor, action, detail) VALUES (?, ?, ?)').run(
    actor || 'system',
    action,
    typeof detail === 'string' ? detail : JSON.stringify(detail ?? null),
  );
}

/** Map any brand spelling (code or alias, any case) to the canonical brand code, or null. */
export function brandResolver() {
  const map = new Map();
  for (const b of db.prepare('SELECT code, aliases FROM brands').all()) {
    map.set(b.code.toUpperCase(), b.code);
    for (const a of b.aliases.split(',').map((s) => s.trim()).filter(Boolean)) {
      map.set(a.toUpperCase(), b.code);
    }
  }
  return (value) => map.get(String(value ?? '').trim().toUpperCase()) ?? null;
}
