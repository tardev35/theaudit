import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Bot, Building2, Check, CircleCheck, KeyRound, Landmark, Pencil, RefreshCw, Save, ScrollText, TriangleAlert, X } from 'lucide-react'
import { BrandTag, ResultBadge } from '../components/ui/badges'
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

/** Master Mapping moved to ฝ่าย TrueWallet › ทะเบียนบัญชี (editable there). */
function MappingPointer() {
  const { globalSearch } = useFilters()
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
        <Landmark className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-fg">Master Mapping (บัญชีที่อนุญาต) ย้ายไปอยู่ที่ ฝ่าย TrueWallet › ทะเบียนบัญชี</p>
        <p className="text-xs text-muted">ดู / เพิ่ม / แก้ไขบัญชีได้ในระบบโดยตรง พร้อมรายชื่อพนักงานเข้ากะรายวัน</p>
      </div>
      <Link
        to={{ pathname: '/truewallet/front/register/accounts', search: globalSearch }}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 text-sm font-medium text-fg hover:border-line-strong hover:bg-surface-3"
      >
        ไปที่บัญชีทั้งหมด <ArrowRight className="size-4" aria-hidden />
      </Link>
    </div>
  )
}

/* ------------------------------------------------------------ audit engine */
function EngineTab() {
  const { can } = useAuth()
  const toast = useToast()
  const { data, error, initial, reload } = useApi('/settings')
  const [model, setModel] = useState('')
  const [conc, setConc] = useState(4)
  const [keep, setKeep] = useState(3)
  const [par, setPar] = useState(1)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (data?.engine) {
      setModel(data.engine.model)
      setConc(data.engine.concurrency)
      setKeep(data.engine.keepVideoDays)
      setPar(data.engine.parallel ?? 1)
    }
  }, [data])
  if (initial) return <LoadingBlock />
  const e = data?.engine || {}
  const dirty = e && (model !== e.model || conc !== e.concurrency || keep !== e.keepVideoDays || par !== (e.parallel ?? 1))
  const save = async (ev) => {
    ev.preventDefault()
    setSaving(true)
    try {
      await api('/settings', { method: 'PUT', body: { engineModel: model, engineConcurrency: conc, engineKeepVideoDays: keep, engineParallel: par } })
      toast.success('บันทึกการตั้งค่าแล้ว')
      reload()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid gap-5 p-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <form onSubmit={save} className="flex flex-col gap-4">
        <ErrorBanner error={error} onRetry={reload} />
        <Field label="โมเดล Claude ที่ใช้อ่านเฟรมและสลิป" htmlFor="eng-model" hint="มีผลกับงานที่เริ่มประมวลผลหลังจากนี้ · ค่าใช้จ่ายต่อวอลเล็ท-วัน (≈300 ภาพ, ราคา Anthropic พ.ย. 2026): Haiku ≈ ฿5 · Sonnet ≈ ฿90 · Opus ≈ ฿180">
          <Select id="eng-model" value={model} onChange={(ev) => setModel(ev.target.value)} disabled={!can.admin} className="max-w-md">
            {(e.models || []).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </Select>
        </Field>
        <Field label="อ่านภาพพร้อมกัน" htmlFor="eng-conc" hint="จำนวนคำขอ Claude API ที่ส่งพร้อมกัน (1–8) · ถ้าเจอ 429 ให้ลดลง">
          <Input id="eng-conc" type="number" min={1} max={8} value={conc} onChange={(ev) => setConc(Number(ev.target.value))} disabled={!can.admin} className="max-w-30" />
        </Field>
        <Field label="ประมวลผลพร้อมกันกี่งาน" htmlFor="eng-par" hint="1–3 งาน · ขั้นตัดเฟรมใช้ CPU ของเซิร์ฟเวอร์หนัก (เครื่องใช้ร่วมกับบริการอื่น) ถ้าเพิ่มแล้วงานช้าลงหรือล้มให้กลับมาที่ 1">
          <Input id="eng-par" type="number" min={1} max={3} value={par} onChange={(ev) => setPar(Number(ev.target.value))} disabled={!can.admin} className="max-w-30" />
        </Field>
        <Field label="เก็บไฟล์วิดีโอไว้กี่วัน" htmlFor="eng-keep" hint="หลังประมวลผลเสร็จ ระบบเก็บเฉพาะเฟรมที่ใช้ตรวจ วิดีโอต้นฉบับถูกลบตามอายุนี้ (0 = ลบทันทีรอบถัดไป)">
          <Input id="eng-keep" type="number" min={0} max={30} value={keep} onChange={(ev) => setKeep(Number(ev.target.value))} disabled={!can.admin} className="max-w-30" />
        </Field>
        {can.admin ? <Button type="submit" variant="primary" icon={Save} loading={saving} disabled={!dirty} className="w-fit">บันทึกการตั้งค่า</Button> : <p className="text-xs text-muted">เฉพาะผู้ดูแลระบบที่แก้ไขการตั้งค่าได้</p>}
      </form>
      <div className="rounded-2xl border border-line bg-surface-2 p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-fg"><Bot className="size-4 text-muted" /> สถานะบนเซิร์ฟเวอร์</p>
        <dl className="mt-3 grid gap-2">
          <div className="flex items-center justify-between"><dt className="text-muted">ANTHROPIC_API_KEY</dt><dd>{e.apiKey ? <Badge tone="good" icon={CircleCheck}>ตั้งค่าแล้ว</Badge> : <Badge tone="crit" icon={X}>ยังไม่ตั้ง</Badge>}</dd></div>
          <div className="flex items-center justify-between"><dt className="text-muted">ffmpeg</dt><dd>{e.ffmpeg ? <Badge tone="good" icon={CircleCheck}>พร้อม</Badge> : <Badge tone="crit" icon={X}>ไม่พบ</Badge>}</dd></div>
          <div className="flex items-center justify-between"><dt className="text-muted">ตรวจอัตโนมัติ</dt><dd>{e.enabled ? <Badge tone="good">เปิดใช้ได้</Badge> : <Badge tone="warn">ยังใช้ไม่ได้</Badge>}</dd></div>
        </dl>
        <p className="mt-3 text-xs text-muted">ตั้งค่าในไฟล์ .env ของเซิร์ฟเวอร์และติดตั้ง ffmpeg ตาม docs/DEPLOY.md</p>
      </div>
    </div>
  )
}

export default function SettingsPage() {
  const [tab, setTab] = useState('sync')
  return (
    <div className="flex flex-col gap-4">
      <MappingPointer />
      <Card className="min-w-0">
        <Tabs
          className="px-3"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'sync', label: 'แหล่งข้อมูลและการซิงก์', icon: RefreshCw },
            { value: 'brands', label: 'แบรนด์', icon: Building2 },
            { value: 'rules', label: 'กฎการตรวจ', icon: ScrollText },
            { value: 'engine', label: 'ตรวจอัตโนมัติ', icon: Bot },
          ]}
        />
        {tab === 'sync' && <SyncTab />}
        {tab === 'brands' && <BrandsTab />}
        {tab === 'rules' && <RulesTab />}
        {tab === 'engine' && <EngineTab />}
      </Card>
    </div>
  )
}
