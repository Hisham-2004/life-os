"""Generates in-app notifications from real data. Idempotent via dedupe keys.

Called lazily whenever the client polls /api/notifications/, and periodically by
`python manage.py run_scheduler` so reminders are created even when the app is closed.
"""
from datetime import timedelta

from django.db.models import Sum
from django.utils import timezone

from . import models as m
from . import services


def _notify(user, kind, title, body="", link="", key=""):
    if key and m.Notification.objects.filter(user=user, dedupe_key=key).exists():
        return None
    return m.Notification.objects.create(user=user, kind=kind, title=title[:200], body=body, link=link, dedupe_key=key[:120])


def generate_due_notifications(user):
    st = getattr(user, "settings", None)
    now = timezone.now()
    local_now = timezone.localtime(now)
    today = local_now.date()
    created = 0

    if not st or st.notify_tasks:
        for t in m.Task.objects.filter(user=user, reminder_at__lte=now, reminder_sent=False, status__in=["pending", "in_progress"]):
            if _notify(user, "task", f"Reminder: {t.title}", f"Due {timezone.localtime(t.deadline).strftime('%d %b %H:%M')}" if t.deadline else "", f"/tasks?open={t.id}", f"task-rem-{t.id}-{t.reminder_at.isoformat()}"):
                created += 1
            t.reminder_sent = True
            t.save(update_fields=["reminder_sent"])
        for t in m.Task.objects.filter(user=user, status__in=["pending", "in_progress"], deadline__gt=now, deadline__lte=now + timedelta(hours=24)):
            if _notify(user, "deadline", f"Due within 24h: {t.title}", timezone.localtime(t.deadline).strftime("%a %d %b, %H:%M"), f"/tasks?open={t.id}", f"deadline-{t.id}-{t.deadline.date()}"):
                created += 1
        for a in m.Assignment.objects.filter(user=user, status__in=["not_started", "in_progress"], due_at__gt=now, due_at__lte=now + timedelta(hours=48)):
            if _notify(user, "deadline", f"Assignment due soon: {a.title}", timezone.localtime(a.due_at).strftime("%a %d %b, %H:%M"), "/study?tab=assignments", f"assign-{a.id}-{a.due_at.date()}"):
                created += 1

    if not st or st.notify_calendar:
        for e in m.CalendarEvent.objects.filter(user=user, reminder_minutes__isnull=False, reminder_sent=False, start__gt=now, start__lte=now + timedelta(days=2)):
            if e.start - timedelta(minutes=e.reminder_minutes) <= now:
                if _notify(user, "calendar", f"Upcoming: {e.title}", timezone.localtime(e.start).strftime("%H:%M") + (f" · {e.location}" if e.location else ""), "/calendar", f"event-{e.id}-{e.start.isoformat()}"):
                    created += 1
                e.reminder_sent = True
                e.save(update_fields=["reminder_sent"])
        for ex in m.Exam.objects.filter(user=user, date__gt=now, date__lte=now + timedelta(days=3)):
            if _notify(user, "study", f"Exam in {(timezone.localtime(ex.date).date() - today).days or 'less than 1'} day(s): {ex.title}", f"Preparation: {ex.preparation}%", "/study?tab=exams", f"exam-{ex.id}-{today}"):
                created += 1

    if not st or st.notify_study:
        for ss in m.StudySession.objects.filter(user=user, status="planned", scheduled_start__gt=now, scheduled_start__lte=now + timedelta(minutes=15)):
            if _notify(user, "study", f"Study session starting: {ss.title or (ss.subject.name if ss.subject else 'Study')}", timezone.localtime(ss.scheduled_start).strftime("%H:%M"), "/study", f"study-{ss.id}"):
                created += 1

    if not st or st.notify_habits:
        for h in m.Habit.objects.filter(user=user, archived=False, reminder_time__isnull=False):
            if h.is_due_on(today) and local_now.time() >= h.reminder_time and not h.logs.filter(date=today).exists():
                if _notify(user, "habit", f"Habit check-in: {h.name}", "Don't break the chain.", "/habits", f"habit-{h.id}-{today}"):
                    created += 1

    if (not st or st.daily_briefing) and local_now.hour >= 6:
        start, end = services.day_bounds(today)
        due = m.Task.objects.filter(user=user, status__in=["pending", "in_progress"], deadline__gte=start, deadline__lt=end).count()
        overdue = m.Task.objects.filter(user=user, status__in=["pending", "in_progress"], deadline__lt=now).count()
        events = m.CalendarEvent.objects.filter(user=user, start__gte=start, start__lt=end).count()
        body = f"{due} task(s) due today, {overdue} overdue, {events} event(s) scheduled."
        if _notify(user, "briefing", "Your daily briefing", body, "/", f"briefing-{today}"):
            created += 1

    if (not st or st.weekly_summary) and today.weekday() == 0 and local_now.hour >= 7:
        week_start = now - timedelta(days=7)
        done = m.Task.objects.filter(user=user, completed_at__gte=week_start).count()
        study = m.StudySession.objects.filter(user=user, status="completed", ended_at__gte=week_start).aggregate(s=Sum("actual_minutes"))["s"] or 0
        if _notify(user, "summary", "Your weekly summary", f"Last 7 days: {done} task(s) completed, {round(study / 60, 1)} h studied.", "/analytics", f"weekly-{today}"):
            created += 1
    return created
