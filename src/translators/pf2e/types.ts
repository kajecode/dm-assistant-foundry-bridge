/**
 * Wire types for the `stats:` + `actions:` front-matter blocks that
 * the PF2e translator consumes (bridge#48 ← dm-assistant#582).
 *
 * These mirror the Pydantic models in
 * `dm-assistant/api/core/npc_stats_pf2e.py` and
 * `dm-assistant/api/core/npc_stats_actions_pf2e.py` — change them
 * together when the upstream contract evolves.
 *
 * Per the architecture invariant in `CLAUDE.md`, these mirror types
 * are NOT the source of truth — the dm-assistant Python schema is.
 * If a field shape is unclear, prefer the upstream schema over
 * re-deriving locally.
 */


// ─── Stats sidecar (`_pf2e_stats.yaml`) ────────────────────────────────────


/** PF2e ability modifiers — the canonical six. PF2e uses modifiers
 *  directly (typical range -2..+6), NOT 1-30 ability scores. */
export interface Pf2eAbilityMods {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
}

/** Speed by movement mode. PF2e uses `feet` by default; `meters`
 *  is included for parity with the upstream schema. */
export interface Pf2eSpeed {
  walk?:   number;
  fly?:    number;
  swim?:   number;
  climb?:  number;
  burrow?: number;
  units?:  "feet" | "meters";
}

/** PF2e proficiency ranks — drive the level-based math the bridge
 *  translates into Foundry's `proficient` integer (untrained: 0,
 *  trained: 1, expert: 2, master: 3, legendary: 4). */
export type Pf2eProficiencyRank =
  | "untrained" | "trained" | "expert" | "master" | "legendary";

/** PF2e three-save block. The proficiency rank is captured so the
 *  bridge can recompute on level-up if needed (Foundry stores both
 *  the rank and the precomputed bonus). */
export interface Pf2eSaves {
  fort:        number;
  fort_rank?:  Pf2eProficiencyRank;
  ref:         number;
  ref_rank?:   Pf2eProficiencyRank;
  will:        number;
  will_rank?:  Pf2eProficiencyRank;
}

/** PF2e Perception (its own stat, not a Wisdom skill). The
 *  `darkvision` / `low_light_vision` booleans drive Foundry's
 *  `system.perception.senses` array; `senses` free-text covers the
 *  rest (scent, tremorsense, etc.) verbatim. */
export interface Pf2ePerception {
  mod:                  number;
  rank?:                Pf2eProficiencyRank;
  darkvision?:          boolean;
  low_light_vision?:    boolean;
  senses?:              string;
}

/** PF2e magical tradition. Empty string = non-caster. */
export type Pf2eTradition = "" | "arcane" | "divine" | "occult" | "primal";

/** PF2e spellcasting style. Empty = non-caster. */
export type Pf2eSpellStyle = "" | "spontaneous" | "prepared" | "innate";

/** PF2e actor-level spellcasting summary. Per-spell items live in
 *  the actions sidecar; this block is the spell DC / attack / focus
 *  pool that the actor sheet shows in the spell tab header. */
export interface Pf2eSpellcasting {
  tradition?:    Pf2eTradition;
  style?:        Pf2eSpellStyle;
  dc?:           number;
  attack?:       number;
  focus_points?: number;
}

/** Single skill row: title-cased skill name + modifier. Lore
 *  subtypes appear as e.g. `"Lore: Astronomy"`. */
export interface Pf2eSkill {
  name:     string;
  modifier: number;
}

/** PF2e creature sizes — upstream dm-assistant uses full words, the
 *  bridge translator maps to PF2e's two-letter codes per
 *  `~/git/pf2e/src/module/actor/data/size.ts` (`tiny`, `sm`, `med`,
 *  `lg`, `huge`, `grg`). */
export type Pf2eSize =
  | "tiny" | "small" | "medium" | "large" | "huge" | "gargantuan";

/** PF2e canonical size codes — what the Foundry PF2e sheet
 *  actually renders. Mismatched values silently fall back to
 *  TINY display, which is why earlier smokes saw size labelled
 *  TINY even when the upstream sent "medium". */
export type Pf2eFoundrySize = "tiny" | "sm" | "med" | "lg" | "huge" | "grg";

/** Top-level PF2e stats sidecar shape. */
export interface Pf2eStatsBlock {
  ruleset:        string;            // "pf2e"
  level:          number;            // PF2e creature level, -1..25
  ac:             number;
  hp:             number;
  hp_formula?:    string;

  saves:          Pf2eSaves;
  perception:     Pf2ePerception;
  ability_mods:   Pf2eAbilityMods;

  size?:           Pf2eSize;
  alignment?:      string;            // PF2e shorthand: N / NG / CN / LE etc.
  creature_type?:  string;            // Humanoid / Beast / Undead / ...
  traits?:         string[];          // Open PF2e trait tag list

  speed?:          Pf2eSpeed;
  spellcasting?:   Pf2eSpellcasting;

  skills?:         Pf2eSkill[];

  languages?:        string[];
  languages_custom?: string;

  /** PF2e carried-items list — display string per item. */
  items?:           string[];

  /** Categorical immunities; weaknesses + resistances may carry
   *  numeric values in the form `"cold 5"` (type + value). */
  immunities?:    string[];
  weaknesses?:    string[];
  resistances?:   string[];
}


// ─── Actions sidecar (`_pf2e_actions.yaml`) ────────────────────────────────


/** Item-type discriminator per the upstream `PF2E_ITEM_TYPES`. */
export type Pf2eActionItemType =
  | "strike"          // melee or ranged attack
  | "feat"            // passive feat / class ability / lore
  | "spell"           // ranked slot spell (cantrip → cantrip rank 0)
  | "focus_spell"     // focus spell costing focus point
  | "reaction"        // named reaction with trigger
  | "free_action"     // named free action
  | "activity"        // multi-action exploration / encounter activity
  | "equipment"       // worn / wielded gear
  | "consumable"      // potion / scroll / talisman
  | "item";           // generic carried item

/** Action cost — PF2e's three-action economy plus reactions + free
 *  actions. Empty = passive / no action cost. */
export type Pf2eActionCost =
  | "" | "free" | "1" | "2" | "3" | "reaction";

/** Range with PF2e increment semantics. `value` is the maximum
 *  reach for melee or first-increment distance for ranged;
 *  `increment` is the per-step penalty distance (e.g. longbow has
 *  increment 100 ft). */
export interface Pf2eRange {
  value?:     number;
  increment?: number;
  units?:     "" | "feet" | "meters" | "touch";
}

/** Damage with PF2e-specific persistent-damage list — strings of
 *  the form `"fire 1d6"`. */
export interface Pf2eDamage {
  formula?:    string;
  types?:      string[];
  persistent?: string[];
}

/** Single embedded action / item from the PF2e sidecar. The
 *  `type` field discriminates; only the relevant subset of
 *  type-specific fields will be populated by the dm-a extractor. */
export interface Pf2eActionItem {
  name:        string;
  type:        Pf2eActionItemType;
  description?: string;

  /** PF2e trait tags — Agile, Finesse, Versatile P, Concentrate,
   *  Magical, etc. Title case. */
  traits?:      string[];

  action_cost?: Pf2eActionCost;
  frequency?:   string;      // "once per day" / "1 minute" / etc.
  trigger?:     string;      // reaction trigger text

  attack_mod?:  number;
  damage?:      Pf2eDamage  | null;
  range?:       Pf2eRange   | null;

  rank?:        number;       // spell rank 0-10 (0 = cantrip)
  focus_cost?:  number;       // 1 for focus spells, 0 otherwise
  tradition?:   Pf2eTradition;

  /** Reserved fields — bridge v1 doesn't act on them. Carried in
   *  the type so payload validation surfaces drift; the translator
   *  never reads them. */
  object_slug?:       string | null;
  compendium_source?: string | null;
}

export interface Pf2eStatsActions {
  ruleset: string;             // "pf2e"
  items:   Pf2eActionItem[];
}
