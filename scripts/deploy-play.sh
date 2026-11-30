#!/bin/bash
# Deploy TIK į play.piksel.lt (Vercel projektas piksel-play).
#
# Projektas nurodomas per VERCEL_PROJECT_ID, tai .vercel/project.json
# (kuris rodo į piksel-orders-app → go.piksel.lt) čia nedalyvauja.
# go.piksel.lt ir hub.piksel.lt šiuo skriptu nepasiekiami.
#
# Naudojimas:
#   ./scripts/deploy-play.sh              # su patvirtinimu
#   SKIP_CONFIRM=1 ./scripts/deploy-play.sh
set -euo pipefail

PLAY_PROJECT_ID="prj_RQ5I38JMe7z6ZrMZR2t4TPH8prZB"
PLAY_ORG_ID="team_RLXAoyyWyJ5fHcxpmmjOnBIe"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! grep -q '"name": "piksel-orders-app"' package.json 2>/dev/null; then
  echo "Ne tas katalogas: $ROOT" >&2
  exit 1
fi

echo "==> Taikinys:  piksel-play → https://play.piksel.lt"
echo "    Katalogas: $ROOT"
echo "    go.piksel.lt / hub.piksel.lt NEkliudomi."
echo

if [[ "${SKIP_CONFIRM:-0}" != "1" ]]; then
  read -r -p "Siųsti į play.piksel.lt? [y/N] " answer
  case "$answer" in
    y | Y) ;;
    *)
      echo "Atšaukta."
      exit 1
      ;;
  esac
fi

export VERCEL_ORG_ID="$PLAY_ORG_ID"
export VERCEL_PROJECT_ID="$PLAY_PROJECT_ID"

vercel deploy --prod --yes --local-config vercel.play-inbox.json "$@"
