// Sistema de layout hug/fill/fixed por eixo (issue #55 bloco 5,
// Bruno 2026-12-29): envolver conteudo, preencher conteudo ou
// tamanho fixo muda por elemento e por eixo — largura pode ser
// fill com altura hug, altura fixa com largura fill, etc. A
// derivacao e generica do CSS capturado (display, contexto do
// pai flex/block, flex-grow/align-self, min/max), nunca de nome
// de site. Representacao autoritativa unica: emissores e testes
// leem daqui, nao recalculam heuristica propria.

import type { CaptureNode } from "./model.js";

export type AxisSizingKind = "hug" | "fill" | "fixed";

export interface AxisSizing {
  width: AxisSizingKind;
  height: AxisSizingKind;
  evidence: string[];
}

function style(node: CaptureNode, name: string): string {
  return (node.styles[name] ?? "").trim().toLowerCase();
}

function pxValue(raw: string): number | null {
  const match = raw.match(/^(-?\d+(?:\.\d+)?)px$/);
  return match ? Number(match[1]) : null;
}

const INLINE_DISPLAYS = new Set([
  "inline",
  "inline-block",
  "inline-flex",
  "inline-grid",
  "inline-table",
]);

/**
 * Sizing por eixo de um no no contexto do pai capturado.
 * Sem pai conhecido, vale o comportamento do proprio display.
 */
export function deriveAxisSizing(
  node: CaptureNode,
  parent?: CaptureNode,
): AxisSizing {
  const evidence: string[] = [];
  const display = style(node, "display") || "block";
  const position = style(node, "position");
  if (position === "absolute" || position === "fixed") {
    return { width: "fixed", height: "fixed", evidence: ["positioned"] };
  }
  let width: AxisSizingKind;
  let height: AxisSizingKind = "hug";

  const parentDisplay = parent ? style(parent, "display") : "";
  const parentFlex =
    parentDisplay === "flex" || parentDisplay === "inline-flex";
  const parentDirection = parent
    ? style(parent, "flex-direction") || "row"
    : "row";
  const parentColumn = parentDirection.startsWith("column");
  const grow = Number(style(node, "flex-grow")) || 0;
  const alignSelf = style(node, "align-self");
  const parentAlign = parent ? style(parent, "align-items") : "";
  const stretched =
    alignSelf === "stretch" ||
    ((alignSelf === "" || alignSelf === "auto" || alignSelf === "normal") &&
      (parentAlign === "" ||
        parentAlign === "normal" ||
        parentAlign === "stretch"));

  if (parentFlex && !parentColumn) {
    // Item de linha flex: grow preenche a largura; stretch
    // preenche a altura; sem os dois, abraça o conteudo.
    width = grow > 0 ? "fill" : "hug";
    height = stretched ? "fill" : "hug";
    evidence.push("flex-row-item");
  } else if (parentFlex && parentColumn) {
    width = stretched ? "fill" : "hug";
    height = grow > 0 ? "fill" : "hug";
    evidence.push("flex-column-item");
  } else if (INLINE_DISPLAYS.has(display)) {
    width = "hug";
    evidence.push("inline-display");
  } else {
    // Block/flex/grid em fluxo de bloco: largura preenche o pai,
    // altura abraça o conteudo.
    width = "fill";
    evidence.push("block-flow");
  }

  // Evidencia de tamanho fixo: min==max no eixo, ou basis fixa
  // de item flex sem grow. Computed width/height em px nao e
  // evidencia (todo elemento computa px).
  const minWidth = pxValue(style(node, "min-width"));
  const maxWidth = pxValue(style(node, "max-width"));
  if (minWidth !== null && maxWidth !== null && minWidth === maxWidth) {
    width = "fixed";
    evidence.push("min-max-width");
  }
  const minHeight = pxValue(style(node, "min-height"));
  const maxHeight = pxValue(style(node, "max-height"));
  if (minHeight !== null && maxHeight !== null && minHeight === maxHeight) {
    height = "fixed";
    evidence.push("min-max-height");
  }
  if (parentFlex && grow === 0) {
    const basis = style(node, "flex-basis");
    if (pxValue(basis) !== null) {
      if (parentColumn) height = "fixed";
      else width = "fixed";
      evidence.push("flex-basis-fixed");
    }
  }
  // max-width com largura fill: preenche ate o teto (container
  // centrado), nao vira hug nem fixed.
  if (width === "fill" && maxWidth !== null) evidence.push("fill-max-width");
  if (height === "hug" && minHeight !== null && minHeight > 0)
    evidence.push("hug-min-height");

  return { width, height, evidence };
}
