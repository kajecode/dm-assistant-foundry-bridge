# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

**Mature, actively released.** Current version **v0.17.0** (52 releases). Full `src/` tree (32 TypeScript
files), `tests/` (22 files, 453 tests, all passing), and a working **pnpm + Vite + TypeScript** toolchain:

```bash
pnpm install
pnpm dev            # watch src/ → dist/
pnpm test           # vitest run — 453 tests
pnpm typecheck      # tsc --noEmit
pnpm lint           # eslint .
pnpm build && pnpm package   # produces dist/module.zip
```

Both D&D 5e (v1, complete) and PF2e (shipped end-to-end as of v0.16.0 — stat blocks, items, SpellcastingEntry
linkage, SRD hydration) translators are implemented; see `CHANGELOG.md` for the full release history and
design-decision narratives (root cause + fix are documented together for every notable bug). The upstream
dm-assistant `/foundry/*` API contract is versioned independently (`min-api-contract-version` in `module.json`)
and has moved through several minor bumps — check `src/api/types.ts` for the current mirrored shape rather than
assuming this doc is exhaustive.

A full reverse-engineering pass (business overview, architecture, code structure, API docs, component
inventory, tech stack, dependencies, code-quality assessment) lives at
`kaje-agentic-dev/aidlc-docs/reverse-engineering/` — treat it as a quick-reference map to orient in the
codebase, not as a replacement for reading the code. Re-run `/kaje:aidlc-reverse-engineering` after significant
changes to keep it current.

## What this module is

A **Foundry VTT v13/v14** module that imports content from a running [dm-assistant](https://github.com/kajecode/dm-assistant) instance — NPCs/Creatures → Actors, Shops/Locations/Factions/Lore → Journal Entries, homebrew Objects → Items (with opportunistic upgrade to fully-statted SRD/compendium items where a match exists). Two render paths:

- **With [Campaign Codex](https://github.com/xthesaintx/cc13) installed** → route through CC's API (`campaignCodexAPI.convertJournalToCCSheet`, `openTOCSheet`) for richer sheets.
- **Without CC** → fall back to native Foundry actors / journals.

Every translator must handle both paths. CC's API is only callable from inside the Foundry process, which is why this lives as a Foundry module rather than a dm-assistant-side feature.

## Architecture invariants

These are decisions, not preferences. Don't quietly revisit them.

1. **One-way pull, bridge → dm-assistant.** The Foundry module makes HTTP calls *out* to `GET /foundry/<kind>/{slug}`. dm-assistant makes **zero outbound network calls** to Foundry. Don't add a push channel, webhook receiver, or websocket from dm-assistant into Foundry.

2. **dm-assistant wins on drift.** Re-importing an entity **overwrites** the Foundry-side content. Direct Foundry edits are not preserved. Do not add merge logic, conflict prompts, or "preserve local changes" toggles without an explicit decision to reverse this policy (and an update to the rationale in the [dm-assistant integration plan](https://github.com/kajecode/dm-assistant/blob/develop/docs/plans/foundry-integration.md)).

3. **API contract is authoritative upstream.** Schemas live in [`dm-assistant/docs/foundry-templates/`](https://github.com/kajecode/dm-assistant/blob/develop/docs/foundry-templates/). The `src/api/` DTOs in this repo *mirror* them — they are not the source of truth. If a field shape is unclear, the upstream template wins; flag the divergence rather than invent a shape locally.

4. **Per-system translators are isolated.** `src/translators/dnd5e/` and `src/translators/pf2e/` should not import from each other — verified true of the current code. D&D 5e is the complete v1 translator (stat blocks, items, object mechanics). PF2e shipped end-to-end in v0.16.0 (stat blocks, items, SpellcastingEntry parent/child linkage, SRD compendium hydration) and is no longer "stretch" — it's a maintained, tested second ruleset (`src/translators/pf2e/`, `src/foundry/pf2eSrdResolve.ts`).

## Versioning + compatibility

Two version numbers move independently — be careful which one you're touching:

- **Bridge version** = `module.json::version` = `package.json::version` = git tag `vX.Y.Z`. These three move together, one per release. See `CHANGELOG.md` for the cadence rule.
- **Minimum compatible API contract version** = `module.json::flags.dm-assistant-bridge.min-api-contract-version`. Bumping this field is a **breaking change** for users running older dm-assistant deployments. Call it out explicitly in the changelog entry. On startup the module probes `/foundry/health`; if the running dm-assistant is older than this minimum, the status indicator goes red and import is disabled.

Foundry compatibility window is also declared in `module.json::compatibility` (currently `minimum: "13", maximum: "13"`). v14 support is a probe-once-shipped item — don't widen this until tested.

## Tracking + related repos

- Parent epic for this work: [`kajecode/dm-assistant#450`](https://github.com/kajecode/dm-assistant/issues/450).
- Upstream API + design docs: [`kajecode/dm-assistant`](https://github.com/kajecode/dm-assistant), especially `docs/plans/foundry-integration.md` and `docs/foundry-templates/`.
- Optional peer module: [`xthesaintx/cc13`](https://github.com/xthesaintx/cc13) (Campaign Codex).
