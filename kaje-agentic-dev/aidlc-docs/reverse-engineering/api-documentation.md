# API Documentation

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

This module is an **API consumer**, not an API provider — it exposes no HTTP surface of its own. This document
covers (1) the external dm-assistant contract it consumes, as mirrored in `src/api/types.ts` /
`src/api/client.ts`, and (2) the small internal/console API the module exposes to Foundry operators. Per
`CLAUDE.md`, the DTOs below are a **mirror**, not the source of truth — the authoritative schema lives in
dm-assistant's `docs/foundry-templates/` and `api/routers/foundry.py`.

## REST APIs consumed (dm-assistant `/foundry/*` + auxiliary)

All requests append `?role=dm` (and `campaign_id=` where applicable); an optional `X-API-Key` header is sent
when the operator has configured one. Every call goes through `src/api/client.ts` with a shared timeout/abort/
error-categorisation wrapper (`ApiError` with `kind`: `network`/`http`/`timeout`/`shape`/`config`).

### `GET /foundry/health`
- **Purpose**: Version-compatibility probe, run on `ready` and on any settings change.
- **Request**: no params beyond `role=dm`.
- **Response** (`FoundryHealthResponse`): `status: "ok"`, `api_contract_version`, `dm_assistant_version`,
  `deprecations: DeprecatedField[]`.
- **Client fn**: `fetchHealth()`.

### `GET /campaigns`
- **Purpose**: Populate the settings-panel campaign picker. **Not** API-key gated (documented explicitly — so
  it's reachable even before an API key is configured).
- **Response** (`CampaignListResponse`): `campaigns: CampaignSummary[]` — `{id, name, game_system, chroma_ready}`.
- **Client fn**: `listCampaigns()`.

### `GET /foundry/actor/{kind}/{slug}?campaign_id=...&role=dm`
- **Purpose**: Unified NPC/Creature payload fetch (contract 0.2.0+; superseded the per-kind `/foundry/npc/{slug}`,
  which still works server-side as a shim but isn't called by current bridge code).
- **Path params**: `kind: "npc" | "creature"`, `slug`.
- **Response** (`FoundryActorResponse`): `slug, kind, name, display_name, portrait_url, thumb_url, front_matter,
  sections: FoundrySection[], dm_sections: FoundrySection[], audit: {source_path, modified_at}`.
- **Client fn**: `fetchActor()`; `fetchNpc()` is a deprecated back-compat wrapper (`kind: "npc"` fixed).

### `GET /foundry/object/{slug}?campaign_id=...&role=dm`
- **Purpose**: Objects-Library homebrew item payload (contract 0.5.0+; v2b mechanics sidecar since 0.7.1+).
- **Response** (`FoundryObjectResponse`): `slug, kind: "object", name, display_name, item_type, description_md,
  image_url, thumb_url, front_matter (may include stats: ObjectStatsFromPayload), audit`.
- **Client fn**: `fetchObject()`. Called from three places: the standalone Object importer, and both item
  resolvers (dnd5e object_slug path) as a homebrew-authority override.

### `GET /foundry/shop/{slug}` / `/foundry/location/{slug}` / `/foundry/faction/{slug}` / `/foundry/lore/{slug}`
- **Purpose**: Per-kind journal-shaped payloads (contract 0.3.0+ for shop/location, 0.6.0+ faction, 0.7.0+ lore).
- **Response shapes**: `FoundryShopResponse` (+ `proprietor_slug`, `establishment_*_url`),
  `FoundryLocationResponse` (+ `map_*_url`), `FoundryFactionResponse` (+ neutral `image_url`/`thumb_url`),
  `FoundryLoreResponse` (+ `player_visible: true` always, imageless, `dm_sections` always `[]`). All four unify
  under `FoundryJournalResponse` for shared downstream handling.
- **Client fns**: `fetchShop()`, `fetchLocation()`, `fetchFaction()`, `fetchLore()`.

### `GET /{kind}-generate/saved?campaign_id=...&role=dm` (six endpoints)
- **Purpose**: Picker list population — pre-existing dm-assistant endpoints, **not** `/foundry/*` routes.
  `/npc-generate/saved`, `/creature-generate/saved`, `/shop-generate/saved`, `/location-generate/saved`,
  `/object-generate/saved`, `/faction-generate/saved`, `/lore-generate/saved`.
- **Response**: `{saved: SavedXSummary[]}` per kind — each summary carries `slug, name, modified_at, has_image,
  thumb_url`, and `filename` (except NPC, which carries `region` instead of `filename`).
- **Client fns**: `listNpcs()`, `listCreatures()`, `listShops()`, `listLocations()`, `listObjects()`,
  `listFactions()`, `listLore()`.

### Image byte fetch (no fixed path — driven by response fields)
- **Purpose**: Downloads portrait/thumb/hero-image bytes for re-upload into Foundry via `FilePicker`.
- **Client fn**: `fetchImageBytes({path})` — handles the documented `/api` path-doubling correction
  (`joinApiPath` applies the same fix) since dm-assistant's image routes are themselves `/api/...`-prefixed while
  the configured `baseUrl` may already end in `/api`.

## Internal APIs (module-internal, TypeScript)

### `src/translators/common/buildActorData.ts`
- **`buildImportBundle(payload: FoundryActorResponse, opts: BuildOptions): ImportBundle`** — pure; dispatches to
  dnd5e/pf2e stat-block + items translators based on `payload.front_matter.stats.ruleset`.
- **`flagKindFor(entityKind, role): FlagKind`** — pure; composes the drift-identity discriminant string.

### `src/translators/common/buildJournalData.ts`
- **`buildJournalBundle(payload: FoundryJournalResponse, opts): JournalImportData`** — pure; dispatches on
  `payload.kind` for shop/location/faction/lore-specific metadata-header rendering.
- **`withJournalImage(data, imgPath): JournalImportData`** — pure; splices the FilePicker-uploaded path in.

### `src/foundry/documents.ts`
- **`createOrUpdateActor(actor, items?): Promise<PersistResult>`** — impure; find-by-drift-flag-or-create,
  drop-and-replace embedded Items.
- **`createOrUpdateJournal(journal): Promise<PersistResult>`** — impure; same pattern for Pages.
- **`createOrUpdateObjectItem(item): Promise<PersistResult>`** — impure; world-Item variant, no embedded docs.
- **`deleteJournalIfExists(slug, campaignId, entityKind?): Promise<boolean>`** — impure; orphan-cleanup when a
  re-import's payload no longer has DM sections.

### `src/import/*` orchestrators
- **`importActor(opts: ImportActorOptions): Promise<ImportActorResult>`**
- **`importJournal(opts: ImportJournalOptions): Promise<ImportJournalResult>`**
- **`importObject(opts: ImportObjectOptions): Promise<ImportObjectResult>`**
- **`runBulkImport(picks: BulkPick[], opts: BulkOpts): Promise<BulkResult>`** — the only orchestrator with a
  documented UI-free contract (no dialogs; callers in `src/ui/` compose it with dialog helpers).

### `game.modules.get("dm-assistant-bridge").api` — the operator-facing console/macro surface
Wired at `ready` in `index.ts`:
- **`openImportPicker(scope?: PickerScope): Promise<void>`** — same function the sidebar buttons call.
- **`runProbe(): Promise<ProbeResult>`** — re-run the health/version check on demand.
- **`realignItemFolders(opts?): Promise<RealignResult>`** — the folder-migration tool (dry-run capable).

## Data Models

### `BridgeFlags` (stamped on every imported document, under `flags["dm-assistant-bridge"]`)
- **Fields**: `slug: string`, `campaign_id: string`, `source_path: string`, `modified_at: string`,
  `api_contract_version?: string`, `kind: FlagKind`.
- **Relationships**: `kind` is one of `npc-actor | npc-dm-notes | creature-actor | creature-dm-notes |
  shop-journal | location-journal | faction-journal | lore-journal | object-item`. This is the identity triple
  (`slug` + `campaign_id` + `kind`) that `foundry/documents.ts::matchesSlug` uses to find-or-create — the single
  most important invariant in the codebase, since it implements the "dm-assistant wins" drift policy.
- **Validation**: No runtime schema validation library is used; light shape checks happen ad hoc in
  `api/client.ts` (e.g. `typeof body.slug !== "string"` guards) rather than via a validator like Zod.

### `ActorImportData` / `JournalImportData` / `ImportBundle`
- **Fields**: See `translators/common/buildActorData.ts:102-194` for the full shape. Notable: `system:
  SystemFields` is intentionally loosely typed (`Record<string, unknown>` escape hatches) because Foundry's
  per-system `Actor.system` shape varies by installed game system and the bridge must pass through unknown
  fields without a contract bump.
- **Relationships**: `ImportBundle.items: (DnD5eItemData | Pf2eItemData)[]` — a runtime-untyped union, since
  `Item.create()` itself is not statically typed to a specific system shape.

### `DnD5eItemData` / `Pf2eItemData`
- **Fields**: Per-system Item document shapes; both carry `flags[MODULE_ID]` with `slug`, `source`
  (`ITEM_SOURCE_MARKER`), `origin_name`, and optional `compendium_source`/`resolved_from`/`object_slug` for
  provenance tracking through the resolution pipeline.
- **Validation**: `buildResolved()` in `compendiumResolve.ts` rejects (returns null, keeps stub) any compendium
  match whose `type` isn't in an explicit allow-list (`weapon, feat, spell, equipment, consumable, tool, loot`)
  — a defensive guard against name-collision false-positives (e.g. matching a "class" document by name).
