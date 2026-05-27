/**
 * Shared DialogV2 resolver + type aliases.
 *
 * Foundry v13+ exposes `foundry.applications.api.DialogV2`. We
 * pin to it for every operator-facing dialog in this module so the
 * UI layer doesn't depend on the legacy Dialog v1 API.
 *
 * Extracted from importPicker.ts (#39 — multiple bulk-import
 * dialogs now share the same resolver).
 */

export interface DialogV2Instance {
  element: HTMLElement;
  render:  (opts?: { force?: boolean }) => Promise<unknown>;
  close:   () => Promise<unknown>;
}

export interface DialogV2Button {
  action:    string;
  label:     string;
  icon?:     string;
  default?:  boolean;
  callback?: (event: unknown, button: unknown, dialog: DialogV2Instance) => void | Promise<void>;
}

export interface DialogV2Constructor {
  new (opts: {
    window:        { title: string };
    content:       string | HTMLElement;
    buttons:       DialogV2Button[];
    modal?:        boolean;
    rejectClose?:  boolean;
  }): DialogV2Instance;
}

export function resolveDialogV2(): DialogV2Constructor {
  const g = globalThis as unknown as {
    foundry?: { applications?: { api?: { DialogV2?: DialogV2Constructor } } };
  };
  const v2 = g.foundry?.applications?.api?.DialogV2;
  if (!v2) {
    throw new Error(
      "Foundry DialogV2 is not available — module loaded outside a " +
      "Foundry v13+ world?",
    );
  }
  return v2;
}
