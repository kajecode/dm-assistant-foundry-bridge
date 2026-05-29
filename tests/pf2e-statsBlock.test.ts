/**
 * Unit tests for the PF2e stat-block translator (bridge#48).
 *
 * Mirrors `tests/dnd5e-statsBlock.test.ts` shape: happy path on a
 * canonical Eldrin-style payload, vocab + default coverage,
 * range guards, and the ruleset-mismatch defence.
 */

import { describe, expect, it } from "vitest";

import { buildPf2eSystemFields } from "../src/translators/pf2e/statsBlock.js";
import type { Pf2eStatsBlock }   from "../src/translators/pf2e/types.js";


function _eldrin(): Pf2eStatsBlock {
  // Modeled on the actual saved Eldrin Galanodel sidecar — level 7
  // arcane wizard with focus spells.
  return {
    ruleset:    "pf2e",
    level:      7,
    ac:         23,
    hp:         105,
    hp_formula: "105 (35 base + 10 ancestry + 60 class)",
    saves: {
      fort: 12, fort_rank: "trained",
      ref:  14, ref_rank:  "expert",
      will: 16, will_rank: "master",
    },
    perception: {
      mod:               14,
      rank:              "expert",
      darkvision:        true,
      low_light_vision:  true,
      senses:            "scent (imprecise) 30 feet",
    },
    ability_mods: {
      str: 1, dex: 2, con: 2,
      int: 5, wis: 3, cha: 2,
    },
    size:          "medium",
    alignment:     "NG",
    creature_type: "Humanoid",
    traits:        ["Elf", "Humanoid", "Wizard"],
    speed:         { walk: 25, fly: 20, units: "feet" },
    spellcasting: {
      tradition:    "arcane",
      style:        "prepared",
      dc:           24,
      attack:       16,
      focus_points: 2,
    },
    skills: [
      { name: "Arcana",    modifier: 16 },
      { name: "Society",   modifier: 14 },
      { name: "Stealth",   modifier: 11 },
      { name: "Diplomacy", modifier: 10 },
      { name: "Lore: Astronomy", modifier: 16 },
    ],
    languages: ["Common", "Elven", "Draconic"],
    items: ["staff of evocation", "spellbook"],
    immunities:  [],
    weaknesses:  ["cold 5"],
    resistances: [],
  };
}


// ─── Happy path ────────────────────────────────────────────────────────────


describe("buildPf2eSystemFields — happy path (Eldrin)", () => {
  const system = buildPf2eSystemFields(_eldrin());

  it("populates level + ac + hp", () => {
    expect(system.details.level.value)        .toBe(7);
    expect(system.attributes.ac.value)        .toBe(23);
    expect(system.attributes.hp.value)        .toBe(105);
    expect(system.attributes.hp.max)          .toBe(105);
    expect(system.attributes.hp.details)      .toContain("35 base");
  });

  it("maps three saves with saveDetail strings", () => {
    expect(system.saves.fortitude.value)      .toBe(12);
    expect(system.saves.fortitude.saveDetail) .toBe("");
    expect(system.saves.reflex.value)         .toBe(14);
    expect(system.saves.will.value)           .toBe(16);
  });

  it("maps Perception at top-level system.perception (NOT under attributes)", () => {
    expect(system.perception.mod).toBe(14);
    expect(system.perception.vision).toBe(true);
    const senseTypes = system.perception.senses.map((s) => s.type);
    expect(senseTypes).toContain("darkvision");
    expect(senseTypes).toContain("low-light-vision");
    expect(senseTypes).toContain("scent (imprecise) 30 feet");
  });

  it("uses ability MODIFIERS with PF2e labels", () => {
    expect(system.abilities.str.mod).toBe(1);
    expect(system.abilities.str.label).toBe("Strength");
    expect(system.abilities.dex.mod).toBe(2);
    expect(system.abilities.int.mod).toBe(5);
  });

  it("propagates creature traits + size code (PF2e uses two-letter codes)", () => {
    expect(system.details.creatureType).toBe("Humanoid");
    // PF2e size codes: tiny / sm / med / lg / huge / grg.
    // Sending the full word "medium" silently fell back to TINY
    // display in earlier smokes; this test pins the conversion.
    expect(system.traits.size.value)   .toBe("med");
    expect(system.traits.value)        .toEqual(["Elf", "Humanoid", "Wizard"]);
    expect(system.traits.otherTags)    .toEqual([]);
    // dm-a NPCs are operator-generated, not published content.
    expect(system.traits.rarity)       .toBe("unique");
  });

  it("maps speed.walk to base + other modes to otherSpeeds", () => {
    expect(system.attributes.speed.value).toBe(25);
    expect(system.attributes.speed.otherSpeeds).toEqual([
      { type: "fly", value: 20 },
    ]);
  });

  it("populates focus resource pool when caster has focus points", () => {
    expect(system.resources.focus).toEqual({ value: 2, max: 2, cap: 3 });
  });

  it("maps skills with base + mod + visible (PF2e NPC skill shape)", () => {
    expect(system.skills.arcana?.base) .toBe(16);
    expect(system.skills.arcana?.mod)  .toBe(16);
    expect(system.skills.arcana?.visible).toBe(true);
    expect(system.skills.society?.mod) .toBe(14);
    expect(system.skills.diplomacy?.mod).toBe(10);
    // Lore subtypes get kebab-cased keys
    expect(system.skills["lore-astronomy"]?.mod).toBe(16);
  });

  it("parses damage routing into PF2e Immunity/Weakness/Resistance shape", () => {
    expect(system.attributes.immunities) .toEqual([]);
    expect(system.attributes.weaknesses) .toEqual([{ type: "cold", value: 5 }]);
    expect(system.attributes.resistances).toEqual([]);
  });

  it("propagates languages under system.details.languages (NOT system.languages)", () => {
    expect(system.details.languages.value)  .toEqual(["Common", "Elven", "Draconic"]);
    expect(system.details.languages.details).toBe("");
  });

  it("emits required NPC adjustment + hp.temp + allSaves fields", () => {
    expect(system.attributes.adjustment)     .toBeNull();
    expect(system.attributes.hp.temp)        .toBe(0);
    expect(system.attributes.allSaves.value) .toBe("");
  });

  it("sets initiative.statistic to perception (NPC default)", () => {
    expect(system.initiative.statistic).toBe("perception");
  });

  it("emits a publication block derived from campaignId", () => {
    const stats = _eldrin();
    const sys = buildPf2eSystemFields(stats, "golarian-revisted");
    expect(sys.details.publication.title)   .toBe("DM Assistant: Golarian Revisted");
    expect(sys.details.publication.authors) .toBe("Karlan Talkington");
    expect(sys.details.publication.license) .toBe("ORC");
    expect(sys.details.publication.remaster).toBe(true);
  });

  it("falls back to a sensible publication title when campaignId is blank", () => {
    const stats = _eldrin();
    const sys = buildPf2eSystemFields(stats, "");
    expect(sys.details.publication.title).toBe("DM Assistant: ");
  });
});


// ─── Defaults + edge cases ─────────────────────────────────────────────────


describe("buildPf2eSystemFields — defaults", () => {
  it("non-caster has no focus resource entry", () => {
    const stats = _eldrin();
    stats.spellcasting = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.resources.focus).toBeUndefined();
  });

  it("missing optional perception fields default sensibly", () => {
    const stats = _eldrin();
    stats.perception = { mod: 7 };
    const system = buildPf2eSystemFields(stats);
    expect(system.perception.mod)     .toBe(7);
    expect(system.perception.vision)  .toBe(true);
    expect(system.perception.senses)  .toEqual([]);
  });

  it("missing size defaults to medium (encoded as 'med')", () => {
    const stats = _eldrin();
    stats.size = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.traits.size.value).toBe("med");
  });

  it("maps each upstream size word to its PF2e two-letter code", () => {
    const cases: { input: NonNullable<ReturnType<typeof _eldrin>["size"]>; expected: string }[] = [
      { input: "tiny",       expected: "tiny" },
      { input: "small",      expected: "sm" },
      { input: "medium",     expected: "med" },
      { input: "large",      expected: "lg" },
      { input: "huge",       expected: "huge" },
      { input: "gargantuan", expected: "grg" },
    ];
    for (const c of cases) {
      const stats = _eldrin();
      stats.size = c.input;
      const system = buildPf2eSystemFields(stats);
      expect(system.traits.size.value).toBe(c.expected);
    }
  });

  it("empty traits list is preserved", () => {
    const stats = _eldrin();
    stats.traits = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.traits.value).toEqual([]);
  });

  it("empty skills list yields empty keyed map", () => {
    const stats = _eldrin();
    stats.skills = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.skills).toEqual({});
  });
});


// ─── Damage routing parsing ────────────────────────────────────────────────


describe("buildPf2eSystemFields — damage routing", () => {
  it("parses numeric values from 'type N' strings", () => {
    const stats = _eldrin();
    stats.weaknesses  = ["fire 5", "cold 10"];
    stats.resistances = ["physical (non-magical) 5", "slashing 3"];
    stats.immunities  = ["poison"];
    const system = buildPf2eSystemFields(stats);
    expect(system.attributes.weaknesses)  .toEqual([
      { type: "fire", value: 5 },
      { type: "cold", value: 10 },
    ]);
    expect(system.attributes.resistances) .toEqual([
      { type: "physical (non-magical)", value: 5 },
      { type: "slashing", value: 3 },
    ]);
    expect(system.attributes.immunities)  .toEqual([{ type: "poison" }]);
  });

  it("falls through to value=0 when no numeric suffix (PF2e Weakness.value is required)", () => {
    const stats = _eldrin();
    stats.weaknesses = ["bleed (special)"];
    const system = buildPf2eSystemFields(stats);
    expect(system.attributes.weaknesses).toEqual([{ type: "bleed (special)", value: 0 }]);
  });
});


// ─── Defence ───────────────────────────────────────────────────────────────


describe("buildPf2eSystemFields — defence", () => {
  it("throws when called with non-pf2e ruleset", () => {
    const stats = { ..._eldrin(), ruleset: "dnd5e" } as Pf2eStatsBlock;
    expect(() => buildPf2eSystemFields(stats)).toThrow(/ruleset/);
  });
});
