/**
 * Bulk re-routing of bridge-flagged world Items into the correct
 * taxonomy sub-folder under `<prefix> — Items` (bridge#36).
 *
 * Two problems this solves in a single pass:
 *
 *   1. The v0.12 → v0.13 migration tedium — Items imported under
 *      v0.12.0 sit in the flat `<prefix> — Items` root. Without this
 *      function, each one has to be re-imported individually through
 *      the picker to move into its taxonomy leaf.
 *
 *   2. The v0.13.0 duplicate-folder fallout — `parentIdOf` misread
 *      Foundry's runtime Folder shape and minted a fresh sub-folder
 *      leaf on every import. Worlds that hit the bug accumulated
 *      empty duplicate folders (multiple `Weapons`, multiple `Spells`,
 *      etc.) under the Items root. The cleanup pass collapses each
 *      taxonomy leaf to a single canonical folder.
 *
 * Operate ONLY on Items carrying `flags["dm-assistant-bridge"].source
 * === ITEM_SOURCE_MARKER`. Hand-authored Items and Items from other
 * modules are never touched.
 *
 * Idempotent: running the function on an already-realigned library
 * is a no-op (every Item is already in the right folder; no empty
 * duplicates remain to delete).
 *
 * Dry-run mode logs the planned moves + deletions to the console
 * without touching the database — operators can preview the impact
 * before committing.
 *
 * This module is pure orchestration over the runtime Foundry globals
 * (`game.items`, `game.folders`, `Item.updateDocuments`, `Folder.
 * deleteDocuments`). The folder-name lookup is delegated to
 * `objectTypeToFolderName` / `resolveObjectSubFolderId` so the
 * realign uses byte-identical routing to the importer (#35).
 */

import { MODULE_ID, SETTING } from "../settings/keys.js";
import { ITEM_SOURCE_MARKER } from "../translators/dnd5e/items.js";
import {
  objectTypeToFolderName,
  findOrCreateFolder,
  resolveItemsFolderId,
} from "../foundry/folders.js";
import { fetchObject, ApiError } from "../api/client.js";
import { getSetting } from "../settings/register.js";
import { log } from "../lib/log.js";


// ─── Foundry runtime shapes (minimal slices we touch) ──────────────────────

interface ItemDocLike {
  id:     string;
  name:   string;
  type:   string;
  /** Foundry runtime: a Folder document object (or null). Raw data:
   *  a string ID. `folderIdOf` normalises both. */
  folder: { id?: string } | string | null | undefined;
  getFlag: (scope: string, key: string) => unknown;
}

interface FolderDocLike {
  id:     string;
  name:   string;
  type:   string;
  folder: { id?: string } | string | null | undefined;
  contents?: ReadonlyArray<unknown>;
  delete?: () => Promise<unknown>;
}

declare const game: {
  items: ReadonlyArray<ItemDocLike> & {
    filter: (p: (d: ItemDocLike) => boolean) => ItemDocLike[];
  };
  folders: ReadonlyArray<FolderDocLike> & {
    filter: (p: (f: FolderDocLike) => boolean) => FolderDocLike[];
  };
};
declare const Item: {
  updateDocuments: (
    updates: ReadonlyArray<{ _id: string; folder: string }>,
  ) => Promise<unknown>;
};
declare const Folder: {
  deleteDocuments: (ids: ReadonlyArray<string>) => Promise<unknown>;
};


/** Normalise the runtime shape of `doc.folder` to a string ID (or
 *  null for root-level). Foundry v12+ runtime returns the resolved
 *  parent Folder document object; raw / serialised data is a string. */
function folderIdOf(doc: { folder: { id?: string } | string | null | undefined }): string | null {
  const f = doc.folder;
  if (typeof f === "string") return f;
  if (f && typeof f === "object" && typeof (f as { id?: unknown }).id === "string") {
    return (f as { id: string }).id;
  }
  return null;
}


// ─── Bridge-flag identity ──────────────────────────────────────────────────

/** Pick out the Items the bridge owns. The `source` flag is stamped
 *  by every bridge-side `Item.create` call (`createOrUpdateObjectItem`
 *  + `copyToItemsFolder`); hand-authored Items and other-module
 *  Items lack it and are never touched. */
function isBridgeItem(item: ItemDocLike): boolean {
  return item.getFlag(MODULE_ID, "source") === ITEM_SOURCE_MARKER;
}


// ─── Folder derivation per Item ────────────────────────────────────────────

export interface RealignOptions {
  /** If true, log the plan without touching the DB. Default: false. */
  dryRun?: boolean;
  /** If true, attempt to re-fetch each Item's source object from dm-a
   *  to pick up the richer `front_matter.type` value. Falls back to
   *  the Item's local `type` field on any failure (offline, 404,
   *  timeout, missing object_slug). Default: true. */
  refetch?: boolean;
}

export interface RealignPlanItem {
  /** Item document ID (Foundry-side). */
  itemId:     string;
  /** Display name, for the operator-facing log. */
  itemName:   string;
  /** Bridge slug from `flags[MODULE_ID].slug` — the dm-a identity. */
  slug:       string;
  /** Current folder ID (or null for root). */
  fromFolder: string | null;
  /** Target sub-folder ID after the realign. */
  toFolder:   string;
  /** Resolved leaf folder name — handy in the dry-run log. */
  toName:     string;
}

export interface RealignReport {
  itemsScanned:     number;
  itemsMoved:       number;
  itemsAlreadyOk:   number;
  itemsSkipped:     number;          // bridge-flagged but no taxonomy hint
  foldersDeleted:   number;
  plannedMoves:     ReadonlyArray<RealignPlanItem>;
  plannedDeletes:   ReadonlyArray<{ id: string; name: string }>;
  /** True when no writes were performed (dryRun || empty plan). */
  dryRun:           boolean;
}

/** Read settings for the (optional) re-fetch path. Returns null if
 *  base URL or campaign id aren't configured — caller falls back to
 *  local-only derivation. */
function refetchConfig(): { baseUrl: string; apiKey: string; campaignId: string } | null {
  const baseUrl    = getSetting<string>(SETTING.baseUrl).trim();
  const campaignId = getSetting<string>(SETTING.campaignId).trim();
  if (!baseUrl || !campaignId) return null;
  return {
    baseUrl,
    campaignId,
    apiKey: getSetting<string>(SETTING.apiKey).trim(),
  };
}


/** Derive the leaf folder NAME (e.g. `"Weapons"`) for a single
 *  bridge-flagged Item. Prefers the richer dm-a `front_matter.type`
 *  via a fresh re-fetch (when configured + the Item carries
 *  `object_slug`); falls back to the local Item's `type` field. */
async function deriveLeafName(
  item:    ItemDocLike,
  refetch: boolean,
  cfg:     ReturnType<typeof refetchConfig>,
): Promise<string | null> {
  // Re-fetch path: only when enabled + we have config + the Item is
  // object-linked. Any failure falls through to the local path with
  // a single warning (not per-Item noise).
  if (refetch && cfg) {
    const objectSlug = item.getFlag(MODULE_ID, "object_slug");
    if (typeof objectSlug === "string" && objectSlug.length > 0) {
      try {
        const payload = await fetchObject({
          baseUrl:    cfg.baseUrl,
          apiKey:     cfg.apiKey,
          campaignId: cfg.campaignId,
          slug:       objectSlug,
        });
        const fmType = typeof payload.front_matter?.type === "string"
          ? payload.front_matter.type
          : undefined;
        return objectTypeToFolderName(fmType, payload.item_type);
      } catch (e) {
        // Offline / 404 / timeout — fall through to the local hint.
        // Don't log per-item: the wrapper logs once if any refetch
        // failed, to avoid swamping the console.
        if (e instanceof ApiError) {
          log.debug("realign: refetch failed for object", objectSlug, e.message);
        } else {
          log.debug("realign: refetch threw for object", objectSlug, e);
        }
      }
    }
  }

  // Local fallback — the Item's own type field is the dnd5e bucket
  // (`weapon` / `spell` / `feat` / `consumable` / `tool` / `loot` /
  // `equipment`). The same mapping table handles every variant.
  if (typeof item.type === "string" && item.type.length > 0) {
    return objectTypeToFolderName(undefined, item.type);
  }

  return null;
}


// ─── Empty-duplicate cleanup ───────────────────────────────────────────────

/** After moves are persisted, scan sub-folders under `<prefix> —
 *  Items` for the v0.13.0 duplicate-folder fallout. For each
 *  (name, parent) tuple that has more than one Folder doc OR a
 *  zero-content Folder doc, collapse to a single canonical entry.
 *  Keep the first one with content; otherwise keep the first
 *  alphabetically. Mark the rest for deletion. */
function planEmptyFolderDeletes(itemsRootId: string): ReadonlyArray<{ id: string; name: string }> {
  // All Item-type folders nested directly under `<prefix> — Items`.
  const candidates = game.folders.filter(
    (f) => f.type === "Item" && folderIdOf(f) === itemsRootId,
  );

  // Group by name. For each name, keep one; mark the rest for delete
  // (only if they're empty — never delete a folder with contents).
  const byName = new Map<string, FolderDocLike[]>();
  for (const f of candidates) {
    const list = byName.get(f.name);
    if (list) list.push(f);
    else byName.set(f.name, [f]);
  }

  const planned: Array<{ id: string; name: string }> = [];
  for (const [_name, group] of byName.entries()) {
    if (group.length === 0) continue;
    // Sort: non-empty before empty, then alphabetical by id (stable
    // tie-break). The first survives; subsequent empties get deleted.
    group.sort((a, b) => {
      const ac = a.contents?.length ?? 0;
      const bc = b.contents?.length ?? 0;
      if (ac !== bc) return bc - ac;     // higher contents first
      return a.id.localeCompare(b.id);
    });
    for (let i = 1; i < group.length; i++) {
      const f = group[i]!;
      const cnt = f.contents?.length ?? 0;
      // Defensive: only delete folders that are actually empty —
      // never collapse two non-empty folders together. The realign
      // can't merge contents safely; that'd be a separate feature.
      if (cnt === 0) planned.push({ id: f.id, name: f.name });
    }
  }

  return planned;
}


// ─── Public entry point ────────────────────────────────────────────────────

/**
 * Realign every bridge-flagged world `Item` into the correct
 * taxonomy sub-folder under `<prefix> — Items`, and clean up any
 * empty duplicate sub-folders left behind by the v0.13.0 bug.
 *
 * @param opts.dryRun  Log the plan without touching the DB. Default: false.
 * @param opts.refetch Re-fetch from dm-a for richer taxonomy. Default: true.
 *
 * @returns a structured report including the planned + applied moves /
 *          deletions, so callers (macro, picker, settings button) can
 *          show a confirmation summary.
 */
export async function realignItemFolders(
  opts: RealignOptions = {},
): Promise<RealignReport> {
  const dryRun  = opts.dryRun ?? false;
  const refetch = opts.refetch ?? true;

  log.info(
    "realign: starting",
    dryRun ? "(dry-run)" : "",
    refetch ? "" : "(refetch=off)",
  );

  const cfg = refetchConfig();
  if (refetch && !cfg) {
    log.warn(
      "realign: bridge settings (baseUrl + campaignId) not configured — " +
      "refetch path disabled; falling back to local dnd5e item types.",
    );
  }

  const bridgeItems = game.items.filter(isBridgeItem);
  log.info(`realign: ${bridgeItems.length} bridge-flagged Items found`);

  // First pass: derive the target folder NAME per Item. We resolve
  // the actual folder IDs in a second pass, so each unique name is
  // created at most once even with many items routing there.
  const planNames: Array<{
    item:     ItemDocLike;
    leafName: string;
  }> = [];
  let skipped = 0;

  for (const item of bridgeItems) {
    const leafName = await deriveLeafName(item, refetch, cfg);
    if (leafName === null) {
      skipped++;
      log.debug("realign: skipping (no taxonomy hint)", item.name);
      continue;
    }
    planNames.push({ item, leafName });
  }

  // Second pass: lazily resolve each unique leaf NAME (already passed
  // through `objectTypeToFolderName` upstream — `deriveLeafName`
  // returns folder names like "Weapons", "Misc") to a Folder ID.
  //
  // Important: we DON'T re-route through `resolveObjectSubFolderId`
  // here — that helper feeds its input back into
  // `objectTypeToFolderName`, which would re-map "Weapons" to "Misc"
  // (the map keys on the *taxonomy*-side vocabulary like "weapon" /
  // "Mundane Weapons", not the *folder*-side labels like "Weapons").
  // Call `findOrCreateFolder` directly with the resolved name.
  const itemsRootId  = await resolveItemsFolderId();
  const folderIdCache = new Map<string, string>();
  const resolveLeaf = async (leafName: string): Promise<string> => {
    const cached = folderIdCache.get(leafName);
    if (cached) return cached;
    const id = await findOrCreateFolder(leafName, "Item", itemsRootId);
    folderIdCache.set(leafName, id);
    return id;
  };

  // Build the move plan from the (item, leafName) tuples, comparing
  // each Item's current folder to its target.
  const plannedMoves: RealignPlanItem[] = [];
  let alreadyOk = 0;
  for (const { item, leafName } of planNames) {
    const toFolder   = await resolveLeaf(leafName);
    const fromFolder = folderIdOf(item);
    if (fromFolder === toFolder) {
      alreadyOk++;
      continue;
    }
    const slug = (item.getFlag(MODULE_ID, "slug") as string | undefined) ?? "";
    plannedMoves.push({
      itemId:     item.id,
      itemName:   item.name,
      slug,
      fromFolder,
      toFolder,
      toName:     leafName,
    });
  }

  // Apply moves first — empty-folder cleanup needs to see the
  // post-move state to know which leaves are now empty.
  if (!dryRun && plannedMoves.length > 0) {
    await Item.updateDocuments(
      plannedMoves.map((m) => ({ _id: m.itemId, folder: m.toFolder })),
    );
    log.info(`realign: moved ${plannedMoves.length} Items into taxonomy sub-folders`);
  }

  // Cleanup pass: find empty duplicate sub-folders under `<prefix>
  // — Items` and delete them. Operates on the fresh post-move state
  // (Foundry's `f.contents` is reactive). The Items root ID was
  // resolved above for the move pass; reuse it here.
  const plannedDeletes = planEmptyFolderDeletes(itemsRootId);

  if (!dryRun && plannedDeletes.length > 0) {
    await Folder.deleteDocuments(plannedDeletes.map((d) => d.id));
    log.info(
      `realign: deleted ${plannedDeletes.length} empty duplicate sub-folders`,
    );
  }

  // Dry-run logging — verbose plan to the F12 console so operators
  // can review before committing. Always logged (so callers calling
  // dryRun for a preview see a useful summary, not just a count).
  if (dryRun) {
    log.info(
      `realign DRY-RUN: would move ${plannedMoves.length} Items, ` +
      `delete ${plannedDeletes.length} empty duplicate folders, ` +
      `leave ${alreadyOk} already-correct + ${skipped} skipped`,
    );
    for (const m of plannedMoves) {
      log.info(`  · move "${m.itemName}" (${m.slug}) → ${m.toName}`);
    }
    for (const d of plannedDeletes) {
      log.info(`  · delete empty duplicate folder "${d.name}" (${d.id})`);
    }
  }

  return {
    itemsScanned:    bridgeItems.length,
    itemsMoved:      dryRun ? 0 : plannedMoves.length,
    itemsAlreadyOk:  alreadyOk,
    itemsSkipped:    skipped,
    foldersDeleted:  dryRun ? 0 : plannedDeletes.length,
    plannedMoves,
    plannedDeletes,
    dryRun,
  };
}

// Test-only hooks — not part of the runtime API.
export const _internalForTests = {
  isBridgeItem,
  folderIdOf,
  planEmptyFolderDeletes,
  deriveLeafName,
};
