"""Agent Mode: plan → (approve) → execute steps with tools → track progress over time.

Execution model
- A job advances one unit of work at a time via `advance_job(job)` (plan, run next step, or a progress check).
- `process_jobs_once()` is called by the background worker (`python manage.py run_worker`) and,
  when AGENT_INLINE_WORKER=true, by a short-lived thread started from the web process when a job is
  created / approved / resumed, so jobs run without a separate worker during local use.
- Scheduled progress checks (monitoring) only happen while `run_worker` is running; the UI shows
  worker heartbeat status so it never pretends background work continues when it doesn't.
"""
import json
import logging
import threading
from datetime import datetime, time, timedelta

from django.conf import settings
from django.db import close_old_connections, transaction
from django.utils import timezone

from planner import models as pm
from planner import services

from . import models as am
from .providers import ProviderError, ProviderNotConfigured, get_provider
from .tools import REGISTRY, Tool, ToolContext, ToolError

log = logging.getLogger(__name__)

PLANNING_TOOLS = ["get_overview", "get_daily_schedule", "search_tasks", "list_projects", "list_goals", "list_habits",
                  "list_academics", "list_events", "find_free_slots", "search_notes", "list_memories", "web_search", "submit_plan"]
LEASE = timedelta(minutes=10)


# ---------- the planning-only tool ----------
def _submit_plan(ctx, title, summary, steps):
    job = ctx.job
    if not job:
        raise ToolError("submit_plan is only available in Agent Mode")
    if not steps or len(steps) > 25:
        raise ToolError("Provide 1–25 steps")
    with transaction.atomic():
        job.steps.filter(kind="execute").delete()
        for i, s in enumerate(steps, 1):
            am.AgentExecutionStep.objects.create(job=job, order=i, title=s["title"][:255], instruction=s["instruction"])
        job.title = title[:200]
        job.plan_summary = summary
        job.save(update_fields=["title", "plan_summary"])
    return {"accepted": True, "steps": len(steps)}


REGISTRY["submit_plan"] = Tool(
    "submit_plan",
    "Agent Mode only: submit the execution plan. Each step must be a concrete instruction that can be carried out with LIFE OS tools (create project/milestones, create tasks with dates, schedule study sessions, create notes with roadmaps, set reminders…).",
    {"type": "object", "required": ["title", "summary", "steps"], "properties": {
        "title": {"type": "string", "description": "Short job title"},
        "summary": {"type": "string", "description": "Markdown overview: milestones, roadmap, how progress will be tracked, assumptions"},
        "steps": {"type": "array", "items": {"type": "object", "required": ["title", "instruction"], "properties": {
            "title": {"type": "string"}, "instruction": {"type": "string"}}}},
    }},
    _submit_plan,
)

AGENT_EXCLUDED = {"submit_plan", "start_agent_job"}


# ---------- lifecycle ----------
def create_job(user, objective, track_progress=True, conversation=None, require_plan_approval=True):
    conv = am.Conversation.objects.create(user=user, title=f"[Agent] {objective[:60]}", is_agent=True)
    job = am.AIAgentJob.objects.create(user=user, objective=objective, track_progress=track_progress, conversation=conversation,
                                       agent_conversation=conv, require_plan_approval=require_plan_approval, status="planning")
    kick(job.id)
    return job


def kick(job_id):
    """Run the job inline in a background thread (local mode). No-op when a separate worker is used."""
    if not getattr(settings, "AGENT_INLINE_WORKER", True):
        return
    if getattr(settings, "AGENT_SYNC_FOR_TESTS", False):
        _run_until_blocked(job_id)
        return
    threading.Thread(target=_thread_main, args=(job_id,), daemon=True).start()


def _thread_main(job_id):
    close_old_connections()
    try:
        _run_until_blocked(job_id)
    finally:
        close_old_connections()


def _run_until_blocked(job_id, max_units=40):
    for _ in range(max_units):
        job = _acquire(job_id)
        if not job:
            return
        try:
            progressed = advance_job(job)
        finally:
            am.AIAgentJob.objects.filter(id=job_id).update(locked_at=None)
        if not progressed:
            return


def _acquire(job_id):
    now = timezone.now()
    n = am.AIAgentJob.objects.filter(id=job_id, status__in=["planning", "running"]).filter(
        models_Q_lock(now)).update(locked_at=now)
    return am.AIAgentJob.objects.get(id=job_id) if n else None


def models_Q_lock(now):
    from django.db.models import Q
    return Q(locked_at__isnull=True) | Q(locked_at__lt=now - LEASE)


def _ctx(job):
    return ToolContext(user=job.user, conversation=job.agent_conversation, job=job)


def _notify(job, title, body=""):
    pm.Notification.objects.create(user=job.user, kind="agent", title=title[:200], body=body[:1000], link=f"/agent/{job.id}")


def advance_job(job):
    """Do one unit of work. Returns True if the job can continue immediately."""
    if job.status == "planning":
        return _plan(job)
    if job.status == "running":
        return _run_next_step(job)
    return False


def _plan(job):
    from .engine import run_to_completion
    extra = (
        "\n\nYOU ARE IN AGENT MODE — PLANNING PHASE. Analyze the user's existing commitments with read tools "
        "(overview, schedule/free slots, academics, projects, goals), then call submit_plan exactly once. "
        "Break the objective into milestones and concrete steps that create real LIFE OS items with specific dates "
        "that fit around existing commitments. Include a final step that saves a roadmap note. Do not create items now. "
        "After submit_plan, reply with one short sentence."
    )
    try:
        get_provider()
    except ProviderNotConfigured as e:
        return _fail(job, f"AI provider not configured: {e}")
    try:
        text, events = run_to_completion(job.user, job.agent_conversation, f"OBJECTIVE: {job.objective}", extra_system=extra,
                                         ctx=_ctx(job), max_rounds=10, allowed=set(PLANNING_TOOLS))
    except ProviderError as e:
        return _fail(job, str(e))
    job.refresh_from_db()
    if not job.steps.filter(kind="execute").exists():
        err = next((e["error"] for e in events if e.get("type") == "error"), "") or "Raichu did not produce a plan."
        return _fail(job, err)
    if job.require_plan_approval:
        job.status = "awaiting_plan_approval"
        job.save(update_fields=["status"])
        am.ApprovalRequest.objects.create(user=job.user, kind="plan", tool_name="agent_plan", job=job,
                                          summary=f"Approve Agent plan: {job.title} ({job.steps.count()} steps)", tool_input={"job_id": job.id})
        _notify(job, f"Agent plan ready: {job.title}", "Review and approve it to start execution.")
        return False
    job.status = "running"
    job.save(update_fields=["status"])
    return True


def _run_next_step(job):
    from .engine import run_to_completion
    step = job.steps.filter(kind="execute", status="pending").order_by("order").first()
    if not step:
        return _finish_execution(job)
    step.status, step.started_at, step.attempts = "running", timezone.now(), step.attempts + 1
    step.save()
    job.current_step = step.order
    job.save(update_fields=["current_step"])

    done = job.steps.filter(kind="execute", status="completed").order_by("order")
    previous = "\n".join(f"- Step {s.order} ({s.title}): {s.result[:600]}" for s in done) or "(none)"
    total = job.steps.filter(kind="execute").count()
    prompt = (f"Execute step {step.order}/{total}: {step.title}\nInstruction: {step.instruction}\n\n"
              f"Objective: {job.objective}\nResults of previous steps:\n{previous}\n\n"
              "Use tools to carry out this step now with concrete dates. When finished, reply with a 1–3 sentence summary of exactly what was created/changed (with ids).")
    extra = "\n\nYOU ARE IN AGENT MODE — EXECUTION PHASE. Do only this step. Do not ask the user questions; make reasonable assumptions and state them."

    first_log_id = am.AIActionLog.objects.order_by("-id").values_list("id", flat=True).first() or 0
    try:
        text, events = run_to_completion(job.user, job.agent_conversation, prompt, extra_system=extra, ctx=_ctx(job), max_rounds=10,
                                         allowed={n for n in REGISTRY if n not in AGENT_EXCLUDED})
    except ProviderError as e:
        text, events = "", [{"type": "error", "error": str(e)}]

    calls = [{"name": e["name"], "ok": e["ok"], "result": _short(e["result"])} for e in events if e.get("type") == "tool_result"]
    step.tool_calls = calls
    err = next((e["error"] for e in events if e.get("type") == "error"), None)
    step.finished_at = timezone.now()

    pending = am.ApprovalRequest.objects.filter(job=job, status="pending", id__gt=0, created_at__gte=step.started_at)
    if err:
        step.status, step.error = "failed", err
        step.save()
        job.status, job.error = "paused", f"Step {step.order} failed: {err}"
        job.save(update_fields=["status", "error"])
        _notify(job, f"Agent paused: step {step.order} failed", err)
        return False
    step.result = text
    if pending.exists():
        pending.update(step=step)
        step.status = "awaiting_approval"
        step.save()
        job.status = "awaiting_approval"
        job.save(update_fields=["status"])
        _notify(job, f"Agent needs approval: {job.title}", f"Step {step.order}: {step.title}")
        return False
    step.status = "completed"
    step.save()
    return True


def _short(result):
    s = json.dumps(result, default=str)
    return json.loads(s) if len(s) < 1500 else {"summary": s[:1500] + "…"}


def _finish_execution(job):
    job.refresh_from_db()
    if job.track_progress and job.created_objects.get("task"):
        job.status = "monitoring"
        job.next_check_at = _next_morning()
        job.save(update_fields=["status", "next_check_at"])
        _notify(job, f"Agent finished setup: {job.title}", "Your plan is in place. I'll check progress daily while the worker is running.")
        run_progress_check(job, scheduled=False)
    else:
        job.status, job.completed_at = "completed", timezone.now()
        job.save(update_fields=["status", "completed_at"])
        _notify(job, f"Agent completed: {job.title}")
    return False


def _next_morning():
    tz = timezone.get_current_timezone()
    tomorrow = timezone.localdate() + timedelta(days=1)
    return timezone.make_aware(datetime.combine(tomorrow, time(8, 0)), tz)


def _fail(job, error):
    job.status, job.error = "failed", error[:2000]
    job.save(update_fields=["status", "error"])
    _notify(job, "Agent job failed", error)
    return False


# ---------- progress tracking ----------
def progress_snapshot(job):
    ids = job.created_objects.get("task", [])
    tasks = pm.Task.objects.filter(user=job.user, id__in=ids)
    now = timezone.now()
    total = tasks.exclude(status="cancelled").count()
    done = tasks.filter(status="completed").count()
    overdue = list(tasks.filter(status__in=["pending", "in_progress"], deadline__lt=now).order_by("deadline"))
    upcoming = list(tasks.filter(status__in=["pending", "in_progress"], deadline__gte=now, deadline__lte=now + timedelta(days=3)).order_by("deadline"))
    expected = tasks.filter(deadline__lt=now).exclude(status="cancelled").count()
    study_ids = job.created_objects.get("study_session", [])
    sessions = pm.StudySession.objects.filter(user=job.user, id__in=study_ids)
    return {
        "total_tasks": total, "completed": done, "percent": round(100 * done / total) if total else 0,
        "expected_by_now": expected, "behind_by": max(0, expected - done),
        "overdue": [{"id": t.id, "title": t.title, "deadline": timezone.localtime(t.deadline).strftime("%Y-%m-%d")} for t in overdue[:10]],
        "next_3_days": [{"id": t.id, "title": t.title, "deadline": timezone.localtime(t.deadline).strftime("%Y-%m-%d %H:%M")} for t in upcoming[:10]],
        "study_sessions": {"planned": sessions.filter(status="planned").count(), "completed": sessions.filter(status="completed").count(), "skipped": sessions.filter(status="skipped").count()},
        "open_tasks": tasks.filter(status__in=["pending", "in_progress"]).count(),
    }


def run_progress_check(job, scheduled=True):
    snap = progress_snapshot(job)
    report = _deterministic_report(job, snap)
    try:
        provider = get_provider()
        prompt = (f"Agent objective: {job.objective}\nPlan title: {job.title}\nProgress data (from the database): {json.dumps(snap)}\n\n"
                  "Write a short progress report in Markdown (max 150 words): status, what's on track, delays, and 1–3 concrete adjustment suggestions. "
                  "Do not invent numbers beyond the data.")
        final = None
        for kind, payload in provider.stream("You are Raichu writing an Agent Mode progress report for LIFE OS.", [{"role": "user", "content": [{"type": "text", "text": prompt}]}], []):
            if kind == "final":
                final = payload
        if final and final.text.strip():
            report = final.text.strip()
    except (ProviderNotConfigured, ProviderError):
        pass
    order = (job.steps.order_by("-order").values_list("order", flat=True).first() or 0) + 1
    am.AgentExecutionStep.objects.create(job=job, order=order, kind="monitor", title=f"Progress check · {timezone.localdate():%d %b}",
                                         instruction="Scheduled progress check" if scheduled else "Initial progress snapshot",
                                         status="completed", result=report, tool_calls=[{"name": "progress_snapshot", "ok": True, "result": snap}],
                                         started_at=timezone.now(), finished_at=timezone.now())
    job.last_report = report
    if snap["total_tasks"] and snap["open_tasks"] == 0:
        job.status, job.completed_at = "completed", timezone.now()
        _notify(job, f"Objective complete: {job.title}", "All planned tasks are done. 🎉")
    else:
        job.next_check_at = _next_morning()
        if scheduled:
            _notify(job, f"Progress: {job.title} — {snap['percent']}%", f"{snap['completed']}/{snap['total_tasks']} tasks done" + (f", {len(snap['overdue'])} overdue" if snap["overdue"] else ""))
    job.save()
    return report


def _deterministic_report(job, s):
    lines = [f"**Progress: {s['completed']}/{s['total_tasks']} tasks ({s['percent']}%)**"]
    if s["behind_by"]:
        lines.append(f"- Behind schedule by {s['behind_by']} task(s).")
    else:
        lines.append("- On schedule.")
    if s["overdue"]:
        lines.append("- Overdue: " + ", ".join(t["title"] for t in s["overdue"][:5]))
        lines.append("- Suggestion: reschedule overdue items into your next free slots, or ask Raichu to reorganize them.")
    if s["next_3_days"]:
        lines.append("- Next up: " + ", ".join(t["title"] for t in s["next_3_days"][:5]))
    return "\n".join(lines)


# ---------- user controls ----------
def on_approval_decided(req):
    job = req.job
    if not job:
        return
    if req.kind == "plan":
        if req.status == "approved":
            job.status = "running"
            job.save(update_fields=["status"])
            kick(job.id)
        else:
            job.status = "cancelled"
            job.save(update_fields=["status"])
        return
    if req.step_id and not am.ApprovalRequest.objects.filter(step_id=req.step_id, status="pending").exists():
        step = req.step
        step.status = "completed"
        step.result = (step.result + f"\n[Approval #{req.id}: {req.status}] {req.summary}").strip()
        step.save()
        if job.status == "awaiting_approval":
            job.status = "running"
            job.save(update_fields=["status"])
            kick(job.id)


def pause(job):
    if job.status in ("running", "planning", "monitoring", "awaiting_approval"):
        job.status = "paused"
        job.save(update_fields=["status"])


def resume(job):
    if job.status != "paused":
        return
    job.error = ""
    if job.steps.filter(kind="execute", status__in=["pending", "failed"]).exists() or not job.steps.exists():
        job.steps.filter(kind="execute", status="failed").update(status="pending", error="")
        job.status = "running" if job.steps.exists() else "planning"
    elif job.track_progress and job.created_objects.get("task"):
        job.status = "monitoring"
        job.next_check_at = job.next_check_at or timezone.now()
    else:
        job.status = "completed"
    job.save()
    kick(job.id)


def cancel(job):
    if job.status not in ("completed", "cancelled"):
        job.status = "cancelled"
        job.save(update_fields=["status"])
        job.steps.filter(status__in=["pending", "running"]).update(status="skipped")
        am.ApprovalRequest.objects.filter(job=job, status="pending").update(status="expired")


def skip_step(job, step):
    if step.status in ("pending", "failed", "awaiting_approval"):
        step.status = "skipped"
        step.save()
        am.ApprovalRequest.objects.filter(step=step, status="pending").update(status="expired")
        if job.status in ("paused", "awaiting_approval"):
            job.status, job.error = "running", ""
            job.save()
            kick(job.id)


def retry_failed(job):
    job.steps.filter(status="failed").update(status="pending", error="")
    if job.status in ("paused", "failed"):
        job.status = "running" if job.steps.filter(kind="execute").exists() else "planning"
        job.error = ""
        job.save()
        kick(job.id)


# ---------- worker ----------
def heartbeat():
    am.WorkerHeartbeat.objects.update_or_create(name="agent", defaults={"last_seen": timezone.now()})


def worker_status():
    hb = am.WorkerHeartbeat.objects.filter(name="agent").first()
    online = bool(hb and hb.last_seen > timezone.now() - timedelta(minutes=2))
    return {"worker_online": online, "last_seen": hb.last_seen if hb else None, "inline_execution": settings.AGENT_INLINE_WORKER}


def process_jobs_once():
    heartbeat()
    worked = 0
    for job_id in am.AIAgentJob.objects.filter(status__in=["planning", "running"]).values_list("id", flat=True)[:20]:
        _run_until_blocked(job_id, max_units=5)
        worked += 1
    now = timezone.now()
    for job in am.AIAgentJob.objects.filter(status="monitoring", next_check_at__lte=now)[:20]:
        try:
            run_progress_check(job)
        except Exception:  # noqa: BLE001
            log.exception("progress check failed for job %s", job.id)
        worked += 1
    return worked
