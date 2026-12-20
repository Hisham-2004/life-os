#!/usr/bin/env bash
# One-time setup (macOS / Linux). Requires Python 3.12+ and Node 20+.
set -e
cd "$(dirname "$0")/.."
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
[ -f backend/.env ] || { cp backend/.env.example backend/.env; SK=$(python3 -c "import secrets;print(secrets.token_urlsafe(50))"); sed -i.bak "s|^DJANGO_SECRET_KEY=.*|DJANGO_SECRET_KEY=$SK|" backend/.env && rm -f backend/.env.bak; echo "Created backend/.env — add your ANTHROPIC_API_KEY there."; }
backend/.venv/bin/python backend/manage.py migrate
(cd frontend && npm install)
echo; echo "Setup complete. Start with: scripts/dev.sh"
