"""Single choke point for every Raichu action: permission check → validate → execute → verify → log."""
import json
import logging
import time

from django.db import transaction
from django.utils import timezone

from planner import models as pm
from planner.services import log_activity

from . import models as am
from .tools import REGISTRY, ToolContext, ToolError, effective_level

log = logging.getLogger(__name__)


def _clean(result):
    return json.loads(json.dumps(result, default=str))


def execute_tool(ctx: ToolContext, name: str, tool_input: dict, approval: am.ApprovalRequest = None, step=None):
    """Returns (ok: bool, payload: dict). payload is what the model sees.

    Level-2 tools create an ApprovalRequest and return a 'pending_approval' payload instead of running,
    unless `approval` (an approved request) is passed.
    """
    tool = REGISTRY.get(name)
    if not tool:
        return False, {"error": f"Unknown tool '{name}'"}
    level = effective_level(ctx.user, name)
    tool_input = tool_input or {}

    if level == 3:
        am.AIActionLog.objects.create(user=ctx.user, tool_name=name, permission_level=3, tool_input=tool_input, outcome="denied",
                                      conversation=ctx.conversation, job=ctx.job, result={"error": "restricted"})
        return False, {"error": "This action is restricted (Level 3). Raichu is never allowed to perform it. Tell the user they must do it themselves."}

    if level == 2 and approval is None:
        summary = tool.summarize(tool_input, ctx.user) if tool.summarize else f"{name}: {json.dumps(tool_input)[:200]}"
        req = am.ApprovalRequest.objects.create(
            user=ctx.user, tool_name=name, tool_input=tool_input, summary=summary[:300],
            reason=str(tool_input.get("reason", ""))[:1000], conversation=ctx.conversation, job=ctx.job, step=step,
        )
        am.AIActionLog.objects.create(user=ctx.user, tool_name=name, permission_level=2, tool_input=tool_input, outcome="pending_approval",
                                      conversation=ctx.conversation, job=ctx.job, approval=req)
        pm.Notification.objects.create(user=ctx.user, kind="approval", title="Raichu needs your approval", body=summary[:300], link="/approvals")
        return True, {"status": "pending_approval", "approval_id": req.id, "summary": summary,
                      "note": "NOT executed yet. The user must approve it in the approval card / Approvals page. Do not claim it is done."}

    started = time.monotonic()
    try:
        with transaction.atomic():
            result = tool.handler(ctx, **tool_input)
    except ToolError as e:
        _log(ctx, name, level, tool_input, "error", {"error": str(e)}, None, approval, started)
        return False, {"error": str(e)}
    except TypeError as e:
        _log(ctx, name, level, tool_input, "error", {"error": f"Bad arguments: {e}"}, None, approval, started)
        return False, {"error": f"Bad arguments for {name}: {e}"}
    except Exception as e:  # noqa: BLE001 — surface unexpected failures honestly to the model
        log.exception("Tool %s failed", name)
        _log(ctx, name, level, tool_input, "error", {"error": str(e)}, None, approval, started)
        return False, {"error": f"{name} failed: {e}"}

    undo = result.pop("_undo", None) if isinstance(result, dict) else None
    result = _clean(result)
    _log(ctx, name, level, tool_input, "success", result, undo, approval, started)
    return True, result


def _log(ctx, name, level, tool_input, outcome, result, undo, approval, started):
    am.AIActionLog.objects.create(
        user=ctx.user, tool_name=name, permission_level=level, tool_input=_clean(tool_input), outcome=outcome,
        result=result, undo=_clean(undo) if undo else None, conversation=ctx.conversation, job=ctx.job, approval=approval,
        duration_ms=int((time.monotonic() - started) * 1000),
    )


def decide_approval(user, req: am.ApprovalRequest, approve: bool):
    """Approve (and execute) or reject a pending request. Returns the updated request."""
    from .agent import on_approval_decided
    if req.status != "pending":
        return req
    req.decided_at = timezone.now()
    if req.kind == "plan":
        req.status = "approved" if approve else "rejected"
        req.save()
        on_approval_decided(req)
        return req
    if not approve:
        req.status = "rejected"
        req.result = {"rejected": True}
        req.save()
        am.AIActionLog.objects.filter(approval=req, outcome="pending_approval").update(outcome="denied", result={"rejected_by_user": True})
    else:
        req.status = "approved"
        req.save()
        ctx = ToolContext(user=user, conversation=req.conversation, job=req.job)
        ok, payload = execute_tool(ctx, req.tool_name, req.tool_input, approval=req, step=req.step)
        req.status = "executed" if ok else "failed"
        req.result = payload
        req.save()
        log_activity(user, "approved", "ai action", f"Approved Raichu action: {req.summary}"[:255], req.id)
    if req.conversation_id:
        icon = "✅" if req.status == "executed" else ("❌" if req.status == "failed" else "🚫")
        verb = {"executed": "Approved and done", "failed": "Approved but failed", "rejected": "Rejected"}[req.status]
        detail = ""
        if req.status == "failed":
            detail = f" — {req.result.get('error', '')}"
        am.Message.objects.create(conversation=req.conversation, role="assistant", kind="notice",
                                  text=f"{icon} {verb}: {req.summary}{detail}", blocks=[{"type": "text", "text": f"[Approval #{req.id} {req.status}] {req.summary}{detail}"}])
    on_approval_decided(req)
    return req


MODEL_MAP = {"task": pm.Task, "project": pm.Project, "goal": pm.Goal, "habit": pm.Habit, "subject": pm.Subject,
             "study_session": pm.StudySession, "assignment": pm.Assignment, "exam": pm.Exam, "event": pm.CalendarEvent,
             "note": pm.Note, "memory": am.UserMemory}

FK_FIELDS = {"project", "goal", "category"}


def revert_action(user, action: am.AIActionLog):
    """Undo a successful Raichu action using its stored undo record."""
    if action.outcome != "success" or not action.undo:
        raise ToolError("This action cannot be reverted.")
    u = action.undo
    model = MODEL_MAP.get(u.get("model"))
    if not model:
        raise ToolError("Unknown object type")
    with transaction.atomic():
        if u.get("created"):
            ids = u.get("ids") or [u["id"]]
            n, _ = model.objects.filter(user=user, id__in=ids).delete()
        elif u.get("before"):
            _restore(model, user, u["id"], u["before"])
        elif u.get("bulk_before"):
            for obj_id, before in u["bulk_before"].items():
                _restore(model, user, int(obj_id), before)
        action.outcome = "reverted"
        action.save(update_fields=["outcome"])
    log_activity(user, "reverted", "ai action", f"Reverted Raichu action {action.tool_name}", action.id)
    return action


def _restore(model, user, obj_id, before):
    from django.utils.dateparse import parse_date, parse_datetime
    obj = model.objects.filter(user=user, id=obj_id).first()
    if not obj:
        return
    for k, v in before.items():
        field = obj._meta.get_field(k)
        if k in FK_FIELDS:
            setattr(obj, f"{k}_id", v)
            continue
        if v is not None and field.get_internal_type() == "DateTimeField":
            v = parse_datetime(v)
        elif v is not None and field.get_internal_type() == "DateField":
            v = parse_date(v)
        setattr(obj, k, v)
    if hasattr(obj, "completed_at") and getattr(obj, "status", "completed") != "completed":
        obj.completed_at = None
    obj.save()
