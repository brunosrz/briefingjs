// Iconify (labs/vue-nuxt real dep, @iconify/vue + lucide set): icon name in data-icon, kept typed.

import type { IconifyState } from "../vtypes/libs.js";
import { attr, libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const iconifyHandler: LibHandler<IconifyState> = {
  kind: "iconify",
  priority: 94,
  detect: (node) =>
    attr(node, "data-icon") !== null || node.classes.includes("iconify"),
  extract: (node) => ({
    kind: "iconify",
    icon: attr(node, "data-icon") ?? "iconify",
    label: titleOf(node),
  }),
  emit: (node, state) =>
    libFrame(
      node,
      "iconify",
      [],
      [
        textNode(
          "span",
          "lib-iconify-icon",
          state.label ? `${state.icon} (${state.label})` : state.icon,
          { "font-size": "12px" },
        ),
      ],
    ),
};
