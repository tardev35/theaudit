import { useEffect, useMemo, useRef, useState } from 'react'
import Papa from 'papaparse'
import { ClipboardPaste, Copy, FileSpreadsheet, FlaskConical, Link2, RefreshCw, Terminal, Upload, X } from 'lucide-react'
import ImportResultView from '../components/ImportResultView'
import { Button, Card, CardHeader, DateInput, Field, Input, Select, Tabs, Textarea, cx } from '../components/ui/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { fmtDateTime, fmtInt } from '../lib/format'
import { useToast } from '../lib/toast'
import { useApi } from '../lib/useApi'

const MAX_BYTES = 50 * 1024 * 1024

function useImporter() {
  const { refreshMeta } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(null) // 'dry' | 'commit' | null
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  const run = async (mode, fn) => {
    setBusy(mode)
    setError('')
    try {
      const res = await fn()
      setResult(res)
      if (mode === 'commit') {
        const t = res?.totals || {}
        toast.success(`นำเข้าแล้ว ${fmtInt(t.rows)} แถว (เพิ่ม ${fmtInt(t.inserted)} · อัปเดต ${fmtInt(t.updated)} · ลบ ${fmtInt(t.removed)})`)
        refreshMeta()
      }
      return res
    } catch (e) {
      setError(e.message)
      return null
    } finally {
      setBusy(null)
    }
  }
  const reset = () => {
    setResult(null)
    setError('')
  }
  return { busy, result, error, run, reset }
}

function ErrorLine({ error }) {
  if (!error) return null
  return (
    <p role="alert" className="rounded-xl border border-crit/30 bg-crit-soft px-3 py-2 text-sm text-crit-ink">
      {error}
    </p>
  )
}

/* ---------------------------------------------------------- Google Sheet */
function GSheetPanel() {
  const settings = useApi('/settings')
  const [url, setUrl] = useState('')
  const touched = useRef(false)
  const imp = useImporter()

  useEffect(() => {
    if (!touched.current && settings.data?.gsheetUrl) setUrl(settings.data.gsheetUrl)
  }, [settings.data])

  const call = (dryRun) => imp.run(dryRun ? 'dry' : 'commit', () => api('/imports/gsheet', { method: 'POST', body: { url: url.trim() || undefined, dryRun } }))

  return (
    <div className="flex flex-col gap-4">
      <Field
        label="ลิงก์ Google Sheet"
        htmlFor="gs-url"
        hint="ชีตต้องแชร์แบบ “ทุกคนที่มีลิงก์ดูได้” · ค่าเริ่มต้นมาจากหน้า ตั้งค่าระบบ"
      >
        <Input
          id="gs-url"
          value={url}
          onChange={(e) => {
            touched.current = true
            setUrl(e.target.value)
          }}
          placeholder="https://docs.google.com/spreadsheets/d/…"
        />
      </Field>
      {settings.data?.lastSyncAt && (
        <p className="text-xs text-muted">
          ซิงก์ล่าสุด {fmtDateTime(settings.data.lastSyncAt)}
          {settings.data.lastSyncSummary?.rows !== undefined && ` · ${fmtInt(settings.data.lastSyncSummary.rows)} แถว`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button icon={FlaskConical} onClick={() => call(true)} loading={imp.busy === 'dry'} disabled={!!imp.busy}>
          ตรวจสอบก่อน (dry run)
        </Button>
        <Button variant="primary" icon={RefreshCw} onClick={() => call(false)} loading={imp.busy === 'commit'} disabled={!!imp.busy}>
          ซิงก์เข้าระบบ
        </Button>
      </div>
      <ErrorLine error={imp.error} />
      <ImportResultView key={JSON.stringify(imp.result?.totals)} result={imp.result} />
    </div>
  )
}

/* ------------------------------------------------------------ File upload */
function FilePanel() {
  const [file, setFile] = useState(null)
  const [drag, setDrag] = useState(false)
  const [localError, setLocalError] = useState('')
  const inputRef = useRef(null)
  const imp = useImporter()

  const send = (f, dryRun) =>
    imp.run(dryRun ? 'dry' : 'commit', () =>
      api(`/imports/workbook?filename=${encodeURIComponent(f.name)}${dryRun ? '&dryRun=1' : ''}`, { method: 'POST', body: f, raw: true }),
    )

  const pick = (f) => {
    setLocalError('')
    imp.reset()
    if (!f) return
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) {
      setLocalError('รองรับเฉพาะไฟล์ .xlsx, .xls หรือ .csv')
      return
    }
    if (f.size > MAX_BYTES) {
      setLocalError('ไฟล์มีขนาดเกิน 50 MB')
      return
    }
    setFile(f)
    send(f, true)
  }

  const clear = () => {
    setFile(null)
    imp.reset()
    setLocalError('')
    if (inputRef.current) inputRef.current.value = ''
  }

  const committed = imp.result && !imp.result.dryRun

  return (
    <div className="flex flex-col gap-4">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          pick(e.dataTransfer.files?.[0])
        }}
        className={cx(
          'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition',
          drag ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface-2',
        )}
      >
        <span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
          <FileSpreadsheet className="size-6" aria-hidden />
        </span>
        <p className="font-semibold text-fg">ลากไฟล์มาวางที่นี่ หรือ</p>
        <Button className="mt-2" variant="primary" icon={Upload} onClick={() => inputRef.current?.click()} disabled={!!imp.busy}>
          เลือกไฟล์
        </Button>
        <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} aria-label="เลือกไฟล์ Excel หรือ CSV" />
        <p className="mt-3 text-xs text-muted">.xlsx / .xls / .csv · ไม่เกิน 50 MB · แต่ละแท็บชื่อ “แบรนด์ วว-ดด” เช่น SF 21-11</p>
      </div>

      {file && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3">
          <FileSpreadsheet className="size-5 text-accent-ink" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-fg">{file.name}</p>
            <p className="text-xs text-muted">
              {(file.size / 1024).toLocaleString('en-US', { maximumFractionDigits: 0 })} KB
              {imp.busy === 'dry' && ' · กำลังตรวจสอบ…'}
              {committed && ' · นำเข้าแล้ว'}
            </p>
          </div>
          {!committed && imp.result?.dryRun && (
            <Button variant="primary" icon={Upload} onClick={() => send(file, false)} loading={imp.busy === 'commit'} disabled={!!imp.busy}>
              ยืนยันนำเข้า
            </Button>
          )}
          {!imp.result && !imp.busy && imp.error && (
            <Button icon={RefreshCw} onClick={() => send(file, true)}>
              ตรวจสอบอีกครั้ง
            </Button>
          )}
          <Button variant="ghost" icon={X} onClick={clear} disabled={!!imp.busy}>
            {committed ? 'นำเข้าไฟล์อื่น' : 'ยกเลิก'}
          </Button>
        </div>
      )}
      <ErrorLine error={localError || imp.error} />
      <ImportResultView key={JSON.stringify(imp.result?.totals) + String(imp.result?.dryRun)} result={imp.result} />
    </div>
  )
}

/* ---------------------------------------------------------------- Paste */
function PastePanel() {
  const { brands } = useAuth()
  const [text, setText] = useState('')
  const [defaultBrand, setDefaultBrand] = useState('')
  const [date, setDate] = useState('')
  const [sourceName, setSourceName] = useState('')
  const imp = useImporter()

  const parsed = useMemo(
    () => (text.trim() ? Papa.parse(text.replace(/\r\n/g, '\n'), { delimiter: '\t', skipEmptyLines: 'greedy' }).data : []),
    [text],
  )
  const cols = parsed.reduce((m, r) => Math.max(m, r.length), 0)

  const call = (dryRun) =>
    imp.run(dryRun ? 'dry' : 'commit', () =>
      api('/imports/table', {
        method: 'POST',
        body: {
          table: parsed,
          source: 'paste',
          sourceName: sourceName.trim() || undefined,
          defaultBrand: defaultBrand || undefined,
          date: date || undefined,
          dryRun,
        },
      }),
    )

  return (
    <div className="flex flex-col gap-4">
      <Field label="วางข้อมูลจาก Google Sheets" htmlFor="paste-area" hint="เลือกช่วงข้อมูลในชีต (รวมแถวหัวตาราง) แล้วกด Ctrl+C จากนั้นวางที่นี่">
        <Textarea
          id="paste-area"
          rows={9}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            imp.reset()
          }}
          placeholder={'วันเวลาระบบ\tแบรนด์\tรหัสบัญชี\tบัญชี TrueMoney\tประเภท\tยอดระบบ\t…'}
          className="font-mono text-xs whitespace-pre"
          spellCheck={false}
        />
      </Field>
      {parsed.length > 0 && (
        <p className="text-xs text-muted">
          อ่านได้ {fmtInt(parsed.length)} แถว × {fmtInt(cols)} คอลัมน์ (แถวหัวตารางรวมอยู่ในจำนวนนี้)
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="แบรนด์เริ่มต้น (ไม่บังคับ)" htmlFor="paste-brand" hint="ใช้เมื่อข้อมูลไม่มีคอลัมน์แบรนด์">
          <Select id="paste-brand" value={defaultBrand} onChange={(e) => setDefaultBrand(e.target.value)}>
            <option value="">— ตามข้อมูล —</option>
            {brands.map((b) => (
              <option key={b.code} value={b.code}>
                {b.code}
                {b.name ? ` · ${b.name}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="วันที่ตรวจสอบ (ไม่บังคับ)" htmlFor="paste-date" hint="ใช้เมื่อเวลาในข้อมูลไม่มีวันที่">
          <DateInput id="paste-date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="ชื่อแหล่งข้อมูล (ไม่บังคับ)" htmlFor="paste-name" hint="เช่น SF 21-11 กะเช้า">
          <Input id="paste-name" value={sourceName} onChange={(e) => setSourceName(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button icon={FlaskConical} onClick={() => call(true)} loading={imp.busy === 'dry'} disabled={!parsed.length || !!imp.busy}>
          ตรวจสอบก่อน (dry run)
        </Button>
        <Button variant="primary" icon={Upload} onClick={() => call(false)} loading={imp.busy === 'commit'} disabled={!parsed.length || !!imp.busy}>
          นำเข้าข้อมูล
        </Button>
        {text && (
          <Button
            variant="ghost"
            icon={X}
            onClick={() => {
              setText('')
              imp.reset()
            }}
          >
            ล้าง
          </Button>
        )}
      </div>
      <ErrorLine error={imp.error} />
      <ImportResultView key={JSON.stringify(imp.result?.totals) + String(imp.result?.dryRun)} result={imp.result} />
    </div>
  )
}

/* ------------------------------------------------------------- API note */
const CURL = `curl -X POST "$HOST/api/audit/results" \\
  -H "Authorization: Bearer $IMPORT_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"brand":"SF","date":"2026-11-22","shift":"กะเช้า","mode":"replace",
       "rows":[{"txn_at":"22/11 07:00:46","type":"ฝาก","system_amount":200,"clip_amount":200,
                "username":"0812345678","channel":"TrueWallet","result":"MATCH","detail":"ตรงคลิป *1234"}]}'`

function ApiNote() {
  const toast = useToast()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CURL)
      toast.success('คัดลอกคำสั่งแล้ว')
    } catch {
      toast.error('คัดลอกไม่สำเร็จ')
    }
  }
  return (
    <Card>
      <CardHeader icon={Terminal} title="นำเข้าผ่าน API" subtitle="สำหรับสคริปต์ / Claude in Chrome" />
      <div className="px-5 pb-5 text-[13px] text-muted">
        <p>
          ให้ Claude บันทึกผลตรวจลงระบบโดยตรงด้วย <code className="text-fg">POST /api/audit/results</code> ทีละแบรนด์-วัน
          (<code className="text-fg">mode: "replace"</code> = ชุดข้อมูลครบของแบรนด์-วัน-กะนั้น) ยืนยันตัวด้วย
          <code className="rounded bg-surface-3 px-1 text-fg">IMPORT_TOKEN</code> จาก <code className="rounded bg-surface-3 px-1 text-fg">.env</code>
          หรือเรียกจากแท็บที่ล็อกอินระบบนี้อยู่ · เพิ่ม <code className="text-fg">"dryRun": true</code> เพื่อทดสอบ ·
          คู่มือเต็มอยู่ที่ <code className="text-fg">docs/AUDIT-API.md</code>
        </p>
        <div className="relative mt-3">
          <pre className="overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 pr-10 font-mono text-[11px] leading-relaxed text-fg">{CURL}</pre>
          <button type="button" onClick={copy} className="absolute top-2 right-2 rounded-lg border border-line bg-surface p-1.5 text-muted hover:text-fg" aria-label="คัดลอกคำสั่ง">
            <Copy className="size-3.5" />
          </button>
        </div>
      </div>
    </Card>
  )
}

function RulesNote() {
  return (
    <Card>
      <CardHeader icon={FileSpreadsheet} title="รูปแบบข้อมูลที่รองรับ" />
      <ul className="flex list-disc flex-col gap-1.5 px-5 pb-5 pl-9 text-[13px] text-muted">
        <li>
          แท็บชื่อ <b className="text-fg">แบรนด์ วว-ดด</b> (เช่น <code>SF 21-11</code>, <code>TDD 21-11</code>) = ข้อมูล 1 แบรนด์ต่อ 1 วัน
        </li>
        <li>นำเข้าแบรนด์-วันเดิมซ้ำ จะ <b className="text-fg">แทนที่</b> ข้อมูลเดิม แถวที่หายไปจะถูกลบ แต่สถานะเคสและบันทึกยังคงอยู่</li>
        <li>
          แท็บ <code>Master Mapping</code> = รายชื่อบัญชี · แท็บ <code>Rule Setting</code> = กฎการตรวจ
        </li>
        <li>
          แท็บ <b className="text-fg">Roster วว-ดด</b> (เช่น <code>Roster 26-11</code>) = ทะเบียนบัญชี / รายชื่อพนักงานเข้ากะของวันนั้น — แทนที่แถวที่มาจากชีทเดิม แต่ไม่ทับแถวที่แก้ในระบบ
        </li>
        <li>แท็บอื่น เช่น Dashboard จะถูกข้าม</li>
      </ul>
    </Card>
  )
}

export default function ImportPage() {
  const [tab, setTab] = useState('gsheet')
  return (
    <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card className="min-w-0">
        <Tabs
          className="px-3"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'gsheet', label: 'Google Sheet', icon: Link2 },
            { value: 'file', label: 'อัปโหลดไฟล์', icon: FileSpreadsheet },
            { value: 'paste', label: 'วางจาก Google Sheets', icon: ClipboardPaste },
          ]}
        />
        <div className="p-5">
          {tab === 'gsheet' && <GSheetPanel />}
          {tab === 'file' && <FilePanel />}
          {tab === 'paste' && <PastePanel />}
        </div>
      </Card>
      <div className="grid min-w-0 content-start gap-5 lg:grid-cols-2 2xl:grid-cols-1">
        <RulesNote />
        <ApiNote />
      </div>
    </div>
  )
}
