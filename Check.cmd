@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title ImageFusion Studio Check
"python\python.exe" -I -B -X utf8 "tools\check.py"
if errorlevel 1 echo Some checks failed. See details above.
pause
