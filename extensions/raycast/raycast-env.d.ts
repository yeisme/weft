/// <reference types="@raycast/api">

/* 🚧 🚧 🚧
 * This file is auto-generated from the extension's manifest.
 * Do not modify manually. Instead, update the `package.json` file.
 * 🚧 🚧 🚧 */

/* eslint-disable @typescript-eslint/ban-types */

type ExtensionPreferences = {
  /** Custom Weft Endpoint - Optional remote or custom Weft daemon URL (e.g. http://127.0.0.1:17788). Leave blank for zero-config local discovery. */
  "endpoint"?: string,
  /** Custom API Token - Optional X-Weft-Token override when connecting to a custom/remote endpoint. Leave blank for local auto-discovery. */
  "token"?: string,
  /** WEFT_DATA Directory Override - Optional override for the local Weft data directory (defaults to WEFT_DATA env or ~/Library/Application Support/weft). */
  "dataDir"?: string,
  /** Default Capture Stage - Creator stage assigned to quick sparks and clipboard captures. */
  "defaultStage": "spark" | "curated" | "building" | "realized"
}

/** Preferences accessible in all the extension's commands */
declare type Preferences = ExtensionPreferences

declare namespace Preferences {
  /** Preferences accessible in the `search-assets` command */
  export type SearchAssets = ExtensionPreferences & {}
  /** Preferences accessible in the `quick-spark` command */
  export type QuickSpark = ExtensionPreferences & {}
  /** Preferences accessible in the `save-clipboard` command */
  export type SaveClipboard = ExtensionPreferences & {}
  /** Preferences accessible in the `color-search` command */
  export type ColorSearch = ExtensionPreferences & {}
  /** Preferences accessible in the `recent-captures` command */
  export type RecentCaptures = ExtensionPreferences & {}
}

declare namespace Arguments {
  /** Arguments passed to the `search-assets` command */
  export type SearchAssets = {}
  /** Arguments passed to the `quick-spark` command */
  export type QuickSpark = {}
  /** Arguments passed to the `save-clipboard` command */
  export type SaveClipboard = {}
  /** Arguments passed to the `color-search` command */
  export type ColorSearch = {}
  /** Arguments passed to the `recent-captures` command */
  export type RecentCaptures = {}
}

