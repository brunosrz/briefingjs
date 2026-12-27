// Theme domain: declared CSS custom properties per mode.
// Values are CSS text, so the map is string -> string, not JSON.

export interface DeclaredTokenMap {
  [token: string]: string;
}

export interface DeclaredThemeModes {
  light: DeclaredTokenMap;
  dark: DeclaredTokenMap;
}

export interface DeclaredTheme {
  project: DeclaredThemeModes;
  library: DeclaredThemeModes;
}

export function declaredTokenNames(modes: DeclaredThemeModes): string[] {
  return [
    ...new Set([...Object.keys(modes.light), ...Object.keys(modes.dark)]),
  ];
}

export function declaredTokenValue(
  modes: DeclaredThemeModes,
  mode: "light" | "dark",
  token: string,
): string | null {
  return modes[mode][token] ?? null;
}
