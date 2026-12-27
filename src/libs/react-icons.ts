// react-icons (Astro island): icon set + name.
// Labs: astro (React island). Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReactIconsState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  iconLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reactIconsHandler: LibHandler<ReactIconsState> = {
  kind: "react-icons",
  priority: 138,
  detect: (node) =>
    detectedAs(node, "react-icons") || hasClassPrefix(node, ["react-icon"]),
  extract: (node) => ({
    kind: "react-icons",
    ...iconLibState(node, "react-icons"),
  }),
  emit: (node, state) =>
    categoryFrame(node, "react-icons", [state.icon, state.label], ""),
};
