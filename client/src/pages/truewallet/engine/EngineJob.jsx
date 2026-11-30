// หน้างานตรวจอัตโนมัติ 1 งาน: ข้อมูลเข้า (PEDPRO / วิดีโอ / Telegram) → ประมวลผล → รีวิว + ตัดสิน → บันทึกผลเข้าระบบ / แชร์
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, Bot, Check, ClipboardCopy, ClipboardPaste, Database, ExternalLink, FileArchive, Film, Hourglass, Link2, Play, Receipt, RefreshCw, Save, Share2, Square, Trash2, TriangleAlert, Upload, X,
} from 'lucide-react'
import { ConfirmDialog, Drawer, Modal } from '../../../components/ui/overlay'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBanner, Field, Input, LoadingBlock, Select, Textarea, cx } from '../../../components/ui/ui'
import { BrandTag, ResultBadge } from '../../../components/ui/badges'
import ReportView, { DECISION, KIND_ICON, baht } from '../../../components/report/ReportView'
import { api } from '../../../lib/api'
import { uploadFile } from '../../../lib/upload'
import { useAuth } from '../../../lib/auth'
import { fmtAmount, fmtDate, fmtDateTime, fmtInt } from '../../../lib/format'
import { useToast } from '../../../lib/toast'
import { useApi } from '../../../lib/useApi'
import { StatusBadge } from './EngineJobs'
import { pedproPrompt } from './prompt'
import { parsePedproPaste, rowsWithoutAcct } from './pedpro-paste'

const STEP_TH = { frames: 'ตัดเฟรมวิดีโอ', read_frames: 'อ่านเฟรม', seams: 'ปิดรอยต่อ', recover: 'กู้ยอดที่ถูกบัง', slips: 'อ่านสลิป', match: 'จับคู่', ready: 'พร้อมรีวิว', queued: 'รอคิว', topic: 'เลือกห้อง' }
const fmtBytes = (n) => (n == null ? '' : n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`)

/** Pick a Telegram export already uploaded to another job of the same day instead of uploading the same zip again. */
function ReuseExport({ job, disabled, onDone }) {
  const toast = useToast()
  const list$ = useApi(`/engine/exports?date=${job.job_date}&except=${job.id}`)
  const rows = list$.data?.rows || []
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  if (!rows.length) return null
  const apply = async () => {
    if (!pick) return
    setBusy(true)
    try {
      const r = await api(`/engine/jobs/${job.id}/export/reuse`, { method: 'POST', body: { fromJobId: Number(pick) } })
      toast.success(r?.topics?.auto != null ? `ใช้ไฟล์จากงาน #${pick} แล้ว · พบห้องของแบรนด์ (ห้อง ${r.topics.auto})` : `ใช้ไฟล์จากงาน #${pick} แล้ว — เลือกห้องของแบรนด์ก่อนเริ่ม`)
      onDone()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-1 flex flex-col gap-1.5 border-t border-line pt-2">
      <p className="text-xs text-muted">หรือใช้ไฟล์ที่อัปโหลดไว้แล้วในงานอื่นของวันเดียวกัน (export ทั้งกลุ่ม 1 ไฟล์ใช้ได้ทุกแบรนด์)</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={pick} onChange={(e) => setPick(e.target.value)} className="min-w-[220px] flex-1 text-xs" aria-label="เลือกไฟล์ export จากงานอื่น" disabled={disabled || busy}>
          <option value="">— เลือกไฟล์จากงานอื่น —</option>
          {rows.map((r) => (
            <option key={r.jobId} value={r.jobId}>
              งาน #{r.jobId} {r.brand} *{r.wallet} · {r.name || 'export.zip'} · {fmtBytes(r.size)}{r.lastMessage ? ` · ข้อความล่าสุด ${String(r.lastMessage).slice(11, 16)}` : ''}
            </option>
          ))}
        </Select>
        <Button size="sm" icon={Link2} disabled={!pick || disabled} loading={busy} onClick={apply}>ใช้ไฟล์นี้</Button>
      </div>
    </div>
  )
}

function UploadBox({ icon: Icon, title, hint, accept, current, onUpload, disabled, children }) {
  const inputRef = useRef(null)
  const [progress, setProgress] = useState(null)
  const [err, setErr] = useState(null)
  const start = async (file) => {
    if (!file) return
    setErr(null)
    setProgress(0)
    try {
      await onUpload(file, setProgress)
    } catch (e) {
      setErr(e.message)
    } finally {
      setProgress(null)
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface-2 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-fg"><Icon className="size-4 text-accent-ink" aria-hidden />{title}</p>
      {current ? (
        <p className="text-xs text-good-ink">อัปโหลดแล้ว{current.name ? ` · ${current.name}` : ''} · {fmtBytes(current.size)}</p>
      ) : (
        <p className="text-xs text-muted">{hint}</p>
      )}
      {progress != null ? (
        <div className="h-2 overflow-hidden rounded-full bg-surface-3"><div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      ) : (
        <Button size="sm" icon={Upload} disabled={disabled} onClick={() => inputRef.current?.click()}>{current ? 'อัปโหลดใหม่' : 'เลือกไฟล์'}</Button>
      )}
      {progress != null && <p className="text-xs text-muted">{progress >= 1 ? 'กำลังตรวจไฟล์บนเซิร์ฟเวอร์…' : `กำลังอัปโหลด ${Math.round(progress * 100)}%`}</p>}
      {err && <p className="text-xs text-crit-ink">{err}</p>}
      {children}
      <input ref={inputRef} type="file" accept={accept} className="hidden" onChange={(e) => { start(e.target.files?.[0]); e.target.value = '' }} />
    </div>
  )
}

/** Brand picker for the PEDPRO step: a wallet can take deposits under another brand than the one it pays withdrawals for. */
function PedproBrandPick({ job, value, onChange }) {
  const { brands } = useAuth()
  return (
    <Field label="แบรนด์ใน PEDPRO ที่จะเก็บ" hint={value !== job.brand ? `วอลเล็ท *${job.wallet} ใช้ข้ามแบรนด์ — ข้อมูลนี้จะถูกรวมเข้างาน ${job.brand} เอง` : 'ถ้าวอลเล็ทนี้รับฝากที่แบรนด์อื่น ให้เก็บซ้ำโดยเลือกแบรนด์นั้น'}>
      <Select value={value} onChange={(e) => onChange(e.target.value)} className="max-w-60">
        {(brands || []).map((b) => (
          <option key={b.code} value={b.code}>{b.code}{b.name && b.name !== b.code ? ` · ${b.name}` : ''}{b.code === job.brand ? ' (แบรนด์ของงาน)' : ''}</option>
        ))}
      </Select>
    </Field>
  )
}

function PromptModal({ open, onClose, job }) {
  const toast = useToast()
  const [brand, setBrand] = useState(job?.brand || '')
  const text = useMemo(() => (job ? pedproPrompt({ ...job, brand: brand || job.brand }) : ''), [job, brand])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('คัดลอกคำสั่งแล้ว — วางให้ Claude in Chrome ได้เลย')
    } catch {
      toast.error('คัดลอกไม่ได้ ให้เลือกข้อความแล้วคัดลอกเอง')
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="คำสั่งให้ Claude in Chrome เก็บข้อมูล PEDPRO" description="วางใน Cowork / Claude in Chrome ที่ล็อกอิน PEDPRO และ theaudit ไว้แล้ว ไม่ต้องใช้ token" size="xl"
      footer={<><Button variant="ghost" onClick={onClose}>ปิด</Button><Button variant="primary" icon={ClipboardCopy} onClick={copy}>คัดลอก</Button></>}>
      {job && <div className="mb-3"><PedproBrandPick job={job} value={brand || job.brand} onChange={setBrand} /></div>}
      <pre className="max-h-[55vh] overflow-auto rounded-xl border border-line bg-surface-2 p-4 text-xs leading-5 whitespace-pre-wrap text-fg">{text}</pre>
    </Modal>
  )
}

/** Fallback when nobody has Claude in Chrome: copy the PEDPRO table page by page and paste it here. */
function PedproPasteModal({ open, onClose, job, onDone }) {
  const toast = useToast()
  const [brand, setBrand] = useState(job?.brand || '')
  const [inText, setInText] = useState('')
  const [outText, setOutText] = useState('')
  const [inCount, setInCount] = useState('')
  const [outCount, setOutCount] = useState('')
  const [saving, setSaving] = useState(false)
  const inflow = useMemo(() => parsePedproPaste(inText), [inText])
  const outflow = useMemo(() => parsePedproPaste(outText), [outText])
  const sum = (rows) => rows.reduce((s, r) => s + r[2], 0)
  const submit = async () => {
    setSaving(true)
    try {
      const totals = {}
      if (inCount) totals.inCount = Number(inCount)
      if (outCount) totals.outCount = Number(outCount)
      const r = await api('/audit/pedpro', { method: 'POST', body: { brand: brand || job.brand, date: job.job_date, wallet: job.wallet, inflow, outflow, totals } })
      toast.success(`บันทึกข้อมูล PEDPRO (${brand || job.brand}) แล้ว · เข้า ${fmtInt(r.in.count)} · ออก ${fmtInt(r.out.count)}`)
      for (const w of r.warnings || []) toast.error(w)
      onDone()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }
  const box = (label, text, setText, rows, count, setCount) => (
    <div className="grid gap-2">
      <Field label={label} hint={`อ่านได้ ${fmtInt(rows.length)} แถว · รวม ${baht(sum(rows))}${rowsWithoutAcct(rows) ? ` · ⚠ ไม่มีเลขบัญชีลูกค้า ${fmtInt(rowsWithoutAcct(rows))} แถว — คัดลอกให้ติดคอลัมน์ "บัญชีลูกค้า" ด้วย ไม่งั้นจับคู่สลิปไม่ได้` : ''}`}>
        <Textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={'วางได้หลายครั้ง (หน้าละครั้ง) เช่น\n28/11/2026 17:29\t0962174826\t−750.00\tโอนมือ\tTRUEW 0962174826'} className="font-mono text-xs" />
      </Field>
      <Field label="“ทั้งหมด N รายการ” ที่หน้าเว็บบอก" hint="ใส่เพื่อให้ระบบเช็คว่าวางครบทุกหน้า">
        <Input type="number" min={0} value={count} onChange={(e) => setCount(e.target.value)} className="max-w-30" />
      </Field>
    </div>
  )
  return (
    <Modal open={open} onClose={onClose} title="วางข้อมูลจากหน้ารายงานการเงิน PEDPRO" description="เปิด รายงาน → รายงานการเงิน → คลิกบัญชี TRUEW → ตั้งต่อหน้า 50 → ลากคลุมตารางแล้วคัดลอก มาวางทีละหน้าจนครบ" size="xl"
      footer={<><Button variant="ghost" onClick={onClose}>ยกเลิก</Button><Button variant="primary" icon={Save} onClick={submit} loading={saving} disabled={!inflow.length && !outflow.length}>บันทึกข้อมูล PEDPRO</Button></>}>
      <div className="mb-4"><PedproBrandPick job={job} value={brand || job.brand} onChange={setBrand} /></div>
      <div className="grid gap-5 md:grid-cols-2">
        {box('แท็บ เงินเข้า', inText, setInText, inflow, inCount, setInCount)}
        {box('แท็บ เงินออก', outText, setOutText, outflow, outCount, setOutCount)}
      </div>
      {!inflow.length && outflow.length > 0 && (
        <p className="mt-3 flex items-start gap-2 rounded-xl border border-warn/40 bg-warn-soft px-3 py-2 text-xs text-fg">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn-ink" />
          <span>แท็บ <b>เงินเข้า</b> ยังว่าง — ถ้าวอลเล็ทนี้รับฝากด้วย ให้วางแท็บเงินเข้าก่อนบันทึก ไม่งั้นรายการฝากทุกแถวในคลิปจะตกเป็นงานคน (บันทึกเฉพาะเงินออกได้ถ้าวอลเล็ทนี้ใช้ถอนอย่างเดียว)</span>
        </p>
      )}
    </Modal>
  )
}

/** Evidence + decision for one row. */
function RowDrawer({ job, row, slipFiles, onClose, onSaved, canWrite }) {
  const toast = useToast()
  const [decision, setDecision] = useState(row?.decision || '')
  const [note, setNote] = useState(row?.decision_note || '')
  const [saving, setSaving] = useState(false)
  const frames = useApi(row?.video?.sec != null ? `/engine/jobs/${job.id}/frames?sec=${row.video.sec}&span=1.5` : null)
  const slipFile = row?.slip?.idx != null ? slipFiles.get(row.slip.idx) : null
  useEffect(() => { setDecision(row?.decision || ''); setNote(row?.decision_note || '') }, [row])
  if (!row) return null
  const KindIcon = KIND_ICON[row.kind]
  const save = async (d) => {
    setSaving(true)
    try {
      const r = await api(`/engine/jobs/${job.id}/rows/${row.id}`, { method: 'PATCH', body: { decision: d || null, note } })
      toast.success(d ? `บันทึกการตัดสิน: ${DECISION[d].th}` : 'ล้างการตัดสินแล้ว')
      onSaved(r)
    } catch (e) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Drawer open onClose={onClose} label="หลักฐานของรายการ" width="max-w-[720px]">
      <div className="flex items-start gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-base font-semibold text-fg">
            {KindIcon && <KindIcon className="size-4" aria-hidden />}{row.kind} {baht(row.amount)} · {row.time}{row.done && row.done !== row.time ? ` (สำเร็จ ${row.done})` : ''}
          </p>
          <p className="text-sm text-muted">{row.customer || '–'}{row.acct4 ? ` · *${row.acct4}` : ''}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ResultBadge result={row.result} label={row.label} />
            {row.team && <span className="text-xs text-muted">ทีม: <ResultBadge result={row.team.result} label={row.team.label} size="xs" /></span>}
          </div>
          {row.note && <p className="mt-2 text-sm text-fg">{row.note}</p>}
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label="ปิด"><X className="size-5" /></button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="grid gap-5">
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg"><Film className="size-4 text-accent-ink" />วิดีโอ Statement {row.video ? `· ${row.video.time} · วินาทีที่ ${row.video.sec}` : '· ไม่พบรายการนี้ในคลิป'}</h3>
            {row.video ? (
              frames.initial ? <LoadingBlock /> : frames.data?.frames?.length ? (
                <div className="flex gap-3 overflow-x-auto pb-2">
                  {frames.data.frames.map((f) => (
                    <figure key={f.id} className="shrink-0">
                      <img src={`/api/engine/jobs/${job.id}/files/${f.id}`} alt={`เฟรมวินาทีที่ ${f.t}`} className="h-105 w-auto rounded-lg border border-line" loading="lazy" />
                      <figcaption className="mt-1 text-center text-[11px] text-muted">{f.t} วิ{f.kind === 'frame_extra' ? ' · เฟรมเพิ่ม' : ''}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : <p className="text-sm text-muted">ไม่มีภาพเฟรมช่วงนี้</p>
            ) : (
              <p className="text-sm text-muted">ระบบไม่พบแถวที่ตรงกับรายการนี้ในคลิป ดูคลิปต้นฉบับช่วงเวลา {row.done || row.time}</p>
            )}
          </section>
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg"><Receipt className="size-4 text-accent-ink" />สลิป {row.slip ? `· ${row.slip.time || ''} · จาก *${row.slip.from4 || '?'}${row.slip.ref4 ? ` · อ้างอิง …${row.slip.ref4}` : ''}` : '· ไม่มีสลิปที่ตรง'}</h3>
            {slipFile ? <img src={`/api/engine/jobs/${job.id}/files/${slipFile}`} alt="สลิป" className="max-h-130 rounded-lg border border-line" loading="lazy" /> : row.slip ? <p className="text-sm text-muted">ไม่พบไฟล์สลิป</p> : null}
            {row.request && <p className="mt-2 text-xs text-muted">ข้อความขอถอนในกลุ่มเวลา {row.request.time}</p>}
          </section>
        </div>
      </div>
      {canWrite && job.status !== 'confirmed' && (
        <div className="border-t border-line px-5 py-4">
          <p className="mb-2 text-sm font-semibold text-fg">การตัดสินของผู้ตรวจ</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(DECISION).map(([k, d]) => (
              <Button key={k} size="sm" variant={decision === k ? 'primary' : 'secondary'} onClick={() => { setDecision(k); save(k) }} loading={saving && decision === k} icon={decision === k ? Check : undefined}>{d.th}</Button>
            ))}
            {decision && <Button size="sm" variant="ghost" onClick={() => { setDecision(''); save('') }} disabled={saving}>ล้าง</Button>}
          </div>
          <Textarea className="mt-2" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="หมายเหตุของผู้ตรวจ (บันทึกพร้อมการตัดสิน)" onBlur={() => decision && note !== (row.decision_note || '') && save(decision)} />
        </div>
      )}
    </Drawer>
  )
}

export default function EngineJob() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const toast = useToast()
  const job$ = useApi(`/engine/jobs/${id}`)
  const job = job$.data
  const busy = job && ['queued', 'processing'].includes(job.status)
  const ready = job && ['ready', 'confirmed'].includes(job.status)
  const rows$ = useApi(ready ? `/engine/jobs/${id}/rows` : null)
  const slips$ = useApi(ready ? `/engine/jobs/${id}/evidence?kind=slip` : null)
  const [selected, setSelected] = useState(null)
  const [showInputs, setShowInputs] = useState(false) // ready job: re-open the inputs card to replace a file and re-run
  const [promptOpen, setPromptOpen] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [preview, setPreview] = useState(null)
  const [acting, setActing] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  useEffect(() => {
    if (!busy) return undefined
    const t = setInterval(job$.reload, 3000)
    return () => clearInterval(t)
  }, [busy, job$.reload])

  const slipFiles = useMemo(() => new Map((slips$.data?.rows || []).map((e) => [e.seq, e.file_id])), [slips$.data])
  const day = useMemo(() => {
    if (!job || !rows$.data) return null
    const s = job.summary || {}
    return { brand: job.brand, date: job.job_date, wallet: { last4: job.wallet, shift: job.shift }, summary: s, sources: s.sources || {}, extras: s.extras || [], rows: rows$.data.rows, pedproNote: `PEDPRO: หน้ารายงานการเงิน แยกตามบัญชี (ส่งผ่าน API)${s.telegram ? ` · Telegram ห้อง ${s.telegram.topic} รูป ${s.telegram.photos}` : ''}` }
  }, [job, rows$.data])

  const act = useCallback(async (fn, okMsg) => {
    setActing(true)
    try {
      const r = await fn()
      if (okMsg) toast.success(okMsg)
      job$.reload()
      return r
    } catch (e) {
      toast.error(e.message)
      return null
    } finally {
      setActing(false)
    }
  }, [job$, toast])

  const upload = (kind) => async (file, onProgress) => {
    const r = await uploadFile(`/engine/jobs/${id}/${kind}`, file, { onProgress, contentType: kind === 'export' ? 'application/zip' : file.type || 'video/mp4' })
    if (kind === 'export' && r?.topics) toast.success(r.topics.auto != null ? `พบห้องของแบรนด์ (ห้อง ${r.topics.auto}) ใน export แล้ว` : 'อ่าน export แล้ว — เลือกห้องของแบรนด์ก่อนเริ่ม')
    job$.reload()
  }

  const openConfirm = async () => {
    const r = await act(() => api(`/engine/jobs/${id}/confirm`, { method: 'POST', body: { dryRun: true } }))
    if (r) { setPreview(r); setConfirmOpen(true) }
  }
  const doConfirm = async () => {
    const r = await act(() => api(`/engine/jobs/${id}/confirm`, { method: 'POST', body: {} }), 'บันทึกผลเข้าระบบแล้ว')
    if (r) { setConfirmOpen(false); rows$.reload() }
  }
  const share = async () => {
    const r = await act(() => api(`/engine/jobs/${id}/share`, { method: 'POST', body: {} }))
    if (r?.url) {
      const url = `${window.location.origin}${r.url}`
      try { await navigator.clipboard.writeText(url); toast.success('สร้างลิงก์รายงานและคัดลอกแล้ว') } catch { toast.success('สร้างลิงก์รายงานแล้ว') }
    }
  }

  if (job$.initial) return <LoadingBlock />
  if (job$.error) return <ErrorBanner error={job$.error} onRetry={job$.reload} />
  if (!job) return null
  const p = job.progress || {}
  const pct = p.total ? Math.round((p.done / p.total) * 100) : null
  const needsTopic = p.needsTopic && !job.telegram_topic
  const canRun = can.write && job.engine?.enabled && !busy && job.files?.video && job.files?.export && (job.pedpro?.in || job.pedpro?.out) && !needsTopic && job.status !== 'confirmed'
  const shareUrl = job.report_slug ? `${window.location.origin}/r/${job.report_slug}` : null

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/truewallet/front/engine" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />งานทั้งหมด</Link>
        <h1 className="flex items-center gap-2 text-lg font-bold text-fg"><Bot className="size-5 text-accent-ink" />งานตรวจ #{job.id} <BrandTag code={job.brand} /> {fmtDate(job.job_date)} · วอลเล็ท *{job.wallet}{job.shift ? ` · ${job.shift}` : ''}</h1>
        <StatusBadge status={job.status} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {job.costThb != null && job.usage?.calls > 0 && <span className="text-xs text-muted">Claude {fmtInt(job.usage.calls)} ครั้ง · ≈ ฿{fmtAmount(job.costThb)} · {job.model}</span>}
          {can.write && busy && <Button size="sm" icon={Square} onClick={() => act(() => api(`/engine/jobs/${id}/cancel`, { method: 'POST', body: {} }), 'ส่งคำสั่งยกเลิกแล้ว')} loading={acting}>ยกเลิก</Button>}
          {can.write && ready && job.status !== 'confirmed' && <Button size="sm" icon={Database} onClick={() => setShowInputs((v) => !v)}>{showInputs ? 'ซ่อนข้อมูลเข้า' : 'เปลี่ยนไฟล์ / ข้อมูลเข้า'}</Button>}
          {can.write && ready && job.status !== 'confirmed' && (
            <Button size="sm" icon={RefreshCw} title="จับคู่ PEDPRO ↔ สลิป ↔ วิดีโอ ใหม่จากหลักฐานที่อ่านไว้แล้ว ไม่ต้องอ่านภาพซ้ำ (ใช้หลังส่ง PEDPRO ใหม่หรือกฎจับคู่เปลี่ยน) — การตัดสินที่เคยกดไว้จะถูกล้าง"
              onClick={() => act(async () => { const r = await api(`/engine/jobs/${id}/rematch`, { method: 'POST', body: {} }); rows$.reload(); return r }, 'จับคู่ใหม่แล้ว')} loading={acting}>จับคู่ใหม่</Button>
          )}
          {can.write && !busy && job.status !== 'confirmed' && <Button size="sm" variant="primary" icon={Play} disabled={!canRun} onClick={() => act(() => api(`/engine/jobs/${id}/run`, { method: 'POST', body: {} }), 'เริ่มประมวลผลแล้ว')} loading={acting}>{job.status === 'ready' || job.status === 'failed' ? 'ประมวลผลใหม่' : 'เริ่มประมวลผล'}</Button>}
          {can.write && ready && job.status !== 'confirmed' && <Button size="sm" variant="primary" icon={Save} onClick={openConfirm} loading={acting}>บันทึกผลเข้าระบบ</Button>}
          {can.write && ready && <Button size="sm" icon={Share2} onClick={share} loading={acting}>{shareUrl ? 'อัปเดตลิงก์แชร์' : 'แชร์รายงาน'}</Button>}
          {can.write && !busy && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setDeleteOpen(true)}>ลบงาน</Button>}
        </div>
      </div>

      {busy && (
        <Card className="p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-fg"><Hourglass className="size-4 animate-pulse text-accent-ink" />{STEP_TH[p.step] || p.step || 'กำลังทำงาน'} {pct != null ? `${pct}%` : ''}</p>
          <p className="mt-1 text-xs text-muted">{p.message}{p.total ? ` · ${fmtInt(p.done)}/${fmtInt(p.total)}` : ''}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3"><div className={cx('h-full bg-accent transition-[width]', pct == null && 'w-1/3 animate-pulse')} style={pct != null ? { width: `${pct}%` } : undefined} /></div>
        </Card>
      )}
      {job.status === 'failed' && job.error && <div className="flex items-start gap-3 rounded-2xl border border-crit/30 bg-crit-soft px-4 py-3 text-sm text-fg"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-crit-ink" />{job.error}</div>}
      {job.status === 'confirmed' && <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-good/30 bg-good-soft px-4 py-3 text-sm text-fg"><Check className="size-4 text-good-ink" />บันทึกผลเข้าระบบแล้วเมื่อ {fmtDateTime(job.confirmed_at)} โดย {job.confirmed_by}{job.batch_id ? ` · รอบนำเข้า #${job.batch_id}` : ''} <Link to={`/truewallet/front/withdraw?brand=${job.brand}&from=${job.job_date}&to=${job.job_date}`} className="ml-auto inline-flex items-center gap-1 text-accent-ink hover:underline">ดูรายการถอน <ExternalLink className="size-3.5" /></Link></div>}
      {shareUrl && <p className="flex flex-wrap items-center gap-2 text-xs text-muted"><Link2 className="size-3.5" />ลิงก์สำหรับแชร์ (ไม่ต้องล็อกอิน): <a href={shareUrl} target="_blank" rel="noreferrer" className="text-accent-ink hover:underline">{shareUrl}</a></p>}

      {(!ready || (showInputs && job.status !== 'confirmed')) && (
        <Card>
          <CardHeader icon={Database} title="ข้อมูลเข้า 3 อย่าง" subtitle={ready ? 'อัปโหลดไฟล์ใหม่ทับได้ (เช่น export Telegram ที่ทำหลังรายการสุดท้าย) แล้วกด “ประมวลผลใหม่” — ผลเดิมจะถูกคำนวณใหม่ทั้งหมด' : 'ครบแล้วกด “เริ่มประมวลผล” · ใช้เวลาประมาณ 5–8 นาทีต่องาน'} />
          <div className="grid gap-3 px-5 pb-5 md:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface-2 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-fg"><Database className="size-4 text-accent-ink" />PEDPRO รายงานการเงิน</p>
              {job.pedpro?.in || job.pedpro?.out ? (
                <p className="text-xs text-good-ink">รับแล้ว · เข้า {fmtInt(job.pedpro.in?.count || 0)} รายการ {baht(job.pedpro.in?.sum)} · ออก {fmtInt(job.pedpro.out?.count || 0)} รายการ {baht(job.pedpro.out?.sum)}
                  {job.pedpro.byBrand?.length > 1 && <span className="block text-fg">แยกตามแบรนด์: {job.pedpro.byBrand.map((b) => `${b.brand} เข้า ${fmtInt(b.in)} / ออก ${fmtInt(b.out)}`).join(' · ')}</span>}
                  <span className="block text-muted">เมื่อ {fmtDateTime(job.pedpro.receivedAt)}{!job.pedpro.in && job.pedpro.out ? ' · ยังไม่มีเงินเข้า — ถ้าวอลเล็ทนี้รับฝากที่แบรนด์อื่น ให้เก็บแบรนด์นั้นเพิ่ม (เลือกแบรนด์ในหน้าต่างคำสั่ง/วางตาราง)' : ''}</span>
                </p>
              ) : (
                <p className="text-xs text-muted">ยังไม่มีข้อมูล — ให้ Claude in Chrome เก็บจากหน้ารายงานการเงินแล้วส่งเข้า API ด้วยคำสั่งด้านล่าง</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon={ClipboardCopy} onClick={() => setPromptOpen(true)}>คำสั่งให้ Claude in Chrome</Button>
                <Button size="sm" variant="ghost" icon={ClipboardPaste} onClick={() => setPasteOpen(true)} disabled={!can.write || busy}>วางตารางเอง</Button>
              </div>
            </div>
            <UploadBox icon={Film} title="วิดีโอ Statement" hint="คลิปที่พนักงานอัดหน้ารายการโอน/รับของวอลเล็ทนี้ (mp4/mov, ไม่เกิน 1 GB)" accept="video/*,.mp4,.mov" current={job.files?.video} onUpload={upload('video')} disabled={!can.write || busy} />
            <UploadBox icon={FileArchive} title="Export ของ Telegram (zip)" hint="Telegram Desktop → Export chat history ของกลุ่มสลิป ติ๊ก Photos (JSON หรือ HTML) → บีบอัดทั้งโฟลเดอร์เป็น zip · ทำ export หลังรายการสุดท้ายของกะ" accept=".zip,application/zip" current={job.files?.export} onUpload={upload('export')} disabled={!can.write || busy}>
              {can.write && <ReuseExport job={job} disabled={busy} onDone={() => job$.reload()} />}
            </UploadBox>
          </div>
          {job.files?.export && (p.candidates?.length > 0) && (
            <div className="border-t border-line px-5 py-4">
              <Field label="ห้อง (topic) ของแบรนด์ใน export" hint={needsTopic ? `ระบบเลือกอัตโนมัติไม่ได้ — เลือกห้องที่ "พบชื่อแบรนด์ ${job.brand}" หรือเลขวอลเล็ท *${job.wallet} มากที่สุด (เรียงคะแนน ★ จากมากไปน้อย; ถ้าไม่มีเลย แปลว่าใน export ไม่มีห้องของแบรนด์นี้ หรือห้องนั้นไม่มีข้อความที่เอ่ยชื่อแบรนด์)` : `ระบบเลือกห้อง ${job.telegram_topic} ให้แล้ว เปลี่ยนได้`}>
                <Select value={job.telegram_topic ?? ''} onChange={(e) => act(() => api(`/engine/jobs/${id}/topic`, { method: 'POST', body: { topic: e.target.value } }))} className="max-w-xl" disabled={!can.write || busy}>
                  <option value="" disabled>เลือกห้อง…</option>
                  {p.candidates.map((c) => {
                    const why = [c.hits?.brand ? `ชื่อแบรนด์ ${fmtInt(c.hits.brand)} ครั้ง` : null, c.hits?.wallet ? `เลขวอลเล็ท ${fmtInt(c.hits.wallet)}` : null, c.hits?.name ? `ชื่อพนักงาน ${fmtInt(c.hits.name)}` : null].filter(Boolean).join(', ')
                    return (
                      <option key={c.id} value={c.id}>
                        {c.score > 0 ? `★ ${c.score} · ` : ''}ห้อง {c.id} · รูป {fmtInt(c.photos)} · ข้อความ {fmtInt(c.messages)}{why ? ` · พบ ${why}` : ' · ไม่พบคำที่บ่งบอกแบรนด์'}{c.samples?.length ? ` · “${c.samples[0]}”` : ''}
                      </option>
                    )
                  })}
                </Select>
              </Field>
            </div>
          )}
        </Card>
      )}

      {ready && (rows$.initial ? <LoadingBlock /> : day ? (
        <ReportView day={day} mode="job" hideTitle selectedId={selected?.id} onRowClick={(r) => setSelected(r)} />
      ) : <EmptyState title="ไม่มีผลลัพธ์" />)}

      {selected && <RowDrawer job={job} row={selected} slipFiles={slipFiles} canWrite={can.write} onClose={() => setSelected(null)} onSaved={(r) => { setSelected(r); rows$.mutate((d) => ({ ...d, rows: d.rows.map((x) => (x.id === r.id ? r : x)) })) }} />}
      <PromptModal open={promptOpen} onClose={() => setPromptOpen(false)} job={job} />
      <PedproPasteModal open={pasteOpen} onClose={() => setPasteOpen(false)} job={job} onDone={() => { setPasteOpen(false); job$.reload() }} />
      <ConfirmDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} onConfirm={doConfirm} busy={acting} tone="primary" title="บันทึกผลเข้าระบบ" confirmLabel="บันทึกผล"
        message={preview ? `จะบันทึก ${fmtInt(preview.rows)} รายการของ ${job.brand} ${fmtDate(job.job_date)} — อัปเดตรายการเดิม ${fmtInt(preview.reuse)} · เพิ่มใหม่ ${fmtInt(preview.newRows)} · ผล: MATCH ${fmtInt(preview.byResult?.MATCH || 0)} / REVIEW ${fmtInt(preview.byResult?.REVIEW || 0)} / VIOLATION ${fmtInt(preview.byResult?.VIOLATION || 0)}${preview.pending ? ` · ${fmtInt(preview.pending)} รายการยังไม่ได้ตัดสิน จะถูกบันทึกเป็น REVIEW และเปิดเคส` : ''}${preview.byBrand?.length > 1 ? ` · แยกตามแบรนด์ที่ PEDPRO รายงาน: ${preview.byBrand.map((b) => `${b.brand} ${fmtInt(b.rows)}`).join(', ')}` : ''}${preview.sheets?.some((s) => s.errors?.length) ? ` · ข้อผิดพลาด ${preview.sheets.reduce((n, s) => n + (s.errors?.length || 0), 0)} แถว` : ''}` : ''} />
      <ConfirmDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} busy={acting} title="ลบงานตรวจนี้" confirmLabel="ลบงาน"
        message="ไฟล์วิดีโอ เฟรม สลิป และผลรีวิวของงานนี้จะถูกลบ (ผลที่บันทึกเข้าระบบแล้วยังอยู่)"
        onConfirm={async () => { const r = await act(() => api(`/engine/jobs/${id}`, { method: 'DELETE' }), 'ลบงานแล้ว'); if (r) navigate('/truewallet/front/engine') }} />
    </div>
  )
}
