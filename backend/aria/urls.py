from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views as v

router = DefaultRouter()
router.register("conversations", v.ConversationViewSet, basename="conversation")
router.register("memories", v.MemoryViewSet, basename="memory")
router.register("approvals", v.ApprovalViewSet, basename="approval")
router.register("actions", v.ActionLogViewSet, basename="action")
router.register("agent-jobs", v.AgentJobViewSet, basename="agent-job")

urlpatterns = [
    path("aria/chat/", v.chat),
    path("aria/status/", v.aria_status),
    path("aria/tools/", v.tool_catalog),
    path("aria/suggestions/", v.ai_suggestions),
    path("integrations/", v.integrations_list),
    path("integrations/google/connect/", v.google_connect),
    path("integrations/google/callback/", v.google_callback),
    path("integrations/google/disconnect/", v.google_disconnect),
    path("integrations/google/sync/", v.google_sync),
    path("", include(router.urls)),
]
