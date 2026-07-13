# Task Scoping & Path Resolution (kajecode override)

**Status**: MANDATORY override. This is the only file in `kaje-agentic-dev/aidlc-rule-details/` that
is not byte-identical to upstream awslabs AI-DLC. It is loaded at workflow start and **overrides
the literal artifact paths written in every other rule file**.

---

## Why this exists

Upstream awslabs rule files write artifacts to a flat, single-workflow root:
`aidlc-docs/inception/...`, `aidlc-docs/construction/...`, `aidlc-docs/aidlc-state.md`, etc.

kajecode projects often run **several concurrent workflows in one repo** (one per ticket or one-off task), so a
flat root collides. This override scopes every workflow under its own task slug. We keep the
upstream rule files pristine (so they stay trivially upgradeable) and apply the path change here
instead.

---

## The rule

The **artifact root** for the active workflow is (note: it lives inside the `kaje-agentic-dev` kit,
not at the project root):

```
kaje-agentic-dev/aidlc-docs/tasks/<slug>/
```

**Wherever any rule file (or CLAUDE.md) refers to `aidlc-docs/<subdir>/` or `aidlc-docs/<file>`,
substitute `kaje-agentic-dev/aidlc-docs/tasks/<slug>/<subdir>/` or
`kaje-agentic-dev/aidlc-docs/tasks/<slug>/<file>`.**

Concretely:

| Upstream rule path (literal in rule files)  | Resolved path (this override)                                       |
|---------------------------------------------|---------------------------------------------------------------------|
| `aidlc-docs/aidlc-state.md`                 | `kaje-agentic-dev/aidlc-docs/tasks/<slug>/aidlc-state.md`             |
| `aidlc-docs/audit.md`                       | `kaje-agentic-dev/aidlc-docs/tasks/<slug>/audit.md`                  |
| `aidlc-docs/inception/...`                  | `kaje-agentic-dev/aidlc-docs/tasks/<slug>/inception/...`             |
| `aidlc-docs/construction/...`               | `kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/...`          |
| `aidlc-docs/operations/...`                 | `kaje-agentic-dev/aidlc-docs/tasks/<slug>/operations/...`            |

This substitution is **not optional** and applies for the entire lifetime of the workflow.

> Note: this changes only the **documentation** root. Application code still lives at the
> workspace root and **never** under `kaje-agentic-dev/aidlc-docs/` (the upstream "Code Location
> Rules" are unchanged).

---

## What is `<slug>`?

`<slug>` identifies one workflow. It is resolved once by a lifecycle skill (`/aidlc-inception`,
`/aidlc-construction`, or the lightweight `/dev`) or by the user, and then held constant. Accepted forms:

- **Jira / ticket key** — `KAP-1234`, `KAJE-567` (uppercase project key + number). Preferred when
  the work maps to a tracked ticket.
- **Free-form task name (non-ticketed work)** — a short kebab-case name for one-off work with no
  ticket, e.g. `cleaning-up-comments`, `bump-node-20`, `flaky-test-triage`. **Convention:
  non-ticketed work is always filed under the sentinel ticket key `KAP-0000`, so the resolved slug is
  `KAP-0000-<kebab-case>`** (e.g. `KAP-0000-cleaning-up-comments`). `KAP-0000` is the standing
  "no real ticket yet" key — it makes non-ticketed work easy to identify at a glance and easy to
  re-file under a real KAP/KAJE ticket later.

**Slug normalization rules:**

- **Ticket keys** — a token matching `^[A-Za-z]+-[0-9]+$` (e.g. `vp-1234`, `KAJE-567`) is a real
  ticket key: uppercase it and keep it as-is → `KAP-1234`, `KAJE-567`.
- **Free-form names (everything that is not a ticket key)** — this is non-ticketed work. First
  lowercase and kebab-case it (spaces/underscores → `-`, strip characters outside `[a-z0-9-]`,
  collapse repeated `-`, trim leading/trailing `-`), then **prepend `KAP-0000-` unless it already
  starts with `KAP-0000-`**. The task folder is **always** created under the resulting
  `KAP-0000-<kebab>` name — even when the user typed only the bare kebab name without the prefix.
  This is mandatory, not optional. Examples:
  - `cleaning up comments` → `KAP-0000-cleaning-up-comments`
  - `bump-node-20` → `KAP-0000-bump-node-20`
  - `KAP-0000-flaky-test-triage` → `KAP-0000-flaky-test-triage` (already prefixed; unchanged)
  - a bare `KAP-0000` with no descriptive suffix is **not** a usable slug — ask the user for a short
    name to append (`KAP-0000-<name>`).
- A slug must be non-empty and unique within `kaje-agentic-dev/aidlc-docs/tasks/`. If a slug already exists, treat
  it as resuming that workflow (see `common/session-continuity.md`), not creating a new one.

---

## Canonical directory tree per workflow

```
kaje-agentic-dev/aidlc-docs/
└── tasks/
    └── <slug>/
        ├── aidlc-state.md          # phase/stage tracker
        ├── audit.md                # brief decision log (append-only)
        ├── inception/
        │   ├── plans/
        │   ├── reverse-engineering/    # brownfield only
        │   ├── requirements/
        │   ├── user-stories/
        │   └── application-design/
        ├── construction/
        │   ├── plans/
        │   ├── <unit-name>/
        │   │   ├── functional-design/
        │   │   ├── nfr-requirements/
        │   │   ├── nfr-design/
        │   │   ├── infrastructure-design/
        │   │   └── code/               # markdown summaries only
        │   └── build-and-test/
        └── operations/                 # placeholder
```

---

## Enforcement notes for the model

1. Resolve `<slug>` **before** creating or reading any artifact. If it is not yet known, ask the
   user (or run `/aidlc-inception` or `/aidlc-construction`).
2. When following any stage rule file, mentally rewrite its `aidlc-docs/...` paths through the
   table above **before** acting.
3. When appending to the audit log or updating state, always use the scoped path
   `kaje-agentic-dev/aidlc-docs/tasks/<slug>/...`.
4. Lifecycle skills (`/aidlc-inception`, `/aidlc-construction`, `/aidlc-status`, `/dev`, `/dev-status`)
   restate the resolved absolute path when they act — treat that restated path as authoritative for the session.
