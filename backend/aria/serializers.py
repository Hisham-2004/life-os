from rest_framework import serializers

from . import models as am


class ConversationSerializer(serializers.ModelSerializer):
    last_message = serializers.SerializerMethodField()
    message_count = serializers.SerializerMethodField()

    class Meta:
        model = am.Conversation
        fields = ["id", "title", "pinned", "created_at", "updated_at", "last_message", "message_count"]

    def get_last_message(self, obj):
        m = obj.messages.filter(kind__in=["chat", "notice"]).exclude(text="").order_by("-id").first()
        return m.text[:140] if m else ""

    def get_message_count(self, obj):
        return obj.messages.filter(kind="chat", role="user").count()


class MessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = am.Message
        fields = ["id", "role", "kind", "text", "blocks", "attachment_ids", "created_at"]


class MemorySerializer(serializers.ModelSerializer):
    class Meta:
        model = am.UserMemory
        fields = ["id", "content", "category", "status", "source", "created_at", "updated_at"]
        read_only_fields = ["source"]

    def validate_content(self, v):
        if len(v.strip()) < 3:
            raise serializers.ValidationError("Too short.")
        return v.strip()[:1000]


class StepSerializer(serializers.ModelSerializer):
    class Meta:
        model = am.AgentExecutionStep
        fields = ["id", "order", "title", "instruction", "kind", "status", "result", "tool_calls", "error", "attempts", "started_at", "finished_at"]


class ApprovalSerializer(serializers.ModelSerializer):
    job_title = serializers.CharField(source="job.title", read_only=True, default=None)

    class Meta:
        model = am.ApprovalRequest
        fields = ["id", "kind", "tool_name", "tool_input", "summary", "reason", "status", "result", "conversation", "job", "job_title", "step", "created_at", "decided_at"]


class JobSerializer(serializers.ModelSerializer):
    steps = StepSerializer(many=True, read_only=True)
    progress = serializers.SerializerMethodField()
    pending_approvals = serializers.SerializerMethodField()

    class Meta:
        model = am.AIAgentJob
        fields = ["id", "objective", "title", "status", "plan_summary", "require_plan_approval", "track_progress", "current_step",
                  "created_objects", "last_report", "next_check_at", "error", "created_at", "updated_at", "completed_at",
                  "steps", "progress", "pending_approvals", "conversation"]
        read_only_fields = [f for f in fields if f not in ("objective", "require_plan_approval", "track_progress")]

    def get_progress(self, obj):
        ex = [s for s in obj.steps.all() if s.kind == "execute"]
        return {"steps_total": len(ex), "steps_done": sum(s.status in ("completed", "skipped") for s in ex),
                "steps_failed": sum(s.status == "failed" for s in ex)}

    def get_pending_approvals(self, obj):
        return ApprovalSerializer(obj.approvals.filter(status="pending"), many=True).data


class JobListSerializer(JobSerializer):
    class Meta(JobSerializer.Meta):
        fields = ["id", "objective", "title", "status", "current_step", "created_at", "updated_at", "progress", "error", "last_report"]


class ActionLogSerializer(serializers.ModelSerializer):
    revertible = serializers.SerializerMethodField()

    class Meta:
        model = am.AIActionLog
        fields = ["id", "tool_name", "permission_level", "tool_input", "outcome", "result", "conversation", "job", "approval", "duration_ms", "created_at", "revertible"]

    def get_revertible(self, obj):
        return obj.outcome == "success" and bool(obj.undo)


class IntegrationSerializer(serializers.ModelSerializer):
    class Meta:
        model = am.ExternalIntegration
        fields = ["id", "provider", "account_email", "scopes", "enabled_services", "expires_at", "last_sync_at", "last_error", "created_at"]
