// Tabler Icons (Angular, inline in html): icon name typed.
// Labs: angular/html. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TablerState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  iconLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tablerHandler: LibHandler<TablerState> = {
  kind: "tabler",
  priority: 136,
  detect: (node) =>
    detectedAs(node, "tabler") || hasClassPrefix(node, ["tabler-icon", "ti-"]),
  extract: (node) => ({ kind: "tabler", ...iconLibState(node, "tabler") }),
  emit: (node, state) =>
    categoryFrame(node, "tabler", [state.icon, state.label], ""),
};
