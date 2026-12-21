"""Raichu conversation engine: builds context, streams the model, runs tools, persists every turn."""
import base64
import json
import logging
import mimetypes

from django.conf import settings
from django.utils import timezone

from planner import models as pm

from . import models as am
from .executor import execute_tool
from .providers import ProviderError, ProviderNotConfigured, get_provider
from .tools import REGISTRY, ToolContext, effective_level, tool_schemas

log = logging.getLogger(__name__)

HISTORY_LIMIT = 40


def system_prompt(user, extra=""):
    now = timezone.localtime()
    st = user.settings
    name = (user.profile.display_name if hasattr(user, "profile") else "") or user.first_name or user.username
    lang = {"en": "Always reply in English.", "bn": "Always reply in Bangla (বাংলা).",
            "auto": "Reply in the language the user writes in (English, Bangla, or Banglish/mixed — mirror them)."}[st.aria_language]

    memories = ""
    if st.memory_enabled:
        mems = am.UserMemory.objects.filter(user=user, status="approved")[:60]
        if mems:
            memories = "\n".join(f"- [{m.category}] {m.content}" for m in mems)

    integ = am.ExternalIntegration.objects.filter(user=user).first()
    integrations = f"Google connected ({integ.account_email}): {', '.join(integ.enabled_services) or 'no services'}" if integ else "No external accounts connected."
    web = "Web search is available (web_search)." if settings.TAVILY_API_KEY else "Web search is NOT configured — say so if the user needs live web info; answer from general knowledge and label it as such."

    approval_tools = ", ".join(n for n in REGISTRY if effective_level(user, n) == 2)
    counts = {
        "open_tasks": pm.Task.objects.filter(user=user, status__in=["pending", "in_progress"]).count(),
        "overdue": pm.Task.objects.filter(user=user, status__in=["pending", "in_progress"], deadline__lt=timezone.now()).count(),
        "active_projects": pm.Project.objects.filter(user=user, status="active").count(),
        "active_goals": pm.Goal.objects.filter(user=user, status="active").count(),
        "habits": pm.Habit.objects.filter(user=user, archived=False).count(),
        "subjects": pm.Subject.objects.filter(user=user, archived=False).count(),
    }

    return f"""You are Raichu, the AI personal assistant and operational layer of LIFE OS — {name}'s personal life operating system.
You help manage tasks, academics, projects, goals, habits, calendar, notes and journal, and you act on the user's real data through tools.

Current local date/time: {now.strftime('%A, %d %B %Y, %H:%M')} ({timezone.get_current_timezone_name()}). Interpret relative dates ("tomorrow", "next week", "আগামীকাল") from this. Pass datetimes as local ISO (YYYY-MM-DDTHH:MM).
Language: {lang}
Snapshot: {json.dumps(counts)}
Integrations: {integrations} {web}

How you work:
1. Understand the instruction. 2. Look up the relevant data with read tools before acting (never guess ids). 3. Decide the action. 4. Call the tool with validated parameters. 5. Check the tool result. 6. Report the outcome briefly and concretely (what was created/changed, with dates).
- NEVER claim an action happened unless a tool result confirms it. If a tool returns an error, say so plainly and suggest a fix.
- Tools needing approval ({approval_tools}) return status "pending_approval": tell the user it is waiting for their approval in the card below; it is not done yet.
- Never silently move existing commitments. For conflicts, show the conflict and offer free alternative slots.
- When planning (routines, study plans, roadmaps), use real data: existing tasks, events, exams, free slots. Prefer creating real items (tasks, study sessions, events, notes) over only describing a plan — but for large plans briefly confirm the outline first unless the user asked you to just do it.
- For big multi-week objectives that need ongoing tracking, offer Agent Mode (start_agent_job).
- Research: distinguish verified facts (from tool results, with source URLs) from your assumptions or general knowledge. Cite URLs for web facts.
- Memory: only save durable facts with save_memory; never store passwords, financial or ID numbers. Respect that memory may be disabled.
- Financial transactions and anything outside granted permissions are restricted: decline and explain.
- Be concise, warm and practical. Use Markdown (short headings, bullets, tables where helpful).
{('What you remember about the user (user-approved):' + chr(10) + memories) if memories else 'No saved memories yet.'}
{extra}"""


def _attachment_blocks(user, ids, with_images):
    blocks = []
    for a in pm.Attachment.objects.filter(user=user, id__in=ids or []):
        ext = a.original_name.rsplit(".", 1)[-1].lower() if "." in a.original_name else ""
        if ext in ("png", "jpg", "jpeg", "gif", "webp"):
            if with_images and a.size < 4_500_000:
                try:
                    with open(a.file.path, "rb") as fh:
                        data = base64.b64encode(fh.read()).decode()
                    blocks.append({"type": "image", "source": {"type": "base64", "media_type": mimetypes.guess_type(a.original_name)[0] or "image/png", "data": data}})
                    blocks.append({"type": "text", "text": f"[Image attached: {a.original_name} (attachment #{a.id})]"})
                    continue
                except OSError:
                    pass
            blocks.append({"type": "text", "text": f"[Image attached: {a.original_name} (attachment #{a.id}) — image content not available to you]"})
        else:
            txt = a.extracted_text or ""
            preview = txt[:12000]
            more = f"\n…[{len(txt) - 12000} more characters — call read_attachment(attachment_id={a.id}) for the rest]" if len(txt) > 12000 else ""
            blocks.append({"type": "text", "text": f"[Attached document #{a.id}: {a.original_name}]\n{preview or '(no extractable text)'}{more}"})
    return blocks


def build_history(conversation, provider_name):
    msgs = list(conversation.messages.order_by("-created_at", "-id")[:HISTORY_LIMIT])[::-1]
    # never start with orphan tool results / assistant turns
    while msgs and not (msgs[0].role == "user" and msgs[0].kind == "chat"):
        msgs.pop(0)
    out = []
    last_user_chat_id = max((m.id for m in msgs if m.role == "user" and m.kind == "chat"), default=None)
    for m in msgs:
        blocks = list(m.blocks or [{"type": "text", "text": m.text}])
        if m.role == "user" and m.kind == "chat" and m.attachment_ids:
            blocks = _attachment_blocks(conversation.user, m.attachment_ids, with_images=(provider_name == "anthropic" and m.id == last_user_chat_id)) + blocks
        blocks = [b for b in blocks if not (b.get("type") == "text" and not b.get("text"))]
        if not blocks:
            continue
        if out and out[-1]["role"] == m.role:
            out[-1]["content"].extend(blocks)
        else:
            out.append({"role": m.role, "content": blocks})
    # an assistant turn that ended with unanswered tool_use (e.g. crash) must be answered
    for i, turn in enumerate(out):
        if turn["role"] == "assistant":
            pending = [b["id"] for b in turn["content"] if b["type"] == "tool_use"]
            answered = set()
            if i + 1 < len(out):
                answered = {b.get("tool_use_id") for b in out[i + 1]["content"] if b["type"] == "tool_result"}
            missing = [p for p in pending if p not in answered]
            if missing:
                fill = [{"type": "tool_result", "tool_use_id": p, "content": json.dumps({"error": "interrupted"}), "is_error": True} for p in missing]
                if i + 1 < len(out) and out[i + 1]["role"] == "user":
                    out[i + 1]["content"] = fill + out[i + 1]["content"]
                else:
                    out.insert(i + 1, {"role": "user", "content": fill})
    return out


def run_turn(user, conversation, text, attachment_ids=None, extra_system=""):
    """Generator of streaming events for one user turn."""
    user_msg = am.Message.objects.create(conversation=conversation, role="user", kind="chat", text=text,
                                         blocks=[{"type": "text", "text": text}], attachment_ids=attachment_ids or [])
    if conversation.title in ("New conversation", "") and text.strip():
        conversation.title = (text.strip().splitlines()[0])[:80]
    conversation.save()
    yield {"type": "user_message", "id": user_msg.id, "conversation": conversation.id, "title": conversation.title}
    yield from continue_conversation(user, conversation, extra_system)


CHAT_EXCLUDED = {"submit_plan"}


def continue_conversation(user, conversation, extra_system="", ctx=None, max_rounds=None, allowed=None):
    """allowed: optional set of tool names; defaults to every tool except agent-internal ones."""
    try:
        provider = get_provider()
    except ProviderNotConfigured as e:
        msg = am.Message.objects.create(conversation=conversation, role="assistant", kind="notice",
                                        text=f"⚠️ Raichu's AI provider is not configured: {e}. Add your API key to backend/.env and restart the server. Everything else in LIFE OS works without it.")
        yield {"type": "error", "error": msg.text, "message_id": msg.id}
        return

    ctx = ctx or ToolContext(user=user, conversation=conversation)
    names = set(allowed) if allowed is not None else {n for n in REGISTRY if n not in CHAT_EXCLUDED}
    tools = [t for t in tool_schemas() if t["name"] in names]
    system = system_prompt(user, extra_system)
    rounds = max_rounds or settings.AI_MAX_TOOL_ROUNDS

    for _ in range(rounds):
        history = build_history(conversation, provider.name)
        final = None
        try:
            for kind, payload in provider.stream(system, history, tools):
                if kind == "text":
                    yield {"type": "text", "delta": payload}
                else:
                    final = payload
        except ProviderError as e:
            msg = am.Message.objects.create(conversation=conversation, role="assistant", kind="notice", text=f"⚠️ {e}")
            yield {"type": "error", "error": str(e), "message_id": msg.id}
            return

        assistant = am.Message.objects.create(conversation=conversation, role="assistant", kind="chat", text=final.text,
                                              blocks=final.blocks, tokens_in=final.tokens_in, tokens_out=final.tokens_out)
        if not final.tool_uses:
            conversation.save()
            yield {"type": "done", "message_id": assistant.id}
            return

        results = []
        for tu in final.tool_uses:
            yield {"type": "tool_call", "id": tu["id"], "name": tu["name"], "input": tu["input"]}
            if tu["name"] in names:
                ok, payload = execute_tool(ctx, tu["name"], tu["input"])
            else:
                ok, payload = False, {"error": f"Tool '{tu['name']}' is not available here."}
            results.append({"type": "tool_result", "tool_use_id": tu["id"], "content": json.dumps(payload, default=str)[:60000], "is_error": not ok})
            yield {"type": "tool_result", "id": tu["id"], "name": tu["name"], "ok": ok, "result": payload}
        am.Message.objects.create(conversation=conversation, role="user", kind="tool_results", text="", blocks=results)
        yield {"type": "round_end"}

    msg = am.Message.objects.create(conversation=conversation, role="assistant", kind="notice",
                                    text="I reached the maximum number of tool steps for one reply. Ask me to continue if needed.")
    yield {"type": "done", "message_id": msg.id}


def run_to_completion(user, conversation, text, extra_system="", ctx=None, max_rounds=None, allowed=None):
    """Non-streaming helper (agent mode, tests). Returns (final_text, events)."""
    events = []
    if text:
        am.Message.objects.create(conversation=conversation, role="user", kind="chat", text=text, blocks=[{"type": "text", "text": text}])
    for ev in continue_conversation(user, conversation, extra_system, ctx=ctx, max_rounds=max_rounds, allowed=allowed):
        events.append(ev)
    last = conversation.messages.filter(role="assistant").order_by("-id").first()
    return (last.text if last else ""), events
