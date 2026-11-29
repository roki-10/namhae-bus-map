#!/usr/bin/env bash
# Run the exhaustive browser check. Unreachable pairs are allowed.
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CHROME="${CHROME:-/c/Program Files/Google/Chrome/Application/chrome.exe}"
PYTHON="${PYTHON:-python}"

"$PYTHON" -I "$SCRIPT_DIR/emit_data_js.py" >/dev/null || exit 1

PAGE="$ROOT/tests/pairs.check.html"
if command -v cygpath >/dev/null 2>&1; then
  PAGE="$(cygpath -m "$PAGE")" || exit 1
fi
URL="$("$PYTHON" -I -c 'from pathlib import Path; import sys; print(Path(sys.argv[1]).as_uri())' \
  "$PAGE")" || exit 1

PROFILE_DIR="$(mktemp -d)" || exit 1
trap 'rm -rf "$PROFILE_DIR"' EXIT
if command -v cygpath >/dev/null 2>&1; then
  CHROME_PROFILE="$(cygpath -w "$PROFILE_DIR")" || exit 1
else
  CHROME_PROFILE="$PROFILE_DIR"
fi

DOM="$("$CHROME" --headless=new --disable-gpu --no-first-run \
  --user-data-dir="$CHROME_PROFILE" --dump-dom "$URL" 2>/dev/null)" || {
  echo 'Chrome에서 전수 점검 페이지를 열지 못했습니다.'
  exit 1
}

RESULT="$(printf '%s' "$DOM" | "$PYTHON" -I -c '
import html
import re
import sys

sys.stdin.reconfigure(encoding="utf-8")
dom = sys.stdin.read()
match = re.search(r"<pre id=\"result\">([^<]*)</pre>", dom)
if match:
    sys.stdout.buffer.write(html.unescape(match[1]).strip().encode("utf-8"))
')" || exit 1

if [ -z "$RESULT" ]; then
  echo '전수 점검 결과를 찾지 못했습니다.'
  exit 1
fi

printf '%s\n' "$RESULT"
SUMMARY="${RESULT%%$'\n'*}"
[[ "$SUMMARY" =~ ^PAIRS\ [0-9]+\ CONNECTED\ [0-9]+\ UNREACHABLE\ [0-9]+\ MISMATCH\ 0$ ]]
