---
name: aidlc-status
description: Show the AI-DLC lifecycle status of formal AI-DLC efforts (workflows with Origin aidlc). Use when the user types "/aidlc-status <slug>" for one slug, or "/aidlc-status" with no slug to list all local AI-DLC task slugs. Reads aidlc-state.md and summarizes phase/stage progress, pending work, and artifact locations. For lightweight /dev efforts use /dev-status instead.
argument-hint: "[slug]"
allowed-tools: [Read, Bash, Glob]
---

# /aidlc-status — AI-DLC Task Status

The user invoked this with: $ARGUMENTS

Reports **only AI-DLC efforts** — tasks whose `aidlc-state.md` has `Origin: aidlc`. Lightweight `/dev` efforts (`Origin: dev`) are reported by `/dev-status`.

> Read-only. Suggested model: a fast model such as Haiku is plenty here — but the choice is yours.

## Step 1: Slug or no slug?

Parse `$ARGUMENTS`.

- **No slug** → go to Step 2 (list all AI-DLC tasks).
- **A slug** → normalize it (Jira keys → uppercase; free-form → lowercase kebab-case) and go to Step 3.

## Step 2: List all AI-DLC tasks (empty invocation)

Scan `kaje-agentic-dev/aidlc-docs/tasks/*/aidlc-state.md`. For each whose `Origin` is `aidlc` (treat a missing `Origin` as `aidlc` for backward compatibility), collect slug, current phase, current stage, and last-updated. Skip any with `Origin: dev` (those belong to `/dev-status`).

Render a table:

```
## AI-DLC Tasks
─────────────────────────────────────────────
| Slug      | Phase        | Stage              | Updated    |
|-----------|--------------|--------------------|------------|
| KAP-1234   | CONSTRUCTION | Code Generation    | 2026-06-25 |
| ...       | ...          | ...                | ...        |

(N AI-DLC tasks. Use `/aidlc-status <slug>` for detail. `/dev-status` lists lightweight /dev efforts.)
```

If none are found, say so and suggest `/aidlc-construction <slug>` or `/aidlc-inception <slug>`.

## Step 3: Resolve Artifact Root (single slug)

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/
```

## Step 4: Read State File

Read `kaje-agentic-dev/aidlc-docs/tasks/<slug>/aidlc-state.md`.

If it does NOT exist, report:
```
## Status: <slug>

No AI-DLC workflow found for this slug.

Artifact root checked: kaje-agentic-dev/aidlc-docs/tasks/<slug>/aidlc-state.md

Run `/aidlc-construction <slug>` to start construction, or `/aidlc-inception <slug>` to run inception locally.
```

If it exists but `Origin: dev`, redirect: "`<slug>` is a lightweight `/dev` effort — use `/dev-status <slug>` for its progress."

## Step 5: Check Inception Artifacts

Check, in order:
- `./vpe-specs/aidlc-docs/<slug>/inception/` (submodule/git ref at project root, preferred when present)
- `../vpe-specs/aidlc-docs/<slug>/inception/` (sibling folder, PM/varch-generated)
- `kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/` (local)

Note whether inception artifacts exist and where.

## Step 6: Render Status Report

```
## AI-DLC Status: <slug>   (Origin: aidlc)
─────────────────────────────────────────────

### Inception Artifacts
  [✓ Found | ✗ Not found] at ../vpe-specs/aidlc-docs/<slug>/inception/
  [✓ Found | ✗ Not found] at kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/

### Phase Progress
  🔵 INCEPTION PHASE
    ✓ / ✗ / — Workspace Detection
    ✓ / ✗ / — Reverse Engineering      (brownfield only)
    ✓ / ✗ / — Requirements Analysis
    ✓ / ✗ / — User Stories
    ✓ / ✗ / — Workflow Planning
    ✓ / ✗ / — Application Design
    ✓ / ✗ / — Units Generation

  🟢 CONSTRUCTION PHASE
    Per-unit stages (repeat for each unit):
      ✓ / ✗ / → Functional Design      [unit: <name>]
      ✓ / ✗ / → NFR Requirements       [unit: <name>]
      ✓ / ✗ / → NFR Design             [unit: <name>]
      ✓ / ✗ / → Infrastructure Design  [unit: <name>]
      ✓ / ✗ / → Code Generation        [unit: <name>]
    ✓ / ✗ / — Build and Test

  🟡 OPERATIONS PHASE
    — Operations                        (placeholder)

Legend:  ✓ complete  →  in progress  ✗ not started  — skipped/N/A

### Current Position
  Phase:  [INCEPTION | CONSTRUCTION | OPERATIONS | COMPLETE]
  Stage:  [current stage name or "complete"]

### Next Action
  [One sentence describing what /aidlc-construction <slug> will do next]

### Artifact Root
  kaje-agentic-dev/aidlc-docs/tasks/<slug>/
```

Use the actual stage statuses from `aidlc-state.md`. Where the state file uses checkbox syntax (`[x]` = complete, `[ ]` = pending, `[>]` or `in_progress` = in progress), map those to the legend symbols. Stages not mentioned default to `✗ not started`.

For the **Next Action** line, name the exact stage that would run if the user invokes `/aidlc-construction <slug>` now.
