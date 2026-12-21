import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Brain, Check, Copy, Database, Download, Link2, Lock, Palette, Plug, Plus, RefreshCw, Settings as SettingsIcon, Shield, Smartphone, Sparkles, Trash2, Upload, User, Wifi } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from '../components/toast'
import { Badge, Button, Card, CardHeader, Confirm, Empty, Field, Input, Modal, PageHeader, Select, Textarea, Toggle } from '../components/ui'
import { api, del, download, get, isNative, patch, post, server } from '../lib/api'
import { notificationPermission, pwa, requestNotificationPermission } from '../lib/native'
import { useAuth } from '../lib/auth'
import type { Memory } from '../lib/types'
import { ago, cn } from '../lib/utils'

const TABS = [
  { v: 'profile', l: 'Profile', i: <User className="h-4 w-4" /> }, { v: 'appearance', l: 'Appearance', i: <Palette className="h-4 w-4" /> },
  { v: 'aria', l: 'Raichu & permissions', i: <Sparkles className="h-4 w-4" /> }, { v: 'memory', l: 'Memory', i: <Brain className="h-4 w-4" /> },
  { v: 'mobile', l: 'Connect your phone', i: <Smartphone className="h-4 w-4" /> },
  { v: 'integrations', l: 'Integrations', i: <Plug className="h-4 w-4" /> }, { v: 'notifications', l: 'Notifications', i: <Bell className="h-4 w-4" /> },
  { v: 'study', l: 'Study & focus', i: <SettingsIcon className="h-4 w-4" /> }, { v: 'data', l: 'Data & backup', i: <Database className="h-4 w-4" /> },
  { v: 'security', l: 'Security', i: <Lock className="h-4 w-4" /> },
]

export default function Settings() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'profile'
  return (
    <div>
      <PageHeader title="Settings" icon={<SettingsIcon className="h-6 w-6" />} />
      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {TABS.map((t) => (
            <button key={t.v} onClick={() => setParams({ tab: t.v })} className={cn('flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition', tab === t.v ? 'bg-accent/10 font-medium text-fg' : 'text-muted hover:bg-elevated hover:text-fg')}>
              <span className={tab === t.v ? 'text-accent' : ''}>{t.i}</span>{t.l}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          {tab === 'profile' && <Profile />}
          {tab === 'appearance' && <Appearance />}
          {tab === 'aria' && <AriaSettings />}
          {tab === 'memory' && <MemorySettings />}
          {tab === 'mobile' && <MobileSetup />}
          {tab === 'integrations' && <Integrations />}
          {tab === 'notifications' && <NotificationSettings />}
          {tab === 'study' && <StudySettings />}
          {tab === 'data' && <DataSettings />}
          {tab === 'security' && <Security />}
        </div>
      </div>
    </div>
  )
}

function Profile() {
  const { user, refreshUser } = useAuth()
  const [f, setF] = useState({ email: user!.email, first_name: user!.first_name, last_name: user!.last_name, ...user!.profile })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await patch('/api/auth/me/', { email: f.email, first_name: f.first_name, last_name: f.last_name, profile: { display_name: f.display_name, bio: f.bio, institution: f.institution, timezone: f.timezone } }); await refreshUser(); toast.success('Profile saved') }
    catch (e: any) { toast.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Card className="p-5">
      <div className="mb-4 h-section">Profile</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Display name" hint="How Raichu greets you"><Input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
        <Field label="Username"><Input value={user!.username} disabled /></Field>
        <Field label="First name"><Input value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} /></Field>
        <Field label="Last name"><Input value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} /></Field>
        <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Institution / workplace"><Input value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} /></Field>
        <Field label="About you" className="sm:col-span-2" hint="Optional context, visible only to you"><Textarea value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end"><Button variant="primary" loading={busy} onClick={save}>Save profile</Button></div>
    </Card>
  )
}

function useSetting() {
  const { user, updateSettings } = useAuth()
  const set = async (s: any) => { try { await updateSettings(s); toast.success('Saved') } catch (e: any) { toast.error(e.message) } }
  return [user!.settings, set] as const
}

function Appearance() {
  const [s, set] = useSetting()
  return (
    <Card className="p-5">
      <div className="mb-4 h-section">Theme</div>
      <div className="grid grid-cols-3 gap-3">
        {(['dark', 'light', 'system'] as const).map((t) => (
          <button key={t} onClick={() => set({ theme: t })} className={cn('rounded-xl border p-3 text-left transition', s.theme === t ? 'border-accent ring-2 ring-accent/20' : 'border-line hover:border-accent/40')}>
            <div className={cn('mb-2 h-16 rounded-lg border border-line/60', t === 'dark' ? 'bg-[#0b1224]' : t === 'light' ? 'bg-[#f4f6fb]' : 'bg-gradient-to-r from-[#0b1224] to-[#f4f6fb]')} />
            <div className="flex items-center justify-between text-sm capitalize">{t}{s.theme === t && <Check className="h-4 w-4 text-accent" />}</div>
          </button>
        ))}
      </div>
    </Card>
  )
}

function AriaSettings() {
  const [s, set] = useSetting()
  const status = useQuery<any>({ queryKey: ['aria-status'], queryFn: () => get('/api/aria/status/') })
  const tools = useQuery<any[]>({ queryKey: ['aria-tools'], queryFn: () => get('/api/aria/tools/') })
  const qc = useQueryClient()
  const setLevel = async (name: string, level: number) => {
    const next = { ...s.ai_permission_overrides }
    if (level === tools.data?.find((t) => t.name === name)?.base_level) delete next[name]; else next[name] = level
    await set({ ai_permission_overrides: next })
    qc.invalidateQueries({ queryKey: ['aria-tools'] })
  }
  return (
    <>
      <Card className="p-5">
        <div className="mb-3 h-section">AI provider</div>
        {status.data && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {status.data.configured ? <Badge className="bg-success/15 text-success">Connected</Badge> : <Badge className="bg-warn/15 text-warn">Not configured</Badge>}
            <span className="text-muted">{status.data.provider}{status.data.model && ` · ${status.data.model}`}</span>
            {!status.data.configured && <div className="w-full text-xs text-faint">{status.data.error}. Set <code>AI_PROVIDER</code> and the API key in <code>backend/.env</code>, then restart the backend.</div>}
            <span className="w-full text-xs text-faint">Web search: {status.data.web_search ? 'enabled (Tavily)' : 'not configured (set TAVILY_API_KEY)'}</span>
          </div>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Raichu reply language"><Select value={s.aria_language} onChange={(e) => set({ aria_language: e.target.value })}><option value="auto">Match my language (English / বাংলা)</option><option value="en">Always English</option><option value="bn">Always Bangla</option></Select></Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="Action permissions" icon={<Shield className="h-4 w-4" />} subtitle="You can make any action stricter (require approval). Built-in protections can't be loosened." />
        <div className="max-h-[520px] overflow-y-auto px-4 pb-4">
          {tools.data?.map((t) => (
            <div key={t.name} className="flex items-center gap-3 border-b border-line/40 py-2 last:border-0">
              <div className="min-w-0 flex-1"><div className="font-mono text-xs">{t.name}</div><div className="truncate text-[11px] text-faint">{t.description}</div></div>
              {t.base_level === 3 ? <Badge className="bg-danger/15 text-danger">Restricted</Badge> : (
                <Select className="h-8 w-44 py-0 text-xs" value={t.level} onChange={(e) => setLevel(t.name, Number(e.target.value))}>
                  {t.base_level === 1 && <option value={1}>Automatic</option>}
                  <option value={2}>Require approval</option>
                </Select>
              )}
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}

function MemorySettings() {
  const [s, set] = useSetting()
  const qc = useQueryClient()
  const mems = useQuery<Memory[]>({ queryKey: ['memories'], queryFn: () => get('/api/memories/') })
  const [edit, setEdit] = useState<Partial<Memory> | null>(null)
  const [clear, setClear] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['memories'] })
  const save = async () => {
    try { if (edit!.id) await patch(`/api/memories/${edit!.id}/`, edit!); else await post('/api/memories/', edit!); setEdit(null); refresh() } catch (e: any) { toast.error(e.message) }
  }
  const suggested = (mems.data ?? []).filter((m) => m.status === 'suggested')
  const approved = (mems.data ?? []).filter((m) => m.status === 'approved')
  const CATS = ['preference', 'objective', 'project', 'academic', 'routine', 'schedule', 'plan', 'other']
  return (
    <>
      <Card className="p-5">
        <div className="flex items-start justify-between gap-4">
          <div><div className="h-section">Personal memory</div><p className="mt-1 text-sm text-muted">Raichu uses approved memories as context in every conversation. Nothing from chats is stored automatically — Raichu can only suggest memories, which you approve here.</p></div>
          <Toggle checked={s.memory_enabled} onChange={(v) => set({ memory_enabled: v })} label={s.memory_enabled ? 'On' : 'Off'} />
        </div>
      </Card>
      {suggested.length > 0 && (
        <Card>
          <CardHeader title="Suggested by Raichu" subtitle="Approve to let Raichu remember these" />
          <div className="space-y-2 px-4 pb-4">
            {suggested.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-lg border border-warn/30 bg-warn/[.05] px-3 py-2 text-sm">
                <Badge>{m.category}</Badge><span className="flex-1">{m.content}</span>
                <Button size="sm" variant="primary" onClick={async () => { await post(`/api/memories/${m.id}/approve/`); refresh() }}>Approve</Button>
                <Button size="sm" variant="ghost" onClick={async () => { await del(`/api/memories/${m.id}/`); refresh() }}>Dismiss</Button>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title={`What Raichu remembers (${approved.length})`} action={<div className="flex gap-2"><Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEdit({ content: '', category: 'preference' })}>Add</Button>{approved.length > 0 && <Button size="sm" variant="ghost" className="text-danger" onClick={() => setClear(true)}>Clear all</Button>}</div>} />
        <div className="px-4 pb-4">
          {approved.length === 0 && <Empty icon={<Brain className="h-6 w-6" />} title="No memories yet" text="Add things like “I study best after 9 PM” or “My semester ends on 30 January”." />}
          {approved.map((m) => (
            <div key={m.id} className="group flex items-center gap-3 border-b border-line/40 py-2 text-sm last:border-0">
              <Badge>{m.category}</Badge>
              <span className="flex-1">{m.content}</span>
              <span className="text-[11px] text-faint">{m.source === 'aria' ? 'via Raichu · ' : ''}{ago(m.updated_at)}</span>
              <Button size="sm" variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={() => setEdit(m)}>Edit</Button>
              <Button size="icon" variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={async () => { await del(`/api/memories/${m.id}/`); refresh() }} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          ))}
        </div>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit memory' : 'Add memory'} size="sm"
        footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        {edit && <div className="space-y-3">
          <Field label="Category"><Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Memory"><Textarea value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} autoFocus /></Field>
          <p className="text-xs text-faint">Don't store passwords, card numbers or ID numbers.</p>
        </div>}
      </Modal>
      <Confirm open={clear} onClose={() => setClear(false)} title="Clear all memories?" onConfirm={async () => { await post('/api/memories/clear/'); setClear(false); refresh() }} confirmLabel="Clear all" />
    </>
  )
}

function Integrations() {
  const [params] = useSearchParams()
  const q = useQuery<any>({ queryKey: ['integrations'], queryFn: () => get('/api/integrations/') })
  const [services, setServices] = useState<string[]>(['calendar'])
  const [busy, setBusy] = useState('')
  useEffect(() => {
    const g = params.get('google')
    if (g === 'connected') toast.success('Google connected')
    else if (g === 'denied') toast.error('Google access was denied')
    else if (g === 'error') toast.error('Google connection failed — check backend logs and OAuth settings')
  }, [params])
  if (!q.data) return <Card className="p-6 text-sm text-muted">Loading…</Card>
  const google = q.data.connections.find((c: any) => c.provider === 'google')
  const connect = async () => { setBusy('connect'); try { const r = await post('/api/integrations/google/connect/', { services }); window.location.href = r.auth_url } catch (e: any) { toast.error(e.message); setBusy('') } }
  const sync = async (service: string) => { setBusy(service); try { const r = await post('/api/integrations/google/sync/', { service }); toast.success(`Imported ${r.imported}${r.updated != null ? `, updated ${r.updated}` : ''}`); q.refetch() } catch (e: any) { toast.error(e.message) } finally { setBusy('') } }
  return (
    <>
      <Card className="p-5">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-lg font-bold text-[#4285f4]">G</div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Google</span>{google ? <Badge className="bg-success/15 text-success">Connected · {google.account_email}</Badge> : q.data.google.configured ? <Badge>Not connected</Badge> : <Badge className="bg-warn/15 text-warn">OAuth not configured</Badge>}</div>
            <p className="mt-1 text-sm text-muted">Calendar import, Gmail search & send (send always needs your approval), Drive search, Google Tasks import. Raichu only uses services you grant.</p>
            {!q.data.google.configured && <p className="mt-2 text-xs text-faint">Set <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> and <code>GOOGLE_REDIRECT_URI</code> in <code>backend/.env</code> (see README → Google integration).</p>}
            {google ? (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap gap-1.5">{google.enabled_services.map((s: string) => <Badge key={s} className="bg-accent/10 text-accent">{s}</Badge>)}</div>
                {google.last_sync_at && <div className="text-xs text-faint">Last sync {ago(google.last_sync_at)}</div>}
                {google.last_error && <div className="text-xs text-danger">Last error: {google.last_error}</div>}
                <div className="flex flex-wrap gap-2">
                  {google.enabled_services.includes('calendar') && <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busy === 'calendar'} onClick={() => sync('calendar')}>Import calendar (30 days)</Button>}
                  {google.enabled_services.includes('tasks') && <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busy === 'tasks'} onClick={() => sync('tasks')}>Import Google Tasks</Button>}
                  <Button size="sm" variant="ghost" className="text-danger" onClick={async () => { await post('/api/integrations/google/disconnect/'); q.refetch(); toast.success('Disconnected and token revoked') }}>Disconnect</Button>
                </div>
              </div>
            ) : q.data.google.configured && (
              <div className="mt-3">
                <div className="mb-2 flex flex-wrap gap-3">{q.data.google.available_services.map((s: string) => (
                  <label key={s} className="flex items-center gap-1.5 text-sm capitalize"><input type="checkbox" className="accent-[rgb(var(--accent))]" checked={services.includes(s)} onChange={(e) => setServices(e.target.checked ? [...services, s] : services.filter((x) => x !== s))} />{s}</label>
                ))}</div>
                <Button variant="primary" icon={<Link2 className="h-4 w-4" />} loading={busy === 'connect'} disabled={!services.length} onClick={connect}>Connect Google</Button>
              </div>
            )}
          </div>
        </div>
      </Card>
      <Card className="p-5 text-sm">
        <div className="mb-2 h-section">Other services</div>
        <div className="space-y-2 text-muted">
          <div className="flex items-center gap-2">{q.data.ai.configured ? <Check className="h-4 w-4 text-success" /> : <span className="h-4 w-4" />}AI provider: {q.data.ai.provider} {q.data.ai.configured ? `(${q.data.ai.model})` : '— not configured'}</div>
          <div className="flex items-center gap-2">{q.data.web_search.configured ? <Check className="h-4 w-4 text-success" /> : <span className="h-4 w-4" />}Web search ({q.data.web_search.provider}) — {q.data.web_search.configured ? 'enabled' : 'set TAVILY_API_KEY to enable'}</div>
          <div className="flex items-center gap-2"><Check className="h-4 w-4 text-success" />Document processing (PDF, DOCX, PPTX, XLSX, TXT, MD, CSV) — built in</div>
          <div className="flex items-center gap-2"><Check className="h-4 w-4 text-success" />Notifications — in-app + browser desktop notifications</div>
        </div>
      </Card>
    </>
  )
}

function NotificationSettings() {
  const [s, set] = useSetting()
  const rows: [keyof typeof s, string, string][] = [
    ['notify_tasks', 'Task reminders & deadlines', 'Reminders you set, deadlines within 24h, assignments due within 48h'],
    ['notify_calendar', 'Calendar alerts', 'Event reminders and exam countdowns'], ['notify_study', 'Study notifications', 'Planned study sessions starting soon'],
    ['notify_habits', 'Habit reminders', 'At each habit’s reminder time if not yet checked in'], ['daily_briefing', 'Daily briefing', 'Each morning: tasks due, overdue, events'],
    ['weekly_summary', 'Weekly summary', 'Every Monday: last week’s completed tasks and study time'],
  ]
  return (
    <Card className="p-5">
      <div className="mb-4 h-section">Notifications</div>
      <div className="space-y-4">
        {rows.map(([k, l, d]) => <div key={k} className="flex items-center justify-between gap-4"><div><div className="text-sm">{l}</div><div className="text-xs text-faint">{d}</div></div><Toggle checked={s[k] as boolean} onChange={(v) => set({ [k]: v })} /></div>)}
      </div>
      <div className="mt-5 flex items-center gap-3 border-t border-line/60 pt-4 text-sm">
        <SystemNotifRow />
      </div>
      <p className="mt-2 text-xs text-faint">Reminders are generated while the app is open, and continuously when the background worker (<code>run_worker</code>) is running.</p>
    </Card>
  )
}

function StudySettings() {
  const [s, set] = useSetting()
  const [f, setF] = useState({ pomodoro_minutes: s.pomodoro_minutes, short_break_minutes: s.short_break_minutes, long_break_minutes: s.long_break_minutes, daily_study_target_minutes: s.daily_study_target_minutes })
  return (
    <Card className="p-5">
      <div className="mb-4 h-section">Study & focus</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Pomodoro length (min)"><Input type="number" min={5} max={120} value={f.pomodoro_minutes} onChange={(e) => setF({ ...f, pomodoro_minutes: Number(e.target.value) })} /></Field>
        <Field label="Short break (min)"><Input type="number" min={1} max={60} value={f.short_break_minutes} onChange={(e) => setF({ ...f, short_break_minutes: Number(e.target.value) })} /></Field>
        <Field label="Long break (min)"><Input type="number" min={1} max={90} value={f.long_break_minutes} onChange={(e) => setF({ ...f, long_break_minutes: Number(e.target.value) })} /></Field>
        <Field label="Daily study target (min)" hint="Used by the productivity score"><Input type="number" min={0} max={1440} value={f.daily_study_target_minutes} onChange={(e) => setF({ ...f, daily_study_target_minutes: Number(e.target.value) })} /></Field>
      </div>
      <div className="mt-4 flex justify-end"><Button variant="primary" onClick={() => set(f)}>Save</Button></div>
    </Card>
  )
}

function DataSettings() {
  const [file, setFile] = useState<File | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const restore = async () => {
    setBusy(true)
    try {
      const fd = new FormData(); fd.append('file', file!); fd.append('confirm', 'true')
      const r = await api('/api/auth/import/', { form: fd })
      toast.success(`Restored ${Object.values(r.restored as Record<string, number>).reduce((a, b) => a + b, 0)} records`)
      setTimeout(() => window.location.reload(), 800)
    } catch (e: any) { toast.error(e.message) } finally { setBusy(false); setConfirm(false) }
  }
  return (
    <>
      <Card className="p-5">
        <div className="h-section">Export & backup</div>
        <p className="mt-1 text-sm text-muted">Download a complete JSON backup of your data (tasks, projects, goals, habits, study, calendar, notes, journal, memories and conversations). Attachments' files aren't included.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" icon={<Download className="h-4 w-4" />} onClick={() => download('/api/auth/export/', 'lifeos-backup.json')}>Download full backup</Button>
          <Button icon={<Download className="h-4 w-4" />} onClick={() => download('/api/tasks/export/', 'lifeos-tasks.csv')}>Tasks (CSV)</Button>
          <Button icon={<Download className="h-4 w-4" />} onClick={() => download('/api/analytics/export/?days=365', 'lifeos-report.csv')}>Productivity report (CSV)</Button>
        </div>
      </Card>
      <Card className="p-5">
        <div className="h-section">Restore from backup</div>
        <p className="mt-1 text-sm text-muted">Restoring <b>replaces</b> all current data in your account with the backup's contents.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:border-accent/40"><Upload className="h-4 w-4" />{file ? file.name : 'Choose backup file'}<input type="file" accept=".json" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <Button variant="danger" disabled={!file} onClick={() => setConfirm(true)}>Restore</Button>
        </div>
      </Card>
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Replace all data with this backup?" text="Everything currently in your account will be deleted and replaced. Download a backup first if unsure." confirmLabel="Restore" loading={busy} onConfirm={restore} />
    </>
  )
}

function Security() {
  const { logout } = useAuth()
  const [f, setF] = useState({ old_password: '', new_password: '', confirm: '' })
  const [delPw, setDelPw] = useState('')
  const [delOpen, setDelOpen] = useState(false)
  const change = async () => {
    if (f.new_password !== f.confirm) return toast.error('Passwords do not match')
    try { await post('/api/auth/password/', { old_password: f.old_password, new_password: f.new_password }); toast.success('Password changed'); setF({ old_password: '', new_password: '', confirm: '' }) } catch (e: any) { toast.error(e.message) }
  }
  return (
    <>
      <Card className="p-5">
        <div className="mb-4 h-section">Change password</div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Current password"><Input type="password" value={f.old_password} onChange={(e) => setF({ ...f, old_password: e.target.value })} autoComplete="current-password" /></Field>
          <Field label="New password"><Input type="password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} autoComplete="new-password" /></Field>
          <Field label="Confirm"><Input type="password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} autoComplete="new-password" /></Field>
        </div>
        <div className="mt-4 flex justify-end"><Button variant="primary" onClick={change} disabled={!f.old_password || !f.new_password}>Update password</Button></div>
      </Card>
      <Card className="border-danger/30 p-5">
        <div className="h-section text-danger">Danger zone</div>
        <p className="mt-1 text-sm text-muted">Permanently delete your account and all data.</p>
        <Button variant="danger" className="mt-3" onClick={() => setDelOpen(true)}>Delete account</Button>
      </Card>
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="Delete account permanently?" size="sm"
        footer={<><Button variant="ghost" onClick={() => setDelOpen(false)}>Cancel</Button><Button variant="danger" disabled={!delPw} onClick={async () => { try { await post('/api/auth/delete/', { password: delPw }); logout() } catch (e: any) { toast.error(e.message) } }}>Delete forever</Button></>}>
        <p className="mb-3 text-sm text-muted">This erases everything. Enter your password to confirm.</p>
        <Input type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoComplete="current-password" />
      </Modal>
    </>
  )
}

function SystemNotifRow() {
  const [perm, setPerm] = useState<string>('…')
  useEffect(() => { notificationPermission().then(setPerm) }, [])
  return (
    <>
      <span className="flex-1 text-muted">System notifications: <b>{perm}</b></span>
      {perm === 'default' && <Button size="sm" onClick={async () => { await requestNotificationPermission(); setPerm(await notificationPermission()) }}>Enable</Button>}
    </>
  )
}

function QR({ text }: { text: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(text, { margin: 1, width: 220, color: { dark: '#0a0f1e', light: '#ffffff' } }).then(setSrc) }, [text])
  return src ? <img src={src} alt={`QR code for ${text}`} className="h-44 w-44 rounded-xl bg-white p-2" /> : <div className="h-44 w-44" />
}

function MobileSetup() {
  const info = useQuery<any>({ queryKey: ['server-info'], queryFn: () => get('/api/server-info/') })
  const [, force] = useState(0)
  useEffect(() => pwa.subscribe(() => force((x) => x + 1)), [])
  const copy = (t: string) => { navigator.clipboard?.writeText(t); toast.success('Copied') }
  if (isNative) {
    return (
      <Card className="p-5">
        <div className="h-section">This app is connected to</div>
        <div className="mt-2 flex items-center gap-2 font-mono text-sm">{server.url}</div>
        <Button className="mt-4" onClick={() => window.dispatchEvent(new Event('lifeos:change-server'))}>Change server</Button>
      </Card>
    )
  }
  const d = info.data
  const local = d && /localhost|127\.0\.0\.1/.test(d.current_url)
  const phoneUrl: string | undefined = d && (local ? d.lan_urls[0] : d.current_url)
  return (
    <>
      <Card className="p-5">
        <div className="flex items-start gap-3">
          <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
          <div>
            <div className="h-section">Use LIFE OS on your phone</div>
            <p className="mt-1 text-sm text-muted">Two options: install the web app from your phone's browser, or use the LIFE OS Android app. Both connect to this same server and data.</p>
          </div>
        </div>
      </Card>
      {d && (
        <Card className="p-5">
          <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
            {phoneUrl && (local ? d.lan_enabled : true) ? <QR text={phoneUrl} /> : <div className="flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-line p-4 text-center text-xs text-faint">Phone access is off</div>}
            <div className="space-y-3 text-sm">
              <div className="h-section">Phone address</div>
              {local ? (
                d.lan_enabled ? (
                  <>
                    <div className="flex items-center gap-2"><Wifi className="h-4 w-4 text-success" /><span>Phones on the same Wi-Fi can open:</span></div>
                    {d.lan_urls.length === 0 && <div className="text-warn">No network address found — is this PC connected to Wi-Fi?</div>}
                    {d.lan_urls.map((u: string) => (
                      <div key={u} className="flex items-center gap-2"><code className="rounded bg-elevated px-2 py-1">{u}</code><Button size="icon" variant="ghost" onClick={() => copy(u)}><Copy className="h-3.5 w-3.5" /></Button></div>
                    ))}
                    <p className="text-xs text-faint">Scan the QR code with your phone camera. Works only while this PC is on and LIFE OS is running. Over plain http, phones may block the microphone and installing as an app — put LIFE OS online for the full experience.</p>
                  </>
                ) : (
                  <p className="text-muted">Phone access is turned off. Start LIFE OS with <code>LIFE-OS.bat</code> (it enables it automatically), or set <code>ALLOW_LAN=true</code> in <code>backend/.env</code> and run the server on <code>0.0.0.0:8000</code>.</p>
                )
              ) : (
                <>
                  <div className="flex items-center gap-2"><code className="rounded bg-elevated px-2 py-1">{d.current_url}</code><Button size="icon" variant="ghost" onClick={() => copy(d.current_url)}><Copy className="h-3.5 w-3.5" /></Button></div>
                  <p className="text-xs text-faint">Open this on your phone from anywhere{d.secure ? '' : ' (tip: use HTTPS so the app can be installed and the microphone works)'}.</p>
                </>
              )}
            </div>
          </div>
        </Card>
      )}
      <Card className="p-5 text-sm">
        <div className="h-section">Install as an app</div>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <div className="font-medium">Android (Chrome)</div>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-muted"><li>Open the phone address in Chrome</li><li>Tap <b>Install app</b> (or ⋮ → <b>Add to Home screen</b>)</li><li>Open LIFE OS from your home screen</li></ol>
          </div>
          <div>
            <div className="font-medium">iPhone (Safari)</div>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-muted"><li>Open the phone address in Safari</li><li>Tap <b>Share</b> → <b>Add to Home Screen</b></li><li>Open LIFE OS from your home screen</li></ol>
          </div>
        </div>
        {pwa.canInstall && <Button variant="primary" className="mt-4" icon={<Download className="h-4 w-4" />} onClick={() => pwa.install()}>Install on this device</Button>}
        <div className="mt-5 border-t border-line/60 pt-4">
          <div className="font-medium">Android app (APK)</div>
          <p className="mt-1 text-muted">Download <b>LIFE-OS.apk</b> from your GitHub repository's <b>Releases</b> page, install it, then enter the phone address above on its first screen.</p>
        </div>
      </Card>
    </>
  )
}
