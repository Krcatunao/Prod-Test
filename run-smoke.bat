@echo off
setlocal
cd /d "%~dp0"
echo ==================================================
echo  PRODUCTION CONSUMER SMOKE TEST RUNNER
echo  Sites: Soccer.com, World Soccer Shop, 431 Sports
echo  PlayerPass: SoccerPP and 431PP
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js 20 or newer is required. Install from https://nodejs.org/
  pause
  exit /b 1
)

if not exist .env copy .env.example .env >nul
if not exist node_modules (
  echo Installing Playwright dependencies...
  call npm install
  if errorlevel 1 goto :error
)

echo Installing browser engines (Chromium + WebKit)...
call npx playwright install chromium webkit
if errorlevel 1 goto :error

echo.
echo Running all Desktop and Mobile projects...
call npx playwright test
set TEST_EXIT=%ERRORLEVEL%
echo.
echo Reports saved under: %CD%\output
if exist output\html-report\index.html echo HTML report: %CD%\output\html-report\index.html
if exist output\smoke-status.csv echo Status CSV: %CD%\output\smoke-status.csv
if exist output\smoke-summary.json echo JSON summary: %CD%\output\smoke-summary.json
if not "%TEST_EXIT%"=="0" echo Some tests failed or were blocked. Review the HTML report and CSV; do not treat Blocked as Pass.
pause
exit /b %TEST_EXIT%

:error
echo ERROR: Setup or test execution failed.
pause
exit /b 1
