import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Copy, FileText, Hourglass, Info, Save, Wallet, X } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { CASES, CASE_META, DEPT_META, RESULT_META, accountStatusMeta, hasCase } from '../../lib/constants'
import { fmtAmount, fmtBaht, fmtDateTime, isNum, present } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { AccountStatusBadge, BrandTag, CaseBadge, ResultBadge, SlipDupBadge, isDupSlip } from '../ui/badges'
import { Drawer } from '../ui/overlay'
import { Button, TONE, TONE_TEXT, Textarea, cx } from '../ui/ui'
import { mismatch } from './columns'

function Section({ title, icon: Icon, children, className }) {
  return (
    <section className={cx('border-b border-line px-5 py-4', className)}>
      <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wide text-muted">
        {Icon && <Icon className="size-3.5" aria-hidden />}
        {title}
      </h3>
      {children}
    </section>
  )
}

function Row({ label, children }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-fg">{present(children) ? children : <span className="text-subtle">–</span>}</dd>
    </div>
  )
}

function AmountTile({ label, value, flag }) {
  return (
    <div className={cx('rounded-xl border px-3 py-2.5', flag ? 'border-crit/40 bg-crit-soft' : 'border-line bg-surface-2')}>
      <p className="truncate text-[11px] text-muted" title={label}>
        {label}
      </p>
      <p className={cx('mt-0.5 text-lg font-semibold', flag ? 'text-crit-ink' : isNum(value) ? 'text-fg' : 'text-subtle')}>{isNum(value) ? fmtAmount(value) : '–'}</p>
    </div>
  )
}

function CaseEditor({ txn, onSaved }) {
  const { can, refreshMeta } = useAuth()
  const toast = useToast()
  const [status, setStatus] = useState(txn.case_status || 'open')
  const [note, setNote] = useState(txn.case_note || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setStatus(txn.case_status || 'open')
    setNote(txn.case_note || '')
    setError('')
  }, [txn.id, txn.case_status, txn.case_note])

  const dirty = status !== (txn.case_status || 'open') || note !== (txn.case_note || '')

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const updated = await api(`/transactions/${txn.id}`, { method: 'PATCH', body: { case_status: status, case_note: note } })
      toast.success(`บันทึกสถานะเคส #${txn.id} แล้ว`)
      onSaved?.(updated || { ...txn, case_status: status, case_note: note })
      refreshMeta()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const meta = (
    <p className="mt-2 text-xs text-muted">
      {txn.case_by || txn.case_at ? (
        <>
          อัปเดตล่าสุดโดย <span className="font-medium text-fg">{txn.case_by || '–'}</span>
          {txn.case_at && <> · {fmtDateTime(txn.case_at)}</>}
        </>
      ) : (
        'ยังไม่มีการอัปเดตเคสนี้'
      )}
    </p>
  )

  if (!can.write) {
    return (
      <div>
        <div className="flex items-center gap-2">
          <CaseBadge status={txn.case_status} size="sm" />
        </div>
        {txn.case_note && <p className="mt-2 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm whitespace-pre-wrap text-fg">{txn.case_note}</p>}
        {meta}
        <p className="mt-2 text-xs text-subtle">สิทธิ์ผู้ชมไม่สามารถแก้ไขสถานะเคสได้</p>
      </div>
    )
  }

  return (
    <div>
      <div role="radiogroup" aria-label="สถานะเคส" className="grid grid-cols-3 gap-2">
        {CASES.map((c) => {
          const m = CASE_META[c]
          const Icon = m.icon
          const active = status === c
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setStatus(c)}
              className={cx(
                'flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-sm font-medium transition',
                active ? TONE[m.tone] + ' ring-1 ring-current/30' : 'border-line bg-surface-2 text-muted hover:text-fg',
              )}
            >
              <Icon className="size-4" aria-hidden />
              {m.th}
            </button>
          )
        })}
      </div>
      <label className="mt-3 block">
        <span className="mb-1.5 block text-[13px] font-medium text-fg">บันทึกของผู้ตรวจ</span>
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ตรวจสลิปแล้ว ยอดถูกต้อง / ส่งต่อฝ่ายการเงิน" />
      </label>
      {error && <p className="mt-2 rounded-lg bg-crit-soft px-3 py-2 text-sm text-crit-ink">{error}</p>}
      <div className="mt-3 flex items-center justify-between gap-3">
        {meta}
        <Button variant="primary" icon={Save} onClick={save} loading={busy} disabled={!dirty}>
          บันทึกเคส
        </Button>
      </div>
    </div>
  )
}

/**
 * Right-side detail drawer for one transaction.
 * `rows` + `onNavigate` enable previous / next through the current list.
 */
export default function TxnDrawer({ txn, rows, onNavigate, onClose, onUpdated }) {
  const [fresh, setFresh] = useState(null)

  useEffect(() => {
    if (!txn?.id) return undefined
    setFresh(null)
    const ctrl = new AbortController()
    api(`/transactions/${txn.id}`, { signal: ctrl.signal })
      .then((d) => d && setFresh(d))
      .catch(() => {})
    return () => ctrl.abort()
  }, [txn?.id])

  const t = fresh && fresh.id === txn?.id ? fresh : txn
  const index = rows && t ? rows.findIndex((r) => r.id === t.id) : -1
  const prev = index > 0 ? rows[index - 1] : null
  const next = index >= 0 && index < rows.length - 1 ? rows[index + 1] : null

  const handleSaved = (updated) => {
    setFresh(updated)
    onUpdated?.(updated)
  }

  const r = RESULT_META[t?.result]
  const extra = t?.extra && typeof t.extra === 'object' ? Object.entries(t.extra).filter(([, v]) => present(v)) : []
  const acct = accountStatusMeta(t?.account_status)

  return (
    <Drawer open={!!txn} onClose={onClose} label="รายละเอียดรายการ">
      {t && (
        <>
          <header className="flex items-start gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <ResultBadge result={t.result} label={t.result_label} />
                <SlipDupBadge txn={t} size="sm" />
                <BrandTag code={t.brand} />
                <span className="text-xs text-muted">#{t.id}</span>
              </div>
              <h2 className="mt-2 truncate text-lg font-bold text-fg">
                {t.txn_type || 'รายการ'} {isNum(t.amount) ? fmtBaht(t.amount) : ''}
              </h2>
              <p className="text-[13px] text-muted">
                {DEPT_META[t.department]?.th || t.department} · {fmtDateTime(t.txn_at)}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {rows && (
                <>
                  <button type="button" disabled={!prev} onClick={() => onNavigate?.(prev)} className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-30" aria-label="รายการก่อนหน้า" title="รายการก่อนหน้า">
                    <ChevronUp className="size-4" />
                  </button>
                  <button type="button" disabled={!next} onClick={() => onNavigate?.(next)} className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-30" aria-label="รายการถัดไป" title="รายการถัดไป">
                    <ChevronDown className="size-4" />
                  </button>
                </>
              )}
              <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label="ปิด">
                <X className="size-4" />
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto">
            <section className="border-b border-line px-5 py-4">
              <div className={cx('rounded-xl border px-4 py-3', r ? TONE[r.tone] : TONE.neutral)}>
                <p className="flex items-center gap-1.5 text-xs font-semibold">
                  {r && <r.icon className="size-3.5" aria-hidden />}
                  {t.result} · {r?.th}
                  {t.result_label && t.result_label !== t.result && t.result_label !== r?.th && <span className="font-normal opacity-80">(ป้ายในชีต: {t.result_label})</span>}
                </p>
                {t.result === 'PENDING' && (
                  <p className="mt-1 text-xs">ตรวจ PEDPRO + สลิป Telegram แล้ว — รอเทียบคลิป Statement ตอนปิดกะ จึงยังไม่มีผลตรวจสุดท้าย</p>
                )}
                <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap text-fg">{t.detail || 'ไม่มีคำอธิบายจากผู้ตรวจ'}</p>
              </div>
              {isDupSlip(t) && (
                <div role="note" className={cx('mt-3 flex items-start gap-2.5 rounded-xl border px-4 py-3', TONE.crit)}>
                  <Copy className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold">สลิปซ้ำ ×{t.slip_ref_count}</p>
                    <p className="mt-0.5 text-fg">
                      สลิปใบเดียวถูกใช้กับหลายรายการ — อาจเป็นสลิปปลอม · เลขอ้างอิง <span className="font-semibold break-all">{t.slip_ref}</span> ถูกใช้กับ{' '}
                      {t.slip_ref_count} รายการ
                    </p>
                  </div>
                </div>
              )}
            </section>

            <Section title="ยอดเงิน" icon={Wallet}>
              <div className="grid grid-cols-3 gap-2">
                <AmountTile label="ยอดระบบ" value={t.system_amount} />
                <AmountTile label="ยอดในสลิป Telegram" value={t.slip_amount} flag={mismatch(t.system_amount, t.slip_amount)} />
                <AmountTile label="ยอดในคลิป" value={t.clip_amount} flag={mismatch(t.system_amount, t.clip_amount)} />
              </div>
              {(mismatch(t.system_amount, t.clip_amount) || mismatch(t.system_amount, t.slip_amount)) && (
                <p className="mt-2 text-xs text-crit-ink">ยอดไม่ตรงกับยอดระบบ — กรุณาตรวจสอบหลักฐาน</p>
              )}
            </Section>

            <Section title="ข้อมูลรายการ" icon={FileText}>
              <dl>
                <Row label="วันเวลาระบบ">{fmtDateTime(t.txn_at)}</Row>
                <Row label="แบรนด์">{t.brand}</Row>
                <Row label="ฝ่าย">{DEPT_META[t.department]?.th || t.department}</Row>
                <Row label="ประเภท">{t.txn_type}</Row>
                <Row label="Username">{t.username}</Row>
                <Row label="ชื่อลูกค้า / ผู้รับ">{t.customer_name}</Row>
                <Row label="ช่องทาง / คิว">{t.channel}</Row>
                <Row label="เวลาสลิป / บัญชีผู้โอน">{t.slip_info}</Row>
                <Row label="เลขอ้างอิงสลิป">
                  {t.slip_ref && (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="break-all">{t.slip_ref}</span>
                      <SlipDupBadge txn={t} />
                    </span>
                  )}
                </Row>
              </dl>
            </Section>

            <Section title="บัญชีที่ใช้" icon={Wallet}>
              <dl>
                <Row label="รหัสบัญชี">{t.account_code}</Row>
                <Row label="บัญชี TrueMoney">{t.wallet_account}</Row>
                <Row label="สถานะใน Master Mapping">
                  {t.account_code ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <AccountStatusBadge status={t.account_status} size="sm" />
                      <span className={cx('text-xs', TONE_TEXT[acct.tone])}>{acct.hint}</span>
                    </span>
                  ) : (
                    <span className="text-muted">ไม่ระบุรหัสบัญชี</span>
                  )}
                </Row>
              </dl>
            </Section>

            {extra.length > 0 && (
              <Section title="ข้อมูลเพิ่มเติมจากชีต" icon={Info}>
                <dl>
                  {extra.map(([k, v]) => (
                    <Row key={k} label={k}>
                      {String(v)}
                    </Row>
                  ))}
                </dl>
              </Section>
            )}

            {hasCase(t.result) && (
              <Section title="การติดตามเคส">
                <CaseEditor txn={t} onSaved={handleSaved} />
              </Section>
            )}
            {t.result === 'PENDING' && (
              <Section title="การติดตามเคส">
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Hourglass className={cx('size-4 shrink-0', TONE_TEXT.pending)} aria-hidden />
                  รอผลตรวจคลิป — ยังไม่มีเคส
                </p>
              </Section>
            )}

            <section className="px-5 py-4 text-xs text-subtle">
              รหัสรายการ #{t.id}
              {t.batch_id ? ` · รอบนำเข้า #${t.batch_id}` : ''}
              {t.source_key ? ` · ${t.source_key}` : ''}
            </section>
          </div>
        </>
      )}
    </Drawer>
  )
}
