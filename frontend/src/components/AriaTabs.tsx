import { useQuery } from '@tanstack/react-query'
import { MessageSquare, ShieldCheck, Workflow } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { get } from '../lib/api'
import { cn } from '../lib/utils'

/** Chat · Agent Mode · Activity — the three parts of Raichu in one place. */
export function AriaTabs({ className }: { className?: string }) {
  const status = useQuery<any>({ queryKey: ['aria-status'], queryFn: () => get('/api/aria/status/') })
  const pending = status.data?.pending_approvals ?? 0
  const tabs = [
    { to: '/aria', label: 'Chat', icon: <MessageSquare className="h-3.5 w-3.5" /> },
    { to: '/agent', label: 'Agent Mode', icon: <Workflow className="h-3.5 w-3.5" /> },
    { to: '/approvals', label: 'Approvals & activity', short: 'Activity', icon: <ShieldCheck className="h-3.5 w-3.5" />, badge: pending },
  ]
  return (
    <div className={cn('inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-line/70 bg-surface/60 p-1', className)}>
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to}
          className={({ isActive }) => cn('flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition', isActive ? 'bg-elevated text-fg shadow-sm ring-1 ring-line' : 'text-muted hover:text-fg')}>
          {t.icon}
          <span className="sm:hidden">{t.short ?? t.label}</span><span className="hidden sm:inline">{t.label}</span>
          {!!t.badge && <span className="rounded-full bg-warn px-1.5 text-[10px] font-bold text-slate-950">{t.badge}</span>}
        </NavLink>
      ))}
    </div>
  )
}
