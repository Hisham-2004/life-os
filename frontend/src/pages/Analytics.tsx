import { useQuery } from '@tanstack/react-query'
import { eachDayOfInterval, format, subDays } from 'date-fns'
import { BarChart3, BookOpen, CheckCircle2, Clock, Download, Info, Repeat, Target, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Card, CardHeader, Empty, Loading, PageHeader, Progress, Stat, Tabs } from '../components/ui'
import { download, get } from '../lib/api'
import { COLORS, minutes } from '../lib/utils'

const tip = { contentStyle: { background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 10, fontSize: 12 }, cursor: { fill: 'rgb(var(--line) / .25)' } }
const axis = { tickLine: false, axisLine: false, tick: { fill: 'rgb(var(--faint))', fontSize: 11 } }

export default function Analytics() {
  const [days, setDays] = useState<'7' | '30' | '90' | '365'>('30')
  const q = useQuery<any>({ queryKey: ['analytics', Number(days)], queryFn: () => get(`/api/analytics/?days=${days}`) })
  const [defs, setDefs] = useState(false)
  if (q.isLoading) return <Loading />
  if (!q.data) return <Empty title="Could not load analytics" />
  const a = q.data
  const s = a.summary
  const daily = a.daily.map((d: any) => ({ ...d, label: format(new Date(d.date + 'T00:00'), days === '365' ? 'MMM' : 'd MMM') }))
  const pct = (v: number | null) => (v == null ? '—' : `${v}%`)

  return (
    <div>
      <PageHeader title="Analytics" icon={<BarChart3 className="h-6 w-6" />} subtitle={`${a.range.start} → ${a.range.end} · computed from your stored data`}
        actions={<>
          <Tabs value={days} onChange={setDays} tabs={[{ value: '7', label: '7d' }, { value: '30', label: '30d' }, { value: '90', label: '90d' }, { value: '365', label: '1y' }]} />
          <Button size="sm" variant="ghost" icon={<Info className="h-4 w-4" />} onClick={() => setDefs(!defs)}>Definitions</Button>
          <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => download(`/api/analytics/export/?days=${days}`, 'lifeos-report.csv')}>Export CSV</Button>
        </>} />
      {defs && (
        <Card className="mb-4 space-y-2 p-4 text-sm">
          {Object.entries(a.definitions).map(([k, v]) => <div key={k}><span className="font-medium capitalize">{k.replace(/_/g, ' ')}:</span> <span className="text-muted">{v as string}</span></div>)}
          <div className="text-xs text-faint">Metrics show “—” when there isn't enough data, rather than a misleading zero.</div>
        </Card>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Avg daily score" value={s.avg_score ?? '—'} icon={<TrendingUp className="h-4 w-4" />} hint={`${s.days_with_data} day(s) with data`} />
        <Stat label="Tasks completed" value={s.tasks_completed} icon={<CheckCircle2 className="h-4 w-4" />} tone="success" hint={`${s.tasks_created} created`} />
        <Stat label="Completion rate" value={pct(s.completion_rate)} icon={<Target className="h-4 w-4" />} tone="violet" />
        <Stat label="On-time rate" value={pct(s.on_time_rate)} icon={<Clock className="h-4 w-4" />} tone="warn" />
        <Stat label="Study time" value={minutes(s.study_minutes)} icon={<BookOpen className="h-4 w-4" />} />
        <Stat label="Habit consistency" value={pct(s.habit_consistency)} icon={<Repeat className="h-4 w-4" />} tone="success" hint={`Goals: ${s.goals_achieved_period} achieved`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader title="Daily productivity score" subtitle="Days without data are left blank" />
          <div className="h-64 px-2 pb-3">
            <ResponsiveContainer>
              <AreaChart data={daily}>
                <defs><linearGradient id="sc" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="rgb(var(--accent))" stopOpacity={0.4} /><stop offset="1" stopColor="rgb(var(--accent))" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid vertical={false} stroke="rgb(var(--line))" strokeDasharray="3 3" />
                <XAxis dataKey="label" {...axis} minTickGap={24} /><YAxis domain={[0, 100]} {...axis} width={30} />
                <Tooltip {...tip} />
                <Area type="monotone" dataKey="score" stroke="rgb(var(--accent))" strokeWidth={2} fill="url(#sc)" connectNulls={false} name="Score" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Tasks completed & study per day" />
          <div className="h-60 px-2 pb-3">
            <ResponsiveContainer>
              <BarChart data={daily}>
                <CartesianGrid vertical={false} stroke="rgb(var(--line))" strokeDasharray="3 3" />
                <XAxis dataKey="label" {...axis} minTickGap={24} /><YAxis yAxisId="l" {...axis} width={26} allowDecimals={false} /><YAxis yAxisId="r" orientation="right" {...axis} width={34} />
                <Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar yAxisId="l" dataKey="tasks_completed" name="Tasks" fill="rgb(var(--violet))" radius={[4, 4, 0, 0]} maxBarSize={18} />
                <Bar yAxisId="r" dataKey="study_minutes" name="Study (min)" fill="rgb(var(--accent))" radius={[4, 4, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Monthly trend" subtitle="Last 6 months" />
          <div className="h-60 px-2 pb-3">
            <ResponsiveContainer>
              <LineChart data={a.monthly}>
                <CartesianGrid vertical={false} stroke="rgb(var(--line))" strokeDasharray="3 3" />
                <XAxis dataKey="month" {...axis} /><YAxis yAxisId="l" {...axis} width={26} allowDecimals={false} /><YAxis yAxisId="r" orientation="right" {...axis} width={34} />
                <Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="l" dataKey="completed" name="Tasks completed" stroke="rgb(var(--violet))" strokeWidth={2} />
                <Line yAxisId="r" dataKey="study_minutes" name="Study (min)" stroke="rgb(var(--accent))" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Time allocation" subtitle="Logged minutes by area" />
          <div className="h-64 px-2 pb-3">
            {a.time_allocation.length === 0 ? <Empty title="No logged time yet" text="Log actual minutes on tasks, study sessions and events." /> : (
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={a.time_allocation} dataKey="minutes" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="none">
                    {a.time_allocation.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip {...tip} formatter={(v: any) => minutes(Number(v))} /><Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Completed tasks by category & priority" />
          <div className="grid h-64 grid-cols-2 gap-2 px-2 pb-3">
            {[{ data: a.by_category.map((c: any) => ({ name: c.category__name ?? 'Uncategorised', n: c.n, color: c.category__color })), title: 'Category' },
              { data: a.by_priority.map((p: any) => ({ name: p.priority, n: p.n, color: { high: '#f43f5e', medium: '#f59e0b', low: '#10b981' }[p.priority as string] })), title: 'Priority' }].map((g) => (
              <div key={g.title} className="flex flex-col">
                <div className="px-2 text-xs text-faint">{g.title}</div>
                {g.data.length === 0 ? <div className="flex flex-1 items-center justify-center text-xs text-faint">No data</div> : (
                  <ResponsiveContainer>
                    <PieChart><Pie data={g.data} dataKey="n" nameKey="name" outerRadius="80%" stroke="none">{g.data.map((d: any, i: number) => <Cell key={i} fill={d.color ?? COLORS[i % COLORS.length]} />)}</Pie><Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 10 }} /></PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Habit consistency" subtitle="30-day completion rate" />
          <div className="space-y-3 px-4 pb-4">
            {a.habits.length === 0 && <Empty title="No habits" />}
            {a.habits.map((h: any) => <div key={h.id}><div className="mb-1 flex justify-between text-sm"><span>{h.name}</span><span className="text-xs text-muted">🔥 {h.current_streak} · {h.completion_rate_30d}%</span></div><Progress value={h.completion_rate_30d} color={h.color} /></div>)}
          </div>
        </Card>
        <Card>
          <CardHeader title="Projects & goals" />
          <div className="space-y-3 px-4 pb-4">
            {[...a.projects.map((p: any) => ({ ...p, kind: 'Project' })), ...a.goals.map((g: any) => ({ ...g, kind: 'Goal' }))].length === 0 && <Empty title="No projects or goals" />}
            {a.projects.map((p: any) => <div key={`p${p.id}`}><div className="mb-1 flex justify-between text-sm"><span className="truncate">📁 {p.title}</span><span className="text-xs text-muted">{p.progress}%</span></div><Progress value={p.progress} color={p.color} /></div>)}
            {a.goals.map((g: any) => <div key={`g${g.id}`}><div className="mb-1 flex justify-between text-sm"><span className="truncate">🎯 {g.title}</span><span className="text-xs text-muted">{g.status === 'achieved' ? 'achieved' : `${g.progress}%`}</span></div><Progress value={g.progress} /></div>)}
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Habit check-in heatmap" subtitle="Last 52 weeks · darker = more habits completed" />
          <Heatmap data={a.habit_heatmap} />
        </Card>
      </div>
    </div>
  )
}

function Heatmap({ data }: { data: Record<string, number> }) {
  const end = new Date()
  const start = subDays(end, 364 + ((end.getDay() + 1) % 7))
  const days = eachDayOfInterval({ start, end })
  const max = Math.max(1, ...Object.values(data))
  return (
    <div className="overflow-x-auto px-4 pb-4">
      <div className="grid w-max grid-flow-col grid-rows-7 gap-[3px]">
        {days.map((d) => {
          const k = format(d, 'yyyy-MM-dd')
          const v = data[k] ?? 0
          return <span key={k} title={`${format(d, 'd MMM yyyy')}: ${v} check-in(s)`} className="h-3 w-3 rounded-[3px]" style={{ background: v ? `rgb(var(--accent) / ${0.2 + 0.8 * (v / max)})` : 'rgb(var(--line) / .5)' }} />
        })}
      </div>
    </div>
  )
}
