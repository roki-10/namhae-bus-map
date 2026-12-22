#!/usr/bin/env bash
# Runs the browser-based JS engine tests in headless Chrome (no Node.js needed).
# Exit 0 only if the #result text of tests/engine.test.html starts with PASS.
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"

# Optional build step (added in a later task); skipped silently when absent.
if [ -f "$ROOT/scripts/emit_data_js.py" ]; then
  python -I "$ROOT/scripts/emit_data_js.py" || exit 1
fi

# Convert the repo path to a Windows form usable in a file:// URL.
if command -v cygpath >/dev/null 2>&1; then
  WIN_ROOT="$(cygpath -m "$ROOT")"
else
  WIN_ROOT="$ROOT"
fi
URL="file:///$(printf '%s' "$WIN_ROOT" | sed 's/ /%20/g')/tests/engine.test.html"

PROFILE_DIR="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then
  WIN_PROFILE="$(cygpath -w "$PROFILE_DIR")"
else
  WIN_PROFILE="$PROFILE_DIR"
fi

DOM="$(timeout 120s "$CHROME" --headless=new --disable-gpu --no-first-run \
  --user-data-dir="$WIN_PROFILE" --dump-dom "$URL" 2>/dev/null)"
CHROME_STATUS=$?
rm -rf "$PROFILE_DIR"
if [ "$CHROME_STATUS" -eq 124 ]; then
  echo "FAIL Chrome: no result within 120 seconds"
  exit 1
fi

RESULT="$(printf '%s' "$DOM" | tr -d '\r' \
  | sed -n 's/.*<div id="result">\([^<]*\)<\/div>.*/\1/p' | head -n 1)"
RESULT="$(printf '%s' "$RESULT" | sed -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&quot;/"/g' -e 's/&amp;/\&/g')"

if [ -z "$RESULT" ]; then
  echo "FAIL no #result found in test page output"
  exit 1
fi

echo "$RESULT"
case "$RESULT" in
  PASS*) exit 0 ;;
  *) exit 1 ;;
esac
