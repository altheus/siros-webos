#!/usr/bin/env bash
# Render brand/icon.svg to the PNGs the app needs, and the flat launch splash.
# Requires Google Chrome (headless) and macOS `sips`. Run from anywhere: brand/render.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/brand.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

shot() { # <html body> <width> <height> <png>
  printf '<!doctype html><style>html,body{margin:0;background:#0B0C10}img{display:block}</style>%s' "$1" > "$TMP/page.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --user-data-dir="$TMP/profile" \
    --window-size="$2,$3" --screenshot="$4" "file://$TMP/page.html" >/dev/null 2>&1
}

shot "<img src=\"file://$ROOT/brand/icon.svg\" width=1024 height=1024>" 1024 1024 "$TMP/icon.png"
sips -z 130 130 "$TMP/icon.png" --out "$ROOT/public/largeIcon.png" >/dev/null
sips -z 80 80 "$TMP/icon.png" --out "$ROOT/public/icon.png" >/dev/null
shot "" 1920 1080 "$ROOT/public/splash.png"
