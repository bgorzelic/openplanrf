#!/usr/bin/env bash
# Installs each package the way a person would, and runs smoke.mjs on the result. One failure fails the whole run.
# Usage: desktop/try.sh <package>...   (in the repository root, with Playwright installed in tests-e2e/)
# PATIENCE is how long a step may take, in milliseconds. It installs for real: use a machine you can throw away.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
sudo=; [ "$(uname)" = Linux ] && [ "$(id -u)" != 0 ] && sudo=sudo
win() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else printf %s "$1"; fi; }
for package in "$@"; do
  echo "== $(basename "$package")"
  [ -f "$package" ] || { echo "missing: $package" >&2; exit 1; }
  file=$(cd "$(dirname "$package")" && pwd)/$(basename "$package"); dir=$(mktemp -d); switches=()
  case "$file" in
    *.deb) $sudo apt-get install -y "$file" >/dev/null; app=/opt/OpenplanRF/openplanrf;;
    *.rpm) $sudo dnf install -y "$file" >/dev/null; app=/opt/OpenplanRF/openplanrf;;
    *.AppImage) cp "$file" "$dir/"; app="$dir/$(basename "$file")"; chmod +x "$app";;
    *.tar.gz) tar -xzf "$file" -C "$dir"; app=$(echo "$dir"/*/openplanrf.sh);;
    *-setup.exe) MSYS2_ARG_CONV_EXCL='*' "$file" /S "/D=$(win "$dir")\\app"; app="$dir/app/OpenplanRF.exe";;
    *-windows-*.zip) powershell -NoProfile -Command "Expand-Archive -LiteralPath '$(win "$file")' -DestinationPath '$(win "$dir")'"; app="$dir/OpenplanRF.exe";;
    *.dmg) hdiutil attach "$file" -nobrowse -readonly -mountpoint "$dir/disk" >/dev/null; mkdir "$dir/apps"; cp -R "$dir/disk/OpenplanRF.app" "$dir/apps/"; hdiutil detach "$dir/disk" >/dev/null; app="$dir/apps/OpenplanRF.app/Contents/MacOS/OpenplanRF";;
    *-mac-*.zip) ditto -xk "$file" "$dir"; app="$dir/OpenplanRF.app/Contents/MacOS/OpenplanRF";;
    *) echo "no way to install $file" >&2; exit 1;;
  esac
  [ -f "$app" ] || { echo "installed, but $app is not there" >&2; exit 1; }
  case "$app" in *.app/*) codesign --verify --deep --strict "${app%/Contents/*}";; esac
  # Chromium refuses to run its sandbox as root, which is what a container gives us.
  if [ "$(uname)" = Linux ] && [ "$(id -u)" = 0 ]; then switches=(--no-sandbox); fi
  run=(node "$here/smoke.mjs" "$(win "$app")" ${switches[@]+"${switches[@]}"})
  if [ "$(uname)" = Linux ]; then xvfb-run -a -s '-screen 0 1600x1000x24' "${run[@]}"; else "${run[@]}"; fi
done
echo "all $# packages work"
