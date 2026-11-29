#!/usr/bin/env bash
# Renders a magnified crop of an image to PNG with headless Chrome.
#
#   scripts/crop_image.sh <image> <x> <y> <w> <h> <scale> <out.png>
#
# (x, y, w, h) is the region in source-image pixels; the PNG is
# round(w*scale) x round(h*scale) pixels. Used to read the timetable
# images at (or above) native resolution, one region at a time.
set -euo pipefail

if [ "$#" -ne 7 ]; then
  echo "usage: $0 <image> <x> <y> <w> <h> <scale> <out.png>" >&2
  exit 2
fi

IMG="$1"; X="$2"; Y="$3"; W="$4"; H="$5"; SCALE="$6"; OUT="$7"
CHROME="${CHROME:-/c/Program Files/Google/Chrome/Application/chrome.exe}"
PYTHON="${PYTHON:-python}"

if [ ! -f "$IMG" ]; then
  echo "no such image: $IMG" >&2
  exit 1
fi

to_win() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
to_url() {
  if command -v cygpath >/dev/null 2>&1; then
    local win_path
    win_path="$(cygpath -m "$1")"
    printf 'file:///%s' "$(printf '%s' "$win_path" | sed -e 's/%/%25/g' -e 's/ /%20/g' -e 's/#/%23/g')"
  else
    "$PYTHON" -I -c 'from pathlib import Path; import sys; print(Path(sys.argv[1]).as_uri())' "$1"
  fi
}

# Output size and image offset (float math in awk).
read -r OW OH LEFT TOP <<EOF
$(awk -v x="$X" -v y="$Y" -v w="$W" -v h="$H" -v s="$SCALE" \
  'BEGIN { printf "%d %d %.4f %.4f\n", w * s + 0.5, h * s + 0.5, -x * s, -y * s }')
EOF

IMG_ABS="$(cd "$(dirname "$IMG")" && pwd)/$(basename "$IMG")"
mkdir -p "$(dirname "$OUT")"
OUT_ABS="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"

TMP="$(mktemp -d)"
# Chrome helper processes can hold profile files for a moment after exit.
cleanup() {
  local i
  for i in 1 2 3 4 5; do
    rm -rf "$TMP" 2>/dev/null && return 0
    sleep 1
  done
  return 0
}
trap cleanup EXIT

IMG_URL="$(to_url "$IMG_ABS")"
CROP_URL="$(to_url "$TMP/crop.html")"

cat > "$TMP/crop.html" <<HTML
<!doctype html>
<html><head><meta charset="utf-8"><style>
html, body { margin: 0; padding: 0; background: #fff; overflow: hidden; }
img { position: absolute; left: ${LEFT}px; top: ${TOP}px;
      transform: scale(${SCALE}); transform-origin: 0 0; }
</style></head>
<body><img src="$IMG_URL"></body></html>
HTML

rm -f "$OUT_ABS"
"$CHROME" --headless=new --disable-gpu --no-first-run --hide-scrollbars \
  --force-device-scale-factor=1 \
  --user-data-dir="$(to_win "$TMP/profile")" \
  --window-size="${OW},${OH}" \
  --screenshot="$(to_win "$OUT_ABS")" \
  "$CROP_URL" >/dev/null 2>&1 || true

if [ ! -s "$OUT_ABS" ]; then
  echo "crop failed: $OUT_ABS was not written" >&2
  exit 1
fi
echo "$OUT ${OW}x${OH}"
