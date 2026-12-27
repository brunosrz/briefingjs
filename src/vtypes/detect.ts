// Detect boundary: project config files (briefingjs.json, package
// manifests, framework configs) enter as JsonObject and narrow here.

import type { JsonObject, JsonValue } from "./json.js";

export type DetectRawObject = JsonObject;
export type DetectRawValue = JsonValue;

/** Site section of a briefingjs config file, before narrowing. */
export type RawSiteConfig = JsonObject;
