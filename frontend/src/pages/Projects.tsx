import { CalendarDays, FolderKanban, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, ColorPicker, Empty, Field, Input, Loading, Modal, PageHeader, Progress, Select, Tabs, Textarea } from '../components/ui'
import { useCrud, useList } from '../lib/hooks'
import type { Project } from '../lib/types'
import { cn, COLORS, fmtDate } from '../lib/utils'

export const PROJECT_STATUS: Record<string, string> = { planning: 'Planning', active: 'Active', on_hold: 'On hold', completed: 'Completed', archived: 'Archived' }
export const STATUS_CLS: Record<string, string> = { planning: 'bg-accent/15 text-accent', active: 'bg-success/15 text-success', on_hold: 'bg-warn/15 text-warn', completed: 'bg-violet/15 text-violet', archived: 'bg-elevated text-faint' }

export default function Projects() {
  const [status, setStatus] = useState('current')
  const list = useList<Project>('projects')
  const nav = useNavigate()
  const [creating, setCreating] = useState(false)
  const items = (list.data ?? []).filter((p) => status === 'all' || (status === 'current' ? ['planning', 'active', 'on_hold'].includes(p.status) : p.status === status))
  return (
    <div>
      <PageHeader title="Projects" icon={<FolderKanban className="h-6 w-6" />} subtitle="Personal projects with milestones, tasks, notes and progress."
        actions={<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New project</Button>} />
      <Tabs className="mb-4" value={status} onChange={setStatus} tabs={[{ value: 'current', label: 'Current' }, { value: 'completed', label: 'Completed' }, { value: 'archived', label: 'Archived' }, { value: 'all', label: 'All' }]} />
      {list.isLoading ? <Loading /> : items.length === 0 ? (
        <Card><Empty icon={<FolderKanban className="h-6 w-6" />} title="No projects here" text="Create a project, or ask Raichu to turn an idea into a roadmap with tasks." action={<Button variant="subtle" onClick={() => setCreating(true)}>New project</Button>} /></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((p) => (
            <Card key={p.id} className="cursor-pointer p-4 transition hover:-translate-y-0.5 hover:border-accent/40" onClick={() => nav(`/projects/${p.id}`)}>
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: p.color + '22', color: p.color }}><FolderKanban className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{p.title}</div>
                  <span className={cn('chip mt-1', STATUS_CLS[p.status])}>{PROJECT_STATUS[p.status]}</span>
                </div>
              </div>
              {p.description && <p className="mt-3 line-clamp-2 text-sm text-muted">{p.description}</p>}
              <div className="mt-4"><div className="mb-1 flex justify-between text-xs"><span className="text-muted">{p.open_task_count} open · {p.task_count} tasks · {p.milestones.length} milestones</span><span>{p.progress}%</span></div><Progress value={p.progress} color={p.color} /></div>
              {p.deadline && <div className="mt-3 flex items-center gap-1.5 text-xs text-faint"><CalendarDays className="h-3.5 w-3.5" />Due {fmtDate(p.deadline)}</div>}
            </Card>
          ))}
        </div>
      )}
      <ProjectModal open={creating} onClose={() => setCreating(false)} onSaved={(p) => nav(`/projects/${p.id}`)} />
    </div>
  )
}

export function ProjectModal({ open, onClose, project, onSaved }: { open: boolean; onClose: () => void; project?: Project; onSaved?: (p: Project) => void }) {
  const [f, setF] = useState<any>(null)
  const { create, update } = useCrud<Project>('projects', 'Project')
  useEffect(() => {
    setF(open ? (project ? { ...project } : { title: '', description: '', status: 'active', color: COLORS[1], start_date: '', deadline: '' }) : null)
  }, [open, project])
  const close = () => onClose()
  const save = async () => {
    if (!f.title?.trim()) return
    const body = { title: f.title, description: f.description, status: f.status, color: f.color, start_date: f.start_date || null, deadline: f.deadline || null }
    const p = project ? await update.mutateAsync({ id: project.id, ...body }) : await create.mutateAsync(body)
    close()
    onSaved?.(p as Project)
  }
  return (
    <Modal open={open} onClose={close} title={project ? 'Edit project' : 'New project'}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>Save</Button></>}>
      {f && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" className="sm:col-span-2"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Color"><ColorPicker value={f.color} onChange={(c) => setF({ ...f, color: c })} colors={COLORS} /></Field>
          <Field label="Start date"><Input type="date" value={f.start_date ?? ''} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
          <Field label="Deadline"><Input type="date" value={f.deadline ?? ''} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></Field>
        </div>
      )}
    </Modal>
  )
}
