import { Check, ChevronDown, Tag } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { useFilters } from '../../lib/filters'
import { Popover } from '../ui/overlay'
import { cx } from '../ui/ui'

export default function BrandSelector() {
  const { brands } = useAuth()
  const { brand, setFilters } = useFilters()
  const current = brands.find((b) => b.code === brand)

  const pick = (code, close) => {
    setFilters({ brand: code || null })
    close()
  }

  return (
    <Popover
      align="end"
      label="เลือกแบรนด์"
      panelClassName="w-[min(380px,calc(100vw-2rem))] p-3"
      trigger={({ props, open }) => (
        <button
          type="button"
          {...props}
          className={cx(
            'flex h-10 items-center gap-2 rounded-xl border bg-surface-2 pr-2.5 pl-3 text-sm transition hover:border-line-strong',
            open ? 'border-accent' : 'border-line',
          )}
        >
          <Tag className="size-4 text-muted" aria-hidden />
          <span className="hidden text-muted sm:inline">แบรนด์</span>
          <span className={cx('max-w-[9rem] truncate font-semibold', brand ? 'text-accent-ink' : 'text-fg')}>
            {brand ? `${brand}${current?.name && current.name !== brand ? ' · ' + current.name : ''}` : 'ทุกแบรนด์'}
          </span>
          <ChevronDown className={cx('size-4 text-muted transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      )}
    >
      {({ close }) => (
        <div>
          <div className="mb-2 flex items-center justify-between px-1">
            <p className="text-xs font-semibold tracking-wide text-muted">เลือกแบรนด์</p>
            <p className="text-[11px] text-subtle">{brands.length} แบรนด์</p>
          </div>
          <button
            type="button"
            onClick={() => pick('', close)}
            className={cx(
              'mb-2 flex w-full items-center justify-between rounded-xl border px-3 py-2 text-sm font-semibold transition',
              !brand ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface-2 text-fg hover:border-line-strong',
            )}
          >
            ทุกแบรนด์
            {!brand && <Check className="size-4" strokeWidth={3} aria-hidden />}
          </button>
          <div className="grid grid-cols-4 gap-1.5">
            {brands.map((b) => {
              const active = b.code === brand
              return (
                <button
                  key={b.code}
                  type="button"
                  onClick={() => pick(b.code, close)}
                  title={b.name || b.code}
                  aria-pressed={active}
                  className={cx(
                    'relative flex flex-col items-center justify-center rounded-xl border px-1 py-2 transition',
                    active ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2 hover:border-line-strong hover:bg-surface-3',
                  )}
                >
                  <span className={cx('text-sm font-bold tracking-wide', active ? 'text-accent-ink' : 'text-fg')}>{b.code}</span>
                  <span className="w-full truncate text-center text-[10px] text-muted">{b.name && b.name !== b.code ? b.name : ' '}</span>
                  {active && <Check className="absolute top-1 right-1 size-3 text-accent-ink" strokeWidth={3} aria-hidden />}
                </button>
              )
            })}
          </div>
          {!brands.length && <p className="px-1 py-4 text-center text-sm text-muted">ยังไม่มีแบรนด์ในระบบ</p>}
        </div>
      )}
    </Popover>
  )
}
