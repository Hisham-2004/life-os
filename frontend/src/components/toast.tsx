import { CheckCircle2, Info, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'

type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string; action?: { label: string; run: () => void } }
let listeners: ((t: Toast[]) => void)[] = []
let items: Toast[] = []
let seq = 0

function push(kind: Toast['kind'], text: string, action?: Toast['action']) {
  const t = { id: ++seq, kind, text, action }
  items = [...items.slice(-3), t]
  listeners.forEach((l) => l(items))
  setTimeout(() => { items = items.filter((x) => x.id !== t.id); listeners.forEach((l) => l(items)) }, kind === 'error' ? 6000 : 3500)
}

export const toast = {
  success: (t: string, action?: Toast['action']) => push('success', t, action),
  error: (t: string) => push('error', t),
  info: (t: string, action?: Toast['action']) => push('info', t, action),
}

export function Toaster() {
  const [list, setList] = useState<Toast[]>([])
  useEffect(() => { listeners.push(setList); return () => { listeners = listeners.filter((l) => l !== setList) } }, [])
  return (
    <div className="pointer-events-none fixed bottom-[calc(84px+env(safe-area-inset-bottom))] left-3 right-3 z-[100] flex flex-col items-end gap-2 sm:left-auto md:bottom-6 sm:right-6" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="glass pointer-events-auto flex max-w-sm animate-slide-in items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm shadow-card">
          {t.kind === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : t.kind === 'error' ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />}
          <span className="flex-1">{t.text}</span>
          {t.action && <button className="text-xs font-semibold text-accent hover:underline" onClick={t.action.run}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  )
}
