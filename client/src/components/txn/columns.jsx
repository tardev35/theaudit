import { Copy, ShieldAlert, ShieldX } from 'lucide-react'
import { CASE_META, DEPT_META, TXN_TYPE_ICON, accountStatusMeta, hasCase } from '../../lib/constants'
import { fmtAmount, fmtDateTime, fmtSheetTime, isNum } from '../../lib/format'
import { BrandTag, CaseBadge, DeptChip, ResultBadge, SlipDupBadge, isDupSlip } from '../ui/badges'
import { Dash, TONE_TEXT, Trunc, cx } from '../ui/ui'

/** system vs slip/clip mismatch (both present and different) */
export function mismatch(a, b) {
  return isNum(a) && isNum(b) && Math.abs(a - b) > 0.004
}
export function amountMismatch(r) {
  return mismatch(r.system_amount, r.clip_amount) || mismatch(r.system_amount, r.slip_amount)
}

const DEPT_SHORT = Object.fromEntries(Object.values(DEPT_META).map((d) => [d.key, d.short]))

const MISMATCH_CELL = 'bg-crit-soft font-semibold text-crit-ink!'

function Text({ v, className }) {
  if (v === null || v === undefined || v === '') return <Dash />
  return <Trunc className={className}>{String(v)}</Trunc>
}

function Amount({ v }) {
  return isNum(v) ? <span>{fmtAmount(v)}</span> : <Dash />
}

function AccountCell({ r }) {
  if (!r.account_code) return <Dash />
  const m = accountStatusMeta(r.account_status)
  const Icon = m.tone === 'crit' ? ShieldX : m.tone === 'warn' ? ShieldAlert : null
  return (
    <span className="flex min-w-0 items-center gap-1" title={`${r.account_code} — ${m.hint}`}>
      {Icon && <Icon className={cx('size-3.5 shrink-0', TONE_TEXT[m.tone])} aria-label={m.label} />}
      <span className="truncate">{r.account_code}</span>
    </span>
  )
}

function TypeCell({ v }) {
  if (!v) return <Dash />
  const Icon = TXN_TYPE_ICON[v]
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {Icon && <Icon className="size-3.5 text-muted" aria-hidden />}
      {v}
    </span>
  )
}

/** Verdict + case icon (REVIEW / VIOLATION only); a duplicated slip wraps onto its own line. */
function ResultCell({ r, showCase = true }) {
  const c = showCase && hasCase(r.result) ? CASE_META[r.case_status] : null
  const CIcon = c?.icon
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
      <ResultBadge result={r.result} label={r.result_label} size="xs" />
      {CIcon && <CIcon className={cx('size-3.5 shrink-0', TONE_TEXT[c.tone])} aria-label={`เคส: ${c.th}`} title={`เคส: ${c.th}`} />}
      <SlipDupBadge txn={r} />
    </span>
  )
}

function SlipRefCell({ r }) {
  if (!r.slip_ref) return <Dash />
  return (
    <span className="flex min-w-0 items-center gap-1">
      {isDupSlip(r) && <Copy className="size-3.5 shrink-0" aria-hidden />}
      <span className="truncate tabular-nums">{r.slip_ref}</span>
      {isDupSlip(r) && <span className="shrink-0 text-[11px]">×{r.slip_ref_count}</span>}
    </span>
  )
}

/** All column definitions; pages pick and order them. */
export const COL = {
  time: { key: 'time', header: 'เวลา', width: 116, sortKey: 'txn_at', render: (r) => <span className="tabular-nums whitespace-nowrap">{fmtSheetTime(r.txn_at)}</span> },
  datetime: { key: 'datetime', header: 'วันเวลาระบบ', width: 160, sortKey: 'txn_at', render: (r) => <span className="tabular-nums whitespace-nowrap">{fmtDateTime(r.txn_at)}</span> },
  brand: { key: 'brand', header: 'แบรนด์', width: 88, sortKey: 'brand', align: 'center', render: (r) => <BrandTag code={r.brand} /> },
  dept: { key: 'dept', header: 'ฝ่าย', width: 80, render: (r) => <DeptChip dept={r.department} /> },
  type: { key: 'type', header: 'ประเภท', width: 84, render: (r) => <TypeCell v={r.txn_type} /> },
  account: { key: 'account', header: 'รหัสบัญชี', width: 168, render: (r) => <AccountCell r={r} /> },
  wallet: { key: 'wallet', header: 'บัญชี TrueMoney', width: 190, render: (r) => <Text v={r.wallet_account} /> },
  system: {
    key: 'system', header: 'ยอดระบบ', width: 96, align: 'right', sortKey: 'system_amount',
    render: (r) => <Amount v={r.system_amount} />,
    cellClass: (r) => (amountMismatch(r) ? MISMATCH_CELL : ''),
    cellTitle: (r) => (amountMismatch(r) ? 'ยอดระบบไม่ตรงกับยอดในสลิป/คลิป' : undefined),
  },
  slip: {
    key: 'slip', header: 'ยอดในสลิป Telegram', width: 104, align: 'right', title: 'ยอดในสลิป Telegram',
    render: (r) => <Amount v={r.slip_amount} />,
    cellClass: (r) => (mismatch(r.system_amount, r.slip_amount) ? MISMATCH_CELL : ''),
    cellTitle: (r) => (mismatch(r.system_amount, r.slip_amount) ? 'ยอดในสลิปไม่ตรงกับยอดระบบ' : undefined),
  },
  slipInfo: { key: 'slipInfo', header: 'เวลาสลิป / บัญชีผู้โอน', width: 180, render: (r) => <Text v={r.slip_info} /> },
  slipRef: {
    key: 'slipRef', header: 'เลขอ้างอิงสลิป', width: 150,
    render: (r) => <SlipRefCell r={r} />,
    cellClass: (r) => (isDupSlip(r) ? MISMATCH_CELL : ''),
    cellTitle: (r) => (isDupSlip(r) ? `สลิปซ้ำ: เลขอ้างอิงนี้ถูกใช้กับ ${r.slip_ref_count} รายการ — อาจเป็นสลิปปลอม` : r.slip_ref || undefined),
  },
  clip: {
    key: 'clip', header: 'ยอดในคลิป', width: 96, align: 'right', sortKey: 'clip_amount',
    render: (r) => <Amount v={r.clip_amount} />,
    cellClass: (r) => (mismatch(r.system_amount, r.clip_amount) ? MISMATCH_CELL : ''),
    cellTitle: (r) => (mismatch(r.system_amount, r.clip_amount) ? 'ยอดในคลิปไม่ตรงกับยอดระบบ' : undefined),
  },
  amount: { key: 'amount', header: 'ยอดเงิน', width: 104, align: 'right', sortKey: 'amount', render: (r) => <Amount v={r.amount} /> },
  username: { key: 'username', header: 'Username', width: 132, render: (r) => <Text v={r.username} /> },
  customer: { key: 'customer', header: 'ชื่อลูกค้า', width: 160, render: (r) => <Text v={r.customer_name} /> },
  customerWd: { key: 'customerWd', header: 'ชื่อลูกค้า / ผู้รับ', width: 160, render: (r) => <Text v={r.customer_name} /> },
  channel: { key: 'channel', header: 'ช่องทาง', width: 128, render: (r) => <Text v={r.channel} /> },
  channelWd: { key: 'channelWd', header: 'ช่องทาง / คิว', width: 150, render: (r) => <Text v={r.channel} /> },
  result: { key: 'result', header: 'ผลตรวจ', width: 138, sortKey: 'result', render: (r) => <ResultCell r={r} /> },
  resultOnly: { key: 'resultOnly', header: 'ผลตรวจ', width: 124, sortKey: 'result', render: (r) => <ResultCell r={r} showCase={false} /> },
  deptType: {
    key: 'deptType', header: 'ฝ่าย / ประเภท', width: 132,
    render: (r) => (
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <DeptChip dept={r.department} />
        {r.txn_type && r.txn_type !== DEPT_SHORT[r.department] && <span className="truncate text-xs text-muted">{r.txn_type}</span>}
      </span>
    ),
  },
  case: { key: 'case', header: 'สถานะเคส', width: 112, sortKey: 'case_status', render: (r) => <CaseBadge status={r.case_status} /> },
  caseBy: { key: 'caseBy', header: 'ผู้ดูแลเคส', width: 110, render: (r) => <Text v={r.case_by} className="text-muted" /> },
  detail: { key: 'detail', header: 'รายละเอียด', minWidth: 240, render: (r) => <Text v={r.detail} className="text-muted group-hover:text-fg" /> },
}

// Sheet order. Time is pinned left and the verdict pinned right while the wide sheet scrolls.
const pin = (k) => (k === 'time' ? { ...COL.time, stickyLeft: true } : k === 'result' ? { ...COL.result, stickyRight: true } : COL[k])
export const DEPOSIT_COLUMNS = ['time', 'brand', 'account', 'wallet', 'system', 'clip', 'username', 'customer', 'channel', 'result', 'detail'].map(pin)
export const WITHDRAW_COLUMNS = ['time', 'brand', 'type', 'account', 'wallet', 'system', 'slip', 'slipInfo', 'slipRef', 'clip', 'username', 'customerWd', 'channelWd', 'result', 'detail'].map(pin)
// most informative columns first so a narrow screen scrolls away the least useful ones
export const EXCEPTION_COLUMNS = ['datetime', 'brand', 'deptType', 'amount', 'resultOnly', 'case', 'detail', 'account', 'caseBy'].map((k) => COL[k])
export const LATEST_COLUMNS = ['time', 'brand', 'deptType', 'amount', 'resultOnly', 'case', 'detail'].map((k) => COL[k])
