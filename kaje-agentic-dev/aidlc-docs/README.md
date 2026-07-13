# `kaje-agentic-dev/aidlc-docs/` — AI-DLC documentation (per task)

This tree holds **documentation only** — never application code. Application code lives at the
workspace root (see the Code Location Rules in `AGENTS.md`).

## Layout

Every workflow is scoped under a **task slug** (a Jira/ticket key like `KAP-1234` / `KAJE-567`, or —
for non-ticketed work — a free-form kebab-case name filed under the sentinel key `KAP-0000`, e.g.
`KAP-0000-cleaning-up-comments`):

```
kaje-agentic-dev/aidlc-docs/
└── tasks/
    └── <slug>/
        ├── aidlc-state.md      # phase/stage tracker
        ├── audit.md            # brief decision log (append-only)
        ├── inception/          # requirements, user-stories, design, reverse-engineering
        ├── construction/       # per-unit functional/NFR/infra design, code summaries, build-and-test
        └── operations/         # placeholder
```

Created and managed by the lifecycle skills: `/aidlc-inception <slug>`, `/aidlc-construction <slug>`,
`/aidlc-status <slug>` (and the lightweight `/dev` / `/dev-status`). The scoping rule is defined in
[`aidlc-rule-details/common/task-scoping.md`](../aidlc-rule-details/common/task-scoping.md).

## Notes

- Multiple workflows coexist — one `tasks/<slug>/` subtree each.
- `audit.md` is **append-only**; never overwrite it.
- Code summaries under `construction/<unit>/code/` are markdown only; the real code is in the
  workspace (or a builder's git worktree during parallel Construction).
