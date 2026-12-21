import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import {
  AlertTriangle, ArrowRight, ArrowUp, BookOpen, CalendarClock, CheckCircle2, ChevronRight, Clock, EyeOff, GraduationCap, Info, LayoutGrid,
  Lightbulb, Plus, RefreshCw, Repeat, Sparkles, Target, TrendingUp,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { toast } from '../components/toast'
import { Button, Card, Checkbox, Empty, Loading, Modal, Progress } from '../components/ui'
import { get, post } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useInvalidate } from '../lib/hooks'
import { parseQuick } from '../lib/quickparse'
import type { DayMetrics, Task } from '../lib/types'
import { cn, fmtDate, fmtTime, greeting, minutes, PRIORITY_STYLE } from '../lib/utils'

const SECTIONS: Record<string, string> = {
  today: 'Today', upcoming: 'Coming up', habits: 'Habits', progress: 'Goals & projects', weekly: 'This week', suggestions: 'Suggestions',
}
const DEFAULT = Object.keys(SECTIONS)

export default function Dashboard() {
  const { user, updateSettings } = useAuth()
  const nav = useNavigate()
  const q = useQuery<any>({ queryKey: ['dashboard'], queryFn: () => get('/api/dashboard/'), refetchInterval: 120_000 })
  const overdue = useQuery<Task[]>({ queryKey: ['tasks', { view: 'overdue' }], queryFn: () => get('/api/tasks/?view=overdue') })
  const [ask, setAsk] = useState('')
  const [customize, setCustomize] = useState(false)

  const stored = (user?.settings.dashboard_widgets ?? []).filter((w) => w in SECTIONS)
  const shown = stored.length ? stored : DEFAULT
  if (q.isLoading) return <Loading />
  if (q.error) return <Empty title="Could not load your day" text={(q.error as Error).message} />
  const d = q.data
  const name = user?.profile.display_name || user?.username || ''
  const dueToday = d.schedule.filter((s: any) => s.type === 'task' && s.status !== 'completed').length
  const habitsDue = d.habits.filter((h: any) => h.due_today)
  const isNew = d.counts.total === 0 && d.habits.length === 0 && d.goals.length === 0

  const glance = [
    { label: 'due today', value: dueToday, icon: <CheckCircle2 className="h-3.5 w-3.5" />, to: '/tasks', tone: 'text-accent' },
    { label: 'overdue', value: d.counts.overdue, icon: <AlertTriangle className="h-3.5 w-3.5" />, to: '/tasks', tone: d.counts.overdue ? 'text-danger' : 'text-muted' },
    { label: 'habits done', value: `${habitsDue.filter((h: any) => h.done_today).length}/${habitsDue.length}`, icon: <Repeat className="h-3.5 w-3.5" />, to: '/habits', tone: 'text-success' },
    { label: 'studied today', value: minutes(d.study.today_minutes), icon: <BookOpen className="h-3.5 w-3.5" />, to: '/study', tone: 'text-violet' },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{greeting(name)} 👋</h1>
          <p className="mt-1 text-sm text-muted">{format(new Date(), 'EEEE, d MMMM')}</p>
        </div>
        <Button variant="ghost" size="sm" icon={<LayoutGrid className="h-4 w-4" />} onClick={() => setCustomize(true)} className="shrink-0"><span className="hidden sm:inline">Customize</span></Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {glance.map((g) => (
          <button key={g.label} onClick={() => nav(g.to)} className="flex items-center gap-1.5 rounded-full border border-line/70 bg-surface/70 px-3 py-1.5 text-sm transition hover:border-accent/40">
            <span className={g.tone}>{g.icon}</span><b className="font-semibold">{g.value}</b><span className="text-muted">{g.label}</span>
          </button>
        ))}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); if (ask.trim()) nav('/aria', { state: { prompt: ask.trim() } }) }}
        className="card flex items-center gap-3 p-2 pl-4 transition focus-within:ring-2 focus-within:ring-accent/30">
        <Sparkles className="h-5 w-5 shrink-0 text-accent" />
        <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask Raichu — plan my day, আজকের কাজ সাজাও…"
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
        <Button variant="primary" type="submit" size="sm" disabled={!ask.trim()} aria-label="Ask Raichu"><ArrowUp className="h-4 w-4" /></Button>
      </form>

      {isNew && <Welcome />}

      <div className="grid gap-4 lg:grid-cols-3">
        {shown.includes('today') && <div className="lg:col-span-2"><TodayCard schedule={d.schedule} overdue={overdue.data ?? []} /></div>}
        <div className={cn('space-y-4', !shown.includes('today') && 'lg:col-span-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0')}>
          {shown.includes('upcoming') && <Upcoming items={d.deadlines.filter((x: any) => !(x.type === 'task' && new Date(x.due).toDateString() === new Date().toDateString()))} />}
          {shown.includes('habits') && <HabitsCard habits={d.habits} />}
        </div>
      </div>

      {(shown.includes('progress') || shown.includes('weekly') || shown.includes('suggestions')) && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {shown.includes('progress') && <ProgressCard goals={d.goals} projects={d.projects} />}
          {shown.includes('weekly') && <WeekCard week={d.week} definition={d.score_definition} />}
          {shown.includes('suggestions') && <Suggestions rule={d.suggestions} />}
        </div>
      )}

      <Modal open={customize} onClose={() => setCustomize(false)} title="Customize Home" size="sm">
        <p className="mb-3 text-xs text-muted">Choose what appears on your Home screen and in what order.</p>
        <div className="space-y-1.5">
          {[...shown, ...DEFAULT.filter((k) => !shown.includes(k))].map((k) => {
            const on = shown.includes(k)
            const i = shown.indexOf(k)
            const save = (next: string[]) => updateSettings({ dashboard_widgets: next }).catch((e) => toast.error(e.message))
            return (
              <div key={k} className={cn('flex items-center gap-2 rounded-lg border border-line/60 px-3 py-2', !on && 'opacity-50')}>
                <span className="flex-1 text-sm">{SECTIONS[k]}</span>
                {on && <Button size="icon" variant="ghost" disabled={i === 0} onClick={() => { const n = [...shown]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; save(n) }} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></Button>}
                <Button size="sm" variant="ghost" onClick={() => save(on ? shown.filter((x) => x !== k) : [...shown, k])}>{on ? <EyeOff className="h-3.5 w-3.5" /> : 'Show'}</Button>
              </div>
            )
          })}
        </div>
      </Modal>
    </div>
  )
}

function Section({ title, icon, action, children, className }: { title: string; icon: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <div className="flex items-center justify-between px-4 pb-1 pt-3.5">
        <div className="flex items-center gap-2 h-section"><span className="text-accent">{icon}</span>{title}</div>
        {action}
      </div>
      <div className="flex-1 px-2 pb-2">{children}</div>
    </Card>
  )
}

function SeeAll({ to }: { to: string }) {
  const nav = useNavigate()
  return <button onClick={() => nav(to)} className="flex items-center gap-0.5 text-xs text-muted hover:text-accent">See all<ChevronRight className="h-3.5 w-3.5" /></button>
}

function TodayCard({ schedule, overdue }: { schedule: any[]; overdue: Task[] }) {
  const nav = useNavigate()
  const invalidate = useInvalidate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const complete = async (id: number, title: string) => {
    try { await post(`/api/tasks/${id}/complete/`); toast.success(`Done: ${title} ✓`); invalidate('tasks', 'projects', 'goals') } catch (e: any) { toast.error(e.message) }
  }
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    const p = parseQuick(text)
    const end = new Date(); end.setHours(23, 59, 0, 0)
    try {
      await post('/api/tasks/', { title: p.title || text.trim(), deadline: (p.deadline ?? end).toISOString(), priority: p.priority ?? 'medium', tag_names: p.tags, recurrence: p.recurrence ?? 'none' })
      setText(''); invalidate('tasks')
    } catch (err: any) { toast.error(err.message) } finally { setBusy(false) }
  }
  const now = Date.now()
  return (
    <Section title="Today" icon={<CalendarClock className="h-4 w-4" />} action={<SeeAll to="/calendar" />} className="h-full">
      <form onSubmit={add} className="mx-2 mb-2 mt-1 flex items-center gap-2 rounded-lg border border-dashed border-line px-3 focus-within:border-accent/60">
        <Plus className="h-4 w-4 shrink-0 text-faint" />
        <input value={text} onChange={(e) => setText(e.target.value)} disabled={busy} placeholder="Add a task for today — press Enter"
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
      </form>
      {overdue.length > 0 && (
        <div className="mb-1">
          <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-danger">Overdue</div>
          {overdue.slice(0, 5).map((t) => (
            <Row key={`o${t.id}`} check={() => complete(t.id, t.title)} onClick={() => nav(`/tasks?open=${t.id}`)} title={t.title}
              meta={<span className="text-danger">{fmtDate(t.deadline, true)}</span>} priority={t.priority} />
          ))}
          {overdue.length > 5 && <button onClick={() => nav('/tasks')} className="px-2 py-1 text-xs text-muted hover:text-accent">+{overdue.length - 5} more overdue</button>}
        </div>
      )}
      {schedule.length === 0 && overdue.length === 0 && (
        <div className="px-4 py-8 text-center text-sm text-muted">Nothing planned for today. Add a task above, or ask Raichu to plan your day.</div>
      )}
      {schedule.length > 0 && overdue.length > 0 && <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-faint">Schedule</div>}
      {schedule.map((s) => {
        if (s.type === 'task') {
          return <Row key={`t${s.id}`} done={s.status === 'completed'} check={s.status === 'completed' ? undefined : () => complete(s.id, s.title)} onClick={() => nav(`/tasks?open=${s.id}`)}
            title={s.title} time={fmtTime(s.start)} meta="Task" priority={s.priority} />
        }
        const past = new Date(s.end).getTime() < now
        return (
          <button key={`${s.type}${s.id}${s.start}`} onClick={() => nav(s.type === 'study' ? '/study?tab=planner' : '/calendar')}
            className={cn('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-elevated', past && 'opacity-50')}>
            <span className="w-11 shrink-0 text-right font-mono text-xs text-muted">{fmtTime(s.start)}</span>
            <span className="h-7 w-1 shrink-0 rounded-full" style={{ background: s.color ?? 'rgb(var(--accent))' }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{s.title}</span>
              <span className="block text-[11px] text-faint">{s.type === 'study' ? 'Study session' : 'Event'} · until {fmtTime(s.end)}{s.location ? ` · ${s.location}` : ''}</span>
            </span>
          </button>
        )
      })}
    </Section>
  )
}

function Row({ title, time, meta, priority, done, check, onClick }: { title: string; time?: string; meta?: React.ReactNode; priority?: string; done?: boolean; check?: () => void; onClick: () => void }) {
  return (
    <div className="group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-elevated">
      <span className="w-11 shrink-0 text-right font-mono text-xs text-muted">{time ?? ''}</span>
      <Checkbox checked={!!done} onChange={() => check?.()} />
      <button onClick={onClick} className="min-w-0 flex-1 text-left">
        <span className={cn('block truncate text-sm', done && 'text-faint line-through')}>{title}</span>
        {meta && <span className="block text-[11px] text-faint">{meta}</span>}
      </button>
      {priority === 'high' && !done && <span className={cn('chip', PRIORITY_STYLE.high)}>high</span>}
    </div>
  )
}

function Upcoming({ items }: { items: any[] }) {
  const nav = useNavigate()
  const TYPE: Record<string, { label: string; cls: string; to: (x: any) => string }> = {
    task: { label: 'Task', cls: 'bg-elevated text-muted', to: (x) => `/tasks?open=${x.id}` },
    assignment: { label: 'Assignment', cls: 'bg-violet/15 text-violet', to: () => '/study?tab=assignments' },
    exam: { label: 'Exam', cls: 'bg-danger/15 text-danger', to: () => '/study?tab=exams' },
    project: { label: 'Project', cls: 'bg-accent/15 text-accent', to: (x) => `/projects/${x.id}` },
  }
  return (
    <Section title="Coming up" icon={<Clock className="h-4 w-4" />}>
      {items.length === 0 && <div className="px-3 py-5 text-center text-sm text-muted">No deadlines in the next week. 🎉</div>}
      {items.slice(0, 6).map((x) => (
        <button key={`${x.type}${x.id}`} onClick={() => nav(TYPE[x.type].to(x))} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-elevated">
          <span className={cn('chip w-[74px] shrink-0 justify-center', TYPE[x.type].cls)}>{TYPE[x.type].label}</span>
          <span className="min-w-0 flex-1 truncate text-sm">{x.title}</span>
          <span className="shrink-0 text-xs text-muted">{fmtDate(x.due)}</span>
        </button>
      ))}
    </Section>
  )
}

function HabitsCard({ habits }: { habits: any[] }) {
  const invalidate = useInvalidate()
  const nav = useNavigate()
  const due = habits.filter((h) => h.due_today)
  const toggle = async (id: number) => { await post(`/api/habits/${id}/toggle/`); invalidate('habits') }
  return (
    <Section title="Habits" icon={<Repeat className="h-4 w-4" />} action={<SeeAll to="/habits" />}>
      {habits.length === 0 ? (
        <div className="px-3 py-5 text-center text-sm text-muted">No habits yet. <button className="text-accent hover:underline" onClick={() => nav('/habits')}>Create one</button></div>
      ) : due.length === 0 ? <div className="px-3 py-5 text-center text-sm text-muted">Nothing due today.</div> : due.map((h) => (
        <div key={h.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-elevated">
          <Checkbox checked={h.done_today} onChange={() => toggle(h.id)} color={h.color} />
          <span className={cn('flex-1 truncate text-sm', h.done_today && 'text-muted line-through')}>{h.name}</span>
          {h.current_streak > 0 && <span className="text-xs text-warn">🔥 {h.current_streak}</span>}
        </div>
      ))}
    </Section>
  )
}

function ProgressCard({ goals, projects }: { goals: any[]; projects: any[] }) {
  const nav = useNavigate()
  const items = [...goals.map((g) => ({ ...g, kind: 'goal' })), ...projects.map((p) => ({ ...p, kind: 'project' }))].slice(0, 5)
  return (
    <Section title="Goals & projects" icon={<Target className="h-4 w-4" />} action={<SeeAll to="/goals" />}>
      {items.length === 0 && <div className="px-3 py-5 text-center text-sm text-muted">Set a goal or start a project to track progress here.</div>}
      <div className="space-y-3 px-2 py-1">
        {items.map((x) => (
          <button key={`${x.kind}${x.id}`} onClick={() => nav(x.kind === 'goal' ? '/goals' : `/projects/${x.id}`)} className="block w-full text-left">
            <div className="mb-1 flex items-center gap-2 text-sm">
              <span>{x.kind === 'goal' ? '🎯' : '📁'}</span><span className="flex-1 truncate">{x.title}</span><span className="text-xs text-muted">{x.progress}%</span>
            </div>
            <Progress value={x.progress} color={x.color} />
          </button>
        ))}
      </div>
    </Section>
  )
}

function WeekCard({ week, definition }: { week: DayMetrics[]; definition: string }) {
  const data = useMemo(() => week.map((w) => ({ ...w, day: format(new Date(w.date + 'T00:00'), 'EEEEE'), s: w.score ?? 0 })), [week])
  const scored = week.filter((w) => w.score != null)
  const avg = scored.length ? Math.round(scored.reduce((a, w) => a + (w.score ?? 0), 0) / scored.length) : null
  const tasks = week.reduce((a, w) => a + w.tasks_completed, 0)
  const study = week.reduce((a, w) => a + w.study_minutes, 0)
  return (
    <Section title="This week" icon={<TrendingUp className="h-4 w-4" />}
      action={<button className="text-faint hover:text-fg" onClick={() => toast.info(definition)} aria-label="How the score works"><Info className="h-4 w-4" /></button>}>
      <div className="grid grid-cols-3 gap-2 px-2 pb-1 pt-1 text-center">
        <div><div className="font-display text-lg font-semibold">{avg ?? '—'}</div><div className="text-[10px] text-faint">avg score</div></div>
        <div><div className="font-display text-lg font-semibold">{tasks}</div><div className="text-[10px] text-faint">tasks done</div></div>
        <div><div className="font-display text-lg font-semibold">{minutes(study)}</div><div className="text-[10px] text-faint">studied</div></div>
      </div>
      <div className="h-28 px-1">
        <ResponsiveContainer>
          <BarChart data={data}>
            <defs><linearGradient id="wk" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="rgb(var(--accent))" /><stop offset="1" stopColor="rgb(var(--violet))" stopOpacity={0.6} /></linearGradient></defs>
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--faint))', fontSize: 11 }} />
            <Tooltip cursor={{ fill: 'rgb(var(--line) / .3)' }} content={<WeekTip />} />
            <Bar dataKey="s" fill="url(#wk)" radius={[5, 5, 0, 0]} maxBarSize={26} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Section>
  )
}

function WeekTip({ active, payload }: any) {
  if (!active || !payload?.length) return null
  const w = payload[0].payload as DayMetrics
  return (
    <div className="glass rounded-lg px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 font-medium">{format(new Date(w.date + 'T00:00'), 'EEE d MMM')} · score {w.score ?? '—'}</div>
      <div className="text-muted">Tasks {w.tasks_completed}/{w.tasks_relevant} · Habits {w.habits_done}/{w.habits_due} · Study {minutes(w.study_minutes)}</div>
    </div>
  )
}

function Suggestions({ rule }: { rule: { kind: string; text: string; link: string }[] }) {
  const nav = useNavigate()
  const ai = useQuery<any>({ queryKey: ['ai-suggestions'], queryFn: () => get('/api/aria/suggestions/'), staleTime: 30 * 60_000, retry: false })
  const refresh = async () => { await get('/api/aria/suggestions/?refresh=1'); ai.refetch() }
  const items = [...rule.map((r) => ({ ...r, ai: false })), ...((ai.data?.available && ai.data.suggestions) || []).map((s: any) => ({ ...s, ai: true }))].slice(0, 5)
  return (
    <Section title="Suggestions" icon={<Lightbulb className="h-4 w-4" />}
      action={ai.data?.available && <button onClick={refresh} className="text-faint hover:text-fg" aria-label="Refresh suggestions"><RefreshCw className={cn('h-3.5 w-3.5', ai.isFetching && 'animate-spin')} /></button>}>
      {items.length === 0 && <div className="px-3 py-5 text-center text-sm text-muted">{ai.isLoading ? 'Raichu is thinking…' : "You're on track. ✨"}</div>}
      {items.map((s, i) => (
        <button key={i} onClick={() => s.link && nav(s.link)} className="flex w-full gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-elevated">
          {s.ai ? <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet" /> : <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
          <span>{s.text}</span>
        </button>
      ))}
    </Section>
  )
}

function Welcome() {
  const nav = useNavigate()
  const steps = [
    { icon: <CheckCircle2 className="h-5 w-5" />, title: 'Add your first task', text: 'Use the Today box below or the + button.', to: '/tasks' },
    { icon: <GraduationCap className="h-5 w-5" />, title: 'Add your subjects', text: 'Track classes, exams and study time.', to: '/study' },
    { icon: <Repeat className="h-5 w-5" />, title: 'Start a habit', text: 'Small daily wins build streaks.', to: '/habits' },
    { icon: <Sparkles className="h-5 w-5" />, title: 'Talk to Raichu', text: 'Ask it to plan your week.', to: '/aria' },
  ]
  return (
    <Card className="p-5">
      <div className="font-display text-lg font-semibold">Welcome to LIFE OS 👋</div>
      <p className="mt-0.5 text-sm text-muted">Four quick steps to get set up:</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => (
          <button key={s.title} onClick={() => nav(s.to)} className="group flex items-start gap-3 rounded-xl border border-line/60 p-3 text-left transition hover:border-accent/50 hover:bg-elevated/60">
            <span className="rounded-lg bg-accent/10 p-2 text-accent">{s.icon}</span>
            <span className="min-w-0"><span className="block text-sm font-medium">{i + 1}. {s.title}</span><span className="block text-xs text-muted">{s.text}</span></span>
            <ArrowRight className="ml-auto mt-1 h-4 w-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-accent" />
          </button>
        ))}
      </div>
    </Card>
  )
}
