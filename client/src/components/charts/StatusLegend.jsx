import { RESULT_META } from '../../lib/constants'
import { cx } from '../ui/ui'
import { STATUS_SERIES } from './chartTheme'

/** Legend for status series: swatch mirrors the mark (rect), text in text tokens. */
export default function StatusLegend({ className, compact }) {
  return (
    <ul className={cx('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted', className)} aria-label="คำอธิบายสี">
      {STATUS_SERIES.map((s) => {
        const Icon = RESULT_META[s.result].icon
        return (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
            {!compact && <Icon className="size-3.5" aria-hidden />}
            <span>
              <span className="font-semibold text-fg">{s.result}</span>
              {!compact && <span> {s.label}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
