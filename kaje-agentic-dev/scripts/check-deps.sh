#!/usr/bin/env bash
# kaje-agentic-dev — check the external tools the default skills depend on.
#
# Warnings only; this NEVER fails the install. It tells you which tools a skill
# needs, why, and how to set them up. Run anytime:
#   bash kaje-agentic-dev/scripts/check-deps.sh
set -uo pipefail   # intentionally not -e: keep checking after a missing tool

if [[ -t 1 ]]; then Y=$'\033[1;33m'; G=$'\033[1;32m'; Z=$'\033[0m'; else Y=''; G=''; Z=''; fi
warn() { printf '%b\n' "${Y}  ! $*${Z}"; }
ok()   { printf '%b\n' "${G}  ok${Z} $*"; }

echo "→ checking skill dependencies…"

# git — required by /dev, /pr, the reviews, /vpe-specs-sync (when vpe-specs is itself a git repo)
if command -v git >/dev/null 2>&1; then
  ok "git ($(git --version | awk '{print $3}'))"
else
  warn "git not found — required by /dev, /pr, the reviews, and /vpe-specs-sync. Install git first."
fi

# node or python3 — the kit's helper scripts (welcome banner, permission merge, vpe-specs resolve)
if command -v node >/dev/null 2>&1; then
  ok "node ($(node -v))"
elif command -v python3 >/dev/null 2>&1; then
  ok "python3 ($(python3 -V 2>&1 | awk '{print $2}')) — node not found, using python fallback"
else
  warn "neither node nor python3 found — the kit's helper scripts can't run. Install Node.js or Python 3."
fi

# gh (GitHub CLI) — needed by /pr, and by the review skills when targeting a PR
if command -v gh >/dev/null 2>&1; then
  if gh auth status >/dev/null 2>&1; then
    ok "gh (GitHub CLI, authenticated)"
  else
    warn "gh (GitHub CLI) is installed but NOT authenticated."
    echo "       Why: /pr opens pull requests via gh; the reviews can pull a PR as the review target."
    echo "       Fix: gh auth login"
  fi
else
  warn "gh (GitHub CLI) not found."
  echo "       Why: /pr uses it to open pull requests (it never merges); the review skills can target a PR with it."
  echo "       Fix: install, then authenticate —"
  echo "         macOS:  brew install gh"
  echo "         other:  https://cli.github.com/"
  echo "         then:   gh auth login"
fi


# vpe-specs — optional context plane (personas + standards); the kit works standalone without it
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VPE="$(bash "$SCRIPT_DIR/resolve-vpe-specs.sh" 2>/dev/null || true)"
if [[ -n "$VPE" ]]; then
  ok "vpe-specs found at $VPE"
else
  warn "vpe-specs not found (optional) — review-gate personas will use the built-in fallback at kaje-agentic-dev/personas/."
  echo "       Set it up with a sibling folder (../vpe-specs) or \$VPE_SPECS_PATH if you want richer personas."
fi

echo "  (warnings are non-blocking — the kit still works; the affected skills just need the tool)"
