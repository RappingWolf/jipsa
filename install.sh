#!/bin/sh
set -eu
repo=RappingWolf/jipsa
file=Jipsa-mac.zip
mode="${1:-install}"
apps="${JIPSA_APPS:-$HOME/Applications}"
target="$apps/Jipsa.app"
pending="$apps/.Jipsa.ready.app"
previous="$apps/.Jipsa.previous.app"
failed="$apps/.Jipsa.update-failed"
running() {
  processes=$(/bin/ps -axo comm=) || return 0
  printf '%s\n' "$processes" | grep -F -e "$target/Contents/" -e "$previous/Contents/" >/dev/null
}
retire_claims() {
  for left in "$pending".[0-9]*; do
    case "${left#"$pending".}" in *[!0-9]*) continue ;; esac
    [ -d "$left" ] && [ ! -L "$left" ] || continue
    mv "$left" "$tmp/" || return 1
  done
}
replace() {
  replaced="$apps/.Jipsa.replaced.$$.app"
  if [ -d "$target" ] && ! mv "$target" "$replaced"; then return 1; fi
  if ! mv "$1" "$target"; then
    if [ -d "$replaced" ]; then mv "$replaced" "$target"; fi
    return 1
  fi
  if [ -d "$replaced" ]; then
    rm -rf "$previous"
    mv "$replaced" "$previous"
  fi
  if [ "$mode" = install ] && [ -d "$pending" ]; then mv "$pending" "$tmp/older"; fi
  if [ "$mode" = install ]; then retire_claims || return 1; fi
  rm -f "$failed"
  echo "Installed $target. The previous version, if any, is kept at $previous."
  launch
}
launch() {
  if [ -z "${JIPSA_APPS:-}" ]; then
    /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$target"
    unset JIPSA_DATA_DIR ELECTRON_RUN_AS_NODE
    open "$target"
  fi
}
if [ "$mode" = finish ]; then
  while running; do sleep 0.1; done
  claimed="$pending.${2:-$$}"
  if [ -z "${2:-}" ]; then
    [ ! -e "$claimed" ] || exit 1
    mv "$pending" "$claimed" 2>/dev/null || exit 0
  fi
  [ -d "$claimed" ] || exit 1
  if ! replace "$claimed"; then
    [ -e "$pending" ] || [ ! -d "$claimed" ] || mv "$claimed" "$pending"
    if [ ! -e "$failed" ]; then
      : > "$failed"
      launch
    fi
    exit 1
  fi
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
mkdir -p "$apps"
tmp=$(mktemp -d "$apps/.Jipsa.installing.XXXXXXXX")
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
if [ ! -x "$tmp/app/Jipsa.app/Contents/MacOS/Jipsa" ]; then
  echo "The download contains no Jipsa executable." >&2
  exit 1
fi
if [ "$mode" = prepare ]; then
  if [ -d "$pending" ]; then mv "$pending" "$tmp/older"; fi
  if ! mv "$tmp/app/Jipsa.app" "$pending"; then
    if [ -d "$tmp/older" ] && [ ! -e "$pending" ]; then mv "$tmp/older" "$pending"; fi
    exit 1
  fi
  retire_claims
  echo "ready $latest"
  exit 0
fi
if running; then
  echo "Quit Jipsa completely, then run this again. A running app is never replaced." >&2
  exit 1
fi
replace "$tmp/app/Jipsa.app" || exit 1
