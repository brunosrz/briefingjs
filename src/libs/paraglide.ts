// Paraglide/inlang (TanStack): locale + message keys.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ParaglideState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, i18nLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const paraglideHandler: LibHandler<ParaglideState> = {
  kind: "paraglide",
  priority: 256,
  detect: (node) => detectedAs(node, "paraglide"),
  extract: (node) => ({ kind: "paraglide", ...i18nLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "paraglide", [state.locale, ...state.keys], state.text),
};
