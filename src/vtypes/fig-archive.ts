import type { FigContainerError, FigContainerLimits } from "./fig-container.js";
export interface FigArchiveLimits {
  readonly maxArchiveBytes: number;
  readonly maxEntries: number;
  readonly maxCanvasBytes: number;
  readonly container: FigContainerLimits;
}
export type FigArchiveError =
  | "FIG_ARCHIVE_LIMITS_INVALID"
  | "FIG_ARCHIVE_INVALID"
  | "FIG_ARCHIVE_SIZE_LIMIT"
  | "FIG_ARCHIVE_ENTRY_LIMIT"
  | "FIG_ARCHIVE_CANVAS_MISSING"
  | "FIG_ARCHIVE_CANVAS_DUPLICATE"
  | "FIG_ARCHIVE_CANVAS_LIMIT"
  | "FIG_ARCHIVE_CANVAS_UNSUPPORTED"
  | FigContainerError;
export type FigArchiveInspection =
  | { readonly ok: false; readonly code: FigArchiveError }
  | {
      readonly ok: true;
      readonly version: number;
      readonly schemaBytes: number;
      readonly messageBytes: number;
      readonly extraChunks: number;
      readonly limitations: readonly [
        "FIG_ARCHIVE_CRC_UNCHECKED",
        "FIG_SCHEMA_NOT_DECODED",
      ];
    };
