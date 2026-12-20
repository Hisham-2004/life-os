@echo off
REM One-time setup (Windows). Requires Python 3.12+ and Node 20+ on PATH.
cd /d "%~dp0\.."
python -m venv backend\.venv || goto :err
backend\.venv\Scripts\pip install -r backend\requirements.txt || goto :err
if not exist backend\.env (
  copy backend\.env.example backend\.env >nul
  for /f %%i in ('backend\.venv\Scripts\python -c "import secrets;print(secrets.token_urlsafe(50))"') do backend\.venv\Scripts\python -c "import re,io;p='backend/.env';s=io.open(p,encoding='utf-8').read();io.open(p,'w',encoding='utf-8').write(re.sub(r'(?m)^DJANGO_SECRET_KEY=.*$','DJANGO_SECRET_KEY=%%i',s))"
  echo Created backend\.env - add your ANTHROPIC_API_KEY there.
)
backend\.venv\Scripts\python backend\manage.py migrate || goto :err
cd frontend && call npm install && cd ..
echo.
echo Setup complete. Start with: scripts\dev.bat
goto :eof
:err
echo Setup failed. & exit /b 1
