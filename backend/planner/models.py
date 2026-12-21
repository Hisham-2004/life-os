"""Core life-management entities. Every row is owned by a user (multi-user safe)."""
from django.conf import settings
from django.db import models
from django.utils import timezone

User = settings.AUTH_USER_MODEL


class Owned(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="%(class)ss")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Priority(models.TextChoices):
    HIGH = "high", "High"
    MEDIUM = "medium", "Medium"
    LOW = "low", "Low"


class Category(Owned):
    KINDS = [("task", "Task"), ("note", "Note"), ("project", "Project"), ("general", "General")]
    name = models.CharField(max_length=80)
    kind = models.CharField(max_length=10, choices=KINDS, default="general")
    color = models.CharField(max_length=9, default="#22d3ee")

    class Meta:
        unique_together = [("user", "name", "kind")]
        ordering = ["name"]

    def __str__(self):
        return self.name


class Tag(Owned):
    name = models.CharField(max_length=50)

    class Meta:
        unique_together = [("user", "name")]
        ordering = ["name"]

    def __str__(self):
        return self.name


# ---------------- Projects & Goals ----------------
class Project(Owned):
    class Status(models.TextChoices):
        PLANNING = "planning", "Planning"
        ACTIVE = "active", "Active"
        ON_HOLD = "on_hold", "On hold"
        COMPLETED = "completed", "Completed"
        ARCHIVED = "archived", "Archived"

    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    category = models.ForeignKey(Category, null=True, blank=True, on_delete=models.SET_NULL)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    color = models.CharField(max_length=9, default="#8b5cf6")
    start_date = models.DateField(null=True, blank=True)
    deadline = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-updated_at"]
        indexes = [models.Index(fields=["user", "status"])]

    def __str__(self):
        return self.title

    @property
    def progress(self):
        tasks = self.tasks.exclude(status="cancelled")
        total = tasks.count()
        if total:
            return round(100 * tasks.filter(status="completed").count() / total)
        ms = self.milestones.all()
        if ms.count():
            return round(100 * ms.filter(completed=True).count() / ms.count())
        return 100 if self.status == "completed" else 0


class ProjectMilestone(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="milestones")
    title = models.CharField(max_length=200)
    due_date = models.DateField(null=True, blank=True)
    completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "due_date", "id"]


class Goal(Owned):
    class Kind(models.TextChoices):
        SHORT = "short_term", "Short-term"
        LONG = "long_term", "Long-term"
        ACADEMIC = "academic", "Academic"
        PERSONAL = "personal", "Personal"
        PROFESSIONAL = "professional", "Professional"

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        ACHIEVED = "achieved", "Achieved"
        ABANDONED = "abandoned", "Abandoned"

    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    kind = models.CharField(max_length=14, choices=Kind.choices, default=Kind.PERSONAL)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    target_date = models.DateField(null=True, blank=True)
    # Manual progress (0-100) used when the goal has no linked tasks/milestones
    manual_progress = models.PositiveSmallIntegerField(default=0)
    achieved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["status", "target_date", "-created_at"]

    def __str__(self):
        return self.title

    @property
    def progress(self):
        ms = self.milestones.all()
        tasks = self.tasks.exclude(status="cancelled")
        parts, done = 0, 0
        if ms.exists():
            parts += ms.count(); done += ms.filter(completed=True).count()
        if tasks.exists():
            parts += tasks.count(); done += tasks.filter(status="completed").count()
        if parts:
            return round(100 * done / parts)
        return 100 if self.status == "achieved" else self.manual_progress


class GoalMilestone(models.Model):
    goal = models.ForeignKey(Goal, on_delete=models.CASCADE, related_name="milestones")
    title = models.CharField(max_length=200)
    due_date = models.DateField(null=True, blank=True)
    completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "due_date", "id"]


# ---------------- Tasks ----------------
class Task(Owned):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        IN_PROGRESS = "in_progress", "In Progress"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    class Recurrence(models.TextChoices):
        NONE = "none", "None"
        DAILY = "daily", "Daily"
        WEEKDAYS = "weekdays", "Weekdays"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"

    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    category = models.ForeignKey(Category, null=True, blank=True, on_delete=models.SET_NULL)
    priority = models.CharField(max_length=6, choices=Priority.choices, default=Priority.MEDIUM)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    start_date = models.DateTimeField(null=True, blank=True)
    deadline = models.DateTimeField(null=True, blank=True)
    estimated_minutes = models.PositiveIntegerField(null=True, blank=True)
    actual_minutes = models.PositiveIntegerField(null=True, blank=True)
    tags = models.ManyToManyField(Tag, blank=True, related_name="tasks")
    reminder_at = models.DateTimeField(null=True, blank=True)
    reminder_sent = models.BooleanField(default=False)
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.SET_NULL, related_name="tasks")
    goal = models.ForeignKey(Goal, null=True, blank=True, on_delete=models.SET_NULL, related_name="tasks")
    recurrence = models.CharField(max_length=10, choices=Recurrence.choices, default=Recurrence.NONE)
    position = models.FloatField(default=0)  # for drag-and-drop ordering
    completed_at = models.DateTimeField(null=True, blank=True)
    created_by_ai = models.BooleanField(default=False)

    class Meta:
        ordering = ["position", "deadline", "-created_at"]
        indexes = [
            models.Index(fields=["user", "status"]),
            models.Index(fields=["user", "deadline"]),
            models.Index(fields=["user", "completed_at"]),
        ]

    def __str__(self):
        return self.title

    @property
    def is_overdue(self):
        return bool(self.deadline and self.status in ("pending", "in_progress") and self.deadline < timezone.now())


class SubTask(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="subtasks")
    title = models.CharField(max_length=255)
    completed = models.BooleanField(default=False)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]


class TaskHistory(models.Model):
    """Completion/status history for tasks."""
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="history")
    from_status = models.CharField(max_length=12, blank=True)
    to_status = models.CharField(max_length=12)
    changed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-changed_at"]


# ---------------- Habits ----------------
class Habit(Owned):
    class Frequency(models.TextChoices):
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly (N times per week)"
        CUSTOM = "custom", "Specific weekdays"

    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    icon = models.CharField(max_length=40, default="check")
    color = models.CharField(max_length=9, default="#22d3ee")
    frequency = models.CharField(max_length=7, choices=Frequency.choices, default=Frequency.DAILY)
    times_per_week = models.PositiveSmallIntegerField(default=7)
    weekdays = models.JSONField(default=list, blank=True)  # 0=Mon … 6=Sun, used for custom
    reminder_time = models.TimeField(null=True, blank=True)
    archived = models.BooleanField(default=False)
    goal = models.ForeignKey(Goal, null=True, blank=True, on_delete=models.SET_NULL, related_name="habits")

    class Meta:
        ordering = ["archived", "name"]

    def __str__(self):
        return self.name

    def is_due_on(self, day):
        if self.frequency == self.Frequency.CUSTOM:
            return day.weekday() in (self.weekdays or [])
        return True


class HabitLog(models.Model):
    habit = models.ForeignKey(Habit, on_delete=models.CASCADE, related_name="logs")
    date = models.DateField()
    completed = models.BooleanField(default=True)
    note = models.CharField(max_length=255, blank=True)

    class Meta:
        unique_together = [("habit", "date")]
        ordering = ["-date"]
        indexes = [models.Index(fields=["habit", "date"])]


# ---------------- Study ----------------
class Subject(Owned):
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=30, blank=True)
    instructor = models.CharField(max_length=150, blank=True)
    semester = models.CharField(max_length=60, blank=True)
    description = models.TextField(blank=True)
    color = models.CharField(max_length=9, default="#22d3ee")
    credits = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    weekly_target_minutes = models.PositiveIntegerField(default=0)
    archived = models.BooleanField(default=False)

    class Meta:
        ordering = ["archived", "name"]

    def __str__(self):
        return f"{self.code} {self.name}".strip()


class StudySession(Owned):
    class Status(models.TextChoices):
        PLANNED = "planned", "Planned"
        COMPLETED = "completed", "Completed"
        SKIPPED = "skipped", "Skipped"

    class Mode(models.TextChoices):
        POMODORO = "pomodoro", "Pomodoro"
        CUSTOM = "custom", "Custom timer"
        MANUAL = "manual", "Manual entry"

    subject = models.ForeignKey(Subject, null=True, blank=True, on_delete=models.SET_NULL, related_name="sessions")
    title = models.CharField(max_length=200, blank=True)
    target = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PLANNED)
    mode = models.CharField(max_length=10, choices=Mode.choices, default=Mode.MANUAL)
    scheduled_start = models.DateTimeField(null=True, blank=True)
    planned_minutes = models.PositiveIntegerField(default=60)
    started_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    actual_minutes = models.PositiveIntegerField(default=0)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-scheduled_start", "-created_at"]
        indexes = [models.Index(fields=["user", "status", "ended_at"])]


class Assignment(Owned):
    class Status(models.TextChoices):
        NOT_STARTED = "not_started", "Not started"
        IN_PROGRESS = "in_progress", "In progress"
        SUBMITTED = "submitted", "Submitted"
        GRADED = "graded", "Graded"

    subject = models.ForeignKey(Subject, null=True, blank=True, on_delete=models.SET_NULL, related_name="assignments")
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    due_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.NOT_STARTED)
    priority = models.CharField(max_length=6, choices=Priority.choices, default=Priority.MEDIUM)
    grade = models.CharField(max_length=20, blank=True)

    class Meta:
        ordering = ["due_at"]


class Exam(Owned):
    subject = models.ForeignKey(Subject, null=True, blank=True, on_delete=models.SET_NULL, related_name="exams")
    title = models.CharField(max_length=200)
    exam_type = models.CharField(max_length=40, default="Exam")  # Quiz, Midterm, Final…
    date = models.DateTimeField()
    location = models.CharField(max_length=150, blank=True)
    syllabus = models.TextField(blank=True)
    preparation = models.PositiveSmallIntegerField(default=0)  # self-rated 0-100
    result = models.CharField(max_length=40, blank=True)

    class Meta:
        ordering = ["date"]


class RevisionPlanItem(Owned):
    exam = models.ForeignKey(Exam, null=True, blank=True, on_delete=models.CASCADE, related_name="revision_items")
    subject = models.ForeignKey(Subject, null=True, blank=True, on_delete=models.SET_NULL)
    topic = models.CharField(max_length=200)
    planned_date = models.DateField(null=True, blank=True)
    done = models.BooleanField(default=False)

    class Meta:
        ordering = ["planned_date", "id"]


# ---------------- Calendar ----------------
class CalendarEvent(Owned):
    class Kind(models.TextChoices):
        EVENT = "event", "Event"
        APPOINTMENT = "appointment", "Appointment"
        CLASS = "class", "Class"
        OTHER = "other", "Other"

    class Recurrence(models.TextChoices):
        NONE = "none", "None"
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"

    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.EVENT)
    location = models.CharField(max_length=200, blank=True)
    start = models.DateTimeField()
    end = models.DateTimeField()
    all_day = models.BooleanField(default=False)
    color = models.CharField(max_length=9, default="#22d3ee")
    recurrence = models.CharField(max_length=8, choices=Recurrence.choices, default=Recurrence.NONE)
    recurrence_until = models.DateField(null=True, blank=True)
    reminder_minutes = models.PositiveIntegerField(null=True, blank=True)
    reminder_sent = models.BooleanField(default=False)
    important = models.BooleanField(default=False)
    external_id = models.CharField(max_length=255, blank=True)  # e.g. Google Calendar event id
    external_source = models.CharField(max_length=30, blank=True)

    class Meta:
        ordering = ["start"]
        indexes = [models.Index(fields=["user", "start"])]

    def __str__(self):
        return self.title


# ---------------- Notes & Journal ----------------
class Note(Owned):
    title = models.CharField(max_length=255)
    content = models.TextField(blank=True)  # sanitized HTML from the rich text editor
    category = models.ForeignKey(Category, null=True, blank=True, on_delete=models.SET_NULL)
    tags = models.ManyToManyField(Tag, blank=True, related_name="notes")
    favorite = models.BooleanField(default=False)
    pinned = models.BooleanField(default=False)
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.SET_NULL, related_name="project_notes")
    subject = models.ForeignKey(Subject, null=True, blank=True, on_delete=models.SET_NULL, related_name="notes")
    created_by_ai = models.BooleanField(default=False)

    class Meta:
        ordering = ["-pinned", "-updated_at"]

    def __str__(self):
        return self.title


class Attachment(Owned):
    file = models.FileField(upload_to="attachments/%Y/%m/")
    original_name = models.CharField(max_length=255)
    size = models.PositiveIntegerField(default=0)
    content_type = models.CharField(max_length=120, blank=True)
    note = models.ForeignKey(Note, null=True, blank=True, on_delete=models.CASCADE, related_name="attachments")
    extracted_text = models.TextField(blank=True)  # used by Raichu for document understanding


class JournalEntry(Owned):
    MOODS = [(1, "Awful"), (2, "Bad"), (3, "Okay"), (4, "Good"), (5, "Great")]
    date = models.DateField(default=timezone.localdate)
    title = models.CharField(max_length=200, blank=True)
    content = models.TextField(blank=True)
    mood = models.PositiveSmallIntegerField(choices=MOODS, null=True, blank=True)
    gratitude = models.TextField(blank=True)
    wins = models.TextField(blank=True)
    improvements = models.TextField(blank=True)

    class Meta:
        ordering = ["-date", "-created_at"]
        indexes = [models.Index(fields=["user", "date"])]


# ---------------- Notifications & activity ----------------
class Notification(Owned):
    class Kind(models.TextChoices):
        TASK = "task", "Task"
        DEADLINE = "deadline", "Deadline"
        STUDY = "study", "Study"
        HABIT = "habit", "Habit"
        CALENDAR = "calendar", "Calendar"
        BRIEFING = "briefing", "Daily briefing"
        SUMMARY = "summary", "Weekly summary"
        AGENT = "agent", "Agent"
        APPROVAL = "approval", "Approval"
        SYSTEM = "system", "System"

    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.SYSTEM)
    title = models.CharField(max_length=200)
    body = models.TextField(blank=True)
    link = models.CharField(max_length=200, blank=True)
    read = models.BooleanField(default=False)
    dedupe_key = models.CharField(max_length=120, blank=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "read"])]


class ActivityLog(Owned):
    """User-facing recent-activity feed and audit trail for user and Raichu actions."""
    actor = models.CharField(max_length=10, default="user")  # user | aria | system
    verb = models.CharField(max_length=40)  # created, updated, completed, deleted…
    object_type = models.CharField(max_length=40)
    object_id = models.CharField(max_length=40, blank=True)
    summary = models.CharField(max_length=255)
    ip_address = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "created_at"])]
