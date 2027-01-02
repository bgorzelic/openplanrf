#!/bin/sh
# Starts OpenplanRF from the unpacked tar.gz. Ubuntu and some others don't let an unpacked program set up the browser engine's own sandbox,
# and then it would not start at all. Where that is so, it starts without the sandbox.
dir=$(dirname "$(readlink -f "$0")")
if ! unshare -Ur true 2>/dev/null; then set -- --no-sandbox "$@"; fi
exec "$dir/openplanrf" "$@"
