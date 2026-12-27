// Heroicons (Remix, inline SVG in html): icon name from data/class.
// Labs: remix/html. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { HeroiconsState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  iconLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const heroiconsHandler: LibHandler<HeroiconsState> = {
  kind: "heroicons",
  priority: 132,
  detect: (node) =>
    detectedAs(node, "heroicons") || hasClassPrefix(node, ["heroicon"]),
  extract: (node) => ({
    kind: "heroicons",
    ...iconLibState(node, "heroicons"),
  }),
  emit: (node, state) =>
    categoryFrame(node, "heroicons", [state.icon, state.label], ""),
};
