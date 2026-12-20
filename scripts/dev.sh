#!/usr/bin/env bash
# Run backend (8000), background worker and frontend (5173) together. Ctrl+C stops all.
cd "$(dirname "$0")/.."
trap 'kill 0' EXIT
backend/.venv/bin/python backend/manage.py runserver 127.0.0.1:8000 &
backend/.venv/bin/python backend/manage.py run_worker &
(cd frontend && npm run dev) &
sleep 3; echo; echo "  LIFE OS → http://localhost:5173"; echo
wait
