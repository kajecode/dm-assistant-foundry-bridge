# Dependencies

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

## Internal Dependencies

```mermaid
flowchart TD
    index[index.ts] --> settings
    index --> ui
    index --> lib
    index --> migrations
    index --> api

    ui --> import_[import]
    ui --> api
    ui --> settings

    import_ --> translators
    import_ --> foundry
    import_ --> api

    foundry --> translators
    foundry --> api
    foundry --> settings
    foundry --> lib

    migrations --> foundry
    migrations --> api

    translators --> lib

    api --> lib

    settings --> lib
```

### `index.ts` depends on `settings`, `ui`, `lib`, `migrations`, `api`
- **Type**: Compile-time (ES module imports).
- **Reason**: Entrypoint wires Foundry hooks to settings registration, UI mounting, and the connection probe;
  exposes `migrations.realignItemFolders` on the module API.

### `ui` depends on `import`, `api`, `settings`
- **Type**: Compile-time.
- **Reason**: Pickers/dialogs call the import orchestrators directly and read settings for `baseUrl`/`campaignId`
  /`apiKey`/`dataPathPrefix` to construct fetch/import options.

### `import` depends on `translators`, `foundry`, `api`
- **Type**: Compile-time.
- **Reason**: Orchestrators are the composition point — fetch (api) → translate (translators) → resolve items +
  persist (foundry).

### `foundry` depends on `translators`, `api`, `settings`, `lib`
- **Type**: Compile-time.
- **Reason**: `documents.ts` needs translator output types (`ActorImportData`, `FlagKind`); `compendiumResolve.ts`
  and `pf2eSrdResolve.ts` call `api/client.fetchObject` for the object-linked resolution tier; `folders.ts` reads
  the `folderPrefix` setting.

### `migrations` depends on `foundry`, `api`
- **Type**: Compile-time.
- **Reason**: `realignItemFolders.ts` re-derives folder placement using the same `foundry/folders.ts` helpers and
  optionally re-fetches objects via `api/client` for richer taxonomy hints.

### `translators` depends on `lib`
- **Type**: Compile-time.
- **Reason**: `lib/markdown.ts` for section-body rendering; `lib/log.ts` for warn-level fallback logging on
  translation failures.

### `api` depends on `lib`
- **Type**: Compile-time.
- **Reason**: `lib/log.ts` for warn-level logging on probe/fetch failures.

**No cycles found.** `translators/dnd5e` and `translators/pf2e` do not import each other, matching the
architectural invariant. `lib` and `settings/keys.ts` are the only true leaf modules (no internal imports).

## External Dependencies

### `marked` (runtime)
- **Version**: ^18.0.3
- **Purpose**: Markdown → HTML rendering for Foundry JournalEntryPage bodies (dm-assistant emits Markdown prose
  in `sections[].body_md`).
- **License**: MIT.

### `fvtt-types` (dev)
- **Version**: ^13.346.0-beta.20250812191140
- **Purpose**: Ambient Foundry v13 type declarations for editor/tsc support during development.
- **License**: MIT.

### Vite / Vitest / TypeScript / ESLint / Prettier toolchain (dev)
- **Versions**: Vite ^6.0.7, Vitest ^2.1.8, @vitest/coverage-v8 ^2.1.8, TypeScript ^5.7.3, typescript-eslint
  ^8.20.0, eslint ^9.18.0, eslint-config-prettier ^10.0.1, prettier ^3.4.2, happy-dom ^16.5.3, globals ^15.14.0,
  @types/node ^22.10.7.
- **Purpose**: Standard build/test/lint pipeline described in `technology-stack.md`.
- **License**: All MIT (standard for this toolchain family; not independently re-verified per-package in this
  pass).

## External Service Dependencies (runtime, not npm packages)

### dm-assistant (HTTP)
- **Relationship**: The bridge is a pure consumer; dm-assistant's `/foundry/*` + `/campaigns` + `*-generate/
  saved` endpoints are the sole data source. No SDK — plain `fetch()`.
- **Coupling risk**: The API contract version (`api_contract_version` in `/foundry/health`) is the bridge's
  explicit compatibility gate (`module.json::flags.dm-assistant-bridge.min-api-contract-version`). This is the
  single most important external dependency in the system and is treated accordingly (health-gated import,
  status-chip surfacing, versioned CHANGELOG entries whenever the minimum is bumped).

### Foundry VTT host application
- **Relationship**: The bridge runs *inside* Foundry's process as a loaded module — not a dependency in the npm
  sense, but the entire runtime environment. `Actor`, `JournalEntry`, `Item`, `Folder`, `FilePicker`,
  `game.*`, `Hooks`, `ui.notifications` are all Foundry globals the code declares locally rather than importing.

### Installed game-system + compendium packs (dnd5e SRD, pf2e SRD, homebrew)
- **Relationship**: Optional, best-effort. `compendiumResolve.ts` and `pf2eSrdResolve.ts` degrade gracefully to
  a stub item when the relevant compendium pack isn't installed — this is tested explicitly (see
  `pf2e-srd-resolve.test.ts`: "PF2e system not installed → packs absent → all items pass through").

### Campaign Codex (cc13)
- **Relationship**: Zero compile-time or runtime code dependency. Integration is entirely via an
  operator-imported Foundry macro (`docs/macros/cc-convert-selected-journals.json`) that calls CC's public API
  directly — the bridge module itself never references `campaignCodexAPI`.
