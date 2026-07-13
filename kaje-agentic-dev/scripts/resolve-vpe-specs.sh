#!/usr/bin/env bash
# kaje-agentic-dev — resolve the vpe-specs root
#
# Prints the ABSOLUTE path of the vpe-specs context plane, or nothing (empty
# output, exit 0) if it isn't present. Use this instead of constructing the path
# by hand — it anchors to the kit's own location, so it's correct no matter what
# the current working directory is.
#
# Resolution order (first hit wins):
#   1. $VPE_SPECS_PATH   (explicit override)
#   2. <project-root>/vpe-specs      (submodule / clone at the project root)
#   3. <project-root>/../vpe-specs   (sibling folder)
#
# <project-root> is the parent of the kaje-agentic-dev kit (NOT the current dir and
# NOT $PWD/..). Paths are canonicalized with `cd … && pwd` so there's no relative
# off-by-one.
#
# Usage:
#   VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"
#   [ -n "$VPE" ] && echo "found at $VPE" || echo "not found — use built-in defaults"
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"     # .../kaje-agentic-dev
ROOT="$(cd "$KIT_DIR/.." && pwd)"           # the project root

if [ -n "${VPE_SPECS_PATH:-}" ] && [ -d "$VPE_SPECS_PATH" ]; then
  (cd "$VPE_SPECS_PATH" && pwd); exit 0
fi
if [ -d "$ROOT/vpe-specs" ]; then
  (cd "$ROOT/vpe-specs" && pwd); exit 0
fi
if [ -d "$ROOT/../vpe-specs" ]; then
  (cd "$ROOT/../vpe-specs" && pwd); exit 0
fi

# Not found: print nothing, succeed. Callers fall back to built-in defaults.
exit 0
