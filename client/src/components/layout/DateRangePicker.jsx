import { useState } from 'react'
import { CalendarDays, Check, ChevronDown } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { datePresets } from '../../lib/dates'
import { useFilters } from '../../lib/filters'
import { fmtRange } from '../../lib/format'
import { Popover } from '../ui/overlay'
import { Button, cx, inputCls } from '../ui/ui'

function CustomRange({ from, to, onApply }) {
  const [a, setA] = useState(from)
  const [b, setB] = useState(to)
  const valid = a && b && a <= b
  return (
    <form
      className="border-t border-line p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) onApply(a, b)
      }}
    >
      <p className="mb-2 text-xs font-semibold text-muted">กำหนดช่วงวันที่เอง</p>
      <div className="flex items-center gap-2">
        <label className="flex-1">
          <span className="sr-only">ตั้งแต่วันที่</span>
          <input type="date" value={a} max={b || undefined} onChange={(e) => setA(e.target.value)} className={cx(inputCls, 'h-8 w-full px-2 text-xs tabular-nums')} />
        </label>
        <span className="text-xs text-muted">ถึง</span>
        <label className="flex-1">
          <span className="sr-only">ถึงวันที่</span>
          <input type="date" value={b} min={a || undefined} onChange={(e) => setB(e.target.value)} className={cx(inputCls, 'h-8 w-full px-2 text-xs tabular-nums')} />
        </label>
      </div>
      {a && b && a > b && <p className="mt-1.5 text-xs text-crit-ink">วันเริ่มต้นต้องไม่เกินวันสิ้นสุด</p>}
      <Button type="submit" variant="primary" size="sm" className="mt-2.5 w-full" disabled={!valid}>
        ใช้ช่วงวันที่นี้
      </Button>
    </form>
  )
}

export default function DateRangePicker() {
  const { latestDate } = useAuth()
  const { from, to, setFilters } = useFilters()
  const presets = datePresets(latestDate)
  const activeKey = presets.find((p) => p.from === from && p.to === to)?.key

  const apply = (a, b, close) => {
    setFilters({ from: a, to: b })
    close()
  }

  return (
    <Popover
      align="end"
      label="เลือกช่วงวันที่"
      panelClassName="w-[300px]"
      trigger={({ props, open }) => (
        <button
          type="button"
          {...props}
          className={cx(
            'flex h-10 items-center gap-2 rounded-xl border bg-surface-2 pr-2.5 pl-3 text-sm transition hover:border-line-strong',
            open ? 'border-accent' : 'border-line',
          )}
        >
          <CalendarDays className="size-4 text-muted" aria-hidden />
          <span className="hidden text-muted xl:inline">วันที่ตรวจสอบ</span>
          <span className="font-semibold whitespace-nowrap text-fg">{fmtRange(from, to)}</span>
          <ChevronDown className={cx('size-4 text-muted transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      )}
    >
      {({ close }) => (
        <div>
          <ul className="p-1.5" role="listbox" aria-label="ช่วงวันที่สำเร็จรูป">
            {presets.map((p) => {
              const active = p.key === activeKey
              return (
                <li key={p.key}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => apply(p.from, p.to, close)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-surface-3"
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {active && <Check className="size-4 text-accent-ink" strokeWidth={3} aria-hidden />}
                    </span>
                    <span className={cx('flex-1', active ? 'font-semibold text-fg' : 'text-fg')}>{p.label}</span>
                    <span className="text-xs whitespace-nowrap text-muted">{fmtRange(p.from, p.to)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          <CustomRange key={`${from}-${to}`} from={from} to={to} onApply={(a, b) => apply(a, b, close)} />
        </div>
      )}
    </Popover>
  )
}
