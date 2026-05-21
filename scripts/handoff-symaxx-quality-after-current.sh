#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.." || exit 1

LOG_FILE="output/batch-renders/symaxx-quality-watchdog.log"
CURRENT_JOB_ID="${1:-84}"
QUALITY_SESSION="videoforge-symaxx-quality"
mkdir -p "$(dirname "$LOG_FILE")"

echo "[$(date -Iseconds)] handoff watching job $CURRENT_JOB_ID before restarting quality batch with covered pages skipped" >> "$LOG_FILE"

while true; do
  status=$(set -a; source .env; set +a; pnpm exec tsx -e "(async () => { const { getRenderJobById } = await import('./server/db'); const job = await getRenderJobById(Number(process.argv[1])); console.log(job?.status ?? 'missing'); process.exit(0); })().catch(() => { console.log('unknown'); process.exit(0); });" "$CURRENT_JOB_ID" | tail -n 1)

  if [ "$status" = "complete" ] || [ "$status" = "failed" ] || [ "$status" = "missing" ]; then
    if [ "$status" = "complete" ]; then
      target_ids="2,3,5,6,7,8,9,10"
    else
      target_ids="1,2,3,5,6,7,8,9,10"
    fi
    echo "[$(date -Iseconds)] handoff detected job $CURRENT_JOB_ID status: $status" >> "$LOG_FILE"
    screen -S "$QUALITY_SESSION" -X quit >/dev/null 2>&1 || true
    sleep 5
    screen -wipe >/dev/null 2>&1 || true
    screen -dmS "$QUALITY_SESSION" bash -lc "SYMAXX_TARGET_IDS='$target_ids' '$SCRIPT_DIR/run-symaxx-quality-watchdog.sh'"
    echo "[$(date -Iseconds)] handoff restarted $QUALITY_SESSION with Website Design skipped; target ids: $target_ids" >> "$LOG_FILE"
    exit 0
  fi

  sleep 10
done
