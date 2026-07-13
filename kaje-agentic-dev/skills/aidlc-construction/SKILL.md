---
name: aidlc-construction
description: Start or resume AI-DLC construction for a task slug. Use when the user types "/aidlc-construction <slug>" where slug is a Jira ticket key (KAP-1234, KAJE-567) or, for non-ticketed work, a KAP-0000-prefixed kebab name (KAP-0000-cleaning-up-comments). Picks up inception artifacts from vpe-specs or kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/, loads vpe-specs personas per stage (built-in fallback), then begins or resumes the staged construction loop. Outputs are scoped under tasks/<slug>/ and flagged Origin: aidlc.
argument-hint: <slug>
allowed-tools: [Read, Edit, Write, Bash, Glob, Grep]
---

# /aidlc-construction — Start or Resume AI-DLC Construction

The user invoked this with: $ARGUMENTS

This is the **formal** construction path (full staged rigor). For small one-off work with no inception, use `/dev` instead.

## Step 1: Parse the Slug

Extract `<slug>` from `$ARGUMENTS`. If no slug is provided, ask: "Please provide a task slug (e.g. KAP-1234, KAJE-567, or a free-form name like cleaning-up-comments)."

Normalize the slug:
- Jira keys: uppercase, e.g. `kap-1234` → `KAP-1234`
- Free-form: lowercase kebab-case, e.g. `Cleaning Up Comments` → `cleaning-up-comments`

## Step 2: Locate Inception Artifacts

Check, in order:
1. Submodule / git ref at the project root — `./vpe-specs/aidlc-docs/<slug>/inception/`
2. Sibling folder — `../vpe-specs/aidlc-docs/<slug>/inception/`
3. Local — `kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/` (when inception was run locally via `/aidlc-inception`)

If a directory is found, list its contents — these are the inputs for construction. If none exists, inform the user:

> "No inception artifacts found for `<slug>` in `./vpe-specs/aidlc-docs/<slug>/inception/`, `../vpe-specs/aidlc-docs/<slug>/inception/`, or `kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/`."

Then ask: "Would you like to (A) run `/aidlc-inception <slug>` now, or (B) run inception stages inline as part of this workflow?"

## Step 3: Check Existing Construction State

Check for `kaje-agentic-dev/aidlc-docs/tasks/<slug>/aidlc-state.md`.

**If it exists**: Read it and extract:
- `Origin` (expect `aidlc`; if `dev`, warn the user this slug was started by `/dev` and confirm before continuing in the formal loop)
- Current phase and stage
- Completed stages (look for `[x]` checkboxes or `status: complete`)
- Any in-progress or pending construction stages
- Extension configuration (enabled/disabled)

**If it does NOT exist**: This is a new workflow. Construction has not started.

## Step 4: Determine Entry Point

### New workflow (no aidlc-state.md):
Proceed from the beginning of the CONSTRUCTION PHASE as defined in `AGENTS.md`. The INCEPTION PHASE was either already found on disk (Step 2) or will run inline (user chose option B in Step 2). Initialize `aidlc-state.md` with `Origin: aidlc`.

### Resuming (aidlc-state.md exists):
Identify the last incomplete construction stage. Resume from that stage. Summarize progress to the user before continuing:

```
## Resuming Construction: <slug>

Completed stages:
  ✓ [list completed stages]

Resuming at:
  → [current stage name]

Remaining:
  · [list pending stages]
```

## Step 5: Load the Correct Agent Persona

Resolve vpe-specs: `VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"`. Based on the stage
being entered, load the matching persona — vpe-specs when it resolves, else the built-in fallback:

| Stage entering             | Persona (vpe-specs)                                | Fallback (no vpe-specs)                        |
|----------------------------|------------------------------------------------------|--------------------------------------------------|
| Functional Design          | `<vpe-specs>/agents/eng/vpeng/AGENT.md` (`vpeng`)   | `kaje-agentic-dev/personas/vpeng.md`             |
| NFR Requirements           | `<vpe-specs>/agents/eng/vsec/AGENT.md` (`vsec`)     | `kaje-agentic-dev/personas/vsec.md`              |
| NFR Design                 | `<vpe-specs>/agents/eng/varch/AGENT.md` (`varch`)   | `kaje-agentic-dev/personas/varch.md`             |
| Infrastructure Design      | `<vpe-specs>/agents/gts/vops/AGENT.md` (`vops`)     | no fallback — general DevOps/deployment judgment |
| Code Generation            | `<vpe-specs>/agents/eng/vpeng/AGENT.md` (`vpeng`)   | `kaje-agentic-dev/personas/vpeng.md`             |
| Build & Test                | `<vpe-specs>/agents/eng/vqa/AGENT.md` (`vqa`)       | no fallback — general QA/testing judgment        |

**Actually read the persona file — mandatory, not a label.** Read the matching file this session
before doing the stage's work, and adopt that persona's voice, priorities, and standards for the
duration of the stage. Do not name a persona (e.g. "as varch/vpeng") in any output unless you have
loaded its file — the alias is meaningless without it.

**Stamp the persona in every `.md` artifact you write for the stage** (first line under the title):
`Persona: <alias> (<role>) — <vpe-specs>/agents/.../AGENT.md`, or when it fell back,
`Persona: <alias> (<role>) — kaje-agentic-dev/personas/<alias>.md (built-in, vpe-specs not found)`;
for the two stages with no fallback file at all, note `No dedicated persona — general engineering judgment`.

**Loading the persona is not enough — APPLY it.** Produce the artifact to the priorities the
persona describes rather than a generic structure, and **self-check the output against those
priorities before presenting**.

> **Model is your choice.** As a non-binding default recommendation, review-gate stages (`varch`, `vsec`, `vpeng` reviewing) benefit from a stronger model and building from a faster one — but set the model appropriate to the task. This skill does not switch models for you.

## Step 6: Load Workflow Rules (AGENTS.md)

Load and follow the mandatory rules from `AGENTS.md` (already in context — Claude loads it via the `@AGENTS.md` import in `CLAUDE.md`):
- Load `kaje-agentic-dev/aidlc-rule-details/common/process-overview.md`
- Load `kaje-agentic-dev/aidlc-rule-details/common/session-continuity.md`
- Load `kaje-agentic-dev/aidlc-rule-details/common/task-scoping.md` — apply the slug resolved in Step 1
- All artifact paths use: `kaje-agentic-dev/aidlc-docs/tasks/<slug>/`

## Step 7: Display Welcome Message

Load and display `kaje-agentic-dev/aidlc-rule-details/common/welcome-message.md` once (new workflow only; skip on resume).

## Step 8: Execute Construction

Follow the CONSTRUCTION PHASE workflow from `AGENTS.md` exactly, starting at the determined entry point. For each stage:

1. Load the stage rule file from `kaje-agentic-dev/aidlc-rule-details/construction/<stage>.md`
2. Execute the stage under the active persona
3. Update `kaje-agentic-dev/aidlc-docs/tasks/<slug>/aidlc-state.md` with progress (keep the `Origin: aidlc` field)
4. Append a brief summary to `kaje-agentic-dev/aidlc-docs/tasks/<slug>/audit.md` (EDIT, never overwrite)
5. Wait for explicit user approval at each stage gate before proceeding — batching related NFR/Infrastructure gates per `AGENTS.md`'s Batchable Gates principle where the unit is simple enough

Before completion, run the review gate with `/review-gate <slug>` (or the individual `/vpeng-review`, `/varch-review`, `/vsec-review` lenses) and resolve blocking findings.

## Artifact Root (mandatory)

All documentation for this workflow lives at:
```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/
```
Application code lives at the workspace root — never inside `kaje-agentic-dev/aidlc-docs/`.
