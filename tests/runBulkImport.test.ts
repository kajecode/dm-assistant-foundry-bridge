/**
 * Orchestrator tests for `runBulkImport` (#39 / dm-assistant#584).
 *
 * The three per-kind importers are `vi.mock`ed at the module level so
 * the orchestrator runs in isolation — no fetch, no Foundry document
 * creation. Each importer returns a deterministic shape and records
 * the call args; tests assert on call ordering, error handling,
 * cancellation, skip-if-exists, and progress reporting.
 *
 * The skip-if-exists branch reads `globalThis.game.{actors,journal,items}`
 * directly (see `documentExists` in runBulkImport.ts), so those tests
 * stub the `game` global with the bridge's identity flag layout.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MODULE_ID } from "../src/settings/keys.js";
import type { BulkPick } from "../src/import/runBulkImport.js";

vi.mock("../src/import/importActor.js", () => ({
  importActor: vi.fn(async (args: { slug: string; kind: string }) => ({
    kind:    args.kind,
    slug:    args.slug,
    actor:   `Actor.actor-${args.slug}`,
    journal: "created" as const,
  })),
}));

vi.mock("../src/import/importJournal.js", () => ({
  importJournal: vi.fn(async (args: { slug: string; kind: string }) => ({
    kind:    args.kind,
    slug:    args.slug,
    journal: `JournalEntry.journal-${args.slug}`,
  })),
}));

vi.mock("../src/import/importObject.js", () => ({
  importObject: vi.fn(async (args: { slug: string }) => ({
    kind: "object" as const,
    slug: args.slug,
    item: `Item.item-${args.slug}`,
  })),
}));

import { runBulkImport } from "../src/import/runBulkImport.js";
import { importActor }   from "../src/import/importActor.js";
import { importJournal } from "../src/import/importJournal.js";
import { importObject }  from "../src/import/importObject.js";

const importActorMock   = importActor   as unknown as ReturnType<typeof vi.fn>;
const importJournalMock = importJournal as unknown as ReturnType<typeof vi.fn>;
const importObjectMock  = importObject  as unknown as ReturnType<typeof vi.fn>;

const BASE_OPTS = {
  baseUrl:    "http://localhost:8000",
  campaignId: "test-campaign",
  dataPrefix: "data",
} as const;

beforeEach(() => {
  importActorMock.mockClear();
  importJournalMock.mockClear();
  importObjectMock.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});


describe("runBulkImport — empty picks", () => {
  it("returns a zeroed result + skips the per-kind dispatchers", async () => {
    const r = await runBulkImport([], BASE_OPTS);

    expect(r).toEqual({
      imported:   [],
      skipped:    [],
      failed:     [],
      cancelled:  false,
      totalPicks: 0,
    });
    expect(importActorMock).not.toHaveBeenCalled();
    expect(importJournalMock).not.toHaveBeenCalled();
    expect(importObjectMock).not.toHaveBeenCalled();
  });
});


describe("runBulkImport — happy path", () => {
  it("dispatches each pick to the right importer + accumulates successes", async () => {
    const picks: BulkPick[] = [
      { kind: "npc",      slug: "aldric-harwick",     name: "Aldric Harwick" },
      { kind: "object",   slug: "thorncall-blade",    name: "Thorncall Blade" },
      { kind: "shop",     slug: "the-crooked-hammer", name: "The Crooked Hammer" },
      { kind: "location", slug: "harwick-manor",      name: "Harwick Manor" },
      { kind: "creature", slug: "shadow-stalker",     name: "Shadow Stalker" },
      { kind: "faction",  slug: "elder-eye-cult",     name: "Elder Eye Cult" },
      { kind: "lore",     slug: "the-fall",           name: "The Fall" },
    ];

    const r = await runBulkImport(picks, BASE_OPTS);

    expect(r.imported).toHaveLength(7);
    expect(r.skipped).toHaveLength(0);
    expect(r.failed).toHaveLength(0);
    expect(r.cancelled).toBe(false);
    expect(r.totalPicks).toBe(7);

    // Routing: npc + creature → importActor (2 calls)
    expect(importActorMock).toHaveBeenCalledTimes(2);
    // Routing: object → importObject (1 call)
    expect(importObjectMock).toHaveBeenCalledTimes(1);
    // Routing: shop + location + faction + lore → importJournal (4 calls)
    expect(importJournalMock).toHaveBeenCalledTimes(4);

    // Sequential ordering — names match input order.
    expect(r.imported.map((s) => s.slug)).toEqual([
      "aldric-harwick", "thorncall-blade", "the-crooked-hammer",
      "harwick-manor",  "shadow-stalker",  "elder-eye-cult", "the-fall",
    ]);
  });

  it("threads name + kind through to BulkSuccess entries", async () => {
    const r = await runBulkImport(
      [{ kind: "npc", slug: "x", name: "Display Name" }],
      BASE_OPTS,
    );
    expect(r.imported[0]).toMatchObject({
      kind: "npc", slug: "x", name: "Display Name",
    });
  });

  it("forwards baseUrl / apiKey / timeoutMs / campaignId / dataPrefix to each importer", async () => {
    await runBulkImport(
      [{ kind: "shop", slug: "s1" }],
      { ...BASE_OPTS, apiKey: "secret", timeoutMs: 12000 },
    );
    expect(importJournalMock).toHaveBeenCalledWith({
      baseUrl:    "http://localhost:8000",
      apiKey:     "secret",
      timeoutMs:  12000,
      campaignId: "test-campaign",
      slug:       "s1",
      kind:       "shop",
      dataPrefix: "data",
    });
  });
});


describe("runBulkImport — continue-on-error", () => {
  it("records the failure + keeps processing remaining picks", async () => {
    importActorMock.mockImplementationOnce(async () => {
      throw new Error("404 not found");
    });

    const picks: BulkPick[] = [
      { kind: "npc",    slug: "missing", name: "Missing" },
      { kind: "npc",    slug: "ok-1",    name: "OK 1" },
      { kind: "object", slug: "ok-2",    name: "OK 2" },
    ];

    const r = await runBulkImport(picks, BASE_OPTS);

    expect(r.imported).toHaveLength(2);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0]).toMatchObject({
      kind:  "npc",
      slug:  "missing",
      name:  "Missing",
      error: "404 not found",
    });
    // The OK picks after the failure still ran.
    expect(r.imported.map((s) => s.slug)).toEqual(["ok-1", "ok-2"]);
    expect(r.cancelled).toBe(false);
  });

  it("coerces non-Error throws to a string for the failure entry", async () => {
    importJournalMock.mockImplementationOnce(async () => {
      throw "kaboom"; // bare string throw
    });

    const r = await runBulkImport(
      [{ kind: "shop", slug: "s1" }],
      BASE_OPTS,
    );
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0]!.error).toBe("kaboom");
  });
});


describe("runBulkImport — cancellation", () => {
  it("exits early when the AbortSignal is set BEFORE the next pick starts", async () => {
    const controller = new AbortController();

    // Abort after the first pick completes but before the second
    // pick's loop iteration begins.
    importJournalMock.mockImplementationOnce(async (args: { slug: string }) => {
      controller.abort();
      return {
        kind:    "shop",
        slug:    args.slug,
        journal: `JournalEntry.journal-${args.slug}`,
      };
    });

    const picks: BulkPick[] = [
      { kind: "shop", slug: "s1" },
      { kind: "shop", slug: "s2" },
      { kind: "shop", slug: "s3" },
    ];

    const r = await runBulkImport(picks, { ...BASE_OPTS, signal: controller.signal });

    // First pick completed (importer ran + aborted), then the loop
    // saw `signal.aborted` and bailed before pick 2.
    expect(r.imported).toHaveLength(1);
    expect(r.imported[0]!.slug).toBe("s1");
    expect(r.cancelled).toBe(true);
    expect(r.totalPicks).toBe(3);
    expect(importJournalMock).toHaveBeenCalledTimes(1);
  });

  it("returns cancelled=false when the signal is never tripped", async () => {
    const controller = new AbortController();
    const r = await runBulkImport(
      [{ kind: "shop", slug: "s1" }],
      { ...BASE_OPTS, signal: controller.signal },
    );
    expect(r.cancelled).toBe(false);
  });

  it("returns cancelled=true + nothing imported when aborted before the first pick", async () => {
    const controller = new AbortController();
    controller.abort();

    const r = await runBulkImport(
      [{ kind: "shop", slug: "s1" }, { kind: "shop", slug: "s2" }],
      { ...BASE_OPTS, signal: controller.signal },
    );
    expect(r.cancelled).toBe(true);
    expect(r.imported).toHaveLength(0);
    expect(importJournalMock).not.toHaveBeenCalled();
  });
});


describe("runBulkImport — skip-if-exists", () => {
  // The builders stamp a `FlagKind` discriminant (`npc-actor`,
  // `shop-journal`, `object-item`) — NOT the bare entity kind. The
  // canonical drift-identity check in `src/foundry/documents.ts`
  // (`matchesSlug`) compares against that discriminant + slug +
  // campaign_id. Tests mirror that exact shape.
  function withExisting(docs: Array<{ collection: "actors" | "journal" | "items";
                                       flagKind: string; slug: string;
                                       campaignId?: string }>): void {
    type Doc = { flags: { [k: string]: { kind: string; slug: string; campaign_id: string } } };
    const grouped: Record<string, Doc[]> = { actors: [], journal: [], items: [] };
    for (const d of docs) {
      grouped[d.collection]!.push({
        flags: {
          [MODULE_ID]: {
            kind:        d.flagKind,
            slug:        d.slug,
            campaign_id: d.campaignId ?? "test-campaign",
          },
        },
      });
    }
    vi.stubGlobal("game", {
      actors:  { contents: grouped.actors },
      journal: { contents: grouped.journal },
      items:   { contents: grouped.items },
    });
  }

  it("skips picks whose document already exists in `game` + still imports the rest", async () => {
    withExisting([
      { collection: "actors",  flagKind: "npc-actor",      slug: "aldric-harwick" },
      { collection: "journal", flagKind: "shop-journal",   slug: "the-crooked-hammer" },
      { collection: "items",   flagKind: "object-item",    slug: "thorncall-blade" },
    ]);

    const picks: BulkPick[] = [
      { kind: "npc",    slug: "aldric-harwick",     name: "Aldric" },         // skip
      { kind: "npc",    slug: "new-npc",            name: "New" },             // import
      { kind: "shop",   slug: "the-crooked-hammer", name: "Crooked Hammer" }, // skip
      { kind: "object", slug: "thorncall-blade",    name: "Blade" },          // skip
      { kind: "object", slug: "new-object",         name: "New Obj" },         // import
    ];

    const r = await runBulkImport(picks, { ...BASE_OPTS, skipIfExists: true });

    expect(r.skipped).toHaveLength(3);
    expect(r.imported).toHaveLength(2);
    expect(r.imported.map((s) => s.slug)).toEqual(["new-npc", "new-object"]);
    // The skip path must NOT call the importer.
    expect(importActorMock).toHaveBeenCalledTimes(1);
    expect(importObjectMock).toHaveBeenCalledTimes(1);
    expect(importJournalMock).not.toHaveBeenCalled();
  });

  it("ignores existing docs when skipIfExists is false (overwrite is the default)", async () => {
    withExisting([{ collection: "actors", flagKind: "npc-actor", slug: "aldric-harwick" }]);

    const r = await runBulkImport(
      [{ kind: "npc", slug: "aldric-harwick" }],
      { ...BASE_OPTS, skipIfExists: false },
    );

    expect(r.skipped).toHaveLength(0);
    expect(r.imported).toHaveLength(1);
    expect(importActorMock).toHaveBeenCalledTimes(1);
  });

  it("treats a missing `game` global as 'not found' (no skip) so dev/test envs don't break", async () => {
    // No vi.stubGlobal("game", ...) — falls back to whatever
    // happy-dom set up (no `game`). documentExists() warns + returns false.
    const r = await runBulkImport(
      [{ kind: "npc", slug: "aldric-harwick" }],
      { ...BASE_OPTS, skipIfExists: true },
    );
    expect(r.skipped).toHaveLength(0);
    expect(r.imported).toHaveLength(1);
  });

  it("only matches when BOTH discriminant and slug align on the bridge's identity flag", async () => {
    // Same slug but different FlagKind → must NOT match. Real-world
    // case: a Creature with the same slug as a saved NPC must not
    // be treated as an existing NPC by skip-if-exists.
    withExisting([{ collection: "actors", flagKind: "creature-actor", slug: "aldric-harwick" }]);

    const r = await runBulkImport(
      [{ kind: "npc", slug: "aldric-harwick" }],
      { ...BASE_OPTS, skipIfExists: true },
    );
    expect(r.skipped).toHaveLength(0);
    expect(r.imported).toHaveLength(1);
  });

  it("does not match across campaigns — a same-slug doc from another campaign is not skipped", async () => {
    // Same kind + slug but campaign_id belongs to a different
    // dm-assistant campaign → import proceeds (overwrite is the
    // intended behaviour; the upsert path's `matchesSlug` won't
    // hit the foreign-campaign doc either, so a new Actor lands).
    withExisting([{
      collection:  "actors",
      flagKind:    "npc-actor",
      slug:        "aldric-harwick",
      campaignId:  "other-campaign",
    }]);

    const r = await runBulkImport(
      [{ kind: "npc", slug: "aldric-harwick" }],
      { ...BASE_OPTS, skipIfExists: true },
    );
    expect(r.skipped).toHaveLength(0);
    expect(r.imported).toHaveLength(1);
  });

  it("skips shop/location/faction/lore picks using their *-journal FlagKind discriminants", async () => {
    // Verifies the full Journal-kind mapping. Each of the four
    // journal kinds maps to `<kind>-journal` and lives in
    // `game.journal`.
    withExisting([
      { collection: "journal", flagKind: "shop-journal",     slug: "the-crooked-hammer" },
      { collection: "journal", flagKind: "location-journal", slug: "harwick-manor"      },
      { collection: "journal", flagKind: "faction-journal",  slug: "elder-eye-cult"     },
      { collection: "journal", flagKind: "lore-journal",     slug: "the-fall"           },
    ]);

    const r = await runBulkImport(
      [
        { kind: "shop",     slug: "the-crooked-hammer" },
        { kind: "location", slug: "harwick-manor"      },
        { kind: "faction",  slug: "elder-eye-cult"     },
        { kind: "lore",     slug: "the-fall"           },
      ],
      { ...BASE_OPTS, skipIfExists: true },
    );
    expect(r.skipped).toHaveLength(4);
    expect(r.imported).toHaveLength(0);
    expect(importJournalMock).not.toHaveBeenCalled();
  });

  it("does not skip user-authored docs that share a slug but lack the bridge's flag set", async () => {
    // Defence-in-depth: a homebrewed Actor named "aldric-harwick"
    // with no dm-assistant flags must NOT cause skip-if-exists to
    // treat the dm-a import as already present.
    vi.stubGlobal("game", {
      actors: {
        contents: [
          { name: "Aldric (homebrew)", flags: {} },
          { name: "Aldric (homebrew with foreign flag)",
            flags: { "some-other-module": { slug: "aldric-harwick" } } },
        ],
      },
      journal: { contents: [] },
      items:   { contents: [] },
    });

    const r = await runBulkImport(
      [{ kind: "npc", slug: "aldric-harwick" }],
      { ...BASE_OPTS, skipIfExists: true },
    );
    expect(r.skipped).toHaveLength(0);
    expect(r.imported).toHaveLength(1);
  });
});


describe("runBulkImport — progress reporting", () => {
  it("calls onProgress exactly once per pick, BEFORE the importer runs", async () => {
    const events: Array<{ i: number; total: number; slug: string; importerCalls: number }> = [];

    importJournalMock.mockImplementation(async (args: { slug: string }) => ({
      kind: "shop", slug: args.slug, journal: "x",
    }));

    const onProgress = vi.fn((i: number, total: number, pick: BulkPick) => {
      events.push({
        i, total, slug: pick.slug,
        importerCalls: importJournalMock.mock.calls.length,
      });
    });

    await runBulkImport(
      [
        { kind: "shop", slug: "s1" },
        { kind: "shop", slug: "s2" },
        { kind: "shop", slug: "s3" },
      ],
      { ...BASE_OPTS, onProgress },
    );

    expect(onProgress).toHaveBeenCalledTimes(3);
    expect(events).toEqual([
      { i: 0, total: 3, slug: "s1", importerCalls: 0 },
      { i: 1, total: 3, slug: "s2", importerCalls: 1 },
      { i: 2, total: 3, slug: "s3", importerCalls: 2 },
    ]);
  });

  it("still calls onProgress for skipped picks (UI counts skip toward the bar)", async () => {
    vi.stubGlobal("game", {
      actors:  { contents: [{ flags: { [MODULE_ID]: {
        kind: "npc-actor", slug: "skip-me", campaign_id: "test-campaign",
      } } }] },
      journal: { contents: [] },
      items:   { contents: [] },
    });

    const onProgress = vi.fn();
    await runBulkImport(
      [
        { kind: "npc", slug: "skip-me" },
        { kind: "npc", slug: "do-me"   },
      ],
      { ...BASE_OPTS, skipIfExists: true, onProgress },
    );
    expect(onProgress).toHaveBeenCalledTimes(2);
  });

  it("does NOT call onProgress after cancellation", async () => {
    const controller = new AbortController();
    importJournalMock.mockImplementationOnce(async (args: { slug: string }) => {
      controller.abort();
      return { kind: "shop", slug: args.slug, journal: "x" };
    });

    const onProgress = vi.fn();
    await runBulkImport(
      [
        { kind: "shop", slug: "s1" },
        { kind: "shop", slug: "s2" },
        { kind: "shop", slug: "s3" },
      ],
      { ...BASE_OPTS, signal: controller.signal, onProgress },
    );

    // s1 fired progress + ran; s2/s3 never got their progress callback.
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress.mock.calls[0]![2]).toMatchObject({ slug: "s1" });
  });
});
