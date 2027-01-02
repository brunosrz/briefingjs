import type { ComponentId } from "../vtypes/components.js";
import type {
  RouteVisualSource,
  TanStackSourceRoute,
} from "../vtypes/routes.js";
import type {
  DynamicRoutePattern,
  SourcePagePlan,
  SourcePagePlanInput,
  SourcePagePlanResult,
  SourcePlanDiagnostic,
} from "../vtypes/source-plan.js";
import { buildComponentGraph } from "./component-graph.js";
import { componentId } from "./identities.js";
import { buildSourceComposition } from "./source-composition.js";
import { createSourceFunctionResolver } from "./source-symbol-resolution.js";

/** Structural source plan only: visual measurement and Figma emission remain separate gates. */
export function planSourcePages(
  input: SourcePagePlanInput,
): SourcePagePlanResult {
  const diagnostics: SourcePlanDiagnostic[] = [];
  const pages: SourcePagePlan[] = [];
  const dynamicPatterns: DynamicRoutePattern[] = [];
  const components = new Set(
    input.composition.components.map((item) => item.id),
  );
  const check = buildComponentGraph({
    components: input.composition.components,
    uses: input.composition.uses,
  });
  if (
    !check.ok ||
    input.composition.order === null ||
    input.composition.limitations.length ||
    input.composition.externalReferences.length
  ) {
    diagnostics.push({
      code: "COMPONENT_GRAPH_INCOMPLETE",
      route: null,
      origin: null,
    });
  }
  const owners = new Map<
    string,
    ((typeof input.routes)[number] | (typeof input.layouts)[number])[]
  >();
  for (const owner of [...input.routes, ...input.layouts]) {
    const group = owners.get(owner.origin.file) ?? [];
    group.push(owner);
    owners.set(owner.origin.file, group);
  }
  const resolve = createSourceFunctionResolver(input.graph);
  // Reconstruct from source so a valid hash cannot authenticate invented or omitted nodes.
  const expected = buildSourceComposition(
    [...input.routes, ...input.layouts],
    input.graph,
  );
  for (const limitation of expected.limitations) {
    diagnostics.push({
      code: limitation.code,
      route: null,
      origin: limitation.origin,
      subject: limitation.tag,
    });
  }
  const same = (left: readonly string[], right: readonly string[]): boolean =>
    left.length === right.length &&
    new Set(left).size === left.length &&
    left.every((item) => right.includes(item));
  if (
    !same(
      input.composition.components.map((item) => JSON.stringify(item)),
      expected.components.map((item) => JSON.stringify(item)),
    )
  )
    diagnostics.push({
      code: "COMPONENT_SOURCE_MISMATCH",
      route: null,
      origin: null,
    });
  if (
    !same(
      input.composition.uses.map((item) => JSON.stringify(item)),
      expected.uses.map((item) => JSON.stringify(item)),
    )
  )
    diagnostics.push({
      code: "COMPONENT_USE_SOURCE_MISMATCH",
      route: null,
      origin: null,
    });
  if (
    !same(
      input.composition.routeSlots.map((item) => JSON.stringify(item)),
      expected.routeSlots.map((item) => JSON.stringify(item)),
    )
  )
    diagnostics.push({
      code: "ROUTE_OUTLET_SOURCE_MISMATCH",
      route: null,
      origin: null,
    });
  if (
    expected.limitations.length ||
    expected.externalReferences.length ||
    expected.order === null
  )
    diagnostics.push({
      code: "COMPONENT_GRAPH_INCOMPLETE",
      route: null,
      origin: null,
    });
  function visualId(
    owner: Pick<TanStackSourceRoute, "component" | "origin"> & {
      readonly visual: RouteVisualSource;
    },
    route: string,
  ): ComponentId | null {
    const visual = owner.visual;
    if (visual.kind !== "source-function") {
      diagnostics.push({
        code: "ROUTE_COMPONENT_UNRESOLVED",
        route,
        origin: null,
      });
      return null;
    }
    const identity = visual.identity;
    const resolved =
      owner.component.kind === "reference"
        ? resolve(owner.origin.file, owner.component.name, null)
        : { kind: "unresolved" as const };
    if (
      resolved.kind !== "resolved" ||
      resolved.file !== visual.file ||
      resolved.definition.origin.start !== visual.origin.start ||
      resolved.definition.origin.end !== visual.origin.end ||
      resolved.definition.name !== visual.name ||
      resolved.identity.file !== identity.file ||
      resolved.identity.symbol !== identity.symbol ||
      resolved.identity.start !== identity.start ||
      JSON.stringify(resolved.wrappers) !== JSON.stringify(visual.wrappers)
    ) {
      diagnostics.push({
        code: "ROUTE_COMPONENT_ID_MISMATCH",
        route,
        origin: owner.origin,
      });
      return null;
    }
    const module = input.graph.modules.find(
      (entry) => entry.file === visual.file,
    );
    const fn = module?.analysis.functions.find(
      (item) =>
        item.origin.start === visual.origin.start &&
        item.origin.end === visual.origin.end,
    );
    const expected =
      module?.analysis.markup
        .filter(
          (node) =>
            node.parent === null &&
            node.functionStart === visual.origin.start &&
            node.returnOrigin !== null,
        )
        .map((node) => node.id) ?? [];
    const provided = new Set(visual.roots);
    if (
      !fn ||
      !expected.length ||
      provided.size !== visual.roots.length ||
      provided.size !== expected.length ||
      expected.some((id) => !provided.has(id))
    ) {
      diagnostics.push({
        code: "ROUTE_MARKUP_ID_MISMATCH",
        route,
        origin: visual.origin,
      });
      return null;
    }
    const id = componentId(identity.file, identity.symbol, identity.start);
    if (!components.has(id)) {
      diagnostics.push({
        code: "ROUTE_COMPONENT_NOT_IN_GRAPH",
        route,
        origin: visual.origin,
      });
      return null;
    }
    return id;
  }
  const paths = new Set<string>();
  for (const route of input.routes) {
    const manifest = route.manifest;
    if (!manifest || !manifest.fullPath.startsWith("/")) {
      diagnostics.push({
        code: "ROUTE_URL_UNRESOLVED",
        route: route.id,
        origin: route.origin,
      });
      continue;
    }
    const path = manifest.fullPath;
    if (route.availability === "parameterized" || path.includes("$")) {
      dynamicPatterns.push({ id: route.id, path, origin: route.origin });
      continue;
    }
    if (paths.has(path))
      diagnostics.push({
        code: "ROUTE_PATH_AMBIGUOUS",
        route: route.id,
        origin: route.origin,
      });
    paths.add(path);
    const component = visualId(route, route.id);
    const ancestors: ComponentId[] = [];
    const visited = new Set([route.origin.file]);
    let parent = manifest.parent;
    if (!parent)
      diagnostics.push({
        code: "ROUTE_PARENT_UNRESOLVED",
        route: route.id,
        origin: manifest.origin,
      });
    while (parent) {
      if (visited.has(parent.file)) {
        diagnostics.push({
          code: "ROUTE_PARENT_CYCLE",
          route: route.id,
          origin: manifest.origin,
        });
        break;
      }
      visited.add(parent.file);
      const matches = owners.get(parent.file) ?? [];
      if (matches.length !== 1 || !matches[0]) {
        diagnostics.push({
          code: "ROUTE_PARENT_UNRESOLVED",
          route: route.id,
          origin: manifest.origin,
        });
        break;
      }
      const owner = matches[0];
      const id = visualId(owner, route.id);
      if (id) ancestors.unshift(id);
      if ("manifest" in owner) {
        parent = owner.manifest?.parent ?? null;
        if (!parent)
          diagnostics.push({
            code: "ROUTE_PARENT_UNRESOLVED",
            route: route.id,
            origin: owner.origin,
          });
      } else parent = null;
    }
    const layoutSlots: SourcePagePlan["layoutSlots"][number][] = [];
    if (component) {
      const chain = [...ancestors, component];
      for (let index = 0; index < chain.length - 1; index++) {
        const owner = chain[index],
          target = chain[index + 1];
        if (!owner || !target) continue;
        const slots = expected.routeSlots.filter(
          (slot) => slot.owner === owner,
        );
        if (
          slots.length !== 1 ||
          !slots[0] ||
          slots[0].placement !== "direct"
        ) {
          diagnostics.push({
            code: "ROUTE_OUTLET_UNRESOLVED",
            route: route.id,
            origin: slots[0]?.origin ?? manifest.origin,
          });
        } else layoutSlots.push({ owner, target, origin: slots[0].origin });
      }
      const leafSlots = expected.routeSlots.filter(
        (slot) => slot.owner === component,
      );
      if (leafSlots.length)
        diagnostics.push({
          code: "ROUTE_OUTLET_UNRESOLVED",
          route: route.id,
          origin: leafSlots[0]?.origin ?? route.origin,
        });
    }
    if (component)
      pages.push({
        id: route.id,
        path,
        origin: route.origin,
        component,
        layouts: ancestors,
        layoutSlots,
        frames: [
          { breakpoint: "mobile", width: 390, measurement: "unmeasured" },
          { breakpoint: "tablet", width: 834, measurement: "unmeasured" },
          { breakpoint: "wide", width: 1440, measurement: "unmeasured" },
        ],
      });
  }
  if (!pages.length && !diagnostics.length)
    diagnostics.push({ code: "NO_CONCRETE_ROUTES", route: null, origin: null });
  if (diagnostics.length || !check.ok || input.composition.order === null)
    return { ok: false, diagnostics };
  return { ok: true, pages, dynamicPatterns, componentOrder: check.order };
}
