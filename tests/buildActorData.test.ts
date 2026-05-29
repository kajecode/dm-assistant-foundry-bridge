/**
 * Pure-data tests for the NPC payload → Foundry document translator.
 *
 * No Foundry runtime — these test the shape of the actor + companion
 * journal data the orchestrator hands to `Actor.create` /
 * `JournalEntry.create`. Three representative payloads:
 *
 *   - Full: front-matter + public sections + dm sections + image
 *   - No image: portrait_url/thumb_url null
 *   - No front-matter: race / occupation absent → no lead paragraph
 *   - No dm sections: companion journal is null
 */

import { describe, expect, it } from "vitest";
import type { FoundryNpcResponse } from "../src/api/types.js";
import {
  buildImportBundle,
  MODULE_ID,
} from "../src/translators/common/buildActorData.js";

function makePayload(overrides: Partial<FoundryNpcResponse> = {}): FoundryNpcResponse {
  const base: FoundryNpcResponse = {
    slug:         "aldric-harwick",
    kind:         "npc",
    name:         "Aldric Harwick",
    display_name: "Aldric Harwick",
    portrait_url: "/api/npc-generate/image/aldric-harwick",
    thumb_url:    "/api/npc-generate/image/aldric-harwick/thumb",
    front_matter: { race: "Human", occupation: "Blacksmith" },
    sections: [
      { name: "Appearance & Mannerisms", body_md: "Soot-streaked apron." },
      { name: "Personality & Quirks",    body_md: "- Patient with apprentices\n- Sharp with merchants" },
    ],
    dm_sections: [
      { name: "Motivation & Secret", body_md: "Owes the Elder Eye Cult three salt-iron blades." },
      { name: "Plot Hooks",          body_md: "- Apprentice Mira is the cult's plant." },
    ],
    audit: {
      source_path: "data/c/documents/dm/npc_aldric-harwick.md",
      modified_at: "2026-05-09T18:42:31+00:00",
    },
  };
  return { ...base, ...overrides };
}

describe("buildImportBundle — happy path", () => {
  const payload = makePayload();
  const bundle  = buildImportBundle(payload, {
    campaignId:      "c",
    contractVersion: "0.1.0",
  });

  it("sets type=npc and copies the display name verbatim", () => {
    expect(bundle.actor.type).toBe("npc");
    expect(bundle.actor.name).toBe("Aldric Harwick");
    expect(bundle.actor.prototypeToken.name).toBe("Aldric Harwick");
  });

  it("leaves img + token texture null — orchestrator fills them post-upload", () => {
    expect(bundle.actor.img).toBeNull();
    expect(bundle.actor.prototypeToken.texture.src).toBeNull();
  });

  it("emits sensible NPC token defaults (matches v13 dnd5e dump)", () => {
    expect(bundle.actor.prototypeToken.disposition).toBe(0);
    expect(bundle.actor.prototypeToken.actorLink).toBe(false);
    expect(bundle.actor.prototypeToken.displayName).toBe(0);
    expect(bundle.actor.prototypeToken.displayBars).toBe(0);
    expect(bundle.actor.prototypeToken.bar1.attribute).toBe("attributes.hp");
  });

  it("ownership defaults to GM-only ({default: 0})", () => {
    expect(bundle.actor.ownership).toEqual({ default: 0 });
  });

  it("biography prepends a race + occupation lead paragraph", () => {
    const bio = bundle.actor.system.details.biography.value;
    expect(bio).toContain("<strong>Race:</strong> Human");
    expect(bio).toContain("<strong>Occupation:</strong> Blacksmith");
  });

  it("biography renders each public section as <h2> + rendered body", () => {
    const bio = bundle.actor.system.details.biography.value;
    expect(bio).toContain("<h2>Appearance &amp; Mannerisms</h2>");
    expect(bio).toContain("Soot-streaked apron");
    expect(bio).toContain("<h2>Personality &amp; Quirks</h2>");
    expect(bio).toContain("<li>Patient with apprentices</li>");
  });

  it("biography .public mirrors .value (sections are already public-only)", () => {
    expect(bundle.actor.system.details.biography.public).toBe(
      bundle.actor.system.details.biography.value,
    );
  });

  it("stamps drift-tracking flags on the actor", () => {
    const flags = bundle.actor.flags[MODULE_ID];
    expect(flags.slug).toBe("aldric-harwick");
    expect(flags.campaign_id).toBe("c");
    expect(flags.source_path).toBe("data/c/documents/dm/npc_aldric-harwick.md");
    expect(flags.modified_at).toBe("2026-05-09T18:42:31+00:00");
    expect(flags.api_contract_version).toBe("0.1.0");
    expect(flags.kind).toBe("npc-actor");
  });

  it("does NOT populate system.attributes/abilities when front_matter.stats is absent", () => {
    // Sanity check for the legacy path — the happy-path fixture has
    // no `stats:` block, so the actor lands biography-only. The
    // structured-fields path is exercised in the "with stats" describe
    // below.
    const sys = bundle.actor.system as Record<string, unknown>;
    expect(sys.attributes).toBeUndefined();
    expect(sys.abilities).toBeUndefined();
  });

  it("builds a companion DM-notes journal with one page per dm_section", () => {
    expect(bundle.journal).not.toBeNull();
    expect(bundle.journal!.name).toBe("Aldric Harwick — DM Notes");
    expect(bundle.journal!.pages).toHaveLength(2);
    expect(bundle.journal!.pages[0]!.name).toBe("Motivation & Secret");
    expect(bundle.journal!.pages[0]!.type).toBe("text");
    expect(bundle.journal!.pages[0]!.text.format).toBe(1);
    expect(bundle.journal!.pages[0]!.text.content).toContain("salt-iron blades");
    expect(bundle.journal!.pages[1]!.name).toBe("Plot Hooks");
    expect(bundle.journal!.pages[1]!.text.content).toContain("<li>");
  });

  it("stamps drift-tracking flags on the journal with kind=npc-dm-notes", () => {
    const flags = bundle.journal!.flags[MODULE_ID];
    expect(flags.slug).toBe("aldric-harwick");
    expect(flags.kind).toBe("npc-dm-notes");
    // Same campaign_id / source_path as the actor — links the pair.
    expect(flags.campaign_id).toBe(bundle.actor.flags[MODULE_ID].campaign_id);
    expect(flags.source_path).toBe(bundle.actor.flags[MODULE_ID].source_path);
  });

  it("bundle surfaces slug, campaignId, contractVersion for orchestrator use", () => {
    expect(bundle.slug).toBe("aldric-harwick");
    expect(bundle.campaignId).toBe("c");
    expect(bundle.contractVersion).toBe("0.1.0");
  });
});

describe("buildImportBundle — variants", () => {
  it("skips the lead paragraph when neither race nor occupation are present", () => {
    const payload = makePayload({ front_matter: {} });
    const bundle  = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.actor.system.details.biography.value).not.toContain("<strong>Race:</strong>");
    expect(bundle.actor.system.details.biography.value).not.toContain("<strong>Occupation:</strong>");
  });

  it("renders just race when occupation is absent", () => {
    const payload = makePayload({ front_matter: { race: "Halfling" } });
    const bio = buildImportBundle(payload, { campaignId: "c" }).actor.system.details.biography.value;
    expect(bio).toContain("<strong>Race:</strong> Halfling");
    expect(bio).not.toContain("<strong>Occupation:</strong>");
    // No trailing separator dot.
    expect(bio).not.toContain(" · </p>");
  });

  it("returns journal=null when there are no dm_sections", () => {
    const payload = makePayload({ dm_sections: [] });
    const bundle  = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.journal).toBeNull();
  });

  it("falls back to slug when name + display_name are empty", () => {
    const payload = makePayload({ name: "", display_name: "" });
    const bundle  = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.actor.name).toBe("aldric-harwick");
    expect(bundle.actor.prototypeToken.name).toBe("aldric-harwick");
  });

  it("merges dnd5e stat-block fields when front_matter.stats is present (#10)", () => {
    const payload = makePayload({
      front_matter: {
        race: "Human",
        occupation: "Blacksmith",
        stats: {
          ruleset:    "dnd5e",
          ac:         14,
          hp:         30,
          cr:         "1",
          size:       "med",
          alignment:  "lawful good",
          type:       { value: "humanoid", subtype: "(human)" },
          abilities:  { str: 14, dex: 10, con: 13, int: 11, wis: 10, cha: 12 },
          speed:      { walk: 30, units: "ft" },
          languages:  ["Common", "Dwarvish"],
          damage_immunities: [],
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    const sys = bundle.actor.system as Record<string, unknown>;

    // Biography still there.
    const details = sys.details as Record<string, unknown>;
    const bio = details.biography as { value: string };
    expect(bio.value).toContain("<h2>Appearance &amp; Mannerisms</h2>");

    // dnd5e structured fields populated.
    const attrs = sys.attributes as Record<string, unknown>;
    const ac    = attrs.ac as Record<string, unknown>;
    expect(ac.flat).toBe(14);
    expect(ac.calc).toBe("flat");

    const abilities = sys.abilities as Record<string, { value: number }>;
    expect(abilities.str!.value).toBe(14);
    expect(abilities.cha!.value).toBe(12);

    const traits = sys.traits as Record<string, unknown>;
    expect(traits.size).toBe("med");
    expect((traits.languages as { value: string[] }).value).toEqual(["common", "dwarvish"]);

    expect(details.cr).toBe(1);
    expect(details.alignment).toBe("lawful good");
  });

  it("biography-only when stats.ruleset is unsupported (#10)", () => {
    // Unknown ruleset (e.g. pf2e in v1) → log a warning + fall back
    // to the biography-only system block. Biography still populates.
    const payload = makePayload({
      front_matter: {
        stats: { ruleset: "pf2e", ac: 14, hp: 30 },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    const sys = bundle.actor.system as Record<string, unknown>;
    expect(sys.attributes).toBeUndefined();
    expect(sys.abilities).toBeUndefined();
    // Biography intact.
    const details = sys.details as Record<string, unknown>;
    const bio = details.biography as { value: string };
    expect(bio.value).toBeTruthy();
  });

  it("biography-only when front_matter.stats is missing (legacy markdown)", () => {
    // Pre-#466 markdown without a `stats:` block. Tested implicitly
    // by the happy-path test above; pinned here so the legacy path
    // can't regress.
    const payload = makePayload({ front_matter: { race: "Human" } });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    const sys = bundle.actor.system as Record<string, unknown>;
    expect(sys.attributes).toBeUndefined();
  });

  it("escapes HTML special chars in race/occupation front-matter (defence-in-depth)", () => {
    const payload = makePayload({
      front_matter: { race: "Human <script>alert(1)</script>", occupation: "Smith" },
    });
    const bio = buildImportBundle(payload, { campaignId: "c" }).actor.system.details.biography.value;
    expect(bio).not.toContain("<script>");
    expect(bio).toContain("&lt;script&gt;");
  });

  it("preserves section order from the response — no implicit reordering", () => {
    const payload = makePayload({
      sections: [
        { name: "Voice & Speech Pattern",   body_md: "Low rasp." },
        { name: "Appearance & Mannerisms",  body_md: "Soot-streaked." },
        { name: "Name & Identity",          body_md: "Aldric." },
      ],
    });
    const bio = buildImportBundle(payload, { campaignId: "c" }).actor.system.details.biography.value;
    const voiceIdx = bio.indexOf("Voice");
    const appIdx   = bio.indexOf("Appearance");
    const nameIdx  = bio.indexOf("Name &amp; Identity");
    expect(voiceIdx).toBeGreaterThan(0);
    expect(appIdx).toBeGreaterThan(voiceIdx);
    expect(nameIdx).toBeGreaterThan(appIdx);
  });
});


describe("buildImportBundle — embedded items (bridge#20)", () => {
  it("returns empty items array when payload lacks front_matter.actions", () => {
    const bundle = buildImportBundle(makePayload(), { campaignId: "c" });
    expect(bundle.items).toEqual([]);
  });

  it("returns empty items array when actions.items is empty", () => {
    const payload = makePayload({
      front_matter: { actions: { ruleset: "dnd5e", items: [] } },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.items).toEqual([]);
  });

  it("translates dnd5e actions into embedded Item documents", () => {
    const payload = makePayload({
      front_matter: {
        actions: {
          ruleset: "dnd5e",
          items: [
            { name: "Slam", type: "weapon",
              damage: { formula: "3d6+6", types: ["bludgeoning"] },
              attack: { to_hit: 9, range: { value: 10, units: "ft" } },
              activation: { type: "action", cost: 1 } },
            { name: "Pack Tactics", type: "feat" },
          ],
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.items).toHaveLength(2);
    // Weapon + feat both get decorated with actor name.
    expect(bundle.items[0]!.name).toBe("Slam (Aldric Harwick)");
    expect(bundle.items[1]!.name).toBe("Pack Tactics (Aldric Harwick)");
    // Source flag stamped for drop-and-replace.
    expect(bundle.items[0]!.flags[MODULE_ID].source).toBe("dm-assistant");
  });

  it("skips items translation for an unsupported ruleset", () => {
    // dnd5e + pf2e are both supported in v0.x — use a ruleset name
    // that won't be added: original Pathfinder ("pf1e") is the
    // canonical "out of scope" choice per the bridge roadmap.
    const payload = makePayload({
      front_matter: {
        actions: {
          ruleset: "pf1e",
          items: [{ name: "Strike", type: "weapon" }],
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.items).toEqual([]);
    // Actor + biography still come through — items skip is non-fatal.
    expect(bundle.actor.name).toBe("Aldric Harwick");
    expect(bundle.ruleset).toBe("unknown");
  });

  it("preserves the actor build when actions field is malformed", () => {
    // Bad shape — items is a string instead of an array.
    const payload = makePayload({
      front_matter: {
        actions: { ruleset: "dnd5e", items: "not-an-array" },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.items).toEqual([]);
    expect(bundle.actor.name).toBe("Aldric Harwick");
  });
});


// ─── bridge#48: ruleset dispatch ───────────────────────────────────────────


describe("buildImportBundle — ruleset dispatch (bridge#48)", () => {
  it("dnd5e stats sidecar produces dnd5e-shaped system + bundle.ruleset=dnd5e", () => {
    const payload = makePayload({
      front_matter: {
        stats: {
          ruleset: "dnd5e",
          ac: 14, hp: 22, cr: "1/4",
          size: "med",
          type: { value: "humanoid" },
          abilities: { str: 10, dex: 12, con: 10, int: 10, wis: 12, cha: 10 },
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.ruleset).toBe("dnd5e");
    // Dnd5e-shaped system carries .abilities.str.value (a score)
    expect((bundle.actor.system as unknown as { abilities: { str: { value: number } } })
      .abilities.str.value).toBe(10);
  });

  it("pf2e stats sidecar produces pf2e-shaped system + bundle.ruleset=pf2e", () => {
    const payload = makePayload({
      front_matter: {
        stats: {
          ruleset:    "pf2e",
          level:      5,
          ac:         18,
          hp:         60,
          saves:      { fort: 8, ref: 6, will: 9 },
          perception: { mod: 9 },
          ability_mods: { str: 2, dex: 1, con: 2, int: 0, wis: 3, cha: 1 },
          creature_type: "Humanoid",
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.ruleset).toBe("pf2e");
    // Pf2e-shaped system carries .abilities.str.mod (a modifier)
    const sys = bundle.actor.system as unknown as {
      abilities: { str: { mod: number } };
      details:   { level: { value: number } };
      saves:     { fortitude: { value: number } };
    };
    expect(sys.abilities.str.mod)        .toBe(2);
    expect(sys.details.level.value)      .toBe(5);
    expect(sys.saves.fortitude.value)    .toBe(8);
  });

  it("pf2e actions sidecar produces pf2e item entries", () => {
    const payload = makePayload({
      front_matter: {
        stats: {
          ruleset: "pf2e",
          level: 5, ac: 18, hp: 60,
          saves: { fort: 8, ref: 6, will: 9 },
          perception: { mod: 9 },
          ability_mods: { str: 2, dex: 1, con: 2, int: 0, wis: 3, cha: 1 },
        },
        actions: {
          ruleset: "pf2e",
          items: [
            { name: "longsword", type: "strike", action_cost: "1",
              attack_mod: 12, damage: { formula: "1d8+4", types: ["slashing"] },
              range: { value: 0, units: "feet" } },
            { name: "Counterspell", type: "reaction", action_cost: "reaction",
              trigger: "A creature casts a spell." },
          ],
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    // Strike contributes 2 items (melee + paired weapon);
    // reaction adds 1 → 3 total
    expect(bundle.items).toHaveLength(3);
    expect(bundle.items[0]!.type).toBe("melee");    // strike → PF2e melee Item
    expect(bundle.items[1]!.type).toBe("weapon");   // strike pair → inventory weapon
    expect(bundle.items[2]!.type).toBe("action");   // reaction → Foundry action
  });

  it("converts PF2e stats.items[] strings into equipment Items", () => {
    const payload = makePayload({
      front_matter: {
        stats: {
          ruleset: "pf2e",
          level: 5, ac: 18, hp: 60,
          saves: { fort: 8, ref: 6, will: 9 },
          perception: { mod: 9 },
          ability_mods: { str: 2, dex: 1, con: 2, int: 0, wis: 3, cha: 1 },
          items: ["staff of evocation", "spellbook", "healing potion"],
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    // Each non-empty string becomes one equipment Item
    const equipment = bundle.items.filter((it) => it.type === "equipment");
    expect(equipment).toHaveLength(3);
    expect(equipment.map((it) => it.name)).toEqual([
      "staff of evocation",
      "spellbook",
      "healing potion",
    ]);
  });

  it("dnd5e stats sidecar does NOT trigger carried-items pass", () => {
    // The dnd5e StatsBlock schema has no `items: string[]` field;
    // gear lives in the actions sidecar. The carried-items pass
    // must not fire for non-pf2e rulesets.
    const payload = makePayload({
      front_matter: {
        stats: {
          ruleset: "dnd5e",
          ac: 14, hp: 22, cr: "1/4", size: "med",
          type: { value: "humanoid" },
          abilities: { str: 10, dex: 12, con: 10, int: 10, wis: 12, cha: 10 },
          items: ["should-not-appear"],   // ignored because non-pf2e
        },
      },
    });
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    const equipment = bundle.items.filter((it) => it.type === "equipment");
    expect(equipment).toEqual([]);
  });

  it("missing stats sidecar yields bundle.ruleset=unknown + biography-only", () => {
    const payload = makePayload({});   // no stats at all
    const bundle = buildImportBundle(payload, { campaignId: "c" });
    expect(bundle.ruleset).toBe("unknown");
    // System has only the biography slot
    expect((bundle.actor.system as { details: { biography: unknown } })
      .details.biography).toBeDefined();
  });
});
