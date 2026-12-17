@echo off
setlocal
cd /d "%~dp0"
if not exist .env copy .env.example .env >nul
if not exist node_modules call npm install
call npx playwright install chromium webkit
set HEADED=1
set SLOW_MO_MS=150
call npx playwright test
pause
