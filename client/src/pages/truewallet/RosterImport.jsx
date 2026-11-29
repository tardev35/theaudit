// นำเข้าทะเบียนบัญชีประจำวัน: ไฟล์ชีท (.xlsx/.csv), วางจาก Google Sheets, หรือรูปภาพ (อ่านด้วย Claude API)
// → ตรวจ/แก้ในตารางตัวอย่าง → บันทึก. Nothing is saved until the user confirms the preview.
import { useEffect, useMemo, useRef, useState } from 'react'
import Papa from 'papaparse'
import {
  ArrowLeft, ClipboardPaste, FileSpreadsheet, ImageUp, Save, ShieldAlert, ShieldCheck, ShieldX, Sparkles, Trash2, TriangleAlert, Upload,
} from 'lucide-react'
import { Modal } from '../../components/ui/overlay'
import { Badge, Button, DateInput, Field, Input, SegmentedControl, Select, Textarea, cx } from '../../components/ui/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { fmtDate, fmtInt } from '../../lib/format'
import { useToast } from '../../lib/toast'

const COLS = [
  { key: 'nickname', th: 'ชื่อเล่น', w: 'w-24' },
  { key: 'full_name', th: 'ชื่อ-นามสกุล', w: 'w-40' },
  { key: 'account_code', th: 'รหัสบัญชี', w: 'w-48' },
  { key: 'wallet', th: 'Wallet', w: 'w-20' },
  { key: 'statement', th: 'Statement ที่ส่ง', w: 'w-40' },
  { key: 'check_status', th: 'สถานะตรวจ', w: 'w-44' },
]
const SOURCE_TH = { sheet: 'ไฟล์ชีท / วางจากชีท', image: 'รูปภาพ' }
const cellCls = 'h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent/25'

/** Downscale big photos before upload (Claude reads ~1.5k px anyway; the API limit is 5 MB). */
async function shrinkImage(file, maxEdge = 2000) {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height))
  if (scale === 1 && file.size < 3.5 * 1024 * 1024 && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
}

function MappingFlag({ row }) {
  if (!row.account_code) return <span className="text-[11px] text-subtle">–</span>
  if (row.account_code !== row._origAccount) return <span className="text-[11px] text-subtle">ตรวจหลังบันทึก</span>
  if (!row.mapping_status) return <Badge tone="crit" icon={ShieldX} size="xs">ไม่อยู่ใน Mapping</Badge>
  if (row.mapping_status === 'ห้ามใช้') return <Badge tone="crit" icon={ShieldX} size="xs">ห้ามใช้</Badge>
  if (row.mapping_status === 'สำรอง') return <Badge tone="warn" icon={ShieldAlert} size="xs">สำรอง</Badge>
  return <Badge tone="good" icon={ShieldCheck} size="xs">{row.mapping_status}</Badge>
}

function Dropzone({ accept, icon: Icon, title, hint, file, onFile, disabled }) {
  const inputRef = useRef(null)
  const [over, setOver] = useState(false)
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files?.[0]
        if (f) onFile(f)
      }}
      className={cx(
        'flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-8 text-center transition',
        over ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-surface-2',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <Icon className="size-7 text-muted" aria-hidden />
      <span className="text-sm font-medium text-fg">{file ? file.name || 'รูปจากคลิปบอร์ด' : title}</span>
      <span className="text-xs text-muted">{file ? `${fmtInt(Math.round(file.size / 1024))} KB · คลิกเพื่อเปลี่ยน` : hint}</span>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />
    </button>
  )
}

export default function RosterImport({ open, onClose, date, onDone }) {
  const { brands, meta } = useAuth()
  const toast = useToast()
  const imageEnabled = !!meta?.features?.rosterImage
  const [tab, setTab] = useState('file')
  const [file, setFile] = useState(null)
  const [paste, setPaste] = useState('')
  const [image, setImage] = useState(null)
  const [imageUrl, setImageUrl] = useState(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null) // parse response
  const [rows, setRows] = useState([])
  const [target, setTarget] = useState({ date, shift: '', mode: 'replace' })

  useEffect(() => {
    if (!open) return
    setTab('file')
    setFile(null)
    setPaste('')
    setImage(null)
    setPreview(null)
    setRows([])
    setError('')
    setTarget({ date, shift: '', mode: 'replace' })
  }, [open, date])

  useEffect(() => {
    if (!image) return setImageUrl(null)
    const url = URL.createObjectURL(image)
    setImageUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [image])

  const brandCodes = useMemo(() => brands.map((b) => b.code), [brands])
  const missingBrand = rows.filter((r) => !r.brand).length

  const canRead = tab === 'file' ? !!file : tab === 'paste' ? paste.trim().length > 0 : !!image && imageEnabled

  async function read() {
    setReading(true)
    setError('')
    try {
      let res
      if (tab === 'file') {
        res = await api(`/roster/parse/file?filename=${encodeURIComponent(file.name)}`, { method: 'POST', body: file, raw: true })
      } else if (tab === 'paste') {
        const table = Papa.parse(paste.replace(/\r\n/g, '\n'), { delimiter: '\t', skipEmptyLines: 'greedy' }).data
        res = await api('/roster/parse/table', { method: 'POST', body: { table } })
      } else {
        const blob = await shrinkImage(image)
        res = await api('/roster/parse/image', { method: 'POST', body: blob, raw: true, headers: { 'Content-Type': blob.type || 'image/png' } })
      }
      if (!res.rows?.length) throw new Error('อ่านแล้วไม่พบรายชื่อพนักงาน — ตรวจว่าไฟล์/รูปมีตารางรายชื่อ')
      setPreview(res)
      setRows(res.rows.map((r, i) => ({ ...r, _id: i, _origAccount: r.account_code })))
      setTarget({ date: res.date || date, shift: res.shift || '', mode: 'replace' })
    } catch (e) {
      setError(e.message)
    } finally {
      setReading(false)
    }
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      const body = {
        date: target.date,
        shift: target.shift.trim() || null,
        side: 'front',
        source: preview.source,
        mode: target.mode,
        rows: rows.map(({ _id, _origAccount, brand_raw, mapping_status, mapping_brand, ...r }) => r),
      }
      const res = await api('/roster/import', { method: 'POST', body })
      const parts = [`เพิ่ม ${fmtInt(res.inserted)}`, `แก้ ${fmtInt(res.updated)}`]
      if (res.removed) parts.push(`ลบ ${fmtInt(res.removed)}`)
      if (res.keptManual) parts.push(`ข้าม ${fmtInt(res.keptManual)} แถวที่แก้ในระบบแล้ว`)
      toast.success(`บันทึกทะเบียนวันที่ ${fmtDate(target.date)} แล้ว — ${parts.join(' · ')}`)
      onDone?.(target.date)
      onClose()
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const update = (id, key, value) => setRows((rs) => rs.map((r) => (r._id === id ? { ...r, [key]: value } : r)))

  const stepRead = (
    <div className="space-y-4">
      <SegmentedControl
        ariaLabel="แหล่งข้อมูล"
        value={tab}
        onChange={(v) => {
          setTab(v)
          setError('')
        }}
        options={[
          { value: 'file', label: 'ไฟล์ชีท (.xlsx / .csv)', icon: FileSpreadsheet },
          { value: 'paste', label: 'วางจาก Google Sheets', icon: ClipboardPaste },
          { value: 'image', label: 'รูปภาพ', icon: ImageUp },
        ]}
      />

      {tab === 'file' && (
        <>
          <Dropzone
            accept=".xlsx,.xls,.csv"
            icon={FileSpreadsheet}
            title="ลากไฟล์มาวาง หรือคลิกเพื่อเลือกไฟล์"
            hint="ระบบหาตารางที่มีหัวคอลัมน์ แบรนด์ · ชื่อเล่น · ชื่อ-นามสกุล · รหัสบัญชี · Wallet · Statement ที่ส่ง · สถานะตรวจ (แท็บชื่ออะไรก็ได้)"
            file={file}
            onFile={setFile}
          />
          <p className="text-xs text-muted">ใน Google Sheets: ไฟล์ → ดาวน์โหลด → Microsoft Excel (.xlsx) แล้วนำไฟล์มาวางที่นี่</p>
        </>
      )}

      {tab === 'paste' && (
        <Field label="วางตาราง" hint="เลือกช่วงตารางใน Google Sheets ให้ติดแถวหัวคอลัมน์ (และแถวหัวเรื่องที่มีวันที่ ถ้ามี) แล้วกด Ctrl+C / Ctrl+V ที่นี่">
          <Textarea rows={9} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'แบรนด์\tชื่อเล่น\tชื่อ-นามสกุล\tรหัสบัญชี\tWallet (4 ตัวท้าย)\tStatement ที่ส่ง\tสถานะตรวจ'} className="font-mono text-xs" />
        </Field>
      )}

      {tab === 'image' && (
        <div className="space-y-3" onPaste={(e) => {
          const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'))
          if (f) setImage(f)
        }}>
          {!imageEnabled && (
            <div className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn-soft px-3 py-2.5 text-sm text-warn-ink">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>ยังไม่ได้เปิดใช้การอ่านรูปภาพ — ผู้ดูแลระบบต้องใส่ <code>ANTHROPIC_API_KEY</code> ในไฟล์ .env ของเซิร์ฟเวอร์ (ใช้ Claude API อ่านรูป มีค่าใช้จ่ายต่อรูป)</span>
            </div>
          )}
          <Dropzone
            accept="image/png,image/jpeg,image/webp,image/gif"
            icon={ImageUp}
            title="ลากรูปมาวาง คลิกเพื่อเลือก หรือกด Ctrl+V วางรูปจากคลิปบอร์ด"
            hint="ภาพหน้าจอตารางรายชื่อเข้ากะ หรือการ์ดสรุปทะเบียนบัญชี — ครอปให้เห็นเฉพาะตารางจะอ่านได้แม่นที่สุด"
            file={image}
            onFile={setImage}
            disabled={!imageEnabled}
          />
          {imageUrl && <img src={imageUrl} alt="รูปที่จะให้อ่าน" className="max-h-64 w-full rounded-xl border border-line object-contain" />}
          {imageEnabled && (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Sparkles className="size-3.5" aria-hidden />
              Claude อ่านรูปแล้วแสดงผลให้ตรวจก่อน — ยังไม่บันทึกจนกว่าจะกดบันทึก ควรเทียบกับรูปทุกครั้ง
            </p>
          )}
        </div>
      )}
    </div>
  )

  const stepPreview = preview && (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="วันที่ของทะเบียน" className="w-44">
          <DateInput value={target.date || ''} onChange={(e) => setTarget((t) => ({ ...t, date: e.target.value }))} />
        </Field>
        <Field label="กะ / ช่วงเวลา" className="w-40">
          <Input value={target.shift} onChange={(e) => setTarget((t) => ({ ...t, shift: e.target.value }))} placeholder="07:00–19:00" />
        </Field>
        <Field label="วิธีบันทึก" className="min-w-64 flex-1">
          <Select value={target.mode} onChange={(e) => setTarget((t) => ({ ...t, mode: e.target.value }))}>
            <option value="replace">แทนที่รายชื่อที่นำเข้าจาก{SOURCE_TH[preview.source]}ของวันนั้น</option>
            <option value="upsert">เพิ่ม / อัปเดตเฉพาะรายชื่อในชุดนี้</option>
          </Select>
        </Field>
      </div>
      <p className="text-xs text-muted">
        อ่านจาก{SOURCE_TH[preview.source]}
        {preview.sheet ? ` (แท็บ “${preview.sheet}”)` : ''} ได้ {fmtInt(rows.length)} รายชื่อ
        {preview.date ? '' : ' · ไม่พบวันที่ในข้อมูล ใช้วันที่ที่เลือกอยู่'}
        {' · '}รายชื่อที่ทีมแก้ในระบบแล้วจะไม่ถูกเขียนทับ
        {preview.usage?.input_tokens ? ` · ใช้ ${fmtInt(preview.usage.input_tokens + (preview.usage.output_tokens || 0))} token` : ''}
      </p>
      {preview.notes && (
        <div className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>หมายเหตุจากการอ่านรูป: {preview.notes}</span>
        </div>
      )}
      {missingBrand > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-crit/40 bg-crit-soft px-3 py-2 text-sm text-crit-ink">
          <ShieldX className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{fmtInt(missingBrand)} แถวไม่รู้จักแบรนด์ — เลือกแบรนด์ให้ถูกหรือลบแถวก่อนบันทึก</span>
        </div>
      )}
      <div className="max-h-[50vh] overflow-auto rounded-xl border border-line">
        <table className="w-full min-w-[980px] border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky top-0 z-10 w-28 border-b border-line bg-surface-2 px-2 py-2 text-left font-semibold text-muted">แบรนด์</th>
              {COLS.map((c) => (
                <th key={c.key} className={cx('sticky top-0 z-10 border-b border-line bg-surface-2 px-2 py-2 text-left font-semibold text-muted', c.w)}>
                  {c.th}
                </th>
              ))}
              <th className="sticky top-0 z-10 border-b border-line bg-surface-2 px-2 py-2 text-left font-semibold text-muted">Master Mapping</th>
              <th className="sticky top-0 z-10 border-b border-line bg-surface-2 px-2 py-2" aria-label="ลบ" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r._id} className={cx(!r.brand && 'bg-crit-soft/40')}>
                <td className="border-b border-line px-2 py-1.5 align-top">
                  <select
                    aria-label="แบรนด์"
                    value={r.brand || ''}
                    onChange={(e) => update(r._id, 'brand', e.target.value || null)}
                    className={cx(cellCls, !r.brand && 'border-crit')}
                  >
                    <option value="">— เลือก —</option>
                    {brandCodes.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                  {!r.brand && r.brand_raw && <span className="mt-0.5 block text-[11px] text-crit-ink">อ่านได้ “{r.brand_raw}”</span>}
                </td>
                {COLS.map((c) => (
                  <td key={c.key} className="border-b border-line px-2 py-1.5 align-top">
                    <input aria-label={c.th} value={r[c.key] || ''} onChange={(e) => update(r._id, c.key, e.target.value)} className={cellCls} />
                  </td>
                ))}
                <td className="border-b border-line px-2 py-1.5 align-top whitespace-nowrap">
                  <MappingFlag row={r} />
                </td>
                <td className="border-b border-line px-1 py-1.5 align-top">
                  <button
                    type="button"
                    aria-label="ลบแถว"
                    onClick={() => setRows((rs) => rs.filter((x) => x._id !== r._id))}
                    className="rounded-lg p-1.5 text-muted hover:bg-crit-soft hover:text-crit-ink"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={preview ? '2xl' : 'xl'}
      title="นำเข้าทะเบียนบัญชีประจำวัน"
      description={preview ? 'ตรวจและแก้รายชื่อก่อนบันทึก' : 'เลือกแหล่งข้อมูล — ระบบจะแสดงตัวอย่างให้ตรวจก่อนบันทึกเสมอ'}
      footer={
        preview ? (
          <>
            <Button variant="ghost" icon={ArrowLeft} onClick={() => setPreview(null)} disabled={saving}>
              เลือกแหล่งใหม่
            </Button>
            <Button
              variant="primary"
              icon={Save}
              loading={saving}
              onClick={save}
              disabled={saving || !rows.length || missingBrand > 0 || !target.date}
            >
              บันทึก {fmtInt(rows.length)} รายชื่อ
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              ยกเลิก
            </Button>
            <Button variant="primary" icon={tab === 'image' ? Sparkles : Upload} loading={reading} onClick={read} disabled={!canRead || reading}>
              {tab === 'image' ? 'ให้ Claude อ่านรูป' : 'อ่านข้อมูล'}
            </Button>
          </>
        )
      }
    >
      {error && (
        <div role="alert" className="mb-3 flex items-start gap-2 rounded-xl border border-crit/40 bg-crit-soft px-3 py-2 text-sm text-crit-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}
      {preview ? stepPreview : stepRead}
    </Modal>
  )
}
