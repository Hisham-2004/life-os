"""Raichu engine, tools, permissions, approvals, revert and Agent Mode — using a scripted provider (no network)."""
import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from aria import models as am
from aria.providers import LLMResponse, set_provider_override
from planner import models as pm

User = get_user_model()


class ScriptedProvider:
    """Plays back a list of responses. Each item: str (final text) or list of (tool_name, input) calls."""
    name = "scripted"
    model = "scripted"

    def __init__(self, script):
        self.script = script
        self.calls = []

    def stream(self, system, messages, tools, max_tokens=4096):
        self.calls.append({"system": system, "messages": messages, "tools": [t["name"] for t in tools]})
        item = self.script.pop(0) if self.script else "Done."
        if callable(item):
            item = item(messages)
        if isinstance(item, str):
            yield ("text", item)
            yield ("final", LLMResponse(blocks=[{"type": "text", "text": item}], stop_reason="end_turn"))
        else:
            blocks = [{"type": "tool_use", "id": f"tu_{len(self.calls)}_{i}", "name": n, "input": inp} for i, (n, inp) in enumerate(item)]
            yield ("final", LLMResponse(blocks=blocks, stop_reason="tool_use"))


def sse_events(resp):
    body = b"".join(resp.streaming_content).decode()
    return [json.loads(line[6:]) for line in body.split("\n") if line.startswith("data: ")]


class AriaBase(TestCase):
    def setUp(self):
        from django.core.cache import cache
        cache.clear()
        self.c = APIClient()
        r = self.c.post("/api/auth/register/", {"username": "hisham", "password": "Str0ng-pass!x"}, format="json")
        self.user = User.objects.get(username="hisham")
        self.c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")

    def tearDown(self):
        set_provider_override(None)

    def use(self, script):
        p = ScriptedProvider(script)
        set_provider_override(lambda: p)
        return p

    def chat(self, text, conv=None):
        return sse_events(self.c.post("/api/aria/chat/", {"message": text, "conversation": conv}, format="json"))


class ChatTests(AriaBase):
    def test_not_configured_is_honest(self):
        with override_settings(ANTHROPIC_API_KEY="", AI_PROVIDER="anthropic"):
            ev = self.chat("hello")
        self.assertEqual(ev[-1]["type"], "error")
        self.assertIn("not configured", ev[-1]["error"])

    def test_tool_loop_creates_real_task_and_verifies(self):
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        p = self.use([[("create_task", {"title": "Submit lab report", "priority": "high", "deadline": f"{tomorrow}T21:00", "tags": ["uni"]})],
                      "Created **Submit lab report** for tomorrow 9 PM."])
        ev = self.chat("আগামীকাল রাত ৯টায় lab report জমা দেওয়ার task বানাও")
        types = [e["type"] for e in ev]
        self.assertIn("tool_call", types)
        res = next(e for e in ev if e["type"] == "tool_result")
        self.assertTrue(res["ok"])
        t = pm.Task.objects.get(title="Submit lab report")
        self.assertTrue(t.created_by_ai)
        self.assertEqual(timezone.localtime(t.deadline).hour, 21)
        self.assertEqual(am.AIActionLog.objects.filter(tool_name="create_task", outcome="success").count(), 1)
        # second model call received the tool result
        self.assertEqual(p.calls[1]["messages"][-1]["content"][0]["type"], "tool_result")
        self.assertNotIn("submit_plan", p.calls[0]["tools"])
        conv = am.Conversation.objects.get()
        self.assertTrue(conv.title.startswith("আগামীকাল"))
        msgs = self.c.get(f"/api/conversations/{conv.id}/messages/").data
        tool_block = next(b for m in msgs for b in m["blocks"] if b["type"] == "tool_use")
        self.assertTrue(tool_block["result"]["ok"])

    def test_tool_errors_are_reported_not_hidden(self):
        self.use([[("update_task", {"task_id": 999, "priority": "low"})], "That task doesn't exist."])
        ev = self.chat("make task 999 low priority")
        res = next(e for e in ev if e["type"] == "tool_result")
        self.assertFalse(res["ok"])
        self.assertIn("not found", res["result"]["error"])

    def test_deletion_requires_approval_then_executes(self):
        t = pm.Task.objects.create(user=self.user, title="Old task")
        self.use([[("delete_task", {"task_id": t.id})], "Waiting for your approval."])
        ev = self.chat("delete old task")
        res = next(e for e in ev if e["type"] == "tool_result")
        self.assertEqual(res["result"]["status"], "pending_approval")
        self.assertTrue(pm.Task.objects.filter(id=t.id).exists(), "must not delete before approval")
        appr = am.ApprovalRequest.objects.get()
        self.assertIn("Old task", appr.summary)
        r = self.c.post(f"/api/approvals/{appr.id}/approve/")
        self.assertEqual(r.data["status"], "executed")
        self.assertFalse(pm.Task.objects.filter(id=t.id).exists())
        notice = am.Message.objects.filter(kind="notice").last()
        self.assertIn("Approved and done", notice.text)

    def test_rejection_keeps_data(self):
        t = pm.Task.objects.create(user=self.user, title="Keep me")
        self.use([[("delete_task", {"task_id": t.id})], "ok"])
        self.chat("delete it")
        appr = am.ApprovalRequest.objects.get()
        self.c.post(f"/api/approvals/{appr.id}/reject/")
        self.assertTrue(pm.Task.objects.filter(id=t.id).exists())
        self.assertEqual(am.AIActionLog.objects.get(approval=appr).outcome, "denied")

    def test_restricted_tool_denied(self):
        self.use([[("make_payment", {"description": "pay 500 tk"})], "I can't do payments."])
        ev = self.chat("pay my bill")
        res = next(e for e in ev if e["type"] == "tool_result")
        self.assertFalse(res["ok"])
        self.assertIn("restricted", res["result"]["error"].lower())

    def test_user_can_make_tool_stricter(self):
        self.c.patch("/api/auth/settings/", {"ai_permission_overrides": {"create_task": 2, "delete_task": 1}}, format="json")
        self.user.settings.refresh_from_db()
        self.assertEqual(self.user.settings.ai_permission_overrides, {"create_task": 2, "delete_task": 1})
        self.use([[("create_task", {"title": "Needs ok"})], "ok"])
        self.chat("add task")
        self.assertFalse(pm.Task.objects.filter(title="Needs ok").exists())
        self.assertEqual(am.ApprovalRequest.objects.count(), 1)
        from aria.tools import effective_level
        self.assertEqual(effective_level(self.user, "delete_task"), 2, "overrides can never loosen deletion")

    def test_revert_update(self):
        t = pm.Task.objects.create(user=self.user, title="T", priority="low")
        self.use([[("update_task", {"task_id": t.id, "priority": "high", "title": "T!"})], "done"])
        self.chat("raise priority")
        t.refresh_from_db()
        self.assertEqual((t.title, t.priority), ("T!", "high"))
        act = am.AIActionLog.objects.get(tool_name="update_task")
        r = self.c.post(f"/api/actions/{act.id}/revert/")
        self.assertEqual(r.status_code, 200, r.content)
        t.refresh_from_db()
        self.assertEqual((t.title, t.priority), ("T", "low"))

    def test_reschedule_and_bulk_create_revert(self):
        dl = timezone.now() - timedelta(days=1)
        ids = [pm.Task.objects.create(user=self.user, title=f"u{i}", deadline=dl).id for i in range(3)]
        self.use([[("reschedule_tasks", {"task_ids": ids, "shift_days": 7})], "Moved to next week."])
        self.chat("যেসব কাজ শেষ হয়নি সেগুলো আগামী সপ্তাহে Reorganize করো")
        for i in ids:
            self.assertEqual(pm.Task.objects.get(id=i).deadline, dl + timedelta(days=7))
        act = am.AIActionLog.objects.get(tool_name="reschedule_tasks")
        self.c.post(f"/api/actions/{act.id}/revert/")
        for i in ids:
            self.assertEqual(pm.Task.objects.get(id=i).deadline, dl)

    def test_calendar_conflict_not_silently_created(self):
        start = timezone.localtime().replace(hour=15, minute=0, second=0, microsecond=0) + timedelta(days=1)
        pm.CalendarEvent.objects.create(user=self.user, title="Lab", start=start, end=start + timedelta(hours=2))
        iso = start.strftime("%Y-%m-%dT%H:%M")
        self.use([[("create_calendar_event", {"title": "Meeting", "start": iso, "end": (start + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M")})], "Conflict found."])
        ev = self.chat("meeting tomorrow 3pm")
        res = next(e for e in ev if e["type"] == "tool_result")["result"]
        self.assertFalse(res["created"])
        self.assertEqual(res["conflicts"][0]["title"], "Lab")
        self.assertTrue(res["alternative_slots"])
        self.assertFalse(pm.CalendarEvent.objects.filter(title="Meeting").exists())

    def test_daily_reminder_and_note_and_memory(self):
        today = timezone.localdate().isoformat()
        self.use([[("create_reminder", {"title": "Daily Review", "remind_at": f"{today}T22:00", "recurrence": "daily"}),
                   ("create_note", {"title": "Plan", "content_markdown": "# Week\n- [ ] item **bold**", "tags": ["plan"]}),
                   ("save_memory", {"content": "Prefers studying at night", "category": "routine", "user_requested": False})], "Done"])
        self.chat("remind me daily at 10pm, save my plan")
        t = pm.Task.objects.get(title="Daily Review")
        self.assertEqual(t.recurrence, "daily")
        self.assertEqual(timezone.localtime(t.reminder_at).hour, 22)
        n = pm.Note.objects.get(title="Plan")
        self.assertIn("<strong>bold</strong>", n.content)
        mem = am.UserMemory.objects.get()
        self.assertEqual(mem.status, "suggested", "unrequested memories need approval")

    def test_memory_disabled_blocks_saving_and_prompt(self):
        am.UserMemory.objects.create(user=self.user, content="Likes tea", category="preference")
        self.c.patch("/api/auth/settings/", {"memory_enabled": False}, format="json")
        p = self.use([[("save_memory", {"content": "x likes y", "category": "other", "user_requested": True})], "ok"])
        ev = self.chat("remember x")
        self.assertFalse(next(e for e in ev if e["type"] == "tool_result")["ok"])
        self.assertNotIn("Likes tea", p.calls[0]["system"])

    def test_history_continuity(self):
        self.use(["Hi Hisham!"])
        ev = self.chat("hello")
        conv = ev[0]["conversation"]
        p = self.use(["Second answer"])
        self.chat("again", conv)
        roles = [m["role"] for m in p.calls[0]["messages"]]
        self.assertEqual(roles, ["user", "assistant", "user"])


@override_settings(AGENT_SYNC_FOR_TESTS=True)
class AgentTests(AriaBase):
    def plan_script(self):
        start = timezone.localdate() + timedelta(days=1)
        steps = [{"title": "Create project", "instruction": "Create project Python in 30 days"},
                 {"title": "Create tasks", "instruction": "Create week 1 tasks"}]
        return [
            [("get_overview", {})],
            [("submit_plan", {"title": "Learn Python in 30 days", "summary": "## Roadmap\n4 weeks", "steps": steps})],
            "Plan submitted.",
            # step 1
            [("create_project", {"title": "Python in 30 days", "milestones": [{"title": "Basics"}]})],
            "Created project #1.",
            # step 2
            [("create_tasks_bulk", {"tasks": [{"title": f"Day {i}: lesson", "deadline": f"{start + timedelta(days=i)}T20:00"} for i in range(3)]})],
            "Created 3 tasks.",
        ]

    def test_full_agent_lifecycle(self):
        self.use(self.plan_script())
        r = self.c.post("/api/agent-jobs/", {"objective": "আগামী ৩০ দিনের মধ্যে Python শেখার একটা সম্পূর্ণ পরিকল্পনা তৈরি করো এবং আমার Progress Track করো।"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        job = am.AIAgentJob.objects.get()
        self.assertEqual(job.status, "awaiting_plan_approval")
        self.assertEqual(job.steps.count(), 2)
        self.assertFalse(pm.Project.objects.exists(), "nothing executes before plan approval")
        appr = am.ApprovalRequest.objects.get(kind="plan")
        self.c.post(f"/api/approvals/{appr.id}/approve/")
        job.refresh_from_db()
        self.assertEqual(job.status, "monitoring", job.error)
        self.assertEqual(pm.Project.objects.get().title, "Python in 30 days")
        self.assertEqual(len(job.created_objects["task"]), 3)
        self.assertTrue(job.steps.filter(kind="monitor").exists())
        snap = job.steps.get(kind="monitor").tool_calls[0]["result"]
        self.assertEqual((snap["completed"], snap["total_tasks"]), (0, 3))
        self.assertTrue(job.last_report)
        # progress tracking
        pm.Task.objects.filter(id__in=job.created_objects["task"]).update(status="completed", completed_at=timezone.now())
        r = self.c.post(f"/api/agent-jobs/{job.id}/check_progress/")
        self.assertEqual(r.data["status"], "completed")
        # agent conversations are hidden from chat list
        self.assertEqual(self.c.get("/api/conversations/").data, [])

    def test_pause_resume_cancel_and_failure(self):
        self.use([[("submit_plan", {"title": "J", "summary": "s", "steps": [{"title": "a", "instruction": "do a"}]})], "ok"])
        self.c.post("/api/agent-jobs/", {"objective": "Organize my semester completely please"}, format="json")
        job = am.AIAgentJob.objects.get()
        self.assertEqual(job.status, "awaiting_plan_approval")
        # execution with a provider that errors -> step fails, job pauses with honest error
        from aria.providers import ProviderError

        class Boom(ScriptedProvider):
            def stream(self, *a, **k):
                raise ProviderError("API down")
                yield  # pragma: no cover
        set_provider_override(lambda: Boom([]))
        self.c.post(f"/api/approvals/{am.ApprovalRequest.objects.get().id}/approve/")
        job.refresh_from_db()
        self.assertEqual(job.status, "paused")
        self.assertIn("API down", job.error)
        self.assertEqual(job.steps.get().status, "failed")
        self.c.post(f"/api/agent-jobs/{job.id}/resume/")  # still failing -> paused again, attempts recorded
        job.refresh_from_db()
        self.assertEqual(job.status, "paused")
        self.assertEqual(job.steps.get().attempts, 2)
        self.c.post(f"/api/agent-jobs/{job.id}/cancel/")
        job.refresh_from_db()
        self.assertEqual(job.status, "cancelled")

    def test_step_needing_approval_blocks_job(self):
        t = pm.Task.objects.create(user=self.user, title="Obsolete")
        self.use([[("submit_plan", {"title": "Clean", "summary": "s", "steps": [{"title": "delete", "instruction": "delete obsolete"}]})], "ok",
                  [("delete_task", {"task_id": t.id})], "Requested deletion."])
        r = self.c.post("/api/agent-jobs/", {"objective": "Clean up my obsolete tasks", "require_plan_approval": False}, format="json")
        job = am.AIAgentJob.objects.get(id=r.data["id"])
        self.assertEqual(job.status, "awaiting_approval")
        appr = am.ApprovalRequest.objects.get(kind="tool")
        self.assertEqual(appr.step.title, "delete")
        self.c.post(f"/api/approvals/{appr.id}/approve/")
        job.refresh_from_db()
        self.assertEqual(job.status, "completed")
        self.assertFalse(pm.Task.objects.filter(id=t.id).exists())

    def test_worker_status_is_honest(self):
        r = self.c.get("/api/aria/status/")
        self.assertFalse(r.data["worker"]["worker_online"])
        from aria.agent import process_jobs_once
        process_jobs_once()
        self.assertTrue(self.c.get("/api/aria/status/").data["worker"]["worker_online"])


class ProviderFormatTests(TestCase):
    def test_openai_conversion(self):
        from aria.providers import OpenAIProvider
        p = OpenAIProvider.__new__(OpenAIProvider)
        msgs = [{"role": "user", "content": [{"type": "text", "text": "hi"}]},
                {"role": "assistant", "content": [{"type": "text", "text": "x"}, {"type": "tool_use", "id": "a", "name": "get_overview", "input": {}}]},
                {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "a", "content": "{}"}]}]
        out = p._convert("sys", msgs)
        self.assertEqual([m["role"] for m in out], ["system", "user", "assistant", "tool"])
        self.assertEqual(out[2]["tool_calls"][0]["function"]["name"], "get_overview")

    def test_markdown_to_html(self):
        from aria.tools import md_to_html
        h = md_to_html("# T\n\n1. one\n2. two\n- a\n<script>x</script>")
        self.assertIn("<ol>", h)
        self.assertIn("<ul>", h)
        self.assertNotIn("<script>", h)


class GeminiSignatureTests(TestCase):
    def test_thought_signature_round_trip(self):
        from unittest import mock
        from django.test import override_settings
        from aria.providers import OpenAIProvider
        with override_settings(OPENAI_API_KEY="x", OPENAI_MODEL="m"), \
                mock.patch.dict("os.environ", {"OPENAI_BASE_URL": "https://generativelanguage.googleapis.com/v1beta/openai"}):
            p = OpenAIProvider()
            resp = mock.Mock(status_code=200)
            resp.json.return_value = {"choices": [{"message": {"content": None, "tool_calls": [
                {"id": "c1", "type": "function", "function": {"name": "list_tasks", "arguments": "{}"},
                 "extra_content": {"google": {"thought_signature": "SIG"}}}]}}]}
            with mock.patch("aria.providers.requests.post", return_value=resp):
                final = [x for k, x in p.stream("s", [{"role": "user", "content": "hi"}], []) if k == "final"][0]
            self.assertEqual(final.blocks[0]["extra"], {"google": {"thought_signature": "SIG"}})
            msgs = p._convert("s", [{"role": "assistant", "content": final.blocks},
                                    {"role": "assistant", "content": [{"type": "tool_use", "id": "old", "name": "x", "input": {}}]}])
            self.assertEqual(msgs[1]["tool_calls"][0]["extra_content"]["google"]["thought_signature"], "SIG")
            self.assertEqual(msgs[2]["tool_calls"][0]["extra_content"]["google"]["thought_signature"], "skip_thought_signature_validator")
