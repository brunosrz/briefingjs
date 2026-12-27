// xterm.js-specific capture handling: buffer lines become a
// faithful terminal frame with selectable text and a cursor
// marker, instead of an approximated screenshot.

import type { CaptureNode } from "../core/model.js";
import type { XtermState } from "../vtypes/libs.js";
import type { LibHandler } from "./monaco.js";

function intAttribute(node: CaptureNode, name: string): number | null {
  const raw = node.attributes?.[name];
  if (raw === undefined) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isNaN(value) ? null : value;
}

export const xtermHandler: LibHandler<XtermState> = {
  kind: "xterm",
  priority: 20,
  detect: (node) =>
    node.attributes?.["data-briefing-reconhecido"] === "xterm" ||
    node.classes.includes("xterm") ||
    node.classes.includes("output-fallback"),
  extract: (node) => {
    const lines = (node.text ?? "").split("\n");
    return {
      kind: "xterm",
      lines,
      cursorRow:
        intAttribute(node, "data-briefing-lib-cursor-row") ??
        Math.max(lines.length - 1, 0),
      cursorColumn:
        intAttribute(node, "data-briefing-lib-cursor-column") ??
        lines[lines.length - 1]?.length ??
        0,
      theme: node.attributes?.["data-briefing-lib-theme"] ?? null,
    };
  },
  emit: (node, state) => {
    const { text: _collapsedText, ...rest } = node;
    // Viewport only, same budget the emitter applies to a
    // recognized terminal node (18px lines, 13px mono chars):
    // the whole scrollback in HEIGHT grew over the next panel.
    const maxLines = node.rect?.height
      ? Math.max(1, Math.floor(node.rect.height / 18))
      : state.lines.length;
    const maxChars = node.rect?.width
      ? Math.max(8, Math.floor((node.rect.width - 16) / (13 * 0.62)))
      : Number.POSITIVE_INFINITY;
    const visibleLines = state.lines
      .slice(0, maxLines)
      .map((line) => line.slice(0, maxChars));
    const screen: CaptureNode = {
      tag: "pre",
      classes: ["lib-xterm-screen"],
      styles: {
        "font-family": "monospace",
        "font-size": "13px",
        "line-height": "17px",
        color: node.styles.color ?? "#cccccc",
        "white-space": "pre",
        overflow: "hidden",
      },
      text: visibleLines.join("\n"),
      children: [],
    };
    const cursor: CaptureNode = {
      tag: "span",
      classes: ["lib-xterm-cursor"],
      styles: {
        "font-family": "monospace",
        "font-size": "13px",
        color: "#000000",
        "background-color": "#cccccc",
      },
      attributes: {
        "data-briefing-lib-cursor-row": String(state.cursorRow),
        "data-briefing-lib-cursor-column": String(state.cursorColumn),
      },
      text: " ",
      children: [],
    };
    return {
      ...rest,
      classes: [...node.classes, "lib-frame", "lib-xterm"],
      styles: {
        ...node.styles,
        "background-color": node.styles["background-color"] ?? "#000000",
        overflow: "hidden",
      },
      attributes: {
        ...node.attributes,
        "data-briefing-lib": "xterm",
        ...(state.theme ? { "data-briefing-lib-theme": state.theme } : {}),
      },
      children: [screen, cursor],
    };
  },
};
