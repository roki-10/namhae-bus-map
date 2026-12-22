#!/usr/bin/env bash
# Build the standalone app with UI checks, then read Chrome's final DOM.
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CHROME="${CHROME:-/c/Program Files/Google/Chrome/Application/chrome.exe}"

cd "$ROOT" || exit 1
python -I -c '
from pathlib import Path
from runpy import run_path
root = Path.cwd()
run_path("scripts/build.py")["build_ui_test"](root, root / "build" / "ui-test.html")
' || { echo "FAIL build_ui_test: could not build test page"; exit 1; }

PROFILE_DIR="$(mktemp -d)" || exit 1
trap 'rm -rf -- "$PROFILE_DIR"' EXIT
if command -v cygpath >/dev/null 2>&1; then
  WIN_ROOT="$(cygpath -m "$ROOT")"
  WIN_PROFILE="$(cygpath -w "$PROFILE_DIR")"
else
  WIN_ROOT="$ROOT"
  WIN_PROFILE="$PROFILE_DIR"
fi
URL="file:///$(printf '%s' "${WIN_ROOT#/}" | sed 's/ /%20/g')/build/ui-test.html"

DOM="$(timeout 120s "$CHROME" --headless=new --disable-gpu --no-first-run \
  --window-size=360,800 --virtual-time-budget=90000 \
  --user-data-dir="$WIN_PROFILE" --dump-dom "$URL" 2>/dev/null)" || {
  if [ "$?" -eq 124 ]; then
    echo "FAIL Chrome: no result within 120 seconds"
  else
    echo "FAIL Chrome: could not load test page"
  fi
  exit 1
}

RESULT="$(printf '%s' "$DOM" | tr -d '\r' \
  | sed -n 's/.*<div id="ui-result">\([^<]*\)<\/div>.*/\1/p' | head -n 1 \
  | sed -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&quot;/"/g' -e 's/&amp;/\&/g')"
if [ -z "$RESULT" ]; then
  echo "FAIL ui-result: no result found in test page output"
  exit 1
fi
echo "$RESULT"
[[ "$RESULT" =~ ^PASS\ [0-9]+$ ]] || exit 1
