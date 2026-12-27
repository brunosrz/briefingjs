// Leaflet (Angular): center/zoom/markers, tile map.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { LeafletState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  mapLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const leafletHandler: LibHandler<LeafletState> = {
  kind: "leaflet",
  priority: 172,
  detect: (node) =>
    detectedAs(node, "leaflet") || hasClassPrefix(node, ["leaflet"]),
  extract: (node) => ({ kind: "leaflet", ...mapLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "leaflet",
      [
        state.center,
        state.zoom !== null ? `zoom ${state.zoom}` : null,
        ...state.markers,
      ],
      state.text,
    ),
};
