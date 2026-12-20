"""
WSGI config for config project.

It exposes the WSGI callable as a module-level variable named ``application``.

For more information on this file, see
https://docs.djangoproject.com/en/6.1/howto/deployment/wsgi/
"""

import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

application = get_wsgi_application()


# EMBEDDED_WORKER=true runs the background worker loop inside the web process
# (for hosts where you can only run one service). Use a single gunicorn worker process with it.
if os.getenv("EMBEDDED_WORKER", "").lower() in ("1", "true", "yes"):
    import threading
    import time

    def _loop():
        from django.contrib.auth import get_user_model
        from django.db import close_old_connections

        from aria.agent import process_jobs_once
        from planner.notifications import generate_due_notifications
        last = 0
        while True:
            close_old_connections()
            try:
                process_jobs_once()
                if time.time() - last > 60:
                    for u in get_user_model().objects.filter(is_active=True):
                        generate_due_notifications(u)
                    last = time.time()
            except Exception as e:  # noqa: BLE001
                print("embedded worker error:", e)
            time.sleep(15)

    threading.Thread(target=_loop, daemon=True, name="lifeos-worker").start()
