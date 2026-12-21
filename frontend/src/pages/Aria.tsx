import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowUp, Bot, Check, ChevronDown, ChevronRight, Copy, FileText, Loader2, MessageSquarePlus, Mic, MicOff, MoreHorizontal,
  Paperclip, Pencil, Pin, Search, Sparkles, Square, Trash2, Wrench, X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ApprovalCard } from '../components/ApprovalCard'
import { AriaTabs } from '../components/AriaTabs'
import { Markdown } from '../components/Markdown'
import { toast } from '../components/toast'
import { Button, Confirm, Input, Spinner, useClickOutside } from '../components/ui'
import { api, del, get, patch, post, stream } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useDebounced, useInvalidate } from '../lib/hooks'
import type { Attachment, Block, Conversation, Message } from '../lib/types'
import { ago, cn } from '../lib/utils'

const TOOL_LABEL: Record<string, string> = {
  get_overview: 'Reviewed your overview', get_daily_schedule: 'Checked schedule', get_productivity_report: 'Built productivity report',
  search_tasks: 'Searched tasks', create_task: 'Created task', create_tasks_bulk: 'Created tasks', update_task: 'Updated task', complete_task: 'Completed task',
  reschedule_tasks: 'Rescheduled tasks', delete_task: 'Delete task', list_projects: 'Looked at projects', create_project: 'Created project', update_project: 'Updated project',
  get_project_report: 'Project report', list_goals: 'Looked at goals', create_goal: 'Created goal', update_goal: 'Updated goal', list_habits: 'Looked at habits',
  create_habit: 'Created habit', check_in_habit: 'Checked in habit', list_academics: 'Reviewed academics', create_subject: 'Created subject',
  create_study_sessions: 'Planned study sessions', create_assignment: 'Added assignment', create_exam: 'Added exam', list_events: 'Checked calendar',
  find_free_slots: 'Found free time', create_calendar_event: 'Calendar event', update_calendar_event: 'Change event', delete_calendar_event: 'Delete event',
  create_reminder: 'Set reminder', search_notes: 'Searched notes', get_note: 'Read note', create_note: 'Saved note', update_note: 'Updated note', delete_note: 'Delete note',
  read_journal: 'Read journal', read_attachment: 'Read document', save_memory: 'Memory', list_memories: 'Checked memory', forget_memory: 'Forget memory',
  start_agent_job: 'Started Agent Mode', web_search: 'Searched the web', google_calendar_sync: 'Synced Google Calendar', gmail_search: 'Searched Gmail',
  send_email: 'Send email', drive_search: 'Searched Drive', make_payment: 'Payment (restricted)',
}

const STARTERS = [
  'আগামীকালের রুটিন তৈরি করো।',
  'আমার আজকের সব কাজ Priority অনুযায়ী সাজাও।',
  'যেসব কাজ শেষ হয়নি সেগুলো আগামী সপ্তাহে Reorganize করো।',
  'আমাকে প্রতিদিন রাত ১০টায় Daily Review করার Reminder দাও।',
  'এই সপ্তাহের আমার সব গুরুত্বপূর্ণ কাজের রিপোর্ট দাও।',
  'Make a study plan for my upcoming exams using my free time.',
]

type Live = { text: string; tools: { id: string; name: string; input: any; ok?: boolean; result?: any }[]; segments: (string | { tool: string })[] }

export default function Aria() {
  const { id } = useParams()
  const convId = id ? Number(id) : null
  const nav = useNavigate()
  const loc = useLocation() as { state?: { prompt?: string } }
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const { user } = useAuth()
  const [input, setInput] = useState('')
  const [live, setLive] = useState<Live | null>(null)
  const [pendingUser, setPendingUser] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState<Attachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [showList, setShowList] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const ta = useRef<HTMLTextAreaElement>(null)

  const status = useQuery<any>({ queryKey: ['aria-status'], queryFn: () => get('/api/aria/status/') })
  const msgs = useQuery<Message[]>({ queryKey: ['messages', convId], queryFn: () => get(`/api/conversations/${convId}/messages/`), enabled: convId != null })

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.data, live, pendingUser])
  useEffect(() => { setShowList(false) }, [convId])

  const send = useCallback(async (text: string) => {
    if (!text.trim() || busy) return
    setBusy(true)
    setPendingUser(text)
    setInput('')
    const attach = files.map((f) => f.id)
    setFiles([])
    setLive({ text: '', tools: [], segments: [] })
    const ctrl = new AbortController()
    abort.current = ctrl
    let cid = convId
    try {
      await stream('/api/aria/chat/', { message: text, conversation: convId, attachments: attach }, (ev) => {
        if (ev.type === 'user_message') {
          if (!cid) { cid = ev.conversation; nav(`/aria/${ev.conversation}`, { replace: true }) }
          qc.invalidateQueries({ queryKey: ['conversations'] })
        } else if (ev.type === 'text') {
          setLive((l) => {
            if (!l) return l
            const segs = [...l.segments]
            if (typeof segs[segs.length - 1] === 'string') segs[segs.length - 1] = (segs[segs.length - 1] as string) + ev.delta
            else segs.push(ev.delta)
            return { ...l, text: l.text + ev.delta, segments: segs }
          })
        } else if (ev.type === 'tool_call') {
          setLive((l) => l && { ...l, tools: [...l.tools, { id: ev.id, name: ev.name, input: ev.input }], segments: [...l.segments, { tool: ev.id }] })
        } else if (ev.type === 'tool_result') {
          setLive((l) => l && { ...l, tools: l.tools.map((t) => (t.id === ev.id ? { ...t, ok: ev.ok, result: ev.result } : t)) })
        } else if (ev.type === 'error') {
          toast.error(ev.error)
        }
      }, ctrl.signal)
    } catch (e: any) {
      if (e.name !== 'AbortError') toast.error(e.message)
    } finally {
      setBusy(false)
      abort.current = null
      if (cid) await qc.invalidateQueries({ queryKey: ['messages', cid] })
      setLive(null)
      setPendingUser(null)
      qc.invalidateQueries({ queryKey: ['conversations'] })
      qc.invalidateQueries({ queryKey: ['aria-status'] })
      invalidate('tasks', 'projects', 'goals', 'habits', 'events', 'notes', 'subjects', 'study-sessions', 'assignments', 'exams', 'memories', 'agent-jobs', 'approvals')
    }
  }, [busy, convId, files, nav, qc, invalidate])

  // prompt passed from dashboard / quick create / palette
  const consumed = useRef(false)
  useEffect(() => {
    const p = loc.state?.prompt
    if (p && !consumed.current) {
      consumed.current = true
      window.history.replaceState({}, '')
      if (convId) nav('/aria', { replace: true, state: { prompt: p } })
      else send(p)
    }
  }, [loc.state, send, convId, nav])

  const upload = async (list: FileList | null) => {
    if (!list?.length) return
    setUploading(true)
    try {
      for (const f of Array.from(list).slice(0, 5)) {
        const fd = new FormData()
        fd.append('file', f)
        const a = await api<Attachment>('/api/attachments/', { form: fd })
        setFiles((x) => [...x, a])
      }
    } catch (e: any) { toast.error(e.message) } finally { setUploading(false) }
  }

  const empty = !convId && !pendingUser
  const notConfigured = status.data && !status.data.configured

  return (
    <div className="-mx-3 -my-5 flex h-[calc(100dvh-56px-64px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:-mx-6 sm:-my-6 md:h-[calc(100dvh-56px)]">
      <ConversationList current={convId} open={showList} onClose={() => setShowList(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-line/60 px-3 py-2">
          <AriaTabs />
          <div className="ml-auto flex gap-1 lg:hidden">
            <Button size="sm" variant="ghost" onClick={() => setShowList(true)}>History</Button>
            <Button size="icon" variant="ghost" onClick={() => nav('/aria')} aria-label="New chat"><MessageSquarePlus className="h-4 w-4" /></Button>
          </div>
        </div>
        {notConfigured && (
          <div className="mx-4 mt-3 flex items-start gap-2.5 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <div><b>Raichu's AI provider isn't configured.</b> <span className="text-muted">{status.data.error} — add your key to <code>backend/.env</code> and restart the backend. All other modules work normally.</span></div>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-6">
            {empty && (
              <div className="flex flex-col items-center pt-[8vh] text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-violet shadow-glow"><Sparkles className="h-7 w-7 text-slate-950" /></div>
                <h1 className="font-display text-2xl font-semibold">Hi {user?.profile.display_name || user?.username}, I'm Raichu.</h1>
                <p className="mt-2 max-w-md text-sm text-muted">I can plan your day, organize tasks, build study plans, manage projects and goals, and act on your LIFE OS data. English বা বাংলা — দুটোতেই বলতে পারেন।</p>
                <div className="mt-8 grid w-full gap-2 sm:grid-cols-2">
                  {STARTERS.map((s) => (
                    <button key={s} onClick={() => send(s)} className="card px-4 py-3 text-left text-sm text-muted transition hover:border-accent/40 hover:text-fg">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.isLoading && convId && <div className="flex justify-center py-10"><Spinner /></div>}
            <div className="space-y-6">
              {(msgs.data ?? []).map((m, i, arr) => {
                const prev = arr[i - 1]
                const continued = !!prev && prev.role === 'assistant' && prev.kind === 'chat' && m.role === 'assistant' && m.kind === 'chat'
                return <MessageView key={m.id} m={m} continued={continued} />
              })}
              {pendingUser && <UserBubble text={pendingUser} />}
              {live && <LiveView live={live} />}
            </div>
            <div ref={bottom} className="h-4" />
          </div>
        </div>
        <div className="border-t border-line/60 bg-bg/60 px-4 pb-4 pt-3 backdrop-blur">
          <div className="mx-auto max-w-3xl">
            {files.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {files.map((f) => (
                  <span key={f.id} className="chip bg-elevated py-1 text-xs text-muted"><FileText className="h-3 w-3" />{f.original_name}
                    <button onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} aria-label="Remove"><X className="h-3 w-3" /></button></span>
                ))}
              </div>
            )}
            <div className="card flex items-end gap-2 p-2 focus-within:ring-2 focus-within:ring-accent/25">
              <label className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-elevated hover:text-fg" title="Attach files (PDF, DOCX, TXT, images…)">
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
                <input type="file" multiple className="hidden" accept=".pdf,.docx,.txt,.md,.csv,.pptx,.xlsx,.json,.png,.jpg,.jpeg,.gif,.webp" onChange={(e) => { upload(e.target.files); e.target.value = '' }} />
              </label>
              <VoiceButton onText={(t) => { setInput((x) => (x ? x + ' ' : '') + t); ta.current?.focus() }} />
              <textarea ref={ta} value={input} onChange={(e) => setInput(e.target.value)} rows={1} placeholder="Message Raichu…"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
                className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent px-1 py-2 text-sm outline-none placeholder:text-faint"
                style={{ height: 'auto' }} onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px' }} />
              {busy ? (
                <Button variant="secondary" size="icon" onClick={() => abort.current?.abort()} aria-label="Stop"><Square className="h-3.5 w-3.5" /></Button>
              ) : (
                <Button variant="primary" size="icon" onClick={() => send(input)} disabled={!input.trim()} aria-label="Send"><ArrowUp className="h-4 w-4" /></Button>
              )}
            </div>
            <div className="mt-1.5 text-center text-[10px] text-faint">Raichu acts on your data. Deletions, emails and calendar changes always ask for approval. Every action is logged and revertible in Approvals & History.</div>
          </div>
        </div>
      </div>
    </div>
  )
}

function UserBubble({ text, attachments }: { text: string; attachments?: number[] }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent/15 px-4 py-2.5 text-sm ring-1 ring-accent/20">
        <div className="whitespace-pre-wrap">{text}</div>
        {attachments && attachments.length > 0 && <div className="mt-1 text-[11px] text-muted"><Paperclip className="mr-1 inline h-3 w-3" />{attachments.length} attachment{attachments.length > 1 ? 's' : ''}</div>}
      </div>
    </div>
  )
}

function AssistantShell({ children, actions, continued }: { children: React.ReactNode; actions?: React.ReactNode; continued?: boolean }) {
  return (
    <div className={cn('group flex gap-3', continued && '-mt-4')}>
      {continued ? <div className="w-7 shrink-0" /> : <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-violet"><Bot className="h-4 w-4 text-slate-950" /></div>}
      <div className="min-w-0 flex-1 space-y-2">{children}{actions}</div>
    </div>
  )
}

function MessageView({ m, continued }: { m: Message; continued?: boolean }) {
  if (m.role === 'user') return <UserBubble text={m.text} attachments={m.attachment_ids} />
  if (m.kind === 'notice') {
    return <div className="mx-auto w-fit max-w-full rounded-lg border border-line/60 bg-elevated/50 px-3 py-1.5 text-center text-xs text-muted">{m.text}</div>
  }
  const parts = m.blocks.filter((b) => (b.type === 'text' && b.text) || b.type === 'tool_use')
  if (!parts.length) return null
  const fullText = m.blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
  return (
    <AssistantShell continued={continued} actions={fullText && <MsgActions text={fullText} />}>
      {parts.map((b, i) => b.type === 'text' ? <Markdown key={i}>{b.text!}</Markdown> : <ToolCard key={b.id} name={b.name!} input={b.input} ok={b.result?.ok} result={b.result?.data} />)}
    </AssistantShell>
  )
}

function LiveView({ live }: { live: Live }) {
  const toolMap = Object.fromEntries(live.tools.map((t) => [t.id, t]))
  return (
    <AssistantShell>
      {live.segments.length === 0 && <div className="flex items-center gap-2 text-sm text-muted"><span className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-pulse2 rounded-full bg-accent" style={{ animationDelay: `${i * 0.15}s` }} />)}</span>Thinking…</div>}
      {live.segments.map((s, i) => typeof s === 'string' ? <Markdown key={i}>{s}</Markdown> : <ToolCard key={s.tool} {...toolMap[s.tool]} running={toolMap[s.tool]?.ok === undefined} />)}
    </AssistantShell>
  )
}

function ToolCard({ name, input, ok, result, running }: { name: string; input: any; ok?: boolean; result?: any; running?: boolean }) {
  const [open, setOpen] = useState(false)
  const summary = useMemo(() => summarize(name, input, result), [name, input, result])
  if (result?.status === 'pending_approval') return <ApprovalCard id={result.approval_id} />
  const err = ok === false
  return (
    <div className={cn('rounded-xl border text-xs', err ? 'border-danger/40 bg-danger/[.06]' : 'border-line/60 bg-elevated/40')}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" /> : err ? <X className="h-3.5 w-3.5 text-danger" /> : <Check className="h-3.5 w-3.5 text-success" />}
        <Wrench className="h-3 w-3 text-faint" />
        <span className="font-medium">{TOOL_LABEL[name] ?? name}</span>
        <span className="min-w-0 flex-1 truncate text-muted">{err ? result?.error : summary}</span>
        {open ? <ChevronDown className="h-3.5 w-3.5 text-faint" /> : <ChevronRight className="h-3.5 w-3.5 text-faint" />}
      </button>
      {open && (
        <div className="space-y-2 border-t border-line/50 px-3 py-2">
          <div><div className="mb-0.5 text-[10px] uppercase tracking-wider text-faint">Input</div><pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-muted">{JSON.stringify(input, null, 2)}</pre></div>
          {result !== undefined && <div><div className="mb-0.5 text-[10px] uppercase tracking-wider text-faint">Result</div><pre className="max-h-60 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-muted">{typeof result === 'string' ? result : JSON.stringify(result, null, 2)}</pre></div>}
        </div>
      )}
    </div>
  )
}

function summarize(name: string, input: any, r: any): string {
  if (!r) return ''
  try {
    if (r.created?.title || r.created?.name) return `“${r.created.title ?? r.created.name}”`
    if (r.created === false && r.conflicts) return `Not created — conflicts with ${r.conflicts.map((c: any) => c.title).join(', ')}`
    if (r.created_count != null) return `${r.created_count} item(s)`
    if (r.updated?.title) return `“${r.updated.title}”`
    if (r.completed?.title) return `“${r.completed.title}”`
    if (r.rescheduled) return `${r.rescheduled.length} task(s)`
    if (r.total != null) return `${r.total} found`
    if (r.results) return `${r.results.length} result(s) for “${r.query}”`
    if (r.notes) return `${r.notes.length} note(s)`
    if (r.schedule) return `${r.schedule.length} item(s), ${r.free_slots?.length ?? 0} free slot(s)`
    if (r.saved) return `${r.status === 'suggested' ? 'Suggested' : 'Saved'}: ${r.saved}`
    if (r.job_id) return `Job #${r.job_id}`
  } catch { /* ignore */ }
  return input?.title ?? input?.query ?? ''
}

function MsgActions({ text }: { text: string }) {
  const invalidate = useInvalidate()
  const saveNote = async () => {
    const title = text.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').slice(0, 80) || 'Raichu note'
    const html = text.split(/\n{2,}/).map((p) => `<p>${p.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!).replace(/\n/g, '<br>')}</p>`).join('')
    try { await post('/api/notes/', { title, content: html, tag_names: ['aria'] }); invalidate('notes'); toast.success('Saved to Notes') } catch (e: any) { toast.error(e.message) }
  }
  return (
    <div className="flex gap-1 opacity-0 transition group-hover:opacity-100">
      <Button size="sm" variant="ghost" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => { navigator.clipboard.writeText(text); toast.success('Copied') }}>Copy</Button>
      <Button size="sm" variant="ghost" icon={<FileText className="h-3.5 w-3.5" />} onClick={saveNote}>Save to Notes</Button>
    </div>
  )
}

function VoiceButton({ onText }: { onText: (t: string) => void }) {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  const [on, setOn] = useState(false)
  const [lang, setLang] = useState<'en-US' | 'bn-BD'>(() => (localStorage.getItem('lifeos-voice') as any) || 'en-US')
  const rec = useRef<any>(null)
  if (!SR) return null
  const toggle = () => {
    if (on) { rec.current?.stop(); return }
    const r = new SR()
    r.lang = lang
    r.interimResults = false
    r.continuous = false
    r.onresult = (e: any) => onText(Array.from(e.results).map((x: any) => x[0].transcript).join(' '))
    r.onerror = (e: any) => { toast.error(`Voice input: ${e.error}`); setOn(false) }
    r.onend = () => setOn(false)
    rec.current = r
    r.start()
    setOn(true)
  }
  return (
    <div className="flex items-center">
      <button onClick={toggle} title={`Voice input (${lang})`} className={cn('flex h-9 w-9 items-center justify-center rounded-lg', on ? 'bg-danger/15 text-danger' : 'text-muted hover:bg-elevated hover:text-fg')}>
        {on ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      <button onClick={() => { const n = lang === 'en-US' ? 'bn-BD' : 'en-US'; setLang(n); localStorage.setItem('lifeos-voice', n) }} className="px-1 text-[10px] font-semibold text-faint hover:text-fg" title="Switch voice language">
        {lang === 'en-US' ? 'EN' : 'বা'}
      </button>
    </div>
  )
}

function ConversationList({ current, open, onClose }: { current: number | null; open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 250)
  const list = useQuery<Conversation[]>({ queryKey: ['conversations', dq], queryFn: () => get(`/api/conversations/${dq ? `?search=${encodeURIComponent(dq)}` : ''}`) })
  const [delId, setDelId] = useState<number | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['conversations'] })
  const body = (
    <div className="flex h-full w-72 flex-col border-r border-line/60 bg-surface/50">
      <div className="space-y-2 p-3">
        <Button variant="primary" className="w-full" icon={<MessageSquarePlus className="h-4 w-4" />} onClick={() => { nav('/aria'); onClose() }}>New conversation</Button>
        <div className="relative"><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" className="h-8 pl-8 text-xs" /></div>
      </div>
      <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {list.data?.length === 0 && <div className="p-4 text-center text-xs text-faint">No conversations yet</div>}
        {list.data?.map((c) => <ConvItem key={c.id} c={c} active={c.id === current} onOpen={() => { nav(`/aria/${c.id}`); onClose() }} onDelete={() => setDelId(c.id)} refresh={refresh} />)}
      </div>
      <Confirm open={delId != null} onClose={() => setDelId(null)} title="Delete conversation?" text="The conversation and its messages will be permanently deleted. Actions Raichu already took are not undone."
        onConfirm={async () => { await del(`/api/conversations/${delId}/`); if (delId === current) nav('/aria'); setDelId(null); refresh() }} />
    </div>
  )
  return (
    <>
      <div className="hidden lg:block">{body}</div>
      {open && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={onClose}><div className="h-full w-72 animate-slide-in" onClick={(e) => e.stopPropagation()}>{body}</div></div>}
    </>
  )
}

function ConvItem({ c, active, onOpen, onDelete, refresh }: { c: Conversation; active: boolean; onOpen: () => void; onDelete: () => void; refresh: () => void }) {
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(c.title)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setMenu(false))
  const save = async () => { setEditing(false); if (title.trim() && title !== c.title) { await patch(`/api/conversations/${c.id}/`, { title: title.trim() }); refresh() } }
  return (
    <div ref={ref} className={cn('group relative rounded-lg', active ? 'bg-accent/10' : 'hover:bg-elevated')}>
      {editing ? (
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} className="input h-8 text-xs" />
      ) : (
        <button onClick={onOpen} className="block w-full px-3 py-2 pr-8 text-left">
          <div className="flex items-center gap-1.5 truncate text-sm">{c.pinned && <Pin className="h-3 w-3 shrink-0 text-accent" />}<span className="truncate">{c.title}</span></div>
          <div className="truncate text-[11px] text-faint">{ago(c.updated_at)}</div>
        </button>
      )}
      {!editing && (
        <button onClick={() => setMenu(!menu)} className="absolute right-1.5 top-2 rounded p-1 text-faint opacity-0 hover:bg-line/50 hover:text-fg group-hover:opacity-100" aria-label="Conversation menu"><MoreHorizontal className="h-3.5 w-3.5" /></button>
      )}
      {menu && (
        <div className="glass absolute right-1 top-8 z-10 w-36 rounded-lg p-1 text-xs shadow-xl">
          <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-elevated" onClick={() => { setMenu(false); setEditing(true) }}><Pencil className="h-3 w-3" />Rename</button>
          <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-elevated" onClick={async () => { setMenu(false); await patch(`/api/conversations/${c.id}/`, { pinned: !c.pinned }); refresh() }}><Pin className="h-3 w-3" />{c.pinned ? 'Unpin' : 'Pin'}</button>
          <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-danger hover:bg-danger/10" onClick={() => { setMenu(false); onDelete() }}><Trash2 className="h-3 w-3" />Delete</button>
        </div>
      )}
    </div>
  )
}
