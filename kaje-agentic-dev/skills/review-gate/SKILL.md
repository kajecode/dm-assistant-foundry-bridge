---
name: review-gate
description: Run all three persona review lenses (vpeng, varch, vsec) over the current diff in parallel and aggregate them into one prioritized findings doc. Read-only; never edits code. Use when the user types "/review-gate [slug] [target]" — the "review my change before I PR" command. (Named to avoid shadowing Claude's built-in /review PR command.)
argument-hint: "[slug] [target]"
allowed-tools: [Read, Bash, Glob, Grep, Write, Task]
---

# /review-gate — Aggregated Review Gate

The user invoked this with: $ARGUMENTS

Runs the principal-engineer, architect, and security lenses and merges them into a single report. Read-only — it reports findings and never modifies source code.

## Step 1: Resolve Target and Slug

- **Target**: default to the current uncommitted diff; or a PR number/URL or path from `$ARGUMENTS` (use `gh` for PRs).
- **Slug**: if given, normalize; else infer from the branch; else default to `kaje-agentic-dev/aidlc-docs/tasks/_reviews/`.
- **Scope**: review the project's own application code in the target. Ignore generated/vendored files (`node_modules/`, `dist/`, `build/`, `.venv/`, lockfiles, coverage). Treat the kit (`kaje-agentic-dev/`) and the `vpe-specs` context plane as out-of-scope scaffolding **unless the target intentionally changes them** (e.g. you're developing the kit itself). Pass this same scope to each lens; note anything skipped.

## Step 2: Run the Three Lenses (in parallel)

Spawn one subagent per lens, reviewing the same target. **Each subagent must actually load its
persona — mandatory, not a label.** Tell each one to resolve vpe-specs first (`bash
kaje-agentic-dev/scripts/resolve-vpe-specs.sh`) and read the matching `AGENT.md` if it resolves,
else fall back to the built-in persona file:

- **vpeng** — `<vpe-specs>/agents/eng/vpeng/AGENT.md`, else `kaje-agentic-dev/personas/vpeng.md` — correctness, reuse, simplification, steps-to-done.
- **varch** — `<vpe-specs>/agents/eng/varch/AGENT.md`, else `kaje-agentic-dev/personas/varch.md` — boundaries, design fit, NFR/system impact, standards consistency.
- **vsec** — `<vpe-specs>/agents/eng/vsec/AGENT.md`, else `kaje-agentic-dev/personas/vsec.md` — injection, authn/authz, secrets/data exposure, exfiltration (also loads `extensions/security/` when present).

(Equivalent to running `/vpeng-review`, `/varch-review`, and `/vsec-review` on the same target.)

> **Model is your choice.** A stronger model is the default recommendation for the review gate — set it per task.

## Step 3: Aggregate

Merge the three results into one prioritized report: **blocking findings first** (across all lenses), then nits, each tagged with its lens (`[vpeng]` / `[varch]` / `[vsec]`). De-duplicate overlapping findings.

## Step 4: Write Findings

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/reviews/review-<ISO-timestamp>.md
```

**Stamp the personas at the top of the doc** (under the title): one line per lens recording its source, e.g. `Personas: vpeng, varch, vsec — loaded from <vpe-specs>/agents/eng/*/AGENT.md` (note any lens that fell back to `kaje-agentic-dev/personas/*.md (built-in, vpe-specs not found)`). This records who produced each part of the review.

Include the persona stamp, a top-line verdict, the merged blocking list, per-lens sections, and the nits. Append a one-line note to the task's `audit.md` if a task scope exists.

## Step 5: Report

Print the verdict and the merged blocking findings inline, plus the path to the full doc. Humans retain merge authority — this review informs, it does not approve. Suggest `/pr <slug>` once blocking findings are resolved.

> Note: this skill is `/review-gate`, not `/review` — Claude Code's built-in `/review [PR]` (a bundled GitHub-PR review) keeps its name, and a project skill named `review` would shadow it.
