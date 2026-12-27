// Zustand (TanStack/vinext): store keys/values that drive UI state.
// Labs: tanstack/vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ZustandState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, storeLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const zustandHandler: LibHandler<ZustandState> = {
  kind: "zustand",
  priority: 218,
  detect: (node) => detectedAs(node, "zustand"),
  extract: (node) => ({ kind: "zustand", ...storeLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "zustand", [state.store, ...state.keys], state.text),
};
