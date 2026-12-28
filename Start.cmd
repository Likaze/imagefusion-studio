@echo off
setlocal
cd /d "%~dp0"
title ImageFusion Studio
if not exist "python\python.exe" (
  echo Extract the entire ImageFusion folder first. For the source build see README.md.
  pause
  exit /b 1
)
"python\python.exe" -I -B -X utf8 "engine\app.py"
if errorlevel 1 pause
