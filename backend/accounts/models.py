from django.conf import settings
from django.db import models


class UserProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    display_name = models.CharField(max_length=120, blank=True)
    bio = models.TextField(blank=True)
    institution = models.CharField(max_length=200, blank=True)
    timezone = models.CharField(max_length=64, default="Asia/Dhaka")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.display_name or self.user.username


def default_widgets():
    return ["today", "upcoming", "habits", "progress", "weekly", "suggestions"]


class UserSettings(models.Model):
    THEMES = [("dark", "Dark"), ("light", "Light"), ("system", "System")]
    LANGS = [("en", "English"), ("bn", "Bangla"), ("auto", "Auto")]

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="settings")
    theme = models.CharField(max_length=10, choices=THEMES, default="dark")
    aria_language = models.CharField(max_length=5, choices=LANGS, default="auto")
    memory_enabled = models.BooleanField(default=True)
    dashboard_widgets = models.JSONField(default=default_widgets)
    pomodoro_minutes = models.PositiveSmallIntegerField(default=25)
    short_break_minutes = models.PositiveSmallIntegerField(default=5)
    long_break_minutes = models.PositiveSmallIntegerField(default=15)
    daily_study_target_minutes = models.PositiveIntegerField(default=120)
    notify_tasks = models.BooleanField(default=True)
    notify_habits = models.BooleanField(default=True)
    notify_study = models.BooleanField(default=True)
    notify_calendar = models.BooleanField(default=True)
    daily_briefing = models.BooleanField(default=True)
    weekly_summary = models.BooleanField(default=True)
    # Per-action-type overrides for Raichu permission levels, e.g. {"delete_task": 2}
    ai_permission_overrides = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
