// NgRx (Angular): feature state driving UI.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { NgrxState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, storeLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const ngrxHandler: LibHandler<NgrxState> = {
  kind: "ngrx",
  priority: 226,
  detect: (node) => detectedAs(node, "ngrx"),
  extract: (node) => ({ kind: "ngrx", ...storeLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "ngrx", [state.store, ...state.keys], state.text),
};
