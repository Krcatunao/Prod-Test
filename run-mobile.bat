@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules call npm install
call npx playwright install webkit
call npx playwright test --project=mobile-iphone-webkit
pause
