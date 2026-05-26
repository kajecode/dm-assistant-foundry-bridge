/**
 * Registers the bridge's six world-scoped settings with Foundry's
 * settings system. Called from the `init` hook so the settings panel
 * has them by the time the world is ready.
 *
 * On any URL/key/campaign change we re-probe `/foundry/health` and
 * update the bottom-right status indicator — keeps the operator's
 * mental model and the actual connection state in sync.
 */

import { MODULE_ID, SETTING, type SettingKey } from "./keys.js";
import { log } from "../lib/log.js";

type GameLike = {
  settings: {
    register: (module: string, key: string, config: Record<string, unknown>) => void;
    get:      (module: string, key: string) => unknown;
  };
};

declare const game: GameLike;

/**
 * Called on every setting change that affects the connection probe.
 * Injected at registration time so this module doesn't depend on the
 * status-indicator module (avoids an import cycle when the indicator
 * pulls settings to read the configured URL).
 */
export type OnConnectionSettingChange = () => void | Promise<void>;

export function registerSettings(onConnChange: OnConnectionSettingChange): void {
  const reprobe = (): void => {
    void Promise.resolve(onConnChange()).catch((e: unknown) => log.error("re-probe failed", e));
  };

  game.settings.register(MODULE_ID, SETTING.baseUrl, {
    name:    "DM-ASSISTANT-BRIDGE.settings.baseUrl.name",
    hint:    "DM-ASSISTANT-BRIDGE.settings.baseUrl.hint",
    scope:   "world",
    config:  true,
    type:    String,
    default: "http://localhost:5000",
    onChange: reprobe,
  });

  game.settings.register(MODULE_ID, SETTING.apiKey, {
    name:    "DM-ASSISTANT-BRIDGE.settings.apiKey.name",
    hint:    "DM-ASSISTANT-BRIDGE.settings.apiKey.hint",
    scope:   "world",
    config:  true,
    type:    String,
    default: "",
    onChange: reprobe,
  });

  game.settings.register(MODULE_ID, SETTING.campaignId, {
    name:    "DM-ASSISTANT-BRIDGE.settings.campaignId.name",
    hint:    "DM-ASSISTANT-BRIDGE.settings.campaignId.hint",
    scope:   "world",
    config:  true,
    type:    String,
    default: "",
    onChange: reprobe,
  });

  // `useCampaignCodex` setting removed 2026-05-26 (#13 outcome).
  // The setting was registered + visible in the operator's Module
  // Settings panel but never read by any code path in the bridge.
  // The bridge has no CC integration; operators who want CC sheets
  // on imported Journals (Shop / Location / Faction / Lore) run the
  // macro shipped in #37 which calls `convertJournalToCCSheet` on
  // selection. NPCs (Actors) have no CC path — CC's API is
  // Journal-only.
  //
  // Pre-v0.15.x worlds may have the persisted setting value still
  // in their world database. Foundry handles unregistered settings
  // gracefully (they stay in the DB but don't show in the UI),
  // so no migration is needed.

  // Single folder prefix replaces the pre-v0.3.1 actorFolder +
  // journalFolder settings. The bridge auto-creates per-kind
  // sub-folders ("<prefix> — NPCs", "<prefix> — Creatures",
  // "<prefix> — NPC DM Notes", etc.) so imports stay browseable as
  // a campaign grows. See `src/foundry/folders.ts`.
  game.settings.register(MODULE_ID, SETTING.folderPrefix, {
    name:    "DM-ASSISTANT-BRIDGE.settings.folderPrefix.name",
    hint:    "DM-ASSISTANT-BRIDGE.settings.folderPrefix.hint",
    scope:   "world",
    config:  true,
    type:    String,
    default: "DM Assistant",
  });

  game.settings.register(MODULE_ID, SETTING.dataPathPrefix, {
    name:    "DM-ASSISTANT-BRIDGE.settings.dataPathPrefix.name",
    hint:    "DM-ASSISTANT-BRIDGE.settings.dataPathPrefix.hint",
    scope:   "world",
    config:  true,
    type:    String,
    default: "dm-assistant",
  });

  // #32 — compendium-source resolution. Empty (default) = OFF: items
  // stay LLM stubs (v0.5.2 behaviour, no surprise for existing
  // worlds). `auto` = search every Item-type compendium. Otherwise a
  // comma-separated list of pack collection ids
  // (e.g. "dnd5e.items, world.my-homebrew-items"). An explicit
  // `items[].compendium_source` from dm-assistant always wins
  // regardless of this setting.
  game.settings.register(MODULE_ID, SETTING.itemCompendiums, {
    name:    "DM-ASSISTANT-BRIDGE.settings.itemCompendiums.name",
    hint:    "DM-ASSISTANT-BRIDGE.settings.itemCompendiums.hint",
    scope:   "world",
    config:  true,
    type:    String,
    default: "",
  });
}

/**
 * Type-safe wrapper around `game.settings.get()`. The settings API
 * returns `unknown`; this collapses the cast to one place.
 *
 * String settings are trimmed before return — a leading / trailing
 * space typed into the Foundry settings input would otherwise leak
 * into URL construction and produce 404s with the encoded space
 * (`?campaign_id=%20392740`). Trimming on read is centralised here
 * so every consumer benefits without remembering to trim.
 */
export function getSetting<T = string>(key: SettingKey): T {
  const value = game.settings.get(MODULE_ID, key);
  if (typeof value === "string") {
    return value.trim() as unknown as T;
  }
  return value as T;
}
