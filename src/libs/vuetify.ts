// Vuetify (labs/vue-nuxt real dep): v-* component classes; component name + expanded state are lib state.

import type { VuetifyState } from "../vtypes/libs.js";
import { attr, collectText, libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

function componentOf(classes: readonly string[]): string {
  const found = classes.find(
    (name) => name.startsWith("v-") && !name.includes("--"),
  );
  return found ?? "vuetify";
}

export const vuetifyHandler: LibHandler<VuetifyState> = {
  kind: "vuetify",
  priority: 84,
  detect: (node) =>
    node.classes.some((name) =>
      /^v-(btn|card|dialog|menu|list|tabs|text-field|select|checkbox|switch|app|main|container|row|col|icon|chip|alert|toolbar|navigation-drawer)(-|$)/.test(
        name,
      ),
    ) || attr(node, "data-briefingjs-reconhecido") === "vuetify",
  extract: (node) => ({
    kind: "vuetify",
    component: componentOf(node.classes),
    label: titleOf(node),
    expanded:
      attr(node, "aria-expanded") === null
        ? null
        : attr(node, "aria-expanded") === "true",
    text: collectText(node),
  }),
  emit: (node, state) =>
    libFrame(
      node,
      "vuetify",
      [],
      [
        textNode(
          "p",
          "lib-vuetify-meta",
          [
            state.component,
            state.label,
            state.expanded === null
              ? null
              : state.expanded
                ? "expanded"
                : "collapsed",
          ]
            .filter((part): part is string => part !== null)
            .join(" · "),
          { "font-size": "12px" },
        ),
        textNode("p", "lib-vuetify-text", state.text, { "font-size": "12px" }),
      ],
    ),
};
