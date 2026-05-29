/**
 * PF2e SRD resolver — looks up bridge-emitted shell Items in the
 * PF2e system's SRD compendium packs and replaces each shell with
 * the full mechanical data the SRD carries (#48 Phase 3).
 *
 * Without this pass the dm-assistant translator emits bare-shell
 * Items: a spell with just name + rank + tradition, no description /
 * damage / range / save / heightening; an equipment Item with no
 * description / bulk / price beyond zeroes. The Foundry sheet renders
 * them under the right SpellcastingEntry / Inventory section, but
 * they're not playable.
 *
 * Pack routing:
 *   - `spell`                                  → `pf2e.spells-srd`
 *   - `equipment` / `weapon` / `consumable`    → `pf2e.equipment-srd`
 *     (PF2e bundles armor, weapons, consumables, and gear into one
 *     SRD pack; see system.pf2e.json packs[])
 *   - `melee` / `action` / `spellcastingEntry` → skip (no SRD
 *     equivalent or doesn't make sense to overwrite)
 *
 * Match strategy: normalize the SRD index entry's `name` (kebab-case,
 * lowercase, alnum-only) and compare against the dm-a shell's slug.
 * Works because PF2e's source slugs are derived from name the same
 * way our slugifier produces them.
 *
 * Merge rules when a match is found:
 *   - SRD wins on the entire `system` object (description, damage,
 *     traits, level, range, area, save, heightening, etc.)
 *   - Shell preserves its `_id` (cross-references — spells link to
 *     SpellcastingEntry parents via `system.location.value` and the
 *     entries reference spell `_id`s in `slots.slotN.prepared`)
 *   - Shell preserves its `name` (actor-decorated strikes carry
 *     "${item.name} (${actor.name})")
 *   - Shell preserves its `flags.dm-assistant-bridge.*` so the
 *     drift-pass on re-import still finds bridge-marked items
 *   - Spell shells preserve `system.location.value` (parent entry
 *     linkage from Phase 2)
 *   - Focus spells re-blank `system.traits.traditions = []` because
 *     PF2e v8 `_preUpdate` clears them anyway
 *   - `flags.dm-assistant-bridge.compendium_source` gets stamped with
 *     the resolved UUID for provenance + future drift detection
 *
 * Failure modes (all degrade to the shell, never throw):
 *   - PF2e system not installed → packs absent → all items pass through
 *   - Slug doesn't match anything in the pack → that one item passes
 *     through; others still resolve
 *   - getDocument fails → log warn, that item passes through
 *
 * Idempotency: re-running on already-resolved items would re-merge
 * the SRD on top of itself (no functional drift) but is wasted work;
 * the orchestrator only calls this on fresh translator output.
 */

import { MODULE_ID } from "../translators/common/buildActorData.js";
import type { Pf2eItemData } from "../translators/pf2e/items.js";
import { log }        from "../lib/log.js";


// ─── Foundry runtime shapes (minimal slices) ───────────────────────────────
//
// Mirrors the slices in compendiumResolve.ts — kept local rather than
// shared because the two files have distinct lifetimes and the slice
// is small enough that re-declaration beats coupling.


interface CompendiumIndexEntry {
  _id:  string;
  name: string;
  type: string;
}

interface CompendiumDocLike {
  toObject: () => Record<string, unknown>;
  uuid:     string;
}

interface CompendiumPackLike {
  metadata:     { id: string };
  documentName: string;
  index:        Iterable<CompendiumIndexEntry> & {
    find: (p: (e: CompendiumIndexEntry) => boolean) => CompendiumIndexEntry | undefined;
  };
  getDocument:  (id: string) => Promise<CompendiumDocLike | null>;
  getIndex?:    (opts: { fields?: string[] }) => Promise<unknown>;
}

declare const game: {
  packs: {
    get: (id: string) => CompendiumPackLike | undefined;
  };
};


// ─── Pack IDs (PF2e v8) ────────────────────────────────────────────────────


const PACK_SPELLS    = "pf2e.spells-srd";
const PACK_EQUIPMENT = "pf2e.equipment-srd";


// ─── Public entry point ────────────────────────────────────────────────────


/**
 * Look up every bridge shell whose type has an SRD pack and replace
 * it with the SRD-backed equivalent. Items whose type doesn't have a
 * pack (or whose slug doesn't match) pass through unchanged.
 *
 * Resolves in parallel — one `pack.getDocument` per match. Order of
 * the output matches the input array.
 */
export async function resolvePf2eItemsAgainstSrd(
  items: Pf2eItemData[],
): Promise<Pf2eItemData[]> {
  if (items.length === 0) return items;

  // Foundry game globals may be absent in test contexts where the
  // pack lookup wasn't installed — degrade to pass-through. The
  // `typeof` check is the idiomatic way to probe a `declare`d global
  // without tripping a ReferenceError when it's genuinely absent.
  if (typeof game === "undefined") return items;

  const spellsPack    = game.packs?.get(PACK_SPELLS);
  const equipmentPack = game.packs?.get(PACK_EQUIPMENT);

  // System not installed at all → nothing to resolve against.
  if (!spellsPack && !equipmentPack) {
    log.debug(
      "pf2e-srd-resolve: PF2e SRD packs not found — skipping resolution. " +
      "Is the PF2e system installed?",
    );
    return items;
  }

  // Index extension: PF2e SRD packs expose `system.slug` in the
  // extended index. Best-effort — non-fatal if it fails.
  await Promise.all([
    _extendIndexIfPossible(spellsPack),
    _extendIndexIfPossible(equipmentPack),
  ]);

  // Resolve in parallel; per-item failures degrade to the shell.
  return Promise.all(
    items.map((item) => _resolveOne(item, spellsPack, equipmentPack)),
  );
}


/** Best-effort: re-fetch the pack index with `system.slug` included
 *  so we can match by slug directly when available. The default
 *  index only carries _id/name/type/img; PF2e's slugs are derived
 *  from name, but using the system field when present avoids the
 *  edge case where a name with diacritics or apostrophes slugifies
 *  differently than PF2e's authoritative slug. */
async function _extendIndexIfPossible(pack: CompendiumPackLike | undefined): Promise<void> {
  if (!pack || typeof pack.getIndex !== "function") return;
  try {
    await pack.getIndex({ fields: ["system.slug"] });
  } catch (e) {
    log.debug(`pf2e-srd-resolve: extend-index failed for ${pack.metadata.id}`, e);
  }
}


/** Pick the SRD pack for an Item by its Foundry type. Items whose
 *  type has no SRD pack (melee strikes, custom actions,
 *  spellcastingEntry parents) return null and pass through. */
function _packForType(
  type:         Pf2eItemData["type"],
  spellsPack:    CompendiumPackLike | undefined,
  equipmentPack: CompendiumPackLike | undefined,
): CompendiumPackLike | null {
  if (type === "spell")                                              return spellsPack    ?? null;
  if (type === "equipment" || type === "weapon" || type === "consumable") return equipmentPack ?? null;
  return null;
}


/** Resolve one shell. Returns the original shell unchanged when:
 *   - the type has no SRD pack
 *   - the bridge flag has no slug
 *   - no index entry's normalized name matches the slug
 *   - the doc load fails
 *   - the resolved doc has a different type than the shell (defence:
 *     guards against same-slug collisions like "shield" the spell vs
 *     "shield" the equipment) */
async function _resolveOne(
  item:          Pf2eItemData,
  spellsPack:    CompendiumPackLike | undefined,
  equipmentPack: CompendiumPackLike | undefined,
): Promise<Pf2eItemData> {
  const pack = _packForType(item.type, spellsPack, equipmentPack);
  if (!pack) return item;

  const slug = item.flags[MODULE_ID]?.slug ?? "";
  if (!slug) return item;

  try {
    const entry = _findIndexEntryForSlug(pack, slug, item);
    if (!entry) return item;

    const doc = await pack.getDocument(entry._id);
    if (!doc) return item;

    const srcData = doc.toObject();
    if ((srcData as { type?: string }).type !== item.type) {
      // Same slug collision across types (e.g. spell "shield" vs
      // equipment "shield"). Skip — let the shell pass through.
      log.debug(
        `pf2e-srd-resolve: type mismatch for slug "${slug}" ` +
        `(shell=${item.type}, srd=${String((srcData as { type?: string }).type)}) — skipping`,
      );
      return item;
    }

    log.info(
      `pf2e-srd-resolve: "${item.flags[MODULE_ID]?.origin_name ?? item.name}" → ` +
      `${pack.metadata.id} (${doc.uuid})`,
    );
    return _mergeSrdIntoShell(item, srcData, doc.uuid);
  } catch (e) {
    log.warn(
      `pf2e-srd-resolve: lookup failed for slug "${slug}" in ${pack.metadata.id} — ` +
      "passing shell through",
      e,
    );
    return item;
  }
}


/** Normalize a name to the kebab-case form PF2e's source files use:
 *   "Magic Missile" → "magic-missile"
 *   "Ray of Frost"  → "ray-of-frost"
 *   "Sigil — Curse" → "sigil-curse"
 *  Matches the slugifier in `pf2e/items.ts`. */
function _normalizeName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}


/** Find an index entry by slug. Prefers `entry.system.slug` when the
 *  extended index made it available; otherwise falls back to
 *  normalizing the entry's `name`. */
function _findIndexEntryForSlug(
  pack: CompendiumPackLike,
  slug: string,
  shell: Pf2eItemData,
): CompendiumIndexEntry | undefined {
  return pack.index.find((e) => {
    const eAny = e as CompendiumIndexEntry & { system?: { slug?: string } };
    if (eAny.system?.slug && eAny.system.slug === slug) return true;
    // Match by the original (non-decorated) name when possible —
    // strikes get "${name} (${actorName})" suffixes, equipment stays
    // bare. Use the flag's origin_name for strikes, fall back to the
    // display name for everything else.
    const originName = shell.flags[MODULE_ID]?.origin_name ?? shell.name;
    return _normalizeName(e.name) === slug
        || _normalizeName(e.name) === _normalizeName(originName);
  });
}


/** Merge an SRD source-data object into the bridge shell. SRD wins on
 *  `system`; shell wins on identity (`_id`, `name`) + linkage
 *  (`system.location.value` on spells) + bridge flags. Stamps the
 *  resolved UUID into `compendium_source` for provenance.
 *
 *  Focus-spell `traits.traditions` is re-blanked because PF2e v8's
 *  spell `_preUpdate` strips it on focus spells regardless of SRD
 *  source; matching that behaviour upfront keeps the on-disk and
 *  post-create state aligned. */
function _mergeSrdIntoShell(
  shell:   Pf2eItemData,
  srcData: Record<string, unknown>,
  uuid:    string,
): Pf2eItemData {
  const srdSystem = ((srcData.system as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  const shellSys  = shell.system;

  // Spell-specific preservation: location.value (parent entry) +
  // focus-tradition clearing.
  let mergedSystem: Record<string, unknown> = { ...srdSystem };
  if (shell.type === "spell") {
    const shellLocation = (shellSys as { location?: unknown }).location;
    if (shellLocation !== undefined) {
      mergedSystem = { ...mergedSystem, location: shellLocation };
    }

    const shellTraits = (shellSys as { traits?: { value?: string[] } }).traits;
    const isFocus = shellTraits?.value?.includes("focus") ?? false;
    if (isFocus) {
      const srdTraits = (mergedSystem.traits as Record<string, unknown>) ?? {};
      mergedSystem = {
        ...mergedSystem,
        traits: { ...srdTraits, traditions: [] },
      };
    }
  }

  return {
    ...shell,
    // Shell `_id` (Phase 2 cross-references depend on this).
    _id:    shell._id,
    // Shell `name` (actor-decorated strikes preserve their decoration).
    name:   shell.name,
    // SRD `img` — strictly better than the bridge's default-icon SVG.
    img:    (srcData.img as string) ?? shell.img,
    // SRD `type` is identical to shell's (guarded at the call site).
    type:   shell.type,
    system: mergedSystem,
    flags: {
      ...shell.flags,
      [MODULE_ID]: {
        ...shell.flags[MODULE_ID],
        compendium_source: uuid,
        resolved_from:     uuid,
      },
    },
  };
}
