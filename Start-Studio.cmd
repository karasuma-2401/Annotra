@echo off
cd /d "%~dp0"
echo RescuePair Studio - http://127.0.0.1:8765
.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8765
if errorlevel 1 pause
