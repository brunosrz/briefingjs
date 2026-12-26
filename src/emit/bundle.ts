import type { Bundle } from "../core/contracts.ts";
export function emptyBundle(builder: Bundle["manifest"]["builder"]): Bundle {
  return { version: 1, entities: [], edges: [], manifest: { builder, figmaReal: "not-proved" } };
}
