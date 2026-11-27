import { NavLink, useLocation } from 'react-router-dom'
import { X } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { useFilters } from '../../lib/filters'
import { cx } from '../ui/ui'
import { NAV_GROUPS } from './nav'

function Logo() {
  return (
    <div className="flex items-center gap-3 px-2">
      <span className="brand-mark flex size-11 shrink-0 items-center justify-center rounded-2xl shadow-[0_10px_24px_-12px_#6d4aff]">
        <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
          <path d="M16 3.5 26.5 9.5v13L16 28.5 5.5 22.5v-13z" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.6" />
          <path d="M11 21v-5M16 21v-9M21 21v-6" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </span>
      <div className="min-w-0 leading-tight">
        <p className="text-[17px] font-bold tracking-tight text-fg">Central Audit Platform</p>
        <p className="truncate text-xs text-muted">ระบบตรวจสอบกลางองค์กร</p>
      </div>
    </div>
  )
}

/**
 * One sidebar link. A parent with `children` is fully highlighted only on its
 * own page and gets a soft highlight while one of its children is open.
 */
function NavItem({ item, search, count, onNavigate, child, childActive }) {
  const Icon = item.icon
  return (
    <NavLink
      to={{ pathname: item.path, search }}
      end={item.path === '/' || !!item.children}
      onClick={onNavigate}
      className={({ isActive }) =>
        cx(
          'group flex items-center rounded-xl transition outline-offset-[-2px]',
          child ? 'gap-2.5 px-2.5 py-1.5' : 'gap-3 px-3 py-2',
          isActive ? 'nav-active text-white' : childActive ? 'bg-accent-soft text-fg' : 'text-fg hover:bg-surface-3',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={cx(
              'shrink-0',
              child ? 'size-4' : 'size-[18px]',
              isActive ? 'text-white' : childActive ? 'text-accent-ink' : 'text-muted group-hover:text-fg',
            )}
            aria-hidden
          />
          <span className="min-w-0 flex-1 leading-tight">
            <span className={cx('block truncate font-medium', child ? 'text-[13px]' : 'text-[14px]', childActive && !isActive && 'font-semibold')}>{item.th}</span>
            <span className={cx('block truncate', child ? 'text-[10.5px]' : 'text-[11px]', isActive ? 'text-white/75' : 'text-subtle')}>{item.en}</span>
          </span>
          {item.tag && (
            <span className={cx('rounded-md px-1.5 py-0.5 text-[10px] leading-none font-semibold', isActive ? 'bg-white/20 text-white' : 'bg-accent text-white')}>
              {item.tag}
            </span>
          )}
          {count > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-crit px-1.5 text-[11px] leading-none font-semibold text-white tabular-nums" aria-label={`${count} รายการเปิดอยู่`}>
              {count > 999 ? '999+' : count}
            </span>
          )}
        </>
      )}
    </NavLink>
  )
}

function NavGroupItem({ item, search, count, onNavigate }) {
  const { pathname } = useLocation()
  if (!item.children?.length) return <NavItem item={item} search={search} count={count} onNavigate={onNavigate} />
  const childActive = pathname.startsWith(item.path + '/')
  return (
    <div>
      <NavItem item={item} search={search} count={count} onNavigate={onNavigate} childActive={childActive} />
      <ul className="mt-1 ml-[21px] flex flex-col gap-0.5 border-l border-line pl-2" aria-label={`เมนูย่อย ${item.th}`}>
        {item.children.map((c) => (
          <li key={c.path}>
            <NavItem item={c} search={search} onNavigate={onNavigate} child />
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Sidebar({ open, onClose }) {
  const { can, openCases } = useAuth()
  const { globalSearch } = useFilters()

  const groups = NAV_GROUPS.map((g) =>
    g.filter((item) => !item.role || (item.role === 'admin' ? can.admin : can.write)),
  ).filter((g) => g.length)

  const body = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-3 pt-5 pb-5">
        <Logo />
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg lg:hidden" aria-label="ปิดเมนู">
          <X className="size-5" />
        </button>
      </div>
      <nav aria-label="เมนูหลัก" className="flex-1 overflow-y-auto px-3 pb-6">
        {groups.map((g, i) => (
          <div key={i} className={cx('flex flex-col gap-1', i > 0 && 'mt-3 border-t border-line pt-3')}>
            {g.map((item) => (
              <NavGroupItem
                key={item.path}
                item={item}
                search={globalSearch}
                count={item.count === 'openCases' ? openCases : 0}
                onNavigate={onClose}
              />
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t border-line px-5 py-3 text-[11px] text-subtle">v0.1 · Central Audit</div>
    </div>
  )

  return (
    <>
      {/* desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-sidebar lg:block">{body}</aside>
      {/* mobile / tablet off-canvas */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-[var(--overlay)]" onClick={onClose} aria-hidden />
          <aside className="animate-slide-in-left relative h-full w-[280px] max-w-[85vw] border-r border-line bg-sidebar shadow-pop">{body}</aside>
        </div>
      )}
    </>
  )
}
