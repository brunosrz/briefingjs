// @gdscript-analyzer/wasm: GDScript diagnostics/symbols.
// Labs: html/tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { GdscriptState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, utilLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const gdscriptHandler: LibHandler<GdscriptState> = {
  kind: "gdscript",
  priority: 264,
  detect: (node) => detectedAs(node, "gdscript"),
  extract: (node) => ({ kind: "gdscript", ...utilLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "gdscript", [state.detail], state.text),
};
