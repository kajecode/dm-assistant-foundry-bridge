# Business Overview

Persona: varch (Software Architect) — vpe-specs/agents/eng/varch/AGENT.md

## Business Context Diagram

```mermaid
flowchart LR
    DM["Dungeon Master\n(operator)"]
    Foundry["Foundry VTT v13/14 World\n(dnd5e or pf2e system)"]
    Bridge["dm-assistant-foundry-bridge\n(this repo — Foundry module)"]
    DMA["dm-assistant\n(external Python service)"]
    CC["Campaign Codex (cc13)\noptional peer Foundry module"]

    DM -->|"opens picker / Ctrl+Shift+D"| Bridge
    Bridge -->|"GET /foundry/*, /campaigns, /*-generate/saved"| DMA
    Bridge -->|"creates/updates Actors, Items, JournalEntries"| Foundry
    DM -->|"runs conversion macro on imported Journals"| CC
    CC -.->|"convertJournalToCCSheet (Journal-only)"| Foundry

    style DMA fill:#FFA726,stroke:#E65100,color:#000
    style Bridge fill:#4CAF50,stroke:#1B5E20,color:#fff
```

### Text alternative
```
DM --(opens picker)--> Bridge --(HTTP GET /foundry/*)--> dm-assistant (external)
Bridge --(creates/updates docs)--> Foundry World (Actors / Items / Journals)
DM --(runs macro)--> Campaign Codex --(convertJournalToCCSheet)--> Foundry World
```

## Business Description

- **Business Description**: The bridge is the Foundry-side half of a two-repo integration. dm-assistant is an
  external Python service where a DM generates campaign content (NPCs, creatures, shops, locations, factions,
  lore, homebrew objects) with LLM assistance. This module lets the DM pull that generated content directly into
  a running Foundry VTT world as native, playable documents — Actors with working stat blocks, Items with real
  mechanics, and Journal Entries with GM/player-visibility splits — without hand-transcribing.
- **Business Transactions**:
  - **Health probe** — on load and on settings change, ping `/foundry/health`; render a status chip (connected /
    outdated / unreachable / probing) so the DM knows before attempting an import whether the two sides are
    compatible.
  - **Single-entity import** — DM picks one NPC / Creature / Shop / Location / Faction / Lore / Object from a
    picker populated by dm-assistant's `*-generate/saved` list endpoints; the bridge fetches the full payload,
    translates it, and creates-or-updates the corresponding Foundry document.
  - **Bulk import** — DM multi-selects across kinds in one picker session; a sequential, continue-on-error,
    cancellable orchestrator runs each pick through the same per-kind importer and reports a results summary
    (imported / skipped / failed).
  - **Re-import (drift resolution)** — re-running an import for a slug the DM has already imported overwrites the
    Foundry-side document in place; dm-assistant is the declared system of record, so no merge or conflict
    prompt exists by design.
  - **Item mechanization** — an NPC's embedded action/item stubs are opportunistically upgraded to fully-statted
    documents via three independent resolution paths (dm-a Objects Library, dnd5e/PF2e SRD compendiums, or a
    plain LLM-authored stub as the fallback), so DMs get real dice-rolling items without hand-editing.
  - **Campaign Codex handoff** — an operator-run macro (shipped alongside, not bridge-triggered) converts
    already-imported Shop/Location/Faction journals into richer Campaign Codex sheets; Lore and Actors have no
    CC-side equivalent and stay as plain Foundry documents.
  - **Folder realignment migration** — a one-off, idempotent maintenance operation (exposed via the module API)
    that moves previously-imported Items into the current taxonomy-driven folder scheme after a folder-routing
    change ships.
- **Business Dictionary**:
  - **Slug** — dm-assistant's stable identifier for a generated entity; the join key the bridge uses for
    idempotent re-import (paired with `campaign_id` and a document-role discriminant).
  - **Kind** — the entity type discriminant (`npc`, `creature`, `shop`, `location`, `faction`, `lore`, `object`);
    drives which API endpoint, translator, and Foundry document type are used.
  - **Ruleset** — the target Foundry game system for stat-block translation (`dnd5e` or `pf2e`); dm-assistant
    tags the payload's `stats`/`actions` sidecars with this so the bridge dispatches to the matching translator.
  - **Drift policy** — the invariant that dm-assistant's copy always wins on re-import; direct Foundry-side edits
    to a bridge-imported document are not preserved.
  - **Contract version** — the dm-assistant `/foundry/*` HTTP wire-shape version, independent of both the bridge
    module version and the dm-assistant package version; the bridge refuses to import when the server's
    contract is older than its declared minimum.
  - **Object** — a DM-authored homebrew item registered in dm-assistant's Objects Library; distinct from an
    NPC's inline action-item stub, and authoritative when both exist for the same weapon/gear reference.

## Component Level Business Descriptions

### Bridge module (this repo)
- **Purpose**: Runs inside Foundry VTT as a client-side module; the only thing that talks to dm-assistant over
  HTTP and the only thing that writes Foundry documents.
- **Responsibilities**: Connection health/version-compatibility gating, DM-facing import UI (single + bulk),
  per-ruleset stat-block/item translation, Foundry document create-or-update with drift-identity matching,
  image upload proxying, folder organization, and a small exposed console/macro API surface.

### dm-assistant (external, not in this repo)
- **Purpose**: Owns campaign content generation and is the system of record for all imported data.
- **Responsibilities**: LLM-assisted content generation, the `/foundry/*` + `/campaigns` + `*-generate/saved`
  HTTP contract, and version/health reporting. Makes zero outbound calls to Foundry — the bridge only pulls.

### Campaign Codex / cc13 (external peer module, optional)
- **Purpose**: Third-party Foundry module providing richer, purpose-built sheets for Shop / Location / Faction
  (as CC "group") journals.
- **Responsibilities**: Exposes `campaignCodexAPI.convertJournalToCCSheet` / `openTOCSheet`, callable only from
  inside the Foundry process — which is the architectural reason this integration lives as a Foundry module
  rather than a dm-assistant-side feature. The bridge does not call this API directly; a bundled Foundry macro
  does, on the DM's explicit action.
