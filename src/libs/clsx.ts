// clsx: conditional class composition -> variant set.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ClsxState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const clsxHandler: LibHandler<ClsxState> = {
  kind: "clsx",
  priority: 248,
  detect: (node) => detectedAs(node, "clsx"),
  extract: (node) => ({ kind: "clsx", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "clsx", state.utilities, state.text),
};
