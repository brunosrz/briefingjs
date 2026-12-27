// Browser/CDP boundary: protocol params and results are JsonObject
// trees, narrowed by the caller that knows the method it sent.

import type { JsonValue } from "./json.js";

/** CDP method params: known knobs typed, rest protocol JsonValue. */
export interface CdpParams {
  url?: string;
  expression?: string;
  returnByValue?: boolean;
  awaitPromise?: boolean;
  format?: string;
  quality?: number;
  captureBeyondViewport?: boolean;
  [field: string]: JsonValue;
}

/** CDP method result: shape depends on method, narrowed by caller. */
export interface CdpResult {
  result?: { value?: JsonValue; type?: string; description?: string };
  data?: string;
  [field: string]: JsonValue;
}

export interface CdpResponse {
  id?: number;
  result?: CdpResult;
  error?: { code?: number; message?: string };
}

export interface CdpMessage {
  id?: number;
  method?: string;
  params?: CdpParams;
  result?: CdpResult;
  error?: { code?: number; message: string };
}

/** Playwright browser-context options used by capture. */
export interface BrowserContextOptions {
  viewport?: { width: number; height: number };
  colorScheme?: "dark" | "light";
  locale?: string | null;
  timezoneId?: string;
  reducedMotion?: string;
  extraHTTPHeaders?: { [name: string]: string };
}
