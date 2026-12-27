// vanilla-extract (SolidStart): sprinkles/theme vars as tokens.
// Labs: solid. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { VanillaExtractState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const vanillaExtractHandler: LibHandler<VanillaExtractState> = {
  kind: "vanilla-extract",
  priority: 206,
  detect: (node) => detectedAs(node, "vanilla-extract"),
  extract: (node) => ({ kind: "vanilla-extract", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "vanilla-extract", state.utilities, state.text),
};
