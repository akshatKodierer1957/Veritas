@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (echo Run install.bat first.& pause & exit /b 1)
call .venv\Scripts\activate.bat
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:8000"
python run_veritas.py
pause
