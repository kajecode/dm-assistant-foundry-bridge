/**
 * Unit tests for the kind-aware folder helper (bridge#24).
 *
 * Mocks Foundry's `game.folders` + `Folder` globals via vi.stubGlobal
 * so the find-or-create idempotency can be exercised without
 * actually running inside a Foundry world. Each test starts with a
 * fresh in-memory folder registry to keep assertions isolated.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  findOrCreateFolder,
  folderNameFor,
  resolveActorFolderId,
  resolveDmNotesFolderId,
  resolveObjectSubFolderId,
  objectTypeToFolderName,
  MISC_FOLDER_NAME,
} from "../src/foundry/folders.js";
import { SETTING } from "../src/settings/keys.js";

interface FakeFolder {
  id:      string;
  name:    string;
  type:    string;
  /** Parent reference. Production `parentIdOf` accepts:
   *  - bare string ID (what `Folder.create({ folder: rootId })` stores)
   *  - resolved Folder document object `{ id, … }` (Foundry runtime)
   *  - `null` for actual roots.
   *
   *  The regression tests for v0.13.0 → v0.13.1 (parent-object shape)
   *  exercise the object branch directly. */
  folder?: string | { id: string } | null;
  /** Alternative legacy accessor some Foundry contexts exposed. */
  parent?: string | { id: string } | null;
}

let fakeRegistry: FakeFolder[];
let nextId: number;

beforeEach(() => {
  fakeRegistry = [];
  nextId       = 1;

  // game.folders.find: linear scan over the in-memory registry.
  // game.settings.get: returns the folder prefix; tests can override
  // via vi.stubGlobal on a per-test basis.
  vi.stubGlobal("game", {
    folders: {
      find: (pred: (f: FakeFolder) => boolean) =>
        fakeRegistry.find(pred),
    },
    settings: {
      get: (mod: string, key: string) => {
        if (key === SETTING.folderPrefix) return "DM Assistant";
        return "";
      },
    },
  });

  // Folder.create: append to the in-memory registry + assign a
  // monotonically-increasing id mimicking Foundry's randomID().
  // The `folder` (parent ID) arg is captured so nested-folder tests
  // can assert on the folder hierarchy.
  vi.stubGlobal("Folder", {
    create: vi.fn(async (data: { name: string; type: string; folder?: string | null }) => {
      const created: FakeFolder = {
        id:     `folder-${nextId++}`,
        name:   data.name,
        type:   data.type,
        folder: data.folder ?? null,
      };
      fakeRegistry.push(created);
      return created;
    }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("folderNameFor", () => {
  it("composes the prefix and the kind-specific label", () => {
    expect(folderNameFor("npc", "actor")).toBe("DM Assistant — NPCs");
    expect(folderNameFor("creature", "actor")).toBe("DM Assistant — Creatures");
    expect(folderNameFor("npc", "dm-notes")).toBe("DM Assistant — NPC DM Notes");
    expect(folderNameFor("creature", "dm-notes")).toBe("DM Assistant — Creature DM Notes");
  });

  it("supports forward-compat journal kinds (shop, location, faction)", () => {
    // Bridge #25 / #26 will consume these; pre-wiring the labels
    // here means the orchestrator code can ship in any order.
    expect(folderNameFor("shop",     "journal")).toBe("DM Assistant — Shops");
    expect(folderNameFor("location", "journal")).toBe("DM Assistant — Locations");
    expect(folderNameFor("faction",  "journal")).toBe("DM Assistant — Factions");
  });

  it("falls back to 'Other' for unknown (kind, role) pairs", () => {
    // Defensive: a future kind that ships before this dict is
    // updated should still land somewhere predictable rather than
    // crash the import.
    expect(folderNameFor("vehicle", "actor")).toBe("DM Assistant — Other");
  });

  it("honors the operator's configured prefix", () => {
    vi.stubGlobal("game", {
      folders:  { find: () => undefined },
      settings: { get: () => "Withering Dawn" },
    });
    expect(folderNameFor("npc", "actor")).toBe("Withering Dawn — NPCs");
  });

  it("falls back to the default prefix when the setting is empty", () => {
    vi.stubGlobal("game", {
      folders:  { find: () => undefined },
      settings: { get: () => "" },
    });
    expect(folderNameFor("npc", "actor")).toBe("DM Assistant — NPCs");
  });
});

describe("findOrCreateFolder", () => {
  it("creates a new folder when none exists", async () => {
    const id = await findOrCreateFolder("Test Folder", "Actor");
    expect(id).toBe("folder-1");
    expect(fakeRegistry).toHaveLength(1);
    expect(fakeRegistry[0]?.name).toBe("Test Folder");
    expect(fakeRegistry[0]?.type).toBe("Actor");
  });

  it("returns the existing folder ID on second call (idempotent)", async () => {
    const first  = await findOrCreateFolder("Test Folder", "Actor");
    const second = await findOrCreateFolder("Test Folder", "Actor");
    expect(first).toBe(second);
    // Critical assertion — the v1 #24 bug was creating duplicates
    // on every import. Only one folder should ever exist for a
    // given (name, type) pair.
    expect(fakeRegistry).toHaveLength(1);
  });

  it("treats Actor and JournalEntry folders with the same name as distinct", async () => {
    // Foundry's folder model is per-document-type; an Actor folder
    // and a JournalEntry folder can both legitimately exist with
    // the name "DM Assistant — NPC DM Notes". The bridge never
    // does this, but the helper must not collapse the two on
    // lookup.
    const actorId   = await findOrCreateFolder("Shared Name", "Actor");
    const journalId = await findOrCreateFolder("Shared Name", "JournalEntry");
    expect(actorId).not.toBe(journalId);
    expect(fakeRegistry).toHaveLength(2);
  });

  it("throws if Folder.create returns null", async () => {
    vi.stubGlobal("Folder", { create: vi.fn(async () => null) });
    await expect(findOrCreateFolder("Bad Folder", "Actor")).rejects.toThrow(/null/);
  });
});

describe("resolveActorFolderId + resolveDmNotesFolderId", () => {
  it("resolves NPC actor folder ID", async () => {
    const id = await resolveActorFolderId("npc");
    expect(fakeRegistry[0]?.name).toBe("DM Assistant — NPCs");
    expect(fakeRegistry[0]?.type).toBe("Actor");
    expect(fakeRegistry[0]?.id).toBe(id);
  });

  it("resolves Creature actor folder ID — distinct from NPC", async () => {
    const npcId      = await resolveActorFolderId("npc");
    const creatureId = await resolveActorFolderId("creature");
    expect(npcId).not.toBe(creatureId);
    expect(fakeRegistry).toHaveLength(2);
    const names = fakeRegistry.map((f) => f.name).sort();
    expect(names).toEqual(["DM Assistant — Creatures", "DM Assistant — NPCs"]);
  });

  it("resolves NPC DM-notes folder ID as a JournalEntry-typed folder", async () => {
    const id = await resolveDmNotesFolderId("npc");
    const folder = fakeRegistry.find((f) => f.id === id);
    expect(folder?.name).toBe("DM Assistant — NPC DM Notes");
    expect(folder?.type).toBe("JournalEntry");
  });

  it("resolveActorFolderId is idempotent across calls", async () => {
    const first  = await resolveActorFolderId("npc");
    const second = await resolveActorFolderId("npc");
    const third  = await resolveActorFolderId("npc");
    expect(first).toBe(second);
    expect(second).toBe(third);
    expect(fakeRegistry).toHaveLength(1);
  });
});


// ─── #35 — Item sub-folder routing ─────────────────────────────────────────

describe("objectTypeToFolderName", () => {
  it("maps Object Taxonomy leaves to merged folder names", () => {
    // Mundane + Magic Weapons fold into a single Weapons folder —
    // a DM scanning their library wants all weapons together.
    expect(objectTypeToFolderName("Mundane Weapons")).toBe("Weapons");
    expect(objectTypeToFolderName("Magic Weapons")).toBe("Weapons");
    expect(objectTypeToFolderName("Mundane Armor & Shields")).toBe("Armor & Shields");
    expect(objectTypeToFolderName("Magic Armor & Shields")).toBe("Armor & Shields");
  });

  it("maps each canonical Object Taxonomy leaf to its labeled folder", () => {
    // Spot-check the full vocabulary lands somewhere named, not Misc.
    const leaves = [
      "Tools & Kits", "Adventuring Gear", "Reagents", "Raw Materials",
      "Commodities", "Potions", "Rings", "Scrolls / Spells",
      "Wondrous Items", "Wands / Staves / Rods", "Artifacts",
    ];
    for (const leaf of leaves) {
      const folder = objectTypeToFolderName(leaf);
      expect(folder).not.toBe(MISC_FOLDER_NAME);
      expect(folder.length).toBeGreaterThan(0);
    }
  });

  it("falls back to the dnd5e item-type bucket when front-matter is empty", () => {
    expect(objectTypeToFolderName(undefined, "weapon")).toBe("Weapons");
    expect(objectTypeToFolderName(undefined, "consumable")).toBe("Consumables");
    expect(objectTypeToFolderName(undefined, "tool")).toBe("Tools & Kits");
    expect(objectTypeToFolderName(undefined, "equipment")).toBe("Adventuring Gear");
    expect(objectTypeToFolderName(undefined, "loot")).toBe("Misc");
  });

  it("prefers front-matter taxonomy over the dnd5e item-type bucket", () => {
    // A handcrafted Magic Weapon front-matter wins over the bridge's
    // best-effort `item_type: weapon` derivation.
    expect(objectTypeToFolderName("Magic Weapons", "weapon")).toBe("Weapons");
    expect(objectTypeToFolderName("Artifacts", "loot")).toBe("Artifacts");
  });

  it("maps the compendium-resolver path: dnd5e doc `type` field", () => {
    // Compendium-resolved items don't carry dm-a front-matter; the
    // resolver passes the raw doc's `type` instead.
    expect(objectTypeToFolderName(undefined, "spell")).toBe("Spells");
    expect(objectTypeToFolderName(undefined, "feat")).toBe("Features");
    expect(objectTypeToFolderName(undefined, "class")).toBe("Class Features");
    expect(objectTypeToFolderName(undefined, "background")).toBe("Backgrounds");
    expect(objectTypeToFolderName(undefined, "container")).toBe("Containers");
  });

  it("is case- and whitespace-insensitive on inputs", () => {
    expect(objectTypeToFolderName("  MUNDANE Weapons  ")).toBe("Weapons");
    expect(objectTypeToFolderName("magic armor & shields")).toBe("Armor & Shields");
    expect(objectTypeToFolderName(undefined, " SPELL ")).toBe("Spells");
  });

  it("accepts friendly aliases the operator might author", () => {
    // The ticket discussion noted "Features (or Abilities)" — accept both.
    expect(objectTypeToFolderName("Features")).toBe("Features");
    expect(objectTypeToFolderName("Abilities")).toBe("Features");
    expect(objectTypeToFolderName("Spells")).toBe("Spells");
  });

  it("falls through to Misc for unknown / empty inputs", () => {
    expect(objectTypeToFolderName(undefined, undefined)).toBe(MISC_FOLDER_NAME);
    expect(objectTypeToFolderName("")).toBe(MISC_FOLDER_NAME);
    expect(objectTypeToFolderName("Some Homebrew Category That Isn't Real")).toBe(MISC_FOLDER_NAME);
    expect(objectTypeToFolderName(undefined, "wholly-made-up-type")).toBe(MISC_FOLDER_NAME);
  });
});

describe("resolveObjectSubFolderId", () => {
  it("creates the Items root then the leaf sub-folder on first call", async () => {
    const id = await resolveObjectSubFolderId("Mundane Weapons");
    expect(fakeRegistry).toHaveLength(2);

    const root = fakeRegistry.find((f) => f.name === "DM Assistant — Items");
    const leaf = fakeRegistry.find((f) => f.name === "Weapons");
    expect(root).toBeDefined();
    expect(leaf).toBeDefined();
    expect(root?.type).toBe("Item");
    expect(leaf?.type).toBe("Item");
    expect(leaf?.folder).toBe(root?.id);                 // nested
    expect(id).toBe(leaf?.id);
  });

  it("re-uses the same leaf across calls (idempotent)", async () => {
    const first  = await resolveObjectSubFolderId("Mundane Weapons");
    const second = await resolveObjectSubFolderId("Magic Weapons");   // folds → same leaf
    expect(first).toBe(second);
    expect(fakeRegistry.filter((f) => f.name === "Weapons")).toHaveLength(1);
  });

  it("creates separate leaves under the same root for distinct categories", async () => {
    const weaponsId = await resolveObjectSubFolderId("Mundane Weapons");
    const ringsId   = await resolveObjectSubFolderId("Rings");
    const potionsId = await resolveObjectSubFolderId("Potions");

    expect(weaponsId).not.toBe(ringsId);
    expect(ringsId).not.toBe(potionsId);

    const rootId = fakeRegistry.find((f) => f.name === "DM Assistant — Items")?.id;
    const leaves = fakeRegistry.filter((f) => f.folder === rootId);
    expect(leaves.map((f) => f.name).sort()).toEqual(["Potions", "Rings", "Weapons"]);
    // One root + three leaves = four total.
    expect(fakeRegistry).toHaveLength(4);
  });

  it("routes unknown / empty inputs to the Misc leaf under the Items root", async () => {
    const id = await resolveObjectSubFolderId(undefined);
    const leaf = fakeRegistry.find((f) => f.id === id);
    expect(leaf?.name).toBe("Misc");

    const root = fakeRegistry.find((f) => f.name === "DM Assistant — Items");
    expect(leaf?.folder).toBe(root?.id);
  });

  it("does not collide a sub-folder with a top-level folder of the same name", async () => {
    // Pre-create a root-level "Weapons" folder (hand-made, no parent).
    await findOrCreateFolder("Weapons", "Item");
    expect(fakeRegistry).toHaveLength(1);

    // The bridge's sub-folder routing must create a SEPARATE Weapons
    // folder nested under `<prefix> — Items`, not collapse onto the
    // hand-made one.
    const id = await resolveObjectSubFolderId("Mundane Weapons");
    expect(fakeRegistry).toHaveLength(3);   // root-Weapons + Items + Items/Weapons

    const itemsRoot = fakeRegistry.find((f) => f.name === "DM Assistant — Items");
    const nestedWeapons = fakeRegistry.find(
      (f) => f.name === "Weapons" && f.folder === itemsRoot?.id,
    );
    expect(nestedWeapons).toBeDefined();
    expect(nestedWeapons?.id).toBe(id);
  });

  it("uses front_matter.type when both hints are present", async () => {
    // item_type=weapon would map to Weapons; front_matter="Artifacts"
    // is richer and should win.
    const id = await resolveObjectSubFolderId("Artifacts", "weapon");
    const leaf = fakeRegistry.find((f) => f.id === id);
    expect(leaf?.name).toBe("Artifacts");
  });

  // Regression — v0.13.0 shipped with `parentIdOf` only handling the
  // *raw* string shape of `Folder#folder`. Foundry v12+ runtime
  // instances resolve `folder` through a getter to the parent Folder
  // *document object* (an `{ id, name, type }`-ish shape). The old
  // code read that as `null`, missed the lookup, and minted a fresh
  // sub-folder on every import — observed in production as
  // `<prefix> — Items` accumulating multiple "Weapons" leaves.
  it("re-uses an existing leaf when Foundry returns parent as a resolved Folder object (#35 regression)", async () => {
    // Seed the registry with a root + a leaf whose `folder` is the
    // resolved document object (matches the runtime shape, not the
    // raw string the mock used elsewhere).
    fakeRegistry.push(
      { id: "root-1", name: "DM Assistant — Items", type: "Item", folder: null },
      {
        id:     "leaf-1",
        name:   "Weapons",
        type:   "Item",
        folder: { id: "root-1" },                       // ← runtime-resolved Folder doc
      },
    );
    nextId = 2;

    const id = await resolveObjectSubFolderId("Mundane Weapons");

    // Must reuse the pre-existing leaf — NOT mint a duplicate.
    expect(id).toBe("leaf-1");
    const weapons = fakeRegistry.filter((f) => f.name === "Weapons" && f.type === "Item");
    expect(weapons).toHaveLength(1);
  });

  it("re-uses an existing leaf when Foundry exposes parent via `parent` (legacy shape)", async () => {
    fakeRegistry.push(
      { id: "root-9", name: "DM Assistant — Items", type: "Item", folder: null },
      {
        id:     "leaf-9",
        name:   "Potions",
        type:   "Item",
        parent: { id: "root-9" },     // ← alternative legacy accessor
      },
    );
    nextId = 10;

    const id = await resolveObjectSubFolderId("Potions");
    expect(id).toBe("leaf-9");
    expect(fakeRegistry.filter((f) => f.name === "Potions")).toHaveLength(1);
  });
});
