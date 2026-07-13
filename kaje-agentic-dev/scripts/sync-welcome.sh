#!/usr/bin/env bash
# kaje-agentic-dev — sync the startup welcome banner
#
# WHAT THIS DOES
#   Renders the banner defined in kaje-agentic-dev/skills-list.md into the project's
#   .claude/settings.json under `companyAnnouncements`, which Claude Code prints at
#   CLI startup. Run it after editing skills-list.md or bumping VERSION.
#
#   Source of truth:
#     kaje-agentic-dev/skills-list.md   the banner text (between the BANNER markers)
#     kaje-agentic-dev/VERSION          the version that replaces {{VERSION}}
#
#   It only touches the `companyAnnouncements` key — any other settings are preserved.
#
# USAGE (from anywhere):
#   bash kaje-agentic-dev/scripts/sync-welcome.sh
#
# Idempotent: re-run anytime. Also invoked automatically by kaje-agentic-dev/setup.sh.
set -euo pipefail

# Resolve paths: kit dir = parent of this script's dir; project root = kit's parent.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT="$(cd "$KIT_DIR/.." && pwd)"

SKILLS_LIST="$KIT_DIR/skills-list.md"
VERSION_FILE="$KIT_DIR/VERSION"
SETTINGS="$ROOT/.claude/settings.json"

[[ -f "$SKILLS_LIST" ]] || { echo "✗ missing $SKILLS_LIST" >&2; exit 1; }
[[ -f "$VERSION_FILE" ]] || { echo "✗ missing $VERSION_FILE" >&2; exit 1; }

VERSION="$(tr -d '[:space:]' < "$VERSION_FILE")"

# Extract the banner: lines between the BANNER markers, minus the ``` code fences,
# with {{VERSION}} substituted.
BANNER="$(
  awk '/<!-- BANNER:START -->/{f=1; next} /<!-- BANNER:END -->/{f=0} f' "$SKILLS_LIST" \
    | sed '/^```$/d' \
    | sed "s/{{VERSION}}/${VERSION}/g"
)"

if [[ -z "${BANNER//[$'\n\t ']/}" ]]; then
  echo "✗ banner is empty — check the BANNER:START / BANNER:END markers in $SKILLS_LIST" >&2
  exit 1
fi

mkdir -p "$ROOT/.claude"

# Merge into settings.json (preserve other keys). Prefer node, fall back to python3.
export BANNER SETTINGS
if command -v node >/dev/null 2>&1; then
  node -e '
    const fs = require("fs");
    const p = process.env.SETTINGS;
    let s = {};
    if (fs.existsSync(p)) {
      try { s = JSON.parse(fs.readFileSync(p, "utf8")); }
      catch (e) { console.error("✗ " + p + " is not valid JSON — leaving it untouched."); process.exit(2); }
    }
    s.companyAnnouncements = [process.env.BANNER];
    fs.writeFileSync(p, JSON.stringify(s, null, 2) + "\n");
  '
elif command -v python3 >/dev/null 2>&1; then
  python3 - <<'PY'
import json, os, sys
p = os.environ["SETTINGS"]
s = {}
if os.path.exists(p):
    try:
        with open(p) as f:
            s = json.load(f)
    except ValueError:
        sys.stderr.write("✗ %s is not valid JSON — leaving it untouched.\n" % p)
        sys.exit(2)
s["companyAnnouncements"] = [os.environ["BANNER"]]
with open(p, "w") as f:
    f.write(json.dumps(s, indent=2) + "\n")
PY
else
  echo "  ! neither node nor python3 found — cannot update $SETTINGS automatically." >&2
  echo "    Add this manually under \"companyAnnouncements\" (an array with one string):" >&2
  echo "$BANNER" >&2
  exit 1
fi

echo "  ok  welcome banner synced -> ${SETTINGS#$ROOT/}  (v$VERSION)"
