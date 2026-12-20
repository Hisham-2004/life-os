import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { useQuery } from '@tanstack/react-query'
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarDays, CheckSquare, ChevronLeft, ChevronRight, Download, GripVertical, History, Kanban, List, MoreHorizontal, Plus, Repeat, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { TaskDrawer } from '../components/TaskDrawer'
import { toast } from '../components/toast'
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Loading, Modal, Select, Tabs } from '../components/ui'
import { parseQuick } from '../lib/quickparse'
import { download, get, patch, post } from '../lib/api'
import { useDebounced, useInvalidate, useLocalStorage } from '../lib/hooks'
import type { Project, Task } from '../lib/types'
import { ago, cn, fmtDate, PRIORITY_STYLE, STATUS_LABEL } from '../lib/utils'

type ViewMode = 'list' | 'kanban' | 'calendar'
const PRI_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 }

export default function Tasks() {
  const [params, setParams] = useSearchParams()
  const [mode, setMode] = useLocalStorage<ViewMode>('lifeos-task-view', 'list')
  const [priority, setPriority] = useState('')
  const [project, setProject] = useState('')
  const [sort, setSort] = useState<'deadline' | 'priority' | 'created' | 'title'>('deadline')
  const [showDone, setShowDone] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [search, setSearch] = useState('')
  const dq = useDebounced(search)
  const [editing, setEditing] = useState<Task | null>(null)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const invalidate = useInvalidate()
  const goal = params.get('goal') ?? ''

  const base: Record<string, string> = { search: dq, priority, project, goal }
  const openQ = useQuery<Task[]>({ queryKey: ['tasks', { ...base, view: mode === 'list' ? 'open' : 'all' }], queryFn: () => get(`/api/tasks/?${qs({ ...base, view: mode === 'list' ? 'open' : '' })}`) })
  const doneQ = useQuery<Task[]>({ queryKey: ['tasks', { ...base, status: 'completed' }], queryFn: () => get(`/api/tasks/?${qs({ ...base, status: 'completed', ordering: '-completed_at' })}`), enabled: mode === 'list' && showDone })
  const projects = useQuery<Project[]>({ queryKey: ['projects', {}], queryFn: () => get('/api/projects/') })

  useEffect(() => {
    const open = params.get('open')
    if (open) get<Task>(`/api/tasks/${open}/`).then(setEditing).catch(() => toast.error('Task not found')).finally(() => { params.delete('open'); setParams(params, { replace: true }) })
  }, [params, setParams])

  const sorted = useMemo(() => sortTasks(openQ.data ?? [], sort), [openQ.data, sort])
  const groups = useMemo(() => groupByDate(sorted), [sorted])
  const activeFilters = [priority && `Priority: ${priority}`, project && `Project: ${projects.data?.find((p) => String(p.id) === project)?.title ?? ''}`, goal && 'Linked goal'].filter(Boolean) as string[]

  const toggleDone = async (t: Task) => {
    try {
      if (t.status === 'completed') await patch(`/api/tasks/${t.id}/`, { status: 'pending' })
      else {
        await post(`/api/tasks/${t.id}/complete/`)
        toast.success(`Done: ${t.title} ✓`, { label: 'Undo', run: async () => { await patch(`/api/tasks/${t.id}/`, { status: 'pending' }); invalidate('tasks', 'projects', 'goals') } })
      }
      invalidate('tasks', 'projects', 'goals')
    } catch (e: any) { toast.error(e.message) }
  }
  const bulk = async (action: string, value?: string) => {
    try {
      const r = await post('/api/tasks/bulk/', { ids: selected, action, value })
      toast.success(`${r.affected} task(s) updated`)
      setSelected([])
      invalidate('tasks', 'projects')
    } catch (e: any) { toast.error(e.message) }
  }
  const clearFilters = () => { setPriority(''); setProject(''); if (goal) { params.delete('goal'); setParams(params, { replace: true }) } }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight"><CheckSquare className="h-6 w-6 text-accent" />Tasks</h1>
        <Tabs value={mode} onChange={setMode} tabs={[{ value: 'list', label: <><List className="h-3.5 w-3.5" /><span className="hidden sm:inline">List</span></> }, { value: 'kanban', label: <><Kanban className="h-3.5 w-3.5" /><span className="hidden sm:inline">Board</span></> }, { value: 'calendar', label: <><CalendarDays className="h-3.5 w-3.5" /><span className="hidden sm:inline">Month</span></> }]} />
        <div className="relative">
          <Button variant="ghost" size="icon" onClick={() => setMenuOpen(!menuOpen)} aria-label="More options"><MoreHorizontal className="h-4 w-4" /></Button>
          {menuOpen && (
            <div className="glass absolute right-0 top-10 z-20 w-48 rounded-xl p-1 text-sm shadow-xl" onMouseLeave={() => setMenuOpen(false)}>
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 hover:bg-elevated" onClick={() => { setMenuOpen(false); setHistoryOpen(true) }}><History className="h-4 w-4" />Status history</button>
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 hover:bg-elevated" onClick={() => { setMenuOpen(false); download('/api/tasks/export/', 'lifeos-tasks.csv') }}><Download className="h-4 w-4" />Export CSV</button>
            </div>
          )}
        </div>
      </div>

      <QuickAdd projects={projects.data ?? []} onMore={() => setCreating(true)} />

      <div className="mb-3 mt-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1"><Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks" className="pl-8" /></div>
        <div className="relative">
          <Button icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setFiltersOpen(!filtersOpen)}>Filter{activeFilters.length > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold text-slate-950">{activeFilters.length}</span>}</Button>
          {filtersOpen && (
            <div className="glass absolute right-0 top-11 z-20 w-64 space-y-3 rounded-xl p-3 shadow-xl">
              <Field label="Priority"><Select value={priority} onChange={(e) => setPriority(e.target.value)}><option value="">Any</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
              <Field label="Project"><Select value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{projects.data?.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Field>
              {mode === 'list' && <Field label="Sort"><Select value={sort} onChange={(e) => setSort(e.target.value as any)}><option value="deadline">Due date</option><option value="priority">Priority</option><option value="created">Newest first</option><option value="title">A → Z</option></Select></Field>}
              <div className="flex justify-between"><Button size="sm" variant="ghost" onClick={clearFilters}>Clear</Button><Button size="sm" variant="primary" onClick={() => setFiltersOpen(false)}>Done</Button></div>
            </div>
          )}
        </div>
      </div>
      {activeFilters.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {activeFilters.map((f) => <span key={f} className="chip bg-accent/10 py-1 text-accent">{f}</span>)}
          <button className="text-xs text-muted hover:text-fg" onClick={clearFilters}>Clear all</button>
        </div>
      )}

      {selected.length > 0 && (
        <Card className="mb-3 flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
          <span className="font-medium">{selected.length} selected</span>
          <Button size="sm" onClick={() => bulk('complete')}>Complete</Button>
          <Select className="h-8 w-auto py-0 text-xs" value="" onChange={(e) => e.target.value && bulk('set_priority', e.target.value)}><option value="">Set priority…</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select>
          <Input type="datetime-local" className="h-8 w-auto py-0 text-xs" onChange={(e) => e.target.value && bulk('reschedule', new Date(e.target.value).toISOString())} title="Reschedule" />
          <Button size="sm" variant="danger" onClick={() => confirm(`Delete ${selected.length} task(s)? This cannot be undone.`) && bulk('delete')}>Delete</Button>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected([])}><X className="h-3.5 w-3.5" /></Button>
        </Card>
      )}

      {openQ.isLoading ? <Loading /> : mode === 'list' ? (
        <div className="space-y-4">
          {sorted.length === 0 && !dq && (
            <Card><Empty icon={<CheckSquare className="h-6 w-6" />} title="All clear!" text="No open tasks. Add one above — try “Read chapter 3 tomorrow 8pm !high”." /></Card>
          )}
          {sorted.length === 0 && dq && <Card><Empty title={`No open tasks match “${dq}”`} /></Card>}
          {groups.map((g) => (
            <section key={g.key}>
              <h2 className={cn('mb-1.5 flex items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wider', g.key === 'overdue' ? 'text-danger' : 'text-muted')}>
                {g.label}<span className="font-normal normal-case tracking-normal text-faint">{g.items.length}</span>
              </h2>
              <Card className="overflow-hidden">
                <ul className="divide-y divide-line/50">
                  {g.items.map((t) => (
                    <TaskRow key={t.id} t={t} selected={selected.includes(t.id)} onSelect={(v) => setSelected(v ? [...selected, t.id] : selected.filter((x) => x !== t.id))} onToggle={() => toggleDone(t)} onOpen={() => setEditing(t)} />
                  ))}
                </ul>
              </Card>
            </section>
          ))}
          <div>
            <button onClick={() => setShowDone(!showDone)} className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-muted hover:text-fg">
              <ChevronRight className={cn('h-3.5 w-3.5 transition', showDone && 'rotate-90')} />Completed
            </button>
            {showDone && (
              <Card className="mt-1.5 overflow-hidden">
                {doneQ.isLoading ? <Loading /> : (doneQ.data ?? []).length === 0 ? <div className="p-4 text-sm text-muted">No completed tasks yet.</div> : (
                  <ul className="divide-y divide-line/50">{(doneQ.data ?? []).slice(0, 50).map((t) => <TaskRow key={t.id} t={t} onToggle={() => toggleDone(t)} onOpen={() => setEditing(t)} />)}</ul>
                )}
              </Card>
            )}
          </div>
        </div>
      ) : mode === 'kanban' ? (
        <KanbanBoard tasks={sortTasks(openQ.data ?? [], 'deadline')} onOpen={setEditing} />
      ) : (
        <TaskCalendar tasks={openQ.data ?? []} onOpen={setEditing} onCreate={() => setCreating(true)} />
      )}

      <TaskDrawer open={creating || !!editing} task={editing} onClose={() => { setEditing(null); setCreating(false) }} defaults={project ? { project } : undefined} />
      <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </div>
  )
}

const qs = (o: Record<string, string>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString()

function sortTasks(list: Task[], sort: string) {
  const l = [...list]
  const byDeadline = (a: Task, b: Task) => (a.deadline ? +new Date(a.deadline) : Infinity) - (b.deadline ? +new Date(b.deadline) : Infinity)
  if (sort === 'deadline') l.sort((a, b) => byDeadline(a, b) || PRI_ORDER[a.priority] - PRI_ORDER[b.priority])
  if (sort === 'priority') l.sort((a, b) => PRI_ORDER[a.priority] - PRI_ORDER[b.priority] || byDeadline(a, b))
  if (sort === 'created') l.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
  if (sort === 'title') l.sort((a, b) => a.title.localeCompare(b.title))
  return l
}

function groupByDate(list: Task[]) {
  const now = new Date()
  const sod = new Date(now); sod.setHours(0, 0, 0, 0)
  const day = 864e5
  const defs = [
    { key: 'overdue', label: 'Overdue', test: (d: Date | null) => !!d && d < now },
    { key: 'today', label: 'Today', test: (d: Date | null) => !!d && d < new Date(+sod + day) },
    { key: 'tomorrow', label: 'Tomorrow', test: (d: Date | null) => !!d && d < new Date(+sod + 2 * day) },
    { key: 'week', label: 'Next 7 days', test: (d: Date | null) => !!d && d < new Date(+sod + 8 * day) },
    { key: 'later', label: 'Later', test: (d: Date | null) => !!d },
    { key: 'nodate', label: 'No due date', test: () => true },
  ]
  const groups = defs.map((g) => ({ ...g, items: [] as Task[] }))
  for (const t of list) {
    const d = t.deadline ? new Date(t.deadline) : null
    groups.find((g) => g.test(d))!.items.push(t)
  }
  return groups.filter((g) => g.items.length)
}

function QuickAdd({ projects, onMore }: { projects: Project[]; onMore: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const invalidate = useInvalidate()
  const p = useMemo(() => parseQuick(text), [text])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    try {
      const proj = p.project ? projects.find((x) => x.title.toLowerCase().includes(p.project!.toLowerCase())) : undefined
      await post('/api/tasks/', { title: p.title || text.trim(), deadline: p.deadline?.toISOString() ?? null, priority: p.priority ?? 'medium', tag_names: p.tags, project: proj?.id ?? null, recurrence: p.recurrence ?? 'none' })
      setText(''); invalidate('tasks', 'projects')
    } catch (err: any) { toast.error(err.message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="card p-1.5">
      <div className="flex items-center gap-2 pl-2.5">
        <Plus className="h-4 w-4 shrink-0 text-accent" />
        <input value={text} onChange={(e) => setText(e.target.value)} disabled={busy} placeholder="Add a task… e.g. “Lab report fri 9pm !high”"
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
        {text.trim() ? <Button size="sm" variant="primary" type="submit" loading={busy}>Add</Button> : <Button size="sm" variant="ghost" type="button" onClick={onMore}>More options</Button>}
      </div>
      {text.trim() && (p.deadline || p.priority || p.tags.length > 0 || p.project || p.recurrence) && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pb-1.5 pt-0.5 text-xs">
          {p.deadline && <Badge className="bg-accent/10 text-accent">📅 {fmtDate(p.deadline, true)}</Badge>}
          {p.priority && <Badge className={PRIORITY_STYLE[p.priority]}>{p.priority}</Badge>}
          {p.recurrence && <Badge>🔁 {p.recurrence}</Badge>}
          {p.tags.map((t) => <Badge key={t}>#{t}</Badge>)}
          {p.project && <Badge className="bg-violet/10 text-violet">📁 {p.project}</Badge>}
        </div>
      )}
    </form>
  )
}

export function TaskRow({ t, onToggle, onOpen, selected, onSelect }: { t: Task; onToggle: () => void; onOpen: () => void; selected?: boolean; onSelect?: (v: boolean) => void }) {
  const done = t.status === 'completed'
  const subDone = t.subtasks.filter((s) => s.completed).length
  return (
    <li className={cn('group flex items-center gap-3 px-3 py-2.5 transition hover:bg-elevated/60', selected && 'bg-accent/5')}>
      {onSelect && <input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} className={cn("hidden h-3.5 w-3.5 accent-[rgb(var(--accent))] group-hover:opacity-100 sm:block", selected ? "opacity-100" : "opacity-0")} aria-label="Select" />}
      <Checkbox checked={done} onChange={onToggle} />
      <button onClick={onOpen} className="min-w-0 flex-1 text-left">
        <div className={cn('flex items-center gap-2 truncate text-sm', done && 'text-faint line-through', t.status === 'cancelled' && 'text-faint line-through')}>
          {t.title}
          {t.created_by_ai && <Sparkles className="h-3 w-3 shrink-0 text-violet" />}
          {t.recurrence !== 'none' && <Repeat className="h-3 w-3 shrink-0 text-faint" />}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
          {t.status === 'in_progress' && <span className="text-accent">In progress</span>}
          {t.project_title && <span>📁 {t.project_title}</span>}
          {t.subtasks.length > 0 && <span>☑ {subDone}/{t.subtasks.length}</span>}
          {t.tags.map((tag) => <span key={tag}>#{tag}</span>)}
          {t.category_name && <span style={{ color: t.category_color ?? undefined }}>● {t.category_name}</span>}
        </div>
      </button>
      {t.deadline && <span className={cn('shrink-0 text-xs', t.is_overdue ? 'font-medium text-danger' : 'text-muted')}>{fmtDate(t.deadline, true)}</span>}
      <span className={cn('chip shrink-0', PRIORITY_STYLE[t.priority])}>{t.priority}</span>
    </li>
  )
}

const COLUMNS: { status: Task['status']; label: string; dot: string }[] = [
  { status: 'pending', label: 'Pending', dot: 'bg-faint' }, { status: 'in_progress', label: 'In Progress', dot: 'bg-accent' },
  { status: 'completed', label: 'Completed', dot: 'bg-success' }, { status: 'cancelled', label: 'Cancelled', dot: 'bg-danger' },
]

function KanbanBoard({ tasks, onOpen }: { tasks: Task[]; onOpen: (t: Task) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const invalidate = useInvalidate()
  const [local, setLocal] = useState(tasks)
  useEffect(() => setLocal(tasks), [tasks])
  const onDragEnd = async (e: DragEndEvent) => {
    const id = Number(e.active.id)
    const status = e.over?.id as Task['status'] | undefined
    const t = local.find((x) => x.id === id)
    if (!t || !status || t.status === status) return
    const col = local.filter((x) => x.status === status)
    const position = (col.length ? Math.max(...col.map((c) => c.position)) : 0) + 1
    setLocal(local.map((x) => (x.id === id ? { ...x, status, position } : x)))
    try { await post('/api/tasks/reorder/', { items: [{ id, status, position }] }); invalidate('tasks', 'projects'); if (status === 'completed') toast.success(`Completed “${t.title}”`) }
    catch (err: any) { toast.error(err.message); setLocal(tasks) }
  }
  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((c) => <KanbanColumn key={c.status} col={c} tasks={local.filter((t) => t.status === c.status).sort((a, b) => a.position - b.position)} onOpen={onOpen} />)}
      </div>
    </DndContext>
  )
}

function KanbanColumn({ col, tasks, onOpen }: { col: (typeof COLUMNS)[number]; tasks: Task[]; onOpen: (t: Task) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.status })
  return (
    <div ref={setNodeRef} className={cn('flex min-h-[200px] flex-col rounded-2xl border border-line/60 bg-surface/40 p-2 transition', isOver && 'border-accent/50 bg-accent/5')}>
      <div className="flex items-center gap-2 px-2 py-1.5 text-sm font-medium"><span className={cn('h-2 w-2 rounded-full', col.dot)} />{col.label}<span className="text-xs text-faint">{tasks.length}</span></div>
      <div className="flex-1 space-y-2 overflow-y-auto">
        {tasks.slice(0, 100).map((t) => <KanbanCard key={t.id} t={t} onOpen={() => onOpen(t)} />)}
      </div>
    </div>
  )
}

function KanbanCard({ t, onOpen }: { t: Task; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: t.id })
  return (
    <div ref={setNodeRef} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cn('card group cursor-pointer p-3 text-sm', isDragging && 'z-50 opacity-80 shadow-glow')} onClick={onOpen}>
      <div className="flex items-start gap-2">
        <span {...listeners} {...attributes} className="mt-0.5 cursor-grab text-faint opacity-40 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}><GripVertical className="h-3.5 w-3.5" /></span>
        <div className="min-w-0 flex-1">
          <div className={cn('font-medium', t.status === 'completed' && 'text-faint line-through')}>{t.title}</div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className={cn('chip', PRIORITY_STYLE[t.priority])}>{t.priority}</span>
            {t.deadline && <span className={cn('text-[11px]', t.is_overdue ? 'text-danger' : 'text-faint')}>{fmtDate(t.deadline)}</span>}
            {t.project_title && <span className="truncate text-[11px] text-faint">📁 {t.project_title}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}

function TaskCalendar({ tasks, onOpen }: { tasks: Task[]; onOpen: (t: Task) => void; onCreate: () => void }) {
  const [month, setMonth] = useState(startOfMonth(new Date()))
  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 6 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 6 }) })
  return (
    <Card className="p-3">
      <div className="mb-3 flex items-center gap-2">
        <Button size="icon" variant="ghost" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft className="h-4 w-4" /></Button>
        <div className="font-display font-semibold">{format(month, 'MMMM yyyy')}</div>
        <Button size="icon" variant="ghost" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight className="h-4 w-4" /></Button>
        <Button size="sm" variant="ghost" onClick={() => setMonth(startOfMonth(new Date()))}>Today</Button>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-line/60 bg-line/40 text-xs">
        {days.slice(0, 7).map((d) => <div key={d.toISOString()} className="bg-surface px-2 py-1.5 text-center font-medium text-faint">{format(d, 'EEE')}</div>)}
        {days.map((d) => {
          const items = tasks.filter((t) => t.deadline && isSameDay(new Date(t.deadline), d))
          return (
            <div key={d.toISOString()} className={cn('min-h-[92px] bg-surface p-1.5', !isSameMonth(d, month) && 'opacity-40')}>
              <div className={cn('mb-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px]', isSameDay(d, new Date()) && 'bg-accent font-bold text-slate-950')}>{format(d, 'd')}</div>
              {items.slice(0, 3).map((t) => (
                <button key={t.id} onClick={() => onOpen(t)} className={cn('mb-0.5 block w-full truncate rounded px-1 py-0.5 text-left', PRIORITY_STYLE[t.priority], t.status === 'completed' && 'line-through opacity-60')}>{t.title}</button>
              ))}
              {items.length > 3 && <div className="px-1 text-[10px] text-faint">+{items.length - 3} more</div>}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function HistoryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const h = useQuery<any[]>({ queryKey: ['tasks', 'history'], queryFn: () => get('/api/tasks/history/'), enabled: open })
  return (
    <Modal open={open} onClose={onClose} title="Task status history">
      {h.isLoading ? <Loading /> : (h.data ?? []).length === 0 ? <Empty title="No history yet" /> : (
        <ul className="space-y-1.5 text-sm">
          {h.data!.map((x) => (
            <li key={x.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{x.task_title}</span>
              <Badge>{STATUS_LABEL[x.from_status] ?? 'new'}</Badge>→<Badge className={x.to_status === 'completed' ? 'bg-success/15 text-success' : ''}>{STATUS_LABEL[x.to_status]}</Badge>
              <span className="w-24 text-right text-[11px] text-faint">{ago(x.changed_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

