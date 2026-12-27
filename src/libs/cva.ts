// cva (TanStack): variant axes (intent/size) of the component.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { CvaState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const cvaHandler: LibHandler<CvaState> = {
  kind: "cva",
  priority: 250,
  detect: (node) => detectedAs(node, "cva"),
  extract: (node) => ({ kind: "cva", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "cva", state.utilities, state.text),
};
