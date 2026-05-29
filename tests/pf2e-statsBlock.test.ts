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

  it("maps three saves with proficiency ranks", () => {
    expect(system.saves.fortitude.value)      .toBe(12);
    expect(system.saves.fortitude.rank)       .toBe(1);    // trained → 1
    expect(system.saves.reflex.value)         .toBe(14);
    expect(system.saves.reflex.rank)          .toBe(2);    // expert → 2
    expect(system.saves.will.value)           .toBe(16);
    expect(system.saves.will.rank)            .toBe(3);    // master → 3
  });

  it("maps Perception as its own stat with senses", () => {
    expect(system.attributes.perception.value).toBe(14);
    expect(system.attributes.perception.rank) .toBe(2);
    const senseLabels = system.attributes.perception.senses.map((s) => s.value);
    expect(senseLabels).toContain("Darkvision");
    expect(senseLabels).toContain("Low-Light Vision");
    expect(senseLabels).toContain("scent (imprecise) 30 feet");
  });

  it("uses ability MODIFIERS not scores", () => {
    expect(system.abilities.str.mod).toBe(1);
    expect(system.abilities.dex.mod).toBe(2);
    expect(system.abilities.int.mod).toBe(5);
  });

  it("propagates creature traits + size + alignment", () => {
    expect(system.details.alignment.value).toBe("NG");
    expect(system.details.creatureType)   .toBe("Humanoid");
    expect(system.traits.size.value)      .toBe("medium");
    expect(system.traits.value)           .toEqual(["Elf", "Humanoid", "Wizard"]);
    expect(system.details.traits.value)   .toEqual(["Elf", "Humanoid", "Wizard"]);
  });

  it("maps speed.walk to base + other modes to otherSpeeds", () => {
    expect(system.attributes.speed.value).toBe(25);
    expect(system.attributes.speed.otherSpeeds).toEqual([
      { type: "fly", value: 20 },
    ]);
  });

  it("populates spellcasting block with tradition + focus pool", () => {
    expect(system.spellcasting.tradition)  .toBe("arcane");
    expect(system.spellcasting.style)      .toBe("prepared");
    expect(system.spellcasting.dc)         .toBe(24);
    expect(system.spellcasting.attack)     .toBe(16);
    expect(system.spellcasting.focusPoints).toBe(2);
    expect(system.spellcasting.focusPool)  .toBe(2);
  });

  it("maps skills as keyed entries with modifier + rank", () => {
    expect(system.skills.arcana?.value).toBe(16);
    expect(system.skills.arcana?.rank) .toBe(1);
    expect(system.skills.arcana?.mod)  .toBe(16);
    expect(system.skills.society?.value).toBe(14);
    expect(system.skills.diplomacy?.value).toBe(10);
    // Lore subtypes get kebab-cased keys
    expect(system.skills["lore-astronomy"]?.value).toBe(16);
  });

  it("parses damage routing into Foundry's {type, value?} shape", () => {
    expect(system.attributes.immunities) .toEqual([]);
    expect(system.attributes.weaknesses) .toEqual([{ type: "cold", value: 5 }]);
    expect(system.attributes.resistances).toEqual([]);
  });

  it("propagates languages as a flat value list", () => {
    expect(system.languages.value) .toEqual(["Common", "Elven", "Draconic"]);
    expect(system.languages.custom).toBe("");
  });
});


// ─── Defaults + edge cases ─────────────────────────────────────────────────


describe("buildPf2eSystemFields — defaults", () => {
  it("non-caster collapses spellcasting block to all-zero", () => {
    const stats = _eldrin();
    stats.spellcasting = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.spellcasting.tradition)  .toBe("");
    expect(system.spellcasting.style)      .toBe("");
    expect(system.spellcasting.dc)         .toBe(0);
    expect(system.spellcasting.attack)     .toBe(0);
    expect(system.spellcasting.focusPoints).toBe(0);
  });

  it("missing optional perception fields default sensibly", () => {
    const stats = _eldrin();
    stats.perception = { mod: 7 };
    const system = buildPf2eSystemFields(stats);
    expect(system.attributes.perception.value).toBe(7);
    expect(system.attributes.perception.rank) .toBe(1);
    expect(system.attributes.perception.senses).toEqual([]);
  });

  it("missing size defaults to medium", () => {
    const stats = _eldrin();
    stats.size = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.traits.size.value).toBe("medium");
  });

  it("missing alignment defaults to N", () => {
    const stats = _eldrin();
    stats.alignment = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.details.alignment.value).toBe("N");
  });

  it("empty traits list is preserved", () => {
    const stats = _eldrin();
    stats.traits = undefined;
    const system = buildPf2eSystemFields(stats);
    expect(system.traits.value).toEqual([]);
    expect(system.details.traits.value).toEqual([]);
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

  it("falls through to type-only when no numeric suffix", () => {
    const stats = _eldrin();
    stats.weaknesses = ["bleed (special)"];
    const system = buildPf2eSystemFields(stats);
    expect(system.attributes.weaknesses).toEqual([{ type: "bleed (special)" }]);
  });
});


// ─── Defence ───────────────────────────────────────────────────────────────


describe("buildPf2eSystemFields — defence", () => {
  it("throws when called with non-pf2e ruleset", () => {
    const stats = { ..._eldrin(), ruleset: "dnd5e" } as Pf2eStatsBlock;
    expect(() => buildPf2eSystemFields(stats)).toThrow(/ruleset/);
  });
});
