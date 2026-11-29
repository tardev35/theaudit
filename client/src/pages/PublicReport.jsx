import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CircleCheck,
  CircleX,
  Database,
  Eye,
  Film,
  Hourglass,
  ListChecks,
  Lock,
  Moon,
  Receipt,
  Sun,
  TriangleAlert,
  UserCheck,
} from 'lucide-react'
import { Badge, Card, CardHeader, EmptyState, ErrorBanner, LoadingBlock, SegmentedControl, cx } from '../components/ui/ui'
import { ResultBadge } from '../components/ui/badges'
import { fmtAmount, fmtDate, fmtInt } from '../lib/format'
import { useTheme } from '../lib/theme'

/**
 * Public, read-only trial report (/r/:slug) — no login, no AppShell.
 * Data is a prepared JSON file (GET /api/public/reports/:slug, see docs/API.md); it never
 * contains usernames, and customer names / numbers are already masked.
 */

const KIND_ICON = { ฝาก: ArrowDownToLine, ถอน: ArrowUpFromLine, โอนทุน: ArrowLeftRight }
const KPI_COLOR = { accent: 'var(--accent)', good: 'var(--good)', warn: 'var(--warn)', crit: 'var(--crit)' }
const AGREE = {
  yes: { icon: CircleCheck, tone: 'text-good-ink', th: 'ตรงกับทีม' },
  scope: { icon: CircleCheck, tone: 'text-subtle', th: 'จ่ายจากวอลเล็ทอื่น ทีมตรวจกับคลิปของวอลเล็ทนั้น' },
  human: { icon: Hourglass, tone: 'text-warn-ink', th: 'รอคนยืนยัน' },
  found: { icon: Eye, tone: 'text-info-ink', th: 'ทีมหาไม่เจอ แต่ระบบพบในคลิป' },
  no: { icon: CircleX, tone: 'text-crit-ink', th: 'ต่างจากทีม' },
}
const FILTERS = [
  { value: 'all', label: 'ทั้งหมด' },
  { value: 'in', label: 'ฝาก' },
  { value: 'out', label: 'ถอน / โอนทุน' },
  { value: 'must', label: 'ต้องตรวจ', icon: TriangleAlert, tone: 'warn' },
  { value: 'diff', label: 'ต่างจากทีม' },
]
const filterRow = (f) => (r) =>
  f === 'in' ? r.kind === 'ฝาก' : f === 'out' ? r.kind !== 'ฝาก' : f === 'must' ? r.check === 'must' : f === 'diff' ? r.agree === 'no' || r.agree === 'found' : true

const clipSec = (s) => (s == null ? null : `${Math.floor(s)} วิ`)
const baht = (v) => (v == null ? '–' : `฿${fmtAmount(v)}`)

function Kpi({ tone, icon: Icon, label, value, sub }) {
  return (
    <div className="kpi-tile rounded-2xl border p-4 shadow-card" style={{ '--kpi': KPI_COLOR[tone] }}>
      <div className="flex items-center gap-3">
        <span
          className="flex size-11 shrink-0 items-center justify-center rounded-full"
          style={{ background: 'var(--kpi)', color: tone === 'warn' ? '#0b0b0b' : '#ffffff' }}
        >
          <Icon className="size-5" aria-hidden strokeWidth={2.2} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-fg/85">{label}</p>
          <p className="text-[26px] leading-tight font-bold tracking-tight text-fg tabular-nums">{value}</p>
        </div>
      </div>
      {sub && <p className="mt-2 text-[11px] text-muted">{sub}</p>}
    </div>
  )
}

function SourceBlock({ icon: Icon, title, en, lines }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface-2 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-fg">
        <Icon className="size-4 text-accent-ink" aria-hidden />
        {title}
        <span className="text-[11px] font-normal text-subtle">{en}</span>
      </p>
      <dl className="mt-2 grid gap-1 text-[13px]">
        {lines.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-medium text-fg tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Customer({ r }) {
  return (
    <span className="whitespace-nowrap">
      {r.customer || '–'}
      {r.acct4 && <span className="ml-1.5 text-xs text-subtle tabular-nums">*{r.acct4}</span>}
    </span>
  )
}

function SlipCell({ slip }) {
  if (!slip) return <span className="text-xs text-subtle">–</span>
  return (
    <span className="block text-xs leading-5 whitespace-nowrap text-fg">
      {slip.time || '–'}
      <span className="block text-subtle">
        จาก *{slip.from4 || '?'}
        {slip.ref4 ? ` · อ้างอิง …${slip.ref4}` : ''}
      </span>
    </span>
  )
}

function VideoCell({ video, otherWallet }) {
  // paid from another wallet: it is not expected in this wallet's recording
  if (!video && otherWallet) return <Badge tone="neutral" size="xs">วอลเล็ทอื่น</Badge>
  if (!video) return <Badge tone="warn" size="xs">ไม่พบ</Badge>
  return (
    <span className="block text-xs leading-5 whitespace-nowrap text-fg">
      {video.time}
      {video.sec != null && <span className="block text-subtle">คลิป {clipSec(video.sec)}</span>}
    </span>
  )
}

function RowsTable({ rows, compact }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-y border-line bg-surface-2 text-left text-xs text-muted">
            <th className="px-3 py-2 font-semibold">เวลา</th>
            <th className="px-3 py-2 font-semibold">ประเภท</th>
            <th className="px-3 py-2 text-right font-semibold">ยอด</th>
            <th className="px-3 py-2 font-semibold">ลูกค้า</th>
            {!compact && <th className="px-3 py-2 font-semibold">สลิป</th>}
            <th className="px-3 py-2 font-semibold">วิดีโอ</th>
            <th className="px-3 py-2 font-semibold">ผลระบบ</th>
            <th className="px-3 py-2 font-semibold">ผลทีม</th>
            <th className="px-3 py-2 font-semibold">หมายเหตุ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const KindIcon = KIND_ICON[r.kind] || ArrowLeftRight
            const ag = AGREE[r.agree]
            return (
              <tr key={i} className={cx('border-b border-line align-top', r.check === 'must' && 'bg-warn-soft/60', r.agree === 'found' && 'bg-info-soft/60')}>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                  {r.time || '–'}
                  {r.done && <span className="block text-xs text-subtle">สำเร็จ {r.done}</span>}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <KindIcon className={cx('size-3.5', r.kind === 'ฝาก' ? 'text-good-ink' : 'text-crit-ink')} aria-hidden />
                    {r.kind}
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-medium whitespace-nowrap tabular-nums">{fmtAmount(r.amount)}</td>
                <td className="px-3 py-2">
                  <Customer r={r} />
                </td>
                {!compact && (
                  <td className="px-3 py-2">
                    <SlipCell slip={r.slip} />
                  </td>
                )}
                <td className="px-3 py-2">
                  <VideoCell video={r.video} otherWallet={r.label === 'บัญชีอื่น' || r.pedpro === false} />
                </td>
                <td className="px-3 py-2">
                  <ResultBadge result={r.result} label={r.label} size="xs" />
                </td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <ResultBadge result={r.team?.result} label={r.team?.label} size="xs" />
                    {ag && <ag.icon className={cx('size-4 shrink-0', ag.tone)} aria-label={ag.th} />}
                  </span>
                </td>
                <td className="min-w-55 px-3 py-2 text-xs leading-5 text-muted">{r.note || ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function DayReport({ day }) {
  const [filter, setFilter] = useState('all')
  const s = day.summary
  const src = day.sources
  const must = day.rows.filter((r) => r.check === 'must')
  const mustExtras = day.extras.filter((e) => e.check === 'must')
  const shown = useMemo(() => day.rows.filter(filterRow(filter)), [day.rows, filter])
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.value, day.rows.filter(filterRow(f.value)).length])), [day.rows])

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-xl font-bold text-fg">
          {day.brand} · {fmtDate(day.date)}
        </h2>
        <p className="text-sm text-muted">
          วอลเล็ท TRUEW *{day.wallet?.last4}
          {day.wallet?.nickname ? ` (${day.wallet.nickname})` : ''}
          {day.wallet?.shift ? ` · ${day.wallet.shift}` : ''}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi tone="accent" icon={Database} label="รายการที่ตรวจ" value={fmtInt(s.rows)} sub={`พบในวิดีโอ ${fmtInt(s.foundInVideo)} จาก ${fmtInt(s.rows)} รายการ`} />
        <Kpi
          tone="good"
          icon={CircleCheck}
          label="ผลตรงกับที่ทีมตรวจ"
          value={`${fmtInt(s.agree + (s.scope || 0))} / ${fmtInt(s.rows)}`}
          sub={s.scope ? `รวม ${fmtInt(s.scope)} รายการที่จ่ายจากวอลเล็ทอื่น (ทีมตรวจกับคลิปของวอลเล็ทนั้น)` : 'ผลระบบเหมือนผลที่ทีมตรวจเอง'}
        />
        <Kpi tone="warn" icon={UserCheck} label="รอคนยืนยัน" value={fmtInt(s.must)} sub="ระบบไม่ตัดสินเอง ส่งให้คนดูขั้นสุดท้าย" />
        <Kpi
          tone="crit"
          icon={CircleX}
          label="ผลต่างจากทีม"
          value={fmtInt(s.disagree)}
          sub={s.found ? `ระบบมั่นใจแต่ไม่ตรงกับทีม · อีก ${fmtInt(s.found)} รายการทีมหาไม่เจอแต่ระบบพบในคลิป` : 'ระบบมั่นใจ แต่ผลไม่ตรงกับทีม'}
        />
      </div>

      <Card>
        <CardHeader icon={ListChecks} title="กระทบยอดทุกแหล่ง" subtitle="Reconciliation · จำนวนและยอดจากแต่ละแหล่งต้องตรงกันก่อนจับคู่" />
        <div className="grid gap-3 px-5 pb-5 md:grid-cols-3">
          <SourceBlock
            icon={Database}
            title="PEDPRO"
            en="back office"
            lines={[
              ['เงินเข้า', `${fmtInt(src.pedpro.in.count)} · ${baht(src.pedpro.in.sum)}`],
              ['เงินออก', `${fmtInt(src.pedpro.out.count)} · ${baht(src.pedpro.out.sum)}`],
            ]}
          />
          <SourceBlock
            icon={Film}
            title="วิดีโอ Statement"
            en="screen recording"
            lines={[
              ['เงินเข้า / ออก', `${fmtInt(src.video.in.count)} / ${fmtInt(src.video.out.count)} แถว`],
              ['ความยาวคลิป', src.video.seconds ? `${Math.round(src.video.seconds)} วินาที · ${fmtInt(src.video.frames)} ภาพ` : '–'],
            ]}
          />
          <SourceBlock
            icon={Receipt}
            title="สลิป Telegram"
            en="slips"
            lines={[
              ['สลิปที่อ่าน', `${fmtInt(src.slips.read)} ใบ (จาก ${fmtInt(src.slips.photos)} รูป)`],
              ['อ่านไม่ชัด', `${fmtInt(src.slips.unclear)} ใบ`],
              ['ข้อความขอถอน', `${fmtInt(src.requests)} รายการ`],
            ]}
          />
        </div>
        {day.pedproNote && <p className="border-t border-line px-5 py-3 text-xs text-muted">{day.pedproNote}</p>}
      </Card>

      <Card className="border-warn/40">
        <CardHeader
          icon={UserCheck}
          title={`ให้คนตรวจขั้นสุดท้าย · ${fmtInt(must.length + mustExtras.length)} รายการ`}
          subtitle="Final human check · ดูเฉพาะรายการเหล่านี้ พร้อมวินาทีในคลิป"
        />
        {must.length ? (
          <RowsTable rows={must} compact />
        ) : (
          <EmptyState compact icon={CircleCheck} title="ไม่มีรายการที่ต้องให้คนตรวจ" />
        )}
        {mustExtras.length > 0 && (
          <ul className="grid gap-2 border-t border-line px-5 py-4 text-[13px]">
            {mustExtras.map((e, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <Badge tone="warn" size="xs">{e.kind}</Badge>
                <span className="tabular-nums">{e.time || ''}</span>
                {e.amount != null && <span className="font-medium tabular-nums">{baht(e.amount)}</span>}
                <span className="text-muted">{e.note}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          icon={Eye}
          title="รายการทั้งหมด"
          subtitle="All transactions · เวลา = เวลาในระบบหลังบ้าน (ถอน: เวลาคิว และเวลาถอนสำเร็จ)"
          actions={<SegmentedControl size="sm" ariaLabel="กรองรายการ" options={FILTERS.map((f) => ({ ...f, count: counts[f.value] }))} value={filter} onChange={setFilter} />}
        />
        {shown.length ? <RowsTable rows={shown} /> : <EmptyState compact title="ไม่มีรายการในกลุ่มนี้" />}
      </Card>

      {day.extras.filter((e) => e.check !== 'must').length > 0 && (
        <Card>
          <CardHeader icon={ListChecks} title="สิ่งที่ระบบเจอเพิ่ม" subtitle="Not in PEDPRO · ไม่นับเป็นรายการตรวจ แต่แจ้งไว้ให้เห็น" />
          <ul className="grid gap-2 px-5 pb-5 text-[13px]">
            {day.extras
              .filter((e) => e.check !== 'must')
              .map((e, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <Badge tone="info" size="xs">{e.kind}</Badge>
                  {e.time && <span className="tabular-nums">{e.time}</span>}
                  {e.amount != null && <span className="font-medium tabular-nums">{baht(e.amount)}</span>}
                  {e.acct4 && <span className="text-subtle tabular-nums">*{e.acct4}</span>}
                  <span className="text-muted">{e.note}</span>
                </li>
              ))}
          </ul>
        </Card>
      )}

      {day.findings?.length > 0 && (
        <Card>
          <CardHeader icon={ListChecks} title="ข้อสังเกตของวันนี้" subtitle="Findings" />
          <ul className="grid list-disc gap-1.5 px-5 pb-5 pl-10 text-[13px] text-fg">
            {day.findings.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}

export default function PublicReport() {
  const { slug } = useParams()
  const [params, setParams] = useSearchParams()
  const { theme, toggle } = useTheme()
  const [state, setState] = useState({ loading: true, data: null, error: null })

  useEffect(() => {
    let alive = true
    fetch(`/api/public/reports/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!res.ok) throw new Error(body?.error || 'ไม่พบรายงาน')
        return body
      })
      .then((data) => alive && setState({ loading: false, data, error: null }))
      .catch((error) => alive && setState({ loading: false, data: null, error }))
    return () => {
      alive = false
    }
  }, [slug])

  const data = state.data
  useEffect(() => {
    if (data?.title) document.title = `${data.title} · Central Audit`
  }, [data])

  const days = data?.days || []
  const dayKey = params.get('day') && days.some((d) => d.key === params.get('day')) ? params.get('day') : days[0]?.key
  const day = days.find((d) => d.key === dayKey)

  return (
    <div className="min-h-dvh bg-page">
      <header className="border-b border-line bg-sidebar">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
          <span className="brand-mark flex size-9 shrink-0 items-center justify-center rounded-xl">
            <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
              <path d="M16 3.5 26.5 9.5v13L16 28.5 5.5 22.5v-13z" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.6" />
              <path d="M11 21v-5M16 21v-9M21 21v-6" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[15px] font-bold text-fg">Central Audit Platform</p>
            <p className="truncate text-xs text-muted">รายงานสำหรับแชร์ · อ่านอย่างเดียว</p>
          </div>
          <button
            type="button"
            onClick={toggle}
            className="flex size-9 items-center justify-center rounded-xl border border-line bg-surface-2 text-muted hover:text-fg"
            aria-label={theme === 'dark' ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมมืด'}
          >
            {theme === 'dark' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6">
        {state.loading && <LoadingBlock label="กำลังโหลดรายงาน…" />}
        {state.error && <ErrorBanner error={state.error} />}
        {data && (
          <>
            <div className="grid gap-2">
              <Badge tone="accent" className="w-fit">ทดลอง · Pilot</Badge>
              <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-[28px]">{data.title}</h1>
              {data.generatedAt && (
                <p className="text-sm text-muted">
                  สร้างเมื่อ {fmtDate(data.generatedAt.slice(0, 10))} · เทียบกับผลที่ทีมตรวจเองใน theaudit
                </p>
              )}
              {days.length > 1 && (
                <SegmentedControl
                  className="mt-2 w-fit"
                  ariaLabel="เลือกวัน"
                  options={days.map((d) => ({ value: d.key, label: `${d.brand} · ${fmtDate(d.date)}` }))}
                  value={dayKey}
                  onChange={(k) => setParams({ day: k }, { replace: true })}
                />
              )}
            </div>

            {day ? <DayReport key={day.key} day={day} /> : <EmptyState title="ไม่มีข้อมูลในรายงานนี้" />}

            {data.method?.length > 0 && (
              <Card>
                <CardHeader icon={ListChecks} title="ขั้นตอนที่ระบบใช้ตรวจ" subtitle="How the check ran" />
                <ol className="grid gap-3 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-5">
                  {data.method.map((m, i) => (
                    <li key={i} className={cx('rounded-xl border p-3', i === data.method.length - 1 ? 'border-warn/40 bg-warn-soft' : 'border-line bg-surface-2')}>
                      <p className="text-[11px] font-semibold text-accent-ink">ขั้นที่ {i + 1}</p>
                      <p className="text-sm font-semibold text-fg">{m.step}</p>
                      <p className="mt-1 text-xs leading-5 text-muted">{m.detail}</p>
                    </li>
                  ))}
                </ol>
              </Card>
            )}

            {data.privacy && (
              <p className="flex items-center gap-2 text-xs text-subtle">
                <Lock className="size-3.5" aria-hidden />
                {data.privacy}
              </p>
            )}
          </>
        )}
      </main>
    </div>
  )
}
