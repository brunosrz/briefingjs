// RxJS (Angular): stream latest value driving UI.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { RxjsState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, storeLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const rxjsHandler: LibHandler<RxjsState> = {
  kind: "rxjs",
  priority: 228,
  detect: (node) => detectedAs(node, "rxjs"),
  extract: (node) => ({ kind: "rxjs", ...storeLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "rxjs", [state.store, ...state.keys], state.text),
};
