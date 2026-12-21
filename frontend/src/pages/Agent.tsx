import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity, AlertTriangle, ArrowLeft, CheckCircle2, Circle, CircleDot, Clock, Loader2, Pause, Play, RotateCcw, SkipForward, Sparkles, Square,
  Trash2, Workflow, XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ApprovalCard } from '../components/ApprovalCard'
import { AriaTabs } from '../components/AriaTabs'
import { Markdown } from '../components/Markdown'
import { toast } from '../components/toast'
import { Badge, Button, Card, CardHeader, Confirm, Empty, Loading, PageHeader, Progress, Textarea, Toggle } from '../components/ui'
import { del, get, post } from '../lib/api'
import type { Job, Step } from '../lib/types'
import { ago, cn, fmtDate } from '../lib/utils'

const STATUS: Record<string, { label: string; cls: string }> = {
  planning: { label: 'Planning', cls: 'bg-accent/15 text-accent' },
  awaiting_plan_approval: { label: 'Plan ready — approve', cls: 'bg-warn/15 text-warn' },
  running: { label: 'Running', cls: 'bg-accent/15 text-accent' },
  awaiting_approval: { label: 'Needs approval', cls: 'bg-warn/15 text-warn' },
  paused: { label: 'Paused', cls: 'bg-elevated text-muted' },
  monitoring: { label: 'Tracking progress', cls: 'bg-violet/15 text-violet' },
  completed: { label: 'Completed', cls: 'bg-success/15 text-success' },
  failed: { label: 'Failed', cls: 'bg-danger/15 text-danger' },
  cancelled: { label: 'Cancelled', cls: 'bg-elevated text-faint' },
}
const ACTIVE = ['planning', 'running']

const EXAMPLES = [
  'আগামী ৩০ দিনের মধ্যে Python শেখার একটা সম্পূর্ণ পরিকল্পনা তৈরি করো এবং আমার Progress Track করো।',
  'Prepare me for my final exams: build a revision plan per subject around my existing schedule and track it.',
  'Plan and launch my portfolio website redesign within 3 weeks, with milestones and daily tasks.',
]

export default function Agent() {
  const { id } = useParams()
  return id ? <JobDetail id={Number(id)} /> : <JobList />
}

function JobList() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const jobs = useQuery<Job[]>({ queryKey: ['agent-jobs'], queryFn: () => get('/api/agent-jobs/'), refetchInterval: (q) => (q.state.data?.some((j) => ACTIVE.includes(j.status)) ? 3000 : 20000) })
  const status = useQuery<any>({ queryKey: ['aria-status'], queryFn: () => get('/api/aria/status/') })
  const [objective, setObjective] = useState('')
  const [track, setTrack] = useState(true)
  const [approvePlan, setApprovePlan] = useState(true)
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    try {
      const j = await post<Job>('/api/agent-jobs/', { objective, track_progress: track, require_plan_approval: approvePlan })
      qc.invalidateQueries({ queryKey: ['agent-jobs'] })
      nav(`/agent/${j.id}`)
    } catch (e: any) { toast.error(e.message) } finally { setBusy(false) }
  }
  return (
    <div>
      <AriaTabs className="mb-4" />
      <PageHeader title="Agent Mode" icon={<Workflow className="h-6 w-6" />} subtitle="Give Raichu a big goal. It plans it, sets up your tasks and schedule, then tracks your progress." />
      <WorkerBanner status={status.data} />
      <Card className="mb-6 p-4">
        <Textarea value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="Describe the objective… e.g. “Learn Python in 30 days and track my progress”" className="min-h-[90px] text-base" />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {EXAMPLES.map((e) => <button key={e} onClick={() => setObjective(e)} className="chip bg-elevated py-1 text-left text-muted hover:text-fg">{e.slice(0, 70)}{e.length > 70 ? '…' : ''}</button>)}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-5">
          <Toggle checked={approvePlan} onChange={setApprovePlan} label={<span className="text-sm">Review plan before execution</span>} />
          <Toggle checked={track} onChange={setTrack} label={<span className="text-sm">Track progress daily</span>} />
          <Button variant="primary" className="ml-auto" icon={<Sparkles className="h-4 w-4" />} loading={busy} disabled={objective.trim().length < 10 || !status.data?.configured} onClick={start}>Start agent</Button>
        </div>
        {status.data && !status.data.configured && <p className="mt-2 text-xs text-warn">Agent Mode needs the AI provider. {status.data.error}</p>}
      </Card>
      <div className="space-y-3">
        {jobs.isLoading && <Loading />}
        {jobs.data?.length === 0 && <Empty icon={<Workflow className="h-6 w-6" />} title="No agent jobs yet" text="Start one above. You'll review the plan before anything is created." />}
        {jobs.data?.map((j) => (
          <Card key={j.id} className="cursor-pointer p-4 transition hover:border-accent/40" onClick={() => nav(`/agent/${j.id}`)}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{j.title || j.objective.slice(0, 80)}</span><span className={cn('chip', STATUS[j.status]?.cls)}>{ACTIVE.includes(j.status) && <Loader2 className="h-3 w-3 animate-spin" />}{STATUS[j.status]?.label ?? j.status}</span></div>
                <div className="mt-1 line-clamp-1 text-xs text-muted">{j.objective}</div>
              </div>
              <span className="shrink-0 text-xs text-faint">{ago(j.created_at)}</span>
            </div>
            {j.progress.steps_total > 0 && <div className="mt-3 flex items-center gap-3"><Progress value={(100 * j.progress.steps_done) / j.progress.steps_total} /><span className="shrink-0 text-xs text-muted">{j.progress.steps_done}/{j.progress.steps_total} steps</span></div>}
          </Card>
        ))}
      </div>
    </div>
  )
}

function WorkerBanner({ status }: { status: any }) {
  if (!status) return null
  const w = status.worker
  return (
    <div className={cn('mb-4 flex items-start gap-2.5 rounded-xl border px-4 py-2.5 text-xs', w.worker_online ? 'border-success/30 bg-success/[.06] text-muted' : 'border-line bg-elevated/50 text-muted')}>
      <Activity className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', w.worker_online ? 'text-success' : 'text-faint')} />
      <span>
        {w.worker_online
          ? <>Background worker online (last seen {ago(w.last_seen)}). Steps and daily progress checks run even when this page is closed.</>
          : <>Background worker is <b>offline</b>. {w.inline_execution ? 'Planning and steps still run inside the server process while it is running, but scheduled daily progress checks need ' : 'Jobs will not advance until you start '}<code>python manage.py run_worker</code>.</>}
      </span>
    </div>
  )
}

function JobDetail({ id }: { id: number }) {
  const nav = useNavigate()
  const qc = useQueryClient()
  const job = useQuery<Job>({ queryKey: ['agent-jobs', 'item', id], queryFn: () => get(`/api/agent-jobs/${id}/`), refetchInterval: (q) => (q.state.data && ['planning', 'running'].includes(q.state.data.status) ? 2500 : 15000) })
  const status = useQuery<any>({ queryKey: ['aria-status'], queryFn: () => get('/api/aria/status/') })
  const [confirmDel, setConfirmDel] = useState(false)
  const [busy, setBusy] = useState('')
  if (job.isLoading) return <Loading />
  if (!job.data) return <Empty title="Job not found" />
  const j = job.data
  const act = async (a: string, body?: any) => {
    setBusy(a)
    try { const r = await post<Job>(`/api/agent-jobs/${id}/${a}/`, body); qc.setQueryData(['agent-jobs', 'item', id], r); qc.invalidateQueries({ queryKey: ['agent-jobs'] }) }
    catch (e: any) { toast.error(e.message) } finally { setBusy('') }
  }
  const exec = j.steps.filter((s) => s.kind === 'execute')
  const monitors = j.steps.filter((s) => s.kind === 'monitor').reverse()
  const created = Object.entries(j.created_objects ?? {}).filter(([, v]) => v.length)
  const planApproval = j.pending_approvals.find((a) => a.kind === 'plan')
  const toolApprovals = j.pending_approvals.filter((a) => a.kind === 'tool')

  return (
    <div>
      <AriaTabs className="mb-4" />
      <button onClick={() => nav('/agent')} className="mb-3 flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="h-4 w-4" />All jobs</button>
      <PageHeader title={j.title || 'Agent job'} subtitle={j.objective}
        actions={<>
          <span className={cn('chip py-1', STATUS[j.status]?.cls)}>{['planning', 'running'].includes(j.status) && <Loader2 className="h-3 w-3 animate-spin" />}{STATUS[j.status]?.label}</span>
          {['running', 'planning', 'monitoring', 'awaiting_approval'].includes(j.status) && <Button size="sm" icon={<Pause className="h-3.5 w-3.5" />} loading={busy === 'pause'} onClick={() => act('pause')}>Pause</Button>}
          {j.status === 'paused' && <Button size="sm" variant="primary" icon={<Play className="h-3.5 w-3.5" />} loading={busy === 'resume'} onClick={() => act('resume')}>Resume</Button>}
          {j.progress.steps_failed > 0 && <Button size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} loading={busy === 'retry'} onClick={() => act('retry')}>Retry failed</Button>}
          {!['completed', 'cancelled', 'failed'].includes(j.status) && <Button size="sm" variant="ghost" icon={<Square className="h-3.5 w-3.5" />} loading={busy === 'cancel'} onClick={() => act('cancel')}>Cancel</Button>}
          <Button size="icon" variant="ghost" onClick={() => setConfirmDel(true)} aria-label="Delete job"><Trash2 className="h-4 w-4" /></Button>
        </>} />
      <WorkerBanner status={status.data} />
      {j.error && <div className="mb-4 flex gap-2 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" /><span>{j.error}</span></div>}

      {planApproval && (
        <div className="mb-4"><ApprovalCard id={planApproval.id} initial={planApproval} onDecided={() => job.refetch()} /></div>
      )}
      {toolApprovals.map((a) => <div key={a.id} className="mb-3"><ApprovalCard id={a.id} initial={a} onDecided={() => job.refetch()} /></div>)}

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {j.status === 'planning' && !exec.length && <Card className="flex items-center gap-3 p-5 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin text-accent" />Raichu is analyzing your commitments and drafting a plan…</Card>}
          {j.plan_summary && <Card><CardHeader title="Plan" /><div className="px-4 pb-4"><Markdown>{j.plan_summary}</Markdown></div></Card>}
          {exec.length > 0 && (
            <Card>
              <CardHeader title="Execution" subtitle={`${j.progress.steps_done}/${j.progress.steps_total} steps done`} />
              <div className="px-4 pb-2"><Progress value={(100 * j.progress.steps_done) / Math.max(1, j.progress.steps_total)} /></div>
              <ol className="relative px-4 pb-4 pt-2">
                {exec.map((s, i) => <StepRow key={s.id} s={s} last={i === exec.length - 1} onSkip={() => act('skip_step', { step_id: s.id })} />)}
              </ol>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          {(j.status === 'monitoring' || monitors.length > 0) && (
            <Card>
              <CardHeader title="Progress tracking" icon={<Activity className="h-4 w-4" />} subtitle={j.next_check_at && j.status === 'monitoring' ? `Next check ${fmtDate(j.next_check_at, true)}` : undefined}
                action={j.created_objects?.task?.length ? <Button size="sm" variant="subtle" loading={busy === 'check_progress'} onClick={() => act('check_progress')}>Check now</Button> : undefined} />
              <div className="space-y-3 px-4 pb-4">
                {j.last_report && <Markdown className="rounded-xl bg-elevated/50 p-3">{j.last_report}</Markdown>}
                {monitors.slice(1, 6).map((m) => <details key={m.id} className="text-xs"><summary className="cursor-pointer text-muted">{m.title}</summary><Markdown className="mt-1">{m.result}</Markdown></details>)}
              </div>
            </Card>
          )}
          {created.length > 0 && (
            <Card>
              <CardHeader title="Created by this agent" />
              <div className="flex flex-wrap gap-2 px-4 pb-4">
                {created.map(([k, v]) => <Badge key={k} className="bg-accent/10 text-accent">{v.length} {k.replace('_', ' ')}{v.length === 1 ? '' : 's'}</Badge>)}
              </div>
              <div className="px-4 pb-4 text-xs text-faint">Each creation is logged in Approvals & History and can be reverted.</div>
            </Card>
          )}
          <Card className="p-4 text-xs text-muted">
            <div className="mb-1 flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Started {ago(j.created_at)}</div>
            {j.completed_at && <div className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-success" />Completed {ago(j.completed_at)}</div>}
            <Button size="sm" variant="ghost" className="mt-2 px-0" onClick={() => nav(`/approvals?tab=history&job=${j.id}`)}>View full execution history →</Button>
          </Card>
        </div>
      </div>
      <Confirm open={confirmDel} onClose={() => setConfirmDel(false)} title="Delete this agent job?" text="The job and its history are deleted. Items it created (tasks, notes…) are kept."
        onConfirm={async () => { await del(`/api/agent-jobs/${id}/`); qc.invalidateQueries({ queryKey: ['agent-jobs'] }); nav('/agent') }} />
    </div>
  )
}

function StepRow({ s, last, onSkip }: { s: Step; last: boolean; onSkip: () => void }) {
  const [open, setOpen] = useState(false)
  const icon = {
    pending: <Circle className="h-4 w-4 text-faint" />, running: <Loader2 className="h-4 w-4 animate-spin text-accent" />,
    awaiting_approval: <CircleDot className="h-4 w-4 text-warn" />, completed: <CheckCircle2 className="h-4 w-4 text-success" />,
    failed: <XCircle className="h-4 w-4 text-danger" />, skipped: <SkipForward className="h-4 w-4 text-faint" />,
  }[s.status] ?? <Circle className="h-4 w-4" />
  return (
    <li className="relative flex gap-3 pb-4">
      {!last && <span className="absolute left-[7px] top-5 h-full w-px bg-line" />}
      <span className="relative z-10 mt-0.5 bg-surface">{icon}</span>
      <div className="min-w-0 flex-1">
        <button onClick={() => setOpen(!open)} className="text-left">
          <div className={cn('text-sm font-medium', s.status === 'skipped' && 'text-faint line-through')}>{s.order}. {s.title}</div>
          <div className="text-xs text-muted">{s.instruction}</div>
        </button>
        {s.result && <div className="mt-1.5 rounded-lg bg-elevated/50 px-3 py-2 text-xs"><Markdown>{s.result}</Markdown></div>}
        {s.error && <div className="mt-1.5 text-xs text-danger">{s.error}</div>}
        {open && s.tool_calls.length > 0 && (
          <div className="mt-2 space-y-1">
            {s.tool_calls.map((t: any, i: number) => (
              <div key={i} className="flex items-start gap-2 text-[11px]">{t.ok ? <CheckCircle2 className="mt-0.5 h-3 w-3 text-success" /> : <XCircle className="mt-0.5 h-3 w-3 text-danger" />}<span className="font-mono text-muted">{t.name}</span><span className="truncate text-faint">{JSON.stringify(t.result).slice(0, 140)}</span></div>
            ))}
          </div>
        )}
        <div className="mt-1 flex gap-2">
          {s.tool_calls.length > 0 && <button className="text-[11px] text-accent hover:underline" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} {s.tool_calls.length} action(s)</button>}
          {['pending', 'failed', 'awaiting_approval'].includes(s.status) && <button className="text-[11px] text-faint hover:text-fg" onClick={onSkip}>Skip step</button>}
        </div>
      </div>
    </li>
  )
}
