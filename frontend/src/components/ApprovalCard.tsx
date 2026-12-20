import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ShieldAlert, X } from 'lucide-react'
import { useState } from 'react'
import { get, post } from '../lib/api'
import { useInvalidate } from '../lib/hooks'
import type { Approval } from '../lib/types'
import { ago, cn } from '../lib/utils'
import { toast } from './toast'
import { Button } from './ui'

export function ApprovalCard({ id, initial, compact, onDecided }: { id: number; initial?: Approval; compact?: boolean; onDecided?: (a: Approval) => void }) {
  const q = useQuery<Approval>({ queryKey: ['approval', id], queryFn: () => get(`/api/approvals/${id}/`), initialData: initial })
  const [busy, setBusy] = useState<'' | 'approve' | 'reject'>('')
  const invalidate = useInvalidate()
  const qc = useQueryClient()
  const a = q.data
  if (!a) return null
  const decide = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'reject')
    try {
      const r = await post<Approval>(`/api/approvals/${id}/${approve ? 'approve' : 'reject'}/`)
      qc.setQueryData(['approval', id], r)
      invalidate('approvals', 'tasks', 'events', 'notes', 'agent-jobs', 'actions', 'memories')
      qc.invalidateQueries({ queryKey: ['aria-status'] })
      if (r.status === 'failed') toast.error(`Approved but failed: ${r.result?.error ?? 'unknown error'}`)
      else toast.success(approve ? 'Approved and executed' : 'Rejected')
      onDecided?.(r)
    } catch (e: any) { toast.error(e.message) } finally { setBusy('') }
  }
  const pending = a.status === 'pending'
  return (
    <div className={cn('rounded-xl border p-3 text-sm', pending ? 'border-warn/40 bg-warn/[.06]' : 'border-line/60 bg-elevated/40')}>
      <div className="flex items-start gap-2.5">
        <ShieldAlert className={cn('mt-0.5 h-4 w-4 shrink-0', pending ? 'text-warn' : 'text-faint')} />
        <div className="min-w-0 flex-1">
          <div className="font-medium">{a.summary}</div>
          {!compact && a.kind === 'tool' && a.tool_name === 'send_email' && (
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-bg/60 p-2 font-sans text-xs text-muted">To: {a.tool_input.to}{a.tool_input.cc ? `\nCc: ${a.tool_input.cc}` : ''}{`\nSubject: ${a.tool_input.subject}\n\n${a.tool_input.body}`}</pre>
          )}
          {!compact && a.kind === 'tool' && a.tool_name !== 'send_email' && (
            <div className="mt-1 font-mono text-[11px] text-faint">{a.tool_name}({Object.entries(a.tool_input ?? {}).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ').slice(0, 240)})</div>
          )}
          <div className="mt-1 text-[11px] text-faint">
            {pending ? 'Waiting for your approval · ' : `${a.status} · `}{ago(a.decided_at ?? a.created_at)}{a.job_title ? ` · Agent: ${a.job_title}` : ''}
          </div>
        </div>
      </div>
      {pending && (
        <div className="mt-2.5 flex justify-end gap-2">
          <Button size="sm" variant="ghost" loading={busy === 'reject'} onClick={() => decide(false)} icon={<X className="h-3.5 w-3.5" />}>Reject</Button>
          <Button size="sm" variant="primary" loading={busy === 'approve'} onClick={() => decide(true)} icon={<Check className="h-3.5 w-3.5" />}>Approve</Button>
        </div>
      )}
    </div>
  )
}
