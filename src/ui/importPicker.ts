/**
 * Import picker — Foundry v13 ApplicationV2 dialog (#11).
 *
 * #505: the picker is now **scoped**. Each Foundry sidebar tab mounts
 * its own "Import from dm-assistant" button that opens the picker
 * filtered to only the kinds that land in that tab:
 *
 *   Actors  → npc, creature        (→ Actor docs, `importActor`)
 *   Items   → object               (→ world Item,  `importObject`)
 *   Journal → shop, location       (→ JournalEntry, `importJournal`)
 *
 * (Lore + Faction Journal kinds are deferred — they need new
 * `/foundry/lore|faction` endpoint families; see #505 Out of Scope.)
 *
 * One shared component parameterised by the kind list — no per-tab
 * duplication. The kind toggle / lists / dispatch all key off the
 * passed scope.
 */

import type {
  ActorKind,
  JournalKind,
  SavedCreatureSummary,
  SavedFactionSummary,
  SavedLocationSummary,
  SavedLoreSummary,
  SavedNpcSummary,
  SavedObjectSummary,
  SavedShopSummary,
} from "../api/types.js";
import {
  listCreatures,
  listFactions,
  listLocations,
  listLore,
  listNpcs,
  listObjects,
  listShops,
  type ClientOptions,
} from "../api/client.js";
import { importActor } from "../import/importActor.js";
import { importJournal } from "../import/importJournal.js";
import { importObject } from "../import/importObject.js";
import { runBulkImport, type BulkPick } from "../import/runBulkImport.js";
import { openBulkConfirmModal }   from "./bulkConfirmModal.js";
import { openBulkProgressDialog } from "./bulkProgressDialog.js";
import { openBulkResultsModal }   from "./bulkResultsModal.js";
import { resolveDialogV2 }        from "./dialogV2.js";
import { getSetting } from "../settings/register.js";
import { SETTING } from "../settings/keys.js";
import { log } from "../lib/log.js";

/** Every kind the picker can import. `object` (#504) routes to a
 *  world Item; the rest are the pre-existing Actor/Journal kinds. */
export type PickerKind = ActorKind | JournalKind | "object";

/** A tab scope = the ordered kinds that tab's button offers. */
export type PickerScope = readonly PickerKind[];

export const SCOPE_ACTORS:  PickerScope = ["npc", "creature"];
export const SCOPE_ITEMS:   PickerScope = ["object"];
export const SCOPE_JOURNAL: PickerScope = ["shop", "location", "faction", "lore"];

/** Anything the picker shows under a radio. */
interface PickerRow {
  slug:        string;
  name:        string;
  region?:     string;
  modified_at: string;
}

interface KindConfig {
  label:    string;
  empty:    string;
  list:     (opts: ListOpts) => Promise<PickerRow[]>;
}

type ListOpts = ClientOptions & { campaignId: string };

const KINDS: Record<PickerKind, KindConfig> = {
  npc: {
    label: "NPC",
    empty: "No saved NPCs found for this campaign. Generate one in dm-assistant first.",
    list:  async (o) => (await listNpcs(o)).map(npcToRow),
  },
  creature: {
    label: "Creature",
    empty: "No saved creatures found. Disseminate a bestiary entry in dm-assistant first.",
    list:  async (o) => (await listCreatures(o)).map(creatureToRow),
  },
  shop: {
    label: "Shop",
    empty: "No saved shops found for this campaign. Generate one in dm-assistant first.",
    list:  async (o) => (await listShops(o)).map(shopToRow),
  },
  location: {
    label: "Location",
    empty: "No saved locations found. Disseminate one in dm-assistant first.",
    list:  async (o) => (await listLocations(o)).map(locationToRow),
  },
  object: {
    label: "Object",
    empty: "No saved objects found for this campaign. Generate or register one in dm-assistant first.",
    list:  async (o) => (await listObjects(o)).map(objectToRow),
  },
  faction: {
    label: "Faction",
    empty: "No saved factions found. Generate or disseminate one in dm-assistant first.",
    list:  async (o) => (await listFactions(o)).map(factionToRow),
  },
  lore: {
    label: "Lore",
    empty: "No saved lore found. Disseminate a lore document in dm-assistant first.",
    list:  async (o) => (await listLore(o)).map(loreToRow),
  },
};

// DialogV2 resolver lives in `./dialogV2.ts` since #39 — shared
// with the bulk-import dialog stack.

// ─── Foundry runtime globals (minimal declarations) ─────────────────────────

declare const ui: {
  notifications: {
    info:  (msg: string) => void;
    warn:  (msg: string) => void;
    error: (msg: string) => void;
  };
};

// ─── HTML / DOM helpers ─────────────────────────────────────────────────────

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function npcToRow(n: SavedNpcSummary): PickerRow {
  return { slug: n.slug, name: n.name, region: n.region, modified_at: n.modified_at };
}
function creatureToRow(c: SavedCreatureSummary): PickerRow {
  return { slug: c.slug, name: c.name, modified_at: c.modified_at };
}
function shopToRow(s: SavedShopSummary): PickerRow {
  return { slug: s.slug, name: s.name, modified_at: s.modified_at };
}
function locationToRow(l: SavedLocationSummary): PickerRow {
  return { slug: l.slug, name: l.name, modified_at: l.modified_at };
}
function objectToRow(o: SavedObjectSummary): PickerRow {
  return { slug: o.slug, name: o.name, modified_at: o.modified_at };
}
function factionToRow(f: SavedFactionSummary): PickerRow {
  return { slug: f.slug, name: f.name, modified_at: f.modified_at };
}
function loreToRow(l: SavedLoreSummary): PickerRow {
  return { slug: l.slug, name: l.name, modified_at: l.modified_at };
}

function rowHtml(row: PickerRow, kind: PickerKind): string {
  const region = row.region ? ` <span class="dab-region">(${escape(row.region)})</span>` : "";
  // #39 — checkbox (not radio) for multi-select. The kind toggle
  // still hides/shows whole lists, but the operator's checked state
  // persists across toggle switches because the inputs stay in the
  // DOM. `data-name` carries the display name through to the
  // orchestrator's progress + results messages.
  return `
    <li class="dab-actor-row" data-kind="${kind}" data-slug="${escape(row.slug)}"
        data-name="${escape(row.name || row.slug)}">
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:4px 6px;">
        <input type="checkbox" name="dab-actor-pick" value="${kind}:${escape(row.slug)}" />
        <span class="dab-actor-name">${escape(row.name || row.slug)}</span>${region}
      </label>
    </li>
  `;
}

function listHtml(rows: PickerRow[], kind: PickerKind, emptyMsg: string): string {
  if (rows.length === 0) {
    return `<p class="dab-empty" data-kind="${kind}">${emptyMsg}</p>`;
  }
  return `
    <ol class="dab-actor-list" data-kind="${kind}"
        style="list-style:none;margin:0;padding:0;overflow-y:auto;max-height:340px;">
      ${rows.map((r) => rowHtml(r, kind)).join("")}
    </ol>
  `;
}

/** Build the dialog body for the given (ordered) scope. Only the
 *  scoped kinds get a toggle radio + list; the first kind is the
 *  default selection. A single-kind scope (e.g. Items) still renders
 *  the toggle for layout consistency but it's the only option. */
function buildBody(scope: PickerScope, rows: Map<PickerKind, PickerRow[]>): string {
  const toggles = scope.map((k, i) => `
        <label style="cursor:pointer;">
          <input type="radio" name="dab-kind" value="${k}" ${i === 0 ? "checked" : ""} />
          ${KINDS[k].label}
          <span style="opacity:0.7">(${(rows.get(k) ?? []).length})</span>
        </label>`).join("");
  const lists = scope.map((k) =>
    listHtml(rows.get(k) ?? [], k, KINDS[k].empty)).join("");
  return `
    <div style="display:flex;flex-direction:column;gap:8px;max-height:480px;">
      <fieldset class="dab-kind-toggle"
                style="border:0;padding:0;margin:0;display:flex;gap:16px;flex-wrap:wrap;">
        <legend style="margin-bottom:4px;font-weight:600;">Import</legend>
        ${toggles}
      </fieldset>
      <input type="search" class="dab-actor-filter" placeholder="Filter by name…"
             style="padding:4px 8px;width:100%;" />
      <div style="display:flex;gap:12px;font-size:11px;align-items:center;">
        <button type="button" class="dab-select-all"
                style="background:transparent;border:0;padding:0;cursor:pointer;
                       color:var(--color-warm-2,#a0703a);text-decoration:underline;">
          Select all (visible)
        </button>
        <button type="button" class="dab-select-none"
                style="background:transparent;border:0;padding:0;cursor:pointer;
                       color:var(--color-warm-2,#a0703a);text-decoration:underline;">
          Clear selection
        </button>
        <span class="dab-selection-count" style="opacity:0.7;margin-left:auto;">
          0 selected
        </span>
      </div>
      <div class="dab-list-container" data-active-kind="${scope[0]}">
        ${lists}
      </div>
    </div>
  `;
}

function unwrapHtml(html: unknown): HTMLElement | null {
  if (html instanceof HTMLElement) return html;
  if (html && typeof html === "object" && "0" in html) {
    const inner = (html as { 0?: unknown })[0];
    if (inner instanceof HTMLElement) return inner;
  }
  return null;
}

function wireFilter(html: unknown): void {
  const el = unwrapHtml(html);
  if (!el) return;
  const input = el.querySelector<HTMLInputElement>(".dab-actor-filter");
  if (!input) return;
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    el.querySelectorAll<HTMLElement>(".dab-actor-row").forEach((row) => {
      const name = row.querySelector(".dab-actor-name")?.textContent?.toLowerCase() ?? "";
      row.style.display = name.includes(q) ? "" : "none";
    });
  });
}

/** #39 — Wire up the multi-select controls: Select all (visible),
 *  Clear selection, and the live count. "Visible" means rows that
 *  are NOT hidden by either the kind-toggle filter or the search
 *  filter — operator-friendly: "select all" doesn't suddenly include
 *  rows they can't see. */
function wireMultiSelect(html: unknown, scope: PickerScope): void {
  const el = unwrapHtml(html);
  if (!el) return;
  const updateCount = (): void => {
    const checked = el.querySelectorAll<HTMLInputElement>(
      'input[name="dab-actor-pick"]:checked',
    ).length;
    const counter = el.querySelector<HTMLElement>(".dab-selection-count");
    if (counter) counter.textContent = `${checked} selected`;
  };
  const isVisibleRow = (row: HTMLElement): boolean => {
    // row.style.display is set by wireFilter; the parent list's
    // display is set by wireKindToggle. Walk up to make sure neither
    // ancestor is hidden.
    if (row.style.display === "none") return false;
    const list = row.closest<HTMLElement>(".dab-actor-list");
    if (list && list.style.display === "none") return false;
    return true;
  };
  el.querySelector<HTMLElement>(".dab-select-all")?.addEventListener("click", () => {
    el.querySelectorAll<HTMLElement>(".dab-actor-row").forEach((row) => {
      if (!isVisibleRow(row)) return;
      const input = row.querySelector<HTMLInputElement>('input[name="dab-actor-pick"]');
      if (input && !input.checked) input.checked = true;
    });
    updateCount();
  });
  el.querySelector<HTMLElement>(".dab-select-none")?.addEventListener("click", () => {
    el.querySelectorAll<HTMLInputElement>(
      'input[name="dab-actor-pick"]:checked',
    ).forEach((input) => { input.checked = false; });
    updateCount();
  });
  el.querySelectorAll<HTMLInputElement>('input[name="dab-actor-pick"]').forEach((input) => {
    input.addEventListener("change", updateCount);
  });
  updateCount();
  // scope param retained for future per-kind select-all variants.
  void scope;
}

function wireKindToggle(html: unknown, scope: PickerScope): void {
  const el = unwrapHtml(html);
  if (!el) return;
  const container = el.querySelector<HTMLElement>(".dab-list-container");
  if (!container) return;
  const apply = (active: PickerKind): void => {
    container.dataset.activeKind = active;
    el.querySelectorAll<HTMLElement>(".dab-actor-list, .dab-empty").forEach((node) => {
      node.style.display = node.dataset.kind === active ? "" : "none";
    });
  };
  apply(scope[0]!);
  el.querySelectorAll<HTMLInputElement>('input[name="dab-kind"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (radio.checked) apply(radio.value as PickerKind);
    });
  });
}

/** Returns the picked (kind, slug, name) tuples for ALL checked
 *  rows, across all kind-toggle filters. The checkbox value is
 *  `"<kind>:<slug>"`. Validated against the active scope so stale
 *  DOM values can't dispatch out-of-scope imports.
 *
 *  #39 — was previously `pickedActor` (singular, radio-driven);
 *  multi-select changes the contract to a list. */
function pickedActors(html: unknown, scope: PickerScope): Array<{
  kind: PickerKind; slug: string; name: string;
}> {
  const el = unwrapHtml(html);
  if (!el) return [];
  const out: Array<{ kind: PickerKind; slug: string; name: string }> = [];
  const checked = el.querySelectorAll<HTMLInputElement>('input[name="dab-actor-pick"]:checked');
  checked.forEach((input) => {
    const [rawKind, slug] = input.value.split(":");
    if (!slug) return;
    if (!scope.includes(rawKind as PickerKind)) return;
    const row  = input.closest<HTMLElement>(".dab-actor-row");
    const name = row?.dataset.name ?? slug;
    out.push({ kind: rawKind as PickerKind, slug, name });
  });
  return out;
}

/** @deprecated test-only re-export; returns the first checked pick
 *  for backwards-compat with pre-#39 tests. Multi-select callers
 *  should use `pickedActors` directly. */
function pickedActor(html: unknown, scope: PickerScope): { kind: PickerKind; slug: string } | null {
  const picks = pickedActors(html, scope);
  return picks[0] ? { kind: picks[0].kind, slug: picks[0].slug } : null;
}

/** @deprecated test-only re-export; uses the full kind set. */
function pickedSlug(html: unknown): string | null {
  const ALL: PickerScope = ["npc", "creature", "shop", "location", "object"];
  return pickedActor(html, ALL)?.slug ?? null;
}

// ─── Entry point ────────────────────────────────────────────────────────────

/**
 * Open the picker scoped to `scope` (the kinds that tab imports).
 * Fetches the scoped lists concurrently; a per-list failure still
 * opens the dialog so the DM can import what's available.
 */
export async function openImportPicker(scope: PickerScope = SCOPE_ACTORS): Promise<void> {
  const baseUrl    = getSetting<string>(SETTING.baseUrl);
  const apiKey     = getSetting<string>(SETTING.apiKey);
  const campaignId = getSetting<string>(SETTING.campaignId);
  const dataPrefix = getSetting<string>(SETTING.dataPathPrefix);

  if (!campaignId) {
    ui.notifications.warn("Set the Campaign ID in module settings before importing.");
    return;
  }
  if (!baseUrl) {
    ui.notifications.warn("Set the dm-assistant base URL in module settings before importing.");
    return;
  }

  const opts: ListOpts = { baseUrl, apiKey: apiKey || undefined, campaignId };
  const settled = await Promise.allSettled(scope.map((k) => KINDS[k].list(opts)));

  const rows = new Map<PickerKind, PickerRow[]>();
  let anyOk = false;
  scope.forEach((k, i) => {
    const r = settled[i]!;
    if (r.status === "fulfilled") {
      rows.set(k, r.value);
      anyOk = true;
    } else {
      rows.set(k, []);
      const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
      log.warn(`list ${k} failed`, msg);
      ui.notifications.warn(`Couldn't list ${KINDS[k].label}s: ${msg}`);
    }
  });

  const total = scope.reduce((n, k) => n + (rows.get(k) ?? []).length, 0);
  if (total === 0 && !anyOk) {
    ui.notifications.error("Couldn't reach dm-assistant — check the base URL + connection.");
    return;
  }

  // ── Single-pick legacy flow + bulk flow helpers ──────────────────────────
  // Closed over by the import-button callback below.

  const runSinglePickLegacy = async (pick: BulkPick): Promise<void> => {
    try {
      ui.notifications.info(`Importing ${pick.kind} ${pick.slug}…`);
      if (pick.kind === "npc" || pick.kind === "creature") {
        const r = await importActor({
          baseUrl, apiKey: apiKey || undefined, campaignId,
          slug: pick.slug, kind: pick.kind, dataPrefix,
        });
        const journalMsg =
          r.journal === "created" ? " + DM-notes journal created" :
          r.journal === "updated" ? " + DM-notes journal updated" :
          r.journal === "deleted" ? " (stale DM-notes journal removed)" : "";
        ui.notifications.info(
          `Imported ${r.kind} ${r.slug} — actor ${r.actor}${journalMsg}.`,
        );
      } else if (pick.kind === "object") {
        const r = await importObject({
          baseUrl, apiKey: apiKey || undefined, campaignId, slug: pick.slug,
        });
        ui.notifications.info(`Imported object ${r.slug} — Item ${r.item}.`);
      } else {
        const r = await importJournal({
          baseUrl, apiKey: apiKey || undefined, campaignId,
          slug: pick.slug, kind: pick.kind, dataPrefix,
        });
        ui.notifications.info(`Imported ${r.kind} ${r.slug} — journal ${r.journal}.`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log.warn("import failed", msg);
      ui.notifications.error(`Import failed: ${msg}`);
    }
  };

  const runBulkPicks = async (picks: BulkPick[]): Promise<void> => {
    // 1. Confirm (with the skip-if-exists toggle).
    const confirm = await openBulkConfirmModal(picks);
    if (!confirm.confirmed) return;

    // 2. Open progress dialog (provides the AbortSignal + update fn).
    const progress = await openBulkProgressDialog();

    // 3. Run the orchestrator. Continue-on-error; cancel between picks.
    const result = await runBulkImport(picks, {
      baseUrl,
      apiKey:       apiKey || undefined,
      campaignId,
      dataPrefix,
      skipIfExists: confirm.skipIfExists,
      signal:       progress.signal,
      onProgress:   (i, total, pick) => progress.update(i, total, pick.name ?? pick.slug),
    });

    // 4. Close progress; open results.
    await progress.close();
    await openBulkResultsModal(result);
  };

  const DialogV2 = resolveDialogV2();
  const dialog = new DialogV2({
    window: { title: "Import from dm-assistant" },
    content: buildBody(scope, rows),
    buttons: [
      { action: "cancel", label: "Cancel", icon: "fas fa-times" },
      {
        action:  "import",
        label:   "Import",
        icon:    "fas fa-download",
        default: true,
        callback: async (_event, _button, dlg) => {
          const picks = pickedActors(dlg.element, scope);
          if (picks.length === 0) {
            ui.notifications.warn("Pick at least one entity first.");
            return;
          }

          // Close the picker BEFORE kicking off the flow. The picker's
          // job (returning the picks) is done by this point. Spawning
          // multiple DialogV2 instances (confirm → progress → results)
          // from inside an open DialogV2 callback was leaving the picker
          // frozen with greyed-out buttons after the bulk flow completed
          // — Foundry v13's auto-close-after-callback logic doesn't fire
          // cleanly when the callback's awaited work spawns sibling
          // DialogV2s. The progress + results modals are the operator's
          // anchor from here.
          await dlg.close();

          // Single-pick fast-path: skip the confirm/progress/results
          // modals + restore the legacy single-item notification flow.
          // Operator click-cost for the common "import one NPC" case
          // stays the same as pre-#39. Multi-pick (≥2) always routes
          // through the full bulk flow.
          if (picks.length === 1) {
            await runSinglePickLegacy(picks[0]!);
            return;
          }
          await runBulkPicks(picks);
        },
      },
    ],
  });

  await dialog.render({ force: true });
  wireFilter(dialog.element);
  wireKindToggle(dialog.element, scope);
  wireMultiSelect(dialog.element, scope);
}

// Test-only exports.
export const _internalForTests = {
  unwrapHtml,
  pickedSlug,
  pickedActor,
  pickedActors,
  resolveDialogV2,
  buildBody,
  wireFilter,
  wireKindToggle,
  wireMultiSelect,
  KINDS,
};
