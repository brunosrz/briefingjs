// pdfjs handling: capture collapses embed/react-pdf/pdfViewer to
// extracted text; the labs render pdfjs to a bare canvas inside
// .pdf-corpo, which capture now recognizes as pdf and enriches
// with page/total/zoom. Emit keeps page state and selectable
// text (plus the captured bitmap when present).

import type { CaptureNode } from "../core/model.js";
import type { PdfState } from "../vtypes/libs.js";
import {
  attr,
  floatAttr,
  intAttr,
  libFrame,
  textNode,
  titleOf,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const pdfHandler: LibHandler<PdfState> = {
  kind: "pdf",
  priority: 50,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "pdf" ||
    node.classes.includes("react-pdf__Document") ||
    node.classes.includes("pdfViewer") ||
    node.classes.includes("pdf-corpo"),
  extract: (node) => ({
    kind: "pdf",
    title: titleOf(node),
    page: intAttr(node, "data-briefingjs-lib-page"),
    totalPages: intAttr(node, "data-briefingjs-lib-total-pages"),
    zoom: floatAttr(node, "data-briefingjs-lib-zoom"),
    text: node.text ?? "",
  }),
  emit: (node, state) => {
    const meta = [
      ...(state.page !== null
        ? [
            `página ${state.page}${state.totalPages !== null ? ` / ${state.totalPages}` : ""}`,
          ]
        : []),
      ...(state.zoom !== null ? [`zoom ${Math.round(state.zoom * 100)}%`] : []),
    ].join(" · ");
    const children: CaptureNode[] = [
      ...(state.title
        ? [textNode("figcaption", "lib-pdf-title", state.title)]
        : []),
      ...(meta ? [textNode("p", "lib-pdf-meta", meta)] : []),
    ];
    if (node.image) {
      children.push({
        tag: "img",
        classes: ["lib-pdf-page"],
        styles: {},
        image: node.image,
        children: [],
      });
    }
    if (state.text.trim()) {
      children.push(
        textNode("pre", "lib-pdf-text", state.text, {
          "white-space": "pre-wrap",
          "font-size": "12px",
          "line-height": "17px",
        }),
      );
    }
    return libFrame(node, "pdf", [], children);
  },
};
