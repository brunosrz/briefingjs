import type {
  ComponentGraphInput,
  ComponentGraphResult,
  ComponentId,
  ComponentUse,
  ComponentUseId,
} from "../vtypes/components.js";
import { componentId, useId } from "./identities.js";

function compareIdentityPart(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Identify strongly connected groups without confusing their dependents with cycle members. */
function cyclicGroups(
  remaining: ReadonlySet<ComponentId>,
  dependencies: ReadonlyMap<ComponentId, ReadonlySet<ComponentId>>,
  uses: readonly ComponentUse[],
): {
  readonly components: readonly ComponentId[];
  readonly uses: readonly ComponentUse[];
}[] {
  const ids = [...remaining].sort();
  const reverse = new Map(ids.map((id) => [id, [] as ComponentId[]]));
  for (const id of ids)
    for (const target of dependencies.get(id) ?? [])
      if (remaining.has(target)) reverse.get(target)?.push(id);
  for (const values of reverse.values()) values.sort();
  const seen = new Set<ComponentId>();
  const finish: ComponentId[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const stack: { id: ComponentId; exit: boolean }[] = [{ id, exit: false }];
    while (stack.length) {
      const item = stack.pop();
      if (!item) continue;
      if (item.exit) {
        finish.push(item.id);
        continue;
      }
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      stack.push({ id: item.id, exit: true });
      const targets = [...(dependencies.get(item.id) ?? [])]
        .filter((target) => remaining.has(target))
        .sort()
        .reverse();
      for (const target of targets)
        if (!seen.has(target)) stack.push({ id: target, exit: false });
    }
  }
  const assigned = new Set<ComponentId>();
  const groups: ComponentId[][] = [];
  for (const id of finish.reverse()) {
    if (assigned.has(id)) continue;
    const group: ComponentId[] = [];
    const stack = [id];
    assigned.add(id);
    while (stack.length) {
      const current = stack.pop();
      if (!current) continue;
      group.push(current);
      for (const parent of reverse.get(current) ?? [])
        if (!assigned.has(parent)) {
          assigned.add(parent);
          stack.push(parent);
        }
    }
    group.sort();
    if (group.length > 1 || dependencies.get(id)?.has(id)) groups.push(group);
  }
  groups.sort((a, b) => compareIdentityPart(a[0] ?? "", b[0] ?? ""));
  const membership = new Map<ComponentId, number>();
  groups.forEach((group, index) => {
    for (const id of group) membership.set(id, index);
  });
  const edges = groups.map(() => [] as ComponentUse[]);
  for (const use of uses) {
    const group = membership.get(use.owner);
    if (group !== undefined && group === membership.get(use.target))
      edges[group]?.push(use);
  }
  return groups.map((components, index) => ({
    components,
    uses: edges[index] ?? [],
  }));
}

// Uses point from the composing definition to the definition it instantiates.
export function buildComponentGraph(
  input: ComponentGraphInput,
): ComponentGraphResult {
  const ids = new Set<ComponentId>();
  for (const component of input.components) {
    const origin = component.origin;
    if (
      !origin.file ||
      !origin.symbol ||
      !Number.isSafeInteger(origin.start) ||
      origin.start < 0 ||
      component.id !== componentId(origin.file, origin.symbol, origin.start)
    )
      return { ok: false, code: "COMPONENT_ID_MISMATCH", id: component.id };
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
    const origin = use.origin;
    if (
      !origin.file ||
      !origin.symbol ||
      !Number.isSafeInteger(origin.start) ||
      origin.start < 0 ||
      use.id !== useId(origin.file, origin.symbol, origin.start, use.owner)
    )
      return { ok: false, code: "USE_ID_MISMATCH", id: use.id };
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
        cycles: cyclicGroups(remaining, dependencies, uses),
      };
    for (const id of ready) {
      remaining.delete(id);
      completed.add(id);
      order.push(id);
    }
  }
  return { ok: true, order, usesByComponent };
}
