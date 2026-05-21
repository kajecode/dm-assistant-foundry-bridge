/**
 * Unit tests for the shared dm-a Objects-Library → dnd5e Item data
 * builder (`src/translators/dnd5e/objectItem.ts`).
 *
 * Pure transform — no Foundry globals, no I/O. Tests pin:
 *
 *   - the v0.13.1 image-extension hint (Foundry v14 + dnd5e 5.3
 *     strict validator rejects extensionless URLs; the bridge
 *     appends a `#.png` fragment to satisfy validation without
 *     changing what dm-a's server sees).
 *   - the `coerceObjectItemType` allow-list fallback.
 *   - identity flag plumbing (the resolver and the standalone
 *     importer both rely on these byte-identically).
 */

import { describe, expect, it } from "vitest";

import { buildObjectItemData, coerceObjectItemType } from "../src/translators/dnd5e/objectItem.js";
import type { FoundryObjectResponse } from "../src/api/types.js";

const BASE_URL = "https://dm-a.local";

function payload(overrides: Partial<FoundryObjectResponse> = {}): FoundryObjectResponse {
  return {
    slug:           "dragonfire-dagger",
    kind:           "object",
    name:           "Dragonfire Dagger",
    display_name:   "Dragonfire Dagger",
    item_type:      "weapon",
    description_md: "A wickedly hot blade.",
    image_url:      "/api/object-generate/image/dragonfire-dagger",
    thumb_url:      "/api/object-generate/image/dragonfire-dagger/thumb",
    front_matter:   { type: "Magic Weapons" },
    audit:          { source_path: "x", modified_at: "2026-05-21T00:00:00Z" },
    ...overrides,
  };
}

describe("buildObjectItemData — img extension hint (#35 follow-up)", () => {
  it("appends `#.png` when the dm-a image URL has no file extension", () => {
    const data = buildObjectItemData(payload(), BASE_URL, {
      slug: "dragonfire-dagger", originName: "Dragonfire Dagger",
    });
    // dm-a's route is extensionless; the hint satisfies Foundry's
    // strict validator without mutating the server-side request
    // (URL fragments are browser-only).
    expect(data.img).toBe(
      "https://dm-a.local/api/object-generate/image/dragonfire-dagger#.png",
    );
  });

  it("leaves URLs that already carry a recognised image extension untouched", () => {
    for (const ext of [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif"]) {
      const url  = `/api/object-generate/image/dragonfire-dagger${ext}`;
      const data = buildObjectItemData(payload({ image_url: url }), BASE_URL, {
        slug: "x", originName: "y",
      });
      expect(data.img).toBe(`${BASE_URL}${url}`);
      expect(data.img).not.toMatch(/#\.png$/);
    }
  });

  it("ignores extensions hiding behind query strings and re-applies the hint", () => {
    // Foundry's validator parses the path component, not the query.
    // A URL like `…/image?ext=png` is still extensionless from the
    // validator's perspective, so we should still append the hint.
    const data = buildObjectItemData(
      payload({ image_url: "/api/object-generate/image/foo?ext=png" }),
      BASE_URL,
      { slug: "x", originName: "y" },
    );
    expect(data.img).toMatch(/#\.png$/);
  });

  it("treats existing fragments as part of the path and re-tests the extension", () => {
    // A pre-existing fragment shouldn't accidentally count as an
    // extension; the validator only looks at the path component.
    const data = buildObjectItemData(
      payload({ image_url: "/api/object-generate/image/foo#anchor" }),
      BASE_URL,
      { slug: "x", originName: "y" },
    );
    // No image extension in the path → hint should be appended.
    expect(data.img).toMatch(/#\.png$/);
  });

  it("falls back to identity.fallbackImg (untouched) when payload has no image_url", () => {
    const data = buildObjectItemData(payload({ image_url: null }), BASE_URL, {
      slug: "x", originName: "y", fallbackImg: "icons/weapons/dagger.webp",
    });
    // Fallback already carries a valid extension; should NOT pick up
    // a `#.png` suffix.
    expect(data.img).toBe("icons/weapons/dagger.webp");
  });

  it("yields undefined img when neither payload nor fallback set one", () => {
    const data = buildObjectItemData(payload({ image_url: null }), BASE_URL, {
      slug: "x", originName: "y",
    });
    expect(data.img).toBeUndefined();
  });
});

describe("coerceObjectItemType", () => {
  it("passes recognised dnd5e item types through unchanged", () => {
    for (const t of ["weapon", "feat", "spell", "equipment", "consumable", "tool", "loot"] as const) {
      expect(coerceObjectItemType(t)).toBe(t);
    }
  });

  it("defaults to loot for unknown types and empty inputs", () => {
    expect(coerceObjectItemType("homebrew-thing")).toBe("loot");
    expect(coerceObjectItemType(undefined)).toBe("loot");
    expect(coerceObjectItemType("")).toBe("loot");
  });

  it("normalises whitespace + case before lookup", () => {
    expect(coerceObjectItemType("  WEAPON ")).toBe("weapon");
    expect(coerceObjectItemType("Spell")).toBe("spell");
  });
});
