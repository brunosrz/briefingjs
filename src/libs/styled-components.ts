// styled-components (transversal): component class + theme tokens.
// Labs: transversal. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { StyledComponentsState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const styledComponentsHandler: LibHandler<StyledComponentsState> = {
  kind: "styled-components",
  priority: 204,
  detect: (node) => detectedAs(node, "styled-components"),
  extract: (node) => ({ kind: "styled-components", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "styled-components", state.utilities, state.text),
};
