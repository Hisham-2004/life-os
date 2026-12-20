import { useQuery } from '@tanstack/react-query'
import {
  addDays, addMonths, addWeeks, differenceInMinutes, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfDay,
  startOfMonth, startOfWeek,
} from 'date-fns'
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Plus, Repeat, Star, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from '../components/toast'
import { Button, Card, Confirm, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, Toggle } from '../components/ui'
import { get, post } from '../lib/api'
import { useCrud } from '../lib/hooks'
import type { CalEvent, CalItem } from '../lib/types'
import { cn, COLORS, fmtTime, fromLocalInput, toLocalInput } from '../lib/utils'

type View = 'month' | 'week' | 'day'
const HOURS = Array.from({ length: 24 }, (_, i) => i)
const HOUR_PX = 48
const WEEK_START = 6 // Saturday (Bangladesh week)

export default function Calendar() {
  const [view, setView] = useState<View>(() => (window.innerWidth < 768 ? 'day' : 'week'))
  const [cursor, setCursor] = useState(new Date())
  const [editing, setEditing] = useState<{ event?: CalEvent; start?: Date } | null>(null)
  const nav = useNavigate()

  const range = useMemo(() => {
    if (view === 'month') return { start: startOfWeek(startOfMonth(cursor), { weekStartsOn: WEEK_START }), end: addDays(endOfWeek(endOfMonth(cursor), { weekStartsOn: WEEK_START }), 1) }
    if (view === 'week') { const s = startOfWeek(cursor, { weekStartsOn: WEEK_START }); return { start: s, end: addDays(s, 7) } }
    return { start: startOfDay(cursor), end: addDays(startOfDay(cursor), 1) }
  }, [view, cursor])
  const items = useQuery<CalItem[]>({ queryKey: ['calendar-range', range.start.toISOString(), range.end.toISOString()], queryFn: () => get(`/api/events/range/?start=${encodeURIComponent(range.start.toISOString())}&end=${encodeURIComponent(range.end.toISOString())}`) })

  const move = (n: number) => setCursor(view === 'month' ? addMonths(cursor, n) : view === 'week' ? addWeeks(cursor, n) : addDays(cursor, n))
  const title = view === 'month' ? format(cursor, 'MMMM yyyy') : view === 'week' ? `${format(range.start, 'd MMM')} – ${format(addDays(range.end, -1), 'd MMM yyyy')}` : format(cursor, 'EEEE, d MMMM yyyy')

  const openItem = async (it: CalItem) => {
    if (it.source === 'event') {
      try { setEditing({ event: await get<CalEvent>(`/api/events/${it.id}/`) }) } catch (e: any) { toast.error(e.message) }
    } else if (it.source === 'task') nav(`/tasks?open=${it.id}`)
    else nav(`/study?tab=${it.source === 'exam' ? 'exams' : it.source === 'assignment' ? 'assignments' : 'planner'}`)
  }

  return (
    <div>
      <PageHeader title="Calendar" icon={<CalendarDays className="h-6 w-6" />} subtitle="Events, classes, study sessions, exams and deadlines in one place."
        actions={<>
          <Tabs value={view} onChange={setView} tabs={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ start: roundNext(new Date()) })}>New event</Button>
        </>} />
      <div className="mb-3 flex items-center gap-2">
        <Button size="icon" variant="ghost" onClick={() => move(-1)} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" onClick={() => move(1)} aria-label="Next"><ChevronRight className="h-4 w-4" /></Button>
        <Button size="sm" onClick={() => setCursor(new Date())}>Today</Button>
        <h2 className="ml-2 font-display text-lg font-semibold">{title}</h2>
        <div className="ml-auto hidden items-center gap-3 text-[11px] text-faint lg:flex">
          {[['Event', '#22d3ee'], ['Task', '#f59e0b'], ['Study', '#10b981'], ['Exam', '#f43f5e'], ['Assignment', '#a78bfa']].map(([l, c]) => <span key={l} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>)}
        </div>
      </div>
      {view === 'month' ? (
        <MonthView cursor={cursor} start={range.start} end={range.end} items={items.data ?? []} onOpen={openItem} onDay={(d) => { setCursor(d); setView('day') }} />
      ) : (
        <TimeGrid days={eachDayOfInterval({ start: range.start, end: addDays(range.end, -1) })} items={items.data ?? []} onOpen={openItem} onSlot={(d) => setEditing({ start: d })} />
      )}
      <EventModal state={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

function roundNext(d: Date) { const x = new Date(d); x.setMinutes(0, 0, 0); x.setHours(x.getHours() + 1); return x }

function MonthView({ cursor, start, end, items, onOpen, onDay }: { cursor: Date; start: Date; end: Date; items: CalItem[]; onOpen: (i: CalItem) => void; onDay: (d: Date) => void }) {
  const days = eachDayOfInterval({ start, end: addDays(end, -1) })
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-7 gap-px bg-line/40 text-xs">
        {days.slice(0, 7).map((d) => <div key={+d} className="bg-surface px-2 py-2 text-center font-medium text-faint">{format(d, 'EEE')}</div>)}
        {days.map((d) => {
          const list = items.filter((i) => isSameDay(new Date(i.start), d))
          return (
            <div key={+d} className={cn('min-h-[104px] cursor-pointer bg-surface p-1.5 transition hover:bg-elevated/60', !isSameMonth(d, cursor) && 'opacity-40')} onClick={() => onDay(d)}>
              <div className={cn('mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs', isSameDay(d, new Date()) && 'bg-accent font-bold text-slate-950')}>{format(d, 'd')}</div>
              {list.slice(0, 3).map((i, k) => (
                <button key={k} onClick={(e) => { e.stopPropagation(); onOpen(i) }} className="mb-0.5 flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[11px] hover:bg-line/40">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: i.color }} />
                  {!i.all_day && <span className="text-faint">{fmtTime(i.start)}</span>}
                  <span className={cn('truncate', i.status === 'completed' && 'line-through opacity-60')}>{i.title}</span>
                </button>
              ))}
              {list.length > 3 && <div className="px-1 text-[10px] text-faint">+{list.length - 3} more</div>}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function TimeGrid({ days, items, onOpen, onSlot }: { days: Date[]; items: CalItem[]; onOpen: (i: CalItem) => void; onSlot: (d: Date) => void }) {
  const [now, setNow] = useState(new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t) }, [])
  useEffect(() => { document.getElementById('cal-scroll')?.scrollTo({ top: HOUR_PX * 7 }) }, [])
  return (
    <Card className="overflow-hidden">
      <div className="grid border-b border-line/60" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(0,1fr))` }}>
        <div />
        {days.map((d) => (
          <div key={+d} className="border-l border-line/50 px-2 py-2 text-center">
            <div className="text-[11px] text-faint">{format(d, 'EEE')}</div>
            <div className={cn('mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full font-display text-sm', isSameDay(d, now) && 'bg-accent font-bold text-slate-950')}>{format(d, 'd')}</div>
            {items.filter((i) => isSameDay(new Date(i.start), d) && (i.all_day || i.source === 'task' || i.source === 'assignment')).map((i, k) => (
              <button key={k} onClick={() => onOpen(i)} className="mt-1 block w-full truncate rounded px-1 py-0.5 text-left text-[10px]" style={{ background: i.color + '26', color: i.color }}>
                {i.source === 'task' ? '☐ ' : ''}{!i.all_day && fmtTime(i.start) + ' '}{i.title}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div id="cal-scroll" className="relative max-h-[68vh] overflow-y-auto">
        <div className="grid" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(0,1fr))` }}>
          <div>{HOURS.map((h) => <div key={h} className="relative pr-2 text-right text-[10px] text-faint" style={{ height: HOUR_PX }}><span className="-translate-y-1.5 inline-block">{h ? `${String(h).padStart(2, '0')}:00` : ''}</span></div>)}</div>
          {days.map((d) => {
            const timed = items.filter((i) => isSameDay(new Date(i.start), d) && !i.all_day && i.source !== 'task' && i.source !== 'assignment')
            const cols = layoutColumns(timed)
            return (
              <div key={+d} className="relative border-l border-line/50">
                {HOURS.map((h) => <div key={h} className="border-b border-line/30 hover:bg-accent/[.04]" style={{ height: HOUR_PX }} onClick={() => { const s = new Date(d); s.setHours(h, 0, 0, 0); onSlot(s) }} />)}
                {isSameDay(d, now) && <div className="pointer-events-none absolute left-0 right-0 z-20 border-t-2 border-danger" style={{ top: (now.getHours() + now.getMinutes() / 60) * HOUR_PX }}><span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-danger" /></div>}
                {timed.map((i, k) => {
                  const s = new Date(i.start), e = new Date(i.end)
                  const top = (s.getHours() + s.getMinutes() / 60) * HOUR_PX
                  const h = Math.max(20, (differenceInMinutes(e, s) / 60) * HOUR_PX - 2)
                  const { col, of } = cols.get(i)!
                  return (
                    <button key={k} onClick={() => onOpen(i)} className="absolute z-10 overflow-hidden rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm transition hover:z-30 hover:brightness-110"
                      style={{ top, height: h, left: `calc(${(100 / of) * col}% + 2px)`, width: `calc(${100 / of}% - 4px)`, background: i.color + '30', borderColor: i.color }}>
                      <div className="truncate font-medium">{i.title}</div>
                      {h > 30 && <div className="truncate opacity-70">{fmtTime(i.start)}–{fmtTime(i.end)}{i.location ? ` · ${i.location}` : ''}</div>}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </Card>
  )
}

/** Side-by-side layout for overlapping items */
function layoutColumns(items: CalItem[]) {
  const sorted = [...items].sort((a, b) => +new Date(a.start) - +new Date(b.start))
  const res = new Map<CalItem, { col: number; of: number }>()
  let group: CalItem[] = []
  let groupEnd = 0
  const flush = () => {
    const cols: number[] = []
    for (const it of group) {
      const s = +new Date(it.start)
      let c = cols.findIndex((end) => end <= s)
      if (c === -1) { c = cols.length; cols.push(0) }
      cols[c] = +new Date(it.end)
      res.set(it, { col: c, of: 0 })
    }
    for (const it of group) res.get(it)!.of = cols.length
    group = []
  }
  for (const it of sorted) {
    if (group.length && +new Date(it.start) >= groupEnd) flush()
    group.push(it)
    groupEnd = Math.max(groupEnd, +new Date(it.end))
  }
  flush()
  return res
}

const EMPTY = { title: '', description: '', kind: 'event', location: '', start: '', end: '', all_day: false, color: '#22d3ee', recurrence: 'none', recurrence_until: '', reminder_minutes: '', important: false }

function EventModal({ state, onClose }: { state: { event?: CalEvent; start?: Date } | null; onClose: () => void }) {
  const [f, setF] = useState({ ...EMPTY })
  const [conflicts, setConflicts] = useState<any[]>([])
  const [slots, setSlots] = useState<any[]>([])
  const [confirmDel, setConfirmDel] = useState(false)
  const { create, update, remove } = useCrud<CalEvent>('events', 'Event')
  const ev = state?.event

  useEffect(() => {
    if (!state) return
    if (ev) setF({ ...EMPTY, ...ev, start: toLocalInput(ev.start), end: toLocalInput(ev.end), recurrence_until: ev.recurrence_until ?? '', reminder_minutes: ev.reminder_minutes?.toString() ?? '' } as any)
    else {
      const s = state.start ?? roundNext(new Date())
      const e = new Date(s); e.setHours(e.getHours() + 1)
      setF({ ...EMPTY, start: toLocalInput(s.toISOString()), end: toLocalInput(e.toISOString()) })
    }
    setConflicts([]); setSlots([])
  }, [state]) // eslint-disable-line

  // live conflict detection
  useEffect(() => {
    if (!state || !f.start || !f.end || f.all_day) { setConflicts([]); return }
    const t = setTimeout(async () => {
      try {
        const c = await post('/api/events/conflicts/', { start: fromLocalInput(f.start), end: fromLocalInput(f.end), exclude_id: ev?.id })
        setConflicts(c)
        if (c.length) {
          const dur = Math.max(15, Math.round((+new Date(f.end) - +new Date(f.start)) / 60000))
          setSlots(await get(`/api/events/free_slots/?date=${f.start.slice(0, 10)}&duration=${dur}`))
        } else setSlots([])
      } catch { /* ignore */ }
    }, 350)
    return () => clearTimeout(t)
  }, [f.start, f.end, f.all_day, state, ev?.id])

  const set = (k: string) => (e: React.ChangeEvent<any>) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    if (!f.title.trim() || !f.start || !f.end) return toast.error('Title, start and end are required')
    const body: any = { ...f, start: fromLocalInput(f.start), end: fromLocalInput(f.end), recurrence_until: f.recurrence_until || null, reminder_minutes: f.reminder_minutes ? Number(f.reminder_minutes) : null }
    if (f.all_day) { const s = new Date(f.start.slice(0, 10) + 'T00:00'); body.start = s.toISOString(); body.end = addDays(s, 1).toISOString() }
    if (ev) await update.mutateAsync({ id: ev.id, ...body }); else await create.mutateAsync(body)
    toast.success(ev ? 'Event updated' : 'Event created')
    onClose()
  }

  return (
    <Modal open={!!state} onClose={onClose} title={ev ? 'Edit event' : 'New event'} size="lg"
      footer={<>
        {ev && <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDel(true)}>Delete</Button>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={create.isPending || update.isPending} onClick={save}>{conflicts.length ? 'Save anyway' : 'Save'}</Button>
      </>}>
      <div className="space-y-4">
        {ev?.external_source && <div className="text-xs text-faint">Imported from {ev.external_source} — changes here are local to LIFE OS.</div>}
        <Input value={f.title} onChange={set('title')} placeholder="Event title" className="h-11 text-base" autoFocus />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts"><Input type="datetime-local" value={f.start} onChange={set('start')} /></Field>
          <Field label="Ends"><Input type="datetime-local" value={f.end} onChange={set('end')} /></Field>
        </div>
        {conflicts.length > 0 && (
          <div className="rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm">
            <div className="flex items-center gap-2 font-medium text-warn"><AlertTriangle className="h-4 w-4" />Conflicts with {conflicts.length} item(s)</div>
            <ul className="mt-1 text-xs text-muted">{conflicts.map((c, i) => <li key={i}>• {c.title} ({fmtTime(c.start)}–{fmtTime(c.end)})</li>)}</ul>
            {slots.length > 0 && (
              <div className="mt-2"><div className="mb-1 text-xs text-muted">Free alternatives that day:</div>
                <div className="flex flex-wrap gap-1.5">{slots.map((s, i) => <button key={i} onClick={() => setF({ ...f, start: toLocalInput(s.start), end: toLocalInput(s.end) })} className="chip bg-surface py-1 text-fg ring-1 ring-line hover:ring-accent"><Clock className="h-3 w-3" />{fmtTime(s.start)}–{fmtTime(s.end)}</button>)}</div>
              </div>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Type"><Select value={f.kind} onChange={set('kind')}><option value="event">Event</option><option value="appointment">Appointment</option><option value="class">Class</option><option value="other">Other</option></Select></Field>
          <Field label="Repeat"><Select value={f.recurrence} onChange={set('recurrence')}><option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></Select></Field>
          {f.recurrence !== 'none' ? <Field label="Repeat until"><Input type="date" value={f.recurrence_until} onChange={set('recurrence_until')} /></Field>
            : <Field label="Reminder (min before)"><Input type="number" min={0} value={f.reminder_minutes} onChange={set('reminder_minutes')} placeholder="e.g. 15" /></Field>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Location"><div className="relative"><MapPin className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" /><Input value={f.location} onChange={set('location')} className="pl-8" /></div></Field>
          <Field label="Color"><div className="flex h-9 items-center"><div className="flex flex-wrap gap-1.5">{COLORS.slice(0, 8).map((c) => <button key={c} type="button" onClick={() => setF({ ...f, color: c })} className={cn('h-6 w-6 rounded-full', f.color === c && 'ring-2 ring-fg/70 ring-offset-2 ring-offset-surface')} style={{ background: c }} />)}</div></div></Field>
        </div>
        <Textarea value={f.description} onChange={set('description')} placeholder="Notes" />
        <div className="flex flex-wrap gap-5">
          <Toggle checked={f.all_day} onChange={(v) => setF({ ...f, all_day: v })} label="All day" />
          <Toggle checked={f.important} onChange={(v) => setF({ ...f, important: v })} label={<span className="flex items-center gap-1"><Star className="h-3.5 w-3.5" />Important</span>} />
          {f.recurrence !== 'none' && <span className="flex items-center gap-1 text-xs text-faint"><Repeat className="h-3.5 w-3.5" />Edits apply to every occurrence</span>}
        </div>
      </div>
      <Confirm open={confirmDel} onClose={() => setConfirmDel(false)} title="Delete event?" text={f.recurrence !== 'none' ? 'All occurrences of this recurring event will be deleted.' : undefined}
        onConfirm={async () => { await remove.mutateAsync(ev!.id); setConfirmDel(false); onClose() }} />
    </Modal>
  )
}
