import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Copy, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { get, post } from '../lib/api'
import { useCrud, useInvalidate } from '../lib/hooks'
import type { Category, Goal, Project, SubTask, Task } from '../lib/types'
import { ago, fromLocalInput, toLocalInput } from '../lib/utils'
import { toast } from './toast'
import { Button, Checkbox, Confirm, Drawer, Field, Input, Select, Textarea } from './ui'

const EMPTY = { title: '', description: '', priority: 'medium', status: 'pending', start_date: '', deadline: '', estimated_minutes: '', actual_minutes: '', reminder_at: '', project: '', goal: '', category: '', recurrence: 'none', tags: '' }

export function TaskDrawer({ task, open, onClose, defaults }: { task?: Task | null; open: boolean; onClose: () => void; defaults?: Partial<Record<keyof typeof EMPTY, string>> }) {
  const [f, setF] = useState({ ...EMPTY })
  const [subs, setSubs] = useState<SubTask[]>([])
  const [newSub, setNewSub] = useState('')
  const [confirm, setConfirm] = useState(false)
  const { create, update, remove } = useCrud<Task>('tasks', 'Task', ['projects', 'goals'])
  const invalidate = useInvalidate()
  const projects = useQuery<Project[]>({ queryKey: ['projects', {}], queryFn: () => get('/api/projects/'), enabled: open })
  const goals = useQuery<Goal[]>({ queryKey: ['goals', {}], queryFn: () => get('/api/goals/'), enabled: open })
  const cats = useQuery<Category[]>({ queryKey: ['categories', {}], queryFn: () => get('/api/categories/'), enabled: open })

  useEffect(() => {
    if (!open) return
    if (task) {
      setF({
        title: task.title, description: task.description, priority: task.priority, status: task.status, start_date: toLocalInput(task.start_date),
        deadline: toLocalInput(task.deadline), estimated_minutes: task.estimated_minutes?.toString() ?? '', actual_minutes: task.actual_minutes?.toString() ?? '',
        reminder_at: toLocalInput(task.reminder_at), project: task.project?.toString() ?? '', goal: task.goal?.toString() ?? '', category: task.category?.toString() ?? '',
        recurrence: task.recurrence, tags: task.tags.join(', '),
      })
      setSubs(task.subtasks)
    } else { setF({ ...EMPTY, ...defaults }); setSubs([]) }
  }, [task, open]) // eslint-disable-line

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  const save = async () => {
    if (!f.title.trim()) return toast.error('Title is required')
    let category = f.category
    if (category === '__new') {
      const name = prompt('New category name')
      if (!name) return
      const c = await post<Category>('/api/categories/', { name, kind: 'task' })
      category = String(c.id)
      invalidate('categories')
    }
    const body: any = {
      title: f.title.trim(), description: f.description, priority: f.priority, status: f.status, recurrence: f.recurrence,
      start_date: fromLocalInput(f.start_date), deadline: fromLocalInput(f.deadline), reminder_at: fromLocalInput(f.reminder_at),
      estimated_minutes: f.estimated_minutes ? Number(f.estimated_minutes) : null, actual_minutes: f.actual_minutes ? Number(f.actual_minutes) : null,
      project: f.project ? Number(f.project) : null, goal: f.goal ? Number(f.goal) : null, category: category ? Number(category) : null,
      tag_names: f.tags.split(',').map((t) => t.trim()).filter(Boolean), subtasks: subs.map((s, i) => ({ ...s, order: i })),
    }
    if (task) await update.mutateAsync({ id: task.id, ...body })
    else await create.mutateAsync(body)
    toast.success(task ? 'Task updated' : 'Task created')
    onClose()
  }

  const addSub = () => { if (newSub.trim()) { setSubs([...subs, { title: newSub.trim(), completed: false }]); setNewSub('') } }

  return (
    <Drawer open={open} onClose={onClose} title={task ? 'Edit task' : 'New task'}
      footer={<>
        {task && <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm(true)}>Delete</Button>}
        {task && <Button variant="ghost" icon={<Copy className="h-4 w-4" />} onClick={async () => { await post(`/api/tasks/${task.id}/duplicate/`); invalidate('tasks'); toast.success('Duplicated'); onClose() }}>Duplicate</Button>}
        {task && task.status !== 'completed' && <Button icon={<CheckCircle2 className="h-4 w-4" />} onClick={async () => { await post(`/api/tasks/${task.id}/complete/`, { actual_minutes: f.actual_minutes || undefined }); invalidate('tasks', 'projects', 'goals'); toast.success('Completed 🎉'); onClose() }}>Complete</Button>}
        <Button variant="primary" loading={create.isPending || update.isPending} onClick={save}>Save</Button>
      </>}>
      <div className="space-y-4">
        {task?.created_by_ai && <div className="flex items-center gap-1.5 text-xs text-violet"><Sparkles className="h-3.5 w-3.5" />Created by Raichu</div>}
        <Input value={f.title} onChange={set('title')} placeholder="Task title" className="h-11 text-base font-medium" autoFocus={!task} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <Textarea value={f.description} onChange={set('description')} placeholder="Description, links, notes…" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="pending">Pending</option><option value="in_progress">In Progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></Select></Field>
          <Field label="Priority"><Select value={f.priority} onChange={set('priority')}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
          <Field label="Start"><Input type="datetime-local" value={f.start_date} onChange={set('start_date')} /></Field>
          <Field label="Deadline"><Input type="datetime-local" value={f.deadline} onChange={set('deadline')} /></Field>
          <Field label="Estimated (min)"><Input type="number" min={0} value={f.estimated_minutes} onChange={set('estimated_minutes')} /></Field>
          <Field label="Actual (min)"><Input type="number" min={0} value={f.actual_minutes} onChange={set('actual_minutes')} /></Field>
          <Field label="Reminder"><Input type="datetime-local" value={f.reminder_at} onChange={set('reminder_at')} /></Field>
          <Field label="Repeat"><Select value={f.recurrence} onChange={set('recurrence')}><option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></Select></Field>
          <Field label="Project"><Select value={f.project} onChange={set('project')}><option value="">—</option>{projects.data?.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Field>
          <Field label="Goal"><Select value={f.goal} onChange={set('goal')}><option value="">—</option>{goals.data?.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</Select></Field>
          <Field label="Category"><Select value={f.category} onChange={set('category')}><option value="">—</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="__new">+ New category…</option></Select></Field>
          <Field label="Tags" hint="Comma separated"><Input value={f.tags} onChange={set('tags')} placeholder="uni, urgent" /></Field>
        </div>
        <div>
          <div className="label">Subtasks {subs.length > 0 && `· ${subs.filter((s) => s.completed).length}/${subs.length}`}</div>
          <div className="space-y-1">
            {subs.map((s, i) => (
              <div key={i} className="group flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-elevated">
                <Checkbox checked={s.completed} onChange={(v) => setSubs(subs.map((x, j) => (j === i ? { ...x, completed: v } : x)))} />
                <input value={s.title} onChange={(e) => setSubs(subs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className="flex-1 bg-transparent text-sm outline-none" />
                <button onClick={() => setSubs(subs.filter((_, j) => j !== i))} className="text-faint opacity-0 hover:text-danger group-hover:opacity-100" aria-label="Remove subtask"><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-2"><Input value={newSub} onChange={(e) => setNewSub(e.target.value)} placeholder="Add subtask" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSub() } }} className="h-8" /><Button size="sm" onClick={addSub} icon={<Plus className="h-3.5 w-3.5" />}>Add</Button></div>
        </div>
        {task && <div className="text-[11px] text-faint">Created {ago(task.created_at)} · updated {ago(task.updated_at)}{task.completed_at ? ` · completed ${ago(task.completed_at)}` : ''}</div>}
      </div>
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Delete task?" loading={remove.isPending} onConfirm={async () => { await remove.mutateAsync(task!.id); setConfirm(false); onClose() }} />
    </Drawer>
  )
}
