# Technology Stack

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

## Programming Languages

- **TypeScript** — 5.7.3 — 100% of `src/` and `tests/`; `strict: true` plus `noUncheckedIndexedAccess`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, `isolatedModules`. Target ES2022.

## Frameworks

- **Foundry VTT Module API** — v13 (minimum), v14 (verified/maximum) — the host runtime; the module targets
  Foundry's `Hooks`, `Actor`/`JournalEntry`/`Item`/`Folder` Document classes, `ApplicationV2`/`DialogV2`,
  `FilePicker`, `game.settings`, `game.keybindings`. No app framework (React/Vue/etc.) — DOM built by hand via
  template strings + `document.createElement`.
- **dnd5e system** (≥5.3.0 for Foundry v14) — target game-system schema for the primary translator.
- **PF2e system** — target game-system schema for the stretch/v2 translator; SRD compendium packs
  (`pf2e.spells-srd`, `pf2e.equipment-srd`) consumed at runtime for item hydration.
- **Campaign Codex (cc13)** — optional peer Foundry module; integrated via a bundled macro, not a compile-time
  dependency (no import of any CC package in `src/`).

## Infrastructure

- None. No cloud services, no server component, no database beyond Foundry's own world storage. Runs entirely
  client-side (or on whatever machine hosts the Foundry instance) inside the Foundry process.

## Build Tools

- **Vite** — 6.0.7 — library-mode bundler; single ES module output (`dist/index.js`), sourcemaps on, minify off
  (readable output — a deliberate choice for a module whose install artifact is inspected by operators/support).
  Custom plugin `foundryDistAssets()` post-processes `module.json` + copies `languages/`/README/CHANGELOG/LICENSE.
- **pnpm** — 10.33.0 (pinned via `packageManager` field) — workspace-aware package manager;
  `pnpm-workspace.yaml` present (single-package workspace).
- **ESLint** — 9.18.0 (flat config, `eslint.config.mjs`) + `typescript-eslint` 8.20.0 + `eslint-config-prettier`
  10.0.1.
- **Prettier** — 3.4.2 — `.prettierrc.json` + `.prettierignore`.
- **scripts/package-zip.mjs** — hand-rolled zip step (`pnpm package` = `build` + this script) producing
  `dist/module.zip` for GitHub Release attachment.

## Testing Tools

- **Vitest** — 2.1.8 — test runner, configured inside `vite.config.ts` (`test:` block); `globals: true` so
  `describe`/`it`/`expect` are ambient.
- **happy-dom** — 16.5.3 — lightweight DOM implementation for UI-layer tests (picker, dialogs, status indicator)
  without a real browser.
- **@vitest/coverage-v8** — 2.1.8 — V8-native coverage; configured with `text` + `html` reporters over `src/**/*.ts`.
- **fvtt-types** — ^13.346.0-beta — ambient Foundry v13 type definitions (devDependency; used for editor/tsc
  support, though most runtime files re-declare minimal local Foundry interfaces rather than depending on the
  full ambient surface at call sites).

## Runtime Dependencies

- **marked** — ^18.0.3 — the **only** production dependency. Wrapped by `src/lib/markdown.ts` to render
  dm-assistant's Markdown section bodies into HTML for Foundry JournalEntryPage content.

## Verified toolchain health (checked live during this analysis)

- `pnpm typecheck` → clean, 0 errors.
- `pnpm lint` → 0 errors, 1 pre-existing warning (`src/index.ts:98`, unused eslint-disable directive).
- `pnpm test` → 453/453 tests passing across 22 files.
