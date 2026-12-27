// Markdown handling (react-markdown+remark-gfm in labs/tanstack,
// hand-rolled preview in labs/html): rendered DOM is already
// structured, so capture does not collapse it; the handler
// extracts typed blocks (heading/paragraph/list/quote/code) and
// emits them with faithful hierarchy and selectable text.

import type { CaptureNode } from "../core/model.js";
import type { MarkdownBlock, MarkdownState } from "../vtypes/libs.js";
import { attr, collectText, libFrame, textNode } from "./common.js";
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

const HEADING_SIZE: Record<number, string> = {
  1: "28px",
  2: "22px",
  3: "18px",
  4: "16px",
  5: "14px",
  6: "13px",
};

export const markdownHandler: LibHandler<MarkdownState> = {
  kind: "markdown",
  priority: 60,
  detect: (node) =>
    attr(node, "data-briefing-reconhecido") === "markdown" ||
    node.classes.includes("markdown-saida") ||
    node.classes.includes("markdown-body"),
  extract: (node) => ({
    kind: "markdown",
    source: attr(node, "data-briefing-lib-source"),
    blocks: blocksOf(node),
  }),
  emit: (node, state) =>
    libFrame(
      node,
      "markdown",
      [],
      state.blocks.map((block) =>
        textNode(
          block.block === "heading" ? `h${block.level}` : "p",
          `lib-markdown-${block.block}`,
          block.block === "list-item" ? `• ${block.text}` : block.text,
          block.block === "heading"
            ? {
                "font-size": HEADING_SIZE[block.level] ?? "16px",
                "font-weight": "700",
              }
            : block.block === "code"
              ? { "font-family": "monospace", "white-space": "pre-wrap" }
              : { "font-size": "14px", "line-height": "20px" },
        ),
      ),
    ),
};
