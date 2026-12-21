import { useQuery } from '@tanstack/react-query'
import { CalendarDays, CheckSquare, FileText, FolderKanban, GraduationCap, Repeat, Sparkles, Target } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, post } from '../lib/api'
import { useInvalidate } from '../lib/hooks'
import { parseQuick } from '../lib/quickparse'
import type { Project, Subject } from '../lib/types'
import { fmtDate, fromLocalInput, PRIORITY_STYLE } from '../lib/utils'
import { toast } from './toast'
import { Badge, Button, Field, Input, Modal, Select, Tabs } from './ui'

type Kind = 'task' | 'note' | 'event' | 'study' | 'goal' | 'project' | 'habit' | 'aria'

export function QuickCreate({ open, onClose, initial = 'task' }: { open: boolean; onClose: () => void; initial?: Kind }) {
  const [kind, setKind] = useState<Kind>(initial)
  const [text, setText] = useState('')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [c, setC] = useState('')
  const [busy, setBusy] = useState(false)
  const invalidate = useInvalidate()
  const nav = useNavigate()
  const projects = useQuery<Project[]>({ queryKey: ['projects', {}], queryFn: () => get('/api/projects/'), enabled: open })
  const subjects = useQuery<Subject[]>({ queryKey: ['subjects', {}], queryFn: () => get('/api/subjects/'), enabled: open && kind === 'study' })

  useEffect(() => { if (open) { setKind(initial); setText(''); setA(''); setB(''); setC('') } }, [open, initial])
  const parsed = useMemo(() => parseQuick(text), [text])

  const submit = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      if (kind === 'task') {
        const proj = parsed.project ? projects.data?.find((p) => p.title.toLowerCase().includes(parsed.project!.toLowerCase())) : undefined
        await post('/api/tasks/', {
          title: parsed.title || text.trim(), deadline: parsed.deadline?.toISOString() ?? null, priority: parsed.priority ?? 'medium',
          tag_names: parsed.tags, project: proj?.id ?? null, recurrence: parsed.recurrence ?? 'none',
        })
        invalidate('tasks', 'projects')
        toast.success('Task created', { label: 'View', run: () => nav('/tasks') })
      } else if (kind === 'note') {
        const n = await post('/api/notes/', { title: text.trim(), content: a ? `<p>${a.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch]!).replace(/\n/g, '<br>')}</p>` : '' })
        invalidate('notes')
        toast.success('Note created', { label: 'Open', run: () => nav(`/notes?open=${n.id}`) })
      } else if (kind === 'event') {
        if (!a || !b) throw new Error('Start and end are required')
        const r = await post('/api/events/conflicts/', { start: fromLocalInput(a), end: fromLocalInput(b) })
        if (r.length && !confirm(`This overlaps: ${r.map((x: any) => x.title).join(', ')}. Create anyway?`)) { setBusy(false); return }
        await post('/api/events/', { title: text.trim(), start: fromLocalInput(a), end: fromLocalInput(b), location: c })
        invalidate('events')
        toast.success('Event created', { label: 'Calendar', run: () => nav('/calendar') })
      } else if (kind === 'study') {
        await post('/api/study-sessions/', { title: text.trim(), subject: a || null, scheduled_start: b ? fromLocalInput(b) : null, planned_minutes: Number(c) || 60, status: 'planned' })
        invalidate('study-sessions')
        toast.success('Study session planned')
      } else if (kind === 'goal') {
        await post('/api/goals/', { title: text.trim(), kind: a || 'personal', target_date: b || null })
        invalidate('goals')
        toast.success('Goal created')
      } else if (kind === 'project') {
        const p = await post('/api/projects/', { title: text.trim(), deadline: a || null, description: b })
        invalidate('projects')
        toast.success('Project created', { label: 'Open', run: () => nav(`/projects/${p.id}`) })
      } else if (kind === 'habit') {
        await post('/api/habits/', { name: text.trim(), frequency: a || 'daily', times_per_week: Number(b) || 7 })
        invalidate('habits')
        toast.success('Habit created')
      } else if (kind === 'aria') {
        onClose()
        nav('/aria', { state: { prompt: text.trim() } })
        return
      }
      onClose()
    } catch (e: any) {
      toast.error(e.message)
    } finally { setBusy(false) }
  }

  const tabs: { value: Kind; label: React.ReactNode }[] = [
    { value: 'task', label: <><CheckSquare className="h-3.5 w-3.5" />Task</> }, { value: 'note', label: <><FileText className="h-3.5 w-3.5" />Note</> },
    { value: 'event', label: <><CalendarDays className="h-3.5 w-3.5" />Event</> }, { value: 'study', label: <><GraduationCap className="h-3.5 w-3.5" />Study</> },
    { value: 'goal', label: <><Target className="h-3.5 w-3.5" />Goal</> }, { value: 'project', label: <><FolderKanban className="h-3.5 w-3.5" />Project</> },
    { value: 'habit', label: <><Repeat className="h-3.5 w-3.5" />Habit</> }, { value: 'aria', label: <><Sparkles className="h-3.5 w-3.5" />Ask Raichu</> },
  ]
  const placeholder = {
    task: 'e.g. Submit lab report tomorrow 9pm !high #uni @Portfolio', note: 'Note title', event: 'Event title', study: 'What will you study?',
    goal: 'Goal, e.g. Finish semester with CGPA 3.8+', project: 'Project name', habit: 'Habit, e.g. Read 20 pages', aria: 'e.g. আগামীকালের রুটিন তৈরি করো',
  }[kind]

  return (
    <Modal open={open} onClose={onClose} title="Quick create" size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit} disabled={!text.trim()}>{kind === 'aria' ? 'Send to Raichu' : 'Create'}</Button></>}>
      <Tabs tabs={tabs} value={kind} onChange={setKind} className="mb-4 w-full" />
      <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="h-11 text-base"
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }} />
      {kind === 'task' && text && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span className="text-faint">Will create:</span>
          <span className="font-medium text-fg">{parsed.title || '—'}</span>
          {parsed.deadline && <Badge className="bg-accent/10 text-accent">Due {fmtDate(parsed.deadline, true)}</Badge>}
          {parsed.priority && <Badge className={PRIORITY_STYLE[parsed.priority]}>{parsed.priority}</Badge>}
          {parsed.recurrence && <Badge>repeats {parsed.recurrence}</Badge>}
          {parsed.tags.map((t) => <Badge key={t}>#{t}</Badge>)}
          {parsed.project && <Badge className="bg-violet/10 text-violet">@{parsed.project}</Badge>}
        </div>
      )}
      {kind === 'task' && <p className="mt-3 text-xs text-faint">Tip: dates (today, tomorrow, fri, in 3 days, 2026-12-30), times (9pm, 21:00), !high, #tag, @project, “every day”.</p>}
      {kind === 'note' && <Field label="Content" className="mt-3"><textarea className="input min-h-[120px]" value={a} onChange={(e) => setA(e.target.value)} /></Field>}
      {kind === 'event' && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Start"><Input type="datetime-local" value={a} onChange={(e) => { setA(e.target.value); if (!b && e.target.value) { const d = new Date(e.target.value); d.setHours(d.getHours() + 1); setB(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)) } }} /></Field>
          <Field label="End"><Input type="datetime-local" value={b} onChange={(e) => setB(e.target.value)} /></Field>
          <Field label="Location"><Input value={c} onChange={(e) => setC(e.target.value)} /></Field>
        </div>
      )}
      {kind === 'study' && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Subject"><Select value={a} onChange={(e) => setA(e.target.value)}><option value="">—</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.code ? `${s.code} · ` : ''}{s.name}</option>)}</Select></Field>
          <Field label="When"><Input type="datetime-local" value={b} onChange={(e) => setB(e.target.value)} /></Field>
          <Field label="Minutes"><Input type="number" min={5} value={c} placeholder="60" onChange={(e) => setC(e.target.value)} /></Field>
        </div>
      )}
      {kind === 'goal' && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Type"><Select value={a} onChange={(e) => setA(e.target.value)}>{['personal', 'academic', 'professional', 'short_term', 'long_term'].map((k) => <option key={k} value={k}>{k.replace('_', '-')}</option>)}</Select></Field>
          <Field label="Target date"><Input type="date" value={b} onChange={(e) => setB(e.target.value)} /></Field>
        </div>
      )}
      {kind === 'project' && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Deadline"><Input type="date" value={a} onChange={(e) => setA(e.target.value)} /></Field>
          <Field label="Description"><Input value={b} onChange={(e) => setB(e.target.value)} /></Field>
        </div>
      )}
      {kind === 'habit' && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Frequency"><Select value={a} onChange={(e) => setA(e.target.value)}><option value="daily">Daily</option><option value="weekly">N times per week</option></Select></Field>
          {a === 'weekly' && <Field label="Times per week"><Input type="number" min={1} max={7} value={b} onChange={(e) => setB(e.target.value)} /></Field>}
        </div>
      )}
      {kind === 'aria' && <p className="mt-3 text-xs text-faint">Raichu understands English and Bangla and can create, update and organize items for you.</p>}
    </Modal>
  )
}
