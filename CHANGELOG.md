# Changelog

All notable changes to **dm-assistant-foundry-bridge** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

`module.json::version` (the Foundry-side artefact version) and the Git tag
move together — one `vX.Y.Z` per release.

The bridge declares a **minimum compatible API contract version** (the
dm-assistant `/foundry/*` endpoint family) via the
`flags.dm-assistant-bridge.min-api-contract-version` field in
`module.json`. Bumping that field is a breaking change for users running
older dm-assistant deployments; flag it explicitly in the entry below.


## [0.17.0] — 2026-06-03

### Added

- **D&D 5e Object mechanics — `front_matter.stats` → working attack + damage** (dm-assistant#581 v2b, PR #50). v2a (#504) resolved a dm-a Objects-Library object to a narrative-only Foundry Item (authored name + DM lore + image, stub `system`). v2b reads the optional **`front_matter.stats`** mechanics sidecar now emitted by `GET /foundry/object/{slug}` (dm-assistant ≥ 0.7.1) so a resolved homebrew weapon gets a real attack + damage roll.
  - New `src/translators/dnd5e/objectStats.ts` — `buildObjectStatsSystem` adapts the `ObjectStats` sidecar into the actions translator's `ActionItemFromPayload` shape and **reuses `buildItemSystem`** (exported from `items.ts`, formerly the local `buildSystem`), so the object and actor item paths share one source of truth for damage parts, attack, range, and the minimal weapon `activities` synthesis. Object-only fields layer on top: rarity (kebab → camel, `very-rare` → `veryRare`) and attunement. `isObjectStats` is a defensive runtime guard.
  - `objectItem.ts` layers the mechanics onto the v2a narrative system when a dnd5e sidecar is present; absent / non-dnd5e / malformed → narrative-only, matching the server-side lenient merge. `types.ts` adds `ObjectStatsFromPayload` (mirrors `api/core/object_stats.py::ObjectStats`).
  - **`min-api-contract-version` unchanged (0.7.0).** The translator feature-detects the `stats` key, so this build works against both 0.7.0 (no mechanics) and 0.7.1+ (mechanics populated) dm-assistant deployments — object mechanics simply require dm-a ≥ 0.7.1 to be *populated*.
  - +14 tests (`tests/dnd5e-objectStats.test.ts`): weapon / ranged / loot / consumable translation, the `isObjectStats` guard, and `buildObjectItemData` integration (present / absent / malformed). Full suite 453 green.

## [0.16.0] — 2026-05-29

### Added

- **End-to-end Pathfinder 2e support — translator, SpellcastingEntry parents, SRD hydration** (#48, PR #49). PF2e campaigns can now `Pull from dm-assistant` and get a working Foundry Actor with hydrated spell cards, weapon Inventory, and per-rank SpellcastingEntry slots. The translator was built across three phases plus two smoke-driven fixes, all stacked on the same PR after the operator validated each iteration in a real Foundry world (`golarian-revisted`, smoke targets Eldrin Galanodel + Throrin Ironfist).
  - **Phase 1 — Translator scaffolding + actor + items.** New `src/translators/pf2e/types.ts` mirrors dm-assistant's `Pf2eStatsBlock` / `Pf2eStatsActions` Pydantic schemas; `src/translators/pf2e/statsBlock.ts` maps the stats sidecar to the Foundry PF2e Actor system shape (level, AC, HP, Fort/Ref/Will, Perception + senses, ability mods, traits, size, speed, skills, languages, immunities/weaknesses/resistances, spellcasting summary); `src/translators/pf2e/items.ts` maps the actions sidecar to Foundry PF2e Items (strikes → `melee`, focus spells → `spell` with focus trait, regular spells → `spell`, reactions → `action`, feats → `action` for NPC compatibility, equipment, consumables). Strikes emit paired `melee` (rollable attack) + `weapon` (Inventory visibility) Items. The dispatcher in `src/translators/common/buildActorData.ts` branches on `stats.ruleset` and `ImportBundle.ruleset` carries the discriminant downstream.
  - **Phase 1 smoke fixes.** Authoritative PF2e v6/v8 schema extracted from the local PF2e clone; corrected paths (`system.perception`, `system.details.publicNotes`/`privateNotes`, `system.details.languages.{value, details}`, `system.skills.<key>.{base, mod, visible, special}`, `system.saves.{fortitude,reflex,will}.{value, saveDetail}`, `system.abilities.{str…}.{mod, label, shortLabel}`). Size mapping full-word → PF2e two-letter codes via `_SIZE_MAP` (`medium` → `med`); default rarity `common` → `unique` (dm-a NPCs are operator-generated, not published content); melee strikes OMIT the `range` block entirely (PF2e v6.x interprets any present range as ranged); publication block auto-derived from `campaign_id` with author "Karlan Talkington" + license "ORC" + remaster true. Carried-equipment pass converts the stats sidecar's `items: string[]` into bare PF2e equipment Items so the Worn section populates.
  - **Phase 2 — SpellcastingEntry parents + spell linkage.** PF2e requires each spell Item to link to a `spellcastingEntry` parent via `system.location.value` for the Spells tab to render. The translator now pre-mints 16-char Foundry-style `_id`s (`_randomFoundryId()` — `crypto.getRandomValues` with `Math.random` fallback for tests) on entries + spells; `BuildItemsOptions` accepts optional `spellcasting?: Pf2eSpellcasting` so the items builder sees DC / attack / tradition / style / focus_points from the stats sidecar. `_buildSpellcastingEntries` emits up to two entries — a tradition entry (prepared/spontaneous/innate) with `slots.slotN.prepared = [{id: spellItemId}, ...]` enumerating prepared spells per rank, and a focus entry (`prepared.value="focus"`) with empty slots (the actor-level `system.resources.focus` is the pool). PF2e v8 quirk handled: spell `_preUpdate` unconditionally clears `traits.traditions` on focus spells, so focus spells are emitted with `traits.traditions: []` upfront and the parent entry's `tradition.value` carries the real tradition at render time.
  - **Phase 2 fix — `keepId: true` on createEmbeddedDocuments.** Smoke revealed Foundry's default `createEmbeddedDocuments` regenerates `_id` per document on create but only at the top level; internal `system.location.value` and `slots.slotN.prepared[].id` references kept our original pre-minted IDs, dangling the cross-references and leaving the Spells tab with empty slots under the entry header. Passing `{ keepId: true }` on both call sites (actor-create + drift-sync) preserves the references.
  - **Phase 3 — PF2e SRD hydration.** Phase 2 fixed the wiring but every spell shell was empty (no description, damage, range, save, heightening). New `src/foundry/pf2eSrdResolve.ts` walks bridge-emitted items, routes by type (`spell` → `pf2e.spells-srd`; `equipment` / `weapon` / `consumable` → `pf2e.equipment-srd`), slug-matches against the pack index (using `system.slug` when the extended index made it available; kebab-case normalized name fallback), loads the SRD doc via `pack.getDocument`, and replaces the shell's `system` with the SRD's full mechanical data. Preserves shell `_id` (Phase 2 cross-refs), `name` (decorated strikes), `flags.dm-assistant-bridge.*`, `system.location.value` on spells; focus spells re-blank `traits.traditions = []`; stamps `flags.dm-assistant-bridge.compendium_source` UUID for provenance. Failure paths all degrade silently (PF2e absent, slug unmatched, getDocument throws, same-slug cross-type collisions like spell "shield" vs equipment "shield") — never breaks the import. Wires into `importActor.ts` as the `pf2e` arm of the existing item-resolver step.

### Internal

- **+62 unit tests.** `tests/pf2e-statsBlock.test.ts` (24 tests covering Eldrin-shaped happy path, defaults, damage routing, size code mapping, defence). `tests/pf2e-items.test.ts` (32 tests covering strike + paired weapon, focus spell + parent SpellcastingEntry, reaction, feat→action, SpellcastingEntry emission with slot population, prepared vs spontaneous distinction, focus tradition handling, missing-stats fallback, defence). `tests/pf2e-srd-resolve.test.ts` (17 tests covering happy-path overwrite, four preservation invariants — `_id` / name / flags / `location.value`, focus-spell tradition handling, extended-index slug lookup, missing-pack fallthrough, empty input, skip on melee/action, type-mismatch defence, per-item failure isolation). Plus dispatcher tests in `buildActorData.test.ts`. 360 → 422 → 439 tests pass across the three phases.
- **No API-contract change** — still `min-api-contract-version: 0.7.0`, still `minimum: 13, verified: 14, maximum: 14`. The PF2e branches sit alongside the dnd5e ones; existing D&D 5e flows are unaffected.

### Known follow-ups

- **dm-assistant#615** (filed): PF2e generator prompt should prefer Remaster (Player Core / GM Core / ORC) spell names over legacy CRB so SRD hydration matches a wider share of generated spells. Currently "Magic Missile" misses, where Remaster "Force Barrage" would hydrate.
- Slot semantics: prose like "1st rank (4 slots): magic missile, shield, true strike" loses the slots-vs-prepared distinction in the actions sidecar — bridge defaults `slot.max` to the count of prepared spells; operator can hand-edit in Foundry.


## [0.15.1] — 2026-05-27

### Fixed

- **Picker dialog stayed frozen after a successful bulk import** (#44, PR #45). Operators reported that following a successful bulk import (confirm → progress → results all worked), the underlying picker DialogV2 stayed open with both **Cancel** and **Import** buttons greyed out — only the window X dismissed it. Root cause: Foundry v13's `DialogV2._onClickButton` auto-closes the dialog after its button callback resolves, but that auto-close doesn't fire cleanly when the callback's awaited work spawns sibling DialogV2 instances (the bulk flow opens three in sequence: confirm → progress → results). Fix: close the picker BEFORE kicking off the flow — the picker's job (returning the picks) is done by then, and the progress + results modals become the operator's anchor from there. No nested-DialogV2 lifetime overlap, so the auto-close path never has to fire for the picker.

- **`Skip if already exists` toggle had no effect — every pick was re-imported** (#46, PR #47). Operators ticked the toggle, expected existing world docs to be skipped, and instead got overwrites across the board. Root cause: the bridge's flag set stores `kind` as a **discriminant** (`npc-actor`, `creature-actor`, `shop-journal`, `location-journal`, `faction-journal`, `lore-journal`, `object-item`) — never the bare entity kind. `runBulkImport.documentExists` was comparing `flag.kind === pick.kind` where `pick.kind` is e.g. `"npc"`, so the comparison never matched any bridge-stamped document → zero matches → zero skips. The pre-fix tests round-tripped the wrong shape on both sides (helper stubbed `kind: "npc"`, prod code looked for `kind === "npc"`), so they passed despite the bug. Fix: mirror the canonical drift-identity triple from `src/foundry/documents.ts::matchesSlug` — `slug` + `FlagKind` discriminant + `campaign_id`. Bonus: the `campaign_id` check brings cross-campaign isolation that was also missing — a same-slug doc imported from a different dm-a campaign is no longer treated as the same identity.

### Internal

- **+3 regression tests** in `tests/runBulkImport.test.ts`: all four Journal-kind discriminants (`shop/location/faction/lore`) skip correctly; same kind + slug across two different dm-a campaigns is NOT skipped (cross-campaign isolation); user-authored docs that share a slug but lack the dm-assistant flag set are NOT skipped (defence-in-depth). 358 → 361 tests pass.
- Pre-existing skip-if-exists tests rewritten to use the real `FlagKind` discriminants in `withExisting()` (they previously masked the production bug by round-tripping the wrong shape on both sides).
- **No API-contract / Foundry-compat change** — still `min-api-contract-version: 0.7.0`, still `minimum: 13, verified: 14, maximum: 14`. Both fixes are operator-visible behaviour bugs in v0.15.0's new bulk-import flow; no semver-breaking surface area touched.


## [0.15.0] — 2026-05-27

### Added

- **Bulk import — Pattern A multi-select picker + orchestrator** (#39 Phase 1, PR #42). The existing scoped import pickers (NPC / Creature / Object / Shop / Location / Faction / Lore) now let operators select multiple entries at once instead of importing one at a time.
  - **Multi-select picker** — `<input type="checkbox">` replaces the radio buttons; a Select-all (respects the active kind-toggle AND search-filter visibility) / Clear-selection control and a live selection-count footer sit at the bottom of the list. Submit routes 0 picks → warn, 1 pick → legacy single-flow notifications (same click-cost as pre-#39 for the common case), ≥ 2 → confirm → progress → orchestrator → results.
  - **Orchestrator** (`src/import/runBulkImport.ts`) — sequential, continue-on-error, `AbortSignal`-based cancel between items, optional `skipIfExists` (kind + slug lookup against `flags.dm-assistant-bridge` on `game.actors / journal / items`). Dispatches npc/creature → `importActor`, object → `importObject`, shop/location/faction/lore → `importJournal`. UI-free — Phase 2's Import-All button will reuse it verbatim.
  - **Dialog stack** — `bulkConfirmModal` (pre-batch overwrite preview + skip-if-exists toggle), `bulkProgressDialog` (DialogV2 progress bar + Cancel; `rejectClose: true` so the operator can't X-dismiss mid-batch), `bulkResultsModal` (collapsible Imported / Skipped / Failed with Copy-summary to clipboard).
  - **Shared DialogV2 resolver** — `src/ui/dialogV2.ts` extracts the namespace lookup that was previously local to `importPicker.ts` so all four modals share it.
  - Phase 2 (Pattern B "Import All [kind]" button + per-kind filter dialog, audit-trail journal) is tracked in bridge#39 and [dm-a#584](https://github.com/kajecode/dm-assistant/issues/584); PR #42 does **not** close either issue.

- **Campaign Codex conversion macro** (#37, PR #41). New `docs/macros/cc-convert-selected-journals.json` Foundry script macro that converts bridge-imported Journals to Campaign Codex sheets via `campaignCodexAPI.convertJournalToCCSheet`. Operators import it once via the Macro Directory and run it on any sidebar selection or open Journal.
  - Maps the bridge's flag-kind discriminant: `shop-journal` → `shop`, `location-journal` → `location`, `faction-journal` → `group`. `lore-journal` is explicitly skipped with an info notice — CC has no equivalent sheet type, and CC sheets cross-link to lore via `@UUID`.
  - Resolves targets from the Journal sidebar's multi-select (Ctrl/Shift-click) or the foreground `JournalSheet`. Hand-authored journals (no bridge flag) and unknown flag-kinds are skipped with info notices, not errors. Per-journal CC API failures surface via `ui.notifications.error` + F12 console; the batch keeps going so one bad journal doesn't abort the run.
  - `DRY_RUN` toggle at the top of the macro logs the conversion plan without touching any documents.
  - Mirrors the `docs/macros/realign-item-folders.json` precedent (#36). Shipping the macro inside a Foundry compendium pack is tracked separately in #40.

### Internal

- **Removed dead `useCampaignCodex` setting + synced README with reality** (#13, PR #38). The `useCampaignCodex` world-scoped setting registered since v0.1.0 was never read by any code path — no CC integration ever shipped in the bridge's hot path. Setting registration, call sites, the Settings panel row, and the corresponding README row are all removed. Pre-existing worlds with the value persisted are unaffected (Foundry ignores unregistered settings). README rewritten to reflect the real integration story: NPC/Creature/Object imports are direct; CC integration is via the #37 operator macro, not bridge-side hot path. Decision record in [dm-assistant/docs/plans/foundry-integration.md](https://github.com/kajecode/dm-assistant/blob/develop/docs/plans/foundry-integration.md) (dm-a#583).
- **+30 unit tests:** 16 orchestrator (`tests/runBulkImport.test.ts`) covering routing across all 7 kinds, continue-on-error, AbortSignal cancel, skip-if-exists kind+slug match, `onProgress` exactly-once + post-cancel suppression; 14 picker (`tests/importPicker.test.ts`) covering `pickedActors` multi-row + `data-name` threading, `wireMultiSelect` live count + Select-all visibility filters, `buildBody` checkbox emission, deprecated single-pick shim. 328 → 358 tests pass. Bundle: 157 → 172 KB (gzip 37 → 41 KB).
- **No API-contract / Foundry-compat change** — still `min-api-contract-version: 0.7.0`, still `minimum: 13, verified: 14, maximum: 14`.


## [0.14.0] — 2026-05-21

### Added

- **Realign Item folders — bulk migration command** (#36). New `realignItemFolders()` in `src/migrations/realignItemFolders.ts`, exposed under `game.modules.get("dm-assistant-bridge").api`. Two real-world problems handled in one pass:
  - **v0.12 → v0.13 migration tedium:** moves every bridge-flagged world `Item` into the correct taxonomy sub-folder under `<prefix> — Items` — no more per-item re-importing.
  - **v0.13.0 duplicate-folder fallout:** scans sub-folders nested directly under the Items root, collapses each taxonomy leaf to a single canonical folder, deletes the empty duplicates. Non-empty duplicates are left in place (merging contents would be lossy).
  - Identity-filtered on `flags["dm-assistant-bridge"].source === "dm-assistant"`. Hand-authored Items and Items from other modules are NEVER touched.
  - **Folder derivation:** by default re-fetches each Item's source object from dm-a (`/foundry/object/{slug}`) to pick up the richer `front_matter.type` value; any failure (offline / 404 / timeout / missing `object_slug`) falls back to the Item's local dnd5e `type` field. `refetch: false` skips the re-fetch entirely.
  - **Batch writes:** one `Item.updateDocuments` call regardless of how many Items move, then one `Folder.deleteDocuments` call for the cleanup — minimal DB churn.
  - **Idempotent + dry-run:** re-running on an already-aligned library is a no-op. `{ dryRun: true }` logs the full plan to F12 without writing.
  - **Sample macro:** `docs/macros/realign-item-folders.json` — operators import it via Foundry's macro directory and run with one click. `DRY_RUN` / `REFETCH` flags exposed at the top of the macro for easy tweaking.

### Internal

- +16 unit tests in `tests/realignItemFolders.test.ts` covering identity filtering, parent-shape normalisation, the move plan, batched updates, empty-folder cleanup, the "non-empty duplicates are preserved" safety guard, idempotency, dry-run, local-type-fallback routing, "no taxonomy hint" skip, the "don't touch folders outside the Items root" guard, and the v0.13.0 move + cleanup combo. 312 → 328 tests pass.
- Bundle: +~2 KB gz (the migration module is tiny — pure orchestration, no new deps).
- **No API-contract / Foundry-compat change** — still `min-api-contract-version: 0.7.0`, still verified on Foundry v13 + v14.


## [0.13.1] — 2026-05-21

Patch for two issues surfaced during the v0.13.0 smoke against
Foundry v14 + dnd5e 5.3.

### Bug Fixes

- **fix(translator/item): satisfy dnd5e 5.3 / Foundry v14 strict `img` validator.** dm-assistant's image route (`/api/object-generate/image/<slug>`) is extensionless; the stricter validators in v14 + dnd5e 5.3 reject the URL during `Item5e.updateSource()` with `img: does not have a valid file extension`. The bridge now appends a `#.png` URL fragment when no recognised image extension is present — fragments are browser-only (never sent in HTTP) so dm-a's route is unaffected, but Foundry's path-parser sees a `.png` suffix and passes the URL through. URLs that already carry a real extension are untouched.

- **fix(folders): de-duplicate Item sub-folders on import (#35 regression).** `parentIdOf` only handled the *raw string* shape of `Folder#folder`. Foundry v12+ runtime instances resolve `folder` through a getter to the parent Folder *document object* — the old code read that as `null`, missed the existing-folder lookup, and minted a fresh `Weapons` (or `Spells`, `Potions`, …) leaf on every import. The helper now extracts `.id` from the resolved object shape, the bare string shape, and the legacy `parent` accessor — all three are normalised. Operators who hit the v0.13.0 bug will see the existing duplicate leaves re-used on next import; the empty extras can be deleted by hand or via the upcoming realign macro (`#36`).

### Internal

- +6 tests in `tests/folders.test.ts` (parent-object regression + legacy `parent` accessor coverage) and `tests/objectItem.test.ts` (new file, 9 tests covering the image-extension hint). 301 → 312 tests pass.
- No API-contract / Foundry-compat change.


## [0.13.0] — 2026-05-21

### Added

- **Items now route into taxonomy-driven sub-folders** under `<prefix> — Items` (#35). Surfaced during the v0.12.0 smoke: every imported Object was landing in a single flat list. The bridge now picks the leaf sub-folder from the operator-authored `front_matter.type` (the dm-a Object Taxonomy leaf, e.g. `Mundane Weapons` → `Weapons/`), falling back to the dnd5e item-type bucket on the payload (`weapon` / `equipment` / `consumable` / `tool` / `loot`), with a `Misc/` leaf as the final fallback so unknown / empty inputs still land somewhere visible. Mundane and Magic variants of the same broad category fold into one folder — a DM scanning the library wants all weapons together, magic or otherwise.
  - Both `Item.create` call sites pick up the routing: the standalone Object-Library importer (`src/import/importObject.ts`) and the compendium-resolver's matched-item copy (`src/foundry/compendiumResolve.ts`, the `#32` path). The compendium copy keys off the matched dnd5e doc's `type` field (`spell` → `Spells/`, `feat` → `Features/`, etc.).
  - Sub-folder identity matches on `(name, type, parent)` so a top-level "Weapons" folder created by hand or by another module never collides with the bridge's nested `<prefix> — Items/Weapons`.
  - Drift handled: re-importing an Object whose `type:` changed carries the new `folder` through `existing.update(...)`, moving the world Item to the right leaf rather than stranding it in its prior folder.
  - Sub-folders are lazily created — operators who never import a given category never see an empty folder.

### Internal

- `findOrCreateFolder(name, type, parent?)` extended with an optional `parent` argument; existing callers (Actor / JournalEntry folders) are unaffected (default `parent: null` matches the prior root-level behaviour).
- +14 unit tests in `tests/folders.test.ts` covering folder creation, idempotent reuse, parent-aware match isolation, taxonomy / dnd5e-bucket precedence, friendly aliases (`Spells` / `Abilities`), case insensitivity, and the `Misc` fallback. 287 → 301 tests pass; tsc + Vite build unchanged.

**No API-contract change** — still `min-api-contract-version: "0.7.0"`. **No Foundry compatibility change** — still verified on v13 + v14.


## [0.12.0] — 2026-05-20

### Compatibility

- **Foundry VTT v14 verified** — `module.json::compatibility.verified` `"13"` → `"14"`, `compatibility.maximum` `"13"` → `"14"`. **`minimum` stays at `"13"`** — no reason to drop v13 support yet (the dual hook on `renderPlayerList` / `renderPlayers` and the namespaced/legacy `FilePicker` resolver are tiny enough; revisit on a future v15 preview). `min-api-contract-version` stays at `"0.7.0"` — no dm-assistant payload changes are needed for v14.
- **dnd5e ≥ 5.3.0 required** for v14 (the v14-compatible system release). The bridge already emits the dnd5e 5.3.0+ `attributes.senses.ranges` shape (`src/translators/dnd5e/statsBlock.ts:214-221`) so no translator change was needed.
- **Campaign Codex 4.0.5** is verified on v14 (CC integration is not yet wired in the bridge anyway — zero-risk surface).

### Internal

- Foundry v13 → v14 migration SPIKE (#33) — full decision doc landed at [`docs/plans/foundry-v14-migration.md`](docs/plans/foundry-v14-migration.md). The audit found that **zero v14 breaking changes touch the bridge's API surface**: DialogV2, namespaced `FilePicker`, `_stats.compendiumSource`, the `renderPlayers` dual-hook, and the dnd5e 5.3 senses shape were all already in place. The migration collapsed from "umbrella with per-area sub-tickets" to "bump the manifest + smoke". Companion ticket `kajecode/dm-assistant#528` (templates / contract refresh) closed unworked — no contract drift.
- CI release pipeline (#31) — tag push auto-attaches `module.json` + `module.zip` to the GitHub Release; replaces the manual `pnpm package` + `gh release upload`.


## [0.11.0] — 2026-05-17

### Added

- **Lore import** (dm-assistant#507 — completes the issue end to end; the last #450 close-blocker besides #502). Lore imports as a **player-readable** JournalEntry — the exception to the GM-locked journal pattern:
  - New `fetchLore()` (`GET /foundry/lore/{slug}`, contract 0.7.0+) + `listLore()` (`/lore-generate/saved`) + `SavedLoreSummary` / `FoundryLoreResponse` types.
  - `importJournal` lore branch — imageless (no hero-image fetch/upload); lands in a new `<prefix> — Lore` JournalEntry folder; drift idempotent on `{slug,campaign_id,kind:"lore-journal"}`.
  - **Player-readable ownership**: `buildJournalData` sets `ownership.default = 2` (OBSERVER) for lore, driven by the payload's `player_visible` flag — every other journal kind stays `0` (GM-only). Defends the gate: a `player_visible:false` lore doc falls back to GM-locked rather than leak.
  - No metadata header for lore (pure reference prose — no region/owner/related badges); no DM page split (`dm_sections` is always `[]` server-side).
  - The **Journal-tab scoped picker** (#505) now offers **Lore** alongside Shop / Location / Faction. New `FlagKind` `"lore-journal"`; `JournalImportData.ownership` widened to `0 | 2`.

### ⚠️ Compatibility — breaking for older dm-assistant

- **`min-api-contract-version` bumped `0.6.0` → `0.7.0`.** The `/foundry/lore/{slug}` endpoint ships in dm-assistant **v0.33.0**. Like faction (v0.10.0), lore import has **no fallback** — against an older dm-assistant the status indicator goes red and import is disabled. Upgrade dm-assistant to ≥ v0.33.0 before installing this release.

### Internal

- 16 new tests (fetchLore/listLore, lore journal bundle: player-read ownership + no-metadata + flag-kind + the player_visible gate, GM-lock regression guard, lore in the Journal scope). 287/287 pass; typecheck + lint clean.


## [0.10.0] — 2026-05-16

### Added

- **Faction import** (dm-assistant#506 / S10b — completes the issue end to end; the v3 item the #450 epic never built). Factions now import as JournalEntries through the same lifecycle as shops/locations:
  - New `fetchFaction()` (`GET /foundry/faction/{slug}`, contract 0.6.0+) + `listFactions()` (`/faction-generate/saved`) + `SavedFactionSummary` / `FoundryFactionResponse` types.
  - `importJournal` gains a faction branch — hero image comes from the neutral `image_url` (a sigil/banner, not `map_*`/`establishment_*`); lands in the existing `<prefix> — Factions` folder; drift policy holds (dm-assistant-wins, idempotent on `{slug,campaign_id,kind:"faction-journal"}`).
  - `buildJournalData` gains a faction metadata header — region badge + member/allied-faction/holding cross-links (`related_npcs`/`related_factions`/`related_locations` passthrough, same approach as location). DM/public page split is server-decided via `_FACTION_DM_SECTION_HEADINGS` (#293) — no bridge-side heading allowlist.
  - The **Journal-tab scoped picker** (#505) now offers **Faction** alongside Shop + Location.

### ⚠️ Compatibility — breaking for older dm-assistant

- **`min-api-contract-version` bumped `0.5.0` → `0.6.0`.** The `/foundry/faction/{slug}` endpoint ships in dm-assistant **v0.32.0**. Unlike the v0.9.0 spellcasting work (which degrades gracefully), faction import has **no fallback** — it requires the endpoint. Against an older dm-assistant the status indicator goes red and import is disabled until the operator upgrades. Upgrade dm-assistant to ≥ v0.32.0 before installing this bridge release.

### Internal

- `JournalKind` + `FoundryJournalResponse` widened to include faction; `FlagKind` gains `"faction-journal"`; `flagKindFor` accepts `"faction"`. 11 new tests (fetchFaction/listFactions, faction journal bundle + metadata, faction in the Journal scope). 275/275 pass; typecheck + lint clean.


## [0.9.0] — 2026-05-16

### Added

- **Spellcaster spellcasting ability + caster level** (dm-assistant#503, bridge half). The dnd5e stat-block translator now maps `stats.spellcasting` (contract 0.5.1+) onto the Actor: `stats.spellcasting.ability` → `system.attributes.spellcasting` (dnd5e v5 NPC spellcasting ability key) and `stats.spellcasting.level` → `system.details.spellLevel` (NPC Spellcaster Level). Spell save DC / attack bonus / slot scaling follow from those on the dnd5e sheet. Completes #503 (the dm-a half shipped in dm-assistant v0.31.0).
  - Defensive `_fillSpellcasting`: a missing block, unknown ability, half state (ability without level or vice-versa), or non-positive level all collapse to the non-caster sentinel (`""` / `0`) — dnd5e's own "no spellcasting" state, safe to write for everyone. Fractional levels floor.

### Compatibility

- **`min-api-contract-version` stays `0.5.0`** — intentionally. The translation degrades cleanly: against dm-assistant < v0.31.0 (contract 0.5.0, no `spellcasting` field) every actor is treated as a non-caster, exactly the pre-0.9.0 behaviour. Full spellcasting requires dm-assistant **≥ v0.31.0** (contract 0.5.1), but older deployments are not red-chipped for this additive feature.

### Internal

- `StatsFromPayload` gains optional `spellcasting`; `DnD5eSystemFields` gains `attributes.spellcasting` + `details.spellLevel`. 6 new tests (mapping, non-caster default, case-normalisation, unknown-ability rejection, half-state collapse, fractional/negative level). 264/264 pass; typecheck + lint clean.


## [0.8.0] — 2026-05-16

### Added

- **Objects are first-class Foundry Items + standalone import** (dm-assistant#504). A registered dm-a Objects-Library object now becomes a real world `Item` document (Items sidebar tab), not just an item embedded on a wielding NPC.
  - New **`listObjects()`** client (`/object-generate/saved`) + `SavedObjectSummary` type, and **`importObject` / `persistObjectWorldItem`** — fetch `/foundry/object/{slug}`, build the Item via the shared builder, create-or-update a world `Item` in the `<prefix> — Items` folder. Drift policy: dm-assistant wins; idempotent on `{slug, campaign_id, kind:"object-item"}` — one world doc per (object, campaign) however many NPCs reference it.
  - The object→Item construction was **factored out of the resolver** (`translators/dnd5e/objectItem.ts`) so the embedded-resolution path and the standalone importer produce byte-identical data.
  - An NPC that wields a registered object now gets the object **embedded on the Actor** (mechanics, unchanged from v0.7.0) **and** the browsable world `Item` refreshed alongside it. Best-effort: a world-copy failure logs and never loses the embedded item or fails the import.
- **Scoped per-sidebar-tab import picker** (dm-assistant#505). The single Actors-tab-only "Import from dm-assistant" button is replaced by a scoped button on each relevant Foundry sidebar directory:
  - **Actors** → NPC / Creature
  - **Items** → Object
  - **Journal** → Shop / Location
  - One shared picker component parameterised by scope; the kind toggle, lists and dispatch all key off it. A pick outside the active scope is rejected (defence-in-depth). Lore / Faction Journal kinds are deferred (they need new `/foundry/lore|faction` endpoint families — tracked in #505).

### Compatibility

- **No API contract change.** `min-api-contract-version` stays `0.5.0`. #504/#505 use only endpoints that already shipped: `/foundry/object/{slug}` (contract 0.5.0, bridge v0.7.0) and the pre-existing `/object-generate/saved`. Requires dm-assistant ≥ v0.30.0 (unchanged from v0.7.0).

### Internal

- `FlagKind` gains `"object-item"`; `DnD5eItemData` flags gain optional `campaign_id` / `kind` (set only on standalone world Object Items, for `matchesSlug` identity — embedded items are unaffected). New `createOrUpdateObjectItem` + `ObjectItemImportData` in `foundry/documents.ts`. `resolveItemsAgainstCompendiums` now also refreshes the world Item for object-resolved stubs.
- 17 new tests (importObject lifecycle/idempotency/coercion/image/error, listObjects, scoped picker body + scope-gated pick, resolver world-copy). 258/258 pass; typecheck + lint clean.


## [0.7.0] — 2026-05-15

### Added

- **Objects-Library round-trip** (dm-assistant#502 v2a) — the deterministic homebrew path of item resolution. When an imported actions item carries `object_slug` (set server-side by dm-a when the item name matched a registered campaign object), the bridge fetches `GET /foundry/object/{slug}` and builds the Item from the **DM-authored object**: its real campaign name, the DM's authored lore (rendered to HTML), and its image — instead of an LLM stub or a same-named compendium item.
  - **Resolution precedence is now**: `object_slug` (dm-a Objects Library, authoritative — dm-a *owns* this data) → `compendium_source` / name-search (#32, the SRD/DDB path) → LLM stub. The object path wins because the DM deliberately authored that object; SRD gear still resolves via name-search, invented one-off items still stub.
  - **Narrative-only in v2a.** The resolved object Item carries no structured dnd5e mechanics (no damage/attack) — exactly like the v0.5.2 spell stubs; the GM or a compendium refines mechanics. Full-mechanics objects (a stats sidecar) are v2b, spec'd in dm-assistant#502 and deferred.
  - New `fetchObject()` API client + `joinApiPath()` helper (de-dupes the `/api` segment for absolute object-image URLs). Object resolution is skipped entirely when no dm-a connection context is available, and any fetch failure falls through to the compendium path then the stub — the import never fails on it.
  - No browsable world-Items-folder copy for object-resolved items (that's compendium-only — there's no compendium document to copy).

### ⚠️ Compatibility — breaking for older dm-assistant

- **`min-api-contract-version` bumped `0.4.0` → `0.5.0`.** The `/foundry/object/{slug}` endpoint and the populated `object_slug` field ship in dm-assistant **v0.30.0**. Against an older dm-assistant the status indicator goes red and import is disabled until the operator upgrades — the standard probe behaviour. Upgrade dm-assistant to ≥ v0.30.0 before installing this bridge release.

### Internal

- `resolveItemsAgainstCompendiums()` takes an optional `ObjectResolveContext` ({baseUrl, apiKey, timeoutMs, campaignId}); `ResolvedItem` gained an optional `libraryCopy` (compendium path only). `DnD5eItemData` flags gained `object_slug` (passed through from the payload) and `resolved_from` now also carries the namespaced `dm-assistant:object/<slug>` provenance string (never a Foundry UUID; never fed to `fromUuid`).
- 16 new tests (9 resolver object-path, 4 `fetchObject`, 3 `joinApiPath`). 241/241 pass.


## [0.6.1] — 2026-05-15

### Fixed

- **Compendium-resolved items used the deprecated `flags.core.sourceId`** for provenance. Foundry deprecated it in v12 (removed in v14; under v13 every read logs a compatibility error — caught immediately in the v0.6.0 Pi smoke as console spam). v0.6.1 writes `_stats.compendiumSource` instead (the v12+ correct slot; the bridge targets v13 so this is forward-safe through v14). Applies to both the actor-embedded resolved item and the `<prefix> — Items` library copy.
- **Deprecated `core.sourceId` is now stripped off compendium items that carried it.** DDB Importer packs stamp `flags.core.sourceId` on their documents; without stripping, resolved items would re-introduce the deprecation on every import. Sibling `core.*` flags + non-core flag scopes are preserved untouched.

### Internal

- New `stripDeprecatedCoreSourceId()` helper. `_stats.compendiumSource` attached via the same post-construction cast pattern as `effects` (neither is on the `DnD5eItemData` type — they're Foundry-managed extras).
- 1 new test pins the strip-and-relocate behaviour; the exact-match test now asserts `_stats.compendiumSource` + absence of `flags.core`. 225/225 pass.

### Compatibility

- No API contract change; `min-api-contract-version` stays `0.4.0`. Pure provenance-slot fix — no behaviour change to matching, drift, or the library copy.


## [0.6.0] — 2026-05-15

### Added

- **Compendium-source resolution** (#32). Imported items can now be replaced with fully-statted compendium documents instead of LLM stubs. When an imported weapon / spell / equipment / consumable / tool / loot name matches an item in a configured compendium (the dnd5e SRD, a DDB Importer pack, homebrew, …), the bridge swaps the stub for the real compendium document — full mechanics, art, rules text.
  - **New setting `Item compendiums to resolve against`** (`itemCompendiums`). Empty (default) = OFF: items stay v0.5.2 stubs, no behaviour change for existing worlds. `auto` = search every Item-type compendium. Or a comma-separated list of pack ids (`dnd5e.items, world.homebrew`). Unknown pack ids are logged + skipped, never fatal.
  - **Resolution order**: an explicit `flags.dm-assistant-bridge.compendium_source` (the dm-assistant#485 reserved field, populated by #481 v2) wins via `fromUuid`; otherwise an **exact, normalised name match** (case / whitespace / quotes) against the configured packs. Exact-only at v1 — never resolves "Dagger" → "Dagger +1" (fuzzy is a documented follow-up).
  - **Library copy**: matched compendium items are also copied (idempotently, keyed on the compendium UUID) into a browsable world `<prefix> — Items` folder. Best-effort — a copy failure is logged and never blocks the actor import.
  - **Drift policy preserved**: resolved items keep the `source: "dm-assistant"` flag, so re-import drop-and-replace still cleans bridge items without touching user-authored ones. Native `flags.core.sourceId` records the compendium provenance so the dnd5e sheet shows "from compendium X".
  - **Type guard**: a compendium doc whose type isn't a bridge item type (e.g. a "class" / "background" name collision) is rejected — the stub is kept rather than embedding a junk document.

### Why

Surfaced during the v0.5.0/v0.5.2 Pi smoke — the operator runs DDB Importer and wants real SRD/DDB items + spells on imported actors, not the thin LLM stubs. This upgrades the v0.5.2 spell/item stubs into mechanically-complete documents when a compendium match exists.

### Internal

- New `src/foundry/compendiumResolve.ts` — Foundry-runtime post-pass between the pure translator and persistence (the translator stays pure data; `importActor` runs the resolver before `createOrUpdateActor`). Never throws — a miss or error degrades to the v0.5.2 stub.
- New `resolveItemsFolderId()` in `foundry/folders.ts` (proper public helper; `<prefix> — Items`, type `Item`).
- `DnD5eItemData` bridge-flag block gains `origin_name` (the LLM's pre-decoration name — the resolver matches on this, not the `(actor)`-suffixed display name), `compendium_source` passthrough, and `resolved_from` provenance.
- 13 new tests (resolver match / no-match / precedence / fallback / type-guard / idempotent library copy / never-throws / name normalisation). 224/224 total pass.

### Compatibility

- **No API contract change.** `min-api-contract-version` stays `0.4.0`.
- **Opt-in.** Existing worlds see no change until the operator sets `itemCompendiums`.


## [0.5.2] — 2026-05-15

### Fixed

- **Per-type `Item.system` fields for non-weapon items.** v0.5.0 only populated weapon-specific `system` slots; spell / feat / equipment / consumable / tool / loot items were created with description + activation + uses only. dnd5e v5.x renders those as blank or broken rows without their type-specific slots. v0.5.2 adds minimal-but-valid shapes per type:
  - **spell** — `level` (defaults to `0`/cantrip — the dnd5e Spells tab groups by level and breaks without it; the actions schema doesn't emit spell level yet), `school`, `properties`, `materials`, `preparation`, `target`, `range`.
  - **feat** — `type.value: "monster"` (matches what the dnd5e system migration assigns NPC-attached feats; confirmed via the Elowen Tristane reference export), `properties`, `requirements`, `prerequisites`.
  - **equipment** — physical-item common slots (`quantity`, `weight`, `price`, `rarity`, `identified`) + `armor` + `equipped`.
  - **consumable** / **tool** / **loot** — physical-item common slots + their per-type `type` / `ability` / `proficient` slots.

### Why

Surfaced during the v0.5.0 Pi smoke. The companion dm-assistant v0.29.3 fix makes the LLM emit per-spell `type: "spell"` entries (previously a spellcaster's whole list collapsed into one feat); without this v0.5.2 shape fix, those spell items would land on the actor as unrenderable stubs. The two releases ship together.

### Notes

- Spell stubs are intentionally minimal (level-0 cantrip default, empty school). Full spell mechanics come from **#32** (compendium-source resolution — match the spell name against an installed SRD / DDB compendium and replace the stub with the real entry). Until #32 ships, the GM refines spell level/school, or drag-drops the spell from a compendium.
- No API contract change; `min-api-contract-version` stays at `0.4.0`.
- 7 new translator tests pin the per-type shapes. 213/213 total tests pass.


## [0.5.1] — 2026-05-14

### Fixed

- **Activity `_id` length for weapon items** (#30). The synthesised `AttackActivity`
  was assigned the hardcoded key `dmaImport0001` (13 characters). Foundry dnd5e v5.x
  validates every activity `_id` against `/^[a-zA-Z0-9]{16}$/`; a 13-character id
  fails silently — the activity object is discarded, so imported weapons appeared in
  the actor sheet but their attack-roll buttons did nothing. Fix generates a random
  16-character alphanumeric id at translation time. Also includes a drive-by typecheck
  correction in `tests/documents-items.test.ts` that was blocking CI under the stricter
  compiler settings introduced in v0.5.0.


## [0.5.0] — 2026-05-14

> ⚠ **Breaking for users on dm-assistant < 0.28.0.** `min-api-contract-version`
> bumps `0.3.0 → 0.4.0` because the bridge now consumes the
> `front_matter.actions` field introduced in dm-assistant v0.28.0.
> Older deployments will see the chip go yellow ("outdated"). Upgrade
> the server first.

### Added

- **Embedded Items translator** (bridge#20, closes the **#481** v1 umbrella). When an imported NPC or Creature payload includes a `front_matter.actions.items[]` array (dm-assistant v0.28.0+), the bridge now translates each entry into a Foundry embedded `Item` document on the actor. Weapon items get a synthesised `activities` entry so attack rolls work out of the box; feat / spell / equipment / consumable / tool / loot items land with description + activation + uses + recharge.
- **Naming convention**: weapon + feat items decorated with `${item.name} (${actor.name})` (matches Foundry's compendium-import convention for natural attacks); other item types stay bare.
- **Drop-and-replace drift policy**: on re-import, items flagged with `flags.dm-assistant-bridge.source === "dm-assistant"` are deleted before the new translated set is created. User-authored items (no `dm-assistant` source flag) survive untouched.
- **Ranged-vs-melee heuristic**: actionType defaults to `mwak` (melee weapon attack). Flips to `rwak` only when the item carries a `thr` (thrown) or `amm` (ammunition) property OR the range is ≥ 30ft. Keeps reach weapons (10ft Slam, etc.) correctly classified as melee.

### Changed

- **`min-api-contract-version` 0.3.0 → 0.4.0** (breaking for dm-assistant < v0.28.0). Required for the embedded-items translation; older dm-assistant servers don't emit the `actions` field.
- **`createOrUpdateActor` signature** gains an optional `items: DnD5eItemData[]` parameter (default `[]`). Existing callers continue to work; passing `[]` runs the drop-and-replace cleanup to remove stale bridge-marked items from previous imports.

### Internal

- New `src/translators/dnd5e/items.ts` translator module (~270 LOC). Pure data; tests cover all seven item types, the naming convention, the source-flag stamping, recharge/uses parsing, melee/ranged heuristic, description rendering, and forward-compat field handling.
- New `src/foundry/documents.ts` helper `syncEmbeddedItems` handles the drop-and-replace cycle via Foundry's embedded-document API.
- `ImportBundle` gains an `items: DnD5eItemData[]` field; `buildImportBundle` populates it from `front_matter.actions` when the payload includes a valid dnd5e actions sidecar.
- 11 new translator tests + 6 new persist-side tests + 5 new bundle-integration tests. Total: 205/205 pass.

### Forward-compat

- `object_slug` and `compendium_source` fields on individual items are reserved (dm-assistant #481 v2 / phase 2). v0.5.0 ignores both; future bridge releases will resolve them against the Objects Library + compendiums.
- `activities` synthesis is the minimal attack-shape only. Full dnd5e v5.x `activities` keyed-dict translation (multiple activities per item, save mechanics, healing, etc.) lands in a phase-2 ticket if needed.


## [0.4.1] — 2026-05-14

### Added

- **Campaign picker dropdown** (#12). The Settings panel's `Campaign ID` field is now sourced from dm-assistant's `GET /campaigns` endpoint — pick from known-good values instead of typing a slug. Surfaced as a `<select>` populated on settings-panel render, with a refresh button for after-the-fact changes. Sorted alphabetically by name; each option shows `<id> — <name> (<game_system>)`. Pre-selects the currently-saved campaign id; a stale id (campaign was deleted on the server side) shows as a distinct `<id> — (not in server list)` option so the operator can re-pick.
- **Free-text fallback** when `/campaigns` is unreachable (CORS / wrong URL / server down / 5xx). The original text input stays in place with the existing trim-on-read defence, plus an inline hint explaining the fallback in operator-friendly copy.
- **`listCampaigns()`** in the API client. NOT a `/foundry/*` route — never API-key gated, so the dropdown probes even from an unconfigured bridge.

### Why this matters

The free-text input caused two trippable bugs during v0.1.0 smoke: accidental leading whitespace (now also defended in the dropdown), and confusing the Kanka campaign id with the dm-assistant slug. Both are eliminated when the operator picks from a list.

### Internal

- 12 new tests pin the picker UI: dropdown render, sort, current-id preselection, stale-id surfacing, mirror-back-to-input, fallback paths (network / HTTP / empty / no-baseUrl / no-input).
- 5 new tests in `api-client.test.ts` for `listCampaigns` (happy path, no-api-key, shape error, HTTP error, config error).

## [0.4.0] — 2026-05-13

> ⚠ **Breaking for users on dm-assistant < 0.25.0.** `min-api-contract-version`
> bumps `0.2.0 → 0.3.0` because the bridge now calls the shop + location
> endpoints introduced in that contract version. Older dm-assistant
> deployments will see the chip go yellow ("outdated"). dm-assistant v0.25.0
> ships with the matching contract — upgrade the server first.

### Added

- **Shop import flow** (#25). Pulls a saved shop from
  dm-assistant's `GET /foundry/shop/{slug}` (introduced in
  dm-assistant v0.25.0 / contract 0.3.0) and writes a Foundry
  `JournalEntry` with one page per dm-assistant section. Public
  sections (`Shop Name & Type`, `Inventory`, `Special & Rare
  Items`, etc.) live on public-ownership pages; DM-only sections
  (`Shop's Secret`, `Proprietor: Motivation & Secret`, etc.) live
  on GM-locked pages.
- **Location import flow** (#26). Same orchestrator as shop — pulls
  from `GET /foundry/location/{slug}` and writes a `JournalEntry`.
  DM-section routing via the location's heading allowlist (`Secrets
  & Hidden Features`, `Adventure Hooks`).
- **Picker kind toggle gains Shop + Location radios.** Same dialog
  as v0.3.x — pick a kind, filter by name, pick an entry, import.
  All four lists (NPCs, Creatures, Shops, Locations) fetch
  concurrently when the picker opens.
- **Folder placement for shops + locations.** `DM Assistant —
  Shops` (Foundry `JournalEntry` folder) and `DM Assistant —
  Locations` (also `JournalEntry`). The folder labels were
  pre-wired in v0.3.1's `KIND_TO_LABEL`; this release activates
  them via the new `resolveJournalFolderId()` helper.
- **Per-kind drift identity.** Bridge flags carry
  `kind: "shop-journal"` / `"location-journal"` so a shop journal
  doesn't collide with a location journal sharing the same slug.
- **`fetchShop` + `listShops` + `fetchLocation` + `listLocations`**
  API client functions. `fetchShop` consumes `/foundry/shop/{slug}`;
  `listShops` consumes `/shop-generate/saved`. Symmetric for
  locations.

- **Targeted API-key error hints in the status chip / Test Connection
  panel** (#28). When dm-assistant returns a 401 with the structured
  `detail.error` discriminant from dm-assistant#489 (contract
  0.3.0+), the bridge surfaces:
  - `missing_api_key` → "API key required" with module-settings
    guidance
  - `invalid_api_key` → "API key mismatch" calling out typo /
    rotation / whitespace-in-paste as common causes
  Older dm-assistant deployments without the structured 401 fall
  back to the generic "Server demanded authentication" copy from
  v0.3.x — no regression.

### Changed

- **`min-api-contract-version` bumped from 0.2.0 to 0.3.0** (#25 /
  #26 — breaking for dm-assistant deployments older than 0.25.0).
  Required for the shop + location endpoints. Older dm-assistant
  servers don't expose those routes.
- **`ApiError` carries optional `authError` + `authHint` fields.**
  Populated automatically by the API client when a 401 response
  body has a `detail.error` / `detail.hint` discriminant.

### Internal

- **Unified `importJournal` orchestrator** at
  `src/import/importJournal.ts` covering shop + location with a
  per-kind branch on `payload.kind`. Same lifecycle as
  `importActor` (fetch → build → upload image → resolve folder →
  create-or-update). Saves ~50% of the duplication two separate
  orchestrators would have introduced.
- **Unified `buildJournalBundle` translator** at
  `src/translators/common/buildJournalData.ts`. Pure data — no
  Foundry runtime calls. Per-kind metadata rendering: shop
  surfaces `shop_type` + `region` + proprietor cross-link;
  location surfaces `region` + `area` + related_* cross-links.
- **`FlagKind` widened** to cover `shop-journal` +
  `location-journal`. `flagKindFor()` now accepts the wider
  `entityKind` + `role` pair without changing the actor-side
  call sites.

### Tests

12 new cases in `tests/buildJournalData.test.ts` covering shop +
location page ordering, metadata-header rendering, proprietor +
related cross-link emission with @UUID placeholder + slug-hint
comments, HTML escaping defence, flag-kind stamping, null-image
fallback. 3 new cases in `tests/error-hints.test.ts` for the
auth-discriminant branches (missing_api_key / invalid_api_key /
unknown forward-compat). 153 tests pass total.

## [0.3.1] — 2026-05-13

### Added

- **Kind-aware folder organization for imported documents** (#24). Imported
  actors and journals now land in per-kind sub-folders rather than the root of
  the Foundry sidebar. NPCs go in `DM Assistant — NPCs`, Creatures in
  `DM Assistant — Creatures`, and their companion DM-notes journals in
  sibling folders (`DM Assistant — NPC DM Notes` / `DM Assistant — Creature
  DM Notes`). Folder names are derived from a new **Import folder prefix**
  setting; folders are created on first import (idempotent) and re-found on
  re-import. Forward-compat labels for `Shops` / `Locations` / `Factions` ship
  in the helper now so the shop + location import flows (#25, #26) can land
  without touching folder code. Re-imports move existing actors/journals into
  the kind folder if they aren't already there.

### Changed

- **Settings rename**: replaced the unused `actorFolder` + `journalFolder`
  free-text inputs with a single `folderPrefix` setting (default
  `DM Assistant`). Existing values on those old settings are silently
  ignored — the new design supersedes them. The old settings did nothing in
  v0.3.0 and earlier (dead UI), so no operational migration is required
  beyond setting the new prefix if you want something other than `DM Assistant`.

### Migration

Pre-existing actors / journals imported by v0.3.0 or earlier stay where they
are (at the root). New imports go into the kind folders. To clean up, drag
existing imports into the new folders manually — Foundry preserves the
bridge's drift-tracking flags on move, so subsequent re-imports continue to
find and update them.

## [0.3.0] — 2026-05-12

> ⚠ **Breaking for users on dm-assistant < 0.24.0.** `min-api-contract-version`
> bumps `0.1.0 → 0.2.0` because the bridge now calls the unified
> `/foundry/actor/{kind}/{slug}` endpoint introduced in that contract.
> Older dm-assistant deployments will see the chip go yellow ("outdated").

### Added

- **Creature import flow** (#19). Bestiary entries (`creature_<slug>.md`
  in dm-assistant) can now be pulled into Foundry as Actors (NPC type,
  matching dnd5e's schema for monsters). Mirrors the NPC import path
  end-to-end: biography + portrait, structured stats via the existing
  D&D 5e translator (creatures inherit the #10 path unchanged because
  the payload shape is identical), drift-overwrite on re-import.
- **Kind toggle in the import picker.** Single picker dialog now has
  NPC / Creature radios at the top; selection drives the orchestrator.
  Both lists fetch concurrently when the picker opens; if one endpoint
  fails the other still renders.
- **`fetchActor`** API client function for the unified
  `/foundry/actor/{kind}/{slug}` endpoint (dm-assistant API contract 0.2.0+).
- **`listCreatures`** API client function for `/creature-generate/saved`.

### Changed

- **Status chip label now shows the bridge module version** instead of the
  API contract version (#18). The chip reads `DM Assistant Bridge v0.3.0`
  when connected — matching what the DM sees in Foundry's module list. The
  tooltip surfaces all three version sources explicitly: bridge module,
  dm-assistant package, API contract. Resolves the "what does `(v0.1.0)`
  mean?" confusion from the v0.22.x patch-storm smoke. Internal: the
  `StatusPayload.version` field was replaced with a richer
  `StatusPayload.versions` object (`{ bridge?, dmAssistant?, apiContract? }`).
  Version is injected at build time via Vite `define` (sidesteps Foundry
  v13's `game.modules.get(id).version` getter, which was returning "0.0.0"
  in some worlds where the manifest hadn't fully reconciled).
- **Drift identity now includes the entity kind.** Imported documents
  carry `flags.dm-assistant-bridge.kind` of `npc-actor` / `npc-dm-notes` /
  `creature-actor` / `creature-dm-notes`. An NPC and a Creature with the
  same slug don't collide on re-import.
- **`min-api-contract-version` bumped from 0.1.0 to 0.2.0** (#19, breaking
  for users on dm-assistant deployments older than 0.24.0). Required for
  the unified actor endpoint; old dm-assistant deployments keep the
  legacy `/foundry/npc/{slug}` route working through the 0.2.x line via
  a deprecation shim, but the bridge no longer calls it.
- **`importNpc.ts` renamed to `importActor.ts`** and parameterized by
  `kind`. The `importNpc` function survives as a thin back-compat shim
  for console macros / external callers.
- **Bridge calls `/foundry/actor/{kind}/{slug}`** for all actor imports
  (was `/foundry/npc/{slug}`).

## [0.2.0] — 2026-05-12

First-class structured NPC import for D&D 5e + modernised picker dialog.

### Added

- **D&D 5e stat-block translator** (#10). Consumes the structured
  `stats:` data dm-assistant v0.22.x emits in the `/foundry/npc/{slug}`
  response (sidecar YAML merged into `front_matter.stats`) and populates
  the imported actor's `system.attributes.ac.{flat,calc}`,
  `system.attributes.hp.{value,max,formula}`, `system.attributes.movement.*`,
  `system.attributes.senses.ranges.*`, `system.abilities.{str,...}.value`,
  `system.details.{cr,alignment,type.*}`, `system.traits.size`,
  `system.traits.languages.{value,custom}` (with automatic standard /
  invented language splitting), and `system.traits.{di,dr,dv,ci}.value`.
  Verified against the dnd5e v5.x actor schema (Solyrian Keeper export).
  CR normalisation handles fractional CRs ("1/4" → 0.25 etc.). Unknown
  rulesets log a warning + fall back to biography-only — no crashes.
- **`buildActorData` integration**: when `payload.front_matter.stats.ruleset
  === "dnd5e"`, the dnd5e fields merge into `actor.system` alongside the
  biography. Legacy markdown without `stats:` still imports
  biography-only (unchanged).

### Changed

- **Picker dialog ports from v1 `Dialog` → `foundry.applications.api.DialogV2`** (#11).
  Resolved via the same v13 namespace pattern used for `KeyboardManager` /
  `FilePicker`. Clears the last remaining
  "V1 Application framework is deprecated" warning from v0.1.0 smoke.
  Button shape changes to an array; icons take class strings;
  callback receives `(event, button, dialog)` with `dialog.element` as
  the raw HTMLElement. `unwrapHtml` helper retained for defence-in-depth.

### Dependencies

No `min-api-contract-version` bump — still `0.1.0`. The structured
`stats:` data ships under the same contract version (it's a payload-shape
addition, not a removal or rename). Older dm-assistant deployments that
don't emit `stats:` still produce valid imports (biography-only).

### Tests

- 29 new cases in `tests/dnd5e-statsBlock.test.ts` covering CR
  normalisation, language splitting, full + minimum payloads, and the
  ruleset guard.
- 3 new cases in `tests/buildActorData.test.ts` covering the dnd5e
  merge, the pf2e fallback, and legacy markdown.

114 tests pass total.

## [0.1.1] — 2026-05-11

### Changed

- **status indicator:** Mount the connection status chip as a list item inside
  `#players-active .players-list` instead of as a footer `<div>` appended to
  the outer `#players` aside. This keeps the chip visually integrated with the
  Players Online panel, matching the layout pattern used by ItemPiles. (#16)

## [0.1.0] — 2026-05-11

First releasable build. Ships the v1 MVP of the Foundry-integration
epic ([`kajecode/dm-assistant#450`](https://github.com/kajecode/dm-assistant/issues/450)):
a working "Import NPC from dm-assistant" flow inside Foundry v13.

**Minimum dm-assistant API contract version:** `0.1.0`. The bridge
probes `/foundry/health` on startup and surfaces a red status when
the running dm-assistant is older.

### Added — Module bootstrap (#3)

- TypeScript + Vite + Vitest + ESLint flat-config toolchain.
- Foundry v13 module manifest. CI runs lint + typecheck + test + build
  on every PR.
- Six world-scoped settings: dm-assistant base URL, API key, campaign
  ID, "use Campaign Codex when available", default actor folder,
  default journal folder.
- Bottom-right **connection status chip** mounted as a footer in the
  Foundry Players Online panel. Five states (unknown / probing /
  connected / unreachable / outdated) with coloured-dot indicator and
  detail tooltip.
- **Test Connection button** in the settings panel — runs the same
  health probe as the indicator and reports the result inline. Smart
  error categorisation: distinguishes CORS / network / HTTP /
  timeout / shape / config failures with state-specific guidance, and
  inlines the current Foundry origin when CORS is the likely cause
  so operators can copy-paste it into dm-assistant's
  `ALLOWED_ORIGINS` env var.
- Module API surface — `game.modules.get("dm-assistant-bridge").api`
  exposes `openImportPicker()` + `runProbe()` for macros and console
  use.

### Added — NPC import (#9)

- **Import picker** dialog (filterable list of NPCs from the
  configured campaign).
- **Sidebar button** on the Actor Directory header: *Import from
  dm-assistant*.
- **Keybind** — `Ctrl+Shift+D` opens the picker.
- **Image upload** — portrait + thumbnail bytes fetched from
  dm-assistant, uploaded via `FilePicker` into
  `Data/<prefix>/<campaign>/npc/<slug>.png` (prefix configurable).
- **Actor creation** — Foundry Actor of type `npc` with:
  - H1 → `name`
  - public sections concatenated into `system.details.biography.value` +
    `.public` (HTML-rendered from markdown with `<>` / `&` pre-escaped
    so any literal HTML from the generator renders as text)
  - race + occupation prose lead paragraph as the v1 fallback for
    structured fields deferred to S9
  - sensible NPC token defaults (`disposition: 0`,
    `actorLink: false`, `displayName: 0`, `bar1: attributes.hp`)
  - GM-default ownership
  - drift-tracking flags (`slug`, `campaign_id`, `source_path`,
    `modified_at`, `api_contract_version`) so re-import finds and
    overwrites the existing actor
- **DM-notes journal** — companion `JournalEntry` named
  `<NPC name> — DM Notes`, ownership locked to GM-only, one
  `JournalEntryPage` per DM-only section in the response.
- **Drift policy** — re-import overwrites the actor + replaces the
  journal's pages collection (via `deleteEmbeddedDocuments` +
  `createEmbeddedDocuments` — `update()` alone duplicates pages).
- **Foundry v13 deprecation hardening** — `KeyboardManager` and
  `FilePicker` resolved via their v13 namespaces
  (`foundry.helpers.interaction.KeyboardManager`,
  `foundry.applications.apps.FilePicker.implementation`) so console
  noise is minimal.

### Added — Settings

- `Foundry Data/ upload prefix` setting (default `dm-assistant`) —
  controls where portraits land under `Data/`.

### Documentation

- README updates: explicit Foundry v13 target, manual install /
  symlink instructions, **Campaign Codex v1 gap** callout, configuration
  table including all seven settings.
- Settings hint on dm-assistant's CORS section (via dm-assistant
  #464) explicitly mentions the bridge's CORS requirement.

### Known v1 gaps + follow-ups

- **Stat blocks** — actors import with default ability scores / AC / HP.
  Structured stat translation lands in S9
  ([`#10`](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/10)) once
  dm-assistant emits structured `stats:` front-matter
  ([`kajecode/dm-assistant#466`](https://github.com/kajecode/dm-assistant/issues/466)).
- **Special abilities / features as Items** — actor's `items[]` is
  empty in v0.1.0; weapons, traits, spells stay as biography prose
  for now. SPIKE: [`#14`](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/14).
- **Campaign Codex actor integration** — the "Use Campaign Codex
  when available" setting is a no-op for NPCs in v0.1.0. SPIKE:
  [`#13`](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/13).
- **Campaign picker** — Campaign ID is a free-text field. Dropdown
  sourced from `/campaigns` lands in
  [`#12`](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/12).
- **`V1 Application framework` deprecation** — the picker uses v1
  `Dialog`. Port to `DialogV2` tracked in
  [`#11`](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/11).

### Build artefact

`dist/module.zip` is produced by `pnpm package` and ships flat:
`module.json` (with `esmodules: ["index.js"]`), `index.js`,
`index.js.map`, `languages/en.json`, README, LICENSE, CHANGELOG.
Extracts directly into `Data/modules/dm-assistant-bridge/`.
