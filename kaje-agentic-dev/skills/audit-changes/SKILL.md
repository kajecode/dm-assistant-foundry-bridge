---
name: audit-changes
description: Capture the current session's work into the local AIDLC-compatible audit trail. Use when the user types "/audit-changes", or after doing ad-hoc work in a plain session that did NOT go through /aidlc-construction, /aidlc-inception, or /dev (those maintain the audit automatically). Inspects the working-tree diff and what was done this session, then writes/updates audit.md and aidlc-state.md under a task slug so the AIDLC workflow and /dev-status stay aware.
argument-hint: "[slug]"
allowed-tools: [Read, Edit, Write, Bash, Glob, Grep]
---

# /audit-changes — Capture an Ad-hoc Session into the Audit Trail

The user invoked this with: $ARGUMENTS

Use this when you've been working in a **plain session** (not via `/aidlc-construction`, `/aidlc-inception`, or `/dev`, which already keep the audit trail). It reads what changed in this session and records it the same AIDLC-compatible way, so the workflow and `/dev-status` can see it. It is **audit-only** — it does not modify source code.

## Step 1: Resolve a Slug

Take `<slug>` from `$ARGUMENTS` if given (normalize per `kaje-agentic-dev/aidlc-rule-details/common/task-scoping.md`: Jira/ticket keys → uppercase; any non-ticket free-form name → lowercase kebab-case, then prepend `KAP-0000-` unless already present — non-ticketed work is always filed under `KAP-0000`). If none:
- infer from the current branch name or a linked ticket, or
- derive a short kebab-case name from what the session worked on and prefix it, e.g. `KAP-0000-fix-flaky-s3-retry`.

Confirm the slug with the user if it had to be inferred.

## Step 2: Gather What Changed

Build a factual picture of the session's work:
- `git status` and `git diff` (unstaged + staged), and `git diff <base>...HEAD` / `git log <base>..HEAD` if commits were made, to see the actual code delta.
- From the conversation, summarize: the intent/ask, the approach taken, key decisions and rationale, and the files touched.

Keep it truthful — record what actually happened, not an idealized version.

## Step 3: Write the AIDLC-compatible Trail

Artifact root: `kaje-agentic-dev/aidlc-docs/tasks/<slug>/` (per `common/task-scoping.md`).

- **`audit.md`** — **append, never overwrite.** Add a timestamped entry (ISO 8601) capturing: the user's request(s) for this work, what the agent did, decisions made, and the resulting changes. If `audit.md` doesn't exist, create it, then append.
- **`aidlc-state.md`** — create if absent or update in place. Set:
  - `Origin: dev` (this is lightweight, ad-hoc work, surfaced by `/dev-status`)
  - Phase: `CONSTRUCTION` (treat the work as a construction-stage task)
  - A short stage tracker reflecting what was done (e.g. `build` complete / in progress) and a one-line summary.
- If a plan or notes emerged, save them under `construction/` (e.g. `construction/dev-plan.md`) and reference them from the entry.

## Step 4: Report

Tell the user what was recorded and where (`tasks/<slug>/audit.md`, `aidlc-state.md`). Remind them this is audit capture only — no source code was changed — and that `/dev-status <slug>` will now show this work. Suggest `/review-gate <slug>` and `/pr <slug>` as next steps if they're ready to ship.

## Notes

- For work already driven by `/aidlc-construction`, `/aidlc-inception`, or `/dev`, the audit trail is maintained as you go — you don't need `/audit-changes`.
- This skill never rewrites history: it appends to `audit.md` and updates `aidlc-state.md`, nothing else.
