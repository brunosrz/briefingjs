import type {
  SourceViteCorrelation,
  SourceViteLink,
  SourceViteUnobserved,
  ViteModuleObservation,
  ViteObservationSnapshot,
  ViteOnlyLink,
} from "../vtypes/builders.js";
import type { SourceGraphEdge, SourceModuleGraph } from "../vtypes/modules.js";

function runtimeKind(edge: SourceGraphEdge): "static" | "dynamic" | null {
  if (
    edge.kind === "import" ||
    edge.kind === "reexport" ||
    edge.kind === "stylesheet-import"
  )
    return "static";
  if (edge.kind === "dynamic-import") return "dynamic";
  return null;
}

export function correlateViteModules(
  source: Extract<SourceModuleGraph, { readonly ok: true }>,
  vite: ViteObservationSnapshot,
): SourceViteCorrelation {
  if (!vite.ok || vite.failures.length > 0)
    return { ok: false, code: "VITE_OBSERVATION_INCOMPLETE" };
  const confirmed: SourceViteLink[] = [];
  const unobserved: SourceViteUnobserved[] = [];
  const builderOnly: ViteOnlyLink[] = [];
  const sourceEdges = source.edges.filter((edge) => runtimeKind(edge) !== null);
  const sourceFiles = new Set(
    [...source.modules, ...source.stylesheets].map((entry) => entry.file),
  );
  const modulesById = new Map<string, ViteModuleObservation[]>();
  const targetsByModule = new Map<
    ViteModuleObservation,
    { static: Set<string>; dynamic: Set<string> }
  >();
  for (const module of vite.modules) {
    const group = modulesById.get(module.id);
    if (group) group.push(module);
    else modulesById.set(module.id, [module]);
    targetsByModule.set(module, {
      static: new Set(module.importedIds),
      dynamic: new Set(module.dynamicallyImportedIds),
    });
  }
  const edgeKey = (from: string, target: string, kind: "static" | "dynamic") =>
    JSON.stringify([from, target, kind]);
  const sourceEdgeKeys = new Set(
    sourceEdges.flatMap((edge) => {
      const kind = runtimeKind(edge);
      return kind ? [edgeKey(edge.from, edge.target, kind)] : [];
    }),
  );
  const modulesUnobserved = [...source.modules, ...source.stylesheets]
    .filter((entry) => !modulesById.has(entry.file))
    .map((entry) => entry.file)
    .sort();
  const modulesBuilderOnly = vite.modules
    .filter((module) => !sourceFiles.has(module.id))
    .map((module) => ({ id: module.id, environment: module.environment }));

  for (const edge of sourceEdges) {
    const modules = modulesById.get(edge.from) ?? [];
    if (!modules.length) {
      unobserved.push({
        from: edge.from,
        target: edge.target,
        kind: edge.kind,
        origin: edge.origin,
        environment: null,
        reason: "SOURCE_MODULE_NOT_OBSERVED",
      });
      continue;
    }
    for (const module of modules) {
      const targets = targetsByModule.get(module);
      const link: SourceViteLink = {
        from: edge.from,
        target: edge.target,
        kind: edge.kind,
        origin: edge.origin,
        environment: module.environment,
      };
      const matched =
        runtimeKind(edge) === "dynamic"
          ? targets?.dynamic.has(edge.target)
          : targets?.static.has(edge.target);
      if (matched) confirmed.push(link);
      else unobserved.push({ ...link, reason: "TARGET_NOT_OBSERVED" });
    }
  }
  for (const module of vite.modules) {
    for (const [kind, targets] of [
      ["static", module.importedIds],
      ["dynamic", module.dynamicallyImportedIds],
    ] as const) {
      for (const target of targets) {
        if (!sourceEdgeKeys.has(edgeKey(module.id, target, kind))) {
          builderOnly.push({
            from: module.id,
            target,
            kind,
            environment: module.environment,
          });
        }
      }
    }
  }
  return {
    ok: true,
    coverage:
      unobserved.length ||
      builderOnly.length ||
      modulesUnobserved.length ||
      modulesBuilderOnly.length ||
      source.limitations.length
        ? "partial"
        : "matched",
    confirmed,
    unobserved,
    builderOnly,
    modulesUnobserved,
    modulesBuilderOnly,
  };
}
