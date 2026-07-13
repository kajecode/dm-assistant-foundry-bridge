---
name: aidlc-inception
description: Run AI-DLC inception for a task slug — requirements, user stories, workflow planning, and application design — producing the artifacts construction consumes. Use when the user types "/aidlc-inception <slug>". Outputs are scoped under tasks/<slug>/inception/ and flagged Origin: aidlc.
argument-hint: <slug> [prompt]
allowed-tools: [Read, Edit, Write, Bash, Glob, Grep]
---

# /aidlc-inception — Run AI-DLC Inception

The user invoked this with: $ARGUMENTS

## Step 0: When to use this

Inception (requirements → stories → planning → design) produces the artifacts `/aidlc-construction`
consumes. For most personal-project work, `/dev` is faster and skips this ceremony entirely — reach
for `/aidlc-inception` when the work is big or ambiguous enough that writing down requirements,
stories, and a design up front is worth the time before touching code.

If inception artifacts already exist for the slug — locally at
`kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/`, or in vpe-specs at
`./vpe-specs/aidlc-docs/<slug>/inception/` / `../vpe-specs/aidlc-docs/<slug>/inception/` — say so and
suggest going straight to `/aidlc-construction <slug>` instead of duplicating it. Proceed only if the
user confirms they want to redo it.

## Step 1: Parse the Slug (and optional prompt)

`$ARGUMENTS` is `<slug> [prompt]`: the **first token** is the slug; **anything after it** is an
optional free-form `prompt` describing what to build/scope. Extract both.

- Normalize the slug (see `kaje-agentic-dev/aidlc-rule-details/common/task-scoping.md`): Jira/ticket keys (`^[A-Za-z]+-[0-9]+$`) → uppercase (`kap-1234` → `KAP-1234`). Any non-ticket (free-form) name → lowercase kebab-case, then **prepend `KAP-0000-` unless already present** (`cleaning-up-logs` → `KAP-0000-cleaning-up-logs`). Non-ticketed work is always filed under the sentinel `KAP-0000` key; create the task folder under the `KAP-0000-` prefixed name.
- If no slug is given, ask for one.

Determine the inception intent (what to build) from, in order: the **`prompt`** if given; otherwise
the **Jira ticket** if the slug is a Jira key and a Jira MCP server is connected (fetch it for
context); otherwise **ask the user** what this work should deliver before generating requirements.
Don't invent scope from the slug alone.

## Step 2: Load Agent Persona

Resolve vpe-specs: `VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"`. Inception is owned
by **`vpm`** (requirements, user stories) and **`varch`** (workflow planning, application design).
Load each persona only when entering its stage (don't pre-load the roster):

- **Requirements Analysis / User Stories**: if `<vpe-specs>` resolved, read `<vpe-specs>/agents/pm/vpm/AGENT.md`
  and adopt it — mandatory when present. If no vpe-specs root resolves, there's no built-in `vpm`
  fallback; use your own pragmatic judgment as a solo-project product owner instead.
- **Workflow Planning / Application Design**: if `<vpe-specs>` resolved, read
  `<vpe-specs>/agents/eng/varch/AGENT.md`; otherwise read the built-in fallback
  `kaje-agentic-dev/personas/varch.md`. Either way, loading is **mandatory, not optional** — never
  name a persona in output unless you've loaded its file.

**Stamp the persona in every `.md` artifact you write** (first line under the title):
`Persona: <alias> (<role>) — <vpe-specs>/agents/.../AGENT.md`, or for `varch` when it fell back,
`Persona: varch (Software Architect) — kaje-agentic-dev/personas/varch.md (built-in, vpe-specs not found)`.
Requirements/stories artifacts produced under pragmatic judgment (no vpe-specs, no `vpm`) don't need
a persona stamp — just don't claim one.

## Step 3: Initialize / Resume Task State

Artifact root: `kaje-agentic-dev/aidlc-docs/tasks/<slug>/`.

- If `aidlc-state.md` does not exist, create it with `Origin: aidlc` and an inception phase tracker.
- If it exists, read it and resume from the last incomplete inception stage (see `common/session-continuity.md`).

## Step 4: Load Rules

Load and follow:
- `kaje-agentic-dev/aidlc-rule-details/common/process-overview.md`
- `kaje-agentic-dev/aidlc-rule-details/common/task-scoping.md` (apply the slug)
- `kaje-agentic-dev/aidlc-rule-details/common/content-validation.md`
- `kaje-agentic-dev/aidlc-rule-details/common/question-format-guide.md`

Display `kaje-agentic-dev/aidlc-rule-details/common/welcome-message.md` once (new workflow only).

## Step 5: Run the Inception Stages (adaptive depth)

Follow the INCEPTION PHASE in `AGENTS.md`, at depth appropriate to scope/risk. Conditional stages run only when their trigger applies:

| Stage | Rule file | Voice (vpe-specs / fallback) | When |
|---|---|---|---|
| Workspace Detection | `inception/workspace-detection.md` | — | always |
| Reverse Engineering | `inception/reverse-engineering.md` | `varch` / built-in `varch.md` | brownfield, no prior RE artifacts |
| Requirements Analysis | `inception/requirements-analysis.md` | `vpm` / pragmatic judgment | always (adaptive depth) |
| User Stories | `inception/user-stories.md` | `vpm` / pragmatic judgment | user-facing / complex |
| Workflow Planning | `inception/workflow-planning.md` | `varch` / built-in `varch.md` | always |
| Application Design | `inception/application-design.md` | `varch` / built-in `varch.md` | new components/services |
| Units Generation | `inception/units-generation.md` | `varch` / built-in `varch.md` | system needs decomposition |

For each stage: validate content before writing, present output for explicit approval, and **wait** before proceeding.

> **Model is your choice.** Planning/design benefits from a stronger model as a default recommendation — but set it per task. This skill does not switch models.

## Step 6: Write Artifacts + Audit

- Inception artifacts → `kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/...`
- Update `aidlc-state.md` (keep `Origin: aidlc`) in the same step the work is done.
- Append stage transitions and approvals to `kaje-agentic-dev/aidlc-docs/tasks/<slug>/audit.md` (EDIT, never overwrite; brief summary, ISO timestamps).

## Step 7: Hand Off

When inception is approved, tell the user they can run `/aidlc-construction <slug>` to build from these artifacts, and `/aidlc-status <slug>` to check progress.

## Artifact Root (mandatory)

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/
```
Application code lives at the workspace root — never inside `kaje-agentic-dev/aidlc-docs/`.
