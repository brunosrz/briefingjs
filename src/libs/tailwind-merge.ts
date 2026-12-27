// tailwind-merge: conflict-resolved utility set.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TailwindMergeState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tailwindMergeHandler: LibHandler<TailwindMergeState> = {
  kind: "tailwind-merge",
  priority: 252,
  detect: (node) => detectedAs(node, "tailwind-merge"),
  extract: (node) => ({ kind: "tailwind-merge", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "tailwind-merge", state.utilities, state.text),
};
