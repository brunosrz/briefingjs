// MapLibre (Remix): center/zoom/markers, canvas map.
// Labs: remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { MaplibreState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  mapLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const maplibreHandler: LibHandler<MaplibreState> = {
  kind: "maplibre",
  priority: 170,
  detect: (node) =>
    detectedAs(node, "maplibre") || hasClassPrefix(node, ["maplibregl"]),
  extract: (node) => ({ kind: "maplibre", ...mapLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "maplibre",
      [
        state.center,
        state.zoom !== null ? `zoom ${state.zoom}` : null,
        ...state.markers,
      ],
      state.text,
    ),
};
