import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CornerDownLeft, FileText, Folder, Plus, Search, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { get } from '../lib/api'
import { useDebounced } from '../lib/hooks'
import { cn } from '../lib/utils'

type Item = { id: string; title: string; subtitle?: string; icon: ReactNode; run: () => void; group: string }

export function CommandPalette({ open, onClose, nav, onCreate }: { open: boolean; onClose: () => void; nav: { to: string; label: string; icon: ReactNode }[]; onCreate: () => void }) {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const dq = useDebounced(q, 200)
  const search = useQuery({ queryKey: ['search', dq], queryFn: () => get(`/api/search/?q=${encodeURIComponent(dq)}`), enabled: open && dq.trim().length >= 2 })

  useEffect(() => { if (open) { setQ(''); setIdx(0); setTimeout(() => input.current?.focus(), 10) } }, [open])

  const items: Item[] = useMemo(() => {
    const go = (to: string) => () => { onClose(); navigate(to) }
    const list: Item[] = []
    const ql = q.trim().toLowerCase()
    if (q.trim()) list.push({ id: 'ask', group: 'Raichu', title: `Ask Raichu: “${q.trim()}”`, icon: <Sparkles className="h-4 w-4" />, run: () => { onClose(); navigate('/aria', { state: { prompt: q.trim() } }) } })
    for (const r of search.data?.results ?? []) {
      list.push({ id: `${r.type}-${r.id}`, group: 'Results', title: r.title, subtitle: `${r.type} · ${r.subtitle ?? ''}`, icon: r.type === 'note' ? <FileText className="h-4 w-4" /> : <Folder className="h-4 w-4" />, run: go(r.link) })
    }
    list.push({ id: 'create', group: 'Actions', title: 'Quick create…', icon: <Plus className="h-4 w-4" />, run: onCreate })
    for (const n of nav) if (!ql || n.label.toLowerCase().includes(ql)) list.push({ id: n.to, group: 'Navigate', title: n.label, icon: <span className="[&>svg]:h-4 [&>svg]:w-4">{n.icon}</span>, run: go(n.to) })
    return list
  }, [q, search.data, nav, navigate, onClose, onCreate])

  useEffect(() => setIdx(0), [q, search.data])
  if (!open) return null

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(items.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); items[idx]?.run() }
    else if (e.key === 'Escape') onClose()
  }

  let lastGroup = ''
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/50 px-3 pt-[12vh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="glass w-full max-w-xl animate-fade-in overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line/60 px-4">
          <Search className="h-4 w-4 text-faint" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Search tasks, notes, projects… or ask Raichu"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
          <span className="kbd">Esc</span>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-1.5">
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null
            lastGroup = it.group
            return (
              <div key={it.id}>
                {header && <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-widest text-faint">{header}</div>}
                <button onMouseEnter={() => setIdx(i)} onClick={it.run}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm', i === idx ? 'bg-accent/10 text-fg' : 'text-muted')}>
                  <span className={cn(i === idx ? 'text-accent' : 'text-faint')}>{it.icon}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate">{it.title}</span>{it.subtitle && <span className="block truncate text-[11px] capitalize text-faint">{it.subtitle}</span>}</span>
                  {i === idx ? <CornerDownLeft className="h-3.5 w-3.5 text-faint" /> : <ArrowRight className="h-3.5 w-3.5 opacity-0" />}
                </button>
              </div>
            )
          })}
          {search.isFetching && <div className="px-3 py-2 text-xs text-faint">Searching…</div>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
