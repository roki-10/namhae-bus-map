#!/usr/bin/env bash
# Run the synchronous pair check and require a complete zero-mismatch summary.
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
"$PYTHON" -I scripts/emit_data_js.py >/dev/null || exit 1
URL="$("$PYTHON" -I -c '
from pathlib import Path
print((Path.cwd() / "tests" / "pairs.check.html").as_uri())
')" || exit 1

PROFILE_DIR="$(mktemp -d)" || exit 1
trap 'rm -rf -- "$PROFILE_DIR"' EXIT
if command -v cygpath >/dev/null 2>&1; then
  WIN_PROFILE="$(cygpath -w "$PROFILE_DIR")"
else
  WIN_PROFILE="$PROFILE_DIR"
fi

DOM="$(timeout 600s "$CHROME" "${CHROME_FLAGS[@]}" --headless=new --disable-gpu --no-first-run \
  --user-data-dir="$WIN_PROFILE" --dump-dom "$URL" 2>/dev/null)" || {
  if [ "$?" -eq 124 ]; then
    echo "FAIL Chrome: no result within 600 seconds"
  else
    echo "FAIL Chrome: could not load test page"
  fi
  exit 1
}

# The result spans several lines. Decode Chrome's escaped text exactly once.
printf '%s' "$DOM" | "$PYTHON" -I -X utf8 -c '
import html
import re
import sys

match = re.search(r"""<div id="result">([^<]*)</div>""", sys.stdin.read())
if not match or not match[1].strip():
    sys.exit("FAIL no #result found in test page output")
result = html.unescape(match[1])
print(result)
summary = re.fullmatch(r"PAIRS ([1-9]\d*) CONNECTED (\d+) UNREACHABLE (\d+) MISMATCH 0",
                       result.splitlines()[0])
if not summary or int(summary[1]) != int(summary[2]) + int(summary[3]):
    sys.exit(1)
'
