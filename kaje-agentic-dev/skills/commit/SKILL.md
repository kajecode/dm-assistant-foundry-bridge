---
name: commit
description: Create a git commit for the current changes with an appropriate, well-formed message. Use when the user types "/commit" (optionally "/commit <message>") or asks to commit the current diff. Inspects staged/unstaged changes, drafts a Conventional-Commits message that matches the repo's history, confirms, then commits. Never pushes and never merges.
argument-hint: "[message]"
allowed-tools: [Bash, Read, Glob, Grep]
---

# /commit — Commit the current changes

The user invoked this with: $ARGUMENTS

Creates one commit for the current work with a clear message. You confirm before it's
created. This skill **never pushes** and **never merges** — it only commits locally.

## Step 1: Inspect the changes

- `git status --short` to see staged, unstaged, and untracked files.
- `git diff --staged` and `git diff` to read what actually changed (not just filenames).
- `git log --oneline -10` to learn the repo's commit-message style (prefixes, casing, length).

If there is nothing to commit, say so and stop.

## Step 2: Decide what goes in

- If changes are **already staged**, commit exactly those — respect the user's staging.
- If **nothing is staged**, stage the tracked changes (`git add -u`). For untracked files,
  list them and ask whether to include them (don't blanket `git add -A` without confirming —
  avoid sweeping in build output, secrets, or `*.local.*` files).
- If the diff clearly covers **two unrelated concerns**, suggest splitting into separate
  commits and offer to stage them one at a time (the user may prefer one commit — follow their call).

## Step 3: Draft the message

- If the user passed a message in `$ARGUMENTS`, use it (lightly normalized to the repo style).
- Otherwise generate one in **Conventional Commits** style, matching recent history:
  `type: short imperative summary` where type is `feat`, `fix`, `chore`, `docs`, `refactor`,
  `test`, `build`, or `perf`. Keep the subject ~72 chars, imperative mood, lower-case, no
  trailing period. Use `&` to join two closely related threads (e.g. `fix: x & y`).
- Add a short body only when the change isn't self-explanatory (the *why*, not a file list).
- If the work maps to a Jira slug/ticket, reference the key in the subject or body.

**Commit hygiene:** no `Co-Authored-By` lines, no "Generated with…" / tool-attribution
footers, no emoji unless the repo's history uses them.

## Step 4: Confirm and commit

Show the files to be committed and the drafted message, and ask the user to confirm (skip the
confirmation only if they passed an explicit message and clearly want it committed directly).
On confirmation:

```bash
git commit -m "<subject>" [-m "<body>"]
```

Do not modify any files after the commit command succeeds (do not insert or modify audit or 
changelog files). Then print the new commit (`git log --oneline -1`). Do **not** push.

If the commit fails because of a pre-commit hook or a stale lock, report the error verbatim and
stop — do not bypass hooks (`--no-verify`) or delete lock files unless the user asks.
