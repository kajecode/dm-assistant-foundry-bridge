#!/usr/bin/env bash
# kaje-agentic-dev — apply the kit's default permissions
#
# Merges kaje-agentic-dev/default-settings.json into the project's .claude/settings.json
# so the agent can read / write / edit / delete files and run everyday git commands
# within the project without prompting (while keeping git merge + deletes gated). The
# merge is additive and non-destructive:
#   - every permissions list in the defaults (allow, deny, ...) is UNIONED with what's
#     already there (deduped, existing entries first)
#   - any other settings key (and any permissions list not in the defaults) is left as-is
#   - companyAnnouncements (the welcome banner) is preserved
#
# Usage (from anywhere):
#   bash kaje-agentic-dev/scripts/apply-default-permissions.sh
#
# Idempotent: re-run anytime. Also invoked automatically by kaje-agentic-dev/setup.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT="$(cd "$KIT_DIR/.." && pwd)"

DEFAULTS="$KIT_DIR/default-settings.json"
SETTINGS="$ROOT/.claude/settings.json"

[[ -f "$DEFAULTS" ]] || { echo "✗ missing $DEFAULTS" >&2; exit 1; }

mkdir -p "$ROOT/.claude"
export DEFAULTS SETTINGS

if command -v node >/dev/null 2>&1; then
  node -e '
    const fs = require("fs");
    const defaults = JSON.parse(fs.readFileSync(process.env.DEFAULTS, "utf8"));
    const p = process.env.SETTINGS;
    let s = {};
    if (fs.existsSync(p)) {
      try { s = JSON.parse(fs.readFileSync(p, "utf8")); }
      catch (e) { console.error("✗ " + p + " is not valid JSON — leaving it untouched."); process.exit(2); }
    }
    s.permissions = s.permissions || {};
    const defp = defaults.permissions || {};
    for (const key of Object.keys(defp)) {
      const cur = Array.isArray(s.permissions[key]) ? s.permissions[key] : [];
      const add = Array.isArray(defp[key]) ? defp[key] : [];
      s.permissions[key] = [...new Set([...cur, ...add])];
    }
    fs.writeFileSync(p, JSON.stringify(s, null, 2) + "\n");
  '
elif command -v python3 >/dev/null 2>&1; then
  python3 - <<'PY'
import json, os, sys
defaults = json.load(open(os.environ["DEFAULTS"]))
p = os.environ["SETTINGS"]
s = {}
if os.path.exists(p):
    try:
        s = json.load(open(p))
    except ValueError:
        sys.stderr.write("✗ %s is not valid JSON — leaving it untouched.\n" % p)
        sys.exit(2)
s.setdefault("permissions", {})
defp = defaults.get("permissions") or {}
for key, add in defp.items():
    cur = s["permissions"].get(key) if isinstance(s["permissions"].get(key), list) else []
    seen, merged = set(), []
    for r in list(cur) + list(add or []):
        if r not in seen:
            seen.add(r); merged.append(r)
    s["permissions"][key] = merged
with open(p, "w") as f:
    f.write(json.dumps(s, indent=2) + "\n")
PY
else
  echo "  ! neither node nor python3 found — cannot update $SETTINGS automatically." >&2
  echo "    Merge the permissions from $DEFAULTS into .claude/settings.json by hand." >&2
  exit 1
fi

echo "  ok  default permissions applied -> ${SETTINGS#$ROOT/}"
