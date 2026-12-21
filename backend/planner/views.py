import csv
import io
from datetime import datetime, timedelta

from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import mixins, parsers, status, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import models as m
from . import serializers as s
from . import services


def client_ip(request):
    fwd = request.META.get("HTTP_X_FORWARDED_FOR")
    return (fwd.split(",")[0].strip() if fwd else request.META.get("REMOTE_ADDR")) or None


class OwnedViewSet(viewsets.ModelViewSet):
    """Scopes everything to request.user and writes an audit/activity entry for changes."""
    label = "item"
    title_field = "title"

    def get_queryset(self):
        return self.queryset.filter(user=self.request.user)

    def _title(self, obj):
        return str(getattr(obj, self.title_field, obj))

    def perform_create(self, serializer):
        obj = serializer.save(user=self.request.user)
        services.log_activity(self.request.user, "created", self.label, f"Created {self.label} “{self._title(obj)}”", obj.pk, ip=client_ip(self.request))

    def perform_update(self, serializer):
        obj = serializer.save()
        services.log_activity(self.request.user, "updated", self.label, f"Updated {self.label} “{self._title(obj)}”", obj.pk, ip=client_ip(self.request))

    def perform_destroy(self, instance):
        title, pk = self._title(instance), instance.pk
        instance.delete()
        services.log_activity(self.request.user, "deleted", self.label, f"Deleted {self.label} “{title}”", pk, ip=client_ip(self.request))


class CategoryViewSet(OwnedViewSet):
    queryset = m.Category.objects.all()
    serializer_class = s.CategorySerializer
    filterset_fields = ["kind"]
    label, title_field = "category", "name"


class TagViewSet(OwnedViewSet):
    queryset = m.Tag.objects.all()
    serializer_class = s.TagSerializer
    label, title_field = "tag", "name"


class TaskViewSet(OwnedViewSet):
    queryset = m.Task.objects.all().select_related("project", "goal", "category").prefetch_related("subtasks", "tags")
    serializer_class = s.TaskSerializer
    filterset_fields = ["status", "priority", "project", "goal", "category", "recurrence"]
    search_fields = ["title", "description", "tags__name"]
    ordering_fields = ["deadline", "priority", "created_at", "position", "title", "completed_at"]
    label = "task"

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        now = timezone.now()
        view = p.get("view")
        if view == "overdue":
            qs = qs.filter(status__in=["pending", "in_progress"], deadline__lt=now)
        elif view == "today":
            start, end = services.day_bounds(services.local_today())
            qs = qs.filter(deadline__gte=start, deadline__lt=end)
        elif view == "upcoming":
            qs = qs.filter(status__in=["pending", "in_progress"], deadline__gte=now)
        elif view == "open":
            qs = qs.filter(status__in=["pending", "in_progress"])
        if p.get("tag"):
            qs = qs.filter(tags__name=p["tag"])
        if p.get("due_after"):
            qs = qs.filter(deadline__gte=parse_datetime(p["due_after"]) or parse_date(p["due_after"]))
        if p.get("due_before"):
            qs = qs.filter(deadline__lt=parse_datetime(p["due_before"]) or parse_date(p["due_before"]))
        return qs.distinct()

    def perform_update(self, serializer):
        was = serializer.instance.status
        super().perform_update(serializer)
        task = serializer.instance
        if was != "completed" and task.status == "completed":
            services.spawn_next_recurrence(task)

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        task = self.get_object()
        if task.status != "completed":
            ser = self.get_serializer(task, data={"status": "completed"}, partial=True)
            ser.is_valid(raise_exception=True)
            ser.save()
            if request.data.get("actual_minutes"):
                task.actual_minutes = int(request.data["actual_minutes"]); task.save(update_fields=["actual_minutes"])
            services.spawn_next_recurrence(task)
            services.log_activity(request.user, "completed", "task", f"Completed task “{task.title}”", task.pk)
        return Response(self.get_serializer(task).data)

    @action(detail=True, methods=["post"])
    def duplicate(self, request, pk=None):
        t = self.get_object()
        new = m.Task.objects.create(
            user=request.user, title=f"{t.title} (copy)", description=t.description, category=t.category,
            priority=t.priority, start_date=t.start_date, deadline=t.deadline, estimated_minutes=t.estimated_minutes,
            project=t.project, goal=t.goal, recurrence=t.recurrence, position=t.position + 0.5,
        )
        new.tags.set(t.tags.all())
        for st in t.subtasks.all():
            m.SubTask.objects.create(task=new, title=st.title, order=st.order)
        services.log_activity(request.user, "created", "task", f"Duplicated task “{t.title}”", new.pk)
        return Response(self.get_serializer(new).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def reorder(self, request):
        """Body: {"items": [{"id": 1, "position": 0, "status": "pending"}, …]} — used by drag-and-drop."""
        items = request.data.get("items", [])
        ids = [i.get("id") for i in items]
        tasks = {t.id: t for t in self.get_queryset().filter(id__in=ids)}
        for it in items:
            t = tasks.get(it.get("id"))
            if not t:
                continue
            t.position = float(it.get("position", t.position))
            new_status = it.get("status")
            if new_status and new_status != t.status and new_status in m.Task.Status.values:
                old = t.status
                t.status = new_status
                t.completed_at = timezone.now() if new_status == "completed" else None
                m.TaskHistory.objects.create(task=t, from_status=old, to_status=new_status)
                if new_status == "completed":
                    t.save(); services.spawn_next_recurrence(t)
            t.save()
        return Response({"updated": len(tasks)})

    @action(detail=False, methods=["post"])
    def bulk(self, request):
        """Bulk actions: {"ids": [...], "action": "complete|delete|set_priority|set_status|reschedule", "value": …}"""
        ids = request.data.get("ids", [])
        act, value = request.data.get("action"), request.data.get("value")
        qs = self.get_queryset().filter(id__in=ids)
        n = qs.count()
        if act == "complete":
            for t in qs:
                if t.status != "completed":
                    m.TaskHistory.objects.create(task=t, from_status=t.status, to_status="completed")
                    t.status, t.completed_at = "completed", timezone.now(); t.save(); services.spawn_next_recurrence(t)
        elif act == "delete":
            qs.delete()
        elif act == "set_priority" and value in m.Priority.values:
            qs.update(priority=value)
        elif act == "set_status" and value in m.Task.Status.values:
            for t in qs:
                m.TaskHistory.objects.create(task=t, from_status=t.status, to_status=value)
            qs.update(status=value, completed_at=timezone.now() if value == "completed" else None)
        elif act == "reschedule":
            dt = parse_datetime(str(value)) if value else None
            if not dt:
                raise ValidationError({"value": "ISO datetime required"})
            qs.update(deadline=dt, reminder_sent=False)
        else:
            raise ValidationError({"action": "Unknown action"})
        services.log_activity(request.user, act, "task", f"Bulk {act} on {n} task(s)")
        return Response({"affected": n})

    @action(detail=False, methods=["get"])
    def history(self, request):
        qs = m.TaskHistory.objects.filter(task__user=request.user).select_related("task")[:200]
        return Response(s.TaskHistorySerializer(qs, many=True).data)

    @action(detail=False, methods=["get"])
    def export(self, request):
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["id", "title", "status", "priority", "category", "project", "goal", "start_date", "deadline", "estimated_minutes", "actual_minutes", "completed_at", "tags"])
        for t in self.filter_queryset(self.get_queryset()):
            w.writerow([t.id, t.title, t.status, t.priority, t.category.name if t.category else "", t.project.title if t.project else "",
                        t.goal.title if t.goal else "", t.start_date or "", t.deadline or "", t.estimated_minutes or "", t.actual_minutes or "",
                        t.completed_at or "", ";".join(x.name for x in t.tags.all())])
        resp = HttpResponse(buf.getvalue(), content_type="text/csv")
        resp["Content-Disposition"] = 'attachment; filename="lifeos-tasks.csv"'
        return resp


class ProjectViewSet(OwnedViewSet):
    queryset = m.Project.objects.all().prefetch_related("milestones", "tasks")
    serializer_class = s.ProjectSerializer
    filterset_fields = ["status", "category"]
    search_fields = ["title", "description"]
    label = "project"

    @action(detail=True, methods=["get"])
    def report(self, request, pk=None):
        p = self.get_object()
        tasks = p.tasks.all()
        now = timezone.now()
        return Response({
            "project": self.get_serializer(p).data,
            "tasks_by_status": {st: tasks.filter(status=st).count() for st in m.Task.Status.values},
            "overdue": [{"id": t.id, "title": t.title, "deadline": t.deadline} for t in tasks.filter(status__in=["pending", "in_progress"], deadline__lt=now)],
            "completed_last_7d": tasks.filter(completed_at__gte=now - timedelta(days=7)).count(),
            "next_milestone": next(({"title": ms.title, "due_date": ms.due_date} for ms in p.milestones.filter(completed=False)), None),
        })


class GoalViewSet(OwnedViewSet):
    queryset = m.Goal.objects.all().prefetch_related("milestones", "tasks")
    serializer_class = s.GoalSerializer
    filterset_fields = ["status", "kind"]
    search_fields = ["title", "description"]
    label = "goal"


class HabitViewSet(OwnedViewSet):
    queryset = m.Habit.objects.all()
    serializer_class = s.HabitSerializer
    filterset_fields = ["archived", "frequency"]
    label, title_field = "habit", "name"

    @action(detail=True, methods=["post"])
    def toggle(self, request, pk=None):
        """Toggle a check-in for a date (default today). Body: {"date": "YYYY-MM-DD", "note": ""}"""
        habit = self.get_object()
        day = parse_date(str(request.data.get("date") or "")) or services.local_today()
        if day > services.local_today():
            raise ValidationError({"date": "Cannot check in for a future date."})
        log = m.HabitLog.objects.filter(habit=habit, date=day).first()
        if log:
            log.delete()
            done = False
        else:
            m.HabitLog.objects.create(habit=habit, date=day, completed=True, note=request.data.get("note", "")[:255])
            done = True
            services.log_activity(request.user, "checked_in", "habit", f"Checked in habit “{habit.name}”", habit.pk)
        return Response({"date": day, "completed": done, "stats": services.habit_stats(habit)})

    @action(detail=True, methods=["get"])
    def logs(self, request, pk=None):
        habit = self.get_object()
        since = services.local_today() - timedelta(days=int(request.query_params.get("days", 120)))
        return Response(s.HabitLogSerializer(habit.logs.filter(date__gte=since), many=True).data)

    @action(detail=False, methods=["get"])
    def calendar(self, request):
        """All check-ins for the month: ?month=YYYY-MM"""
        month = request.query_params.get("month") or services.local_today().strftime("%Y-%m")
        y, mo = map(int, month.split("-"))
        first = datetime(y, mo, 1).date()
        nxt = datetime(y + (mo == 12), 1 if mo == 12 else mo + 1, 1).date()
        logs = m.HabitLog.objects.filter(habit__user=request.user, date__gte=first, date__lt=nxt, completed=True)
        return Response(list(logs.values("habit_id", "date")))


class SubjectViewSet(OwnedViewSet):
    queryset = m.Subject.objects.all()
    serializer_class = s.SubjectSerializer
    filterset_fields = ["archived", "semester"]
    search_fields = ["name", "code", "instructor"]
    label, title_field = "subject", "name"


class StudySessionViewSet(OwnedViewSet):
    queryset = m.StudySession.objects.all().select_related("subject")
    serializer_class = s.StudySessionSerializer
    filterset_fields = ["status", "subject", "mode"]
    label = "study session"

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("start"):
            qs = qs.filter(Q(scheduled_start__gte=p["start"]) | Q(ended_at__gte=p["start"]))
        if p.get("end"):
            qs = qs.filter(Q(scheduled_start__lt=p["end"]) | Q(ended_at__lt=p["end"]))
        return qs

    @action(detail=False, methods=["post"])
    def log(self, request):
        """Record a finished timer session. Body: {subject, minutes, mode, title, started_at}"""
        minutes = int(request.data.get("minutes") or 0)
        if minutes <= 0 or minutes > 24 * 60:
            raise ValidationError({"minutes": "Minutes must be between 1 and 1440."})
        subject = None
        if request.data.get("subject"):
            subject = m.Subject.objects.filter(user=request.user, id=request.data["subject"]).first()
        now = timezone.now()
        started = parse_datetime(str(request.data.get("started_at") or "")) or now - timedelta(minutes=minutes)
        sess = m.StudySession.objects.create(
            user=request.user, subject=subject, title=request.data.get("title", "")[:200], status="completed",
            mode=request.data.get("mode", "custom") if request.data.get("mode") in m.StudySession.Mode.values else "custom",
            planned_minutes=minutes, actual_minutes=minutes, started_at=started, ended_at=now, scheduled_start=started,
            notes=request.data.get("notes", ""),
        )
        services.log_activity(request.user, "studied", "study session", f"Studied {minutes} min{' of ' + subject.name if subject else ''}", sess.pk)
        return Response(self.get_serializer(sess).data, status=201)


class AssignmentViewSet(OwnedViewSet):
    queryset = m.Assignment.objects.all().select_related("subject")
    serializer_class = s.AssignmentSerializer
    filterset_fields = ["status", "subject", "priority"]
    search_fields = ["title"]
    label = "assignment"


class ExamViewSet(OwnedViewSet):
    queryset = m.Exam.objects.all().select_related("subject")
    serializer_class = s.ExamSerializer
    filterset_fields = ["subject"]
    label = "exam"


class RevisionPlanItemViewSet(OwnedViewSet):
    queryset = m.RevisionPlanItem.objects.all()
    serializer_class = s.RevisionPlanItemSerializer
    filterset_fields = ["exam", "subject", "done"]
    label, title_field = "revision item", "topic"


class CalendarEventViewSet(OwnedViewSet):
    queryset = m.CalendarEvent.objects.all()
    serializer_class = s.CalendarEventSerializer
    filterset_fields = ["kind", "important"]
    search_fields = ["title", "description", "location"]
    label = "event"

    @action(detail=False, methods=["get"])
    def range(self, request):
        """Everything scheduled between ?start= and ?end= (ISO): events (incl. recurring), task deadlines, study sessions, exams, assignments."""
        start = parse_datetime(request.query_params.get("start", ""))
        end = parse_datetime(request.query_params.get("end", ""))
        if not start or not end:
            raise ValidationError("start and end ISO datetimes are required")
        if timezone.is_naive(start):
            start = timezone.make_aware(start)
        if timezone.is_naive(end):
            end = timezone.make_aware(end)
        u = request.user
        items = []
        for e in m.CalendarEvent.objects.filter(user=u, start__lt=end, end__gte=start):
            items.append({"source": "event", "id": e.id, "title": e.title, "start": e.start, "end": e.end, "all_day": e.all_day,
                          "color": e.color, "kind": e.kind, "location": e.location, "description": e.description,
                          "recurrence": e.recurrence, "important": e.important})
        for o in services.expand_recurring(u, start, end):
            items.append({"source": "event", "occurrence": True, **{k: v for k, v in o.items() if k != "_occurrence"}})
        for t in m.Task.objects.filter(user=u, deadline__gte=start, deadline__lt=end).exclude(status="cancelled"):
            items.append({"source": "task", "id": t.id, "title": t.title, "start": t.deadline, "end": t.deadline, "all_day": False,
                          "color": {"high": "#f43f5e", "medium": "#f59e0b", "low": "#10b981"}[t.priority], "status": t.status, "priority": t.priority})
        for ss in m.StudySession.objects.filter(user=u, scheduled_start__gte=start, scheduled_start__lt=end).select_related("subject"):
            items.append({"source": "study", "id": ss.id, "title": ss.title or (ss.subject.name if ss.subject else "Study"),
                          "start": ss.scheduled_start, "end": ss.scheduled_start + timedelta(minutes=ss.planned_minutes),
                          "color": ss.subject.color if ss.subject else "#22d3ee", "status": ss.status, "all_day": False})
        for ex in m.Exam.objects.filter(user=u, date__gte=start, date__lt=end).select_related("subject"):
            items.append({"source": "exam", "id": ex.id, "title": f"{ex.exam_type}: {ex.title}", "start": ex.date, "end": ex.date + timedelta(hours=2),
                          "color": "#f43f5e", "location": ex.location, "all_day": False})
        for a in m.Assignment.objects.filter(user=u, due_at__gte=start, due_at__lt=end):
            items.append({"source": "assignment", "id": a.id, "title": f"Due: {a.title}", "start": a.due_at, "end": a.due_at, "color": "#a78bfa", "status": a.status, "all_day": False})
        items.sort(key=lambda x: x["start"])
        return Response(items)

    @action(detail=False, methods=["post"])
    def conflicts(self, request):
        start = parse_datetime(str(request.data.get("start", "")))
        end = parse_datetime(str(request.data.get("end", "")))
        if not start or not end:
            raise ValidationError("start and end required")
        return Response(services.find_conflicts(request.user, start, end, request.data.get("exclude_id")))

    @action(detail=False, methods=["get"])
    def free_slots(self, request):
        day = parse_date(request.query_params.get("date", "")) or services.local_today()
        dur = int(request.query_params.get("duration", 60))
        return Response(services.suggest_free_slots(request.user, day, dur))


class NoteViewSet(OwnedViewSet):
    queryset = m.Note.objects.all().prefetch_related("tags", "attachments").select_related("category")
    serializer_class = s.NoteSerializer
    filterset_fields = ["favorite", "pinned", "category", "project", "subject"]
    search_fields = ["title", "content", "tags__name"]
    label = "note"

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("tag"):
            qs = qs.filter(tags__name=self.request.query_params["tag"])
        return qs.distinct()


class AttachmentViewSet(mixins.CreateModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = m.Attachment.objects.all()
    serializer_class = s.AttachmentSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]
    filterset_fields = ["note"]
    ALLOWED = {".pdf", ".docx", ".txt", ".md", ".csv", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".pptx", ".xlsx", ".json"}

    def get_queryset(self):
        return self.queryset.filter(user=self.request.user)

    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        from django.http import FileResponse
        a = self.get_object()
        return FileResponse(a.file.open("rb"), as_attachment=request.query_params.get("inline") != "1", filename=a.original_name)

    def perform_destroy(self, instance):
        instance.file.delete(save=False)
        instance.delete()

    def perform_create(self, serializer):
        from aria.documents import extract_text
        f = self.request.FILES.get("file")
        if not f:
            raise ValidationError({"file": "No file uploaded."})
        ext = "." + f.name.rsplit(".", 1)[-1].lower() if "." in f.name else ""
        if ext not in self.ALLOWED:
            raise ValidationError({"file": f"File type {ext or '(none)'} is not allowed."})
        if f.size > 10 * 1024 * 1024:
            raise ValidationError({"file": "Max file size is 10 MB."})
        obj = serializer.save(user=self.request.user, original_name=f.name[:255], size=f.size, content_type=f.content_type or "")
        try:
            obj.extracted_text = extract_text(obj.file.path, ext)[:200_000]
            obj.save(update_fields=["extracted_text"])
        except Exception:  # extraction is best-effort
            pass


class JournalEntryViewSet(OwnedViewSet):
    queryset = m.JournalEntry.objects.all()
    serializer_class = s.JournalEntrySerializer
    filterset_fields = ["date", "mood"]
    search_fields = ["title", "content", "gratitude", "wins"]
    label = "journal entry"

    def _title(self, obj):
        return obj.title or obj.date.isoformat()

    @action(detail=False, methods=["get"])
    def moods(self, request):
        since = services.local_today() - timedelta(days=int(request.query_params.get("days", 90)))
        return Response(list(self.get_queryset().filter(date__gte=since, mood__isnull=False).values("date", "mood").order_by("date")))


class NotificationViewSet(mixins.ListModelMixin, mixins.DestroyModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    queryset = m.Notification.objects.all()
    serializer_class = s.NotificationSerializer
    filterset_fields = ["read", "kind"]

    def get_queryset(self):
        return self.queryset.filter(user=self.request.user)

    def list(self, request, *args, **kwargs):
        from .notifications import generate_due_notifications
        generate_due_notifications(request.user)  # lazily generate reminders when the client polls
        qs = self.filter_queryset(self.get_queryset())[:100]
        return Response({"unread": self.get_queryset().filter(read=False).count(), "results": self.get_serializer(qs, many=True).data})

    @action(detail=False, methods=["post"])
    def mark_all_read(self, request):
        n = self.get_queryset().filter(read=False).update(read=True)
        return Response({"updated": n})


class ActivityViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = m.ActivityLog.objects.all()
    serializer_class = s.ActivityLogSerializer
    filterset_fields = ["actor", "object_type", "verb"]

    def get_queryset(self):
        return self.queryset.filter(user=self.request.user)[:300]


@api_view(["GET"])
def dashboard_view(request):
    return Response(services.dashboard(request.user))


@api_view(["GET"])
def analytics_view(request):
    return Response(services.analytics(request.user, request.query_params.get("days", 30)))


@api_view(["GET"])
def analytics_export(request):
    data = services.analytics(request.user, request.query_params.get("days", 30))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["LIFE OS productivity report", data["range"]["start"], "to", data["range"]["end"]])
    w.writerow([])
    w.writerow(["Summary"])
    for k, v in data["summary"].items():
        w.writerow([k, "" if v is None else v])
    w.writerow([])
    w.writerow(["date", "score", "tasks_completed", "tasks_relevant", "habits_done", "habits_due", "study_minutes"])
    for d in data["daily"]:
        w.writerow([d["date"], "" if d["score"] is None else d["score"], d["tasks_completed"], d["tasks_relevant"], d["habits_done"], d["habits_due"], d["study_minutes"]])
    w.writerow([])
    w.writerow(["Definitions"])
    for k, v in data["definitions"].items():
        w.writerow([k, v])
    resp = HttpResponse(buf.getvalue(), content_type="text/csv")
    resp["Content-Disposition"] = f'attachment; filename="lifeos-report-{data["range"]["end"]}.csv"'
    return resp


@api_view(["GET"])
def global_search(request):
    q = (request.query_params.get("q") or "").strip()
    if len(q) < 2:
        return Response({"results": []})
    u = request.user
    res = []
    for t in m.Task.objects.filter(user=u).filter(Q(title__icontains=q) | Q(description__icontains=q))[:8]:
        res.append({"type": "task", "id": t.id, "title": t.title, "subtitle": t.get_status_display(), "link": f"/tasks?open={t.id}"})
    for n in m.Note.objects.filter(user=u).filter(Q(title__icontains=q) | Q(content__icontains=q))[:8]:
        res.append({"type": "note", "id": n.id, "title": n.title, "subtitle": "Note", "link": f"/notes?open={n.id}"})
    for p in m.Project.objects.filter(user=u, title__icontains=q)[:5]:
        res.append({"type": "project", "id": p.id, "title": p.title, "subtitle": "Project", "link": f"/projects/{p.id}"})
    for g in m.Goal.objects.filter(user=u, title__icontains=q)[:5]:
        res.append({"type": "goal", "id": g.id, "title": g.title, "subtitle": "Goal", "link": "/goals"})
    for e in m.CalendarEvent.objects.filter(user=u, title__icontains=q)[:5]:
        res.append({"type": "event", "id": e.id, "title": e.title, "subtitle": timezone.localtime(e.start).strftime("%d %b %Y %H:%M"), "link": "/calendar"})
    for sb in m.Subject.objects.filter(user=u).filter(Q(name__icontains=q) | Q(code__icontains=q))[:5]:
        res.append({"type": "subject", "id": sb.id, "title": sb.name, "subtitle": sb.code, "link": "/study"})
    for h in m.Habit.objects.filter(user=u, name__icontains=q)[:5]:
        res.append({"type": "habit", "id": h.id, "title": h.name, "subtitle": "Habit", "link": "/habits"})
    from aria.models import Conversation
    for c in Conversation.objects.filter(user=u, title__icontains=q)[:5]:
        res.append({"type": "conversation", "id": c.id, "title": c.title, "subtitle": "Raichu chat", "link": f"/aria/{c.id}"})
    return Response({"results": res})
