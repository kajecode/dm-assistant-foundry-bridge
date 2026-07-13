# Component Inventory

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

This is a single-package repo — "packages" below are `src/` top-level directories, each playing a distinct
architectural role within the one deployable module.

## Application Packages

- **`src/index.ts`** — Foundry module entrypoint / lifecycle wiring.
- **`src/import/`** — per-kind import orchestrators (fetch → translate → resolve → persist) + bulk orchestrator.
- **`src/ui/`** — Foundry ApplicationV2 dialogs (picker, bulk stack, status chip, settings-panel augmentations).
- **`src/settings/`** — Foundry world-setting registration + typed getters.

## Infrastructure Packages

None — no CDK/Terraform/CloudFormation, no deployment scripts beyond `scripts/package-zip.mjs` (zips the Vite
build output for GitHub Release attachment) and the CI workflow under `.github/` that auto-attaches
`module.json`/`module.zip` on tag push (per CHANGELOG entry for v0.11.x). This module has no runtime server
infrastructure of its own — it runs inside the DM's Foundry process.

## Shared Packages

- **`src/api/`** — dm-assistant HTTP client + DTO mirror (Client role).
- **`src/translators/`** — pure data-transform layer, further split into `common/`, `dnd5e/`, `pf2e/` (Model
  role). `dnd5e/` and `pf2e/` are mutually isolated by architectural invariant.
- **`src/foundry/`** — Foundry-runtime adapter (document persistence, folders, upload, compendium/SRD item
  resolution).
- **`src/migrations/`** — one-shot Item folder-realignment maintenance tool.
- **`src/lib/`** — small shared utilities (log, markdown rendering, error-hint text).

## Test Packages

- **`tests/`** — 22 files, 453 tests, Vitest + `happy-dom`. Unit-test coverage closely mirrors `src/**` (one
  test file per major source file/concern: e.g. `dnd5e-items.test.ts`, `pf2e-statsBlock.test.ts`,
  `pf2e-srd-resolve.test.ts`, `compendiumResolve.test.ts`, `runBulkImport.test.ts`, `folders.test.ts`,
  `realignItemFolders.test.ts`, `campaignPicker.test.ts`, `status-indicator.test.ts`, `test-connection.test.ts`,
  `importPicker.test.ts`, `importObject.test.ts`, `objectItem.test.ts`, `error-hints.test.ts`, `markdown.test.ts`,
  `buildActorData.test.ts`, `buildJournalData.test.ts`, `documents-items.test.ts`, `api-client.test.ts`).
  No integration or load test package exists — the project relies on unit tests plus a manually-run "smoke gate"
  against a real Foundry world (referenced repeatedly in `CHANGELOG.md`, e.g. "smoke targets Eldrin Galanodel +
  Throrin Ironfist"). `src/foundry/upload.ts` is explicitly documented as smoke-gated only, not unit-tested.

## Total Count

- **Total Source Files**: 32 TypeScript files under `src/` (excluding tests).
- **Application**: 1 entrypoint + 4 import orchestrators + 8 UI files + 2 settings files = 15
- **Infrastructure**: 0 (none)
- **Shared**: 2 api + 11 translator files + 5 foundry files + 1 migration + 3 lib = 22 (overlap note: some files
  counted above serve dual purposes; see per-directory breakdown in `code-structure.md` for exact line counts)
- **Test**: 22 test files, 453 tests, all currently passing (`pnpm test`, verified during this analysis)
