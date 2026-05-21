#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.." || exit 1

LOG="output/batch-renders/symaxx-roadmap-watchdog.log"
RUN_LOG="output/batch-renders/symaxx-roadmap-run.log"
mkdir -p output/batch-renders

timestamp() {
  date '+%Y-%m-%dT%H:%M:%S%z'
}

echo "[$(timestamp)] watchdog started" >> "$LOG"

while true; do
  echo "[$(timestamp)] batch attempt starting" >> "$LOG"
  pnpm exec tsx scripts/render-symaxx-roadmap.ts --resume >> "$RUN_LOG" 2>&1
  code=$?
  echo "[$(timestamp)] batch attempt exited with code $code" >> "$LOG"

  if [ "$code" -eq 0 ]; then
    echo "[$(timestamp)] batch completed successfully" >> "$LOG"
    exit 0
  fi

  echo "[$(timestamp)] retrying in 60 seconds" >> "$LOG"
  sleep 60
done
