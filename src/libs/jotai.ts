// Jotai (transversal): atom values driving UI.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { JotaiState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, storeLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const jotaiHandler: LibHandler<JotaiState> = {
  kind: "jotai",
  priority: 224,
  detect: (node) => detectedAs(node, "jotai"),
  extract: (node) => ({ kind: "jotai", ...storeLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "jotai", [state.store, ...state.keys], state.text),
};
