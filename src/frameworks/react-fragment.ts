import type {
  MarkupNode,
  SourceFunctionResolution,
} from "../vtypes/modules.js";
import type { SourceTransparentGroup } from "../vtypes/source-document.js";

/** Recognize the React import contract, not a component merely named Fragment. */
export function identifyReactFragment(
  node: MarkupNode,
  target: SourceFunctionResolution,
): SourceTransparentGroup | null {
  if (
    node.kind !== "element" ||
    target.kind !== "external" ||
    target.specifier !== "react" ||
    target.wrappers.length !== 0
  )
    return null;
  const named = target.exported === "Fragment" && target.members.length === 0;
  const defaultMember =
    target.exported === "default" &&
    target.members.length === 1 &&
    target.members[0] === "Fragment";
  if (!named && !defaultMember) return null;
  if (
    node.attributes.length > 1 ||
    node.attributes.some(
      (attribute) => attribute.kind === "spread" || attribute.name !== "key",
    )
  )
    return null;
  return {
    kind: "react-fragment",
    importOrigin: target.origin,
    aliases: target.aliases,
    form: named ? "named-or-namespace" : "default-member",
  };
}
