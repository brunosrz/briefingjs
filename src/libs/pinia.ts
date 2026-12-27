// Pinia (Nuxt): store id + state keys driving UI.
// Labs: vue-nuxt. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { PiniaState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, storeLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const piniaHandler: LibHandler<PiniaState> = {
  kind: "pinia",
  priority: 220,
  detect: (node) => detectedAs(node, "pinia"),
  extract: (node) => ({ kind: "pinia", ...storeLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "pinia", [state.store, ...state.keys], state.text),
};
