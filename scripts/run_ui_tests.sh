#!/usr/bin/env bash
# Run the wrapper that hosts the UI checks in a 360px iframe. Exit 0 only for a PASS count.
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CHROME="${CHROME:-/c/Program Files/Google/Chrome/Application/chrome.exe}"
PYTHON="${PYTHON:-python}"

"$PYTHON" -I "$SCRIPT_DIR/build.py" --ui-test >/dev/null || exit 1

if command -v cygpath >/dev/null 2>&1; then
  WIN_ROOT="$(cygpath -m "$ROOT")"
  URL="file:///$(printf '%s' "${WIN_ROOT#/}" | sed 's/ /%20/g')/build/ui-test.html"
else
  URL="$("$PYTHON" -I -c 'from pathlib import Path; import sys; print(Path(sys.argv[1]).as_uri())' \
    "$ROOT/build/ui-test.html")" || exit 1
fi

PROFILE_DIR="$(mktemp -d)" || exit 1
trap 'rm -rf "$PROFILE_DIR"' EXIT
if command -v cygpath >/dev/null 2>&1; then
  WIN_PROFILE="$(cygpath -w "$PROFILE_DIR")"
else
  WIN_PROFILE="$PROFILE_DIR"
fi

DOM="$("$CHROME" --headless=new --disable-gpu --no-first-run \
  --user-data-dir="$WIN_PROFILE" --window-size=500,900 --virtual-time-budget=15000 \
  --dump-dom "$URL" 2>/dev/null)" || {
  echo "FAIL could not open the UI test page in Chrome"
  exit 1
}

RESULT="$(printf '%s' "$DOM" | tr -d '\r' \
  | sed -n 's/.*<div id="ui-result">\([^<]*\)<\/div>.*/\1/p' | head -n 1)"
RESULT="$(printf '%s' "$RESULT" | sed -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&quot;/"/g' -e 's/&amp;/\&/g')"

if [ -z "$RESULT" ]; then
  echo "FAIL no result received from the UI iframe"
  exit 1
fi

echo "$RESULT"
[[ "$RESULT" =~ ^PASS\ [0-9]+$ ]]
