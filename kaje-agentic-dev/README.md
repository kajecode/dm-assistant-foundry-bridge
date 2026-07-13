# kaje-agentic-dev

The self-contained **kajecode agentic-development kit** — the AI-DLC engine, the Claude Code
skills, the vpe-specs routing map (with a built-in persona fallback), and the per-task
documentation tree, bundled into one importable folder. Copy this directory into any personal
project repo to get the agentic-engineering workflow.

## Contents

```
kaje-agentic-dev/
├── aidlc-rule-details/   # AI-DLC engine — pristine awslabs v0.1.8 + common/task-scoping.md override
├── skills/               # Claude Code skills (aidlc-inception/construction/status, dev, dev-status,
│                         #   vpeng/varch/vsec-review, review-gate, vpe-specs-sync, commit, pr, audit-changes)
├── personas/             # built-in fallback personas (varch, vpeng, vsec) — used when no vpe-specs root resolves
├── aidlc-docs/           # per-task documentation root (aidlc-docs/tasks/<slug>/...)
├── vpe-specs-context.md  # routing map into the vpe-specs context plane (personas + standards)
├── skills-list.md        # source of truth for the startup welcome banner + its update process
├── VERSION               # kit version (drives the v#.#.# in the welcome banner)
├── default-settings.json # default .claude/settings.json the installer merges in (project-scoped file permissions)
├── scripts/
│   ├── sync-welcome.sh              # renders skills-list.md -> .claude/settings.json companyAnnouncements
│   ├── apply-default-permissions.sh # merges default-settings.json permissions into .claude/settings.json
│   ├── check-deps.sh                # warns if skill deps (gh CLI, git, node/python, vpe-specs) are missing — non-blocking
│   └── resolve-vpe-specs.sh         # prints the absolute vpe-specs root (or empty) — skills use this, not hand-built paths
├── setup.sh              # creates the .claude/skills symlink, syncs the banner, applies default permissions (run once)
└── README.md             # this file
```

## How a project imports it

**Quick path — the installer.** The repo-root [`install.sh`](../install.sh) does all of the below
automatically (clones the template to a temp folder, vendors the kit + `AGENTS.md` + `CLAUDE.md`,
and runs setup).

Download `install.sh` manually from the template repository, then run it with `bash` from your
project root:

```bash
bash install.sh
```

Or do it by hand:

1. **Vendor the folder** at the project root (copy, `git subtree`, or submodule), so the project has
  `./kaje-agentic-dev/`.
2. **Run setup** to create the symlink Claude Code needs to discover the kit's skills:

   ```bash
   bash kaje-agentic-dev/setup.sh
   ```

   This creates:

   | Symlink (host project) | Target                        |
   | ---------------------- | ----------------------------- |
   | `.claude/skills`       | `../kaje-agentic-dev/skills`    |

   The **AI-DLC rule-details and per-task docs are referenced directly** at their kit paths
   (`kaje-agentic-dev/aidlc-rule-details/`, `kaje-agentic-dev/aidlc-docs/`) — no symlinks. `AGENTS.md`'s
   rule-resolution list names the kit path first, and the task-scoping override writes all
   per-task docs under `kaje-agentic-dev/aidlc-docs/tasks/<slug>/`.
3. Keep the project's agent instructions and `.claude/settings.json` at the repo root (they are
  project-specific, not part of the kit). **`AGENTS.md`** is the agent-agnostic source of truth for
  the workflow (read natively by Codex and others); **`CLAUDE.md`** is a one-line `@AGENTS.md` import
  so Claude Code reads the same content. The `vpe-specs-context.md` routing map ships **inside the
  kit** at `kaje-agentic-dev/vpe-specs-context.md` — ready-to-go, no per-project editing. Its
  pointers (e.g. `../vpe-specs/...`) resolve relative to the **project root**, not the kit folder.

## Why a symlink for skills?

Claude Code only discovers skills under `.claude/skills/` — so they must appear there. Rather than
physically house them at the project root, the kit keeps the real content under `kaje-agentic-dev/`
and exposes the discovery point via a thin symlink:

- **One thing to import and update** — `kaje-agentic-dev/`.
- Skill content stays in the kit; only the discovery point is symlinked.
- Committed symlinks work out of the box on macOS/Linux; `setup.sh` regenerates them anywhere they
don't (Windows, zip extraction, fresh vendor).

Rule-details and per-task docs don't need symlinks — every reference to them already uses the
explicit `kaje-agentic-dev/...` path.

## Personas: vpe-specs primary, built-in fallback

Review-gate and design stages load a persona per stage from the **vpe-specs context plane** when
one resolves (`./vpe-specs` submodule or `../vpe-specs` sibling folder — see
`vpe-specs-context.md`). When no vpe-specs root resolves, three lightweight personas that ship
inside the kit at `personas/varch.md`, `personas/vpeng.md`, and `personas/vsec.md` take over — an
architect lens, a principal-engineer lens, and a security lens, calibrated for solo/small-team
personal projects. The kit works standalone with zero setup either way; point `$VPE_SPECS_PATH` (or
add a `../vpe-specs` folder) for richer/shared personas and standards, and run `/vpe-specs-sync` to
keep it current.

## Updating the kit

Replace the `kaje-agentic-dev/` folder with a newer version and re-run `setup.sh`. The AI-DLC
rule-details are kept **byte-identical to upstream awslabs** except `common/task-scoping.md`, so
upstream upgrades are a clean drop-in — verify with:

```bash
diff -rq kaje-agentic-dev/aidlc-rule-details ../aidlc-rules/aws-aidlc-rule-details
# expect: only common/task-scoping.md is new
```

See [`../README.md`](../README.md) for the day-to-day workflow and the full skill catalog, and
[`skills/README.md`](./skills/README.md) to add or maintain skills.
