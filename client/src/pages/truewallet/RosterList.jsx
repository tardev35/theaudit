import { useId, useMemo, useRef, useState } from 'react'
import { CalendarSearch, CopyPlus, FileUp, Pencil, Plus, ShieldAlert, ShieldX, Trash2, UserPlus, Users } from 'lucide-react'
import { AccountStatusBadge, BrandTag } from '../../components/ui/badges'
import { ConfirmDialog, Modal } from '../../components/ui/overlay'
import { Badge, Button, Card, EmptyState, ErrorBanner, Field, Input, LoadingBlock, Select, Stale, Textarea, cx } from '../../components/ui/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { fmtDate, fmtDateTime, fmtInt } from '../../lib/format'
import {
  CHECK_STATUS_SUGGESTIONS,
  ROSTER_SOURCE,
  SIDE_META,
  STATEMENT_SUGGESTIONS,
  brandOrder,
  brandTokens,
  makeBrandResolver,
  nowHHMM,
  rosterFlags,
  shiftLabel,
  shortWallet,
} from '../../lib/roster'
import { useToast } from '../../lib/toast'
import { useApi } from '../../lib/useApi'
import RosterImport from './RosterImport'

const TH = 'sticky top-0 z-10 border-b border-line bg-surface-2 px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted'
const TD = 'border-b border-line px-3 py-2 align-middle'
const FIELDS = ['shift', 'brand', 'nickname', 'full_name', 'account_code', 'wallet', 'statement', 'check_status', 'note']

function SourceTag({ r }) {
  const m = ROSTER_SOURCE[r.source] || { th: r.source || '–', icon: Pencil }
  const Icon = m.icon
  const by = [r.updated_by && `โดย ${r.updated_by}`, r.updated_at && fmtDateTime(r.updated_at)].filter(Boolean).join(' · ')
  return (
    <span className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap text-subtle" title={by ? `${m.th} — ${by}` : m.th}>
      <Icon className="size-3" aria-hidden />
      {m.th}
    </span>
  )
}

/* ------------------------------------------------------- account picker */
function accountMatches(accounts, query, brand, resolve) {
  const q = query.trim().toLowerCase()
  let list = accounts || []
  if (q) list = list.filter((a) => [a.account_code, a.wallet, a.nickname, a.owner, a.brand].some((v) => String(v || '').toLowerCase().includes(q)))
  if (brand) {
    const inBrand = (a) => (brandTokens(a.brand, resolve).includes(brand) ? 1 : 0)
    list = [...list].sort((a, b) => inBrand(b) - inBrand(a))
  }
  return list.slice(0, 40)
}

/** Combobox: free text (account_code) with suggestions from Master Mapping. */
function AccountPicker({ id, value, onChange, onPick, accounts, loading, brand, resolve }) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const matches = useMemo(() => accountMatches(accounts, value, brand, resolve), [accounts, value, brand, resolve])
  const show = open && (matches.length > 0 || loading)

  const pick = (a) => {
    onPick(a)
    setOpen(false)
  }
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => Math.min(i + 1, matches.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && show && matches[active]) {
      e.preventDefault()
      pick(matches[active])
    } else if (e.key === 'Escape' && show) {
      e.stopPropagation() // close the list, not the modal
      setOpen(false)
    }
  }

  return (
    <div className="relative">
      <Input
        id={id}
        data-autofocus
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={show && matches[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        placeholder="พิมพ์รหัสบัญชี ชื่อเล่น ชื่อ หรือเลข Wallet…"
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
      />
      {show && (
        <ul id={listId} role="listbox" aria-label="บัญชีใน Master Mapping" className="absolute top-full right-0 left-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop">
          {loading && !matches.length && <li className="px-3 py-2 text-xs text-muted">กำลังโหลดรายชื่อบัญชี…</li>}
          {matches.map((a, i) => (
            <li
              key={a.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(a)
              }}
              onMouseEnter={() => setActive(i)}
              className={cx('cursor-pointer rounded-lg px-2.5 py-1.5', i === active ? 'bg-accent-soft' : 'hover:bg-surface-2')}
            >
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{a.account_code}</span>
                <span className="shrink-0 text-[11px] font-semibold text-accent-ink">{a.brand}</span>
                <AccountStatusBadge status={a.status} />
              </span>
              <span className="block truncate text-[11px] text-muted">{[a.wallet, a.nickname, a.owner].filter(Boolean).join(' · ') || '–'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Suggestions({ items, onPick, label }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={label}>
      {items.map((s) => (
        <button
          key={s.label}
          type="button"
          onClick={() => onPick(s)}
          className="rounded-lg border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-muted transition hover:border-line-strong hover:text-fg"
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}

/* --------------------------------------------------------- add / edit form */
function RosterForm({ row, date, defaultBrand, defaultShift, sameDayRows, onClose, onSaved }) {
  const isNew = !row?.id
  const { brands } = useAuth()
  const toast = useToast()
  const resolve = useMemo(() => makeBrandResolver(brands), [brands])
  const accounts = useApi('/accounts?side=front')
  const [f, setF] = useState(() =>
    isNew
      ? { shift: defaultShift || '', brand: defaultBrand || '', nickname: '', full_name: '', account_code: '', wallet: '', statement: '', check_status: '', note: '' }
      : Object.fromEntries(FIELDS.map((k) => [k, row[k] ?? ''])),
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const statementRef = useRef(null)
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const uid = useId()

  const accountRows = accounts.data?.rows || []
  const code = f.account_code.trim()
  const mapped = code ? accountRows.find((a) => a.account_code.trim().toLowerCase() === code.toLowerCase()) : null
  const mappedBrands = mapped ? brandTokens(mapped.brand, resolve) : []
  const dup = code ? sameDayRows.find((r) => r.id !== row?.id && (r.account_code || '').trim().toLowerCase() === code.toLowerCase()) : null

  const pickAccount = (a) => {
    const tokens = brandTokens(a.brand, resolve).filter((t) => brands.some((b) => b.code === t))
    setF((s) => ({
      ...s,
      account_code: a.account_code,
      brand: tokens.includes(s.brand) ? s.brand : tokens[0] || s.brand,
      wallet: shortWallet(a.wallet, a.account_code) || s.wallet,
      nickname: a.nickname || s.nickname,
      full_name: a.owner || s.full_name,
    }))
  }

  const submit = async (e) => {
    e.preventDefault()
    const body = Object.fromEntries(FIELDS.map((k) => [k, String(f[k] ?? '').trim() || null]))
    if (!body.brand) return setError('กรุณาเลือกแบรนด์')
    if (!body.nickname && !body.full_name && !body.account_code) return setError('กรุณาระบุชื่อเล่น ชื่อ-นามสกุล หรือรหัสบัญชีอย่างน้อยหนึ่งช่อง')
    setSaving(true)
    setError('')
    try {
      if (isNew) {
        await api('/roster', { method: 'POST', body: { roster_date: date, side: 'front', ...body } })
        toast.success(`เพิ่ม ${body.nickname || body.full_name || body.account_code} (${body.brand}) ในทะเบียนแล้ว`)
      } else {
        const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => v !== (row[k] ?? null)))
        if (Object.keys(changed).length) {
          await api(`/roster/${row.id}`, { method: 'PATCH', body: changed })
          toast.success('บันทึกการแก้ไขแล้ว')
        }
      }
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const shifts = [...new Set(['07:00–19:00', ...sameDayRows.map((r) => r.shift).filter(Boolean)])]

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      size="lg"
      title={isNew ? 'เพิ่มรายชื่อพนักงานเข้ากะ' : `แก้ไขรายชื่อ · ${row.nickname || row.full_name || row.account_code || ''}`}
      description={`ทะเบียนวันที่ ${fmtDate(date)} · TrueWallet หน้าบ้าน${!isNew && row.source !== 'manual' ? ' — เมื่อบันทึก แถวนี้จะเป็น “แก้ในระบบ” และการนำเข้าจากชีทจะไม่เขียนทับ' : ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            ยกเลิก
          </Button>
          <Button variant="primary" type="submit" form={`${uid}-form`} loading={saving}>
            {isNew ? 'เพิ่มรายชื่อ' : 'บันทึก'}
          </Button>
        </>
      }
    >
      <form id={`${uid}-form`} onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label="รหัสบัญชี (จาก Master Mapping)"
          htmlFor={`${uid}-acc`}
          hint="เลือกจากรายการเพื่อเติมแบรนด์ / Wallet / ชื่อเล่น / ชื่อ-นามสกุลให้อัตโนมัติ · พิมพ์เองได้ถ้ายังไม่มีใน Mapping"
        >
          <AccountPicker
            id={`${uid}-acc`}
            value={f.account_code}
            onChange={(v) => set('account_code', v)}
            onPick={pickAccount}
            accounts={accountRows}
            loading={accounts.loading}
            brand={f.brand}
            resolve={resolve}
          />
        </Field>
        {code && !accounts.loading && (
          <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            {mapped ? (
              <>
                <span className="text-muted">Master Mapping:</span>
                <AccountStatusBadge status={mapped.status} />
                <span className="text-muted">แบรนด์ {mapped.brand}</span>
                {mapped.side && mapped.side !== 'front' && <Badge size="xs">{SIDE_META[mapped.side]?.th || mapped.side}</Badge>}
                {f.brand && !mappedBrands.includes(f.brand) && (
                  <Badge tone="warn" icon={ShieldAlert} size="xs">
                    แบรนด์ไม่ตรงกับที่เลือก ({f.brand})
                  </Badge>
                )}
              </>
            ) : (
              <Badge tone="crit" icon={ShieldX} size="xs">
                ไม่อยู่ใน Master Mapping
              </Badge>
            )}
            {dup && (
              <Badge tone="warn" icon={ShieldAlert} size="xs">
                บัญชีนี้มีในทะเบียนวันนี้แล้ว ({dup.brand} · {dup.nickname || dup.full_name || '–'})
              </Badge>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="แบรนด์" htmlFor={`${uid}-brand`}>
            <Select id={`${uid}-brand`} value={f.brand} onChange={(e) => set('brand', e.target.value)} required>
              <option value="">— เลือกแบรนด์ —</option>
              {brands.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.code}
                  {b.name && b.name !== b.code ? ` · ${b.name}` : ''}
                </option>
              ))}
              {f.brand && !brands.some((b) => b.code === f.brand) && <option value={f.brand}>{f.brand}</option>}
            </Select>
          </Field>
          <Field label="Wallet (4 ตัวท้าย)" htmlFor={`${uid}-wallet`}>
            <Input id={`${uid}-wallet`} value={f.wallet} onChange={(e) => set('wallet', e.target.value)} placeholder="*1234" />
          </Field>
          <Field label="กะ" htmlFor={`${uid}-shift`}>
            <Input id={`${uid}-shift`} value={f.shift} onChange={(e) => set('shift', e.target.value)} list={`${uid}-shifts`} placeholder="07:00–19:00" />
            <datalist id={`${uid}-shifts`}>
              {shifts.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Field label="ชื่อเล่น" htmlFor={`${uid}-nick`}>
            <Input id={`${uid}-nick`} value={f.nickname} onChange={(e) => set('nickname', e.target.value)} />
          </Field>
          <Field label="ชื่อ-นามสกุล" htmlFor={`${uid}-name`}>
            <Input id={`${uid}-name`} value={f.full_name} onChange={(e) => set('full_name', e.target.value)} />
          </Field>
        </div>

        <Field label="Statement ที่ส่ง" htmlFor={`${uid}-stmt`}>
          <Input ref={statementRef} id={`${uid}-stmt`} value={f.statement} onChange={(e) => set('statement', e.target.value)} placeholder="เช่น คลิป ส่ง 18:40" />
          <Suggestions
            label="ตัวเลือก Statement"
            items={STATEMENT_SUGGESTIONS}
            onPick={(s) => {
              set('statement', s.make(nowHHMM()))
              setTimeout(() => statementRef.current?.focus(), 0)
            }}
          />
        </Field>

        <Field label="สถานะตรวจ" htmlFor={`${uid}-check`}>
          <Input id={`${uid}-check`} value={f.check_status} onChange={(e) => set('check_status', e.target.value)} placeholder="เช่น ตรวจแล้ว (PEDPRO+คลิป)" />
          <Suggestions label="ตัวเลือกสถานะตรวจ" items={CHECK_STATUS_SUGGESTIONS.map((s) => ({ label: s }))} onPick={(s) => set('check_status', s.label)} />
        </Field>

        <Field label="หมายเหตุ" htmlFor={`${uid}-note`}>
          <Textarea id={`${uid}-note`} rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} />
        </Field>

        {error && (
          <p role="alert" className="rounded-xl border border-crit/30 bg-crit-soft px-3 py-2 text-sm text-crit-ink">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}

/* ---------------------------------------------------------------- list */
/** ทะเบียนบัญชี › รายชื่อเข้ากะ — staff + accounts used on one day, grouped by brand. */
export default function RosterList({ date, brand, roster, recentDates, setFilters }) {
  const { can, brands } = useAuth()
  const toast = useToast()
  const resolve = useMemo(() => makeBrandResolver(brands), [brands])
  const order = useMemo(() => brandOrder(brands), [brands])
  const [editing, setEditing] = useState(null) // null | 'new' | RosterRow
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(null) // 'delete' | 'copy'
  const [importing, setImporting] = useState(false)
  const { data, error, initial, refreshing, reload } = roster

  const allRows = useMemo(() => data?.rows || [], [data])
  const rows = useMemo(
    () =>
      allRows
        .filter((r) => !brand || r.brand === brand)
        .sort((a, b) => order(a.brand) - order(b.brand) || a.brand.localeCompare(b.brand) || a.id - b.id),
    [allRows, brand, order],
  )
  const groups = useMemo(() => {
    const out = []
    for (const r of rows) {
      const last = out[out.length - 1]
      if (last && last.brand === r.brand) last.rows.push(r)
      else out.push({ brand: r.brand, rows: [r] })
    }
    return out
  }, [rows])

  const flagged = useMemo(() => {
    let crit = 0
    let warn = 0
    for (const r of rows) {
      const tones = rosterFlags(r, resolve).map((x) => x.tone)
      if (tones.includes('crit')) crit++
      else if (tones.includes('warn')) warn++
    }
    return { crit, warn }
  }, [rows, resolve])

  const shifts = [...new Set(allRows.map((r) => r.shift).filter(Boolean))]
  const prevDate = [...(recentDates || [])].sort().reverse().find((d) => d < date)
  const latest = [...(recentDates || [])].sort().reverse()[0]
  const dayEmpty = allRows.length === 0

  const copyPrev = async () => {
    setBusy('copy')
    try {
      const res = await api('/roster/copy', { method: 'POST', body: { from: prevDate, to: date, side: 'front' } })
      toast.success(`คัดลอก ${fmtInt(res?.copied ?? 0)} รายชื่อจากวันที่ ${fmtDate(prevDate)} แล้ว — กรอก Statement / สถานะตรวจของวันนี้ต่อได้เลย`)
      reload()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const doDelete = async () => {
    setBusy('delete')
    try {
      await api(`/roster/${deleting.id}`, { method: 'DELETE' })
      toast.success(`ลบ ${deleting.nickname || deleting.full_name || deleting.account_code || 'รายชื่อ'} (${deleting.brand}) ออกจากทะเบียนแล้ว`)
      setDeleting(null)
      reload()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  if (initial) return <LoadingBlock />

  const copyButton = can.write && prevDate && (
    <Button
      icon={CopyPlus}
      onClick={copyPrev}
      loading={busy === 'copy'}
      disabled={!dayEmpty || !!busy || refreshing}
      title={dayEmpty ? `คัดลอกรายชื่อทุกแบรนด์จากวันที่ ${fmtDate(prevDate)} (ล้าง Statement / สถานะตรวจ)` : 'คัดลอกได้เฉพาะวันที่ยังไม่มีรายชื่อ'}
    >
      คัดลอกจากวันก่อน ({fmtDate(prevDate)})
    </Button>
  )

  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-fg">
            รายชื่อพนักงานเข้ากะ {fmtDate(date)}
            {shifts.length > 0 && <span className="font-normal text-muted"> ({shifts.map(shiftLabel).join(', ')})</span>} แยกตามแบรนด์
          </h2>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span>
              {fmtInt(rows.length)} คน · {fmtInt(groups.length)} แบรนด์{brand ? ` (กรองแบรนด์ ${brand})` : ''}
            </span>
            {flagged.crit > 0 && (
              <Badge tone="crit" icon={ShieldX} size="xs">
                Mapping มีปัญหา {flagged.crit}
              </Badge>
            )}
            {flagged.warn > 0 && (
              <Badge tone="warn" icon={ShieldAlert} size="xs">
                ควรตรวจสอบ {flagged.warn}
              </Badge>
            )}
          </p>
        </div>
        {copyButton}
        {can.write && (
          <Button icon={FileUp} onClick={() => setImporting(true)}>
            นำเข้า
          </Button>
        )}
        {can.write && (
          <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
            เพิ่มรายชื่อ
          </Button>
        )}
      </div>

      <ErrorBanner error={error} onRetry={reload} className="m-4" />

      {rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title={dayEmpty ? `ยังไม่มีรายชื่อเข้ากะของวันที่ ${fmtDate(date)}` : `ไม่มีรายชื่อของแบรนด์ ${brand} ในวันนี้`}
          description={
            dayEmpty
              ? can.write
                ? 'เพิ่มรายชื่อทีละคน คัดลอกจากวันก่อน หรือนำเข้าจากไฟล์ชีท / วางจากชีท / รูปภาพ'
                : 'ทีมตรวจยังไม่ได้ลงทะเบียนรายชื่อของวันนี้'
              : 'วันนี้มีรายชื่อของแบรนด์อื่น — เลือก “ทุกแบรนด์” เพื่อดูทั้งหมด'
          }
          action={
            <>
              {can.write && (
                <Button variant="primary" icon={UserPlus} onClick={() => setEditing('new')}>
                  เพิ่มรายชื่อ
                </Button>
              )}
              {can.write && (
                <Button icon={FileUp} onClick={() => setImporting(true)}>
                  นำเข้า
                </Button>
              )}
              {dayEmpty && copyButton}
              {dayEmpty && latest && latest !== date && (
                <Button icon={CalendarSearch} onClick={() => setFilters({ from: latest, to: latest })}>
                  ไปวันที่มีทะเบียนล่าสุด ({fmtDate(latest)})
                </Button>
              )}
              {!dayEmpty && brand && (
                <Button variant="ghost" onClick={() => setFilters({ brand: null })}>
                  ดูทุกแบรนด์
                </Button>
              )}
            </>
          }
        />
      ) : (
        <Stale active={refreshing}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  <th className={cx(TH, 'w-[72px]')}>แบรนด์</th>
                  <th className={TH}>ชื่อเล่น</th>
                  <th className={TH}>ชื่อ-นามสกุล</th>
                  <th className={cx(TH, 'w-[190px]')}>รหัสบัญชี</th>
                  <th className={cx(TH, 'w-[76px] whitespace-normal')}>Wallet (4 ตัวท้าย)</th>
                  <th className={TH}>Statement ที่ส่ง</th>
                  <th className={TH}>สถานะตรวจ</th>
                  <th className={TH}>Master Mapping</th>
                  <th className={TH}>ที่มา</th>
                  {can.write && (
                    <th className={cx(TH, 'w-[76px] text-right')}>
                      <span className="sr-only">จัดการ</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) =>
                  g.rows.map((r, i) => {
                    const flags = rosterFlags(r, resolve)
                    const worst = flags.some((x) => x.tone === 'crit') ? 'crit' : flags.some((x) => x.tone === 'warn') ? 'warn' : null
                    return (
                      <tr key={r.id} className="hover:bg-surface-2">
                        {i === 0 && (
                          <td rowSpan={g.rows.length} className={cx(TD, 'bg-surface align-top')}>
                            <BrandTag code={g.brand} />
                            {g.rows.length > 1 && <p className="mt-1 text-[11px] text-muted">{g.rows.length} คน</p>}
                          </td>
                        )}
                        <td
                          className={cx(
                            TD,
                            'font-medium text-fg',
                            worst === 'crit' && 'shadow-[inset_3px_0_0_var(--crit)]',
                            worst === 'warn' && 'shadow-[inset_3px_0_0_var(--warn)]',
                          )}
                        >
                          {r.nickname || <span className="text-subtle">–</span>}
                        </td>
                        <td className={TD}>{r.full_name || <span className="text-subtle">–</span>}</td>
                        <td className={cx(TD, 'max-w-[190px]')}>
                          <span className="block truncate" title={r.account_code || ''}>
                            {r.account_code || <span className="text-subtle">–</span>}
                          </span>
                        </td>
                        <td className={cx(TD, 'whitespace-nowrap tabular-nums')}>{r.wallet || <span className="text-subtle">–</span>}</td>
                        <td className={cx(TD, 'text-fg')}>
                          {r.statement || <span className="text-subtle">–</span>}
                          {r.note && <p className="text-[11px] text-muted">หมายเหตุ: {r.note}</p>}
                        </td>
                        <td className={TD}>{r.check_status || <span className="text-subtle">–</span>}</td>
                        <td className={TD}>
                          <span className="flex flex-wrap gap-1">
                            {flags.map((x) => (
                              <Badge key={x.label} tone={x.tone} icon={x.icon} size="xs" title={x.hint}>
                                {x.label}
                              </Badge>
                            ))}
                          </span>
                        </td>
                        <td className={TD}>
                          <SourceTag r={r} />
                        </td>
                        {can.write && (
                          <td className={cx(TD, 'text-right whitespace-nowrap')}>
                            <button
                              type="button"
                              onClick={() => setEditing(r)}
                              className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg"
                              aria-label={`แก้ไข ${r.nickname || r.full_name || r.account_code || ''}`}
                              title="แก้ไข"
                            >
                              <Pencil className="size-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(r)}
                              className="rounded-lg p-1.5 text-muted hover:bg-crit-soft hover:text-crit-ink"
                              aria-label={`ลบ ${r.nickname || r.full_name || r.account_code || ''}`}
                              title="ลบ"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  }),
                )}
              </tbody>
            </table>
          </div>
        </Stale>
      )}

      {editing && (
        <RosterForm
          key={editing === 'new' ? 'new' : editing.id}
          row={editing === 'new' ? null : editing}
          date={date}
          defaultBrand={brand}
          defaultShift={shifts[0]}
          sameDayRows={allRows}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={doDelete}
        busy={busy === 'delete'}
        title="ลบรายชื่อออกจากทะเบียน?"
        confirmLabel="ลบรายชื่อ"
        message={
          deleting && (
            <>
              ลบ <b className="text-fg">{deleting.nickname || deleting.full_name || deleting.account_code}</b> ({deleting.brand}
              {deleting.account_code ? ` · ${deleting.account_code}` : ''}) ออกจากทะเบียนวันที่ {fmtDate(date)} — ไม่กระทบรายการตรวจและ Master Mapping
              {deleting.source === 'sheet' && <span className="mt-2 block">หมายเหตุ: แถวนี้มาจากชีท ถ้านำเข้าแท็บ Roster ของวันนี้ซ้ำ รายชื่อจะกลับมาอีก</span>}
            </>
          )
        }
      />
      <RosterImport
        open={importing}
        onClose={() => setImporting(false)}
        date={date}
        onDone={(d) => {
          reload()
          if (d && d !== date) setFilters({ from: d, to: d })
        }}
      />
    </Card>
  )
}
