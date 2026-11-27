import { Suspense, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Menu, Moon, Sun } from 'lucide-react'
import { useTheme } from '../../lib/theme'
import { IconButton, LoadingBlock } from '../ui/ui'
import BrandSelector from './BrandSelector'
import DateRangePicker from './DateRangePicker'
import Sidebar from './Sidebar'
import UserMenu from './UserMenu'
import { findNav } from './nav'

function TopBar({ onMenu }) {
  const { pathname } = useLocation()
  const { theme, toggle } = useTheme()
  const nav = findNav(pathname)
  const Icon = nav?.icon
  const title = nav?.title || nav?.th || 'ไม่พบหน้า'
  const subtitle = nav?.subtitle || nav?.en || 'Not found'

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-page/85 backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 lg:px-6">
        <IconButton icon={Menu} label="เปิดเมนู" onClick={onMenu} className="lg:hidden" />
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {Icon && (
            <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-accent-ink sm:flex">
              <Icon className="size-5" aria-hidden />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-lg leading-tight font-bold text-fg sm:text-xl">{title}</h1>
            <p className="truncate text-xs text-muted sm:text-[13px]">{subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BrandSelector />
          <DateRangePicker />
          <IconButton icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'} onClick={toggle} />
          <UserMenu />
        </div>
      </div>
    </header>
  )
}

export default function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <div className="min-h-dvh bg-page">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-[264px]">
        <TopBar onMenu={() => setMenuOpen(true)} />
        <main className="mx-auto w-full max-w-[1680px] min-w-0 flex-1 px-4 py-5 lg:px-6">
          <Suspense fallback={<LoadingBlock />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
