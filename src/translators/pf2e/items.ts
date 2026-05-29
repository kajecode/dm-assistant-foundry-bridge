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
  Pf2eSpellcasting,
  Pf2eStatsActions,
  Pf2eTradition,
} from "./types.js";


/** Source marker stamped on every translator-produced Item. The
 *  drop-and-replace re-import filter uses this exact value; matches
 *  the dnd5e translator's marker so the existing filter catches
 *  both. */
export const ITEM_SOURCE_MARKER = "dm-assistant";


/** Foundry pf2e Item type discriminator. PF2e NPCs (Actor.type=npc)
 *  embed Item.type=`melee` for both melee AND ranged natural attacks
 *  (the in-item `system.weaponType.value` is the discriminator
 *  inside). Item.type=`weapon` is the carried-gear sibling — bridge
 *  emits a paired `weapon` Item alongside each `melee` strike so
 *  the NPC's Inventory tab shows the weapon under "Weapons & Shields".
 *  Item.type=`action` covers granted abilities / reactions /
 *  activities — NOT `feat`, which is PC-only.
 *  `spellcastingEntry` is the parent Item that hosts spell lists on
 *  the Spells tab; spells link to it via `system.location.value` (#48
 *  Phase 2). */
export type FoundryPf2eItemType =
  | "melee"
  | "weapon"
  | "spell"
  | "spellcastingEntry"
  | "action"
  | "equipment"
  | "consumable";


/** Foundry `Item` document data shape produced by this translator.
 *  System slot is `Record<string, unknown>` because PF2e's Item
 *  system schemas are polyglot across the Item types.
 *  `_id` is optional — set when the translator needs the Item to be
 *  referenced by another Item (e.g. a spell's `system.location.value`
 *  pointing at its parent SpellcastingEntry's `_id`). Foundry
 *  `createEmbeddedDocuments` respects pre-set `_id` so long as it's
 *  a valid 16-char alphanumeric string. */
export interface Pf2eItemData {
  _id?:  string;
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

  /** Actor-level spellcasting summary from the stats sidecar (#48
   *  Phase 2). When present and the actions sidecar contains spell
   *  items, the translator emits SpellcastingEntry Items and links
   *  each spell to its parent entry via `system.location.value`. */
  spellcasting?: Pf2eSpellcasting;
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
 *
 * Phase 2 (#48): when the payload contains spells AND the caller
 * threaded `opts.spellcasting` from the stats sidecar, the output is
 * prepended with up to two `spellcastingEntry` Items — one tradition
 * entry (prepared/spontaneous/innate) and one focus entry — and each
 * spell Item's `system.location.value` is set to the matching entry's
 * pre-minted `_id`. Without these entries Foundry's Spells tab
 * renders empty even when spell Items embed cleanly.
 */
export function buildPf2eItems(
  actions: Pf2eStatsActions,
  opts:    BuildItemsOptions,
): Pf2eItemData[] {
  if (actions.ruleset !== "pf2e") return [];

  // Phase-1 pass: assign a pre-minted Foundry _id to every spell item
  // (and remember which dm-a action it came from) so we can build the
  // SpellcastingEntries' `slots.slotN.prepared` arrays AND the
  // spells' `system.location.value` references against the same IDs.
  // Non-spell items get IDs minted lazily inside translateItem.
  const spellIdMap = new Map<Pf2eActionItem, string>();
  for (const item of actions.items) {
    if (item.type === "spell" || item.type === "focus_spell") {
      spellIdMap.set(item, _randomFoundryId());
    }
  }

  // Build (up to two) SpellcastingEntry Items from the stats
  // spellcasting summary + the per-spell items. Entries are emitted
  // FIRST so the Foundry sheet's Spells tab finds its parents before
  // resolving child-spell links.
  const entries = _buildSpellcastingEntries(actions.items, spellIdMap, opts);
  const out: Pf2eItemData[] = [...entries];

  for (const item of actions.items) {
    const translated = translateItem(item, opts, spellIdMap, entries);
    out.push(translated);
    // For strikes, ALSO emit a paired weapon Item so the carried
    // weapon shows up in the Inventory tab's "Weapons & Shields"
    // section. The `melee` Item handles the Strikes section
    // (the rollable attack); the `weapon` Item handles inventory
    // visibility. PF2e bestiary NPCs that wield real weapons often
    // have this pair; natural attacks (claws, bites) wouldn't, but
    // the cost of an unwanted weapon entry for a natural-attack
    // case is low and the operator can delete it.
    if (item.type === "strike") {
      out.push(_buildPairedWeaponItem(item, opts));
    }
  }
  return out;
}


/** Companion weapon Item for a strike — distinct from the `melee`
 *  Item the strike produces. The `weapon` Item carries inventory
 *  semantics (bulk, price, quantity, equipped state) but does NOT
 *  roll the attack; the `melee` sibling does that. */
function _buildPairedWeaponItem(
  item: Pf2eActionItem,
  _opts: BuildItemsOptions,
): Pf2eItemData {
  const damage     = item.damage ?? null;
  const formula    = damage?.formula ?? "";
  const damageType = damage?.types?.[0] ?? "bludgeoning";
  const isRanged   = _isRangedStrike(item);
  const traits     = item.traits ?? [];

  // PF2e weapon damage shape (different from melee Item's
  // damageRolls). Best-effort split of "1d6-1" into dice/die/modifier.
  const diceMatch = formula.match(/^(\d+)d(\d+)(?:([+-]\d+))?/);
  const dice      = diceMatch?.[1] ? Number.parseInt(diceMatch[1], 10) : 1;
  const die       = diceMatch?.[2] ? `d${diceMatch[2]}`                : "d6";

  return {
    name: item.name,
    type: "weapon",
    system: {
      description: { value: "", gm: "" },
      traits: {
        value:        traits,
        otherTags:    [],
        rarity:       "unique",
      },
      damage: {
        dice,
        die,
        damageType,
        // PF2e weapon `damage.modifier` is for the weapon's base
        // bonus; leave 0 — the bridge can't reliably split prose
        // damage like "1d6-1" into dice + Strength bonus.
        modifier: 0,
      },
      bonus:       { value: 0 },
      bonusDamage: { value: 0 },
      splashDamage:{ value: 0 },
      group:       isRanged ? "bow" : "club",
      category:    "simple",
      hands:       isRanged ? "1" : "1",
      reload:      { value: "" },
      range:       isRanged ? 30 : null,
      MAP:         { value: "" },
      runes:       { potency: 0, striking: 0, property: [] },
      preciousMaterial: { value: null },
      property1:   { value: "" },
      property2:   { value: "" },
      property3:   { value: "" },
      property4:   { value: "" },
      // PhysicalItem fields
      usage:       { value: isRanged ? "held-in-two-hands" : "held-in-one-hand" },
      bulk:        { value: 1 },
      quantity:    1,
      price:       { value: { gp: 0 } },
      weight:      { value: 0 },
      equipped:    { carryType: "held", handsHeld: 1, inSlot: true },
    },
    flags: {
      [MODULE_ID]: {
        slug:        `${slugifyItemName(item.name)}-weapon`,
        source:      ITEM_SOURCE_MARKER,
        origin_name: item.name,
        compendium_source: null,
        object_slug:       null,
      },
    },
  };
}


/** Bridge-side helper: convert the stats sidecar's carried-items
 *  string list into bare PF2e equipment Items (#48 follow-up).
 *
 *  The dm-assistant Pf2eStatsBlock.items field is a free-text array
 *  ("staff of evocation", "spellbook", etc.) — separate from the
 *  actions sidecar which carries mechanical action items. The
 *  Foundry PF2e sheet's Inventory tab renders embedded Item
 *  documents only, so the strings need to become Item docs.
 *
 *  Each string produces a single equipment Item with bare-minimum
 *  required PhysicalItem fields populated (per
 *  `~/git/pf2e/src/module/item/equipment/data.ts`). The operator
 *  can hand-edit prices / bulk / quantity in Foundry after import.
 *
 *  `opts` is reserved for future name decoration; v1 leaves names
 *  bare (PF2e bestiary convention for carried gear). */
export function buildPf2eCarriedItems(
  items:  string[],
  _opts:  BuildItemsOptions,
): Pf2eItemData[] {
  return items
    .map((name) => name.trim())
    .filter((name) => name.length > 0)
    .map((name): Pf2eItemData => ({
      name,
      type: "equipment",
      system: {
        description: { value: "", gm: "" },
        traits: {
          value:     [],
          rarity:    "common",
          otherTags: [],
        },
        usage:    { value: "worn" },
        invested: true,
        bulk:     { value: 0 },
        quantity: 1,
        price:    { value: { gp: 0 } },
        weight:   { value: 0 },
      },
      flags: {
        [MODULE_ID]: {
          slug:        slugifyItemName(name),
          source:      ITEM_SOURCE_MARKER,
          origin_name: name,
          compendium_source: null,
          object_slug:       null,
        },
      },
    }));
}


// ─── Per-item translation ──────────────────────────────────────────────────


function translateItem(
  item:        Pf2eActionItem,
  opts:        BuildItemsOptions,
  spellIdMap:  Map<Pf2eActionItem, string>,
  entries:     Pf2eItemData[],
): Pf2eItemData {
  const decoratedName  = decorateName(item, opts.actorName);
  const foundryItemType = mapItemType(item.type, item);
  // Phase 2 (#48): spells need their `system.location.value` set to
  // the parent SpellcastingEntry's _id so the Spells tab renders.
  // Pick tradition entry for regular spells, focus entry for focus
  // spells; null when no matching entry was emitted.
  const parentEntryId = (item.type === "spell" || item.type === "focus_spell")
    ? _findParentEntryId(item, entries)
    : null;
  const system = buildSystem(item, foundryItemType, item.type, parentEntryId);
  const preMintedId = spellIdMap.get(item);

  return {
    ...(preMintedId ? { _id: preMintedId } : {}),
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


/** Pick the parent SpellcastingEntry _id for a given spell item.
 *  Focus spells (type=focus_spell OR focus_cost > 0) link to the
 *  focus entry; ordinary spells link to the tradition entry. Returns
 *  null when no matching entry was emitted — the spell still creates
 *  cleanly but won't render on the Spells tab until manually moved. */
function _findParentEntryId(
  item:    Pf2eActionItem,
  entries: Pf2eItemData[],
): string | null {
  const isFocus = item.type === "focus_spell" || (item.focus_cost ?? 0) > 0;
  for (const entry of entries) {
    if (entry.type !== "spellcastingEntry") continue;
    const prepared = (entry.system as { prepared?: { value?: string } }).prepared;
    const preparedVal = prepared?.value ?? "";
    if (isFocus && preparedVal === "focus") return entry._id ?? null;
    if (!isFocus && preparedVal !== "focus") return entry._id ?? null;
  }
  return null;
}


/** Apply the naming convention. Strikes get
 *  `"${item.name} (${actor.name})"` to match the PF2e bestiary
 *  natural-attack convention; other types stay bare. */
function decorateName(item: Pf2eActionItem, actorName: string): string {
  const trimmedActor = actorName.trim();
  if (!trimmedActor) return item.name;
  if (item.type === "strike") {
    return `${item.name} (${trimmedActor})`;
  }
  return item.name;
}


function slugifyItemName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}


/** Map dm-assistant action type → Foundry PF2e Item type. All
 *  strikes (melee + ranged) use Foundry Item.type=`melee`; the
 *  in-item `weaponType.value` discriminates. */
function mapItemType(t: Pf2eActionItemType, _item: Pf2eActionItem): FoundryPf2eItemType {
  switch (t) {
    case "strike":      return "melee";
    case "spell":       return "spell";
    case "focus_spell": return "spell";
    case "reaction":    return "action";
    case "free_action": return "action";
    case "activity":    return "action";
    case "feat":        return "action";   // PF2e NPCs use Item.action for granted abilities
    case "equipment":   return "equipment";
    case "consumable":  return "consumable";
    case "item":        return "equipment";
    default:            return "action";   // safe NPC-compatible fallback
  }
}


/** Range-based discriminator for strikes — melee strikes have
 *  `range.value === 0` (or no range block at all); anything with a
 *  positive value or increment is a ranged strike. The Foundry
 *  Item type stays `melee`; only `system.weaponType.value` switches. */
function _isRangedStrike(item: Pf2eActionItem): boolean {
  const r = item.range;
  if (!r) return false;
  return (r.value ?? 0) > 0 || (r.increment ?? 0) > 0;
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
 *  Foundry Item type. `sourceType` is the original dm-assistant
 *  action type (strike/focus_spell/etc.) which carries info beyond
 *  the Foundry type (e.g. focus_spell vs spell discriminator).
 *  `parentEntryId` is the SpellcastingEntry `_id` a spell links to
 *  via `system.location.value` (#48 Phase 2); null for non-spells
 *  or when no entry was emitted. */
function buildSystem(
  item:          Pf2eActionItem,
  foundryType:   FoundryPf2eItemType,
  sourceType:    Pf2eActionItemType,
  parentEntryId: string | null,
): Record<string, unknown> {
  const baseDescription = renderMarkdown(buildDescriptionMarkdown(item));
  const traits          = item.traits ?? [];
  const actionCost      = _actionCostFields(item.action_cost);

  if (foundryType === "melee") {
    return _buildStrikeSystem(item, baseDescription, traits);
  }
  if (foundryType === "spell") {
    return _buildSpellSystem(item, baseDescription, traits, actionCost, sourceType, parentEntryId);
  }
  if (foundryType === "action") {
    return _buildActionSystem(item, baseDescription, traits, actionCost);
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


/** NPC strike system shape (Foundry pf2e Item.type=`melee`, which
 *  PF2e uses for BOTH melee AND ranged NPC strikes — `weaponType.value`
 *  is the in-item discriminator). PF2e v6.x schema (from
 *  `foundryvtt/pf2e/src/module/item/melee/data.ts`):
 *
 *    REQUIRED:
 *    - system.bonus.value: integer (attack modifier)
 *    - system.damageRolls: Record<key, {damage: string, damageType: string, category: string | null}>
 *    - system.traits.value: string[] (NPCAttackTrait[] but lenient at runtime)
 *    - system.traits.otherTags: string[]
 *    - system.attackEffects.value: string[]
 *
 *  Missing any of these makes the Foundry Item.create() reject the
 *  doc — which is why my earlier `weapon`-type emission dropped on
 *  embed. */
/** NPC strike system shape — PF2e v6.x melee Item schema from
 *  `~/git/pf2e/src/module/item/melee/data.ts`. The Item.type stays
 *  `"melee"` for BOTH melee and ranged natural attacks; the
 *  range-increment field is the in-item discriminator:
 *    - melee strikes: range omitted / increment null
 *    - ranged strikes: range.increment set to the per-step distance
 *
 *  REQUIRED fields per the schema:
 *    - description.{value, gm}
 *    - traits.{value, otherTags}
 *    - action: "strike" (the only NPC strike value)
 *    - bonus.value (attack modifier)
 *    - damageRolls (Record<key, {damage, damageType, category}>)
 *    - attackEffects.value
 *    - subjectToMAP (boolean — strikes are MAP-eligible)
 *
 *  Missing any required field makes the embed silently drop. */
function _buildStrikeSystem(
  item:        Pf2eActionItem,
  description: string,
  traits:      string[],
): Record<string, unknown> {
  const damage     = item.damage ?? null;
  const formula    = damage?.formula ?? "";
  const damageType = damage?.types?.[0] ?? "bludgeoning";
  // damageRolls keys are arbitrary strings; we use "0" to keep the
  // dict shape compact. The PF2e schema's category field is
  // required-nullable; null means "ordinary damage" (not persistent
  // / precision / splash).
  const damageRolls: Record<string, { damage: string; damageType: string; category: string | null }> = formula
    ? { 0: { damage: formula, damageType, category: null } }
    : {};

  const range          = item.range ?? null;
  const rangeIncrement = range?.increment ?? range?.value ?? 0;
  const isRanged       = _isRangedStrike(item);

  // PF2e v6.x interprets a present `range` block (even with null
  // increment) as a RANGED strike — the sheet's Strikes section
  // labels it ranged and routes the attack through the ranged-
  // attack path. Melee strikes must OMIT the range block entirely
  // (not send {increment: null}); only ranged strikes carry it.
  const baseSystem: Record<string, unknown> = {
    description:    { value: description, gm: "" },
    traits: {
      value:        traits,
      otherTags:    [],
    },
    action:         "strike",
    bonus:          { value: item.attack_mod ?? 0 },
    damageRolls,
    attackEffects:  { value: [] },
    subjectToMAP:   true,
  };
  if (isRanged) {
    baseSystem.range = {
      increment: rangeIncrement || null,
      max:       null,
    };
  }
  return baseSystem;
}


/** PF2e Spell Item (`Item.type = "spell"`) — schema from
 *  `~/git/pf2e/src/module/item/spell/data.ts`. This is large because
 *  the Spell schema carries many required fields (target / range /
 *  time / duration / cost / counteraction / etc).
 *
 *  Phase 2 (#48): `system.location.value` carries the parent
 *  SpellcastingEntry `_id` so the Spells tab renders the spell under
 *  the right entry. Null when no entry was emitted — the doc still
 *  creates cleanly but won't show on the Spells tab until manually
 *  moved.
 *
 *  Tradition handling: focus spells get `traits.traditions = []`
 *  intentionally — PF2e v8's spell `_preUpdate` hook unconditionally
 *  clears traditions on focus spells (spell/document.ts:1172-1178),
 *  so the parent focus SpellcastingEntry's `tradition.value` is the
 *  source of truth at sheet-render time. */
function _buildSpellSystem(
  item:          Pf2eActionItem,
  description:   string,
  traits:        string[],
  actionCost:    ReturnType<typeof _actionCostFields>,
  sourceType:    Pf2eActionItemType,
  parentEntryId: string | null,
): Record<string, unknown> {
  const rank      = item.rank ?? 0;
  const tradition = item.tradition ?? "";
  const isFocus   = sourceType === "focus_spell" || (item.focus_cost ?? 0) > 0;
  const isCantrip = !isFocus && rank === 0;
  const damage    = item.damage ?? null;
  const range     = item.range ?? null;

  const sysTraits = [...traits];
  if (isFocus)   sysTraits.push("focus");
  if (isCantrip) sysTraits.push("cantrip");

  // Focus spells: PF2e v8 strips `traits.traditions` in spell
  // `_preUpdate` (spell/document.ts:1172-1178) regardless of whether
  // the spell links to a tradition. Emit `[]` upfront so the on-disk
  // value matches the post-migration value — the parent focus
  // SpellcastingEntry's `tradition.value` carries the real tradition
  // at render time.
  const traditions: string[] = isFocus ? [] : (tradition ? [tradition] : []);

  // Damage: PF2e Spell uses `system.damage` (NOT damageRolls like
  // strikes) — Record<key, {formula, type, category, ...}>.
  const damageBlock: Record<string, unknown> = damage?.formula
    ? {
        0: {
          formula:   damage.formula,
          type:      damage.types?.[0] ?? "untyped",
          category:  null,
          materials: [],
          applyMod:  false,
        },
      }
    : {};

  return {
    description: { value: description, gm: "" },
    traits: {
      value:      sysTraits,
      traditions,
      rarity:     "common",
      otherTags:  [],
    },
    level:        { value: rank === 0 ? 1 : rank },   // PF2e spell level minimum is 1
    requirements: "",
    target:       { value: "" },
    range:        { value: range?.value ? `${range.value} feet` : "" },
    area:         null,
    time: {
      value:
        actionCost.actions.value === 1 ? "1 action"
        : actionCost.actions.value === 2 ? "2 actions"
        : actionCost.actions.value === 3 ? "3 actions"
        : actionCost.actionType.value === "reaction" ? "reaction"
        : actionCost.actionType.value === "free"     ? "free action"
        : "",
    },
    duration:  { value: "", sustained: false },
    cost:      { value: "" },
    counteraction: false,
    defense:   null,
    damage:    damageBlock,
    location: {
      value:             parentEntryId,
      signature:         false,
      heightenedLevel:   null,
      autoHeightenLevel: isCantrip || isFocus ? null : null,
    },
    ritual: null,
  };
}


// ─── SpellcastingEntry emission (#48 Phase 2) ──────────────────────────────


/** Mint a 16-char base62 Foundry-style ID. Uses Web Crypto when
 *  available (browser + Foundry runtime); falls back to Math.random
 *  for vitest where `crypto.getRandomValues` may be unstubbed. The
 *  charset matches `foundry.utils.randomID` (a-z, A-Z, 0-9) so a
 *  bridge-side-minted _id is indistinguishable from a Foundry-minted
 *  one at the createEmbeddedDocuments boundary. */
function _randomFoundryId(): string {
  const charset = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const len = 16;
  let out = "";
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(len);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < len; i++) {
      out += charset[bytes[i]! % charset.length];
    }
    return out;
  }
  for (let i = 0; i < len; i++) {
    out += charset[Math.floor(Math.random() * charset.length)];
  }
  return out;
}


/** Build up to two SpellcastingEntry Items from the spell items in
 *  the actions sidecar + the actor-level spellcasting summary in the
 *  stats sidecar.
 *
 *  Output rules:
 *   - Tradition entry (prepared/spontaneous/innate) emitted iff at
 *     least one `type=spell` item exists. Slot counts come from the
 *     count of prepared spells per rank in the actions sidecar.
 *   - Focus entry (prepared.value="focus") emitted iff at least one
 *     `type=focus_spell` item exists. Slots stay empty — focus
 *     spells don't use rank slots, they use the focus pool from
 *     `system.resources.focus` on the actor.
 *   - Both entries draw their `spelldc` (DC + spell attack) from
 *     `opts.spellcasting`. When missing, the entry still emits with
 *     zeroes so the Spells tab structure is correct and the operator
 *     can hand-edit. */
function _buildSpellcastingEntries(
  items:       readonly Pf2eActionItem[],
  spellIdMap:  Map<Pf2eActionItem, string>,
  opts:        BuildItemsOptions,
): Pf2eItemData[] {
  const spells      = items.filter((i) => i.type === "spell");
  const focusSpells = items.filter((i) => i.type === "focus_spell");
  if (spells.length === 0 && focusSpells.length === 0) return [];

  const meta      = opts.spellcasting ?? {};
  const tradition: Pf2eTradition = meta.tradition ?? "";
  const style     = meta.style ?? "prepared";  // default for NPCs
  const dc        = meta.dc ?? 0;
  const attack    = meta.attack ?? 0;

  const out: Pf2eItemData[] = [];

  if (spells.length > 0) {
    out.push(_buildTraditionEntry(spells, spellIdMap, tradition, style, dc, attack));
  }
  if (focusSpells.length > 0) {
    out.push(_buildFocusEntry(tradition, dc, attack));
  }
  return out;
}


/** Build the tradition-bound SpellcastingEntry. For prepared casters
 *  the slots' `prepared` array enumerates the spell `_id` references
 *  per rank; for spontaneous casters the prepared array stays empty
 *  (spontaneous casters draw from spells known, not per-day prep). */
function _buildTraditionEntry(
  spells:     readonly Pf2eActionItem[],
  spellIdMap: Map<Pf2eActionItem, string>,
  tradition:  Pf2eTradition,
  style:      string,
  dc:         number,
  attack:     number,
): Pf2eItemData {
  const slots = _buildPreparedSlots(spells, spellIdMap, style);
  const name  = _formatEntryName(tradition, style);

  return {
    _id:  _randomFoundryId(),
    name,
    type: "spellcastingEntry",
    system: {
      ability:           { value: "" },                   // NPCs leave empty; actor stats drive
      spelldc:           { dc, value: attack, mod: 0 },
      tradition:         { value: tradition },
      prepared:          { value: style },
      showSlotlessLevels: { value: false },
      proficiency:       { slug: "", value: 0 },
      autoHeightenLevel: { value: null },
      slots,
      traits: { value: [], otherTags: [], rarity: "common" },
    },
    flags: {
      [MODULE_ID]: {
        slug:   `spellcasting-${tradition || "unknown"}-${style}`,
        source: ITEM_SOURCE_MARKER,
        origin_name: name,
        compendium_source: null,
        object_slug:       null,
      },
    },
  };
}


/** Build the focus-pool SpellcastingEntry. Focus spells don't use
 *  rank slots so `slots` stays empty — the focus pool is the
 *  actor-level `system.resources.focus` field on the NPC. Tradition
 *  inherits the actor's main tradition (bestiary convention; cf.
 *  aasimar-redeemer's "Champion Devotion Spells" carrying
 *  tradition.value=divine despite being a focus entry). */
function _buildFocusEntry(
  tradition: Pf2eTradition,
  dc:        number,
  attack:    number,
): Pf2eItemData {
  return {
    _id:  _randomFoundryId(),
    name: "Focus Spells",
    type: "spellcastingEntry",
    system: {
      ability:           { value: "" },
      spelldc:           { dc, value: attack, mod: 0 },
      tradition:         { value: tradition },
      prepared:          { value: "focus" },
      showSlotlessLevels: { value: false },
      proficiency:       { slug: "", value: 0 },
      autoHeightenLevel: { value: null },
      slots:             {},
      traits: { value: [], otherTags: [], rarity: "common" },
    },
    flags: {
      [MODULE_ID]: {
        slug:   "spellcasting-focus",
        source: ITEM_SOURCE_MARKER,
        origin_name: "Focus Spells",
        compendium_source: null,
        object_slug:       null,
      },
    },
  };
}


/** Group spells by rank → build the `slots.slotN` map. Prepared
 *  casters: `prepared` is the ordered list of spell _ids at that
 *  rank; `max` is the count. Spontaneous casters: `prepared` stays
 *  empty (spells known live in the spell items themselves); `max`
 *  still uses the count as a best-effort spells-per-day approximation
 *  the operator can correct in Foundry. */
function _buildPreparedSlots(
  spells:     readonly Pf2eActionItem[],
  spellIdMap: Map<Pf2eActionItem, string>,
  style:      string,
): Record<string, { max: number; prepared: { id: string }[] }> {
  const byRank = new Map<number, Pf2eActionItem[]>();
  for (const s of spells) {
    const rank = s.rank ?? 0;
    if (!byRank.has(rank)) byRank.set(rank, []);
    byRank.get(rank)!.push(s);
  }
  const out: Record<string, { max: number; prepared: { id: string }[] }> = {};
  for (const [rank, group] of byRank) {
    const slotKey = `slot${rank}`;
    const ids = group.map((s) => spellIdMap.get(s)).filter((id): id is string => Boolean(id));
    out[slotKey] = {
      max:      ids.length,
      prepared: style === "prepared" ? ids.map((id) => ({ id })) : [],
    };
  }
  return out;
}


/** "Arcane Prepared Spells" / "Divine Spontaneous Spells" / etc. —
 *  the conventional bestiary entry name. Falls back to a tradition-
 *  free name when the upstream omitted it. */
function _formatEntryName(tradition: Pf2eTradition, style: string): string {
  const traditionWord = tradition
    ? tradition.charAt(0).toUpperCase() + tradition.slice(1)
    : "";
  const styleWord = style.charAt(0).toUpperCase() + style.slice(1);
  if (traditionWord) return `${traditionWord} ${styleWord} Spells`;
  return `${styleWord} Spells`;
}


/** PF2e action Item (Item.type=`action`) for reactions / free
 *  actions / activities / NPC granted abilities. Schema from
 *  `~/git/pf2e/src/module/item/action/data.ts`:
 *    - traits.{value, otherTags} REQUIRED
 *    - actionType.value REQUIRED (passive / action / reaction / free)
 *    - actions.value REQUIRED (1/2/3 or null for passive/reaction/free)
 *    - category OPTIONAL (offensive / defensive / null)
 *    - frequency OPTIONAL ({value, max, per})
 *
 *  Frequency is left null when the upstream prose didn't specify;
 *  PF2e expects null rather than empty-object. */
function _buildActionSystem(
  item:        Pf2eActionItem,
  description: string,
  traits:      string[],
  actionCost:  ReturnType<typeof _actionCostFields>,
): Record<string, unknown> {
  return {
    description: { value: description, gm: "" },
    traits: {
      value:     traits,
      otherTags: [],
    },
    actionType: actionCost.actionType,
    actions:    actionCost.actions,
    category:   null,
    frequency:  null,
    deathNote:  false,
    selfEffect: null,
  };
}


/** Equipment / consumable Item. PF2e v6.x PhysicalItem schema
 *  requires several inherited fields — quantity, bulk, price,
 *  usage, invested. Minimum viable shape so the item creates +
 *  shows up in the Inventory tab. */
function _buildGearSystem(
  _item:       Pf2eActionItem,
  description: string,
  traits:      string[],
): Record<string, unknown> {
  return {
    description: { value: description, gm: "" },
    traits: {
      value:     traits,
      rarity:    "common",
      otherTags: [],
    },
    usage:       { value: "worn" },
    invested:    true,
    bulk:        { value: 0 },
    quantity:    1,
    price:       { value: { gp: 0 } },
    weight:      { value: 0 },
  };
}
