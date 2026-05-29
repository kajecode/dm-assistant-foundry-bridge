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
  Pf2eFoundrySize,
  Pf2ePerception,
  Pf2eProficiencyRank,
  Pf2eSize,
  Pf2eSpeed,
  Pf2eSpellcasting,
  Pf2eStatsBlock,
} from "./types.js";


// ─── Output shape (subset of Foundry pf2e v6.x actor `system`) ──────────────


/** Foundry PF2e NPC `Actor.system` field paths — sourced from
 *  `foundryvtt/pf2e/src/module/actor/npc/data.ts` and
 *  `creature/data.ts`. Highlights of paths that differ from earlier
 *  guesses:
 *    - perception is `system.perception.*`, NOT `system.attributes.perception`
 *    - biography is `system.details.publicNotes` / `privateNotes`,
 *      NOT `system.details.biography.{value, public}`
 *    - languages is `system.details.languages.{value, details}`,
 *      NOT `system.languages` or `system.traits.languages`
 *    - skills entries carry `{mod, base, visible, special}`,
 *      NOT `{value, rank, mod}`
 *    - saves carry `{value, saveDetail}`, NOT `{value, rank}`
 *    - traits has only `value: string[]` + `rarity: string` + `size`
 *      (no separate `details.traits` block) */
/** Foundry PF2e v6.x NPC Actor.system field paths — sourced directly
 *  from `~/git/pf2e/src/module/actor/npc/data.ts`. Every required
 *  field is populated; the PF2e migration runner runs schema-version
 *  upgrades on missing required fields, which is what caused the
 *  smoke-time noise + dropped items. */
/** PF2e publication metadata block — `system.details.publication`
 *  on actors and `system.publication` on items. Renders in the
 *  Notes tab's Publication section. dm-assistant defaults are
 *  baked in below; a future bridge setting can override. */
export interface Pf2ePublication {
  title:    string;
  authors:  string;
  license:  "OGL" | "ORC";
  remaster: boolean;
}


export interface Pf2eSystemFields {
  details: {
    level:        { value: number };
    blurb:        string;
    publicNotes:  string;          // plain HTML
    privateNotes: string;          // plain HTML
    languages:    { value: string[]; details: string };
    /** dm-a-specific: carries the upstream `creature_type` string
     *  even though PF2e's schema treats it as a trait, not a typed
     *  detail field. The PF2e sheet ignores this; keeping it lets
     *  bridge tests assert the round-trip. */
    creatureType: string;
    publication:  Pf2ePublication;
  };
  attributes: {
    ac:           { value: number; details: string };
    hp:           { value: number; max: number; temp: number; details: string };
    /** "elite" / "weak" adjustment — null = baseline NPC. */
    adjustment:   "elite" | "weak" | null;
    speed:        {
      value:        number;
      otherSpeeds:  { type: string; value: number }[];
      details:      string;
    };
    /** Free-text "Saves +1 vs. magic" style hint. Plain string. */
    allSaves:     { value: string };
    immunities:   { type: string }[];
    weaknesses:   { type: string; value: number }[];
    resistances:  { type: string; value: number }[];
  };
  /** Perception lives at top-level `system.perception` (NOT
   *  `attributes.perception`). `vision: true` is the default for
   *  sighted creatures. */
  perception: {
    mod:     number;
    details: string;
    vision:  boolean;
    senses:  { type: string; acuity?: string; range?: number }[];
  };
  /** Initiative discriminator — what stat initiative rolls off
   *  (`perception` by default for NPCs). */
  initiative: { statistic: string };
  saves: {
    fortitude: { value: number; saveDetail: string };
    reflex:    { value: number; saveDetail: string };
    will:      { value: number; saveDetail: string };
  };
  /** PF2e abilities carry a label + shortLabel beyond the modifier.
   *  The labels are user-facing strings; we set canonical PF2e
   *  values so the sheet renders correctly. */
  abilities: Record<
    "str" | "dex" | "con" | "int" | "wis" | "cha",
    { mod: number; label: string; shortLabel: string }
  >;
  /** Creature traits + size + rarity + otherTags. All four are
   *  required by the PF2e schema; `otherTags` is the open-tag
   *  homebrew slot. */
  traits: {
    value:     string[];
    rarity:    string;
    otherTags: string[];
    size:      { value: Pf2eFoundrySize };
  };
  /** NPC skills keyed by skill slug. PF2e v6.x:
   *    - `base`: canonical modifier (override source)
   *    - `mod`: total shown on the sheet
   *    - `visible`: whether the sheet surfaces the skill
   *    - `special`: extra modifier entries (we leave empty) */
  skills: Record<string, { base: number; mod: number; visible: boolean; special: never[] }>;
  /** Resources — focus pool (optional, but tests expect it for
   *  casters with focus_points > 0). */
  resources: {
    focus?: { value: number; max: number; cap: number };
  };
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


/** Map the upstream `Pf2eSize` (full words like "medium") to the
 *  PF2e canonical two-letter code the Foundry sheet renders. The
 *  PF2e sheet silently falls back to TINY display when given an
 *  unknown size string — that's the bug earlier smokes hit when
 *  we sent "medium" instead of "med". */
const _SIZE_MAP: Record<Pf2eSize, Pf2eFoundrySize> = {
  tiny:       "tiny",
  small:      "sm",
  medium:     "med",
  large:      "lg",
  huge:       "huge",
  gargantuan: "grg",
};


function _sizeCode(size: Pf2eSize | undefined): Pf2eFoundrySize {
  return _SIZE_MAP[size ?? "medium"];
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


/** Build PF2e sense entries. PF2e schema:
 *  `system.perception.senses` is an array of `{type, acuity?, range?}`
 *  where `type` is the canonical sense slug (`low-light-vision`,
 *  `darkvision`, `scent`, etc.). The free-text `senses` field from
 *  the upstream prose lands as a `type: <verbatim>` entry — the PF2e
 *  sheet renders these as "Special Senses" pills. */
function _buildSenses(p: Required<Pf2ePerception>): { type: string; acuity?: string; range?: number }[] {
  const out: { type: string; acuity?: string; range?: number }[] = [];
  if (p.low_light_vision) out.push({ type: "low-light-vision" });
  if (p.darkvision)       out.push({ type: "darkvision" });
  if (p.senses.trim())    out.push({ type: p.senses.trim() });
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


/** Convert a campaign slug (`golarian-revisted`) to a title-cased
 *  display name (`Golarian Revisted`) for the publication block. */
function _campaignDisplayName(campaignId: string): string {
  return campaignId
    .split(/[-_]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}


/** Build the publication block. Bridge#48 follow-up: hardcoded
 *  defaults (authors / license / remaster) — a future bridge
 *  setting will let operators override per their workflow. The
 *  title is derived from the campaign ID. */
export function buildPf2ePublication(campaignId: string): Pf2ePublication {
  return {
    title:    `DM Assistant: ${_campaignDisplayName(campaignId)}`,
    authors:  "Karlan Talkington",
    license:  "ORC",
    remaster: true,
  };
}


export function buildPf2eSystemFields(
  stats:      Pf2eStatsBlock,
  campaignId: string = "",
): Pf2eSystemFields {
  if (stats.ruleset !== "pf2e") {
    throw new Error(`buildPf2eSystemFields called with ruleset="${stats.ruleset}"`);
  }

  const abilityMods  = _fillAbilities(stats.ability_mods);
  const speed        = _fillSpeed(stats.speed);
  const perception   = _fillPerception(stats.perception);
  const traits       = stats.traits ?? [];
  const skills       = stats.skills ?? [];

  // Build the skill-overrides map. PF2e NPC schema requires every
  // entry to populate base + mod + visible + special. base is the
  // canonical modifier source; mod is the cached total the sheet
  // renders. We set both to the same value since the upstream
  // didn't separate them.
  const skillEntries: Pf2eSystemFields["skills"] = {};
  for (const s of skills) {
    const key = _skillKey(s.name);
    if (!key) continue;
    skillEntries[key] = {
      base:    s.modifier,
      mod:     s.modifier,
      visible: true,
      special: [],
    };
  }

  // Damage routing — PF2e Immunity/Weakness/Resistance objects.
  // Weaknesses + resistances carry a numeric value. We send 0 when
  // the upstream string form was just a type (no number) since the
  // PF2e schema marks `value` as a required number.
  const immunities  = (stats.immunities ?? []).map((s) => ({
    type: s.trim(),
  }));
  const weaknesses  = (stats.weaknesses ?? []).map((s) => {
    const parsed = _parseDamageEntry(s);
    return { type: parsed.type, value: parsed.value ?? 0 };
  });
  const resistances = (stats.resistances ?? []).map((s) => {
    const parsed = _parseDamageEntry(s);
    return { type: parsed.type, value: parsed.value ?? 0 };
  });

  const focusPoints = stats.spellcasting?.focus_points ?? 0;

  return {
    details: {
      level:        { value: stats.level },
      blurb:        stats.creature_type ?? "",
      publicNotes:  "",
      privateNotes: "",
      languages: {
        value:   stats.languages ?? [],
        details: stats.languages_custom ?? "",
      },
      creatureType: stats.creature_type ?? "Humanoid",
      publication:  buildPf2ePublication(campaignId),
    },
    attributes: {
      ac:         { value: stats.ac, details: "" },
      hp:         {
        value:   stats.hp,
        max:     stats.hp,
        temp:    0,
        details: stats.hp_formula ?? "",
      },
      adjustment: null,
      speed: {
        value:       speed.walk,
        otherSpeeds: _buildOtherSpeeds(speed),
        details:     "",
      },
      allSaves:   { value: "" },
      immunities,
      weaknesses,
      resistances,
    },
    perception: {
      mod:     perception.mod,
      details: "",
      vision:  true,
      senses:  _buildSenses(perception),
    },
    initiative: { statistic: "perception" },
    saves: {
      fortitude: { value: stats.saves.fort, saveDetail: "" },
      reflex:    { value: stats.saves.ref,  saveDetail: "" },
      will:      { value: stats.saves.will, saveDetail: "" },
    },
    abilities: {
      str: { mod: abilityMods.str, label: "Strength",     shortLabel: "Str" },
      dex: { mod: abilityMods.dex, label: "Dexterity",    shortLabel: "Dex" },
      con: { mod: abilityMods.con, label: "Constitution", shortLabel: "Con" },
      int: { mod: abilityMods.int, label: "Intelligence", shortLabel: "Int" },
      wis: { mod: abilityMods.wis, label: "Wisdom",       shortLabel: "Wis" },
      cha: { mod: abilityMods.cha, label: "Charisma",     shortLabel: "Cha" },
    },
    traits: {
      value:     traits,
      // PF2e rarity vocabulary: common / uncommon / rare / unique.
      // dm-assistant NPCs are operator-generated narrative content
      // — `unique` flags them as bespoke (not from a published
      // sourcebook), which is the closest semantic match.
      rarity:    "unique",
      otherTags: [],
      size:      { value: _sizeCode(stats.size) },
    },
    skills: skillEntries,
    resources: {
      focus: focusPoints > 0
        ? { value: focusPoints, max: focusPoints, cap: 3 }
        : undefined,
    },
  };
}
