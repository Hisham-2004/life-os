import json
import logging

from django.conf import settings
from django.core.cache import cache
from django.http import HttpResponseRedirect, StreamingHttpResponse
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from planner import services

from . import agent, integrations
from . import models as am
from . import serializers as s
from .engine import run_turn
from .executor import decide_approval, revert_action
from .providers import ProviderError, ProviderNotConfigured, get_provider, provider_status
from .tools import REGISTRY, ToolError, effective_level

log = logging.getLogger(__name__)


class ConversationViewSet(viewsets.ModelViewSet):
    serializer_class = s.ConversationSerializer
    search_fields = ["title", "messages__text"]

    def get_queryset(self):
        return am.Conversation.objects.filter(user=self.request.user, is_agent=False).distinct()

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=["get"])
    def messages(self, request, pk=None):
        conv = self.get_object()
        qs = conv.messages.exclude(kind="tool_results").order_by("created_at", "id")
        # attach tool results to their tool_use blocks for display
        results = {}
        for m in conv.messages.filter(kind="tool_results"):
            for b in m.blocks:
                results[b.get("tool_use_id")] = {"ok": not b.get("is_error"), "content": b.get("content")}
        data = s.MessageSerializer(qs, many=True).data
        for d in data:
            for b in d["blocks"]:
                if b.get("type") == "tool_use":
                    r = results.get(b["id"])
                    if r:
                        try:
                            b["result"] = {"ok": r["ok"], "data": json.loads(r["content"])}
                        except (TypeError, json.JSONDecodeError):
                            b["result"] = {"ok": r["ok"], "data": r["content"]}
        return Response(data)


def _sse(gen):
    for ev in gen:
        yield f"data: {json.dumps(ev, default=str)}\n\n"


@api_view(["POST"])
def chat(request):
    """Streams Raichu's reply as Server-Sent Events. Body: {conversation?: id, message: str, attachments?: [ids]}"""
    text = (request.data.get("message") or "").strip()
    if not text:
        raise ValidationError({"message": "Message is required."})
    if len(text) > 20000:
        raise ValidationError({"message": "Message too long."})
    conv_id = request.data.get("conversation")
    if conv_id:
        conv = am.Conversation.objects.filter(user=request.user, id=conv_id, is_agent=False).first()
        if not conv:
            raise ValidationError({"conversation": "Not found."})
    else:
        conv = am.Conversation.objects.create(user=request.user)
    attachments = [int(a) for a in request.data.get("attachments", []) if str(a).isdigit()]

    def gen():
        try:
            yield from run_turn(request.user, conv, text, attachments)
        except Exception as e:  # noqa: BLE001
            log.exception("chat failed")
            am.Message.objects.create(conversation=conv, role="assistant", kind="notice", text=f"⚠️ Something went wrong: {e}")
            yield {"type": "error", "error": str(e)}

    resp = StreamingHttpResponse(_sse(gen()), content_type="text/event-stream")
    resp["Cache-Control"] = "no-cache"
    resp["X-Accel-Buffering"] = "no"
    return resp


@api_view(["GET"])
def aria_status(request):
    from .integrations import google_configured
    return Response({
        **provider_status(),
        "web_search": bool(settings.TAVILY_API_KEY),
        "google_configured": google_configured(),
        "memory_enabled": request.user.settings.memory_enabled,
        "worker": agent.worker_status(),
        "pending_approvals": am.ApprovalRequest.objects.filter(user=request.user, status="pending").count(),
    })


@api_view(["GET"])
def tool_catalog(request):
    return Response([{"name": n, "description": t.description, "base_level": t.level, "level": effective_level(request.user, n)}
                     for n, t in REGISTRY.items() if n not in ("submit_plan",)])


@api_view(["GET"])
def ai_suggestions(request):
    """LLM-generated suggestions grounded in the user's real overview data (cached ~1h)."""
    key = f"aria-sugg-{request.user.id}-{timezone.localtime():%Y%m%d%H}"
    if request.query_params.get("refresh"):
        cache.delete(key)
    cached = cache.get(key)
    if cached:
        return Response(cached)
    try:
        provider = get_provider()
    except ProviderNotConfigured as e:
        return Response({"available": False, "reason": str(e), "suggestions": []})
    overview = services.dashboard(request.user)
    data = {k: overview[k] for k in ["today", "counts", "deadlines", "habits", "goals", "projects", "study"]}
    prompt = ("Here is the user's LIFE OS data right now (JSON):\n" + json.dumps(data, default=str)[:12000] +
              f"\nLocal time: {timezone.localtime():%A %H:%M}. Give exactly 3 short, specific, actionable suggestions for the next few hours, grounded only in this data. "
              'Reply as JSON: {"suggestions": [{"text": "...", "link": "/tasks|/calendar|/study|/habits|/goals|/projects"}]}')
    try:
        final = None
        for kind, payload in provider.stream("You are Raichu, a concise productivity assistant. Output JSON only.", [{"role": "user", "content": [{"type": "text", "text": prompt}]}], [], max_tokens=600):
            if kind == "final":
                final = payload
        raw = final.text.strip()
        raw = raw[raw.find("{"): raw.rfind("}") + 1]
        out = {"available": True, "suggestions": json.loads(raw).get("suggestions", [])[:3], "generated_at": timezone.now()}
    except (ProviderError, ValueError, json.JSONDecodeError) as e:
        return Response({"available": False, "reason": f"Could not generate suggestions: {e}", "suggestions": []})
    cache.set(key, out, 3600)
    return Response(out)


class MemoryViewSet(viewsets.ModelViewSet):
    serializer_class = s.MemorySerializer
    filterset_fields = ["status", "category"]
    search_fields = ["content"]

    def get_queryset(self):
        return am.UserMemory.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user, source="user", status="approved")

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        m = self.get_object()
        m.status = "approved"
        m.save()
        return Response(self.get_serializer(m).data)

    @action(detail=False, methods=["post"])
    def clear(self, request):
        n, _ = self.get_queryset().delete()
        return Response({"deleted": n})


class ApprovalViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = s.ApprovalSerializer
    filterset_fields = ["status", "kind", "job", "conversation"]

    def get_queryset(self):
        return am.ApprovalRequest.objects.filter(user=self.request.user).select_related("job")

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        req = decide_approval(request.user, self.get_object(), True)
        return Response(self.get_serializer(req).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        req = decide_approval(request.user, self.get_object(), False)
        return Response(self.get_serializer(req).data)


class ActionLogViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = s.ActionLogSerializer
    filterset_fields = ["outcome", "tool_name", "job", "conversation"]

    def get_queryset(self):
        return am.AIActionLog.objects.filter(user=self.request.user)

    def list(self, request, *args, **kwargs):
        qs = self.filter_queryset(self.get_queryset())[:300]
        return Response(self.get_serializer(qs, many=True).data)

    @action(detail=True, methods=["post"])
    def revert(self, request, pk=None):
        act = am.AIActionLog.objects.filter(user=request.user, id=pk).first()
        if not act:
            return Response(status=404)
        try:
            revert_action(request.user, act)
        except ToolError as e:
            raise ValidationError({"detail": str(e)})
        return Response(self.get_serializer(act).data)


class AgentJobViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    def get_queryset(self):
        return am.AIAgentJob.objects.filter(user=self.request.user).prefetch_related("steps", "approvals")

    def get_serializer_class(self):
        return s.JobListSerializer if self.action == "list" else s.JobSerializer

    def create(self, request, *args, **kwargs):
        objective = (request.data.get("objective") or "").strip()
        if len(objective) < 10:
            raise ValidationError({"objective": "Describe the objective in a bit more detail."})
        try:
            get_provider()
        except ProviderNotConfigured as e:
            raise ValidationError({"objective": f"Agent Mode needs the AI provider: {e}"})
        job = agent.create_job(request.user, objective, track_progress=bool(request.data.get("track_progress", True)),
                               require_plan_approval=bool(request.data.get("require_plan_approval", True)))
        return Response(s.JobSerializer(job).data, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance):
        agent.cancel(instance)
        instance.delete()

    def _act(self, fn, *args):
        job = self.get_object()
        fn(job, *args)
        job.refresh_from_db()
        return Response(s.JobSerializer(job).data)

    @action(detail=True, methods=["post"])
    def pause(self, request, pk=None):
        return self._act(agent.pause)

    @action(detail=True, methods=["post"])
    def resume(self, request, pk=None):
        return self._act(agent.resume)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._act(agent.cancel)

    @action(detail=True, methods=["post"])
    def retry(self, request, pk=None):
        return self._act(agent.retry_failed)

    @action(detail=True, methods=["post"])
    def skip_step(self, request, pk=None):
        job = self.get_object()
        step = job.steps.filter(id=request.data.get("step_id")).first()
        if not step:
            raise ValidationError({"step_id": "Not found"})
        return self._act(agent.skip_step, step)

    @action(detail=True, methods=["post"])
    def check_progress(self, request, pk=None):
        job = self.get_object()
        if not job.created_objects.get("task"):
            raise ValidationError({"detail": "This job has no tracked tasks yet."})
        agent.run_progress_check(job, scheduled=False)
        job.refresh_from_db()
        return Response(s.JobSerializer(job).data)

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        job = self.get_object()
        return Response(s.ActionLogSerializer(am.AIActionLog.objects.filter(job=job), many=True).data)


# ---------- integrations ----------
@api_view(["GET"])
def integrations_list(request):
    integ = am.ExternalIntegration.objects.filter(user=request.user)
    return Response({
        "google": {"configured": integrations.google_configured(), "available_services": list(integrations.SERVICE_SCOPES)},
        "web_search": {"configured": bool(settings.TAVILY_API_KEY), "provider": "Tavily"},
        "ai": provider_status(),
        "connections": s.IntegrationSerializer(integ, many=True).data,
    })


@api_view(["POST"])
def google_connect(request):
    try:
        url = integrations.google_auth_url(request.user, request.data.get("services") or ["calendar"])
    except ToolError as e:
        raise ValidationError({"detail": str(e)})
    return Response({"auth_url": url})


@api_view(["GET"])
@permission_classes([AllowAny])
def google_callback(request):
    target = f"{settings.FRONTEND_URL}/settings?tab=integrations"
    if request.query_params.get("error"):
        return HttpResponseRedirect(f"{target}&google=denied")
    try:
        integrations.google_handle_callback(request.query_params.get("code", ""), request.query_params.get("state", ""))
    except Exception as e:  # noqa: BLE001
        log.warning("Google OAuth callback failed: %s", e)
        return HttpResponseRedirect(f"{target}&google=error")
    return HttpResponseRedirect(f"{target}&google=connected")


@api_view(["POST"])
def google_disconnect(request):
    return Response({"disconnected": integrations.google_disconnect(request.user)})


@api_view(["POST"])
def google_sync(request):
    service = request.data.get("service", "calendar")
    try:
        if service == "calendar":
            res = integrations.google_calendar_import(request.user, int(request.data.get("days", 30)))
        elif service == "tasks":
            res = integrations.google_tasks_import(request.user)
        else:
            raise ToolError("Unsupported sync service")
    except ToolError as e:
        raise ValidationError({"detail": str(e)})
    return Response(res)
