# System Architecture

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

## System Overview

A single-package Foundry VTT v13/14 module (TypeScript, Vite-bundled to one ES module, ~196 KB unminified). It
is a **thin, one-way HTTP client + Foundry document writer** — no server component, no database, no persisted
state beyond Foundry's own `game.settings` and the documents it creates. All "architecture" here is internal
module layering, not service decomposition; there is exactly one deployable unit.

The design is dominated by one hard external constraint (documented in the project's `CLAUDE.md`): dm-assistant
makes zero outbound calls to Foundry, so every transaction is bridge-initiated pull. A second constraint —
Campaign Codex's conversion API is only callable from inside the Foundry process — is why this integration is a
Foundry module at all rather than a dm-assistant server-side feature.

## Architecture Diagram

```mermaid
flowchart TB
    subgraph Foundry["Foundry VTT process"]
        Index["index.ts\n(Hooks: init/ready/render*)"]
        Settings["settings/\n(register.ts, keys.ts)"]
        UI["ui/\nimportPicker, bulk*, statusIndicator,\ncampaignPicker, testConnection, dialogV2"]
        Import["import/\nimportActor, importJournal,\nimportObject, runBulkImport"]
        Translators["translators/\ncommon/ + dnd5e/ + pf2e/"]
        FoundryLayer["foundry/\ndocuments, folders, upload,\ncompendiumResolve, pf2eSrdResolve"]
        Migrations["migrations/\nrealignItemFolders"]
        Api["api/\nclient.ts, types.ts"]
        Lib["lib/\nlog, markdown, errorHints"]
    end
    DMA[("dm-assistant\n/foundry/*, /campaigns,\n*-generate/saved")]
    FoundryDocs[("Foundry World DB\nActors / Items / JournalEntries / Folders")]
    Compendiums[("Installed Compendiums\ndnd5e SRD / pf2e SRD / homebrew")]

    Index --> Settings
    Index --> UI
    UI --> Import
    Import --> Translators
    Import --> FoundryLayer
    Import --> Api
    FoundryLayer --> Compendiums
    FoundryLayer --> FoundryDocs
    Api --> DMA
    Migrations --> FoundryDocs
    UI --> Api
    Translators --> Lib
    Api --> Lib
    FoundryLayer --> Api
```

## Component Descriptions

### `src/index.ts` — entrypoint
- **Purpose**: Registers Foundry hooks (`init`, `ready`, `renderSettingsConfig`, `renderPlayerList`/`renderPlayers`,
  `renderActorDirectory`/`renderItemDirectory`/`renderJournalDirectory`), wires the keybind, runs the connection
  probe, and exposes `game.modules.get("dm-assistant-bridge").api`.
- **Responsibilities**: Lifecycle wiring only — no business logic. Delegates immediately to `settings/`, `ui/`,
  `api/client.ts`.
- **Dependencies**: settings, api/client, ui/statusIndicator, ui/testConnection, ui/campaignPicker, ui/importPicker,
  migrations/realignItemFolders, lib/errorHints, lib/log.
- **Type**: Application (entrypoint).

### `src/api/` — dm-assistant HTTP client + DTOs
- **Purpose**: The only code in the repo that makes outbound HTTP calls. `client.ts` wraps `fetch` with timeout,
  structured `ApiError` categorisation (network/http/timeout/shape/config), and one function per endpoint.
  `types.ts` mirrors dm-assistant's Pydantic response models — explicitly documented as **not** the source of
  truth (the upstream Python router is).
- **Responsibilities**: URL construction, `/api` path-doubling correction (`joinApiPath`), auth-error parsing for
  structured 401s, light response-shape validation, semver comparison (`compareSemver`) for the health-gate.
- **Dependencies**: none internal (leaf layer other modules depend on).
- **Type**: Client (outbound API DTOs + HTTP wrapper).

### `src/translators/` — pure data transforms
- **Purpose**: Converts dm-assistant JSON payloads into Foundry document-data objects. **Pure functions — no
  Foundry runtime calls, no I/O.** This is deliberate: it's what makes the translator suite unit-testable
  without a Foundry harness (453 tests, all against this layer plus the orchestrators).
- **Structure**:
  - `common/` — ruleset-agnostic actor/journal assembly (`buildActorData.ts` is the dispatcher: it reads
    `front_matter.stats.ruleset` and branches to the dnd5e or pf2e sub-translator; `buildJournalData.ts` handles
    shop/location/faction/lore uniformly via a discriminated union on `payload.kind`).
  - `dnd5e/` — stat-block, items, and object-item/object-stats translators for the D&D 5e system.
  - `pf2e/` — stat-block and items translators (944-line `items.ts` — the largest single file in the repo,
    reflecting PF2e's three-action economy, SpellcastingEntry parent/child linkage, and strike/weapon pairing).
- **Isolation invariant** (from `CLAUDE.md`): `dnd5e/` and `pf2e/` must not import from each other. Confirmed by
  inspection — both import only from `common/` and their own `types.ts`.
- **Dependencies**: `lib/markdown`, `lib/log`; consumed by `import/`.
- **Type**: Model/transform layer.

### `src/foundry/` — Foundry-runtime integration
- **Purpose**: Everything that actually touches the live Foundry world: document create-or-update
  (`documents.ts`), folder find-or-create (`folders.ts`), image upload via `FilePicker` (`upload.ts`), and two
  **post-pass** item resolvers that upgrade translator-produced stubs using compendium data
  (`compendiumResolve.ts` for dnd5e, `pf2eSrdResolve.ts` for PF2e).
- **Responsibilities**: Drift-identity matching (`flags.dm-assistant-bridge.{slug, campaign_id, kind}` triple),
  embedded-document drop-and-replace sync (Items on Actors, Pages on Journals — Foundry's `update()` does not
  replace embedded collections, so this is deliberate, tested logic, not an oversight), taxonomy-driven Item
  sub-folder routing.
- **Dependencies**: `translators/` (for data shapes), `api/client` (compendium resolvers fetch objects), `settings/`.
- **Type**: Foundry-runtime adapter layer.

### `src/import/` — per-kind orchestrators
- **Purpose**: Glue between fetch → translate → resolve-items → persist for each entity kind, plus a bulk
  orchestrator that sequences multiple picks.
- **Files**: `importActor.ts` (NPC + Creature, unified since the `/foundry/actor/{kind}/{slug}` endpoint),
  `importJournal.ts` (Shop/Location/Faction/Lore, unified via `FoundryJournalResponse` union), `importObject.ts`
  (standalone world Item from the Objects Library), `runBulkImport.ts` (sequential, continue-on-error,
  `AbortSignal`-cancellable, optional skip-if-exists).
- **Responsibilities**: The only layer that both calls the API client *and* calls the Foundry persistence layer
  — orchestration, not logic. Errors propagate (no swallowing) so the UI layer can surface them; the exception is
  best-effort side jobs (world-Item library copies, folder pre-creation) which log-and-continue.
- **Dependencies**: `api/client`, `translators/`, `foundry/`.
- **Type**: Orchestration/application-service layer.

### `src/ui/` — Foundry ApplicationV2 dialogs
- **Purpose**: All DOM/dialog code. `importPicker.ts` (533 lines, the largest UI file) is the scoped picker
  mounted per sidebar tab; `bulkConfirmModal` / `bulkProgressDialog` / `bulkResultsModal` form the bulk-import
  dialog stack; `statusIndicator.ts` renders the connection chip inside Foundry's players panel;
  `campaignPicker.ts` and `testConnection.ts` augment the settings panel; `dialogV2.ts` is a 3-line shared
  resolver for Foundry's namespaced-vs-legacy `DialogV2` class.
- **Dependencies**: `import/`, `api/client`, `settings/`.
- **Type**: Presentation layer.

### `src/settings/` — module configuration
- **Purpose**: Registers five world-scoped Foundry settings (`baseUrl`, `apiKey`, `campaignId`, `folderPrefix`,
  `dataPathPrefix`, `itemCompendiums`) and provides a type-safe, auto-trimming getter.
- **Type**: Configuration layer.

### `src/migrations/realignItemFolders.ts`
- **Purpose**: A one-shot, idempotent, dry-run-capable maintenance operation (not a schema migration in the
  traditional sense) that moves bridge-flagged world Items into the current taxonomy folder scheme and cleans
  up duplicate folders left by a prior folder-routing bug. Exposed via the module API for operators to run from
  the console or a macro — no automatic trigger.
- **Type**: Maintenance/operational tooling.

### `src/lib/` — shared utilities
- **Purpose**: `log.ts` (console wrapper with module prefix), `markdown.ts` (thin `marked` wrapper), `errorHints.ts`
  (turns `ApiError` into a human-readable UI hint, including a CORS-specific playbook — the single largest
  source of operator confusion per the code comments).
- **Type**: Utility layer.

## Data Flow

### Single-entity import (representative: NPC)

```mermaid
sequenceDiagram
    actor DM
    participant Picker as importPicker.ts
    participant Orchestrator as importActor.ts
    participant Api as api/client.ts
    participant DMA as dm-assistant
    participant Translator as translators/common+dnd5e
    participant ItemResolve as foundry/compendiumResolve.ts
    participant Docs as foundry/documents.ts
    participant World as Foundry World

    DM->>Picker: select NPC, click Import
    Picker->>Orchestrator: importActor({kind:"npc", slug, ...})
    Orchestrator->>Api: fetchActor(kind, slug, campaignId)
    Api->>DMA: GET /foundry/actor/npc/{slug}
    DMA-->>Api: FoundryActorResponse
    Api-->>Orchestrator: payload
    Orchestrator->>Translator: buildImportBundle(payload)
    Translator-->>Orchestrator: {actor, journal, items, ruleset}
    Orchestrator->>Api: fetchImageBytes(portrait_url)
    Api->>DMA: GET portrait
    DMA-->>Orchestrator: image Blob
    Orchestrator->>World: FilePicker.upload (via foundry/upload.ts)
    Orchestrator->>ItemResolve: resolveItemsAgainstCompendiums(items)
    ItemResolve->>DMA: GET /foundry/object/{slug} (if object_slug present)
    ItemResolve-->>Orchestrator: resolved items
    Orchestrator->>Docs: createOrUpdateActor(actor, items)
    Docs->>World: Actor.create / update + syncEmbeddedItems
    Orchestrator->>Docs: createOrUpdateJournal(journal) [if dm_sections]
    Docs->>World: JournalEntry.create / update
    Orchestrator-->>Picker: ImportActorResult
    Picker-->>DM: ui.notifications.info(outcome)
```

### Text alternative
```
DM picks NPC -> importPicker -> importActor orchestrator
  -> api/client.fetchActor -> dm-assistant GET /foundry/actor/npc/{slug}
  -> translators.buildImportBundle (pure) -> {actor, journal, items, ruleset}
  -> fetchImageBytes + FilePicker.upload (portrait/thumb)
  -> compendiumResolve/pf2eSrdResolve post-pass on items
  -> foundry/documents.createOrUpdateActor (+ embedded Items sync)
  -> foundry/documents.createOrUpdateJournal (if DM notes exist)
  -> notification back to DM
```

## Integration Points

- **External APIs**: dm-assistant `/foundry/health`, `/foundry/actor/{kind}/{slug}`, `/foundry/shop|location|
  faction|lore/{slug}`, `/foundry/object/{slug}`, `/campaigns`, and six `*-generate/saved` list endpoints. All
  requests carry `?role=dm`; an optional `X-API-Key` header is sent when configured. No endpoint is called by
  dm-assistant into Foundry (one-way pull, enforced by convention/docs, not by code — there is no listener).
- **Databases**: None owned by the bridge. Foundry's own world database (via its Document API) is the only
  persistent store the bridge writes to.
- **Third-party Services**: Campaign Codex (`xthesaintx/cc13`) — integrated via a bundled Foundry macro
  (`docs/macros/cc-convert-selected-journals.json`), not bridge runtime code. The bridge has no compile-time or
  runtime dependency on CC.

## Infrastructure Components

- **CDK Stacks**: None — this is a client-side browser module with no infrastructure of its own.
- **Deployment Model**: Ship a `dist/module.zip` (Vite build + `module.json` + `languages/`) as a GitHub Release
  asset; Foundry operators install via manifest URL or manual symlink into their `Data/modules/` directory. No
  server, no CI deploy target beyond the release artifact.
- **Networking**: Runs entirely inside the DM's browser (or the Foundry-hosting box if headless); makes direct
  `fetch()` calls to whatever `baseUrl` the operator configures for dm-assistant. CORS is a first-class operator
  concern — `errorHints.ts` has bespoke messaging for it — because the bridge doesn't control dm-assistant's
  `ALLOWED_ORIGINS` config.
