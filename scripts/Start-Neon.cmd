@echo off
cd /d "%~dp0.."
echo http://localhost:8766/
".venv\Scripts\python.exe" -m scripts.ops.start_neon
if errorlevel 1 pause
