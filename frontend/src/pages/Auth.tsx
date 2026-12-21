import { ArrowRight, Bot, CalendarDays, GraduationCap, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../components/Layout'
import { Button, Field, Input } from '../components/ui'
import { useAuth } from '../lib/auth'
import { isNative, server } from '../lib/api'

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth()
  const [f, setF] = useState({ username: '', email: '', password: '', display_name: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      if (mode === 'login') await login(f.username, f.password)
      else await register(f)
    } catch (e: any) {
      setErr(e.status === 401 ? 'Incorrect username or password.' : e.message)
    } finally { setBusy(false) }
  }

  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="relative hidden overflow-hidden border-r border-line/60 bg-surface/40 p-12 lg:flex lg:flex-col">
        <Logo />
        <div className="my-auto max-w-md">
          <h1 className="font-display text-4xl font-semibold leading-tight">Organize your life.<br /><span className="bg-gradient-to-r from-accent to-violet bg-clip-text text-transparent">Delegate your work.</span><br />Achieve more.</h1>
          <p className="mt-4 text-muted">Your personal digital headquarters — tasks, studies, projects, goals, habits and notes, connected by Raichu, your AI assistant.</p>
          <div className="mt-8 space-y-3 text-sm">
            {[[<Bot key="b" />, 'Raichu acts on your real data, in English or বাংলা'], [<GraduationCap key="g" />, 'Study center with planner, Pomodoro and exam tracking'],
              [<CalendarDays key="c" />, 'Calendar with conflict detection and free-slot suggestions'], [<ShieldCheck key="s" />, 'You stay in control: approvals, history and one-click revert']].map(([i, t], k) => (
              <div key={k} className="flex items-center gap-3 text-muted"><span className="rounded-lg bg-accent/10 p-2 text-accent [&>svg]:h-4 [&>svg]:w-4">{i}</span>{t}</div>
            ))}
          </div>
        </div>
        <div className="pointer-events-none absolute -bottom-32 -right-32 h-96 w-96 rounded-full bg-violet/20 blur-3xl" />
      </div>
      <div className="flex items-center justify-center p-6" style={{ paddingTop: 'max(1.5rem, env(safe-area-inset-top))' }}>
        <form onSubmit={submit} className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h2 className="font-display text-2xl font-semibold">{mode === 'login' ? 'Welcome back' : 'Create your LIFE OS'}</h2>
          <p className="mt-1 text-sm text-muted">{mode === 'login' ? 'Sign in to your headquarters.' : 'Set up your personal account.'}</p>
          <div className="mt-6 space-y-3.5">
            {mode === 'register' && <Field label="Your name"><Input value={f.display_name} onChange={set('display_name')} placeholder="Hisham" autoFocus /></Field>}
            <Field label="Username"><Input value={f.username} onChange={set('username')} autoComplete="username" required autoFocus={mode === 'login'} /></Field>
            {mode === 'register' && <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} autoComplete="email" /></Field>}
            <Field label="Password" >
              <Input type="password" value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
            </Field>
            {err && <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{err}</div>}
            <Button variant="primary" className="w-full" loading={busy} type="submit">{mode === 'login' ? 'Sign in' : 'Create account'} <ArrowRight className="h-4 w-4" /></Button>
          </div>
          {isNative && (
            <p className="mt-4 text-center text-xs text-faint">Server: {server.url} · <button type="button" className="text-accent hover:underline" onClick={() => window.dispatchEvent(new Event('lifeos:change-server'))}>Change</button></p>
          )}
          <p className="mt-6 text-center text-sm text-muted">
            {mode === 'login' ? <>New here? <Link className="text-accent hover:underline" to="/register">Create an account</Link></> : <>Already have an account? <Link className="text-accent hover:underline" to="/login">Sign in</Link></>}
          </p>
        </form>
      </div>
    </div>
  )
}
