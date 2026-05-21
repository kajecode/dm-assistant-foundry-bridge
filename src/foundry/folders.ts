/**
 * Foundry folder management for kind-aware import placement.
 *
 * The bridge groups imported documents into per-kind sub-folders
 * under a user-configurable prefix (see `SETTING.folderPrefix`):
 *
 *   <prefix> — NPCs               (Actor folder)
 *   <prefix> — Creatures          (Actor folder)
 *   <prefix> — NPC DM Notes       (JournalEntry folder)
 *   <prefix> — Creature DM Notes  (JournalEntry folder)
 *   <prefix> — Shops              (JournalEntry folder; S6-bridge)
 *   <prefix> — Locations          (JournalEntry folder; S7-bridge)
 *   <prefix> — Factions           (JournalEntry folder; future)
 *
 * Items get a taxonomy-driven sub-tree under `<prefix> — Items`
 * (#35): Weapons, Armor & Shields, Potions, Spells, etc. The leaf
 * folder is picked from the dm-a Object Taxonomy `type:` value (or
 * the dnd5e item-type bucket when no richer taxonomy is set).
 *
 * Find-or-create is idempotent — calling resolve*FolderId twice
 * with the same args returns the same folder ID on the second call
 * (no duplicate created). Lookup happens on every import, not at
 * module init, so operators who never import don't get a folder
 * tree polluted with empty placeholders.
 *
 * Foundry's `Folder` document is per-document-type — Actor folders
 * and JournalEntry folders are distinct sidebar trees, even when
 * they share a name. The `type` field on `Folder.create()` controls
 * which sidebar gets the folder.
 *
 * History: replaces the pre-v0.3.1 `actorFolder` + `journalFolder`
 * settings (bridge#24). Those were free-text inputs that the bridge
 * never actually consulted — dead UI. Operators can still rename
 * the auto-created folders in Foundry after the fact if they want
 * a different layout.
 */

import type { ActorKind } from "../api/types.js";
import { SETTING } from "../settings/keys.js";
import { getSetting } from "../settings/register.js";
import { log } from "../lib/log.js";

/**
 * Minimal contract over Foundry's `Folder` document. Only the bits
 * we touch — name, type, id. Other Folder methods (depth, children,
 * sorting) aren't used here.
 */
interface FoundryFolderLike {
  id:     string;
  name:   string;
  type:   string;
  /** Parent reference. Shapes seen in the wild:
   *
   *   - Foundry v12+ runtime instance: `folder` resolves through a
   *     getter to the parent `Folder` document object (or `null`).
   *   - Raw / serialised source data: a string ID (or `null`).
   *   - Some legacy contexts exposed it as `parent` instead.
   *
   *  `parentIdOf` below normalises all three. */
  folder?: string | { id?: string } | null;
  parent?: string | { id?: string } | null;
}

interface FoundryFolderClass {
  create: (
    data: { name: string; type: string; folder?: string | null },
  ) => Promise<FoundryFolderLike | null>;
}

declare const Folder: FoundryFolderClass;

declare const game: {
  folders: {
    find: (predicate: (f: FoundryFolderLike) => boolean) => FoundryFolderLike | undefined;
  };
};

/** Read the parent ID off whichever shape Foundry's Folder document
 *  exposes. Foundry v12+ runtime instances return the *resolved
 *  Folder document* through the `folder` getter (an object with an
 *  `id`), not the bare string the source data stores — the v0.13.0
 *  helper was missing that branch and treated every runtime folder
 *  as a root-level one, which let `findOrCreateFolder` duplicate
 *  sub-folders on every import. Returns `null` for actual roots. */
function parentIdOf(f: FoundryFolderLike): string | null {
  const fld = f.folder;
  if (typeof fld === "string") return fld;
  if (fld && typeof fld === "object" && typeof (fld as { id?: unknown }).id === "string") {
    return (fld as { id: string }).id;
  }
  const par = f.parent;
  if (typeof par === "string") return par;
  if (par && typeof par === "object" && typeof (par as { id?: unknown }).id === "string") {
    return (par as { id: string }).id;
  }
  return null;
}

/** Document types that Foundry exposes a folder sidebar for. Only
 *  the three the bridge cares about today. */
export type FolderDocType = "Actor" | "JournalEntry" | "Item";

/** Role of the imported document — distinguishes between the main
 *  actor / journal and its companion DM-notes journal so the folder
 *  picker routes them to sibling folders rather than mixing them. */
export type FolderRole = "actor" | "dm-notes";

const DEFAULT_PREFIX = "DM Assistant";

/** Per-(kind, role) label slug used after the prefix separator.
 *  Keep this dict the single source of truth — adding a new kind
 *  means one entry here plus the consumer in importActor (or
 *  wherever the new orchestrator lives). */
const KIND_TO_LABEL: Record<string, string> = {
  "npc:actor":         "NPCs",
  "creature:actor":    "Creatures",
  "npc:dm-notes":      "NPC DM Notes",
  "creature:dm-notes": "Creature DM Notes",
  // Forward-compat — kinds added in v0.4.x onward:
  "shop:journal":      "Shops",
  "location:journal":  "Locations",
  "faction:journal":   "Factions",
  "lore:journal":      "Lore",
};

/** Resolve the configured folder prefix. Empty / whitespace-only
 *  values fall back to the default so a freshly-cleared input
 *  doesn't produce folder names like " — NPCs". */
function getPrefix(): string {
  const setting = getSetting<string>(SETTING.folderPrefix);
  return setting && setting.length > 0 ? setting : DEFAULT_PREFIX;
}

/**
 * Compose the Foundry folder name for a given (kind, role) pair.
 * Exported for tests + for callers that want to render the name in
 * a UI (e.g. a "where will this land?" hint in the import picker).
 */
export function folderNameFor(entityKind: string, role: FolderRole | "journal"): string {
  const prefix = getPrefix();
  const label  = KIND_TO_LABEL[`${entityKind}:${role}`];
  if (label === undefined) {
    log.warn(
      `folderNameFor: unknown (kind=${entityKind}, role=${role}); falling back to "Other"`,
    );
    return `${prefix} — Other`;
  }
  return `${prefix} — ${label}`;
}

/**
 * Find an existing folder by (name, type, parent), or create it.
 * Returns the folder's ID — the value Foundry's
 * `Actor.create({ folder })` / `JournalEntry.create({ folder })` /
 * `Item.create({ folder })` expect.
 *
 * `parent` defaults to `null` (root-level sidebar folder). Pass a
 * parent folder ID to create / find a nested sub-folder (#35 — the
 * `<prefix> — Items` sub-tree). Match is keyed on the (name, type,
 * parent) triple so a sub-folder named "Weapons" under "DM Assistant
 * — Items" doesn't collide with a top-level "Weapons" folder created
 * by hand or by another module.
 *
 * Throws if `Folder.create` returns null (rare; usually an
 * orchestrator-side problem we want to surface, not swallow).
 */
export async function findOrCreateFolder(
  name:    string,
  type:    FolderDocType,
  parent:  string | null = null,
): Promise<string> {
  const existing = game.folders.find(
    (f) => f.name === name && f.type === type && parentIdOf(f) === parent,
  );
  if (existing) return existing.id;
  const created = await Folder.create({ name, type, folder: parent });
  if (!created) {
    throw new Error(`Folder.create returned null for "${name}" (${type})`);
  }
  log.info(
    "created Foundry folder",
    `"${name}"`, `(${type})`,
    parent ? `under ${parent}` : "(root)",
  );
  return created.id;
}

/**
 * Resolve the Actor-folder ID for a given dm-assistant entity kind.
 * Used by `importActor` to place imported actors. Both NPCs and
 * Creatures are Foundry Actor documents (dnd5e uses the same
 * Actor type for monsters as for NPCs).
 */
export async function resolveActorFolderId(entityKind: ActorKind): Promise<string> {
  return findOrCreateFolder(folderNameFor(entityKind, "actor"), "Actor");
}

/**
 * Resolve the JournalEntry-folder ID for a given dm-assistant
 * entity kind's companion DM-notes journal. Sibling-folder design
 * (rather than co-located with the actor) keeps the actor folders
 * clean — the DM browses them to drag tokens to a scene; not the
 * place for prose notes.
 */
export async function resolveDmNotesFolderId(entityKind: ActorKind): Promise<string> {
  return findOrCreateFolder(folderNameFor(entityKind, "dm-notes"), "JournalEntry");
}

/**
 * Resolve the JournalEntry-folder ID for a shop / location / faction
 * import. Each gets its own `<prefix> — Shops` / `<prefix> — Locations`
 * folder so the DM's Journal sidebar stays browseable by kind. Label
 * vocab was pre-wired in v0.3.1's `KIND_TO_LABEL`; this helper just
 * threads the "journal" role through.
 */
export async function resolveJournalFolderId(
  entityKind: "shop" | "location" | "faction" | "lore",
): Promise<string> {
  return findOrCreateFolder(folderNameFor(entityKind, "journal"), "JournalEntry");
}

/**
 * Resolve the Item-folder ID for compendium-resolved items (#32).
 * `<prefix> — Items` is a browsable world library of the fully-
 * statted compendium documents the resolver copied in. Distinct
 * sidebar tree from Actor / JournalEntry folders. Since #35 this
 * is the **root** of the taxonomy-driven sub-tree — callers that
 * want a specific category (Weapons, Spells, etc.) use
 * `resolveObjectSubFolderId` instead and the leaf sub-folder is
 * lazily created under this root.
 */
export async function resolveItemsFolderId(): Promise<string> {
  return findOrCreateFolder(`${getPrefix()} — Items`, "Item");
}


// ─── Item sub-folder routing (#35) ─────────────────────────────────────────

/**
 * Taxonomy / dnd5e-item-type → sub-folder name map. Lookup is
 * case-insensitive on the trimmed input; values are the human-
 * readable Foundry folder labels.
 *
 * Sources:
 *
 * - dm-a Object Taxonomy leaves (`docs/taxonomy/Object Taxonomy*.mmd`)
 *   — the rich vocabulary the operator authors into the object's
 *   `type:` front-matter. Mundane and Magic variants of the same
 *   broad category fold into one folder (a DM scanning their library
 *   wants all weapons together, magic or otherwise).
 *
 * - dnd5e item-type bucket values — `weapon` / `equipment` /
 *   `consumable` / `tool` / `loot` from the bridge's
 *   `_object_item_type` (in `api/routers/foundry.py`). Used as a
 *   fallback when the operator didn't author a richer `type:`, and
 *   also for the compendium-resolved item path (those carry the
 *   dnd5e doc's native `type` field, not a dm-a taxonomy value).
 *
 * - dnd5e Item document `type` field — `spell` / `feat` / `class` /
 *   `subclass` / `background` / `race` / `container` / `tool` /
 *   `consumable` / `loot` / `equipment` / `weapon`. The compendium
 *   resolver copies SRD/DDB items into the world library; their
 *   `type` field drives the folder.
 *
 * Unknown / empty inputs fall through to `MISC_FOLDER_NAME`.
 */
const OBJECT_TYPE_TO_FOLDER: Record<string, string> = {
  // ── Object Taxonomy leaves (Mundane + Magic fold together) ──
  "mundane weapons":         "Weapons",
  "magic weapons":           "Weapons",
  "mundane armor & shields": "Armor & Shields",
  "magic armor & shields":   "Armor & Shields",
  "tools & kits":            "Tools & Kits",
  "adventuring gear":        "Adventuring Gear",
  "reagents":                "Reagents",
  "raw materials":           "Raw Materials",
  "commodities":             "Commodities",
  "potions":                 "Potions",
  "rings":                   "Rings",
  "scrolls / spells":        "Scrolls & Spells",
  "scrolls":                 "Scrolls & Spells",
  "wondrous items":          "Wondrous Items",
  "wands / staves / rods":   "Wands, Staves & Rods",
  "artifacts":               "Artifacts",

  // ── dnd5e item-type buckets (`item_type` from /foundry/object) ──
  "weapon":                  "Weapons",
  "equipment":               "Adventuring Gear",
  "consumable":              "Consumables",
  "tool":                    "Tools & Kits",
  "loot":                    "Misc",

  // ── dnd5e Item document `type` field (compendium path) ──
  "spell":                   "Spells",
  "feat":                    "Features",
  "class":                   "Class Features",
  "subclass":                "Class Features",
  "background":              "Backgrounds",
  "race":                    "Races & Species",
  "container":               "Containers",

  // ── Friendly aliases the operator might author ──
  "spells":                  "Spells",
  "feature":                 "Features",
  "features":                "Features",
  "ability":                 "Features",
  "abilities":               "Features",
};

/** Fallback when nothing else matches. Lazily created under the
 *  Items root so unknown-type imports still land somewhere visible. */
export const MISC_FOLDER_NAME = "Misc";

/**
 * Map a (front-matter type, dnd5e item type) pair to the sub-folder
 * label. Prefer the richer `frontMatterType` if it resolves; fall
 * back to `itemType`; fall back to `MISC_FOLDER_NAME`. Exported for
 * tests + for callers that need the name without creating the folder.
 */
export function objectTypeToFolderName(
  frontMatterType: string | undefined,
  itemType:        string | undefined = undefined,
): string {
  for (const cand of [frontMatterType, itemType]) {
    if (!cand) continue;
    const norm = cand.trim().toLowerCase();
    if (!norm) continue;
    const hit = OBJECT_TYPE_TO_FOLDER[norm];
    if (hit) return hit;
  }
  return MISC_FOLDER_NAME;
}

/**
 * Resolve the leaf Item-folder for an imported object, lazily
 * creating both the `<prefix> — Items` root and the taxonomy-named
 * sub-folder if absent. Returns the leaf sub-folder ID — the value
 * `Item.create({ folder })` expects.
 *
 * `frontMatterType` is the dm-a Object Taxonomy `type:` value (when
 * authoring an object); `itemType` is the dnd5e bucket (`weapon`,
 * `equipment`, `consumable`, `tool`, `loot`) or the compendium
 * doc's `type` field. Either may be undefined — the lookup falls
 * through to `MISC_FOLDER_NAME` and the import still lands cleanly.
 */
export async function resolveObjectSubFolderId(
  frontMatterType: string | undefined,
  itemType:        string | undefined = undefined,
): Promise<string> {
  const rootId    = await resolveItemsFolderId();
  const leafName  = objectTypeToFolderName(frontMatterType, itemType);
  return findOrCreateFolder(leafName, "Item", rootId);
}

// Test-only hook: lets unit tests inject fake `game.folders` +
// `Folder` globals without monkey-patching the production module.
// Not part of the runtime API.
export const _internalForTests = {
  getPrefix,
  KIND_TO_LABEL,
  DEFAULT_PREFIX,
  OBJECT_TYPE_TO_FOLDER,
};
