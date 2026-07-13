---
name: dev
description: Lightweight, non-AI-DLC development for small tasks — plan then build, without the full staged ceremony. Use when the user types "/dev <slug>" or "/dev <free-text intent>". Plans with the varch persona and implements with vpeng, writes a plan .md for review, then builds on approval. Records work as a construction-stage task flagged Origin: dev so /dev-status and the formal workflow can see it. When the slug is a Jira key, automatically pulls the ticket for context up front, and offers (with confirmation) to post a progress comment and/or transition ticket status at wrap-up. For large or formal work, use /aidlc-construction instead.
argument-hint: "<slug> | <prompt>"
allowed-tools: [Read, Edit, Write, Bash, Glob, Grep]
---

# /dev — Lightweight Development

The user invoked this with: $ARGUMENTS

A fast plan→review→build loop for **small** tasks with no formal inception. Still plans first and leaves an audit trail — just lighter than `/aidlc-construction`. If the task turns out to be large or high-risk, recommend `/aidlc-construction <slug>` and stop.

## Step 1: Parse Arguments

`$ARGUMENTS` may be:
- **`<slug>`** — a task slug. If it's a Jira key (e.g. `KAJE-1234`, `KAP-4567`), the ticket is pulled automatically in Step 2 — no extra argument needed.
- **`<prompt>`** — a free-form description of the task (e.g. "fix the flaky retry in the S3 client").

Resolve a slug (see `kaje-agentic-dev/aidlc-rule-details/common/task-scoping.md` for the full rule):
- If a slug was given, normalize it: Jira/ticket keys (`^[A-Za-z]+-[0-9]+$`) → uppercase (`vp-1234` → `KAP-1234`). Any non-ticket (free-form) name → lowercase kebab-case, then **prepend `KAP-0000-` unless already present** (`bump-node-20` → `KAP-0000-bump-node-20`). Non-ticketed work is always filed under the sentinel `KAP-0000` key.
- If only a free-form prompt was given, derive a short kebab-case name from it and apply the same `KAP-0000-` prefix, e.g. `KAP-0000-fix-flaky-s3-retry`, so the work is trackable.

## Step 2: Gather Context

- **If the slug is a Jira key** (`^[A-Za-z]+-[0-9]+$`, e.g. `KAJE-1234` / `KAP-4567`): fetch that ticket via the Jira MCP server for context. If no Jira MCP is connected, tell the user and continue with what's available.
- **If a slug maps to inception artifacts**, check `./vpe-specs/aidlc-docs/<slug>/inception/`, `../vpe-specs/aidlc-docs/<slug>/inception/`, then `kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/`, and read any that exist.
- **Brownfield context (if present):** if `kaje-agentic-dev/aidlc-docs/reverse-engineering/` exists (produced by `/aidlc-reverse-engineering`), read its artifacts — architecture, component inventory, dependencies, tech stack — to orient quickly on how the repo is built rather than rediscovering it. Treat them as a **quick-reference map, not ground truth**: they can be stale. Confirm anything that matters to the plan or the files you'll touch (and anything security- or correctness-critical) by inspecting the actual code, and prefer the code when they disagree. Skip silently if absent. If the timestamp looks stale relative to the codebase, note that the user may want to re-run `/aidlc-reverse-engineering`.
- Read the relevant repo files. Then **resolve the vpe-specs root by running the helper — don't construct the path by hand**:

  ```bash
  VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"
  [ -n "$VPE" ] && echo "vpe-specs: $VPE" || echo "vpe-specs not found — using built-in personas"
  ```

  Use the printed absolute path as `<vpe-specs>` for loading the `varch`/`vpeng` personas in Steps 3
  and 4 (don't pre-load the whole roster). If it prints nothing, fall back to the built-in personas
  at `kaje-agentic-dev/personas/`. **Do not conclude "not found" from a hand-built `ls ../vpe-specs`; trust the script** (relative paths are easy to mis-expand from the wrong base).

## Step 3: Plan (varch persona)

**Load the persona first — mandatory, not optional.** If `<vpe-specs>` resolved in Step 2, read
`<vpe-specs>/agents/eng/varch/AGENT.md` and adopt its voice, priorities, and standards *before* you
write the plan. Otherwise read the built-in fallback `kaje-agentic-dev/personas/varch.md`. This is
the same persona-load the review skills do — the `varch` label means nothing unless one of these
files is actually loaded.

- **Loading is not enough — APPLY it.** Write the plan to the structure and standards the loaded
  persona describes (not a generic outline), and self-check the plan against it before presenting.

Then write a short plan to:

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/dev-plan.md
```

**Stamp the persona at the top of `dev-plan.md`** (first line under the title): `Persona: varch (Software Architect) — <vpe-specs>/agents/eng/varch/AGENT.md`, or `Persona: varch (Software Architect) — kaje-agentic-dev/personas/varch.md (built-in, vpe-specs not found)` if it fell back.

The plan covers: the goal, the approach, files to touch, risks, and how it will be verified.

Present a short **preview** of the plan in chat, then **prominently point the user to the full
plan file** so they review the complete version, not just the summary. End the message with a
clearly set-off callout naming the exact path, e.g.:

```
📋 Full plan written to: kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/dev-plan.md
   Please open and review it, then reply "approve" or tell me what to change.
```

Substitute the real `<slug>`. Make this line stand out (its own line, not buried in prose) — the
chat preview is a summary; the file is the source of truth. Then **wait for approval or feedback**,
and iterate on the plan file until the user approves.

Initialize `kaje-agentic-dev/aidlc-docs/tasks/<slug>/aidlc-state.md` if absent, with:
- `Origin: dev`
- Phase: `CONSTRUCTION` (all `/dev` work is treated as a construction-stage task)
- A simple stage tracker (`plan`, `build`).

## Step 4: Build (vpeng persona)

**Load the persona first — mandatory.** On approval, read `<vpe-specs>/agents/eng/vpeng/AGENT.md`
(from the root resolved in Step 2), or the built-in fallback `kaje-agentic-dev/personas/vpeng.md` if
no vpe-specs root resolved, and adopt its voice and standards *before* writing code. **Loading is
not enough — actually build to `vpeng`'s engineering standards** (its coding, testing, and quality
expectations), not just in its tone.

Then implement in small, verified loops: make a change, build/test, observe, correct. Application code lives at the **repo root**, never under `kaje-agentic-dev/aidlc-docs/`.

> **Model is your choice.** Set the model appropriate to the task — this skill is not prescriptive about it.

## Step 5: Record (AI-DLC-compatible audit)

So the formal workflow and `/dev-status` stay aware:
- Update `aidlc-state.md` (`Origin: dev`) as the plan/build stages progress — in the same step the work is done.
- Append the plan approval and the wrap-up summary to `kaje-agentic-dev/aidlc-docs/tasks/<slug>/audit.md` (EDIT, never overwrite; brief summary, ISO timestamps, stage context — not a verbatim transcript).

## Step 6: Wrap Up

Summarize what changed and point the user at next steps: `/review-gate <slug>` before shipping, `/pr <slug>` to open a PR, `/dev-status <slug>` to see progress. If the work outgrew a lightweight task, recommend continuing under `/aidlc-construction <slug>`.

**If the slug is a Jira key** (`^[A-Za-z]+-[0-9]+$`) **and a Jira MCP is connected**, separately
offer — never apply without confirmation, these are writes visible to the whole team — to:

- **Post a progress comment**: draft a short, factual summary (what changed, files touched, link
  to `dev-plan.md` and/or the PR if one exists yet) and show it to the user. On explicit approval
  (edits welcome), post it with `addCommentToJiraIssue`. Otherwise skip.
- **Transition the ticket's status**: call `getTransitionsForJiraIssue` to fetch the ticket's
  *actual* available transitions — never assume or hardcode a status name, workflows differ per
  project/board. Present the real options and ask which one to apply (or none). On selection,
  apply it with `transitionJiraIssue`. Otherwise skip.

These are two independent offers — the user may accept one, the other, both, or neither. If no
Jira MCP is connected, or the slug isn't a Jira key, skip this silently (no need to call it out —
it simply doesn't apply). Record whatever was done (comment posted / transition applied / both
declined) as a line in the task's `audit.md` alongside the rest of Step 5's audit trail.

## Artifact Root (mandatory)

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/
```
Application code lives at the workspace root — never inside `kaje-agentic-dev/aidlc-docs/`.
