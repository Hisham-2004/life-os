import { useQuery } from '@tanstack/react-query'
import {
  BarChart3, Bell, Bot, BookOpen, CalendarDays, CheckSquare, ChevronsLeft, ChevronsRight, FolderKanban, GraduationCap,
  Download, LayoutDashboard, LogOut, Menu, Moon, MoreHorizontal, Plus, Repeat, Search, Settings as SettingsIcon, ShieldCheck, Smartphone, Sparkles, Sun, Target, Workflow, X,
} from 'lucide-react'
import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { get, patch, post } from '../lib/api'
import { useAuth } from '../lib/auth'
import type { Notification } from '../lib/types'
import { ago, cn } from '../lib/utils'
import { notificationPermission, pwa, requestNotificationPermission, showSystemNotification } from '../lib/native'
import { CommandPalette } from './CommandPalette'
import { QuickCreate } from './QuickCreate'
import { Button, Modal, useClickOutside } from './ui'

const NAV: { to: string; label: string; icon: ReactNode; key?: string; section?: string; match?: string[] }[] = [
  { to: '/', label: 'Home', icon: <LayoutDashboard />, key: 'd' },
  { to: '/aria', label: 'Raichu', icon: <Sparkles />, key: 'a', match: ['/aria', '/agent', '/approvals'] },
  { to: '/tasks', label: 'Tasks', icon: <CheckSquare />, key: 't', section: 'Plan' },
  { to: '/calendar', label: 'Calendar', icon: <CalendarDays />, key: 'c' },
  { to: '/projects', label: 'Projects', icon: <FolderKanban />, key: 'p' },
  { to: '/goals', label: 'Goals', icon: <Target />, key: 'g' },
  { to: '/study', label: 'Study', icon: <GraduationCap />, key: 's', section: 'Grow' },
  { to: '/habits', label: 'Habits', icon: <Repeat />, key: 'h' },
  { to: '/notes', label: 'Notes & Journal', icon: <BookOpen />, key: 'n' },
  { to: '/analytics', label: 'Insights', icon: <BarChart3 />, key: 'y', section: 'Review' },
]
const SETTINGS_NAV = { to: '/settings', label: 'Settings', icon: <SettingsIcon />, key: ',' }

export function Logo({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-violet shadow-glow">
        <span className="font-display text-sm font-bold text-slate-950">L</span>
      </div>
      {!collapsed && (
        <div className="leading-tight">
          <div className="font-display text-[15px] font-bold tracking-wide">LIFE OS</div>
          <div className="text-[10px] text-faint">Personal HQ</div>
        </div>
      )}
    </div>
  )
}

export default function Layout() {
  const { user, logout, updateSettings } = useAuth()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('lifeos-sidebar') === '1')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const nav = useNavigate()
  const loc = useLocation()
  const status = useQuery({ queryKey: ['aria-status'], queryFn: () => get('/api/aria/status/'), refetchInterval: 30000 })

  useEffect(() => { localStorage.setItem('lifeos-sidebar', collapsed ? '1' : '0') }, [collapsed])
  useEffect(() => setMobileOpen(false), [loc.pathname])

  // Global keyboard shortcuts
  const gPressed = useRef(0)
  const onKey = useCallback((e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); return }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); nav('/aria'); return }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === '/') { e.preventDefault(); setPaletteOpen(true) }
    else if (e.key === 'q' || e.key === 'N') { e.preventDefault(); setQuickOpen(true) }
    else if (e.key === '?') setHelpOpen(true)
    else if (e.key === 'g') gPressed.current = Date.now()
    else if (Date.now() - gPressed.current < 900) {
      const item = [...NAV, SETTINGS_NAV].find((n) => n.key === e.key)
      if (item) { e.preventDefault(); nav(item.to) }
      gPressed.current = 0
    }
  }, [nav])
  useEffect(() => { window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [onKey])

  const isDark = document.documentElement.classList.contains('dark')
  const name = user?.profile.display_name || user?.username || ''
  const pending = status.data?.pending_approvals ?? 0

  const sidebar = (mobile = false) => (
    <aside className={cn('glass flex h-full flex-col border-y-0 border-l-0', mobile ? 'w-72 bg-surface' : collapsed ? 'w-[68px]' : 'w-60', 'transition-[width] duration-200')}>
      <div className={cn('flex min-h-14 items-center px-4', collapsed && !mobile && 'justify-center px-0')} style={mobile ? { paddingTop: 'env(safe-area-inset-top)' } : undefined}>
        <Logo collapsed={collapsed && !mobile} />
        {mobile && <Button variant="ghost" size="icon" className="ml-auto" onClick={() => setMobileOpen(false)}><X className="h-4 w-4" /></Button>}
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">
        {NAV.map((n) => (
          <div key={n.to}>
            {n.section && (!collapsed || mobile) && <div className="mb-1 mt-4 px-2.5 text-[10px] font-semibold uppercase tracking-widest text-faint">{n.section}</div>}
            {n.section && collapsed && !mobile && <div className="mx-3 my-3 border-t border-line/60" />}
            <SideLink n={n} collapsed={collapsed && !mobile} badge={n.to === '/aria' ? pending : 0} />
          </div>
        ))}
      </nav>
      <div className="space-y-1 border-t border-line/60 p-2.5">
        <SideLink n={SETTINGS_NAV} collapsed={collapsed && !mobile} badge={0} />
        {!mobile && (
          <button onClick={() => setCollapsed(!collapsed)} className="flex w-full items-center justify-center gap-2 rounded-lg py-1.5 text-xs text-faint hover:bg-elevated hover:text-fg">
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
          </button>
        )}
      </div>
    </aside>
  )

  return (
    <div className="flex h-full">
      <div className="hidden md:block">{sidebar()}</div>
      {mobileOpen && <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setMobileOpen(false)}><div onClick={(e) => e.stopPropagation()} className="h-full w-72 animate-slide-in">{sidebar(true)}</div></div>}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 flex min-h-14 items-center gap-2 border-x-0 border-t-0 px-3 sm:px-5" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></Button>
          <button onClick={() => setPaletteOpen(true)} className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-elevated/50 px-3 text-sm text-faint transition hover:border-accent/40 sm:max-w-md">
            <Search className="h-4 w-4 shrink-0" />
            <span className="truncate">Search everything…</span>
            <span className="ml-auto hidden gap-1 sm:flex"><span className="kbd">Ctrl</span><span className="kbd">K</span></span>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <InstallButton />
            <Button variant="primary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setQuickOpen(true)} className="hidden sm:inline-flex">Create</Button>
            <Notifications />
            <ProfileMenu name={name} email={user?.email ?? ''} onLogout={logout} onHelp={() => setHelpOpen(true)}
              isDark={isDark} onTheme={() => updateSettings({ theme: isDark ? 'light' : 'dark' })} />
          </div>
        </header>
        <main className="flex-1 overflow-y-auto pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0">
          <div className="mx-auto w-full max-w-[1400px] px-3 py-5 sm:px-6 sm:py-6"><Outlet /></div>
        </main>
        <MobileNav onCreate={() => setQuickOpen(true)} onMore={() => setMobileOpen(true)} pending={pending} />
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} nav={[...NAV, { to: '/agent', label: 'Agent Mode', icon: <Workflow /> }, { to: '/approvals', label: 'Approvals & history', icon: <ShieldCheck /> }, SETTINGS_NAV]} onCreate={() => { setPaletteOpen(false); setQuickOpen(true) }} />
      <QuickCreate open={quickOpen} onClose={() => setQuickOpen(false)} />
      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard shortcuts" size="sm">
        <div className="space-y-2 text-sm">
          {[['Ctrl / ⌘ + K', 'Search & commands'], ['/', 'Search'], ['Q', 'Quick create'], ['Ctrl / ⌘ + J', 'Open Raichu'], ['?', 'This help'],
            ...[...NAV, SETTINGS_NAV].filter((n) => n.key).map((n) => [`G then ${n.key!.toUpperCase()}`, `Go to ${n.label}`])].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between"><span className="text-muted">{v}</span><span className="kbd">{k}</span></div>
          ))}
        </div>
      </Modal>
    </div>
  )
}

function Notifications() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false))
  const nav = useNavigate()
  const q = useQuery<{ unread: number; results: Notification[] }>({ queryKey: ['notifications'], queryFn: () => get('/api/notifications/'), refetchInterval: 60000 })
  const markAll = async () => { await post('/api/notifications/mark_all_read/'); q.refetch() }
  const openItem = async (n: Notification) => {
    if (!n.read) await patch(`/api/notifications/${n.id}/`, { read: true }).catch(() => null)
    q.refetch()
    setOpen(false)
    if (n.link) nav(n.link)
  }
  // Browser notifications for new unread items (if permitted)
  const seen = useRef<Set<number>>(new Set())
  useEffect(() => {
    const items = q.data?.results ?? []
    if (seen.current.size === 0) { items.forEach((n) => seen.current.add(n.id)); return }
    for (const n of items) {
      if (!seen.current.has(n.id) && !n.read) showSystemNotification(n.id, n.title, n.body)
      seen.current.add(n.id)
    }
  }, [q.data])
  const unread = q.data?.unread ?? 0
  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" size="icon" onClick={() => setOpen(!open)} aria-label="Notifications" className="relative">
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
      </Button>
      {open && (
        <div className="glass absolute right-0 top-11 z-50 w-[22rem] max-w-[calc(100vw-1.5rem)] animate-fade-in rounded-xl shadow-2xl">
          <div className="flex items-center justify-between border-b border-line/60 px-4 py-2.5">
            <span className="h-section">Notifications</span>
            {unread > 0 && <button className="text-xs text-accent hover:underline" onClick={markAll}>Mark all read</button>}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {(q.data?.results ?? []).length === 0 && <div className="p-6 text-center text-sm text-muted">You're all caught up.</div>}
            {(q.data?.results ?? []).slice(0, 30).map((n) => (
              <button key={n.id} onClick={() => openItem(n)} className={cn('flex w-full gap-3 border-b border-line/40 px-4 py-2.5 text-left transition hover:bg-elevated', !n.read && 'bg-accent/[.04]')}>
                <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-accent')} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{n.title}</span>
                  {n.body && <span className="line-clamp-2 block text-xs text-muted">{n.body}</span>}
                  <span className="text-[10px] text-faint">{ago(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
          <NotifPermission />
        </div>
      )}
    </div>
  )
}

function ProfileMenu({ name, email, onLogout, onHelp, isDark, onTheme }: { name: string; email: string; onLogout: () => void; onHelp: () => void; isDark: boolean; onTheme: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false))
  const nav = useNavigate()
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-violet to-accent text-xs font-bold text-slate-950" aria-label="Profile">
        {name.slice(0, 1).toUpperCase()}
      </button>
      {open && (
        <div className="glass absolute right-0 top-11 z-50 w-56 animate-fade-in rounded-xl p-1.5 shadow-2xl">
          <div className="px-3 py-2"><div className="truncate text-sm font-medium">{name}</div><div className="truncate text-xs text-faint">{email}</div></div>
          <div className="my-1 border-t border-line/60" />
          <button onClick={() => { onTheme() }} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm text-muted hover:bg-elevated hover:text-fg">
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}{isDark ? 'Light mode' : 'Dark mode'}
          </button>
          {[['Settings', () => nav('/settings')], ['Connect your phone', () => nav('/settings?tab=mobile')], ['Keyboard shortcuts', onHelp]].map(([l, f]) => (
            <button key={l as string} onClick={() => { setOpen(false); (f as () => void)() }} className="w-full rounded-lg px-3 py-1.5 text-left text-sm text-muted hover:bg-elevated hover:text-fg">{l as string}</button>
          ))}
          <div className="my-1 border-t border-line/60" />
          <button onClick={onLogout} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm text-danger hover:bg-danger/10"><LogOut className="h-4 w-4" /> Sign out</button>
        </div>
      )}
    </div>
  )
}

function NotifPermission() {
  const [perm, setPerm] = useState<string>('granted')
  useEffect(() => { notificationPermission().then(setPerm) }, [])
  if (perm !== 'default') return null
  return <button className="w-full px-4 py-2 text-xs text-accent hover:underline" onClick={async () => { await requestNotificationPermission(); setPerm(await notificationPermission()) }}>Enable system notifications</button>
}

function InstallButton() {
  const [, force] = useReducer((x) => x + 1, 0)
  useEffect(() => pwa.subscribe(force), [])
  if (!pwa.canInstall || pwa.isStandalone) return null
  return <Button variant="subtle" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => pwa.install()} title="Install LIFE OS as an app">Install app</Button>
}

const MOBILE_NAV = [
  { to: '/', label: 'Home', icon: <LayoutDashboard className="h-5 w-5" /> },
  { to: '/tasks', label: 'Tasks', icon: <CheckSquare className="h-5 w-5" /> },
  { to: '/aria', label: 'Raichu', icon: <Sparkles className="h-5 w-5" />, center: true },
  { to: '/calendar', label: 'Calendar', icon: <CalendarDays className="h-5 w-5" /> },
]

function MobileNav({ onCreate, onMore, pending }: { onCreate: () => void; onMore: () => void; pending: number }) {
  const { pathname } = useLocation()
  const showFab = !pathname.startsWith('/aria') && !pathname.startsWith('/notes')
  return (
    <nav className="glass fixed inset-x-0 bottom-0 z-30 border-x-0 border-b-0 md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label="Primary">
      <div className="relative mx-auto flex h-16 max-w-lg items-stretch">
        {MOBILE_NAV.slice(0, 2).map((n) => <MobileNavItem key={n.to} {...n} />)}
        <div className="flex flex-1 items-center justify-center">
          <NavLink to="/aria" className={({ isActive }) => cn('flex h-12 w-12 -translate-y-3 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-violet text-slate-950 shadow-glow transition active:scale-95', isActive && 'ring-2 ring-fg/40')} aria-label="Raichu">
            <Sparkles className="h-6 w-6" />
          </NavLink>
        </div>
        <MobileNavItem {...MOBILE_NAV[3]} />
        <button onClick={onMore} className="relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] text-muted active:text-fg" aria-label="More">
          <MoreHorizontal className="h-5 w-5" />More
          {pending > 0 && <span className="absolute right-[calc(50%-18px)] top-2 h-2 w-2 rounded-full bg-warn" />}
        </button>
      </div>
      {showFab && <button onClick={onCreate} aria-label="Quick create"
        className="absolute -top-16 right-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-slate-950 shadow-glow transition active:scale-95">
        <Plus className="h-6 w-6" />
      </button>}
    </nav>
  )
}

function MobileNavItem({ to, label, icon }: { to: string; label: string; icon: ReactNode }) {
  return (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => cn('flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] transition', isActive ? 'text-accent' : 'text-muted active:text-fg')}>
      {icon}{label}
    </NavLink>
  )
}

function SideLink({ n, collapsed, badge }: { n: { to: string; label: string; icon: ReactNode; match?: string[] }; collapsed: boolean; badge: number }) {
  const { pathname } = useLocation()
  const active = n.match ? n.match.some((m) => pathname.startsWith(m)) : n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)
  return (
    <NavLink to={n.to} title={collapsed ? n.label : undefined}
      className={cn('group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition', collapsed && 'justify-center px-0',
        active ? 'bg-accent/10 font-medium text-fg' : 'text-muted hover:bg-elevated hover:text-fg')}>
      {active && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r bg-accent" />}
      <span className={cn('[&>svg]:h-[18px] [&>svg]:w-[18px]', active ? 'text-accent' : 'text-faint group-hover:text-fg')}>{n.icon}</span>
      {!collapsed && <span className="flex-1 truncate">{n.label}</span>}
      {badge > 0 && <span className={cn('rounded-full bg-warn px-1.5 text-[10px] font-bold text-slate-950', collapsed && 'absolute right-1.5 top-1')} title={`${badge} waiting for approval`}>{badge}</span>}
    </NavLink>
  )
}
