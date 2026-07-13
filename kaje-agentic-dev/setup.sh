#!/usr/bin/env bash
# kaje-agentic-dev — setup
#
# Creates the compat symlink Claude Code needs so it discovers the kit's skills
# at the expected location:
#
#   .claude/skills       -> ../kaje-agentic-dev/skills
#
# The AI-DLC rule-details and per-task docs are referenced directly at their kit
# paths (kaje-agentic-dev/aidlc-rule-details/, kaje-agentic-dev/aidlc-docs/) — no
# symlinks for those.
#
# Idempotent: re-run anytime. Run it after importing/vendoring kaje-agentic-dev into
# a project, or on a system where committed symlinks didn't survive (e.g. Windows,
# zip extraction).
#
# Usage:  bash kaje-agentic-dev/setup.sh [--force]
set -euo pipefail

FORCE=0
[[ "${1:-}" == "--force" ]] && FORCE=1

# Kit dir = dir containing this script; project root = its parent.
KIT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT_NAME="$(basename "$KIT_DIR")"
ROOT="$(cd "$KIT_DIR/.." && pwd)"
cd "$ROOT"

mkdir -p .claude

echo "kaje-agentic-dev setup (kit: $KIT_NAME, root: $ROOT)"

# --- Wire skill discovery -------------------------------------------------------
# Claude Code discovers project skills from .claude/skills/<name>/SKILL.md and follows
# per-skill symlinks. We keep .claude/skills as a REAL directory so your OWN skills can
# live there untouched, and drop one symlink per kit skill alongside them. (This replaces
# the older single ".claude/skills -> kit/skills" symlink, which is auto-migrated below.)
SKILLS_DIR=".claude/skills"

# Migrate the old layout: if .claude/skills is itself a symlink (it used to point straight
# at the kit), replace it with a real directory. Nothing is lost — that link only exposed
# kit skills, which we re-link individually right after.
if [[ -L "$SKILLS_DIR" ]]; then
  echo "  migrate  $SKILLS_DIR was a single symlink — converting to a real directory (your own skills can now live alongside the kit's)"
  rm -f "$SKILLS_DIR"
fi

if [[ -e "$SKILLS_DIR" && ! -d "$SKILLS_DIR" ]]; then
  echo "  SKIP  $SKILLS_DIR exists and is not a directory — move it aside, then re-run"
else
  mkdir -p "$SKILLS_DIR"
  linked=0 collided=0
  for skill_path in "$KIT_DIR"/skills/*/; do
    [[ -d "$skill_path" ]] || continue
    name="$(basename "$skill_path")"
    link="$SKILLS_DIR/$name"
    target="../../$KIT_NAME/skills/$name"
    if [[ -L "$link" ]]; then
      cur="$(readlink "$link")"
      if [[ "$cur" == "$target" ]]; then linked=$((linked+1)); continue; fi
      if [[ $FORCE -eq 1 ]]; then rm -f "$link"; else
        echo "  WARN  $link -> $cur (want $target); re-run with --force"; continue; fi
    elif [[ -e "$link" ]]; then
      # A real folder with a kit skill's name = your own skill. Keep it — never clobber.
      echo "  keep  $link is your own skill (same name as kit '$name') — leaving it; kit version not linked"
      collided=$((collided+1)); continue
    fi
    ( cd "$SKILLS_DIR" && ln -s "$target" "$name" )
    linked=$((linked+1))
  done

  # Count your own (non-kit) skills already present, for a friendly note.
  own=0
  for entry in "$SKILLS_DIR"/*/; do
    e="${entry%/}"; [[ -e "$e" ]] || continue
    [[ -L "$e" ]] || own=$((own+1))
  done

  echo "  ok    linked $linked kit skill(s) into $SKILLS_DIR/"
  [[ $collided -gt 0 ]] && echo "  note  $collided kit skill(s) not linked because a same-named local skill exists (yours kept)"
  if [[ $own -gt 0 ]]; then
    echo "  note  your $own existing local skill(s) in $SKILLS_DIR/ were left untouched"
  fi
  echo "  note  keep adding your own repo skills under $SKILLS_DIR/ as usual — they coexist with the kit's"
fi

# Sync the startup welcome banner into .claude/settings.json (companyAnnouncements).
# Non-fatal: a banner failure must never block skill discovery.
if [[ -f "$KIT_DIR/scripts/sync-welcome.sh" ]]; then
  bash "$KIT_DIR/scripts/sync-welcome.sh" || echo "  WARN  welcome banner not synced (see above) — skills still work"
fi

# Apply the kit's default permissions (project-scoped read/write/edit/delete) into
# .claude/settings.json. Additive merge — never clobbers existing settings. Non-fatal.
if [[ -f "$KIT_DIR/scripts/apply-default-permissions.sh" ]]; then
  bash "$KIT_DIR/scripts/apply-default-permissions.sh" || echo "  WARN  default permissions not applied (see above) — set them in .claude/settings.json manually"
fi

# Check the external tools the default skills depend on (e.g. gh for /pr). Warnings only.
if [[ -f "$KIT_DIR/scripts/check-deps.sh" ]]; then
  bash "$KIT_DIR/scripts/check-deps.sh" || true
fi

echo "Done. Skills are now discoverable under .claude/. Rule-details and per-task docs"
echo "are referenced directly at $KIT_NAME/aidlc-rule-details/ and $KIT_NAME/aidlc-docs/."
