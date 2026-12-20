"""Create a timestamped backup in backend/backups/ and keep the newest N.

- SQLite: copies the database file (consistent copy via the sqlite3 backup API)
- Any database: also writes a JSON export per user (restorable from Settings → Data & backup)
- PostgreSQL full dumps: use `pg_dump` (see README → Backups)

    python manage.py backup            # keep 14 most recent
    python manage.py backup --keep 30
"""
import json
import shutil
import sqlite3
from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from accounts.backup import export_user_data


class Command(BaseCommand):
    help = "Back up the LIFE OS database and per-user JSON exports"

    def add_arguments(self, parser):
        parser.add_argument("--keep", type=int, default=14)
        parser.add_argument("--dir", default=str(Path(settings.BASE_DIR) / "backups"))

    def handle(self, *args, **o):
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        root = Path(o["dir"]) / stamp
        root.mkdir(parents=True, exist_ok=True)
        db = settings.DATABASES["default"]
        if db["ENGINE"].endswith("sqlite3"):
            src = sqlite3.connect(db["NAME"])
            dst = sqlite3.connect(root / "db.sqlite3")
            with dst:
                src.backup(dst)
            src.close(); dst.close()
        for user in get_user_model().objects.all():
            (root / f"user-{user.username}.json").write_text(json.dumps(export_user_data(user), ensure_ascii=False, default=str), encoding="utf-8")
        backups = sorted([p for p in Path(o["dir"]).iterdir() if p.is_dir()], reverse=True)
        for old in backups[o["keep"]:]:
            shutil.rmtree(old, ignore_errors=True)
        self.stdout.write(self.style.SUCCESS(f"Backup written to {root}"))
