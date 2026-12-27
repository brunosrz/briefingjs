// Quasar (Vue transversal): q-* classes, component + state.
// Labs: transversal (Vue). Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { QuasarState } from "../vtypes/libs.js";
import {
  categoryFrame,
  componentLibState,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const quasarHandler: LibHandler<QuasarState> = {
  kind: "quasar",
  priority: 126,
  detect: (node) =>
    detectedAs(node, "quasar") ||
    hasClassPrefix(node, [
      "q-btn",
      "q-card",
      "q-dialog",
      "q-input",
      "q-select",
      "q-table",
      "q-tabs",
      "q-layout",
      "q-page",
      "q-toolbar",
      "q-list",
      "q-item",
      "q-chip",
      "q-checkbox",
      "q-toggle",
    ]),
  extract: (node) => ({ kind: "quasar", ...componentLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "quasar",
      [
        state.component,
        state.label,
        state.expanded === null
          ? null
          : state.expanded
            ? "expanded"
            : "collapsed",
      ],
      state.text,
    ),
};
