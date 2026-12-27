// Theme boundary: declared token maps per mode, narrowed from JSON.

import type { JsonObject } from "./json.js";

/** Declared CSS custom properties for one mode (name -> value). */
export type DeclaredTokenMap = JsonObject;

export interface DeclaredThemeModes {
  light: DeclaredTokenMap;
  dark: DeclaredTokenMap;
}

export interface DeclaredTheme {
  project: DeclaredThemeModes;
  library: DeclaredThemeModes;
}
