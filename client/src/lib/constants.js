import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CircleCheck,
  CircleCheckBig,
  CircleDot,
  Clock,
  Layers,
  Megaphone,
  OctagonX,
  TriangleAlert,
} from 'lucide-react'

/** Audit results. Color by result; always shown with icon + label. */
export const RESULTS = ['MATCH', 'REVIEW', 'VIOLATION']
export const RESULT_META = {
  MATCH: { key: 'MATCH', th: 'ตรวจผ่าน', icon: CircleCheck, tone: 'good' },
  REVIEW: { key: 'REVIEW', th: 'ต้องตรวจเพิ่ม', icon: TriangleAlert, tone: 'warn' },
  VIOLATION: { key: 'VIOLATION', th: 'ผิดกฎ', icon: OctagonX, tone: 'crit' },
}

/** Case workflow for non-MATCH rows. Deliberately not status-colored. */
export const CASES = ['open', 'checking', 'resolved']
export const CASE_META = {
  open: { key: 'open', th: 'เปิด', long: 'เปิด (รอตรวจ)', icon: CircleDot, tone: 'accent' },
  checking: { key: 'checking', th: 'กำลังตรวจ', long: 'กำลังตรวจสอบ', icon: Clock, tone: 'info' },
  resolved: { key: 'resolved', th: 'ปิดแล้ว', long: 'ปิดเคสแล้ว', icon: CircleCheckBig, tone: 'neutral' },
}

export const DEPARTMENTS = ['deposit', 'withdraw', 'marketing', 'other']
export const DEPT_META = {
  deposit: { key: 'deposit', th: 'ฝ่ายฝาก', short: 'ฝาก', en: 'Deposit', icon: ArrowDownToLine, path: '/truewallet/front/deposit' },
  withdraw: { key: 'withdraw', th: 'ฝ่ายถอน', short: 'ถอน', en: 'Withdrawal', icon: ArrowUpFromLine, path: '/truewallet/front/withdraw' },
  marketing: { key: 'marketing', th: 'ฝ่ายการตลาด', short: 'การตลาด', en: 'Marketing', icon: Megaphone, path: '/marketing' },
  other: { key: 'other', th: 'ฝ่ายอื่นๆ', short: 'อื่นๆ', en: 'Other', icon: Layers, path: '/other' },
}

export const TXN_TYPE_ICON = { ฝาก: ArrowDownToLine, ถอน: ArrowUpFromLine, โอนทุน: ArrowLeftRight }

/** Master Mapping account status. null = not in mapping (flag red). */
export function accountStatusMeta(status) {
  if (status === 'หลัก') return { tone: 'good', label: 'หลัก', hint: 'บัญชีหลักใน Master Mapping' }
  if (status === 'สำรอง') return { tone: 'warn', label: 'สำรอง', hint: 'บัญชีสำรอง — ตรวจสอบการใช้งาน' }
  if (status === 'ห้ามใช้') return { tone: 'crit', label: 'ห้ามใช้', hint: 'บัญชีห้ามใช้ตาม Master Mapping' }
  if (status) return { tone: 'neutral', label: status, hint: 'สถานะตาม Master Mapping' }
  return { tone: 'crit', label: 'ไม่อยู่ใน Mapping', hint: 'ไม่พบรหัสบัญชีนี้ใน Master Mapping' }
}

export const ROLE_META = {
  admin: { th: 'ผู้ดูแลระบบ', en: 'Admin' },
  auditor: { th: 'ผู้ตรวจสอบ', en: 'Auditor' },
  viewer: { th: 'ผู้ชม (อ่านอย่างเดียว)', en: 'Viewer' },
}

export const SYNC_INTERVALS = [
  { value: 0, label: 'ปิด' },
  { value: 5, label: 'ทุก 5 นาที' },
  { value: 10, label: 'ทุก 10 นาที' },
  { value: 15, label: 'ทุก 15 นาที' },
  { value: 30, label: 'ทุก 30 นาที' },
  { value: 60, label: 'ทุก 60 นาที' },
]

/** Status colors for charts — fixed across themes (dataviz status palette). */
export const STATUS_HEX = { MATCH: '#0aac23', REVIEW: '#fbb315', VIOLATION: '#dc3c3d' }
