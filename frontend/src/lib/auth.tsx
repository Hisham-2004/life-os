import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { get, onUnauthorized, patch, post, tokens } from './api'
import type { Settings, User } from './types'

interface AuthCtx {
  user: User | null
  loading: boolean
  login: (username: string, password: string) => Promise<void>
  register: (data: { username: string; email: string; password: string; display_name: string }) => Promise<void>
  logout: () => void
  refreshUser: () => Promise<void>
  updateSettings: (s: Partial<Settings>) => Promise<void>
}

const Ctx = createContext<AuthCtx>(null!)
export const useAuth = () => useContext(Ctx)

export function applyTheme(theme: string) {
  try { localStorage.setItem('lifeos-theme', theme) } catch { /* ignore */ }
  const dark = theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme === 'dark'
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0a0f1e' : '#f4f6fb')
  import('./native').then((n) => n.updateStatusBar(dark))
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const qc = useQueryClient()

  const refreshUser = useCallback(async () => {
    if (!tokens.access) { setUser(null); setLoading(false); return }
    try {
      const u = await get<User>('/api/auth/me/')
      setUser(u)
      applyTheme(u.settings.theme)
    } catch { setUser(null) } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    onUnauthorized.cb = () => { setUser(null); qc.clear() }
    refreshUser()
  }, [refreshUser, qc])

  const login = async (username: string, password: string) => {
    const t = await post<{ access: string; refresh: string }>('/api/auth/login/', { username, password })
    tokens.set(t.access, t.refresh)
    await refreshUser()
  }
  const register = async (data: { username: string; email: string; password: string; display_name: string }) => {
    const r = await post<{ access: string; refresh: string }>('/api/auth/register/', data)
    tokens.set(r.access, r.refresh)
    await refreshUser()
  }
  const logout = () => { tokens.clear(); setUser(null); qc.clear() }
  const updateSettings = async (s: Partial<Settings>) => {
    const next = await patch<Settings>('/api/auth/settings/', s)
    setUser((u) => (u ? { ...u, settings: next } : u))
    if (s.theme) applyTheme(s.theme)
  }

  return <Ctx.Provider value={{ user, loading, login, register, logout, refreshUser, updateSettings }}>{children}</Ctx.Provider>
}
