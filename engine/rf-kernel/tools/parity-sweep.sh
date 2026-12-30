#!/usr/bin/env bash
# Generate synthetic scenes over a range of seeds and check each against Openplan's existing predictor.
# Usage (from engine/rf-kernel): tools/parity-sweep.sh [first-seed, default 1] [count, default 25] [extra gen options...]
# Fails on the first scene where a same-floor cell differs. Scenes and references land in out/sweep/ (git-ignored).
set -euo pipefail
cd "$(dirname "$0")/.."
first=${1:-1}; count=${2:-25}; shift $(( $# < 2 ? $# : 2 ))
cargo build --release --quiet
bin=target/release/openplan-rf; dir=out/sweep; mkdir -p "$dir"
for ((seed = first; seed < first + count; seed++)); do
  scene="$dir/s$seed.scene.json"; ref="$dir/s$seed.reference.json"
  "$bin" gen --seed "$seed" "$@" -o "$scene" 2>/dev/null
  node tools/openplan-reference.mjs --scene "$scene" --out "$ref" 2>/dev/null
  if ! report=$("$bin" parity "$scene" "$ref" 2>&1); then
    printf 'seed %s: same-floor mismatch\n%s\n' "$seed" "$report" >&2; exit 1
  fi
  awk -v s="$seed" '/^Kernel physics/ { exit } $3 == "same" { c += $4; k += $5 } END { printf "seed %-4s same-floor cells compared %6d, skipped %4d, differing 0\n", s, c, k }' <<<"$report"
done
echo "parity sweep: $count scenes, no same-floor differences"
