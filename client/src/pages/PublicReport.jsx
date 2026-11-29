import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ListChecks, Lock, Moon, Sun } from 'lucide-react'
import { Badge, Card, CardHeader, EmptyState, ErrorBanner, LoadingBlock, SegmentedControl, cx } from '../components/ui/ui'
import ReportView from '../components/report/ReportView'
import { fmtDate } from '../lib/format'
import { useTheme } from '../lib/theme'

/**
 * Public, read-only report (/r/:slug) — no login, no AppShell.
 * Data is a prepared JSON file (GET /api/public/reports/:slug, see docs/API.md); it never
 * contains usernames, and customer names / numbers are already masked.
 */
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
          <button type="button" onClick={toggle} className="flex size-9 items-center justify-center rounded-xl border border-line bg-surface-2 text-muted hover:text-fg" aria-label={theme === 'dark' ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมมืด'}>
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
              <Badge tone="accent" className="w-fit">ตรวจอัตโนมัติ · Audit Engine</Badge>
              <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-[28px]">{data.title}</h1>
              {data.generatedAt && <p className="text-sm text-muted">สร้างเมื่อ {fmtDate(data.generatedAt.slice(0, 10))}</p>}
              {days.length > 1 && (
                <SegmentedControl className="mt-2 w-fit" ariaLabel="เลือกวัน" options={days.map((d) => ({ value: d.key, label: `${d.brand} · ${fmtDate(d.date)}` }))} value={dayKey} onChange={(k) => setParams({ day: k }, { replace: true })} />
              )}
            </div>

            {day ? <ReportView key={day.key} day={day} /> : <EmptyState title="ไม่มีข้อมูลในรายงานนี้" />}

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
