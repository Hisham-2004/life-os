"""Planner + accounts API tests."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from planner import models as pm

User = get_user_model()


class Base(TestCase):
    def setUp(self):
        from django.core.cache import cache
        cache.clear()
        self.c = APIClient()
        r = self.c.post("/api/auth/register/", {"username": "hisham", "email": "h@example.com", "password": "Str0ng-pass!x", "display_name": "Hisham"}, format="json")
        assert r.status_code == 201, r.content
        self.user = User.objects.get(username="hisham")
        self.c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")

    def other_client(self):
        c = APIClient()
        r = c.post("/api/auth/register/", {"username": "intruder", "email": "x@example.com", "password": "Str0ng-pass!y"}, format="json")
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
        return c


class AuthTests(Base):
    def test_login_and_me(self):
        c = APIClient()
        r = c.post("/api/auth/login/", {"username": "hisham", "password": "Str0ng-pass!x"}, format="json")
        self.assertEqual(r.status_code, 200)
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
        me = c.get("/api/auth/me/")
        self.assertEqual(me.data["profile"]["display_name"], "Hisham")
        self.assertEqual(me.data["settings"]["theme"], "dark")

    def test_protected_routes(self):
        self.assertEqual(APIClient().get("/api/tasks/").status_code, 401)

    def test_any_password_accepted_but_not_empty(self):
        self.assertEqual(APIClient().post("/api/auth/register/", {"username": "u2", "password": "123"}, format="json").status_code, 201)
        self.assertEqual(APIClient().post("/api/auth/register/", {"username": "u3", "password": ""}, format="json").status_code, 400)

    def test_password_hashed(self):
        self.assertNotIn("Str0ng", self.user.password)
        self.assertTrue(self.user.password.startswith(("pbkdf2", "argon2", "scrypt")))


class TaskTests(Base):
    def test_crud_subtasks_tags_and_history(self):
        r = self.c.post("/api/tasks/", {"title": "Write report", "priority": "high", "tag_names": ["uni", "writing"],
                                        "subtasks": [{"title": "Outline"}, {"title": "Draft"}],
                                        "deadline": (timezone.now() + timedelta(days=1)).isoformat()}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        tid = r.data["id"]
        self.assertEqual(sorted(r.data["tags"]), ["uni", "writing"])
        self.assertEqual(len(r.data["subtasks"]), 2)
        r = self.c.patch(f"/api/tasks/{tid}/", {"subtasks": [{"id": r.data["subtasks"][0]["id"], "title": "Outline", "completed": True}]}, format="json")
        self.assertEqual(len(r.data["subtasks"]), 1)
        self.assertTrue(r.data["subtasks"][0]["completed"])
        r = self.c.post(f"/api/tasks/{tid}/complete/")
        self.assertEqual(r.data["status"], "completed")
        self.assertIsNotNone(r.data["completed_at"])
        self.assertEqual(pm.TaskHistory.objects.filter(task_id=tid).count(), 2)
        self.assertEqual(self.c.delete(f"/api/tasks/{tid}/").status_code, 204)

    def test_deadline_before_start_rejected(self):
        now = timezone.now()
        r = self.c.post("/api/tasks/", {"title": "x", "start_date": now.isoformat(), "deadline": (now - timedelta(days=1)).isoformat()}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_recurring_spawns_next(self):
        dl = timezone.now() + timedelta(hours=2)
        r = self.c.post("/api/tasks/", {"title": "Daily review", "recurrence": "daily", "deadline": dl.isoformat()}, format="json")
        self.c.post(f"/api/tasks/{r.data['id']}/complete/")
        nxt = pm.Task.objects.filter(title="Daily review", status="pending").first()
        self.assertIsNotNone(nxt)
        self.assertEqual(nxt.deadline, dl + timedelta(days=1))

    def test_overdue_view_and_filters(self):
        self.c.post("/api/tasks/", {"title": "Late", "deadline": (timezone.now() - timedelta(days=1)).isoformat()}, format="json")
        self.c.post("/api/tasks/", {"title": "Fine", "deadline": (timezone.now() + timedelta(days=1)).isoformat()}, format="json")
        r = self.c.get("/api/tasks/?view=overdue")
        self.assertEqual([t["title"] for t in r.data], ["Late"])
        self.assertTrue(r.data[0]["is_overdue"])
        r = self.c.get("/api/tasks/?search=Fin")
        self.assertEqual(len(r.data), 1)

    def test_reorder_and_bulk(self):
        ids = [self.c.post("/api/tasks/", {"title": f"T{i}"}, format="json").data["id"] for i in range(3)]
        self.c.post("/api/tasks/reorder/", {"items": [{"id": ids[0], "position": 5, "status": "in_progress"}]}, format="json")
        self.assertEqual(pm.Task.objects.get(id=ids[0]).status, "in_progress")
        r = self.c.post("/api/tasks/bulk/", {"ids": ids, "action": "set_priority", "value": "high"}, format="json")
        self.assertEqual(r.data["affected"], 3)
        self.c.post("/api/tasks/bulk/", {"ids": ids[:2], "action": "complete"}, format="json")
        self.assertEqual(pm.Task.objects.filter(status="completed").count(), 2)

    def test_duplicate_and_export(self):
        tid = self.c.post("/api/tasks/", {"title": "Dup me", "subtasks": [{"title": "a"}]}, format="json").data["id"]
        r = self.c.post(f"/api/tasks/{tid}/duplicate/")
        self.assertEqual(r.data["title"], "Dup me (copy)")
        self.assertEqual(len(r.data["subtasks"]), 1)
        csv = self.c.get("/api/tasks/export/")
        self.assertIn(b"Dup me", csv.content)

    def test_isolation_between_users(self):
        tid = self.c.post("/api/tasks/", {"title": "Mine"}, format="json").data["id"]
        other = self.other_client()
        self.assertEqual(other.get(f"/api/tasks/{tid}/").status_code, 404)
        self.assertEqual(other.get("/api/tasks/").data, [])
        # cannot attach another user's project
        pid = self.c.post("/api/projects/", {"title": "Secret"}, format="json").data["id"]
        r = other.post("/api/tasks/", {"title": "x", "project": pid}, format="json")
        self.assertEqual(r.status_code, 400)


class ModuleTests(Base):
    def test_project_progress_and_milestones(self):
        r = self.c.post("/api/projects/", {"title": "Portfolio", "milestones": [{"title": "Design"}, {"title": "Launch"}]}, format="json")
        pid = r.data["id"]
        self.assertEqual(len(r.data["milestones"]), 2)
        for i in range(4):
            t = self.c.post("/api/tasks/", {"title": f"t{i}", "project": pid}, format="json").data["id"]
            if i < 1:
                self.c.post(f"/api/tasks/{t}/complete/")
        self.assertEqual(self.c.get(f"/api/projects/{pid}/").data["progress"], 25)
        rep = self.c.get(f"/api/projects/{pid}/report/")
        self.assertEqual(rep.data["tasks_by_status"]["completed"], 1)

    def test_goal_progress(self):
        g = self.c.post("/api/goals/", {"title": "Learn Python", "kind": "academic", "milestones": [{"title": "Basics", "completed": True}, {"title": "OOP"}]}, format="json").data
        self.assertEqual(g["progress"], 50)
        g2 = self.c.post("/api/goals/", {"title": "Read more", "manual_progress": 30}, format="json").data
        self.assertEqual(g2["progress"], 30)
        r = self.c.patch(f"/api/goals/{g2['id']}/", {"status": "achieved"}, format="json")
        self.assertIsNotNone(r.data["achieved_at"])

    def test_habit_streaks(self):
        h = self.c.post("/api/habits/", {"name": "Read"}, format="json").data
        habit = pm.Habit.objects.get(id=h["id"])
        pm.Habit.objects.filter(id=habit.id).update(created_at=timezone.now() - timedelta(days=10))
        today = timezone.localdate()
        for i in range(1, 4):
            pm.HabitLog.objects.create(habit=habit, date=today - timedelta(days=i))
        r = self.c.get(f"/api/habits/{habit.id}/")
        self.assertEqual(r.data["stats"]["current_streak"], 3)
        r = self.c.post(f"/api/habits/{habit.id}/toggle/", {}, format="json")
        self.assertTrue(r.data["completed"])
        self.assertEqual(r.data["stats"]["current_streak"], 4)
        r = self.c.post(f"/api/habits/{habit.id}/toggle/", {}, format="json")
        self.assertFalse(r.data["completed"])
        future = (today + timedelta(days=2)).isoformat()
        self.assertEqual(self.c.post(f"/api/habits/{habit.id}/toggle/", {"date": future}, format="json").status_code, 400)

    def test_study_flow(self):
        sid = self.c.post("/api/subjects/", {"name": "Algorithms", "code": "CSE 221"}, format="json").data["id"]
        r = self.c.post("/api/study-sessions/log/", {"subject": sid, "minutes": 50, "mode": "pomodoro"}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.c.get(f"/api/subjects/{sid}/").data["stats"]["total_minutes"], 50)
        self.c.post("/api/exams/", {"title": "Midterm", "subject": sid, "date": (timezone.now() + timedelta(days=5)).isoformat()}, format="json")
        self.c.post("/api/assignments/", {"title": "Lab 3", "subject": sid, "due_at": (timezone.now() + timedelta(days=2)).isoformat()}, format="json")
        d = self.c.get("/api/dashboard/").data
        self.assertEqual(d["study"]["today_minutes"], 50)
        self.assertTrue(any(x["type"] == "exam" for x in d["deadlines"]))

    def test_calendar_conflicts_recurrence_and_slots(self):
        base = timezone.localtime().replace(hour=10, minute=0, second=0, microsecond=0) + timedelta(days=1)
        self.c.post("/api/events/", {"title": "Class", "start": base.isoformat(), "end": (base + timedelta(hours=1)).isoformat(), "recurrence": "weekly"}, format="json")
        r = self.c.post("/api/events/conflicts/", {"start": (base + timedelta(minutes=30)).isoformat(), "end": (base + timedelta(hours=2)).isoformat()}, format="json")
        self.assertEqual(len(r.data), 1)
        nxt = base + timedelta(days=7)
        r = self.c.post("/api/events/conflicts/", {"start": nxt.isoformat(), "end": (nxt + timedelta(minutes=30)).isoformat()}, format="json")
        self.assertEqual(len(r.data), 1, "recurring occurrence should conflict")
        rng = self.c.get("/api/events/range/", {"start": (base - timedelta(days=1)).isoformat(), "end": (base + timedelta(days=15)).isoformat()})
        self.assertEqual(sum(1 for i in rng.data if i["source"] == "event"), 3)
        slots = self.c.get("/api/events/free_slots/", {"date": base.date().isoformat(), "duration": 60}).data
        self.assertTrue(all(not (s["start"] < (base + timedelta(hours=1)) and s["end"] > base) for s in [{"start": _p(x["start"]), "end": _p(x["end"])} for x in slots]))
        bad = self.c.post("/api/events/", {"title": "bad", "start": base.isoformat(), "end": (base - timedelta(hours=1)).isoformat()}, format="json")
        self.assertEqual(bad.status_code, 400)

    def test_notes_sanitized_and_journal(self):
        r = self.c.post("/api/notes/", {"title": "N", "content": "<p>ok</p><script>alert(1)</script><a href='javascript:x'>x</a>", "tag_names": ["a"]}, format="json")
        self.assertNotIn("script", r.data["content"])
        self.assertNotIn("javascript", r.data["content"])
        j = self.c.post("/api/journal/", {"content": "Good day", "mood": 4}, format="json")
        self.assertEqual(j.status_code, 201)
        self.assertEqual(len(self.c.get("/api/journal/moods/").data), 1)

    def test_attachment_upload_extracts_text(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        f = SimpleUploadedFile("notes.md", b"# Hello\nThis is the syllabus.", content_type="text/markdown")
        r = self.c.post("/api/attachments/", {"file": f}, format="multipart")
        self.assertEqual(r.status_code, 201, r.content)
        a = pm.Attachment.objects.get(id=r.data["id"])
        self.assertIn("syllabus", a.extracted_text)
        dl = self.c.get(f"/api/attachments/{a.id}/download/")
        self.assertEqual(dl.status_code, 200)
        self.assertEqual(self.other_client().get(f"/api/attachments/{a.id}/download/").status_code, 404)
        bad = SimpleUploadedFile("x.exe", b"MZ", content_type="application/octet-stream")
        self.assertEqual(self.c.post("/api/attachments/", {"file": bad}, format="multipart").status_code, 400)

    def test_dashboard_score_definition(self):
        d = self.c.get("/api/dashboard/").data
        self.assertIsNone(d["today"]["score"], "No data must show no score, not zero")
        t = self.c.post("/api/tasks/", {"title": "x", "deadline": timezone.now().isoformat()}, format="json").data["id"]
        self.c.post(f"/api/tasks/{t}/complete/")
        d = self.c.get("/api/dashboard/").data
        self.assertEqual(d["today"]["score"], 100)

    def test_analytics_and_export(self):
        t = self.c.post("/api/tasks/", {"title": "x"}, format="json").data["id"]
        self.c.post(f"/api/tasks/{t}/complete/")
        a = self.c.get("/api/analytics/?days=30").data
        self.assertEqual(a["summary"]["tasks_completed"], 1)
        self.assertIn("score", a["definitions"])
        self.assertEqual(len(a["daily"]), 30)
        self.assertIn(b"tasks_completed", self.c.get("/api/analytics/export/").content)

    def test_notifications_generated(self):
        self.c.post("/api/tasks/", {"title": "Call", "reminder_at": (timezone.now() - timedelta(minutes=1)).isoformat(),
                                    "deadline": (timezone.now() + timedelta(hours=3)).isoformat()}, format="json")
        r = self.c.get("/api/notifications/")
        titles = [n["title"] for n in r.data["results"]]
        self.assertIn("Reminder: Call", titles)
        self.assertTrue(any(t.startswith("Due within 24h") for t in titles))
        n_before = len(titles)
        self.assertEqual(len(self.c.get("/api/notifications/").data["results"]), n_before, "notifications must be deduplicated")
        self.c.post("/api/notifications/mark_all_read/")
        self.assertEqual(self.c.get("/api/notifications/").data["unread"], 0)

    def test_global_search(self):
        self.c.post("/api/tasks/", {"title": "Quantum homework"}, format="json")
        self.c.post("/api/notes/", {"title": "Quantum notes", "content": ""}, format="json")
        r = self.c.get("/api/search/?q=quantum")
        self.assertEqual({x["type"] for x in r.data["results"]}, {"task", "note"})

    def test_backup_roundtrip(self):
        pid = self.c.post("/api/projects/", {"title": "P", "milestones": [{"title": "M"}]}, format="json").data["id"]
        self.c.post("/api/tasks/", {"title": "T", "project": pid, "tag_names": ["x"], "subtasks": [{"title": "s"}]}, format="json")
        h = self.c.post("/api/habits/", {"name": "H"}, format="json").data["id"]
        self.c.post(f"/api/habits/{h}/toggle/", {}, format="json")
        dump = self.c.get("/api/auth/export/")
        import json as _j
        payload = _j.loads(dump.content)
        pm.Task.objects.all().delete()
        r = self.c.post("/api/auth/import/", {**payload, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        t = pm.Task.objects.get(title="T")
        self.assertEqual(t.project.title, "P")
        self.assertEqual([x.name for x in t.tags.all()], ["x"])
        self.assertEqual(t.subtasks.count(), 1)
        self.assertEqual(pm.HabitLog.objects.filter(habit__user=self.user).count(), 1)


def _p(s):
    from django.utils.dateparse import parse_datetime
    return parse_datetime(s) if isinstance(s, str) else s
