// @react-symbols/icons (TanStack): symbol name + fill/weight.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReactSymbolsState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  iconLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reactSymbolsHandler: LibHandler<ReactSymbolsState> = {
  kind: "react-symbols",
  priority: 140,
  detect: (node) =>
    detectedAs(node, "react-symbols") ||
    hasClassPrefix(node, ["material-symbols", "react-symbols"]),
  extract: (node) => ({
    kind: "react-symbols",
    ...iconLibState(node, "react-symbols"),
  }),
  emit: (node, state) =>
    categoryFrame(node, "react-symbols", [state.icon, state.label], ""),
};
