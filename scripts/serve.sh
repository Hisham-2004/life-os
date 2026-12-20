#!/usr/bin/env bash
# Single-process "daily use" mode: build the UI once and let Django serve it at http://127.0.0.1:8000
cd "$(dirname "$0")/.."
(cd frontend && npm run build) && rm -rf backend/frontend_dist && cp -r frontend/dist backend/frontend_dist
trap 'kill 0' EXIT
backend/.venv/bin/python backend/manage.py run_worker &
backend/.venv/bin/python backend/manage.py runserver 127.0.0.1:8000
