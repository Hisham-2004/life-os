from django.utils import timezone
from rest_framework import serializers

from . import models as m


class OwnedSerializer(serializers.ModelSerializer):
    """Restricts every related-object field to objects owned by the requesting user."""

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get("request")
        user = getattr(request, "user", None)
        for name, field in fields.items():
            target = getattr(field, "child_relation", field)
            qs = getattr(target, "queryset", None)
            if qs is not None and user is not None and hasattr(qs.model, "user"):
                target.queryset = qs.filter(user=user) if user.is_authenticated else qs.none()
        return fields

    class Meta:
        exclude = ["user"]


class CategorySerializer(OwnedSerializer):
    class Meta(OwnedSerializer.Meta):
        model = m.Category


class TagSerializer(OwnedSerializer):
    class Meta(OwnedSerializer.Meta):
        model = m.Tag


class TagNamesField(serializers.ListField):
    """Accepts a list of tag names and returns them; tags are created on demand."""
    child = serializers.CharField(max_length=50)


def _apply_tags(instance, names, user):
    if names is None:
        return
    tags = []
    for n in {n.strip() for n in names if n and n.strip()}:
        tag, _ = m.Tag.objects.get_or_create(user=user, name=n[:50])
        tags.append(tag)
    instance.tags.set(tags)


class SubTaskSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False)

    class Meta:
        model = m.SubTask
        fields = ["id", "title", "completed", "order"]


class TaskSerializer(OwnedSerializer):
    subtasks = SubTaskSerializer(many=True, required=False)
    tag_names = TagNamesField(required=False, write_only=True)
    tags = serializers.SerializerMethodField()
    is_overdue = serializers.BooleanField(read_only=True)
    project_title = serializers.CharField(source="project.title", read_only=True, default=None)
    goal_title = serializers.CharField(source="goal.title", read_only=True, default=None)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    category_color = serializers.CharField(source="category.color", read_only=True, default=None)

    class Meta(OwnedSerializer.Meta):
        model = m.Task
        exclude = ["user"]
        read_only_fields = ["completed_at", "reminder_sent", "created_by_ai"]

    def get_tags(self, obj):
        return [t.name for t in obj.tags.all()]

    def validate(self, attrs):
        start, deadline = attrs.get("start_date"), attrs.get("deadline")
        if self.instance:
            start = start if "start_date" in attrs else self.instance.start_date
            deadline = deadline if "deadline" in attrs else self.instance.deadline
        if start and deadline and deadline < start:
            raise serializers.ValidationError({"deadline": "Deadline cannot be before the start date."})
        return attrs

    def _save_subtasks(self, task, subtasks):
        if subtasks is None:
            return
        keep = []
        for i, st in enumerate(subtasks):
            st_id = st.pop("id", None)
            st.setdefault("order", i)
            if st_id and task.subtasks.filter(id=st_id).exists():
                task.subtasks.filter(id=st_id).update(**st)
                keep.append(st_id)
            else:
                keep.append(m.SubTask.objects.create(task=task, **st).id)
        task.subtasks.exclude(id__in=keep).delete()

    def create(self, validated):
        subtasks = validated.pop("subtasks", None)
        tag_names = validated.pop("tag_names", None)
        user = validated["user"]
        if validated.get("status") == "completed":
            validated["completed_at"] = timezone.now()
        task = m.Task.objects.create(**validated)
        self._save_subtasks(task, subtasks)
        _apply_tags(task, tag_names, user)
        m.TaskHistory.objects.create(task=task, from_status="", to_status=task.status)
        return task

    def update(self, instance, validated):
        subtasks = validated.pop("subtasks", None)
        tag_names = validated.pop("tag_names", None)
        old_status = instance.status
        task = super().update(instance, validated)
        if task.status != old_status:
            task.completed_at = timezone.now() if task.status == "completed" else None
            task.save(update_fields=["completed_at"])
            m.TaskHistory.objects.create(task=task, from_status=old_status, to_status=task.status)
        if "reminder_at" in validated:
            task.reminder_sent = False
            task.save(update_fields=["reminder_sent"])
        self._save_subtasks(task, subtasks)
        _apply_tags(task, tag_names, task.user)
        return task


class TaskHistorySerializer(serializers.ModelSerializer):
    task_title = serializers.CharField(source="task.title", read_only=True)

    class Meta:
        model = m.TaskHistory
        fields = ["id", "task", "task_title", "from_status", "to_status", "changed_at"]


class MilestoneSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False)

    class Meta:
        model = m.ProjectMilestone
        fields = ["id", "title", "due_date", "completed", "completed_at", "order"]
        read_only_fields = ["completed_at"]


class GoalMilestoneSerializer(MilestoneSerializer):
    class Meta(MilestoneSerializer.Meta):
        model = m.GoalMilestone


def _save_milestones(parent, items, model, fk):
    if items is None:
        return
    keep = []
    for i, ms in enumerate(items):
        ms_id = ms.pop("id", None)
        ms.setdefault("order", i)
        ms["completed_at"] = timezone.now() if ms.get("completed") else None
        existing = model.objects.filter(**{fk: parent, "id": ms_id}).first() if ms_id else None
        if existing:
            if existing.completed and ms.get("completed"):
                ms["completed_at"] = existing.completed_at
            model.objects.filter(id=existing.id).update(**ms)
            keep.append(existing.id)
        else:
            keep.append(model.objects.create(**{fk: parent}, **ms).id)
    model.objects.filter(**{fk: parent}).exclude(id__in=keep).delete()


class ProjectSerializer(OwnedSerializer):
    milestones = MilestoneSerializer(many=True, required=False)
    progress = serializers.IntegerField(read_only=True)
    task_count = serializers.SerializerMethodField()
    open_task_count = serializers.SerializerMethodField()
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)

    class Meta(OwnedSerializer.Meta):
        model = m.Project

    def get_task_count(self, obj):
        return obj.tasks.count()

    def get_open_task_count(self, obj):
        return obj.tasks.filter(status__in=["pending", "in_progress"]).count()

    def create(self, validated):
        ms = validated.pop("milestones", None)
        project = m.Project.objects.create(**validated)
        _save_milestones(project, ms, m.ProjectMilestone, "project")
        return project

    def update(self, instance, validated):
        ms = validated.pop("milestones", None)
        project = super().update(instance, validated)
        _save_milestones(project, ms, m.ProjectMilestone, "project")
        return project


class GoalSerializer(OwnedSerializer):
    milestones = GoalMilestoneSerializer(many=True, required=False)
    progress = serializers.IntegerField(read_only=True)
    linked_task_count = serializers.SerializerMethodField()

    class Meta(OwnedSerializer.Meta):
        model = m.Goal
        read_only_fields = ["achieved_at"]

    def get_linked_task_count(self, obj):
        return obj.tasks.count()

    def create(self, validated):
        ms = validated.pop("milestones", None)
        goal = m.Goal.objects.create(**validated)
        _save_milestones(goal, ms, m.GoalMilestone, "goal")
        return goal

    def update(self, instance, validated):
        ms = validated.pop("milestones", None)
        old = instance.status
        goal = super().update(instance, validated)
        if goal.status != old:
            goal.achieved_at = timezone.now() if goal.status == "achieved" else None
            goal.save(update_fields=["achieved_at"])
        _save_milestones(goal, ms, m.GoalMilestone, "goal")
        return goal


class HabitSerializer(OwnedSerializer):
    stats = serializers.SerializerMethodField()

    class Meta(OwnedSerializer.Meta):
        model = m.Habit

    def validate_weekdays(self, value):
        if any((not isinstance(d, int)) or d < 0 or d > 6 for d in value):
            raise serializers.ValidationError("Weekdays must be integers 0 (Mon) to 6 (Sun).")
        return sorted(set(value))

    def get_stats(self, obj):
        from .services import habit_stats
        return habit_stats(obj)


class HabitLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = m.HabitLog
        fields = ["id", "habit", "date", "completed", "note"]


class SubjectSerializer(OwnedSerializer):
    stats = serializers.SerializerMethodField()

    class Meta(OwnedSerializer.Meta):
        model = m.Subject

    def get_stats(self, obj):
        from django.db.models import Sum
        week_ago = timezone.now() - timezone.timedelta(days=7)
        done = obj.sessions.filter(status="completed")
        return {
            "total_minutes": done.aggregate(s=Sum("actual_minutes"))["s"] or 0,
            "week_minutes": done.filter(ended_at__gte=week_ago).aggregate(s=Sum("actual_minutes"))["s"] or 0,
            "open_assignments": obj.assignments.filter(status__in=["not_started", "in_progress"]).count(),
            "upcoming_exams": obj.exams.filter(date__gte=timezone.now()).count(),
        }


class StudySessionSerializer(OwnedSerializer):
    subject_name = serializers.CharField(source="subject.name", read_only=True, default=None)
    subject_color = serializers.CharField(source="subject.color", read_only=True, default=None)

    class Meta(OwnedSerializer.Meta):
        model = m.StudySession

    def validate(self, attrs):
        if attrs.get("status") == "completed" and not attrs.get("ended_at") and not (self.instance and self.instance.ended_at):
            attrs["ended_at"] = timezone.now()
        if attrs.get("status") == "completed" and not attrs.get("actual_minutes") and not (self.instance and self.instance.actual_minutes):
            attrs["actual_minutes"] = attrs.get("planned_minutes") or (self.instance.planned_minutes if self.instance else 0)
        return attrs


class AssignmentSerializer(OwnedSerializer):
    subject_name = serializers.CharField(source="subject.name", read_only=True, default=None)
    subject_color = serializers.CharField(source="subject.color", read_only=True, default=None)

    class Meta(OwnedSerializer.Meta):
        model = m.Assignment


class ExamSerializer(OwnedSerializer):
    subject_name = serializers.CharField(source="subject.name", read_only=True, default=None)
    subject_color = serializers.CharField(source="subject.color", read_only=True, default=None)

    class Meta(OwnedSerializer.Meta):
        model = m.Exam

    def validate_preparation(self, v):
        if v > 100:
            raise serializers.ValidationError("Preparation must be 0–100.")
        return v


class RevisionPlanItemSerializer(OwnedSerializer):
    class Meta(OwnedSerializer.Meta):
        model = m.RevisionPlanItem


class CalendarEventSerializer(OwnedSerializer):
    class Meta(OwnedSerializer.Meta):
        model = m.CalendarEvent
        read_only_fields = ["reminder_sent", "external_id", "external_source"]

    def validate(self, attrs):
        start = attrs.get("start", getattr(self.instance, "start", None))
        end = attrs.get("end", getattr(self.instance, "end", None))
        if start and end and end < start:
            raise serializers.ValidationError({"end": "End must be after start."})
        return attrs


class AttachmentSerializer(OwnedSerializer):
    url = serializers.SerializerMethodField()

    class Meta(OwnedSerializer.Meta):
        model = m.Attachment
        exclude = ["user", "extracted_text"]
        read_only_fields = ["original_name", "size", "content_type"]

    def get_url(self, obj):
        return f"/api/attachments/{obj.id}/download/"


class NoteSerializer(OwnedSerializer):
    tag_names = TagNamesField(required=False, write_only=True)
    tags = serializers.SerializerMethodField()
    attachments = AttachmentSerializer(many=True, read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)

    class Meta(OwnedSerializer.Meta):
        model = m.Note
        read_only_fields = ["created_by_ai"]

    def get_tags(self, obj):
        return [t.name for t in obj.tags.all()]

    def validate_content(self, value):
        from .sanitize import clean_html
        return clean_html(value)

    def create(self, validated):
        tag_names = validated.pop("tag_names", None)
        user = validated["user"]
        note = m.Note.objects.create(**validated)
        _apply_tags(note, tag_names, user)
        return note

    def update(self, instance, validated):
        tag_names = validated.pop("tag_names", None)
        note = super().update(instance, validated)
        _apply_tags(note, tag_names, note.user)
        return note


class JournalEntrySerializer(OwnedSerializer):
    class Meta(OwnedSerializer.Meta):
        model = m.JournalEntry


class NotificationSerializer(OwnedSerializer):
    class Meta(OwnedSerializer.Meta):
        model = m.Notification


class ActivityLogSerializer(OwnedSerializer):
    class Meta(OwnedSerializer.Meta):
        model = m.ActivityLog
