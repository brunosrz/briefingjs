export interface FigArchiveWriteInput {
  readonly canvas: Uint8Array;
  readonly thumbnail: Uint8Array;
  readonly fileName: string;
  readonly images: readonly Uint8Array[];
}
export interface FigArchiveWriteLimits {
  readonly maxArchiveBytes: number;
  readonly maxEntryBytes: number;
  readonly maxEntries: number;
  readonly chunkBytes: number;
}
export type FigArchiveWriteError =
  | "FIG_ARCHIVE_LIMITS_INVALID"
  | "FIG_ARCHIVE_SIZE_LIMIT"
  | "FIG_ARCHIVE_ENTRY_LIMIT"
  | "FIG_ARCHIVE_ENTRY_SIZE_LIMIT"
  | "FIG_ARCHIVE_CANVAS_MISSING"
  | "FIG_ARCHIVE_THUMBNAIL_INVALID"
  | "FIG_ARCHIVE_NAME_INVALID"
  | "FIG_ARCHIVE_IMAGE_COLLISION";
export type FigArchiveWriteResult =
  | { readonly ok: false; readonly code: FigArchiveWriteError }
  | {
      readonly ok: true;
      readonly size: number;
      readonly entries: number;
      readonly chunks: AsyncGenerator<Uint8Array>;
    };
