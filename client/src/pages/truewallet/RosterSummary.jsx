import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarSearch, ClipboardCopy, ClipboardList, ImageDown, UserPlus, Users } from 'lucide-react'
import { Button, Card, EmptyState, ErrorBanner, LoadingBlock, Stale, cx } from '../../components/ui/ui'
import { qs } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { fmtDate, fmtInt } from '../../lib/format'
import { SUMMARY_RESULT, joinThai, shiftLabel } from '../../lib/roster'
import { useToast } from '../../lib/toast'
import { useApi } from '../../lib/useApi'

const PILL = {
  pass: 'bg-rc-pass text-rc-pass-ink',
  review: 'bg-rc-review text-rc-review-ink',
  violation: 'bg-rc-violation text-rc-violation-ink',
  pending: 'bg-rc-pending text-rc-pending-ink',
  none: 'bg-rc-none text-rc-none-ink',
}

const staffName = (s) => (s.full_name && s.nickname ? `${s.full_name} (${s.nickname})` : s.full_name || s.nickname || s.account_code || '–')

/** 'REVIEW 12' — open (unresolved) count for review / violation; 'รอตรวจคลิป 9' — rows still pending. */
function pillText(b) {
  const m = SUMMARY_RESULT[b.result] || SUMMARY_RESULT.none
  const n = { review: b.openReview, violation: b.openViolation, pending: b.pending }[b.result] || 0
  return n ? `${m.th} ${fmtInt(n)}` : m.th
}

/** Small line under the pill: total transactions, other open REVIEW, rows still pending, resolved cases. */
function pillNote(b) {
  if (!b.total) return ''
  const resolved = (b.review || 0) - (b.openReview || 0) + (b.violation || 0) - (b.openViolation || 0)
  const parts = [`${fmtInt(b.total)} รายการ`]
  if (b.result === 'violation' && b.openReview) parts.push(`REVIEW ${fmtInt(b.openReview)}`)
  if (b.result !== 'pending' && b.pending > 0) parts.push(`รอตรวจคลิป ${fmtInt(b.pending)}`)
  if (resolved > 0) parts.push(`ปิดเคสแล้ว ${fmtInt(resolved)}`)
  return parts.join(' · ')
}

function footnoteLines(groups) {
  const parts = []
  if (groups.pass.length) parts.push(`ผ่านตาม Dashboard ได้แก่ ${joinThai(groups.pass)}`)
  if (groups.review.length) parts.push(`${joinThai(groups.review)} มีรายการ REVIEW ที่ยังไม่ปิดเคส`)
  if (groups.violation.length) parts.push(`${joinThai(groups.violation)} มีรายการ VIOLATION ที่ยังไม่ปิดเคส`)
  if (groups.pending.length) parts.push(`${joinThai(groups.pending)} ยังมีรายการรอตรวจคลิป (ยังไม่สรุปผล)`)
  return {
    main: parts.length ? `หมายเหตุ: ${parts.join(' | ')}` : '',
    none: groups.none.length ? `แบรนด์ที่ไม่มีรายการใน Dashboard: ${groups.none.join(', ')}` : '',
  }
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

/** The shareable card (fixed palette from .report-card tokens, same in both themes). */
function ReportCard({ cardRef, subline, rows, note, staffTotal }) {
  return (
    <div ref={cardRef} className="report-card mx-auto w-full max-w-[780px] min-w-[600px] overflow-hidden rounded-2xl font-sans shadow-card">
      <div className="bg-rc-band px-8 pt-5 pb-4 text-rc-band-ink">
        <p className="text-[24px] leading-tight font-bold tracking-wide">
          CENTRAL AUDIT <span className="font-normal text-rc-band-sub">|</span> สรุปทะเบียนบัญชี
        </p>
        <p className="mt-1 text-[13px] text-rc-band-sub">{subline}</p>
      </div>
      <div className="px-6 pt-4 pb-5">
        <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
          <p className="text-[17px] font-bold text-rc-brand">รายชื่อพนักงานและบัญชีที่ใช้งานวันนี้</p>
          <p className="shrink-0 text-[12px] text-rc-muted">
            {fmtInt(rows.length)} แบรนด์ · {fmtInt(staffTotal)} คน
          </p>
        </div>
        <table className="w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1.5 text-[13.5px]">
          <colgroup>
            <col style={{ width: '17%' }} />
            <col />
            <col style={{ width: '13%' }} />
            <col style={{ width: '26%' }} />
          </colgroup>
          <thead>
            <tr className="bg-rc-head text-left text-[12.5px] text-rc-head-ink">
              <th className="rounded-l-xl px-4 py-2 font-semibold">แบรนด์</th>
              <th className="px-2 py-2 font-semibold">พนักงาน</th>
              <th className="px-2 py-2 text-center font-semibold">จำนวน</th>
              <th className="rounded-r-xl px-3 py-2 text-center font-semibold">ผลตรวจ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => {
              const m = SUMMARY_RESULT[b.result] || SUMMARY_RESULT.none
              const Icon = m.icon
              const pn = pillNote(b)
              return (
                <tr key={b.brand} className="bg-rc-row">
                  <td className="rounded-l-xl border-y border-l px-4 py-3 align-middle text-[17px] font-bold tracking-wide text-rc-brand">{b.brand}</td>
                  <td className="border-y px-2 py-3 align-middle leading-snug text-rc-ink">
                    {b.staff?.length ? b.staff.map(staffName).join(' / ') : <span className="text-rc-muted">— ไม่มีในทะเบียน —</span>}
                  </td>
                  <td className="border-y px-2 py-3 text-center align-middle font-semibold whitespace-nowrap text-rc-muted">{fmtInt(b.staffCount ?? b.staff?.length ?? 0)} คน</td>
                  <td className="rounded-r-xl border-y border-r px-3 py-2.5 text-center align-middle">
                    <span className={cx('inline-flex min-w-[104px] items-center justify-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] leading-tight font-bold whitespace-nowrap', PILL[b.result] || PILL.none)}>
                      <Icon className="size-3.5 shrink-0" strokeWidth={2.6} aria-hidden />
                      {pillText(b)}
                    </span>
                    {pn && <span className="mt-1 block text-[11px] leading-tight text-rc-muted">{pn}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {(note.main || note.none) && (
          <div className="mt-2.5 rounded-xl bg-rc-note px-4 py-2.5 text-[12.5px] leading-relaxed">
            {note.main && <p className="font-semibold text-rc-ink">{note.main}</p>}
            {note.none && <p className="text-rc-muted">{note.none}</p>}
          </div>
        )}
      </div>
    </div>
  )
}

/** ทะเบียนบัญชี › สรุปประจำวัน — shareable card for one day (PNG / plain text). */
export default function RosterSummary({ date, brand, recentDates, setFilters, search }) {
  const { can } = useAuth()
  const toast = useToast()
  const cardRef = useRef(null)
  const [busy, setBusy] = useState(null)
  const { data, error, initial, refreshing, reload } = useApi(`/roster/summary${qs({ date, side: 'front' })}`)

  if (initial) return <LoadingBlock />

  const all = data?.brands || []
  const rows = brand ? all.filter((b) => b.brand === brand) : all
  const keep = (list) => (list || []).filter((c) => !brand || c === brand)
  const groups = {
    pass: keep(data?.groups?.pass),
    review: keep(data?.groups?.review),
    violation: keep(data?.groups?.violation),
    pending: keep(data?.groups?.pending),
    none: keep(data?.groups?.none),
  }
  const note = footnoteLines(groups)
  const staffTotal = rows.reduce((a, b) => a + (b.staffCount ?? b.staff?.length ?? 0), 0)
  const subline = [`วันที่ ${fmtDate(date)}`, shiftLabel(data?.shift), 'TrueMoney', brand && `แบรนด์ ${brand}`].filter(Boolean).join('  •  ')
  const latest = [...(recentDates || [])].sort().reverse()[0]

  const plainText = () =>
    [
      'CENTRAL AUDIT | สรุปทะเบียนบัญชี',
      subline.replace(/ {2}/g, ' '),
      '',
      'รายชื่อพนักงานและบัญชีที่ใช้งานวันนี้',
      ...rows.map((b) => `${b.brand} — ${b.staff?.length ? b.staff.map(staffName).join(' / ') : '(ไม่มีในทะเบียน)'} — ${fmtInt(b.staffCount ?? b.staff?.length ?? 0)} คน — ${pillText(b)}`),
      ...(note.main || note.none ? ['', note.main, note.none].filter((x, i) => i === 0 || x) : []),
    ].join('\n')

  const copyText = async () => {
    const ok = await copyToClipboard(plainText())
    if (ok) toast.success('คัดลอกข้อความสรุปแล้ว — วางในแชทได้เลย')
    else toast.error('คัดลอกไม่สำเร็จ')
  }

  const downloadPng = async () => {
    const node = cardRef.current
    if (!node) return
    setBusy('png')
    try {
      const { toPng } = await import('html-to-image')
      // The clone gets the node's computed styles inlined: drop the centering margin / shadow / radius so the PNG is a clean rectangle.
      const url = await toPng(node, {
        pixelRatio: 2,
        backgroundColor: getComputedStyle(node).backgroundColor,
        cacheBust: true,
        style: { margin: '0', boxShadow: 'none', borderRadius: '0' },
      })
      const a = document.createElement('a')
      a.href = url
      a.download = `central-audit-register-${date}${brand ? `-${brand}` : ''}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (e) {
      toast.error(`สร้างรูปไม่สำเร็จ: ${e?.message || 'ไม่ทราบสาเหตุ'}`)
    } finally {
      setBusy(null)
    }
  }

  const rosterLink = { pathname: '/truewallet/front/register/roster', search }

  if (data && !rows.length) {
    return (
      <Card>
        <ErrorBanner error={error} onRetry={reload} className="m-4" />
        <EmptyState
          icon={ClipboardList}
          title={brand ? `แบรนด์ ${brand} ไม่มีทะเบียนและรายการตรวจในวันที่ ${fmtDate(date)}` : `ไม่มีทะเบียนบัญชีและรายการตรวจของวันที่ ${fmtDate(date)}`}
          description="เพิ่มรายชื่อพนักงานเข้ากะ หรือนำเข้าแท็บ “Roster วว-ดด” จากชีท แล้วสรุปประจำวันจะแสดงที่นี่"
          action={
            <>
              {latest && latest !== date && (
                <Button variant="primary" icon={CalendarSearch} onClick={() => setFilters({ from: latest, to: latest })}>
                  ไปวันที่มีทะเบียนล่าสุด ({fmtDate(latest)})
                </Button>
              )}
              <Link to={rosterLink} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg hover:bg-surface-3">
                {can.write ? <UserPlus className="size-4" aria-hidden /> : <Users className="size-4" aria-hidden />}
                {can.write ? 'เพิ่มรายชื่อเข้ากะ' : 'ดูรายชื่อเข้ากะ'}
              </Link>
              {brand && (
                <Button variant="ghost" onClick={() => setFilters({ brand: null })}>
                  ดูทุกแบรนด์
                </Button>
              )}
            </>
          }
        />
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <ErrorBanner error={error} onRetry={reload} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          รายงานสำหรับแชร์ — สีเหมือนกันทั้งโหมดสว่าง/มืด · ผลตรวจนับจากรายการที่ยังไม่ปิดเคส (แบรนด์จะ “ผ่าน” เมื่อปิดเคสครบและตรวจคลิปครบ)
        </p>
        <div className="flex flex-wrap gap-2">
          <Button icon={ClipboardCopy} onClick={copyText} disabled={!data}>
            คัดลอกข้อความสรุป
          </Button>
          <Button variant="primary" icon={ImageDown} onClick={downloadPng} loading={busy === 'png'} disabled={!data}>
            ดาวน์โหลดเป็นรูป (PNG)
          </Button>
        </div>
      </div>
      {data && staffTotal === 0 && (
        <p className="rounded-xl border border-warn/40 bg-warn-soft px-3 py-2 text-[13px] text-fg">
          ยังไม่มีรายชื่อพนักงานเข้ากะของวันนี้ — สรุปด้านล่างมีเฉพาะผลตรวจรายการ ·{' '}
          <Link to={rosterLink} className="font-medium text-accent-ink hover:underline">
            {can.write ? 'เพิ่มรายชื่อเข้ากะ' : 'ดูรายชื่อเข้ากะ'}
          </Link>
        </p>
      )}
      {data && (
        <Stale active={refreshing} className="overflow-x-auto rounded-2xl border border-line bg-surface-2 p-3 sm:p-6">
          <ReportCard cardRef={cardRef} subline={subline} rows={rows} note={note} staffTotal={staffTotal} />
        </Stale>
      )}
    </div>
  )
}
