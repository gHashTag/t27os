#!/usr/bin/env bash
# Isolated launcher for Antigravity.app routed through T27 Ladder (:3133) in AUTO mode.
# Process-local env only: never calls `launchctl setenv` and never edits global configs.
# Uses a dedicated Electron --user-data-dir so it runs independently alongside a normal
# Antigravity.app instance without hitting requestSingleInstanceLock().
#
# Usage:
#   ~/.t27os/bin/antigravity-ladder.sh              # launch Antigravity.app via :3133
#   ~/.t27os/bin/antigravity-ladder.sh --print-env  # show AGY_LLM_* vars (key masked)

set -euo pipefail

APP_BIN="${AGY_APP_BIN:-/Applications/Antigravity.app/Contents/MacOS/Antigravity}"
PROFILE_DIR="${AGY_LADDER_PROFILE_DIR:-$HOME/.t27os/antigravity-ladder-profile}"

export AGY_LLM_GATEWAY_URL="${AGY_LLM_GATEWAY_URL:-http://127.0.0.1:3133}"
export AGY_LLM_GATEWAY_WIRE_PROTOCOL="${AGY_LLM_GATEWAY_WIRE_PROTOCOL:-openai}"
export AGY_LLM_GATEWAY_API_KEY="${AGY_LLM_GATEWAY_API_KEY:-ladder-local}"
export AGY_LLM_GATEWAY_MODELS="${AGY_LLM_GATEWAY_MODELS:-auto}"
export AGY_LLM_GATEWAY_TIER_FLASH="${AGY_LLM_GATEWAY_TIER_FLASH:-auto}"
export AGY_LLM_GATEWAY_TIER_FLASH_LITE="${AGY_LLM_GATEWAY_TIER_FLASH_LITE:-auto}"
export AGY_LLM_GATEWAY_TIER_PRO="${AGY_LLM_GATEWAY_TIER_PRO:-auto}"
export AGY_LLM_GATEWAY_HEADERS="${AGY_LLM_GATEWAY_HEADERS:-x-trace-agent: antigravity}"

if [[ "${1:-}" == "--print-env" ]]; then
  env | grep '^AGY_LLM' | sort | sed 's/^\(AGY_LLM_GATEWAY_API_KEY=\).*/\1<masked>/'
  exit 0
fi

if [[ ! -x "$APP_BIN" ]]; then
  echo "error: Antigravity binary not found or not executable: $APP_BIN" >&2
  exit 1
fi

mkdir -p "$PROFILE_DIR"
exec "$APP_BIN" --user-data-dir="$PROFILE_DIR" "$@"
