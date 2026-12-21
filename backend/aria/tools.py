"""Raichu tool registry: JSON-schema function definitions bound to real backend operations.

Permission levels (see spec §18):
  1 = automatic (read, plan, draft, non-destructive create/update — updates are revertible from Action History)
  2 = needs explicit user approval (permanent deletion, sending email, changing existing calendar commitments, external writes)
  3 = restricted (never executed by Raichu)
"""
import json
import re
from dataclasses import dataclass
from datetime import timedelta
from typing import Callable

from django.conf import settings
from django.db import transaction
from django.forms.models import model_to_dict
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import serializers as drf

from planner import models as pm
from planner import serializers as ps
from planner import services

from . import models as am


class ToolError(Exception):
    pass


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict
    handler: Callable
    level: int = 1
    summarize: Callable = None  # human summary for approval cards

    def schema(self):
        return {"name": self.name, "description": self.description, "parameters": self.parameters}


class _Req:
    """Minimal request stand-in so DRF serializers can scope querysets to the user."""
    def __init__(self, user):
        self.user = user

    def build_absolute_uri(self, url):
        return url


@dataclass
class ToolContext:
    user: object
    conversation: object = None
    job: object = None

    @property
    def req(self):
        return _Req(self.user)


REGISTRY: dict[str, Tool] = {}


def tool(name, description, properties, required=(), level=1, summarize=None):
    def deco(fn):
        REGISTRY[name] = Tool(name, description, {"type": "object", "properties": properties, "required": list(required)}, fn, level, summarize)
        return fn
    return deco


# ---------- helpers ----------
S = {"type": "string"}
I = {"type": "integer"}
B = {"type": "boolean"}
DT = {"type": "string", "description": "ISO 8601 datetime in the user's local time, e.g. 2026-12-22T21:00"}
D = {"type": "string", "description": "ISO date YYYY-MM-DD"}
PRIORITY = {"type": "string", "enum": ["high", "medium", "low"]}


def _validated_save(ser_cls, ctx, data, instance=None, partial=False, **save_kwargs):
    ser = ser_cls(instance, data=data, partial=partial, context={"request": ctx.req})
    if not ser.is_valid():
        raise ToolError(f"Validation failed: {json.dumps(ser.errors, default=str)}")
    if instance is None:
        save_kwargs.setdefault("user", ctx.user)
    return ser.save(**save_kwargs)


def _get(model, ctx, obj_id, label):
    try:
        return model.objects.get(user=ctx.user, id=int(obj_id))
    except (model.DoesNotExist, ValueError, TypeError):
        raise ToolError(f"{label} {obj_id} not found")


def _fmt_dt(dt):
    return timezone.localtime(dt).strftime("%Y-%m-%d %H:%M") if dt else None


def task_brief(t):
    return {"id": t.id, "title": t.title, "status": t.status, "priority": t.priority, "deadline": _fmt_dt(t.deadline),
            "project": t.project.title if t.project else None, "goal": t.goal.title if t.goal else None,
            "overdue": t.is_overdue, "estimated_minutes": t.estimated_minutes, "recurrence": t.recurrence,
            "subtasks": [{"title": s.title, "done": s.completed} for s in t.subtasks.all()]}


def _snapshot(obj, fields):
    d = model_to_dict(obj, fields=fields)
    return json.loads(json.dumps(d, default=str))


def _resolve_category(ctx, name, kind="task"):
    if not name:
        return None
    cat, _ = pm.Category.objects.get_or_create(user=ctx.user, name=name.strip()[:80], kind=kind)
    return cat.id


def _record_created(ctx, kind, obj_id):
    if ctx.job:
        ids = ctx.job.created_objects.get(kind, [])
        ids.append(obj_id)
        ctx.job.created_objects[kind] = ids
        am.AIAgentJob.objects.filter(id=ctx.job.id).update(created_objects=ctx.job.created_objects)


def md_to_html(md: str) -> str:
    """Small markdown→HTML conversion for notes Raichu writes (headings, lists, bold/italic, code, paragraphs)."""
    from html import escape
    lines, out, in_ul, in_ol, in_code = (md or "").splitlines(), [], False, False, False

    def inline(s):
        s = escape(s)
        s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
        s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
        s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", s)
        s = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r'<a href="\2">\1</a>', s)
        return s

    def close_lists():
        nonlocal in_ul, in_ol
        if in_ul:
            out.append("</ul>"); in_ul = False
        if in_ol:
            out.append("</ol>"); in_ol = False

    for line in lines:
        if line.strip().startswith("```"):
            close_lists()
            out.append("</code></pre>" if in_code else "<pre><code>")
            in_code = not in_code
            continue
        if in_code:
            out.append(escape(line) + "\n"); continue
        m_h = re.match(r"^(#{1,4})\s+(.*)", line)
        m_ul = re.match(r"^\s*[-*]\s+(?:\[( |x)\]\s+)?(.*)", line)
        m_ol = re.match(r"^\s*\d+[.)]\s+(.*)", line)
        if m_h:
            close_lists(); lvl = min(len(m_h.group(1)) + 1, 4) if len(m_h.group(1)) == 1 else len(m_h.group(1))
            out.append(f"<h{lvl}>{inline(m_h.group(2))}</h{lvl}>")
        elif m_ul:
            if in_ol:
                out.append("</ol>"); in_ol = False
            if not in_ul:
                out.append("<ul>"); in_ul = True
            box = "☑ " if m_ul.group(1) == "x" else ("☐ " if m_ul.group(1) == " " else "")
            out.append(f"<li>{box}{inline(m_ul.group(2))}</li>")
        elif m_ol:
            if in_ul:
                out.append("</ul>"); in_ul = False
            if not in_ol:
                out.append("<ol>"); in_ol = True
            out.append(f"<li>{inline(m_ol.group(1))}</li>")
        elif not line.strip():
            close_lists()
        else:
            close_lists(); out.append(f"<p>{inline(line)}</p>")
    close_lists()
    if in_code:
        out.append("</code></pre>")
    return "".join(out)


# ================= Overview & schedule =================
@tool("get_overview", "Get the user's current life overview: task counts, today's productivity score, overdue items, upcoming deadlines, habits, goals, active projects and study time. Call this first when asked about status, priorities or 'what should I do'.", {})
def get_overview(ctx):
    d = services.dashboard(ctx.user)
    return json.loads(json.dumps({k: d[k] for k in ["today", "counts", "deadlines", "study", "habits", "goals", "projects", "suggestions"]}, default=str))


@tool("get_daily_schedule", "Get everything scheduled on a date: events (incl. recurring), study sessions, exams, assignment and task deadlines, plus free time slots.", {"date": D, "slot_minutes": {**I, "description": "Length of free slots to suggest (default 60)"}})
def get_daily_schedule(ctx, date=None, slot_minutes=60):
    day = parse_date(date or "") or services.local_today()
    start, end = services.day_bounds(day)
    items = []
    for e in pm.CalendarEvent.objects.filter(user=ctx.user, start__lt=end, end__gte=start):
        items.append({"type": "event", "id": e.id, "title": e.title, "start": _fmt_dt(e.start), "end": _fmt_dt(e.end), "important": e.important, "location": e.location})
    for o in services.expand_recurring(ctx.user, start, end):
        items.append({"type": "event", "id": o["id"], "title": o["title"], "start": _fmt_dt(o["start"]), "end": _fmt_dt(o["end"]), "recurring": True})
    for s in pm.StudySession.objects.filter(user=ctx.user, scheduled_start__gte=start, scheduled_start__lt=end).select_related("subject"):
        items.append({"type": "study", "id": s.id, "title": s.title or (s.subject.name if s.subject else "Study"), "start": _fmt_dt(s.scheduled_start), "minutes": s.planned_minutes, "status": s.status})
    for x in pm.Exam.objects.filter(user=ctx.user, date__gte=start, date__lt=end):
        items.append({"type": "exam", "id": x.id, "title": x.title, "start": _fmt_dt(x.date)})
    tasks = pm.Task.objects.filter(user=ctx.user, deadline__gte=start, deadline__lt=end).exclude(status="cancelled").select_related("project", "goal").prefetch_related("subtasks")
    items.sort(key=lambda i: i["start"] or "")
    return {"date": day.isoformat(), "schedule": items, "tasks_due": [task_brief(t) for t in tasks],
            "free_slots": [{"start": _fmt_dt(s["start"]), "end": _fmt_dt(s["end"])} for s in services.suggest_free_slots(ctx.user, day, int(slot_minutes or 60), limit=8)]}


@tool("get_productivity_report", "Compute a productivity report from stored data for the last N days (task completion, on-time rate, study minutes, habit consistency, goals, time allocation). Use for weekly/monthly reports.", {"days": {**I, "description": "7–365, default 7"}})
def get_productivity_report(ctx, days=7):
    a = services.analytics(ctx.user, days or 7)
    keep = {k: a[k] for k in ["range", "summary", "definitions", "by_priority", "by_category", "study_by_subject", "time_allocation", "projects", "goals"]}
    keep["habits"] = [{k: h[k] for k in ("name", "current_streak", "completion_rate_30d", "done_today")} for h in a["habits"]]
    keep["daily"] = [{k: d[k] for k in ("date", "score", "tasks_completed", "study_minutes")} for d in a["daily"][-14:]]
    return json.loads(json.dumps(keep, default=str))


# ================= Tasks =================
@tool("search_tasks", "Search/list the user's tasks with filters. Returns id, title, status, priority, deadline, project, subtasks.", {
    "query": {**S, "description": "Text to search in title/description/tags"},
    "status": {"type": "string", "enum": ["pending", "in_progress", "completed", "cancelled", "open"]},
    "priority": PRIORITY,
    "view": {"type": "string", "enum": ["overdue", "today", "upcoming", "all"]},
    "due_before": DT, "due_after": DT,
    "project_id": I, "goal_id": I,
    "limit": {**I, "description": "Default 30, max 100"},
})
def search_tasks(ctx, query=None, status=None, priority=None, view=None, due_before=None, due_after=None, project_id=None, goal_id=None, limit=30):
    from django.db.models import Q
    qs = pm.Task.objects.filter(user=ctx.user).select_related("project", "goal").prefetch_related("subtasks")
    now = timezone.now()
    if query:
        qs = qs.filter(Q(title__icontains=query) | Q(description__icontains=query) | Q(tags__name__icontains=query))
    if status == "open":
        qs = qs.filter(status__in=["pending", "in_progress"])
    elif status:
        qs = qs.filter(status=status)
    if priority:
        qs = qs.filter(priority=priority)
    if view == "overdue":
        qs = qs.filter(status__in=["pending", "in_progress"], deadline__lt=now)
    elif view == "today":
        s, e = services.day_bounds(services.local_today()); qs = qs.filter(deadline__gte=s, deadline__lt=e)
    elif view == "upcoming":
        qs = qs.filter(status__in=["pending", "in_progress"], deadline__gte=now)
    if due_before:
        qs = qs.filter(deadline__lt=_parse_dt(due_before))
    if due_after:
        qs = qs.filter(deadline__gte=_parse_dt(due_after))
    if project_id:
        qs = qs.filter(project_id=project_id)
    if goal_id:
        qs = qs.filter(goal_id=goal_id)
    qs = qs.distinct().order_by("deadline", "-priority")
    total = qs.count()
    return {"total": total, "tasks": [task_brief(t) for t in qs[: min(int(limit or 30), 100)]]}


def _parse_dt(v):
    dt = parse_datetime(v) if isinstance(v, str) else None
    if not dt:
        d = parse_date(v) if isinstance(v, str) else None
        if not d:
            raise ToolError(f"Invalid date/datetime: {v}")
        dt, _ = services.day_bounds(d)
        return dt
    return timezone.make_aware(dt) if timezone.is_naive(dt) else dt


TASK_FIELDS = {
    "title": S, "description": S, "priority": PRIORITY,
    "status": {"type": "string", "enum": ["pending", "in_progress", "completed", "cancelled"]},
    "start_date": DT, "deadline": DT, "reminder_at": DT,
    "estimated_minutes": I, "actual_minutes": I,
    "project_id": I, "goal_id": I,
    "category": {**S, "description": "Category name (created if missing)"},
    "tags": {"type": "array", "items": S},
    "subtasks": {"type": "array", "items": S, "description": "Subtask titles (replaces existing subtasks on update)"},
    "recurrence": {"type": "string", "enum": ["none", "daily", "weekdays", "weekly", "monthly"]},
}


def _task_payload(ctx, kw):
    data = {k: v for k, v in kw.items() if k in ("title", "description", "priority", "status", "start_date", "deadline", "reminder_at", "estimated_minutes", "actual_minutes", "recurrence") and v is not None}
    if "project_id" in kw:
        data["project"] = kw["project_id"]
    if "goal_id" in kw:
        data["goal"] = kw["goal_id"]
    if kw.get("category"):
        data["category"] = _resolve_category(ctx, kw["category"])
    if kw.get("tags") is not None:
        data["tag_names"] = kw["tags"]
    if kw.get("subtasks") is not None:
        data["subtasks"] = [{"title": s[:255], "order": i} for i, s in enumerate(kw["subtasks"])]
    return data


@tool("create_task", "Create a task. Use the user's local time for dates. Set reminder_at to create a reminder notification.", TASK_FIELDS, required=["title"])
def create_task(ctx, **kw):
    task = _validated_save(ps.TaskSerializer, ctx, _task_payload(ctx, kw), created_by_ai=True)
    services.log_activity(ctx.user, "created", "task", f"Raichu created task “{task.title}”", task.id, actor="aria")
    _record_created(ctx, "task", task.id)
    return {"created": task_brief(task), "_undo": {"model": "task", "id": task.id, "created": True}}


@tool("create_tasks_bulk", "Create many tasks at once (e.g. from a plan or roadmap). Each item has the same fields as create_task.", {
    "tasks": {"type": "array", "items": {"type": "object", "properties": TASK_FIELDS, "required": ["title"]}, "maxItems": 60},
}, required=["tasks"])
def create_tasks_bulk(ctx, tasks):
    created = []
    with transaction.atomic():
        for item in tasks:
            t = _validated_save(ps.TaskSerializer, ctx, _task_payload(ctx, item), created_by_ai=True)
            created.append(t)
            _record_created(ctx, "task", t.id)
    services.log_activity(ctx.user, "created", "task", f"Raichu created {len(created)} tasks", actor="aria")
    return {"created_count": len(created), "tasks": [{"id": t.id, "title": t.title, "deadline": _fmt_dt(t.deadline)} for t in created],
            "_undo": {"model": "task", "ids": [t.id for t in created], "created": True}}


UPDATE_TASK_PROPS = {"task_id": I, **TASK_FIELDS}


@tool("update_task", "Update fields of an existing task (only fields you pass change). Revertible from Action History.", UPDATE_TASK_PROPS, required=["task_id"])
def update_task(ctx, task_id, **kw):
    task = _get(pm.Task, ctx, task_id, "Task")
    before = _snapshot(task, ["title", "description", "priority", "status", "start_date", "deadline", "reminder_at", "estimated_minutes", "actual_minutes", "project", "goal", "category", "recurrence"])
    was = task.status
    task = _validated_save(ps.TaskSerializer, ctx, _task_payload(ctx, kw), instance=task, partial=True)
    if was != "completed" and task.status == "completed":
        services.spawn_next_recurrence(task)
    services.log_activity(ctx.user, "updated", "task", f"Raichu updated task “{task.title}”", task.id, actor="aria")
    return {"updated": task_brief(task), "_undo": {"model": "task", "id": task.id, "before": before}}


@tool("complete_task", "Mark a task as completed.", {"task_id": I, "actual_minutes": I}, required=["task_id"])
def complete_task(ctx, task_id, actual_minutes=None):
    task = _get(pm.Task, ctx, task_id, "Task")
    before = _snapshot(task, ["status", "actual_minutes"])
    data = {"status": "completed"}
    if actual_minutes:
        data["actual_minutes"] = actual_minutes
    task = _validated_save(ps.TaskSerializer, ctx, data, instance=task, partial=True)
    nxt = services.spawn_next_recurrence(task)
    services.log_activity(ctx.user, "completed", "task", f"Raichu completed task “{task.title}”", task.id, actor="aria")
    return {"completed": task_brief(task), "next_occurrence_id": nxt.id if nxt else None, "_undo": {"model": "task", "id": task.id, "before": before}}


@tool("reschedule_tasks", "Move several tasks' deadlines: either shift by N days or set an exact new deadline per task. Use for 'reorganize unfinished tasks to next week'. Revertible.", {
    "task_ids": {"type": "array", "items": I},
    "shift_days": {**I, "description": "Shift every listed task's deadline by this many days"},
    "new_deadlines": {"type": "array", "items": {"type": "object", "properties": {"task_id": I, "deadline": DT}, "required": ["task_id", "deadline"]}},
})
def reschedule_tasks(ctx, task_ids=None, shift_days=None, new_deadlines=None):
    changes, before = [], {}
    with transaction.atomic():
        if new_deadlines:
            for item in new_deadlines:
                t = _get(pm.Task, ctx, item["task_id"], "Task")
                before[t.id] = _snapshot(t, ["deadline", "reminder_at"])
                t.deadline = _parse_dt(item["deadline"]); t.reminder_sent = False; t.save()
                changes.append({"id": t.id, "title": t.title, "deadline": _fmt_dt(t.deadline)})
        elif task_ids and shift_days:
            for t in pm.Task.objects.filter(user=ctx.user, id__in=task_ids):
                before[t.id] = _snapshot(t, ["deadline", "reminder_at"])
                base = t.deadline or timezone.now()
                t.deadline = base + timedelta(days=int(shift_days))
                if t.reminder_at:
                    t.reminder_at += timedelta(days=int(shift_days))
                t.reminder_sent = False; t.save()
                changes.append({"id": t.id, "title": t.title, "deadline": _fmt_dt(t.deadline)})
        else:
            raise ToolError("Provide new_deadlines, or task_ids with shift_days")
    services.log_activity(ctx.user, "rescheduled", "task", f"Raichu rescheduled {len(changes)} task(s)", actor="aria")
    return {"rescheduled": changes, "_undo": {"model": "task", "bulk_before": before}}


@tool("delete_task", "Permanently delete a task. Requires user approval.", {"task_id": I, "reason": S}, required=["task_id"], level=2,
      summarize=lambda i, u: f"Delete task “{_title_of(pm.Task, u, i.get('task_id'))}”")
def delete_task(ctx, task_id, reason=None):
    task = _get(pm.Task, ctx, task_id, "Task")
    title = task.title
    task.delete()
    services.log_activity(ctx.user, "deleted", "task", f"Raichu deleted task “{title}” (approved)", task_id, actor="aria")
    return {"deleted": title}


def _title_of(model, user, obj_id, field="title"):
    obj = model.objects.filter(user=user, id=obj_id).first() if obj_id else None
    return getattr(obj, field, f"#{obj_id}") if obj else f"#{obj_id} (not found)"


# ================= Projects & Goals =================
MILESTONES = {"type": "array", "items": {"type": "object", "properties": {"title": S, "due_date": D}, "required": ["title"]}}


@tool("list_projects", "List projects with progress and open task counts.", {"status": {"type": "string", "enum": ["planning", "active", "on_hold", "completed", "archived"]}})
def list_projects(ctx, status=None):
    qs = pm.Project.objects.filter(user=ctx.user)
    if status:
        qs = qs.filter(status=status)
    return {"projects": [{"id": p.id, "title": p.title, "status": p.status, "progress": p.progress, "deadline": str(p.deadline or ""),
                          "open_tasks": p.tasks.filter(status__in=["pending", "in_progress"]).count(),
                          "milestones": [{"title": m.title, "due": str(m.due_date or ""), "done": m.completed} for m in p.milestones.all()]} for p in qs]}


@tool("create_project", "Create a project, optionally with milestones. Then use create_tasks_bulk with project_id to add its tasks.", {
    "title": S, "description": S, "start_date": D, "deadline": D, "status": {"type": "string", "enum": ["planning", "active"]},
    "category": S, "milestones": MILESTONES, "color": S,
}, required=["title"])
def create_project(ctx, **kw):
    data = {k: kw[k] for k in ("title", "description", "start_date", "deadline", "status", "color") if kw.get(k)}
    if kw.get("category"):
        data["category"] = _resolve_category(ctx, kw["category"], "project")
    data["milestones"] = [{"title": m["title"], "due_date": m.get("due_date"), "completed": False} for m in (kw.get("milestones") or [])]
    p = _validated_save(ps.ProjectSerializer, ctx, data)
    services.log_activity(ctx.user, "created", "project", f"Raichu created project “{p.title}”", p.id, actor="aria")
    _record_created(ctx, "project", p.id)
    return {"created": {"id": p.id, "title": p.title, "milestones": [m.title for m in p.milestones.all()]}, "_undo": {"model": "project", "id": p.id, "created": True}}


@tool("update_project", "Update a project's fields (status, deadline, description, notes).", {
    "project_id": I, "title": S, "description": S, "status": {"type": "string", "enum": ["planning", "active", "on_hold", "completed", "archived"]},
    "deadline": D, "start_date": D, "notes": S,
}, required=["project_id"])
def update_project(ctx, project_id, **kw):
    p = _get(pm.Project, ctx, project_id, "Project")
    before = _snapshot(p, ["title", "description", "status", "deadline", "start_date", "notes"])
    p = _validated_save(ps.ProjectSerializer, ctx, {k: v for k, v in kw.items() if v is not None}, instance=p, partial=True)
    return {"updated": {"id": p.id, "title": p.title, "status": p.status, "progress": p.progress}, "_undo": {"model": "project", "id": p.id, "before": before}}


@tool("get_project_report", "Detailed report for one project: progress, tasks by status, overdue tasks (blockers), milestones.", {"project_id": I}, required=["project_id"])
def get_project_report(ctx, project_id):
    p = _get(pm.Project, ctx, project_id, "Project")
    tasks = p.tasks.all().prefetch_related("subtasks")
    return {"project": {"id": p.id, "title": p.title, "status": p.status, "progress": p.progress, "deadline": str(p.deadline or ""), "description": p.description},
            "milestones": [{"title": m.title, "due": str(m.due_date or ""), "done": m.completed} for m in p.milestones.all()],
            "tasks": [task_brief(t) for t in tasks]}


@tool("list_goals", "List goals with progress, milestones and target dates.", {"status": {"type": "string", "enum": ["active", "achieved", "abandoned"]}})
def list_goals(ctx, status=None):
    qs = pm.Goal.objects.filter(user=ctx.user)
    if status:
        qs = qs.filter(status=status)
    return {"goals": [{"id": g.id, "title": g.title, "kind": g.kind, "status": g.status, "progress": g.progress, "target_date": str(g.target_date or ""),
                       "milestones": [{"title": m.title, "done": m.completed} for m in g.milestones.all()], "linked_tasks": g.tasks.count()} for g in qs]}


@tool("create_goal", "Create a goal with optional milestones.", {
    "title": S, "description": S, "kind": {"type": "string", "enum": ["short_term", "long_term", "academic", "personal", "professional"]},
    "target_date": D, "milestones": MILESTONES,
}, required=["title"])
def create_goal(ctx, **kw):
    data = {k: kw[k] for k in ("title", "description", "kind", "target_date") if kw.get(k)}
    data["milestones"] = [{"title": m["title"], "due_date": m.get("due_date"), "completed": False} for m in (kw.get("milestones") or [])]
    g = _validated_save(ps.GoalSerializer, ctx, data)
    services.log_activity(ctx.user, "created", "goal", f"Raichu created goal “{g.title}”", g.id, actor="aria")
    _record_created(ctx, "goal", g.id)
    return {"created": {"id": g.id, "title": g.title}, "_undo": {"model": "goal", "id": g.id, "created": True}}


@tool("update_goal", "Update a goal (status, target date, manual progress 0-100, description).", {
    "goal_id": I, "title": S, "description": S, "status": {"type": "string", "enum": ["active", "achieved", "abandoned"]},
    "target_date": D, "manual_progress": I,
}, required=["goal_id"])
def update_goal(ctx, goal_id, **kw):
    g = _get(pm.Goal, ctx, goal_id, "Goal")
    before = _snapshot(g, ["title", "description", "status", "target_date", "manual_progress"])
    g = _validated_save(ps.GoalSerializer, ctx, {k: v for k, v in kw.items() if v is not None}, instance=g, partial=True)
    return {"updated": {"id": g.id, "title": g.title, "status": g.status, "progress": g.progress}, "_undo": {"model": "goal", "id": g.id, "before": before}}


# ================= Habits =================
@tool("list_habits", "List habits with streaks and whether they are done today.", {})
def list_habits(ctx):
    return {"habits": [{"id": h.id, "name": h.name, "frequency": h.frequency, **services.habit_stats(h)} for h in pm.Habit.objects.filter(user=ctx.user, archived=False)]}


@tool("create_habit", "Create a habit. frequency: daily, weekly (times_per_week), or custom (weekdays list, 0=Mon..6=Sun).", {
    "name": S, "description": S, "frequency": {"type": "string", "enum": ["daily", "weekly", "custom"]},
    "times_per_week": I, "weekdays": {"type": "array", "items": I}, "reminder_time": {**S, "description": "HH:MM 24h"}, "goal_id": I,
}, required=["name"])
def create_habit(ctx, **kw):
    data = {k: v for k, v in kw.items() if v is not None and k != "goal_id"}
    if kw.get("goal_id"):
        data["goal"] = kw["goal_id"]
    h = _validated_save(ps.HabitSerializer, ctx, data)
    services.log_activity(ctx.user, "created", "habit", f"Raichu created habit “{h.name}”", h.id, actor="aria")
    _record_created(ctx, "habit", h.id)
    return {"created": {"id": h.id, "name": h.name}, "_undo": {"model": "habit", "id": h.id, "created": True}}


@tool("check_in_habit", "Mark a habit as done for a date (default today).", {"habit_id": I, "date": D}, required=["habit_id"])
def check_in_habit(ctx, habit_id, date=None):
    h = _get(pm.Habit, ctx, habit_id, "Habit")
    day = parse_date(date or "") or services.local_today()
    if day > services.local_today():
        raise ToolError("Cannot check in for a future date")
    pm.HabitLog.objects.get_or_create(habit=h, date=day, defaults={"completed": True})
    return {"habit": h.name, "date": day.isoformat(), "stats": services.habit_stats(h)}


# ================= Study =================
@tool("list_academics", "Academic overview: subjects (with study minutes), open assignments, upcoming exams, planned study sessions.", {})
def list_academics(ctx):
    now = timezone.now()
    subs = pm.Subject.objects.filter(user=ctx.user, archived=False)
    return {
        "subjects": [{"id": s.id, "name": s.name, "code": s.code, "semester": s.semester, **ps.SubjectSerializer().get_stats(s)} for s in subs],
        "assignments": [{"id": a.id, "title": a.title, "subject": a.subject.name if a.subject else None, "due": _fmt_dt(a.due_at), "status": a.status, "priority": a.priority}
                        for a in pm.Assignment.objects.filter(user=ctx.user).exclude(status__in=["submitted", "graded"]).select_related("subject")],
        "exams": [{"id": e.id, "title": e.title, "type": e.exam_type, "subject": e.subject.name if e.subject else None, "date": _fmt_dt(e.date), "preparation": e.preparation, "syllabus": e.syllabus[:500]}
                  for e in pm.Exam.objects.filter(user=ctx.user, date__gte=now).select_related("subject")],
        "planned_sessions": [{"id": s.id, "title": s.title, "subject": s.subject.name if s.subject else None, "start": _fmt_dt(s.scheduled_start), "minutes": s.planned_minutes}
                             for s in pm.StudySession.objects.filter(user=ctx.user, status="planned", scheduled_start__gte=now).select_related("subject")[:30]],
    }


def _subject_id(ctx, subject_id=None, subject_name=None):
    if subject_id:
        return _get(pm.Subject, ctx, subject_id, "Subject").id
    if subject_name:
        s = pm.Subject.objects.filter(user=ctx.user, name__iexact=subject_name.strip()).first() or pm.Subject.objects.filter(user=ctx.user, code__iexact=subject_name.strip()).first()
        if not s:
            s = pm.Subject.objects.create(user=ctx.user, name=subject_name.strip()[:150])
        return s.id
    return None


@tool("create_subject", "Create an academic subject/course.", {"name": S, "code": S, "instructor": S, "semester": S, "description": S, "weekly_target_minutes": I, "color": S}, required=["name"])
def create_subject(ctx, **kw):
    s = _validated_save(ps.SubjectSerializer, ctx, {k: v for k, v in kw.items() if v is not None})
    _record_created(ctx, "subject", s.id)
    return {"created": {"id": s.id, "name": s.name}, "_undo": {"model": "subject", "id": s.id, "created": True}}


@tool("create_study_sessions", "Schedule one or more planned study sessions (a study plan). Check get_daily_schedule for free time first.", {
    "sessions": {"type": "array", "maxItems": 80, "items": {"type": "object", "properties": {
        "subject_id": I, "subject_name": S, "title": S, "target": {**S, "description": "What to cover"},
        "scheduled_start": DT, "planned_minutes": I}, "required": ["scheduled_start"]}},
}, required=["sessions"])
def create_study_sessions(ctx, sessions):
    out = []
    with transaction.atomic():
        for s in sessions:
            data = {"title": s.get("title", "")[:200], "target": s.get("target", "")[:255], "scheduled_start": s["scheduled_start"],
                    "planned_minutes": s.get("planned_minutes") or 60, "status": "planned",
                    "subject": _subject_id(ctx, s.get("subject_id"), s.get("subject_name"))}
            obj = _validated_save(ps.StudySessionSerializer, ctx, data)
            _record_created(ctx, "study_session", obj.id)
            out.append({"id": obj.id, "title": obj.title, "start": _fmt_dt(obj.scheduled_start), "minutes": obj.planned_minutes})
    return {"created_count": len(out), "sessions": out, "_undo": {"model": "study_session", "ids": [o["id"] for o in out], "created": True}}


@tool("create_assignment", "Track an assignment.", {"title": S, "subject_id": I, "subject_name": S, "due_at": DT, "description": S, "priority": PRIORITY}, required=["title"])
def create_assignment(ctx, **kw):
    data = {k: kw[k] for k in ("title", "due_at", "description", "priority") if kw.get(k)}
    data["subject"] = _subject_id(ctx, kw.get("subject_id"), kw.get("subject_name"))
    a = _validated_save(ps.AssignmentSerializer, ctx, data)
    _record_created(ctx, "assignment", a.id)
    return {"created": {"id": a.id, "title": a.title, "due": _fmt_dt(a.due_at)}, "_undo": {"model": "assignment", "id": a.id, "created": True}}


@tool("create_exam", "Track an exam.", {"title": S, "subject_id": I, "subject_name": S, "date": DT, "exam_type": S, "location": S, "syllabus": S}, required=["title", "date"])
def create_exam(ctx, **kw):
    data = {k: kw[k] for k in ("title", "date", "exam_type", "location", "syllabus") if kw.get(k)}
    data["subject"] = _subject_id(ctx, kw.get("subject_id"), kw.get("subject_name"))
    e = _validated_save(ps.ExamSerializer, ctx, data)
    _record_created(ctx, "exam", e.id)
    return {"created": {"id": e.id, "title": e.title, "date": _fmt_dt(e.date)}, "_undo": {"model": "exam", "id": e.id, "created": True}}


# ================= Calendar =================
@tool("list_events", "List calendar events between two datetimes (recurring occurrences included).", {"start": DT, "end": DT}, required=["start", "end"])
def list_events(ctx, start, end):
    s, e = _parse_dt(start), _parse_dt(end)
    items = [{"id": x.id, "title": x.title, "start": _fmt_dt(x.start), "end": _fmt_dt(x.end), "important": x.important, "recurrence": x.recurrence, "location": x.location}
             for x in pm.CalendarEvent.objects.filter(user=ctx.user, start__lt=e, end__gte=s)]
    items += [{"id": o["id"], "title": o["title"], "start": _fmt_dt(o["start"]), "end": _fmt_dt(o["end"]), "recurring_occurrence": True} for o in services.expand_recurring(ctx.user, s, e)]
    return {"events": sorted(items, key=lambda i: i["start"])}


@tool("find_free_slots", "Suggest free time slots on a date that don't collide with events, study sessions or exams.", {"date": D, "duration_minutes": I}, required=["date"])
def find_free_slots(ctx, date, duration_minutes=60):
    day = parse_date(date)
    if not day:
        raise ToolError("Invalid date")
    return {"date": date, "slots": [{"start": _fmt_dt(s["start"]), "end": _fmt_dt(s["end"])} for s in services.suggest_free_slots(ctx.user, day, int(duration_minutes or 60), limit=10)]}


EVENT_FIELDS = {"title": S, "description": S, "start": DT, "end": DT, "all_day": B, "location": S,
                "kind": {"type": "string", "enum": ["event", "appointment", "class", "other"]},
                "recurrence": {"type": "string", "enum": ["none", "daily", "weekly", "monthly"]}, "recurrence_until": D,
                "reminder_minutes": I, "important": B}


@tool("create_calendar_event", "Create a calendar event. If it overlaps existing commitments it is NOT created; conflicts and free alternative slots are returned instead — ask the user, then retry with allow_conflict=true only if they agree.", {**EVENT_FIELDS, "allow_conflict": B}, required=["title", "start", "end"])
def create_calendar_event(ctx, allow_conflict=False, **kw):
    start, end = _parse_dt(kw["start"]), _parse_dt(kw["end"])
    conflicts = services.find_conflicts(ctx.user, start, end) if not kw.get("all_day") else []
    if conflicts and not allow_conflict:
        slots = services.suggest_free_slots(ctx.user, timezone.localtime(start).date(), int((end - start).total_seconds() // 60) or 60)
        return {"created": False, "conflicts": [{"title": c["title"], "start": _fmt_dt(c["start"]), "end": _fmt_dt(c["end"]), "type": c["type"]} for c in conflicts],
                "alternative_slots": [{"start": _fmt_dt(s["start"]), "end": _fmt_dt(s["end"])} for s in slots]}
    ev = _validated_save(ps.CalendarEventSerializer, ctx, {k: v for k, v in kw.items() if v is not None})
    services.log_activity(ctx.user, "created", "event", f"Raichu created event “{ev.title}”", ev.id, actor="aria")
    _record_created(ctx, "event", ev.id)
    return {"created": {"id": ev.id, "title": ev.title, "start": _fmt_dt(ev.start), "end": _fmt_dt(ev.end)}, "_undo": {"model": "event", "id": ev.id, "created": True}}


@tool("update_calendar_event", "Change an existing calendar event (moving or editing a commitment). Requires user approval.", {"event_id": I, **EVENT_FIELDS}, required=["event_id"], level=2,
      summarize=lambda i, u: f"Change event “{_title_of(pm.CalendarEvent, u, i.get('event_id'))}”: " + ", ".join(f"{k}={v}" for k, v in i.items() if k != "event_id"))
def update_calendar_event(ctx, event_id, **kw):
    ev = _get(pm.CalendarEvent, ctx, event_id, "Event")
    before = _snapshot(ev, ["title", "description", "start", "end", "all_day", "location", "kind", "recurrence", "recurrence_until", "reminder_minutes", "important"])
    ev = _validated_save(ps.CalendarEventSerializer, ctx, {k: v for k, v in kw.items() if v is not None}, instance=ev, partial=True)
    ev.reminder_sent = False; ev.save(update_fields=["reminder_sent"])
    return {"updated": {"id": ev.id, "title": ev.title, "start": _fmt_dt(ev.start), "end": _fmt_dt(ev.end)}, "_undo": {"model": "event", "id": ev.id, "before": before}}


@tool("delete_calendar_event", "Permanently delete a calendar event. Requires user approval.", {"event_id": I}, required=["event_id"], level=2,
      summarize=lambda i, u: f"Delete event “{_title_of(pm.CalendarEvent, u, i.get('event_id'))}”")
def delete_calendar_event(ctx, event_id):
    ev = _get(pm.CalendarEvent, ctx, event_id, "Event")
    title = ev.title
    ev.delete()
    return {"deleted": title}


@tool("create_reminder", "Create a reminder (stored as a task with a reminder notification). For repeating reminders like 'every day at 10 PM' set recurrence.", {
    "title": S, "remind_at": DT, "recurrence": {"type": "string", "enum": ["none", "daily", "weekdays", "weekly", "monthly"]}, "note": S,
}, required=["title", "remind_at"])
def create_reminder(ctx, title, remind_at, recurrence="none", note=""):
    when = _parse_dt(remind_at)
    if when < timezone.now() and recurrence == "none":
        raise ToolError("remind_at is in the past")
    while when < timezone.now():  # first future occurrence
        when += timedelta(days=1 if recurrence in ("daily", "weekdays") else 7 if recurrence == "weekly" else 30)
    data = {"title": title, "description": note, "deadline": when.isoformat(), "reminder_at": when.isoformat(), "recurrence": recurrence or "none", "priority": "medium"}
    cat = _resolve_category(ctx, "Reminders")
    data["category"] = cat
    t = _validated_save(ps.TaskSerializer, ctx, data, created_by_ai=True)
    _record_created(ctx, "task", t.id)
    return {"created": {"id": t.id, "title": t.title, "remind_at": _fmt_dt(t.reminder_at), "recurrence": t.recurrence}, "_undo": {"model": "task", "id": t.id, "created": True}}


# ================= Notes & journal =================
@tool("search_notes", "Search the user's notes by text. Returns id, title, snippet, tags.", {"query": S, "limit": I}, required=["query"])
def search_notes(ctx, query, limit=10):
    from django.db.models import Q
    from django.utils.html import strip_tags
    qs = pm.Note.objects.filter(user=ctx.user).filter(Q(title__icontains=query) | Q(content__icontains=query) | Q(tags__name__icontains=query)).distinct()[: min(int(limit or 10), 30)]
    return {"notes": [{"id": n.id, "title": n.title, "snippet": strip_tags(n.content)[:300], "tags": [t.name for t in n.tags.all()], "updated": _fmt_dt(n.updated_at)} for n in qs]}


@tool("get_note", "Read the full text of a note.", {"note_id": I}, required=["note_id"])
def get_note(ctx, note_id):
    from django.utils.html import strip_tags
    n = _get(pm.Note, ctx, note_id, "Note")
    return {"id": n.id, "title": n.title, "content": strip_tags(n.content)[:20000], "tags": [t.name for t in n.tags.all()],
            "attachments": [{"id": a.id, "name": a.original_name} for a in n.attachments.all()]}


@tool("create_note", "Save a note (content in Markdown). Use to save generated documents, study materials, plans, meeting notes or research reports.", {
    "title": S, "content_markdown": S, "tags": {"type": "array", "items": S}, "category": S, "project_id": I, "subject_id": I, "favorite": B,
}, required=["title", "content_markdown"])
def create_note(ctx, title, content_markdown, tags=None, category=None, project_id=None, subject_id=None, favorite=False):
    data = {"title": title[:255], "content": md_to_html(content_markdown), "tag_names": tags or [], "favorite": bool(favorite)}
    if category:
        data["category"] = _resolve_category(ctx, category, "note")
    if project_id:
        data["project"] = project_id
    if subject_id:
        data["subject"] = subject_id
    n = _validated_save(ps.NoteSerializer, ctx, data, created_by_ai=True)
    services.log_activity(ctx.user, "created", "note", f"Raichu created note “{n.title}”", n.id, actor="aria")
    _record_created(ctx, "note", n.id)
    return {"created": {"id": n.id, "title": n.title}, "_undo": {"model": "note", "id": n.id, "created": True}}


@tool("update_note", "Replace a note's title/content or append Markdown to it. Revertible.", {"note_id": I, "title": S, "content_markdown": S, "append_markdown": S, "tags": {"type": "array", "items": S}}, required=["note_id"])
def update_note(ctx, note_id, title=None, content_markdown=None, append_markdown=None, tags=None):
    n = _get(pm.Note, ctx, note_id, "Note")
    before = _snapshot(n, ["title", "content"])
    data = {}
    if title:
        data["title"] = title
    if content_markdown is not None:
        data["content"] = md_to_html(content_markdown)
    elif append_markdown:
        data["content"] = n.content + md_to_html(append_markdown)
    if tags is not None:
        data["tag_names"] = tags
    n = _validated_save(ps.NoteSerializer, ctx, data, instance=n, partial=True)
    return {"updated": {"id": n.id, "title": n.title}, "_undo": {"model": "note", "id": n.id, "before": before}}


@tool("delete_note", "Permanently delete a note. Requires user approval.", {"note_id": I}, required=["note_id"], level=2,
      summarize=lambda i, u: f"Delete note “{_title_of(pm.Note, u, i.get('note_id'))}”")
def delete_note(ctx, note_id):
    n = _get(pm.Note, ctx, note_id, "Note")
    title = n.title
    n.delete()
    return {"deleted": title}


@tool("read_journal", "Read the user's recent journal entries and moods (only when the user asks about their journal or reflection).", {"days": I})
def read_journal(ctx, days=7):
    since = services.local_today() - timedelta(days=int(days or 7))
    return {"entries": [{"date": e.date.isoformat(), "title": e.title, "mood": e.mood, "content": e.content[:1500], "wins": e.wins, "improvements": e.improvements}
                        for e in pm.JournalEntry.objects.filter(user=ctx.user, date__gte=since)]}


@tool("read_attachment", "Read the extracted text of an uploaded document (PDF, DOCX, TXT, MD, CSV, PPTX, XLSX) for summarising or answering questions.", {"attachment_id": I, "max_chars": I}, required=["attachment_id"])
def read_attachment(ctx, attachment_id, max_chars=40000):
    a = _get(pm.Attachment, ctx, attachment_id, "Attachment")
    if not a.extracted_text:
        raise ToolError(f"No text could be extracted from {a.original_name}")
    return {"name": a.original_name, "chars": len(a.extracted_text), "text": a.extracted_text[: min(int(max_chars or 40000), 120000)]}


# ================= Memory =================
@tool("save_memory", "Remember a durable fact about the user (preferences, long-term objectives, active projects, academic context, routines, schedules, plans). Only for information that will matter in future conversations. If the user explicitly asked you to remember it, set user_requested=true; otherwise it is saved as a suggestion the user must approve.", {
    "content": S, "category": {"type": "string", "enum": [c for c, _ in am.UserMemory.Category.choices]}, "user_requested": B,
}, required=["content", "category"])
def save_memory(ctx, content, category="other", user_requested=False):
    if not ctx.user.settings.memory_enabled:
        raise ToolError("Memory is disabled by the user in Settings; nothing was saved.")
    mem = am.UserMemory.objects.create(user=ctx.user, content=content[:1000], category=category, source="aria",
                                       status="approved" if user_requested else "suggested")
    return {"saved": mem.content, "status": mem.status, "note": "Pending user approval in Settings → Memory" if mem.status == "suggested" else "Saved",
            "_undo": {"model": "memory", "id": mem.id, "created": True}}


@tool("list_memories", "List what Raichu remembers about the user.", {})
def list_memories(ctx):
    return {"enabled": ctx.user.settings.memory_enabled,
            "memories": [{"id": m.id, "content": m.content, "category": m.category, "status": m.status} for m in am.UserMemory.objects.filter(user=ctx.user)]}


@tool("forget_memory", "Delete a stored memory. Requires user approval unless deleting a suggestion.", {"memory_id": I}, required=["memory_id"], level=2,
      summarize=lambda i, u: f"Forget memory: “{(am.UserMemory.objects.filter(user=u, id=i.get('memory_id')).values_list('content', flat=True).first() or '?')[:120]}”")
def forget_memory(ctx, memory_id):
    m = am.UserMemory.objects.filter(user=ctx.user, id=memory_id).first()
    if not m:
        raise ToolError("Memory not found")
    content = m.content
    m.delete()
    return {"forgotten": content}


# ================= Agent mode =================
@tool("start_agent_job", "Hand a large multi-step objective to Agent Mode (e.g. 'a 30-day plan to learn Python and track my progress'). Agent Mode plans milestones, creates tasks/schedule, and tracks progress in the background. The plan is shown to the user for approval before execution.", {
    "objective": S, "track_progress": B,
}, required=["objective"])
def start_agent_job(ctx, objective, track_progress=True):
    from .agent import create_job
    job = create_job(ctx.user, objective, track_progress=track_progress, conversation=ctx.conversation)
    return {"job_id": job.id, "status": job.status, "link": f"/agent/{job.id}", "note": "The plan is being generated; the user can review and approve it in Agent Mode."}


# ================= External =================
@tool("web_search", "Search the web for current information. Returns results with title, url and content. Cite the URLs you use.", {"query": S, "max_results": I}, required=["query"])
def web_search(ctx, query, max_results=5):
    from .integrations import web_search as ws
    return ws(query, int(max_results or 5))


@tool("google_calendar_sync", "Import upcoming events from the user's connected Google Calendar into LIFE OS (read-only import).", {"days": I})
def google_calendar_sync(ctx, days=30):
    from .integrations import google_calendar_import
    return google_calendar_import(ctx.user, int(days or 30))


@tool("gmail_search", "Search the user's connected Gmail (read-only). Returns sender, subject, date, snippet.", {"query": S, "max_results": I}, required=["query"])
def gmail_search(ctx, query, max_results=10):
    from .integrations import gmail_search as gs
    return gs(ctx.user, query, int(max_results or 10))


@tool("send_email", "Send an email from the user's connected Gmail. ALWAYS requires user approval; show the full draft first.", {"to": S, "subject": S, "body": S, "cc": S}, required=["to", "subject", "body"], level=2,
      summarize=lambda i, u: f"Send email to {i.get('to')} — “{i.get('subject')}”")
def send_email(ctx, to, subject, body, cc=None):
    from .integrations import gmail_send
    return gmail_send(ctx.user, to, subject, body, cc)


@tool("drive_search", "Search the user's connected Google Drive files by name/content (read-only).", {"query": S, "max_results": I}, required=["query"])
def drive_search(ctx, query, max_results=10):
    from .integrations import drive_search as ds
    return ds(ctx.user, query, int(max_results or 10))


# Restricted capabilities are declared so Raichu can explain the refusal clearly.
@tool("make_payment", "Financial transactions (payments, transfers, purchases). RESTRICTED: Raichu can never perform these.", {"description": S}, level=3)
def make_payment(ctx, **kw):
    raise ToolError("Restricted")


def effective_level(user, name):
    t = REGISTRY[name]
    override = (getattr(user, "settings", None) and user.settings.ai_permission_overrides or {}).get(name)
    if t.level == 3:
        return 3
    if override in (1, 2) and override >= t.level:  # users can only make tools stricter
        return override
    return t.level


def tool_schemas(exclude=()):
    return [t.schema() for n, t in REGISTRY.items() if n not in exclude]
