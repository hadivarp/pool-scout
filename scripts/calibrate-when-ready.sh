#!/usr/bin/env bash
#
# Run the calibration once the t24h sample is big enough, write the three cuts
# to a file, refresh the published page, and leave a result file behind that
# stops this from ever running again.
#
# It exists so the numbers get taken whether or not any particular laptop is
# awake at the time. Everything here runs as the poolscout user; the unit is
# skipped by ConditionPathExists once the result file is there, which is how
# it disables itself without needing privileges it should not have.
#
set -euo pipefail

APP_DIR=${APP_DIR:-/opt/poolscout/app}
OUT=${CALIBRATION_OUT:-/opt/poolscout/calibration.txt}
TARGET=${CALIBRATION_TARGET:-1000}

cd "$APP_DIR"

n=$(psql "$DATABASE_URL" -At -c "SELECT count(*) FROM observations WHERE checkpoint = 't24h'" 2>/dev/null || echo 0)
if ! [[ $n =~ ^[0-9]+$ ]]; then
  echo "could not read the t24h count; leaving the run for the next tick"
  exit 0
fi

if (( n < TARGET )); then
  echo "t24h sample is $n of $TARGET; not calibrating yet"
  exit 0
fi

TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT

{
  echo "Pool Scout calibration"
  echo "taken:  $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "sample: $n t24h observations at the time of the run"
  echo
  echo "=============================================================="
  echo "CUT 1 of 3 — default: positive class rug+gone, backfilled t0 rows included"
  echo "=============================================================="
  node dist/outcomes/calibrate.js
  echo
  echo "=============================================================="
  echo "CUT 2 of 3 — --rug-only: drops tokens that merely stopped being returned"
  echo "=============================================================="
  node dist/outcomes/calibrate.js --rug-only
  echo
  echo "=============================================================="
  echo "CUT 3 of 3 — --no-backfilled: drops the recovered t0 rows, which carry"
  echo "liquidity but no price and can only trigger the liquidity half of the test"
  echo "=============================================================="
  node dist/outcomes/calibrate.js --no-backfilled
} > "$TMP" 2>&1

# Moved into place in one step, so a half-written file can never be mistaken
# for a finished run or stop the next tick from retrying.
mv "$TMP" "$OUT"
trap - EXIT
echo "calibration written to $OUT"

# Refresh the published page now rather than waiting up to an hour. The
# backtest section only renders once the sample actually holds negatives, so
# this cannot publish a 100%-precision artifact.
if [[ -x $APP_DIR/scripts/publish-live.sh ]]; then
  "$APP_DIR/scripts/publish-live.sh" || echo "publish failed; the hourly timer will retry"
fi
