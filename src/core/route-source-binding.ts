import type { SourceFunction, SourceModuleGraph } from "../vtypes/modules.js";
import type {
  RouteAnalysisLimitation,
  RouteVisualSource,
  TanStackSourceRoute,
} from "../vtypes/routes.js";

type Graph = Extract<SourceModuleGraph, { readonly ok: true }>;
type Module = Graph["modules"][number];
type FunctionCandidate = {
  readonly file: string;
  readonly definition: SourceFunction;
};

/** Resolve explicit identifiers through graph edges; ambiguity and unsupported expressions stay unresolved. */
export function bindRouteSources<
  T extends Pick<TanStackSourceRoute, "component" | "origin">,
>(
  routes: readonly T[],
  graph: Graph,
  limitations: readonly RouteAnalysisLimitation[] = [],
): readonly (T & { readonly visual: RouteVisualSource })[] {
  const modules = new Map(graph.modules.map((module) => [module.file, module]));
  function target(module: Module, specifier: string): Module | null {
    const edges = graph.edges.filter(
      (edge) =>
        edge.from === module.file &&
        edge.specifier === specifier &&
        (edge.kind === "import" || edge.kind === "reexport"),
    );
    const targets = new Set(edges.map((edge) => edge.target));
    if (targets.size !== 1) return null;
    const path = targets.values().next().value;
    return path ? (modules.get(path) ?? null) : null;
  }
  function local(
    module: Module,
    name: string,
    visited: ReadonlySet<string>,
  ): FunctionCandidate[] {
    const key = JSON.stringify([module.file, "local", name]);
    if (visited.has(key)) return [];
    const next = new Set(visited).add(key);
    const candidates = module.analysis.functions
      .filter((fn) => fn.name === name && fn.parentFunctionStart === null)
      .map((definition) => ({ file: module.file, definition }));
    for (const item of module.analysis.imports) {
      for (const binding of item.bindings) {
        if (
          binding.local !== name ||
          binding.typeOnly ||
          binding.kind === "namespace"
        )
          continue;
        const imported = target(module, item.specifier);
        if (imported)
          candidates.push(
            ...exported(
              imported,
              binding.kind === "default" ? "default" : binding.imported,
              next,
            ),
          );
      }
    }
    return candidates;
  }
  function exported(
    module: Module,
    name: string,
    visited: ReadonlySet<string>,
  ): FunctionCandidate[] {
    const key = JSON.stringify([module.file, "export", name]);
    if (visited.has(key)) return [];
    const next = new Set(visited).add(key);
    const candidates: FunctionCandidate[] = [];
    for (const item of module.analysis.exports) {
      if (
        item.kind === "declaration" &&
        item.exported === name &&
        !item.typeOnly &&
        !item.ambient
      ) {
        if (item.local) candidates.push(...local(module, item.local, next));
        else
          candidates.push(
            ...module.analysis.functions
              .filter(
                (fn) =>
                  fn.name === null &&
                  fn.parentFunctionStart === null &&
                  fn.origin.start === item.origin.start,
              )
              .map((definition) => ({ file: module.file, definition })),
          );
      } else if (
        item.kind === "named" &&
        item.exported === name &&
        !item.typeOnly
      ) {
        if (item.from === null)
          candidates.push(...local(module, item.local, next));
        else {
          const imported = target(module, item.from);
          if (imported)
            candidates.push(...exported(imported, item.local, next));
        }
      } else if (
        item.kind === "all" &&
        item.alias === null &&
        !item.typeOnly &&
        name !== "default"
      ) {
        const imported = target(module, item.from);
        if (imported) candidates.push(...exported(imported, name, next));
      }
    }
    return candidates;
  }
  return routes.map((route) => {
    let visual: RouteVisualSource = {
      kind: "unresolved",
      code: "ROUTE_COMPONENT_UNRESOLVED",
    };
    const optionsUnresolved = limitations.some(
      (item) =>
        item.code === "ROUTE_OPTIONS_UNRESOLVED" &&
        item.origin.file === route.origin.file &&
        item.origin.start >= route.origin.start &&
        item.origin.end <= route.origin.end,
    );
    const module = modules.get(route.origin.file);
    if (optionsUnresolved)
      visual = { kind: "unresolved", code: "ROUTE_OPTIONS_UNRESOLVED" };
    else if (module && route.component.kind === "reference") {
      const candidates = local(module, route.component.name, new Set());
      const unique = new Map(
        candidates.map((item) => [
          JSON.stringify([item.file, item.definition.origin.start]),
          item,
        ]),
      );
      if (unique.size > 1)
        visual = { kind: "unresolved", code: "ROUTE_COMPONENT_AMBIGUOUS" };
      else {
        const match = unique.values().next().value;
        if (match) {
          const foundModule = modules.get(match.file);
          const roots =
            foundModule?.analysis.markup
              .filter(
                (node) =>
                  node.functionStart === match.definition.origin.start &&
                  node.parent === null &&
                  node.returnOrigin !== null,
              )
              .map((node) => node.id) ?? [];
          visual = roots.length
            ? {
                kind: "source-function",
                file: match.file,
                name: match.definition.name,
                origin: match.definition.origin,
                roots,
              }
            : {
                kind: "unresolved",
                code: "ROUTE_COMPONENT_MARKUP_UNAVAILABLE",
              };
        }
      }
    }
    return { ...route, visual };
  });
}
