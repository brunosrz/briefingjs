// Phosphor (TanStack): weight variant + icon name.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { PhosphorState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  iconLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const phosphorHandler: LibHandler<PhosphorState> = {
  kind: "phosphor",
  priority: 134,
  detect: (node) =>
    detectedAs(node, "phosphor") || hasClassPrefix(node, ["ph-", "phosphor"]),
  extract: (node) => ({ kind: "phosphor", ...iconLibState(node, "phosphor") }),
  emit: (node, state) =>
    categoryFrame(node, "phosphor", [state.icon, state.label], ""),
};
