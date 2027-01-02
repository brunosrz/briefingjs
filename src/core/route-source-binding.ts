import type { SourceModuleGraph } from "../vtypes/modules.js";
import type {
  RouteAnalysisLimitation,
  RouteVisualSource,
  TanStackSourceRoute,
} from "../vtypes/routes.js";
import { createSourceFunctionResolver } from "./source-symbol-resolution.js";

type Graph = Extract<SourceModuleGraph, { readonly ok: true }>;
/** Resolve explicit identifiers through graph edges; ambiguity and unsupported expressions stay unresolved. */
export function bindRouteSources<
  T extends Pick<TanStackSourceRoute, "component" | "origin">,
>(
  routes: readonly T[],
  graph: Graph,
  limitations: readonly RouteAnalysisLimitation[] = [],
): readonly (T & { readonly visual: RouteVisualSource })[] {
  const modules = new Map(graph.modules.map((module) => [module.file, module]));
  const resolve = createSourceFunctionResolver(graph);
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
      const match = resolve(module.file, route.component.name, null);
      if (match.kind === "ambiguous")
        visual = { kind: "unresolved", code: "ROUTE_COMPONENT_AMBIGUOUS" };
      else if (match.kind === "resolved") {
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
              identity: match.identity,
              wrappers: match.wrappers,
              roots,
            }
          : { kind: "unresolved", code: "ROUTE_COMPONENT_MARKUP_UNAVAILABLE" };
      }
    }
    return { ...route, visual };
  });
}
