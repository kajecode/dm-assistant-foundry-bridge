---
name: varch-review
description: Architect (varch) review of the current diff — module boundaries, design fit, NFR/system impact, and consistency with standards. Read-only; writes a findings .md, never edits code. Use when the user types "/varch-review [slug] [target]".
argument-hint: "[slug] [target]"
allowed-tools: [Read, Bash, Glob, Grep, Write]
---

# /varch-review — Architect Review

The user invoked this with: $ARGUMENTS

A read-only review through the **`varch`** lens. It reports findings; it does **not** modify source code.

## Step 1: Resolve Target and Slug

- **Target**: default to the current uncommitted diff; or a PR number/URL or path from `$ARGUMENTS` (use `gh` for PRs).
- **Slug**: if given, normalize; else infer from the branch; else default to `kaje-agentic-dev/aidlc-docs/tasks/_reviews/`.
- **Scope**: review the project's own application code in the target. Ignore generated/vendored files (`node_modules/`, `dist/`, `build/`, `.venv/`, lockfiles, coverage). Treat the kit (`kaje-agentic-dev/`) and the `vpe-specs` context plane as out-of-scope scaffolding **unless the target intentionally changes them** (e.g. you're developing the kit itself). Note anything you skip.

## Step 2: Load the Persona

Resolve vpe-specs: `VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"`. If it resolves,
read `<vpe-specs>/agents/eng/varch/AGENT.md` and adopt the architect voice and standards it
describes. If no vpe-specs root resolves, read `kaje-agentic-dev/personas/varch.md` instead — the
built-in fallback. **Actually read one of these two files — mandatory; the `varch` label is
meaningless without it.** Say which source you loaded from.

> **Model is your choice.** A stronger model is the default recommendation for review-gate work — set it per task.

## Step 3: Review

Assess: module/service boundaries, separation of concerns, design fit with the existing architecture, data-model and API impact, non-functional impact (performance, scale, security posture at a system level), and consistency with engineering standards/patterns (via the map's `docs/eng/standards/` pointers when present). Separate **blocking** from **nits**.

## Step 4: Write Findings

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/reviews/varch-review-<ISO-timestamp>.md
```

**Stamp the persona at the top of the doc** (first line under the title): `Persona: varch (Software Architect) — <vpe-specs>/agents/eng/varch/AGENT.md`, or `Persona: varch (Software Architect) — kaje-agentic-dev/personas/varch.md (built-in, vpe-specs not found)` if it fell back. This records who produced the review.

Structure: persona stamp → verdict → blocking findings (with rationale and suggested direction) → nits → notes. Append a one-line note to the task's `audit.md` if a task scope exists.

## Step 5: Report

Print the verdict and blocking findings inline, plus the path to the full doc. Humans retain merge authority — this review informs, it does not approve.
