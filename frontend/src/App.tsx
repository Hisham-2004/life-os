import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { server } from './lib/api'
import { initNative } from './lib/native'
import ServerSetup from './pages/ServerSetup'
import Layout from './components/Layout'
import { Loading } from './components/ui'
import { useAuth } from './lib/auth'
import AuthPage from './pages/Auth'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Aria = lazy(() => import('./pages/Aria'))
const Agent = lazy(() => import('./pages/Agent'))
const Tasks = lazy(() => import('./pages/Tasks'))
const Calendar = lazy(() => import('./pages/Calendar'))
const Study = lazy(() => import('./pages/Study'))
const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'))
const Goals = lazy(() => import('./pages/Goals'))
const Habits = lazy(() => import('./pages/Habits'))
const Notes = lazy(() => import('./pages/Notes'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Approvals = lazy(() => import('./pages/Approvals'))
const Settings = lazy(() => import('./pages/Settings'))

export default function App() {
  const { user, loading, refreshUser } = useAuth()
  const [needsServer, setNeedsServer] = useState(server.needsSetup)
  const nav = useNavigate()
  const loc = useLocation()
  const path = useLatest(loc.pathname)
  useEffect(() => {
    initNative(() => {
      if (path.current === '/' || path.current === '/login') return false
      nav(-1)
      return true
    })
  }, []) // eslint-disable-line
  useEffect(() => {
    const h = () => setNeedsServer(true)
    window.addEventListener('lifeos:change-server', h)
    return () => window.removeEventListener('lifeos:change-server', h)
  }, [])
  if (needsServer) return <ServerSetup onDone={() => { setNeedsServer(false); refreshUser() }} />
  if (loading) return <div className="flex h-full items-center justify-center"><Loading label="Starting LIFE OS…" /></div>
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="aria" element={<Aria />} />
          <Route path="aria/:id" element={<Aria />} />
          <Route path="agent" element={<Agent />} />
          <Route path="agent/:id" element={<Agent />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="study" element={<Study />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:id" element={<ProjectDetail />} />
          <Route path="goals" element={<Goals />} />
          <Route path="habits" element={<Habits />} />
          <Route path="notes" element={<Notes />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="settings" element={<Settings />} />
          <Route path="login" element={<Navigate to="/" replace />} />
          <Route path="register" element={<Navigate to="/" replace />} />
          <Route path="*" element={<div className="p-10 text-center text-muted">Page not found.</div>} />
        </Route>
      </Routes>
    </Suspense>
  )
}

function useLatest<T>(v: T) {
  const [ref] = useState(() => ({ current: v }))
  ref.current = v
  return ref
}
