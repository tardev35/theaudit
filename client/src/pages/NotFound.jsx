import { Link } from 'react-router-dom'
import { Compass, Lock } from 'lucide-react'
import { Card, EmptyState } from '../components/ui/ui'

export default function NotFound({ forbidden }) {
  return (
    <Card>
      <EmptyState
        icon={forbidden ? Lock : Compass}
        title={forbidden ? 'คุณไม่มีสิทธิ์เข้าถึงหน้านี้' : 'ไม่พบหน้าที่ต้องการ'}
        description={forbidden ? 'หน้านี้สำหรับผู้ใช้ที่มีสิทธิ์สูงกว่า กรุณาติดต่อผู้ดูแลระบบ' : 'ลิงก์อาจไม่ถูกต้องหรือหน้านี้ถูกย้ายแล้ว'}
        action={
          <Link to="/" className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:brightness-110">
            กลับหน้าหลัก
          </Link>
        }
      />
    </Card>
  )
}
