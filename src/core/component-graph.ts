import type {
  ComponentGraphInput,
  ComponentGraphResult,
  ComponentId,
  ComponentUse,
  ComponentUseId,
} from "../vtypes/components.js";

function compareIdentityPart(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Uses point from the composing definition to the definition it instantiates.
export function buildComponentGraph(
  input: ComponentGraphInput,
): ComponentGraphResult {
  const ids = new Set<ComponentId>();
  for (const component of input.components) {
    if (ids.has(component.id))
      return { ok: false, code: "DUPLICATE_COMPONENT", id: component.id };
    ids.add(component.id);
  }

  const useIds = new Set<ComponentUseId>();
  const uses = [...input.uses].sort(
    (a, b) =>
      compareIdentityPart(a.origin.file, b.origin.file) ||
      compareIdentityPart(a.origin.symbol, b.origin.symbol) ||
      a.origin.start - b.origin.start ||
      compareIdentityPart(a.id, b.id),
  );
  const usesByComponent = new Map<ComponentId, ComponentUse[]>();
  const dependencies = new Map<ComponentId, Set<ComponentId>>();
  for (const id of [...ids].sort()) {
    usesByComponent.set(id, []);
    dependencies.set(id, new Set());
  }
  for (const use of uses) {
    if (useIds.has(use.id))
      return { ok: false, code: "DUPLICATE_USE", id: use.id };
    useIds.add(use.id);
    if (!ids.has(use.owner))
      return { ok: false, code: "UNKNOWN_OWNER", id: use.id };
    if (!ids.has(use.target))
      return { ok: false, code: "UNKNOWN_TARGET", id: use.id };
    usesByComponent.get(use.target)?.push(use);
    dependencies.get(use.owner)?.add(use.target);
  }

  const order: ComponentId[] = [];
  const completed = new Set<ComponentId>();
  const remaining = new Set(ids);
  while (remaining.size) {
    const ready = [...remaining]
      .filter((id) =>
        [...(dependencies.get(id) ?? [])].every((dependency) =>
          completed.has(dependency),
        ),
      )
      .sort();
    if (!ready.length)
      return {
        ok: false,
        code: "COMPOSITION_CYCLE",
        blockedComponents: [...remaining].sort(),
      };
    for (const id of ready) {
      remaining.delete(id);
      completed.add(id);
      order.push(id);
    }
  }
  return { ok: true, order, usesByComponent };
}
