"""External integrations. Each function either returns real data or raises ToolError — never fabricated results.

Google: OAuth 2.0 (authorization-code flow, offline access). Tokens are encrypted at rest with Fernet.
Web search: Tavily (set TAVILY_API_KEY).
"""
import base64
import hashlib
import json
import secrets
from datetime import timedelta
from email.mime.text import MIMEText
from urllib.parse import urlencode

import requests
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core import signing
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from planner import models as pm

from . import models as am
from .tools import ToolError

GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke"
SERVICE_SCOPES = {
    "calendar": "https://www.googleapis.com/auth/calendar.readonly",
    "gmail": "https://www.googleapis.com/auth/gmail.modify",
    "drive": "https://www.googleapis.com/auth/drive.readonly",
    "tasks": "https://www.googleapis.com/auth/tasks.readonly",
}
BASE_SCOPES = ["openid", "email"]


# ---------- token encryption ----------
def _fernet():
    key = settings.TOKEN_ENCRYPTION_KEY or base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest()).decode()
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode() if value else ""


def decrypt(value: str) -> str:
    if not value:
        return ""
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken:
        return ""


# ---------- web search ----------
def web_search(query, max_results=5):
    if not settings.TAVILY_API_KEY:
        raise ToolError("Web search is not configured (set TAVILY_API_KEY in backend/.env).")
    try:
        r = requests.post("https://api.tavily.com/search", timeout=30, json={
            "api_key": settings.TAVILY_API_KEY, "query": query, "max_results": max(1, min(max_results, 10)),
            "search_depth": "basic", "include_answer": False,
        })
    except requests.RequestException as e:
        raise ToolError(f"Web search failed: {e}")
    if r.status_code >= 400:
        raise ToolError(f"Web search error {r.status_code}: {r.text[:200]}")
    data = r.json()
    return {"query": query, "results": [{"title": x.get("title"), "url": x.get("url"), "content": (x.get("content") or "")[:1500]} for x in data.get("results", [])]}


# ---------- Google OAuth ----------
def google_configured():
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)


def google_auth_url(user, services):
    if not google_configured():
        raise ToolError("Google integration is not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).")
    services = [s for s in services if s in SERVICE_SCOPES] or ["calendar"]
    state = signing.dumps({"u": user.id, "s": services, "n": secrets.token_urlsafe(8)}, salt="google-oauth")
    params = {
        "client_id": settings.GOOGLE_CLIENT_ID, "redirect_uri": settings.GOOGLE_REDIRECT_URI, "response_type": "code",
        "scope": " ".join(BASE_SCOPES + [SERVICE_SCOPES[s] for s in services]), "access_type": "offline",
        "prompt": "consent", "include_granted_scopes": "true", "state": state,
    }
    return f"{GOOGLE_AUTH}?{urlencode(params)}"


def google_handle_callback(code, state):
    from django.contrib.auth import get_user_model
    data = signing.loads(state, salt="google-oauth", max_age=900)
    user = get_user_model().objects.get(id=data["u"])
    r = requests.post(GOOGLE_TOKEN, timeout=30, data={
        "code": code, "client_id": settings.GOOGLE_CLIENT_ID, "client_secret": settings.GOOGLE_CLIENT_SECRET,
        "redirect_uri": settings.GOOGLE_REDIRECT_URI, "grant_type": "authorization_code",
    })
    if r.status_code >= 400:
        raise ToolError(f"Google token exchange failed: {r.text[:200]}")
    tok = r.json()
    email = ""
    if tok.get("id_token"):
        try:
            payload = tok["id_token"].split(".")[1]
            payload += "=" * (-len(payload) % 4)
            email = json.loads(base64.urlsafe_b64decode(payload)).get("email", "")
        except Exception:  # noqa: BLE001
            pass
    granted = tok.get("scope", "").split()
    services = [s for s, sc in SERVICE_SCOPES.items() if sc in granted]
    integ, _ = am.ExternalIntegration.objects.get_or_create(user=user, provider="google")
    integ.access_token_enc = encrypt(tok["access_token"])
    if tok.get("refresh_token"):
        integ.refresh_token_enc = encrypt(tok["refresh_token"])
    integ.expires_at = timezone.now() + timedelta(seconds=int(tok.get("expires_in", 3600)) - 60)
    integ.scopes, integ.enabled_services, integ.account_email, integ.last_error = granted, services, email, ""
    integ.save()
    return user, integ


def _integration(user, service):
    integ = am.ExternalIntegration.objects.filter(user=user, provider="google").first()
    if not integ:
        raise ToolError("Google is not connected. Connect it in Settings → Integrations.")
    if service not in integ.enabled_services:
        raise ToolError(f"Google {service} access was not granted. Reconnect Google with {service} enabled.")
    return integ


def _token(integ):
    if integ.expires_at and integ.expires_at > timezone.now():
        return decrypt(integ.access_token_enc)
    refresh = decrypt(integ.refresh_token_enc)
    if not refresh:
        raise ToolError("Google session expired; reconnect in Settings → Integrations.")
    r = requests.post(GOOGLE_TOKEN, timeout=30, data={"client_id": settings.GOOGLE_CLIENT_ID, "client_secret": settings.GOOGLE_CLIENT_SECRET,
                                                      "refresh_token": refresh, "grant_type": "refresh_token"})
    if r.status_code >= 400:
        integ.last_error = f"Refresh failed: {r.text[:200]}"
        integ.save(update_fields=["last_error"])
        raise ToolError("Could not refresh Google access; reconnect in Settings → Integrations.")
    tok = r.json()
    integ.access_token_enc = encrypt(tok["access_token"])
    integ.expires_at = timezone.now() + timedelta(seconds=int(tok.get("expires_in", 3600)) - 60)
    integ.save(update_fields=["access_token_enc", "expires_at"])
    return tok["access_token"]


def _gget(integ, url, params=None):
    try:
        r = requests.get(url, params=params, timeout=30, headers={"Authorization": f"Bearer {_token(integ)}"})
    except requests.RequestException as e:
        raise ToolError(f"Google request failed: {e}")
    if r.status_code >= 400:
        integ.last_error = f"{r.status_code}: {r.text[:200]}"
        integ.save(update_fields=["last_error"])
        raise ToolError(f"Google API error {r.status_code}: {r.text[:200]}")
    return r.json()


def google_disconnect(user):
    integ = am.ExternalIntegration.objects.filter(user=user, provider="google").first()
    if not integ:
        return False
    token = decrypt(integ.refresh_token_enc) or decrypt(integ.access_token_enc)
    if token:
        try:
            requests.post(GOOGLE_REVOKE, params={"token": token}, timeout=15)
        except requests.RequestException:
            pass
    integ.delete()
    return True


# ---------- Google Calendar ----------
def google_calendar_import(user, days=30):
    integ = _integration(user, "calendar")
    now = timezone.now()
    data = _gget(integ, "https://www.googleapis.com/calendar/v3/calendars/primary/events", {
        "timeMin": now.isoformat(), "timeMax": (now + timedelta(days=days)).isoformat(), "singleEvents": "true",
        "orderBy": "startTime", "maxResults": 250,
    })
    created = updated = 0
    for ev in data.get("items", []):
        if ev.get("status") == "cancelled":
            continue
        s, e = ev.get("start", {}), ev.get("end", {})
        all_day = "date" in s
        if all_day:
            sd, ed = parse_date(s["date"]), parse_date(e.get("date", s["date"]))
            tz = timezone.get_current_timezone()
            from datetime import datetime, time
            start = timezone.make_aware(datetime.combine(sd, time.min), tz)
            end = timezone.make_aware(datetime.combine(ed, time.min), tz)
        else:
            start, end = parse_datetime(s.get("dateTime", "")), parse_datetime(e.get("dateTime", ""))
        if not start or not end:
            continue
        obj, was_created = pm.CalendarEvent.objects.update_or_create(
            user=user, external_source="google", external_id=ev["id"],
            defaults={"title": (ev.get("summary") or "(no title)")[:200], "description": (ev.get("description") or "")[:5000],
                      "location": (ev.get("location") or "")[:200], "start": start, "end": end, "all_day": all_day, "color": "#4285f4"},
        )
        created += was_created
        updated += not was_created
    integ.last_sync_at = timezone.now()
    integ.last_error = ""
    integ.save(update_fields=["last_sync_at", "last_error"])
    return {"imported": created, "updated": updated, "window_days": days}


# ---------- Gmail ----------
def gmail_search(user, query, max_results=10):
    integ = _integration(user, "gmail")
    data = _gget(integ, "https://gmail.googleapis.com/gmail/v1/users/me/messages", {"q": query, "maxResults": max(1, min(max_results, 25))})
    out = []
    for m in data.get("messages", []):
        msg = _gget(integ, f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{m['id']}", {"format": "metadata", "metadataHeaders": ["From", "Subject", "Date"]})
        headers = {h["name"]: h["value"] for h in msg.get("payload", {}).get("headers", [])}
        out.append({"id": m["id"], "from": headers.get("From"), "subject": headers.get("Subject"), "date": headers.get("Date"), "snippet": msg.get("snippet")})
    return {"query": query, "messages": out}


def gmail_send(user, to, subject, body, cc=None):
    integ = _integration(user, "gmail")
    msg = MIMEText(body, "plain", "utf-8")
    msg["To"], msg["Subject"] = to, subject
    if cc:
        msg["Cc"] = cc
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
    try:
        r = requests.post("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", json={"raw": raw}, timeout=30,
                          headers={"Authorization": f"Bearer {_token(integ)}"})
    except requests.RequestException as e:
        raise ToolError(f"Gmail send failed: {e}")
    if r.status_code >= 400:
        raise ToolError(f"Gmail send failed ({r.status_code}): {r.text[:200]}")
    return {"sent": True, "gmail_id": r.json().get("id"), "to": to, "subject": subject}


# ---------- Drive ----------
def drive_search(user, query, max_results=10):
    integ = _integration(user, "drive")
    q = "trashed = false and (name contains '{0}' or fullText contains '{0}')".format(query.replace("'", "\\'"))
    data = _gget(integ, "https://www.googleapis.com/drive/v3/files", {"q": q, "pageSize": max(1, min(max_results, 25)),
                                                                       "fields": "files(id,name,mimeType,modifiedTime,webViewLink)"})
    return {"query": query, "files": data.get("files", [])}


# ---------- Google Tasks ----------
def google_tasks_import(user):
    integ = _integration(user, "tasks")
    lists = _gget(integ, "https://tasks.googleapis.com/tasks/v1/users/@me/lists").get("items", [])
    created = 0
    for tl in lists:
        items = _gget(integ, f"https://tasks.googleapis.com/tasks/v1/lists/{tl['id']}/tasks", {"showCompleted": "false", "maxResults": 100}).get("items", [])
        for t in items:
            title = (t.get("title") or "").strip()
            if not title or pm.Task.objects.filter(user=user, title=title, description__contains=f"[gtask:{t['id']}]").exists():
                continue
            due = parse_datetime(t["due"]) if t.get("due") else None
            pm.Task.objects.create(user=user, title=title[:255], description=f"{t.get('notes', '')}\n[gtask:{t['id']}]".strip(), deadline=due)
            created += 1
    return {"imported": created}
