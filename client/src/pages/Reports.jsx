import { useState } from 'react'
import { Building2, CalendarDays, Download, FileBarChart, Landmark } from 'lucide-react'
import StatusLegend from '../components/charts/StatusLegend'
import TrendChart from '../components/charts/TrendChart'
import ReportTable, { sumOf } from '../components/ReportTable'
import { AccountStatusBadge, BrandTag } from '../components/ui/badges'
import { Card, EmptyState, ErrorBanner, LoadingBlock, SegmentedControl, Select, Stale, Tabs, cx } from '../components/ui/ui'
import { apiUrl, qs } from '../lib/api'
import { DEPARTMENTS, DEPT_META, exceptionCount } from '../lib/constants'
import { useFilters } from '../lib/filters'
import { fmtDate, fmtInt, fmtMoney, fmtRange, fmtShare } from '../lib/format'
import { useApi } from '../lib/useApi'

const n = (key) => ({ key, align: 'right', render: (r) => fmtInt(r[key]), total: (rows) => fmtInt(sumOf(rows, key)) })
const amt = (key) => ({ key, align: 'right', render: (r) => fmtMoney(r[key] ?? 0), total: (rows) => fmtMoney(sumOf(rows, key)) })
/** REVIEW + VIOLATION as % of all rows (PENDING rows count in the total, not as exceptions). */
const excPct = {
  key: 'excPct',
  header: '% ข้อสังเกต',
  align: 'right',
  value: (r) => (r.total ? exceptionCount(r) / r.total : null),
  render: (r) => fmtShare(exceptionCount(r), r.total),
  total: (rows) => fmtShare(sumOf(rows, 'review') + sumOf(rows, 'violation'), sumOf(rows, 'total')),
}
const pendingCol = { ...n('pending'), header: 'รอตรวจคลิป', render: (r) => fmtInt(r.pending || 0) }
const statusCols = [
  { ...n('total'), header: 'ทั้งหมด' },
  { ...n('match'), header: 'MATCH' },
  { ...n('review'), header: 'REVIEW' },
  { ...n('violation'), header: 'VIOLATION' },
  pendingCol,
  excPct,
]

const BRAND_COLUMNS = [
  { key: 'brand', header: 'แบรนด์', render: (r) => <BrandTag code={r.brand} />, total: () => 'รวม' },
  ...statusCols,
  { ...n('depositCount'), header: 'จำนวนฝาก' },
  { ...amt('depositAmount'), header: 'ยอดฝาก' },
  { ...n('withdrawCount'), header: 'จำนวนถอน' },
  { ...amt('withdrawAmount'), header: 'ยอดถอน' },
  { ...amt('capitalAmount'), header: 'โอนทุน' },
  { ...amt('exceptionAmount'), header: 'ยอดที่ต้องตรวจ' },
  { ...n('openCases'), header: 'เคสค้าง' },
]

const DAILY_COLUMNS = [
  { key: 'date', header: 'วันที่', render: (r) => <span className="whitespace-nowrap">{fmtDate(r.date)}</span>, total: (rows) => `รวม ${fmtInt(rows.length)} วัน` },
  ...statusCols,
  { ...amt('depositAmount'), header: 'ยอดฝาก' },
  { ...amt('withdrawAmount'), header: 'ยอดถอน' },
]

function accountFlag(a) {
  if (!a.account_code) return null
  if (a.mappingBrand && a.brand && a.mappingBrand !== a.brand) return 'crit'
  if (!a.mappingStatus || a.mappingStatus === 'ห้ามใช้') return 'crit'
  if (a.mappingStatus === 'สำรอง') return 'warn'
  return null
}

const ACCOUNT_COLUMNS = [
  {
    key: 'account_code',
    header: 'รหัสบัญชี',
    render: (r) => (
      <span className="block max-w-[240px] truncate font-medium" title={r.account_code || ''}>
        {r.account_code || <span className="text-muted">(ไม่ระบุรหัสบัญชี)</span>}
      </span>
    ),
    total: (rows) => `รวม ${fmtInt(rows.length)} บัญชี`,
  },
  {
    key: 'wallet_account',
    header: 'บัญชี TrueMoney',
    render: (r) => (
      <span className="block max-w-[240px] truncate text-muted" title={r.wallet_account || ''}>
        {r.wallet_account || '–'}
      </span>
    ),
  },
  { key: 'brand', header: 'แบรนด์', render: (r) => <BrandTag code={r.brand} /> },
  { ...n('total'), header: 'ทั้งหมด' },
  { ...n('depositCount'), header: 'ฝาก' },
  { ...amt('depositAmount'), header: 'ยอดฝาก' },
  { ...n('withdrawCount'), header: 'ถอน' },
  { ...amt('withdrawAmount'), header: 'ยอดถอน' },
  { ...n('match'), header: 'MATCH' },
  { ...n('review'), header: 'REVIEW' },
  { ...n('violation'), header: 'VIOLATION' },
  pendingCol,
  {
    key: 'mappingStatus',
    header: 'สถานะ Mapping',
    render: (r) =>
      r.account_code ? (
        <AccountStatusBadge
          status={r.mappingStatus}
          wrongBrand={r.mappingBrand && r.brand && r.mappingBrand !== r.brand ? `อยู่ในแบรนด์ ${r.mappingBrand} ตาม Master Mapping` : undefined}
        />
      ) : (
        <span className="text-xs text-muted">ไม่ระบุบัญชี</span>
      ),
  },
]

const TABS = [
  { value: 'brands', label: 'สรุปรายแบรนด์', icon: Building2 },
  { value: 'daily', label: 'รายวัน', icon: CalendarDays },
  { value: 'accounts', label: 'รายบัญชี', icon: Landmark },
]

export default function Reports() {
  const { brand, from, to } = useFilters()
  const [tab, setTab] = useState('brands')
  const [department, setDepartment] = useState('')
  const [dailyView, setDailyView] = useState('both')

  const PARAMS = {
    brands: { from, to, department },
    daily: { brand, from, to, department },
    accounts: { brand, from, to },
  }
  const params = PARAMS[tab]
  // one query per tab so a tab never renders another tab's rows while switching
  const qBrands = useApi(`/reports/brands${qs(PARAMS.brands)}`, { enabled: tab === 'brands' })
  const qDaily = useApi(`/reports/daily${qs(PARAMS.daily)}`, { enabled: tab === 'daily' })
  const qAccounts = useApi(`/reports/accounts${qs(PARAMS.accounts)}`, { enabled: tab === 'accounts' })
  const { data, error, initial, refreshing, reload } = { brands: qBrands, daily: qDaily, accounts: qAccounts }[tab]
  const rows = data?.rows || []
  const csvHref = apiUrl(`/reports/${tab}${qs({ ...params, format: 'csv' })}`)

  const empty = <EmptyState compact icon={FileBarChart} title={`ไม่มีข้อมูลในช่วง ${fmtRange(from, to)}`} description="ลองเปลี่ยนช่วงวันที่หรือแบรนด์ที่ด้านบน" />

  return (
    <Card className="min-w-0">
      <Tabs className="px-3" value={tab} onChange={setTab} tabs={TABS} />
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <label className="flex items-center gap-2">
          <span className="text-xs text-muted">ฝ่าย</span>
          <Select
            value={tab === 'accounts' ? '' : department}
            onChange={(e) => setDepartment(e.target.value)}
            disabled={tab === 'accounts'}
            className="w-auto min-w-[150px]"
            aria-label="เลือกฝ่าย"
            title={tab === 'accounts' ? 'รายงานรายบัญชีไม่แยกตามฝ่าย' : undefined}
          >
            <option value="">ทุกฝ่าย</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {DEPT_META[d].th}
              </option>
            ))}
          </Select>
        </label>
        <p className="text-xs text-muted">
          ช่วง <span className="font-medium text-fg">{fmtRange(from, to)}</span>
          {tab === 'brands' ? (
            brand ? (
              <> · แสดงทุกแบรนด์ (ไฮไลต์ {brand})</>
            ) : (
              <> · ทุกแบรนด์</>
            )
          ) : (
            <> · {brand ? `แบรนด์ ${brand}` : 'ทุกแบรนด์'}</>
          )}
        </p>
        {tab === 'daily' && (
          <SegmentedControl
            size="sm"
            ariaLabel="มุมมอง"
            value={dailyView}
            onChange={setDailyView}
            options={[
              { value: 'both', label: 'กราฟ + ตาราง' },
              { value: 'table', label: 'ตารางเท่านั้น' },
            ]}
          />
        )}
        <a
          href={csvHref}
          download
          className="ml-auto inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg transition hover:border-line-strong hover:bg-surface-3"
        >
          <Download className="size-4" aria-hidden /> ส่งออก CSV
        </a>
      </div>

      <ErrorBanner error={error} onRetry={reload} className="m-4" />
      {initial ? (
        <LoadingBlock />
      ) : (
        <Stale active={refreshing}>
          {tab === 'daily' && dailyView === 'both' && rows.length > 0 && (
            <div className="border-b border-line px-5 py-4">
              <StatusLegend className="mb-3" />
              <TrendChart data={rows} height={220} />
            </div>
          )}
          {tab === 'brands' && (
            <ReportTable
              key="brands"
              columns={BRAND_COLUMNS}
              rows={rows}
              rowKey={(r) => r.brand}
              rowClass={(r) => (brand && r.brand === brand ? 'bg-accent-soft' : '')}
              empty={empty}
              minWidth={1260}
            />
          )}
          {tab === 'daily' && (
            <ReportTable key="daily" columns={DAILY_COLUMNS} rows={rows} rowKey={(r) => r.date} empty={empty} minWidth={980} maxHeight={dailyView === 'both' ? '420px' : undefined} />
          )}
          {tab === 'accounts' && (
            <ReportTable
              key="accounts"
              columns={ACCOUNT_COLUMNS}
              rows={rows}
              rowKey={(r, i) => `${r.brand}|${r.account_code ?? '__none__'}|${i}`}
              rowClass={(r) => cx(accountFlag(r) === 'crit' && 'shadow-[inset_3px_0_0_var(--crit)]', accountFlag(r) === 'warn' && 'shadow-[inset_3px_0_0_var(--warn)]')}
              empty={empty}
              minWidth={1380}
            />
          )}
        </Stale>
      )}
    </Card>
  )
}
