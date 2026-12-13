@echo off
setlocal
title RESQFIND - Disaster Response Simulator

echo ==========================================
echo RESQFIND - Disaster Response Simulator
echo ==========================================
echo.

where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python not found in PATH. Please install Python 3.10+.
    pause
    exit /b 1
)
echo [OK] Python found

python -B -c "import fastapi, uvicorn, cryptography, PIL" >nul 2>&1
if errorlevel 1 (
    echo [WARN] Installing missing Python dependencies...
    python -m pip install -r "%~dp0..\requirements.txt"
    if errorlevel 1 (
        echo [ERROR] Failed to install Python dependencies.
        pause
        exit /b 1
    )
)
echo [OK] Python backend dependencies ready

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js not found in PATH. Please install Node.js 18+.
    pause
    exit /b 1
)
echo [OK] Node.js found

call npm --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm not found in PATH.
    pause
    exit /b 1
)
echo [OK] npm found

if not exist "%~dp0..\frontend\node_modules" (
    echo.
    echo Installing frontend dependencies...
    pushd "%~dp0..\frontend"
    call npm install --legacy-peer-deps
    if errorlevel 1 (
        popd
        echo [ERROR] Frontend npm install failed.
        pause
        exit /b 1
    )
    popd
)
echo [OK] Frontend dependencies ready

for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8000 " ^| findstr "LISTENING"') do taskkill /F /PID %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173 " ^| findstr "LISTENING"') do taskkill /F /PID %%a >nul 2>&1

echo.
echo Starting RESQFIND Backend Server (http://127.0.0.1:8000)...
start "RESQFIND-Backend" /D "%~dp0..\backend\app" cmd /k "python -B main.py"

timeout /t 3 /nobreak >nul

echo Starting RESQFIND Frontend Server (http://localhost:5173)...
start "RESQFIND-Frontend" /D "%~dp0..\frontend" cmd /k "call npm run dev"

timeout /t 3 /nobreak >nul
start "" http://localhost:5173

echo.
echo ==========================================
echo RESQFIND Simulation Running
echo ==========================================
echo Backend API:  http://127.0.0.1:8000
echo Frontend UI:  http://localhost:5173
echo.
echo Keep the RESQFIND-Backend and RESQFIND-Frontend windows open.
pause
