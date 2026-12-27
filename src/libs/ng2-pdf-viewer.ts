// ng2-pdf-viewer (Angular): pdfjs wrapper, page/zoom.
// Labs: angular. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { Ng2PdfViewerState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  editorLibState,
  hasClassPrefix,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const ng2PdfViewerHandler: LibHandler<Ng2PdfViewerState> = {
  kind: "ng2-pdf-viewer",
  priority: 196,
  detect: (node) =>
    detectedAs(node, "ng2-pdf-viewer") || hasClassPrefix(node, ["ng2-pdf"]),
  extract: (node) => ({ kind: "ng2-pdf-viewer", ...editorLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "ng2-pdf-viewer",
      [state.title, state.language],
      state.text,
    ),
};
