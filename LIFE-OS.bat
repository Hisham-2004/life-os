@echo off
title LIFE OS
REM Double-click to start LIFE OS. The first run sets everything up automatically.
cd /d "%~dp0"
chcp 65001 >nul
set "PYEXE="
python --version >nul 2>nul && set "PYEXE=python"
if not defined PYEXE py -3 --version >nul 2>nul && set "PYEXE=py -3"
if not defined PYEXE (
  echo.
  echo   Python is not installed. Opening the download page...
  echo   Install Python 3.12+ and tick "Add python.exe to PATH", then run LIFE-OS.bat again.
  start https://www.python.org/downloads/
  pause
  exit /b 1
)
%PYEXE% scripts\launcher.py %*
if errorlevel 1 pause
