@echo off
cd /d "%~dp0.."
echo Annotra - Neon admin. Choose a NEW password (1 to 128 characters, e.g. 12345678).
".venv\Scripts\python.exe" -m scripts.ops.neon_setup admin
pause
