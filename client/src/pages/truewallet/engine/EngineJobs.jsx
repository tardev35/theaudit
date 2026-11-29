// ตรวจอัตโนมัติ (Audit Engine): งานตรวจต่อแบรนด์-วัน-วอลเล็ท — รายการงาน + สร้างงานใหม่
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bot, CircleCheck, CircleX, Clock, Hourglass, LoaderCircle, Plus, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react'
import { Modal } from '../../../components/ui/overlay'
import { Badge, Button, Card, CardHeader, DateInput, EmptyState, ErrorBanner, Field, Input, LoadingBlock, Select, Stale, cx } from '../../../components/ui/ui'
import { BrandTag } from '../../../components/ui/badges'
import { api } from '../../../lib/api'
import { useAuth } from '../../../lib/auth'
import { shiftDateISO } from '../../../lib/dates'
import { useFilters } from '../../../lib/filters'
import { fmtDate, fmtInt, fmtRelative } from '../../../lib/format'
import { useToast } from '../../../lib/toast'
import { useApi } from '../../../lib/useApi'

export const STATUS_META = {
  created: { th: 'เตรียมข้อมูล', tone: 'neutral', icon: Clock },
  queued: { th: 'รอคิว', tone: 'info', icon: Hourglass },
  processing: { th: 'กำลังประมวลผล', tone: 'info', icon: LoaderCircle },
  ready: { th: 'พร้อมรีวิว', tone: 'warn', icon: TriangleAlert },
  confirmed: { th: 'บันทึกผลแล้ว', tone: 'good', icon: CircleCheck },
  failed: { th: 'ไม่สำเร็จ', tone: 'crit', icon: CircleX },
  cancelled: { th: 'ยกเลิก', tone: 'neutral', icon: CircleX },
}

export function StatusBadge({ status, size = 'sm' }) {
  const m = STATUS_META[status] || STATUS_META.created
  return (
    <Badge tone={m.tone} icon={m.icon} size={size} className={status === 'processing' ? '[&_svg]:animate-spin' : ''}>
      {m.th}
    </Badge>
  )
}

function CreateJobModal({ open, onClose, onCreated }) {
  const { brands, meta } = useAuth()
  const { brand: filterBrand } = useFilters()
  const toast = useToast()
  const [brand, setBrand] = useState(filterBrand || brands[0]?.code || '')
  const [date, setDate] = useState(shiftDateISO()) // the shift being audited is normally today's (or yesterday's) — not the data's latest date
  const [wallet, setWallet] = useState('')
  const [accountCode, setAccountCode] = useState('')
  const [shift, setShift] = useState('')
  const [saving, setSaving] = useState(false)
  const roster = useApi(open && date ? `/roster?date=${date}` : null)
  const options = useMemo(() => (roster.data?.rows || []).filter((r) => r.brand === brand && r.wallet).map((r) => ({ wallet: r.wallet.replace(/\D/g, '').slice(-4), label: `*${r.wallet.replace(/\D/g, '').slice(-4)} · ${r.nickname || r.full_name || ''}`, account_code: r.account_code, shift: r.shift })), [roster.data, brand])

  useEffect(() => {
    if (!open) return
    setBrand(filterBrand || brands[0]?.code || '')
    setDate(shiftDateISO())
    setWallet('')
    setAccountCode('')
    setShift('')
  }, [open, filterBrand, brands, meta])

  const pickWallet = (w) => {
    setWallet(w)
    const o = options.find((x) => x.wallet === w)
    if (o) {
      setAccountCode(o.account_code || '')
      if (o.shift && !shift) setShift(o.shift)
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const job = await api('/engine/jobs', { method: 'POST', body: { brand, date, wallet, account_code: accountCode || undefined, shift: shift || undefined } })
      toast.success(`สร้างงานตรวจ #${job.id} แล้ว`)
      onCreated(job)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="สร้างงานตรวจอัตโนมัติ" description="1 งาน = 1 แบรนด์ · 1 วัน · 1 วอลเล็ท TrueWallet ที่อัดวิดีโอ Statement" size="md">
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="แบรนด์" htmlFor="ej-brand">
            <Select id="ej-brand" value={brand} onChange={(e) => setBrand(e.target.value)}>
              {brands.map((b) => (
                <option key={b.code} value={b.code}>{b.code}{b.aliases ? ` (${b.aliases})` : ''}</option>
              ))}
            </Select>
          </Field>
          <Field label="วันที่" htmlFor="ej-date">
            <DateInput id="ej-date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>
        <Field label="วอลเล็ท (4 ตัวท้าย)" htmlFor="ej-wallet" hint={options.length ? 'เลือกจากทะเบียนบัญชีของวันนั้น หรือพิมพ์เลข 4 ตัวท้ายเอง' : 'ยังไม่มีทะเบียนบัญชีของแบรนด์นี้ในวันนั้น — พิมพ์เลข 4 ตัวท้ายของวอลเล็ท'}>
          <div className="flex flex-wrap gap-2">
            {options.map((o) => (
              <button key={o.wallet} type="button" onClick={() => pickWallet(o.wallet)} className={cx('rounded-lg border px-2.5 py-1 text-sm', wallet === o.wallet ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface-2 text-fg hover:border-line-strong')}>
                {o.label}
              </button>
            ))}
            <Input id="ej-wallet" value={wallet} onChange={(e) => setWallet(e.target.value.replace(/\D/g, '').slice(-4))} placeholder="เช่น 7351" className="w-32" inputMode="numeric" required />
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="รหัสบัญชี (Master Mapping)" htmlFor="ej-acct" hint="ใช้ผูกผลตรวจกับบัญชี ไม่บังคับ">
            <Input id="ej-acct" value={accountCode} onChange={(e) => setAccountCode(e.target.value)} placeholder="TW-ชื่อเล่น-ชื่อ-1234" />
          </Field>
          <Field label="กะ" htmlFor="ej-shift" hint="ไม่บังคับ">
            <Input id="ej-shift" value={shift} onChange={(e) => setShift(e.target.value)} placeholder="กะเช้า / 08:00–18:00" />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" variant="primary" icon={Plus} loading={saving} disabled={!brand || !date || wallet.length !== 4}>สร้างงาน</Button>
        </div>
      </form>
    </Modal>
  )
}

export default function EngineJobs() {
  const { can, meta } = useAuth()
  const navigate = useNavigate()
  const { data, error, initial, refreshing, reload } = useApi('/engine/jobs')
  const [open, setOpen] = useState(false)
  const rows = data?.rows || []
  const engine = data?.engine
  const busy = rows.some((r) => ['queued', 'processing'].includes(r.status))

  useEffect(() => {
    if (!busy) return undefined
    const t = setInterval(reload, 4000)
    return () => clearInterval(t)
  }, [busy, reload])

  if (initial) return <LoadingBlock />
  return (
    <div className="grid gap-4">
      {engine && !engine.enabled && (
        <div className="flex items-start gap-3 rounded-2xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm text-fg">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn-ink" aria-hidden />
          <p>
            ยังเปิดใช้การตรวจอัตโนมัติไม่ได้: {!engine.apiKey && 'ไม่ได้ตั้งค่า ANTHROPIC_API_KEY บนเซิร์ฟเวอร์'}{!engine.apiKey && !engine.ffmpeg && ' และ '}{!engine.ffmpeg && 'ไม่พบ ffmpeg บนเซิร์ฟเวอร์'} — ดู docs/DEPLOY.md
          </p>
        </div>
      )}
      <Card>
        <CardHeader
          icon={Bot}
          title="งานตรวจอัตโนมัติ"
          subtitle="Audit Engine · PEDPRO + สลิปจาก Telegram + วิดีโอ Statement → ระบบจับคู่ให้ คนตัดสินเฉพาะรายการที่ติดป้าย"
          actions={
            <>
              <Button icon={RefreshCw} onClick={reload} loading={refreshing} size="sm">รีเฟรช</Button>
              {can.write && <Button variant="primary" icon={Plus} onClick={() => setOpen(true)} size="sm">สร้างงานตรวจ</Button>}
            </>
          }
        />
        <ErrorBanner error={error} onRetry={reload} className="mx-5 mb-4" />
        <Stale active={refreshing}>
          {rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-line bg-surface-2 text-left text-xs text-muted">
                    <th className="px-4 py-2 font-semibold">งาน</th>
                    <th className="px-3 py-2 font-semibold">แบรนด์ · วันที่</th>
                    <th className="px-3 py-2 font-semibold">วอลเล็ท</th>
                    <th className="px-3 py-2 font-semibold">สถานะ</th>
                    <th className="px-3 py-2 font-semibold">ข้อมูลเข้า</th>
                    <th className="px-3 py-2 font-semibold">ผล</th>
                    <th className="px-3 py-2 font-semibold">อัปเดต</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((j) => {
                    const s = j.summary
                    const p = j.progress
                    return (
                      <tr key={j.id} className="cursor-pointer border-b border-line hover:bg-surface-2" onClick={() => navigate(`/truewallet/front/engine/${j.id}`)}>
                        <td className="px-4 py-2.5 font-medium text-fg">
                          <Link to={`/truewallet/front/engine/${j.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>#{j.id}</Link>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap"><BrandTag code={j.brand} /> <span className="ml-1 text-fg">{fmtDate(j.job_date)}</span>{j.shift && <span className="ml-1 text-xs text-muted">{j.shift}</span>}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">*{j.wallet}</td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={j.status} />
                          {['queued', 'processing'].includes(j.status) && p?.message && <span className="mt-1 block max-w-60 truncate text-xs text-muted">{p.message}{p.total ? ` ${p.done}/${p.total}` : ''}</span>}
                          {j.status === 'failed' && j.error && <span className="mt-1 block max-w-72 truncate text-xs text-crit-ink" title={j.error}>{j.error}</span>}
                        </td>
                        <td className="px-3 py-2.5 text-xs whitespace-nowrap text-muted">
                          <span className={j.pedpro?.out || j.pedpro?.in ? 'text-good-ink' : ''}>PEDPRO {j.pedpro?.in ? `เข้า ${fmtInt(j.pedpro.in.count)}` : '–'}{j.pedpro?.out ? ` · ออก ${fmtInt(j.pedpro.out.count)}` : ''}</span>
                          <span className="block">วิดีโอ {j.hasVideo ? '✓' : '–'} · Telegram {j.hasExport ? '✓' : '–'}</span>
                        </td>
                        <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                          {s ? (
                            <>
                              <span className="text-fg">{fmtInt(s.rows)} รายการ</span>
                              <span className="block text-muted">MATCH {fmtInt(s.match)} · รอคน {fmtInt(s.must)}{s.compared ? ` · ตรงทีม ${fmtInt(s.agree)}/${fmtInt(s.compared)}` : ''}</span>
                            </>
                          ) : <span className="text-subtle">–</span>}
                        </td>
                        <td className="px-3 py-2.5 text-xs whitespace-nowrap text-muted">{fmtRelative(j.updated_at)}<span className="block">{j.created_by}</span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon={Sparkles} title="ยังไม่มีงานตรวจอัตโนมัติ" description="สร้างงาน → ให้ Claude in Chrome ส่งข้อมูล PEDPRO → อัปโหลดวิดีโอและ export ของ Telegram → เริ่มประมวลผล" action={can.write && <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>สร้างงานตรวจ</Button>} />
          )}
        </Stale>
      </Card>
      <CreateJobModal open={open} onClose={() => setOpen(false)} onCreated={(job) => { setOpen(false); navigate(`/truewallet/front/engine/${job.id}`) }} />
      {meta?.features?.engine === false && null}
    </div>
  )
}
