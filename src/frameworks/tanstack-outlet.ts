import type { ComponentId, SourceRouteSlot } from "../vtypes/components.js";
import type {
  MarkupNode,
  MarkupNodeId,
  SourceFunctionResolution,
} from "../vtypes/modules.js";

const directContainers = new Set([
  "div",
  "main",
  "section",
  "article",
  "aside",
  "header",
  "footer",
  "nav",
  "body",
]);

/** Locate a route insertion point from its import contract, without inferring a rendered child. */
export function identifyTanStackOutlet(
  owner: ComponentId,
  node: MarkupNode,
  target: SourceFunctionResolution,
  nodes: ReadonlyMap<MarkupNodeId, MarkupNode>,
  children: ReadonlyMap<MarkupNodeId | null, readonly MarkupNode[]>,
): SourceRouteSlot | null {
  if (
    node.kind !== "element" ||
    target.kind !== "external" ||
    target.specifier !== "@tanstack/react-router" ||
    target.exported !== "Outlet" ||
    target.members.length ||
    target.wrappers.length
  )
    return null;
  if (
    node.attributes.length > 1 ||
    node.attributes.some((a) => a.kind === "spread" || a.name !== "key")
  )
    return null;
  for (const child of children.get(node.id) ?? [])
    if (!(child.kind === "expression" && child.placement === "attribute"))
      return null;
  let direct = node.context === null,
    parent = node.parent;
  const visited = new Set<MarkupNodeId>();
  while (parent !== null) {
    if (visited.has(parent)) {
      direct = false;
      break;
    }
    visited.add(parent);
    const ancestor = nodes.get(parent);
    if (!ancestor) {
      direct = false;
      break;
    }
    if (
      ancestor.context !== null ||
      ancestor.kind === "expression" ||
      (ancestor.kind === "element" && !directContainers.has(ancestor.tag))
    )
      direct = false;
    parent = ancestor.parent;
  }
  return {
    kind: "tanstack-outlet",
    owner,
    tag: node.tag,
    origin: node.origin,
    importOrigin: target.origin,
    aliases: target.aliases,
    placement: direct ? "direct" : "unresolved",
  };
}
