// CSS Modules (Remix): hashed class -> local name mapping.
// Labs: remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { CssModulesState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const cssModulesHandler: LibHandler<CssModulesState> = {
  kind: "css-modules",
  priority: 212,
  detect: (node) => detectedAs(node, "css-modules"),
  extract: (node) => ({ kind: "css-modules", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "css-modules", state.utilities, state.text),
};
