import { Link } from 'react-router-dom'
import { ArrowLeft, Sparkles } from 'lucide-react'
import { Card } from '../components/ui/ui'
import { useFilters } from '../lib/filters'

export default function ComingSoon({ icon: Icon = Sparkles, title, plan, badge = 'เร็วๆ นี้', backTo = '/', backLabel = 'กลับหน้าหลัก' }) {
  const { globalSearch } = useFilters()
  return (
    <Card className="relative overflow-hidden">
      <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-accent/10 blur-3xl" aria-hidden />
      <div className="relative flex flex-col items-center px-6 py-20 text-center">
        <span className="mb-5 flex size-16 items-center justify-center rounded-2xl border border-accent/30 bg-accent-soft text-accent-ink">
          <Icon className="size-8" aria-hidden />
        </span>
        <span className="mb-3 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-ink">{badge}</span>
        <h2 className="text-xl font-bold text-fg">{title}</h2>
        <p className="mt-2 max-w-lg text-sm text-muted">{plan}</p>
        <Link
          to={{ pathname: backTo, search: globalSearch }}
          className="mt-6 inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-sm font-medium text-fg hover:bg-surface-3"
        >
          <ArrowLeft className="size-4" aria-hidden /> {backLabel}
        </Link>
      </div>
    </Card>
  )
}
