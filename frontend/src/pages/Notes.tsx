import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ArrowLeft, BookOpen, Download, FileText, Loader2, NotebookPen, Paperclip, Pin, Plus, Search, Sparkles, Star, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RichEditor } from '../components/RichEditor'
import { toast } from '../components/toast'
import { Button, Card, CardHeader, Confirm, Empty, Field, Input, Loading, PageHeader, Select, Tabs, Textarea } from '../components/ui'
import { api, del, download, get, patch, post } from '../lib/api'
import { useDebounced, useInvalidate, useList } from '../lib/hooks'
import type { Attachment, JournalEntry, Note, Project, Subject } from '../lib/types'
import { ago, cn, fmtDate, ymd } from '../lib/utils'

export default function Notes() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'journal' ? 'journal' : 'notes'
  return (
    <div>
      <PageHeader title="Notes & Journal" icon={<BookOpen className="h-6 w-6" />} subtitle="Your knowledge base and daily reflections."
        actions={<Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={[{ value: 'notes', label: <><FileText className="h-3.5 w-3.5" />Notes</> }, { value: 'journal', label: <><NotebookPen className="h-3.5 w-3.5" />Journal</> }]} />} />
      {tab === 'notes' ? <NotesView /> : <JournalView />}
    </div>
  )
}

function NotesView() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'favorite' | 'pinned' | 'ai'>('all')
  const [tag, setTag] = useState('')
  const dq = useDebounced(q)
  const list = useList<Note>('notes', { search: dq, favorite: filter === 'favorite' ? 'true' : undefined, pinned: filter === 'pinned' ? 'true' : undefined, tag })
  const openId = params.get('open') ? Number(params.get('open')) : null
  const invalidate = useInvalidate()
  const items = (list.data ?? []).filter((n) => filter !== 'ai' || n.created_by_ai)
  const allTags = useMemo(() => Array.from(new Set((list.data ?? []).flatMap((n) => n.tags))).sort(), [list.data])
  const open = (id: number | null) => { const p = new URLSearchParams(params); if (id) p.set('open', String(id)); else p.delete('open'); setParams(p, { replace: true }) }
  const create = async () => { try { const n = await post<Note>('/api/notes/', { title: 'Untitled note', content: '' }); invalidate('notes'); open(n.id) } catch (e: any) { toast.error(e.message) } }

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <div className={cn('space-y-3', openId && 'hidden lg:block')}>
        <div className="flex gap-2">
          <div className="relative flex-1"><Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" className="pl-8" /></div>
          <Button variant="primary" size="icon" className="h-9 w-9" onClick={create} aria-label="New note"><Plus className="h-4 w-4" /></Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'pinned', 'favorite', 'ai'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={cn('chip py-1', filter === f ? 'bg-accent/15 text-accent' : 'bg-elevated text-muted')}>{{ all: 'All', pinned: 'Pinned', favorite: 'Favorites', ai: 'By Raichu' }[f]}</button>)}
          {allTags.length > 0 && <Select value={tag} onChange={(e) => setTag(e.target.value)} className="h-7 w-auto py-0 text-xs"><option value="">Any tag</option>{allTags.map((t) => <option key={t}>{t}</option>)}</Select>}
        </div>
        <Card className="max-h-[70vh] overflow-y-auto p-1.5">
          {list.isLoading && <Loading />}
          {!list.isLoading && items.length === 0 && <Empty icon={<FileText className="h-6 w-6" />} title="No notes" text="Capture ideas, lecture notes and research. Raichu can save its answers here too." action={<Button variant="subtle" onClick={create}>New note</Button>} />}
          {items.map((n) => (
            <button key={n.id} onClick={() => open(n.id)} className={cn('block w-full rounded-lg px-3 py-2.5 text-left transition', openId === n.id ? 'bg-accent/10' : 'hover:bg-elevated')}>
              <div className="flex items-center gap-1.5">
                {n.pinned && <Pin className="h-3 w-3 shrink-0 text-accent" />}
                {n.favorite && <Star className="h-3 w-3 shrink-0 fill-warn text-warn" />}
                {n.created_by_ai && <Sparkles className="h-3 w-3 shrink-0 text-violet" />}
                <span className="truncate text-sm font-medium">{n.title || 'Untitled'}</span>
              </div>
              <div className="mt-0.5 line-clamp-2 text-xs text-muted">{stripHtml(n.content) || 'Empty note'}</div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-faint"><span>{ago(n.updated_at)}</span>{n.tags.map((t) => <span key={t}>#{t}</span>)}{n.attachments.length > 0 && <span>📎 {n.attachments.length}</span>}</div>
            </button>
          ))}
        </Card>
      </div>
      <div className={cn(!openId && 'hidden lg:block')}>
        {openId ? <NoteEditor id={openId} onClose={() => open(null)} /> : <Card className="flex h-full min-h-[400px] items-center justify-center"><Empty icon={<FileText className="h-6 w-6" />} title="Select a note" text="Or create a new one." action={<Button variant="subtle" onClick={create}>New note</Button>} /></Card>}
      </div>
    </div>
  )
}

const stripHtml = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().slice(0, 160)

function NoteEditor({ id, onClose }: { id: number; onClose: () => void }) {
  const note = useQuery<Note>({ queryKey: ['notes', 'item', id], queryFn: () => get(`/api/notes/${id}/`) })
  const projects = useList<Project>('projects')
  const subjects = useList<Subject>('subjects')
  const invalidate = useInvalidate()
  const nav = useNavigate()
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [tags, setTags] = useState('')
  const [state, setState] = useState<'saved' | 'saving' | 'dirty'>('saved')
  const [confirm, setConfirm] = useState(false)
  const [uploading, setUploading] = useState(false)
  const loaded = useRef<number | null>(null)

  useEffect(() => {
    if (note.data && loaded.current !== note.data.id) {
      loaded.current = note.data.id
      setTitle(note.data.title); setContent(note.data.content); setTags(note.data.tags.join(', ')); setState('saved')
    }
  }, [note.data])

  // autosave
  useEffect(() => {
    if (state !== 'dirty') return
    const t = setTimeout(async () => {
      setState('saving')
      try { await patch(`/api/notes/${id}/`, { title: title || 'Untitled', content, tag_names: tags.split(',').map((x) => x.trim()).filter(Boolean) }); setState('saved'); invalidate('notes') }
      catch (e: any) { toast.error(`Autosave failed: ${e.message}`); setState('dirty') }
    }, 900)
    return () => clearTimeout(t)
  }, [title, content, tags, state, id]) // eslint-disable-line

  if (note.isLoading) return <Card><Loading /></Card>
  if (!note.data) return <Card><Empty title="Note not found" /></Card>
  const n = note.data
  const setMeta = async (body: Partial<Note> | Record<string, any>) => { await patch(`/api/notes/${id}/`, body); note.refetch(); invalidate('notes') }
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    try {
      for (const f of Array.from(files)) { const fd = new FormData(); fd.append('file', f); fd.append('note', String(id)); await api<Attachment>('/api/attachments/', { form: fd }) }
      note.refetch()
    } catch (e: any) { toast.error(e.message) } finally { setUploading(false) }
  }

  return (
    <Card className="flex min-h-[70vh] flex-col">
      <div className="flex items-center gap-1 border-b border-line/60 px-3 py-2">
        <Button size="icon" variant="ghost" className="lg:hidden" onClick={onClose}><ArrowLeft className="h-4 w-4" /></Button>
        <span className="flex items-center gap-1 text-[11px] text-faint">{state === 'saving' ? <><Loader2 className="h-3 w-3 animate-spin" />Saving…</> : state === 'dirty' ? 'Unsaved changes' : `Saved · ${ago(n.updated_at)}`}</span>
        <div className="ml-auto flex items-center gap-0.5">
          <Button size="icon" variant="ghost" title="Pin" onClick={() => setMeta({ pinned: !n.pinned })}><Pin className={cn('h-4 w-4', n.pinned && 'text-accent')} /></Button>
          <Button size="icon" variant="ghost" title="Favorite" onClick={() => setMeta({ favorite: !n.favorite })}><Star className={cn('h-4 w-4', n.favorite && 'fill-warn text-warn')} /></Button>
          <Button size="icon" variant="ghost" title="Ask Raichu about this note" onClick={() => nav('/aria', { state: { prompt: `Summarize my note "${n.title}" (note id ${n.id}) and suggest how to organize it.` } })}><Sparkles className="h-4 w-4" /></Button>
          <label className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-elevated hover:text-fg" title="Attach file">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}<input type="file" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = '' }} />
          </label>
          <Button size="icon" variant="ghost" title="Delete" onClick={() => setConfirm(true)}><Trash2 className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className="hidden lg:inline-flex" onClick={onClose}><X className="h-4 w-4" /></Button>
        </div>
      </div>
      <div className="flex-1 px-5 py-4">
        {n.created_by_ai && <div className="mb-2 flex items-center gap-1 text-xs text-violet"><Sparkles className="h-3 w-3" />Created by Raichu</div>}
        <input value={title} onChange={(e) => { setTitle(e.target.value); setState('dirty') }} placeholder="Title" className="w-full bg-transparent font-display text-2xl font-semibold outline-none placeholder:text-faint" />
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <Input value={tags} onChange={(e) => { setTags(e.target.value); setState('dirty') }} placeholder="tags, comma separated" className="h-8 text-xs" />
          <Select className="h-8 py-0 text-xs" value={n.project ?? ''} onChange={(e) => setMeta({ project: e.target.value || null })}><option value="">No project</option>{projects.data?.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select>
          <Select className="h-8 py-0 text-xs" value={n.subject ?? ''} onChange={(e) => setMeta({ subject: e.target.value || null })}><option value="">No subject</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        </div>
        {n.attachments.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {n.attachments.map((a) => (
              <span key={a.id} className="chip bg-elevated py-1 text-xs text-muted">
                <button className="flex items-center gap-1 hover:text-accent" onClick={() => download(a.url, a.original_name)}><Download className="h-3 w-3" />{a.original_name}</button>
                <span className="text-faint">{(a.size / 1024).toFixed(0)} KB</span>
                <button onClick={async () => { await del(`/api/attachments/${a.id}/`); note.refetch() }} className="hover:text-danger" aria-label="Remove attachment"><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="mt-2"><RichEditor docKey={n.id} value={n.content} onChange={(h) => { setContent(h); setState('dirty') }} /></div>
      </div>
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Delete note?" onConfirm={async () => { await del(`/api/notes/${id}/`); invalidate('notes'); setConfirm(false); onClose() }} />
    </Card>
  )
}

const MOODS = [{ v: 1, e: '😞', l: 'Awful' }, { v: 2, e: '😕', l: 'Bad' }, { v: 3, e: '😐', l: 'Okay' }, { v: 4, e: '🙂', l: 'Good' }, { v: 5, e: '😄', l: 'Great' }]

function JournalView() {
  const [date, setDate] = useState(ymd(new Date()))
  const entries = useList<JournalEntry>('journal')
  const moods = useQuery<{ date: string; mood: number }[]>({ queryKey: ['journal', 'moods'], queryFn: () => get('/api/journal/moods/?days=60') })
  const invalidate = useInvalidate()
  const existing = (entries.data ?? []).find((e) => e.date === date)
  const [f, setF] = useState<Partial<JournalEntry>>({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { setF(existing ?? { date, title: '', content: '', mood: null, gratitude: '', wins: '', improvements: '' }) }, [existing?.id, date]) // eslint-disable-line

  const save = async () => {
    setSaving(true)
    try {
      if (existing) await patch(`/api/journal/${existing.id}/`, f); else await post('/api/journal/', { ...f, date })
      invalidate('journal'); toast.success('Journal saved')
    } catch (e: any) { toast.error(e.message) } finally { setSaving(false) }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Input type="date" value={date} max={ymd(new Date())} onChange={(e) => setDate(e.target.value)} className="w-auto" />
          <span className="font-display text-lg font-semibold">{format(new Date(date + 'T00:00'), 'EEEE, d MMMM')}</span>
          {existing && <span className="text-xs text-faint">Last saved {ago(existing.created_at)}</span>}
        </div>
        <div className="mb-4">
          <div className="label">How was your day?</div>
          <div className="flex gap-2">{MOODS.map((m) => (
            <button key={m.v} onClick={() => setF({ ...f, mood: m.v })} title={m.l} className={cn('flex flex-1 flex-col items-center rounded-xl border py-2 text-2xl transition', f.mood === m.v ? 'border-accent bg-accent/10' : 'border-line/60 hover:border-accent/40')}>
              {m.e}<span className="mt-0.5 text-[10px] text-muted">{m.l}</span>
            </button>
          ))}</div>
        </div>
        <div className="space-y-3">
          <Input value={f.title ?? ''} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Title (optional)" />
          <Textarea value={f.content ?? ''} onChange={(e) => setF({ ...f, content: e.target.value })} placeholder="Daily reflection — what happened, what you learned, how you feel…" className="min-h-[180px]" />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="🙏 Grateful for"><Textarea value={f.gratitude ?? ''} onChange={(e) => setF({ ...f, gratitude: e.target.value })} /></Field>
            <Field label="🏆 Wins"><Textarea value={f.wins ?? ''} onChange={(e) => setF({ ...f, wins: e.target.value })} /></Field>
            <Field label="🔧 To improve"><Textarea value={f.improvements ?? ''} onChange={(e) => setF({ ...f, improvements: e.target.value })} /></Field>
          </div>
          <div className="flex justify-end gap-2">
            {existing && <Button variant="ghost" className="text-danger" onClick={async () => { if (confirm('Delete this entry?')) { await del(`/api/journal/${existing.id}/`); invalidate('journal') } }}>Delete</Button>}
            <Button variant="primary" loading={saving} onClick={save}>Save entry</Button>
          </div>
        </div>
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Mood trend" subtitle="Last 60 days" />
          <div className="h-40 px-2 pb-3">
            {(moods.data ?? []).length < 2 ? <div className="p-4 text-center text-xs text-faint">Log your mood on a few days to see the trend.</div> : (
              <ResponsiveContainer>
                <LineChart data={moods.data!.map((m) => ({ ...m, d: format(new Date(m.date + 'T00:00'), 'd MMM') }))}>
                  <CartesianGrid vertical={false} stroke="rgb(var(--line))" strokeDasharray="3 3" />
                  <XAxis dataKey="d" tick={{ fill: 'rgb(var(--faint))', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis domain={[1, 5]} ticks={[1, 3, 5]} tickFormatter={(v) => MOODS[v - 1]?.e ?? ''} width={26} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(v: any) => MOODS[Number(v) - 1]?.l} contentStyle={{ background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }} />
                  <Line type="monotone" dataKey="mood" stroke="rgb(var(--violet))" strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Past entries" />
          <div className="max-h-96 overflow-y-auto px-2 pb-2">
            {(entries.data ?? []).length === 0 && <Empty title="No entries yet" />}
            {entries.data?.map((e) => (
              <button key={e.id} onClick={() => setDate(e.date)} className={cn('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-elevated', e.date === date && 'bg-accent/10')}>
                <span className="text-xl">{e.mood ? MOODS[e.mood - 1].e : '📝'}</span>
                <span className="min-w-0 flex-1"><span className="block text-sm">{fmtDate(e.date)}</span><span className="block truncate text-xs text-muted">{e.title || e.content.slice(0, 60) || '—'}</span></span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}
