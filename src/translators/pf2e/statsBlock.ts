/**
 * PF2e (Pathfinder 2e) stat-block translator (bridge#48 ←
 * dm-assistant#582).
 *
 * Consumes the structured `stats:` front-matter block emitted by
 * dm-assistant's PF2e profile (`api/core/npc_stats_pf2e.py`,
 * `_pf2e_stats.yaml` sidecar with `ruleset: "pf2e"`) and produces the
 * corresponding Foundry PF2e Actor `system` fields.
 *
 * Field map mirrors Foundry PF2e system v6.x. Notable shape choices:
 *
 *  - `system.details.level.value` carries the PF2e level (NOT CR).
 *  - `system.saves.{fortitude,reflex,will}` each have a `value` (the
 *    modifier from the prose) and a `rank` (proficiency integer
 *    0..4 derived from `fort_rank` / `ref_rank` / `will_rank`).
 *  - `system.perception` has its own `value` + `rank` because PF2e
 *    treats Perception as a primary stat, not a Wisdom skill.
 *  - `system.abilities.{str,dex,...}.mod` stores modifiers directly
 *    (PF2e abandoned ability scores).
 *  - `system.traits.value` is the open trait tag list (Humanoid,
 *    Elf, Wizard, etc.) — Foundry's PF2e sheet renders these as
 *    pills.
 *  - `system.attributes.speed.value` is the base land speed; other
 *    movement modes go in `system.attributes.speed.otherSpeeds`.
 *  - `system.attributes.allSaves.value` is the free-text "all saves
 *    +X (situational)" note — left empty for now.
 *  - `system.attributes.immunities` / `weaknesses` / `resistances`
 *    are arrays of `{type, value?}` — we encode the upstream string
 *    form (e.g. `"cold 5"`) by splitting on the first space.
 *
 * Pure data — no Foundry runtime. The orchestrator merges the
 * result into `ActorImportData.system` alongside the biography
 * fields. The `SystemFields` constraint in
 * `common/buildActorData.ts` accepts any extra top-level keys, so
 * the PF2e shape lands cleanly without widening the base type.
 *
 * Caller asserts `stats.ruleset === "pf2e"` before invoking; this
 * module throws on mismatch for defence-in-depth.
 */

import type {
  Pf2eAbilityMods,
  Pf2ePerception,
  Pf2eProficiencyRank,
  Pf2eSize,
  Pf2eSpeed,
  Pf2eSpellcasting,
  Pf2eStatsBlock,
} from "./types.js";


// ─── Output shape (subset of Foundry pf2e v6.x actor `system`) ──────────────


export interface Pf2eSystemFields {
  details: {
    level:    { value: number };
    alignment:{ value: string };
    creatureType: string;
    /** Foundry pf2e biography slot — value is the rendered HTML for
     *  the public bio; GM-only text lives in `gm`. Caller merges its
     *  own biography over the empty default. */
    biography:{ value: string; public: string };
    /** Trait list rendered as pills in the PF2e sheet header. */
    traits:   { value: string[]; rarity?: string };
  };
  attributes: {
    ac:           { value: number };
    hp:           { value: number; max: number; details: string };
    perception:   {
      value:  number;
      rank:   number;   // 0=untrained 1=trained 2=expert 3=master 4=legendary
      senses: { value: string; type?: string }[];
    };
    speed:        {
      value:        number;
      otherSpeeds:  { type: string; value: number }[];
    };
    /** Damage routing — each entry is `{type, value?}` where
     *  `value` is the numeric weakness/resistance amount (omitted
     *  for full immunities). */
    immunities:   { type: string }[];
    weaknesses:   { type: string; value?: number }[];
    resistances:  { type: string; value?: number }[];
  };
  saves: {
    fortitude: { value: number; rank: number };
    reflex:    { value: number; rank: number };
    will:      { value: number; rank: number };
  };
  abilities: {
    str: { mod: number };
    dex: { mod: number };
    con: { mod: number };
    int: { mod: number };
    wis: { mod: number };
    cha: { mod: number };
  };
  traits: {
    size:  { value: Pf2eSize };
    value: string[];   // also surfaced at details.traits — duplicated for compat
  };
  /** Spellcasting summary — non-caster collapses to all-zero
   *  defaults, matching the PF2e sheet's "no spellcasting" state. */
  spellcasting: {
    tradition:    string;
    style:        string;
    dc:           number;
    attack:       number;
    focusPoints:  number;
    focusPool:    number;
  };
  /** Free-text languages list (PF2e doesn't have the standard /
   *  custom split dnd5e does — every language is a string tag). */
  languages: {
    value:  string[];
    custom: string;
  };
  /** Skill modifier overrides keyed by lowercased skill name. The
   *  PF2e sheet renders modifier + rank; we set both so the math
   *  doesn't surprise the GM. Lore subtypes (e.g.
   *  "Lore: Astronomy") become `lore-astronomy`. */
  skills: Record<string, { value: number; rank: number; mod: number }>;
}


// ─── Vocabularies ──────────────────────────────────────────────────────────


const _RANK_TO_INT: Record<Pf2eProficiencyRank, number> = {
  untrained:  0,
  trained:    1,
  expert:     2,
  master:     3,
  legendary:  4,
};

function _rankInt(rank: Pf2eProficiencyRank | undefined): number {
  if (!rank) return 1;            // trained default — Foundry pf2e treats unset as "trained"
  return _RANK_TO_INT[rank];
}


// ─── Defaults ──────────────────────────────────────────────────────────────


const _ABILITY_DEFAULTS: Required<Pf2eAbilityMods> = {
  str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0,
};

const _SPEED_DEFAULTS: Required<Pf2eSpeed> = {
  walk: 25, fly: 0, swim: 0, climb: 0, burrow: 0, units: "feet",
};

const _PERCEPTION_DEFAULTS = {
  mod:                 0,
  rank:                "trained" as Pf2eProficiencyRank,
  darkvision:          false,
  low_light_vision:    false,
  senses:              "",
};

const _SPELLCASTING_DEFAULTS: Required<Pf2eSpellcasting> = {
  tradition:    "",
  style:        "",
  dc:           0,
  attack:       0,
  focus_points: 0,
};


function _fillAbilities(a: Pf2eAbilityMods): Required<Pf2eAbilityMods> {
  return { ..._ABILITY_DEFAULTS, ...a };
}

function _fillSpeed(s: Pf2eSpeed | undefined): Required<Pf2eSpeed> {
  return { ..._SPEED_DEFAULTS, ...(s ?? {}) };
}

function _fillPerception(p: Pf2ePerception): Required<Pf2ePerception> {
  return { ..._PERCEPTION_DEFAULTS, ...p };
}

function _fillSpellcasting(
  sc: Pf2eSpellcasting | undefined,
): Required<Pf2eSpellcasting> {
  return { ..._SPELLCASTING_DEFAULTS, ...(sc ?? {}) };
}


// ─── Helpers ──────────────────────────────────────────────────────────────


/** Build Foundry's sense-entries from the PF2e booleans + free-text
 *  senses field. Each entry is `{value, type?}` — `type` defaults to
 *  the sense name. */
function _buildSenses(p: Required<Pf2ePerception>): { value: string; type?: string }[] {
  const out: { value: string; type?: string }[] = [];
  if (p.low_light_vision) out.push({ value: "Low-Light Vision" });
  if (p.darkvision)       out.push({ value: "Darkvision" });
  if (p.senses.trim())    out.push({ value: p.senses.trim() });
  return out;
}


/** Split the upstream damage-routing string form (`"cold 5"`) into
 *  `{type, value?}`. Numeric values become `value`; pure type strings
 *  (`"poison"`) become `{type: "poison"}` with no value. */
function _parseDamageEntry(raw: string): { type: string; value?: number } {
  const trimmed = raw.trim();
  // Match "type N" where N is a non-negative integer. Be lenient with
  // multi-word types ("precision damage 5", "physical (non-magical) 10").
  const m = trimmed.match(/^(.+?)\s+(\d+)$/);
  if (m && m[1] && m[2]) {
    const value = Number.parseInt(m[2], 10);
    if (Number.isFinite(value)) {
      return { type: m[1].trim(), value };
    }
  }
  return { type: trimmed };
}


/** Build the `otherSpeeds` array from a filled speed block. The base
 *  walking speed lives at `attributes.speed.value`; flying / swimming
 *  / climbing / burrowing each get an entry here when non-zero. */
function _buildOtherSpeeds(s: Required<Pf2eSpeed>): { type: string; value: number }[] {
  const out: { type: string; value: number }[] = [];
  if (s.fly    > 0) out.push({ type: "fly",    value: s.fly });
  if (s.swim   > 0) out.push({ type: "swim",   value: s.swim });
  if (s.climb  > 0) out.push({ type: "climb",  value: s.climb });
  if (s.burrow > 0) out.push({ type: "burrow", value: s.burrow });
  return out;
}


/** Foundry pf2e skill keys for the 16 standard skills (lowercased,
 *  no spaces). Lore subtypes fall through to a custom keying scheme
 *  built off the trailing word. */
const _STANDARD_SKILLS: ReadonlySet<string> = new Set([
  "acrobatics", "arcana", "athletics", "crafting", "deception",
  "diplomacy", "intimidation", "medicine", "nature", "occultism",
  "performance", "religion", "society", "stealth", "survival",
  "thievery",
]);


function _skillKey(name: string): string {
  const lower = name.trim().toLowerCase();
  if (_STANDARD_SKILLS.has(lower)) return lower;
  // Lore subtypes: "Lore: Astronomy" → "lore-astronomy". Other
  // free-form skills go through the same kebab-case treatment.
  return lower.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}


// ─── Main builder ──────────────────────────────────────────────────────────


export function buildPf2eSystemFields(stats: Pf2eStatsBlock): Pf2eSystemFields {
  if (stats.ruleset !== "pf2e") {
    throw new Error(`buildPf2eSystemFields called with ruleset="${stats.ruleset}"`);
  }

  const abilityMods  = _fillAbilities(stats.ability_mods);
  const speed        = _fillSpeed(stats.speed);
  const perception   = _fillPerception(stats.perception);
  const spellcasting = _fillSpellcasting(stats.spellcasting);
  const traits       = stats.traits ?? [];
  const skills       = stats.skills ?? [];

  // Build the skill-overrides map. The PF2e sheet expects every
  // override to carry a rank + mod; "trained" is the safe default
  // when the upstream doesn't specify (the operator can promote in
  // Foundry if needed).
  const skillEntries: Record<string, { value: number; rank: number; mod: number }> = {};
  for (const s of skills) {
    const key = _skillKey(s.name);
    if (!key) continue;
    skillEntries[key] = {
      value: s.modifier,
      mod:   s.modifier,
      rank:  1,
    };
  }

  // Languages — PF2e wraps a flat array; custom string captures any
  // homebrew languages the operator added.
  const languagesValue  = stats.languages       ?? [];
  const languagesCustom = stats.languages_custom ?? "";

  // Damage routing — parse upstream string form into Foundry's
  // `{type, value?}` shape.
  const immunities  = (stats.immunities  ?? []).map((s) => ({ type: s.trim() }));
  const weaknesses  = (stats.weaknesses  ?? []).map(_parseDamageEntry);
  const resistances = (stats.resistances ?? []).map(_parseDamageEntry);

  return {
    details: {
      level:        { value: stats.level },
      alignment:    { value: stats.alignment ?? "N" },
      creatureType: stats.creature_type ?? "Humanoid",
      // Biography slot — caller overlays the rendered HTML.
      biography:    { value: "", public: "" },
      traits:       { value: traits },
    },
    attributes: {
      ac:         { value: stats.ac },
      hp:         { value: stats.hp, max: stats.hp, details: stats.hp_formula ?? "" },
      perception: {
        value:  perception.mod,
        rank:   _rankInt(perception.rank),
        senses: _buildSenses(perception),
      },
      speed: {
        value:       speed.walk,
        otherSpeeds: _buildOtherSpeeds(speed),
      },
      immunities,
      weaknesses,
      resistances,
    },
    saves: {
      fortitude: { value: stats.saves.fort, rank: _rankInt(stats.saves.fort_rank) },
      reflex:    { value: stats.saves.ref,  rank: _rankInt(stats.saves.ref_rank) },
      will:      { value: stats.saves.will, rank: _rankInt(stats.saves.will_rank) },
    },
    abilities: {
      str: { mod: abilityMods.str },
      dex: { mod: abilityMods.dex },
      con: { mod: abilityMods.con },
      int: { mod: abilityMods.int },
      wis: { mod: abilityMods.wis },
      cha: { mod: abilityMods.cha },
    },
    traits: {
      size:  { value: stats.size ?? "medium" },
      value: traits,
    },
    spellcasting: {
      tradition:   spellcasting.tradition,
      style:       spellcasting.style,
      dc:          spellcasting.dc,
      attack:      spellcasting.attack,
      focusPoints: spellcasting.focus_points,
      focusPool:   spellcasting.focus_points,
    },
    languages: {
      value:  languagesValue,
      custom: languagesCustom,
    },
    skills: skillEntries,
  };
}
