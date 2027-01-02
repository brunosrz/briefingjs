import { buildComponentGraph } from "../core/component-graph.js";
import { componentId, useId } from "../core/identities.js";
import type {
  ComponentDefinition,
  ComponentId,
  ComponentUse,
  SourceComposition,
  SourceExternalReference,
} from "../vtypes/components.js";
import type {
  RadixGraphResult,
  RadixSourceInventory,
} from "../vtypes/radix.js";

function key(ref: SourceExternalReference): string {
  return JSON.stringify([
    ref.owner,
    ref.origin.file,
    ref.origin.start,
    ref.tag,
  ]);
}
function signature(ref: SourceExternalReference): string {
  return JSON.stringify([
    ref.owner,
    ref.tag,
    ref.origin.file,
    ref.origin.start,
    ref.origin.end,
    ref.specifier,
    ref.exported,
    ref.aliases,
    ref.members,
    ref.wrappers,
  ]);
}
/** Join proven declarations with their exact source uses; this does not prove Figma representation. */
export function mergeRadixGraph(
  composition: SourceComposition,
  inventory: RadixSourceInventory,
): RadixGraphResult {
  const expected = new Map<string, SourceExternalReference>();
  for (const ref of composition.externalReferences) {
    const k = key(ref);
    if (expected.has(k)) return { ok: false, code: "RADIX_REFERENCE_MISMATCH" };
    expected.set(k, ref);
  }
  const consumed = new Set<string>(),
    definitions = new Map<ComponentId, ComponentDefinition>(),
    uses: ComponentUse[] = [];
  for (const item of inventory.exports) {
    const source = item.definition;
    if (
      !item.uses.length ||
      item.name !== item.exported ||
      source.file !== item.entry ||
      item.origin.file !== item.entry ||
      !source.symbol ||
      !Number.isSafeInteger(source.start) ||
      source.start < 0
    )
      return { ok: false, code: "RADIX_DEFINITION_MISMATCH" };
    const id = componentId(source.file, source.symbol, source.start);
    definitions.set(id, { id, name: source.symbol, origin: source });
    for (const ref of item.uses) {
      const k = key(ref),
        actual = expected.get(k);
      if (
        !actual ||
        consumed.has(k) ||
        signature(actual) !== signature(ref) ||
        ref.exported !== item.exported ||
        ref.specifier !== item.specifier ||
        ref.members.length ||
        !/^@radix-ui\/react-[a-z0-9-]+$/.test(ref.specifier)
      )
        return { ok: false, code: "RADIX_REFERENCE_MISMATCH" };
      consumed.add(k);
      uses.push({
        id: useId(ref.origin.file, ref.tag, ref.origin.start, ref.owner),
        owner: ref.owner,
        target: id,
        origin: {
          file: ref.origin.file,
          symbol: ref.tag,
          start: ref.origin.start,
        },
      });
    }
  }
  const components = [...composition.components, ...definitions.values()],
    allUses = [...composition.uses, ...uses];
  const graph = buildComponentGraph({ components, uses: allUses });
  if (!graph.ok && graph.code !== "COMPOSITION_CYCLE")
    return { ok: false, code: "RADIX_GRAPH_INVALID", graph };
  return {
    ok: true,
    coverage: "library-inventory-only",
    components,
    uses: allUses,
    order: graph.ok ? graph.order : null,
    cycles: graph.ok ? [] : graph.cycles,
    remainingExternalReferences: composition.externalReferences.filter(
      (ref) => !consumed.has(key(ref)),
    ),
  };
}
