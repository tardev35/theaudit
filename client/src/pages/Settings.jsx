import { useEffect, useMemo, useState } from 'react'
import { Building2, Check, CircleCheck, KeyRound, Landmark, Pencil, RefreshCw, Save, ScrollText, Search, TriangleAlert, X } from 'lucide-react'
import { AccountStatusBadge, BrandTag, ResultBadge } from '../components/ui/badges'
import { Badge, Button, Card, EmptyState, ErrorBanner, Field, Input, LoadingBlock, Select, Stale, Switch, Tabs, cx, inputCls } from '../components/ui/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { SYNC_INTERVALS } from '../lib/constants'
import { useFilters } from '../lib/filters'
import { fmtDateTime, fmtInt, fmtRelative } from '../lib/format'
import { useToast } from '../lib/toast'
import { useApi } from '../lib/useApi'

const TH = 'sticky top-0 z-10 border-b border-line bg-surface-2 px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted'
const TD = 'border-b border-line px-3 py-2 align-middle'

/* ------------------------------------------------------------------ sync */
function SyncTab() {
  const { can, refreshMeta } = useAuth()
  const toast = useToast()
  const { data, error, initial, refreshing, reload } = useApi('/settings')
  const [url, setUrl] = useState('')
  const [interval, setIntervalMin] = useState(0)
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    if (data) {
      setUrl(data.gsheetUrl || '')
      setIntervalMin(Number(data.syncIntervalMin) || 0)
    }
  }, [data])

  if (initial) return <LoadingBlock />
  const dirty = data && (url !== (data.gsheetUrl || '') || interval !== (Number(data.syncIntervalMin) || 0))
  const intervalOptions = SYNC_INTERVALS.some((o) => o.value === interval) ? SYNC_INTERVALS : [...SYNC_INTERVALS, { value: interval, label: `ทุก ${interval} นาที` }]

  const save = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api('/settings', { method: 'PUT', body: { gsheetUrl: url.trim(), syncIntervalMin: interval } })
      toast.success('บันทึกการตั้งค่าแล้ว')
      reload()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  const syncNow = async () => {
    setSyncing(true)
    try {
      const res = await api('/imports/gsheet', { method: 'POST', body: {} })
      const t = res?.totals || {}
      toast.success(`ซิงก์แล้ว ${fmtInt(t.rows)} แถว (เพิ่ม ${fmtInt(t.inserted)} · อัปเดต ${fmtInt(t.updated)} · ลบ ${fmtInt(t.removed)})`)
      refreshMeta()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSyncing(false)
      reload()
    }
  }

  const s = data?.lastSyncSummary
  return (
    <div className="grid gap-5 p-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-5">
        <ErrorBanner error={error} onRetry={reload} />
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field label="ลิงก์ Google Sheet หลัก" htmlFor="set-url" hint="ต้องแชร์แบบ “ทุกคนที่มีลิงก์ดูได้” — ใช้เป็นค่าเริ่มต้นในหน้านำเข้าข้อมูลและการซิงก์อัตโนมัติ">
            <Input id="set-url" value={url} onChange={(e) => setUrl(e.target.value)} disabled={!can.admin} placeholder="https://docs.google.com/spreadsheets/d/…" />
          </Field>
          <Field label="ซิงก์อัตโนมัติ" htmlFor="set-interval" hint="ระบบจะดึงข้อมูลจาก Google Sheet ตามรอบเวลาที่กำหนด">
            <Select id="set-interval" value={interval} onChange={(e) => setIntervalMin(Number(e.target.value))} disabled={!can.admin} className="max-w-[220px]">
              {intervalOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            {can.admin ? (
              <Button type="submit" variant="primary" icon={Save} loading={saving} disabled={!dirty}>
                บันทึกการตั้งค่า
              </Button>
            ) : (
              <p className="text-xs text-muted">เฉพาะผู้ดูแลระบบที่แก้ไขการตั้งค่าได้</p>
            )}
            {can.write && (
              <Button icon={RefreshCw} onClick={syncNow} loading={syncing}>
                ซิงก์ตอนนี้
              </Button>
            )}
          </div>
        </form>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <Stale active={refreshing}>
          <div className="rounded-2xl border border-line bg-surface-2 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-fg">
              <RefreshCw className="size-4 text-muted" aria-hidden /> การซิงก์ล่าสุด
            </p>
            {data?.lastSyncAt ? (
              <>
                <p className="mt-2 text-sm text-fg">{fmtDateTime(data.lastSyncAt)}</p>
                <p className="text-xs text-muted">
                  {fmtRelative(data.lastSyncAt)}
                  {s?.by ? ` · โดย ${s.by}` : ''}
                </p>
                {s && typeof s === 'object' ? (
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                    {[
                      ['แถว', s.rows],
                      ['เพิ่ม', s.inserted],
                      ['อัปเดต', s.updated],
                      ['คงเดิม', s.unchanged],
                      ['ลบ', s.removed],
                      ['ผิดพลาด', s.errors],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-lg border border-line bg-surface px-2 py-1.5">
                        <dt className="text-[11px] text-muted">{k}</dt>
                        <dd className={cx('text-sm font-semibold', k === 'ผิดพลาด' && v > 0 ? 'text-crit-ink' : 'text-fg')}>{v === undefined ? '–' : fmtInt(v)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : s ? (
                  <p className="mt-2 text-xs text-muted">{String(s)}</p>
                ) : null}
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">ยังไม่เคยซิงก์</p>
            )}
            {data?.lastSyncError && (
              <p className="mt-3 flex items-start gap-2 rounded-lg border border-crit/30 bg-crit-soft px-3 py-2 text-xs text-crit-ink">
                <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>ซิงก์ล่าสุดล้มเหลว: {data.lastSyncError}</span>
              </p>
            )}
          </div>
        </Stale>

        <div className="rounded-2xl border border-line bg-surface-2 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-fg">
            <KeyRound className="size-4 text-muted" aria-hidden /> Import token (API)
          </p>
          {data?.importTokenConfigured ? (
            <p className="mt-2 flex items-center gap-2 text-sm">
              <Badge tone="good" icon={CircleCheck} size="xs">
                ตั้งค่าแล้ว
              </Badge>
              <span className="text-muted">สคริปต์ภายนอกนำเข้าได้ด้วย Bearer token</span>
            </p>
          ) : (
            <div className="mt-2 text-sm">
              <Badge tone="warn" icon={TriangleAlert} size="xs">
                ยังไม่ได้ตั้งค่า
              </Badge>
              <p className="mt-1.5 text-muted">
                กำหนด <code className="rounded bg-surface-3 px-1 text-fg">IMPORT_TOKEN</code> ในไฟล์ <code className="rounded bg-surface-3 px-1 text-fg">.env</code> ของเซิร์ฟเวอร์ แล้วรีสตาร์ตระบบ
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- brands */
function BrandRow({ b, canEdit, onSaved }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(b.name || '')
  const [aliases, setAliases] = useState(b.aliases || '')
  const [busy, setBusy] = useState(false)

  const patch = async (body, msg) => {
    setBusy(true)
    try {
      await api(`/brands/${encodeURIComponent(b.code)}`, { method: 'PATCH', body })
      toast.success(msg)
      setEditing(false)
      onSaved()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr className={cx('hover:bg-surface-2', !b.active && 'opacity-60')}>
      <td className={TD}>
        <BrandTag code={b.code} />
      </td>
      <td className={TD}>
        {editing ? (
          <input value={name} onChange={(e) => setName(e.target.value)} className={cx(inputCls, 'h-8 w-full')} aria-label={`ชื่อแบรนด์ ${b.code}`} autoFocus />
        ) : (
          <span className={b.name ? 'text-fg' : 'text-subtle'}>{b.name || '–'}</span>
        )}
      </td>
      <td className={TD}>
        {editing ? (
          <input value={aliases} onChange={(e) => setAliases(e.target.value)} className={cx(inputCls, 'h-8 w-full')} placeholder="คั่นด้วยจุลภาค เช่น TDD" aria-label={`ชื่อเรียกอื่นของ ${b.code}`} />
        ) : (
          <span className="flex flex-wrap gap-1">
            {(b.aliases || '')
              .split(/[,\s]+/)
              .filter(Boolean)
              .map((a) => (
                <span key={a} className="rounded-md bg-surface-3 px-1.5 py-px text-xs text-fg">
                  {a}
                </span>
              ))}
            {!b.aliases && <span className="text-subtle">–</span>}
          </span>
        )}
      </td>
      <td className={TD}>
        <Switch checked={!!b.active} disabled={!canEdit || busy} onChange={(v) => patch({ active: v ? 1 : 0 }, `${v ? 'เปิด' : 'ปิด'}ใช้งานแบรนด์ ${b.code} แล้ว`)} label={<span className="text-xs text-muted">{b.active ? 'ใช้งาน' : 'ปิด'}</span>} />
      </td>
      <td className={cx(TD, 'text-right whitespace-nowrap')}>
        {canEdit &&
          (editing ? (
            <span className="inline-flex gap-1">
              <Button size="xs" variant="primary" icon={Check} loading={busy} onClick={() => patch({ name: name.trim() || null, aliases: aliases.trim() }, `บันทึกแบรนด์ ${b.code} แล้ว`)}>
                บันทึก
              </Button>
              <Button
                size="xs"
                variant="ghost"
                icon={X}
                onClick={() => {
                  setEditing(false)
                  setName(b.name || '')
                  setAliases(b.aliases || '')
                }}
              >
                ยกเลิก
              </Button>
            </span>
          ) : (
            <button type="button" onClick={() => setEditing(true)} className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label={`แก้ไขแบรนด์ ${b.code}`} title="แก้ไข">
              <Pencil className="size-4" />
            </button>
          ))}
      </td>
    </tr>
  )
}

function BrandsTab() {
  const { can, refreshMeta } = useAuth()
  const { data, error, initial, refreshing, reload } = useApi('/brands')
  if (initial) return <LoadingBlock />
  const rows = data?.rows || []
  return (
    <div className="p-5">
      <ErrorBanner error={error} onRetry={reload} className="mb-3" />
      <p className="mb-3 text-xs text-muted">ชื่อเรียกอื่น (aliases) ใช้จับคู่ชื่อแท็บในชีต เช่น “TDD 21-11” → TD · แบรนด์ที่ปิดใช้งานจะไม่แสดงในตัวเลือกแบรนด์</p>
      <Stale active={refreshing}>
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th className={cx(TH, 'w-24')}>รหัส</th>
                <th className={TH}>ชื่อแบรนด์</th>
                <th className={TH}>ชื่อเรียกอื่น</th>
                <th className={cx(TH, 'w-36')}>สถานะ</th>
                <th className={cx(TH, 'w-40 text-right')}>{can.admin ? 'จัดการ' : ''}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <BrandRow
                  key={`${b.code}|${b.name}|${b.aliases}|${b.active}`}
                  b={b}
                  canEdit={can.admin}
                  onSaved={() => {
                    reload()
                    refreshMeta()
                  }}
                />
              ))}
            </tbody>
          </table>
          {!rows.length && <EmptyState compact icon={Building2} title="ยังไม่มีแบรนด์" />}
        </div>
      </Stale>
    </div>
  )
}

/* -------------------------------------------------------------- accounts */
function AccountsTab() {
  const { brand: globalBrand } = useFilters()
  const { brands } = useAuth()
  const { data, error, initial, reload } = useApi('/accounts')
  const [q, setQ] = useState('')
  const [brand, setBrand] = useState(globalBrand || '')
  const [status, setStatus] = useState('')

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (data?.rows || []).filter(
      (a) =>
        (!brand || a.brand === brand) &&
        (!status || (status === '__none__' ? !a.status : a.status === status)) &&
        (!needle || [a.account_code, a.wallet, a.owner, a.note].some((v) => String(v || '').toLowerCase().includes(needle))),
    )
  }, [data, q, brand, status])

  if (initial) return <LoadingBlock />
  return (
    <div className="p-5">
      <ErrorBanner error={error} onRetry={reload} className="mb-3" />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหารหัสบัญชี เจ้าของ หมายเหตุ…" className={cx(inputCls, 'w-full pl-9')} aria-label="ค้นหาบัญชี" />
        </div>
        <Select value={brand} onChange={(e) => setBrand(e.target.value)} className="w-auto min-w-[130px]" aria-label="กรองแบรนด์">
          <option value="">ทุกแบรนด์</option>
          {brands.map((b) => (
            <option key={b.code} value={b.code}>
              {b.code}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto min-w-[130px]" aria-label="กรองสถานะ">
          <option value="">ทุกสถานะ</option>
          <option value="หลัก">หลัก</option>
          <option value="สำรอง">สำรอง</option>
          <option value="ห้ามใช้">ห้ามใช้</option>
        </Select>
        <span className="text-xs text-muted">
          {fmtInt(rows.length)} / {fmtInt(data?.rows?.length ?? 0)} บัญชี · อ่านอย่างเดียว (แก้ไขที่แท็บ Master Mapping ในชีตแล้วนำเข้าใหม่)
        </span>
      </div>
      <div className="overflow-auto rounded-xl border border-line" style={{ maxHeight: 'calc(100dvh - 340px)' }}>
        <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className={TH}>รหัสบัญชี</th>
              <th className={TH}>แบรนด์</th>
              <th className={TH}>บัญชี / Wallet</th>
              <th className={TH}>เจ้าของบัญชี</th>
              <th className={TH}>สถานะ</th>
              <th className={TH}>หมายเหตุ</th>
              <th className={TH}>อัปเดตเมื่อ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="hover:bg-surface-2">
                <td className={cx(TD, 'max-w-[240px] truncate font-medium')} title={a.account_code}>
                  {a.account_code}
                </td>
                <td className={TD}>
                  <BrandTag code={a.brand} />
                </td>
                <td className={cx(TD, 'text-muted')}>{a.wallet || '–'}</td>
                <td className={TD}>{a.owner || '–'}</td>
                <td className={TD}>
                  <AccountStatusBadge status={a.status} />
                </td>
                <td className={cx(TD, 'max-w-[240px] truncate text-muted')} title={a.note || ''}>
                  {a.note || '–'}
                </td>
                <td className={cx(TD, 'whitespace-nowrap text-muted tabular-nums')}>{fmtDateTime(a.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <EmptyState compact icon={Landmark} title="ไม่พบบัญชี" description="นำเข้าแท็บ Master Mapping เพื่อเพิ่มรายชื่อบัญชี" />}
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- rules */
function RulesTab() {
  const { data, error, initial, reload } = useApi('/rules')
  if (initial) return <LoadingBlock />
  const rows = data?.rows || []
  return (
    <div className="p-5">
      <ErrorBanner error={error} onRetry={reload} className="mb-3" />
      <p className="mb-3 text-xs text-muted">กฎการตรวจจากแท็บ Rule Setting ในชีต · อ่านอย่างเดียว</p>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className={cx(TH, 'w-14')}>#</th>
              <th className={cx(TH, 'w-56')}>ชื่อกฎ</th>
              <th className={TH}>เงื่อนไข</th>
              <th className={cx(TH, 'w-36')}>ผลตรวจ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-surface-2">
                <td className={cx(TD, 'text-muted tabular-nums')}>{r.sort ?? r.id}</td>
                <td className={cx(TD, 'font-medium')}>{r.name}</td>
                <td className={cx(TD, 'text-muted')}>{r.condition}</td>
                <td className={TD}>
                  <ResultBadge result={String(r.result || '').toUpperCase()} label={r.result} size="xs" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <EmptyState compact icon={ScrollText} title="ยังไม่มีกฎการตรวจ" description="นำเข้าแท็บ Rule Setting เพื่อแสดงกฎที่นี่" />}
      </div>
    </div>
  )
}

export default function SettingsPage() {
  const [tab, setTab] = useState('sync')
  return (
    <Card className="min-w-0">
      <Tabs
        className="px-3"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'sync', label: 'แหล่งข้อมูลและการซิงก์', icon: RefreshCw },
          { value: 'brands', label: 'แบรนด์', icon: Building2 },
          { value: 'accounts', label: 'Master Mapping', icon: Landmark },
          { value: 'rules', label: 'กฎการตรวจ', icon: ScrollText },
        ]}
      />
      {tab === 'sync' && <SyncTab />}
      {tab === 'brands' && <BrandsTab />}
      {tab === 'accounts' && <AccountsTab />}
      {tab === 'rules' && <RulesTab />}
    </Card>
  )
}
