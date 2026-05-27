/**
 * Targets the picker's DOM-extraction helpers + multi-select wiring.
 *
 * Pre-#39: a single radio group, `pickedSlug` / `pickedActor` returned
 * one selection. Post-#39: a checkbox group, `pickedActors` returns
 * an array. The legacy helpers are retained as deprecated wrappers
 * for backwards-compat with old callers.
 *
 * The dialog plumbing itself (Dialog construction, ui.notifications,
 * etc.) is not unit-testable without a Foundry harness — manual
 * smoke gates that.
 */

import { describe, expect, it, beforeEach } from "vitest";
import { _internalForTests } from "../src/ui/importPicker.js";

const {
  unwrapHtml, pickedSlug, pickedActor, pickedActors,
  buildBody, wireKindToggle, wireMultiSelect, KINDS,
} = _internalForTests;

function buildPickerDom(): HTMLElement {
  // Mirrors the post-#39 picker DOM: checkbox group (not radio) under
  // the unified `name="dab-actor-pick"`. Each row carries `data-name`
  // so `pickedActors` can return a display name for the orchestrator's
  // progress + results messages.
  const root = document.createElement("div");
  root.innerHTML = `
    <input type="search" class="dab-actor-filter" />
    <div class="dab-list-container" data-active-kind="npc">
      <ol class="dab-actor-list" data-kind="npc">
        <li class="dab-actor-row" data-kind="npc" data-slug="alpha" data-name="Alpha">
          <label><input type="checkbox" name="dab-actor-pick" value="npc:alpha" /><span class="dab-actor-name">Alpha</span></label>
        </li>
        <li class="dab-actor-row" data-kind="npc" data-slug="bravo" data-name="Bravo">
          <label><input type="checkbox" name="dab-actor-pick" value="npc:bravo" /><span class="dab-actor-name">Bravo</span></label>
        </li>
      </ol>
      <ol class="dab-actor-list" data-kind="creature">
        <li class="dab-actor-row" data-kind="creature" data-slug="ash-wraith" data-name="Ash-Wraith">
          <label><input type="checkbox" name="dab-actor-pick" value="creature:ash-wraith" /><span class="dab-actor-name">Ash-Wraith</span></label>
        </li>
      </ol>
    </div>
    <button type="button" class="dab-select-all">Select all (visible)</button>
    <button type="button" class="dab-select-none">Clear selection</button>
    <span class="dab-selection-count">0 selected</span>
  `;
  document.body.appendChild(root);
  return root;
}

/**
 * Build a minimal jQuery-like object: `{0: HTMLElement}`. This is what
 * Foundry v1 Dialogs pass into render/callback handlers. The picker
 * unwraps via `html[0]` to get the real DOM.
 */
function asJQueryWrapper(el: HTMLElement): unknown {
  return { 0: el, length: 1 };
}

describe("importPicker — DOM unwrapping", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("unwrapHtml returns the element verbatim when given a raw HTMLElement", () => {
    const el = buildPickerDom();
    expect(unwrapHtml(el)).toBe(el);
  });

  it("unwrapHtml extracts the underlying element from a jQuery-style wrapper", () => {
    const el = buildPickerDom();
    const wrapper = asJQueryWrapper(el);
    expect(unwrapHtml(wrapper)).toBe(el);
  });

  it("unwrapHtml returns null for null / undefined / non-DOM values", () => {
    expect(unwrapHtml(null)).toBeNull();
    expect(unwrapHtml(undefined)).toBeNull();
    expect(unwrapHtml("string")).toBeNull();
    expect(unwrapHtml(42)).toBeNull();
    expect(unwrapHtml({})).toBeNull();
  });
});

describe("importPicker — pickedSlug (back-compat shim)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("returns null when no row is checked", () => {
    const el = buildPickerDom();
    expect(pickedSlug(el)).toBeNull();
  });

  it("returns the first checked row's slug when the input is a raw HTMLElement", () => {
    const el = buildPickerDom();
    const cb = el.querySelector<HTMLInputElement>('input[value="npc:bravo"]');
    cb!.checked = true;
    expect(pickedSlug(el)).toBe("bravo");
  });

  it("returns the first checked row's slug when the input is a jQuery-style wrapper", () => {
    // This is the case that broke v0.1.0 smoke: Foundry v1 Dialogs
    // pass `{0: HTMLElement}` and a naive `html.querySelector` call
    // returned undefined → "select an NPC first" warning.
    const el = buildPickerDom();
    const cb = el.querySelector<HTMLInputElement>('input[value="npc:alpha"]');
    cb!.checked = true;
    expect(pickedSlug(asJQueryWrapper(el))).toBe("alpha");
  });
});

describe("importPicker — pickedActor (back-compat, #505)", () => {
  // The full kind set, mirroring the production scopes' union.
  const ALL = ["npc", "creature", "shop", "location", "object"] as const;

  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("returns null when no row is checked", () => {
    const el = buildPickerDom();
    expect(pickedActor(el, ALL)).toBeNull();
  });

  it("returns {kind, slug} for an NPC selection", () => {
    const el = buildPickerDom();
    el.querySelector<HTMLInputElement>('input[value="npc:bravo"]')!.checked = true;
    expect(pickedActor(el, ALL)).toEqual({ kind: "npc", slug: "bravo" });
  });

  it("returns the FIRST checked entry when multiple boxes are ticked (deprecated shim semantics)", () => {
    // #39 — `pickedActor` is now a thin wrapper around `pickedActors`
    // for the rare caller still operating on a single-pick assumption.
    // Multi-select callers should switch to `pickedActors` directly.
    const el = buildPickerDom();
    el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!.checked = true;
    el.querySelector<HTMLInputElement>('input[value="npc:bravo"]')!.checked = true;
    expect(pickedActor(el, ALL)).toEqual({ kind: "npc", slug: "alpha" });
  });

  it("rejects a pick outside the active scope", () => {
    // #505: a stale/out-of-scope value (e.g. a creature row in a
    // Journal-scoped picker) must not dispatch. Here the DOM has an
    // npc row checked but the scope is Journal-only.
    const el = buildPickerDom();
    el.querySelector<HTMLInputElement>('input[value="npc:bravo"]')!.checked = true;
    expect(pickedActor(el, ["shop", "location"])).toBeNull();
  });

  it("accepts an object pick when object is in scope", () => {
    const el = buildPickerDom();
    const cb = document.createElement("input");
    cb.type    = "checkbox";
    cb.name    = "dab-actor-pick";
    cb.value   = "object:thorncall-blade";
    cb.checked = true;
    el.appendChild(cb);
    expect(pickedActor(el, ["object"])).toEqual({ kind: "object", slug: "thorncall-blade" });
  });

  it("rejects malformed values (kind not known)", () => {
    const el = buildPickerDom();
    const malformed = document.createElement("input");
    malformed.type    = "checkbox";
    malformed.name    = "dab-actor-pick";
    malformed.value   = "pc:wizard";
    malformed.checked = true;
    el.appendChild(malformed);
    expect(pickedActor(el, ALL)).toBeNull();
  });
});

describe("importPicker — pickedActors (multi-select, #39)", () => {
  const ALL = ["npc", "creature", "shop", "location", "object"] as const;

  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("returns an empty array when no row is checked", () => {
    const el = buildPickerDom();
    expect(pickedActors(el, ALL)).toEqual([]);
  });

  it("returns every checked row in document order across multiple kinds", () => {
    const el = buildPickerDom();
    el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!.checked            = true;
    el.querySelector<HTMLInputElement>('input[value="npc:bravo"]')!.checked            = true;
    el.querySelector<HTMLInputElement>('input[value="creature:ash-wraith"]')!.checked  = true;

    expect(pickedActors(el, ALL)).toEqual([
      { kind: "npc",      slug: "alpha",      name: "Alpha" },
      { kind: "npc",      slug: "bravo",      name: "Bravo" },
      { kind: "creature", slug: "ash-wraith", name: "Ash-Wraith" },
    ]);
  });

  it("threads each row's `data-name` through to the BulkPick entry", () => {
    // The orchestrator uses `pick.name` for the progress dialog status
    // line + the results modal rows. Smoke regression check: the row's
    // data-name must survive `pickedActors`.
    const el = buildPickerDom();
    el.querySelector<HTMLElement>('[data-slug="alpha"]')!.dataset.name = "Aldric Harwick";
    el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!.checked = true;
    expect(pickedActors(el, ALL)).toEqual([
      { kind: "npc", slug: "alpha", name: "Aldric Harwick" },
    ]);
  });

  it("falls back to slug when `data-name` is missing", () => {
    // Defence-in-depth: hand-authored DOM (or older Foundry tests)
    // might omit data-name. The pick still gets a usable name.
    const el = buildPickerDom();
    el.querySelector<HTMLElement>('[data-slug="alpha"]')!.removeAttribute("data-name");
    el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!.checked = true;
    expect(pickedActors(el, ALL)[0]).toMatchObject({ name: "alpha" });
  });

  it("filters out picks whose kind is outside the active scope", () => {
    // npc row checked, but scope is Journal-only → drop it. This is
    // the same defence as `pickedActor` had pre-#39, lifted to the
    // multi-pick contract.
    const el = buildPickerDom();
    el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!.checked = true;
    el.querySelector<HTMLInputElement>('input[value="creature:ash-wraith"]')!.checked = true;
    expect(pickedActors(el, ["shop", "location"])).toEqual([]);
  });

  it("returns an empty array for a jQuery-style wrapper with nothing checked", () => {
    const el = buildPickerDom();
    expect(pickedActors(asJQueryWrapper(el), ALL)).toEqual([]);
  });

  it("works through a jQuery-style wrapper when boxes are ticked", () => {
    const el = buildPickerDom();
    el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!.checked = true;
    expect(pickedActors(asJQueryWrapper(el), ALL)).toEqual([
      { kind: "npc", slug: "alpha", name: "Alpha" },
    ]);
  });
});

describe("importPicker — multi-select wiring (#39)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("updates the selection count live as boxes are ticked + unticked", () => {
    const el = buildPickerDom();
    wireMultiSelect(el, ["npc", "creature"]);

    const counter = el.querySelector<HTMLElement>(".dab-selection-count");
    expect(counter!.textContent).toBe("0 selected");

    const alpha = el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!;
    alpha.checked = true;
    alpha.dispatchEvent(new Event("change"));
    expect(counter!.textContent).toBe("1 selected");

    const bravo = el.querySelector<HTMLInputElement>('input[value="npc:bravo"]')!;
    bravo.checked = true;
    bravo.dispatchEvent(new Event("change"));
    expect(counter!.textContent).toBe("2 selected");

    alpha.checked = false;
    alpha.dispatchEvent(new Event("change"));
    expect(counter!.textContent).toBe("1 selected");
  });

  it("Select-all ticks every visible row in the active kind list", () => {
    const el = buildPickerDom();
    wireKindToggle(el,    ["npc", "creature"]);   // hides creature list
    wireMultiSelect(el,   ["npc", "creature"]);

    el.querySelector<HTMLElement>(".dab-select-all")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));

    const alpha = el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!;
    const bravo = el.querySelector<HTMLInputElement>('input[value="npc:bravo"]')!;
    const ash   = el.querySelector<HTMLInputElement>('input[value="creature:ash-wraith"]')!;

    // npc list is the active kind → those rows get checked.
    expect(alpha.checked).toBe(true);
    expect(bravo.checked).toBe(true);
    // Creature list is hidden by kind-toggle → its rows are NOT auto-checked.
    expect(ash.checked).toBe(false);

    expect(el.querySelector(".dab-selection-count")!.textContent).toBe("2 selected");
  });

  it("Select-all skips rows hidden by the search filter", () => {
    const el = buildPickerDom();
    wireMultiSelect(el, ["npc", "creature"]);

    // Simulate the search filter hiding "bravo".
    el.querySelector<HTMLElement>('[data-slug="bravo"]')!.style.display = "none";

    el.querySelector<HTMLElement>(".dab-select-all")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));

    const alpha = el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!;
    const bravo = el.querySelector<HTMLInputElement>('input[value="npc:bravo"]')!;
    expect(alpha.checked).toBe(true);
    expect(bravo.checked).toBe(false);   // filtered out → not selected
  });

  it("Clear-selection unticks every checked row regardless of kind / visibility", () => {
    const el = buildPickerDom();
    wireMultiSelect(el, ["npc", "creature"]);

    el.querySelector<HTMLInputElement>('input[value="npc:alpha"]')!.checked = true;
    el.querySelector<HTMLInputElement>('input[value="creature:ash-wraith"]')!.checked = true;

    el.querySelector<HTMLElement>(".dab-select-none")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(el.querySelectorAll('input[name="dab-actor-pick"]:checked').length).toBe(0);
    expect(el.querySelector(".dab-selection-count")!.textContent).toBe("0 selected");
  });
});

describe("importPicker — scoped body (#505)", () => {
  it("renders only the scoped kinds' toggles + lists", () => {
    const rows = new Map<string, Array<{ slug: string; name: string; modified_at: string }>>([
      ["object", [{ slug: "thorncall-blade", name: "Thorncall Blade", modified_at: "t" }]],
    ]);
    const html = buildBody(["object"] as never, rows as never);
    expect(html).toContain('value="object"');
    expect(html).toContain("Thorncall Blade");
    // No Actor/Journal kinds leak into an Items-scoped picker.
    expect(html).not.toContain('value="npc"');
    expect(html).not.toContain('value="shop"');
    expect(html).not.toContain('value="location"');
    expect(html).not.toContain('value="creature"');
  });

  it("renders rows as checkboxes (not radios) — #39 multi-select contract", () => {
    const rows = new Map([
      ["npc", [{ slug: "alpha", name: "Alpha", modified_at: "t" }]],
    ]);
    const html = buildBody(["npc"] as never, rows as never);
    expect(html).toContain('type="checkbox" name="dab-actor-pick"');
    // The kind toggle is still a radio (one active list at a time).
    expect(html).toContain('type="radio" name="dab-kind"');
  });

  it("emits the data-name attribute on each row for orchestrator progress", () => {
    const rows = new Map([
      ["npc", [{ slug: "alpha", name: "Aldric Harwick", modified_at: "t" }]],
    ]);
    const html = buildBody(["npc"] as never, rows as never);
    expect(html).toContain('data-name="Aldric Harwick"');
  });

  it("renders the select-all / clear / count footer", () => {
    const html = buildBody(["npc"] as never, new Map() as never);
    expect(html).toContain("dab-select-all");
    expect(html).toContain("dab-select-none");
    expect(html).toContain("dab-selection-count");
    expect(html).toContain("0 selected");
  });

  it("first scoped kind is the default-checked toggle + active list", () => {
    const html = buildBody(
      ["shop", "location"] as never,
      new Map() as never,
    );
    // First toggle (shop) checked; container active-kind = shop.
    expect(html).toMatch(/value="shop"[^>]*checked/);
    expect(html).not.toMatch(/value="location"[^>]*checked/);
    expect(html).toContain('data-active-kind="shop"');
  });

  it("KINDS covers every PickerKind with a label + empty message", () => {
    for (const k of ["npc", "creature", "shop", "location", "object", "faction", "lore"] as const) {
      expect(KINDS[k].label).toBeTruthy();
      expect(KINDS[k].empty).toContain("dm-assistant");
    }
  });

  it("Journal scope includes faction (#506) + lore (#507) alongside shop + location", () => {
    const html = buildBody(
      ["shop", "location", "faction", "lore"] as never,
      new Map() as never,
    );
    expect(html).toContain('value="shop"');
    expect(html).toContain('value="location"');
    expect(html).toContain('value="faction"');
    expect(html).toContain('value="lore"');
    // First scoped kind (shop) is the default-checked toggle.
    expect(html).toMatch(/value="shop"[^>]*checked/);
    expect(html).not.toMatch(/value="lore"[^>]*checked/);
  });
});
