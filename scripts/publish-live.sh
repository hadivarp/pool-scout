#!/usr/bin/env bash
#
# Render the read-only view and publish it as a static page.
#
# Nothing listens and no port is opened: the scout renders HTML on the host
# that can reach the database, scans it, and pushes the file to a branch that
# GitHub Pages serves. The machine serving the page never touches Postgres.
#
#   scripts/publish-live.sh            render, scan, commit and push if changed
#   scripts/publish-live.sh --dry-run  render and scan only, publish nothing
#
set -euo pipefail

APP_DIR=${APP_DIR:-/opt/poolscout/app}
PAGES_DIR=${PAGES_DIR:-/opt/poolscout/pages}
PAGES_BRANCH=${PAGES_BRANCH:-gh-pages}
PAGES_PATH=${PAGES_PATH:-live}
# Exact strings that must never appear in the generated page, newline
# separated. Set in the environment, never in this file: the host address is
# the main thing being kept out, and writing it here would put it in the
# repository it is being kept out of.
PUBLISH_FORBID=${PUBLISH_FORBID:-}

red()   { printf '\033[31m%s\033[0m\n' "$1"; }
fail()  { red "BLOCKED: $1"; exit 1; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
OUT="$TMP/index.html"

# ---- 1. render -------------------------------------------------------------

node "$APP_DIR/dist/web/snapshot.js" "$OUT" >/dev/null
[[ -s $OUT ]] || fail "the renderer produced an empty page"

# ---- 2. scan the generated page --------------------------------------------
#
# Two kinds of check. Exact forbidden strings catch our own infrastructure.
# Credential shapes catch anything that looks like a secret whatever its
# source. Deliberately NOT a bare IP-address regex: a pool name is
# attacker-chosen text, and naming a token after any dotted quad must not be
# enough to wedge the publisher.

if [[ -n $PUBLISH_FORBID ]]; then
  while IFS= read -r needle; do
    [[ -z $needle ]] && continue
    if grep -qF -- "$needle" "$OUT"; then
      fail "the generated page contains a forbidden string"
    fi
  done <<< "$PUBLISH_FORBID"
fi

CRED='postgres(ql)?://|[0-9]{8,10}:[A-Za-z0-9_-]{35}|BEGIN [A-Z ]*PRIVATE KEY|DATABASE_URL|TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID|COINGECKO_API_KEY'
if grep -nIE "$CRED" "$OUT"; then
  fail "the generated page looks like it carries a credential"
fi

if [[ ${1:-} == --dry-run ]]; then
  printf 'scanned clean: %s bytes\n' "$(wc -c < "$OUT")"
  exit 0
fi

# ---- 3. publish ------------------------------------------------------------

[[ -d $PAGES_DIR/.git ]] || fail "$PAGES_DIR is not a git checkout; run the one-time setup first"

git -C "$PAGES_DIR" fetch --quiet origin "$PAGES_BRANCH"
git -C "$PAGES_DIR" checkout --quiet "$PAGES_BRANCH"
git -C "$PAGES_DIR" reset --quiet --hard "origin/$PAGES_BRANCH"

mkdir -p "$PAGES_DIR/$PAGES_PATH"
cp "$OUT" "$PAGES_DIR/$PAGES_PATH/index.html"

if git -C "$PAGES_DIR" diff --quiet -- "$PAGES_PATH/index.html"; then
  echo "page unchanged, nothing to publish"
  exit 0
fi

git -C "$PAGES_DIR" add "$PAGES_PATH/index.html"
git -C "$PAGES_DIR" commit --quiet -m "Publish live view $(date -u +%Y-%m-%dT%H:%MZ)"
git -C "$PAGES_DIR" push --quiet origin "$PAGES_BRANCH"
echo "published $PAGES_PATH/index.html"
