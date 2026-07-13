---
name: vpeng-review
description: Principal-engineer (vpeng) review of the current diff — correctness bugs, reuse, simplification, and steps-to-done. Read-only; writes a findings .md, never edits code. Use when the user types "/vpeng-review [slug] [target]". (Persona-lensed kit review; the CLI's built-in /code-review is a different, separate command.)
argument-hint: "[slug] [target]"
allowed-tools: [Read, Bash, Glob, Grep, Write]
---

# /vpeng-review — Principal-Engineer Review

The user invoked this with: $ARGUMENTS

A read-only review through the **`vpeng`** lens. It reports findings; it does **not** modify source code.

## Step 1: Resolve Target and Slug

- **Target** (what to review): default to the current uncommitted diff (`git diff` + staged). If `$ARGUMENTS` names a PR number/URL or a path, review that instead (use `gh` for PRs).
- **Slug** (where to write findings): if given, normalize it. If not given, infer from the current branch name; if still unknown, use a default review scope `kaje-agentic-dev/aidlc-docs/tasks/_reviews/`.
- **Scope**: review the project's own application code in the target. Ignore generated/vendored files (`node_modules/`, `dist/`, `build/`, `.venv/`, lockfiles, coverage). Treat the kit (`kaje-agentic-dev/`) and the `vpe-specs` context plane as out-of-scope scaffolding **unless the target intentionally changes them** (e.g. you're developing the kit itself). Note anything you skip.

## Step 2: Load the Persona

Resolve vpe-specs: `VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"`. If it resolves,
read `<vpe-specs>/agents/eng/vpeng/AGENT.md` and adopt the principal-engineer voice, priorities, and
standards it describes. If no vpe-specs root resolves, read `kaje-agentic-dev/personas/vpeng.md`
instead — the built-in fallback. **Actually read one of these two files — mandatory; the `vpeng`
label is meaningless without it.** Say which source you loaded from.

> **Model is your choice.** Review-gate work benefits from a stronger model as a default recommendation — set it per task.

## Step 3: Review

Gather the diff and the surrounding code it touches, then assess: correctness bugs, error handling, reuse of existing helpers, simplification opportunities, efficiency, and steps-to-done / coding-standard compliance (`docs/eng/standards/` via the map when present). Separate **blocking** findings from **nits**.

## Step 4: Write Findings

Write a findings doc (do not touch source):

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/reviews/vpeng-review-<ISO-timestamp>.md
```

**Stamp the persona at the top of the doc** (first line under the title): `Persona: vpeng (Principal Engineer) — <vpe-specs>/agents/eng/vpeng/AGENT.md`, or `Persona: vpeng (Principal Engineer) — kaje-agentic-dev/personas/vpeng.md (built-in, vpe-specs not found)` if it fell back. This records who produced the review.

Structure: persona stamp → summary verdict → blocking findings (file:line + why + suggested fix) → nits → out-of-scope notes. Append a one-line note to the task's `audit.md` if a task scope exists.

## Step 5: Report

Print the verdict and blocking findings inline, and give the path to the full findings doc. Remind the user that humans retain merge authority — this review informs, it does not approve.
