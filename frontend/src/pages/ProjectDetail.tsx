import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Flag, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { TaskDrawer } from '../components/TaskDrawer'
import { toast } from '../components/toast'
import { Button, Card, CardHeader, Checkbox, Confirm, Empty, Input, Loading, PageHeader, Progress, Ring, Tabs, Textarea } from '../components/ui'
import { get, patch, post } from '../lib/api'
import { useCrud, useInvalidate, useList } from '../lib/hooks'
import type { Milestone, Note, Project, Task } from '../lib/types'
import { cn, fmtDate } from '../lib/utils'
import { ProjectModal, PROJECT_STATUS, STATUS_CLS } from './Projects'
import { TaskRow } from './Tasks'

export default function ProjectDetail() {
  const id = Number(useParams().id)
  const nav = useNavigate()
  const invalidate = useInvalidate()
  const p = useQuery<Project>({ queryKey: ['projects', 'item', id], queryFn: () => get(`/api/projects/${id}/`) })
  const tasks = useList<Task>('tasks', { project: id })
  const notes = useList<Note>('notes', { project: id })
  const report = useQuery<any>({ queryKey: ['projects', 'report', id], queryFn: () => get(`/api/projects/${id}/report/`) })
  const { remove } = useCrud<Project>('projects', 'Project')
  const [editing, setEditing] = useState(false)
  const [task, setTask] = useState<Task | null>(null)
  const [newTask, setNewTask] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [tab, setTab] = useState<'tasks' | 'milestones' | 'notes'>('tasks')
  const [ms, setMs] = useState<Milestone[]>([])
  const [msTitle, setMsTitle] = useState('')
  const [msDate, setMsDate] = useState('')
  const [projNotes, setProjNotes] = useState('')
  useEffect(() => { if (p.data) { setMs(p.data.milestones); setProjNotes(p.data.notes) } }, [p.data])

  if (p.isLoading) return <Loading />
  if (!p.data) return <Empty title="Project not found" />
  const pr = p.data
  const saveMs = async (next: Milestone[]) => {
    setMs(next)
    try { await patch(`/api/projects/${id}/`, { milestones: next }); invalidate('projects') } catch (e: any) { toast.error(e.message) }
  }
  const toggle = async (t: Task) => {
    if (t.status === 'completed') await patch(`/api/tasks/${t.id}/`, { status: 'pending' }); else await post(`/api/tasks/${t.id}/complete/`)
    invalidate('tasks', 'projects')
  }
  const open = (tasks.data ?? []).filter((t) => ['pending', 'in_progress'].includes(t.status))
  const done = (tasks.data ?? []).filter((t) => !['pending', 'in_progress'].includes(t.status))
  const blockers = report.data?.overdue ?? []

  return (
    <div>
      <button onClick={() => nav('/projects')} className="mb-3 flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="h-4 w-4" />Projects</button>
      <PageHeader title={<span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: pr.color }} />{pr.title}</span>} subtitle={pr.description}
        actions={<>
          <span className={cn('chip py-1', STATUS_CLS[pr.status])}>{PROJECT_STATUS[pr.status]}</span>
          <Button size="sm" variant="ghost" icon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => nav('/aria', { state: { prompt: `Review my project "${pr.title}" (id ${pr.id}): identify blockers, suggest improvements and propose next tasks.` } })}>Ask Raichu</Button>
          <Button size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(true)}>Edit</Button>
          <Button size="icon" variant="ghost" onClick={() => setConfirm(true)} aria-label="Delete project"><Trash2 className="h-4 w-4" /></Button>
        </>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div>
          <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'tasks', label: 'Tasks', count: tasks.data?.length }, { value: 'milestones', label: 'Milestones', count: ms.length }, { value: 'notes', label: 'Notes', count: notes.data?.length }]} />
          {tab === 'tasks' && (
            <Card>
              <CardHeader title="Tasks" action={<Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setNewTask(true)}>Add task</Button>} />
              {tasks.isLoading ? <Loading /> : (tasks.data ?? []).length === 0 ? <Empty title="No tasks yet" text="Break this project into tasks, or ask Raichu to generate them." /> : (
                <ul className="divide-y divide-line/50">{[...open, ...done].map((t) => <TaskRow key={t.id} t={t} onToggle={() => toggle(t)} onOpen={() => setTask(t)} />)}</ul>
              )}
            </Card>
          )}
          {tab === 'milestones' && (
            <Card className="p-4">
              <ol className="relative space-y-3">
                {ms.map((m, i) => (
                  <li key={m.id ?? i} className="group flex items-center gap-3">
                    <Checkbox checked={m.completed} onChange={(v) => saveMs(ms.map((x, j) => (j === i ? { ...x, completed: v } : x)))} />
                    <Flag className={cn('h-4 w-4', m.completed ? 'text-success' : 'text-faint')} />
                    <span className={cn('flex-1 text-sm', m.completed && 'text-faint line-through')}>{m.title}</span>
                    {m.due_date && <span className={cn('text-xs', !m.completed && new Date(m.due_date) < new Date() ? 'text-danger' : 'text-muted')}>{fmtDate(m.due_date)}</span>}
                    <button className="text-faint opacity-0 hover:text-danger group-hover:opacity-100" onClick={() => saveMs(ms.filter((_, j) => j !== i))} aria-label="Remove"><X className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
                {ms.length === 0 && <Empty title="No milestones" text="Milestones mark the big checkpoints of the project." />}
              </ol>
              <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (msTitle.trim()) { saveMs([...ms, { title: msTitle.trim(), due_date: msDate || null, completed: false }]); setMsTitle(''); setMsDate('') } }}>
                <Input value={msTitle} onChange={(e) => setMsTitle(e.target.value)} placeholder="New milestone" /><Input type="date" value={msDate} onChange={(e) => setMsDate(e.target.value)} className="w-40" /><Button type="submit"><Plus className="h-4 w-4" /></Button>
              </form>
            </Card>
          )}
          {tab === 'notes' && (
            <Card className="p-4 space-y-4">
              <div>
                <div className="label">Project notes</div>
                <Textarea value={projNotes} onChange={(e) => setProjNotes(e.target.value)} onBlur={() => projNotes !== pr.notes && patch(`/api/projects/${id}/`, { notes: projNotes }).then(() => toast.success('Saved'))} className="min-h-[160px]" placeholder="Scratchpad for this project (saves on blur)" />
              </div>
              <div>
                <div className="label">Linked notes</div>
                {(notes.data ?? []).length === 0 && <div className="text-sm text-faint">No notes linked. Link a note to this project from the Notes editor.</div>}
                {notes.data?.map((n) => <button key={n.id} onClick={() => nav(`/notes?open=${n.id}`)} className="block w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-elevated">📝 {n.title}</button>)}
              </div>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card className="flex flex-col items-center p-5">
            <Ring value={pr.progress} size={110} stroke={9} label={`${pr.progress}%`} sub="progress" />
            <div className="mt-4 grid w-full grid-cols-2 gap-2 text-center text-xs">
              <div className="rounded-lg bg-elevated/60 p-2"><div className="font-display text-lg">{open.length}</div><div className="text-faint">open</div></div>
              <div className="rounded-lg bg-elevated/60 p-2"><div className="font-display text-lg">{report.data?.completed_last_7d ?? 0}</div><div className="text-faint">done this week</div></div>
            </div>
            <div className="mt-3 w-full space-y-1 text-xs text-muted">
              {pr.start_date && <div>Started {fmtDate(pr.start_date)}</div>}
              {pr.deadline && <div>Deadline {fmtDate(pr.deadline)}</div>}
              {report.data?.next_milestone && <div>Next milestone: {report.data.next_milestone.title}</div>}
            </div>
          </Card>
          {blockers.length > 0 && (
            <Card className="border-danger/30 p-4">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium text-danger"><AlertTriangle className="h-4 w-4" />Blockers · overdue</div>
              {blockers.map((b: any) => <div key={b.id} className="truncate text-sm text-muted">• {b.title}</div>)}
            </Card>
          )}
          <Progress value={pr.progress} color={pr.color} />
        </div>
      </div>
      <ProjectModal open={editing} onClose={() => setEditing(false)} project={pr} />
      <TaskDrawer open={newTask || !!task} task={task} onClose={() => { setTask(null); setNewTask(false) }} defaults={{ project: String(id) }} />
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Delete project?" text="Its tasks are kept but unlinked from the project." onConfirm={async () => { await remove.mutateAsync(id); nav('/projects') }} />
    </div>
  )
}
