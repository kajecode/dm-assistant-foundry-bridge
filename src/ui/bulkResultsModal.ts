/**
 * Bulk-import results modal (#39).
 *
 * Shown AFTER the orchestrator loop returns. Renders three
 * sections — Imported / Skipped / Failed — with per-row detail.
 * Has a Copy Summary button that dumps a plain-text summary to
 * the clipboard for issue reports.
 *
 * One-way: operator dismisses the modal after reviewing. No
 * retry-failed action in v1 (would require persisting picks +
 * re-dispatching; out of scope for the first slice).
 */

import type { BulkResult } from "../import/runBulkImport.js";
import { resolveDialogV2 } from "./dialogV2.js";

export async function openBulkResultsModal(result: BulkResult): Promise<void> {
  const DialogV2 = resolveDialogV2();

  const importedSection = result.imported.length > 0
    ? section(
        `✓ Imported (${result.imported.length})`,
        result.imported.map((r) => `${r.kind} · ${r.name ?? r.slug}`),
      )
    : "";
  const skippedSection = result.skipped.length > 0
    ? section(
        `⊘ Skipped (${result.skipped.length})`,
        result.skipped.map((s) => `${s.kind} · ${s.name ?? s.slug} — ${s.reason}`),
      )
    : "";
  const failedSection = result.failed.length > 0
    ? section(
        `⚠ Failed (${result.failed.length})`,
        result.failed.map((f) => `${f.kind} · ${f.name ?? f.slug} — ${f.error}`),
      )
    : "";

  const cancelledHint = result.cancelled
    ? `<p style="margin:0 0 8px;font-style:italic;color:var(--color-warm-2,#a0703a);">
         Cancelled before all ${result.totalPicks} picks completed.
       </p>`
    : "";

  const summaryText = buildSummaryText(result);

  return new Promise<void>((resolve) => {
    const dialog = new DialogV2({
      window: { title: "Bulk Import — Results" },
      modal:  false,    // operator can browse Foundry while modal is open
      content: `
        <div style="display:flex;flex-direction:column;gap:8px;
                    max-width:560px;max-height:540px;overflow-y:auto;">
          ${cancelledHint}
          ${importedSection}
          ${skippedSection}
          ${failedSection}
          <textarea class="dab-bulk-summary" readonly
                    style="display:none;">${summaryText}</textarea>
        </div>
      `,
      buttons: [
        {
          action: "copy",
          label:  "Copy Summary",
          icon:   "fas fa-clipboard",
          callback: (_event, _button, dlg) => {
            const ta = dlg.element.querySelector<HTMLTextAreaElement>(".dab-bulk-summary");
            if (ta) {
              void copyToClipboard(ta.value);
            }
          },
        },
        {
          action:  "close",
          label:   "Close",
          icon:    "fas fa-check",
          default: true,
          callback: () => resolve(),
        },
      ],
    });

    void dialog.render({ force: true });
  });
}


function section(title: string, rows: ReadonlyArray<string>): string {
  return `
    <details open style="border:1px solid var(--color-border,#666);
                         border-radius:4px;padding:6px 10px;">
      <summary style="cursor:pointer;font-weight:600;padding:2px 0;">
        ${title}
      </summary>
      <ul style="margin:6px 0 0 18px;padding:0;
                 font-family:var(--font-mono,monospace);font-size:12px;">
        ${rows.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
      </ul>
    </details>
  `;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildSummaryText(result: BulkResult): string {
  const lines: string[] = [];
  lines.push(`DM Assistant Bulk Import — ${new Date().toISOString()}`);
  lines.push("");
  if (result.cancelled) {
    lines.push(`(Cancelled — ${result.totalPicks} total picks)`);
    lines.push("");
  }
  if (result.imported.length > 0) {
    lines.push(`✓ Imported (${result.imported.length}):`);
    result.imported.forEach((r) => lines.push(`  - ${r.kind} · ${r.name ?? r.slug}`));
    lines.push("");
  }
  if (result.skipped.length > 0) {
    lines.push(`⊘ Skipped (${result.skipped.length}):`);
    result.skipped.forEach((s) => lines.push(`  - ${s.kind} · ${s.name ?? s.slug} — ${s.reason}`));
    lines.push("");
  }
  if (result.failed.length > 0) {
    lines.push(`⚠ Failed (${result.failed.length}):`);
    result.failed.forEach((f) => lines.push(`  - ${f.kind} · ${f.name ?? f.slug} — ${f.error}`));
  }
  return lines.join("\n");
}

async function copyToClipboard(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      const ui = (globalThis as unknown as { ui?: {
        notifications?: { info?: (s: string) => void };
      } }).ui;
      ui?.notifications?.info?.("Summary copied to clipboard");
      return;
    } catch {
      // fall through to fallback
    }
  }
  const ui = (globalThis as unknown as { ui?: {
    notifications?: { warn?: (s: string) => void };
  } }).ui;
  ui?.notifications?.warn?.("Couldn't copy to clipboard — the summary is in the textarea below the Failed section.");
}
