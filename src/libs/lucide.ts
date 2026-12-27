// Lucide icons (labs/tanstack real dep; solid/svelte variants planned): SVG inline already captured, handler keeps the icon name typed.

import type { LucideState } from "../vtypes/libs.js";
import { libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const lucideHandler: LibHandler<LucideState> = {
  kind: "lucide",
  priority: 92,
  detect: (node) => node.classes.includes("lucide"),
  extract: (node) => ({
    kind: "lucide",
    icon: (
      node.classes.find((name) => name.startsWith("lucide-")) ?? "lucide"
    ).replace("lucide-", ""),
    label: titleOf(node),
  }),
  emit: (node, state) =>
    libFrame(
      node,
      "lucide",
      [],
      node.children.length > 0
        ? node.children
        : [
            textNode(
              "span",
              "lib-lucide-icon",
              state.label ? `${state.icon} (${state.label})` : state.icon,
              { "font-size": "12px" },
            ),
          ],
    ),
};
