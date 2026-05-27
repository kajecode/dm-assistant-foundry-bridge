/**
 * Bulk-import progress dialog (#39).
 *
 * Opens BEFORE the orchestrator loop starts. Exposes:
 *   - `update(index, total, name)` — called per pick by the
 *     orchestrator's `onProgress` callback. Updates the bar +
 *     status line.
 *   - `signal` — an `AbortSignal` the orchestrator polls between
 *     picks. Wired to the Cancel button.
 *   - `close()` — called by the caller after the orchestrator
 *     returns (success or cancelled).
 *
 * The dialog can't be dismissed via the window X — operator must
 * either Cancel or wait for completion. Prevents accidental
 * mid-batch dismissal that would orphan the import state.
 */

import { resolveDialogV2 } from "./dialogV2.js";

export interface BulkProgressHandle {
  /** Update the bar + status. Call once per pick BEFORE the
   *  import starts (matches `runBulkImport`'s `onProgress`
   *  contract — index is 0-based, increment is per-pick). */
  update: (index: number, total: number, name: string) => void;
  /** Cancel signal for the orchestrator to poll. */
  signal: AbortSignal;
  /** Close the dialog. Idempotent — safe to call multiple times. */
  close:  () => Promise<void>;
}

export async function openBulkProgressDialog(): Promise<BulkProgressHandle> {
  const DialogV2 = resolveDialogV2();
  const controller = new AbortController();
  let closed = false;

  const dialog = new DialogV2({
    window:      { title: "Bulk Import — Running…" },
    modal:       true,
    rejectClose: true,    // operator must Cancel or wait
    content: `
      <div style="display:flex;flex-direction:column;gap:10px;min-width:420px;">
        <div class="dab-bulk-status" style="font-family:var(--font-mono,monospace);">
          Preparing…
        </div>
        <div style="background:rgba(0,0,0,0.2);border-radius:4px;
                    height:18px;overflow:hidden;">
          <div class="dab-bulk-bar"
               style="background:var(--color-warm-2,#a0703a);height:100%;
                      width:0%;transition:width 200ms ease-out;">
          </div>
        </div>
        <div class="dab-bulk-counter"
             style="font-size:12px;opacity:0.7;text-align:right;">
          0 / 0
        </div>
      </div>
    `,
    buttons: [
      {
        action: "cancel",
        label:  "Cancel",
        icon:   "fas fa-stop",
        callback: () => {
          // Mark abort. The orchestrator finishes the current pick
          // then exits the loop on its next iteration check.
          controller.abort();
        },
      },
    ],
  });

  await dialog.render({ force: true });

  const update = (index: number, total: number, name: string): void => {
    const root = dialog.element;
    const status  = root.querySelector<HTMLElement>(".dab-bulk-status");
    const bar     = root.querySelector<HTMLElement>(".dab-bulk-bar");
    const counter = root.querySelector<HTMLElement>(".dab-bulk-counter");
    if (status) status.textContent = `Importing ${name}…`;
    if (counter) counter.textContent = `${index + 1} / ${total}`;
    if (bar)     bar.style.width = `${Math.round(((index + 1) / total) * 100)}%`;
  };

  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    try {
      await dialog.close();
    } catch {
      // `rejectClose: true` + the orchestrator closing programmatically
      // can throw on some Foundry versions; safe to swallow — the
      // window does go away.
    }
  };

  return { update, signal: controller.signal, close };
}
