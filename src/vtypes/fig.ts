// Raw .fig / Kiwi boundary: decoded messages are JsonObject trees
// narrowed field by field; domain nodes live in emit/fig-nodes.ts.

import type { JsonObject, JsonValue } from "./json.js";

export type FigRawObject = JsonObject;
export type FigRawValue = JsonValue;

/** Decoded Kiwi message: nodeChanges + blobs, still un-narrowed. */
export interface FigRawMessage extends JsonObject {
  nodeChanges?: JsonValue;
  blobs?: JsonValue;
}

/** One decoded nodeChange before narrowing into a FigNode. */
export type FigRawNode = JsonObject;

/** One decoded Kiwi blob: raw command-stream bytes. */
export interface FigBlob {
  bytes: Uint8Array;
}
