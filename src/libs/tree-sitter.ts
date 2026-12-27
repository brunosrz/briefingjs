// web-tree-sitter: parse tree language/node kinds.
// Labs: html/tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TreeSitterState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, utilLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const treeSitterHandler: LibHandler<TreeSitterState> = {
  kind: "tree-sitter",
  priority: 262,
  detect: (node) => detectedAs(node, "tree-sitter"),
  extract: (node) => ({ kind: "tree-sitter", ...utilLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "tree-sitter", [state.detail], state.text),
};
