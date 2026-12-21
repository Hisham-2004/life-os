# LIFE OS: AI-Powered Personal Life Operating System

**Organize Your Life. Delegate Your Work. Achieve More.**

LIFE OS is your personal digital headquarters: tasks, calendar, study center, projects, goals, habits, notes and journal, and analytics, all connected by **Raichu**, an AI assistant that acts on your real data in English and বাংলা (Bangla).

- **Backend:** Python · Django 6 · Django REST Framework · SQLite or PostgreSQL
- **Frontend:** React 19 · TypeScript · Tailwind CSS · Recharts · Lucide · TipTap
- **AI:** Anthropic Claude by default (swappable: OpenAI-compatible provider included), structured tool calling, approvals, revertible action log, Agent Mode with background execution

---

## 1. Quick start: one click

**You need:** Python **3.12+** (tick *"Add python.exe to PATH"* when installing) and Node.js **LTS**.

**Windows:** double-click **`LIFE-OS.bat`**  ·  **macOS / Linux:** run `./LIFE-OS.command`

The first run sets everything up automatically (a few minutes): Python environment, packages, `backend/.env` with a random secret key, database, and the app build. After that, every start takes a few seconds and:
- applies updates (new migrations, and a rebuild if the code changed)
- starts the server and the background worker
- opens **http://localhost:8000** in your browser
- turns on phone access on your Wi-Fi and prints the phone address

Close the window (or press Ctrl+C) to stop LIFE OS. Logs are in `backend/lifeos.log`.

📱 **Phone:** see **[MOBILE.md](MOBILE.md)**. Install it as a web app, or get the Android APK, which GitHub builds automatically.

<details><summary>Developer mode (hot reload)</summary>

```bat
scripts\setup.bat   &   scripts\dev.bat        :: Windows → http://localhost:5173
bash scripts/setup.sh && bash scripts/dev.sh   # macOS / Linux
```
</details>

### Turn on Raichu
Edit `backend/.env`:
```ini
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-5-5
```
Restart the backend. Without a key, every other module works normally, and Raichu clearly says it isn't configured instead of faking answers.

Optional extras:
- `TAVILY_API_KEY`: live web research for Raichu (with citations)
- Google OAuth keys: Calendar, Gmail, Drive and Tasks (see §6)

### Try it with sample data
```bash
backend/.venv/bin/python backend/manage.py seed_demo      # Windows: backend\.venv\Scripts\python backend\manage.py seed_demo
# log in as  demo / lifeos-demo-2026
```

---

## 2. What's inside

| Module | Highlights |
|---|---|
| **Dashboard** | Greeting, live clock, daily productivity score (clearly defined), task counts, today's schedule, upcoming deadlines (tasks, assignments, exams, projects), weekly chart, goals, habits with one-click check-in, projects, study ring, recent activity, rule-based and AI suggestions. Widgets can be shown, hidden and reordered. Prominent Raichu prompt bar. |
| **Raichu** | Streaming chat, multiple conversations (search, rename, pin, delete), Markdown, tool-call cards, inline approval cards, file attachments (PDF/DOCX/PPTX/XLSX/TXT/MD/CSV text extraction, images for Claude), voice input (EN / বাংলা), "Save to Notes", Bangla or English replies. |
| **Agent Mode** | Give a big objective. Raichu analyzes your commitments, drafts a plan (you approve it), executes the steps with real tools, then tracks progress with daily checks and reports. Pause, resume, cancel, retry or skip steps, and view the full execution history. |
| **Tasks** | Full CRUD, subtasks, tags, categories, priorities, statuses, start date, deadline, estimated and actual time, reminders, recurrence (daily, weekdays, weekly, monthly), project and goal links. List, Kanban (drag-and-drop) and Calendar views, search, filters, sorting, bulk actions, duplicate, status history, CSV export, natural-language quick add (`Lab report fri 9pm !high #uni @Portfolio`). |
| **Calendar** | Day, week (starts Saturday) and month views. Events, appointments, classes, recurring events, plus task deadlines, study sessions, exams and assignments. **Live conflict detection** with free-slot suggestions. Reminders. |
| **Study Center** | Subjects (code, instructor, semester, color, weekly target), study planner, Pomodoro, custom and break timer (persists across pages, auto-logs sessions), assignments, exams with countdown, preparation slider and revision plans, per-subject statistics. |
| **Projects** | Unlimited projects with milestones, tasks, notes, progress, blockers (overdue tasks) and a detailed workspace. |
| **Goals** | Short-term, long-term, academic, personal and professional goals; milestones; linked tasks and habits; automatic progress; achieved history. |
| **Habits** | Daily, N-times-per-week or specific-weekday habits; check-ins (including past days); streaks and best streaks; 30-day consistency; 17-week mini heatmap; monthly calendar; reminders; archive. |
| **Notes & Journal** | Rich-text editor (headings, lists, checklists, code, highlight, links) with autosave, tags, categories, favorites, pins, attachments, project and subject links. Journal with mood, gratitude, wins, improvements, and a mood trend chart. |
| **Analytics** | 7, 30, 90 and 365-day views: daily score, tasks and study per day, monthly trend, time allocation, completion by category and priority, habit consistency, project and goal progress, a year-long heatmap. **Every metric is defined in the UI.** Missing data shows "—", never a misleading zero. CSV export. |
| **Approvals & History** | Pending approvals, decided requests, and the complete Raichu action log, with **one-click revert** for creations and edits. |
| **Settings** | Profile, theme (dark, light, system), Raichu language, per-action permission levels, memory management, integrations, notification preferences, Pomodoro and study targets, backup, export and restore, password, account deletion. |
| **Everywhere** | Collapsible sidebar, global search and command palette (`Ctrl/⌘+K`), notification center (plus browser notifications), quick create (`Q`), theme switcher, keyboard shortcuts (`?`), fully responsive. |

### Raichu permission model
| Level | What | Behaviour |
|---|---|---|
| **1: Automatic** | Reading data, planning, drafting, creating and editing items | Runs immediately, logged, revertible |
| **2: Confirmation** | Permanent deletion, sending email, changing existing calendar events, forgetting memories | Creates an **approval request**. Nothing happens until you approve. |
| **3: Restricted** | Payments and financial transactions, anything outside granted permissions | Never executed |

You can make any Level-1 action require approval (Settings → Raichu & permissions). Built-in protections can't be loosened. Raichu never claims success unless the backend confirmed it: tool errors are shown to you as-is.

### Memory
Raichu remembers only **approved** facts (preferences, routines, objectives…). If Raichu thinks something is worth remembering, it saves it as a *suggestion* you approve in **Settings → Memory**. You can review, edit, delete or clear memories, or switch memory off entirely.

---

## 3. Project structure
```
lifeos/
├── backend/
│   ├── config/          settings, urls (serves the built SPA if backend/frontend_dist exists)
│   ├── accounts/        auth (JWT), profile, settings, backup/export/restore, `backup` command
│   ├── planner/         tasks, projects, goals, habits, study, calendar, notes, journal, notifications,
│   │                    analytics/dashboard services, `seed_demo` command
│   ├── aria/            providers.py (LLM layer) · tools.py (tool registry) · executor.py (permissions,
│   │                    approvals, audit, revert) · engine.py (chat loop) · agent.py (Agent Mode) ·
│   │                    integrations.py (Google, web search) · documents.py · `run_worker` command
│   └── tests/           42 API + Raichu + Agent tests (scripted LLM, no network)
├── frontend/src/
│   ├── components/      UI kit, layout, command palette, quick create, task drawer, rich editor…
│   ├── pages/           one file per module
│   └── lib/             api client (JWT refresh, SSE), auth, hooks, types, quick-add parser
├── frontend/android/    Android app (Capacitor) — built to an APK by GitHub Actions
├── LIFE-OS.bat / .command   one-click launcher (scripts/launcher.py)
├── scripts/             setup / dev / serve for Windows and macOS/Linux
├── .github/workflows/   CI (tests + build) and Android APK build → Releases
├── render.yaml          one-click cloud deploy (Render Blueprint)
├── Dockerfile, docker-compose.yml
├── DEPLOYMENT.md        production, backups, updates and rollback
└── CHECKLIST.md         development checklist (phase by phase)
```

### API overview (all under `/api/`, JWT `Authorization: Bearer …`)
`auth/register|login|refresh|me|settings|password|export|import|delete` · `dashboard` · `analytics` (+`/export`) · `search` · `tasks` (+`/complete`, `/duplicate`, `/reorder`, `/bulk`, `/history`, `/export`) · `projects` (+`/report`) · `goals` · `habits` (+`/toggle`, `/logs`, `/calendar`) · `subjects` · `study-sessions` (+`/log`) · `assignments` · `exams` · `revision-items` · `events` (+`/range`, `/conflicts`, `/free_slots`) · `notes` · `attachments` (+`/download`) · `journal` (+`/moods`) · `notifications` · `activity` · `aria/chat` (SSE) · `aria/status` · `aria/tools` · `aria/suggestions` · `conversations` (+`/messages`) · `memories` · `approvals` (+`/approve`, `/reject`) · `actions` (+`/revert`) · `agent-jobs` (+`/pause`, `/resume`, `/cancel`, `/retry`, `/skip_step`, `/check_progress`, `/history`) · `integrations` (+ Google `connect`, `callback`, `sync`, `disconnect`)

---

## 4. Background worker
`python manage.py run_worker` runs Agent Mode steps, **scheduled daily progress checks**, and reminder and notification generation for all users. It writes a heartbeat. The Agent page shows whether the worker is online, so the app never pretends background work is happening when it isn't.

- Local (`AGENT_INLINE_WORKER=true`, default): agent jobs also run inside the web process while it's up. The dev and serve scripts start the worker too.
- Production: set `AGENT_INLINE_WORKER=false` and run the worker as its own service (docker-compose does this).
- One-shot mode for cron: `python manage.py run_worker --once`.

---

## 5. Testing
```bash
cd backend && .venv/bin/python manage.py test tests        # 42 tests
cd frontend && npm run build                                 # type-check + production build
```
The Raichu and Agent tests use a scripted LLM provider, so they run offline and check real behaviour: tool execution against the DB, approvals, restricted actions, revert, memory rules, conflict handling, and the plan → approve → execute → track lifecycle.

---

## 6. Google integration (optional)
1. In [Google Cloud Console](https://console.cloud.google.com/), create a project. Enable the **Google Calendar API**, **Gmail API**, **Google Drive API** and **Google Tasks API**.
2. Under **OAuth consent screen**, choose External and add yourself as a test user.
3. Under **Credentials → Create credentials → OAuth client ID**, choose **Web application**. Add this authorized redirect URI:
   `http://localhost:8000/api/integrations/google/callback/` (and your production URL later).
4. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` in `backend/.env`. Set `FRONTEND_URL` to where you open the app, then restart.
5. In **Settings → Integrations**, pick services and click **Connect Google**.

What it does: imports Calendar events (next 30 days) and Google Tasks; Raichu can search Gmail and Drive (read-only). Raichu can also **send email, but only after your approval**. Tokens are encrypted at rest, and **Disconnect** revokes them.

> Honest note: the Google and Tavily integrations are implemented against the official REST APIs, but they could not be exercised against live Google or Tavily accounts while this was built. If anything misbehaves on first connection, the exact error is shown in Settings → Integrations and in the backend log.

---

## 7. Security
JWT auth with refresh rotation · PBKDF2 password hashing and Django password validators · every query scoped to the owner (cross-user access is tested) · related-object ownership validated on write · HTML sanitised (nh3) · upload type and size limits · attachments only via authenticated download · rate limiting · secrets only in `.env` (never in frontend code) · encrypted OAuth tokens · production security headers (HSTS, secure cookies, SSL redirect) · full Raichu audit log.

---

Built for Abrar Hisham. See **MOBILE.md** for your phone and **DEPLOYMENT.md** to put it online.
