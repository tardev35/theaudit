import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BookOpen,
  BookUser,
  Bot,
  ChartColumn,
  FolderArchive,
  Headset,
  History,
  House,
  Layers,
  Megaphone,
  Settings,
  Store,
  TriangleAlert,
  Upload,
  Users,
  Wallet,
} from 'lucide-react'

/**
 * Sidebar + page titles. `role`: 'write' (auditor+) or 'admin' hides the item
 * for lower roles. `count: 'openCases'` shows the red badge from /api/meta.
 * `children` are always shown indented under their parent.
 */
export const NAV_GROUPS = [
  [
    { path: '/', th: 'หน้าหลัก', en: 'Dashboard', icon: House, title: 'ภาพรวมการตรวจสอบองค์กร', subtitle: 'Central Audit Dashboard' },
    {
      path: '/truewallet',
      th: 'ฝ่าย TrueWallet',
      en: 'TrueWallet Audit',
      icon: Wallet,
      title: 'ฝ่าย TrueWallet',
      subtitle: 'TrueWallet Audit · บัญชีหน้าบ้าน / หลังบ้าน',
      children: [
        {
          path: '/truewallet/front',
          th: 'บัญชี TrueWallet หน้าบ้าน',
          en: 'Front office',
          icon: Store,
          title: 'บัญชี TrueWallet หน้าบ้าน',
          subtitle: 'Front-office TrueWallet accounts',
        },
        {
          path: '/truewallet/back',
          th: 'บัญชี TrueWallet หลังบ้าน',
          en: 'Back office · chat admins',
          icon: Headset,
          title: 'บัญชี TrueWallet หลังบ้าน',
          subtitle: 'Back-office TrueWallet accounts (chat admins)',
        },
      ],
    },
    { path: '/marketing', th: 'ฝ่ายการตลาด', en: 'Marketing Audit', icon: Megaphone, tag: 'ใหม่' },
    { path: '/other', th: 'ฝ่ายอื่นๆ', en: 'Other Departments', icon: Layers },
  ],
  [
    { path: '/exceptions', th: 'รายการมีข้อสังเกต', en: 'Exception Center', icon: TriangleAlert },
    { path: '/history', th: 'ประวัติการตรวจสอบ', en: 'Audit History', icon: History },
    { path: '/reports', th: 'รายงาน', en: 'Reports', icon: ChartColumn },
    { path: '/evidence', th: 'ศูนย์หลักฐาน', en: 'Evidence Center', icon: FolderArchive },
  ],
  [
    { path: '/manual', th: 'คู่มือใช้งาน', en: 'User guide', icon: BookOpen, title: 'คู่มือใช้งาน', subtitle: 'User guide · วิธีใช้ระบบและการตรวจอัตโนมัติ' },
    { path: '/users', th: 'บัญชีและสิทธิ์ผู้ใช้งาน', en: 'User & Permission', icon: Users, role: 'admin' },
    { path: '/settings', th: 'ตั้งค่าระบบ', en: 'System Settings', icon: Settings },
  ],
]

/** Pages inside a sidebar section that need their own top-bar title. */
const PAGE_META = [
  {
    path: '/truewallet/front/deposit',
    icon: ArrowDownToLine,
    title: 'TrueWallet หน้าบ้าน · ตรวจสอบรายการฝาก',
    subtitle: 'Front-office TrueWallet · Deposit Audit',
  },
  {
    path: '/truewallet/front/withdraw',
    icon: ArrowUpFromLine,
    title: 'TrueWallet หน้าบ้าน · ตรวจสอบรายการถอน',
    subtitle: 'Front-office TrueWallet · Withdrawal Audit',
  },
  {
    path: '/truewallet/front/register',
    icon: BookUser,
    title: 'TrueWallet หน้าบ้าน · ทะเบียนบัญชี',
    subtitle: 'Front-office TrueWallet · Account Register',
  },
  {
    path: '/truewallet/front/import',
    icon: Upload,
    title: 'TrueWallet หน้าบ้าน · นำเข้าข้อมูล',
    subtitle: 'Front-office TrueWallet · Import',
  },
  {
    path: '/truewallet/front/engine',
    icon: Bot,
    title: 'TrueWallet หน้าบ้าน · ตรวจอัตโนมัติ',
    subtitle: 'Front-office TrueWallet · Audit Engine',
  },
]

export const NAV_ITEMS = NAV_GROUPS.flat().flatMap((n) => [n, ...(n.children || [])])

const ALL_PAGES = [...NAV_ITEMS, ...PAGE_META]

/** Most specific (longest path) entry matching `pathname`. */
export function findNav(pathname) {
  if (pathname === '/' || pathname === '') return NAV_ITEMS[0]
  let best = null
  for (const n of ALL_PAGES) {
    if (n.path === '/') continue
    if ((pathname === n.path || pathname.startsWith(n.path + '/')) && (!best || n.path.length > best.path.length)) best = n
  }
  return best
}
