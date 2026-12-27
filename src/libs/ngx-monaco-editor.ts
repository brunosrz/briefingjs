// ngx-monaco-editor (Angular): Monaco wrapper, code/language/theme.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { NgxMonacoEditorState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const ngxMonacoEditorHandler: LibHandler<NgxMonacoEditorState> = {
  kind: "ngx-monaco-editor",
  priority: 198,
  detect: (node) =>
    detectedAs(node, "ngx-monaco-editor") ||
    hasClassPrefix(node, ["ngx-monaco"]),
  extract: (node) => ({ kind: "ngx-monaco-editor", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "ngx-monaco-editor",
      [state.title, state.language],
      state.text,
    ),
};
