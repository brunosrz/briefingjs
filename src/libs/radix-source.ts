import { analyzeSource } from "../parser/source.js";
import type { RadixEntryResult, RadixExport } from "../vtypes/radix.js";

const MAX_SOURCE = 4 * 1024 * 1024;

/** Parse an entry once and trace explicit exports without evaluating package code. */
export function indexRadixEntry(
  file: string,
  content: string,
): (names: readonly string[]) => RadixEntryResult {
  const source =
    content.length <= MAX_SOURCE ? analyzeSource(file, content) : null;
  return (names) => {
    if (!source?.ok) return { ok: false, code: "RADIX_SOURCE_INVALID" };
    const exports: RadixExport[] = [];
    for (const name of new Set(names)) {
      const matches = source.exports.filter(
        (item) =>
          (item.kind === "named" || item.kind === "declaration") &&
          !item.typeOnly &&
          item.exported === name,
      );
      if (matches.length === 0)
        return { ok: false, code: "RADIX_EXPORT_UNRESOLVED" };
      if (matches.length !== 1)
        return { ok: false, code: "RADIX_EXPORT_AMBIGUOUS" };
      const item = matches[0];
      if (
        !item ||
        (item.kind !== "named" && item.kind !== "declaration") ||
        (item.kind === "named" && item.from !== null) ||
        !item.local ||
        (item.kind === "declaration" && item.ambient)
      )
        return { ok: false, code: "RADIX_EXPORT_UNRESOLVED" };
      const bindings = source.bindings.filter(
        (binding) => binding.name === item.local && binding.scopeStart === null,
      );
      if (bindings.length !== 1 || !bindings[0])
        return { ok: false, code: "RADIX_EXPORT_UNRESOLVED" };
      exports.push({
        name,
        definition: {
          file,
          symbol: item.local,
          start: bindings[0].origin.start,
        },
        origin: item.origin,
      });
    }
    return { ok: true, exports };
  };
}
export function analyzeRadixEntry(
  file: string,
  content: string,
  names: readonly string[],
): RadixEntryResult {
  return indexRadixEntry(file, content)(names);
}
