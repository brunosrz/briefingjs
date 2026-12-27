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
      text: state.lines.join("\n"),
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
