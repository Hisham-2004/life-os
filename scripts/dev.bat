@echo off
REM Opens three windows: API (8000), background worker, and the web app (5173).
cd /d "%~dp0\.."
start "LIFE OS API" cmd /k backend\.venv\Scripts\python backend\manage.py runserver 127.0.0.1:8000
start "LIFE OS worker" cmd /k backend\.venv\Scripts\python backend\manage.py run_worker
start "LIFE OS web" cmd /k "cd frontend && npm run dev"
timeout /t 4 >nul
start http://localhost:5173
