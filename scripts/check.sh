#!/usr/bin/env bash
# The AGENTS.md pre-commit bar in one command: the regression suite (regression/run.mjs), the Rust RF kernel, both app builds, a secret scan.
# Usage: scripts/check.sh [--fast]   (--fast skips the importer build, about 16 MB with OCR)
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
fast=${1:-}

step() { printf '\n== %s\n' "$1"; }

step 'regression suite: engine, importer, planner build, planner, survey, saved files, hosted gate'
node "$root/regression/run.mjs"

step 'rf-kernel (Rust): format, lint, tests'
if command -v cargo >/dev/null; then (cd "$root/engine/rf-kernel" && cargo fmt --check && cargo clippy --quiet --all-targets -- -D warnings && cargo test --quiet); else echo 'cargo not installed: skipped (CI runs it)'; fi

if [[ "$fast" != '--fast' ]]; then
  step 'importer build'
  (cd "$root/importer" && node build.mjs)
fi

step 'secret scan (gitleaks: staged changes and history)'
command -v gitleaks >/dev/null || { echo 'gitleaks not installed: brew install gitleaks' >&2; exit 1; }
gitleaks protect --staged --source "$root" --redact --no-banner
gitleaks detect --source "$root" --redact --no-banner

printf '\nall checks passed\n'
