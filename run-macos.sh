#!/bin/bash
# macOS launcher for the production consumer smoke runner.
set -u

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR" || exit 1
MODE="${1:-all}"

printf '\n==================================================\n'
printf ' PRODUCTION CONSUMER SMOKE TEST RUNNER (macOS)\n'
printf ' Sites: Soccer.com, World Soccer Shop, 431 Sports\n'
printf ' PlayerPass: SoccerPP and 431PP\n'
printf '==================================================\n\n'

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: Node.js 22 or newer is required. Install the macOS LTS installer from https://nodejs.org/"
  exit 1
fi

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "ERROR: Node.js 22 or newer is required. Current version: $(node --version)"
  echo "Install a current Node.js LTS release from https://nodejs.org/ and reopen Terminal."
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Review it before using real test data."
fi

if [ ! -d node_modules ]; then
  echo "Installing project dependencies..."
  npm install || exit 1
fi

case "$MODE" in
  all|headed)
    echo "Installing Chromium and WebKit browser engines..."
    npx playwright install chromium webkit || exit 1
    ;;
  desktop)
    echo "Installing Chromium browser engine..."
    npx playwright install chromium || exit 1
    ;;
  mobile)
    echo "Installing WebKit browser engine..."
    npx playwright install webkit || exit 1
    ;;
  *)
    echo "Usage: ./run-macos.sh [all|headed|desktop|mobile]"
    exit 2
    ;;
esac

case "$MODE" in
  all)
    echo "Running Desktop and Mobile projects in headless mode..."
    npx playwright test
    TEST_EXIT=$?
    ;;
  headed)
    echo "Running Desktop and Mobile projects with visible browsers..."
    HEADED=1 SLOW_MO_MS=150 npx playwright test
    TEST_EXIT=$?
    ;;
  desktop)
    echo "Running Desktop Chromium project..."
    npx playwright test --project=desktop-chromium
    TEST_EXIT=$?
    ;;
  mobile)
    echo "Running Mobile WebKit emulation project..."
    npx playwright test --project=mobile-iphone-webkit
    TEST_EXIT=$?
    ;;
esac

printf '\n==================================================\n'
echo "Run finished with exit code: $TEST_EXIT"
echo "Reports are saved in: $ROOT_DIR/output"
[ -f output/html-report/index.html ] && echo "HTML report: $ROOT_DIR/output/html-report/index.html"
[ -f output/smoke-status.csv ] && echo "Status CSV: $ROOT_DIR/output/smoke-status.csv"
[ -f output/smoke-summary.json ] && echo "JSON summary: $ROOT_DIR/output/smoke-summary.json"
if [ "$TEST_EXIT" -ne 0 ]; then
  echo "Some tests failed or were blocked. Review the report; do not treat Blocked as Pass."
fi
exit "$TEST_EXIT"
