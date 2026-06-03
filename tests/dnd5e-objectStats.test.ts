/**
 * Unit tests for the D&D 5e Object mechanics translator
 * (`src/translators/dnd5e/objectStats.ts`, #581 v2b).
 *
 * Covers the `isObjectStats` guard, the `ObjectStats` → dnd5e
 * `Item.system` synthesis (reusing the actions translator's
 * `buildItemSystem`), and the `buildObjectItemData` integration
 * (mechanics layered onto the v2a narrative stub; absent → stub).
 */

import { describe, expect, it } from "vitest";

import {
  buildObjectStatsSystem,
  isObjectStats,
} from "../src/translators/dnd5e/objectStats.js";
import { buildObjectItemData } from "../src/translators/dnd5e/objectItem.js";
import type { ObjectStatsFromPayload } from "../src/translators/dnd5e/types.js";
import type { FoundryObjectResponse } from "../src/api/types.js";

const WEAPON_STATS: ObjectStatsFromPayload = {
  ruleset:    "dnd5e",
  kind:       "weapon",
  rarity:     "very-rare",
  attunement: true,
  properties: ["finesse", "magical"],
  damage:     { formula: "1d8+1", types: ["slashing"] },
  attack:     { to_hit: 0, properties: ["finesse"] },
  range:      { value: 5, long: 0, units: "ft", reach: 5 },
};


describe("isObjectStats", () => {
  it("accepts a well-formed dnd5e object-stats dict", () => {
    expect(isObjectStats(WEAPON_STATS)).toBe(true);
    expect(isObjectStats({ ruleset: "dnd5e", kind: "loot" })).toBe(true);
  });

  it("rejects non-objects, nulls, and missing/unknown kinds", () => {
    expect(isObjectStats(null)).toBe(false);
    expect(isObjectStats(undefined)).toBe(false);
    expect(isObjectStats("weapon")).toBe(false);
    expect(isObjectStats({ ruleset: "dnd5e" })).toBe(false);              // no kind
    expect(isObjectStats({ ruleset: "dnd5e", kind: "spell" })).toBe(false); // not an object kind
    expect(isObjectStats({ kind: "weapon" })).toBe(false);               // no ruleset
  });
});


describe("buildObjectStatsSystem — weapon", () => {
  const system = buildObjectStatsSystem(WEAPON_STATS, "Thorncall Blade");

  it("synthesises damage parts + attack + melee actionType", () => {
    expect(system.damage).toEqual({ parts: [["1d8+1", "slashing"]], versatile: "" });
    expect((system.attack as Record<string, unknown>).bonus).toBe(0);
    expect(system.actionType).toBe("mwak");           // 5ft, no thrown/ammo → melee
    expect(system.range).toEqual({ value: 5, long: 0, units: "ft" });
  });

  it("synthesises a single attack activity so Foundry rolls it", () => {
    const activities = system.activities as Record<string, Record<string, unknown>>;
    const keys = Object.keys(activities);
    expect(keys).toHaveLength(1);
    const act = activities[keys[0]!]!;
    expect(act.type).toBe("attack");
    expect(act._id).toMatch(/^[a-zA-Z0-9]{16}$/);
  });

  it("maps object-level fields: rarity (kebab→camel) + attunement", () => {
    expect(system.rarity).toBe("veryRare");
    expect(system.attunement).toBe("required");
    expect(system.attuned).toBe(false);
  });

  it("unions item- and attack-level properties onto system.properties", () => {
    expect(system.properties).toEqual(expect.arrayContaining(["finesse", "magical"]));
  });

  it("does NOT carry a description (the object owns its narrative body)", () => {
    expect(system.description).toBeUndefined();
  });
});


describe("buildObjectStatsSystem — ranged + non-weapon + ruleset", () => {
  it("flags a thrown/long-range weapon as rwak", () => {
    const ranged = buildObjectStatsSystem(
      { ...WEAPON_STATS, attack: { properties: ["thrown"] }, range: { value: 20, long: 60, units: "ft" } },
      "Hurled Axe",
    );
    expect(ranged.actionType).toBe("rwak");
  });

  it("a loot trinket gets physical fields + rarity but no damage/activities", () => {
    const loot = buildObjectStatsSystem(
      { ruleset: "dnd5e", kind: "loot", rarity: "rare" },
      "Odd Trinket",
    );
    expect(loot.rarity).toBe("rare");
    expect(loot.quantity).toBe(1);
    expect(loot.damage).toBeUndefined();
    expect(loot.activities).toBeUndefined();
  });

  it("maps limited-use cadence (long-rest → lr)", () => {
    const wand = buildObjectStatsSystem(
      { ruleset: "dnd5e", kind: "consumable", uses: { max: 3, per: "long-rest" } },
      "Wand of Sparks",
    );
    expect((wand.uses as Record<string, unknown>).max).toBe("3");
    expect((wand.uses as Record<string, unknown>).per).toBe("lr");
  });

  it("returns {} for a non-dnd5e ruleset (import stays narrative-only)", () => {
    expect(buildObjectStatsSystem({ ruleset: "pf2e", kind: "weapon" } as ObjectStatsFromPayload, "X")).toEqual({});
  });
});


describe("buildObjectItemData — v2b mechanics integration", () => {
  const BASE_URL = "https://dm-a.local";
  function payload(front: Record<string, unknown>): FoundryObjectResponse {
    return {
      slug: "thorncall-blade", kind: "object", name: "Thorncall Blade",
      display_name: "Thorncall Blade", item_type: "weapon",
      description_md: "A black-iron longsword.",
      image_url: null, thumb_url: null,
      front_matter: front,
      audit: { source_path: "x", modified_at: "2026-06-03T00:00:00Z" },
    };
  }

  it("layers mechanics onto the system when front_matter.stats is present", () => {
    const data = buildObjectItemData(payload({ stats: WEAPON_STATS }), BASE_URL, {
      slug: "thorncall-blade", originName: "Thorncall Blade",
    });
    expect(data.system.damage).toEqual({ parts: [["1d8+1", "slashing"]], versatile: "" });
    expect(data.system.activities).toBeDefined();
    expect(data.system.rarity).toBe("veryRare");
    // Narrative description is preserved alongside the mechanics.
    expect((data.system.description as Record<string, unknown>).value)
      .toContain("black-iron longsword");
  });

  it("stays narrative-only when no stats sidecar is present", () => {
    const data = buildObjectItemData(payload({ type: "Magic Weapons" }), BASE_URL, {
      slug: "thorncall-blade", originName: "Thorncall Blade",
    });
    expect(data.system.damage).toBeUndefined();
    expect(data.system.activities).toBeUndefined();
    expect((data.system.description as Record<string, unknown>).value)
      .toContain("black-iron longsword");
  });

  it("ignores a malformed stats block (narrative-only, no throw)", () => {
    const data = buildObjectItemData(payload({ stats: { ruleset: "dnd5e" } }), BASE_URL, {
      slug: "thorncall-blade", originName: "Thorncall Blade",
    });
    expect(data.system.damage).toBeUndefined();
  });
});
