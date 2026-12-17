@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules call npm install
call npx playwright install chromium
call npx playwright test --project=desktop-chromium
pause
