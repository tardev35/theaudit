import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Coins, Database, Download, FilterX, ListChecks, Search, SearchX, Upload, Video, X } from 'lucide-react'
import DataTable from '../components/txn/DataTable'
import { DEPOSIT_COLUMNS, WITHDRAW_COLUMNS } from '../components/txn/columns'
import TxnDrawer from '../components/txn/TxnDrawer'
import { Button, Card, EmptyState, ErrorBanner, LoadingBlock, Pagination, SegmentedControl, Select, Stale, TONE_TEXT, cx, inputCls } from '../components/ui/ui'
import { apiUrl, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { DEPT_META, RESULTS, RESULT_META } from '../lib/constants'
import { useFilters } from '../lib/filters'
import { fmtDate, fmtInt, fmtMoney, fmtRange, fmtShare } from '../lib/format'
import { useApi, useDebounced } from '../lib/useApi'

/** One cell of the summary strip: label (icon + text), value, optional share. */
function StripCell({ icon: Icon, tone, label, value, sub, className }) {
  return (
    <div className={cx('min-w-0 bg-surface px-4 py-3', className)}>
      <p className="flex items-center gap-1.5 truncate text-xs text-muted">
        <Icon className={cx('size-3.5 shrink-0', tone ? TONE_TEXT[tone] : 'text-subtle')} aria-hidden />
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-0.5 truncate text-xl leading-tight font-bold text-fg">
        {value}
        {sub && <span className="ml-1.5 text-xs font-medium text-muted">{sub}</span>}
      </p>
    </div>
  )
}

/** 7 cells; spans keep every row of the gap-px grid full (2 → 4 → 7 columns). Shares are % of all rows. */
function SummaryTiles({ s }) {
  const t = s || { total: 0, match: 0, review: 0, violation: 0, pending: 0, systemAmount: 0, clipAmount: 0 }
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-card md:grid-cols-4 2xl:grid-cols-7">
      <StripCell icon={Database} label="รายการทั้งหมด" value={fmtInt(t.total)} className="col-span-2 md:col-span-1" />
      {RESULTS.map((k) => {
        const m = RESULT_META[k]
        const v = t[m.count] || 0
        return <StripCell key={k} icon={m.icon} tone={m.tone} label={`${k} · ${m.th}`} value={fmtInt(v)} sub={fmtShare(v, t.total)} />
      })}
      <StripCell icon={Coins} label="ยอดระบบรวม (บาท)" value={fmtMoney(t.systemAmount ?? 0)} />
      <StripCell icon={Video} label="ยอดในคลิปรวม (บาท)" value={fmtMoney(t.clipAmount ?? 0)} className="md:col-span-2 2xl:col-span-1" />
    </div>
  )
}

/** `side` ('front' | 'back') is sent with every list / summary / export request; omit = both sides. */
export default function AuditPage({ department, side }) {
  const isWithdraw = department === 'withdraw'
  const dept = DEPT_META[department]
  const { brand, from, to, setFilters, globalSearch } = useFilters()
  const { latestDate, can } = useAuth()

  const [result, setResult] = useState('')
  const [account, setAccount] = useState('')
  const [channel, setChannel] = useState('')
  const [type, setType] = useState('')
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 350)
  const [pageSize, setPageSize] = useState(50)
  const [sort, setSort] = useState({ key: 'txn_at', dir: 'asc' })
  const [open, setOpen] = useState(null)

  const base = { department, side, brand, from, to, account, channel, type: isWithdraw ? type : '', q }
  const filterKey = JSON.stringify({ ...base, result, pageSize, sort })
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const setPage = (p) => setPageState({ key: filterKey, page: p })

  const listQuery = qs({ ...base, result, page, pageSize, sort: sort.key, dir: sort.dir })
  const main = useApi(`/transactions${listQuery}`)
  // Segment counts must ignore the result filter (summary follows all filters).
  const counts = useApi(result ? `/transactions${qs({ ...base, pageSize: 1 })}` : null)
  const summary = result ? counts.data?.summary : main.data?.summary
  const facets = main.data?.facets
  const rows = main.data?.rows || []

  const exportHref = apiUrl(`/transactions/export${qs({ ...base, result, sort: sort.key, dir: sort.dir })}`)
  const hasLocalFilters = !!(result || account || channel || type || search)
  const clearLocal = () => {
    setResult('')
    setAccount('')
    setChannel('')
    setType('')
    setSearch('')
  }

  const onSort = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'txn_at' || key === 'brand' ? 'asc' : 'desc' }))

  const resultOptions = useMemo(
    () => [
      { value: '', label: 'ทั้งหมด', count: summary?.total },
      ...RESULTS.map((k) => ({
        value: k,
        label: RESULT_META[k].label,
        icon: RESULT_META[k].icon,
        tone: RESULT_META[k].tone,
        count: summary?.[RESULT_META[k].count] ?? (summary ? 0 : undefined),
      })),
    ],
    [summary],
  )

  if (main.initial) return <LoadingBlock />

  const noDataAtAll = summary && summary.total === 0 && !account && !channel && !type && !q
  const onLatest = latestDate && from === latestDate && to === latestDate

  const empty = noDataAtAll ? (
    <EmptyState
      icon={Upload}
      title={`ไม่มีรายการ${dept.short}${side === 'front' ? ' (TrueWallet หน้าบ้าน)' : side === 'back' ? ' (TrueWallet หลังบ้าน)' : ''}${brand ? ` แบรนด์ ${brand}` : ''} ในช่วง ${fmtRange(from, to)}`}
      description={latestDate ? `ข้อมูลล่าสุดในระบบคือวันที่ ${fmtDate(latestDate)} — เลือกวันดังกล่าวหรือนำเข้าข้อมูลรอบใหม่` : 'ยังไม่มีข้อมูลในระบบ — เริ่มจากการนำเข้าข้อมูล'}
      action={
        <>
          {latestDate && !onLatest && (
            <Button variant="primary" onClick={() => setFilters({ from: latestDate, to: latestDate })}>
              ไปที่วันล่าสุด ({fmtDate(latestDate)})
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
  ) : (
    <EmptyState
      icon={SearchX}
      title="ไม่พบรายการตามตัวกรอง"
      description="ลองปรับตัวกรองผลตรวจ บัญชี ช่องทาง หรือคำค้นหา"
      action={
        hasLocalFilters && (
          <Button icon={FilterX} onClick={clearLocal}>
            ล้างตัวกรอง
          </Button>
        )
      }
    />
  )

  return (
    <div className="flex flex-col gap-4">
      <Stale active={counts.loading && !!result && !counts.data}>
        <SummaryTiles s={summary} />
      </Stale>

      <ErrorBanner error={main.error} onRetry={main.reload} />

      <Card className="min-w-0">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl ariaLabel="กรองผลตรวจ" options={resultOptions} value={result} onChange={setResult} />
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
            <a href={exportHref} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg transition hover:border-line-strong hover:bg-surface-3" download>
              <Download className="size-4" aria-hidden /> ส่งออก CSV
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-[220px] flex-1 items-center gap-2 sm:max-w-[300px]">
              <span className="shrink-0 text-xs text-muted">บัญชี</span>
              <Select value={account} onChange={(e) => setAccount(e.target.value)} aria-label="กรองรหัสบัญชี">
                <option value="">ทุกบัญชี</option>
                {(facets?.accounts || []).map((a) => (
                  <option key={a.value ?? '__none__'} value={a.value ?? '__none__'}>
                    {a.value === '__none__' || !a.value ? '(ไม่มีรหัสบัญชี)' : a.value} · {fmtInt(a.count)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex min-w-[200px] flex-1 items-center gap-2 sm:max-w-[260px]">
              <span className="shrink-0 text-xs text-muted">{isWithdraw ? 'ช่องทาง / คิว' : 'ช่องทาง'}</span>
              <Select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="กรองช่องทาง">
                <option value="">ทุกช่องทาง</option>
                {(facets?.channels || [])
                  .filter((c) => c.value)
                  .map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.value} · {fmtInt(c.count)}
                    </option>
                  ))}
              </Select>
            </label>
            {isWithdraw && (
              <label className="flex min-w-[160px] items-center gap-2">
                <span className="shrink-0 text-xs text-muted">ประเภท</span>
                <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="กรองประเภท">
                  <option value="">ทั้งหมด</option>
                  {(facets?.types?.length ? facets.types : [{ value: 'ถอน' }, { value: 'โอนทุน' }])
                    .filter((t) => t.value)
                    .map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.value}
                        {t.count !== undefined ? ` · ${fmtInt(t.count)}` : ''}
                      </option>
                    ))}
                </Select>
              </label>
            )}
            {hasLocalFilters && (
              <Button variant="ghost" size="sm" icon={FilterX} onClick={clearLocal}>
                ล้างตัวกรอง
              </Button>
            )}
            <span className="ml-auto flex items-center gap-1.5 text-xs text-muted">
              <ListChecks className="size-3.5" aria-hidden />
              พบ {fmtInt(main.data?.total ?? 0)} รายการ
            </span>
          </div>
        </div>

        <Stale active={main.refreshing}>
          <DataTable
            columns={isWithdraw ? WITHDRAW_COLUMNS : DEPOSIT_COLUMNS}
            rows={rows}
            onRowClick={setOpen}
            activeKey={open?.id}
            sort={sort}
            onSort={onSort}
            empty={empty}
            minHeight={rows.length ? undefined : 0}
          />
        </Stale>
        {rows.length > 0 && (
          <Pagination
            className="border-t border-line"
            page={page}
            pageSize={pageSize}
            total={main.data?.total ?? 0}
            onPage={setPage}
            onPageSize={setPageSize}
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
          main.mutate((d) => (d ? { ...d, rows: d.rows.map((r) => (r.id === u.id ? { ...r, ...u } : r)) } : d))
        }}
      />
    </div>
  )
}
