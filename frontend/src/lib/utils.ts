import { clsx, type ClassValue } from 'clsx'
import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isTomorrow, isYesterday, parseISO } from 'date-fns'

export const cn = (...c: ClassValue[]) => clsx(c)

export const toDate = (v: string | Date | null | undefined) => (v ? (typeof v === 'string' ? parseISO(v) : v) : null)

export function fmtDate(v: string | Date | null | undefined, withTime = false) {
  const d = toDate(v)
  if (!d) return ''
  const t = withTime ? ` · ${format(d, 'HH:mm')}` : ''
  if (isToday(d)) return `Today${t}`
  if (isTomorrow(d)) return `Tomorrow${t}`
  if (isYesterday(d)) return `Yesterday${t}`
  const days = differenceInCalendarDays(d, new Date())
  if (days > 0 && days < 7) return `${format(d, 'EEEE')}${t}`
  return format(d, d.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM yyyy') + t
}
export const fmtTime = (v: string | Date | null | undefined) => (toDate(v) ? format(toDate(v)!, 'HH:mm') : '')
export const ago = (v: string | Date | null | undefined) => (toDate(v) ? formatDistanceToNowStrict(toDate(v)!, { addSuffix: true }) : '')

/** ISO string -> value for <input type="datetime-local"> */
export function toLocalInput(v: string | null | undefined) {
  const d = toDate(v)
  return d ? format(d, "yyyy-MM-dd'T'HH:mm") : ''
}
/** <input type="datetime-local"> value -> ISO with offset (or null) */
export function fromLocalInput(v: string) {
  return v ? new Date(v).toISOString() : null
}
export const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

export function minutes(m: number | null | undefined) {
  if (!m) return '0m'
  const h = Math.floor(m / 60)
  const r = Math.round(m % 60)
  return h ? `${h}h${r ? ` ${r}m` : ''}` : `${r}m`
}

export const PRIORITY_STYLE: Record<string, string> = {
  high: 'bg-danger/15 text-danger',
  medium: 'bg-warn/15 text-warn',
  low: 'bg-success/15 text-success',
}
export const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending', in_progress: 'In Progress', completed: 'Completed', cancelled: 'Cancelled',
}
export const COLORS = ['#22d3ee', '#8b5cf6', '#10b981', '#f59e0b', '#f43f5e', '#3b82f6', '#ec4899', '#84cc16', '#14b8a6', '#a855f7']

export function greeting(name: string) {
  const h = new Date().getHours()
  const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  return `${part}, ${name}`
}

export const pluralize = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
