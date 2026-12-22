@echo off
cd /d "%~dp0"
echo http://localhost:8766/
".venv\Scripts\python.exe" start_neon.py
if errorlevel 1 pause
