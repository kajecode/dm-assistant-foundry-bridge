/**
 * Unit tests for the PF2e SRD resolver (#48 Phase 3).
 *
 * Covers: pack routing by item type, slug-based index lookup with
 * extended-index fallback, system-field overwrite with shell-side
 * preservation of `_id` / `name` / `flags` / `system.location.value`,
 * focus-spell tradition re-blanking, type-mismatch defence, missing-
 * pack fallthrough, and per-item failure isolation.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MODULE_ID }                  from "../src/translators/common/buildActorData.js";
import { ITEM_SOURCE_MARKER }         from "../src/translators/pf2e/items.js";
import type { Pf2eItemData }          from "../src/translators/pf2e/items.js";
import { resolvePf2eItemsAgainstSrd } from "../src/foundry/pf2eSrdResolve.js";


// ─── Shell fixtures ────────────────────────────────────────────────────────


function _shellSpell(opts: {
  name:     string;
  slug:     string;
  rank:     number;
  isFocus?: boolean;
  locId?:   string | null;
}): Pf2eItemData {
  return {
    _id:  "BridgeMintedSpId",
    name: opts.name,
    type: "spell",
    system: {
      description: { value: "", gm: "" },
      traits: {
        value:      opts.isFocus ? ["focus"] : [],
        traditions: opts.isFocus ? [] : ["arcane"],
        rarity:     "common",
        otherTags:  [],
      },
      level: { value: opts.rank === 0 ? 1 : opts.rank },
      time:  { value: "2 actions" },
      location: {
        value:             opts.locId ?? "ParentEntryId12",
        signature:         false,
        heightenedLevel:   null,
        autoHeightenLevel: null,
      },
    },
    flags: {
      [MODULE_ID]: {
        slug:        opts.slug,
        source:      ITEM_SOURCE_MARKER,
        origin_name: opts.name,
        compendium_source: null,
        object_slug:       null,
      },
    },
  };
}


function _shellEquipment(name: string, slug: string): Pf2eItemData {
  return {
    name,
    type: "equipment",
    system: {
      description: { value: "", gm: "" },
      traits: { value: [], otherTags: [], rarity: "common" },
      usage:    { value: "worn" },
      invested: true,
      bulk:     { value: 0 },
      quantity: 1,
      price:    { value: { gp: 0 } },
      weight:   { value: 0 },
    },
    flags: {
      [MODULE_ID]: {
        slug,
        source:      ITEM_SOURCE_MARKER,
        origin_name: name,
        compendium_source: null,
        object_slug:       null,
      },
    },
  };
}


function _shellMelee(name: string, slug: string): Pf2eItemData {
  // `melee` Items don't have an SRD equivalent — should ALWAYS pass
  // through untouched.
  return {
    name,
    type: "melee",
    system: {
      description: { value: "", gm: "" },
      traits: { value: [], otherTags: [] },
      action: "strike",
      bonus:  { value: 5 },
      damageRolls: { 0: { damage: "1d6", damageType: "bludgeoning", category: null } },
      attackEffects: { value: [] },
      subjectToMAP:  true,
    },
    flags: {
      [MODULE_ID]: {
        slug,
        source:      ITEM_SOURCE_MARKER,
        origin_name: name,
        compendium_source: null,
        object_slug:       null,
      },
    },
  };
}


// ─── Foundry global mocks ──────────────────────────────────────────────────


interface FakePackEntry {
  _id:    string;
  name:   string;
  type:   string;
  system?: { slug?: string };
}

interface FakePackDoc {
  uuid:   string;
  source: Record<string, unknown>;
}

function _fakePack(packId: string, entries: FakePackEntry[], docs: Record<string, FakePackDoc>) {
  const index = {
    entries,
    find(p: (e: FakePackEntry) => boolean) { return entries.find(p); },
    [Symbol.iterator]() { return entries[Symbol.iterator](); },
  };
  return {
    metadata:     { id: packId },
    documentName: "Item",
    index,
    async getDocument(id: string) {
      const doc = docs[id];
      if (!doc) return null;
      return { uuid: doc.uuid, toObject: () => doc.source };
    },
    async getIndex() { return index; },
  };
}


type FakeGame = { packs: { get: (id: string) => unknown } };


function _installGame(packs: Record<string, unknown>): void {
  const game: FakeGame = {
    packs: {
      get: (id: string) => packs[id],
    },
  };
  (globalThis as { game?: FakeGame }).game = game;
}


function _clearGame(): void {
  delete (globalThis as { game?: FakeGame }).game;
}


// ─── Test data ─────────────────────────────────────────────────────────────


const FIREBALL_DOC = {
  uuid:   "Compendium.pf2e.spells-srd.Item.sxQZ6yqTn0czJxVd",
  source: {
    _id:    "sxQZ6yqTn0czJxVd",
    name:   "Fireball",
    type:   "spell",
    img:    "icons/magic/fire/projectile-fireball.webp",
    system: {
      description: { value: "<p>A roaring blast of fire detonates …</p>" },
      damage: { 0: { formula: "6d6", type: "fire", category: null } },
      defense: { save: { basic: true, statistic: "reflex" } },
      level:   { value: 3 },
      range:   { value: "500 feet" },
      area:    { type: "burst", value: 20 },
      time:    { value: "2" },
      traits: {
        value:      ["concentrate", "fire", "manipulate"],
        traditions: ["arcane", "primal"],
        rarity:     "common",
      },
      heightening: { type: "interval", interval: 1, damage: { 0: "2d6" } },
    },
  },
};


const FORCE_BARRAGE_DOC = {
  uuid:   "Compendium.pf2e.spells-srd.Item.forceBarrageId01",
  source: {
    _id:    "forceBarrageId01",
    name:   "Force Barrage",
    type:   "spell",
    img:    "icons/magic/force/missile.webp",
    system: {
      description: { value: "<p>Unerring force missiles.</p>" },
      damage: { 0: { formula: "1d4+1", type: "force" } },
      level:  { value: 1 },
      traits: {
        value:      ["concentrate", "force", "manipulate"],
        traditions: ["arcane", "occult"],
        rarity:     "common",
      },
    },
  },
};


const STAFF_DOC = {
  uuid:   "Compendium.pf2e.equipment-srd.Item.staffEquipId01",
  source: {
    _id:    "staffEquipId01",
    name:   "Staff",
    type:   "weapon",
    img:    "icons/weapons/staves/staff-simple.webp",
    system: {
      description: { value: "<p>A long wooden walking stick …</p>" },
      damage:    { dice: 1, die: "d4", damageType: "bludgeoning", modifier: 0 },
      bulk:      { value: 1 },
      price:     { value: { gp: 0 } },
      category:  "simple",
      group:     "club",
      traits:    { value: ["two-hand-d8"], otherTags: [], rarity: "common" },
    },
  },
};


const SHIELD_SPELL_DOC = {
  // Type-mismatch defence test — "shield" is both an SRD spell AND
  // an SRD equipment item. The resolver should reject when the type
  // doesn't match the shell.
  uuid:   "Compendium.pf2e.equipment-srd.Item.shieldEquipId01",
  source: {
    _id:    "shieldEquipId01",
    name:   "Shield",
    type:   "equipment",       // not "weapon" — equipment-type
    img:    "icons/equipment/shield/buckler-wooden.webp",
    system: { description: { value: "<p>An equipment shield, not the spell.</p>" } },
  },
};


// ─── Tests ─────────────────────────────────────────────────────────────────


describe("resolvePf2eItemsAgainstSrd — happy path", () => {
  beforeEach(() => {
    _installGame({
      "pf2e.spells-srd":    _fakePack("pf2e.spells-srd",
        [{ _id: "sxQZ6yqTn0czJxVd", name: "Fireball", type: "spell" }],
        { sxQZ6yqTn0czJxVd: FIREBALL_DOC },
      ),
      "pf2e.equipment-srd": _fakePack("pf2e.equipment-srd",
        [{ _id: "staffEquipId01", name: "Staff", type: "weapon" }],
        { staffEquipId01: STAFF_DOC },
      ),
    });
  });
  afterEach(_clearGame);

  it("overwrites system with SRD data when slug matches", async () => {
    const shell = _shellSpell({ name: "fireball", slug: "fireball", rank: 3 });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    // SRD system fields land
    const sys = resolved!.system as {
      description: { value: string };
      damage:      Record<string, unknown>;
      defense:     { save: { statistic: string } };
      range:       { value: string };
    };
    expect(sys.description.value).toContain("roaring blast of fire");
    expect(sys.damage["0"])      .toBeDefined();
    expect(sys.defense.save.statistic).toBe("reflex");
    expect(sys.range.value)      .toBe("500 feet");
  });

  it("preserves the shell's _id so Phase 2 cross-references stay valid", async () => {
    const shell = _shellSpell({ name: "fireball", slug: "fireball", rank: 3 });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    expect(resolved!._id).toBe("BridgeMintedSpId");
  });

  it("preserves the shell's system.location.value (parent entry linkage)", async () => {
    const shell = _shellSpell({
      name: "fireball", slug: "fireball", rank: 3, locId: "MyEntryId00xy",
    });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    const sys = resolved!.system as { location: { value: string | null } };
    expect(sys.location.value).toBe("MyEntryId00xy");
  });

  it("preserves the shell's name (actor-decorated strikes keep decoration)", async () => {
    const shell = _shellSpell({ name: "fireball", slug: "fireball", rank: 3 });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    // SRD's name is "Fireball" (title case) — shell carries the
    // bridge's lower-cased prose form. We keep the shell's name.
    expect(resolved!.name).toBe("fireball");
  });

  it("preserves bridge flags and stamps compendium_source", async () => {
    const shell = _shellSpell({ name: "fireball", slug: "fireball", rank: 3 });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    const flag = resolved!.flags[MODULE_ID];
    expect(flag.source)            .toBe(ITEM_SOURCE_MARKER);
    expect(flag.slug)              .toBe("fireball");
    expect(flag.origin_name)       .toBe("fireball");
    expect(flag.compendium_source) .toBe(FIREBALL_DOC.uuid);
    expect(flag.resolved_from)     .toBe(FIREBALL_DOC.uuid);
  });

  it("adopts SRD img when present", async () => {
    const shell = _shellSpell({ name: "fireball", slug: "fireball", rank: 3 });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    expect(resolved!.img).toContain("magic/fire/projectile-fireball");
  });

  it("resolves equipment + weapon items against the equipment pack", async () => {
    const shell = _shellEquipment("staff", "staff");
    shell.type = "weapon";       // simulate a paired-weapon shell
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    expect(resolved!.type).toBe("weapon");
    const sys = resolved!.system as { description: { value: string }; bulk: { value: number } };
    expect(sys.description.value).toContain("long wooden walking stick");
    expect(sys.bulk.value)       .toBe(1);
  });
});


describe("resolvePf2eItemsAgainstSrd — focus spell tradition handling", () => {
  beforeEach(() => {
    _installGame({
      "pf2e.spells-srd": _fakePack("pf2e.spells-srd",
        [{ _id: "forceBarrageId01", name: "Force Barrage", type: "spell" }],
        { forceBarrageId01: FORCE_BARRAGE_DOC },
      ),
    });
  });
  afterEach(_clearGame);

  it("re-blanks traits.traditions on focus spells regardless of SRD value", async () => {
    // SRD has `traditions: ["arcane", "occult"]`. PF2e v8's spell
    // _preUpdate clears traditions on focus spells; matching that
    // behaviour upfront prevents drift between pre-create and
    // post-create state.
    const focusShell = _shellSpell({
      name: "Force Barrage", slug: "force-barrage", rank: 1, isFocus: true,
    });
    const [resolved] = await resolvePf2eItemsAgainstSrd([focusShell]);
    const sys = resolved!.system as { traits: { traditions: string[]; value: string[] } };
    expect(sys.traits.traditions).toEqual([]);
    expect(sys.traits.value)     .toContain("concentrate");  // SRD trait kept
  });

  it("keeps SRD traits.traditions intact on non-focus spells", async () => {
    const nonFocus = _shellSpell({
      name: "Force Barrage", slug: "force-barrage", rank: 1, isFocus: false,
    });
    const [resolved] = await resolvePf2eItemsAgainstSrd([nonFocus]);
    const sys = resolved!.system as { traits: { traditions: string[] } };
    expect(sys.traits.traditions).toEqual(["arcane", "occult"]);
  });
});


describe("resolvePf2eItemsAgainstSrd — defence", () => {
  it("returns input unchanged when game globals are absent", async () => {
    _clearGame();
    const items = [_shellSpell({ name: "fireball", slug: "fireball", rank: 3 })];
    const out   = await resolvePf2eItemsAgainstSrd(items);
    expect(out).toBe(items);
  });

  it("returns input unchanged when neither pack is installed", async () => {
    _installGame({});
    const items = [_shellSpell({ name: "fireball", slug: "fireball", rank: 3 })];
    const out   = await resolvePf2eItemsAgainstSrd(items);
    expect(out).toBe(items);
    _clearGame();
  });

  it("returns empty input as-is without consulting any pack", async () => {
    _installGame({
      "pf2e.spells-srd": _fakePack("pf2e.spells-srd", [], {}),
    });
    const out = await resolvePf2eItemsAgainstSrd([]);
    expect(out).toEqual([]);
    _clearGame();
  });

  it("passes shells with no matching SRD entry through unchanged", async () => {
    _installGame({
      "pf2e.spells-srd": _fakePack("pf2e.spells-srd", [], {}),
    });
    const shell = _shellSpell({ name: "Made-Up Cantrip", slug: "made-up-cantrip", rank: 0 });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    expect(resolved).toBe(shell);
    expect((resolved!.system as { description: { value: string } }).description.value).toBe("");
    _clearGame();
  });

  it("skips melee + action + spellcastingEntry items (no SRD equivalent)", async () => {
    _installGame({
      "pf2e.spells-srd":    _fakePack("pf2e.spells-srd", [], {}),
      "pf2e.equipment-srd": _fakePack("pf2e.equipment-srd", [], {}),
    });
    const melee = _shellMelee("staff", "staff");
    const [resolved] = await resolvePf2eItemsAgainstSrd([melee]);
    expect(resolved).toBe(melee);
    _clearGame();
  });

  it("rejects same-slug cross-type collisions (spell shield vs equipment shield)", async () => {
    // Equipment pack carries a "shield" Item that's not a weapon —
    // the resolver must skip this rather than overlay an
    // equipment-shaped doc onto a weapon shell.
    _installGame({
      "pf2e.equipment-srd": _fakePack("pf2e.equipment-srd",
        [{ _id: "shieldEquipId01", name: "Shield", type: "equipment" }],
        { shieldEquipId01: SHIELD_SPELL_DOC },
      ),
    });
    const weaponShell = _shellEquipment("shield", "shield");
    weaponShell.type = "weapon";
    const [resolved] = await resolvePf2eItemsAgainstSrd([weaponShell]);
    // Type mismatch (shell=weapon, srd=equipment) → pass through.
    expect(resolved).toBe(weaponShell);
    _clearGame();
  });

  it("isolates failures — a getDocument throw on item A does NOT break item B", async () => {
    _installGame({
      "pf2e.spells-srd": {
        metadata:     { id: "pf2e.spells-srd" },
        documentName: "Item",
        index: {
          entries: [
            { _id: "BAD", name: "Fireball",       type: "spell" },
            { _id: "OK",  name: "Force Barrage", type: "spell" },
          ],
          find(p: (e: FakePackEntry) => boolean) {
            return this.entries.find(p);
          },
          [Symbol.iterator]() { return this.entries[Symbol.iterator](); },
        },
        async getDocument(id: string) {
          if (id === "BAD") throw new Error("simulated pack failure");
          if (id === "OK")  return { uuid: FORCE_BARRAGE_DOC.uuid, toObject: () => FORCE_BARRAGE_DOC.source };
          return null;
        },
        async getIndex() { return null; },
      },
    });
    const itemA = _shellSpell({ name: "Fireball",      slug: "fireball",      rank: 3 });
    const itemB = _shellSpell({ name: "Force Barrage", slug: "force-barrage", rank: 1 });
    const out   = await resolvePf2eItemsAgainstSrd([itemA, itemB]);
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(itemA);                                      // failed → shell
    expect((out[1]!.system as { damage: Record<string, unknown> }).damage["0"]).toBeDefined(); // succeeded
    _clearGame();
  });
});


describe("resolvePf2eItemsAgainstSrd — extended index path", () => {
  it("prefers entry.system.slug when the extended index made it available", async () => {
    // Some entries have ambiguous names (e.g. PF2e remaster renames)
    // — the extended-index slug field disambiguates. Confirm we use
    // it when present.
    const spy = vi.fn().mockResolvedValue(undefined);
    _installGame({
      "pf2e.spells-srd": {
        metadata:     { id: "pf2e.spells-srd" },
        documentName: "Item",
        index: {
          entries: [{
            _id: "renamedId001",
            // Name mismatched from slug — only system.slug matches.
            name: "Renamed Burst",
            type: "spell",
            system: { slug: "fireball" },
          }],
          find(p: (e: FakePackEntry) => boolean) {
            return this.entries.find(p);
          },
          [Symbol.iterator]() { return this.entries[Symbol.iterator](); },
        },
        async getDocument(_id: string) {
          return { uuid: "Compendium.pf2e.spells-srd.Item.renamedId001", toObject: () => FIREBALL_DOC.source };
        },
        getIndex: spy,
      },
    });
    const shell = _shellSpell({ name: "fireball", slug: "fireball", rank: 3 });
    const [resolved] = await resolvePf2eItemsAgainstSrd([shell]);
    // Resolution succeeded via the system.slug branch.
    const sys = resolved!.system as { description: { value: string } };
    expect(sys.description.value).toContain("roaring blast of fire");
    // getIndex was called to extend the index with system.slug.
    expect(spy).toHaveBeenCalledWith({ fields: ["system.slug"] });
    _clearGame();
  });
});
