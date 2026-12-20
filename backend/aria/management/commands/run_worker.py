"""Background worker: runs Agent Mode jobs, scheduled progress checks, and reminder generation.

Usage:  python manage.py run_worker            (loop forever, poll every 15s)
        python manage.py run_worker --once     (single pass — e.g. from cron)
"""
import time

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import close_old_connections

from aria.agent import heartbeat, process_jobs_once
from planner.notifications import generate_due_notifications


class Command(BaseCommand):
    help = "Run the LIFE OS background worker"

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")
        parser.add_argument("--interval", type=int, default=15)

    def handle(self, *args, **opts):
        self.stdout.write(self.style.SUCCESS("LIFE OS worker started"))
        last_notify = 0
        while True:
            close_old_connections()
            try:
                heartbeat()
                worked = process_jobs_once()
                if worked:
                    self.stdout.write(f"processed {worked} agent job unit(s)")
                if time.time() - last_notify > 60 or opts["once"]:
                    for user in get_user_model().objects.filter(is_active=True):
                        generate_due_notifications(user)
                    last_notify = time.time()
            except Exception as e:  # noqa: BLE001
                self.stderr.write(f"worker error: {e}")
            if opts["once"]:
                break
            time.sleep(opts["interval"])
