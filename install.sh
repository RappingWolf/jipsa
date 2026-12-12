#!/bin/sh
set -eu
repo=RappingWolf/jipsa
file=Jipsa-mac.zip
mode="${1:-install}"
apps="${JIPSA_APPS:-$HOME/Applications}"
target="$apps/Jipsa.app"
pending="$apps/.Jipsa.installing.app"
previous="$apps/.Jipsa.previous.app"
running() {
  processes=$(/bin/ps -axo command=) || return 0
  printf '%s\n' "$processes" | grep -F -e "$target/Contents/" -e "$previous/Contents/" >/dev/null
}
replace() {
  rm -rf "$previous"
  if [ -d "$target" ]; then mv "$target" "$previous"; fi
  if ! mv "$1" "$target"; then
    if [ -d "$previous" ]; then mv "$previous" "$target"; fi
    exit 1
  fi
  echo "Installed $target. The previous version, if any, is kept at $previous."
  if [ -z "${JIPSA_APPS:-}" ]; then
    /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$target"
    open "$target"
  fi
}
if [ "$mode" = finish ]; then
  while running; do sleep 0.1; done
  claimed="$apps/.Jipsa.installing.$$.app"
  if mv "$pending" "$claimed" 2>/dev/null; then replace "$claimed"; fi
  exit 0
fi
if [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null)" != 1 ]; then
  echo "Jipsa is built for Apple Silicon Macs only. This Mac has an Intel processor." >&2
  exit 1
fi
if [ "$mode" = install ] && running; then
  echo "Quit Jipsa completely, then run this again. A running app is never replaced." >&2
  exit 1
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fetch() {
  if [ -n "${JIPSA_RELEASE:-}" ]; then
    cp "$JIPSA_RELEASE/$1" "$tmp/$1" 2>/dev/null
  else
    curl -fsSL -o "$tmp/$1" "https://github.com/$repo/releases/download/latest/$1" 2>/dev/null
  fi
}
download() {
  if ! fetch "$1"; then
    echo "Could not download $1 from GitHub Releases. Check your connection and run this again." >&2
    exit 1
  fi
}
latest=unknown
if fetch Jipsa-build.txt; then latest=$(cat "$tmp/Jipsa-build.txt"); fi
if [ "$mode" = prepare ] && [ "$latest" = "${2:-}" ]; then
  echo latest
  exit 0
fi
download "$file"
download SHA256SUMS
expected=$(awk -v name="$file" '$2 == name { print $1 }' "$tmp/SHA256SUMS")
actual=$(/usr/bin/shasum -a 256 "$tmp/$file" | awk '{ print $1 }')
if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
  echo "The downloaded $file does not match its SHA256SUMS checksum. Nothing was installed; run this again." >&2
  exit 1
fi
/usr/bin/ditto -x -k "$tmp/$file" "$tmp/app"
/usr/bin/xattr -dr com.apple.quarantine "$tmp/app/Jipsa.app" 2>/dev/null || true
mkdir -p "$apps"
rm -rf "$pending"
/usr/bin/ditto "$tmp/app/Jipsa.app" "$pending"
if [ "$mode" = prepare ]; then
  echo "ready $latest"
  exit 0
fi
if running; then
  echo "Quit Jipsa completely, then run this again. A running app is never replaced." >&2
  exit 1
fi
replace "$pending"
