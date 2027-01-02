import type {
  EventHandlerResolution,
  ResolvedSourceInteraction,
  SourceEventBinding,
} from "../vtypes/interactions.js";
import type { SourceModuleGraph } from "../vtypes/modules.js";
import { createSourceFunctionResolver } from "./source-symbol-resolution.js";

type Graph = Extract<SourceModuleGraph, { readonly ok: true }>;
/** Resolve syntax candidates against lexical bindings; effect and runtime semantics remain unproved. */
export function resolveSourceInteractions(
  graph: Graph,
): readonly ResolvedSourceInteraction[] {
  const resolve = createSourceFunctionResolver(graph);
  function handler(binding: SourceEventBinding): EventHandlerResolution {
    const candidate = binding.handler;
    if (candidate.kind === "missing" || candidate.kind === "dynamic")
      return { kind: candidate.kind };
    if (candidate.kind === "inline") {
      const fn = graph.modules
        .find((module) => module.file === candidate.origin.file)
        ?.analysis.functions.find(
          (item) =>
            item.origin.start === candidate.functionStart &&
            item.origin.end === candidate.origin.end,
        );
      return fn
        ? {
            kind: "inline-function",
            file: candidate.origin.file,
            origin: fn.origin,
          }
        : { kind: "unresolved" };
    }
    const resolved = resolve(
      candidate.origin.file,
      candidate.name,
      binding.scopeStart,
    );
    if (resolved.kind === "resolved")
      return {
        kind: "source-function",
        file: resolved.file,
        identity: resolved.identity,
        origin: resolved.definition.origin,
        wrappers: resolved.wrappers,
      };
    if (resolved.kind === "external")
      return {
        kind: "external",
        specifier: resolved.specifier,
        exported: resolved.exported,
        members: resolved.members,
        aliases: resolved.aliases,
        wrappers: resolved.wrappers,
        origin: resolved.origin,
      };
    return { kind: resolved.kind };
  }
  return graph.modules.flatMap((module) =>
    module.analysis.eventBindings.map((binding) => {
      const resolved = handler(binding);
      const target =
        resolved.kind === "source-function" ||
        resolved.kind === "inline-function"
          ? graph.modules.find((item) => item.file === resolved.file)
          : undefined;
      const start =
        resolved.kind === "source-function" ||
        resolved.kind === "inline-function"
          ? resolved.origin.start
          : null;
      return {
        binding,
        handler: resolved,
        calls:
          target && start !== null
            ? target.analysis.calls.filter((call) => call.scopeStart === start)
            : null,
        writes:
          target && start !== null
            ? target.analysis.writes.filter(
                (write) => write.scopeStart === start,
              )
            : null,
      };
    }),
  );
}
