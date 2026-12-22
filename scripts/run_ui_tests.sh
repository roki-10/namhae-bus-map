#!/usr/bin/env bash
# Chrome's headless window on Windows is never narrower than 500px.
# Run the UI checks in a 360px frame and read the result from its parent.
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CHROME="${CHROME:-/c/Program Files/Google/Chrome/Application/chrome.exe}"
PYTHON="${PYTHON:-python}"
CHROME_FLAGS=()
if [[ "$OSTYPE" == linux* && -v CI ]]; then
  CHROME_FLAGS+=(--no-sandbox)
fi

cd "$ROOT" || exit 1
URL="$("$PYTHON" -I -c '
from pathlib import Path
from runpy import run_path
root = Path.cwd()
run_path("scripts/build.py")["build_ui_test"](root, root / "build" / "ui-test.html")
print((root / "build" / "ui-frame.html").as_uri())
')" || { echo "FAIL build_ui_test: could not build test page"; exit 1; }

cat > build/ui-frame.html <<'HTML' || { echo "FAIL ui-frame: could not write parent page"; exit 1; }
<!doctype html>
<meta charset="utf-8">
<title>UI checks at 360px</title>
<iframe src="ui-test.html" width="360" height="800" style="border:0" title="UI checks"></iframe>
<div id="ui-result"></div>
<script>
  const frame = document.querySelector('iframe');
  window.addEventListener('message', function (event) {
    if (event.source !== frame.contentWindow || typeof event.data !== 'string') return;
    document.getElementById('ui-result').textContent = event.data;
  });
</script>
HTML

PROFILE_DIR="$(mktemp -d)" || exit 1
trap 'rm -rf -- "$PROFILE_DIR"' EXIT
if command -v cygpath >/dev/null 2>&1; then
  WIN_PROFILE="$(cygpath -w "$PROFILE_DIR")"
else
  WIN_PROFILE="$PROFILE_DIR"
fi

MOTION_FLAG=--force-prefers-no-reduced-motion
if [ "${REDUCED_MOTION:-0}" = 1 ]; then
  MOTION_FLAG=--force-prefers-reduced-motion
fi

DOM="$(timeout 120s "$CHROME" "${CHROME_FLAGS[@]}" --headless=new --disable-gpu --no-first-run \
  "$MOTION_FLAG" --window-size=600,900 --virtual-time-budget=90000 \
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
