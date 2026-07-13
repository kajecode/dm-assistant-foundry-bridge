---
name: dev-status
description: Show progress of lightweight /dev development efforts (tasks with Origin dev). Use when the user types "/dev-status <slug>" for one slug, or "/dev-status" with no slug to list all /dev efforts. Reads the task's aidlc-state.md and audit.md and points to where the dev plan is stored. For formal AI-DLC efforts use /aidlc-status instead.
argument-hint: "[slug]"
allowed-tools: [Read, Bash, Glob]
---

# /dev-status — Lightweight Dev Progress

The user invoked this with: $ARGUMENTS

Reports **only `/dev` efforts** — tasks whose `aidlc-state.md` has `Origin: dev`. Formal AI-DLC efforts (`Origin: aidlc`) are reported by `/aidlc-status`.

> Read-only. Suggested model: a fast model such as Haiku is plenty — but the choice is yours.

## Step 1: Slug or no slug?

Parse `$ARGUMENTS`.

- **No slug** → Step 2 (list all `/dev` tasks).
- **A slug** → normalize (Jira keys → uppercase; free-form → lowercase kebab-case) → Step 3.

## Step 2: List all /dev tasks (empty invocation)

Scan `kaje-agentic-dev/aidlc-docs/tasks/*/aidlc-state.md` and keep only those with `Origin: dev`. For each, collect slug, current stage (`plan` / `build` / done), and last-updated. Render:

```
## Lightweight /dev Efforts
─────────────────────────────────────────────
| Slug              | Stage | Plan                                   | Updated    |
|-------------------|-------|----------------------------------------|------------|
| fix-flaky-s3-retry| build | .../tasks/fix-flaky-s3-retry/construction/dev-plan.md | 2026-06-25 |
| ...               | ...   | ...                                    | ...        |

(N /dev efforts. Use `/dev-status <slug>` for detail. `/aidlc-status` lists formal AI-DLC efforts.)
```

If none are found, say so and suggest starting one with `/dev <intent>`.

## Step 3: Read State + Plan (single slug)

Read `kaje-agentic-dev/aidlc-docs/tasks/<slug>/aidlc-state.md`.

- If it does NOT exist: report none found and suggest `/dev <slug>` to start.
- If it exists but `Origin: aidlc`: redirect — "`<slug>` is a formal AI-DLC effort — use `/aidlc-status <slug>`."

Locate the plan at `kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/dev-plan.md`. Read recent entries from `audit.md`.

## Step 4: Render Report

```
## /dev Status: <slug>   (Origin: dev)
─────────────────────────────────────────────

### Plan
  kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/dev-plan.md
  [one-line summary of the plan's goal]

### Progress
  Stage:   [plan | build | done]
  Done:    [what's been built so far, from audit.md]
  Pending: [what's left, per the plan]

### Recent activity
  [last few audit.md entries with timestamps]

### Next Action
  [one sentence — e.g. "Resume building per the plan," or "Ready for /review-gate and /pr."]

### Artifact Root
  kaje-agentic-dev/aidlc-docs/tasks/<slug>/
```

Keep it factual and sourced from the state/audit/plan files — do not invent progress.
