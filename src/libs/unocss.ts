// UnoCSS (Astro): atomic utilities like Tailwind, extracted as tokens.
// Labs: astro. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { UnocssState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const unocssHandler: LibHandler<UnocssState> = {
  kind: "unocss",
  priority: 200,
  detect: (node) => detectedAs(node, "unocss"),
  extract: (node) => ({ kind: "unocss", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "unocss", state.utilities, state.text),
};
