# vpe-specs Context Routing Map

**This repo's pointer map into the shared vpe-specs context plane.**

> **Pointers, not copies.** Every row below points at a file in the vpe-specs clone. Never paste
> vpe-specs content into this repo — load it lazily when a stage needs it.
>
> **Paths are relative to the resolved vpe-specs root.** This file ships inside the kit at
> `kaje-agentic-dev/vpe-specs-context.md`, but the pointers below are written as `<vpe-specs>/...` and
> resolved against the root found below — interpreted from the **project root**, not this file's folder.
>
> **Optional, not required.** kajecode projects work standalone with zero setup — every stage that
> loads a persona has a **built-in fallback** at `kaje-agentic-dev/personas/*.md` for when no
> vpe-specs root resolves. vpe-specs, when present, is the richer/primary source; the built-in
> personas are the fallback, not the other way around.

---

## Resolving the vpe-specs root

**Always resolve with the helper script — do not build the path by hand.** Run:

```bash
VPE="$(bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh)"
[ -n "$VPE" ] && echo "vpe-specs: $VPE" || echo "vpe-specs not found — using built-in personas"
```

It prints the **absolute** path of the vpe-specs context plane (or nothing if absent) and anchors to
the kit's own location, so it's correct no matter the current working directory. Use the `$VPE`
value it returns as `<vpe-specs>` for every pointer below.

> **Why the script, not a manual `ls`.** The notations below are relative to the **project root**
> (the parent of `kaje-agentic-dev/`), not to `$PWD` or to `$PWD/..`. Hand-expanding `../vpe-specs`
> from the wrong base is the classic off-by-one — the script removes that guesswork.

Resolution order, first match wins:

1. **`$VPE_SPECS_PATH`** — explicit override, if set.
2. **`./vpe-specs`** — submodule or clone at the project root (preferred when present).
3. **`../vpe-specs`** — sibling folder.

| Field | Value |
|-------|-------|
| Resolve | `bash kaje-agentic-dev/scripts/resolve-vpe-specs.sh` (prints the absolute root, or empty) |
| Resolution order | `$VPE_SPECS_PATH` → `./vpe-specs` (submodule at root) → `../vpe-specs` (sibling folder) |
| Refresh | run `/vpe-specs-sync` (or `git -C <vpe-specs> pull`, if it's a git repo) |

If none resolve, this repo still works standalone — review-gate persona lenses fall back to
`kaje-agentic-dev/personas/*.md`. Set vpe-specs up if you want richer personas or shared standards —
it's just a local folder, not necessarily a git remote:

```
# sibling folder (default) — e.g. ~/git/vpe-specs next to this repo's checkout
mkdir -p ../vpe-specs
# or a submodule at the project root, if vpe-specs is itself a git repo
git submodule add <your-vpe-specs-repo-url> vpe-specs
```

---

## Agent persona pointers (load per stage, never pre-load the roster)

Load the relevant `AGENT.md` only when entering the stage that needs it. **When no vpe-specs root
resolves, use the built-in fallback file instead** (last column) — read it and say you're using the
built-in default.

| Alias  | Role               | Org dir   | Persona file                                  | Built-in fallback                     | Used at stage(s)                          |
|--------|--------------------|-----------|------------------------------------------------|----------------------------------------|--------------------------------------------|
| `vpm`  | Sr Product Manager | `pm`      | `<vpe-specs>/agents/pm/vpm/AGENT.md`          | — (use pragmatic judgment)             | Requirements, User Stories (inception)    |
| `varch`| Software Architect | `eng`     | `<vpe-specs>/agents/eng/varch/AGENT.md`       | `kaje-agentic-dev/personas/varch.md`  | App Design, NFR Design, **Review gate**   |
| `vpeng`| Principal Engineer | `eng`     | `<vpe-specs>/agents/eng/vpeng/AGENT.md`       | `kaje-agentic-dev/personas/vpeng.md`  | Functional Design, Code Gen, **Review gate** |
| `vdba` | DBA                | `eng`     | `<vpe-specs>/agents/eng/vdba/AGENT.md`        | — (use pragmatic judgment)             | Schema design, migrations                 |
| `vsec` | Security Engineer  | `eng`     | `<vpe-specs>/agents/eng/vsec/AGENT.md`        | `kaje-agentic-dev/personas/vsec.md`   | NFR Requirements, **Review gate**         |
| `vqa`  | Sr QA Engineer     | `eng`     | `<vpe-specs>/agents/eng/vqa/AGENT.md`         | — (use pragmatic judgment)             | Build & Test strategy                     |
| `vft`  | Functional Tester  | `eng`     | `<vpe-specs>/agents/eng/vft/AGENT.md`         | — (use pragmatic judgment)             | Test execution, defect reporting          |
| `vops` | DevOps             | `gts`     | `<vpe-specs>/agents/gts/vops/AGENT.md`        | — (use pragmatic judgment)             | Infra Design, Operations                  |
| `vrm`  | Release Manager    | `_shared` | `<vpe-specs>/agents/_shared/corp/vrm/AGENT.md`| — (use pragmatic judgment)             | Operations, go/no-go                      |
| `vdoc` | Documentation      | `eng`     | `<vpe-specs>/agents/eng/vdoc/AGENT.md`        | — (use pragmatic judgment)             | Docs, runbooks, post-deploy               |

> `varch`/`vpeng`/`vsec` are the three lenses the review-gate skills (`/varch-review`, `/vpeng-review`,
> `/vsec-review`, `/review-gate`) always use — they're the only three with a guaranteed built-in
> fallback, since they're needed even with no vpe-specs root at all. Other aliases are only
> meaningful when a vpe-specs root resolves; without one, fall back to your own pragmatic engineering
> judgment for those stages rather than inventing a persona.

---

## Systems context

For how your own systems (Jira, CI/CD, Slack, etc.) are architected, authenticated, and operated,
read the systems docs at the resolved vpe-specs root **as needed** (do not pre-load them all):

- `<vpe-specs>/SYSTEM.md` — the top-level systems index (note: file is `SYSTEM.md`, singular).
- `<vpe-specs>/SYSTEMS_*.md` — per-system deep dives, e.g. `SYSTEMS_JIRA.md` (project keys, ticket
  fields, workflows), `SYSTEMS_CICD.md`, `SYSTEMS_SLACK.md`. Load only the one relevant to the task
  at hand.

If no vpe-specs root resolves, these docs simply aren't available — proceed with whatever the user
tells you about their systems in-session.
