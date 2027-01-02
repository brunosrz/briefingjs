import type {
  SourceFunctionResolution,
  SourceFunctionResolver,
  SourceModuleGraph,
  SourceSpan,
} from "../vtypes/modules.js";

type Graph = Extract<SourceModuleGraph, { readonly ok: true }>;
type Module = Graph["modules"][number];
type Candidate = Extract<
  SourceFunctionResolution,
  { readonly kind: "resolved" | "external" }
>;

/** Resolve source bindings and reexports; external package symbols remain explicit evidence. */
export function createSourceFunctionResolver(
  graph: Graph,
): SourceFunctionResolver {
  const modules = new Map(graph.modules.map((module) => [module.file, module]));
  function target(
    module: Module,
    specifier: string,
    name: string,
    origin: SourceSpan,
    visited: ReadonlySet<string>,
  ): Candidate[] {
    const edges = graph.edges.filter(
      (edge) =>
        edge.from === module.file &&
        edge.specifier === specifier &&
        (edge.kind === "import" || edge.kind === "reexport"),
    );
    const targets = new Set(edges.map((edge) => edge.target));
    if (targets.size !== 1) return [];
    const path = targets.values().next().value;
    if (!path) return [];
    const imported = modules.get(path);
    if (imported) return exported(imported, name, visited);
    if (edges.every((edge) => edge.resolution.external))
      return [
        {
          kind: "external",
          specifier,
          exported: name,
          origin,
          aliases: [],
          members: [],
          wrappers: [],
        },
      ];
    return [];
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
            kind: "resolved",
            file: module.file,
            definition,
            identity,
            wrappers: binding.wrappers,
          });
        } else if (binding.reference !== null) {
          const referenced = local(module, binding.reference, scope, next);
          if (!referenced.length) return [];
          candidates.push(
            ...referenced.map((item): Candidate => {
              if (item.kind === "external")
                return {
                  ...item,
                  aliases: [identity, ...item.aliases],
                  wrappers: [...binding.wrappers, ...item.wrappers],
                };
              return binding.wrappers.length
                ? {
                    ...item,
                    identity,
                    wrappers: [...binding.wrappers, ...item.wrappers],
                  }
                : item;
            }),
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
    if (top !== null) return [...top];
    const candidates: Candidate[] = [];
    for (const item of module.analysis.imports) {
      for (const binding of item.bindings) {
        if (binding.local !== base || binding.typeOnly) continue;
        if (binding.kind === "namespace" && pieces.length === 2 && pieces[1])
          candidates.push(
            ...target(module, item.specifier, pieces[1], item.origin, next),
          );
        else if (binding.kind !== "namespace" && pieces.length === 1)
          candidates.push(
            ...target(
              module,
              item.specifier,
              binding.kind === "default" ? "default" : binding.imported,
              item.origin,
              next,
            ),
          );
        else if (binding.kind !== "namespace" && pieces.length > 1) {
          const root =
            binding.kind === "default" ? "default" : binding.imported;
          for (const candidate of target(
            module,
            item.specifier,
            root,
            item.origin,
            next,
          )) {
            if (candidate.kind === "external")
              candidates.push({
                ...candidate,
                members: [...candidate.members, ...pieces.slice(1)],
              });
          }
        }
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
              .map(
                (definition): Candidate => ({
                  kind: "resolved",
                  file: module.file,
                  definition,
                  identity: {
                    file: module.file,
                    symbol: "<default>",
                    start: item.origin.start,
                  },
                  wrappers: [],
                }),
              ),
          );
      } else if (
        item.kind === "named" &&
        item.exported === name &&
        !item.typeOnly
      ) {
        if (item.from === null)
          candidates.push(...local(module, item.local, null, next));
        else {
          const referenced = target(
            module,
            item.from,
            item.local,
            item.origin,
            next,
          );
          const alias = {
            file: module.file,
            symbol: item.exported,
            start: item.origin.start,
          };
          candidates.push(
            ...referenced.map(
              (entry): Candidate =>
                entry.kind === "external"
                  ? { ...entry, aliases: [alias, ...entry.aliases] }
                  : entry,
            ),
          );
        }
      } else if (
        item.kind === "all" &&
        item.alias === null &&
        !item.typeOnly &&
        name !== "default"
      )
        candidates.push(...target(module, item.from, name, item.origin, next));
    }
    return candidates;
  }
  return (file, name, scopeStart): SourceFunctionResolution => {
    const module = modules.get(file);
    if (!module) return { kind: "unresolved" };
    const unique = new Map(
      local(module, name, scopeStart, new Set()).map((item) => [
        JSON.stringify(
          item.kind === "resolved"
            ? [
                item.kind,
                item.identity.file,
                item.identity.symbol,
                item.identity.start,
              ]
            : [
                item.kind,
                item.specifier,
                item.exported,
                item.aliases,
                item.members,
              ],
        ),
        item,
      ]),
    );
    if (unique.size > 1) return { kind: "ambiguous" };
    return unique.values().next().value ?? { kind: "unresolved" };
  };
}
