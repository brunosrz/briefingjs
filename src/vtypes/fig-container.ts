import type { FigZstdError } from "./fig-zstd.js";
export interface FigContainerLimits {
  readonly maxContainerBytes: number;
  readonly maxChunkBytes: number;
  readonly maxInflatedBytes: number;
  readonly maxSchemaBytes: number;
  readonly maxWindowBytes: number;
  readonly maxZstdBlocks: number;
  readonly maxChunks: number;
}
export interface FigContainerData {
  readonly version: number;
  readonly schema: Uint8Array;
  readonly message: Uint8Array;
  readonly extraChunks: readonly Uint8Array[];
}
export type FigContainerError =
  | "FIG_LIMITS_INVALID"
  | "FIG_CONTAINER_LIMIT"
  | "FIG_CHUNK_LIMIT"
  | "FIG_INFLATED_LIMIT"
  | "FIG_SCHEMA_BYTES_LIMIT"
  | "FIG_TOO_MANY_CHUNKS"
  | "FIG_TRUNCATED_HEADER"
  | "FIG_INVALID_MAGIC"
  | "FIG_VERSION_INVALID"
  | "FIG_TRUNCATED_CHUNK"
  | "FIG_REQUIRED_CHUNKS_MISSING"
  | "FIG_COMPRESSION_INVALID"
  | "FIG_REQUIRED_DATA_EMPTY"
  | FigZstdError;
export type FigContainerDecodeResult =
  | ({ readonly ok: true } & FigContainerData)
  | { readonly ok: false; readonly code: FigContainerError };
export type FigContainerEncodeResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly code: FigContainerError };
