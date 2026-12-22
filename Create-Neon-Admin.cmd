@echo off
cd /d "%~dp0"
echo RescuePair Studio - Neon admin. Choose a NEW password of 12 to 128 characters.
".venv\Scripts\python.exe" neon_setup.py admin
pause
