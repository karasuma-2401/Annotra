@echo off
cd /d "%~dp0.."
echo Annotra - http://127.0.0.1:8765
.venv\Scripts\python.exe -m uvicorn backend.server:app --host 127.0.0.1 --port 8765
if errorlevel 1 pause
