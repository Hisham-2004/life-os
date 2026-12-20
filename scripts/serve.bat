@echo off
REM Daily-use mode: build the UI once, then Django serves everything at http://127.0.0.1:8000
cd /d "%~dp0\.."
cd frontend && call npm run build && cd ..
if exist backend\frontend_dist rmdir /s /q backend\frontend_dist
xcopy /e /i /q frontend\dist backend\frontend_dist >nul
start "LIFE OS worker" cmd /k backend\.venv\Scripts\python backend\manage.py run_worker
start http://127.0.0.1:8000
backend\.venv\Scripts\python backend\manage.py runserver 127.0.0.1:8000
