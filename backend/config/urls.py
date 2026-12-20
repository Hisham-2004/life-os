import mimetypes

from django.conf import settings
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path, re_path
from django.views.static import serve


def health(request):
    return JsonResponse({"status": "ok", "app": "lifeos"})


def server_info(request):
    """Addresses a phone on the same network can use to reach this server."""
    import socket
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    ips = sorted(ip for ip in ips if not ip.startswith("127."))
    port = request.get_port()
    return JsonResponse({
        "current_url": request.build_absolute_uri("/").rstrip("/"),
        "lan_urls": [f"http://{ip}:{port}" for ip in ips],
        "lan_enabled": settings.ALLOW_LAN,
        "secure": request.is_secure(),
    })


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health),
    path("api/server-info/", server_info),
    path("api/auth/", include("accounts.urls")),
    path("api/", include("aria.urls")),
    path("api/", include("planner.urls")),
]

# Attachments are NOT served publicly; they are downloaded through the authenticated /api/attachments/<id>/download/ endpoint.

# Serve the built React app (frontend/dist copied to backend/frontend_dist) when present: single-process deployment.
FRONTEND_DIST = settings.BASE_DIR / "frontend_dist"
if FRONTEND_DIST.exists():
    mimetypes.add_type("application/manifest+json", ".webmanifest")

    def spa(request, path=""):
        target = FRONTEND_DIST / path
        if path and target.is_file():
            resp = serve(request, path, document_root=FRONTEND_DIST)
            if path in ("sw.js", "manifest.webmanifest"):
                resp["Cache-Control"] = "no-cache"
            elif path.startswith("assets/"):
                resp["Cache-Control"] = "public, max-age=31536000, immutable"
            return resp
        resp = serve(request, "index.html", document_root=FRONTEND_DIST)
        resp["Cache-Control"] = "no-cache"
        return resp

    urlpatterns += [re_path(r"^(?!api/|admin/|media/|static/)(?P<path>.*)$", spa)]
