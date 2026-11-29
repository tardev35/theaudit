import { Suspense } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, BookUser, Bot, ChevronRight, Upload, Wallet } from 'lucide-react'
import { LoadingBlock, cx } from '../../components/ui/ui'
import { useAuth } from '../../lib/auth'
import { useFilters } from '../../lib/filters'

const TABS = [
  { path: 'deposit', th: 'ฝาก', en: 'Deposit', icon: ArrowDownToLine },
  { path: 'withdraw', th: 'ถอน', en: 'Withdrawal', icon: ArrowUpFromLine },
  { path: 'register', th: 'ทะเบียนบัญชี', en: 'Register', icon: BookUser },
  { path: 'import', th: 'นำเข้าข้อมูล', en: 'Import', icon: Upload, role: 'write' },
  { path: 'engine', th: 'ตรวจอัตโนมัติ', en: 'Audit Engine', icon: Bot },
]

/** /truewallet/front/* — tab bar (route links, keeps brand/from/to) above the active tab. */
export default function FrontLayout() {
  const { can } = useAuth()
  const { globalSearch } = useFilters()
  const tabs = TABS.filter((t) => !t.role || can.write)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b border-line">
        <nav aria-label="เมนูบัญชี TrueWallet หน้าบ้าน" className="-mb-px flex max-w-full items-center gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon
            return (
              <NavLink
                key={t.path}
                to={{ pathname: `/truewallet/front/${t.path}`, search: globalSearch }}
                className={({ isActive }) =>
                  cx(
                    'group inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition',
                    isActive ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={cx('size-4', isActive && 'text-accent-ink')} aria-hidden />
                    {t.th}
                    <span className="hidden text-[11px] font-normal text-subtle md:inline">{t.en}</span>
                  </>
                )}
              </NavLink>
            )
          })}
        </nav>
        <p className="hidden items-center gap-1 pb-2.5 text-xs text-muted sm:flex">
          <Wallet className="size-3.5" aria-hidden />
          <Link to={{ pathname: '/truewallet', search: globalSearch }} className="hover:text-fg hover:underline">
            ฝ่าย TrueWallet
          </Link>
          <ChevronRight className="size-3.5 text-subtle" aria-hidden />
          <span className="text-fg">บัญชีหน้าบ้าน</span>
        </p>
      </div>
      <Suspense fallback={<LoadingBlock />}>
        <Outlet />
      </Suspense>
    </div>
  )
}
