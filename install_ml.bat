@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (echo Run install.bat first.& pause & exit /b 1)
call .venv\Scripts\activate.bat
python -m pip install -r requirements-ml.txt
if errorlevel 1 (echo ML install failed.& pause & exit /b 1)
pause
