// PrimeVue (labs/vue-nuxt real dep): p-* component classes; component name + expanded state are lib state.

import type { PrimeVueState } from "../vtypes/libs.js";
import {
  attr,
  collectText,
  detectedAs,
  libFrame,
  textNode,
  titleOf,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

function componentOf(classes: readonly string[]): string {
  const found = classes.find(
    (name) => name.startsWith("p-") && !name.includes("--"),
  );
  return found ?? "primevue";
}

export const primeVueHandler: LibHandler<PrimeVueState> = {
  kind: "primevue",
  priority: 82,
  detect: (node) =>
    detectedAs(node, "primevue") ||
    node.classes.some((name) =>
      [
        "p-button",
        "p-dialog",
        "p-dropdown",
        "p-inputtext",
        "p-datatable",
        "p-card",
        "p-menu",
        "p-tabview",
        "p-accordion",
        "p-checkbox",
        "p-radiobutton",
        "p-calendar",
        "p-toast",
        "p-toolbar",
        "p-panel",
        "p-splitter",
        "p-tree",
        "p-paginator",
      ].includes(name),
    ),
  extract: (node) => ({
    kind: "primevue",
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
      "primevue",
      [],
      [
        textNode(
          "p",
          "lib-primevue-meta",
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
        textNode("p", "lib-primevue-text", state.text, { "font-size": "12px" }),
      ],
    ),
};
