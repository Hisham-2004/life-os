import { useQuery } from '@tanstack/react-query'
import { BookOpen, CalendarClock, Check, ClipboardList, Coffee, GraduationCap, Pause, Pencil, Play, Plus, RotateCcw, Timer, Trash2, Trophy } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from '../components/toast'
import { Badge, Button, Card, CardHeader, Checkbox, ColorPicker, Confirm, Empty, Field, Input, Loading, Modal, PageHeader, Progress, Ring, Select, Stat, Tabs, Textarea } from '../components/ui'
import { get, post } from '../lib/api'
import { useAuth } from '../lib/auth'
import { requestNotificationPermission, showSystemNotification } from '../lib/native'
import { useCrud, useInvalidate, useList, useLocalStorage } from '../lib/hooks'
import type { Assignment, Exam, RevisionItem, StudySession, Subject } from '../lib/types'
import { cn, COLORS, fmtDate, fromLocalInput, minutes, PRIORITY_STYLE, toLocalInput } from '../lib/utils'

type Tab = 'subjects' | 'planner' | 'timer' | 'assignments' | 'exams'

export default function Study() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'subjects'
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true })
  const subjects = useList<Subject>('subjects')
  const analytics = useQuery<any>({ queryKey: ['analytics', 30], queryFn: () => get('/api/analytics/?days=30') })
  const totalWeek = (subjects.data ?? []).reduce((a, s) => a + s.stats.week_minutes, 0)
  const exams = useList<Exam>('exams')
  const assigns = useList<Assignment>('assignments')
  const upcomingExams = (exams.data ?? []).filter((e) => new Date(e.date) > new Date())
  const openAssign = (assigns.data ?? []).filter((a) => a.status === 'not_started' || a.status === 'in_progress')

  return (
    <div>
      <PageHeader title="Study Center" icon={<GraduationCap className="h-6 w-6" />} subtitle="Subjects, study planning, focus timer, assignments and exams." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Studied this week" value={minutes(totalWeek)} icon={<BookOpen className="h-4 w-4" />} />
        <Stat label="Studied (30 days)" value={minutes(analytics.data?.summary.study_minutes ?? 0)} icon={<Timer className="h-4 w-4" />} tone="violet" />
        <Stat label="Open assignments" value={openAssign.length} icon={<ClipboardList className="h-4 w-4" />} tone="warn" />
        <Stat label="Upcoming exams" value={upcomingExams.length} icon={<Trophy className="h-4 w-4" />} tone="danger" hint={upcomingExams[0] ? `Next: ${upcomingExams[0].title} · ${fmtDate(upcomingExams[0].date)}` : undefined} />
      </div>
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { value: 'subjects', label: 'Subjects', count: subjects.data?.length }, { value: 'planner', label: 'Study planner' }, { value: 'timer', label: 'Focus timer' },
        { value: 'assignments', label: 'Assignments', count: openAssign.length }, { value: 'exams', label: 'Exams & revision', count: upcomingExams.length },
      ]} />
      {tab === 'subjects' && <Subjects list={subjects.data} loading={subjects.isLoading} bySubject={analytics.data?.study_by_subject ?? []} />}
      {tab === 'planner' && <Planner subjects={subjects.data ?? []} />}
      {tab === 'timer' && <FocusTimer subjects={subjects.data ?? []} />}
      {tab === 'assignments' && <Assignments subjects={subjects.data ?? []} />}
      {tab === 'exams' && <Exams subjects={subjects.data ?? []} />}
    </div>
  )
}

function SubjectSelect({ subjects, value, onChange }: { subjects: Subject[]; value: string; onChange: (v: string) => void }) {
  return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">— No subject —</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.code ? `${s.code} · ` : ''}{s.name}</option>)}</Select>
}

// ---------------- Subjects ----------------
function Subjects({ list, loading, bySubject }: { list?: Subject[]; loading: boolean; bySubject: any[] }) {
  const [edit, setEdit] = useState<Partial<Subject> | null>(null)
  const [del, setDel] = useState<Subject | null>(null)
  const { create, update, remove } = useCrud<Subject>('subjects', 'Subject')
  const save = async () => {
    if (!edit?.name?.trim()) return toast.error('Name is required')
    const body = { ...edit, credits: edit.credits || null }
    if (edit.id) await update.mutateAsync(body as any); else await create.mutateAsync(body)
    setEdit(null)
  }
  if (loading) return <Loading />
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <div>
        <div className="mb-3 flex justify-end"><Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ color: COLORS[(list?.length ?? 0) % COLORS.length], weekly_target_minutes: 300 })}>Add subject</Button></div>
        {list?.length === 0 && <Card><Empty icon={<BookOpen className="h-6 w-6" />} title="No subjects yet" text="Add your courses to track study time, assignments and exams per subject." /></Card>}
        <div className="grid gap-3 sm:grid-cols-2">
          {list?.map((s) => (
            <Card key={s.id} className="group p-4">
              <div className="flex items-start gap-3">
                <span className="mt-1 h-10 w-1.5 rounded-full" style={{ background: s.color }} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-faint">{s.code}{s.semester && ` · ${s.semester}`}</div>
                  <div className="truncate font-medium">{s.name}</div>
                  {s.instructor && <div className="truncate text-xs text-muted">{s.instructor}</div>}
                </div>
                <div className="flex opacity-0 transition group-hover:opacity-100">
                  <Button size="icon" variant="ghost" onClick={() => setEdit(s)}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button size="icon" variant="ghost" onClick={() => setDel(s)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
              <div className="mt-3 space-y-1.5">
                <div className="flex justify-between text-xs"><span className="text-muted">This week</span><span>{minutes(s.stats.week_minutes)}{s.weekly_target_minutes ? ` / ${minutes(s.weekly_target_minutes)}` : ''}</span></div>
                {s.weekly_target_minutes > 0 && <Progress value={(100 * s.stats.week_minutes) / s.weekly_target_minutes} color={s.color} />}
                <div className="flex gap-3 pt-1 text-[11px] text-faint"><span>Total {minutes(s.stats.total_minutes)}</span><span>{s.stats.open_assignments} open assignment(s)</span><span>{s.stats.upcoming_exams} exam(s)</span></div>
              </div>
            </Card>
          ))}
        </div>
      </div>
      <Card>
        <CardHeader title="Study time by subject" subtitle="Last 30 days" />
        <div className="h-64 px-2 pb-3">
          {bySubject.length === 0 ? <Empty title="No study sessions logged yet" /> : (
            <ResponsiveContainer>
              <BarChart data={bySubject.map((r) => ({ name: r.subject__name ?? 'No subject', minutes: r.minutes, color: r.subject__color ?? '#64748b' }))} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" hide /><YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--muted))', fontSize: 11 }} />
                <Tooltip formatter={(v: any) => minutes(Number(v))} cursor={{ fill: 'rgb(var(--line)/.3)' }} contentStyle={{ background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="minutes" radius={[0, 6, 6, 0]}>{bySubject.map((r, i) => <Cell key={i} fill={r.subject__color ?? '#64748b'} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit subject' : 'New subject'}
        footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>Save</Button></>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Subject name" className="sm:col-span-2"><Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></Field>
            <Field label="Code"><Input value={edit.code ?? ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })} placeholder="CSE 221" /></Field>
            <Field label="Semester"><Input value={edit.semester ?? ''} onChange={(e) => setEdit({ ...edit, semester: e.target.value })} placeholder="Fall 2026" /></Field>
            <Field label="Instructor"><Input value={edit.instructor ?? ''} onChange={(e) => setEdit({ ...edit, instructor: e.target.value })} /></Field>
            <Field label="Credits"><Input type="number" step="0.5" value={edit.credits ?? ''} onChange={(e) => setEdit({ ...edit, credits: e.target.value })} /></Field>
            <Field label="Weekly study target (min)"><Input type="number" min={0} value={edit.weekly_target_minutes ?? 0} onChange={(e) => setEdit({ ...edit, weekly_target_minutes: Number(e.target.value) })} /></Field>
            <Field label="Color"><ColorPicker value={edit.color ?? COLORS[0]} onChange={(c) => setEdit({ ...edit, color: c })} colors={COLORS} /></Field>
            <Field label="Description" className="sm:col-span-2"><Textarea value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
      <Confirm open={!!del} onClose={() => setDel(null)} title={`Delete ${del?.name}?`} text="Sessions, assignments and exams stay but lose their subject link." onConfirm={async () => { await remove.mutateAsync(del!.id); setDel(null) }} />
    </div>
  )
}

// ---------------- Planner ----------------
function Planner({ subjects }: { subjects: Subject[] }) {
  const sessions = useList<StudySession>('study-sessions')
  const { create, update, remove } = useCrud<StudySession>('study-sessions', 'Session')
  const [edit, setEdit] = useState<any>(null)
  const now = new Date()
  const planned = (sessions.data ?? []).filter((s) => s.status === 'planned').sort((a, b) => +new Date(a.scheduled_start ?? 0) - +new Date(b.scheduled_start ?? 0))
  const history = (sessions.data ?? []).filter((s) => s.status !== 'planned').slice(0, 40)
  const save = async () => {
    const body = { ...edit, subject: edit.subject || null, scheduled_start: fromLocalInput(edit.scheduled_start), planned_minutes: Number(edit.planned_minutes) || 60 }
    if (edit.id) await update.mutateAsync(body); else await create.mutateAsync({ ...body, status: 'planned' })
    setEdit(null)
  }
  const complete = async (s: StudySession) => {
    const m = prompt('Minutes actually studied?', String(s.planned_minutes))
    if (m === null) return
    await update.mutateAsync({ id: s.id, status: 'completed', actual_minutes: Number(m) || s.planned_minutes, ended_at: new Date().toISOString() })
    toast.success('Session logged')
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Planned sessions" icon={<CalendarClock className="h-4 w-4" />} action={<Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEdit({ subject: '', title: '', target: '', scheduled_start: toLocalInput(new Date(Date.now() + 3600e3).toISOString()), planned_minutes: 60 })}>Plan session</Button>} />
        <div className="space-y-1 px-3 pb-3">
          {planned.length === 0 && <Empty title="No planned sessions" text="Plan a session or ask Raichu to build a study plan around your free time." />}
          {planned.map((s) => {
            const late = s.scheduled_start && new Date(s.scheduled_start) < now
            return (
              <div key={s.id} className="group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-elevated">
                <span className="h-8 w-1 rounded-full" style={{ background: s.subject_color ?? 'rgb(var(--accent))' }} />
                <button className="min-w-0 flex-1 text-left" onClick={() => setEdit({ ...s, subject: s.subject ?? '', scheduled_start: toLocalInput(s.scheduled_start) })}>
                  <div className="truncate text-sm">{s.title || s.subject_name || 'Study session'}</div>
                  <div className={cn('text-[11px]', late ? 'text-warn' : 'text-faint')}>{fmtDate(s.scheduled_start, true)} · {minutes(s.planned_minutes)}{s.subject_name && s.title ? ` · ${s.subject_name}` : ''}{s.target && ` · ${s.target}`}</div>
                </button>
                <Button size="sm" variant="subtle" icon={<Check className="h-3.5 w-3.5" />} onClick={() => complete(s)}>Done</Button>
                <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: s.id, status: 'skipped' })}>Skip</Button>
              </div>
            )
          })}
        </div>
      </Card>
      <Card>
        <CardHeader title="Study history" icon={<BookOpen className="h-4 w-4" />} />
        <div className="max-h-[520px] space-y-1 overflow-y-auto px-3 pb-3">
          {history.length === 0 && <Empty title="No sessions yet" text="Use the focus timer or mark planned sessions as done." />}
          {history.map((s) => (
            <div key={s.id} className="group flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm">
              <span className="h-2 w-2 rounded-full" style={{ background: s.subject_color ?? 'rgb(var(--faint))' }} />
              <span className="min-w-0 flex-1 truncate">{s.title || s.subject_name || 'Study'}</span>
              <Badge className={s.status === 'completed' ? 'bg-success/15 text-success' : ''}>{s.status === 'completed' ? minutes(s.actual_minutes) : 'skipped'}</Badge>
              <span className="w-24 text-right text-[11px] text-faint">{fmtDate(s.ended_at ?? s.scheduled_start)}</span>
              <button className="text-faint opacity-0 hover:text-danger group-hover:opacity-100" onClick={() => remove.mutate(s.id)} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit session' : 'Plan a study session'}
        footer={<>{edit?.id && <Button variant="ghost" className="mr-auto text-danger" onClick={async () => { await remove.mutateAsync(edit.id); setEdit(null) }}>Delete</Button>}<Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Subject"><SubjectSelect subjects={subjects} value={String(edit.subject ?? '')} onChange={(v) => setEdit({ ...edit, subject: v })} /></Field>
            <Field label="Title"><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="Chapter 4 practice" /></Field>
            <Field label="When"><Input type="datetime-local" value={edit.scheduled_start} onChange={(e) => setEdit({ ...edit, scheduled_start: e.target.value })} /></Field>
            <Field label="Duration (min)"><Input type="number" min={5} value={edit.planned_minutes} onChange={(e) => setEdit({ ...edit, planned_minutes: e.target.value })} /></Field>
            <Field label="Target" className="sm:col-span-2"><Input value={edit.target} onChange={(e) => setEdit({ ...edit, target: e.target.value })} placeholder="What will you cover?" /></Field>
          </div>
        )}
      </Modal>
    </div>
  )
}

// ---------------- Focus timer ----------------
type TimerState = { mode: 'focus' | 'short' | 'long' | 'custom'; total: number; endsAt: number | null; remaining: number; subject: string; title: string; started: number | null; cycles: number }

function beep() {
  try {
    const ctx = new AudioContext()
    ;[0, 0.25, 0.5].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination)
      g.gain.setValueAtTime(0.15, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2)
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.22)
    })
  } catch { /* no audio */ }
}

function FocusTimer({ subjects }: { subjects: Subject[] }) {
  const { user } = useAuth()
  const st = user!.settings
  const durations = { focus: st.pomodoro_minutes, short: st.short_break_minutes, long: st.long_break_minutes, custom: 45 }
  const [t, setT] = useLocalStorage<TimerState>('lifeos-timer', { mode: 'focus', total: durations.focus * 60, endsAt: null, remaining: durations.focus * 60, subject: '', title: '', started: null, cycles: 0 })
  const [customMin, setCustomMin] = useState(45)
  const [, force] = useState(0)
  const invalidate = useInvalidate()
  const logging = useRef(false)

  const remaining = t.endsAt ? Math.max(0, Math.round((t.endsAt - Date.now()) / 1000)) : t.remaining
  useEffect(() => { if (!t.endsAt) return; const i = setInterval(() => force((x) => x + 1), 500); return () => clearInterval(i) }, [t.endsAt])
  useEffect(() => { document.title = t.endsAt ? `${fmt(remaining)} · ${t.mode === 'focus' || t.mode === 'custom' ? 'Focus' : 'Break'} — LIFE OS` : 'LIFE OS'; return () => { document.title = 'LIFE OS' } }, [remaining, t.endsAt, t.mode])

  useEffect(() => {
    if (t.endsAt && remaining === 0 && !logging.current) {
      logging.current = true
      beep()
      const isFocus = t.mode === 'focus' || t.mode === 'custom'
      const finish = async () => {
        if (isFocus) {
          const mins = Math.round(t.total / 60)
          try {
            await post('/api/study-sessions/log/', { minutes: mins, subject: t.subject || null, title: t.title, mode: t.mode === 'focus' ? 'pomodoro' : 'custom', started_at: t.started ? new Date(t.started).toISOString() : undefined })
            invalidate('study-sessions', 'subjects')
            toast.success(`Logged ${mins} min of focus. Take a break!`)
          } catch (e: any) { toast.error(`Could not log session: ${e.message}`) }
          showSystemNotification(Date.now(), 'Focus session complete', 'Time for a break.')
          const cycles = t.cycles + 1
          const next = cycles % 4 === 0 ? 'long' : 'short'
          setT({ ...t, mode: next, total: durations[next] * 60, remaining: durations[next] * 60, endsAt: null, started: null, cycles })
        } else {
          showSystemNotification(Date.now(), 'Break over', 'Ready for the next focus session?')
          setT({ ...t, mode: 'focus', total: durations.focus * 60, remaining: durations.focus * 60, endsAt: null, started: null })
        }
        logging.current = false
      }
      finish()
    }
  }, [remaining, t]) // eslint-disable-line

  const setMode = (mode: TimerState['mode']) => { const secs = (mode === 'custom' ? customMin : durations[mode]) * 60; setT({ ...t, mode, total: secs, remaining: secs, endsAt: null, started: null }) }
  const start = () => setT({ ...t, endsAt: Date.now() + remaining * 1000, started: t.started ?? Date.now() })
  const pause = () => setT({ ...t, endsAt: null, remaining })
  const reset = () => setT({ ...t, endsAt: null, remaining: t.total, started: null })
  const stopAndLog = async () => {
    const mins = Math.round((t.total - remaining) / 60)
    if (mins < 1) return reset()
    await post('/api/study-sessions/log/', { minutes: mins, subject: t.subject || null, title: t.title, mode: t.mode === 'focus' ? 'pomodoro' : 'custom' })
    invalidate('study-sessions', 'subjects')
    toast.success(`Logged ${mins} min`)
    reset()
  }
  const pct = 100 * (1 - remaining / Math.max(1, t.total))
  const isFocus = t.mode === 'focus' || t.mode === 'custom'

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <Card className="flex flex-col items-center p-6 sm:p-10">
        <Tabs value={t.mode} onChange={setMode} tabs={[{ value: 'focus', label: `Pomodoro ${durations.focus}m` }, { value: 'short', label: `Short break` }, { value: 'long', label: 'Long break' }, { value: 'custom', label: 'Custom' }]} />
        <div className="my-8">
          <Ring value={pct} size={240} stroke={12} label={<span className="font-mono text-5xl tracking-tight">{fmt(remaining)}</span>} sub={<span className="text-sm">{isFocus ? (t.endsAt ? 'Focusing' : 'Ready to focus') : <span className="flex items-center gap-1"><Coffee className="h-3.5 w-3.5" />Break</span>}</span>} />
        </div>
        <div className="flex gap-2">
          {t.endsAt ? <Button size="md" icon={<Pause className="h-4 w-4" />} onClick={pause}>Pause</Button> : <Button variant="primary" icon={<Play className="h-4 w-4" />} onClick={start}>{t.remaining < t.total ? 'Resume' : 'Start'}</Button>}
          <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={reset}>Reset</Button>
          {isFocus && t.remaining < t.total && <Button variant="subtle" onClick={stopAndLog}>Stop & log</Button>}
        </div>
        <div className="mt-4 text-xs text-faint">Completed focus cycles: {t.cycles} · a long break every 4 cycles</div>
      </Card>
      <Card className="space-y-3 p-4">
        <div className="h-section">Session details</div>
        <Field label="Subject"><SubjectSelect subjects={subjects} value={t.subject} onChange={(v) => setT({ ...t, subject: v })} /></Field>
        <Field label="What are you working on?"><Input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} placeholder="e.g. Graph algorithms practice" /></Field>
        {t.mode === 'custom' && !t.endsAt && <Field label="Custom length (min)"><Input type="number" min={1} max={240} value={customMin} onChange={(e) => { const v = Number(e.target.value) || 1; setCustomMin(v); setT({ ...t, total: v * 60, remaining: v * 60 }) }} /></Field>}
        <p className="text-xs text-faint">Focus sessions are saved automatically when the timer ends and count toward your study statistics. The timer keeps running if you navigate away.</p>
        <Button size="sm" variant="ghost" onClick={() => requestNotificationPermission()}>Enable timer alerts</Button>
      </Card>
    </div>
  )
}
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

// ---------------- Assignments ----------------
function Assignments({ subjects }: { subjects: Subject[] }) {
  const list = useList<Assignment>('assignments')
  const { create, update, remove } = useCrud<Assignment>('assignments', 'Assignment')
  const [edit, setEdit] = useState<any>(null)
  const [show, setShow] = useState<'open' | 'all'>('open')
  const items = (list.data ?? []).filter((a) => show === 'all' || ['not_started', 'in_progress'].includes(a.status))
  const save = async () => {
    const body = { ...edit, subject: edit.subject || null, due_at: fromLocalInput(edit.due_at) }
    if (edit.id) await update.mutateAsync(body); else await create.mutateAsync(body)
    setEdit(null)
  }
  return (
    <Card>
      <CardHeader title="Assignments" action={<div className="flex gap-2"><Tabs value={show} onChange={setShow} tabs={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} /><Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEdit({ title: '', subject: '', due_at: '', priority: 'medium', status: 'not_started', description: '', grade: '' })}>Add</Button></div>} />
      <div className="px-3 pb-3">
        {items.length === 0 && <Empty title="No assignments" />}
        {items.map((a) => {
          const overdue = a.due_at && new Date(a.due_at) < new Date() && ['not_started', 'in_progress'].includes(a.status)
          return (
            <div key={a.id} className="group flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-elevated">
              <Checkbox checked={['submitted', 'graded'].includes(a.status)} onChange={(v) => update.mutate({ id: a.id, status: v ? 'submitted' : 'in_progress' })} />
              <button className="min-w-0 flex-1 text-left" onClick={() => setEdit({ ...a, subject: a.subject ?? '', due_at: toLocalInput(a.due_at) })}>
                <div className={cn('truncate text-sm', ['submitted', 'graded'].includes(a.status) && 'text-faint line-through')}>{a.title}</div>
                <div className="text-[11px] text-faint">{a.subject_name && <span style={{ color: a.subject_color ?? undefined }}>{a.subject_name} · </span>}{a.status.replace('_', ' ')}{a.grade && ` · grade ${a.grade}`}</div>
              </button>
              {a.due_at && <span className={cn('text-xs', overdue ? 'font-medium text-danger' : 'text-muted')}>{fmtDate(a.due_at, true)}</span>}
              <span className={cn('chip', PRIORITY_STYLE[a.priority])}>{a.priority}</span>
            </div>
          )
        })}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit assignment' : 'New assignment'}
        footer={<>{edit?.id && <Button variant="ghost" className="mr-auto text-danger" onClick={async () => { await remove.mutateAsync(edit.id); setEdit(null) }}>Delete</Button>}<Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title" className="sm:col-span-2"><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} autoFocus /></Field>
            <Field label="Subject"><SubjectSelect subjects={subjects} value={String(edit.subject ?? '')} onChange={(v) => setEdit({ ...edit, subject: v })} /></Field>
            <Field label="Due"><Input type="datetime-local" value={edit.due_at} onChange={(e) => setEdit({ ...edit, due_at: e.target.value })} /></Field>
            <Field label="Status"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="submitted">Submitted</option><option value="graded">Graded</option></Select></Field>
            <Field label="Priority"><Select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
            <Field label="Grade"><Input value={edit.grade} onChange={(e) => setEdit({ ...edit, grade: e.target.value })} /></Field>
            <Field label="Details" className="sm:col-span-2"><Textarea value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </Card>
  )
}

// ---------------- Exams & revision ----------------
function Exams({ subjects }: { subjects: Subject[] }) {
  const list = useList<Exam>('exams')
  const revision = useList<RevisionItem>('revision-items')
  const { create, update, remove } = useCrud<Exam>('exams', 'Exam')
  const rev = useCrud<RevisionItem>('revision-items', 'Topic')
  const [edit, setEdit] = useState<any>(null)
  const [topic, setTopic] = useState<Record<number, { t: string; d: string }>>({})
  const now = new Date()
  const upcoming = useMemo(() => (list.data ?? []).filter((e) => new Date(e.date) >= now), [list.data]) // eslint-disable-line
  const past = (list.data ?? []).filter((e) => new Date(e.date) < now).reverse()
  const save = async () => {
    if (!edit.title || !edit.date) return toast.error('Title and date are required')
    const body = { ...edit, subject: edit.subject || null, date: fromLocalInput(edit.date) }
    if (edit.id) await update.mutateAsync(body); else await create.mutateAsync(body)
    setEdit(null)
  }
  const ExamCard = ({ e }: { e: Exam }) => {
    const items = (revision.data ?? []).filter((r) => r.exam === e.id)
    const done = items.filter((r) => r.done).length
    const days = Math.ceil((+new Date(e.date) - +now) / 864e5)
    const tp = topic[e.id] ?? { t: '', d: '' }
    return (
      <Card className="p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-danger/10 text-danger">
            <span className="font-display text-lg font-bold leading-none">{days >= 0 ? days : '—'}</span><span className="text-[9px]">{days >= 0 ? 'days' : 'past'}</span>
          </div>
          <button className="min-w-0 flex-1 text-left" onClick={() => setEdit({ ...e, subject: e.subject ?? '', date: toLocalInput(e.date) })}>
            <div className="text-xs text-faint">{e.exam_type}{e.subject_name && ` · ${e.subject_name}`}</div>
            <div className="font-medium">{e.title}</div>
            <div className="text-xs text-muted">{fmtDate(e.date, true)}{e.location && ` · ${e.location}`}{e.result && ` · result: ${e.result}`}</div>
          </button>
        </div>
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Preparation</span><span>{e.preparation}%</span></div>
          <input type="range" min={0} max={100} step={5} value={e.preparation} onChange={(ev) => update.mutate({ id: e.id, preparation: Number(ev.target.value) })} className="w-full accent-[rgb(var(--accent))]" aria-label="Preparation" />
        </div>
        <div className="mt-3">
          <div className="label">Revision plan {items.length > 0 && `· ${done}/${items.length}`}</div>
          {items.map((r) => (
            <div key={r.id} className="group flex items-center gap-2 py-0.5 text-sm">
              <Checkbox checked={r.done} onChange={(v) => rev.update.mutate({ id: r.id, done: v })} />
              <span className={cn('flex-1', r.done && 'text-faint line-through')}>{r.topic}</span>
              {r.planned_date && <span className="text-[11px] text-faint">{fmtDate(r.planned_date)}</span>}
              <button className="text-faint opacity-0 hover:text-danger group-hover:opacity-100" onClick={() => rev.remove.mutate(r.id)} aria-label="Delete topic"><Trash2 className="h-3 w-3" /></button>
            </div>
          ))}
          <form className="mt-1 flex gap-1.5" onSubmit={async (ev) => { ev.preventDefault(); if (!tp.t.trim()) return; await rev.create.mutateAsync({ exam: e.id, subject: e.subject, topic: tp.t.trim(), planned_date: tp.d || null }); setTopic({ ...topic, [e.id]: { t: '', d: '' } }) }}>
            <Input className="h-8 text-xs" placeholder="Add topic" value={tp.t} onChange={(ev) => setTopic({ ...topic, [e.id]: { ...tp, t: ev.target.value } })} />
            <Input className="h-8 w-36 text-xs" type="date" value={tp.d} onChange={(ev) => setTopic({ ...topic, [e.id]: { ...tp, d: ev.target.value } })} />
            <Button size="sm" type="submit"><Plus className="h-3.5 w-3.5" /></Button>
          </form>
        </div>
      </Card>
    )
  }
  return (
    <div>
      <div className="mb-3 flex justify-end"><Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ title: '', exam_type: 'Midterm', subject: '', date: '', location: '', syllabus: '', preparation: 0, result: '' })}>Add exam</Button></div>
      {list.isLoading ? <Loading /> : upcoming.length === 0 ? <Card><Empty icon={<Trophy className="h-6 w-6" />} title="No upcoming exams" text="Add exams to get countdowns, preparation tracking and revision plans." /></Card> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{upcoming.map((e) => <ExamCard key={e.id} e={e} />)}</div>
      )}
      {past.length > 0 && <><div className="mb-2 mt-6 h-section text-muted">Past exams</div><div className="grid gap-3 opacity-80 md:grid-cols-2 xl:grid-cols-3">{past.slice(0, 9).map((e) => <ExamCard key={e.id} e={e} />)}</div></>}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit exam' : 'New exam'}
        footer={<>{edit?.id && <Button variant="ghost" className="mr-auto text-danger" onClick={async () => { await remove.mutateAsync(edit.id); setEdit(null) }}>Delete</Button>}<Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title" className="sm:col-span-2"><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} autoFocus /></Field>
            <Field label="Type"><Select value={edit.exam_type} onChange={(e) => setEdit({ ...edit, exam_type: e.target.value })}>{['Quiz', 'Class test', 'Midterm', 'Final', 'Lab exam', 'Viva', 'Exam'].map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Subject"><SubjectSelect subjects={subjects} value={String(edit.subject ?? '')} onChange={(v) => setEdit({ ...edit, subject: v })} /></Field>
            <Field label="Date & time"><Input type="datetime-local" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></Field>
            <Field label="Location"><Input value={edit.location} onChange={(e) => setEdit({ ...edit, location: e.target.value })} /></Field>
            <Field label="Result"><Input value={edit.result} onChange={(e) => setEdit({ ...edit, result: e.target.value })} /></Field>
            <Field label="Syllabus" className="sm:col-span-2"><Textarea value={edit.syllabus} onChange={(e) => setEdit({ ...edit, syllabus: e.target.value })} placeholder="Chapters / topics covered" /></Field>
          </div>
        )}
      </Modal>
    </div>
  )
}
