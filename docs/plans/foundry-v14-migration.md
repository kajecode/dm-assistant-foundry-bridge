# Foundry v13 → v14 migration — decision doc

**SPIKE:** #33 · **Implementation umbrella:** #34 · **Cross-repo:**
`kajecode/dm-assistant#528` (companion contract refresh — see
"Recommendation" for status) · **Date:** 2026-05-20

## TL;DR — SHIP NOW

The bridge is **already coded against v13 idioms that v14 inherits.**
Of every v14 breaking change found in the release notes and v14
Prototype 1 announcement, **none touch the bridge's actual API
surface.** The migration collapses to a single ~3-line change:

```jsonc
// module.json
"compatibility": {
  "minimum":  "13",     // unchanged — keep v13 support
  "verified": "14",     // was "13"
  "maximum":  "14"      // was "13" — owner's call on holding open-ended
}
```

…plus a hardware smoke against a real v14 instance to validate the
full import surface (npc / shop / location / faction / family /
creature / object / lore) and the import picker UI. **No translator
rewrites. No dm-a contract change. No CC integration changes.**

The pre-filed sub-tickets in **#34**'s expected-children list
(translator/actor, translator/item, translator/journal, deps bumps)
are **not needed.** **`kajecode/dm-assistant#528`** (templates / contract
refresh) can be **closed unworked** — there is no contract drift.

## Why so clean

Three things landed in v13 that pre-paid the v14 migration:

1. **DialogV2 + ApplicationV2.** The bridge migrated to
   `foundry.applications.api.DialogV2` already; the only UI surface
   left is the status chip + scoped import buttons, mounted via
   direct DOM (no `Application` subclass to migrate at all).
2. **Namespaced `FilePicker`.** `upload.ts` already resolves
   `foundry.applications.apps.FilePicker.implementation` first, with
   the legacy global as fallback — v14 dropping the global is a no-op
   for us.
3. **`_stats.compendiumSource`.** `compendiumResolve.ts` (largest API
   surface in the bridge at 525 LOC) already prefers
   `_stats.compendiumSource` over the v11-deprecated
   `flags.core.sourceId`.

And by good luck (or careful design):
- The bridge never touches the Document types v14 removed
  (`MeasuredTemplate`) or reshaped (`RegionDocument`, `RectangleShapeData`,
  `TileDocument` anchors, Canvas `layerClass`, `ClockwiseSweepPolygonConfig`,
  `SceneControls#tool`).
- The bridge never calls the utility helpers v14 deprecated
  (`foundry.utils.objectsEqual` → `equals`, `parseHTML` semantics).
- The bridge never uses `ActiveEffect.legacyTransferral` or the
  special `-=` / `==` operators in `updateSource()`.
- The bridge never reads or writes `template.json`-driven system
  schemas (it just hands plain objects to `Actor.create` /
  `actor.update`); the v14 deprecation of legacy template.json affects
  the **dnd5e system**, not us.
- The bridge never touches advancement data, the bastion chat-message
  types, vehicle sheets, or `NPCData#getGear` — the four dnd5e 5.3.0
  breakages.

Verification: `grep -rn "objectsEqual\|parseHTML\|MeasuredTemplate\|
RegionShape\|ClockwiseSweep\|legacyTransferral\|updateSource.*-=\|
updateSource.*==" src/` returns zero matches.

The one dnd5e-system shape change the bridge **does** touch — senses
moving from top-level `attributes.senses` to nested
`attributes.senses.ranges` — was already implemented forward:
`src/translators/dnd5e/statsBlock.ts:214-221` emits
`senses: { ranges: { darkvision, blindsight, tremorsense, truesight }, units }`
which is the dnd5e 5.3.0+ shape.

## Risk areas inventoried

The full investigation checklist from #33, with status:

| # | Area | v14 change | Bridge status | Risk |
|---|---|---|---|---|
| 1 | `module.json compatibility` | new tags, otherwise same shape | needs the verified/maximum bump | none |
| 2 | Hooks | `renderPlayers` retained, `renderPlayerList` may finally retire | dual-hooked already (`index.ts:210-213`) | none |
| 3 | `game.settings.register` | unchanged | unchanged | none |
| 4 | Actor CRUD (`Actor.create`, `actor.update`, embedded items) | API stable | unchanged | none |
| 5 | Item CRUD | API stable | unchanged | none |
| 6 | JournalEntry / Pages | API stable | unchanged | none |
| 7 | `FilePicker` namespace | v12-era global is dropped | already dual-pathed | none |
| 8 | DialogV2 | shape stable in v13 / v14 | unchanged | none |
| 9 | `ui.notifications` | stable | unchanged | none |
| 10 | Compendium APIs (`game.packs`, `pack.getDocument`, `fromUuid`, `toObject`) | stable | unchanged | none |
| 11 | `_stats.compendiumSource` | hard enforcement | already preferred | none |
| 12 | Campaign Codex peer | CC **4.0.5 verified on v14** | not yet wired (zero-risk surface) | none |
| 13 | dnd5e system peer | **5.3.0+ required for v14** | senses-shape already migrated; nothing else the bridge touches changed | none |
| 14 | Active Effects schema | `legacyTransferral` removed | bridge never wrote AE legacy data | none |
| 15 | DataModel `updateSource` operators | `-=` / `==` deprecated | bridge never uses these | none |
| 16 | Canvas / Region / Scene Documents | various changes | bridge never touches | none |

## Recommendation

**SHIP NOW** as a single bridge release (proposed `v0.12.0`):

1. Update `module.json` `compatibility.verified` to `"14"` (and
   `maximum` to `"14"` if we want to keep the range tight; otherwise
   drop `maximum` entirely — the v13 entry has `"13"` so this is a
   stylistic call).
2. Bump `min-api-contract-version` if any dm-a-side change ships at
   the same time (today: no — dm-a is at contract 0.7.0 and there's
   no v14-driven change pending). Stay at **0.7.0**.
3. Hardware smoke against a real Foundry v14.x instance + dnd5e ≥5.3.0
   + CC 4.0.5:
   - Test Connection green
   - Import each kind from a populated dm-a campaign:
     npc / pc / shop / location / faction / family / creature / object / lore
   - Status chip mounts on `renderPlayers` in v14
   - Compendium resolution for an object with a known compendium pack
   - FilePicker upload of a portrait
4. If anything surfaces during smoke, **then** file targeted
   sub-tickets under #34 — but the audit suggests this is unlikely.

### Drop v13 support? **No, not yet.**

Keep `compatibility.minimum: "13"`. The dual-hook for
`renderPlayerList` and the namespaced/legacy FilePicker resolver are
small enough not to be worth the maintenance saving, and there's no
v14-only API the bridge needs that would justify dropping v13. Revisit
once Foundry v15 enters preview or a real v14-only feature lands.

## What happens to the pre-filed tickets

- **#33 (this SPIKE):** close on landing this doc.
- **#34 (impl umbrella):** scope collapses to "bump module.json +
  smoke." Either re-purpose #34 as the single PR ticket, or close
  #34 and file a fresh `chore: bump compatibility to Foundry v14`
  ticket. **Recommended: re-purpose #34** — re-title and trim its
  body to the actual scope.
- **`kajecode/dm-assistant#528`** (templates / contract refresh): **close
  unworked** with a comment pointing to this doc. No contract change
  needed. (If we ever do migrate to write new v14-specific actor /
  journal fields, file a fresh ticket then.)

## References

- v14 release status: [Foundry VTT releases](https://foundryvtt.com/releases/)
  — stable since April 2026, current patch v14.360
- v14 Prototype 1 breaking changes: [14.349 release notes](https://foundryvtt.com/releases/14.349)
- dnd5e v14-compatible release: [dnd5e 5.3.0](https://github.com/foundryvtt/dnd5e/releases/tag/release-5.3.0)
  (minimum for v14; latest 5.3.3 as of May 2026)
- Campaign Codex 4.0.5 verified on v14: [foundryvtt.com/packages/campaign-codex](https://foundryvtt.com/packages/campaign-codex)
- Bridge audit (SPIKE #33 internal): every Foundry API call site
  surveyed; 6067 LOC total, of which actual Foundry-API surface is
  ~1900 LOC (translators are pure data builders, no API calls)
