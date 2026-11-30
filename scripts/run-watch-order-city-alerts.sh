#!/bin/bash
# Paleidžia hub užsakymų miestų stebėtoją (launchd fone).
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
cd "$(dirname "$0")/.." || exit 1
exec ./node_modules/.bin/tsx scripts/watch-order-city-alerts.ts
