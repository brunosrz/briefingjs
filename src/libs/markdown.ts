// Markdown handling (react-markdown+remark-gfm in labs/tanstack,
// hand-rolled preview in labs/html): rendered DOM is already
// structured, so capture does not collapse it; the handler
// extracts typed blocks (heading/paragraph/list/quote/code) and
// emits them with faithful hierarchy and selectable text.

import type { CaptureNode } from "../core/model.js";
import type { MarkdownBlock, MarkdownState } from "../vtypes/libs.js";
import { attr, collectText, libFrame } from "./common.js";
import type { LibHandler } from "./monaco.js";

const HEADING = /^h([1-6])$/;

function blocksOf(node: CaptureNode): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const walk = (current: CaptureNode): void => {
    const heading = HEADING.exec(current.tag);
    if (heading?.[1]) {
      blocks.push({
        block: "heading",
        level: Number(heading[1]),
        text: collectText(current),
      });
      return;
    }
    if (current.tag === "p" || current.tag === "li" || current.tag === "pre") {
      blocks.push({
        block:
          current.tag === "p"
            ? "paragraph"
            : current.tag === "li"
              ? "list-item"
              : "code",
        level: 0,
        text: collectText(current),
      });
      return;
    }
    if (current.tag === "blockquote") {
      blocks.push({ block: "quote", level: 0, text: collectText(current) });
      return;
    }
    for (const child of current.children) walk(child);
  };
  for (const child of node.children) walk(child);
  if (!blocks.length && node.text?.trim())
    blocks.push({ block: "text", level: 0, text: node.text.trim() });
  return blocks.filter((block) => block.text.length > 0);
}

export const markdownHandler: LibHandler<MarkdownState> = {
  kind: "markdown",
  priority: 60,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "markdown" ||
    node.classes.includes("markdown-saida") ||
    node.classes.includes("markdown-body"),
  extract: (node) => ({
    kind: "markdown",
    source: attr(node, "data-briefingjs-lib-source"),
    blocks: blocksOf(node),
  }),
  // A árvore capturada já é a hierarquia fiel (h1/p/ul/blockquote
  // com geometria real): emitir blocos sintéticos sem rect quebra
  // o casamento estrutural com o grafo. O handler anota o frame e
  // preserva os filhos capturados; os blocos tipados ficam no
  // estado extraído.
  emit: (node, state) =>
    libFrame(node, "markdown", [], node.children, {
      "data-briefingjs-lib-blocks": String(state.blocks.length),
    }),
};
