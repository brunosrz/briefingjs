// Three.js (Astro): WebGL scene, camera/object state.
// Labs: astro. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ThreeState } from "../vtypes/libs.js";
import {
  canvas3dLibState,
  categoryFrame,
  detectedAs,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const threeHandler: LibHandler<ThreeState> = {
  kind: "three",
  priority: 174,
  detect: (node) =>
    detectedAs(node, "three") ||
    hasClassPrefix(node, ["threejs", "three-canvas", "three-scene"]),
  extract: (node) => ({ kind: "three", ...canvas3dLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "three", [state.label, ...state.objects], state.text),
};
