// Thin fetch wrapper: JWT auth with automatic refresh, JSON helpers, SSE streaming and file download.
import { Capacitor } from '@capacitor/core'

export const isNative = Capacitor.isNativePlatform()
const SERVER_KEY = 'lifeos-server'

/** API origin. Web: same origin (or VITE_API_URL). Mobile app: the server the user connected to. */
export const server = {
  get url(): string {
    const saved = localStorage.getItem(SERVER_KEY)
    if (saved) return saved
    return ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '')
  },
  set(url: string) { localStorage.setItem(SERVER_KEY, normalizeServer(url)) },
  clear() { localStorage.removeItem(SERVER_KEY) },
  get needsSetup() { return isNative && !localStorage.getItem(SERVER_KEY) },
}

export function normalizeServer(input: string) {
  let u = input.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(u)) u = (/^(\d+\.){3}\d+(:\d+)?$/.test(u) || u.startsWith('localhost') ? 'http://' : 'https://') + u
  return u
}

/** Checks that a URL is a reachable LIFE OS server. */
export async function probeServer(url: string): Promise<{ ok: boolean; error?: string }> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 8000)
  try {
    const r = await fetch(`${normalizeServer(url)}/api/health/`, { signal: ctrl.signal })
    const d = await r.json().catch(() => null)
    if (r.ok && d?.status === 'ok') return { ok: true }
    return { ok: false, error: `Server answered ${r.status}, but it doesn't look like LIFE OS.` }
  } catch (e: any) {
    return { ok: false, error: e.name === 'AbortError' ? 'No answer within 8 seconds.' : 'Could not reach the server.' }
  } finally { clearTimeout(t) }
}

const ACCESS = 'lifeos-access'
const REFRESH = 'lifeos-refresh'

export const tokens = {
  get access() { return localStorage.getItem(ACCESS) },
  get refresh() { return localStorage.getItem(REFRESH) },
  set(access: string, refresh?: string) {
    localStorage.setItem(ACCESS, access)
    if (refresh) localStorage.setItem(REFRESH, refresh)
  },
  clear() { localStorage.removeItem(ACCESS); localStorage.removeItem(REFRESH) },
}

export class ApiError extends Error {
  status: number
  data: any
  constructor(status: number, data: any) {
    super(formatError(data) || `Request failed (${status})`)
    this.status = status
    this.data = data
  }
}

export function formatError(data: any): string {
  if (!data) return ''
  if (typeof data === 'string') return data.slice(0, 300)
  if (data.detail) return String(data.detail)
  if (Array.isArray(data)) return data.map(formatError).join(' ')
  return Object.entries(data)
    .map(([k, v]) => `${k === 'non_field_errors' ? '' : k + ': '}${Array.isArray(v) ? v.join(' ') : typeof v === 'object' ? formatError(v) : v}`)
    .join(' · ')
}

let refreshing: Promise<boolean> | null = null
async function refreshAccess(): Promise<boolean> {
  if (!tokens.refresh) return false
  refreshing ??= fetch(`${server.url}/api/auth/refresh/`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh: tokens.refresh }),
  }).then(async (r) => {
    if (!r.ok) return false
    const d = await r.json()
    tokens.set(d.access, d.refresh)
    return true
  }).catch(() => false).finally(() => { setTimeout(() => (refreshing = null), 0) })
  return refreshing
}

export const onUnauthorized = { cb: () => {} }

export async function rawFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers)
  if (tokens.access) headers.set('Authorization', `Bearer ${tokens.access}`)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const res = await fetch(`${server.url}${path}`, { ...init, headers })
  if (res.status === 401 && retry && tokens.refresh) {
    if (await refreshAccess()) return rawFetch(path, init, false)
    tokens.clear()
    onUnauthorized.cb()
  }
  return res
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; form?: FormData } = {}): Promise<T> {
  const res = await rawFetch(path, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  })
  if (res.status === 204) return undefined as T
  const text = await res.text()
  let data: any = text
  try { data = text ? JSON.parse(text) : null } catch { /* non-JSON */ }
  if (!res.ok) throw new ApiError(res.status, data)
  return data as T
}

export const get = <T = any>(p: string) => api<T>(p)
export const post = <T = any>(p: string, body?: any) => api<T>(p, { method: 'POST', body: body ?? {} })
export const patch = <T = any>(p: string, body: any) => api<T>(p, { method: 'PATCH', body })
export const del = (p: string) => api(p, { method: 'DELETE' })

/** POST and consume a text/event-stream response, calling onEvent for every JSON event. */
export async function stream(path: string, body: any, onEvent: (ev: any) => void, signal?: AbortSignal) {
  const res = await rawFetch(path, { method: 'POST', body: JSON.stringify(body), signal })
  if (!res.ok || !res.body) {
    let data: any = null
    try { data = await res.json() } catch { /* ignore */ }
    throw new ApiError(res.status, data)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i)
      buf = buf.slice(i + 2)
      for (const line of chunk.split('\n')) {
        if (line.startsWith('data: ')) {
          try { onEvent(JSON.parse(line.slice(6))) } catch { /* ignore malformed */ }
        }
      }
    }
  }
}

export async function download(path: string, fallbackName = 'download') {
  const res = await rawFetch(path)
  if (!res.ok) throw new ApiError(res.status, await res.text())
  const blob = await res.blob()
  const cd = res.headers.get('Content-Disposition') || ''
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)
  const name = m ? decodeURIComponent(m[1]) : fallbackName
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
