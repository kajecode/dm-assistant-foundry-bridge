---
name: vpe-specs-sync
description: Refresh the vpe-specs context plane (personas + standards) so it's current. Use when the user types "/vpe-specs-sync". Pulls the latest vpe-specs if it's a git repo, or just reports its location and status if it's a plain local folder. Read-only with respect to this project — it does not modify the project repo.
argument-hint: ""
allowed-tools: [Bash, Read]
---

# /vpe-specs-sync — Refresh Shared Context

The user invoked this with: $ARGUMENTS

Keeps the vpe-specs context plane (personas, standards, systems docs) current. The routing map at
`kaje-agentic-dev/vpe-specs-context.md` points into this folder.

## Step 1: Resolve the vpe-specs location

```bash
VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"
```

If empty, tell the user no vpe-specs root resolved (`$VPE_SPECS_PATH`, `./vpe-specs`, `../vpe-specs`
all absent) and that the kit works standalone via `kaje-agentic-dev/personas/*.md` — nothing to sync.
Offer to set one up (a plain local folder is enough; a git repo is optional) only if the user wants
richer/shared personas.

## Step 2: Sync (git repo) or report (plain folder)

- **If `<vpe-specs>` is a git repo** (`git -C <vpe-specs> rev-parse --is-inside-work-tree` succeeds):
  run `git -C <vpe-specs> pull --ff-only` and capture the output. If the pull is not
  fast-forwardable or there are local changes, **stop and report** — do not force, rebase, or reset;
  let the user resolve it.
- **If `<vpe-specs>` is a plain local folder (not a git repo)**: there's nothing to pull. Report its
  path and, briefly, what's in it (`agents/`, any `SYSTEM*.md`, `docs/`) so the user can confirm it's
  what they expect. If they want version history, mention `git init` is optional, not required.

## Step 3: Report status

Summarize for the user:
- The resolved path and how it was found (`$VPE_SPECS_PATH` / `./vpe-specs` / `../vpe-specs`).
- If a git pull ran: new HEAD vs. previous (short SHAs) and notable changed paths, especially
  `agents/` (personas) and any `SYSTEMS_*.md` you rely on.
- A reminder to revisit affected work if a persona or standard changed underneath it.

This skill makes **no writes to the project repo** — it only refreshes/reports on the vpe-specs
folder.
