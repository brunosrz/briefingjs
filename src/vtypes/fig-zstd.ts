export interface FigZstdLimits {
  readonly maxOutputBytes: number;
  readonly maxWindowBytes: number;
  readonly maxBlocks: number;
}
export type FigZstdError =
  | "FIG_ZSTD_ENCODED_LIMIT"
  | "FIG_ZSTD_LIMITS_INVALID"
  | "FIG_ZSTD_FRAME_INVALID"
  | "FIG_ZSTD_WINDOW_LIMIT"
  | "FIG_ZSTD_BLOCK_LIMIT"
  | "FIG_ZSTD_CHECKSUM_MISMATCH"
  | "FIG_ZSTD_DICTIONARY_UNSUPPORTED"
  | "FIG_ZSTD_TRAILING_DATA"
  | "FIG_INFLATED_LIMIT"
  | "FIG_COMPRESSION_INVALID";
export type FigZstdResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly code: FigZstdError };
export interface FigZstdEncodeLimits extends FigZstdLimits {
  readonly maxEncodedBytes: number;
}
