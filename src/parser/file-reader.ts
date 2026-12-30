import { readFileSync } from "node:fs";
import type { SourceReadResult } from "../vtypes/modules.js";

export function createFileSourceReader(): (file: string) => SourceReadResult {
  return (file) => {
    try {
      return { kind: "source", file, source: readFileSync(file, "utf8") };
    } catch (error) {
      return {
        kind: "read-error",
        file,
        reason: error instanceof Error ? error.message : "SOURCE_READ_FAILED",
      };
    }
  };
}
