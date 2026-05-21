#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.." || exit 1

LOG_FILE="output/batch-renders/symaxx-new-pages-watchdog.log"
QUALITY_SESSION="videoforge-symaxx-quality"
HANDOFF_SESSION="videoforge-symaxx-quality-handoff"
# Already covered manually on the live site:
# 34 Homepage, 36 SEO Services, 37 Digital Marketing.
SKIP_IDS="34,36,37"
mkdir -p "$(dirname "$LOG_FILE")"

echo "[$(date -Iseconds)] new-pages watchdog queued" >> "$LOG_FILE"
echo "[$(date -Iseconds)] waiting for $QUALITY_SESSION to finish before starting roadmap items 34+; skip ids: $SKIP_IDS" >> "$LOG_FILE"

while screen -ls | grep -q "[.]$QUALITY_SESSION" || screen -ls | grep -q "[.]$HANDOFF_SESSION"; do
  sleep 60
done

echo "[$(date -Iseconds)] quality session finished; starting new roadmap pages" >> "$LOG_FILE"

while true; do
  echo "[$(date -Iseconds)] new-pages batch attempt starting" >> "$LOG_FILE"
  ATTEMPT_LOG="$(mktemp)"
  pnpm exec tsx scripts/render-symaxx-roadmap.ts --resume --startFrom=34 --skipIds="$SKIP_IDS" 2>&1 | tee -a "$LOG_FILE" > "$ATTEMPT_LOG"
  code=${PIPESTATUS[0]}
  echo "[$(date -Iseconds)] new-pages batch attempt exited with code $code" >> "$LOG_FILE"

  if [ "$code" -eq 0 ]; then
    rm -f "$ATTEMPT_LOG"
    echo "[$(date -Iseconds)] new-pages batch completed successfully" >> "$LOG_FILE"
    exit 0
  fi

  if grep -q "insufficient_quota" "$ATTEMPT_LOG"; then
    rm -f "$ATTEMPT_LOG"
    echo "[$(date -Iseconds)] stopping new-pages watchdog because OpenAI quota is exhausted" >> "$LOG_FILE"
    exit 86
  fi

  rm -f "$ATTEMPT_LOG"

  echo "[$(date -Iseconds)] retrying new-pages batch in 60 seconds" >> "$LOG_FILE"
  sleep 60
done
