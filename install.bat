@echo off
cd /d "%~dp0"
rem Prefer Python 3.14, fall back to any installed Python 3 (3.10+ works).
set "PYCMD=py -3.14"
%PYCMD% --version >nul 2>&1 || set "PYCMD=py -3"
%PYCMD% --version >nul 2>&1 || (echo Python not found. Install Python 3.14 from https://www.python.org/downloads/windows/ & pause & exit /b 1)
git --version >nul 2>&1 || echo WARNING: Git for Windows not found. Install it from https://git-scm.com/download/win
if not exist .venv\Scripts\python.exe %PYCMD% -m venv .venv
if errorlevel 1 (echo Failed to create virtual environment.& pause & exit /b 1)
call .venv\Scripts\activate.bat
python --version
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
if errorlevel 1 (echo Dependency install failed.& pause & exit /b 1)
if not exist .env copy .env.example .env >nul
echo.
echo Core install complete. Optional ML install: install_ml.bat
pause
