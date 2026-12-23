@echo off
cd /d "%~dp0.."
echo Annotra - Neon admin. Choose a NEW password of 12 to 128 characters.
".venv\Scripts\python.exe" -m scripts.ops.neon_setup admin
pause
