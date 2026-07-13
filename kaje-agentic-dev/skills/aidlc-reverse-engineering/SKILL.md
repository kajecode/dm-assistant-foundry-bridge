---
name: aidlc-reverse-engineering
description: Generate (or refresh) AI-DLC brownfield/reverse-engineering context for an existing codebase — business overview, architecture, code structure, APIs, components, tech stack, and dependencies — then STOP. Use when the user types "/aidlc-reverse-engineering", when onboarding an existing project to AI-DLC, or when periodically refreshing stale brownfield artifacts. Produces reverse-engineering artifacts only; it does NOT run requirements, stories, planning, or design.
argument-hint: ""
allowed-tools: [Read, Edit, Write, Bash, Glob, Grep]
---

# /aidlc-reverse-engineering — Generate brownfield context only

The user invoked this with: $ARGUMENTS

This skill runs **only** the Workspace Detection and Reverse Engineering stages of AI-DLC Inception and then **stops**. There is no task to design or build — the goal is to capture an accurate, current picture of the existing codebase that every later `/aidlc-inception`, `/aidlc-construction`, and `/dev` run can pull as context.

## Step 0: When to use this

Use this skill when:
- **Onboarding an existing (brownfield) repo to AI-DLC** — produce the reverse-engineering artifacts once, up front, so future work starts from a real understanding of the code.
- **Refreshing brownfield context periodically** — after meaningful changes to the codebase, re-run to bring the artifacts back in sync. Re-running is safe and expected (see Step 5).

Do **not** use this for a specific feature or change — that's `/aidlc-inception <slug>` (which will itself run reverse engineering on first use if brownfield artifacts are missing). This skill is slug-less: it describes the whole repo, not one task.

If the repo is **greenfield** (no existing code to analyze), say so and stop — there is nothing to reverse-engineer.

## Scope: analyze the project's own code only

Reverse-engineer **only this project's application code** — the source files and folders that live
at the repository root (and their subfolders). **Do NOT analyze, describe, or diagram the tooling
that the kit brought in.** Explicitly exclude:

- **The kit itself** — `kaje-agentic-dev/` (the AI-DLC engine, skills, scripts, rule-details, and
  `aidlc-docs/`). It is scaffolding, not the product.
- **The shared context plane** — `vpe-specs`, whether a submodule at `./vpe-specs` or a sibling
  folder at `../vpe-specs`. Never descend into it.
- **Agent / tooling config** — `.claude/`, `AGENTS.md`, `CLAUDE.md`, `install.sh`/`setup.sh`, and
  the kit's `README.md` describing the workflow.
- **Generated / vendored dirs** — `.git/`, `node_modules/`, `dist/`, `build/`, `.venv/`, lockfile
  caches, coverage output, and similar.

The goal is a picture of **the code the team wrote**, not of the agentic-dev harness around it. If,
after excluding the above, there is **no application code at the root** (e.g. the repo only contains
the freshly-installed kit), treat it as **greenfield** and stop — there is nothing to
reverse-engineer yet.

## Step 1: Load the persona

Reverse engineering is owned by the **`varch`** (Software Architect) lens. Resolve vpe-specs:
`VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"`. Loading a persona is **mandatory, not
optional**: if `<vpe-specs>` resolved, read `<vpe-specs>/agents/eng/varch/AGENT.md`; otherwise read
the built-in fallback `kaje-agentic-dev/personas/varch.md`. Adopt it before you begin analysis.

## Step 2: Load rules

Load and follow:
- `kaje-agentic-dev/aidlc-rule-details/common/process-overview.md`
- `kaje-agentic-dev/aidlc-rule-details/common/content-validation.md` (validate Mermaid/ASCII before writing any file)
- `kaje-agentic-dev/aidlc-rule-details/inception/workspace-detection.md`
- `kaje-agentic-dev/aidlc-rule-details/inception/reverse-engineering.md`

## Step 3: Artifact location (project-level, NOT task-scoped)

Reverse-engineering artifacts describe the **whole repository**, so they live at a stable, shared, project-level root — they are an exception to the per-task `tasks/<slug>/` substitution rule in `AGENTS.md`:

```
kaje-agentic-dev/aidlc-docs/reverse-engineering/
```

Wherever `inception/reverse-engineering.md` writes to `aidlc-docs/inception/reverse-engineering/<file>`, write to `kaje-agentic-dev/aidlc-docs/reverse-engineering/<file>` instead. Keep a sibling `aidlc-state.md` and `audit.md` at `kaje-agentic-dev/aidlc-docs/reverse-engineering/` for this effort, with `Origin: reverse-engineering`. Application code is never written or modified — this skill is read-only with respect to the codebase.

## Step 4: Workspace Detection

Run the Workspace Detection steps from `inception/workspace-detection.md`:
- Scan the workspace for existing code, **applying the Scope section above** — ignore `kaje-agentic-dev/`, `vpe-specs` (`./vpe-specs` or `../vpe-specs`), `.claude/`, and generated/vendored dirs; count only the project's own application code. Confirm brownfield vs. greenfield on that basis (kit-only repo = greenfield).
- Check for existing reverse-engineering artifacts at the location in Step 3 and read any `reverse-engineering-timestamp.md`.
- Log the initial request and findings in `audit.md` (EDIT, never overwrite; brief summary, ISO timestamps).

If greenfield, stop here and tell the user there is nothing to reverse-engineer.

## Step 5: Reverse Engineering (generate or refresh)

Run **all** the steps in `inception/reverse-engineering.md` against the location in Step 3, producing: business overview, architecture, code structure, API documentation, component inventory, interaction diagrams for key business transactions, technology stack, dependencies, code-quality assessment, and the timestamp file.

**Re-run / refresh behavior:**
- **No prior artifacts** → generate the full set.
- **Prior artifacts exist** → compare the `reverse-engineering-timestamp.md` against the codebase's last significant modification. If stale (or the user explicitly asked to refresh), regenerate and report what changed since the last run. If current, say so and offer to force a refresh rather than regenerating needlessly.

**Stamp the persona in every `.md` artifact you write** (first line under the title): `Persona: varch (Software Architect) — <vpe-specs>/agents/eng/varch/AGENT.md`, or `Persona: varch (Software Architect) — kaje-agentic-dev/personas/varch.md (built-in, vpe-specs not found)` if it fell back.

**Loading the persona is not enough — APPLY it.** Follow `varch`'s priorities and voice (and the `reverse-engineering.md` rule artifacts) rather than a generic layout, and self-check each artifact against that lens before writing it.

Validate content (Mermaid/ASCII syntax) before writing each file.

> **Model is your choice.** Architecture analysis benefits from a stronger model as a default recommendation — but set it per task. This skill does not switch models.

## Step 6: Present completion and STOP

Present the reverse-engineering completion message (see `inception/reverse-engineering.md` for the format): a concise summary of key findings and a pointer to `kaje-agentic-dev/aidlc-docs/reverse-engineering/` for review.

**Then stop.** Do **not** continue into Requirements Analysis, User Stories, Workflow Planning, or Application Design — there is no task to design. Tell the user that:
- The brownfield context is ready and will be picked up automatically by future `/aidlc-inception <slug>`, `/aidlc-construction <slug>`, and `/dev` runs.
- These artifacts are a **quick-reference map, not ground truth** — downstream runs should confirm anything important against the actual code, and the artifacts drift as the code changes.
- They can re-run `/aidlc-reverse-engineering` any time the codebase has changed enough to warrant a refresh.

Log the completion and any user response in `audit.md`.

## Artifact Root (mandatory)

```
kaje-agentic-dev/aidlc-docs/reverse-engineering/
```
Application code lives at the workspace root and is never modified by this skill.
