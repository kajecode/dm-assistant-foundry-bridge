/**
 * Compendium-source resolution (#32).
 *
 * The v0.5.x items translator (`src/translators/dnd5e/items.ts`)
 * produces **stub** Item data — name + description + the thin
 * mechanical fields the LLM extracted. For catalogue items
 * (Longsword, Fireball, Healing Potion…) a fully-statted compendium
 * document is far better: real mechanics, art, SRD rules text.
 *
 * This module runs as a **Foundry-runtime post-pass** between the
 * pure translator (`buildImportBundle`) and persistence
 * (`createOrUpdateActor`). For each stub it tries, in order:
 *
 *   0. `flags.dm-assistant-bridge.object_slug` (dm-assistant#502 v2a)
 *      — a registered Objects-Library object whose name matched this
 *      item. Fetched via `GET /foundry/object/{slug}`. dm-a OWNS this
 *      data so the link is authoritative; it's the homebrew path and
 *      wins over everything below. **Narrative-only** in v2a: real
 *      name + DM lore + image, mechanically a stub (no damage/attack,
 *      exactly like the v0.5.2 spell stubs — the GM or v2b refines).
 *      Skipped when no resolve context (baseUrl/campaignId) is
 *      threaded through.
 *   1. An explicit `flags.dm-assistant-bridge.compendium_source`
 *      (dm-assistant#485 reserved field). Resolved via `fromUuid`.
 *      Reserved/unpopulated in practice — dm-a structurally cannot
 *      emit a valid Foundry UUID (the #502 architectural finding) —
 *      but the path stays wired + tested (cheap, harmless).
 *   2. An exact (normalised) name match across the operator's
 *      configured Item compendiums (the SRD/DDB path).
 *
 * On a confident match the stub is replaced with the compendium
 * document's data — same `DnD5eItemData` shape so the persist layer
 * is unchanged. The bridge drift flag (`source: "dm-assistant"`) is
 * preserved so re-import drop-and-replace still works; a
 * `resolved_from` flag + `flags.core.sourceId` record provenance.
 *
 * The matched compendium item is also copied (idempotently) into a
 * taxonomy-routed sub-folder under `<prefix> — Items` (#35) so the
 * GM has a browsable library grouped by item kind (Weapons, Spells,
 * Potions, etc.).
 * That copy is best-effort: a failure logs + is swallowed, never
 * blocking the actor import.
 *
 * Feature is **opt-in**: the `itemCompendiums` setting is empty by
 * default → every stub passes through untouched (v0.5.2 behaviour).
 */

import { MODULE_ID, SETTING } from "../settings/keys.js";
import { getSetting } from "../settings/register.js";
import { resolveObjectSubFolderId } from "./folders.js";
import {
  ITEM_SOURCE_MARKER,
  type DnD5eItemData,
} from "../translators/dnd5e/items.js";
import type { ActionItemType } from "../translators/dnd5e/types.js";
import { buildObjectItemData } from "../translators/dnd5e/objectItem.js";
import { persistObjectWorldItem } from "../import/importObject.js";
import { fetchObject } from "../api/client.js";
import type { FoundryObjectResponse } from "../api/types.js";
import { log } from "../lib/log.js";


// ─── Foundry runtime shapes (minimal slices) ───────────────────────────────

interface CompendiumIndexEntry {
  _id:  string;
  name: string;
  type: string;
}

interface CompendiumDocLike {
  /** Plain-object form of the document, incl. `system`, `img`,
   *  `name`, `type`, `effects`. */
  toObject: () => Record<string, unknown>;
  uuid:     string;
}

interface CompendiumPackLike {
  metadata:     { id: string };
  documentName: string;                       // "Item" for item packs
  index:        Iterable<CompendiumIndexEntry> & {
    find: (p: (e: CompendiumIndexEntry) => boolean) => CompendiumIndexEntry | undefined;
  };
  getDocument:  (id: string) => Promise<CompendiumDocLike | null>;
}

interface ItemDirDocLike {
  getFlag: (scope: string, key: string) => unknown;
}

declare const game: {
  packs: Iterable<CompendiumPackLike> & {
    get: (id: string) => CompendiumPackLike | undefined;
  };
  items: { find: (p: (d: ItemDirDocLike) => boolean) => ItemDirDocLike | undefined };
};
declare const Item: {
  create: (data: Record<string, unknown>) => Promise<unknown>;
};
declare function fromUuid(uuid: string): Promise<CompendiumDocLike | null>;


// ─── Public entry point ────────────────────────────────────────────────────

/**
 * dm-a connection bits the resolver needs to fetch object payloads
 * (`GET /foundry/object/{slug}`) for `object_slug`-linked items.
 * Optional: when omitted (or `campaignId`/`baseUrl` empty) the
 * object-resolution step is skipped and behaviour is exactly the
 * pre-#502 compendium-only path. Keeps the resolver callable from
 * tests / non-import contexts without an HTTP dependency.
 */
export interface ObjectResolveContext {
  baseUrl:    string;
  apiKey?:    string;
  timeoutMs?: number;
  campaignId: string;
}

/**
 * Resolve a list of stub items. Returns a new array (same length,
 * same order) where matched stubs are swapped for object-backed
 * (dm-a Objects Library, #502 v2a) or compendium-backed (#32) data
 * and unmatched stubs pass through verbatim.
 *
 * Never throws — a resolution failure for one item degrades that
 * item to its stub and is logged; the import always proceeds.
 */
export async function resolveItemsAgainstCompendiums(
  stubs: DnD5eItemData[],
  ctx?:  ObjectResolveContext,
): Promise<DnD5eItemData[]> {
  if (stubs.length === 0) return stubs;

  const setting = String(getSetting(SETTING.itemCompendiums) ?? "").trim();
  const packs   = selectPacks(setting);

  const objCtx =
    ctx && ctx.campaignId && String(ctx.baseUrl ?? "").trim()
      ? ctx
      : null;

  // Nothing to do — return stubs untouched — only when ALL of:
  // compendium feature off, no explicit compendium_source, and no
  // object_slug we could resolve (either no item carries one, or no
  // context to fetch with).
  const anyExplicit = stubs.some(
    (s) => !!s.flags[MODULE_ID].compendium_source,
  );
  const anyObjectLinked =
    !!objCtx && stubs.some((s) => !!s.flags[MODULE_ID].object_slug);
  if (packs.length === 0 && !anyExplicit && !anyObjectLinked) return stubs;

  // Per-item folder resolution: each compendium-resolved doc is
  // routed by its dnd5e `type` field (weapon → Weapons, spell →
  // Spells, etc., #35). Cached per type so a batch of weapons only
  // hits the find-or-create path once. A negative-cache entry (empty
  // string) suppresses retry for a known-failed leaf.
  const folderCache = new Map<string, string>();
  const folderForType = async (itemType: string | undefined): Promise<string | null> => {
    const key = (itemType ?? "").trim().toLowerCase();
    if (folderCache.has(key)) return folderCache.get(key) || null;
    try {
      const id = await resolveObjectSubFolderId(undefined, itemType);
      folderCache.set(key, id);
      return id;
    } catch (e) {
      log.warn(
        `compendium-resolve: Items sub-folder create failed for type "${itemType ?? "(none)"}"; ` +
        "skipping library copy",
        e,
      );
      folderCache.set(key, "");    // sentinel: tried + failed, don't retry
      return null;
    }
  };

  const out: DnD5eItemData[] = [];
  for (const stub of stubs) {
    try {
      const resolved = await resolveOne(stub, packs, objCtx);
      if (resolved) {
        out.push(resolved.data);
        // Library-folder copy is compendium-only: object-resolved
        // items have no compendium document to browse, so they
        // carry no `libraryCopy`.
        if (resolved.libraryCopy) {
          const docType = (resolved.libraryCopy.raw as { type?: string }).type;
          const folderId = await folderForType(docType);
          if (folderId) {
            await copyToItemsFolder(
              resolved.libraryCopy.raw,
              resolved.libraryCopy.uuid,
              stub,
              folderId,
            );
          }
        }
        // Object-resolved (#504): also refresh the standalone world
        // `Item` so the DM gets a browsable Items-tab copy alongside
        // the embedded actor item. Best-effort — a failure here must
        // not lose the (already-pushed) embedded item.
        if (resolved.objectWorldCopy && objCtx) {
          try {
            await persistObjectWorldItem(
              resolved.objectWorldCopy,
              objCtx.baseUrl,
              objCtx.campaignId,
            );
          } catch (e) {
            log.warn(
              `compendium-resolve: world Item copy for object ` +
              `"${resolved.objectWorldCopy.slug}" failed (non-fatal)`, e,
            );
          }
        }
      } else {
        out.push(stub);
      }
    } catch (e) {
      log.warn(
        `compendium-resolve: ${stub.flags[MODULE_ID].origin_name ?? stub.name} ` +
        `failed; keeping LLM stub`, e,
      );
      out.push(stub);
    }
  }
  return out;
}


// ─── Pack selection ────────────────────────────────────────────────────────

/**
 * Resolve the `itemCompendiums` setting into a list of packs to
 * search. `""` → none (off). `"auto"` → every Item-type pack.
 * Otherwise a comma-separated list of pack collection ids; unknown
 * ids are logged + skipped (don't fail the whole import for a typo).
 */
function selectPacks(setting: string): CompendiumPackLike[] {
  if (!setting) return [];
  const allItemPacks = [...game.packs].filter((p) => p.documentName === "Item");

  if (setting.toLowerCase() === "auto") return allItemPacks;

  const ids = setting.split(",").map((s) => s.trim()).filter(Boolean);
  const picked: CompendiumPackLike[] = [];
  for (const id of ids) {
    const pack = game.packs.get(id);
    if (!pack) {
      log.warn(`compendium-resolve: configured pack "${id}" not found — skipping`);
      continue;
    }
    if (pack.documentName !== "Item") {
      log.warn(`compendium-resolve: pack "${id}" is not an Item pack — skipping`);
      continue;
    }
    picked.push(pack);
  }
  return picked;
}


// ─── Per-item resolution ───────────────────────────────────────────────────

interface ResolvedItem {
  data: DnD5eItemData;                 // resolved, persist-ready
  /** Present only for compendium-sourced resolutions — the raw
   *  `toObject()` + UUID used for the browsable world-Items-folder
   *  copy. Object-sourced (#502) resolutions omit it (no compendium
   *  doc, nothing to copy). */
  libraryCopy?: {
    raw:  Record<string, unknown>;
    uuid: string;
  };
  /** Present for object-resolved items (#504) — the dm-a payload, so
   *  the loop also refreshes the standalone world `Item` (the Items
   *  sidebar copy) alongside embedding it on the actor. Best-effort:
   *  a failure logs + the embed still proceeds. */
  objectWorldCopy?: FoundryObjectResponse;
}

async function resolveOne(
  stub:  DnD5eItemData,
  packs: CompendiumPackLike[],
  ctx:   ObjectResolveContext | null,
): Promise<ResolvedItem | null> {
  const flag = stub.flags[MODULE_ID];

  // 0. object_slug — dm-a's own Objects Library (#502 v2a). dm-a
  //    OWNS this data, so the link is authoritative: it wins over
  //    compendium_source AND name-search. Narrative-only (real name
  //    + DM lore + image; mechanically a stub). A fetch failure logs
  //    + falls through to the compendium path rather than failing.
  if (flag.object_slug && ctx) {
    try {
      const obj = await fetchObject({
        baseUrl:    ctx.baseUrl,
        apiKey:     ctx.apiKey,
        timeoutMs:  ctx.timeoutMs,
        campaignId: ctx.campaignId,
        slug:       flag.object_slug,
      });
      const built = buildFromObject(obj, stub, ctx.baseUrl);
      built.objectWorldCopy = obj;   // also refresh the world Item (#504)
      log.info(
        `compendium-resolve: "${flag.origin_name ?? stub.name}" → ` +
        `dm-a object "${obj.slug}" (${obj.item_type})`,
      );
      return built;
    } catch (e) {
      log.debug(
        `compendium-resolve: object_slug "${flag.object_slug}" did not ` +
        `resolve; falling back to compendium path`, e,
      );
    }
  }

  // 1. Explicit compendium_source. Format is assumed to be a Foundry
  //    UUID (`Compendium.<pack>.Item.<id>`). dm-a can't actually emit
  //    one (the #502 finding) so this is effectively dead in practice,
  //    but the path stays wired + tested. If it doesn't resolve we
  //    fall through to name search rather than failing.
  if (flag.compendium_source) {
    const doc = await fromUuid(flag.compendium_source).catch(() => null);
    if (doc) {
      const built = buildResolved(doc, stub);
      if (built) return built;
    } else {
      log.debug(
        `compendium-resolve: compendium_source "${flag.compendium_source}" ` +
        `did not resolve; falling back to name search`,
      );
    }
  }

  // 2. Exact (normalised) name search. Match on the LLM's original
  //    item name, NOT the `(actor)`-decorated display name.
  const target = normaliseName(flag.origin_name ?? stub.name);
  if (!target) return null;

  for (const pack of packs) {
    const entry = pack.index.find((e) => normaliseName(e.name) === target);
    if (!entry) continue;
    const doc = await pack.getDocument(entry._id);
    if (!doc) continue;
    const built = buildResolved(doc, stub);
    if (built) {
      log.info(
        `compendium-resolve: "${flag.origin_name ?? stub.name}" → ` +
        `${pack.metadata.id} (${doc.uuid})`,
      );
      return built;
    }
  }
  return null;
}


/**
 * Turn a resolved compendium document into persist-ready
 * `DnD5eItemData`. Rejects (returns null) when the compendium doc's
 * type isn't one the bridge translates — guards against a stray
 * name collision pulling in a "class" / "background" document.
 */
function buildResolved(
  doc:  CompendiumDocLike,
  stub: DnD5eItemData,
): ResolvedItem | null {
  const raw = doc.toObject();
  const type = raw.type as string;

  const ALLOWED: ReadonlySet<ActionItemType> = new Set<ActionItemType>([
    "weapon", "feat", "spell", "equipment", "consumable", "tool", "loot",
  ]);
  if (!ALLOWED.has(type as ActionItemType)) {
    log.debug(
      `compendium-resolve: ${doc.uuid} is type "${type}", not a bridge ` +
      `item type — keeping stub`,
    );
    return null;
  }

  const flag = stub.flags[MODULE_ID];

  // Strip Foundry-managed identity off the compendium copy so the
  // create assigns fresh ids/timestamps. Keep `system`, `img`,
  // `effects` — that's the whole point (real mechanics + art).
  const {
    _id: _droppedId,
    _stats: _droppedStats,
    folder: _droppedFolder,
    ownership: _droppedOwnership,
    flags: rawFlags,
    ...rest
  } = raw as Record<string, unknown> & { flags?: Record<string, unknown> };

  const data: DnD5eItemData = {
    name: raw.name as string,            // catalogue name, NOT actor-decorated
    type: type as ActionItemType,        // compendium type is authoritative
    img:  raw.img as string | undefined,
    system: (rest.system ?? {}) as Record<string, unknown>,
    flags: {
      // Preserve any non-bridge flags the compendium item carried
      // (dnd5e provenance etc.) — but drop the deprecated
      // `core.sourceId` so we don't reintroduce the v12 deprecation.
      ...stripDeprecatedCoreSourceId(rawFlags),
      [MODULE_ID]: {
        slug:              flag.slug,
        source:            ITEM_SOURCE_MARKER,
        origin_name:       flag.origin_name ?? stub.name,
        compendium_source: flag.compendium_source ?? null,
        resolved_from:     doc.uuid,
      },
    } as DnD5eItemData["flags"],
  };

  // `effects` rides along verbatim when present (active effects make
  // many SRD items work) — it's in `rest` already; re-attach so the
  // create call gets it.
  if (Array.isArray((rest as Record<string, unknown>).effects)) {
    (data as unknown as Record<string, unknown>).effects = (rest as Record<string, unknown>).effects;
  }

  // Foundry v12+ native compendium provenance. `flags.core.sourceId`
  // is deprecated (removed in v14; console-spams under v13's
  // compatibility shim) — `_stats.compendiumSource` is the correct
  // slot. The bridge targets v13, so this is the forward-safe write.
  // Not on the DnD5eItemData type (same as `effects`); attached via
  // the established cast pattern. Foundry fills the rest of `_stats`
  // (timestamps etc.) on create.
  (data as unknown as Record<string, unknown>)._stats = {
    compendiumSource: doc.uuid,
  };

  return { data, libraryCopy: { raw, uuid: doc.uuid } };
}


// ─── Object-Library resolution (#502 v2a — narrative round-trip) ───────────

/**
 * Thin wrapper over the shared `buildObjectItemData` (#504 extracted
 * it so the standalone importer produces identical data). Derives the
 * item identity from the matched stub: keep the stub's bridge slug +
 * its `origin_name` name-search anchor, fall back to the stub's img
 * when the object has none.
 */
function buildFromObject(
  obj:     FoundryObjectResponse,
  stub:    DnD5eItemData,
  baseUrl: string,
): ResolvedItem {
  const flag = stub.flags[MODULE_ID];
  const data = buildObjectItemData(obj, baseUrl, {
    slug:        flag.slug,
    originName:  flag.origin_name ?? stub.name,
    fallbackImg: stub.img,
  });
  return { data };
}


/** Drop the deprecated `core.sourceId` from a compendium item's
 *  inherited flags so resolved items don't reintroduce the v12
 *  deprecation. `_stats.compendiumSource` carries provenance now.
 *  Other `core.*` flags + non-core flag scopes pass through. */
function stripDeprecatedCoreSourceId(
  rawFlags: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!rawFlags) return {};
  const { core, ...otherScopes } = rawFlags as {
    core?: Record<string, unknown>;
  } & Record<string, unknown>;
  if (!core) return { ...otherScopes };
  const { sourceId: _droppedSourceId, ...coreRest } = core;
  return Object.keys(coreRest).length > 0
    ? { ...otherScopes, core: coreRest }
    : { ...otherScopes };
}


// ─── World Items-folder library copy (best-effort, idempotent) ─────────────

async function copyToItemsFolder(
  raw:      Record<string, unknown>,
  uuid:     string,
  stub:     DnD5eItemData,
  folderId: string,
): Promise<void> {
  // Idempotent: skip if an Item already carries this compendium
  // source UUID (we copied it on a prior import of any actor).
  const already = game.items.find(
    (d) => d.getFlag(MODULE_ID, "resolved_from") === uuid,
  );
  if (already) return;

  const {
    _id: _i, _stats: _s, ownership: _o, ...clean
  } = raw as Record<string, unknown>;

  try {
    await Item.create({
      ...clean,
      folder: folderId,
      // v12+ native provenance (not the deprecated core.sourceId).
      _stats: { compendiumSource: uuid },
      flags: {
        ...stripDeprecatedCoreSourceId(clean.flags as Record<string, unknown> | undefined),
        [MODULE_ID]: {
          slug:          stub.flags[MODULE_ID].slug,
          source:        ITEM_SOURCE_MARKER,
          resolved_from: uuid,
        },
      },
    });
    log.debug(`compendium-resolve: copied ${uuid} into the Items library folder`);
  } catch (e) {
    log.warn(`compendium-resolve: Items-folder copy of ${uuid} failed (non-fatal)`, e);
  }
}


// ─── Name normalisation ────────────────────────────────────────────────────

/**
 * Normalise an item name for exact matching: trim, lowercase,
 * collapse internal whitespace, drop surrounding quotes. Deliberately
 * does NOT strip suffixes like "+1" or "(Elowen Tristane)" — exact
 * match only at v1 so we never resolve "Dagger" to "Dagger +1"
 * (fuzzy is a documented follow-up). The `(actor)` decoration is
 * sidestepped by matching on `origin_name`, not the display name.
 */
export function normaliseName(raw: string): string {
  return raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}
