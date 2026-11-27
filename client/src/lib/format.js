// Display helpers. Dates are local Asia/Bangkok strings from the API and are
// never converted; the year is shown as CE (e.g. 21 พ.ย. 2026).

export const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const nf2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const nfm = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nfc = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

/** 12540 → "12,540" */
export function fmtInt(v) {
  return isNum(v) ? nf0.format(v) : '–'
}
/** amounts keep up to 2 decimals: 1234.5 → "1,234.5" */
export function fmtAmount(v) {
  return isNum(v) ? nf2.format(v) : '–'
}
/** summed money: always 2 decimals so columns align (222,850.90) */
export function fmtMoney(v) {
  return isNum(v) ? nfm.format(v) : '–'
}
export function fmtBaht(v) {
  return isNum(v) ? '฿' + nf2.format(v) : '–'
}
/** axis-style: full under 10,000, compact above (12.5K) */
export function fmtCompact(v) {
  if (!isNum(v)) return '–'
  return Math.abs(v) >= 10000 ? nfc.format(v) : nf0.format(v)
}
/** share of total in %, null when total is 0 */
export function pct(part, total) {
  if (!isNum(part) || !isNum(total) || total <= 0) return null
  return (part / total) * 100
}
export function fmtPct(v, digits = 1) {
  if (!isNum(v)) return '–'
  return v.toFixed(digits) + '%'
}
export function fmtShare(part, total, digits = 1) {
  return fmtPct(pct(part, total), digits)
}

/** Parse 'YYYY-MM-DD' (or the date part of a datetime) into numbers. */
export function parseYmd(s) {
  if (!s) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s))
  if (!m) return null
  return { y: +m[1], m: +m[2], d: +m[3] }
}

/** '2026-11-21' → '21 พ.ย. 2026' */
export function fmtDate(s) {
  const p = parseYmd(s)
  if (!p) return s || '–'
  return `${p.d} ${TH_MONTHS[p.m - 1]} ${p.y}`
}
/** '2026-11-21' → '21 พ.ย.' */
export function fmtDateShort(s) {
  const p = parseYmd(s)
  if (!p) return s || '–'
  return `${p.d} ${TH_MONTHS[p.m - 1]}`
}

/** '21 พ.ย. 2026' | '15 – 21 พ.ย. 2026' | '28 ต.ค. – 3 พ.ย. 2026' */
export function fmtRange(from, to) {
  if (!from && !to) return 'ทุกวันที่'
  if (!to || !from || from === to) return fmtDate(from || to)
  const a = parseYmd(from)
  const b = parseYmd(to)
  if (!a || !b) return `${from} – ${to}`
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${TH_MONTHS[b.m - 1]} ${b.y}`
  if (a.y === b.y) return `${a.d} ${TH_MONTHS[a.m - 1]} – ${b.d} ${TH_MONTHS[b.m - 1]} ${b.y}`
  return `${fmtDate(from)} – ${fmtDate(to)}`
}

/**
 * Split a datetime string for display. Txn times are local
 * 'YYYY-MM-DD HH:MM:SS' and are shown as-is. ISO strings carrying a zone
 * ('…Z' / '…+07:00') are converted to Asia/Bangkok.
 */
function splitDateTime(s) {
  if (!s) return null
  const str = String(s)
  if (str.includes('T') && /([zZ]|[+-]\d{2}:?\d{2})$/.test(str)) {
    const d = new Date(str)
    if (!Number.isNaN(d.getTime())) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
      }).formatToParts(d)
      const g = (t) => parts.find((p) => p.type === t)?.value
      const hh = g('hour') === '24' ? '00' : g('hour')
      return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${hh}:${g('minute')}:${g('second')}` }
    }
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/.exec(str)
  if (!m) return null
  return { date: m[1], time: m[2] || '' }
}

/** '2026-11-21 07:00:46' → '21 พ.ย. 2026 07:00:46' */
export function fmtDateTime(s) {
  const p = splitDateTime(s)
  if (!p) return s || '–'
  return `${fmtDate(p.date)}${p.time ? ' ' + p.time : ''}`
}
/** '2026-11-21 07:00:46' → '21/11 07:00:46' (sheet style, for tables) */
export function fmtSheetTime(s) {
  const p = splitDateTime(s)
  if (!p) return s || '–'
  const d = parseYmd(p.date)
  return `${String(d.d).padStart(2, '0')}/${String(d.m).padStart(2, '0')}${p.time ? ' ' + p.time : ''}`
}

/** "5 นาทีที่แล้ว" style relative time (falls back to the full date). */
export function fmtRelative(s) {
  const p = splitDateTime(s)
  if (!p) return '–'
  const [hh = 0, mi = 0, ss = 0] = (p.time || '00:00:00').split(':').map(Number)
  const d = parseYmd(p.date)
  const ts = new Date(d.y, d.m - 1, d.d, hh, mi, ss).getTime()
  const diff = (Date.now() - ts) / 1000
  if (diff < 0 || diff > 7 * 86400) return fmtDateTime(s)
  if (diff < 60) return 'เมื่อสักครู่'
  if (diff < 3600) return `${Math.floor(diff / 60)} นาทีที่แล้ว`
  if (diff < 86400) return `${Math.floor(diff / 3600)} ชั่วโมงที่แล้ว`
  return `${Math.floor(diff / 86400)} วันที่แล้ว`
}

export function initials(name) {
  const s = String(name || '?').trim()
  return s ? s.slice(0, 1).toUpperCase() : '?'
}

/** Is a value "present" for display purposes? */
export const present = (v) => v !== null && v !== undefined && v !== ''
