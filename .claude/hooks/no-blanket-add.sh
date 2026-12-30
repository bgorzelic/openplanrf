#!/usr/bin/env bash
# PreToolUse(Bash): refuse blanket staging. AGENTS.md: stage explicit paths, never everything.
set -euo pipefail
cmd=$(jq -r '.tool_input.command // ""')
if grep -Eq '(^|[;&|[:space:]])git[[:space:]]+add[[:space:]]+([^;&|]*[[:space:]])?(-A|--all|\.|:/)([[:space:]]|$|[;&|])' <<<"$cmd"; then
  echo 'Blocked: stage explicit paths (AGENTS.md), not git add -A / --all / . ' >&2
  exit 2
fi
