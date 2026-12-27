// React Three Fiber (transversal): scene graph over Three.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReactThreeFiberState } from "../vtypes/libs.js";
import {
  canvas3dLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reactThreeFiberHandler: LibHandler<ReactThreeFiberState> = {
  kind: "react-three-fiber",
  priority: 176,
  detect: (node) =>
    detectedAs(node, "react-three-fiber") ||
    hasClassPrefix(node, ["r3f", "react-three-fiber"]),
  extract: (node) => ({ kind: "react-three-fiber", ...canvas3dLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "react-three-fiber",
      [state.label, ...state.objects],
      state.text,
    ),
};
