#!/bin/bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RUN_SCRIPT="$PROJECT_DIR/scripts/run-watch-order-city-alerts.sh"
LOG_DIR="$HOME/Library/Logs"
PLIST_DEST="$HOME/Library/LaunchAgents/lt.piksel.watch-order-city-alerts.plist"
UID_NUM="$(id -u)"

chmod +x "$RUN_SCRIPT"
mkdir -p "$LOG_DIR" "$HOME/Library/LaunchAgents"

sed \
  -e "s|__PROJECT_DIR__|$PROJECT_DIR|g" \
  -e "s|__RUN_SCRIPT__|$RUN_SCRIPT|g" \
  -e "s|__LOG_DIR__|$LOG_DIR|g" \
  "$PROJECT_DIR/scripts/lt.piksel.watch-order-city-alerts.plist.template" > "$PLIST_DEST"

launchctl bootout "gui/$UID_NUM" "$PLIST_DEST" 2>/dev/null || true
launchctl bootstrap "gui/$UID_NUM" "$PLIST_DEST"
launchctl enable "gui/$UID_NUM/lt.piksel.watch-order-city-alerts" 2>/dev/null || true
launchctl kickstart -k "gui/$UID_NUM/lt.piksel.watch-order-city-alerts"

echo "Užsakymų stebėtojas įdiegtas."
echo "Žurnalas: $LOG_DIR/piksel-watch-order-city-alerts.log"
