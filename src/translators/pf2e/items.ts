/**
 * PF2e (Pathfinder 2e) embedded-Items translator (bridge#48 ←
 * dm-assistant#582 PR 3).
 *
 * Consumes the structured `actions:` payload field
 * (`payload.front_matter.actions.items[]`) for PF2e campaigns and
 * produces an array of Foundry PF2e `Item` document-data objects
 * ready for `actor.createEmbeddedDocuments("Item", items)`.
 *
 * PF2e item-type discriminator (from dm-assistant
 * `npc_stats_actions_pf2e.py::PF2E_ITEM_TYPES`) maps to Foundry PF2e
 * Item types as follows:
 *
 *  | dm-a `type`     | Foundry pf2e Item `type` | Notes                                |
 *  |-----------------|---------------------------|--------------------------------------|
 *  | `strike`        | `weapon`                  | Melee or ranged; range.value > 0 = ranged |
 *  | `feat`          | `feat`                    | Passive feat or class ability        |
 *  | `spell`         | `spell`                   | Slot spell; rank stored at system.level.value |
 *  | `focus_spell`   | `spell`                   | Same Item type as `spell`; system.category.value = "focus" |
 *  | `reaction`      | `action`                  | Foundry pf2e uses `action` Item type for reactions/abilities |
 *  | `free_action`   | `action`                  | Same Item type; system.actionType.value = "free" |
 *  | `activity`      | `action`                  | Same Item type; action_cost maps to system.actions.value |
 *  | `equipment`     | `equipment`               | Worn / wielded gear                  |
 *  | `consumable`    | `consumable`              | Potion / scroll / talisman           |
 *  | `item`          | `equipment`               | Generic carried items default to equipment Item type |
 *
 * Field shape choices:
 *  - `action_cost`: maps to `system.actions.value` for actions
 *    (1/2/3), `system.actionType.value` for reactions/free actions
 *    ("reaction" / "free"). For strikes the action cost is in
 *    `system.actions.value`.
 *  - PF2e damage: `system.damageRolls` is the modern shape, but for
 *    v1 simplicity we use the older `system.damage.dice` /
 *    `system.damage.damageType` for strikes — the operator can
 *    re-roll to the modern shape in Foundry if needed. Persistent
 *    damage entries flow through to a description note.
 *  - Range: melee strikes (`range.value === 0`) set
 *    `system.range.value = 0`; ranged strikes set the increment to
 *    `system.range.increment`.
 *  - Focus spells: `system.category.value = "focus"` is the PF2e
 *    sheet's discriminator. `focus_cost` defaults to 1 for
 *    Player Core 1; we mirror whatever the upstream sent.
 *
 * Pure data — no Foundry runtime. The orchestrator threads the
 * actor's name through to the translator so weapon-like items can
 * be decorated with `"${item.name} (${actor.name})"` per the
 * Foundry compendium convention.
 *
 * Out of scope (forward-compat):
 *  - `object_slug` Objects-Library cross-reference (dm-a #581)
 *  - `compendium_source` resolution (phase 2)
 *  - Full PF2e v6.x `damageRolls` keyed-dict (only minimal damage
 *    fields populated)
 */

import { renderMarkdown } from "../../lib/markdown.js";
import { MODULE_ID }      from "../common/buildActorData.js";
import type {
  Pf2eActionItem,
  Pf2eActionItemType,
  Pf2eStatsActions,
} from "./types.js";


/** Source marker stamped on every translator-produced Item. The
 *  drop-and-replace re-import filter uses this exact value; matches
 *  the dnd5e translator's marker so the existing filter catches
 *  both. */
export const ITEM_SOURCE_MARKER = "dm-assistant";


/** Foundry pf2e Item type discriminator. Subset of the PF2e system's
 *  Item type list — only the ones produced by this translator. */
export type FoundryPf2eItemType =
  | "weapon"
  | "spell"
  | "action"
  | "feat"
  | "equipment"
  | "consumable";


/** Foundry `Item` document data shape produced by this translator.
 *  System slot is `Record<string, unknown>` because PF2e's Item
 *  system schemas are polyglot across the Item types. */
export interface Pf2eItemData {
  name:  string;
  type:  FoundryPf2eItemType;
  img?:  string;
  system: Record<string, unknown>;
  flags: {
    [MODULE_ID]: {
      slug:               string;
      source:             typeof ITEM_SOURCE_MARKER;
      origin_name?:       string;
      compendium_source?: string | null;
      object_slug?:       string | null;
      resolved_from?:     string;
      campaign_id?:       string;
      kind?:              string;
    };
  };
}


export interface BuildItemsOptions {
  /** Actor's display name. Used to decorate strike + feat item
   *  names with the suffix `${actor.name}` — matches the Foundry
   *  PF2e compendium convention. */
  actorName: string;
}


// ─── Build entry point ─────────────────────────────────────────────────────


/**
 * Translate a validated PF2e `Pf2eStatsActions` into an array of
 * Foundry pf2e v6.x embedded `Item` document-data objects.
 *
 * Returns an empty array when:
 *   - `actions.ruleset` isn't `"pf2e"` (defence — caller has already
 *     dispatched on ruleset, but we double-check at the boundary)
 *   - `actions.items` is empty
 */
export function buildPf2eItems(
  actions: Pf2eStatsActions,
  opts:    BuildItemsOptions,
): Pf2eItemData[] {
  if (actions.ruleset !== "pf2e") return [];
  return actions.items.map((item) => translateItem(item, opts));
}


// ─── Per-item translation ──────────────────────────────────────────────────


function translateItem(
  item: Pf2eActionItem,
  opts: BuildItemsOptions,
): Pf2eItemData {
  const decoratedName  = decorateName(item, opts.actorName);
  const foundryItemType = mapItemType(item.type);
  const system          = buildSystem(item, foundryItemType);

  return {
    name: decoratedName,
    type: foundryItemType,
    system,
    flags: {
      [MODULE_ID]: {
        slug:        slugifyItemName(item.name),
        source:      ITEM_SOURCE_MARKER,
        origin_name: item.name,
        compendium_source: item.compendium_source ?? null,
        object_slug:       item.object_slug       ?? null,
      },
    },
  };
}


/** Apply the naming convention. Strikes + feats get
 *  `"${item.name} (${actor.name})"`; other types stay bare. Matches
 *  the Foundry PF2e compendium convention for natural attacks and
 *  granted abilities. */
function decorateName(item: Pf2eActionItem, actorName: string): string {
  const trimmedActor = actorName.trim();
  if (!trimmedActor) return item.name;
  if (item.type === "strike" || item.type === "feat") {
    return `${item.name} (${trimmedActor})`;
  }
  return item.name;
}


function slugifyItemName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}


/** Map dm-assistant action type → Foundry PF2e Item type. */
function mapItemType(t: Pf2eActionItemType): FoundryPf2eItemType {
  switch (t) {
    case "strike":      return "weapon";
    case "spell":       return "spell";
    case "focus_spell": return "spell";
    case "reaction":    return "action";
    case "free_action": return "action";
    case "activity":    return "action";
    case "feat":        return "feat";
    case "equipment":   return "equipment";
    case "consumable":  return "consumable";
    case "item":        return "equipment";
    default:            return "feat";  // safe fallback
  }
}


/** Action-cost mapping. PF2e Foundry uses an integer count for
 *  1/2/3-action activities and a string for free / reaction. */
function _actionCostFields(cost: Pf2eActionItem["action_cost"]): {
  actions:    { value: number | null };
  actionType: { value: "action" | "reaction" | "free" | "passive" };
} {
  switch (cost) {
    case "1":        return { actions: { value: 1 }, actionType: { value: "action"   } };
    case "2":        return { actions: { value: 2 }, actionType: { value: "action"   } };
    case "3":        return { actions: { value: 3 }, actionType: { value: "action"   } };
    case "reaction": return { actions: { value: null }, actionType: { value: "reaction" } };
    case "free":     return { actions: { value: null }, actionType: { value: "free"     } };
    case "":
    default:         return { actions: { value: null }, actionType: { value: "passive"  } };
  }
}


/** Build the `system` slot for a given item, branching on the
 *  Foundry Item type. */
function buildSystem(item: Pf2eActionItem, foundryType: FoundryPf2eItemType): Record<string, unknown> {
  const baseDescription = renderMarkdown(buildDescriptionMarkdown(item));
  const traits          = item.traits ?? [];
  const actionCost      = _actionCostFields(item.action_cost);

  if (foundryType === "weapon") {
    return _buildWeaponSystem(item, baseDescription, traits, actionCost);
  }
  if (foundryType === "spell") {
    return _buildSpellSystem(item, baseDescription, traits, actionCost);
  }
  if (foundryType === "action") {
    return _buildActionSystem(item, baseDescription, traits, actionCost);
  }
  if (foundryType === "feat") {
    return _buildFeatSystem(item, baseDescription, traits, actionCost);
  }
  if (foundryType === "equipment" || foundryType === "consumable") {
    return _buildGearSystem(item, baseDescription, traits);
  }
  // Fallthrough — minimal shape so Foundry doesn't reject the doc.
  return {
    description: { value: baseDescription, gm: "" },
    traits:      { value: traits, rarity: "common" },
  };
}


/** Compose the markdown description shown in the Foundry sheet.
 *  Reactions get a "Trigger: <text>" prefix; persistent damage
 *  shows up as a footer line. Empty when both upstream description
 *  and trigger are blank. */
function buildDescriptionMarkdown(item: Pf2eActionItem): string {
  const parts: string[] = [];
  if (item.trigger?.trim()) {
    parts.push(`**Trigger:** ${item.trigger.trim()}`);
  }
  if (item.description?.trim()) {
    parts.push(item.description.trim());
  }
  if (item.frequency?.trim()) {
    parts.push(`**Frequency:** ${item.frequency.trim()}`);
  }
  const persistent = item.damage?.persistent ?? [];
  if (persistent.length > 0) {
    parts.push(`**Persistent damage:** ${persistent.join(", ")}`);
  }
  return parts.join("\n\n");
}


function _buildWeaponSystem(
  item:        Pf2eActionItem,
  description: string,
  traits:      string[],
  actionCost:  ReturnType<typeof _actionCostFields>,
): Record<string, unknown> {
  const range          = item.range ?? null;
  const rangeValue     = range?.value     ?? 0;
  const rangeIncrement = range?.increment ?? 0;
  const isRanged       = rangeValue > 0 || rangeIncrement > 0;
  const damage         = item.damage ?? null;
  const formula        = damage?.formula ?? "";
  const damageType     = damage?.types?.[0] ?? "";
  // Best-effort split of "1d8+5" into die + modifier. Foundry pf2e's
  // weapon Item splits these into `damage.dice` (count) + `damage.die`
  // (face) + `damage.modifier`. We capture the formula verbatim in
  // `system.damage.value` as a fallback for hand-tuning, then provide
  // structured fields on a best-effort basis.
  const diceMatch = formula.match(/^(\d+)d(\d+)(?:([+-]\d+))?/);
  const damageDice     = diceMatch && diceMatch[1] ? Number.parseInt(diceMatch[1], 10) : 0;
  const damageDie      = diceMatch && diceMatch[2] ? `d${diceMatch[2]}`               : "";
  const damageModifier = diceMatch && diceMatch[3] ? Number.parseInt(diceMatch[3], 10) : 0;

  return {
    description: { value: description, gm: "" },
    traits:      { value: traits, rarity: "common" },
    actions:     actionCost.actions,
    actionType:  actionCost.actionType,
    bonus:       { value: item.attack_mod ?? 0 },
    damage: {
      // Modern PF2e key — the sheet renders this directly.
      dice:       damageDice,
      die:        damageDie,
      modifier:   damageModifier,
      damageType,
      // Legacy / fallback field for hand-tuning.
      value:      formula,
      // PF2e damage categories: persistent damage is rendered into
      // the description (above) rather than via a structured field
      // in v1; the bridge translator can add it once we wire #581.
    },
    range: {
      value:     isRanged ? rangeValue     : 0,
      increment: isRanged ? rangeIncrement : 0,
      max:       0,
    },
    /** Strikes default to melee group; ranged strikes get "ranged".
     *  The PF2e sheet doesn't strictly require this but it improves
     *  the auto-derived attack-modifier rolling. */
    group:       isRanged ? "ranged" : "sword",
  };
}


function _buildSpellSystem(
  item:        Pf2eActionItem,
  description: string,
  traits:      string[],
  actionCost:  ReturnType<typeof _actionCostFields>,
): Record<string, unknown> {
  const rank      = item.rank ?? 0;
  const tradition = item.tradition ?? "";
  // Focus discriminator: `focus_spell` type OR explicit focus_cost > 0.
  const isFocus   = item.type === "focus_spell" || (item.focus_cost ?? 0) > 0;
  const damage    = item.damage ?? null;
  const range     = item.range ?? null;

  return {
    description: { value: description, gm: "" },
    traits:      { value: [...traits, ...(tradition ? [tradition] : [])], rarity: "common" },
    actions:     actionCost.actions,
    actionType:  actionCost.actionType,
    level:       { value: rank },
    // PF2e categorises spells as `spell` / `cantrip` / `focus` / `ritual`.
    category:    {
      value:
        isFocus      ? "focus"
        : rank === 0 ? "cantrip"
        :              "spell",
    },
    traditions:  { value: tradition ? [tradition] : [] },
    range:       { value: range?.value ? String(range.value) : "" },
    damage:      damage?.formula
      ? { value: { 0: { formula: damage.formula, type: { value: damage.types?.[0] ?? "" } } } }
      : { value: {} },
  };
}


function _buildActionSystem(
  item:        Pf2eActionItem,
  description: string,
  traits:      string[],
  actionCost:  ReturnType<typeof _actionCostFields>,
): Record<string, unknown> {
  return {
    description: { value: description, gm: "" },
    traits:      { value: traits, rarity: "common" },
    actions:     actionCost.actions,
    actionType:  actionCost.actionType,
    /** PF2e action Items support a `frequency` slot directly; map
     *  the free-text upstream form into a single `value` string.
     *  Foundry's structured frequency object isn't populated in v1. */
    frequency:   { value: item.frequency ?? "" },
  };
}


function _buildFeatSystem(
  item:        Pf2eActionItem,
  description: string,
  traits:      string[],
  actionCost:  ReturnType<typeof _actionCostFields>,
): Record<string, unknown> {
  return {
    description: { value: description, gm: "" },
    traits:      { value: traits, rarity: "common" },
    /** Passive feats use `actionType: passive`; granted activities
     *  (e.g. "Sudden Charge" feat that adds a 2-action activity) get
     *  the upstream's action cost. */
    actions:     actionCost.actions,
    actionType:  actionCost.actionType,
    /** `featType` is the PF2e categoriser (ancestry / class /
     *  general / skill / etc.). We default to "classfeat" — the
     *  operator can re-categorise in Foundry. */
    featType:    { value: "classfeat" },
  };
}


function _buildGearSystem(
  item:        Pf2eActionItem,
  description: string,
  traits:      string[],
): Record<string, unknown> {
  return {
    description: { value: description, gm: "" },
    traits:      { value: traits, rarity: "common" },
    quantity:    1,
    weight:      { value: 0 },
    price:       { value: { gp: 0 } },
    equipped: {
      carryType: "worn",
    },
  };
}
