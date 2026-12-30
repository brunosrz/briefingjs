// Monaco-specific capture handling: the generic capture collapses
// the editor into one node with extracted text; this handler turns
// that node into a faithful editor frame (line-number gutter +
// selectable code text) instead of an approximated screenshot.

import type { CaptureNode } from "../core/model.js";
import type { MonacoState, TextSelection } from "../vtypes/libs.js";

export interface LibHandler<State> {
  kind: State extends { kind: infer Kind } ? Kind : never;
  priority: number;
  detect: (node: CaptureNode) => boolean;
  extract: (node: CaptureNode) => State;
  emit: (node: CaptureNode, state: State) => CaptureNode;
}

const THEME_CLASSES = ["vs-dark", "vs", "hc-black", "hc-light"] as const;

function selectionOf(node: CaptureNode): TextSelection | null {
  const raw = node.attributes?.["data-briefingjs-lib-selection"];
  if (!raw) return null;
  const parts = raw.split(",").map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part)))
    return null;
  const [startLine = 1, startColumn = 1, endLine = 1, endColumn = 1] = parts;
  return { startLine, startColumn, endLine, endColumn };
}

function languageOf(node: CaptureNode): string {
  const declared =
    node.attributes?.["data-briefingjs-lib-language"] ??
    node.attributes?.["data-language"];
  if (declared) return declared;
  for (const cls of node.classes) {
    const match = /^language-([\w-]+)$/.exec(cls);
    if (match?.[1]) return match[1];
  }
  return "plaintext";
}

function themeOf(node: CaptureNode): string | null {
  const declared = node.attributes?.["data-briefingjs-lib-theme"];
  if (declared) return declared;
  for (const theme of THEME_CLASSES)
    if (node.classes.includes(theme)) return theme;
  return null;
}

export const monacoHandler: LibHandler<MonacoState> = {
  kind: "monaco",
  priority: 10,
  detect: (node) =>
    node.attributes?.["data-briefingjs-reconhecido"] === "monaco" ||
    node.classes.includes("monaco-editor") ||
    node.classes.includes("editor-fallback"),
  extract: (node) => ({
    kind: "monaco",
    code: node.text ?? "",
    language: languageOf(node),
    theme: themeOf(node),
    selection: selectionOf(node),
  }),
  emit: (node, state) => {
    const { text: _collapsedText, ...rest } = node;
    const dark = state.theme !== "vs" && state.theme !== "hc-light";
    // Viewport only: the bundle carries the whole model, but the
    // drawing is the visible editor box — every line in HEIGHT
    // wrapped and grew over the next panel. Same line budget the
    // emitter applies to a recognized editor node (21px lines,
    // 13px mono chars), gutter included.
    const allLines = state.code.split("\n");
    // Geometria do viewport numa representacao so: gutter pela
    // quantidade de digitos, gap, respiro direito; orcamento de
    // caracteres e da area de codigo, nao da largura inteira.
    // Filho sintetico nasce com rect (como pdf/canvas): sem rect
    // o emissor empilhava gutter e codigo na origem do pai.
    const lineHeight = 18;
    const maxLines =
      node.rect?.height && node.rect?.width
        ? Math.max(1, Math.floor(node.rect.height / lineHeight))
        : node.rect
          ? 0
          : allLines.length;
    const digits = String(
      Math.max(1, Math.min(maxLines, allLines.length)),
    ).length;
    const gutterWidth = Math.ceil(digits * 12 * 0.62) + 16;
    const gap = 12;
    const codeWidth = node.rect?.width
      ? Math.max(0, node.rect.width - gutterWidth - gap - 8)
      : 0;
    const maxChars = node.rect?.width
      ? Math.max(8, Math.floor(codeWidth / (13 * 0.62)))
      : node.rect
        ? 0
        : Number.POSITIVE_INFINITY;
    const lines = allLines
      .slice(0, maxLines)
      .map((line) => [...line].slice(0, maxChars).join(""));
    const textHeight = lines.length * lineHeight;
    const originX = node.rect?.x ?? 0;
    const originY = node.rect?.y ?? 0;
    const gutter: CaptureNode = {
      tag: "div",
      classes: ["lib-monaco-gutter"],
      styles: {
        "font-family": "monospace",
        "font-size": "12px",
        "line-height": "18px",
        color: dark ? "#858585" : "#237893",
        "text-align": "right",
        "white-space": "pre",
      },
      text: lines.map((_, index) => String(index + 1)).join("\n"),
      ...(node.rect
        ? {
            rect: {
              x: originX,
              y: originY,
              width: gutterWidth,
              height: textHeight,
            },
          }
        : {}),
      children: [],
    };
    const code: CaptureNode = {
      tag: "pre",
      classes: ["lib-monaco-code", `language-${state.language}`],
      styles: {
        "font-family": "monospace",
        "font-size": "13px",
        "line-height": "18px",
        color: dark ? "#d4d4d4" : "#000000",
        "white-space": "pre",
        overflow: "hidden",
      },
      text: lines.join("\n"),
      ...(node.rect
        ? {
            rect: {
              x: originX + gutterWidth + gap,
              y: originY,
              width: codeWidth,
              height: textHeight,
            },
          }
        : {}),
      children: [],
    };
    return {
      ...rest,
      classes: [...node.classes, "lib-frame", "lib-monaco"],
      styles: {
        ...node.styles,
        display: "flex",
        "background-color":
          node.styles["background-color"] ?? (dark ? "#1e1e1e" : "#fffffe"),
        overflow: "hidden",
      },
      attributes: {
        ...node.attributes,
        "data-briefingjs-lib": "monaco",
        "data-briefingjs-lib-language": state.language,
        ...(state.theme ? { "data-briefingjs-lib-theme": state.theme } : {}),
      },
      children: [gutter, code],
    };
  },
};
