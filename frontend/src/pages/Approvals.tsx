import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Clock, RotateCcw, ShieldAlert, ShieldCheck, ShieldX, XCircle } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ApprovalCard } from '../components/ApprovalCard'
import { AriaTabs } from '../components/AriaTabs'
import { toast } from '../components/toast'
import { Badge, Button, Card, Empty, Loading, PageHeader, Select, Tabs } from '../components/ui'
import { get, post } from '../lib/api'
import { useInvalidate } from '../lib/hooks'
import type { ActionLog, Approval } from '../lib/types'
import { ago, cn } from '../lib/utils'

const OUTCOME: Record<string, { icon: React.ReactNode; cls: string; label: string }> = {
  success: { icon: <CheckCircle2 className="h-4 w-4 text-success" />, cls: 'bg-success/15 text-success', label: 'Success' },
  error: { icon: <XCircle className="h-4 w-4 text-danger" />, cls: 'bg-danger/15 text-danger', label: 'Error' },
  pending_approval: { icon: <Clock className="h-4 w-4 text-warn" />, cls: 'bg-warn/15 text-warn', label: 'Awaiting approval' },
  denied: { icon: <ShieldX className="h-4 w-4 text-faint" />, cls: 'bg-elevated text-muted', label: 'Denied' },
  reverted: { icon: <RotateCcw className="h-4 w-4 text-violet" />, cls: 'bg-violet/15 text-violet', label: 'Reverted' },
}

export default function Approvals() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as 'pending' | 'decided' | 'history') || 'pending'
  const job = params.get('job') ?? ''
  const pending = useQuery<Approval[]>({ queryKey: ['approvals', 'pending'], queryFn: () => get('/api/approvals/?status=pending') })
  return (
    <div>
      <AriaTabs className="mb-4" />
      <PageHeader title="Approvals & activity" icon={<ShieldCheck className="h-6 w-6" />} subtitle="Approve sensitive actions and review (or undo) everything Raichu has done." />
      <details className="card mb-4 p-4 text-xs">
        <summary className="cursor-pointer text-sm text-muted">How Raichu's permissions work</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div><Badge className="mb-1 bg-success/15 text-success">Level 1 · Automatic</Badge><div className="text-muted">Reading data, planning, drafting and creating or editing items. Every change is logged and revertible.</div></div>
        <div><Badge className="mb-1 bg-warn/15 text-warn">Level 2 · Needs your approval</Badge><div className="text-muted">Permanent deletion, sending email, changing existing calendar commitments, forgetting memories.</div></div>
        <div><Badge className="mb-1 bg-danger/15 text-danger">Level 3 · Restricted</Badge><div className="text-muted">Payments and financial transactions, sensitive account operations, anything outside your granted permissions. Never executed.</div></div>
        </div>
      </details>
      <Tabs className="mb-4" value={tab} onChange={(t) => setParams({ tab: t })} tabs={[{ value: 'pending', label: 'Pending', count: pending.data?.length }, { value: 'decided', label: 'Decided' }, { value: 'history', label: 'Action history' }]} />
      {tab === 'pending' && (
        pending.isLoading ? <Loading /> : pending.data?.length === 0 ? <Card><Empty icon={<ShieldCheck className="h-6 w-6" />} title="Nothing waiting for approval" text="When Raichu needs permission for a sensitive action, it shows up here and in the chat." /></Card>
          : <div className="space-y-3">{pending.data!.map((a) => <ApprovalCard key={a.id} id={a.id} initial={a} onDecided={() => pending.refetch()} />)}</div>
      )}
      {tab === 'decided' && <Decided />}
      {tab === 'history' && <History job={job} />}
    </div>
  )
}

function Decided() {
  const q = useQuery<Approval[]>({ queryKey: ['approvals', 'decided'], queryFn: () => get('/api/approvals/') })
  const items = (q.data ?? []).filter((a) => a.status !== 'pending')
  if (q.isLoading) return <Loading />
  if (!items.length) return <Card><Empty title="No decisions yet" /></Card>
  return <div className="space-y-2">{items.slice(0, 100).map((a) => <ApprovalCard key={a.id} id={a.id} initial={a} compact />)}</div>
}

function History({ job }: { job: string }) {
  const [outcome, setOutcome] = useState('')
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const nav = useNavigate()
  const q = useQuery<ActionLog[]>({ queryKey: ['actions', outcome, job], queryFn: () => get(`/api/actions/?${new URLSearchParams(Object.entries({ outcome, job }).filter(([, v]) => v))}`) })
  const [open, setOpen] = useState<number | null>(null)
  const revert = async (a: ActionLog) => {
    if (!confirm(`Revert “${a.tool_name}”? ${a.tool_name.startsWith('create') ? 'Items it created will be deleted.' : 'Previous values will be restored.'}`)) return
    try { await post(`/api/actions/${a.id}/revert/`); toast.success('Reverted'); qc.invalidateQueries({ queryKey: ['actions'] }); invalidate('tasks', 'projects', 'goals', 'habits', 'events', 'notes', 'study-sessions', 'subjects', 'memories') }
    catch (e: any) { toast.error(e.message) }
  }
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <Select value={outcome} onChange={(e) => setOutcome(e.target.value)} className="w-auto"><option value="">All outcomes</option>{Object.entries(OUTCOME).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        {job && <Badge className="bg-accent/10 text-accent">Agent job #{job}</Badge>}
      </div>
      <Card className="overflow-hidden">
        {q.isLoading && <Loading />}
        {q.data?.length === 0 && <Empty icon={<ShieldAlert className="h-6 w-6" />} title="No Raichu actions yet" />}
        <ul className="divide-y divide-line/50">
          {q.data?.map((a) => (
            <li key={a.id} className="px-4 py-2.5">
              <div className="flex items-center gap-3">
                {OUTCOME[a.outcome]?.icon}
                <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
                  <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-mono">{a.tool_name}</span><span className={cn('chip', OUTCOME[a.outcome]?.cls)}>{OUTCOME[a.outcome]?.label}</span><span className="chip bg-elevated text-faint">L{a.permission_level}</span></div>
                  <div className="truncate text-xs text-faint">{ago(a.created_at)} · {a.duration_ms} ms{a.job ? ` · agent job #${a.job}` : ''}{a.result?.error ? ` · ${a.result.error}` : ''}</div>
                </button>
                {a.conversation && <Button size="sm" variant="ghost" onClick={() => nav(`/aria/${a.conversation}`)}>Chat</Button>}
                {a.revertible && <Button size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => revert(a)}>Revert</Button>}
              </div>
              {open === a.id && (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <pre className="max-h-48 overflow-auto rounded-lg bg-elevated/60 p-2 font-mono text-[11px] text-muted">{JSON.stringify(a.tool_input, null, 2)}</pre>
                  <pre className="max-h-48 overflow-auto rounded-lg bg-elevated/60 p-2 font-mono text-[11px] text-muted">{JSON.stringify(a.result, null, 2)}</pre>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
