// SCSS/Sass (Nuxt/Angular): variables/mixins resolved to tokens.
// Labs: vue-nuxt/angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ScssState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const scssHandler: LibHandler<ScssState> = {
  kind: "scss",
  priority: 208,
  detect: (node) => detectedAs(node, "scss"),
  extract: (node) => ({ kind: "scss", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "scss", state.utilities, state.text),
};
