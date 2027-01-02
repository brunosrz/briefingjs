import { identifyReactFragment } from "../frameworks/react-fragment.js";
import { identifyTanStackOutlet } from "../frameworks/tanstack-outlet.js";
import type {
  ComponentId,
  ComponentUse,
  SourceComposition,
  SourceExternalReference,
  SourceRouteSlot,
} from "../vtypes/components.js";
import type {
  MarkupNode,
  MarkupNodeId,
  SourceModuleGraph,
} from "../vtypes/modules.js";
import type {
  SourceComponentInventoryResult,
  SourceDocumentComponent,
  SourceDocumentNode,
  SourceDocumentResult,
} from "../vtypes/source-document.js";
import type { SourcePagePlanInput } from "../vtypes/source-plan.js";
import { buildComponentGraph } from "./component-graph.js";
import { componentId } from "./identities.js";
import { planSourcePages } from "./source-page-plan.js";
import { createSourceFunctionResolver } from "./source-symbol-resolution.js";

/** Inventory source trees without claiming that a recursive graph can be emitted. */
export function buildSourceComponentInventory(
  composition: SourceComposition,
  graph: Extract<SourceModuleGraph, { readonly ok: true }>,
): SourceComponentInventoryResult {
  const topology = buildComponentGraph({
    components: composition.components,
    uses: composition.uses,
  });
  if (!topology.ok && topology.code !== "COMPOSITION_CYCLE")
    return {
      ok: false,
      code: "SOURCE_COMPONENT_GRAPH_INVALID",
      graph: topology,
    };
  const order = topology.ok ? topology.order : null;
  const cycles = topology.ok ? [] : topology.cycles;
  const definitions = new Map(
    composition.components.map((component) => [component.id, component]),
  );
  const modules = new Map(graph.modules.map((module) => [module.file, module]));
  const resolve = createSourceFunctionResolver(graph);
  const indexes = new Map<string, Map<MarkupNodeId | null, MarkupNode[]>>();
  const nodeIndexes = new Map<string, Map<MarkupNodeId, MarkupNode>>();
  const useKey = (
    owner: ComponentId,
    file: string,
    start: number,
    tag: string,
  ): string => JSON.stringify([owner, file, start, tag]);
  const uses = new Map<string, ComponentUse>();
  for (const use of composition.uses) {
    const key = useKey(
      use.owner,
      use.origin.file,
      use.origin.start,
      use.origin.symbol,
    );
    if (uses.has(key)) return { ok: false, code: "SOURCE_USE_MISMATCH" };
    uses.set(key, use);
  }
  const externalReferences = new Map<string, SourceExternalReference>();
  for (const reference of composition.externalReferences) {
    const key = useKey(
      reference.owner,
      reference.origin.file,
      reference.origin.start,
      reference.tag,
    );
    if (externalReferences.has(key))
      return { ok: false, code: "SOURCE_EXTERNAL_REFERENCE_MISMATCH" };
    externalReferences.set(key, reference);
  }
  const routeSlots = new Map<string, SourceRouteSlot>();
  for (const slot of composition.routeSlots) {
    const key = useKey(
      slot.owner,
      slot.origin.file,
      slot.origin.start,
      slot.tag,
    );
    if (routeSlots.has(key))
      return { ok: false, code: "SOURCE_ROUTE_SLOT_MISMATCH" };
    routeSlots.set(key, slot);
  }
  function childIndex(file: string): Map<MarkupNodeId | null, MarkupNode[]> {
    const previous = indexes.get(file);
    if (previous) return previous;
    const result = new Map<MarkupNodeId | null, MarkupNode[]>();
    for (const node of modules.get(file)?.analysis.markup ?? []) {
      const entries = result.get(node.parent) ?? [];
      entries.push(node);
      result.set(node.parent, entries);
    }
    indexes.set(file, result);
    return result;
  }
  const components: Extract<
    SourceComponentInventoryResult,
    { readonly ok: true }
  >["components"][number][] = [];
  let used = 0;
  let externalUsed = 0;
  let slotsUsed = 0;
  for (const id of order ?? [...definitions.keys()].sort()) {
    const definition = definitions.get(id);
    if (!definition) return { ok: false, code: "SOURCE_MARKUP_MISMATCH" };
    const bindingModule = modules.get(definition.origin.file);
    const bindings =
      bindingModule?.analysis.bindings.filter(
        (binding) =>
          binding.name === definition.origin.symbol &&
          binding.origin.start === definition.origin.start,
      ) ?? [];
    if (bindings.length !== 1 || !bindings[0]) {
      components.push({
        kind: "unresolved",
        definition,
        code: "SOURCE_COMPONENT_UNRESOLVED",
      });
      continue;
    }
    const resolved = resolve(
      definition.origin.file,
      definition.origin.symbol,
      bindings[0].scopeStart,
    );
    if (
      resolved.kind !== "resolved" ||
      resolved.identity.file !== definition.origin.file ||
      resolved.identity.symbol !== definition.origin.symbol ||
      resolved.identity.start !== definition.origin.start
    ) {
      components.push({
        kind: "unresolved",
        definition,
        code: "SOURCE_COMPONENT_UNRESOLVED",
      });
      continue;
    }
    const module = modules.get(resolved.file);
    if (!module) {
      components.push({
        kind: "unresolved",
        definition,
        code: "SOURCE_COMPONENT_UNRESOLVED",
      });
      continue;
    }
    const roots = module.analysis.markup.filter(
      (node) =>
        node.functionStart === resolved.definition.origin.start &&
        node.parent === null &&
        node.returnOrigin !== null,
    );
    if (!roots.length) {
      components.push({
        kind: "unresolved",
        definition,
        code: "SOURCE_MARKUP_MISMATCH",
      });
      continue;
    }
    const index = childIndex(module.file);
    let markup = nodeIndexes.get(module.file);
    if (!markup) {
      markup = new Map(module.analysis.markup.map((node) => [node.id, node]));
      nodeIndexes.set(module.file, markup);
    }
    const queue = [...roots];
    const seen = new Set<MarkupNodeId>();
    const nodes: SourceDocumentNode[] = [];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const node = queue[cursor];
      if (!node || seen.has(node.id))
        return { ok: false, code: "SOURCE_MARKUP_MISMATCH" };
      seen.add(node.id);
      queue.push(...(index.get(node.id) ?? []));
      const use =
        node.kind === "element"
          ? (uses.get(useKey(id, module.file, node.origin.start, node.tag)) ??
            null)
          : null;
      const external =
        node.kind === "element"
          ? (externalReferences.get(
              useKey(id, module.file, node.origin.start, node.tag),
            ) ?? null)
          : null;
      let transparent: SourceDocumentNode["transparent"] =
        node.kind === "fragment" ? { kind: "jsx-fragment" } : null;
      const routeSlot =
        node.kind === "element"
          ? (routeSlots.get(
              useKey(id, module.file, node.origin.start, node.tag),
            ) ?? null)
          : null;
      if (
        node.kind === "element" &&
        (node.tag.includes(".") || !/^[a-z]/.test(node.tag))
      ) {
        const target = resolve(module.file, node.tag, node.functionStart);
        if (target.kind === "resolved") {
          const expected = componentId(
            target.identity.file,
            target.identity.symbol,
            target.identity.start,
          );
          if (!use || use.target !== expected)
            return { ok: false, code: "SOURCE_USE_MISMATCH" };
        } else if (use) return { ok: false, code: "SOURCE_USE_MISMATCH" };
        if (target.kind === "external") {
          const fragment = identifyReactFragment(node, target);
          const expectedSlot = identifyTanStackOutlet(
            id,
            node,
            target,
            markup,
            index,
          );
          if (JSON.stringify(routeSlot) !== JSON.stringify(expectedSlot))
            return { ok: false, code: "SOURCE_ROUTE_SLOT_MISMATCH" };
          if (fragment && external)
            return { ok: false, code: "SOURCE_EXTERNAL_REFERENCE_MISMATCH" };
          if (fragment) transparent = fragment;
          else if (routeSlot) {
            if (external)
              return { ok: false, code: "SOURCE_EXTERNAL_REFERENCE_MISMATCH" };
          } else if (
            !external ||
            JSON.stringify([
              external.origin,
              external.specifier,
              external.exported,
              external.aliases,
              external.members,
              external.wrappers,
            ]) !==
              JSON.stringify([
                node.origin,
                target.specifier,
                target.exported,
                target.aliases,
                target.members,
                target.wrappers,
              ])
          )
            return { ok: false, code: "SOURCE_EXTERNAL_REFERENCE_MISMATCH" };
        } else if (external || routeSlot)
          return { ok: false, code: "SOURCE_EXTERNAL_REFERENCE_MISMATCH" };
      } else if (use || external || routeSlot)
        return { ok: false, code: "SOURCE_USE_MISMATCH" };
      if (use) used++;
      if (external) externalUsed++;
      if (routeSlot) slotsUsed++;
      nodes.push({ source: node, use, external, transparent, routeSlot });
    }
    components.push({
      kind: "source",
      definition,
      roots: roots.map((node) => node.id),
      nodes,
    });
  }
  if (used !== uses.size) return { ok: false, code: "SOURCE_USE_MISMATCH" };
  if (externalUsed !== externalReferences.size)
    return { ok: false, code: "SOURCE_EXTERNAL_REFERENCE_MISMATCH" };
  if (slotsUsed !== routeSlots.size)
    return { ok: false, code: "SOURCE_ROUTE_SLOT_MISMATCH" };
  return {
    ok: true,
    coverage: "source-syntax-only",
    components,
    order,
    cycles,
    limitations: composition.limitations,
  };
}

/** Materialize the checked source plan; the returned syntax is not a rendered or Figma document. */
export function buildSourceDocument(
  input: SourcePagePlanInput,
): SourceDocumentResult {
  const plan = planSourcePages(input);
  if (!plan.ok) return { ok: false, code: "SOURCE_PLAN_INVALID", plan };
  const inventory = buildSourceComponentInventory(
    input.composition,
    input.graph,
  );
  if (!inventory.ok)
    return {
      ok: false,
      code:
        inventory.code === "SOURCE_COMPONENT_GRAPH_INVALID"
          ? "SOURCE_COMPONENT_UNRESOLVED"
          : inventory.code,
    };
  const components: SourceDocumentComponent[] = [];
  for (const item of inventory.components) {
    if (item.kind === "unresolved") return { ok: false, code: item.code };
    components.push({
      definition: item.definition,
      roots: item.roots,
      nodes: item.nodes,
    });
  }
  return { ok: true, plan, components };
}
