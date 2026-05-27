/**
 * Pre-batch confirmation modal (#39).
 *
 * Shown BEFORE the bulk import runs. Lists the overwrite count
 * grouped by kind + offers the "Skip if already exists" toggle.
 * Operator clicks Continue → returns `{confirmed: true,
 * skipIfExists: <bool>}` to the caller; Cancel → returns
 * `{confirmed: false}`.
 *
 * This is a single-purpose modal — does not run the import. The
 * caller composes: confirm → runBulkImport → progressDialog →
 * resultsModal.
 */

import type { BulkKind, BulkPick } from "../import/runBulkImport.js";
import { resolveDialogV2 }         from "./dialogV2.js";

export interface BulkConfirmResult {
  confirmed:    boolean;
  skipIfExists: boolean;
}

/** Human-readable plural for each kind — used in the modal body. */
const KIND_LABEL_PLURAL: Record<BulkKind, string> = {
  npc:      "NPCs",
  creature: "Creatures",
  shop:     "Shops",
  location: "Locations",
  faction:  "Factions",
  lore:     "Lore",
  object:   "Objects",
};

export async function openBulkConfirmModal(
  picks: ReadonlyArray<BulkPick>,
): Promise<BulkConfirmResult> {
  const DialogV2 = resolveDialogV2();

  // Group counts by kind for the overwrite summary.
  const counts = new Map<BulkKind, number>();
  for (const p of picks) {
    counts.set(p.kind, (counts.get(p.kind) ?? 0) + 1);
  }
  const summary = Array.from(counts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, n]) => `<li>${n} ${KIND_LABEL_PLURAL[k]}</li>`)
    .join("");

  return new Promise<BulkConfirmResult>((resolve) => {
    let resolved = false;
    const dialog = new DialogV2({
      window: { title: "Bulk Import — Confirm" },
      modal:  true,
      content: `
        <div style="display:flex;flex-direction:column;gap:10px;max-width:520px;">
          <p style="margin:0;">
            This will <strong>overwrite ${picks.length}</strong>
            document${picks.length === 1 ? "" : "s"} in your Foundry
            world. Existing in-world changes to these documents will
            be lost.
          </p>
          <ul style="margin:0 0 0 18px;padding:0;">
            ${summary}
          </ul>
          <label style="display:flex;align-items:center;gap:8px;
                        padding:8px 0 4px;cursor:pointer;">
            <input type="checkbox" name="dab-skip-if-exists"
                   class="dab-skip-if-exists" />
            <span>
              <strong>Skip if already exists</strong>
              <span style="opacity:0.7;">
                — recommended for first-time bulk imports
              </span>
            </span>
          </label>
        </div>
      `,
      buttons: [
        {
          action: "cancel",
          label:  "Cancel",
          icon:   "fas fa-times",
          callback: () => {
            if (resolved) return;
            resolved = true;
            resolve({ confirmed: false, skipIfExists: false });
          },
        },
        {
          action:  "continue",
          label:   `Import ${picks.length}`,
          icon:    "fas fa-download",
          default: true,
          callback: (_event, _button, dlg) => {
            if (resolved) return;
            const cb = dlg.element.querySelector<HTMLInputElement>(
              "input.dab-skip-if-exists",
            );
            const skipIfExists = cb?.checked ?? false;
            resolved = true;
            resolve({ confirmed: true, skipIfExists });
          },
        },
      ],
    });

    void dialog.render({ force: true });
  });
}
