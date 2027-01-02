import { stateId } from "../core/identities.js";
import { createSourceFunctionResolver } from "../core/source-symbol-resolution.js";
import type { SourceModuleGraph } from "../vtypes/modules.js";
import type {
  ReactState,
  SourceStateDiscovery,
  SourceStateUpdate,
  StateValue,
} from "../vtypes/states.js";

/** Recognizes direct useState imports and setter calls, without inferring runtime effects. */
export function discoverReactState(
  graph: Extract<SourceModuleGraph, { readonly ok: true }>,
): SourceStateDiscovery {
  const resolve = createSourceFunctionResolver(graph);
  const states: ReactState[] = [];
  const updates: SourceStateUpdate[] = [];
  for (const module of graph.modules) {
    const byOrigin = new Map<number, ReactState>();
    for (const pair of module.analysis.pairCalls) {
      const hook = resolve(module.file, pair.callee.text, pair.scopeStart);
      if (
        hook.kind !== "external" ||
        hook.specifier !== "react" ||
        hook.wrappers.length ||
        !(
          (hook.exported === "useState" && hook.members.length === 0) ||
          (hook.exported === "default" &&
            hook.members.length === 1 &&
            hook.members[0] === "useState")
        )
      )
        continue;
      const state: ReactState = {
        id: stateId(module.file, pair.setter.name, pair.setter.origin.start),
        framework: "react",
        valueName: pair.value.name,
        setterName: pair.setter.name,
        setterOrigin: pair.setter.origin,
        hookOrigin: pair.callee.origin,
        initial: pair.initial,
      };
      states.push(state);
      byOrigin.set(pair.setter.origin.start, state);
    }
    const scopes = new Map<
      string,
      (typeof module.analysis.bindings)[number][]
    >();
    for (const binding of module.analysis.bindings) {
      const key = JSON.stringify([binding.scopeStart, binding.name]);
      const entries = scopes.get(key) ?? [];
      entries.push(binding);
      scopes.set(key, entries);
    }
    const parents = new Map(
      module.analysis.functions.map((fn) => [
        fn.origin.start,
        fn.parentFunctionStart,
      ]),
    );
    for (const call of module.analysis.calls) {
      let scope = call.scopeStart;
      let state: ReactState | undefined;
      while (true) {
        const found = scopes.get(JSON.stringify([scope, call.callee.text]));
        if (found) {
          if (found.length === 1 && found[0])
            state = byOrigin.get(found[0].origin.start);
          break;
        }
        if (scope === null || !parents.has(scope)) break;
        scope = parents.get(scope) ?? null;
      }
      if (!state) continue;
      const arg = call.arguments[0];
      const argument: StateValue = !arg
        ? { kind: "missing" }
        : arg.kind === "literal"
          ? { kind: "string", value: arg.value, origin: arg.origin }
          : { kind: "expression", origin: arg.origin };
      updates.push({ state: state.id, origin: call.origin, argument });
    }
  }
  return { states, updates };
}
