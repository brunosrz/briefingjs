// Browser/CDP boundary: protocol params and results are JsonObject
// trees, narrowed by the caller that knows the method it sent.

import type { JsonObject } from "./json.js";

export type CdpParams = JsonObject;
export type CdpResult = JsonObject;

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
