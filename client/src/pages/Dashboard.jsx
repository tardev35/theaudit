import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpFromLine,
  Building2,
  ChartColumn,
  CircleCheck,
  Database,
  FileWarning,
  Headset,
  Hourglass,
  Landmark,
  Minus,
  OctagonX,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Upload,
  Wallet,
} from 'lucide-react'
import SegmentBar from '../components/charts/SegmentBar'
import StatusLegend from '../components/charts/StatusLegend'
import TrendChart, { TrendTable } from '../components/charts/TrendChart'
import DataTable from '../components/txn/DataTable'
import { LATEST_COLUMNS } from '../components/txn/columns'
import TxnDrawer from '../components/txn/TxnDrawer'
import { AccountStatusBadge, BrandTag } from '../components/ui/badges'
import { Button, Card, CardHeader, EmptyState, ErrorBanner, LoadingBlock, SegmentedControl, Stale, cx } from '../components/ui/ui'
import { qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { DEPT_META, RESULT_META, exceptionCount } from '../lib/constants'
import { useFilters } from '../lib/filters'
import { fmtDate, fmtInt, fmtMoney, fmtPct, fmtRange, fmtShare, isNum, pct } from '../lib/format'
import { useApi } from '../lib/useApi'

/* ------------------------------------------------------------------ KPI */
const KPI_COLOR = { accent: 'var(--accent)', good: 'var(--good)', warn: 'var(--warn)', crit: 'var(--crit)', pending: 'var(--pending)' }

function Delta({ value, unit = '%', upIsGood, digits = 1 }) {
  if (!isNum(value)) return null
  const flat = Math.abs(value) < 0.05
  const up = value > 0
  const Icon = flat ? Minus : up ? TrendingUp : TrendingDown
  let tone = 'text-muted'
  if (!flat && upIsGood !== undefined) tone = up === upIsGood ? 'text-good-ink' : 'text-crit-ink'
  return (
    <span className={cx('inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap', tone)}>
      <Icon className="size-3.5" aria-hidden />
      {flat ? '0' : (up ? '+' : '') + value.toFixed(digits)}
      {unit}
    </span>
  )
}

function KpiCard({ tone, icon: Icon, label, code, value, share, delta, footnote }) {
  return (
    <div className="kpi-tile relative overflow-hidden rounded-2xl border p-4 shadow-card" style={{ '--kpi': KPI_COLOR[tone] }}>
      <div className="flex items-center gap-3.5">
        <span
          className="flex size-12 shrink-0 items-center justify-center rounded-full shadow-[0_8px_20px_-10px_var(--kpi)]"
          style={{ background: 'var(--kpi)', color: tone === 'warn' ? '#0b0b0b' : '#ffffff' }}
        >
          <Icon className="size-6" aria-hidden strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[13px] font-medium text-fg/85">{label}</p>
            {code && <span className="shrink-0 rounded border border-line-strong/70 px-1 text-[10px] leading-4 font-semibold tracking-wide text-muted">{code}</span>}
          </div>
          <p className="flex items-baseline gap-2 whitespace-nowrap">
            <span className="text-[28px] leading-tight font-bold tracking-tight text-fg">{value}</span>
            {share && <span className="text-[15px] font-semibold text-fg/80">{share}</span>}
          </p>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
        {delta}
        {footnote && (
          <span className="truncate" title={footnote}>
            {footnote}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * Verdict shares are % of ALL rows in range (PENDING included). While rows are still
 * PENDING the verdict mix is incomplete, so the change-vs-previous arrow is hidden.
 */
function KpiRow({ totals, prev, range }) {
  const t = totals
  const hasPrev = prev?.total > 0
  const pending = t.pending || 0
  const comparable = hasPrev && !pending && !prev.pending
  const totalDelta = hasPrev ? ((t.total - prev.total) / prev.total) * 100 : null
  const prevRange = range?.prevFrom ? fmtRange(range.prevFrom, range.prevTo) : ''
  const shareDelta = (k) => (comparable && t.total > 0 ? pct(t[k], t.total) - pct(prev[k], prev.total) : null)
  const statusProps = (k, upIsGood) => ({
    value: fmtInt(t[k]),
    share: fmtShare(t[k], t.total),
    delta: comparable ? <Delta value={shareDelta(k)} unit=" จุด" upIsGood={upIsGood} /> : null,
    footnote: pending
      ? `% ของทั้งหมด · รอตรวจคลิปอีก ${fmtInt(pending)}`
      : hasPrev
        ? `% ของทั้งหมด · ช่วงก่อน ${fmtShare(prev[k], prev.total)}`
        : 'สัดส่วนของรายการทั้งหมด',
  })
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        tone="accent"
        icon={Database}
        label="รายการทั้งหมด"
        value={fmtInt(t.total)}
        delta={totalDelta !== null ? <Delta value={totalDelta} /> : null}
        footnote={hasPrev ? `เทียบกับ ${prevRange} (${fmtInt(prev.total)})` : `ไม่มีข้อมูลช่วงก่อนหน้า${prevRange ? ` (${prevRange})` : ''}`}
      />
      <KpiCard tone="good" icon={CircleCheck} label="ตรวจผ่าน" code="MATCH" {...statusProps('match', true)} />
      <KpiCard tone="warn" icon={TriangleAlert} label="ต้องตรวจเพิ่ม" code="REVIEW" {...statusProps('review', false)} />
      <KpiCard tone="crit" icon={OctagonX} label="ผิดกฎ" code="VIOLATION" {...statusProps('violation', false)} />
    </div>
  )
}

/** รอตรวจคลิป — shown right below the verdict KPIs, never mixed into them. */
function PendingBand({ totals, departments }) {
  const t = totals
  const by = Object.fromEntries((departments || []).map((d) => [d.key, d.pending || 0]))
  const depts = ['deposit', 'withdraw', 'marketing', 'other'].filter((k) => by[k] > 0)
  const decided = (t.total || 0) - (t.pending || 0)
  return (
    <div
      className="kpi-tile flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border px-4 py-3 shadow-card"
      style={{ '--kpi': KPI_COLOR.pending }}
      role="status"
      aria-label={`รอตรวจคลิป ${fmtInt(t.pending)} รายการ จาก ${fmtInt(t.total)} รายการ`}
    >
      <div className="flex items-center gap-3.5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-pending text-white shadow-[0_8px_20px_-10px_var(--kpi)]">
          <Hourglass className="size-5" aria-hidden strokeWidth={2.2} />
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13px] font-medium text-fg/85">
            {RESULT_META.PENDING.th}
            <span className="rounded border border-line-strong/70 px-1 text-[10px] leading-4 font-semibold tracking-wide text-muted">PENDING</span>
          </p>
          <p className="flex items-baseline gap-2 whitespace-nowrap">
            <span className="text-[26px] leading-tight font-bold tracking-tight text-fg">{fmtInt(t.pending)}</span>
            <span className="text-[13px] font-semibold text-fg/80">{fmtShare(t.pending, t.total)} ของรายการทั้งหมด</span>
          </p>
        </div>
      </div>
      <div className="min-w-[240px] flex-1 text-[13px] leading-relaxed">
        <p className="text-fg">ตรวจ PEDPRO + สลิป Telegram แล้ว รอเทียบคลิป Statement ตอนปิดกะ</p>
        <p className="text-xs text-muted">
          ยังไม่มีผลตรวจสุดท้าย — ไม่ใช่เคสและไม่นับเป็นข้อสังเกต · มีผลตรวจแล้ว {fmtInt(decided)} รายการ
          {depts.length > 0 && <> · {depts.map((k) => `${DEPT_META[k].short} ${fmtInt(by[k])}`).join(' · ')}</>}
        </p>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------- departments */
function DeptCard({ d, search, title, subtitle }) {
  const meta = DEPT_META[d.key]
  const Icon = meta.icon
  const exc = exceptionCount(d)
  return (
    <Link
      to={{ pathname: meta.path, search }}
      className="group flex flex-col rounded-2xl border border-line bg-surface-2 p-4 transition hover:border-accent/50 hover:bg-surface-3"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-fg">{title || meta.th}</p>
          <p className="truncate text-xs text-muted">({subtitle || `${meta.en} Audit`})</p>
        </div>
        <span className="rounded-md border border-good/30 bg-good-soft px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-good-ink">ใช้งานอยู่</span>
      </div>
      <div className="mt-4 grid grid-cols-4 divide-x divide-line text-center" title="% คิดจากรายการทั้งหมดของฝ่าย">
        <div className="min-w-0 px-1">
          <p className="truncate text-lg font-bold text-fg">{fmtInt(d.total)}</p>
          <p className="truncate text-[11px] text-muted">รายการ</p>
        </div>
        <div className="min-w-0 px-1">
          <p className="truncate text-lg font-bold text-fg">{fmtShare(d.match, d.total)}</p>
          <p className="truncate text-[11px] text-muted">ตรวจผ่าน</p>
        </div>
        <div className="min-w-0 px-1">
          <p className="truncate text-lg font-bold text-fg">{fmtShare(exc, d.total)}</p>
          <p className="truncate text-[11px] text-muted">มีข้อสังเกต</p>
        </div>
        <div className="min-w-0 px-1">
          <p className="truncate text-lg font-bold text-fg">{fmtShare(d.pending || 0, d.total)}</p>
          <p className="truncate text-[11px] text-muted">รอตรวจคลิป</p>
        </div>
      </div>
      <SegmentBar data={d} className="mt-3" />
      <span className="mt-3 inline-flex items-center gap-1 self-end text-xs font-medium text-accent-ink">
        ดูรายการ <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
    </Link>
  )
}

function FutureDeptCard({ d, badge, text, search, to, icon, title, subtitle }) {
  const meta = DEPT_META[d.key] || {}
  const Icon = icon || meta.icon
  return (
    <Link
      to={{ pathname: to || meta.path, search }}
      className="group flex flex-col rounded-2xl border border-dashed border-line-strong bg-transparent p-4 transition hover:border-accent/50 hover:bg-surface-2"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-3 text-muted">
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-fg/80">{title || meta.th}</p>
          <p className="truncate text-xs text-muted">({subtitle || `${meta.en} ${d.key === 'other' ? 'Departments' : 'Audit'}`})</p>
        </div>
        <span className="rounded-md bg-surface-3 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-muted">{badge}</span>
      </div>
      <p className="mt-4 flex-1 text-[13px] text-muted">{text}</p>
      {d.total > 0 && <p className="mt-2 text-xs text-fg">มีข้อมูลแล้ว {fmtInt(d.total)} รายการ</p>}
      <span className="mt-3 inline-flex items-center gap-1 self-end text-xs font-medium text-muted group-hover:text-accent-ink">
        ดูแผนงาน <ArrowRight className="size-3.5" aria-hidden />
      </span>
    </Link>
  )
}

/** `front` = departments of /stats/overview?side=front (TrueWallet หน้าบ้าน); falls back to all sides while loading. */
function Departments({ departments, front, search }) {
  const by = Object.fromEntries((departments || []).map((d) => [d.key, d]))
  const byFront = front ? Object.fromEntries(front.map((d) => [d.key, d])) : by
  const get = (k) => by[k] || { key: k, total: 0, match: 0, review: 0, violation: 0, pending: 0 }
  const getFront = (k) => byFront[k] || { key: k, total: 0, match: 0, review: 0, violation: 0, pending: 0 }
  return (
    <Card>
      <CardHeader icon={Building2} title="สถานะการตรวจสอบตามฝ่าย" subtitle="Audit status by department" actions={<StatusLegend compact />} />
      <div className="grid gap-3 px-5 pb-5 md:grid-cols-2 2xl:grid-cols-4">
        <DeptCard d={getFront('deposit')} search={search} title="TrueWallet หน้าบ้าน · ฝาก" subtitle="Front office · Deposit Audit" />
        <DeptCard d={getFront('withdraw')} search={search} title="TrueWallet หน้าบ้าน · ถอน" subtitle="Front office · Withdrawal Audit" />
        <FutureDeptCard
          d={{ key: 'back', total: 0 }}
          to="/truewallet/back"
          icon={Headset}
          title="TrueWallet หลังบ้าน"
          subtitle="Back office · chat admins"
          badge="ยังไม่เริ่มตรวจ"
          text="บัญชีของแอดมินตอบแชทลูกค้า — ยังไม่เริ่มตรวจ"
          search={search}
        />
        <FutureDeptCard d={get('marketing')} badge="โมดูลใหม่" text="ตรวจค่าโฆษณา โบนัส และโปรโมชัน เทียบหลักฐานการจ่ายจริง" search={search} />
      </div>
    </Card>
  )
}

/* ---------------------------------------------------------------- trend */
function TrendCard({ trend }) {
  const [view, setView] = useState('chart')
  const days = trend?.length || 0
  return (
    <Card className="xl:col-span-8">
      <CardHeader
        icon={ChartColumn}
        title={`แนวโน้มผลการตรวจสอบรายวัน (${days} วัน)`}
        subtitle={days ? `${fmtDate(trend[0].date)} – ${fmtDate(trend[days - 1].date)}` : 'Daily audit trend'}
        actions={
          <SegmentedControl
            size="sm"
            ariaLabel="มุมมอง"
            value={view}
            onChange={setView}
            options={[
              { value: 'chart', label: 'กราฟ' },
              { value: 'table', label: 'ตาราง' },
            ]}
          />
        }
      />
      <div className="px-5 pb-5">
        <StatusLegend className="mb-3" />
        {view === 'chart' ? <TrendChart data={trend} height={260} /> : <TrendTable data={trend} />}
      </div>
    </Card>
  )
}

/* -------------------------------------------------------------- amounts */
function AmountRow({ icon: Icon, label, count, amount, tone, note }) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span className={cx('mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl', tone === 'warn' ? 'bg-warn-soft text-warn-ink' : 'bg-surface-3 text-muted')}>
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-medium text-fg">{label}</span>
          <span className="shrink-0 text-xs text-muted">{count}</span>
        </p>
        <p className="text-xl leading-snug font-semibold whitespace-nowrap text-fg">
          <span className="mr-0.5 text-sm font-normal text-muted">฿</span>
          {fmtMoney(amount ?? 0)}
        </p>
        {note && <p className="text-xs text-muted">{note}</p>}
      </div>
    </li>
  )
}

function AmountsCard({ totals }) {
  const t = totals
  const exc = exceptionCount(t)
  return (
    <Card className="xl:col-span-4">
      <CardHeader icon={Wallet} title="ยอดเงินในช่วงที่เลือก" subtitle="รวมยอดระบบ (บาท)" />
      <ul className="divide-y divide-line px-5 pb-3">
        <AmountRow icon={ArrowDownToLine} label="ยอดฝาก" count={`${fmtInt(t.depositCount)} รายการ`} amount={t.depositAmount} />
        <AmountRow icon={ArrowUpFromLine} label="ยอดถอน" count={`${fmtInt(t.withdrawCount)} รายการ`} amount={t.withdrawAmount} />
        <AmountRow icon={ArrowLeftRight} label="โอนทุน" count={`${fmtInt(t.capitalCount)} รายการ`} amount={t.capitalAmount} />
        <AmountRow
          icon={TriangleAlert}
          tone="warn"
          label="ยอดที่ต้องตรวจสอบ"
          count={`${fmtInt(exc)} รายการ`}
          amount={t.exceptionAmount}
          note={`ผลตรวจ REVIEW / VIOLATION (ไม่รวมรอตรวจคลิป) · เคสค้างในช่วงนี้ ${fmtInt(t.openCases)}`}
        />
      </ul>
    </Card>
  )
}

/* ------------------------------------------------------- brand compare */
const BRAND_GRID = 'grid-cols-[3rem_1fr_4rem_4.5rem_4.5rem]'

function BrandRow({ b, onPick }) {
  const exc = exceptionCount(b)
  const excPct = pct(exc, b.total)
  return (
    <button
      type="button"
      onClick={() => onPick(b.brand)}
      aria-label={`แบรนด์ ${b.brand}: ${fmtInt(b.total)} รายการ, MATCH ${fmtInt(b.match)}, REVIEW ${fmtInt(b.review)}, VIOLATION ${fmtInt(b.violation)}, รอตรวจคลิป ${fmtInt(b.pending || 0)}, ข้อสังเกต ${fmtPct(excPct)} — คลิกเพื่อกรองแบรนด์นี้`}
      className={cx('group grid w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-surface-2', BRAND_GRID)}
    >
      <BrandTag code={b.brand} className="group-hover:ring-1 group-hover:ring-accent/40" />
      <SegmentBar data={b} />
      <span className="text-right text-sm font-semibold text-fg tabular-nums">{fmtInt(b.total)}</span>
      <span className={cx('text-right text-sm tabular-nums', excPct >= 20 ? 'font-semibold text-fg' : 'text-muted')}>{fmtPct(excPct)}</span>
      <span className={cx('text-right text-sm tabular-nums', b.pending ? 'font-semibold text-pending-ink' : 'text-subtle')}>{b.pending ? fmtInt(b.pending) : '–'}</span>
    </button>
  )
}

function BrandCompare({ brands, allBrands, onPick }) {
  const [order, setOrder] = useState('brand')
  const sorted = useMemo(() => {
    const list = [...(brands || [])]
    if (order === 'exc') list.sort((a, b) => (pct(exceptionCount(b), b.total) || 0) - (pct(exceptionCount(a), a.total) || 0))
    return list
  }, [brands, order])
  const half = Math.ceil(sorted.length / 2)
  const cols = sorted.length > 6 ? [sorted.slice(0, half), sorted.slice(half)] : [sorted]
  const withData = new Set((brands || []).map((b) => b.brand))
  const missing = (allBrands || []).filter((b) => !withData.has(b.code)).map((b) => b.code)

  const head = (
    <div className={cx('grid gap-3 px-2 pb-1 text-[11px] font-semibold text-muted', BRAND_GRID)}>
      <span>แบรนด์</span>
      <span>สัดส่วนผลตรวจ (% ของทั้งหมด)</span>
      <span className="text-right">รายการ</span>
      <span className="text-right">% ข้อสังเกต</span>
      <span className="text-right">รอตรวจคลิป</span>
    </div>
  )

  return (
    <Card>
      <CardHeader
        icon={Building2}
        title="เปรียบเทียบรายแบรนด์"
        subtitle="สัดส่วน MATCH / REVIEW / VIOLATION / รอตรวจคลิป ต่อแบรนด์ · คลิกแถวเพื่อกรองเฉพาะแบรนด์นั้น"
        actions={
          <SegmentedControl
            size="sm"
            ariaLabel="เรียงลำดับ"
            value={order}
            onChange={setOrder}
            options={[
              { value: 'brand', label: 'ตามแบรนด์' },
              { value: 'exc', label: '% ข้อสังเกต' },
            ]}
          />
        }
      />
      <div className="px-5 pb-4">
        <StatusLegend className="mb-3" />
        {sorted.length ? (
          <div className={cx('grid gap-x-8', cols.length > 1 && 'lg:grid-cols-2')}>
            {cols.map((c, i) => (
              <div key={i} className={cx(i > 0 && 'mt-3 lg:mt-0')}>
                {head}
                {c.map((b) => (
                  <BrandRow key={b.brand} b={b} onPick={onPick} />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted">ไม่มีข้อมูลแบรนด์ในช่วงนี้</p>
        )}
        {missing.length > 0 && sorted.length > 0 && (
          <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
            ยังไม่มีข้อมูลในช่วงนี้: <span className="font-medium text-fg/80">{missing.join(' · ')}</span>
          </p>
        )}
      </div>
    </Card>
  )
}

/* ----------------------------------------------------- accounts (brand) */
function accountFlag(a, brand) {
  if (!a.account_code) return { tone: 'neutral' }
  if (a.mappingBrand && a.mappingBrand !== (a.brand || brand)) return { tone: 'crit', wrongBrand: `บัญชีนี้อยู่ในแบรนด์ ${a.mappingBrand} ตาม Master Mapping` }
  if (!a.mappingStatus || a.mappingStatus === 'ห้ามใช้') return { tone: 'crit' }
  if (a.mappingStatus === 'สำรอง') return { tone: 'warn' }
  return { tone: 'good' }
}

function AccountsCard({ brand, from, to }) {
  const { data, error, refreshing, initial, reload } = useApi(`/reports/accounts${qs({ brand, from, to })}`)
  const rows = data?.rows || []
  const flagged = rows.filter((a) => ['crit', 'warn'].includes(accountFlag(a, brand).tone)).length
  return (
    <Card>
      <CardHeader
        icon={Landmark}
        title={`บัญชีที่ใช้ · แบรนด์ ${brand}`}
        subtitle={`${fmtInt(rows.length)} บัญชีในช่วง ${fmtRange(from, to)}${flagged ? ` · ต้องตรวจสอบ ${flagged} บัญชี` : ''}`}
      />
      <div className="px-5 pb-5">
        <ErrorBanner error={error} onRetry={reload} className="mb-3" />
        {initial ? (
          <LoadingBlock />
        ) : (
          <Stale active={refreshing}>
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[13px]">
                <thead>
                  <tr className="text-xs text-muted">
                    <th className="border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">บัญชี</th>
                    <th className="border-b border-line bg-surface-2 px-3 py-2 text-right font-semibold">รายการ</th>
                    <th className="border-b border-line bg-surface-2 px-3 py-2 text-right font-semibold">ฝาก</th>
                    <th className="border-b border-line bg-surface-2 px-3 py-2 text-right font-semibold">ยอดฝาก</th>
                    <th className="border-b border-line bg-surface-2 px-3 py-2 text-right font-semibold">ถอน</th>
                    <th className="border-b border-line bg-surface-2 px-3 py-2 text-right font-semibold">ยอดถอน</th>
                    <th className="w-40 border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">ผลตรวจ</th>
                    <th className="border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">สถานะ Mapping</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a, i) => {
                    const f = accountFlag(a, brand)
                    return (
                      <tr
                        key={a.account_code || `none-${i}`}
                        className={cx(
                          'hover:bg-surface-2',
                          f.tone === 'crit' && 'shadow-[inset_3px_0_0_var(--crit)]',
                          f.tone === 'warn' && 'shadow-[inset_3px_0_0_var(--warn)]',
                        )}
                      >
                        <td className="max-w-[280px] border-b border-line px-3 py-2">
                          <p className="truncate font-medium text-fg" title={a.account_code || ''}>
                            {a.account_code || <span className="text-muted">(ไม่ระบุรหัสบัญชี)</span>}
                          </p>
                          {a.wallet_account && (
                            <p className="truncate text-xs text-muted" title={a.wallet_account}>
                              {a.wallet_account}
                            </p>
                          )}
                        </td>
                        <td className="border-b border-line px-3 py-2 text-right font-semibold tabular-nums">{fmtInt(a.total)}</td>
                        <td className="border-b border-line px-3 py-2 text-right tabular-nums">{fmtInt(a.depositCount)}</td>
                        <td className="border-b border-line px-3 py-2 text-right tabular-nums">{fmtMoney(a.depositAmount)}</td>
                        <td className="border-b border-line px-3 py-2 text-right tabular-nums">{fmtInt(a.withdrawCount)}</td>
                        <td className="border-b border-line px-3 py-2 text-right tabular-nums">{fmtMoney(a.withdrawAmount)}</td>
                        <td className="border-b border-line px-3 py-2">
                          <SegmentBar data={a} />
                          <p className="mt-1 text-[11px] text-muted tabular-nums">
                            M {fmtInt(a.match)} · R {fmtInt(a.review)} · V {fmtInt(a.violation)}
                            {a.pending > 0 && <> · รอคลิป {fmtInt(a.pending)}</>}
                          </p>
                        </td>
                        <td className="border-b border-line px-3 py-2">
                          {a.account_code ? (
                            <AccountStatusBadge status={a.mappingStatus} wrongBrand={f.wrongBrand} />
                          ) : (
                            <span className="text-xs text-muted">ไม่ระบุบัญชี (เช่น โอนมือ)</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!rows.length && <p className="py-8 text-center text-sm text-muted">ไม่มีข้อมูลบัญชีในช่วงนี้</p>}
            </div>
          </Stale>
        )}
      </div>
    </Card>
  )
}

/* ---------------------------------------------------- latest exceptions */
function LatestExceptions({ rows, search, onOpen }) {
  return (
    <Card>
      <CardHeader
        icon={FileWarning}
        title="รายการที่มีข้อสังเกต (ล่าสุด)"
        subtitle="8 รายการล่าสุดที่ผลตรวจเป็น REVIEW / VIOLATION (ไม่รวมรอตรวจคลิป)"
        actions={
          <Link to={{ pathname: '/exceptions', search }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-accent-ink hover:bg-accent-soft">
            ดูทั้งหมด <ArrowRight className="size-4" aria-hidden />
          </Link>
        }
      />
      <div className="border-t border-line">
        <DataTable
          columns={LATEST_COLUMNS}
          rows={rows || []}
          onRowClick={onOpen}
          maxHeight="none"
          empty={<EmptyState compact icon={CircleCheck} title="ไม่มีรายการที่มีข้อสังเกตในช่วงนี้" />}
        />
      </div>
    </Card>
  )
}

/* ----------------------------------------------------------------- page */
export default function Dashboard() {
  const { brand, from, to, setFilters, globalSearch } = useFilters()
  const { brands: allBrands, latestDate, can } = useAuth()
  const { data, error, initial, refreshing, reload, mutate } = useApi(`/stats/overview${qs({ brand, from, to })}`)
  // TrueWallet หน้าบ้าน cards count front-side rows only (overview.departments covers both sides).
  const front = useApi(`/stats/overview${qs({ side: 'front', brand, from, to })}`)
  const [open, setOpen] = useState(null)

  if (initial) return <LoadingBlock />

  const totals = data?.totals
  const empty = totals && totals.total === 0
  const onLatest = latestDate && from === latestDate && to === latestDate

  return (
    <div className="flex flex-col gap-5">
      <ErrorBanner error={error} onRetry={reload} />
      {data && (
        <Stale active={refreshing} className="flex flex-col gap-5">
          <KpiRow totals={totals} prev={data.prev} range={data.range} />
          {totals?.pending > 0 && <PendingBand totals={totals} departments={data.departments} />}
          {empty ? (
            <Card>
              <EmptyState
                icon={Upload}
                title={`ไม่มีข้อมูลการตรวจสอบ${brand ? ` ของแบรนด์ ${brand}` : ''} ในช่วง ${fmtRange(from, to)}`}
                description={
                  latestDate
                    ? `ข้อมูลล่าสุดในระบบคือวันที่ ${fmtDate(latestDate)} — เลือกวันดังกล่าว หรือนำเข้าข้อมูลรอบใหม่`
                    : 'ยังไม่มีข้อมูลในระบบ — เริ่มต้นโดยนำเข้าข้อมูลจาก Google Sheet หรือไฟล์ Excel'
                }
                action={
                  <>
                    {latestDate && !onLatest && (
                      <Button variant="primary" onClick={() => setFilters({ from: latestDate, to: latestDate })}>
                        ไปที่วันล่าสุด ({fmtDate(latestDate)})
                      </Button>
                    )}
                    {brand && (
                      <Button variant="secondary" onClick={() => setFilters({ brand: null })}>
                        ดูทุกแบรนด์
                      </Button>
                    )}
                    {can.write && (
                      <Link to={{ pathname: '/truewallet/front/import', search: globalSearch }} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg hover:bg-surface-3">
                        <Upload className="size-4" aria-hidden /> นำเข้าข้อมูล
                      </Link>
                    )}
                  </>
                }
              />
            </Card>
          ) : (
            <>
              <Departments departments={data.departments} front={front.data?.departments} search={globalSearch} />
              <div className="grid gap-5 xl:grid-cols-12">
                <TrendCard trend={data.trend} />
                <AmountsCard totals={totals} />
              </div>
              {brand ? (
                <AccountsCard brand={brand} from={from} to={to} />
              ) : (
                <BrandCompare brands={data.brands} allBrands={allBrands} onPick={(code) => setFilters({ brand: code })} />
              )}
              <LatestExceptions rows={data.latestExceptions} search={globalSearch} onOpen={setOpen} />
            </>
          )}
        </Stale>
      )}
      <TxnDrawer
        txn={open}
        rows={data?.latestExceptions}
        onNavigate={setOpen}
        onClose={() => setOpen(null)}
        onUpdated={(u) => {
          setOpen(u)
          mutate((d) => (d ? { ...d, latestExceptions: d.latestExceptions.map((r) => (r.id === u.id ? { ...r, ...u } : r)) } : d))
        }}
      />
    </div>
  )
}
