import { useState } from 'react'
import { Activity, ClipboardPaste, FileSpreadsheet, History as HistoryIcon, Link2, OctagonX, Terminal, Trash2 } from 'lucide-react'
import SegmentBar from '../components/charts/SegmentBar'
import { BrandTag } from '../components/ui/badges'
import { ConfirmDialog } from '../components/ui/overlay'
import { Badge, Card, EmptyState, ErrorBanner, LoadingBlock, Pagination, Stale, Tabs, cx } from '../components/ui/ui'
import { api, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { fmtDate, fmtDateTime, fmtInt } from '../lib/format'
import { useToast } from '../lib/toast'
import { useApi } from '../lib/useApi'

/** Batch rows have match/review/violation; PENDING is the rest of current_rows (until the API sends `pending`). */
const withPending = (b) =>
  b.pending !== undefined ? b : { ...b, pending: Math.max(0, (b.current_rows || 0) - (b.match || 0) - (b.review || 0) - (b.violation || 0)) }

const SOURCE = {
  gsheet: { label: 'Google Sheet', icon: Link2 },
  xlsx: { label: 'ไฟล์ Excel', icon: FileSpreadsheet },
  csv: { label: 'ไฟล์ CSV', icon: FileSpreadsheet },
  paste: { label: 'วางข้อมูล', icon: ClipboardPaste },
  api: { label: 'API', icon: Terminal },
}

const ACTION = {
  'auth.login': 'เข้าสู่ระบบ',
  'auth.password_change': 'เปลี่ยนรหัสผ่าน',
  'brand.update': 'แก้ไขแบรนด์',
  'case.update': 'อัปเดตเคส',
  'case.bulk_update': 'อัปเดตเคสหลายรายการ',
  import: 'นำเข้าข้อมูล',
  'import.delete': 'ลบรอบนำเข้า',
  'import.error': 'นำเข้าไม่สำเร็จ',
  'settings.update': 'แก้ไขการตั้งค่า',
  'user.create': 'เพิ่มผู้ใช้',
  'user.update': 'แก้ไขผู้ใช้',
  'user.delete': 'ลบผู้ใช้',
}
const ACTION_TONE = { 'import.error': 'crit', 'import.delete': 'crit', 'user.delete': 'crit', import: 'accent', 'case.update': 'info', 'case.bulk_update': 'info' }

const TH = 'sticky top-0 z-10 border-b border-line bg-surface-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap text-muted'
const TD = 'border-b border-line px-3 py-2 align-middle'

function Batches() {
  const { can, refreshMeta } = useAuth()
  const toast = useToast()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const { data, error, initial, refreshing, reload } = useApi(`/imports${qs({ page, pageSize })}`)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)

  const doDelete = async () => {
    setBusy(true)
    try {
      const res = await api(`/imports/${confirm.id}`, { method: 'DELETE' })
      toast.success(`ลบรอบนำเข้า #${confirm.id} แล้ว (${fmtInt(res?.deleted ?? 0)} รายการ)`)
      setConfirm(null)
      reload()
      refreshMeta()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (initial) return <LoadingBlock />
  const rows = data?.rows || []
  return (
    <>
      <ErrorBanner error={error} onRetry={reload} className="m-4" />
      <Stale active={refreshing}>
        <div className="overflow-auto" style={{ maxHeight: 'calc(100dvh - 300px)' }}>
          <table className="w-full min-w-[880px] table-fixed border-separate border-spacing-0 text-[13px]">
            <colgroup>
              <col style={{ width: 52 }} />
              <col style={{ width: 168 }} />
              <col />
              <col style={{ width: 132 }} />
              <col style={{ width: 168 }} />
              <col style={{ width: 104 }} />
              {can.admin && <col style={{ width: 60 }} />}
            </colgroup>
            <thead>
              <tr>
                <th className={cx(TH, 'text-left')}>#</th>
                <th className={cx(TH, 'text-left')}>นำเข้าเมื่อ / โดย</th>
                <th className={cx(TH, 'text-left')}>รอบข้อมูล / แหล่งที่มา</th>
                <th className={cx(TH, 'text-right')}>แถว · เพิ่ม/อัปเดต/ลบ</th>
                <th className={cx(TH, 'text-left')}>ข้อมูลปัจจุบัน</th>
                <th className={cx(TH, 'text-left')}>ปัญหา</th>
                {can.admin && <th className={cx(TH, 'text-right')}>จัดการ</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => {
                const src = SOURCE[b.source] || { label: b.source, icon: FileSpreadsheet }
                const replaced = b.current_rows === 0 && b.row_count > 0
                return (
                  <tr key={b.id} className={cx('hover:bg-surface-2', replaced && 'text-muted')}>
                    <td className={cx(TD, 'text-muted tabular-nums')}>{b.id}</td>
                    <td className={TD}>
                      <p className="whitespace-nowrap tabular-nums">{fmtDateTime(b.created_at)}</p>
                      <p className="truncate text-xs text-muted">โดย {b.created_by || '–'}</p>
                    </td>
                    <td className={TD} title={b.title || ''}>
                      <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                        <BrandTag code={b.brand} />
                        <span className={replaced ? '' : 'text-fg'}>{b.audit_date ? fmtDate(b.audit_date) : '–'}</span>
                        {b.shift && <span className="truncate text-xs text-muted">· {b.shift}</span>}
                      </p>
                      <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                        <src.icon className="size-3.5 shrink-0" aria-hidden />
                        <span className="truncate">
                          {src.label}
                          {b.source_name ? ` · ${b.source_name}` : ''}
                          {b.title ? ` — ${b.title}` : ''}
                        </span>
                      </p>
                    </td>
                    <td className={cx(TD, 'text-right whitespace-nowrap tabular-nums')}>
                      <p className="font-semibold">{fmtInt(b.row_count)} แถว</p>
                      <p className="text-xs text-muted">
                        +{fmtInt(b.inserted)} · {fmtInt(b.updated)} · −{fmtInt(b.removed)}
                      </p>
                    </td>
                    <td className={TD}>
                      {b.current_rows > 0 ? (
                        <>
                          <SegmentBar data={withPending(b)} />
                          <p className="mt-1 text-[11px] text-muted tabular-nums">
                            {fmtInt(b.current_rows)} แถว · R {fmtInt(b.review)} · V {fmtInt(b.violation)}
                            {withPending(b).pending > 0 && <> · รอคลิป {fmtInt(withPending(b).pending)}</>}
                          </p>
                        </>
                      ) : (
                        <span className="text-xs text-subtle">{replaced ? 'ถูกแทนที่โดยรอบใหม่' : '–'}</span>
                      )}
                    </td>
                    <td className={TD}>
                      {b.errors?.length ? (
                        <Badge tone="crit" size="xs" icon={OctagonX} title={b.errors.join('\n')}>
                          {b.errors.length} ผิดพลาด
                        </Badge>
                      ) : (
                        <span className="text-xs text-subtle">–</span>
                      )}
                    </td>
                    {can.admin && (
                      <td className={cx(TD, 'text-right')}>
                        <button
                          type="button"
                          onClick={() => setConfirm(b)}
                          className="rounded-lg p-1.5 text-muted transition hover:bg-crit-soft hover:text-crit-ink"
                          aria-label={`ลบรอบนำเข้า #${b.id}`}
                          title="ลบรอบนำเข้า"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!rows.length && <EmptyState icon={HistoryIcon} title="ยังไม่มีประวัติการนำเข้า" description="รอบนำเข้าแต่ละครั้งจะแสดงที่นี่" />}
        </div>
      </Stale>
      {rows.length > 0 && (
        <Pagination
          className="border-t border-line"
          page={page}
          pageSize={pageSize}
          total={data?.total ?? 0}
          onPage={setPage}
          onPageSize={(n) => {
            setPageSize(n)
            setPage(1)
          }}
          sizes={[25, 50, 100, 200]}
        />
      )}
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={doDelete}
        busy={busy}
        title={`ลบรอบนำเข้า #${confirm?.id ?? ''}?`}
        confirmLabel="ลบรอบนำเข้า"
        message={
          <>
            <p>
              ระบบจะลบรอบนำเข้านี้และ <b className="text-fg">{fmtInt(confirm?.current_rows ?? 0)} รายการ</b> ที่ยังอ้างอิงรอบนี้อยู่
              {confirm?.brand ? ` (แบรนด์ ${confirm.brand}${confirm.audit_date ? ` วันที่ ${fmtDate(confirm.audit_date)}` : ''})` : ''} รวมถึงสถานะเคสของรายการเหล่านั้น
            </p>
            <p className="mt-2 font-medium text-crit-ink">การลบไม่สามารถย้อนกลับได้</p>
          </>
        }
      />
    </>
  )
}

function parseDetail(detail) {
  if (!detail || detail === 'null') return null
  try {
    const v = JSON.parse(detail)
    return v
  } catch {
    return detail
  }
}

function DetailCell({ detail }) {
  const v = parseDetail(detail)
  if (v === null || v === undefined) return <span className="text-subtle">–</span>
  if (typeof v !== 'object') return <span className="block truncate" title={String(v)}>{String(v)}</span>
  const entries = Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== '')
  const text = entries.map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`).join(' · ')
  return (
    <span className="flex flex-wrap gap-1" title={text}>
      {entries.slice(0, 8).map(([k, x]) => (
        <span key={k} className="inline-flex max-w-[260px] items-center gap-1 rounded-md bg-surface-3 px-1.5 py-px text-[11px]">
          <span className="text-muted">{k}</span>
          <span className="truncate text-fg">{typeof x === 'object' ? JSON.stringify(x) : String(x)}</span>
        </span>
      ))}
      {entries.length > 8 && <span className="text-[11px] text-muted">+{entries.length - 8}</span>}
    </span>
  )
}

function ActivityLog() {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const { data, error, initial, refreshing, reload } = useApi(`/activity${qs({ page, pageSize })}`)
  if (initial) return <LoadingBlock />
  const rows = data?.rows || []
  return (
    <>
      <ErrorBanner error={error} onRetry={reload} className="m-4" />
      <Stale active={refreshing}>
        <div className="overflow-auto" style={{ maxHeight: 'calc(100dvh - 300px)' }}>
          <table className="w-full min-w-[860px] table-fixed border-separate border-spacing-0 text-[13px]">
            <colgroup>
              <col style={{ width: 180 }} />
              <col style={{ width: 130 }} />
              <col style={{ width: 190 }} />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th className={cx(TH, 'text-left')}>เวลา</th>
                <th className={cx(TH, 'text-left')}>ผู้ใช้</th>
                <th className={cx(TH, 'text-left')}>กิจกรรม</th>
                <th className={cx(TH, 'text-left')}>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="hover:bg-surface-2">
                  <td className={cx(TD, 'whitespace-nowrap tabular-nums')}>{fmtDateTime(a.at)}</td>
                  <td className={cx(TD, 'truncate font-medium')}>{a.actor || '–'}</td>
                  <td className={TD}>
                    <Badge tone={ACTION_TONE[a.action] || 'neutral'} size="xs" title={a.action}>
                      {ACTION[a.action] || a.action}
                    </Badge>
                  </td>
                  <td className={cx(TD, 'text-muted')}>
                    <DetailCell detail={a.detail} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <EmptyState icon={Activity} title="ยังไม่มีบันทึกกิจกรรม" />}
        </div>
      </Stale>
      {rows.length > 0 && (
        <Pagination
          className="border-t border-line"
          page={page}
          pageSize={pageSize}
          total={data?.total ?? 0}
          onPage={setPage}
          onPageSize={(n) => {
            setPageSize(n)
            setPage(1)
          }}
          sizes={[25, 50, 100, 200]}
        />
      )}
    </>
  )
}

export default function HistoryPage() {
  const [tab, setTab] = useState('batches')
  return (
    <Card className="min-w-0">
      <Tabs
        className="px-3"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'batches', label: 'รอบนำเข้า', icon: HistoryIcon },
          { value: 'activity', label: 'บันทึกกิจกรรม', icon: Activity },
        ]}
      />
      {tab === 'batches' ? <Batches /> : <ActivityLog />}
    </Card>
  )
}
