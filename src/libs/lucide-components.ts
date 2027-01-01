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
  LucideComponentsResult,
  LucideGraphResult,
  LucideIconSource,
  LucideSourceInventory,
} from "../vtypes/lucide.js";

function occurrence(ref: SourceExternalReference): string {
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

/** Link source evidence into component identities without asserting Figma translation. */
export function buildLucideComponents(
  references: readonly SourceExternalReference[],
  inventory: LucideSourceInventory,
): LucideComponentsResult {
  const expected = new Map<string, SourceExternalReference>();
  for (const ref of references) {
    if (ref.specifier !== "lucide-react") continue;
    const key = occurrence(ref);
    if (expected.has(key))
      return { ok: false, code: "LUCIDE_REFERENCE_MISMATCH" };
    expected.set(key, ref);
  }
  const consumed = new Set<string>();
  const groups = new Map<
    ComponentId,
    {
      definition: ComponentDefinition;
      icon: LucideIconSource;
      exports: string[];
    }
  >();
  const uses: ComponentUse[] = [];
  for (const evidence of inventory.icons) {
    if (!evidence.uses.length)
      return { ok: false, code: "LUCIDE_REFERENCE_MISMATCH" };
    const source = evidence.icon.component;
    if (
      !source.file ||
      !source.symbol ||
      !Number.isSafeInteger(source.start) ||
      source.start < 0 ||
      evidence.icon.origin.file !== source.file ||
      !evidence.icon.name
    )
      return { ok: false, code: "LUCIDE_DEFINITION_MISMATCH" };
    const id = componentId(source.file, source.symbol, source.start);
    let group = groups.get(id);
    if (group && JSON.stringify(group.icon) !== JSON.stringify(evidence.icon))
      return { ok: false, code: "LUCIDE_DEFINITION_MISMATCH" };
    if (!group) {
      group = {
        definition: { id, name: evidence.icon.name, origin: source },
        icon: evidence.icon,
        exports: [],
      };
      groups.set(id, group);
    }
    if (!group.exports.includes(evidence.exported))
      group.exports.push(evidence.exported);
    for (const ref of evidence.uses) {
      const key = occurrence(ref);
      const original = expected.get(key);
      if (
        !original ||
        consumed.has(key) ||
        ref.exported !== evidence.exported ||
        ref.members.length !== 0 ||
        signature(ref) !== signature(original)
      )
        return { ok: false, code: "LUCIDE_REFERENCE_MISMATCH" };
      consumed.add(key);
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
  return {
    ok: true,
    components: [...groups.values()],
    uses,
    unresolved: [...expected]
      .filter(([key]) => !consumed.has(key))
      .map(([, ref]) => ref),
  };
}

/** Validate the shared graph without removing unresolved library gates. */
export function mergeLucideGraph(
  composition: SourceComposition,
  inventory: LucideSourceInventory,
): LucideGraphResult {
  const lucide = buildLucideComponents(
    composition.externalReferences,
    inventory,
  );
  if (!lucide.ok) return lucide;
  const components = [
    ...composition.components,
    ...lucide.components.map((item) => item.definition),
  ];
  const uses = [...composition.uses, ...lucide.uses];
  const graph = buildComponentGraph({ components, uses });
  if (!graph.ok) return { ok: false, code: "LUCIDE_GRAPH_INVALID", graph };
  return {
    ok: true,
    coverage: "library-inventory-only",
    components,
    uses,
    order: graph.order,
    unresolved: lucide.unresolved,
    remainingExternalReferences: [
      ...composition.externalReferences.filter(
        (ref) => ref.specifier !== "lucide-react",
      ),
      ...lucide.unresolved,
    ],
  };
}
