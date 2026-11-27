import { useMemo, useState } from 'react'
import { CircleCheck, Coins, Download, FilterX, Search, SearchX, X } from 'lucide-react'
import DataTable from '../components/txn/DataTable'
import { EXCEPTION_COLUMNS } from '../components/txn/columns'
import TxnDrawer from '../components/txn/TxnDrawer'
import { Button, Card, EmptyState, ErrorBanner, LoadingBlock, Pagination, SegmentedControl, Select, Stale, Switch, TONE, cx, inputCls } from '../components/ui/ui'
import { api, apiUrl, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { CASES, CASE_META, CASE_RESULTS, DEPARTMENTS, DEPT_META, RESULT_META, hasCase } from '../lib/constants'
import { useFilters } from '../lib/filters'
import { fmtInt, fmtMoney, fmtRange } from '../lib/format'
import { useToast } from '../lib/toast'
import { useApi, useDebounced } from '../lib/useApi'

function CaseChips({ value, onChange }) {
  const toggle = (c) => {
    const next = new Set(value)
    if (next.has(c)) next.delete(c)
    else next.add(c)
    onChange(next)
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="กรองสถานะเคส">
      <span className="mr-0.5 text-xs text-muted">สถานะเคส</span>
      {CASES.map((c) => {
        const m = CASE_META[c]
        const on = value.has(c)
        return (
          <button
            key={c}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(c)}
            className={cx(
              'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition',
              on ? TONE[m.tone] : 'border-line bg-surface-2 text-muted hover:text-fg',
            )}
          >
            <m.icon className="size-3.5" aria-hidden />
            {m.th}
          </button>
        )
      })}
    </div>
  )
}

function BulkBar({ ids, onDone, onClear }) {
  const toast = useToast()
  const { refreshMeta } = useAuth()
  const [status, setStatus] = useState('checking')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const apply = async () => {
    setBusy(true)
    try {
      const body = { ids, case_status: status }
      if (note.trim()) body.case_note = note.trim()
      const res = await api('/transactions/bulk-case', { method: 'POST', body })
      toast.success(`อัปเดตสถานะเคส ${fmtInt(res?.updated ?? ids.length)} รายการเป็น “${CASE_META[status].th}” แล้ว`)
      setNote('')
      onDone()
      refreshMeta()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="animate-pop-in sticky bottom-0 z-20 flex flex-wrap items-center gap-2 border-t border-accent/40 bg-surface px-4 py-3 shadow-[0_-12px_30px_-20px_rgb(0_0_0/0.5)]">
      <span className="rounded-lg bg-accent px-2.5 py-1 text-sm font-semibold text-on-accent tabular-nums">เลือก {fmtInt(ids.length)} รายการ</span>
      <span className="text-sm text-muted">เปลี่ยนสถานะเป็น</span>
      <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto min-w-[140px]" aria-label="สถานะเคสใหม่">
        {CASES.map((c) => (
          <option key={c} value={c}>
            {CASE_META[c].long}
          </option>
        ))}
      </Select>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="บันทึก (ไม่บังคับ)" aria-label="บันทึกของผู้ตรวจ" className={cx(inputCls, 'min-w-[200px] flex-1')} />
      <Button variant="primary" onClick={apply} loading={busy}>
        อัปเดตเคส
      </Button>
      <Button variant="ghost" onClick={onClear} disabled={busy}>
        ยกเลิกการเลือก
      </Button>
    </div>
  )
}

export default function Exceptions() {
  const { brand, from, to } = useFilters()
  const { can } = useAuth()
  const [useDates, setUseDates] = useState(false)
  const [cases, setCases] = useState(() => new Set(['open', 'checking']))
  const [result, setResult] = useState('')
  const [department, setDepartment] = useState('')
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 350)
  const [pageSize, setPageSize] = useState(50)
  const [sort, setSort] = useState({ key: 'txn_at', dir: 'desc' })
  const [open, setOpen] = useState(null)

  const caseList = CASES.filter((c) => cases.has(c))
  const base = {
    exceptions: 1,
    brand,
    from: useDates ? from : '',
    to: useDates ? to : '',
    case: caseList.length && caseList.length < CASES.length ? caseList : '',
    result,
    department,
    q,
  }
  const filterKey = JSON.stringify({ ...base, pageSize, sort })
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const setPage = (p) => setPageState({ key: filterKey, page: p })

  const { data, error, initial, refreshing, reload, mutate } = useApi(`/transactions${qs({ ...base, page, pageSize, sort: sort.key, dir: sort.dir })}`)
  const rows = data?.rows || []

  // selection is scoped to the current filter + page
  const selKey = filterKey + '|' + page
  const [selState, setSelState] = useState({ key: selKey, ids: new Set() })
  const selected = selState.key === selKey ? selState.ids : new Set()
  const setSelected = (ids) => setSelState({ key: selKey, ids })
  const selectable = can.write
  // only REVIEW / VIOLATION carry a case (the server refuses MATCH and PENDING)
  const selectableRows = useMemo(() => rows.filter((r) => hasCase(r.result)), [rows])

  const onSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }))
  const hasFilters = result || department || search || useDates || caseList.join() !== 'open,checking'
  const reset = () => {
    setResult('')
    setDepartment('')
    setSearch('')
    setUseDates(false)
    setCases(new Set(['open', 'checking']))
  }

  if (initial) return <LoadingBlock />
  const s = data?.summary

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
          <p className="text-xs text-muted">รายการตามตัวกรอง</p>
          <p className="text-2xl font-bold text-fg">{fmtInt(s?.total ?? 0)}</p>
        </div>
        {CASE_RESULTS.map((k) => {
          const m = RESULT_META[k]
          return (
            <div key={k} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
              <span className={cx('flex size-9 items-center justify-center rounded-xl border', TONE[m.tone])}>
                <m.icon className="size-[18px]" aria-hidden />
              </span>
              <div>
                <p className="text-xs text-muted">
                  {k} · {m.th}
                </p>
                <p className="text-2xl leading-tight font-bold text-fg">{fmtInt(s?.[m.count] ?? 0)}</p>
              </div>
            </div>
          )
        })}
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
          <span className="flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
            <Coins className="size-[18px]" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-muted">ยอดระบบรวม (บาท)</p>
            <p className="truncate text-2xl leading-tight font-bold text-fg">{fmtMoney(s?.systemAmount ?? 0)}</p>
          </div>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={reload} />

      <Card className="min-w-0">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel="กรองผลตรวจ"
              value={result}
              onChange={setResult}
              options={[
                { value: '', label: 'ทุกผลตรวจ' },
                ...CASE_RESULTS.map((k) => ({ value: k, label: RESULT_META[k].label, icon: RESULT_META[k].icon, tone: RESULT_META[k].tone })),
              ]}
            />
            <Select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-auto min-w-[140px]" aria-label="กรองฝ่าย">
              <option value="">ทุกฝ่าย</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {DEPT_META[d].th}
                </option>
              ))}
            </Select>
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหา Username, ชื่อลูกค้า, บัญชี, รายละเอียด…"
                aria-label="ค้นหารายการ"
                className={cx(inputCls, 'w-full pr-8 pl-9')}
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted hover:text-fg" aria-label="ล้างคำค้นหา">
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <a
              href={apiUrl(`/transactions/export${qs({ ...base, sort: sort.key, dir: sort.dir })}`)}
              download
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg transition hover:border-line-strong hover:bg-surface-3"
            >
              <Download className="size-4" aria-hidden /> ส่งออก CSV
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <CaseChips value={cases} onChange={setCases} />
            <Switch checked={useDates} onChange={setUseDates} label={<span className="text-[13px]">เฉพาะช่วงวันที่ที่เลือก <span className="text-muted">({fmtRange(from, to)})</span></span>} />
            {!useDates && <span className="text-xs text-muted">แสดงทุกวันที่{brand ? ` · แบรนด์ ${brand}` : ''}</span>}
            {hasFilters && (
              <Button variant="ghost" size="sm" icon={FilterX} onClick={reset} className="ml-auto">
                คืนค่าตัวกรอง
              </Button>
            )}
          </div>
        </div>

        <Stale active={refreshing}>
          <DataTable
            columns={EXCEPTION_COLUMNS}
            rows={rows}
            onRowClick={setOpen}
            activeKey={open?.id}
            sort={sort}
            onSort={onSort}
            selectable={selectable}
            selected={selected}
            onToggle={(id, v) => {
              const n = new Set(selected)
              if (v) n.add(id)
              else n.delete(id)
              setSelected(n)
            }}
            onToggleAll={(v) => setSelected(v ? new Set(selectableRows.map((r) => r.id)) : new Set())}
            empty={
              hasFilters ? (
                <EmptyState icon={SearchX} title="ไม่พบรายการตามตัวกรอง" description="ลองเปลี่ยนสถานะเคส ผลตรวจ หรือฝ่าย" action={<Button icon={FilterX} onClick={reset}>คืนค่าตัวกรอง</Button>} />
              ) : (
                <EmptyState icon={CircleCheck} title="ไม่มีเคสค้างตรวจ" description="ทุกรายการที่มีข้อสังเกตถูกปิดเคสแล้ว" />
              )
            }
          />
        </Stale>
        {rows.length > 0 && (
          <Pagination className="border-t border-line" page={page} pageSize={pageSize} total={data?.total ?? 0} onPage={setPage} onPageSize={setPageSize} />
        )}
        {selectable && selected.size > 0 && (
          <BulkBar
            ids={[...selected]}
            onClear={() => setSelected(new Set())}
            onDone={() => {
              setSelected(new Set())
              reload()
            }}
          />
        )}
      </Card>

      <TxnDrawer
        txn={open}
        rows={rows}
        onNavigate={setOpen}
        onClose={() => setOpen(null)}
        onUpdated={(u) => {
          setOpen(u)
          mutate((d) => (d ? { ...d, rows: d.rows.map((r) => (r.id === u.id ? { ...r, ...u } : r)) } : d))
        }}
      />
    </div>
  )
}
