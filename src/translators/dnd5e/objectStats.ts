/**
 * D&D 5e Object mechanics translator (bridge ← dm-assistant#581 v2b,
 * API contract 0.7.1).
 *
 * v2a (`objectItem.ts`) builds a narrative-only Item from a dm-a Object
 * (authored name + DM lore + image, stub `system`). v2b adds an optional
 * mechanics sidecar — `front_matter.stats` on `GET /foundry/object/{slug}`
 * — so a resolved homebrew weapon gets a working attack + damage roll.
 *
 * Rather than reimplement the dnd5e v5.x `Item.system` synthesis, this
 * adapts the `ObjectStats` sidecar into the same `ActionItemFromPayload`
 * shape the actions translator (`items.ts`, #485) consumes and reuses
 * `buildItemSystem` — one source of truth for damage parts, attack, range,
 * and the minimal weapon `activities`, so the object + actor paths never
 * drift. The object's own narrative description is preserved by the caller
 * (`objectItem.ts`); this module only contributes the mechanics slots.
 *
 * Pure data — no Foundry runtime. Absent / non-dnd5e / malformed stats →
 * the caller falls back to the v2a narrative stub (no error), matching the
 * server-side lenient merge.
 */

import { buildItemSystem } from "./items.js";
import type {
  ActionItemFromPayload,
  ActionUsesCadence,
  ObjectStatsFromPayload,
  ObjectStatsKind,
} from "./types.js";

const _OBJECT_STATS_KINDS: ReadonlySet<string> = new Set<ObjectStatsKind>([
  "weapon", "equipment", "consumable", "tool", "loot",
]);

/** Runtime guard for the untyped `front_matter.stats` passthrough. We
 *  only require the two always-present fields; the rest are optional and
 *  default-safe through the adapter. Mirrors the server's lenient merge:
 *  anything that isn't a recognisable dnd5e object-stats dict is ignored
 *  and the import stays narrative-only. */
export function isObjectStats(x: unknown): x is ObjectStatsFromPayload {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.ruleset === "string" &&
    typeof o.kind === "string" &&
    _OBJECT_STATS_KINDS.has(o.kind)
  );
}

/** dm-a rarity strings → dnd5e v5.x `system.rarity` vocabulary. dm-a
 *  uses kebab-case (`very-rare`); dnd5e expects camelCase (`veryRare`).
 *  Unknown / empty → "" (mundane). */
const _RARITY_MAP: Readonly<Record<string, string>> = {
  "common":    "common",
  "uncommon":  "uncommon",
  "rare":      "rare",
  "very-rare": "veryRare",
  "legendary": "legendary",
  "artifact":  "artifact",
};

/** dm-a uses cadence → dnd5e `system.uses.per`. dm-a's set is richer
 *  (dawn/dusk) than dnd5e's short codes; fold the rest-less cadences
 *  onto `day` as the nearest daily recharge. */
const _USES_PER_MAP: Readonly<Record<string, ActionUsesCadence>> = {
  "":           "",
  "day":        "day",
  "dawn":       "day",
  "dusk":       "day",
  "short-rest": "sr",
  "long-rest":  "lr",
  "charges":    "charges",
};

/** Adapt an `ObjectStats` sidecar into the `ActionItemFromPayload` shape
 *  so `buildItemSystem` can synthesise the dnd5e `system` mechanics. */
function objectStatsToActionItem(
  stats: ObjectStatsFromPayload,
  name:  string,
): ActionItemFromPayload {
  // Union the item-level properties (finesse / magical) with any
  // attack-level ones so they all land on `system.properties` and feed
  // the melee-vs-ranged heuristic.
  const props = [
    ...(stats.properties ?? []),
    ...(stats.attack?.properties ?? []),
  ];
  const dedupedProps = [...new Set(props)];

  const item: ActionItemFromPayload = {
    name,
    type: stats.kind,
    damage: stats.damage
      ? { formula: stats.damage.formula, types: stats.damage.types }
      : null,
    attack: stats.attack || stats.range
      ? {
          to_hit: stats.attack?.to_hit,
          range:  stats.range
            ? {
                value: stats.range.value,
                long:  stats.range.long,
                units: stats.range.units,
              }
            : undefined,
          properties: dedupedProps,
        }
      : null,
  };

  if (stats.uses) {
    item.uses = {
      max: stats.uses.max != null ? String(stats.uses.max) : "",
      per: _USES_PER_MAP[stats.uses.per ?? ""] ?? "",
    };
  }

  return item;
}

/**
 * Build the dnd5e `Item.system` mechanics block for a v2b Object.
 *
 * Returns the mechanics slots to layer onto the v2a narrative stub
 * (the caller keeps the object's authored description — this drops the
 * adapter's empty one). Returns `{}` for a non-dnd5e ruleset so the
 * import stays narrative-only.
 */
export function buildObjectStatsSystem(
  stats:      ObjectStatsFromPayload,
  objectName: string,
): Record<string, unknown> {
  if (stats.ruleset !== "dnd5e") return {};

  const system = buildItemSystem(objectStatsToActionItem(stats, objectName));

  // The object owns its narrative description (v2a); don't let the
  // adapter's empty description clobber it.
  delete system.description;

  // Object-level fields the actions schema doesn't carry.
  const rarity = stats.rarity ? _RARITY_MAP[stats.rarity] : undefined;
  if (rarity) system.rarity = rarity;

  if (stats.attunement) {
    system.attunement = "required";
    system.attuned    = false;
  }

  return system;
}
