// ทะเบียนบัญชี (daily roster) + Master Mapping helpers shared by the register views.
import { CircleCheck, Hourglass, ImageUp, Minus, OctagonX, PenLine, Sheet, ShieldAlert, ShieldCheck, ShieldQuestion, ShieldX, Terminal, TriangleAlert } from 'lucide-react'

export const SIDE_META = {
  front: { key: 'front', th: 'หน้าบ้าน', en: 'Front office' },
  back: { key: 'back', th: 'หลังบ้าน', en: 'Back office' },
}

export const ACCOUNT_STATUSES = ['หลัก', 'สำรอง', 'ห้ามใช้']
/** accounts.txn_type — what the wallet is used for (ตาม PEDPRO จัดการธนาคาร). */
export const ACCOUNT_TXN_TYPES = ['ฝาก+ถอน', 'ถอน', 'ฝาก']

/** RosterRow.source → how the row got here (shown subtly). */
export const ROSTER_SOURCE = {
  sheet: { th: 'นำเข้าจากชีท', icon: Sheet },
  api: { th: 'API', icon: Terminal },
  image: { th: 'อ่านจากรูป', icon: ImageUp },
  manual: { th: 'แก้ในระบบ', icon: PenLine },
}

/** Quick fills for the free-text fields (the time is filled with "now", then edited). */
export const STATEMENT_SUGGESTIONS = [
  { label: 'คลิป ส่ง HH:MM', make: (t) => `คลิป ส่ง ${t}` },
  { label: 'PDF ส่ง HH:MM', make: (t) => `PDF ส่ง ${t}` },
  { label: 'ยังไม่ส่ง', make: () => 'ยังไม่ส่ง' },
]
export const CHECK_STATUS_SUGGESTIONS = ['ตรวจแล้ว (PEDPRO+คลิป)', 'ตรวจได้เฉพาะฝั่งระบบ', 'รอหลังบ้าน', 'รอ Statement']

/**
 * RosterSummary brand result → pill. Text always present (never color alone).
 * Server order: violation > review > pending > pass (pending = no open case, some rows still รอตรวจคลิป).
 */
export const SUMMARY_RESULT = {
  pass: { key: 'pass', th: 'ผ่าน', icon: CircleCheck },
  review: { key: 'review', th: 'REVIEW', icon: TriangleAlert },
  violation: { key: 'violation', th: 'VIOLATION', icon: OctagonX },
  pending: { key: 'pending', th: 'รอตรวจคลิป', icon: Hourglass },
  none: { key: 'none', th: 'ไม่มีรายการ', icon: Minus },
}

/** Current Bangkok time as HH:MM. */
export function nowHHMM() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY' (sheet style, used in the copied summary text). */
export function slashDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || ''
}

/** 'SF, TD, KB และ SM' */
export function joinThai(list) {
  if (!list?.length) return ''
  if (list.length === 1) return list[0]
  return `${list.slice(0, -1).join(', ')} และ ${list[list.length - 1]}`
}

/** Shift text for headers: '07:00–19:00' → 'กะ 07:00–19:00', 'กะเช้า' stays. */
export function shiftLabel(shift) {
  if (!shift) return ''
  return /กะ/.test(shift) ? shift : `กะ ${shift}`
}

/** token (code or alias, any case) → canonical brand code, using /api/meta brands. */
export function makeBrandResolver(brands) {
  const map = new Map()
  for (const b of brands || []) {
    map.set(b.code.toUpperCase(), b.code)
    for (const a of String(b.aliases || '').split(/[,\s/]+/).filter(Boolean)) map.set(a.toUpperCase(), b.code)
  }
  return (token) => map.get(String(token || '').trim().toUpperCase()) || null
}

/** Brand text from Master Mapping ('SM / WP', 'TDD') → canonical codes (unknown tokens kept as written). */
export function brandTokens(text, resolve) {
  return String(text || '')
    .split(/[\s,/|+&]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (resolve && resolve(t)) || t.toUpperCase())
}

/** Brand order of /api/meta (sort), unknown brands last. */
export function brandOrder(brands) {
  const idx = new Map((brands || []).map((b, i) => [b.code, i]))
  return (code) => (idx.has(code) ? idx.get(code) : 9999)
}

/** '*1234' from a wallet text or the account code's trailing digits. */
export function shortWallet(wallet, accountCode) {
  const w = String(wallet || '').trim()
  const star = /\*\s*(\d{4,})/.exec(w)
  if (star) return '*' + star[1].slice(-4)
  const digits = w.replace(/\D/g, '')
  if (digits.length >= 4) return '*' + digits.slice(-4)
  if (w) return w
  const tail = /(\d{4})\D*$/.exec(String(accountCode || ''))
  return tail ? '*' + tail[1] : ''
}

const FLAG_ICON = { good: ShieldCheck, warn: ShieldAlert, crit: ShieldX, neutral: ShieldQuestion }

/**
 * Master Mapping problems of one roster row (from mapping_status / mapping_brand).
 * Returns [{ tone, icon, label, hint }] — never empty.
 */
export function rosterFlags(row, resolve) {
  if (!row.account_code) {
    return [{ tone: 'neutral', icon: FLAG_ICON.neutral, label: 'ไม่ระบุรหัสบัญชี', hint: 'ยังไม่ได้ระบุรหัสบัญชี จึงเทียบกับ Master Mapping ไม่ได้' }]
  }
  if (!row.mapping_status) {
    return [{ tone: 'crit', icon: FLAG_ICON.crit, label: 'ไม่อยู่ใน Mapping', hint: 'ไม่พบรหัสบัญชีนี้ใน Master Mapping (บัญชีที่อนุญาต)' }]
  }
  const flags = []
  if (row.mapping_status === 'ห้ามใช้') flags.push({ tone: 'crit', icon: FLAG_ICON.crit, label: 'ห้ามใช้', hint: 'บัญชีห้ามใช้ตาม Master Mapping' })
  else if (row.mapping_status === 'สำรอง') flags.push({ tone: 'warn', icon: FLAG_ICON.warn, label: 'สำรอง', hint: 'บัญชีสำรองตาม Master Mapping — ตรวจสอบเหตุผลที่ใช้' })
  if (row.mapping_brand && row.brand && !brandTokens(row.mapping_brand, resolve).includes(row.brand)) {
    flags.push({ tone: 'warn', icon: FLAG_ICON.warn, label: `แบรนด์ไม่ตรง (${row.mapping_brand})`, hint: `Master Mapping ระบุบัญชีนี้ให้แบรนด์ ${row.mapping_brand} แต่ทะเบียนลงไว้ที่ ${row.brand}` })
  }
  if (!flags.length) {
    const main = row.mapping_status === 'หลัก'
    flags.push({ tone: main ? 'good' : 'neutral', icon: main ? FLAG_ICON.good : FLAG_ICON.neutral, label: row.mapping_status, hint: 'สถานะตาม Master Mapping' })
  }
  return flags
}
