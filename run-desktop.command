#!/bin/bash
cd "$(dirname "$0")"
./run-macos.sh desktop
RESULT=$?
echo ""
read -n 1 -s -r -p "Run finished. Press any key to close this window..."
echo ""
exit "$RESULT"
