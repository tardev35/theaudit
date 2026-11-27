import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChartColumn,
  FolderArchive,
  History,
  House,
  Layers,
  Megaphone,
  Settings,
  TriangleAlert,
  Upload,
  Users,
} from 'lucide-react'

/**
 * Sidebar + page titles. `role`: 'write' (auditor+) or 'admin' hides the item
 * for lower roles. `count: 'openCases'` shows the red badge from /api/meta.
 */
export const NAV_GROUPS = [
  [
    { path: '/', th: 'หน้าหลัก', en: 'Dashboard', icon: House, title: 'ภาพรวมการตรวจสอบองค์กร', subtitle: 'Central Audit Dashboard' },
    { path: '/deposit', th: 'ฝ่ายฝาก', en: 'Deposit Audit', icon: ArrowDownToLine, title: 'ฝ่ายฝาก · ตรวจสอบรายการฝาก', subtitle: 'Deposit Audit' },
    { path: '/withdraw', th: 'ฝ่ายถอน', en: 'Withdrawal Audit', icon: ArrowUpFromLine, title: 'ฝ่ายถอน · ตรวจสอบรายการถอน', subtitle: 'Withdrawal Audit' },
    { path: '/marketing', th: 'ฝ่ายการตลาด', en: 'Marketing Audit', icon: Megaphone, tag: 'ใหม่' },
    { path: '/other', th: 'ฝ่ายอื่นๆ', en: 'Other Departments', icon: Layers },
  ],
  [
    { path: '/exceptions', th: 'รายการมีข้อสังเกต', en: 'Exception Center', icon: TriangleAlert },
    { path: '/import', th: 'นำเข้าข้อมูล', en: 'Import', icon: Upload, role: 'write' },
    { path: '/history', th: 'ประวัติการตรวจสอบ', en: 'Audit History', icon: History },
    { path: '/reports', th: 'รายงาน', en: 'Reports', icon: ChartColumn },
    { path: '/evidence', th: 'ศูนย์หลักฐาน', en: 'Evidence Center', icon: FolderArchive },
  ],
  [
    { path: '/users', th: 'บัญชีและสิทธิ์ผู้ใช้งาน', en: 'User & Permission', icon: Users, role: 'admin' },
    { path: '/settings', th: 'ตั้งค่าระบบ', en: 'System Settings', icon: Settings },
  ],
]

export const NAV_ITEMS = NAV_GROUPS.flat()

export function findNav(pathname) {
  if (pathname === '/' || pathname === '') return NAV_ITEMS[0]
  return NAV_ITEMS.find((n) => n.path !== '/' && (pathname === n.path || pathname.startsWith(n.path + '/'))) || null
}
