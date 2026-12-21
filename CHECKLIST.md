# LIFE OS: Development Checklist

Status as delivered. ✅ done and tested · 🟡 implemented but not verified against a live external service · ⬜ future idea

## Phase 1: Architecture, database, authentication, dashboard, design system
- ✅ Django project, 3 apps (accounts, planner, aria), env-based config, SQLite or PostgreSQL (tests pass on both)
- ✅ Normalized schema: User, UserProfile, UserSettings, Task, SubTask, TaskHistory, Category, Tag, Project, ProjectMilestone, Goal, GoalMilestone, Habit, HabitLog, Subject, StudySession, Assignment, Exam, RevisionPlanItem, CalendarEvent, Note, Attachment, JournalEntry, Notification, ActivityLog, Conversation, Message, AIAgentJob, AgentExecutionStep, AIActionLog, ApprovalRequest, UserMemory, ExternalIntegration, WorkerHeartbeat. Indexes, constraints and timestamps included.
- ✅ JWT auth (register, login, refresh rotation), password validation and hashing, protected routes, rate limits
- ✅ Dark-first design system (navy, charcoal, cyan, violet), light and system themes, responsive layout, collapsible sidebar, mobile drawer
- ✅ Dashboard with all required widgets, customizable (show, hide, reorder), Raichu entry point

## Phase 2: Tasks, calendar, categories, scheduling
- ✅ Task CRUD with every required field, subtasks, tags, categories, reminders, recurrence, duplication, bulk actions, completion history, overdue detection, CSV export
- ✅ List, Kanban (drag-and-drop) and Calendar views; search, filters, sorting
- ✅ Calendar day, week and month views; recurring events; conflict detection; free-slot suggestions

## Phase 3: Study center, projects, goals, habits
- ✅ Subjects, study planner, Pomodoro, custom and break timer, auto-logged sessions, assignments, exams, revision plans, statistics
- ✅ Projects with milestones, tasks, notes, progress, blockers and report
- ✅ Goals (5 types), milestones, linked tasks and habits, automatic progress, history
- ✅ Habits: daily, weekly or custom frequency; check-ins; streaks; consistency; calendar and heatmaps; reminders

## Phase 4: Notes, journal, analytics, reporting
- ✅ Rich-text notes, autosave, tags, categories, favorites, pins, attachments with text extraction
- ✅ Journal with mood tracking and reflection prompts
- ✅ Analytics with defined metrics, charts, heatmap and CSV export

## Phase 5: Raichu conversational interface, AI integration, tool calling
- ✅ Modular provider layer (Anthropic default, OpenAI-compatible alternative)
- ✅ 45+ tools bound to real backend operations, with validation through the same serializers as the UI
- ✅ Streaming SSE chat, conversation management, attachments, voice input (EN and Bangla), Markdown, tool cards
- ✅ Bilingual system prompt with real-time context, never claims unconfirmed success
- 🟡 Live Anthropic and OpenAI API calls (the code follows the official SDK and API; tested offline with a scripted provider)

## Phase 6: Agent Mode, memory, approvals, background execution
- ✅ Plan → approve → execute → track lifecycle; pause, resume, cancel, retry, skip; execution history
- ✅ 3-level permission system, approval queue, user-adjustable strictness
- ✅ Revertible action log
- ✅ User-controlled memory (approved vs suggested, toggle, edit, delete, clear)
- ✅ Background worker with heartbeat and honest status display

## Phase 7: Integrations, notifications, automation
- ✅ Notifications: task reminders, deadlines, assignments, calendar, exams, study, habits, daily briefing, weekly summary; per-type preferences; browser notifications
- 🟡 Google OAuth (Calendar import, Gmail search and send-with-approval, Drive search, Tasks import) with encrypted tokens
- 🟡 Tavily web search for Raichu research

## Phase 8: Testing, security, optimization, deployment
- ✅ 42 backend tests (auth, isolation, every module, Raichu tools, approvals, revert, Agent Mode)
- ✅ Browser end-to-end runs (headless Chrome): every page loads with no console errors; 24 interactive flows pass
- ✅ `check --deploy` clean apart from optional HSTS preload settings
- ✅ Dockerfile, docker-compose (PostgreSQL + web + worker), setup and run scripts, backup command, deployment guide

## Phase 9: Mobile & easy setup
- ✅ Installable PWA: manifest, icons, service worker (app shell offline, API never cached), install button
- ✅ Mobile UI: bottom navigation with Raichu button, quick-create button, safe-area support, phone-sized layouts
- ✅ Android app (Capacitor 9): first-launch server connect screen, back button, status bar, local notifications, app icons and splash
- ✅ Settings → Connect your phone: LAN addresses and QR code, install guides
- ✅ One-click launcher `LIFE-OS.bat` / `LIFE-OS.command`: auto setup, updates, phone access, clean shutdown (tested from a fresh copy)
- ✅ `render.yaml` one-click cloud deploy with an embedded worker (production mode tested locally)
- 🟡 APK build via GitHub Actions (`android-apk.yml`). Android SDK downloads were blocked in the build environment, so the first real Gradle build happens on GitHub.
- ⬜ Push notifications when the app is fully closed (needs Firebase Cloud Messaging)

## Ideas for later
- ⬜ Two-way Google Calendar sync (currently import only)
- ⬜ Email and Telegram notification channels
- ⬜ Multi-user sharing of projects
