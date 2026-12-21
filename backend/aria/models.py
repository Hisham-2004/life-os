from django.conf import settings
from django.db import models

User = settings.AUTH_USER_MODEL


class Conversation(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="conversations")
    title = models.CharField(max_length=200, default="New conversation")
    pinned = models.BooleanField(default=False)
    is_agent = models.BooleanField(default=False)  # internal conversation used by an Agent Mode job
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-pinned", "-updated_at"]

    def __str__(self):
        return self.title


class Message(models.Model):
    """One turn. `blocks` holds provider-neutral content blocks:
    {"type":"text","text":…} | {"type":"tool_use","id","name","input"} | {"type":"tool_result","tool_use_id","content","is_error"}
    """
    ROLES = [("user", "User"), ("assistant", "Assistant")]
    KINDS = [("chat", "Chat"), ("tool_results", "Tool results"), ("notice", "Notice")]

    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    role = models.CharField(max_length=10, choices=ROLES)
    kind = models.CharField(max_length=14, choices=KINDS, default="chat")
    text = models.TextField(blank=True)
    blocks = models.JSONField(default=list)
    attachment_ids = models.JSONField(default=list, blank=True)
    tokens_in = models.PositiveIntegerField(default=0)
    tokens_out = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]


class UserMemory(models.Model):
    class Category(models.TextChoices):
        PREFERENCE = "preference", "Preference"
        OBJECTIVE = "objective", "Long-term objective"
        PROJECT = "project", "Active project"
        ACADEMIC = "academic", "Academic context"
        ROUTINE = "routine", "Working routine"
        SCHEDULE = "schedule", "Preferred schedule"
        PLAN = "plan", "Ongoing plan"
        OTHER = "other", "Other"

    class Status(models.TextChoices):
        APPROVED = "approved", "Approved"
        SUGGESTED = "suggested", "Suggested by Raichu (needs approval)"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="memories")
    content = models.TextField()
    category = models.CharField(max_length=12, choices=Category.choices, default=Category.OTHER)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.APPROVED)
    source = models.CharField(max_length=10, default="user")  # user | aria
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["status", "category", "-updated_at"]


class AIAgentJob(models.Model):
    class Status(models.TextChoices):
        PLANNING = "planning", "Planning"
        AWAITING_PLAN_APPROVAL = "awaiting_plan_approval", "Plan awaiting approval"
        RUNNING = "running", "Running"
        AWAITING_APPROVAL = "awaiting_approval", "Waiting for an approval"
        PAUSED = "paused", "Paused"
        MONITORING = "monitoring", "Tracking progress"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="agent_jobs")
    objective = models.TextField()
    title = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PLANNING)
    plan_summary = models.TextField(blank=True)
    require_plan_approval = models.BooleanField(default=True)
    track_progress = models.BooleanField(default=True)
    current_step = models.PositiveIntegerField(default=0)
    created_objects = models.JSONField(default=dict, blank=True)  # {"task": [ids], "project": [ids], …}
    last_report = models.TextField(blank=True)
    next_check_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True)
    locked_at = models.DateTimeField(null=True, blank=True)  # worker lease
    conversation = models.ForeignKey(Conversation, null=True, blank=True, on_delete=models.SET_NULL, related_name="started_jobs")
    agent_conversation = models.ForeignKey(Conversation, null=True, blank=True, on_delete=models.SET_NULL, related_name="agent_jobs")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "next_check_at"])]


class AgentExecutionStep(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        RUNNING = "running", "Running"
        AWAITING_APPROVAL = "awaiting_approval", "Awaiting approval"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"

    job = models.ForeignKey(AIAgentJob, on_delete=models.CASCADE, related_name="steps")
    order = models.PositiveIntegerField()
    title = models.CharField(max_length=255)
    instruction = models.TextField()
    kind = models.CharField(max_length=12, default="execute")  # execute | monitor
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    result = models.TextField(blank=True)
    tool_calls = models.JSONField(default=list, blank=True)
    error = models.TextField(blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["order", "id"]


class ApprovalRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        EXECUTED = "executed", "Executed"
        FAILED = "failed", "Failed"
        EXPIRED = "expired", "Expired"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="approval_requests")
    tool_name = models.CharField(max_length=60)
    tool_input = models.JSONField(default=dict)
    summary = models.CharField(max_length=300)
    reason = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    result = models.JSONField(null=True, blank=True)
    conversation = models.ForeignKey(Conversation, null=True, blank=True, on_delete=models.SET_NULL)
    job = models.ForeignKey(AIAgentJob, null=True, blank=True, on_delete=models.SET_NULL, related_name="approvals")
    step = models.ForeignKey(AgentExecutionStep, null=True, blank=True, on_delete=models.SET_NULL)
    kind = models.CharField(max_length=10, default="tool")  # tool | plan
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "status"])]


class AIActionLog(models.Model):
    """Complete history of every tool Raichu attempted, with enough data to revert updates."""
    class Outcome(models.TextChoices):
        SUCCESS = "success", "Success"
        ERROR = "error", "Error"
        PENDING_APPROVAL = "pending_approval", "Pending approval"
        DENIED = "denied", "Denied (restricted)"
        REVERTED = "reverted", "Reverted"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="ai_actions")
    tool_name = models.CharField(max_length=60)
    permission_level = models.PositiveSmallIntegerField(default=1)
    tool_input = models.JSONField(default=dict)
    outcome = models.CharField(max_length=18, choices=Outcome.choices)
    result = models.JSONField(null=True, blank=True)
    undo = models.JSONField(null=True, blank=True)  # {"model": "task", "id": 3, "before": {...}} or {"model":"task","id":3,"created":true}
    conversation = models.ForeignKey(Conversation, null=True, blank=True, on_delete=models.SET_NULL)
    job = models.ForeignKey(AIAgentJob, null=True, blank=True, on_delete=models.SET_NULL)
    approval = models.ForeignKey(ApprovalRequest, null=True, blank=True, on_delete=models.SET_NULL)
    duration_ms = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "created_at"])]


class ExternalIntegration(models.Model):
    PROVIDERS = [("google", "Google")]
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="integrations")
    provider = models.CharField(max_length=20, choices=PROVIDERS)
    account_email = models.CharField(max_length=200, blank=True)
    scopes = models.JSONField(default=list)
    enabled_services = models.JSONField(default=list)  # calendar, gmail, drive, tasks
    access_token_enc = models.TextField(blank=True)
    refresh_token_enc = models.TextField(blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    last_sync_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("user", "provider")]


class WorkerHeartbeat(models.Model):
    name = models.CharField(max_length=40, unique=True)
    last_seen = models.DateTimeField()
