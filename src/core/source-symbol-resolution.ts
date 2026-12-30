import type {
  SourceFunctionResolution,
  SourceFunctionResolver,
  SourceModuleGraph,
} from "../vtypes/modules.js";

type Graph = Extract<SourceModuleGraph, { readonly ok: true }>;
type Module = Graph["modules"][number];
type Candidate = Omit<
  Extract<SourceFunctionResolution, { readonly kind: "resolved" }>,
  "kind"
>;

/** Resolve explicit source bindings and reexports; never infer by display name. */
export function createSourceFunctionResolver(
  graph: Graph,
): SourceFunctionResolver {
  const modules = new Map(graph.modules.map((module) => [module.file, module]));
  function target(module: Module, specifier: string): Module | null {
    const targets = new Set(
      graph.edges
        .filter(
          (edge) =>
            edge.from === module.file &&
            edge.specifier === specifier &&
            (edge.kind === "import" || edge.kind === "reexport"),
        )
        .map((edge) => edge.target),
    );
    if (targets.size !== 1) return null;
    const path = targets.values().next().value;
    return path ? (modules.get(path) ?? null) : null;
  }
  function local(
    module: Module,
    name: string,
    scopeStart: number | null,
    visited: ReadonlySet<string>,
  ): Candidate[] {
    const key = JSON.stringify([module.file, "local", name, scopeStart]);
    if (visited.has(key)) return [];
    const next = new Set(visited).add(key);
    const pieces = name.split(".");
    const base = pieces[0];
    if (!base) return [];
    function scopedBindings(scope: number | null): readonly Candidate[] | null {
      const bindings = module.analysis.bindings.filter(
        (binding) => binding.name === base && binding.scopeStart === scope,
      );
      if (!bindings.length) return null;
      if (pieces.length !== 1) return [];
      const candidates: Candidate[] = [];
      for (const binding of bindings) {
        const identity = {
          file: module.file,
          symbol: binding.name,
          start: binding.origin.start,
        };
        if (binding.functionStart !== null) {
          const definition = module.analysis.functions.find(
            (fn) => fn.origin.start === binding.functionStart,
          );
          if (!definition) return [];
          candidates.push({
            file: module.file,
            definition,
            identity,
            wrappers: binding.wrappers,
          });
        } else if (binding.reference !== null) {
          const referenced = local(module, binding.reference, scope, next);
          if (!referenced.length) return [];
          candidates.push(
            ...referenced.map((item) =>
              binding.wrappers.length
                ? {
                    ...item,
                    identity,
                    wrappers: [...binding.wrappers, ...item.wrappers],
                  }
                : item,
            ),
          );
        } else return [];
      }
      return candidates;
    }
    let scope = scopeStart;
    while (scope !== null) {
      const found = scopedBindings(scope);
      if (found !== null) return [...found];
      const parent = module.analysis.functions.find(
        (fn) => fn.origin.start === scope,
      );
      if (!parent) return [];
      scope = parent.parentFunctionStart;
    }
    const top = scopedBindings(null);
    const candidates = top === null ? [] : [...top];
    if (top !== null) return candidates;
    for (const item of module.analysis.imports) {
      for (const binding of item.bindings) {
        if (binding.local !== pieces[0] || binding.typeOnly) continue;
        const imported = target(module, item.specifier);
        if (!imported) continue;
        if (binding.kind === "namespace" && pieces.length === 2 && pieces[1])
          candidates.push(...exported(imported, pieces[1], next));
        else if (binding.kind !== "namespace" && pieces.length === 1)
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
  ): Candidate[] {
    const key = JSON.stringify([module.file, "export", name]);
    if (visited.has(key)) return [];
    const next = new Set(visited).add(key);
    const candidates: Candidate[] = [];
    for (const item of module.analysis.exports) {
      if (
        item.kind === "declaration" &&
        item.exported === name &&
        !item.typeOnly &&
        !item.ambient
      ) {
        if (item.local)
          candidates.push(...local(module, item.local, null, next));
        else
          candidates.push(
            ...module.analysis.functions
              .filter(
                (fn) =>
                  fn.name === null &&
                  fn.parentFunctionStart === null &&
                  fn.origin.start === item.origin.start,
              )
              .map((definition) => ({
                file: module.file,
                definition,
                identity: {
                  file: module.file,
                  symbol: "<default>",
                  start: item.origin.start,
                },
                wrappers: [],
              })),
          );
      } else if (
        item.kind === "named" &&
        item.exported === name &&
        !item.typeOnly
      ) {
        if (item.from === null)
          candidates.push(...local(module, item.local, null, next));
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
  return (file, name, scopeStart): SourceFunctionResolution => {
    const module = modules.get(file);
    if (!module) return { kind: "unresolved" };
    const unique = new Map(
      local(module, name, scopeStart, new Set()).map((item) => [
        JSON.stringify([
          item.identity.file,
          item.identity.symbol,
          item.identity.start,
        ]),
        item,
      ]),
    );
    if (unique.size > 1) return { kind: "ambiguous" };
    const candidate = unique.values().next().value;
    return candidate
      ? { kind: "resolved", ...candidate }
      : { kind: "unresolved" };
  };
}
