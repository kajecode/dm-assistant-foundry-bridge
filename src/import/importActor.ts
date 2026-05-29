/**
 * Orchestrator for actor import (NPCs + Creatures alike).
 *
 *   1. Fetch payload from `/foundry/actor/{kind}/{slug}` (contract 0.2.0+)
 *   2. Build the actor + companion-journal data (pure — see
 *      `translators/common/buildActorData`)
 *   3. Download portrait + thumb if present, upload via FilePicker,
 *      thread the resulting paths back into the actor data
 *   4. Create or update the actor (drift policy: dm-assistant wins;
 *      identity is `flags.dm-assistant-bridge.slug` + `kind`)
 *   5. Create / update / delete the companion journal so it matches
 *      the payload's `dm_sections`
 *   6. Surface a Foundry toast with the outcome
 *
 * Errors propagate; the caller (picker dialog handler) catches +
 * surfaces via `ui.notifications.error`. No swallowed exceptions.
 *
 * CC integration — v1 gap. dm-assistant-bridge does not attempt to
 * convert imported actors into Campaign Codex sheets in v1. CC's
 * documented API (`convertJournalToCCSheet`) is journal-side; no
 * stable actor-side path exists. Tracked separately in #13.
 *
 * History: this module was `importNpc.ts` before the unified
 * `/foundry/actor/{kind}/{slug}` endpoint (dm-assistant contract
 * 0.2.0, bridge#19). Renamed + parameterized by `kind` so the same
 * orchestrator covers NPCs and Creatures without duplicating logic.
 */

import type { ActorKind }                        from "../api/types.js";
import { fetchActor, fetchImageBytes, type ClientOptions } from "../api/client.js";
import { buildImportBundle }                     from "../translators/common/buildActorData.js";
import {
  createOrUpdateActor,
  createOrUpdateJournal,
  deleteJournalIfExists,
  withImagePaths,
  type PersistResult,
} from "../foundry/documents.js";
import { resolveActorFolderId, resolveDmNotesFolderId } from "../foundry/folders.js";
import { resolveItemsAgainstCompendiums } from "../foundry/compendiumResolve.js";
import { resolvePf2eItemsAgainstSrd }     from "../foundry/pf2eSrdResolve.js";
import type { DnD5eItemData }              from "../translators/dnd5e/items.js";
import type { Pf2eItemData }               from "../translators/pf2e/items.js";
import { uploadToFoundry } from "../foundry/upload.js";
import { log } from "../lib/log.js";

export interface ImportActorOptions extends ClientOptions {
  campaignId:       string;
  slug:             string;
  kind:             ActorKind;
  dataPrefix:       string;          // Foundry Data/ root for uploads
  contractVersion?: string;
}

export interface ImportActorResult {
  slug:          string;
  kind:          ActorKind;
  actor:         PersistResult;
  journal:       PersistResult | "skipped" | "deleted";
  uploadedImage: boolean;
}

/**
 * Unified importer. Works for both `kind="npc"` and `kind="creature"`;
 * the only kind-aware bits are the fetch URL (`fetchActor`), the
 * upload subfolder, and the document-identity flag — same orchestrator
 * covers both with no branching.
 */
export async function importActor(opts: ImportActorOptions): Promise<ImportActorResult> {
  log.info("importing", opts.kind, opts.slug);

  const payload = await fetchActor({
    baseUrl:    opts.baseUrl,
    apiKey:     opts.apiKey,
    timeoutMs:  opts.timeoutMs,
    campaignId: opts.campaignId,
    slug:       opts.slug,
    kind:       opts.kind,
  });
  const bundle  = buildImportBundle(payload, {
    campaignId:      opts.campaignId,
    contractVersion: opts.contractVersion,
  });

  let portraitPath: string | null = null;
  let thumbPath:    string | null = null;
  if (payload.portrait_url) {
    const blob = await fetchImageBytes({ ...opts, path: payload.portrait_url });
    portraitPath = await uploadToFoundry({
      dataPrefix: opts.dataPrefix,
      campaignId: opts.campaignId,
      kind:       opts.kind,           // "npc" or "creature" subfolder
      filename:   `${opts.slug}.png`,
      blob,
    });
  }
  if (payload.thumb_url) {
    const blob = await fetchImageBytes({ ...opts, path: payload.thumb_url });
    thumbPath = await uploadToFoundry({
      dataPrefix: opts.dataPrefix,
      campaignId: opts.campaignId,
      kind:       opts.kind,
      filename:   `${opts.slug}.thumb.png`,
      blob,
    });
  }

  // Resolve kind-aware folder IDs before persisting. Idempotent —
  // the folder is created on first import, re-found on subsequent
  // imports (bridge#24). Sibling folders for actors vs DM-notes
  // journals keep the actor sidebar uncluttered. We only resolve
  // the DM-notes folder when there's actually a journal to place,
  // so a creature with no DM sections doesn't pre-create an empty
  // "<prefix> — Creature DM Notes" folder.
  const actorFolderId   = await resolveActorFolderId(opts.kind);
  const dmNotesFolderId = bundle.journal ? await resolveDmNotesFolderId(opts.kind) : null;

  const actorWithImages = {
    ...withImagePaths(bundle.actor, portraitPath, thumbPath),
    folder: actorFolderId,
  };
  // bridge#20 — embedded Items from the payload's `front_matter.actions`
  // are persisted as actor.items[]. Empty array when the payload had
  // no actions sidecar; the drop-and-replace cleanup still runs so
  // stale bridge-marked items from a prior import are removed.
  //
  // Item resolution post-pass. Precedence: object_slug (#502 v2a —
  // dm-a Objects Library, authoritative homebrew, needs the dm-a
  // connection ctx) → compendium_source / name-search (#32 — SRD/DDB,
  // off by default via `itemCompendiums`) → LLM stub. Foundry-runtime
  // step, so it runs here in the orchestrator, not in the pure
  // translator. Never throws — a miss degrades to the stub.
  //
  // Ruleset branches:
  //   - dnd5e → dnd5e SRD resolver (#32, gated by itemCompendiums)
  //   - pf2e  → PF2e SRD resolver (#48 Phase 3) — hydrates spell /
  //             weapon / equipment / consumable shells from
  //             `pf2e.spells-srd` + `pf2e.equipment-srd`. PF2e shells
  //             carry the bare names + types the dm-a extractor
  //             produces; the SRD pack supplies description, damage,
  //             range, save, heightening, traits.
  //   - other → pass through (biography-only fallthrough already
  //             produced an empty items list upstream)
  let resolvedItems: typeof bundle.items;
  if (bundle.ruleset === "dnd5e") {
    resolvedItems = await resolveItemsAgainstCompendiums(
      bundle.items as DnD5eItemData[],
      {
        baseUrl:    opts.baseUrl,
        apiKey:     opts.apiKey,
        timeoutMs:  opts.timeoutMs,
        campaignId: opts.campaignId,
      },
    );
  } else if (bundle.ruleset === "pf2e") {
    resolvedItems = await resolvePf2eItemsAgainstSrd(
      bundle.items as Pf2eItemData[],
    );
  } else {
    resolvedItems = bundle.items;
  }
  const actorResult     = await createOrUpdateActor(actorWithImages, resolvedItems);

  let journalResult: PersistResult | "skipped" | "deleted";
  if (bundle.journal) {
    journalResult = await createOrUpdateJournal({
      ...bundle.journal,
      folder: dmNotesFolderId,
    });
  } else {
    // Payload has no dm_sections — drop any previously-imported
    // companion journal so re-import is consistent with source.
    // Journal lookup is by `slug + campaign + kind` so creature
    // and NPC journals with the same slug don't collide.
    const deleted = await deleteJournalIfExists(opts.slug, opts.campaignId, opts.kind);
    journalResult = deleted ? "deleted" : "skipped";
  }

  return {
    slug:          opts.slug,
    kind:          opts.kind,
    actor:         actorResult,
    journal:       journalResult,
    uploadedImage: portraitPath !== null,
  };
}

// ─── Back-compat shims ──────────────────────────────────────────────────────

export type ImportNpcOptions = Omit<ImportActorOptions, "kind">;
export type ImportNpcResult  = Omit<ImportActorResult,  "kind">;

/** Back-compat shim — pre-0.2.0 console macros / external callers
 *  keep working without code changes. Internal callers should use
 *  `importActor({ kind: "npc", ... })` directly. */
export function importNpc(opts: ImportNpcOptions): Promise<ImportActorResult> {
  return importActor({ ...opts, kind: "npc" });
}
