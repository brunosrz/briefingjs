// pdfjs handling: capture collapses embed/react-pdf/pdfViewer to
// extracted text; the labs render pdfjs to a bare canvas inside
// .pdf-corpo, which capture now recognizes as pdf and enriches
// with page/total/zoom plus the measured page/controls geometry
// inside the body. Emit keeps page state and selectable text
// (plus the captured bitmap when present), with the page where
// the browser put it (centered) and the controls as the floating
// pill at the bottom — never as a <pre> at 0,0 under the page
// (Bruno, 2026-12-29: pagina a esquerda e sem controle do PDF).

import type { CaptureNode } from "../core/model.js";
import type { LibRect, PdfState } from "../vtypes/libs.js";
import {
  attr,
  floatAttr,
  intAttr,
  libFrame,
  rectAttr,
  textNode,
  titleOf,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

const absoluteRect = (
  node: CaptureNode,
  relative: LibRect,
): { x: number; y: number; width: number; height: number } => ({
  x: (node.rect?.x ?? 0) + relative.x,
  y: (node.rect?.y ?? 0) + relative.y,
  width: relative.width,
  height: relative.height,
});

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
    pageRect: rectAttr(node, "data-briefingjs-lib-page-rect"),
    controlsRect: rectAttr(node, "data-briefingjs-lib-controls-rect"),
    controlsVisible:
      attr(node, "data-briefingjs-lib-controls-visible") === null
        ? null
        : attr(node, "data-briefingjs-lib-controls-visible") === "true",
  }),
  emit: (node, state) => {
    const bodyWidth = node.rect?.width ?? 0;
    const bodyHeight = node.rect?.height ?? 0;
    // Linhas curtas do texto colapsado sao a barra de controles
    // (Anterior/Pagina/Proxima/Zoom); texto longo e camada de
    // texto da pagina e segue como <pre> selecionavel.
    const lines = state.text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const isControls =
      lines.length >= 2 &&
      lines.length <= 8 &&
      lines.every((line) => line.length <= 32);
    const children: CaptureNode[] = [];
    if (state.title && !node.image)
      children.push(textNode("figcaption", "lib-pdf-title", state.title));
    if (node.image) {
      // Pagina onde o navegador a pos (rect medido); sem medicao
      // (bundle antigo), centrada no corpo como no site — nunca
      // encostada a esquerda em cima.
      const pageWidth = Math.min(
        state.pageRect?.width ?? node.image.width ?? bodyWidth,
        bodyWidth || (node.image.width ?? 0),
      );
      const pageHeight = Math.min(
        state.pageRect?.height ?? node.image.height ?? bodyHeight,
        bodyHeight || (node.image.height ?? 0),
      );
      const pageRect = state.pageRect
        ? absoluteRect(node, state.pageRect)
        : {
            x: (node.rect?.x ?? 0) + Math.max(0, (bodyWidth - pageWidth) / 2),
            y: (node.rect?.y ?? 0) + Math.max(0, (bodyHeight - pageHeight) / 2),
            width: pageWidth,
            height: pageHeight,
          };
      children.push({
        tag: "img",
        classes: ["lib-pdf-page"],
        styles: {
          display: "block",
          width: `${pageRect.width}px`,
          height: `${pageRect.height}px`,
        },
        rect: pageRect,
        image: node.image,
        children: [],
      });
    }
    if (isControls) {
      // Toolbar flutuante visivel: pill centrada embaixo sobre a
      // pagina, botoes em linha com os rotulos capturados. Rect
      // medido manda; sem medicao, largura estimada dos rotulos
      // (mono 11,5px, padding/gap do CSS dos labs) centrada com
      // respiro de 18px do fundo, igual ao site.
      const gap = 6;
      const padX = 6;
      const itemWidths = lines.map((line) => Math.ceil(line.length * 7) + 20);
      const estimatedWidth =
        itemWidths.reduce((sum, width) => sum + width, 0) +
        gap * (lines.length - 1) +
        padX * 2;
      const controlsRect = state.controlsRect
        ? absoluteRect(node, state.controlsRect)
        : {
            x:
              (node.rect?.x ?? 0) +
              Math.max(12, (bodyWidth - estimatedWidth) / 2),
            y: (node.rect?.y ?? 0) + Math.max(0, bodyHeight - 18 - 38),
            width: Math.min(estimatedWidth, Math.max(0, bodyWidth - 24)),
            height: 38,
          };
      // Toolbar estreita (mobile) quebra em linhas como o
      // flex-wrap do site: item mantem largura estimada e desce
      // de linha, em vez de espremer todos numa linha so ate o
      // rotulo virar caixa de 3px. Larga: reparte proporcional.
      const innerWidth = Math.max(0, controlsRect.width - padX * 2);
      const estimatedInner = itemWidths.reduce((sum, w) => sum + w, 0);
      const wraps = estimatedInner + gap * (lines.length - 1) > innerWidth;
      const rows: number[][] = [[]];
      if (wraps) {
        let rowWidth = 0;
        lines.forEach((_, index) => {
          const width = Math.min(itemWidths[index] as number, innerWidth);
          const needed = (rows[rows.length - 1]?.length ? gap : 0) + width;
          if (rowWidth + needed > innerWidth && rows[rows.length - 1]?.length) {
            rows.push([]);
            rowWidth = 0;
          }
          (rows[rows.length - 1] as number[]).push(index);
          rowWidth += (rowWidth > 0 ? gap : 0) + width;
        });
      } else rows[0] = lines.map((_, index) => index);
      const rowHeight = Math.max(
        16,
        (controlsRect.height - 12 - gap * (rows.length - 1)) / rows.length,
      );
      const placement = new Map<
        number,
        { x: number; y: number; width: number }
      >();
      rows.forEach((row, rowIndex) => {
        const rowEstimated = row.reduce(
          (sum, index) => sum + (itemWidths[index] as number),
          0,
        );
        const available = innerWidth - gap * Math.max(0, row.length - 1);
        let cursorX = controlsRect.x + padX;
        for (const index of row) {
          const width = wraps
            ? Math.min(itemWidths[index] as number, innerWidth)
            : rowEstimated > 0
              ? (available * (itemWidths[index] as number)) / rowEstimated
              : available / row.length;
          placement.set(index, {
            x: cursorX,
            y: controlsRect.y + 6 + rowIndex * (rowHeight + gap),
            width,
          });
          cursorX += width + gap;
        }
      });
      const items: CaptureNode[] = lines.map((line, index) => {
        const placed = placement.get(index) as {
          x: number;
          y: number;
          width: number;
        };
        const width = placed.width;
        const item: CaptureNode = {
          tag: index % 2 === 1 && lines.length > 2 ? "span" : "button",
          classes: ["lib-pdf-control"],
          styles: {
            display: "block",
            "background-color":
              index % 2 === 1 && lines.length > 2
                ? "transparent"
                : "rgba(255, 255, 255, 0.09)",
            color: "#f4f4f5",
            "font-family": "JetBrains Mono, ui-monospace, monospace",
            "font-size": "11.5px",
            "line-height": "16px",
            "text-align": "center",
            "border-radius": "7px",
            padding: "5px 10px",
          },
          constantColors: ["background-color", "color"],
          rect: {
            x: placed.x,
            y: placed.y,
            width,
            height: rowHeight,
          },
          text: line,
          children: [],
        };
        return item;
      });
      children.push({
        tag: "div",
        classes: ["lib-pdf-controls"],
        styles: {
          position: "absolute",
          display: "flex",
          "flex-wrap": "wrap",
          "background-color": "rgba(17, 17, 19, 0.92)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
          "border-radius": "12px",
          "box-shadow": "0 14px 40px rgba(0, 0, 0, 0.45)",
          padding: "6px",
        },
        constantColors: ["background-color"],
        rect: controlsRect,
        children: items,
      });
    } else if (state.text.trim()) {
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
