// Capture boundary: bundles and manifests crossing disk/process
// borders are JsonValue until validated into the domain model.

import type { JsonObject, JsonValue } from "./json.js";

export type CaptureRawObject = JsonObject;
export type CaptureRawValue = JsonValue;

/** Extra manifest fields emitted alongside the capture bundle. */
export type ManifestExtra = JsonObject;

/** Run metadata recorded in the emitted manifest. */
export type RunMetadata = JsonObject;
