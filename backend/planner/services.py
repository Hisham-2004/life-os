"""Business logic shared by REST views and Raichu tools: stats, analytics, scheduling helpers."""
from collections import defaultdict
from datetime import datetime, time, timedelta

from django.db.models import Count, Q, Sum
from django.utils import timezone

from . import models as m


# ---------- helpers ----------
def local_today():
    return timezone.localdate()


def day_bounds(day):
    tz = timezone.get_current_timezone()
    start = timezone.make_aware(datetime.combine(day, time.min), tz)
    return start, start + timedelta(days=1)


def log_activity(user, verb, obj_type, summary, obj_id="", actor="user", ip=None):
    return m.ActivityLog.objects.create(
        user=user, verb=verb, object_type=obj_type, object_id=str(obj_id or ""),
        summary=summary[:255], actor=actor, ip_address=ip,
    )


# ---------- habits ----------
def habit_stats(habit, today=None):
    today = today or local_today()
    logs = set(habit.logs.filter(completed=True, date__gte=today - timedelta(days=400)).values_list("date", flat=True))

    if habit.frequency == m.Habit.Frequency.WEEKLY:
        # streak = consecutive weeks (Mon-start) meeting the target; current week counts if already met
        def week_count(monday):
            return sum(1 for i in range(7) if monday + timedelta(days=i) in logs)
        monday = today - timedelta(days=today.weekday())
        streak, w = 0, monday
        if week_count(w) >= habit.times_per_week:
            streak += 1
        w -= timedelta(days=7)
        while week_count(w) >= habit.times_per_week and streak < 60:
            streak += 1; w -= timedelta(days=7)
        due_days = 28
        done_days = sum(1 for d in logs if d > today - timedelta(days=28))
        rate = min(100, round(100 * done_days / max(1, habit.times_per_week * 4)))
        return {"current_streak": streak, "streak_unit": "weeks", "best_streak": streak,
                "completion_rate_30d": rate, "done_today": today in logs,
                "due_today": True, "this_week": week_count(monday), "total": len(logs)}

    # daily / custom: streak counts consecutive due days completed (today not yet done doesn't break it)
    streak, d = 0, today
    if not (today in logs) and habit.is_due_on(today):
        d = today - timedelta(days=1)
    for _ in range(400):
        if habit.is_due_on(d):
            if d in logs:
                streak += 1
            else:
                break
        d -= timedelta(days=1)
        if d < habit.created_at.date() - timedelta(days=1):
            break

    best, run = 0, 0
    start = max(habit.created_at.date(), today - timedelta(days=365))
    d = start
    while d <= today:
        if habit.is_due_on(d):
            run = run + 1 if d in logs else 0
            best = max(best, run)
        d += timedelta(days=1)

    window_start = max(habit.created_at.date(), today - timedelta(days=29))
    due = [window_start + timedelta(days=i) for i in range((today - window_start).days + 1)]
    due = [x for x in due if habit.is_due_on(x)]
    done = sum(1 for x in due if x in logs)
    return {
        "current_streak": streak, "streak_unit": "days", "best_streak": max(best, streak),
        "completion_rate_30d": round(100 * done / len(due)) if due else 0,
        "done_today": today in logs, "due_today": habit.is_due_on(today), "total": len(logs),
    }


# ---------- productivity score ----------
SCORE_DEFINITION = (
    "Daily productivity score (0–100) is a weighted average of up to three parts, using only parts that "
    "have data for the day: Tasks 50% (tasks completed today ÷ tasks due today or completed today), "
    "Habits 25% (habits checked in ÷ habits due today), Study 25% (study minutes ÷ your daily study target, "
    "capped at 100%). If none have data the score is shown as no data, not zero."
)


def day_metrics(user, day):
    start, end = day_bounds(day)
    tasks = m.Task.objects.filter(user=user).exclude(status="cancelled")
    completed_today = tasks.filter(completed_at__gte=start, completed_at__lt=end)
    due_today = tasks.filter(deadline__gte=start, deadline__lt=end)
    relevant_ids = set(completed_today.values_list("id", flat=True)) | set(due_today.values_list("id", flat=True))
    completed_n = completed_today.count()

    habits = [h for h in m.Habit.objects.filter(user=user, archived=False, created_at__lt=end) if h.is_due_on(day) and h.frequency != "weekly"]
    habits_done = m.HabitLog.objects.filter(habit__in=habits, date=day, completed=True).count()

    study_min = m.StudySession.objects.filter(user=user, status="completed", ended_at__gte=start, ended_at__lt=end).aggregate(s=Sum("actual_minutes"))["s"] or 0
    target = user.settings.daily_study_target_minutes if hasattr(user, "settings") else 120

    parts = []
    if relevant_ids:
        parts.append((0.5, completed_n / len(relevant_ids)))
    if habits:
        parts.append((0.25, habits_done / len(habits)))
    if study_min and target:
        parts.append((0.25, min(1.0, study_min / target)))
    score = round(100 * sum(w * v for w, v in parts) / sum(w for w, _ in parts)) if parts else None
    return {
        "date": day.isoformat(), "score": score,
        "tasks_completed": completed_n, "tasks_relevant": len(relevant_ids),
        "habits_done": habits_done, "habits_due": len(habits),
        "study_minutes": study_min, "study_target": target,
    }


# ---------- dashboard ----------
def dashboard(user):
    now = timezone.now()
    today = local_today()
    start, end = day_bounds(today)
    tasks = m.Task.objects.filter(user=user)
    open_tasks = tasks.filter(status__in=["pending", "in_progress"])

    events = list(m.CalendarEvent.objects.filter(user=user, start__lt=end, end__gte=start).values("id", "title", "start", "end", "kind", "color", "location", "all_day"))
    events += [
        {"id": f"r{e['id']}", **e} for e in expand_recurring(user, start, end) if e.get("_occurrence")
    ]
    sessions = m.StudySession.objects.filter(user=user, scheduled_start__gte=start, scheduled_start__lt=end).select_related("subject")
    schedule = sorted(
        [{"type": "event", "id": e["id"], "title": e["title"], "start": e["start"], "end": e["end"], "color": e.get("color"), "location": e.get("location", "")} for e in events]
        + [{"type": "study", "id": s.id, "title": s.title or (s.subject.name if s.subject else "Study session"), "start": s.scheduled_start,
            "end": s.scheduled_start + timedelta(minutes=s.planned_minutes), "color": s.subject.color if s.subject else "#22d3ee", "status": s.status} for s in sessions]
        + [{"type": "task", "id": t.id, "title": t.title, "start": t.deadline, "end": t.deadline, "priority": t.priority, "status": t.status}
           for t in tasks.filter(deadline__gte=start, deadline__lt=end).exclude(status="cancelled")],
        key=lambda x: x["start"],
    )

    deadlines = []
    for t in open_tasks.filter(deadline__gte=now, deadline__lte=now + timedelta(days=7)).order_by("deadline")[:8]:
        deadlines.append({"type": "task", "id": t.id, "title": t.title, "due": t.deadline, "priority": t.priority})
    for a in m.Assignment.objects.filter(user=user, status__in=["not_started", "in_progress"], due_at__gte=now, due_at__lte=now + timedelta(days=14)).select_related("subject")[:5]:
        deadlines.append({"type": "assignment", "id": a.id, "title": a.title, "due": a.due_at, "subject": a.subject.name if a.subject else None})
    for e in m.Exam.objects.filter(user=user, date__gte=now, date__lte=now + timedelta(days=21)).select_related("subject")[:5]:
        deadlines.append({"type": "exam", "id": e.id, "title": e.title, "due": e.date, "subject": e.subject.name if e.subject else None})
    for p in m.Project.objects.filter(user=user, status="active", deadline__gte=today, deadline__lte=today + timedelta(days=14))[:5]:
        deadlines.append({"type": "project", "id": p.id, "title": p.title, "due": p.deadline})
    deadlines.sort(key=lambda d: str(d["due"]))

    week = [day_metrics(user, today - timedelta(days=i)) for i in range(6, -1, -1)]
    week_start = now - timedelta(days=7)
    study_week = m.StudySession.objects.filter(user=user, status="completed", ended_at__gte=week_start).aggregate(s=Sum("actual_minutes"))["s"] or 0

    habits = m.Habit.objects.filter(user=user, archived=False)
    habit_list = []
    for h in habits:
        st = habit_stats(h, today)
        habit_list.append({"id": h.id, "name": h.name, "color": h.color, "icon": h.icon, **st})

    goals = [{"id": g.id, "title": g.title, "progress": g.progress, "target_date": g.target_date, "kind": g.kind}
             for g in m.Goal.objects.filter(user=user, status="active")[:6]]
    projects = [{"id": p.id, "title": p.title, "progress": p.progress, "deadline": p.deadline, "color": p.color,
                 "open_tasks": p.tasks.filter(status__in=["pending", "in_progress"]).count()}
                for p in m.Project.objects.filter(user=user, status="active")[:6]]

    activity = list(m.ActivityLog.objects.filter(user=user).values("id", "actor", "verb", "object_type", "summary", "created_at")[:12])

    return {
        "now": now,
        "today": week[-1],
        "score_definition": SCORE_DEFINITION,
        "counts": {
            "total": tasks.exclude(status="cancelled").count(),
            "completed": tasks.filter(status="completed").count(),
            "pending": open_tasks.count(),
            "overdue": open_tasks.filter(deadline__lt=now).count(),
            "in_progress": tasks.filter(status="in_progress").count(),
        },
        "schedule": schedule,
        "deadlines": deadlines[:10],
        "week": week,
        "study": {"today_minutes": week[-1]["study_minutes"], "week_minutes": study_week,
                  "target": week[-1]["study_target"]},
        "habits": habit_list,
        "goals": goals,
        "projects": projects,
        "activity": activity,
        "suggestions": rule_based_suggestions(user),
    }


def rule_based_suggestions(user):
    """Deterministic suggestions computed from real data (Raichu adds LLM suggestions on demand)."""
    now = timezone.now()
    today = local_today()
    out = []
    overdue = m.Task.objects.filter(user=user, status__in=["pending", "in_progress"], deadline__lt=now)
    if overdue.exists():
        out.append({"kind": "overdue", "text": f"You have {overdue.count()} overdue task(s). Reschedule or finish the oldest: “{overdue.order_by('deadline').first().title}”.", "link": "/tasks?filter=overdue"})
    high = m.Task.objects.filter(user=user, status="pending", priority="high").order_by("deadline").first()
    if high:
        out.append({"kind": "focus", "text": f"Top priority to start: “{high.title}”.", "link": f"/tasks?open={high.id}"})
    exam = m.Exam.objects.filter(user=user, date__gte=now, date__lte=now + timedelta(days=10)).order_by("date").first()
    if exam:
        days = (timezone.localtime(exam.date).date() - today).days
        if exam.preparation < 70:
            out.append({"kind": "study", "text": f"“{exam.title}” is in {days} day(s) and preparation is at {exam.preparation}%. Plan revision sessions.", "link": "/study?tab=exams"})
    for h in m.Habit.objects.filter(user=user, archived=False):
        st = habit_stats(h, today)
        if st["due_today"] and not st["done_today"] and st["current_streak"] >= 3:
            out.append({"kind": "habit", "text": f"Keep your {st['current_streak']}-{st['streak_unit']} streak on “{h.name}” — not checked in yet today.", "link": "/habits"})
            break
    if not m.JournalEntry.objects.filter(user=user, date=today).exists() and timezone.localtime().hour >= 20:
        out.append({"kind": "journal", "text": "Take two minutes for today's reflection in your journal.", "link": "/notes?tab=journal"})
    return out[:5]


# ---------- recurring calendar events ----------
def _advance(dt, recurrence):
    if recurrence == "daily":
        return dt + timedelta(days=1)
    if recurrence == "weekly":
        return dt + timedelta(days=7)
    if recurrence == "monthly":
        month = dt.month + 1
        year = dt.year + (month - 1) // 12
        month = (month - 1) % 12 + 1
        day = min(dt.day, [31, 29 if year % 4 == 0 and (year % 100 or year % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1])
        return dt.replace(year=year, month=month, day=day)
    return None


def expand_recurring(user, range_start, range_end):
    """Return occurrences (dicts) of recurring events that fall inside the range, excluding the base occurrence."""
    out = []
    for ev in m.CalendarEvent.objects.filter(user=user).exclude(recurrence="none").filter(start__lt=range_end):
        duration = ev.end - ev.start
        cur = ev.start
        until = ev.recurrence_until
        for _ in range(1000):
            cur = _advance(cur, ev.recurrence)
            if cur is None or cur >= range_end:
                break
            if until and timezone.localtime(cur).date() > until:
                break
            if cur + duration > range_start:
                out.append({"id": ev.id, "title": ev.title, "start": cur, "end": cur + duration, "kind": ev.kind,
                            "color": ev.color, "location": ev.location, "all_day": ev.all_day, "_occurrence": True,
                            "description": ev.description, "recurrence": ev.recurrence, "important": ev.important})
    return out


def find_conflicts(user, start, end, exclude_event_id=None):
    qs = m.CalendarEvent.objects.filter(user=user, start__lt=end, end__gt=start, all_day=False)
    if exclude_event_id:
        qs = qs.exclude(id=exclude_event_id)
    conflicts = [{"type": "event", "id": e.id, "title": e.title, "start": e.start, "end": e.end} for e in qs]
    for occ in expand_recurring(user, start, end):
        if occ["id"] != exclude_event_id and occ["start"] < end and occ["end"] > start and not occ["all_day"]:
            conflicts.append({"type": "event", "id": occ["id"], "title": occ["title"], "start": occ["start"], "end": occ["end"]})
    for s in m.StudySession.objects.filter(user=user, status="planned", scheduled_start__isnull=False, scheduled_start__lt=end):
        s_end = s.scheduled_start + timedelta(minutes=s.planned_minutes)
        if s_end > start:
            conflicts.append({"type": "study", "id": s.id, "title": s.title or "Study session", "start": s.scheduled_start, "end": s_end})
    for e in m.Exam.objects.filter(user=user, date__lt=end, date__gte=start - timedelta(hours=3)):
        if e.date + timedelta(hours=2) > start:
            conflicts.append({"type": "exam", "id": e.id, "title": e.title, "start": e.date, "end": e.date + timedelta(hours=2)})
    return conflicts


def suggest_free_slots(user, day, duration_minutes=60, day_start_hour=8, day_end_hour=22, limit=5):
    """Find free slots on a day that don't collide with events, planned study sessions or exams."""
    tz = timezone.get_current_timezone()
    cursor = timezone.make_aware(datetime.combine(day, time(day_start_hour)), tz)
    end_of_day = timezone.make_aware(datetime.combine(day, time(day_end_hour)), tz)
    if day == local_today():
        now = timezone.localtime()
        rounded = now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        cursor = max(cursor, rounded)
    busy = sorted(find_conflicts(user, cursor, end_of_day), key=lambda c: c["start"])
    slots, dur = [], timedelta(minutes=duration_minutes)
    for b in busy:
        while cursor + dur <= b["start"] and len(slots) < limit:
            slots.append({"start": cursor, "end": cursor + dur})
            cursor += dur
        cursor = max(cursor, b["end"])
    while cursor + dur <= end_of_day and len(slots) < limit:
        slots.append({"start": cursor, "end": cursor + dur})
        cursor += dur
    return slots


# ---------- recurring tasks ----------
def spawn_next_recurrence(task):
    """When a recurring task is completed, create its next occurrence."""
    if task.recurrence == "none" or not task.deadline:
        return None
    nxt = task.deadline
    if task.recurrence == "daily":
        nxt += timedelta(days=1)
    elif task.recurrence == "weekdays":
        nxt += timedelta(days=1)
        while timezone.localtime(nxt).weekday() >= 5:
            nxt += timedelta(days=1)
    elif task.recurrence == "weekly":
        nxt += timedelta(days=7)
    elif task.recurrence == "monthly":
        nxt = _advance(nxt, "monthly")
    if m.Task.objects.filter(user=task.user, title=task.title, deadline=nxt).exists():
        return None
    new = m.Task.objects.create(
        user=task.user, title=task.title, description=task.description, category=task.category,
        priority=task.priority, deadline=nxt, estimated_minutes=task.estimated_minutes,
        project=task.project, goal=task.goal, recurrence=task.recurrence,
        reminder_at=(task.reminder_at + (nxt - task.deadline)) if task.reminder_at else None,
    )
    new.tags.set(task.tags.all())
    for st in task.subtasks.all():
        m.SubTask.objects.create(task=new, title=st.title, order=st.order)
    return new


# ---------- analytics ----------
def analytics(user, days=30):
    today = local_today()
    days = max(7, min(int(days), 366))
    start_day = today - timedelta(days=days - 1)
    start, _ = day_bounds(start_day)
    _, end = day_bounds(today)

    daily = [day_metrics(user, start_day + timedelta(days=i)) for i in range(days)]

    tasks = m.Task.objects.filter(user=user)
    created = tasks.filter(created_at__gte=start, created_at__lt=end).count()
    completed_qs = tasks.filter(completed_at__gte=start, completed_at__lt=end)
    completed = completed_qs.count()
    on_time = completed_qs.filter(Q(deadline__isnull=True) | Q(completed_at__lte=models_F("deadline"))).count()

    by_priority = list(completed_qs.values("priority").annotate(n=Count("id")).order_by("priority"))
    by_category = list(completed_qs.values("category__name", "category__color").annotate(n=Count("id")).order_by("-n"))

    study = m.StudySession.objects.filter(user=user, status="completed", ended_at__gte=start, ended_at__lt=end)
    study_by_subject = list(study.values("subject__name", "subject__color").annotate(minutes=Sum("actual_minutes")).order_by("-minutes"))

    # time allocation: actual task minutes by category + study minutes
    alloc = defaultdict(int)
    for row in completed_qs.exclude(actual_minutes__isnull=True).values("category__name").annotate(mins=Sum("actual_minutes")):
        alloc[row["category__name"] or "Tasks (uncategorised)"] += row["mins"] or 0
    alloc["Study"] += study.aggregate(s=Sum("actual_minutes"))["s"] or 0
    for ev in m.CalendarEvent.objects.filter(user=user, start__gte=start, start__lt=end, all_day=False):
        alloc[f"Events: {ev.get_kind_display()}"] += int((ev.end - ev.start).total_seconds() // 60)
    time_allocation = [{"name": k, "minutes": v} for k, v in sorted(alloc.items(), key=lambda kv: -kv[1]) if v]

    habits = []
    for h in m.Habit.objects.filter(user=user, archived=False):
        st = habit_stats(h, today)
        habits.append({"id": h.id, "name": h.name, "color": h.color, **st})
    habit_heat = {}
    for log in m.HabitLog.objects.filter(habit__user=user, completed=True, date__gte=today - timedelta(days=364)).values("date").annotate(n=Count("id")):
        habit_heat[log["date"].isoformat()] = log["n"]

    weekly = defaultdict(lambda: {"completed": 0, "study": 0})
    for d in daily:
        dd = datetime.fromisoformat(d["date"]).date()
        wk = (dd - timedelta(days=dd.weekday())).isoformat()
        weekly[wk]["completed"] += d["tasks_completed"]
        weekly[wk]["study"] += d["study_minutes"]

    monthly = []
    for i in range(5, -1, -1):
        first = (today.replace(day=1) - timedelta(days=1)).replace(day=1) if i else today.replace(day=1)
        y, mo = today.year, today.month - i
        while mo <= 0:
            mo += 12; y -= 1
        ms, _ = day_bounds(today.replace(year=y, month=mo, day=1))
        ny, nm = (y + 1, 1) if mo == 12 else (y, mo + 1)
        me, _ = day_bounds(today.replace(year=ny, month=nm, day=1))
        monthly.append({
            "month": f"{y}-{mo:02d}",
            "completed": tasks.filter(completed_at__gte=ms, completed_at__lt=me).count(),
            "study_minutes": m.StudySession.objects.filter(user=user, status="completed", ended_at__gte=ms, ended_at__lt=me).aggregate(s=Sum("actual_minutes"))["s"] or 0,
        })

    goals = m.Goal.objects.filter(user=user)
    projects = [{"id": p.id, "title": p.title, "progress": p.progress, "status": p.status, "color": p.color} for p in m.Project.objects.filter(user=user).exclude(status="archived")]
    scored = [d["score"] for d in daily if d["score"] is not None]

    return {
        "range": {"start": start_day.isoformat(), "end": today.isoformat(), "days": days},
        "definitions": {
            "score": SCORE_DEFINITION,
            "completion_rate": "Tasks completed in the period ÷ (tasks completed + open tasks that were due in the period).",
            "on_time_rate": "Completed tasks with no deadline or completed on/before their deadline ÷ all completed tasks in the period.",
            "habit_consistency": "Days a habit was checked in ÷ days it was due, over the last 30 days.",
            "time_allocation": "Logged minutes: task actual durations by category, completed study sessions, and calendar event durations.",
        },
        "summary": {
            "tasks_created": created,
            "tasks_completed": completed,
            "completion_rate": _completion_rate(user, start, end, completed),
            "on_time_rate": round(100 * on_time / completed) if completed else None,
            "study_minutes": sum(d["study_minutes"] for d in daily),
            "avg_score": round(sum(scored) / len(scored)) if scored else None,
            "days_with_data": len(scored),
            "goals_active": goals.filter(status="active").count(),
            "goals_achieved": goals.filter(status="achieved").count(),
            "goals_achieved_period": goals.filter(achieved_at__gte=start, achieved_at__lt=end).count(),
            "habit_consistency": round(sum(h["completion_rate_30d"] for h in habits) / len(habits)) if habits else None,
        },
        "daily": daily,
        "weekly": [{"week": k, **v} for k, v in sorted(weekly.items())],
        "monthly": monthly,
        "by_priority": by_priority,
        "by_category": by_category,
        "study_by_subject": study_by_subject,
        "time_allocation": time_allocation,
        "habits": habits,
        "habit_heatmap": habit_heat,
        "projects": projects,
        "goals": [{"id": g.id, "title": g.title, "progress": g.progress, "status": g.status} for g in goals.exclude(status="abandoned")],
    }


def models_F(name):
    from django.db.models import F
    return F(name)


def _completion_rate(user, start, end, completed):
    missed = m.Task.objects.filter(user=user, status__in=["pending", "in_progress"], deadline__gte=start, deadline__lt=min(end, timezone.now())).count()
    denom = completed + missed
    return round(100 * completed / denom) if denom else None
