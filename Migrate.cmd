@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul
title ImageFusion Studio Migration
"python\python.exe" -I -B -X utf8 "tools\migrate.py" %1
pause
