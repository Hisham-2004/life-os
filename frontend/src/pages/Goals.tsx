import { CalendarDays, Flag, History, Link2, Pencil, Plus, Target, Trash2, Trophy, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Checkbox, Confirm, Empty, Field, Input, Loading, Modal, PageHeader, Progress, Select, Tabs, Textarea } from '../components/ui'
import { patch } from '../lib/api'
import { useCrud, useInvalidate, useList } from '../lib/hooks'
import type { Goal, Milestone } from '../lib/types'
import { ago, cn, fmtDate } from '../lib/utils'

const KINDS: Record<string, { label: string; cls: string }> = {
  short_term: { label: 'Short-term', cls: 'bg-accent/15 text-accent' }, long_term: { label: 'Long-term', cls: 'bg-violet/15 text-violet' },
  academic: { label: 'Academic', cls: 'bg-warn/15 text-warn' }, personal: { label: 'Personal', cls: 'bg-success/15 text-success' },
  professional: { label: 'Professional', cls: 'bg-danger/15 text-danger' },
}

export default function Goals() {
  const [tab, setTab] = useState<'active' | 'achieved' | 'abandoned'>('active')
  const [kind, setKind] = useState('')
  const list = useList<Goal>('goals')
  const [edit, setEdit] = useState<Goal | 'new' | null>(null)
  const nav = useNavigate()
  const invalidate = useInvalidate()
  const items = (list.data ?? []).filter((g) => g.status === tab && (!kind || g.kind === kind))
  const toggleMs = async (g: Goal, i: number, v: boolean) => {
    await patch(`/api/goals/${g.id}/`, { milestones: g.milestones.map((m, j) => (j === i ? { ...m, completed: v } : m)) })
    invalidate('goals')
  }
  return (
    <div>
      <PageHeader title="Goals" icon={<Target className="h-6 w-6" />} subtitle="Short- and long-term goals with milestones and linked tasks."
        actions={<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>New goal</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'active', label: 'Active', count: list.data?.filter((g) => g.status === 'active').length }, { value: 'achieved', label: <><Trophy className="h-3.5 w-3.5" />Achieved</> }, { value: 'abandoned', label: <><History className="h-3.5 w-3.5" />History</> }]} />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} className="w-auto"><option value="">All types</option>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
      </div>
      {list.isLoading ? <Loading /> : items.length === 0 ? (
        <Card><Empty icon={<Target className="h-6 w-6" />} title={tab === 'active' ? 'No active goals' : 'Nothing here yet'} text="Set a goal and link tasks and habits to it — progress updates automatically." action={tab === 'active' && <Button variant="subtle" onClick={() => setEdit('new')}>New goal</Button>} /></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((g) => {
            const days = g.target_date ? Math.ceil((+new Date(g.target_date) - Date.now()) / 864e5) : null
            return (
              <Card key={g.id} className="group p-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className={cn('chip', KINDS[g.kind]?.cls)}>{KINDS[g.kind]?.label}</span>{g.status === 'achieved' && <span className="chip bg-success/15 text-success">🏆 Achieved {g.achieved_at && ago(g.achieved_at)}</span>}</div>
                    <div className="mt-1.5 font-medium">{g.title}</div>
                    {g.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{g.description}</p>}
                  </div>
                  <Button size="icon" variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={() => setEdit(g)}><Pencil className="h-3.5 w-3.5" /></Button>
                </div>
                <div className="mt-3"><div className="mb-1 flex justify-between text-xs"><span className="text-muted">Progress</span><span>{g.progress}%</span></div><Progress value={g.progress} /></div>
                {g.milestones.length > 0 && (
                  <div className="mt-3 space-y-1">
                    {g.milestones.map((m, i) => (
                      <div key={m.id ?? i} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={m.completed} onChange={(v) => toggleMs(g, i, v)} />
                        <span className={cn('flex-1', m.completed && 'text-faint line-through')}>{m.title}</span>
                        {m.due_date && <span className="text-[11px] text-faint">{fmtDate(m.due_date)}</span>}
                      </div>
                    ))}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-faint">
                  {g.target_date && <span className={cn('flex items-center gap-1', days != null && days < 0 && g.status === 'active' && 'text-danger')}><CalendarDays className="h-3.5 w-3.5" />{fmtDate(g.target_date)}{days != null && g.status === 'active' && ` · ${days >= 0 ? `${days} days left` : `${-days} days overdue`}`}</span>}
                  <button className="flex items-center gap-1 hover:text-accent" onClick={() => nav(`/tasks?goal=${g.id}`)}><Link2 className="h-3.5 w-3.5" />{g.linked_task_count} linked task(s)</button>
                </div>
              </Card>
            )
          })}
        </div>
      )}
      <GoalModal goal={edit} onClose={() => setEdit(null)} />
    </div>
  )
}

function GoalModal({ goal, onClose }: { goal: Goal | 'new' | null; onClose: () => void }) {
  const [f, setF] = useState<any>(null)
  const [confirm, setConfirm] = useState(false)
  const { create, update, remove } = useCrud<Goal>('goals', 'Goal')
  useEffect(() => {
    if (goal === 'new') setF({ title: '', description: '', kind: 'personal', status: 'active', target_date: '', manual_progress: 0, milestones: [] })
    else if (goal) setF({ ...goal, target_date: goal.target_date ?? '' })
    else setF(null)
  }, [goal])
  const [ms, setMs] = useState('')
  if (!f) return null
  const save = async () => {
    if (!f.title.trim()) return
    const body = { title: f.title, description: f.description, kind: f.kind, status: f.status, target_date: f.target_date || null, manual_progress: Number(f.manual_progress) || 0, milestones: f.milestones }
    if (goal === 'new') await create.mutateAsync(body); else await update.mutateAsync({ id: (goal as Goal).id, ...body })
    onClose()
  }
  return (
    <Modal open={!!goal} onClose={onClose} title={goal === 'new' ? 'New goal' : 'Edit goal'}
      footer={<>{goal !== 'new' && <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm(true)}>Delete</Button>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Goal" className="sm:col-span-2"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus placeholder="e.g. Reach CGPA 3.85 this semester" /></Field>
        <Field label="Why it matters / details" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="active">Active</option><option value="achieved">Achieved</option><option value="abandoned">Abandoned</option></Select></Field>
        <Field label="Target date"><Input type="date" value={f.target_date} onChange={(e) => setF({ ...f, target_date: e.target.value })} /></Field>
        <Field label="Manual progress %" hint="Used only when the goal has no milestones or linked tasks"><Input type="number" min={0} max={100} value={f.manual_progress} onChange={(e) => setF({ ...f, manual_progress: e.target.value })} /></Field>
        <div className="sm:col-span-2">
          <div className="label">Milestones</div>
          {f.milestones.map((m: Milestone, i: number) => (
            <div key={i} className="mb-1 flex items-center gap-2">
              <Flag className="h-3.5 w-3.5 text-faint" />
              <input className="input h-8 flex-1" value={m.title} onChange={(e) => setF({ ...f, milestones: f.milestones.map((x: Milestone, j: number) => (j === i ? { ...x, title: e.target.value } : x)) })} />
              <input type="date" className="input h-8 w-40" value={m.due_date ?? ''} onChange={(e) => setF({ ...f, milestones: f.milestones.map((x: Milestone, j: number) => (j === i ? { ...x, due_date: e.target.value || null } : x)) })} />
              <button onClick={() => setF({ ...f, milestones: f.milestones.filter((_: any, j: number) => j !== i) })} className="text-faint hover:text-danger" aria-label="Remove"><X className="h-4 w-4" /></button>
            </div>
          ))}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (ms.trim()) { setF({ ...f, milestones: [...f.milestones, { title: ms.trim(), due_date: null, completed: false }] }); setMs('') } }}>
            <Input className="h-8" value={ms} onChange={(e) => setMs(e.target.value)} placeholder="Add milestone" /><Button size="sm" type="submit"><Plus className="h-3.5 w-3.5" /></Button>
          </form>
        </div>
      </div>
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Delete goal?" text="Linked tasks and habits are kept but unlinked." onConfirm={async () => { await remove.mutateAsync((goal as Goal).id); setConfirm(false); onClose() }} />
    </Modal>
  )
}
