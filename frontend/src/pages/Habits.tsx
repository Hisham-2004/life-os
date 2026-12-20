import { useQuery } from '@tanstack/react-query'
import { addMonths, eachDayOfInterval, endOfMonth, format, isAfter, startOfMonth, subDays } from 'date-fns'
import { Archive, Bell, ChevronLeft, ChevronRight, Flame, Pencil, Plus, Repeat, Trash2, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from '../components/toast'
import { Button, Card, CardHeader, ColorPicker, Confirm, Empty, Field, Input, Loading, Modal, PageHeader, Progress, Select, Stat, Tabs, Textarea } from '../components/ui'
import { get, post } from '../lib/api'
import { useCrud, useInvalidate, useList } from '../lib/hooks'
import type { Habit } from '../lib/types'
import { cn, COLORS, ymd } from '../lib/utils'

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function Habits() {
  const [tab, setTab] = useState<'today' | 'calendar' | 'archived'>('today')
  const list = useList<Habit>('habits')
  const [edit, setEdit] = useState<Habit | 'new' | null>(null)
  const invalidate = useInvalidate()
  const active = (list.data ?? []).filter((h) => !h.archived)
  const due = active.filter((h) => h.stats.due_today)
  const doneToday = due.filter((h) => h.stats.done_today).length
  const best = active.reduce((m, h) => Math.max(m, h.stats.best_streak), 0)
  const avg = active.length ? Math.round(active.reduce((a, h) => a + h.stats.completion_rate_30d, 0) / active.length) : 0

  const toggle = async (h: Habit, date?: string) => {
    try {
      const r = await post(`/api/habits/${h.id}/toggle/`, date ? { date } : {})
      if (r.completed && !date && r.stats.current_streak > 1 && r.stats.current_streak % 7 === 0) toast.success(`🔥 ${r.stats.current_streak}-${r.stats.streak_unit} streak on “${h.name}”!`)
      invalidate('habits', 'habit-logs', 'habit-cal')
    } catch (e: any) { toast.error(e.message) }
  }

  return (
    <div>
      <PageHeader title="Habit Tracker" icon={<Repeat className="h-6 w-6" />} subtitle="Build consistency with daily check-ins and streaks."
        actions={<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>New habit</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Done today" value={`${doneToday}/${due.length}`} icon={<Repeat className="h-4 w-4" />} />
        <Stat label="Active habits" value={active.length} icon={<Flame className="h-4 w-4" />} tone="warn" />
        <Stat label="Best streak" value={best} icon={<Trophy className="h-4 w-4" />} tone="violet" />
        <Stat label="30-day consistency" value={`${avg}%`} icon={<Repeat className="h-4 w-4" />} tone="success" hint="Check-ins ÷ due days" />
      </div>
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'today', label: 'Habits' }, { value: 'calendar', label: 'Calendar' }, { value: 'archived', label: <><Archive className="h-3.5 w-3.5" />Archived</> }]} />
      {list.isLoading ? <Loading /> : tab === 'calendar' ? <HabitCalendar habits={active} /> : (
        (() => {
          const items = tab === 'archived' ? (list.data ?? []).filter((h) => h.archived) : active
          if (!items.length) return <Card><Empty icon={<Repeat className="h-6 w-6" />} title={tab === 'archived' ? 'No archived habits' : 'No habits yet'} text="Start small: one habit you can do every day." action={tab !== 'archived' && <Button variant="subtle" onClick={() => setEdit('new')}>Create habit</Button>} /></Card>
          return <div className="grid gap-3 lg:grid-cols-2">{items.map((h) => <HabitCard key={h.id} h={h} onToggle={toggle} onEdit={() => setEdit(h)} />)}</div>
        })()
      )}
      <HabitModal habit={edit} onClose={() => setEdit(null)} />
    </div>
  )
}

function HabitCard({ h, onToggle, onEdit }: { h: Habit; onToggle: (h: Habit, d?: string) => void; onEdit: () => void }) {
  const logs = useQuery<{ date: string }[]>({ queryKey: ['habit-logs', h.id], queryFn: () => get(`/api/habits/${h.id}/logs/?days=120`) })
  const doneSet = new Set((logs.data ?? []).map((l) => l.date))
  const today = new Date()
  const last7 = Array.from({ length: 7 }, (_, i) => subDays(today, 6 - i))
  const weeks = 17
  const grid = Array.from({ length: weeks * 7 }, (_, i) => subDays(today, weeks * 7 - 1 - i))
  const freq = h.frequency === 'daily' ? 'Every day' : h.frequency === 'weekly' ? `${h.times_per_week}× per week` : h.weekdays.map((d) => WD[d]).join(', ')
  return (
    <Card className="group p-4">
      <div className="flex items-start gap-3">
        <button onClick={() => h.stats.due_today && onToggle(h)} disabled={!h.stats.due_today || h.archived}
          className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 text-lg transition', h.stats.done_today ? 'border-transparent text-slate-950' : 'border-line hover:border-accent/60', !h.stats.due_today && 'opacity-40')}
          style={h.stats.done_today ? { background: h.color } : undefined} aria-label={h.stats.done_today ? 'Undo check-in' : 'Check in'}>
          {h.stats.done_today ? '✓' : ''}
        </button>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{h.name}</div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
            <span>{freq}</span>
            {h.reminder_time && <span className="flex items-center gap-0.5"><Bell className="h-3 w-3" />{h.reminder_time.slice(0, 5)}</span>}
            {!h.stats.due_today && <span>Not due today</span>}
          </div>
        </div>
        <div className="text-right">
          <div className="flex items-center gap-1 font-display text-lg font-semibold text-warn"><Flame className="h-4 w-4" />{h.stats.current_streak}</div>
          <div className="text-[10px] text-faint">{h.stats.streak_unit} · best {h.stats.best_streak}</div>
        </div>
        <Button size="icon" variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={onEdit}><Pencil className="h-3.5 w-3.5" /></Button>
      </div>
      <div className="mt-3 flex gap-1.5">
        {last7.map((d) => {
          const k = ymd(d)
          const done = doneSet.has(k)
          return (
            <button key={k} onClick={() => onToggle(h, k)} disabled={h.archived} className="flex flex-1 flex-col items-center gap-1" title={format(d, 'EEE d MMM')}>
              <span className="text-[10px] text-faint">{format(d, 'EEEEE')}</span>
              <span className={cn('h-7 w-full rounded-md border transition', done ? 'border-transparent' : 'border-line/70 hover:border-accent/50')} style={done ? { background: h.color } : undefined} />
            </button>
          )
        })}
      </div>
      <div className="mt-3 grid grid-flow-col grid-rows-7 gap-[3px]" aria-label="Last 17 weeks">
        {grid.map((d) => <span key={+d} title={format(d, 'd MMM')} className="h-2.5 w-full rounded-[2px]" style={{ background: doneSet.has(ymd(d)) ? h.color : 'rgb(var(--line) / .5)' }} />)}
      </div>
      <div className="mt-3"><div className="mb-1 flex justify-between text-xs"><span className="text-muted">30-day completion</span><span>{h.stats.completion_rate_30d}%</span></div><Progress value={h.stats.completion_rate_30d} color={h.color} /></div>
    </Card>
  )
}

function HabitCalendar({ habits }: { habits: Habit[] }) {
  const [month, setMonth] = useState(startOfMonth(new Date()))
  const key = format(month, 'yyyy-MM')
  const logs = useQuery<{ habit_id: number; date: string }[]>({ queryKey: ['habit-cal', key], queryFn: () => get(`/api/habits/calendar/?month=${key}`) })
  const days = eachDayOfInterval({ start: month, end: endOfMonth(month) })
  const set = new Set((logs.data ?? []).map((l) => `${l.habit_id}-${l.date}`))
  return (
    <Card className="overflow-x-auto">
      <CardHeader title={format(month, 'MMMM yyyy')} action={<div className="flex gap-1"><Button size="icon" variant="ghost" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft className="h-4 w-4" /></Button><Button size="icon" variant="ghost" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight className="h-4 w-4" /></Button></div>} />
      {habits.length === 0 ? <Empty title="No habits" /> : (
        <table className="mx-4 mb-4 text-xs">
          <thead><tr><th className="sticky left-0 bg-surface pr-3 text-left font-medium text-muted">Habit</th>{days.map((d) => <th key={+d} className="w-6 px-0.5 text-center font-normal text-faint">{format(d, 'd')}</th>)}<th className="pl-3 text-faint">Total</th></tr></thead>
          <tbody>
            {habits.map((h) => {
              const total = days.filter((d) => set.has(`${h.id}-${ymd(d)}`)).length
              return (
                <tr key={h.id}>
                  <td className="sticky left-0 max-w-[160px] truncate bg-surface py-1 pr-3">{h.name}</td>
                  {days.map((d) => {
                    const done = set.has(`${h.id}-${ymd(d)}`)
                    return <td key={+d} className="px-0.5 py-1"><span className={cn('block h-5 w-5 rounded', isAfter(d, new Date()) && 'opacity-30')} style={{ background: done ? h.color : 'rgb(var(--line) / .5)' }} /></td>
                  })}
                  <td className="pl-3 text-muted">{total}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </Card>
  )
}

function HabitModal({ habit, onClose }: { habit: Habit | 'new' | null; onClose: () => void }) {
  const [f, setF] = useState<any>(null)
  const [confirm, setConfirm] = useState(false)
  const { create, update, remove } = useCrud<Habit>('habits', 'Habit')
  const goals = useList<any>('goals', { status: 'active' }, { enabled: !!habit })
  useEffect(() => {
    if (habit === 'new') setF({ name: '', description: '', frequency: 'daily', times_per_week: 3, weekdays: [], reminder_time: '', color: COLORS[0], goal: '' })
    else if (habit) setF({ ...habit, reminder_time: habit.reminder_time?.slice(0, 5) ?? '', goal: habit.goal ?? '' })
    else setF(null)
  }, [habit])
  if (!f) return null
  const save = async () => {
    if (!f.name.trim()) return
    if (f.frequency === 'custom' && !f.weekdays.length) return toast.error('Pick at least one weekday')
    const body = { name: f.name, description: f.description, frequency: f.frequency, times_per_week: Number(f.times_per_week) || 1, weekdays: f.weekdays, reminder_time: f.reminder_time || null, color: f.color, goal: f.goal || null, archived: f.archived ?? false }
    if (habit === 'new') await create.mutateAsync(body); else await update.mutateAsync({ id: (habit as Habit).id, ...body })
    onClose()
  }
  return (
    <Modal open={!!habit} onClose={onClose} title={habit === 'new' ? 'New habit' : 'Edit habit'}
      footer={<>
        {habit !== 'new' && <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm(true)}>Delete</Button>}
        {habit !== 'new' && <Button variant="ghost" icon={<Archive className="h-4 w-4" />} onClick={async () => { await update.mutateAsync({ id: (habit as Habit).id, archived: !(habit as Habit).archived }); onClose() }}>{(habit as Habit).archived ? 'Unarchive' : 'Archive'}</Button>}
        <Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>Save</Button>
      </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Habit" className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus placeholder="e.g. Read 20 pages" /></Field>
        <Field label="Frequency"><Select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })}><option value="daily">Every day</option><option value="weekly">N times per week</option><option value="custom">Specific weekdays</option></Select></Field>
        {f.frequency === 'weekly' && <Field label="Times per week"><Input type="number" min={1} max={7} value={f.times_per_week} onChange={(e) => setF({ ...f, times_per_week: e.target.value })} /></Field>}
        {f.frequency === 'custom' && (
          <Field label="Weekdays"><div className="flex gap-1">{WD.map((d, i) => (
            <button key={d} type="button" onClick={() => setF({ ...f, weekdays: f.weekdays.includes(i) ? f.weekdays.filter((x: number) => x !== i) : [...f.weekdays, i] })}
              className={cn('h-8 flex-1 rounded-md text-xs', f.weekdays.includes(i) ? 'bg-accent text-slate-950' : 'bg-elevated text-muted')}>{d.slice(0, 2)}</button>
          ))}</div></Field>
        )}
        <Field label="Reminder time" hint="Creates a notification if not done by then"><Input type="time" value={f.reminder_time} onChange={(e) => setF({ ...f, reminder_time: e.target.value })} /></Field>
        <Field label="Linked goal"><Select value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })}><option value="">—</option>{goals.data?.map((g: any) => <option key={g.id} value={g.id}>{g.title}</option>)}</Select></Field>
        <Field label="Color"><ColorPicker value={f.color} onChange={(c) => setF({ ...f, color: c })} colors={COLORS} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Delete habit?" text="All check-ins and streak history will be deleted. Consider archiving instead." onConfirm={async () => { await remove.mutateAsync((habit as Habit).id); setConfirm(false); onClose() }} />
    </Modal>
  )
}
