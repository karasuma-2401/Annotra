@echo off
cd /d "%~dp0.."
".venv\Scripts\python.exe" -m scripts.ops.check_access
pause
