# Code Quality Assessment

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

## Test Coverage

- **Overall**: Good. 453 tests across 22 files, all passing at time of analysis (`pnpm test`, verified live).
  Coverage is concentrated almost entirely on the pure `translators/` layer and the `import`/`foundry`
  orchestration layer via mocked Foundry globals — exactly the layers the codebase's own pure/impure split was
  designed to make testable.
- **Unit Tests**: Strong. Near 1:1 file mapping between `src/` and `tests/`. Regression tests are added
  alongside bug fixes with the fix's issue number referenced (e.g. `runBulkImport.test.ts` gained 3 tests
  specifically for the v0.15.1 skip-if-exists discriminant bug).
- **Integration Tests**: None in the automated suite. The project instead relies on a manually-run "smoke gate"
  against a real Foundry world before release — referenced throughout `CHANGELOG.md` (e.g. "smoke targets Eldrin
  Galanodel + Throrin Ironfist", "Caught in S4 smoke when re-importing an updated NPC"). `src/foundry/upload.ts`
  is explicitly documented in its own header as smoke-gated only, not unit-tested — a conscious, stated trade-off
  rather than an oversight.

## Code Quality Indicators

- **Linting**: Configured and clean. `pnpm lint` → 0 errors, 1 pre-existing warning (unused eslint-disable
  directive at `src/index.ts:98`) — trivial, low-priority cleanup.
- **Type-checking**: `tsc --noEmit` passes cleanly under a strict config (`strict`, `noUncheckedIndexedAccess`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`). This is a notably rigorous TS configuration for a Foundry
  module — most community modules in this ecosystem run far looser settings.
  and a manually-run smoke gate against a real Foundry world before each release.
- **Code Style**: Highly consistent. A distinctive house style is used throughout: interface fields
  vertically aligned with padding (`name:        string;`), consistent header-comment blocks per file explaining
  purpose/design rationale/history, and consistent naming (`build*` for pure translators, `resolve*`/`create*`
  for Foundry-runtime functions, `fetch*`/`list*` for API client functions).
- **Documentation**: Very good, unusually so for a project of this size. Nearly every file opens with a
  substantial header comment covering *why*, not just *what* — including explicit callouts of prior bugs, the
  Foundry-version quirks that motivated a given code path, and links to the originating GitHub issue number.
  `CHANGELOG.md` is exceptionally detailed (root-cause narratives, not just "fixed bug X") and doubles as a
  design-decision log. The `README.md` project-structure section and API-contract table were both found to
  match the current `src/` layout and `api/types.ts` contents during this analysis — documentation has not
  drifted from code, a positive signal for the "refresh reverse-engineering artifacts periodically" workflow
  this document itself is part of.

## Technical Debt

- **`CLAUDE.md` is stale relative to the actual codebase.** It describes the repo as "pre-release... contains
  only README.md, module.json, CHANGELOG.md, LICENSE.md, and .gitignore — no src/, no package.json, no build
  tooling yet." In reality the repo is at v0.17.0 with a full `src/` tree, 453 passing tests, and 52 releases.
  This is the single most notable piece of documentation drift found — worth updating the CLAUDE.md status
  section so future AI-assisted sessions don't start from a false "bootstrap from scratch" premise. (Not fixed by
  this reverse-engineering pass, which is read-only by design; flagged here for a follow-up task.)
- **Multiple back-compat shims accumulating**: `fetchNpc()` (wraps `fetchActor`), `importNpc()` (wraps
  `importActor`), `pickedActor()`/`pickedSlug()` in `importPicker.ts` (marked `@deprecated test-only`). None are
  currently harmful, but they're small ongoing surface area — worth a periodic sweep to confirm nothing external
  still calls them before deletion.
- **`useCampaignCodex` setting removal (already resolved, v0.15.x)** — noted here only as an example that the
  team does actively retire dead configuration surface when found; not outstanding debt.
- **`Folder.folder` shape normalisation (`parentIdOf` in `folders.ts`) is a repeat bug source.** Three distinct
  shapes (raw string, resolved Foundry object, legacy `parent` accessor) had to be reconciled after a real
  production bug (v0.13.1 — duplicate sub-folders created on every import because the runtime object shape
  wasn't handled). The fix and its regression tests are good, but the underlying fragility (Foundry's Document
  API returning different shapes across versions/contexts) is an ecosystem risk that could resurface elsewhere
  the same pattern is needed.
- **No structured runtime validation library** (e.g. Zod) for the dm-assistant response DTOs — validation is ad
  hoc `typeof` checks per endpoint in `api/client.ts`. Adequate today given the small number of endpoints, but
  will get harder to keep consistent as the contract grows (already at 0.7.1+ across 3 kinds).
- **`src/foundry/upload.ts` has no unit tests** (acknowledged in its own header comment). Low risk given its
  small size and thin wrapping, but it is the one File I/O boundary with zero automated coverage.

## Patterns and Anti-patterns

- **Good Patterns**:
  - Pure translator / impure orchestrator separation (enables the test suite's breadth without a Foundry
    harness).
  - Never-throw resolution tiers with logged fallback (`compendiumResolve.ts`, `pf2eSrdResolve.ts`) — a failure
    in an optional enhancement path never blocks the primary import.
  - Drift-identity via an explicit, tested flag triple rather than ad hoc slug matching.
  - CHANGELOG entries that document root cause + fix + regression tests together, making the commit history
    genuinely useful as an incident log.
  - Explicit architectural invariants captured in `CLAUDE.md` (one-way pull, drift policy, ruleset isolation,
    contract authority) and *actually followed* in the code — verified during this analysis rather than assumed.
- **Anti-patterns**: None severe found. The closest candidates are the accumulating back-compat shims (minor,
  tracked above) and the stale top-of-repo `CLAUDE.md` status section (documentation debt, not code debt). No
  shared-database coupling, no circular internal dependencies, and no synchronous call chains beyond the
  expected bridge → dm-assistant single hop were found — consistent with this being a client-side module rather
  than a distributed system, so most of the varch anti-pattern checklist (service boundaries, event schemas,
  storage technology choice) doesn't apply to a project of this shape.
