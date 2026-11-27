// Turns raw sheet rows (string[][]) into normalized transaction records.
// Shared by every import path (Google Sheet sync, xlsx/csv upload, paste, JSON API).
import crypto from 'node:crypto';

// Header aliases, compared after normHeader() (lowercase, no spaces / slashes / dashes).
export const FIELD_ALIASES = {
  txn_at: ['วันเวลาระบบ', 'วันเวลา', 'เวลาระบบ', 'datetime', 'txnat', 'systemtime'],
  brand: ['แบรนด์', 'brand'],
  account_code: ['รหัสบัญชี', 'accountcode'],
  wallet_account: ['บัญชีtruemoney', 'บัญชีทรูมันนี่', 'บัญชีที่ใช้', 'walletaccount', 'wallet'],
  txn_type: ['ประเภท', 'type', 'txntype'],
  system_amount: ['ยอดระบบ', 'systemamount'],
  slip_amount: ['ยอดในสลิปtelegram', 'ยอดในสลิป', 'slipamount'],
  slip_info: ['เวลาสลิปบัญชีผู้โอน', 'เวลาสลิป', 'slipinfo'],
  slip_ref: ['เลขอ้างอิงสลิป', 'หมายเลขอ้างอิง', 'เลขอ้างอิง', 'slipref', 'reference'],
  clip_amount: ['ยอดในคลิป', 'clipamount'],
  username: ['username', 'ยูสเซอร์เนม', 'ยูสเซอร์'],
  customer_name: ['ชื่อลูกค้าผู้รับ', 'ชื่อลูกค้า', 'customername', 'customer'],
  channel: ['ช่องทางคิว', 'ช่องทาง', 'channel'],
  result: ['ผลตรวจ', 'result'],
  detail: ['รายละเอียด', 'หมายเหตุ', 'detail', 'note'],
};

export const FIELD_LABELS = {
  txn_at: 'วันเวลาระบบ',
  brand: 'แบรนด์',
  account_code: 'รหัสบัญชี',
  wallet_account: 'บัญชี TrueMoney',
  txn_type: 'ประเภท',
  system_amount: 'ยอดระบบ',
  slip_amount: 'ยอดในสลิป Telegram',
  slip_info: 'เวลาสลิป / บัญชีผู้โอน',
  slip_ref: 'เลขอ้างอิงสลิป',
  clip_amount: 'ยอดในคลิป',
  username: 'Username',
  customer_name: 'ชื่อลูกค้า / ผู้รับ',
  channel: 'ช่องทาง / คิว',
  result: 'ผลตรวจ',
  detail: 'รายละเอียด',
};

const REQUIRED = ['txn_at', 'txn_type'];

export const normHeader = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\s_\-/\\.()]+/g, '')
    .trim();

const ALIAS_INDEX = Object.entries(FIELD_ALIASES).flatMap(([field, aliases]) =>
  aliases.map((a) => ({ field, alias: normHeader(a) })),
);

/** Map header cells to field names. Exact alias match first, then longest prefix match. */
export function mapHeaders(headerRow) {
  const mapping = new Array(headerRow.length).fill(null);
  const used = new Set();
  const norms = headerRow.map(normHeader);

  norms.forEach((h, i) => {
    if (!h) return;
    const hit = ALIAS_INDEX.find((a) => a.alias === h && !used.has(a.field));
    if (hit) {
      mapping[i] = hit.field;
      used.add(hit.field);
    }
  });
  norms.forEach((h, i) => {
    if (!h || mapping[i]) return;
    const hit = ALIAS_INDEX.filter((a) => h.startsWith(a.alias) && !used.has(a.field)).sort(
      (a, b) => b.alias.length - a.alias.length,
    )[0];
    if (hit) {
      mapping[i] = hit.field;
      used.add(hit.field);
    }
  });
  return mapping;
}

/** Find the header row (the sheet has a title + legend above it). */
export function findHeaderRow(table, maxScan = 15) {
  for (let i = 0; i < Math.min(table.length, maxScan); i++) {
    const mapping = mapHeaders(table[i] || []);
    const fields = mapping.filter(Boolean);
    if (fields.length >= 4 && REQUIRED.every((f) => fields.includes(f))) return { index: i, mapping };
  }
  return null;
}

/** Pull the audit date and shift out of the title rows, e.g. "... SF 21/11/2026 กะเช้า". */
export function parseTitle(rows) {
  const text = rows
    .flat()
    .map((c) => String(c ?? ''))
    .join(' ');
  const out = { title: rows.map((r) => (r || []).find((c) => String(c ?? '').trim())).find(Boolean) || null };
  const m = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) {
    const year = toCE(Number(m[3]));
    out.date = iso(year, Number(m[2]), Number(m[1]));
  }
  const shift = text.match(/กะ\s?(เช้า|บ่าย|ดึก|กลางคืน|เย็น)/);
  if (shift) out.shift = `กะ${shift[1]}`;
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const toCE = (y) => (y > 2400 ? y - 543 : y < 100 ? 2000 + y : y);
const validDate = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/**
 * Parse the sheet's datetime cell. Accepts "21/11 07:00:46", "21/11/2026 07:00", "2026-11-21 07:00:46",
 * a bare time "07:00:46" (uses ctx.date), or an Excel serial number.
 * ctx: { date?: 'YYYY-MM-DD', year?: number }
 */
export function parseDateTime(value, ctx = {}) {
  if (value == null || value === '') return null;
  const ctxYear = ctx.date ? Number(ctx.date.slice(0, 4)) : ctx.year || new Date().getFullYear();
  const ctxMonth = ctx.date ? Number(ctx.date.slice(5, 7)) : null;

  if (typeof value === 'number' || /^\d{5}(\.\d+)?$/.test(String(value).trim())) {
    const serial = Number(value);
    const ms = Math.round((serial - 25569) * 86400 * 1000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return `${iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(
      d.getUTCMinutes(),
    )}:${pad(d.getUTCSeconds())}`;
  }

  const s = String(value).trim().replace(/\s+/g, ' ');
  let y, mo, d, time;
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?/))) {
    [y, mo, d, time] = [toCE(Number(m[1])), Number(m[2]), Number(m[3]), m[4]];
  } else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:,?\s+(\d{1,2}:\d{2}(?::\d{2})?))?$/))) {
    d = Number(m[1]);
    mo = Number(m[2]);
    time = m[4];
    if (m[3]) y = toCE(Number(m[3]));
    else {
      y = ctxYear;
      // A night shift that crosses new year: title says 31/12, row says 01/01.
      if (ctxMonth === 12 && mo === 1) y += 1;
      if (ctxMonth === 1 && mo === 12) y -= 1;
    }
  } else if ((m = s.match(/^(\d{1,2}:\d{2}(?::\d{2})?)$/)) && ctx.date) {
    [y, mo, d] = ctx.date.split('-').map(Number);
    time = m[1];
  } else {
    return null;
  }
  if (!validDate(y, mo, d)) return null;
  const [hh = '0', mm = '0', ss = '0'] = (time || '00:00:00').split(':');
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return null;
  return `${iso(y, mo, d)} ${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export function parseAmount(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value).replace(/[,฿\s]/g, '').replace(/บาท$/, '');
  if (!s || s === '-' || s === '–') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function normalizeType(value) {
  const s = String(value ?? '').trim();
  const lower = s.toLowerCase();
  if (s === 'ฝาก' || lower === 'deposit') return 'ฝาก';
  if (s === 'ถอน' || lower === 'withdraw' || lower === 'withdrawal') return 'ถอน';
  if (s === 'โอนทุน' || lower === 'capital' || lower === 'transfer') return 'โอนทุน';
  return s;
}

export function departmentOf(type) {
  if (type === 'ฝาก') return 'deposit';
  if (type === 'ถอน' || type === 'โอนทุน') return 'withdraw';
  if (/การตลาด|โฆษณา|marketing/i.test(type)) return 'marketing';
  return 'other';
}

// Thai labels the audit team uses beside MATCH/REVIEW/VIOLATION, classified as agreed with the user (2026-11-27).
// 'ไม่ได้โอน' = PEDPRO shows a withdrawal as successful but no transfer exists -> VIOLATION.
// 'บัญชีอื่น' = paid from another account, not in this shift's clip -> stays REVIEW (the default).
const VIOLATION_LABELS = ['ไม่ได้โอน'];
// Two-phase audit (agreed 2026-11-28): PEDPRO + slip checked during the day, statement video at shift end.
// Until the video is read the verdict is PENDING (รอตรวจคลิป) — no case, not an exception. An empty result is PENDING too.
const PENDING_LABELS = ['รอตรวจคลิป', 'รอตรวจ', 'รอคลิป', 'รอตรวจวิดีโอ', 'PENDING'];

/** Map the sheet's result label to PENDING | MATCH | REVIEW | VIOLATION. Unknown labels count as REVIEW. */
export function normalizeResult(value) {
  const label = String(value ?? '').trim();
  const u = label.toUpperCase();
  if (!label) return { result: 'PENDING', label: 'รอตรวจคลิป' };
  if (PENDING_LABELS.includes(label) || PENDING_LABELS.includes(u)) return { result: 'PENDING', label: label === 'PENDING' ? 'รอตรวจคลิป' : label };
  if (u === 'MATCH' || u === 'VALID' || label === 'ถูกต้อง' || label === 'ผ่าน') return { result: 'MATCH', label };
  if (u.includes('VIOLATION') || label.includes('ผิดกฎ') || VIOLATION_LABELS.includes(label)) {
    return { result: 'VIOLATION', label };
  }
  return { result: 'REVIEW', label };
}

/**
 * Stable identity of a row = facts recorded by the back-office system only. Auditors fill in or correct
 * account code, clip/slip amounts, names and the verdict while re-auditing (seen on the real sheet:
 * account_code/clip_amount filled in on 130 rows), so those must NOT be part of the key — otherwise a
 * re-audit would delete the row and create a new one, losing its case status.
 * Rows that exist only in the statement clip (no system amount, no username) are identified by the clip facts.
 * Bump ROW_KEY_VERSION whenever this changes; startup migrates stored keys (importer.migrateRowKeys).
 */
export const ROW_KEY_VERSION = '2';
export function rowKeyBase(r) {
  if (r.system_amount != null || r.username) {
    return ['S', r.brand, r.txn_at, r.txn_type, r.system_amount, r.username, r.channel].join('|');
  }
  return ['C', r.brand, r.txn_at, r.txn_type, r.clip_amount, r.slip_amount, r.account_code].join('|');
}
export const rowKey = (base, occurrence) =>
  crypto.createHash('sha1').update(`${base}#${occurrence}`).digest('hex');

const cleanText = (v) => {
  const s = String(v ?? '').trim();
  return s === '' || s === '-' ? null : s;
};

/**
 * Normalize all data rows of one table.
 * opts: { date?, year?, defaultBrand?, resolveBrand(fn) }
 * Returns { records, errors, warnings, header: {index, mapping}, titleInfo }.
 */
export function normalizeTable(table, opts) {
  const errors = [];
  const warnings = [];
  // opts.headerRow: the caller knows where the header is (JSON rows); otherwise detect it below the title rows.
  let header = findHeaderRow(table);
  if (opts.headerRow != null) {
    const mapping = mapHeaders(table[opts.headerRow] || []);
    header = ['txn_at', 'txn_type'].every((f) => mapping.includes(f)) ? { index: opts.headerRow, mapping } : null;
  }
  if (!header) {
    return {
      records: [],
      errors: ['ไม่พบแถวหัวตาราง (ต้องมีอย่างน้อย "วันเวลาระบบ" และ "ประเภท")'],
      warnings,
      header: null,
      titleInfo: {},
    };
  }
  const titleInfo = parseTitle(table.slice(0, header.index));
  const ctx = { date: opts.date || titleInfo.date, year: opts.year };
  const { mapping } = header;
  const headerRow = table[header.index];
  const unknownBrands = new Map();
  const records = [];
  const seen = new Map();

  for (let r = header.index + 1; r < table.length; r++) {
    const row = table[r] || [];
    if (!row.some((c) => String(c ?? '').trim() !== '')) continue;
    const raw = {};
    const extra = {};
    row.forEach((cell, i) => {
      if (mapping[i]) raw[mapping[i]] = cell;
      else if (String(cell ?? '').trim() !== '' && String(headerRow[i] ?? '').trim() !== '') {
        extra[String(headerRow[i]).trim()] = cell;
      }
    });
    const line = r + 1; // 1-based row number as shown in the sheet

    const txnAt = parseDateTime(raw.txn_at, ctx);
    if (!txnAt) {
      errors.push(`แถว ${line}: อ่านวันเวลาไม่ได้ "${raw.txn_at ?? ''}"`);
      continue;
    }
    const type = normalizeType(raw.txn_type);
    if (!type) {
      errors.push(`แถว ${line}: ไม่มีประเภทรายการ`);
      continue;
    }
    const brandRaw = cleanText(raw.brand) ?? opts.defaultBrand;
    const brand = opts.resolveBrand(brandRaw);
    if (!brand) {
      const key = String(brandRaw ?? '(ว่าง)');
      unknownBrands.set(key, (unknownBrands.get(key) || 0) + 1);
      continue;
    }
    const amounts = {};
    let badAmount = false;
    for (const f of ['system_amount', 'slip_amount', 'clip_amount']) {
      const n = parseAmount(raw[f]);
      if (Number.isNaN(n)) {
        // The slip-amount column sometimes carries a note instead of a number; keep it in slip_info.
        warnings.push(`แถว ${line}: ${FIELD_LABELS[f]} ไม่ใช่ตัวเลข "${raw[f]}"`);
        amounts[f] = null;
        badAmount = true;
      } else amounts[f] = n;
    }
    const { result, label } = normalizeResult(raw.result);

    const rec = {
      brand,
      department: departmentOf(type),
      txn_type: type,
      txn_at: txnAt,
      txn_date: txnAt.slice(0, 10),
      account_code: cleanText(raw.account_code),
      wallet_account: cleanText(raw.wallet_account),
      system_amount: amounts.system_amount,
      slip_amount: amounts.slip_amount,
      slip_info: cleanText(raw.slip_info) ?? (badAmount ? cleanText(raw.slip_amount) : null),
      slip_ref: cleanText(raw.slip_ref),
      clip_amount: amounts.clip_amount,
      amount: amounts.system_amount ?? amounts.slip_amount ?? amounts.clip_amount ?? null,
      username: cleanText(raw.username),
      customer_name: cleanText(raw.customer_name),
      channel: cleanText(raw.channel),
      result,
      result_label: label,
      detail: cleanText(raw.detail),
      extra: Object.keys(extra).length ? JSON.stringify(extra) : null,
    };

    const base = rowKeyBase(rec);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    rec.row_key = rowKey(base, n);
    records.push(rec);
  }

  for (const [b, count] of unknownBrands) {
    errors.push(`แบรนด์ "${b}" ไม่อยู่ในรายการ (${count} แถวถูกข้าม) — เพิ่ม alias ได้ที่ ตั้งค่าระบบ > แบรนด์`);
  }
  return { records, errors, warnings, header, titleInfo };
}
