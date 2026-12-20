from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views as v

router = DefaultRouter()
router.register("categories", v.CategoryViewSet)
router.register("tags", v.TagViewSet)
router.register("tasks", v.TaskViewSet)
router.register("projects", v.ProjectViewSet)
router.register("goals", v.GoalViewSet)
router.register("habits", v.HabitViewSet)
router.register("subjects", v.SubjectViewSet)
router.register("study-sessions", v.StudySessionViewSet)
router.register("assignments", v.AssignmentViewSet)
router.register("exams", v.ExamViewSet)
router.register("revision-items", v.RevisionPlanItemViewSet)
router.register("events", v.CalendarEventViewSet)
router.register("notes", v.NoteViewSet)
router.register("attachments", v.AttachmentViewSet)
router.register("journal", v.JournalEntryViewSet)
router.register("notifications", v.NotificationViewSet)
router.register("activity", v.ActivityViewSet)

urlpatterns = [
    path("dashboard/", v.dashboard_view),
    path("analytics/", v.analytics_view),
    path("analytics/export/", v.analytics_export),
    path("search/", v.global_search),
    path("", include(router.urls)),
]
