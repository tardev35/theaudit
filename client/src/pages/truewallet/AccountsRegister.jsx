import { useEffect, useId, useMemo, useState } from 'react'
import { Landmark, Lock, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { AccountStatusBadge, BrandTag } from '../../components/ui/badges'
import { ConfirmDialog, Modal } from '../../components/ui/overlay'
import { Badge, Button, Card, EmptyState, ErrorBanner, Field, Input, LoadingBlock, Select, Stale, Textarea, cx, inputCls } from '../../components/ui/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { fmtDateTime, fmtInt } from '../../lib/format'
import { ACCOUNT_STATUSES, ACCOUNT_TXN_TYPES, SIDE_META, brandOrder, brandTokens, makeBrandResolver } from '../../lib/roster'
import { useToast } from '../../lib/toast'
import { useApi } from '../../lib/useApi'

const TH = 'sticky top-0 z-10 border-b border-line bg-surface-2 px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted'
const TD = 'border-b border-line px-3 py-2 align-middle'
const FIELDS = ['account_code', 'brand', 'wallet', 'nickname', 'owner', 'status', 'txn_type', 'side', 'note']

/** ประเภทที่ใช้บัญชี (ฝาก / ถอน / ฝาก+ถอน) — สีคงที่ ไม่สื่อผลตรวจ */
function TxnTypeBadge({ value }) {
  if (!value) return <span className="text-subtle">–</span>
  const tone = value === 'ฝาก+ถอน' ? 'info' : value === 'ถอน' ? 'warn' : 'neutral'
  return (
    <Badge size="xs" tone={tone} title={`ใช้สำหรับ${value}`}>
      {value}
    </Badge>
  )
}

function AccountForm({ row, defaultBrand, onClose, onSaved }) {
  const isNew = !row?.id
  const { brands } = useAuth()
  const toast = useToast()
  const uid = useId()
  const [f, setF] = useState(() =>
    isNew
      ? { account_code: '', brand: defaultBrand || '', wallet: '', nickname: '', owner: '', status: 'หลัก', txn_type: '', side: 'front', note: '' }
      : Object.fromEntries(FIELDS.map((k) => [k, row[k] ?? (k === 'side' ? 'front' : '')])),
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))

  const submit = async (e) => {
    e.preventDefault()
    const body = Object.fromEntries(FIELDS.map((k) => [k, String(f[k] ?? '').trim() || null]))
    if (!body.account_code) return setError('กรุณาระบุรหัสบัญชี')
    if (!body.brand) return setError('กรุณาระบุแบรนด์')
    setSaving(true)
    setError('')
    try {
      if (isNew) {
        await api('/accounts', { method: 'POST', body })
        toast.success(`เพิ่มบัญชี ${body.account_code} ใน Master Mapping แล้ว`)
      } else {
        const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => v !== (row[k] ?? null)))
        if (Object.keys(changed).length) {
          await api(`/accounts/${row.id}`, { method: 'PATCH', body: changed })
          toast.success(`บันทึกบัญชี ${body.account_code} แล้ว`)
        }
      }
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      size="lg"
      title={isNew ? 'เพิ่มบัญชีใน Master Mapping' : `แก้ไขบัญชี · ${row.account_code}`}
      description="บัญชีที่อนุญาตให้ใช้รับ/โอนเงิน — ใช้ตรวจรหัสบัญชีในรายการตรวจและทะเบียนรายวัน"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            ยกเลิก
          </Button>
          <Button variant="primary" type="submit" form={`${uid}-form`} loading={saving}>
            {isNew ? 'เพิ่มบัญชี' : 'บันทึก'}
          </Button>
        </>
      }
    >
      <form id={`${uid}-form`} onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field label="รหัสบัญชี" htmlFor={`${uid}-code`} hint="เช่น TW-ชื่อเล่น-ชื่อ-1234 · ต้องไม่ซ้ำกับบัญชีอื่น">
            <Input id={`${uid}-code`} data-autofocus value={f.account_code} onChange={(e) => set('account_code', e.target.value)} required />
          </Field>
          <Field label="แบรนด์" htmlFor={`${uid}-brand`} hint="หลายแบรนด์คั่นด้วย / เช่น SM / WP">
            <Input id={`${uid}-brand`} value={f.brand} onChange={(e) => set('brand', e.target.value)} list={`${uid}-brands`} required />
            <datalist id={`${uid}-brands`}>
              {brands.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name || b.code}
                </option>
              ))}
            </datalist>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Wallet" htmlFor={`${uid}-wallet`}>
            <Input id={`${uid}-wallet`} value={f.wallet} onChange={(e) => set('wallet', e.target.value)} placeholder="*1234" />
          </Field>
          <Field label="ชื่อเล่น" htmlFor={`${uid}-nick`}>
            <Input id={`${uid}-nick`} value={f.nickname} onChange={(e) => set('nickname', e.target.value)} />
          </Field>
          <Field label="เจ้าของบัญชี (ชื่อ-นามสกุล)" htmlFor={`${uid}-owner`}>
            <Input id={`${uid}-owner`} value={f.owner} onChange={(e) => set('owner', e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="สถานะ" htmlFor={`${uid}-status`}>
            <Select id={`${uid}-status`} value={f.status} onChange={(e) => set('status', e.target.value)}>
              {!f.status && <option value="">— ไม่ระบุ —</option>}
              {ACCOUNT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              {f.status && !ACCOUNT_STATUSES.includes(f.status) && <option value={f.status}>{f.status}</option>}
            </Select>
          </Field>
          <Field label="ประเภท (ใช้ฝาก / ถอน)" htmlFor={`${uid}-txn`}>
            <Select id={`${uid}-txn`} value={f.txn_type || ''} onChange={(e) => set('txn_type', e.target.value)}>
              <option value="">— ไม่ระบุ —</option>
              {ACCOUNT_TXN_TYPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="ฝั่ง" htmlFor={`${uid}-side`}>
            <Select id={`${uid}-side`} value={f.side} onChange={(e) => set('side', e.target.value)}>
              {Object.values(SIDE_META).map((s) => (
                <option key={s.key} value={s.key}>
                  {s.th} ({s.en})
                </option>
              ))}
            </Select>
          </Field>
        </div>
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

const OP_TH = { insert: 'เพิ่ม', move: 'ย้ายแบรนด์', update: 'เปลี่ยนสถานะ' }

/** ปุ่ม "ซิงก์จาก PEDPRO": เซิร์ฟเวอร์เปิดเบราว์เซอร์แบบไม่มีหน้าจอเข้า PEDPRO จัดการธนาคาร แล้วปรับ Master Mapping ตามวอลเล็ทที่เปิดใช้ */
function PedproSyncButton({ onDone }) {
  const toast = useToast()
  const [st, setSt] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const [result, setResult] = useState(null)
  const load = async () => {
    try {
      const s = await api('/accounts/sync-pedpro')
      setSt(s)
      return s
    } catch {
      return null
    }
  }
  useEffect(() => { load() }, [])
  useEffect(() => {
    if (!st?.running) return undefined
    const t = setInterval(async () => {
      const s = await load()
      if (s && !s.running) {
        clearInterval(t)
        if (s.error) toast.error(s.error)
        else if (s.result) { setResult(s.result); onDone() }
      }
    }, 2000)
    return () => clearInterval(t)
  }, [st?.running]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    setConfirm(false)
    try {
      setSt(await api('/accounts/sync-pedpro', { method: 'POST', body: {} }))
    } catch (e) {
      toast.error(e.message)
    }
  }
  const last = st?.last
  const ses = st?.session
  const [otp, setOtp] = useState('')
  const [otpBusy, setOtpBusy] = useState(false)
  // while the server waits for the Authenticator code (during login or a sync), poll faster
  useEffect(() => {
    if (!ses?.loggingIn && !ses?.needsOtp) return undefined
    const t = setInterval(load, 1500)
    return () => clearInterval(t)
  }, [ses?.loggingIn, ses?.needsOtp]) // eslint-disable-line react-hooks/exhaustive-deps
  const sendOtp = async () => {
    setOtpBusy(true)
    try {
      await api('/pedpro/otp', { method: 'POST', body: { code: otp } })
      setOtp('')
      toast.success('ส่งรหัสแล้ว กำลังเข้าสู่ระบบ')
      load()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setOtpBusy(false)
    }
  }
  const login = async () => {
    try { setSt({ ...st, session: await api('/pedpro/login', { method: 'POST', body: {} }) }) } catch (e) { toast.error(e.message) }
  }
  const sessionText = !st ? '' : !st.configured ? 'ยังไม่ได้ตั้งค่าบัญชี PEDPRO บนเซิร์ฟเวอร์' : ses?.loggingIn ? ses.step || 'กำลังล็อกอิน PEDPRO…' : ses?.loggedIn ? `เซสชัน PEDPRO ล็อกอินอยู่${ses.since ? ` ตั้งแต่ ${fmtDateTime(String(ses.since).replace('T', ' ').slice(0, 19))}` : ''}` : ses?.lastError || 'ยังไม่ได้ล็อกอิน PEDPRO (กดซิงก์หรือล็อกอินก่อน)'
  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <Button icon={RefreshCw} onClick={() => setConfirm(true)} disabled={!st || st.running || !st.configured || ses?.loggingIn} loading={!!st?.running}
          title={st && !st.configured ? 'ยังไม่ได้ตั้งค่า PEDPRO_USER / PEDPRO_PASSWORD บนเซิร์ฟเวอร์' : 'อ่านทะเบียนบัญชีจาก PEDPRO ทุกแบรนด์แล้วปรับ Master Mapping'}>
          {st?.running ? st.step || 'กำลังซิงก์…' : 'ซิงก์จาก PEDPRO'}
        </Button>
        {st?.configured && !ses?.loggedIn && !ses?.loggingIn && !st.running && <Button size="sm" variant="ghost" onClick={login}>ล็อกอิน PEDPRO</Button>}
        {ses?.needsOtp && (
          <span className="flex items-center gap-1.5 rounded-xl border border-warn/40 bg-warn-soft px-2 py-1">
            <span className="text-xs font-semibold text-fg">รหัส Google Authenticator</span>
            <Input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="6 หลัก" className="h-8 w-24 text-center tabular-nums" autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter' && otp.length === 6) sendOtp() }} />
            <Button size="sm" variant="primary" onClick={sendOtp} disabled={otp.length !== 6} loading={otpBusy}>ส่ง</Button>
          </span>
        )}
        <span className="text-xs text-muted">
          {sessionText}
          {last && !st?.running && ` · ซิงก์ล่าสุด ${fmtDateTime(String(last.at).replace('T', ' ').slice(0, 19))}`}
        </span>
      </span>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={start} title="ซิงก์ Master Mapping จาก PEDPRO"
        message="ระบบจะล็อกอิน PEDPRO ด้วยบัญชีบริการ อ่านหน้า จัดการธนาคาร ของทุกแบรนด์ที่บัญชีนั้นเห็น แล้วปรับวอลเล็ทใน Master Mapping: ถอน+ฝาก เปิด = หลัก · เปิดด้านเดียว = สำรอง · ปิดทั้งคู่หรือไม่พบ = ห้ามใช้ · วอลเล็ทที่ย้ายแบรนด์จะย้ายแถวเดิมไป (ชื่อเล่น/หมายเหตุคงอยู่) · เพิ่มวอลเล็ทใหม่เป็น TW-รอระบุ-ชื่อ-4ท้าย แบรนด์ที่บัญชี PEDPRO ไม่เห็นจะไม่ถูกแตะ ใช้เวลาประมาณ 1 นาที"
        confirmLabel="เริ่มซิงก์" tone="primary" />
      <Modal open={!!result} onClose={() => setResult(null)} title="ซิงก์จาก PEDPRO เสร็จแล้ว" size="lg"
        description={result ? `แบรนด์ที่เห็น: ${result.brands.join(', ')} · วอลเล็ท ${fmtInt(result.wallets)} แถว · เพิ่ม ${fmtInt(result.inserted)} · ย้าย ${fmtInt(result.moved)} · เปลี่ยนสถานะ ${fmtInt(result.updated)} · เท่าเดิม ${fmtInt(result.unchanged)}` : ''}
        footer={<Button variant="primary" onClick={() => setResult(null)}>ปิด</Button>}>
        {result?.changes?.length ? (
          <ul className="max-h-[50vh] divide-y divide-line overflow-auto text-sm">
            {result.changes.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 py-1.5">
                <Badge size="xs" tone={c.op === 'insert' ? 'good' : c.op === 'move' ? 'info' : 'warn'}>{OP_TH[c.op] || c.op}</Badge>
                <span className="font-medium text-fg">{c.brand}</span>
                <span className="tabular-nums text-muted">{c.wallet}</span>
                <AccountStatusBadge status={c.status} />
                {c.from && c.from !== c.status && <span className="text-xs text-subtle">(เดิม {c.from}{c.fromBrand && c.fromBrand !== c.brand ? ` · ${c.fromBrand}` : ''})</span>}
                <span className="ml-auto text-xs text-muted">{c.why}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Master Mapping ตรงกับ PEDPRO อยู่แล้ว ไม่มีอะไรเปลี่ยน</p>
        )}
      </Modal>
    </>
  )
}

/** ทะเบียนบัญชี › บัญชีทั้งหมด (Master Mapping) — admin CRUD, read-only for others. */
export default function AccountsRegister({ initialBrand }) {
  const { can, brands } = useAuth()
  const toast = useToast()
  const resolve = useMemo(() => makeBrandResolver(brands), [brands])
  const order = useMemo(() => brandOrder(brands), [brands])
  // ชื่อที่สองของแบรนด์ (เช่น TD → TDD ตาม PEDPRO) แสดงต่อท้ายป้ายรหัส
  const brandName = useMemo(() => Object.fromEntries((brands || []).filter((b) => b.name && b.name !== b.code).map((b) => [b.code, b.name])), [brands])
  const { data, error, initial, refreshing, reload } = useApi('/accounts')
  const [q, setQ] = useState('')
  const [brand, setBrand] = useState(initialBrand || '')
  const [status, setStatus] = useState('')
  const [side, setSide] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | Account
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)

  const all = useMemo(() => data?.rows || [], [data])
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return all
      .map((a) => ({ ...a, _brands: brandTokens(a.brand, resolve) }))
      .filter(
        (a) =>
          (!brand || a._brands.includes(brand)) &&
          (!status || a.status === status) &&
          (!side || (a.side || 'front') === side) &&
          (!needle || [a.account_code, a.wallet, a.nickname, a.owner, a.note, a.brand, a.txn_type].some((v) => String(v || '').toLowerCase().includes(needle))),
      )
      .sort((a, b) => order(a._brands[0]) - order(b._brands[0]) || String(a.brand).localeCompare(String(b.brand)) || String(a.account_code).localeCompare(String(b.account_code)))
  }, [all, q, brand, status, side, resolve, order])

  const counts = useMemo(() => Object.fromEntries(ACCOUNT_STATUSES.map((s) => [s, rows.filter((a) => a.status === s).length])), [rows])

  const doDelete = async () => {
    setBusy(true)
    try {
      await api(`/accounts/${deleting.id}`, { method: 'DELETE' })
      toast.success(`ลบบัญชี ${deleting.account_code} ออกจาก Master Mapping แล้ว`)
      setDeleting(null)
      reload()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (initial) return <LoadingBlock />

  return (
    <Card className="min-w-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหารหัสบัญชี Wallet ชื่อ หมายเหตุ…" className={cx(inputCls, 'w-full pl-9')} aria-label="ค้นหาบัญชี" />
        </div>
        <Select value={brand} onChange={(e) => setBrand(e.target.value)} className="w-auto min-w-[120px]" aria-label="กรองแบรนด์">
          <option value="">ทุกแบรนด์</option>
          {brands.map((b) => (
            <option key={b.code} value={b.code}>
              {b.code}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto min-w-[120px]" aria-label="กรองสถานะ">
          <option value="">ทุกสถานะ</option>
          {ACCOUNT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select value={side} onChange={(e) => setSide(e.target.value)} className="w-auto min-w-[120px]" aria-label="กรองฝั่ง">
          <option value="">ทุกฝั่ง</option>
          {Object.values(SIDE_META).map((s) => (
            <option key={s.key} value={s.key}>
              {s.th}
            </option>
          ))}
        </Select>
        {can.admin && <PedproSyncButton onDone={reload} />}
        {can.admin ? (
          <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
            เพิ่มบัญชี
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-muted" title="เฉพาะผู้ดูแลระบบที่แก้ไข Master Mapping ได้">
            <Lock className="size-3.5" aria-hidden /> อ่านอย่างเดียว
          </span>
        )}
      </div>
      <p className="px-4 pt-3 text-xs text-muted">
        {fmtInt(rows.length)} / {fmtInt(all.length)} บัญชี · หลัก {fmtInt(counts['หลัก'])} · สำรอง {fmtInt(counts['สำรอง'])} · ห้ามใช้ {fmtInt(counts['ห้ามใช้'])}
        {can.admin && ' · แก้ในระบบได้โดยตรง (การนำเข้าแท็บ Master Mapping จากชีทยังใช้ได้เหมือนเดิม)'}
      </p>

      <ErrorBanner error={error} onRetry={reload} className="mx-4 mt-3" />

      <Stale active={refreshing} className="p-4">
        <div className="overflow-auto rounded-xl border border-line" style={{ maxHeight: 'calc(100dvh - 360px)', minHeight: rows.length ? 240 : undefined }}>
          <table className="w-full min-w-[1040px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th className={cx(TH, 'w-[104px]')}>แบรนด์</th>
                <th className={TH}>รหัสบัญชี</th>
                <th className={cx(TH, 'w-[92px]')}>Wallet</th>
                <th className={cx(TH, 'w-[96px]')}>ชื่อเล่น</th>
                <th className={cx(TH, 'w-[200px]')}>เจ้าของบัญชี</th>
                <th className={cx(TH, 'w-[104px]')}>สถานะ</th>
                <th className={cx(TH, 'w-[96px]')}>ประเภท</th>
                <th className={cx(TH, 'w-[88px]')}>ฝั่ง</th>
                <th className={cx(TH, 'w-[200px]')}>หมายเหตุ</th>
                {can.admin && (
                  <th className={cx(TH, 'w-[80px] text-right')}>
                    <span className="sr-only">จัดการ</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="hover:bg-surface-2">
                  <td className={TD}>
                    <span className="flex flex-wrap gap-1" title={a.brand}>
                      {a._brands.length
                        ? a._brands.map((b) => (
                            <span key={b} className="inline-flex items-center gap-1">
                              <BrandTag code={b} />
                              {brandName[b] && <span className="text-[11px] text-muted">{brandName[b]}</span>}
                            </span>
                          ))
                        : <span className="text-subtle">–</span>}
                    </span>
                  </td>
                  <td className={cx(TD, 'max-w-[260px] font-medium')}>
                    <span className="block truncate" title={`${a.account_code}${a.updated_at ? ` · อัปเดต ${fmtDateTime(a.updated_at)}` : ''}`}>
                      {a.account_code}
                    </span>
                  </td>
                  <td className={cx(TD, 'whitespace-nowrap text-muted tabular-nums')}>{a.wallet || '–'}</td>
                  <td className={TD}>{a.nickname || <span className="text-subtle">–</span>}</td>
                  <td className={TD}>{a.owner || <span className="text-subtle">–</span>}</td>
                  <td className={TD}>
                    <AccountStatusBadge status={a.status} />
                  </td>
                  <td className={TD}>
                    <TxnTypeBadge value={a.txn_type} />
                  </td>
                  <td className={TD}>
                    <Badge size="xs" tone={(a.side || 'front') === 'front' ? 'neutral' : 'info'}>
                      {SIDE_META[a.side || 'front']?.th || a.side}
                    </Badge>
                  </td>
                  <td className={cx(TD, 'max-w-[200px] text-muted')}>
                    <span className="block truncate" title={a.note || ''}>
                      {a.note || '–'}
                    </span>
                  </td>
                  {can.admin && (
                    <td className={cx(TD, 'text-right whitespace-nowrap')}>
                      <button
                        type="button"
                        onClick={() => setEditing(a)}
                        className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg"
                        aria-label={`แก้ไขบัญชี ${a.account_code}`}
                        title="แก้ไข"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(a)}
                        className="rounded-lg p-1.5 text-muted hover:bg-crit-soft hover:text-crit-ink"
                        aria-label={`ลบบัญชี ${a.account_code}`}
                        title="ลบ"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <EmptyState
              compact
              icon={Landmark}
              title={all.length ? 'ไม่พบบัญชีตามตัวกรอง' : 'ยังไม่มีบัญชีใน Master Mapping'}
              description={all.length ? 'ลองเปลี่ยนแบรนด์ สถานะ ฝั่ง หรือคำค้นหา' : can.admin ? 'เพิ่มบัญชีที่นี่ หรือนำเข้าแท็บ Master Mapping จากชีท' : 'นำเข้าแท็บ Master Mapping จากชีทเพื่อเพิ่มรายชื่อบัญชี'}
            />
          )}
        </div>
      </Stale>

      {editing && (
        <AccountForm
          key={editing === 'new' ? 'new' : editing.id}
          row={editing === 'new' ? null : editing}
          defaultBrand={brand}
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
        busy={busy}
        title="ลบบัญชีออกจาก Master Mapping?"
        confirmLabel="ลบบัญชี"
        message={
          deleting && (
            <>
              ลบ <b className="text-fg">{deleting.account_code}</b> ({deleting.brand}) — รายการตรวจและทะเบียนที่ใช้บัญชีนี้จะขึ้นสถานะ “ไม่อยู่ใน Mapping”
            </>
          )
        }
      />
    </Card>
  )
}
