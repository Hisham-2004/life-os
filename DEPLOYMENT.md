# Deploying LIFE OS

Two supported paths: **Docker Compose** (simplest, works on any VPS) or a **manual** setup (Gunicorn + PostgreSQL + a process manager). Both serve the API and the built React app from one origin.

---

## A. Docker Compose (recommended)

```bash
git clone <your repo> lifeos && cd lifeos
cp backend/.env.example backend/.env
```
Edit `backend/.env`:
```ini
DJANGO_SECRET_KEY=<python -c "import secrets;print(secrets.token_urlsafe(50))">
DJANGO_DEBUG=false
DJANGO_ALLOWED_HOSTS=lifeos.example.com
CORS_ALLOWED_ORIGINS=https://lifeos.example.com
FRONTEND_URL=https://lifeos.example.com
ANTHROPIC_API_KEY=sk-ant-...
TOKEN_ENCRYPTION_KEY=<python -c "from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())">
# Google (optional): GOOGLE_REDIRECT_URI=https://lifeos.example.com/api/integrations/google/callback/
```
Then:
```bash
export POSTGRES_PASSWORD='a-strong-password'
docker compose up -d --build
docker compose logs -f web worker
```
This stack runs `db` (PostgreSQL 16, persistent volume), `web` (Gunicorn, which applies migrations on start), and `worker` (`run_worker`: agent jobs, progress checks, reminders).

**HTTPS:** put a reverse proxy in front of port 8000 (Caddy is the easiest choice):
```
lifeos.example.com {
    reverse_proxy 127.0.0.1:8000
}
```
The app trusts `X-Forwarded-Proto`, so secure cookies and redirects work behind the proxy. For Raichu's streaming replies, make sure the proxy doesn't buffer responses (Caddy doesn't; for nginx use `proxy_buffering off;` on `/api/aria/chat/`).

**Hosting options:** any VPS (DigitalOcean, Hetzner, Lightsail…). On PaaS platforms like Render or Railway, deploy the Dockerfile as the web service, add a managed PostgreSQL and set `DATABASE_URL`, then add a second service using the same image with the command `python manage.py run_worker`.

---

## B. Manual (no Docker)

```bash
# Python 3.12+, Node 20+, PostgreSQL
python3 -m venv backend/.venv && backend/.venv/bin/pip install -r backend/requirements.txt
cp backend/.env.example backend/.env   # set values as above + DATABASE_URL=postgres://...
cd frontend && npm ci && npm run build && cd ..
rm -rf backend/frontend_dist && cp -r frontend/dist backend/frontend_dist
cd backend
.venv/bin/python manage.py migrate
.venv/bin/python manage.py collectstatic --noinput
.venv/bin/gunicorn config.wsgi:application --bind 127.0.0.1:8000 --workers 3 --threads 4 --timeout 180
.venv/bin/python manage.py run_worker      # separate service
```
Example systemd unit for the worker (`/etc/systemd/system/lifeos-worker.service`):
```ini
[Unit]
Description=LIFE OS worker
After=network.target postgresql.service
[Service]
WorkingDirectory=/srv/lifeos/backend
ExecStart=/srv/lifeos/backend/.venv/bin/python manage.py run_worker
Restart=always
User=lifeos
[Install]
WantedBy=multi-user.target
```
Create an equivalent `lifeos-web.service` with the gunicorn command.

### Static and media files
- Static (admin, DRF) files are collected to `backend/staticfiles` and served by WhiteNoise.
- The React build is served by Django from `backend/frontend_dist` (SPA fallback for client routes).
- User uploads live in `backend/media/` (Docker: the `media` volume). They're **never served publicly**; they're downloaded through `/api/attachments/<id>/download/` with auth. Back this folder up.

---

## Database migrations
```bash
python manage.py showmigrations     # what's applied
python manage.py migrate            # apply (Docker web container does this on start)
```
After changing models during development: `python manage.py makemigrations` and commit the files in `*/migrations/`.

---

## Backups
| What | How |
|---|---|
| Built-in | `python manage.py backup --keep 14` writes `backend/backups/<timestamp>/` with a SQLite copy (if SQLite) and a JSON export per user. Schedule it daily (cron / Task Scheduler / `docker compose exec web python manage.py backup`). |
| PostgreSQL | `docker compose exec db pg_dump -U lifeos lifeos | gzip > lifeos-$(date +%F).sql.gz` |
| Restore PG | `gunzip -c file.sql.gz \| docker compose exec -T db psql -U lifeos lifeos` |
| Per user (UI) | Settings → Data & backup → Download full backup / Restore |
| Media | Copy `backend/media/` (or the `media` volume) |

Example cron entry (daily at 03:10):
```
10 3 * * * cd /srv/lifeos && docker compose exec -T web python manage.py backup --keep 14 && docker compose exec -T db pg_dump -U lifeos lifeos | gzip > /srv/backups/lifeos-$(date +\%F).sql.gz
```

---

## Updating & rolling back
**Update**
```bash
python manage.py backup                         # 1. back up first (plus pg_dump)
git pull                                        # 2. get the new version
docker compose up -d --build                    # 3. rebuild; web runs migrations on start
docker compose logs -f web                      # 4. watch
```
**Rollback**
```bash
git checkout <previous-tag-or-commit>
# If the bad release included migrations, roll them back BEFORE switching code:
#   docker compose exec web python manage.py migrate <app> <previous_migration_name>
docker compose up -d --build
# Worst case: restore the pg_dump taken before the update.
```
Tag every release you deploy (`git tag v1.0.0 && git push --tags`) so rollbacks are one command.

---

## Logging & health
- Logs go to stdout (`docker compose logs web worker`); set the level with `LOG_LEVEL`.
- Health check: `GET /api/health/` → `{"status":"ok"}`.
- Every Raichu action is in the `AIActionLog` table (UI: Approvals & History), and user activity is in `ActivityLog`.
- Admin panel: `/admin/` (create a superuser with `python manage.py createsuperuser`).

## Production checklist
- [ ] `DJANGO_DEBUG=false`, strong `DJANGO_SECRET_KEY`, correct `DJANGO_ALLOWED_HOSTS`
- [ ] HTTPS via reverse proxy; `CORS_ALLOWED_ORIGINS` / `FRONTEND_URL` use https
- [ ] `TOKEN_ENCRYPTION_KEY` set and backed up (needed to decrypt Google tokens)
- [ ] PostgreSQL with daily backups and an off-site copy
- [ ] Worker service running (Agent page shows "worker online")
- [ ] `python manage.py check --deploy` reviewed
