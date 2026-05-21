/**
 * Unit tests for the bulk Item-folder realign migration (bridge#36).
 *
 * The function operates over `game.items` + `game.folders` runtime
 * collections. The tests stub minimal in-memory fakes for both and
 * for `Item.updateDocuments` / `Folder.deleteDocuments` so the
 * orchestration is exercisable without a real Foundry instance.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  realignItemFolders,
  _internalForTests,
} from "../src/migrations/realignItemFolders.js";
import { MODULE_ID, SETTING } from "../src/settings/keys.js";

// ─── Fakes ─────────────────────────────────────────────────────────────────

interface FakeItem {
  id:     string;
  name:   string;
  type:   string;
  folder: { id: string } | string | null;
  flags:  Record<string, Record<string, unknown>>;
  getFlag(scope: string, key: string): unknown;
}

interface FakeFolder {
  id:       string;
  name:     string;
  type:     string;
  folder:   { id: string } | string | null;
  contents: ReadonlyArray<unknown>;
}

function makeItem(opts: {
  id:        string;
  name:      string;
  type:      string;
  folderId:  string | null;
  bridge?:   boolean;
  slug?:     string;
  objectSlug?: string;
}): FakeItem {
  const flags: Record<string, Record<string, unknown>> = {};
  if (opts.bridge !== false) {
    flags[MODULE_ID] = {
      source: "dm-assistant",
      slug:        opts.slug       ?? opts.id,
      object_slug: opts.objectSlug ?? opts.id,
    };
  }
  return {
    id:     opts.id,
    name:   opts.name,
    type:   opts.type,
    folder: opts.folderId ? { id: opts.folderId } : null,
    flags,
    getFlag(scope, key) {
      return flags[scope]?.[key];
    },
  };
}

function makeFolder(opts: {
  id:        string;
  name:      string;
  parentId:  string | null;
  contents?: ReadonlyArray<unknown>;
}): FakeFolder {
  const f: FakeFolder = {
    id:     opts.id,
    name:   opts.name,
    type:   "Item",
    folder: opts.parentId ? { id: opts.parentId } : null,
    // Reactive getter: scans the global `items` array for entries
    // whose `folder.id === this.id`. Mirrors Foundry's runtime
    // behaviour (`Folder#contents` is a getter, not a static field)
    // — critical for the cleanup pass, which checks `.contents`
    // *after* the moves have been applied.
    get contents(): ReadonlyArray<unknown> {
      return items.filter((i) => {
        const fid = typeof i.folder === "object" && i.folder ? i.folder.id : i.folder;
        return fid === opts.id;
      });
    },
  };
  // Allow a seed value when the test wants to assert a "pre-existing
  // non-empty" folder without seeding items. Tests that pass an
  // explicit `contents` value get the static override; everything
  // else uses the reactive getter above.
  if (opts.contents !== undefined) {
    Object.defineProperty(f, "contents", { value: opts.contents });
  }
  return f;
}

let items:       FakeItem[];
let folders:     FakeFolder[];
let nextId:      number;
let updateCalls: Array<ReadonlyArray<{ _id: string; folder: string }>>;
let deleteCalls: Array<ReadonlyArray<string>>;

beforeEach(() => {
  items       = [];
  folders     = [];
  nextId      = 100;
  updateCalls = [];
  deleteCalls = [];

  vi.stubGlobal("game", {
    items: {
      filter: (p: (i: FakeItem) => boolean) =>
        Array.prototype.filter.call(items, p as (v: FakeItem, i: number, a: FakeItem[]) => boolean),
    },
    folders: {
      find:   (p: (f: FakeFolder) => boolean) =>
        Array.prototype.find.call(folders, p as (v: FakeFolder, i: number, a: FakeFolder[]) => boolean),
      filter: (p: (f: FakeFolder) => boolean) =>
        Array.prototype.filter.call(folders, p as (v: FakeFolder, i: number, a: FakeFolder[]) => boolean),
    },
    settings: {
      get: (mod: string, key: string) => {
        if (key === SETTING.folderPrefix) return "DM Assistant";
        if (key === SETTING.baseUrl)      return "";   // refetch off by default
        if (key === SETTING.campaignId)   return "";
        if (key === SETTING.apiKey)       return "";
        return "";
      },
    },
  });

  vi.stubGlobal("Folder", {
    create: vi.fn(async (data: { name: string; type: string; folder?: string | null }) => {
      // Important: route through `makeFolder` so the newly-created
      // folder gets the reactive `contents` getter. Without that the
      // cleanup pass would see freshly-created leaves as empty and
      // delete them right after we'd just moved Items into them.
      const created = makeFolder({
        id:       `folder-${nextId++}`,
        name:     data.name,
        parentId: data.folder ?? null,
      });
      folders.push(created);
      return created;
    }),
    deleteDocuments: vi.fn(async (ids: ReadonlyArray<string>) => {
      deleteCalls.push(ids);
      for (const id of ids) {
        const idx = folders.findIndex((f) => f.id === id);
        if (idx >= 0) folders.splice(idx, 1);
      }
    }),
  });

  vi.stubGlobal("Item", {
    updateDocuments: vi.fn(async (updates: ReadonlyArray<{ _id: string; folder: string }>) => {
      updateCalls.push(updates);
      for (const u of updates) {
        const item = items.find((i) => i.id === u._id);
        if (item) item.folder = { id: u.folder };
      }
    }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});


// ─── Identity filter ───────────────────────────────────────────────────────

describe("isBridgeItem (identity filter)", () => {
  it("accepts Items with flags[MODULE_ID].source === 'dm-assistant'", () => {
    const item = makeItem({ id: "i1", name: "Sword", type: "weapon", folderId: null });
    expect(_internalForTests.isBridgeItem(item)).toBe(true);
  });

  it("rejects Items without the bridge flag (hand-authored)", () => {
    const item = makeItem({ id: "i1", name: "Sword", type: "weapon", folderId: null, bridge: false });
    expect(_internalForTests.isBridgeItem(item)).toBe(false);
  });

  it("rejects Items whose source flag is from another module", () => {
    const item = makeItem({ id: "i1", name: "Sword", type: "weapon", folderId: null });
    item.flags[MODULE_ID]!["source"] = "some-other-module";
    expect(_internalForTests.isBridgeItem(item)).toBe(false);
  });
});


// ─── folderIdOf (parent normalisation) ─────────────────────────────────────

describe("folderIdOf", () => {
  it("extracts the parent ID from the resolved-object shape", () => {
    expect(_internalForTests.folderIdOf({ folder: { id: "f-1" } })).toBe("f-1");
  });

  it("returns the bare string when Foundry stores raw data", () => {
    expect(_internalForTests.folderIdOf({ folder: "f-2" })).toBe("f-2");
  });

  it("returns null for actual root-level docs", () => {
    expect(_internalForTests.folderIdOf({ folder: null })).toBeNull();
    expect(_internalForTests.folderIdOf({ folder: undefined })).toBeNull();
  });
});


// ─── End-to-end realign ────────────────────────────────────────────────────

describe("realignItemFolders — end-to-end", () => {
  it("moves bridge-flagged Items into their taxonomy sub-folder", async () => {
    // Pre-seed: an Items root, a weapon in flat root layout (no leaf
    // yet), and one hand-authored Item that must NOT be touched.
    folders.push(makeFolder({ id: "items-root", name: "DM Assistant — Items", parentId: null }));
    items.push(makeItem({
      id: "i-1", name: "Longsword", type: "weapon", folderId: "items-root",
    }));
    items.push(makeItem({
      id: "i-2", name: "Hand-Made Dagger", type: "weapon", folderId: "items-root", bridge: false,
    }));

    const report = await realignItemFolders({ refetch: false });

    expect(report.itemsScanned).toBe(1);   // hand-made is filtered out
    expect(report.itemsMoved).toBe(1);
    expect(report.plannedMoves).toHaveLength(1);
    expect(report.plannedMoves[0]!.itemName).toBe("Longsword");
    expect(report.plannedMoves[0]!.toName).toBe("Weapons");

    // The bridge-flagged Item moved; the hand-made one didn't.
    const moved = items.find((i) => i.id === "i-1");
    const handmade = items.find((i) => i.id === "i-2");
    expect(typeof moved!.folder === "object" && (moved!.folder as { id: string }).id).toBeTruthy();
    expect(typeof handmade!.folder === "object" && (handmade!.folder as { id: string }).id)
      .toBe("items-root");

    // A `Weapons` leaf was lazily created under the Items root.
    const weapons = folders.find((f) => f.name === "Weapons");
    expect(weapons).toBeDefined();
    expect((weapons!.folder as { id: string }).id).toBe("items-root");
  });

  it("uses ONE batch updateDocuments call regardless of Item count", async () => {
    folders.push(makeFolder({ id: "items-root", name: "DM Assistant — Items", parentId: null }));
    for (let i = 0; i < 5; i++) {
      items.push(makeItem({
        id: `i-${i}`, name: `Weapon ${i}`, type: "weapon", folderId: "items-root",
      }));
    }

    await realignItemFolders({ refetch: false });
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toHaveLength(5);
  });

  it("deletes empty duplicate sub-folders left over from the v0.13.0 bug", async () => {
    folders.push(
      makeFolder({ id: "items-root",  name: "DM Assistant — Items", parentId: null }),
      makeFolder({ id: "weapons-1",   name: "Weapons",              parentId: "items-root", contents: ["x"] }),
      makeFolder({ id: "weapons-dup", name: "Weapons",              parentId: "items-root" }),
      makeFolder({ id: "weapons-emp", name: "Weapons",              parentId: "items-root" }),
    );

    const report = await realignItemFolders({ refetch: false });

    expect(report.foldersDeleted).toBe(2);
    expect(report.plannedDeletes.map((d) => d.id).sort()).toEqual(["weapons-dup", "weapons-emp"]);
    // The non-empty Weapons folder survives.
    expect(folders.find((f) => f.id === "weapons-1")).toBeDefined();
    expect(folders.find((f) => f.id === "weapons-dup")).toBeUndefined();
    expect(folders.find((f) => f.id === "weapons-emp")).toBeUndefined();
  });

  it("does NOT delete a duplicate sub-folder that has contents", async () => {
    // Safety guard: two non-empty `Weapons` folders should both
    // survive — merging contents is a separate feature, not in v1.
    folders.push(
      makeFolder({ id: "items-root", name: "DM Assistant — Items", parentId: null }),
      makeFolder({ id: "weapons-1",  name: "Weapons", parentId: "items-root", contents: ["a"] }),
      makeFolder({ id: "weapons-2",  name: "Weapons", parentId: "items-root", contents: ["b"] }),
    );

    const report = await realignItemFolders({ refetch: false });
    expect(report.foldersDeleted).toBe(0);
    expect(folders.filter((f) => f.name === "Weapons")).toHaveLength(2);
  });

  it("is idempotent — running twice in a row with no changes is a no-op", async () => {
    folders.push(
      makeFolder({ id: "items-root", name: "DM Assistant — Items", parentId: null }),
      makeFolder({ id: "weapons-1",  name: "Weapons", parentId: "items-root", contents: ["x"] }),
    );
    items.push(makeItem({
      id: "i-1", name: "Longsword", type: "weapon", folderId: "weapons-1",
    }));

    const first = await realignItemFolders({ refetch: false });
    expect(first.itemsMoved).toBe(0);
    expect(first.itemsAlreadyOk).toBe(1);
    expect(first.foldersDeleted).toBe(0);

    const second = await realignItemFolders({ refetch: false });
    expect(second.itemsMoved).toBe(0);
    expect(second.itemsAlreadyOk).toBe(1);
    expect(second.foldersDeleted).toBe(0);

    // No DB writes — neither batch call was invoked the second time
    // either (both runs were no-ops).
    expect(updateCalls).toHaveLength(0);
    expect(deleteCalls).toHaveLength(0);
  });

  it("dry-run logs the plan without writing", async () => {
    folders.push(
      makeFolder({ id: "items-root", name: "DM Assistant — Items", parentId: null }),
      makeFolder({ id: "weapons-1",  name: "Weapons", parentId: "items-root", contents: ["x"] }),
      makeFolder({ id: "weapons-dup", name: "Weapons", parentId: "items-root" }),
    );
    items.push(makeItem({
      id: "i-1", name: "Longsword", type: "weapon", folderId: "items-root",
    }));

    const report = await realignItemFolders({ dryRun: true, refetch: false });

    expect(report.dryRun).toBe(true);
    expect(report.plannedMoves).toHaveLength(1);
    expect(report.plannedDeletes).toHaveLength(1);
    expect(report.itemsMoved).toBe(0);
    expect(report.foldersDeleted).toBe(0);

    // No DB writes were issued.
    expect(updateCalls).toHaveLength(0);
    expect(deleteCalls).toHaveLength(0);

    // And the world state didn't drift.
    const item = items.find((i) => i.id === "i-1");
    expect(typeof item!.folder === "object" && (item!.folder as { id: string }).id)
      .toBe("items-root");
    expect(folders.find((f) => f.id === "weapons-dup")).toBeDefined();
  });

  it("routes by Item.type when refetch is off (and even when on but cfg is empty)", async () => {
    folders.push(makeFolder({ id: "items-root", name: "DM Assistant — Items", parentId: null }));
    items.push(
      makeItem({ id: "i-1", name: "Spell Scroll",   type: "spell",      folderId: "items-root" }),
      makeItem({ id: "i-2", name: "Background",     type: "background", folderId: "items-root" }),
      makeItem({ id: "i-3", name: "Consumable",     type: "consumable", folderId: "items-root" }),
      makeItem({ id: "i-4", name: "Misc Whatsit",   type: "loot",       folderId: "items-root" }),
    );

    const report = await realignItemFolders({ refetch: false });

    const movesByName = Object.fromEntries(
      report.plannedMoves.map((m) => [m.itemName, m.toName]),
    );
    expect(movesByName).toEqual({
      "Spell Scroll": "Spells",
      "Background":   "Backgrounds",
      "Consumable":   "Consumables",
      "Misc Whatsit": "Misc",
    });
  });

  it("skips bridge-flagged Items whose type field is empty (no taxonomy hint)", async () => {
    folders.push(makeFolder({ id: "items-root", name: "DM Assistant — Items", parentId: null }));
    items.push(makeItem({
      id: "i-1", name: "Mystery", type: "", folderId: "items-root",
    }));

    const report = await realignItemFolders({ refetch: false });
    expect(report.itemsSkipped).toBe(1);
    expect(report.plannedMoves).toHaveLength(0);
  });

  it("doesn't touch sub-folders outside `<prefix> — Items`", async () => {
    // A hand-made root-level `Weapons` folder + the bridge's nested
    // one should NOT trip the cleanup. Only sub-folders under the
    // Items root are candidates for deletion.
    folders.push(
      makeFolder({ id: "items-root",     name: "DM Assistant — Items", parentId: null }),
      makeFolder({ id: "root-weapons",   name: "Weapons", parentId: null }),
      makeFolder({ id: "nested-weapons", name: "Weapons", parentId: "items-root" }),   // empty
    );

    const report = await realignItemFolders({ refetch: false });

    // No Items to move, no folders to delete (only one Weapons under
    // the Items root, and we never look at the root-level one).
    expect(report.foldersDeleted).toBe(0);
    expect(folders.find((f) => f.id === "root-weapons")).toBeDefined();
    expect(folders.find((f) => f.id === "nested-weapons")).toBeDefined();
  });

  it("handles the move + cleanup combo in one pass (the v0.13.0 fallout case)", async () => {
    // Real-world shape post-v0.13.0 bug: one root, two `Weapons`
    // sub-folders (one with a few items, one empty duplicate), and
    // a stray Item in the flat root that needs moving.
    folders.push(
      makeFolder({ id: "items-root",  name: "DM Assistant — Items", parentId: null }),
      makeFolder({ id: "weapons-1",   name: "Weapons", parentId: "items-root", contents: ["a"] }),
      makeFolder({ id: "weapons-dup", name: "Weapons", parentId: "items-root" }),
    );
    items.push(makeItem({
      id: "i-1", name: "Dragonfire Dagger", type: "weapon", folderId: "items-root",
    }));

    const report = await realignItemFolders({ refetch: false });
    expect(report.itemsMoved).toBe(1);
    expect(report.foldersDeleted).toBe(1);
    expect(report.plannedDeletes[0]!.id).toBe("weapons-dup");

    // The Item moved into the surviving Weapons leaf.
    const moved = items.find((i) => i.id === "i-1");
    expect((moved!.folder as { id: string }).id).toBe("weapons-1");
  });
});
