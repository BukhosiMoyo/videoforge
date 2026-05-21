#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.." || exit 1

LOG_FILE="output/batch-renders/symaxx-quality-watchdog.log"
FORCE_MARKER="output/batch-renders/symaxx-quality-skip-covered-force-started.flag"
TARGET_IDS="${SYMAXX_TARGET_IDS:-1,2,3,5,6,7,8,9,10}"
SKIP_IDS="4"
mkdir -p "$(dirname "$LOG_FILE")"

echo "[$(date -Iseconds)] quality watchdog started" >> "$LOG_FILE"

while true; do
  echo "[$(date -Iseconds)] quality batch attempt starting" >> "$LOG_FILE"
  ATTEMPT_LOG="$(mktemp)"
  if [ ! -f "$FORCE_MARKER" ]; then
    touch "$FORCE_MARKER"
    pnpm exec tsx scripts/render-symaxx-roadmap.ts --resume --force --ids="$TARGET_IDS" --skipIds="$SKIP_IDS" 2>&1 | tee -a "$LOG_FILE" > "$ATTEMPT_LOG"
    code=${PIPESTATUS[0]}
  else
    pnpm exec tsx scripts/render-symaxx-roadmap.ts --resume --ids="$TARGET_IDS" --skipIds="$SKIP_IDS" 2>&1 | tee -a "$LOG_FILE" > "$ATTEMPT_LOG"
    code=${PIPESTATUS[0]}
  fi
  echo "[$(date -Iseconds)] quality batch attempt exited with code $code" >> "$LOG_FILE"

  if [ "$code" -eq 0 ]; then
    rm -f "$ATTEMPT_LOG"
    echo "[$(date -Iseconds)] quality batch completed successfully" >> "$LOG_FILE"
    exit 0
  fi

  if grep -q "insufficient_quota" "$ATTEMPT_LOG"; then
    rm -f "$ATTEMPT_LOG"
    echo "[$(date -Iseconds)] stopping quality watchdog because OpenAI quota is exhausted" >> "$LOG_FILE"
    exit 86
  fi

  rm -f "$ATTEMPT_LOG"

  echo "[$(date -Iseconds)] retrying quality batch in 60 seconds" >> "$LOG_FILE"
  sleep 60
done
