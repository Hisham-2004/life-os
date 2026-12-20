export type Priority = 'high' | 'medium' | 'low'
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled'

export interface User {
  id: number; username: string; email: string; first_name: string; last_name: string; date_joined: string
  profile: { display_name: string; bio: string; institution: string; timezone: string }
  settings: Settings
}
export interface Settings {
  theme: 'dark' | 'light' | 'system'; aria_language: 'en' | 'bn' | 'auto'; memory_enabled: boolean
  dashboard_widgets: string[]; pomodoro_minutes: number; short_break_minutes: number; long_break_minutes: number
  daily_study_target_minutes: number; notify_tasks: boolean; notify_habits: boolean; notify_study: boolean
  notify_calendar: boolean; daily_briefing: boolean; weekly_summary: boolean; ai_permission_overrides: Record<string, number>
}
export interface Category { id: number; name: string; kind: string; color: string }
export interface SubTask { id?: number; title: string; completed: boolean; order?: number }
export interface Task {
  id: number; title: string; description: string; category: number | null; category_name: string | null; category_color: string | null
  priority: Priority; status: TaskStatus; start_date: string | null; deadline: string | null
  estimated_minutes: number | null; actual_minutes: number | null; subtasks: SubTask[]; tags: string[]
  reminder_at: string | null; project: number | null; project_title: string | null; goal: number | null; goal_title: string | null
  recurrence: string; position: number; completed_at: string | null; created_by_ai: boolean; is_overdue: boolean
  created_at: string; updated_at: string
}
export interface Milestone { id?: number; title: string; due_date: string | null; completed: boolean; completed_at?: string | null; order?: number }
export interface Project {
  id: number; title: string; description: string; category: number | null; category_name: string | null; status: string; color: string
  start_date: string | null; deadline: string | null; notes: string; milestones: Milestone[]; progress: number
  task_count: number; open_task_count: number; created_at: string; updated_at: string
}
export interface Goal {
  id: number; title: string; description: string; kind: string; status: string; target_date: string | null
  manual_progress: number; milestones: Milestone[]; progress: number; linked_task_count: number; achieved_at: string | null; created_at: string
}
export interface HabitStats { current_streak: number; streak_unit: string; best_streak: number; completion_rate_30d: number; done_today: boolean; due_today: boolean; total: number; this_week?: number }
export interface Habit {
  id: number; name: string; description: string; icon: string; color: string; frequency: 'daily' | 'weekly' | 'custom'
  times_per_week: number; weekdays: number[]; reminder_time: string | null; archived: boolean; goal: number | null; stats: HabitStats; created_at: string
}
export interface Subject {
  id: number; name: string; code: string; instructor: string; semester: string; description: string; color: string
  credits: string | null; weekly_target_minutes: number; archived: boolean
  stats: { total_minutes: number; week_minutes: number; open_assignments: number; upcoming_exams: number }
}
export interface StudySession {
  id: number; subject: number | null; subject_name: string | null; subject_color: string | null; title: string; target: string
  status: 'planned' | 'completed' | 'skipped'; mode: string; scheduled_start: string | null; planned_minutes: number
  started_at: string | null; ended_at: string | null; actual_minutes: number; notes: string
}
export interface Assignment { id: number; subject: number | null; subject_name: string | null; subject_color: string | null; title: string; description: string; due_at: string | null; status: string; priority: Priority; grade: string }
export interface Exam { id: number; subject: number | null; subject_name: string | null; subject_color: string | null; title: string; exam_type: string; date: string; location: string; syllabus: string; preparation: number; result: string }
export interface RevisionItem { id: number; exam: number | null; subject: number | null; topic: string; planned_date: string | null; done: boolean }
export interface CalEvent {
  id: number; title: string; description: string; kind: string; location: string; start: string; end: string; all_day: boolean
  color: string; recurrence: string; recurrence_until: string | null; reminder_minutes: number | null; important: boolean
  external_source?: string
}
export interface CalItem { source: 'event' | 'task' | 'study' | 'exam' | 'assignment'; id: number; title: string; start: string; end: string; all_day?: boolean; color: string; occurrence?: boolean; status?: string; priority?: string; location?: string; kind?: string; description?: string; recurrence?: string; important?: boolean }
export interface Attachment { id: number; file: string; original_name: string; size: number; content_type: string; note: number | null; url: string; created_at: string }
export interface Note {
  id: number; title: string; content: string; category: number | null; category_name: string | null; tags: string[]
  favorite: boolean; pinned: boolean; project: number | null; subject: number | null; attachments: Attachment[]; created_by_ai: boolean; created_at: string; updated_at: string
}
export interface JournalEntry { id: number; date: string; title: string; content: string; mood: number | null; gratitude: string; wins: string; improvements: string; created_at: string }
export interface Notification { id: number; kind: string; title: string; body: string; link: string; read: boolean; created_at: string }
export interface Conversation { id: number; title: string; pinned: boolean; created_at: string; updated_at: string; last_message: string; message_count: number }
export interface Block { type: 'text' | 'tool_use' | 'tool_result'; text?: string; id?: string; name?: string; input?: any; result?: { ok: boolean; data: any } }
export interface Message { id: number; role: 'user' | 'assistant'; kind: 'chat' | 'notice' | 'tool_results'; text: string; blocks: Block[]; attachment_ids: number[]; created_at: string }
export interface Memory { id: number; content: string; category: string; status: 'approved' | 'suggested'; source: string; created_at: string; updated_at: string }
export interface Approval { id: number; kind: 'tool' | 'plan'; tool_name: string; tool_input: any; summary: string; reason: string; status: string; result: any; conversation: number | null; job: number | null; job_title: string | null; step: number | null; created_at: string; decided_at: string | null }
export interface Step { id: number; order: number; title: string; instruction: string; kind: 'execute' | 'monitor'; status: string; result: string; tool_calls: any[]; error: string; attempts: number; started_at: string | null; finished_at: string | null }
export interface Job {
  id: number; objective: string; title: string; status: string; plan_summary: string; require_plan_approval: boolean; track_progress: boolean
  current_step: number; created_objects: Record<string, number[]>; last_report: string; next_check_at: string | null; error: string
  created_at: string; updated_at: string; completed_at: string | null; steps: Step[]
  progress: { steps_total: number; steps_done: number; steps_failed: number }; pending_approvals: Approval[]
}
export interface ActionLog { id: number; tool_name: string; permission_level: number; tool_input: any; outcome: string; result: any; conversation: number | null; job: number | null; approval: number | null; duration_ms: number; created_at: string; revertible: boolean }
export interface DayMetrics { date: string; score: number | null; tasks_completed: number; tasks_relevant: number; habits_done: number; habits_due: number; study_minutes: number; study_target: number }
