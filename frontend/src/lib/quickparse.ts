// Deterministic quick-add parser (works without AI):
//   "Submit lab report tomorrow 9pm !high #uni @Portfolio"
// Supports: today/tomorrow/weekday names/"next week"/"in N days"/YYYY-MM-DD, times (9pm, 21:00),
// !high/!medium/!low (or !1 !2 !3), #tags, @project, "every day|week|month|weekday".
import { addDays, nextDay, setHours, setMinutes, startOfDay, type Day } from 'date-fns'

export interface Parsed {
  title: string
  deadline: Date | null
  priority: 'high' | 'medium' | 'low' | null
  tags: string[]
  project: string | null
  recurrence: string | null
}

const WEEKDAYS: Record<string, Day> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }

export function parseQuick(input: string, now = new Date()): Parsed {
  let s = ` ${input} `
  const tags: string[] = []
  let project: string | null = null
  let priority: Parsed['priority'] = null
  let recurrence: string | null = null
  let day: Date | null = null
  let time: [number, number] | null = null

  s = s.replace(/\s#([\p{L}\p{N}_-]+)/gu, (_, t) => { tags.push(t); return ' ' })
  s = s.replace(/\s@([\p{L}\p{N}_-]+)/gu, (_, p) => { project = p.replace(/_/g, ' '); return ' ' })
  s = s.replace(/\s!(high|medium|low|1|2|3)\b/i, (_, p) => {
    const v = p.toLowerCase()
    priority = v === '1' ? 'high' : v === '2' ? 'medium' : v === '3' ? 'low' : (v as any)
    return ' '
  })
  s = s.replace(/\severy\s+(day|weekday|week|month)\b/i, (_, r) => {
    recurrence = { day: 'daily', weekday: 'weekdays', week: 'weekly', month: 'monthly' }[r.toLowerCase() as 'day'] ?? null
    return ' '
  })
  s = s.replace(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i, (_, h, m, ap) => {
    let hh = Number(h) % 12
    if (ap.toLowerCase() === 'pm') hh += 12
    time = [hh, Number(m || 0)]
    return ' '
  })
  if (!time) {
    s = s.replace(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/, (_, h, m) => { time = [Number(h), Number(m)]; return ' ' })
  }
  s = s.replace(/\s(today|tonight|tomorrow|tmrw|next week)\b/i, (_, w) => {
    const k = w.toLowerCase()
    day = k === 'today' || k === 'tonight' ? startOfDay(now) : k === 'next week' ? addDays(startOfDay(now), 7) : addDays(startOfDay(now), 1)
    if (k === 'tonight' && !time) time = [21, 0]
    return ' '
  })
  s = s.replace(/\sin\s+(\d{1,3})\s+days?\b/i, (_, n) => { day = addDays(startOfDay(now), Number(n)); return ' ' })
  s = s.replace(/\s(\d{4}-\d{2}-\d{2})\b/, (_, d) => { day = startOfDay(new Date(d + 'T00:00')); return ' ' })
  s = s.replace(/\s(?:on\s+|next\s+)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i, (_, w) => {
    day = startOfDay(nextDay(now, WEEKDAYS[w.toLowerCase().slice(0, 3)]))
    return ' '
  })

  let deadline: Date | null = null
  if (day || time) {
    deadline = day ?? startOfDay(now)
    const [h, m] = time ?? [18, 0]
    deadline = setMinutes(setHours(deadline, h), m)
    if (!day && deadline < now) deadline = addDays(deadline, 1)
  }
  return { title: s.replace(/\s+/g, ' ').trim(), deadline, priority, tags, project, recurrence }
}
