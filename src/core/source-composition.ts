import { identifyReactFragment } from "../frameworks/react-fragment.js";
import { identifyTanStackOutlet } from "../frameworks/tanstack-outlet.js";
import type {
  ComponentDefinition,
  ComponentId,
  ComponentUse,
  SourceComposition,
  SourceCompositionLimitation,
  SourceExternalReference,
  SourceRouteSlot,
  SourceSymbol,
} from "../vtypes/components.js";
import type {
  MarkupNode,
  MarkupNodeId,
  SourceFunction,
  SourceModuleGraph,
} from "../vtypes/modules.js";
import type { RouteVisualSource } from "../vtypes/routes.js";
import { buildComponentGraph } from "./component-graph.js";
import { componentId, useId } from "./identities.js";
import { createSourceFunctionResolver } from "./source-symbol-resolution.js";

type Graph = Extract<SourceModuleGraph, { readonly ok: true }>;
type Pending = {
  readonly file: string;
  readonly definition: SourceFunction;
  readonly identity: SourceSymbol;
};

/** Inventory source composition from returned route roots, without treating syntax as runtime proof. */
export function buildSourceComposition(
  owners: readonly { readonly visual: RouteVisualSource }[],
  graph: Graph,
): SourceComposition {
  const modules = new Map(graph.modules.map((module) => [module.file, module]));
  const resolve = createSourceFunctionResolver(graph);
  const pending: Pending[] = [];
  const components = new Map<ComponentId, ComponentDefinition>();
  const uses: ComponentUse[] = [];
  const externalReferences: SourceExternalReference[] = [];
  const routeSlots: SourceRouteSlot[] = [];
  const limitations: SourceCompositionLimitation[] = [];
  const childIndexes = new Map<
    string,
    Map<MarkupNodeId | null, MarkupNode[]>
  >();
  const nodeIndexes = new Map<string, Map<MarkupNodeId, MarkupNode>>();
  for (const owner of owners) {
    if (owner.visual.kind !== "source-function") continue;
    const visual = owner.visual;
    const definition = modules
      .get(visual.file)
      ?.analysis.functions.find(
        (fn) => fn.origin.start === visual.origin.start,
      );
    if (definition)
      pending.push({
        file: visual.file,
        definition,
        identity: visual.identity,
      });
  }
  function children(file: string): Map<MarkupNodeId | null, MarkupNode[]> {
    const existing = childIndexes.get(file);
    if (existing) return existing;
    const index = new Map<MarkupNodeId | null, MarkupNode[]>();
    for (const node of modules.get(file)?.analysis.markup ?? []) {
      const values = index.get(node.parent) ?? [];
      values.push(node);
      index.set(node.parent, values);
    }
    childIndexes.set(file, index);
    return index;
  }
  while (pending.length) {
    const item = pending.shift();
    if (!item) continue;
    const symbol = item.identity.symbol;
    const id = componentId(item.identity.file, symbol, item.identity.start);
    if (components.has(id)) continue;
    components.set(id, {
      id,
      name: symbol,
      origin: item.identity,
    });
    const module = modules.get(item.file);
    const roots =
      module?.analysis.markup.filter(
        (node) =>
          node.functionStart === item.definition.origin.start &&
          node.parent === null &&
          node.returnOrigin !== null,
      ) ?? [];
    if (!roots.length) {
      limitations.push({
        code: "COMPONENT_MARKUP_UNAVAILABLE",
        tag: symbol,
        origin: item.definition.origin,
      });
      continue;
    }
    const index = children(item.file);
    let nodes = nodeIndexes.get(item.file);
    if (!nodes) {
      nodes = new Map(
        (module?.analysis.markup ?? []).map((node) => [node.id, node]),
      );
      nodeIndexes.set(item.file, nodes);
    }
    const queue = [...roots];
    while (queue.length) {
      const node = queue.shift();
      if (!node) continue;
      queue.push(...(index.get(node.id) ?? []));
      if (node.kind !== "element") continue;
      if (!node.tag.includes(".") && /^[a-z]/.test(node.tag)) continue;
      const resolved = resolve(item.file, node.tag, node.functionStart);
      if (resolved.kind === "external") {
        if (identifyReactFragment(node, resolved)) continue;
        const outlet = identifyTanStackOutlet(id, node, resolved, nodes, index);
        if (outlet) {
          routeSlots.push(outlet);
          continue;
        }
        externalReferences.push({
          owner: id,
          tag: node.tag,
          origin: node.origin,
          specifier: resolved.specifier,
          exported: resolved.exported,
          aliases: resolved.aliases,
          members: resolved.members,
          wrappers: resolved.wrappers,
        });
        limitations.push({
          code: "COMPONENT_LIBRARY_UNSUPPORTED",
          tag: node.tag,
          origin: node.origin,
        });
        continue;
      }
      if (resolved.kind !== "resolved") {
        limitations.push({
          code:
            resolved.kind === "ambiguous"
              ? "COMPONENT_REFERENCE_AMBIGUOUS"
              : "COMPONENT_REFERENCE_UNRESOLVED",
          tag: node.tag,
          origin: node.origin,
        });
        continue;
      }
      const target = componentId(
        resolved.identity.file,
        resolved.identity.symbol,
        resolved.identity.start,
      );
      uses.push({
        id: useId(item.file, node.tag, node.origin.start, id),
        owner: id,
        target,
        origin: { file: item.file, symbol: node.tag, start: node.origin.start },
      });
      pending.push({
        file: resolved.file,
        definition: resolved.definition,
        identity: resolved.identity,
      });
    }
  }
  const definitions = [...components.values()];
  const checked = buildComponentGraph({ components: definitions, uses });
  if (!checked.ok) {
    if (checked.code === "COMPOSITION_CYCLE") {
      for (const cycle of checked.cycles)
        for (const edge of cycle.uses) {
          const node = modules
            .get(edge.origin.file)
            ?.analysis.markup.find(
              (item) =>
                item.kind === "element" &&
                item.origin.start === edge.origin.start &&
                item.tag === edge.origin.symbol,
            );
          limitations.push({
            code: "COMPONENT_COMPOSITION_CYCLE",
            tag: edge.origin.symbol,
            origin: node?.origin ?? null,
          });
        }
    } else
      limitations.push({
        code: "COMPONENT_GRAPH_INVALID",
        tag: null,
        origin: null,
      });
  }
  return {
    components: definitions,
    uses,
    externalReferences,
    routeSlots,
    order: checked.ok ? checked.order : null,
    limitations,
  };
}
