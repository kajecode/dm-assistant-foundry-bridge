# dm-assistant-foundry-bridge

A Foundry VTT module that imports content from a running [dm-assistant](https://github.com/kajecode/dm-assistant) instance into your Foundry world — NPCs and Creatures as Actors; Shops, Locations, Factions, and Lore as Journal Entries; Objects as Items. Optional one-click [Campaign Codex](https://github.com/xthesaintx/cc13) conversion for the Journal-kind imports via a bundled macro (see [Optional: Campaign Codex](#optional-campaign-codex)).

**Status:** pre-release. The dm-assistant side of the integration is still being built; expect breaking changes until the API contract hits v1.0.

## What it does

- **Import NPCs** generated in dm-assistant as Foundry Actors (NPC type for NPCs / Creatures; Character type for PCs). Portrait survives the jump; biography lands in the actor sheet. dnd5e stat-block translator produces working initiative, attacks, saves.
- **Import shops, locations, factions, and lore** as Foundry Journal Entries. Locations link to matching Scenes when a scene with the same name exists.
- **Import objects** (homebrew items from dm-assistant's Object Library) as Foundry Items. Resolves against installed compendiums for SRD / DDB gear; falls back to the homebrew payload for novel items.
- **Drift policy: dm-assistant wins.** Re-importing an entity overwrites the Foundry-side content. Direct edits in Foundry are not preserved — the system of record is dm-assistant. (See [the integration plan](https://github.com/kajecode/dm-assistant/blob/develop/docs/plans/foundry-integration.md) for rationale.)
- **Demand-gated future work:** PF2e stat-block translator ([dm-assistant#582](https://github.com/kajecode/dm-assistant/issues/582)); homebrew object mechanics sidecar ([dm-assistant#581](https://github.com/kajecode/dm-assistant/issues/581)); player-handout sync (S14); chat-log pull (S15).

## Requirements

- **Foundry VTT v13+** (target; v14 support evaluated once it ships). Older Foundry versions are not supported.
- **A reachable dm-assistant instance** with the `/foundry/*` API endpoints enabled. The bridge talks to dm-assistant over HTTP; running both on the same host is the common case but they can be separated.
### Optional: Campaign Codex

[Campaign Codex (`xthesaintx/cc13`)](https://github.com/xthesaintx/cc13) is supported via a **one-click conversion macro** ([#37](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/37)) rather than direct bridge-side integration. After importing a Shop / Location / Faction Journal, select it in the sidebar (Ctrl/Shift-click to multi-select) and run the macro — it dispatches each Journal to `campaignCodexAPI.convertJournalToCCSheet(uuid, type, ...)` based on the Journal's `dm-assistant-bridge.kind` flag. **Lore stays a plain Foundry Journal** — CC has no equivalent sheet type, and CC sheets can cross-link to lore via `@UUID`.

**To install the macro:** open Foundry's Macro Directory → **Import** → select [`docs/macros/cc-convert-selected-journals.json`](docs/macros/cc-convert-selected-journals.json) from the bridge repo (or your local clone). One-time per world.

**NPCs (Actors) don't have a CC path.** CC's public API operates only on Journal Entries; there's no documented way to wrap an Actor in a CC sheet. NPCs land as plain Foundry actors regardless of whether CC is installed.

The bridge previously carried a `useCampaignCodex` setting + an unimplemented v1-CC-gap note for NPCs. Both were removed in v0.15.x ([bridge#13](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/13) outcome) because no CC integration ever shipped in the bridge code path and the setting was a no-op. See the [Foundry-integration plans doc](https://github.com/kajecode/dm-assistant/blob/develop/docs/plans/foundry-integration.md) for the full decision record.

## Installation

### From the Foundry module marketplace _(post-1.0)_

1. In Foundry's **Setup → Add-on Modules → Install Module**
2. Search for "dm-assistant bridge"
3. Click Install

### Manual install (current, pre-1.0)

1. Download the latest release zip from the [Releases page](https://github.com/kajecode/dm-assistant-foundry-bridge/releases) (none yet — see _Status_ above).
2. In Foundry's **Setup → Add-on Modules → Install Module**, paste the manifest URL from that release.
3. Enable the module in your world's **Game Settings → Manage Modules**.

## Configuration

After enabling the module, open **Game Settings → Configure Settings → Module Settings → dm-assistant-bridge**:

| Setting | Description | Default |
| --- | --- | --- |
| **dm-assistant base URL** | The dm-assistant HTTP endpoint. Use `http://localhost:5000` when running on the same Pi as Foundry. | `http://localhost:5000` |
| **dm-assistant API key** | Optional; required if your dm-assistant instance is exposed beyond localhost. Set the corresponding key in the dm-assistant settings overlay (`PUT /settings/foundry`). | empty |
| **Campaign ID** | The dm-assistant campaign to pull from. Visible in the dm-assistant sidebar. | (none — must be set) |
| **Import folder prefix** | Prefix for the auto-created per-kind folders that group imports in the Foundry sidebar (see below). | `DM Assistant` |

A **Test Connection** button next to the base URL pings `/health` to verify reachability before you try an actual import.

### Folder organization

Imports are grouped by kind into auto-created Foundry folders. With the default prefix `DM Assistant`, the bridge produces:

| dm-assistant kind | Foundry sidebar | Folder |
| --- | --- | --- |
| NPC | Actors | `DM Assistant — NPCs` |
| Creature | Actors | `DM Assistant — Creatures` |
| NPC DM-notes journal | Journal Entries | `DM Assistant — NPC DM Notes` |
| Creature DM-notes journal | Journal Entries | `DM Assistant — Creature DM Notes` |
| Shop | Journal Entries | `DM Assistant — Shops` _(once shop import ships in v0.4.x)_ |
| Location | Journal Entries | `DM Assistant — Locations` _(once location import ships)_ |

Folders are created on first import (idempotent — re-imports find the existing folder). DM-notes journals sit in sibling folders rather than co-located with their parent actor so the Actor sidebar stays focused on draggable tokens. You can manually rename folders in Foundry after the fact; the bridge will create a new auto-named folder on next import if you do — the convention is a starting point, not a lock-in.

## Using the bridge

Once configured, the module adds:

1. **A sidebar button** ("Import from dm-assistant") that opens a picker — browse NPCs / Shops / Locations from your linked campaign, select what to import.
2. **A `Ctrl+Shift+D` keybind** to open the same picker.
3. **Right-click → Import dm-assistant counterpart** on any actor / journal that was previously imported — refreshes from the latest dm-assistant content.
4. **A status indicator** inside Foundry's Players Online panel showing connection state (green = connected, red = unreachable, yellow = outdated, blue = probing). The label reads **DM Assistant Bridge v<bridge-version>** when connected — the bridge module's own version, matching what you see in Foundry's module list. Hover the chip for the full version breakdown (bridge module / dm-assistant / API contract) and any error detail.

## Architecture

The bridge **pulls** from dm-assistant rather than dm-assistant pushing into Foundry. The integration runs as a Foundry-side module because:

- Foundry's own document creation APIs are easier to reach from inside the module than from outside.
- The DM-facing UI ("Import this NPC") fits Foundry's existing mental model better than asking the DM to context-switch back to dm-assistant.
- Third-party APIs (e.g. Campaign Codex's `convertJournalToCCSheet`) are only callable from inside the Foundry process. The bridge doesn't call them today (see [Optional: Campaign Codex](#optional-campaign-codex)), but the macro path that does is shipped alongside the bridge.

dm-assistant exposes a small JSON HTTP contract (`GET /foundry/<kind>/{slug}`); this module consumes it and writes the result into Foundry. dm-assistant makes **zero outbound network calls** to Foundry.

Full design docs (kept in the dm-assistant repo since they define the API contract):

- [Integration plan](https://github.com/kajecode/dm-assistant/blob/develop/docs/plans/foundry-integration.md) — phased delivery, use cases, decisions
- [Templates](https://github.com/kajecode/dm-assistant/blob/develop/docs/foundry-templates/) — actor / object / journal schemas with field mappings + open questions

## Compatibility matrix

| Foundry version | Game system | CC installed | Status |
| --- | --- | --- | --- |
| v13 | D&D 5e | yes | Target for v1 |
| v13 | D&D 5e | no | Target for v1 (native fallback) |
| v13 | PF2e | yes | Stretch — v2 |
| v13 | PF2e | no | Stretch — v2 |
| v14 | any | any | Probe once Foundry v14 ships |
| v12 or older | any | any | Not supported |

## Development

```bash
# Clone
git clone https://github.com/<owner>/dm-assistant-foundry-bridge
cd dm-assistant-foundry-bridge

# Install dependencies
pnpm install        # or npm install

# Build for dev — watches src/ and outputs to dist/
pnpm dev

# Run tests
pnpm test

# Link the dist/ output into your local Foundry data directory.
# After `pnpm build`, dist/ contains a complete Foundry-installable
# layout (module.json + index.js + languages/ + sidecars) — symlink
# it directly as the module dir:
ln -s "$(pwd)/dist" ~/Library/Application\ Support/FoundryVTT/Data/modules/dm-assistant-bridge
# Pi / Linux example:
#   ln -s "$(pwd)/dist" ~/share/foundrydata/Data/modules/dm-assistant-bridge

# Then enable the module in your dev world.
```

Note: only `pnpm build` (or `pnpm dev`) writes `dist/module.json` — the
`module.json` at the repo root documents the **source** layout
(`src/index.ts` → `dist/index.js`). The build flattens those paths so
the install copy says `esmodules: ["index.js"]`, which is what Foundry
actually loads when `dist/` is the module dir.

### Project structure

```text
.
├── src/
│   ├── index.ts                 # Foundry module entrypoint (Hooks.on('init'))
│   ├── settings/                # Module settings registration
│   ├── api/                     # dm-assistant HTTP client + Pydantic-ish DTOs
│   ├── translators/             # per-system actor / item / journal builders
│   │   ├── dnd5e/
│   │   └── pf2e/                # demand-gated; dm-assistant#582
│   ├── ui/                      # ImportPicker dialog, settings panel, status indicator
│   └── lib/                     # shared utilities (slugify, hex-colour validator, etc.)
├── languages/                   # i18n
├── styles/
├── module.json                  # Foundry module manifest
├── package.json
├── tsconfig.json
└── vite.config.ts
```

### API contract

The bridge consumes a small set of HTTP endpoints from dm-assistant. The contract is defined in dm-assistant; this repo's `src/api/` mirrors the schemas.

**v1 contract endpoints** (subject to change until v1.0):

| Endpoint | Returns |
| --- | --- |
| `GET /foundry/health` | Health probe — bridge version compatibility |
| `GET /foundry/campaigns` | List of importable campaign ids + names |
| `GET /foundry/npc/{slug}` | NPC payload — common fields + per-system stat block source |
| `GET /foundry/shop/{slug}` | Shop payload — sections + inventory + proprietor reference |
| `GET /foundry/location/{slug}` | Location payload — sections + optional scene-name hint |

Schemas authoritative in [`docs/foundry-templates/`](https://github.com/kajecode/dm-assistant/blob/develop/docs/foundry-templates/) over in the dm-assistant repo.

### Release process

1. Bump `version` in `module.json` and `package.json` (semver).
2. Update `CHANGELOG.md`.
3. `pnpm build && pnpm package` produces `dist/module.zip`.
4. Tag `vX.Y.Z`, push, create a GitHub Release attaching `module.zip` and the URL of the raw `module.json`.
5. _(Post-1.0)_ Submit to the Foundry module marketplace for distribution updates.

### Versioning + compatibility

Three independently-versioned surfaces. The status chip's tooltip lists all three so a DM can tell which side moved without grepping logs:

| Source                          | Where it lives                                                                                                                                              | Cadence                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Bridge module version**       | `module.json::version` in this repo; visible in Foundry's module list. Also the version shown in the chip label.                                           | Weeks between cuts.                                  |
| **dm-assistant package version** | `dm_assistant_version` field on `/foundry/health`. The Python service running on the server.                                                                | Multiple patches per day during active development.  |
| **API contract version**        | `api_contract_version` field on `/foundry/health`; rules in [`docs/foundry-api-contract.md`](https://github.com/kajecode/dm-assistant/blob/develop/docs/foundry-api-contract.md). | Slowest — only bumps when the wire shape changes.    |

The bridge ships with a **minimum compatible API contract version** in `module.json` (`flags.dm-assistant-bridge.min-api-contract-version`). On startup it probes `/foundry/health`; if the running dm-assistant's contract version is older than the bridge's minimum, the status indicator goes yellow ("outdated") and import is disabled until upgrade.

## License

MIT. (Same as dm-assistant.)

## Related

- [dm-assistant](https://github.com/kajecode/dm-assistant) — the upstream that this bridge imports from
- [Campaign Codex](https://github.com/xthesaintx/cc13) — Foundry module providing richer journal-based sheets. The bridge supports CC via the conversion macro shipped under [#37](https://github.com/kajecode/dm-assistant-foundry-bridge/issues/37); NPCs land as plain Foundry actors regardless.
- [Foundry VTT](https://foundryvtt.com/) — the virtual tabletop this module plugs into
