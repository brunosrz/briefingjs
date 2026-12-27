// Lucide Solid (SolidStart): same icon names, Solid rendering.
// Labs: solid. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { LucideSolidState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  iconLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const lucideSolidHandler: LibHandler<LucideSolidState> = {
  kind: "lucide-solid",
  priority: 142,
  detect: (node) =>
    detectedAs(node, "lucide-solid") || hasClassPrefix(node, ["lucide"]),
  extract: (node) => ({
    kind: "lucide-solid",
    ...iconLibState(node, "lucide-solid"),
  }),
  emit: (node, state) =>
    categoryFrame(node, "lucide-solid", [state.icon, state.label], ""),
};
