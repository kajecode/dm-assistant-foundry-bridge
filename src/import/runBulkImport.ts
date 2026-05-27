/**
 * Bulk-import orchestrator (#39 / dm-assistant#584).
 *
 * Loops a curated list of picks through the per-kind importers
 * (importActor / importJournal / importObject), accumulating
 * results + handling failures + honouring a cancel signal.
 *
 * Design choices (per #584 acceptance):
 *
 *   - **Sequential** by default — no parallelism in v1. Foundry's
 *     document creation has internal locking + dm-a is happier
 *     with one HTTP request at a time. Sequential is also easier
 *     to reason about for the progress UI.
 *   - **Continue-on-error** — a failure on one pick adds an entry
 *     to `results.failed`; the loop continues with the next pick.
 *     The full results object is returned at the end so the caller
 *     can render a summary modal.
 *   - **Cancel signal** — caller passes an `AbortSignal`. Between
 *     picks, the orchestrator checks `signal.aborted`; if set,
 *     marks `results.cancelled = true` and returns early. The
 *     CURRENT pick is allowed to complete (don't abort mid-import).
 *   - **Skip-if-exists** — when `opts.skipIfExists` is true, the
 *     orchestrator checks Foundry for an existing document with
 *     the bridge's per-kind identity flag (`flags.dm-assistant-
 *     bridge.kind` + slug). If found, the pick is added to
 *     `results.skipped` and not re-imported.
 *
 * No UI in this file. Progress + confirm + results dialogs live
 * in `src/ui/bulk*.ts` and call this orchestrator as a primitive.
 */

import { importActor, type ImportActorResult }       from "./importActor.js";
import { importJournal, type ImportJournalResult }   from "./importJournal.js";
import { importObject, type ImportObjectResult }     from "./importObject.js";
import type { ActorKind, JournalKind }               from "../api/types.js";
import type { ClientOptions }                         from "../api/client.js";
import { MODULE_ID } from "../settings/keys.js";
import { log }       from "../lib/log.js";

/** Every kind the bulk-importer can dispatch to. Mirror of
 *  `PickerKind` in importPicker.ts; duplicated here so the
 *  orchestrator doesn't have a UI-layer dependency. */
export type BulkKind = ActorKind | JournalKind | "object";

/** A single import target. Curated by the caller (picker UI) and
 *  passed through verbatim — the orchestrator does not filter. */
export interface BulkPick {
  kind: BulkKind;
  slug: string;
  /** Optional display name; used in progress messages + results. */
  name?: string;
}

export interface BulkOpts extends ClientOptions {
  campaignId: string;
  dataPrefix: string;
  /** If true, skip picks whose target document already exists
   *  in the world. Default: false (always overwrite). */
  skipIfExists?: boolean;
  /** Caller's cancel signal; checked between picks. */
  signal?: AbortSignal;
  /** Per-pick progress callback. Called BEFORE the pick is
   *  imported. `index` is 0-based; `total` is the picks length. */
  onProgress?: (index: number, total: number, pick: BulkPick) => void;
}

export interface BulkSuccess {
  kind:   BulkKind;
  slug:   string;
  name?:  string;
  result: ImportActorResult | ImportJournalResult | ImportObjectResult;
}

export interface BulkSkip {
  kind:   BulkKind;
  slug:   string;
  name?:  string;
  reason: string;
}

export interface BulkFailure {
  kind:  BulkKind;
  slug:  string;
  name?: string;
  error: string;
}

export interface BulkResult {
  imported:   BulkSuccess[];
  skipped:    BulkSkip[];
  failed:     BulkFailure[];
  cancelled:  boolean;
  totalPicks: number;
}


/**
 * Run a bulk import. See module-level docstring for design notes.
 *
 * The function does NOT show any UI — callers compose with the
 * dialog helpers in `src/ui/bulk*.ts`. This separation keeps the
 * orchestrator unit-testable without a Foundry harness.
 */
export async function runBulkImport(
  picks: ReadonlyArray<BulkPick>,
  opts:  BulkOpts,
): Promise<BulkResult> {
  const results: BulkResult = {
    imported:   [],
    skipped:    [],
    failed:     [],
    cancelled:  false,
    totalPicks: picks.length,
  };

  if (picks.length === 0) {
    log.info("bulk-import: empty picks list — no-op");
    return results;
  }

  log.info(`bulk-import: starting (${picks.length} picks)`);

  for (let i = 0; i < picks.length; i++) {
    const pick = picks[i]!;

    // Cancel check happens BEFORE this pick starts. If cancelled,
    // we exit immediately without attempting this one. The previous
    // pick (if any) has already completed.
    if (opts.signal?.aborted) {
      results.cancelled = true;
      log.info(`bulk-import: cancelled at pick ${i + 1}/${picks.length}`);
      return results;
    }

    opts.onProgress?.(i, picks.length, pick);

    // Skip-if-exists check — only performed when the toggle is on.
    // Foundry's getter for kind-keyed collections is fast; we look
    // for any document carrying the bridge's identity flag for this
    // pick's kind + slug.
    if (opts.skipIfExists) {
      const exists = documentExists(pick, opts.campaignId);
      if (exists) {
        results.skipped.push({
          kind: pick.kind, slug: pick.slug, name: pick.name,
          reason: `Already exists in world (skip-if-exists)`,
        });
        log.info(`bulk-import: skipped ${pick.kind} ${pick.slug} (exists)`);
        continue;
      }
    }

    // Dispatch to the per-kind importer. Each importer is a single
    // try/catch boundary — a failure here adds to `results.failed`
    // and the loop continues with the next pick.
    try {
      const r = await dispatchImport(pick, opts);
      results.imported.push({
        kind: pick.kind, slug: pick.slug, name: pick.name, result: r,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      results.failed.push({
        kind: pick.kind, slug: pick.slug, name: pick.name, error: msg,
      });
      log.warn(`bulk-import: failed ${pick.kind} ${pick.slug}: ${msg}`);
    }
  }

  log.info(
    `bulk-import: done — ` +
    `${results.imported.length} imported, ` +
    `${results.skipped.length} skipped, ` +
    `${results.failed.length} failed` +
    `${results.cancelled ? " (cancelled)" : ""}`,
  );
  return results;
}


/** Per-kind dispatch. The branches mirror the existing single-item
 *  flow in importPicker.ts; keeping the type narrowing here means
 *  the picker's submit handler can collapse to a `runBulkImport`
 *  call without per-kind branching at the UI layer. */
async function dispatchImport(
  pick: BulkPick, opts: BulkOpts,
): Promise<ImportActorResult | ImportJournalResult | ImportObjectResult> {
  const common = {
    baseUrl:    opts.baseUrl,
    apiKey:     opts.apiKey,
    timeoutMs:  opts.timeoutMs,
    campaignId: opts.campaignId,
    slug:       pick.slug,
  };

  if (pick.kind === "npc" || pick.kind === "creature") {
    return importActor({
      ...common,
      kind:       pick.kind,
      dataPrefix: opts.dataPrefix,
    });
  }
  if (pick.kind === "object") {
    return importObject(common);
  }
  // shop / location / faction / lore — all journals.
  return importJournal({
    ...common,
    kind:       pick.kind,
    dataPrefix: opts.dataPrefix,
  });
}


/** Map a `BulkPick.kind` to the **`FlagKind` discriminant** the
 *  builders actually stamp onto imported documents
 *  (see `src/translators/common/buildActorData.ts`). The flag's
 *  `kind` field stores e.g. `"npc-actor"` / `"shop-journal"` /
 *  `"object-item"` — NOT the bare entity kind. Pre-#46 the
 *  orchestrator compared against the bare kind, so skip-if-exists
 *  never matched anything. */
function flagKindForBulkPick(kind: BulkKind): string {
  if (kind === "npc" || kind === "creature") return `${kind}-actor`;
  if (kind === "object")                     return "object-item";
  return `${kind}-journal`;   // shop / location / faction / lore
}

/** Foundry-side check: is there already a document in the world
 *  with the bridge's drift-identity flag set for this pick? Mirrors
 *  `matchesSlug` in `src/foundry/documents.ts` — slug + discriminant
 *  + campaign_id triple — so skip-if-exists agrees with the same
 *  identity the upsert path uses. */
function documentExists(pick: BulkPick, campaignId: string): boolean {
  const targetKind = flagKindForBulkPick(pick.kind);
  const lookup = (collection: { contents?: unknown[] } | undefined): boolean => {
    if (!collection?.contents) return false;
    return collection.contents.some((doc) => {
      const flags = (doc as { flags?: Record<string, unknown> })?.flags?.[MODULE_ID];
      if (!flags || typeof flags !== "object") return false;
      const f = flags as { kind?: string; slug?: string; campaign_id?: string };
      return f.slug === pick.slug
          && f.kind === targetKind
          && f.campaign_id === campaignId;
    });
  };

  // `game` is the Foundry global. Tests pass through a mocked
  // game object via globalThis when needed.
  const g = (globalThis as unknown as { game?: {
    actors?:        { contents?: unknown[] };
    journal?:       { contents?: unknown[] };
    items?:         { contents?: unknown[] };
  } }).game;
  if (!g) {
    log.warn("bulk-import: skip-if-exists check skipped — no `game` global");
    return false;
  }

  if (pick.kind === "npc" || pick.kind === "creature") return lookup(g.actors);
  if (pick.kind === "object")                          return lookup(g.items);
  return lookup(g.journal);
}
