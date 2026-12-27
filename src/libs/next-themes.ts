// next-themes: theme mode (light/dark/system) state.
// Labs: tanstack/vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { NextThemesState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const nextThemesHandler: LibHandler<NextThemesState> = {
  kind: "next-themes",
  priority: 254,
  detect: (node) => detectedAs(node, "next-themes"),
  extract: (node) => ({ kind: "next-themes", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "next-themes", state.utilities, state.text),
};
