import { Link } from 'react-router-dom'
import { ArrowDownToLine, ArrowLeftRight, ArrowRight, ArrowUpFromLine, BookUser, CircleCheck, Database, Headset, Hourglass, OctagonX, Store, TriangleAlert, Upload } from 'lucide-react'
import SegmentBar from '../../components/charts/SegmentBar'
import StatusLegend from '../../components/charts/StatusLegend'
import { Badge, Card, ErrorBanner, LoadingBlock, Stale, cx } from '../../components/ui/ui'
import { qs } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useFilters } from '../../lib/filters'
import { fmtInt, fmtRange, fmtShare } from '../../lib/format'
import { useApi } from '../../lib/useApi'

function Stat({ icon: Icon, tone, label, value, sub, className, surface = 'border-line bg-surface-2' }) {
  return (
    <div className={cx('min-w-0 rounded-xl border px-3 py-2.5', surface, className)}>
      <p className="flex items-center gap-1.5 truncate text-xs text-muted">
        <Icon className={cx('size-3.5 shrink-0', tone || 'text-subtle')} aria-hidden />
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-0.5 truncate text-xl leading-tight font-bold text-fg tabular-nums">
        {value}
        {sub && <span className="ml-1.5 text-xs font-medium text-muted">{sub}</span>}
      </p>
    </div>
  )
}

function TabLink({ to, icon: Icon, th, en, search }) {
  return (
    <Link
      to={{ pathname: to, search }}
      className="group flex items-center gap-2.5 rounded-xl border border-line bg-surface-2 px-3 py-2 transition hover:border-accent/50 hover:bg-surface-3"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-sm font-medium text-fg">{th}</span>
        <span className="block truncate text-[11px] text-subtle">{en}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-ink" aria-hidden />
    </Link>
  )
}

function FrontCard() {
  const { brand, from, to, globalSearch } = useFilters()
  const { can } = useAuth()
  const { data, error, initial, refreshing, reload } = useApi(`/stats/overview${qs({ side: 'front', brand, from, to })}`)
  const t = data?.totals

  return (
    <Card className="flex min-w-0 flex-col">
      <header className="flex items-start gap-3 px-5 pt-5 pb-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
          <Store className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-bold text-fg">บัญชี TrueWallet หน้าบ้าน</h2>
          <p className="text-xs text-muted">Front office · บัญชีที่ทีมหน้าบ้านใช้รับฝาก / ถอน — ข้อมูลที่ตรวจทั้งหมดตอนนี้</p>
        </div>
        <Badge tone="good" icon={CircleCheck} size="xs">
          ใช้งานอยู่
        </Badge>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <p className="text-xs text-muted">
          ช่วง <span className="font-medium text-fg">{fmtRange(from, to)}</span> · {brand ? <>แบรนด์ <span className="font-medium text-fg">{brand}</span></> : 'ทุกแบรนด์'}
        </p>
        <ErrorBanner error={error} onRetry={reload} />
        {initial ? (
          <LoadingBlock className="py-10" />
        ) : (
          t && (
            <Stale active={refreshing} className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat icon={Database} label="รายการทั้งหมด" value={fmtInt(t.total)} />
                <Stat icon={CircleCheck} tone="text-good-ink" label="MATCH · ตรวจผ่าน" value={fmtShare(t.match, t.total)} sub={fmtInt(t.match)} />
                <Stat icon={TriangleAlert} tone="text-warn-ink" label="REVIEW" value={fmtInt(t.review)} />
                <Stat icon={OctagonX} tone="text-crit-ink" label="VIOLATION" value={fmtInt(t.violation)} />
                {t.pending > 0 && (
                  <Stat
                    icon={Hourglass}
                    tone="text-pending-ink"
                    label="รอตรวจคลิป (PEDPRO + สลิปตรวจแล้ว รอคลิป Statement — ยังไม่ใช่เคส)"
                    value={fmtInt(t.pending)}
                    sub={`${fmtShare(t.pending, t.total)} ของทั้งหมด`}
                    surface="border-pending/35 bg-pending-soft"
                    className="col-span-2 sm:col-span-4"
                  />
                )}
              </div>
              <div>
                <SegmentBar data={t} />
                <StatusLegend compact className="mt-2" />
              </div>
              <div className="grid grid-cols-3 divide-x divide-line rounded-xl border border-line text-center">
                {[
                  [ArrowDownToLine, 'ฝาก', t.depositCount],
                  [ArrowUpFromLine, 'ถอน', t.withdrawCount],
                  [ArrowLeftRight, 'โอนทุน', t.capitalCount],
                ].map(([Icon, label, v]) => (
                  <div key={label} className="px-2 py-2">
                    <p className="text-lg font-bold text-fg tabular-nums">{fmtInt(v ?? 0)}</p>
                    <p className="flex items-center justify-center gap-1 text-[11px] text-muted">
                      <Icon className="size-3" aria-hidden /> {label} (รายการ)
                    </p>
                  </div>
                ))}
              </div>
              {t.total === 0 && <p className="text-xs text-muted">ไม่มีรายการหน้าบ้านในช่วงนี้ — เลือกช่วงวันอื่นจากตัวเลือกวันที่ด้านบน</p>}
            </Stale>
          )
        )}

        <div className="mt-auto grid gap-2 pt-1 sm:grid-cols-2">
          <TabLink to="/truewallet/front/deposit" icon={ArrowDownToLine} th="รายการฝาก" en="Deposit audit" search={globalSearch} />
          <TabLink to="/truewallet/front/withdraw" icon={ArrowUpFromLine} th="รายการถอน / โอนทุน" en="Withdrawal audit" search={globalSearch} />
          <TabLink to="/truewallet/front/register" icon={BookUser} th="ทะเบียนบัญชี" en="Staff roster & Master Mapping" search={globalSearch} />
          {can.write && <TabLink to="/truewallet/front/import" icon={Upload} th="นำเข้าข้อมูล" en="Import" search={globalSearch} />}
        </div>
      </div>
    </Card>
  )
}

function BackCard() {
  const { globalSearch } = useFilters()
  return (
    <Link
      to={{ pathname: '/truewallet/back', search: globalSearch }}
      className="group flex min-w-0 flex-col rounded-2xl border border-dashed border-line-strong p-5 transition hover:border-accent/50 hover:bg-surface-2"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-surface-3 text-muted">
          <Headset className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-bold text-fg/80">บัญชี TrueWallet หลังบ้าน</h2>
          <p className="text-xs text-muted">Back office · chat admins</p>
        </div>
        <span className="rounded-md bg-surface-3 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-muted">ยังไม่เริ่มตรวจ</span>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
        <p className="font-semibold text-fg/80">ยังไม่เริ่มตรวจ — บัญชีของแอดมินตอบแชทลูกค้า</p>
        <p className="mt-1 max-w-sm text-sm text-muted">บัญชีที่แอดมินใช้ระหว่างตอบแชทลูกค้า จะตรวจแยกจากฝั่งหน้าบ้านเมื่อเริ่มนำข้อมูลเข้าระบบ</p>
      </div>
      <span className="inline-flex items-center gap-1 self-end text-xs font-medium text-muted group-hover:text-accent-ink">
        ดูรายละเอียด <ArrowRight className="size-3.5" aria-hidden />
      </span>
    </Link>
  )
}

/** /truewallet — the two TrueWallet account categories. */
export default function TrueWalletHome() {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <FrontCard />
      <BackCard />
    </div>
  )
}
