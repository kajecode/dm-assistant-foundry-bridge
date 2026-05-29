/**
 * Unit tests for the PF2e items translator (bridge#48).
 *
 * Covers the type-discriminator translation paths: strike (weapon),
 * focus_spell (spell, category=focus), spell (spell, category=spell),
 * reaction (action), feat (feat), equipment, plus the ruleset-mismatch
 * defence.
 */

import { describe, expect, it } from "vitest";

import { MODULE_ID }                          from "../src/translators/common/buildActorData.js";
import { ITEM_SOURCE_MARKER, buildPf2eItems, type Pf2eItemData }
  from "../src/translators/pf2e/items.js";
import type { Pf2eStatsActions } from "../src/translators/pf2e/types.js";


function _strike(): Pf2eStatsActions {
  return {
    ruleset: "pf2e",
    items: [{
      name:        "longsword",
      type:        "strike",
      action_cost: "1",
      traits:      ["Versatile P"],
      attack_mod:  14,
      damage:      { formula: "1d8+5", types: ["slashing"] },
      range:       { value: 0, increment: 0, units: "feet" },
    }],
  };
}


function _rangedStrike(): Pf2eStatsActions {
  return {
    ruleset: "pf2e",
    items: [{
      name:        "longbow",
      type:        "strike",
      action_cost: "1",
      traits:      ["Deadly d10"],
      attack_mod:  12,
      damage:      { formula: "1d8+3", types: ["piercing"] },
      range:       { value: 100, increment: 100, units: "feet" },
    }],
  };
}


function _focusSpell(): Pf2eStatsActions {
  return {
    ruleset: "pf2e",
    items: [{
      name:        "Force Bolt",
      type:        "focus_spell",
      action_cost: "1",
      rank:        1,
      focus_cost:  1,
      tradition:   "arcane",
      traits:      ["Force"],
      description: "An unerring projectile.",
      damage:      { formula: "1d4+1", types: ["force"] },
      range:       { value: 30, units: "feet" },
    }],
  };
}


function _reaction(): Pf2eStatsActions {
  return {
    ruleset: "pf2e",
    items: [{
      name:        "Counterspell",
      type:        "reaction",
      action_cost: "reaction",
      tradition:   "arcane",
      traits:      ["Concentrate", "Magical"],
      trigger:     "A creature casts an arcane spell.",
      description: "Expend a prepared spell to counter the trigger.",
    }],
  };
}


function _feat(): Pf2eStatsActions {
  return {
    ruleset: "pf2e",
    items: [{
      name:        "Arcane Bond",
      type:        "feat",
      action_cost: "",
      description: "Bound focus channels magic.",
    }],
  };
}


function _opts() {
  return { actorName: "Eldrin Galanodel" };
}


// ─── Strike ────────────────────────────────────────────────────────────────


describe("buildPf2eItems — strike", () => {
  const items = buildPf2eItems(_strike(), _opts());

  it("emits a paired (melee + weapon) Item per strike", () => {
    // bridge#48 smoke fix: NPCs with strikes also get a `weapon`
    // Item so the carried weapon shows in the Inventory tab's
    // Weapons & Shields section. melee Item rolls the attack;
    // weapon Item handles inventory.
    expect(items).toHaveLength(2);
    expect(items[0]!.type).toBe("melee");
    expect(items[0]!.name).toBe("longsword (Eldrin Galanodel)");
    expect(items[1]!.type).toBe("weapon");
    expect(items[1]!.name).toBe("longsword");
  });

  it("populates attack_mod as system.bonus.value", () => {
    expect((items[0]!.system as { bonus: { value: number } }).bonus.value).toBe(14);
  });

  it("populates damageRolls keyed-dict per PF2e melee schema", () => {
    const damageRolls = (items[0]!.system as {
      damageRolls: Record<string, { damage: string; damageType: string; category: string | null }>;
    }).damageRolls;
    expect(damageRolls[0]!.damage)     .toBe("1d8+5");
    expect(damageRolls[0]!.damageType) .toBe("slashing");
    expect(damageRolls[0]!.category)   .toBeNull();
  });

  it("melee strikes OMIT the range block entirely", () => {
    // PF2e v6.x interprets ANY present range block (even with
    // null increment) as a ranged strike. Smoke confirmed melee
    // strikes were labelled "ranged" when we sent {increment: null}.
    const sys = items[0]!.system as Record<string, unknown>;
    expect(sys.range).toBeUndefined();
  });

  it("ranged strikes include the range block with increment set", () => {
    const ranged = buildPf2eItems(_rangedStrike(), _opts());
    // items[0] is the melee Item; items[1] is the paired weapon
    const sys = ranged[0]!.system as { range: { increment: number | null } };
    expect(sys.range.increment).toBe(100);
  });

  it("sets system.action to 'strike' (PF2e schema discriminator)", () => {
    const sys = items[0]!.system as { action: string };
    expect(sys.action).toBe("strike");
  });

  it("sets subjectToMAP true so strikes participate in MAP", () => {
    const sys = items[0]!.system as { subjectToMAP: boolean };
    expect(sys.subjectToMAP).toBe(true);
  });

  it("emits attackEffects.value as required empty array", () => {
    const sys = items[0]!.system as { attackEffects: { value: string[] } };
    expect(sys.attackEffects.value).toEqual([]);
  });

  it("propagates traits.value + otherTags=[]", () => {
    const sys = items[0]!.system as { traits: { value: string[]; otherTags: string[] } };
    expect(sys.traits.value)     .toEqual(["Versatile P"]);
    expect(sys.traits.otherTags) .toEqual([]);
  });

  it("stamps drop-and-replace source flag + origin name", () => {
    expect(items[0]!.flags[MODULE_ID].source)     .toBe(ITEM_SOURCE_MARKER);
    expect(items[0]!.flags[MODULE_ID].origin_name).toBe("longsword");
    expect(items[0]!.flags[MODULE_ID].slug)       .toBe("longsword");
  });
});


// ─── Focus spell ───────────────────────────────────────────────────────────


describe("buildPf2eItems — focus_spell", () => {
  const items = buildPf2eItems(_focusSpell(), _opts());

  it("maps to Foundry pf2e type=spell (NOT weapon)", () => {
    expect(items[0]!.type).toBe("spell");
  });

  it("adds 'focus' to traits.value when source type was focus_spell", () => {
    const sys = items[0]!.system as { traits: { value: string[] } };
    expect(sys.traits.value).toContain("focus");
  });

  it("propagates rank as system.level.value (level >= 1 per PF2e schema)", () => {
    const sys = items[0]!.system as { level: { value: number } };
    expect(sys.level.value).toBe(1);
  });

  it("propagates tradition as traits.traditions array", () => {
    const sys = items[0]!.system as { traits: { traditions: string[]; value: string[] } };
    expect(sys.traits.traditions).toEqual(["arcane"]);
    expect(sys.traits.value)     .toContain("Force");
  });

  it("emits location.value=null (spellcasting entry linking is Phase 2)", () => {
    const sys = items[0]!.system as { location: { value: string | null } };
    expect(sys.location.value).toBeNull();
  });

  it("does NOT decorate spell names with actor suffix", () => {
    expect(items[0]!.name).toBe("Force Bolt");
  });
});


// ─── Reaction ──────────────────────────────────────────────────────────────


describe("buildPf2eItems — reaction", () => {
  const items = buildPf2eItems(_reaction(), _opts());

  it("maps to Foundry pf2e type=action", () => {
    expect(items[0]!.type).toBe("action");
  });

  it("sets actionType.value to reaction + actions.value=null", () => {
    const sys = items[0]!.system as {
      actions:    { value: number | null };
      actionType: { value: string };
    };
    expect(sys.actionType.value).toBe("reaction");
    expect(sys.actions.value)   .toBeNull();
  });

  it("embeds trigger into description as a Trigger: line", () => {
    const sys = items[0]!.system as { description: { value: string } };
    expect(sys.description.value).toContain("Trigger");
    expect(sys.description.value).toContain("A creature casts an arcane spell.");
    expect(sys.description.value).toContain("Expend a prepared spell");
  });
});


// ─── Feat ──────────────────────────────────────────────────────────────────


describe("buildPf2eItems — feat", () => {
  const items = buildPf2eItems(_feat(), _opts());

  it("maps feat to Foundry pf2e Item.type=action (NPC ability)", () => {
    // PF2e NPC actors use Item.type=action for granted abilities;
    // Item.type=feat is PC-only and gets rejected on NPC embed.
    expect(items[0]!.type).toBe("action");
    const sys = items[0]!.system as { actionType: { value: string } };
    expect(sys.actionType.value).toBe("passive");
  });

  it("does NOT decorate feat names with actor suffix", () => {
    // Strikes get the suffix; feats stay bare.
    expect(items[0]!.name).toBe("Arcane Bond");
  });
});


// ─── Defence ───────────────────────────────────────────────────────────────


describe("buildPf2eItems — defence", () => {
  it("returns empty array when ruleset isn't pf2e", () => {
    const wrong = { ..._strike(), ruleset: "dnd5e" };
    expect(buildPf2eItems(wrong as Pf2eStatsActions, _opts())).toEqual([]);
  });

  it("returns empty array for empty items list", () => {
    const empty: Pf2eStatsActions = { ruleset: "pf2e", items: [] };
    expect(buildPf2eItems(empty, _opts())).toEqual([]);
  });

  it("emits source flag on every translated item", () => {
    const all = [..._strike().items, ..._focusSpell().items, ..._reaction().items];
    const items = buildPf2eItems({ ruleset: "pf2e", items: all }, _opts());
    // Strike contributes 2 items (melee + paired weapon); focus
    // spell + reaction contribute 1 each → 4 total.
    expect(items.length).toBe(4);
    for (const it of items) {
      expect((it as Pf2eItemData).flags[MODULE_ID].source).toBe(ITEM_SOURCE_MARKER);
    }
  });
});
