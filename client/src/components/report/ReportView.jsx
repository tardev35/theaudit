// Shared report body: KPIs, reconciliation, the human-check list and the full table.
// Used read-only by the public page (/r/:slug) and interactively by the engine job page
// (mode="job": rows are clickable, decisions are shown, an "undecided" filter exists).
import { useMemo, useState } from 'react'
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
  Receipt,
  TriangleAlert,
  UserCheck,
} from 'lucide-react'
import { Badge, Card, CardHeader, EmptyState, SegmentedControl, cx } from '../ui/ui'
import { ResultBadge } from '../ui/badges'
import { fmtAmount, fmtDate, fmtInt } from '../../lib/format'

export const KIND_ICON = { ฝาก: ArrowDownToLine, ถอน: ArrowUpFromLine, โอนทุน: ArrowLeftRight }
const KPI_COLOR = { accent: 'var(--accent)', good: 'var(--good)', warn: 'var(--warn)', crit: 'var(--crit)' }
export const AGREE = {
  yes: { icon: CircleCheck, tone: 'text-good-ink', th: 'ตรงกับทีม' },
  scope: { icon: CircleCheck, tone: 'text-subtle', th: 'จ่ายจากวอลเล็ทอื่น ทีมตรวจกับคลิปของวอลเล็ทนั้น' },
  human: { icon: Hourglass, tone: 'text-warn-ink', th: 'รอคนยืนยัน' },
  found: { icon: Eye, tone: 'text-info-ink', th: 'ทีมหาไม่เจอ แต่ระบบพบในคลิป' },
  no: { icon: CircleX, tone: 'text-crit-ink', th: 'ต่างจากทีม' },
}
export const DECISION = {
  match: { result: 'MATCH', label: 'MATCH', th: 'ยืนยัน MATCH' },
  review: { result: 'REVIEW', label: 'REVIEW', th: 'ให้เป็น REVIEW' },
  violation: { result: 'VIOLATION', label: 'VIOLATION', th: 'ให้เป็น VIOLATION' },
}
const FILTERS = [
  { value: 'all', label: 'ทั้งหมด' },
  { value: 'in', label: 'ฝาก' },
  { value: 'out', label: 'ถอน / โอนทุน' },
  { value: 'must', label: 'ต้องตรวจ', icon: TriangleAlert, tone: 'warn' },
  { value: 'undecided', label: 'ยังไม่ตัดสิน', job: true },
  { value: 'diff', label: 'ต่างจากทีม' },
]
const filterRow = (f) => (r) =>
  f === 'in' ? r.kind === 'ฝาก'
    : f === 'out' ? r.kind !== 'ฝาก'
      : f === 'must' ? r.check === 'must'
        : f === 'undecided' ? r.check === 'must' && !r.decision
          : f === 'diff' ? r.agree === 'no' || r.agree === 'found'
            : true

export const clipSec = (s) => (s == null ? null : `${Math.floor(s)} วิ`)
export const baht = (v) => (v == null ? '–' : `฿${fmtAmount(v)}`)

export function Kpi({ tone, icon: Icon, label, value, sub }) {
  return (
    <div className="kpi-tile rounded-2xl border p-4 shadow-card" style={{ '--kpi': KPI_COLOR[tone] }}>
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--kpi)', color: tone === 'warn' ? '#0b0b0b' : '#ffffff' }}>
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
  if (!video && otherWallet) return <Badge tone="neutral" size="xs">วอลเล็ทอื่น</Badge>
  if (!video) return <Badge tone="warn" size="xs">ไม่พบ</Badge>
  return (
    <span className="block text-xs leading-5 whitespace-nowrap text-fg">
      {video.time}
      {video.sec != null && <span className="block text-subtle">คลิป {clipSec(video.sec)}</span>}
    </span>
  )
}

function DecisionCell({ r }) {
  if (!r.decision) return r.check === 'must' ? <Badge tone="warn" size="xs" icon={Hourglass}>รอตัดสิน</Badge> : <span className="text-xs text-subtle">–</span>
  const d = DECISION[r.decision]
  return (
    <span className="inline-flex flex-col gap-0.5">
      <ResultBadge result={d.result} label={d.label} size="xs" />
      <span className="text-[11px] text-subtle">{r.decided_by}</span>
    </span>
  )
}

export function RowsTable({ rows, compact, mode = 'public', onRowClick, selectedId, brand = null }) {
  const job = mode === 'job'
  const hasTeam = rows.some((r) => r.team)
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
            {job && <th className="px-3 py-2 font-semibold">คนตัดสิน</th>}
            {hasTeam && <th className="px-3 py-2 font-semibold">ผลทีม</th>}
            <th className="px-3 py-2 font-semibold">หมายเหตุ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const KindIcon = KIND_ICON[r.kind] || ArrowLeftRight
            const ag = AGREE[r.agree]
            const clickable = job && onRowClick
            return (
              <tr
                key={r.id ?? i}
                onClick={clickable ? () => onRowClick(r) : undefined}
                className={cx(
                  'border-b border-line align-top',
                  r.check === 'must' && !r.decision && 'bg-warn-soft/60',
                  r.agree === 'found' && 'bg-info-soft/60',
                  clickable && 'cursor-pointer hover:bg-surface-2',
                  selectedId != null && r.id === selectedId && 'row-active',
                )}
              >
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                  {r.time || '–'}
                  {r.done && r.done !== r.time && <span className="block text-xs text-subtle">สำเร็จ {r.done}</span>}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <KindIcon className={cx('size-3.5', r.kind === 'ฝาก' ? 'text-good-ink' : 'text-crit-ink')} aria-hidden />
                    {r.kind}
                    {r.brand && brand && r.brand !== brand && (
                      <span className="rounded bg-accent-soft px-1 text-[10px] font-bold text-accent-ink" title={`PEDPRO รายงานรายการนี้ใต้แบรนด์ ${r.brand}`}>{r.brand}</span>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-medium whitespace-nowrap tabular-nums">{fmtAmount(r.amount)}</td>
                <td className="px-3 py-2"><Customer r={r} /></td>
                {!compact && <td className="px-3 py-2"><SlipCell slip={r.slip} /></td>}
                <td className="px-3 py-2"><VideoCell video={r.video} otherWallet={r.label === 'บัญชีอื่น' || r.agree === 'scope'} /></td>
                <td className="px-3 py-2"><ResultBadge result={r.result} label={r.label} size="xs" /></td>
                {job && <td className="px-3 py-2"><DecisionCell r={r} /></td>}
                {hasTeam && (
                  <td className="px-3 py-2">
                    {r.team ? (
                      <span className="inline-flex items-center gap-1.5">
                        <ResultBadge result={r.team.result} label={r.team.label} size="xs" />
                        {ag && <ag.icon className={cx('size-4 shrink-0', ag.tone)} aria-label={ag.th} />}
                      </span>
                    ) : <span className="text-xs text-subtle">–</span>}
                  </td>
                )}
                <td className="min-w-55 px-3 py-2 text-xs leading-5 text-muted">
                  {r.note || ''}
                  {r.decision_note && <span className="block text-fg">ผู้ตรวจ: {r.decision_note}</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ExtraList({ items, tone, onItemClick }) {
  return (
    <ul className="grid gap-2 px-5 py-4 text-[13px]">
      {items.map((e, i) => (
        <li key={i} className={cx('flex flex-wrap items-baseline gap-x-3 gap-y-1', onItemClick && (e.vi != null || e.slipIdx != null) && 'cursor-pointer hover:underline')} onClick={onItemClick ? () => onItemClick(e) : undefined}>
          <Badge tone={tone} size="xs">{e.kind}</Badge>
          {e.time && <span className="tabular-nums">{e.time}</span>}
          {e.amount != null && <span className="font-medium tabular-nums">{baht(e.amount)}</span>}
          {e.acct4 && <span className="text-subtle tabular-nums">*{e.acct4}</span>}
          <span className="text-muted">{e.note}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * day: { brand, date, wallet: {last4, nickname, shift}, pedproNote, sources, summary, extras, rows, findings }
 * mode: 'public' | 'job'. In job mode rows carry id/decision fields and onRowClick opens the evidence drawer.
 */
export default function ReportView({ day, mode = 'public', onRowClick, onExtraClick, selectedId, hideTitle }) {
  const [filter, setFilter] = useState('all')
  const s = day.summary || {}
  const src = day.sources || {}
  const rows = day.rows || []
  const extras = day.extras || []
  const must = rows.filter((r) => r.check === 'must')
  const mustExtras = extras.filter((e) => e.check === 'must')
  const filters = FILTERS.filter((f) => !f.job || mode === 'job').filter((f) => f.value !== 'diff' || s.compared > 0 || rows.some((r) => r.team))
  const shown = useMemo(() => rows.filter(filterRow(filter)), [rows, filter])
  const counts = useMemo(() => Object.fromEntries(filters.map((f) => [f.value, rows.filter(filterRow(f.value)).length])), [rows, filters])
  const compared = s.compared ?? rows.filter((r) => r.team).length
  const undecided = rows.filter((r) => r.check === 'must' && !r.decision).length

  return (
    <div className="grid gap-5">
      {!hideTitle && (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-xl font-bold text-fg">{day.brand} · {fmtDate(day.date)}</h2>
          <p className="text-sm text-muted">
            วอลเล็ท TRUEW *{day.wallet?.last4}
            {day.wallet?.nickname ? ` (${day.wallet.nickname})` : ''}
            {day.wallet?.shift ? ` · ${day.wallet.shift}` : ''}
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi tone="accent" icon={Database} label="รายการที่ตรวจ" value={fmtInt(s.rows)} sub={`พบในวิดีโอ ${fmtInt(s.foundInVideo)} จาก ${fmtInt(s.rows)} รายการ`} />
        {compared > 0 ? (
          <Kpi tone="good" icon={CircleCheck} label="ผลตรงกับที่ทีมตรวจ" value={`${fmtInt((s.agree || 0) + (s.scope || 0))} / ${fmtInt(compared)}`}
            sub={s.found ? `อีก ${fmtInt(s.found)} รายการทีมหาไม่เจอ แต่ระบบพบในคลิป` : 'ผลระบบเหมือนผลที่ทีมตรวจเอง'} />
        ) : (
          <Kpi tone="good" icon={CircleCheck} label="ระบบตัดสิน MATCH" value={fmtInt(s.match)} sub="สลิป + วิดีโอ + PEDPRO ตรงกันทั้งสามแหล่ง" />
        )}
        <Kpi tone="warn" icon={UserCheck} label={mode === 'job' ? 'รอคนตัดสิน' : 'รอคนยืนยัน'} value={fmtInt(mode === 'job' ? undecided + mustExtras.length : s.must)} sub="ระบบไม่ตัดสินเอง ส่งให้คนดูขั้นสุดท้าย" />
        {compared > 0 ? (
          <Kpi tone="crit" icon={CircleX} label="ผลต่างจากทีม" value={fmtInt(s.disagree)} sub="ระบบมั่นใจ แต่ผลไม่ตรงกับทีม" />
        ) : (
          <Kpi tone="crit" icon={CircleX} label="ต้องตรวจเพิ่ม (REVIEW)" value={fmtInt(s.review)} sub="รวมรายการที่รอคนตัดสิน" />
        )}
      </div>

      <Card>
        <CardHeader icon={ListChecks} title="กระทบยอดทุกแหล่ง" subtitle="Reconciliation · จำนวนและยอดจากแต่ละแหล่งต้องตรงกันก่อนจับคู่" />
        {(s.pedproInMissing || src.slips?.missingByExport > 0) && (
          <div className="mx-5 mb-3 flex flex-col gap-1.5 rounded-xl border border-crit/30 bg-crit-soft px-4 py-3 text-sm text-fg">
            {s.pedproInMissing && (
              <p className="flex items-start gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-crit-ink" />
                <span><b>ยังไม่มีข้อมูลเงินเข้าจาก PEDPRO</b> แต่วิดีโอมีเงินเข้า {fmtInt(src.video?.in?.count)} แถว ทุกรายการฝากจึงตกเป็นงานคน — ถ้าวอลเล็ทนี้รับฝากที่<b>แบรนด์อื่น</b> ให้เก็บรายงานการเงินของแบรนด์นั้น (บัญชีเดียวกัน วันเดียวกัน) ส่งเข้ามาด้วย ระบบรวมทุกแบรนด์ของวอลเล็ทให้เอง แล้วกดประมวลผลใหม่</span>
              </p>
            )}
            {src.slips?.missingByExport > 0 && (
              <p className="flex items-start gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-crit-ink" />
                <span><b>ไฟล์ Telegram export จบที่ {src.slips.exportCut}</b> — มี {fmtInt(src.slips.missingByExport)} รายการหลังเวลานั้นที่ไม่มีสลิป ให้ export ใหม่หลังรายการสุดท้าย อัปโหลดทับ แล้วประมวลผลใหม่</span>
              </p>
            )}
          </div>
        )}
        <div className="grid gap-3 px-5 pb-5 md:grid-cols-3">
          <SourceBlock icon={Database} title="PEDPRO" en="back office" lines={[
            ['เงินเข้า', `${fmtInt(src.pedpro?.in?.count)} · ${baht(src.pedpro?.in?.sum)}`],
            ['เงินออก', `${fmtInt(src.pedpro?.out?.count)} · ${baht(src.pedpro?.out?.sum)}`],
          ]} />
          <SourceBlock icon={Film} title="วิดีโอ Statement" en="screen recording" lines={[
            ['เงินเข้า / ออก', `${fmtInt(src.video?.in?.count)} / ${fmtInt(src.video?.out?.count)} แถว`],
            ['ยอดรวมเข้า / ออก', `${baht(src.video?.in?.sum)} / ${baht(src.video?.out?.sum)}`],
            ['ความยาวคลิป', src.video?.seconds ? `${Math.round(src.video.seconds)} วินาที · ${fmtInt(src.video.frames)} ภาพ${src.video.gaps ? ` · ปิดรอยต่อ ${src.video.gaps} จุด` : ''}` : '–'],
          ]} />
          <SourceBlock icon={Receipt} title="สลิป Telegram" en="slips" lines={[
            ['สลิปที่อ่าน', `${fmtInt(src.slips?.read)} ใบ${src.slips?.photos != null ? ` (จาก ${fmtInt(src.slips.photos)} รูป)` : ''}`],
            ['จากวอลเล็ทนี้', src.slips?.thisWallet != null ? `${fmtInt(src.slips.thisWallet)} ใบ` : '–'],
            ['ข้อความขอถอน', `${fmtInt(src.requests)} รายการ`],
            ...(src.slips?.exportCut
              ? [['ไฟล์ export จบที่', src.slips.missingByExport ? `${src.slips.exportCut} ⚠ มี ${fmtInt(src.slips.missingByExport)} รายการหลังจากนั้นที่ไม่มีสลิป — export ใหม่แล้วอัปโหลดซ้ำ` : src.slips.exportCut]]
              : []),
          ]} />
        </div>
        {day.pedproNote && <p className="border-t border-line px-5 py-3 text-xs text-muted">{day.pedproNote}</p>}
      </Card>

      <Card className="border-warn/40">
        <CardHeader icon={UserCheck} title={`ให้คนตรวจขั้นสุดท้าย · ${fmtInt(must.length + mustExtras.length)} รายการ`}
          subtitle={mode === 'job' ? 'คลิกแถวเพื่อดูหลักฐานและตัดสิน · รายการที่ยังไม่ตัดสินจะถูกบันทึกเป็น REVIEW พร้อมเปิดเคส' : 'Final human check · ดูเฉพาะรายการเหล่านี้ พร้อมวินาทีในคลิป'} />
        {must.length ? <RowsTable rows={must} compact mode={mode} onRowClick={onRowClick} selectedId={selectedId} brand={day.brand} /> : <EmptyState compact icon={CircleCheck} title="ไม่มีรายการที่ต้องให้คนตรวจ" />}
        {mustExtras.length > 0 && <div className="border-t border-line"><ExtraList items={mustExtras} tone="warn" onItemClick={onExtraClick} /></div>}
      </Card>

      <Card>
        <CardHeader icon={Eye} title="รายการทั้งหมด" subtitle="All transactions · เวลา = เวลาในระบบหลังบ้าน (ถอน: เวลาคิว และเวลาถอนสำเร็จ)"
          actions={<SegmentedControl size="sm" ariaLabel="กรองรายการ" options={filters.map((f) => ({ ...f, count: counts[f.value] }))} value={filter} onChange={setFilter} />} />
        {shown.length ? <RowsTable rows={shown} mode={mode} onRowClick={onRowClick} selectedId={selectedId} brand={day.brand} /> : <EmptyState compact title="ไม่มีรายการในกลุ่มนี้" />}
      </Card>

      {extras.filter((e) => e.check !== 'must').length > 0 && (
        <Card>
          <CardHeader icon={ListChecks} title="สิ่งที่ระบบเจอเพิ่ม" subtitle="Not in PEDPRO · ไม่นับเป็นรายการตรวจ แต่แจ้งไว้ให้เห็น" />
          <ExtraList items={extras.filter((e) => e.check !== 'must')} tone="info" onItemClick={onExtraClick} />
        </Card>
      )}

      {day.findings?.length > 0 && (
        <Card>
          <CardHeader icon={ListChecks} title="ข้อสังเกตของวันนี้" subtitle="Findings" />
          <ul className="grid list-disc gap-1.5 px-5 pb-5 pl-10 text-[13px] text-fg">
            {day.findings.map((f, i) => <li key={i}>{f}</li>)}
          </ul>
        </Card>
      )}
    </div>
  )
}
