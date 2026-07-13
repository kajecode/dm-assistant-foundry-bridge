---
name: vsec-review
description: Security (vsec) review of the current diff — injection, authn/authz, secrets and data exposure, and exfiltration risks. Loads the security extension baseline. Read-only; writes a findings .md, never edits code. Use when the user types "/vsec-review [slug] [target]".
argument-hint: "[slug] [target]"
allowed-tools: [Read, Bash, Glob, Grep, Write]
---

# /vsec-review — Security Review

The user invoked this with: $ARGUMENTS

A read-only review through the **`vsec`** lens. It reports findings; it does **not** modify source code.

## Step 1: Resolve Target and Slug

- **Target**: default to the current uncommitted diff; or a PR number/URL or path from `$ARGUMENTS` (use `gh` for PRs).
- **Slug**: if given, normalize; else infer from the branch; else default to `kaje-agentic-dev/aidlc-docs/tasks/_reviews/`.
- **Scope**: review the project's own application code in the target. Ignore generated/vendored files (`node_modules/`, `dist/`, `build/`, `.venv/`, lockfiles, coverage). Treat the kit (`kaje-agentic-dev/`) and the `vpe-specs` context plane as out-of-scope scaffolding **unless the target intentionally changes them** (e.g. you're developing the kit itself). Note anything you skip. (Genuine secrets/exposure in any file are always in scope.)

## Step 2: Load the Persona + Security Rules

Resolve vpe-specs: `VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"`. If it resolves,
read `<vpe-specs>/agents/eng/vsec/AGENT.md` and adopt the security voice and standards it describes.
If no vpe-specs root resolves, read `kaje-agentic-dev/personas/vsec.md` instead — the built-in
fallback. **Actually read one of these two files — mandatory; the `vsec` label is meaningless
without it.** Say which source you loaded from. Also load the security extension baseline when
present: `kaje-agentic-dev/aidlc-rule-details/extensions/security/`.

> **Model is your choice.** A stronger model is the default recommendation for review-gate work — set it per task.

## Step 3: Review

Assess: injection (SQL/command/template), authentication and authorization gaps, secrets/credentials handling, sensitive-data exposure and logging, exfiltration paths, unsafe deserialization, dependency/supply-chain risk introduced by the change, and input validation. Separate **blocking** from **nits**.

## Step 4: Write Findings

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/reviews/vsec-review-<ISO-timestamp>.md
```

**Stamp the persona at the top of the doc** (first line under the title): `Persona: vsec (Security Engineer) — <vpe-specs>/agents/eng/vsec/AGENT.md`, or `Persona: vsec (Security Engineer) — kaje-agentic-dev/personas/vsec.md (built-in, vpe-specs not found)` if it fell back. This records who produced the review.

Structure: persona stamp → verdict → blocking findings (severity, file:line, impact, remediation) → nits → notes. Append a one-line note to the task's `audit.md` if a task scope exists.

## Step 5: Report

Print the verdict and blocking findings inline, plus the path to the full doc. Humans retain merge authority — this review informs, it does not approve.
