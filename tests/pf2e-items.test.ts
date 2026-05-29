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

  it("maps to Foundry pf2e type=weapon with decorated name", () => {
    expect(items).toHaveLength(1);
    expect(items[0]!.type).toBe("weapon");
    expect(items[0]!.name).toBe("longsword (Eldrin Galanodel)");
  });

  it("populates attack_mod as system.bonus.value", () => {
    expect((items[0]!.system as { bonus: { value: number } }).bonus.value).toBe(14);
  });

  it("populates damage with dice/die/modifier + verbatim formula", () => {
    const damage = (items[0]!.system as { damage: Record<string, unknown> }).damage;
    expect(damage.dice).toBe(1);
    expect(damage.die) .toBe("d8");
    expect(damage.modifier).toBe(5);
    expect(damage.damageType).toBe("slashing");
    expect(damage.value).toBe("1d8+5");
  });

  it("melee strikes set range.value=0 + group=sword", () => {
    const sys = items[0]!.system as { range: { value: number; increment: number }; group: string };
    expect(sys.range.value)    .toBe(0);
    expect(sys.range.increment).toBe(0);
    expect(sys.group)          .toBe("sword");
  });

  it("ranged strikes set range.increment + group=ranged", () => {
    const ranged = buildPf2eItems(_rangedStrike(), _opts());
    const sys = ranged[0]!.system as { range: { value: number; increment: number }; group: string };
    expect(sys.range.value)    .toBe(100);
    expect(sys.range.increment).toBe(100);
    expect(sys.group)          .toBe("ranged");
  });

  it("propagates action_cost as actions.value=1 + actionType=action", () => {
    const sys = items[0]!.system as { actions: { value: number | null }; actionType: { value: string } };
    expect(sys.actions.value)   .toBe(1);
    expect(sys.actionType.value).toBe("action");
  });

  it("propagates traits", () => {
    const sys = items[0]!.system as { traits: { value: string[] } };
    expect(sys.traits.value).toEqual(["Versatile P"]);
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

  it("sets system.category.value to focus", () => {
    const sys = items[0]!.system as { category: { value: string } };
    expect(sys.category.value).toBe("focus");
  });

  it("propagates rank as system.level.value", () => {
    const sys = items[0]!.system as { level: { value: number } };
    expect(sys.level.value).toBe(1);
  });

  it("propagates tradition as traditions.value list + into traits", () => {
    const sys = items[0]!.system as {
      traditions: { value: string[] };
      traits:     { value: string[] };
    };
    expect(sys.traditions.value).toEqual(["arcane"]);
    expect(sys.traits.value)    .toContain("Force");
    expect(sys.traits.value)    .toContain("arcane");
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

  it("maps to Foundry pf2e type=feat with passive action type", () => {
    expect(items[0]!.type).toBe("feat");
    const sys = items[0]!.system as { actionType: { value: string } };
    expect(sys.actionType.value).toBe("passive");
  });

  it("decorates feat names with actor suffix", () => {
    expect(items[0]!.name).toBe("Arcane Bond (Eldrin Galanodel)");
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
    expect(items.length).toBe(3);
    for (const it of items) {
      expect((it as Pf2eItemData).flags[MODULE_ID].source).toBe(ITEM_SOURCE_MARKER);
    }
  });
});
