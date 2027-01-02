import type { FigContainerError, FigContainerLimits } from "./fig-container.js";
import type { FigSchemaLimits, FigSchemaResult } from "./fig-schema.js";
import type {
  KiwiMessageInspection,
  KiwiMessageLimits,
} from "./kiwi-message.js";
export interface FigArchiveLimits {
  readonly maxArchiveBytes: number;
  readonly maxEntries: number;
  readonly maxCanvasBytes: number;
  readonly container: FigContainerLimits;
  readonly schema: FigSchemaLimits;
  readonly message: KiwiMessageLimits;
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
  | "FIG_ARCHIVE_CRC_MISMATCH"
  | FigContainerError
  | Extract<KiwiMessageInspection, { readonly ok: false }>["code"]
  | Extract<FigSchemaResult, { readonly ok: false }>["code"];
export type FigArchiveInspection =
  | { readonly ok: false; readonly code: FigArchiveError }
  | {
      readonly ok: true;
      readonly version: number;
      readonly schemaBytes: number;
      readonly messageBytes: number;
      readonly extraChunks: number;
      readonly schema: Extract<FigSchemaResult, { readonly ok: true }>;
      readonly message: Extract<KiwiMessageInspection, { readonly ok: true }>;
      readonly limitations: readonly [
        "FIG_SCHEMA_SEMANTICS_UNVERIFIED",
        "FIG_MESSAGE_CONTENT_NOT_INTERPRETED",
      ];
    };
