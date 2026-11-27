import { CircleHelp, Copy, ShieldCheck, ShieldX, ShieldAlert, ShieldQuestion } from 'lucide-react'
import { CASE_META, DEPT_META, RESULT_META, ROLE_META, accountStatusMeta } from '../../lib/constants'
import { Badge, cx } from './ui'

/** Result badge: colored by `result`, text = sheet label (may differ, e.g. 'ไม่ได้โอน'). */
export function ResultBadge({ result, label, size = 'sm', className }) {
  const meta = RESULT_META[result]
  if (!meta) return <Badge tone="neutral" icon={CircleHelp} size={size}>{label || result || '–'}</Badge>
  // PENDING rows may come with an empty label (empty result = PENDING) or the raw code — show the Thai label.
  const text = label && label !== result ? label : meta.label
  return (
    <Badge tone={meta.tone} icon={meta.icon} size={size} className={className} title={text === result || text === meta.th ? `${result} — ${meta.th}` : `${text} (${result} — ${meta.th})`}>
      {text}
    </Badge>
  )
}

/** One slip reference claimed by several rows (`slip_ref_count > 1`) — strong fake-slip signal. */
export function isDupSlip(t) {
  return !!t?.slip_ref && (t.slip_ref_count || 0) > 1
}

export function SlipDupBadge({ txn, size = 'xs', className }) {
  if (!isDupSlip(txn)) return null
  return (
    <Badge
      tone="crit"
      icon={Copy}
      size={size}
      className={className}
      title={`สลิปซ้ำ: เลขอ้างอิง ${txn.slip_ref} ถูกใช้กับ ${txn.slip_ref_count} รายการ — อาจเป็นสลิปปลอม`}
    >
      สลิปซ้ำ ×{txn.slip_ref_count}
    </Badge>
  )
}

export function CaseBadge({ status, size = 'xs' }) {
  const meta = CASE_META[status]
  if (!meta) return <span className="text-xs text-subtle">–</span>
  return (
    <Badge tone={meta.tone} icon={meta.icon} size={size} title={meta.long}>
      {meta.th}
    </Badge>
  )
}

const ACCOUNT_ICON = { good: ShieldCheck, warn: ShieldAlert, crit: ShieldX, neutral: ShieldQuestion }

export function AccountStatusBadge({ status, size = 'xs', wrongBrand }) {
  const m = wrongBrand ? { tone: 'crit', label: 'ผิดแบรนด์', hint: wrongBrand } : accountStatusMeta(status)
  return (
    <Badge tone={m.tone} icon={ACCOUNT_ICON[m.tone]} size={size} title={m.hint}>
      {m.label}
    </Badge>
  )
}

export function DeptChip({ dept, className }) {
  const m = DEPT_META[dept]
  if (!m) return <span className="text-xs text-subtle">{dept || '–'}</span>
  const Icon = m.icon
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-1.5 py-px text-[11px] font-medium whitespace-nowrap text-fg', className)}>
      <Icon className="size-3 text-muted" aria-hidden />
      {m.short}
    </span>
  )
}

export function BrandTag({ code, className }) {
  if (!code) return <span className="text-subtle">–</span>
  return (
    <span className={cx('inline-flex min-w-[2.25rem] items-center justify-center rounded-md bg-accent-soft px-1.5 py-px text-[11px] font-bold tracking-wide text-accent-ink', className)}>
      {code}
    </span>
  )
}

export function RoleBadge({ role }) {
  const tone = role === 'admin' ? 'accent' : role === 'auditor' ? 'info' : 'neutral'
  return (
    <Badge tone={tone} size="xs">
      {ROLE_META[role]?.th || role}
    </Badge>
  )
}
