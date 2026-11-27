import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronDown, ChevronRight, CircleCheck, FlaskConical, OctagonX, TriangleAlert } from 'lucide-react'
import DataTable from './txn/DataTable'
import { COL } from './txn/columns'
import SegmentBar from './charts/SegmentBar'
import { BrandTag } from './ui/badges'
import { Badge, cx } from './ui/ui'
import { fmtDate, fmtInt } from '../lib/format'

const KIND = {
  transactions: { label: 'รายการตรวจสอบ', tone: 'accent' },
  accounts: { label: 'Master Mapping', tone: 'info' },
  rules: { label: 'Rule Setting', tone: 'info' },
  roster: { label: 'ทะเบียนบัญชี', tone: 'info' },
  skipped: { label: 'ข้าม', tone: 'neutral' },
}

// Samples are normalized rows without mapping lookups, so the account column is plain text here.
const PLAIN_ACCOUNT = {
  ...COL.account,
  render: (r) => (
    <span className="block truncate" title={r.account_code || ''}>
      {r.account_code || '–'}
    </span>
  ),
}
const SAMPLE_COLUMNS = ['time', 'brand', 'type', 'account', 'system', 'slip', 'clip', 'username', 'customerWd', 'channelWd', 'resultOnly', 'detail'].map((k) => (k === 'account' ? PLAIN_ACCOUNT : COL[k]))

function Stat({ label, value, tone }) {
  return (
    <div className="min-w-[96px] flex-1 rounded-xl border border-line bg-surface-2 px-3 py-2">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cx('text-lg font-bold', tone === 'crit' && value > 0 ? 'text-crit-ink' : 'text-fg')}>{fmtInt(value ?? 0)}</p>
    </div>
  )
}

function SheetDetail({ s, dryRun }) {
  const sample = (s.sample || []).map((r, i) => ({ ...r, _k: i }))
  return (
    <div className="flex flex-col gap-3 bg-surface-2/60 px-4 py-3">
      {s.title && <p className="text-xs text-muted">หัวเรื่องในชีต: <span className="text-fg">{s.title}</span></p>}
      {s.errors?.length > 0 && (
        <div className="rounded-xl border border-crit/30 bg-crit-soft px-3 py-2">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-crit-ink">
            <OctagonX className="size-3.5" aria-hidden /> ข้อผิดพลาด {s.errors.length} รายการ
          </p>
          <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-xs text-fg">
            {s.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {s.warnings?.length > 0 && (
        <div className="rounded-xl border border-warn/40 bg-warn-soft px-3 py-2">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-warn-ink">
            <TriangleAlert className="size-3.5" aria-hidden /> คำเตือน {s.warnings.length} รายการ
          </p>
          <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-xs text-fg">
            {s.warnings.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {dryRun && sample.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted">ตัวอย่างข้อมูลหลังแปลง ({sample.length} แถวแรก)</p>
          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            <DataTable columns={SAMPLE_COLUMNS} rows={sample} rowKey={(r) => r._k} maxHeight="320px" dense />
          </div>
        </div>
      )}
      {!s.errors?.length && !s.warnings?.length && !(dryRun && sample.length) && <p className="text-xs text-muted">ไม่มีข้อผิดพลาดหรือคำเตือน</p>}
    </div>
  )
}

/** Renders an ImportResult (dry run or committed). */
export default function ImportResultView({ result, linkSearch }) {
  const [openRows, setOpenRows] = useState(() => new Set())
  if (!result) return null
  const { dryRun, sheets = [], totals = {} } = result
  const toggle = (i) =>
    setOpenRows((s) => {
      const n = new Set(s)
      if (n.has(i)) n.delete(i)
      else n.add(i)
      return n
    })

  return (
    <div className="flex flex-col gap-3">
      <div className={cx('flex items-start gap-3 rounded-xl border px-4 py-3', dryRun ? 'border-accent/30 bg-accent-soft' : totals.errors ? 'border-warn/40 bg-warn-soft' : 'border-good/30 bg-good-soft')}>
        {dryRun ? (
          <FlaskConical className="mt-0.5 size-5 shrink-0 text-accent-ink" aria-hidden />
        ) : totals.errors ? (
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn-ink" aria-hidden />
        ) : (
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-good-ink" aria-hidden />
        )}
        <div className="text-sm">
          <p className="font-semibold text-fg">
            {dryRun ? 'ผลการตรวจสอบก่อนนำเข้า (ยังไม่บันทึกลงระบบ)' : totals.errors ? 'นำเข้าเสร็จแล้ว แต่มีข้อผิดพลาดบางส่วน' : 'นำเข้าข้อมูลเรียบร้อยแล้ว'}
          </p>
          <p className="text-muted">
            {fmtInt(sheets.length)} ชีต · {fmtInt(totals.rows)} แถว
            {dryRun ? ' — ตรวจสอบรายละเอียดด้านล่าง แล้วกดยืนยันเพื่อบันทึก' : ' — การนำเข้าวันเดิมซ้ำจะแทนที่ข้อมูลเดิม (สถานะเคสยังคงอยู่)'}
          </p>
        </div>
      </div>

      {!dryRun && (
        <div className="flex flex-wrap gap-2">
          <Stat label="แถวทั้งหมด" value={totals.rows} />
          <Stat label="เพิ่มใหม่" value={totals.inserted} />
          <Stat label="อัปเดตผลตรวจ" value={totals.updated} />
          <Stat label="ไม่เปลี่ยนแปลง" value={totals.unchanged} />
          <Stat label="ลบออก" value={totals.removed} />
          <Stat label="ข้อผิดพลาด" value={totals.errors} tone="crit" />
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[900px] table-fixed border-separate border-spacing-0 text-[13px]">
          <colgroup>
            <col style={{ width: 36 }} />
            <col />
            <col style={{ width: 130 }} />
            <col style={{ width: 210 }} />
            <col style={{ width: 70 }} />
            <col style={{ width: 170 }} />
            {!dryRun && <col style={{ width: 200 }} />}
            <col style={{ width: 150 }} />
          </colgroup>
          <thead>
            <tr className="text-xs text-muted">
              <th className="w-8 border-b border-line bg-surface-2 px-2 py-2" aria-label="ขยาย" />
              <th className="border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">ชีต</th>
              <th className="border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">ประเภท</th>
              <th className="border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">แบรนด์ / วันที่ / กะ</th>
              <th className="border-b border-line bg-surface-2 px-3 py-2 text-right font-semibold">แถว</th>
              <th className="w-44 border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">ผลตรวจ</th>
              {!dryRun && <th className="border-b border-line bg-surface-2 px-3 py-2 text-right font-semibold">เพิ่ม / อัปเดต / คงเดิม / ลบ</th>}
              <th className="border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold">ปัญหา</th>
            </tr>
          </thead>
          <tbody>
            {sheets.map((s, i) => {
              const k = KIND[s.kind] || KIND.skipped
              const isOpen = openRows.has(i)
              const c = s.counts || {}
              const expandable = s.errors?.length || s.warnings?.length || (dryRun && s.sample?.length) || s.title
              return (
                <Fragment key={i}>
                  <tr className={cx('hover:bg-surface-2', expandable && 'cursor-pointer', s.kind === 'skipped' && 'text-muted')} onClick={expandable ? () => toggle(i) : undefined}>
                    <td className="border-b border-line px-2 py-2 text-center">
                      {expandable ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            toggle(i)
                          }}
                          aria-expanded={isOpen}
                          aria-label={isOpen ? 'ซ่อนรายละเอียด' : 'แสดงรายละเอียด'}
                          className="rounded p-0.5 text-muted hover:text-fg"
                        >
                          {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      ) : null}
                    </td>
                    <td className="max-w-[220px] border-b border-line px-3 py-2">
                      <p className="truncate font-medium text-fg" title={s.name}>
                        {s.name}
                      </p>
                    </td>
                    <td className="border-b border-line px-3 py-2">
                      <Badge tone={k.tone} size="xs">
                        {k.label}
                      </Badge>
                    </td>
                    <td className="border-b border-line px-3 py-2">
                      {s.kind === 'transactions' || (s.kind === 'roster' && s.date) ? (
                        <span className="flex flex-wrap items-center gap-1.5">
                          {s.brand && <BrandTag code={s.brand} />}
                          <span className="text-fg">{s.date ? fmtDate(s.date) : '–'}</span>
                          {s.shift && <span className="text-xs text-muted">· {s.shift}</span>}
                        </span>
                      ) : (
                        <span className="text-subtle">–</span>
                      )}
                    </td>
                    <td className="border-b border-line px-3 py-2 text-right font-semibold tabular-nums">{fmtInt(s.rows)}</td>
                    <td className="border-b border-line px-3 py-2">
                      {s.kind === 'transactions' && s.rows > 0 ? (
                        <>
                          <SegmentBar data={c} />
                          <p className="mt-1 text-[11px] text-muted tabular-nums">
                            M {fmtInt(c.match)} · R {fmtInt(c.review)} · V {fmtInt(c.violation)}
                            {c.pending > 0 && <> · รอคลิป {fmtInt(c.pending)}</>}
                          </p>
                        </>
                      ) : (
                        <span className="text-subtle">–</span>
                      )}
                    </td>
                    {!dryRun && (
                      <td className="border-b border-line px-3 py-2 text-right whitespace-nowrap tabular-nums">
                        {fmtInt(s.inserted)} / {fmtInt(s.updated)} / {fmtInt(s.unchanged)} / {fmtInt(s.removed)}
                        {((s.kind === 'transactions' && s.brand) || s.kind === 'roster') && s.date && (
                          <Link
                            to={
                              s.kind === 'roster'
                                ? `/truewallet/front/register/roster?from=${s.date}&to=${s.date}`
                                : `/truewallet/front/deposit?brand=${encodeURIComponent(s.brand)}&from=${s.date}&to=${s.date}`
                            }
                            onClick={(e) => e.stopPropagation()}
                            className="ml-2 inline-flex items-center gap-0.5 text-xs font-medium text-accent-ink hover:underline"
                          >
                            ดู <ArrowRight className="size-3" aria-hidden />
                          </Link>
                        )}
                      </td>
                    )}
                    <td className="border-b border-line px-3 py-2">
                      <span className="flex flex-wrap gap-1">
                        {s.errors?.length > 0 && (
                          <Badge tone="crit" size="xs" icon={OctagonX}>
                            {s.errors.length} ผิดพลาด
                          </Badge>
                        )}
                        {s.warnings?.length > 0 && (
                          <Badge tone="warn" size="xs" icon={TriangleAlert}>
                            {s.warnings.length} คำเตือน
                          </Badge>
                        )}
                        {!s.errors?.length && !s.warnings?.length && <span className="text-xs text-subtle">–</span>}
                      </span>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={dryRun ? 7 : 8} className="max-w-0 border-b border-line p-0">
                        <SheetDetail s={s} dryRun={dryRun} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {!sheets.length && <p className="py-8 text-center text-sm text-muted">ไม่พบชีตที่นำเข้าได้</p>}
      </div>
    </div>
  )
}
