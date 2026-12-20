"""Full data export (JSON backup) and restore with primary-key remapping."""
import json

from django.db import transaction
from django.utils import timezone

from aria import models as am
from planner import models as pm

# (model, path from model to user) in dependency order
MODELS = [
    (pm.Category, "user"), (pm.Tag, "user"), (pm.Project, "user"), (pm.ProjectMilestone, "project__user"),
    (pm.Goal, "user"), (pm.GoalMilestone, "goal__user"), (pm.Task, "user"), (pm.SubTask, "task__user"),
    (pm.TaskHistory, "task__user"), (pm.Habit, "user"), (pm.HabitLog, "habit__user"), (pm.Subject, "user"),
    (pm.StudySession, "user"), (pm.Assignment, "user"), (pm.Exam, "user"), (pm.RevisionPlanItem, "user"),
    (pm.CalendarEvent, "user"), (pm.Note, "user"), (pm.JournalEntry, "user"),
    (am.UserMemory, "user"), (am.Conversation, "user"), (am.Message, "conversation__user"),
]
SKIP_FIELDS = {"user"}
VERSION = 1


def _label(model):
    return f"{model._meta.app_label}.{model.__name__}"


def export_user_data(user):
    out = {"format": "lifeos-backup", "version": VERSION, "exported_at": timezone.now().isoformat(), "username": user.username, "data": {}}
    for model, path in MODELS:
        rows = []
        for obj in model.objects.filter(**{path: user}).order_by("pk"):
            row = {"pk": obj.pk}
            for f in model._meta.concrete_fields:
                if f.primary_key or f.name in SKIP_FIELDS:
                    continue
                if f.is_relation:
                    row[f.attname] = getattr(obj, f.attname)
                else:
                    v = getattr(obj, f.attname)
                    row[f.name] = v.isoformat() if hasattr(v, "isoformat") else (str(v) if f.get_internal_type() == "DecimalField" and v is not None else v)
                    if f.get_internal_type() == "FileField":
                        row[f.name] = str(v)
            for m2m in model._meta.many_to_many:
                row[m2m.name] = list(getattr(obj, m2m.name).values_list("pk", flat=True))
            rows.append(row)
        out["data"][_label(model)] = rows
    st = getattr(user, "settings", None)
    if st:
        out["settings"] = {f.name: getattr(st, f.name) for f in st._meta.concrete_fields if f.name not in ("id", "user", "updated_at")}
    return out


@transaction.atomic
def restore_user_data(user, payload, replace=True):
    if payload.get("format") != "lifeos-backup":
        raise ValueError("Not a LIFE OS backup file.")
    if replace:
        for model, path in reversed(MODELS):
            model.objects.filter(**{path: user}).delete()
    idmap = {}  # label -> {old: new}
    counts = {}
    for model, path in MODELS:
        label = _label(model)
        idmap[label] = {}
        rows = payload.get("data", {}).get(label, [])
        m2m_names = {m.name: m for m in model._meta.many_to_many}
        for row in rows:
            row = dict(row)
            old_pk = row.pop("pk")
            m2m_vals = {k: row.pop(k) for k in list(row) if k in m2m_names}
            kwargs = {}
            for f in model._meta.concrete_fields:
                if f.primary_key:
                    continue
                if f.name == "user":
                    kwargs["user"] = user
                    continue
                if f.is_relation:
                    old = row.get(f.attname)
                    if old is None:
                        kwargs[f.attname] = None
                    else:
                        target = _label(f.related_model)
                        if target in idmap:
                            kwargs[f.attname] = idmap[target].get(old)
                        else:
                            kwargs[f.attname] = None
                    continue
                if f.name in row:
                    v = row[f.name]
                    if v is not None and f.get_internal_type() in ("DateTimeField", "DateField", "TimeField") and isinstance(v, str):
                        v = f.to_python(v)
                    kwargs[f.name] = v
            # required FKs that could not be mapped -> skip row
            if any(kwargs.get(f.attname) is None and not f.null for f in model._meta.concrete_fields if f.is_relation and f.name != "user"):
                continue
            auto_fields = [f for f in model._meta.concrete_fields if getattr(f, "auto_now", False) or getattr(f, "auto_now_add", False)]
            obj = model(**kwargs)
            obj.save()
            # preserve original timestamps
            stamp = {f.name: kwargs[f.name] for f in auto_fields if kwargs.get(f.name)}
            if stamp:
                model.objects.filter(pk=obj.pk).update(**stamp)
            idmap[label][old_pk] = obj.pk
            for name, vals in m2m_vals.items():
                target = _label(m2m_names[name].related_model)
                getattr(obj, name).set([idmap[target][v] for v in vals if v in idmap.get(target, {})])
        counts[label] = len(idmap[label])
    if payload.get("settings") and hasattr(user, "settings"):
        for k, v in payload["settings"].items():
            if hasattr(user.settings, k):
                setattr(user.settings, k, v)
        user.settings.save()
    return counts


def export_json_bytes(user):
    return json.dumps(export_user_data(user), ensure_ascii=False, indent=1, default=str).encode()
