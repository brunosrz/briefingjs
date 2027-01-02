import type { FigArchiveLimits } from "../vtypes/fig-archive.js";

export const FIG_INSPECTION_LIMITS: FigArchiveLimits = {
  maxArchiveBytes: 64 * 1024 * 1024,
  maxEntries: 2048,
  maxCanvasBytes: 32 * 1024 * 1024,
  schema: { maxBytes: 256 * 1024, maxDefinitions: 4096, maxFields: 30000 },
  message: {
    maxBytes: 96 * 1024 * 1024,
    maxDepth: 96,
    maxValues: 10000000,
    maxArrayLength: 32 * 1024 * 1024,
    maxStringBytes: 1024 * 1024,
    maxByteArrayBytes: 32 * 1024 * 1024,
    maxNodeRecords: 200000,
  },
  container: {
    maxContainerBytes: 32 * 1024 * 1024,
    maxChunkBytes: 32 * 1024 * 1024,
    maxInflatedBytes: 96 * 1024 * 1024,
    maxSchemaBytes: 256 * 1024,
    maxWindowBytes: 32 * 1024 * 1024,
    maxZstdBlocks: 16384,
    maxChunks: 16,
  },
};
