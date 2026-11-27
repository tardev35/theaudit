import { Link, useParams } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Landmark, Users } from 'lucide-react'
import { Button, IconButton, Select, cx } from '../../components/ui/ui'
import { qs } from '../../lib/api'
import { addDays } from '../../lib/dates'
import { useFilters } from '../../lib/filters'
import { fmtDate, fmtRange } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import AccountsRegister from './AccountsRegister'
import RosterList from './RosterList'
import RosterSummary from './RosterSummary'

const VIEWS = [
  { key: 'summary', th: 'สรุปประจำวัน', en: 'Daily summary', icon: ClipboardList },
  { key: 'roster', th: 'รายชื่อเข้ากะ', en: 'Shift roster', icon: Users },
  { key: 'accounts', th: 'บัญชีทั้งหมด (Master Mapping)', en: 'All accounts', icon: Landmark },
]

/** Link-based segmented control: the sub-view lives in the URL (/register/:view). */
function ViewNav({ view, search, counts }) {
  return (
    <nav aria-label="มุมมองทะเบียนบัญชี" className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-surface-2 p-0.5">
      {VIEWS.map((v) => {
        const active = v.key === view
        const Icon = v.icon
        return (
          <Link
            key={v.key}
            to={{ pathname: `/truewallet/front/register/${v.key}`, search }}
            aria-current={active ? 'page' : undefined}
            className={cx(
              'inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-medium whitespace-nowrap transition',
              active ? 'bg-surface text-fg shadow-sm ring-1 ring-line-strong' : 'text-muted hover:text-fg',
            )}
          >
            <Icon className={cx('size-3.5', active && 'text-accent-ink')} aria-hidden />
            {v.th}
            {counts?.[v.key] !== undefined && <span className="rounded-md bg-surface-3 px-1.5 text-[11px] text-muted tabular-nums">{counts[v.key]}</span>}
          </Link>
        )
      })}
    </nav>
  )
}

/** The register works on one day: the global filter's `to` date. */
function DayBar({ date, from, to, recentDates, setFilters }) {
  const pick = (d) => d && setFilters({ from: d, to: d })
  const dates = [...new Set([...(recentDates || []), date])].sort().reverse()
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <IconButton size="sm" icon={ChevronLeft} label="วันก่อนหน้า" onClick={() => pick(addDays(date, -1))} />
        <span className="flex h-8 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm">
          <CalendarDays className="size-4 text-accent-ink" aria-hidden />
          <span className="text-muted">ทะเบียนวันที่</span>
          <span className="font-semibold text-fg">{fmtDate(date)}</span>
        </span>
        <IconButton size="sm" icon={ChevronRight} label="วันถัดไป" onClick={() => pick(addDays(date, 1))} />
      </div>
      {recentDates?.length > 0 && (
        <label className="flex items-center gap-1.5">
          <span className="text-xs text-muted">วันที่มีทะเบียน</span>
          <Select value={date} onChange={(e) => pick(e.target.value)} className="h-8 w-auto min-w-[150px] text-[13px]" aria-label="เลือกวันที่มีทะเบียน">
            {dates.map((d) => (
              <option key={d} value={d}>
                {fmtDate(d)}
                {recentDates.includes(d) ? '' : ' (ไม่มีทะเบียน)'}
              </option>
            ))}
          </Select>
        </label>
      )}
      {from !== to && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
          ช่วงที่เลือก {fmtRange(from, to)} — ทะเบียนใช้ทีละวัน จึงแสดงวันสุดท้ายของช่วง
          <Button size="xs" variant="secondary" onClick={() => pick(to)}>
            ดูเฉพาะ {fmtDate(to)}
          </Button>
        </p>
      )}
    </div>
  )
}

/** /truewallet/front/register/:view? — daily summary, roster CRUD, Master Mapping CRUD. */
export default function RegisterPage() {
  const params = useParams()
  const view = VIEWS.some((v) => v.key === params.view) ? params.view : 'summary'
  const { brand, from, to, setFilters, globalSearch } = useFilters()
  const date = to
  const daily = view !== 'accounts'
  const roster = useApi(daily ? `/roster${qs({ date, side: 'front' })}` : null)
  const recentDates = roster.data?.recentDates || []
  const rosterRows = roster.data?.rows
  const rosterCount = rosterRows ? (brand ? rosterRows.filter((r) => r.brand === brand).length : rosterRows.length) : undefined

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <ViewNav view={view} search={globalSearch} counts={{ roster: rosterCount }} />
        {daily ? (
          <DayBar date={date} from={from} to={to} recentDates={recentDates} setFilters={setFilters} />
        ) : (
          <p className="text-xs text-muted">Master Mapping = รายชื่อบัญชีที่อนุญาต ไม่ขึ้นกับวันที่</p>
        )}
      </div>

      {view === 'summary' && <RosterSummary date={date} brand={brand} recentDates={recentDates} setFilters={setFilters} search={globalSearch} />}
      {view === 'roster' && <RosterList date={date} brand={brand} roster={roster} recentDates={recentDates} setFilters={setFilters} />}
      {view === 'accounts' && <AccountsRegister key={brand} initialBrand={brand} />}
    </div>
  )
}
