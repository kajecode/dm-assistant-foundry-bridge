# Code Structure

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

## Build System

- **Type**: pnpm (10.33.0, pinned via `packageManager`) + Vite 6 (library mode, single ES module output) +
  TypeScript 5.7 (strict) + Vitest 2 (happy-dom environment) + ESLint 9 (flat config) + Prettier 3.
- **Configuration**:
  - `package.json` — scripts: `dev` (`vite build --watch`), `build`, `package` (`build` + zip script),
    `test`/`test:watch`, `lint`/`lint:fix`, `format`, `typecheck`.
  - `vite.config.ts` — also hosts the Vitest config (`test:` block) and a custom `foundryDistAssets()` plugin
    that, on build, rewrites `module.json`'s `esmodules`/`styles` paths from `dist/`-relative to flat (so the
    shipped `dist/` is a drop-in Foundry module directory) and copies `languages/`, `README.md`, `LICENSE.md`,
    `CHANGELOG.md` into `dist/`. Also injects `__BRIDGE_VERSION__` at build time via Vite's `define` — a
    documented workaround for `game.modules.get(id).version` returning `"0.0.0"` in some v13 worlds.
  - `tsconfig.json` — `strict: true`, `noUncheckedIndexedAccess`, `noImplicitOverride`,
    `noFallthroughCasesInSwitch`, ES2022 target, Bundler module resolution.
  - `eslint.config.mjs` — flat config with `typescript-eslint` + `eslint-config-prettier`.
  - `scripts/package-zip.mjs` — zips `dist/` into `dist/module.zip` for release attachment.
- **No dependency-injection framework, no bundler plugins beyond the one custom Vite plugin.** Runtime dependency
  is a single package: `marked` (markdown → HTML for journal page bodies).

## Key Classes/Modules

```mermaid
graph TD
    index[index.ts] --> settings[settings/]
    index --> ui[ui/]
    ui --> import_[import/]
    import_ --> translators[translators/]
    import_ --> foundry[foundry/]
    import_ --> api[api/]
    foundry --> api
    foundry --> translators
    translators --> lib[lib/]
    api --> lib
    migrations[migrations/] --> foundry
```

Module dependency direction is strictly downward: `index` → `ui`/`settings` → `import` → `translators`/`foundry`
→ `api`/`lib`. No cycles observed. `translators/dnd5e` and `translators/pf2e` do not import each other (verified
by inspection), matching the isolation invariant in `CLAUDE.md`.

### Existing Files Inventory

**`src/index.ts`** (281 lines) — Foundry module entrypoint; `Hooks.on/once` wiring, keybind registration,
version-compat probe (`runProbe`), module API surface exposure.

**`src/api/`**
- `client.ts` (924 lines) — HTTP client: `fetchHealth`, `listCampaigns`, `fetchActor`/`fetchNpc` (deprecated
  shim), `fetchObject`, `fetchShop`/`fetchLocation`/`fetchFaction`/`fetchLore`, six `list*` functions for picker
  population, `fetchImageBytes`, `joinApiPath`, `compareSemver`. Defines `ApiError`/`ApiErrorKind`.
- `types.ts` (314 lines) — DTOs mirroring dm-assistant's Pydantic response models: `FoundryHealthResponse`,
  `FoundryActorResponse`/`FoundryNpcResponse` (alias), `FoundryShopResponse`, `FoundryLocationResponse`,
  `FoundryFactionResponse`, `FoundryLoreResponse` (+ `FoundryJournalResponse` union), `FoundryObjectResponse`,
  and one `Saved*Summary`/`Saved*ListResponse` pair per kind for the picker lists.

**`src/translators/common/`**
- `buildActorData.ts` (442 lines) — `buildImportBundle()`, the ruleset dispatcher; defines `FlagKind`,
  `BridgeFlags`, `ActorImportData`, `JournalImportData`, `ImportBundle`; `flagKindFor()` helper.
- `buildJournalData.ts` (261 lines) — `buildJournalBundle()` for Shop/Location/Faction/Lore via discriminated
  union on `payload.kind`; per-kind metadata-header renderers; `withJournalImage()`.
- `buildBiography.ts`, `buildJournalPages.ts` — biography HTML assembly and journal-page list construction
  (not read in full during this pass; referenced extensively by the above two files).

**`src/translators/dnd5e/`**
- `statsBlock.ts` (253 lines) — `buildDnD5eSystemFields()`, the stats sidecar → dnd5e `system.*` mapper.
- `items.ts` (493 lines) — `buildDnD5eItems()`, `buildItemSystem()` (shared with `objectStats.ts` since v0.17.0),
  `ITEM_SOURCE_MARKER` constant.
- `objectItem.ts` (134 lines) — `buildObjectItemData()`, shared by the standalone Object importer and the
  compendium-resolver's object-linked path.
- `objectStats.ts` (151 lines) — v0.17.0 addition: `buildObjectStatsSystem()` + `isObjectStats()` guard, adapts
  the Object's optional mechanics sidecar (`ObjectStats`) into the actions-translator shape.
- `types.ts` (178 lines) — wire types for `stats:`/`actions:` front-matter (dnd5e) plus the newer
  `ObjectStatsFromPayload` (v2b sidecar).

**`src/translators/pf2e/`**
- `items.ts` (944 lines, largest file in the repo) — `buildPf2eItems()`, `buildPf2eCarriedItems()`; strike/weapon
  pairing, SpellcastingEntry parent synthesis, `_randomFoundryId()` for pre-minted cross-referenced `_id`s.
- `statsBlock.ts` (463 lines) — `buildPf2eSystemFields()`; ability mods, saves, perception, size-code mapping,
  spellcasting summary.
- `types.ts` (218 lines) — mirrors `Pf2eStatsBlock`/`Pf2eStatsActions` Pydantic schemas.

**`src/foundry/`**
- `documents.ts` (291 lines) — `createOrUpdateActor`, `createOrUpdateJournal`, `createOrUpdateObjectItem`,
  `deleteJournalIfExists`, `withImagePaths`, `syncEmbeddedItems` (drop-and-replace), `matchesSlug` (drift
  identity).
- `folders.ts` (364 lines) — `findOrCreateFolder`, per-kind resolvers (`resolveActorFolderId`,
  `resolveDmNotesFolderId`, `resolveJournalFolderId`, `resolveItemsFolderId`, `resolveObjectSubFolderId`),
  `OBJECT_TYPE_TO_FOLDER` taxonomy map, `parentIdOf()` (normalises three different Foundry folder-parent
  shapes — a documented historical bug source, see `code-quality-assessment.md`).
- `compendiumResolve.ts` (541 lines) — `resolveItemsAgainstCompendiums()`; three-tier resolution (object_slug →
  compendium_source → name search), library-folder copy, `normaliseName()`.
- `pf2eSrdResolve.ts` (322 lines) — `resolvePf2eItemsAgainstSrd()`; slug-based SRD pack lookup + merge, with
  spell-specific `location.value` and focus-tradition preservation rules.
- `upload.ts` (96 lines) — `uploadToFoundry()` wrapping `FilePicker.upload` with v13-namespace resolution;
  explicitly **not unit-tested** (smoke-gated only) per its own header comment.

**`src/import/`**
- `importActor.ts` (199 lines) — unified NPC+Creature orchestrator; `importNpc()` back-compat shim.
- `importJournal.ts` (124 lines) — unified Shop/Location/Faction/Lore orchestrator.
- `importObject.ts` (120 lines) — standalone world-Item importer; `persistObjectWorldItem()` shared with the
  compendium resolver's object-linked path.
- `runBulkImport.ts` (263 lines) — sequential bulk orchestrator; `documentExists()` skip-if-exists check;
  `flagKindForBulkPick()` (fixed in v0.15.1 after a discriminant-mismatch bug, see CHANGELOG).

**`src/ui/`**
- `importPicker.ts` (533 lines) — scoped multi-select picker (`SCOPE_ACTORS`/`SCOPE_ITEMS`/`SCOPE_JOURNAL`);
  single-pick legacy fast path vs. bulk flow dispatch.
- `bulkConfirmModal.ts`, `bulkProgressDialog.ts`, `bulkResultsModal.ts` — the three-step bulk dialog stack.
- `statusIndicator.ts` (238 lines) — connection-state chip mounted into Foundry's players panel.
- `campaignPicker.ts` (249 lines) — settings-panel campaign dropdown, backed by `/campaigns`.
- `testConnection.ts` (106 lines) — settings-panel "Test Connection" button.
- `dialogV2.ts` (48 lines) — shared v13-namespace-vs-legacy `DialogV2` resolver.

**`src/settings/`** — `keys.ts` (24 lines, constants), `register.ts` (136 lines, registration + typed getter).

**`src/migrations/realignItemFolders.ts`** (420 lines) — one-shot Item folder-realignment tool exposed via the
module API; batched writes, dry-run mode, duplicate-folder cleanup.

**`src/lib/`** — `log.ts` (14 lines), `markdown.ts` (56 lines, `marked` wrapper), `errorHints.ts` (149 lines,
`ApiError` → operator-facing hint text, CORS-focused).

**`tests/`** — 22 test files, 453 tests, one file per major module (naming mirrors `src/` closely: e.g.
`dnd5e-items.test.ts`, `pf2e-statsBlock.test.ts`, `runBulkImport.test.ts`). No `src/**/*.test.ts` colocated tests
were found despite the Vitest config allowing them — all tests live under `tests/`.

## Design Patterns

### Pure-translator / impure-orchestrator split
- **Location**: `translators/**` (pure) vs. `import/**` + `foundry/**` (impure, Foundry-runtime-calling).
- **Purpose**: Makes the 453-test suite possible without a Foundry test harness — translators are plain data-in/
  data-out functions; orchestrators are thin enough to test via mocked `game`/`Actor`/`JournalEntry` globals.
- **Implementation**: Every translator file's header comment explicitly states "Pure data — no Foundry runtime
  calls" as a design contract, not just an implementation detail.

### Drift-identity via flag triple
- **Location**: `translators/common/buildActorData.ts` (`FlagKind`, `BridgeFlags`) + `foundry/documents.ts`
  (`matchesSlug`).
- **Purpose**: Implements the CLAUDE.md invariant "dm-assistant wins on drift" — re-import overwrites rather than
  merges — using `flags.dm-assistant-bridge.{slug, campaign_id, kind}` as the identity triple, where `kind` is a
  *document-role discriminant* (e.g. `npc-actor` vs `npc-dm-notes`), not the bare entity kind. A real bug
  (bridge#46, fixed v0.15.1) came from a caller comparing against the bare kind instead of this discriminant —
  now guarded by regression tests.

### Drop-and-replace for embedded documents
- **Location**: `foundry/documents.ts` (`syncEmbeddedItems`, the Journal-pages block in `createOrUpdateJournal`).
- **Purpose**: Foundry's `update({items: [...]})` / `update({pages: [...]})` does not replace embedded-document
  collections — it appends, causing duplicates on re-import. Both call sites explicitly delete the prior
  bridge-marked set via `deleteEmbeddedDocuments` before creating the new set. Non-bridge-marked (user-authored)
  items/pages are left untouched by filtering on the bridge's source flag first.

### Tiered item resolution with graceful degradation
- **Location**: `foundry/compendiumResolve.ts` (dnd5e: object_slug → compendium_source → name search → stub),
  `foundry/pf2eSrdResolve.ts` (PF2e: slug match against SRD pack → stub).
- **Purpose**: Upgrade LLM-stub items to fully-statted documents opportunistically without ever blocking an
  import — every resolution tier is wrapped so a failure at any tier falls through to the next, and the final
  fallback (the original stub) always succeeds.

### Ruleset dispatch via string discriminant, not subclassing
- **Location**: `buildActorData.ts::buildSystemFields`/`buildActorItems`, `importActor.ts`'s item-resolution
  branch.
- **Purpose**: Keeps `dnd5e`/`pf2e` isolation (CLAUDE.md invariant #4) without a shared base class or interface
  hierarchy — a plain `if (ruleset === "dnd5e") ... else if (ruleset === "pf2e") ...` at each dispatch point,
  each branch wrapped in try/catch that degrades to biography-only / stub on failure.

## Critical Dependencies

### `marked` (^18.0.3)
- **Version**: 18.0.3 (only runtime dependency in `package.json`).
- **Usage**: `lib/markdown.ts` wraps it to render `body_md` section content into HTML for Journal pages.
- **Purpose**: dm-assistant emits Markdown prose for journal sections; Foundry's JournalEntryPage text format
  expects HTML.

### `fvtt-types` (^13.346.0-beta, devDependency)
- **Version**: Foundry v13 beta type definitions.
- **Usage**: Ambient types for the Foundry global API surface during development; the actual runtime code
  re-declares minimal local interfaces per-file (e.g. `FoundryDocLike`, `FoundryFolderLike`) rather than
  depending on the full `fvtt-types` surface at the call sites — a deliberate narrowing (see
  `code-quality-assessment.md` for the trade-off).

### Vite / Vitest / TypeScript / ESLint toolchain
- **Version**: Vite 6, Vitest 2, TypeScript 5.7, ESLint 9 — all current-generation as of this analysis.
- **Usage**: Build, test, and lint pipeline; `happy-dom` supplies the DOM for UI-layer tests without a real
  browser.
- **Purpose**: Standard modern TS/Vite toolchain; no exotic build requirements beyond the custom
  `foundryDistAssets` Vite plugin described in "Build System" above.
