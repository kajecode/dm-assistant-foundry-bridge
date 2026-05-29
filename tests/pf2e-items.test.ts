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
import type { Pf2eActionItem, Pf2eStatsActions } from "../src/translators/pf2e/types.js";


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
  // Phase 2 (#48): focus_spell action items now produce TWO outputs:
  //   [0] a focus SpellcastingEntry Item (parent for the Spells tab)
  //   [1] the spell Item itself
  const focusEntry = items.find((i) => i.type === "spellcastingEntry")!;
  const spellItem  = items.find((i) => i.type === "spell")!;

  it("emits a parent focus SpellcastingEntry Item", () => {
    expect(focusEntry).toBeDefined();
    expect(focusEntry.type).toBe("spellcastingEntry");
    expect(focusEntry.name).toBe("Focus Spells");
    const sys = focusEntry.system as { prepared: { value: string } };
    expect(sys.prepared.value).toBe("focus");
  });

  it("maps focus_spell to Foundry pf2e type=spell (NOT weapon)", () => {
    expect(spellItem.type).toBe("spell");
  });

  it("adds 'focus' to traits.value when source type was focus_spell", () => {
    const sys = spellItem.system as { traits: { value: string[] } };
    expect(sys.traits.value).toContain("focus");
  });

  it("propagates rank as system.level.value (level >= 1 per PF2e schema)", () => {
    const sys = spellItem.system as { level: { value: number } };
    expect(sys.level.value).toBe(1);
  });

  it("emits empty traits.traditions on focus spells (PF2e v8 strips them)", () => {
    // PF2e v8 spell `_preUpdate` unconditionally clears
    // `traits.traditions` when `traits.value` includes "focus"
    // (spell/document.ts:1172-1178). Emit `[]` upfront so the
    // pre-create state matches post-update; the parent focus
    // SpellcastingEntry's `tradition.value` carries the real tradition.
    const sys = spellItem.system as { traits: { traditions: string[]; value: string[] } };
    expect(sys.traits.traditions).toEqual([]);
    expect(sys.traits.value)     .toContain("Force");
  });

  it("links system.location.value to the focus entry's _id", () => {
    const sys = spellItem.system as { location: { value: string | null } };
    expect(sys.location.value).toBe(focusEntry._id);
  });

  it("does NOT decorate spell names with actor suffix", () => {
    expect(spellItem.name).toBe("Force Bolt");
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
    // Strike → 2 items (melee + paired weapon); focus spell → 2
    // (focus SpellcastingEntry parent + the spell itself, Phase 2);
    // reaction → 1; total 5.
    expect(items.length).toBe(5);
    for (const it of items) {
      expect((it as Pf2eItemData).flags[MODULE_ID].source).toBe(ITEM_SOURCE_MARKER);
    }
  });
});


// ─── SpellcastingEntry emission (Phase 2, #48) ─────────────────────────────


function _arcaneSpell(rank: number, name: string): Pf2eActionItem {
  return {
    name,
    type:        "spell",
    action_cost: "2",
    rank,
    tradition:   "arcane",
    description: "",
  };
}


describe("buildPf2eItems — SpellcastingEntry emission", () => {
  it("does NOT emit a SpellcastingEntry when there are no spells", () => {
    const noSpells: Pf2eStatsActions = {
      ruleset: "pf2e",
      items:   [..._strike().items, ..._reaction().items],
    };
    const items = buildPf2eItems(noSpells, _opts());
    expect(items.find((i) => i.type === "spellcastingEntry")).toBeUndefined();
  });

  it("emits a single tradition entry when only ordinary spells exist", () => {
    const onlySpells: Pf2eStatsActions = {
      ruleset: "pf2e",
      items:   [_arcaneSpell(0, "ray of frost"), _arcaneSpell(1, "magic missile")],
    };
    const items = buildPf2eItems(onlySpells, {
      actorName:    "Eldrin",
      spellcasting: { tradition: "arcane", style: "prepared", dc: 24, attack: 16 },
    });
    const entries = items.filter((i) => i.type === "spellcastingEntry");
    expect(entries).toHaveLength(1);
    expect(entries[0]!.name).toBe("Arcane Prepared Spells");
    const sys = entries[0]!.system as {
      tradition: { value: string };
      prepared:  { value: string };
      spelldc:   { dc: number; value: number };
    };
    expect(sys.tradition.value).toBe("arcane");
    expect(sys.prepared.value) .toBe("prepared");
    expect(sys.spelldc.dc)     .toBe(24);
    expect(sys.spelldc.value)  .toBe(16);
  });

  it("emits BOTH tradition + focus entries when both spell kinds exist", () => {
    const mixed: Pf2eStatsActions = {
      ruleset: "pf2e",
      items:   [..._focusSpell().items, _arcaneSpell(1, "magic missile")],
    };
    const items = buildPf2eItems(mixed, {
      actorName:    "Eldrin",
      spellcasting: { tradition: "arcane", style: "prepared", dc: 24, attack: 16 },
    });
    const entries = items.filter((i) => i.type === "spellcastingEntry");
    expect(entries).toHaveLength(2);
    const traditionEntry = entries.find(
      (e) => (e.system as { prepared: { value: string } }).prepared.value === "prepared",
    )!;
    const focusEntry = entries.find(
      (e) => (e.system as { prepared: { value: string } }).prepared.value === "focus",
    )!;
    expect(traditionEntry.name).toBe("Arcane Prepared Spells");
    expect(focusEntry.name)    .toBe("Focus Spells");
    // Focus entry inherits the actor's tradition (bestiary convention).
    expect((focusEntry.system as { tradition: { value: string } }).tradition.value)
      .toBe("arcane");
  });

  it("populates slots.slotN.prepared with spell _id references", () => {
    const prep: Pf2eStatsActions = {
      ruleset: "pf2e",
      items:   [
        _arcaneSpell(0, "ray of frost"),
        _arcaneSpell(0, "detect magic"),
        _arcaneSpell(1, "magic missile"),
        _arcaneSpell(1, "shield"),
        _arcaneSpell(3, "fireball"),
      ],
    };
    const items = buildPf2eItems(prep, {
      actorName:    "Eldrin",
      spellcasting: { tradition: "arcane", style: "prepared", dc: 24, attack: 16 },
    });
    const entry = items.find((i) => i.type === "spellcastingEntry")!;
    const sys = entry.system as {
      slots: Record<string, { max: number; prepared: { id: string }[] }>;
    };
    // Each rank gets a slotN entry with max == count and a prepared
    // array carrying the spell-item _id references.
    expect(sys.slots["slot0"]!.max).toBe(2);
    expect(sys.slots["slot1"]!.max).toBe(2);
    expect(sys.slots["slot3"]!.max).toBe(1);

    // Each preparation `id` must be a real spell Item _id in the output.
    const spellIds = new Set(
      items.filter((i) => i.type === "spell").map((i) => i._id),
    );
    for (const slotKey of Object.keys(sys.slots)) {
      for (const prep of sys.slots[slotKey]!.prepared) {
        expect(spellIds.has(prep.id)).toBe(true);
      }
    }
  });

  it("spontaneous casters get empty slots.slotN.prepared (spells known, not prepared)", () => {
    const spontaneous: Pf2eStatsActions = {
      ruleset: "pf2e",
      items:   [_arcaneSpell(1, "magic missile"), _arcaneSpell(1, "shield")],
    };
    const items = buildPf2eItems(spontaneous, {
      actorName:    "Sorcerer",
      spellcasting: { tradition: "arcane", style: "spontaneous", dc: 22, attack: 14 },
    });
    const entry = items.find((i) => i.type === "spellcastingEntry")!;
    const sys = entry.system as {
      prepared: { value: string };
      slots:    Record<string, { max: number; prepared: { id: string }[] }>;
    };
    expect(sys.prepared.value).toBe("spontaneous");
    expect(sys.slots["slot1"]!.max)            .toBe(2);
    expect(sys.slots["slot1"]!.prepared).toEqual([]);
  });

  it("ordinary spells link to the tradition entry's _id", () => {
    const onlySpells: Pf2eStatsActions = {
      ruleset: "pf2e",
      items:   [_arcaneSpell(1, "magic missile")],
    };
    const items = buildPf2eItems(onlySpells, {
      actorName:    "Eldrin",
      spellcasting: { tradition: "arcane", style: "prepared", dc: 24, attack: 16 },
    });
    const entry = items.find((i) => i.type === "spellcastingEntry")!;
    const spell = items.find((i) => i.type === "spell")!;
    const sys   = spell.system as { location: { value: string | null } };
    expect(sys.location.value).toBe(entry._id);
  });

  it("falls back to zero DC/attack when stats.spellcasting is missing", () => {
    const onlySpells: Pf2eStatsActions = {
      ruleset: "pf2e",
      items:   [_arcaneSpell(1, "magic missile")],
    };
    // No spellcasting field — should still emit an entry so the
    // Spells tab structures correctly; operator hand-edits DC/attack.
    const items = buildPf2eItems(onlySpells, { actorName: "Mystery" });
    const entry = items.find((i) => i.type === "spellcastingEntry")!;
    const sys = entry.system as {
      spelldc:   { dc: number; value: number };
      tradition: { value: string };
    };
    expect(sys.spelldc.dc)     .toBe(0);
    expect(sys.spelldc.value)  .toBe(0);
    expect(sys.tradition.value).toBe("");
  });
});
