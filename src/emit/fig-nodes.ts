// .fig nó a nó estrutural: decodifica (readFig, em emit.ts), casa
// cada nó do .fig com o nó do grafo/gabarito pela estrutura —
// frame da tela, símbolo do componente, filhos na ordem, nome
// seletor, texto, tipo e tamanho — e grava fig-node-map.json
// (guid -> graphId). Nó casado divergente é falha; nó que não casa
// (extra no .fig ou expected ausente) é limitação declared, nunca
// passe disfarçado: o gate só passa com tudo casado e igual.

import { splitTopLevel } from "../capture/preprocess.js";
import type { CaptureNode, ImageKind } from "../core/model.js";
import { applyLibHandlers } from "../libs/index.js";
import type { IntentionalGeometryDelta } from "../vtypes/components-first.js";
import {
  asFigNodeChange,
  type FigGuid,
  type FigNodeChange,
  figGuid,
  isJsonObject,
  type JsonObject,
  toJsonObject,
} from "../vtypes/index.js";

const isObj = isJsonObject;
const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

export interface FigNode {
  guid: FigGuid;
  type: string;
  name: string;
  parentGuid: FigGuid | null;
  position: string;
  width: number | null;
  height: number | null;
  x: number;
  y: number;
  visible: boolean;
  clipsContent: boolean;
  stackMode: string | null;
  text: string | null;
  /** Primary font family from fontName (TEXT nodes). */
  fontFamily: string | null;
  /** Primary font style from fontName (TEXT nodes). */
  fontStyle: string | null;
  /** Font families used by styled runs (styleOverrideTable). */
  runFontFamilies: string[];
  /** Font family/style pairs used by styled runs. */
  runFonts: { family: string; style: string | null }[];
  fontSize: number | null;
  /** lineHeight resolved to px (PERCENT is relative to fontSize). */
  lineHeightPx: number | null;
  /** letterSpacing resolved to px per character. */
  letterSpacingPx: number | null;
  /** Transform has rotation/skew (m01/m10 nonzero). */
  rotated?: boolean;
  textAutoResize?: string | null;
  /** Decoded fillGeometry paths (commandsBlob resolved via blobs). */
  fillGeometry: FigPathGeometry[];
  /** Decoded strokeGeometry paths (commandsBlob resolved via blobs). */
  strokeGeometry: FigPathGeometry[];
  raw: FigNodeChange;
}

/**
 * One decoded Path of fillGeometry/strokeGeometry: commandsBlob is
 * an index into mensagem.blobs, and the blob is a command stream
 * (0 close, 1 move, 2 line, 3 quadratic, 4 cubic) with f32
 * little-endian points. valid=false means the blob was missing,
 * truncated, had an unknown command or drew nothing.
 */
export interface FigPathGeometry {
  windingRule: string | null;
  commandsBlob: number | null;
  valid: boolean;
  commandCount: number;
  /** Move commands: subpath count (dots of a background-pattern). */
  subpaths: number;
  bounds: { x: number; y: number; width: number; height: number } | null;
  /** Single axis-aligned rectangle outline (the fallback shape). */
  rectangle: boolean;
}

const PATH_COMMAND_POINTS: Record<number, number> = {
  0: 0,
  1: 1,
  2: 1,
  3: 2,
  4: 3,
};

function blobBytes(blobs: unknown[], index: number | null): Uint8Array | null {
  if (index === null || index < 0 || index >= blobs.length) return null;
  const entry = blobs[index];
  const bytes = isObj(entry) ? entry.bytes : entry;
  if (bytes instanceof Uint8Array) return bytes;
  if (Array.isArray(bytes)) return Uint8Array.from(bytes as number[]);
  return null;
}

function decodePathGeometry(
  path: FigNodeChange,
  blobs: unknown[],
): FigPathGeometry {
  const commandsBlob =
    typeof path.commandsBlob === "number" && Number.isInteger(path.commandsBlob)
      ? path.commandsBlob
      : null;
  const base: FigPathGeometry = {
    windingRule: str(path.windingRule),
    commandsBlob,
    valid: false,
    commandCount: 0,
    subpaths: 0,
    bounds: null,
    rectangle: false,
  };
  const bytes = blobBytes(blobs, commandsBlob);
  if (!bytes || bytes.length === 0) return base;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const points: { x: number; y: number }[] = [];
  const outline: { x: number; y: number }[] = [];
  let offset = 0;
  let moves = 0;
  let draws = 0;
  let curves = 0;
  while (offset < bytes.length) {
    const command = bytes[offset++] as number;
    const pointCount = PATH_COMMAND_POINTS[command];
    if (pointCount === undefined) return base;
    if (offset + pointCount * 8 > bytes.length) return base;
    base.commandCount++;
    if (command === 1) moves++;
    if (command >= 2) draws++;
    if (command >= 3) curves++;
    for (let i = 0; i < pointCount; i++) {
      const x = view.getFloat32(offset, true);
      const y = view.getFloat32(offset + 4, true);
      offset += 8;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return base;
      points.push({ x, y });
      if (command === 1 || command === 2) outline.push({ x, y });
    }
  }
  if (moves === 0 || draws === 0 || points.length === 0) return base;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  base.bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  base.subpaths = moves;
  base.valid = true;
  // Rectangle fallback: one subpath, straight segments only, the
  // four bounds corners visited in perimeter order.
  if (moves === 1 && curves === 0 && maxX > minX && maxY > minY) {
    const corners = new Set(outline.map((point) => `${point.x},${point.y}`));
    const onCorner = outline.every(
      (point) =>
        (point.x === minX || point.x === maxX) &&
        (point.y === minY || point.y === maxY),
    );
    const perimeter = outline.every((point, i) => {
      const next = outline[(i + 1) % outline.length] as {
        x: number;
        y: number;
      };
      return point.x === next.x || point.y === next.y;
    });
    base.rectangle = corners.size === 4 && onCorner && perimeter;
  }
  return base;
}

function geometryOf(value: unknown, blobs: unknown[]): FigPathGeometry[] {
  const paths = Array.isArray(value)
    ? value.filter(isObj)
    : isObj(value)
      ? [value]
      : [];
  return paths.map((path) => decodePathGeometry(path, blobs));
}

/**
 * Font families that render as "missing font" in real Figma for
 * this project (seen on import): the emitter must map them to a
 * family Figma actually has instead of shipping them in the .fig.
 */
export const MISSING_FONT_FAMILIES = [
  "JetBrains Mono",
  "Segoe WPC",
  "HelveticaNeue-Light",
] as const;

/**
 * Family/style pairs Figma does not have even though the family
 * exists: Roboto Mono Semi Bold rendered as 36 missing-font
 * items on import (Regular/Medium/Bold are present).
 */
export const MISSING_FONT_STYLES = ["Roboto Mono / Semi Bold"] as const;

function measurePx(value: unknown, fontSize: number | null): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (!isObj(value)) return null;
  const amount = num(value.value);
  if (amount === null) return null;
  if (value.units === "PERCENT")
    return fontSize === null ? null : (fontSize * amount) / 100;
  return amount;
}

function fontFamilyOf(value: unknown): string | null {
  return isObj(value) ? str(value.family) : null;
}

function fontStyleOf(value: unknown): string | null {
  return isObj(value) ? str(value.style) : null;
}

export function guidKey(guid: unknown): FigGuid {
  if (isObj(guid))
    return figGuid(`${guid.sessionID ?? "?"}:${guid.localID ?? "?"}`);
  return figGuid(String(guid ?? "?"));
}

/** Nós planos do .fig decodificado (mensagem.nodeChanges do readFig). */
export function figNodesOf(mensagem: unknown): FigNode[] {
  const lista =
    isObj(mensagem) && Array.isArray(mensagem.nodeChanges)
      ? mensagem.nodeChanges
      : [];
  // mensagem.blobs: Blob{bytes}[]; commandsBlob indexes into it.
  const blobs =
    isObj(mensagem) && Array.isArray(mensagem.blobs) ? mensagem.blobs : [];
  const nodes: FigNode[] = [];
  for (const bruto of lista) {
    if (!isObj(bruto) || !bruto.guid) continue;
    const parent = isObj(bruto.parentIndex) ? bruto.parentIndex : null;
    const size = isObj(bruto.size) ? bruto.size : null;
    const textData = isObj(bruto.textData) ? bruto.textData : null;
    const transform = isObj(bruto.transform) ? bruto.transform : null;
    const fontSize = num(bruto.fontSize);
    const runFonts = Array.isArray(textData?.styleOverrideTable)
      ? textData.styleOverrideTable
          .filter(isObj)
          .map((entry) => ({
            family: fontFamilyOf(entry.fontName),
            style: fontStyleOf(entry.fontName),
          }))
          .filter(
            (font): font is { family: string; style: string | null } =>
              font.family !== null,
          )
      : [];
    const runFontFamilies = runFonts.map((font) => font.family);
    nodes.push({
      guid: guidKey(bruto.guid),
      type: str(bruto.type) ?? "?",
      name: str(bruto.name) ?? "",
      parentGuid: parent?.guid ? guidKey(parent.guid) : null,
      position: str(parent?.position) ?? "",
      width: num(size?.x),
      height: num(size?.y),
      x: num(transform?.m02) ?? 0,
      y: num(transform?.m12) ?? 0,
      visible: bruto.visible !== false,
      clipsContent: bruto.frameMaskDisabled === false,
      stackMode: str(bruto.stackMode),
      text: str(textData?.characters),
      fontFamily: fontFamilyOf(bruto.fontName),
      fontStyle: fontStyleOf(bruto.fontName),
      runFontFamilies,
      runFonts,
      fontSize,
      lineHeightPx: measurePx(bruto.lineHeight, fontSize),
      letterSpacingPx: measurePx(bruto.letterSpacing, fontSize),
      rotated:
        Math.abs(num(transform?.m01) ?? 0) > 0.001 ||
        Math.abs(num(transform?.m10) ?? 0) > 0.001,
      textAutoResize: str(bruto.textAutoResize),
      fillGeometry: geometryOf(bruto.fillGeometry, blobs),
      strokeGeometry: geometryOf(bruto.strokeGeometry, blobs),
      raw: bruto,
    });
  }
  return nodes;
}

/**
 * Todas as strings do .fig decodificado (nome, texto, fonte,
 * variável...): é o texto que a varredura de segredo enxerga —
 * nos bytes crus ele está comprimido/codificado em Kiwi.
 */
export function extractFigStrings(mensagem: unknown): string[] {
  const strings: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      if (v.length >= 4) strings.push(v);
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    if (isObj(v)) for (const value of Object.values(v)) walk(value);
  };
  walk(mensagem);
  return strings;
}

// --- rendered-text estimate ----------------------------------------
// Figma reflows TEXT with its own font metrics: a box that fit in
// the browser wraps in Figma when the shipped family is wider (or
// missing, so a fallback renders). Estimate the rendered width
// from fontSize/letterSpacing/text with conservative per-character
// advance factors (fractions of an em, calibrated on the real
// export: Inter-like sans averages ~0.52em, mono is exactly
// 0.6em) and simulate greedy word wrap against the box width.

function charAdvanceEm(char: string, mono: boolean): number {
  if (mono) return 0.6;
  if (char === " ") return 0.26;
  if ("ilj.,:;!|'`".includes(char)) return 0.28;
  if ("mwMW".includes(char)) return 0.86;
  if (char >= "A" && char <= "Z") return 0.68;
  if (char >= "0" && char <= "9") return 0.56;
  if ("-–—/()[]{}".includes(char)) return 0.36;
  return 0.52;
}

export function estimateTextWidthPx(
  text: string,
  fontSize: number,
  letterSpacingPx = 0,
  fontFamily: string | null = null,
  fontStyle: string | null = null,
): number {
  const mono = /mono/i.test(fontFamily ?? "");
  let width = 0;
  for (const char of text)
    width += charAdvanceEm(char, mono) * fontSize + letterSpacingPx;
  // Bold glyphs are wider than the regular advance table: the
  // mobile h2 ("Frentes em paralelo, desde 2020.", Inter Bold)
  // estimated inside the 420 frame and rendered cut in Figma.
  // Semi antes de bold: "Semi Bold" casa /bold/ e o ramo semi
  // era codigo morto, inflando a estimativa do h1 real.
  if (/semi/i.test(fontStyle ?? "")) width *= 1.03;
  else if (/bold/i.test(fontStyle ?? "")) width *= 1.06;
  // Sem fator de seguranca sobre a tabela: medido manda (metodo
  // figma-html). O fator 1.14 encolhia o h1 real (87.84 -> 79.09,
  // escala 0.90) numa caixa de 556.5px onde o Chromium mediu
  // "complexas em" cabendo; estimativa nao sobrescreve rect.
  return width;
}

/** Lines the text needs at boxWidth under greedy word wrap. */
export function estimateWrappedLines(
  text: string,
  boxWidth: number,
  fontSize: number,
  letterSpacingPx = 0,
  fontFamily: string | null = null,
  fontStyle: string | null = null,
): number {
  if (boxWidth <= 0) return Number.POSITIVE_INFINITY;
  const widthOf = (value: string) =>
    estimateTextWidthPx(
      value,
      fontSize,
      letterSpacingPx,
      fontFamily,
      fontStyle,
    );
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines++;
      continue;
    }
    lines++;
    let current = 0;
    for (const word of words) {
      const wordWidth = widthOf(word);
      const spaceWidth = current > 0 ? widthOf(" ") : 0;
      if (current > 0 && current + spaceWidth + wordWidth > boxWidth) {
        lines++;
        current = wordWidth;
      } else {
        current += spaceWidth + wordWidth;
      }
      // A single word wider than the box breaks across lines.
      while (current > boxWidth) {
        lines++;
        current -= boxWidth;
      }
    }
  }
  return lines;
}

// --- árvore esperada (gabarito/grafo) -------------------------------

interface ExpectedNode {
  id: string;
  /** Nome expected no .fig (seletor, componente ou frame). */
  figName: string;
  /** Seletor DOM do no: identidade da expansao inline de componente. */
  selector: string;
  tag: string | null;
  text: string | null;
  width: number | null;
  height: number | null;
  x: number | null;
  y: number | null;
  overflow: string | null;
  /** Hidden in the capture (oculto/display/visibility), inherited. */
  hidden: boolean;
  componentName: string | null;
  children: ExpectedNode[];
  /** Instância colapsa a subárvore no .fig (overrides, sem filhos). */
  collapses: boolean;
  /** Inside an <svg> ancestor: shapes must ship as VECTOR glyphs. */
  insideSvg: boolean;
  /** Aba do painel ancestral (data-painel ou id content-<aba>):
   * identidade nomeada do painel, nao a classe generica. */
  panelTab: string | null;
  /** Numeric z-index of a positioned element, else null. */
  explicitZ: number | null;
  /** Paint-order key: explicitZ, with auto/non-positioned as 0. */
  paintZ: number;
  /** Recognizer role (grafico/grafo/monaco/xterm/pdf), if any. */
  recognized: string | null;
  /** Effect types the captured styles promise (shadow/blur). */
  effectTypes: string[];
  /** Dash pattern the captured styles promise (empty = solid). */
  dashPattern: number[];
  /** Dot-grid points the captured styles promise (0 = none). */
  patternDots: number;
  /** mask-image linear fade promised over the dot grid. */
  patternMaskFade: boolean;
  /** Non-uniform border sides promised as border-<side> strips. */
  borderSides: string[];
  /** Uniform border promised as the frame stroke. */
  borderUniform: boolean;
  /**
   * Corner radii promised (TL/TR/BR/BL), null = unresolvable.
   * clampToFig: the expected rect is collapsed/unknown (component
   * model 0×0), so the promise is unclamped and the gate clamps
   * it by the emitted box instead of by the missing rect.
   */
  cornerRadii: {
    radii: [number, number, number, number];
    clampToFig: boolean;
  } | null;
  /** CSS position (sticky/fixed gates), when captured. */
  position?: string | null;
  /** input type (range gate), when captured. */
  inputType?: string | null;
  /** Declared carousel clone: must never ship visible. */
  clone?: boolean;
}

/** SVG shape tags that must become VECTOR nodes in the .fig. */
export const SVG_SHAPE_TAGS = new Set([
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "use",
]);

const isSvgShape = (exp: ExpectedNode): boolean =>
  exp.insideSvg && exp.tag !== null && SVG_SHAPE_TAGS.has(exp.tag);

function selectorOf(no: FigNodeChange): string {
  const tag = str(no.tag) ?? "div";
  // O emissor nomeia pelo id do DOM (nomeDoNo: tag#id.classes). No
  // modelo do componente esse id mora em `id`; na tela do gabarito
  // `id` é a identidade do grafo (no:...) e o id do DOM vai em
  // atributos["data-dom-id"]. Sem isso o expected sai sem #id e
  // todo nó com id reprova fig.name mesmo casado certo.
  const idBruto = str(no.id);
  const domId =
    str(no.domId) ??
    (isObj(no.attributes) ? str(no.attributes["data-dom-id"]) : null) ??
    (isObj(no.payload) ? str(no.payload.domId) : null) ??
    (idBruto && !/^(no|component|frame|screen|token|asset):/.test(idBruto)
      ? idBruto
      : null);
  // Classes lib-* são sintéticas dos handlers de biblioteca: o
  // emissor (nodeName) as tira do nome, o expected tira igual.
  const classes = Array.isArray(no.classes)
    ? no.classes.filter(
        (c): c is string => typeof c === "string" && !c.startsWith("lib-"),
      )
    : [];
  return `${tag}${domId ? `#${domId}` : ""}${classes.length ? `.${classes.join(".")}` : ""}`;
}

function rectOf(no: FigNodeChange): {
  width: number | null;
  height: number | null;
  x: number | null;
  y: number | null;
} {
  const rect = isObj(no.rect) ? no.rect : isObj(no.rect) ? no.rect : null;
  return {
    width: num(rect?.width) ?? num(rect?.width),
    height: num(rect?.height) ?? num(rect?.height),
    x: num(rect?.x),
    y: num(rect?.y),
  };
}

// Espelho dos ajustes mobile do emissor (measureNode): scroll-fit
// com respiro, clamp de controle absoluto na borda do frame e
// respiro de rótulo curto com letter-spacing. A geometria esperada
// sofre a mesma transformação afim que a emissão aplica, senão
// fig.rect/fig.size reprovam o ajuste certo. Constantes iguais às
// do emissor por contrato, não por import (módulos independentes).
const SCROLL_FIT_BREATHING = 0.03;
const SCROLL_FIT_MIN_SINGLE = 0.4;
const SCROLL_FIT_MIN_ROW = 0.75;
const EDGE_BREATHING_PX = 2;

interface ExpectedTransform {
  scale: number;
  originX: number;
  originY: number;
  shiftX: number;
  shiftY: number;
}

const applyTransformX = (
  transform: ExpectedTransform | null,
  value: number,
): number =>
  transform
    ? transform.originX +
      (value - transform.originX) * transform.scale +
      transform.shiftX
    : value;
const applyTransformY = (
  transform: ExpectedTransform | null,
  value: number,
): number =>
  transform
    ? transform.originY +
      (value - transform.originY) * transform.scale +
      transform.shiftY
    : value;

// Gabarito and graph entities both carry styles (or style).
function stylesOf(no: FigNodeChange): JsonObject | null {
  return isObj(no.styles) ? no.styles : isObj(no.style) ? no.style : null;
}

function childrenOfObj(no: FigNodeChange): FigNodeChange[] {
  return Array.isArray(no.children)
    ? no.children.filter((v): v is FigNodeChange => isObj(v))
    : [];
}

function pxToken(raw: unknown, fontSize = 16): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string") return null;
  const match = raw.trim().match(/^(-?[\d.]+)(px|rem|em|pt)?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  if (match[2] === "rem") return amount * 16;
  if (match[2] === "em") return amount * fontSize;
  if (match[2] === "pt") return amount * (4 / 3);
  return amount;
}

function paddingSideOf(styles: JsonObject | null, side: string): number {
  const direct = pxToken(styles?.[`padding-${side}`]);
  if (direct !== null) return direct;
  const shorthand = str(styles?.padding);
  if (!shorthand) return 0;
  const parts = shorthand
    .trim()
    .split(/\s+/)
    .map((part) => pxToken(part));
  if (!parts.length || parts.length > 4 || parts.some((part) => part === null))
    return 0;
  const values = parts as number[];
  const expanded =
    values.length === 1
      ? [values[0], values[0], values[0], values[0]]
      : values.length === 2
        ? [values[0], values[1], values[0], values[1]]
        : values.length === 3
          ? [values[0], values[1], values[2], values[1]]
          : values;
  const index = ["top", "right", "bottom", "left"].indexOf(side);
  return expanded[index] ?? 0;
}

// Borda por lado que o estilo capturado promete, na mesma regra
// do emissor (borderSidesOf/uniformBorder): lista computada
// topo/direita/baixo/esquerda com longhand do lado vencendo;
// uniforme nos 4 lados promete stroke do frame, parcial ou
// diferente promete faixa sintética border-<lado> por lado.
const BORDER_SIDES = ["top", "right", "bottom", "left"] as const;

interface ExpectedBorderSide {
  side: string;
  width: number;
  style: string;
  color: string;
}

function splitStyleSpaces(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (const char of text) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (/\s/.test(char) && depth === 0) {
      if (current) parts.push(current);
      current = "";
    } else current += char;
  }
  if (current) parts.push(current);
  return parts;
}

function expandBoxValues(values: string[]): (string | undefined)[] {
  if (values.length === 1) return [values[0], values[0], values[0], values[0]];
  if (values.length === 2) return [values[0], values[1], values[0], values[1]];
  if (values.length === 3) return [values[0], values[1], values[2], values[1]];
  return [values[0], values[1], values[2], values[3]];
}

function expectedBorderSides(styles: JsonObject | null): ExpectedBorderSide[] {
  if (!styles) return [];
  const widths = expandBoxValues(
    splitStyleSpaces(str(styles["border-width"]) ?? ""),
  );
  const borderStyles = expandBoxValues(
    splitStyleSpaces(str(styles["border-style"]) ?? ""),
  );
  const colors = expandBoxValues(
    splitStyleSpaces(str(styles["border-color"]) ?? ""),
  );
  const keywordWidth = (value: string | undefined): number =>
    value === "thin"
      ? 1
      : value === "medium"
        ? 3
        : value === "thick"
          ? 5
          : (pxToken(value) ?? 0);
  return BORDER_SIDES.flatMap((side, index) => {
    const width = keywordWidth(
      str(styles[`border-${side}-width`]) ?? widths[index],
    );
    const style = (
      str(styles[`border-${side}-style`]) ??
      borderStyles[index] ??
      ""
    )
      .trim()
      .toLowerCase();
    const color = (
      str(styles[`border-${side}-color`]) ??
      colors[index] ??
      ""
    ).trim();
    const transparent =
      !color ||
      color.toLowerCase() === "transparent" ||
      /^rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/i.test(color);
    if (
      width <= 0 ||
      !style ||
      style === "none" ||
      style === "hidden" ||
      transparent
    )
      return [];
    return [{ side, width, style, color }];
  });
}

function expectedBorder(styles: JsonObject | null): {
  sides: string[];
  uniform: boolean;
} {
  const sides = expectedBorderSides(styles);
  const [first] = sides;
  const uniform =
    sides.length === 4 &&
    first !== undefined &&
    sides.every(
      (side) =>
        side.width === first.width &&
        side.style === first.style &&
        side.color.toLowerCase() === first.color.toLowerCase(),
    );
  return {
    sides: uniform ? [] : sides.map((side) => side.side),
    uniform,
  };
}

// Raio por canto que o estilo capturado promete, na mesma regra
// do emissor (cornerRadiiOf): shorthand 1-4 valores na ordem
// topo-esquerda/topo-direita/baixo-direita/baixo-esquerda,
// longhand vencendo, elíptico pelo horizontal, clamp na metade
// do menor lado. Sem tamanho conhecido e raio em % não há
// promessa conferível (null), nunca chute. Rect colapsado 0×0
// (modelo do componente, painel inativo) não é tamanho: clamp
// por ele prometia 0 e reprovava o raio real do símbolo (99 nós
// no lab html, 10 no tanstack); a promessa sai sem clamp e o
// gate clampa pela caixa emitida (clampToFig).
function expectedCornerRadii(
  styles: JsonObject | null,
  width: number | null,
  height: number | null,
): {
  radii: [number, number, number, number];
  clampToFig: boolean;
} | null {
  if (!styles) return { radii: [0, 0, 0, 0], clampToFig: false };
  const base =
    width !== null && height !== null && width > 0 && height > 0
      ? Math.min(width, height)
      : null;
  const radiusValueOf = (token: string | undefined): number | null => {
    if (!token) return 0;
    const percent = token.trim().match(/^(-?[\d.]+)%$/);
    if (percent) {
      if (base === null) return null;
      return Math.max(0, (Number(percent[1]) / 100) * base);
    }
    const value = pxToken(token);
    return value === null ? 0 : Math.max(0, value);
  };
  const horizontal = (str(styles["border-radius"]) ?? "").split("/")[0] ?? "";
  const tokens = splitStyleSpaces(horizontal.trim());
  const expanded: (string | undefined)[] =
    tokens.length === 1
      ? [tokens[0], tokens[0], tokens[0], tokens[0]]
      : tokens.length === 2
        ? [tokens[0], tokens[1], tokens[0], tokens[1]]
        : tokens.length === 3
          ? [tokens[0], tokens[1], tokens[2], tokens[1]]
          : [tokens[0], tokens[1], tokens[2], tokens[3]];
  const longhands = [
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius",
  ] as const;
  const radii: number[] = [];
  for (const [index, token] of expanded.entries()) {
    const longhand = str(styles[longhands[index] ?? ""]);
    const value = radiusValueOf(
      longhand ? splitStyleSpaces(longhand.trim())[0] : token,
    );
    if (value === null) return null;
    radii.push(base === null ? value : Math.min(value, base / 2));
  }
  return {
    radii: [radii[0] ?? 0, radii[1] ?? 0, radii[2] ?? 0, radii[3] ?? 0],
    clampToFig: base === null,
  };
}

function borderWidthOf(styles: JsonObject | null, side: string): number {
  return (
    expectedBorderSides(styles).find((entry) => entry.side === side)?.width ?? 0
  );
}

const NON_TEXT_TAGS = new Set(
  "img input textarea select canvas svg path circle ellipse rect line polyline polygon br hr iframe video audio ::before ::after".split(
    " ",
  ),
);

// Transformação que o emissor aplica a este filho (scroll-fit,
// clamp ou respiro de rótulo), composta com a herdada do ancestral.
function childTransform(
  parent: FigNodeChange,
  child: FigNodeChange,
  siblings: FigNodeChange[],
  inherited: ExpectedTransform | null,
  frameWidth: number | null,
): ExpectedTransform | null {
  const parentRect = rectOf(parent);
  const childRect = rectOf(child);
  const parentStyles = stylesOf(parent);
  const childStyles = stylesOf(child);
  const overflowX = `${str(parentStyles?.overflow) ?? ""} ${str(parentStyles?.["overflow-x"]) ?? ""}`;
  const parentClips = /hidden|clip|auto|scroll/.test(
    `${overflowX} ${str(parentStyles?.["overflow-y"]) ?? ""}`,
  );
  const isAbsolute = (no: FigNodeChange): boolean => {
    const position = str(stylesOf(no)?.position);
    return position === "absolute" || position === "fixed";
  };
  let localScale = 1;
  let localX: ((value: number) => number) | null = null;
  let relX =
    childRect.x !== null && parentRect.x !== null
      ? childRect.x - parentRect.x
      : null;
  let fitted = false;

  if (
    /auto|scroll/.test(overflowX) &&
    parentRect.x !== null &&
    parentRect.width !== null
  ) {
    const members = siblings.filter(
      (sibling) => sibling.hidden !== true && !isAbsolute(sibling),
    );
    const memberRects = members.map((member) => rectOf(member));
    if (
      members.includes(child) &&
      memberRects.every(
        (rect) =>
          rect.x !== null &&
          rect.y !== null &&
          rect.width !== null &&
          rect.height !== null,
      )
    ) {
      const lefts = memberRects.map((rect) => rect.x ?? 0);
      const rights = memberRects.map(
        (rect) => (rect.x ?? 0) + (rect.width ?? 0),
      );
      const tops = memberRects.map((rect) => rect.y ?? 0);
      const bottoms = memberRects.map(
        (rect) => (rect.y ?? 0) + (rect.height ?? 0),
      );
      const contentLeft = Math.min(...lefts);
      const extent = Math.max(...rights) - contentLeft;
      const padLeft = paddingSideOf(parentStyles, "left");
      const padRight = paddingSideOf(parentStyles, "right");
      const borderLeft = borderWidthOf(parentStyles, "left");
      const innerWidth =
        parentRect.width -
        padLeft -
        padRight -
        borderLeft -
        borderWidthOf(parentStyles, "right");
      const single = members.length === 1;
      const singleRow = single || Math.max(...tops) < Math.min(...bottoms);
      if (innerWidth > 0 && extent > innerWidth + 2 && singleRow) {
        const scale = (innerWidth * (1 - SCROLL_FIT_BREATHING)) / extent;
        const minScale = single ? SCROLL_FIT_MIN_SINGLE : SCROLL_FIT_MIN_ROW;
        if (scale >= minScale && scale < 1) {
          fitted = true;
          localScale = scale;
          const innerLeft = borderLeft + padLeft;
          const targetLeft =
            parentRect.x + innerLeft + (innerWidth - extent * scale) / 2;
          localX = (value) => targetLeft + (value - contentLeft) * scale;
          relX =
            targetLeft +
            ((childRect.x ?? contentLeft) - contentLeft) * scale -
            parentRect.x;
        }
      }
    }
  }

  if (!fitted) {
    let delta = 0;
    if (
      !parentClips &&
      isAbsolute(child) &&
      childRect.x !== null &&
      childRect.width !== null &&
      frameWidth !== null &&
      childRect.width > 0 &&
      childRect.width <= frameWidth - EDGE_BREATHING_PX * 2
    ) {
      const left = childRect.x;
      const right = left + childRect.width;
      if (left < 0 && -left <= childRect.width / 2)
        delta = EDGE_BREATHING_PX - left;
      else if (right > frameWidth && right - frameWidth <= childRect.width / 2)
        delta = frameWidth - EDGE_BREATHING_PX - right;
      else if (
        str(child.tag) === "button" &&
        parentRect.x !== null &&
        parentRect.width !== null
      ) {
        // Espelho do clamp contra o pai sem margem de tela.
        const parentRight = parentRect.x + parentRect.width;
        if (
          left < parentRect.x &&
          left + childRect.width / 2 >= parentRect.x &&
          parentRect.x < childRect.width / 2
        )
          delta = parentRect.x + EDGE_BREATHING_PX - left;
        else if (
          right > parentRight &&
          right - childRect.width / 2 <= parentRight &&
          frameWidth - parentRight < childRect.width / 2
        )
          delta = parentRight - EDGE_BREATHING_PX - right;
      }
    }
    if (delta !== 0) {
      localX = (value) => value + delta;
      if (relX !== null) relX += delta;
    }
    const text = str(child.text)?.trim() ?? "";
    const align = str(childStyles?.["text-align"]);
    const fontPx = pxToken(childStyles?.["font-size"]) ?? 16;
    const tracking = pxToken(childStyles?.["letter-spacing"], fontPx) ?? 0;
    if (
      relX !== null &&
      relX >= 0 &&
      relX < EDGE_BREATHING_PX &&
      text.length > 0 &&
      text.length <= 12 &&
      !text.includes("\n") &&
      childrenOfObj(child).length === 0 &&
      !NON_TEXT_TAGS.has(str(child.tag) ?? "") &&
      align !== "center" &&
      align !== "right" &&
      align !== "end" &&
      tracking > 0 &&
      // Espelho do emissor: pílula com paint próprio já tem
      // padding; respiro extra deslocava o badge.
      [undefined, "", "transparent", "rgba(0, 0, 0, 0)"].includes(
        str(childStyles?.["background-color"]) ?? undefined,
      )
    ) {
      const baseLocalX = localX;
      localX = (value) =>
        (baseLocalX ? baseLocalX(value) : value) + EDGE_BREATHING_PX;
    }
  }

  if (!localX && localScale === 1) return inherited;
  const originX = childRect.x ?? parentRect.x ?? 0;
  const originY = childRect.y ?? parentRect.y ?? 0;
  return {
    scale: (inherited?.scale ?? 1) * localScale,
    originX,
    originY,
    shiftX:
      applyTransformX(inherited, localX ? localX(originX) : originX) - originX,
    shiftY: applyTransformY(inherited, originY) - originY,
  };
}

// Tracejado que o estilo capturado promete, na mesma regra do
// emissor (dashPatternOf): stroke-dasharray do SVG ou border
// dashed/dotted. O gate compara presença/tamanho/proporção —
// o valor absoluto escala com o viewBox na emissão.
function expectedDashPattern(
  styles: JsonObject | null,
  attributes: unknown,
): number[] {
  const raw =
    (styles ? str(styles["stroke-dasharray"]) : null) ??
    (isObj(attributes) ? str(attributes["stroke-dasharray"]) : null);
  if (raw && raw.trim().toLowerCase() !== "none" && !raw.includes("%")) {
    const values = raw
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((part) => Number.parseFloat(part));
    if (
      values.length > 0 &&
      values.every((value) => Number.isFinite(value) && value >= 0) &&
      values.some((value) => value > 0)
    )
      return values.length % 2 === 1 ? [...values, ...values] : values;
  }
  // Só borda uniforme traceja via dashPattern do frame; parcial
  // traceja na geometria da faixa border-<lado> (gate fig.border).
  const border = expectedBorder(styles);
  if (border.uniform) {
    const [side] = expectedBorderSides(styles);
    if (side && side.style === "dashed")
      return [side.width * 3, side.width * 2];
    if (side && side.style === "dotted") return [0.01, side.width * 2];
  }
  return [];
}

// Tipos de effect que o estilo capturado promete, na mesma regra
// do emissor (figEffectsOf): sombra por item do box-shadow
// (inset = INNER), blur de backdrop/filter. O gate compara o
// multiset com o .fig; valor fino é coberto por teste do emissor.
function expectedEffectTypes(styles: JsonObject | null): string[] {
  if (!styles) return [];
  const types: string[] = [];
  const shadow = str(styles["box-shadow"]);
  if (shadow && shadow !== "none") {
    let depth = 0;
    let part = "";
    const parts: string[] = [];
    for (const char of shadow) {
      if (char === "(") depth++;
      else if (char === ")") depth--;
      if (char === "," && depth === 0) {
        parts.push(part);
        part = "";
      } else part += char;
    }
    if (part.trim()) parts.push(part);
    for (const item of parts)
      types.push(
        /(^|\s)inset(\s|$)/.test(item) ? "INNER_SHADOW" : "DROP_SHADOW",
      );
  }
  const blur = (value: string | null): boolean =>
    value !== null &&
    /blur\(\s*[\d.]+(px|rem|em)?\s*\)/.test(value) &&
    !/blur\(\s*0(px)?\s*\)/.test(value);
  if (
    blur(
      str(styles["backdrop-filter"]) ?? str(styles["-webkit-backdrop-filter"]),
    )
  )
    types.push("BACKGROUND_BLUR");
  if (blur(str(styles.filter))) types.push("FOREGROUND_BLUR");
  return types;
}

// Pontos da grade que o estilo capturado promete, na mesma regra
// do emissor (backgroundPatternOf/patternDotCenters): camada única
// de radial-gradient com parada visível de raio absoluto pequeno,
// última transparente, background-size em px e repetição. O gate
// compara presença/contagem aproximada com o filho sintético
// background-pattern; teto de 5000 pontos por stride, igual lá.
const MAX_PATTERN_DOTS = 5000;

function patternStopAlpha(raw: string): number {
  const color = raw.trim().toLowerCase();
  if (color === "transparent") return 0;
  const rgba = color.match(
    /^(?:rgba|hsla)\(\s*[^,]+,[^,]+,[^,]+,\s*([\d.]+%?)\s*\)$/,
  );
  if (rgba?.[1])
    return rgba[1].endsWith("%")
      ? Number.parseFloat(rgba[1]) / 100
      : Number.parseFloat(rgba[1]);
  const srgb = color.match(/^color\(\s*srgb\s+[^/)]+\/\s*([\d.]+%?)\s*\)$/);
  if (srgb?.[1])
    return srgb[1].endsWith("%")
      ? Number.parseFloat(srgb[1]) / 100
      : Number.parseFloat(srgb[1]);
  if (/^color-mix\(/.test(color)) {
    // color-mix(cor N%, transparent): alfa proporcional a N.
    const mix = color.match(/([\d.]+)%\s*,\s*transparent\s*\)$/);
    if (mix?.[1]) return Number.parseFloat(mix[1]) / 100;
    if (/transparent\s+([\d.]+)%/.test(color)) {
      const pct = Number.parseFloat(
        color.match(/transparent\s+([\d.]+)%/)?.[1] ?? "0",
      );
      return 1 - pct / 100;
    }
    return 0.5;
  }
  return 1;
}

function expectedPatternDots(
  styles: JsonObject | null,
  width: number | null,
  height: number | null,
): number {
  if (!styles || !width || !height || width <= 0 || height <= 0) return 0;
  const image = str(styles["background-image"]);
  const sizeRaw = str(styles["background-size"]);
  if (!image || !sizeRaw) return 0;
  const layers = splitTopLevel(image).filter((layer) => layer.trim());
  if (layers.length !== 1) return 0;
  const layer = (layers[0] ?? "").trim();
  if (!/^radial-gradient\(/i.test(layer)) return 0;
  const sizeTokens = (splitTopLevel(sizeRaw)[0] ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const stepX = pxToken(sizeTokens[0]);
  const stepY = sizeTokens[1] === undefined ? stepX : pxToken(sizeTokens[1]);
  if (!stepX || !stepY || stepX <= 0 || stepY <= 0) return 0;
  if (width <= stepX && height <= stepY) return 0;
  const repeat = (
    splitTopLevel(str(styles["background-repeat"]) ?? "")[0] ?? ""
  )
    .trim()
    .toLowerCase();
  const repeatX = repeat !== "no-repeat" && repeat !== "repeat-y";
  const repeatY = repeat !== "no-repeat" && repeat !== "repeat-x";
  if (!repeatX && !repeatY) return 0;

  const open = layer.indexOf("(");
  let depth = 1;
  let cursor = open + 1;
  while (cursor < layer.length && depth > 0) {
    if (layer[cursor] === "(") depth++;
    else if (layer[cursor] === ")") depth--;
    cursor++;
  }
  const parts = splitTopLevel(layer.slice(open + 1, cursor - 1));
  const head = (parts[0] ?? "").trim().toLowerCase();
  const hasHead =
    /^(circle|ellipse|closest|farthest|at\s)/.test(head) || /\bat\s/.test(head);
  const rawStops = parts.slice(hasHead ? 1 : 0);
  if (rawStops.length < 2 || rawStops.length > 3) return 0;
  const stops: { alpha: number; positionPx: number | null }[] = [];
  for (const rawStop of rawStops) {
    const match = rawStop
      .trim()
      .match(
        /^([\s\S]+?)(?:\s+(-?[\d.]+)(px|rem|em)(?:\s+-?[\d.]+(?:px|rem|em))?)?$/,
      );
    if (!match?.[1]) return 0;
    stops.push({
      alpha: patternStopAlpha(match[1]),
      positionPx:
        match[2] === undefined
          ? null
          : Number(match[2]) * (match[3] === "px" ? 1 : 16),
    });
  }
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last || first.alpha <= 0 || last.alpha > 0) return 0;
  const visiblePositions = stops
    .filter((stop) => stop.alpha > 0 && stop.positionPx !== null)
    .map((stop) => stop.positionPx as number);
  const dotRadius = visiblePositions.length
    ? Math.max(...visiblePositions)
    : last.positionPx;
  if (
    dotRadius === null ||
    dotRadius <= 0 ||
    dotRadius > Math.min(stepX, stepY) / 2
  )
    return 0;

  let atX = stepX / 2;
  let atY = stepY / 2;
  const atMatch = hasHead ? head.match(/\bat\s+([\s\S]+)$/) : null;
  if (atMatch?.[1]) {
    const tokens = atMatch[1].trim().split(/\s+/).filter(Boolean);
    const axis = (token: string | undefined, step: number): number | null => {
      if (token === undefined || token === "center") return step / 2;
      if (token === "left" || token === "top") return 0;
      if (token === "right" || token === "bottom") return step;
      if (token.endsWith("%")) {
        const pct = Number.parseFloat(token);
        return Number.isFinite(pct) ? (step * pct) / 100 : null;
      }
      return pxToken(token);
    };
    const parsedX = axis(tokens[0], stepX);
    const parsedY = axis(tokens[1], stepY);
    if (parsedX === null || parsedY === null) return 0;
    atX = parsedX;
    atY = parsedY;
  }
  const positionTokens = (
    splitTopLevel(str(styles["background-position"]) ?? "")[0] ?? ""
  )
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const axisOffset = (
    token: string | undefined,
    box: number,
    step: number,
  ): number | null => {
    if (token === undefined) return 0;
    if (token === "left" || token === "top") return 0;
    if (token === "center") return (box - step) / 2;
    if (token === "right" || token === "bottom") return box - step;
    if (token.endsWith("%")) {
      const pct = Number.parseFloat(token);
      return Number.isFinite(pct) ? ((box - step) * pct) / 100 : null;
    }
    return pxToken(token);
  };
  const offsetX = axisOffset(positionTokens[0], width, stepX);
  const offsetY = axisOffset(
    positionTokens[1] ?? (positionTokens.length ? "center" : undefined),
    height,
    stepY,
  );
  if (offsetX === null || offsetY === null) return 0;

  const axisCount = (
    firstCenter: number,
    step: number,
    box: number,
    repeatAxis: boolean,
  ): number => {
    if (!repeatAxis) return 1;
    const start =
      firstCenter + Math.ceil((-dotRadius - firstCenter) / step) * step;
    let count = 0;
    for (let center = start; center - dotRadius < box; center += step) count++;
    return count;
  };
  let cols = axisCount(offsetX + atX, stepX, width, repeatX);
  let rows = axisCount(offsetY + atY, stepY, height, repeatY);
  const total = cols * rows;
  if (total > MAX_PATTERN_DOTS) {
    const stride = Math.ceil(Math.sqrt(total / MAX_PATTERN_DOTS));
    cols = Math.ceil(cols / stride);
    rows = Math.ceil(rows / stride);
  }
  return cols * rows;
}

// Fade prometido: mask-image de camada unica linear-gradient com
// alguma parada de alfa < 1 (hero: black -> transparent 76%). O
// emissor escreve GRADIENT_LINEAR no fill do background-pattern;
// sem ele os pontos descem com forca constante.
function expectedPatternMaskFade(styles: JsonObject | null): boolean {
  if (!styles) return false;
  const raw = str(styles["mask-image"]) ?? str(styles["-webkit-mask-image"]);
  if (!raw) return false;
  const layers = splitTopLevel(raw).filter((layer) => layer.trim());
  if (layers.length !== 1) return false;
  const layer = (layers[0] ?? "").trim();
  if (!/^linear-gradient\(/i.test(layer)) return false;
  const open = layer.indexOf("(");
  let depth = 1;
  let cursor = open + 1;
  while (cursor < layer.length && depth > 0) {
    if (layer[cursor] === "(") depth++;
    else if (layer[cursor] === ")") depth--;
    cursor++;
  }
  const parts = splitTopLevel(layer.slice(open + 1, cursor - 1));
  const head = (parts[0] ?? "").trim().toLowerCase();
  const stopIndex =
    /^-?[\d.]+deg$/.test(head) ||
    /^to\s+(top|bottom|left|right)(\s+(top|bottom|left|right))?$/.test(head)
      ? 1
      : 0;
  const rawStops = parts.slice(stopIndex);
  if (rawStops.length < 2) return false;
  return rawStops.some((rawStop) => {
    const match = rawStop
      .trim()
      .match(
        /^([\s\S]+?)(?:\s+-?[\d.]+(?:%|px|rem|em)(?:\s+-?[\d.]+(?:%|px|rem|em))?)?$/,
      );
    return match?.[1] ? patternStopAlpha(match[1]) < 1 : false;
  });
}

function expectedFromTree(
  no: FigNodeChange,
  componentNames: Map<string, string>,
  idPrefix: string,
  inheritedHidden = false,
  insideSvg = false,
  transform: ExpectedTransform | null = null,
  frameWidth: number | null = null,
  inheritedPanelTab: string | null = null,
): ExpectedNode {
  const children = childrenOfObj(no);
  const componenteId = str(no.component) ?? str(no.componentId);
  const componentName =
    (isObj(no.component) ? str(no.component.name) : null) ??
    (componenteId ? (componentNames.get(componenteId) ?? null) : null) ??
    // Identidade real do grafo: a entidade do nó instância carrega
    // component.name/masterId mesmo quando a referência no
    // gabarito é o id antigo do bundle (componente-2).
    (str(no.id) ? (componentNames.get(`node:${no.id}`) ?? null) : null);
  const rect = rectOf(no);
  const styles = stylesOf(no);
  // Paint order (same rule as the emitter): stable, numeric
  // z-index of a positioned element, auto/non-positioned as 0.
  const position = str(styles?.position);
  const zRaw = styles?.["z-index"] ?? styles?.zIndex;
  const zNumeric =
    typeof zRaw === "number" && Number.isFinite(zRaw)
      ? zRaw
      : typeof zRaw === "string" && /^-?\d+(\.\d+)?$/.test(zRaw.trim())
        ? Number(zRaw)
        : null;
  const explicitZ =
    position !== null && position !== "static" ? zNumeric : null;
  const hidden =
    inheritedHidden ||
    (isObj(no.attributes) &&
      no.attributes["data-briefingjs-clone"] !== undefined) ||
    no.hidden === true ||
    styles?.display === "none" ||
    styles?.visibility === "hidden" ||
    styles?.visibility === "collapse";
  const inputType = isObj(no.attributes) ? str(no.attributes.type) : null;
  const nativeValueControl =
    str(no.tag) === "input" &&
    ["range", "checkbox", "radio", "file", "color"].includes(inputType ?? "");
  const recognized =
    (isObj(no.attributes)
      ? str(no.attributes["data-briefingjs-reconhecido"])
      : null) ??
    (isObj(no.payload) && isObj(no.payload.attributes)
      ? str(no.payload.attributes["data-briefingjs-reconhecido"])
      : null) ??
    // Modelo de componente no grafo pode perder attributes:
    // a classe do editor/terminal é a identidade que sobra.
    (Array.isArray(no.classes) && no.classes.includes("monaco-editor")
      ? "monaco"
      : Array.isArray(no.classes) && no.classes.includes("xterm")
        ? "xterm"
        : null);
  // Gráfico/grafo reconhecido com bitmap: o emissor descarta os
  // filhos (effectiveChildren) porque o raster já traz barras e
  // rótulos — filho expected aqui seria ausência inventada.
  const panelTab =
    (isObj(no.attributes) ? str(no.attributes["data-painel"]) : null) ??
    str(no.id)?.match(/content-([\w-]+)$/)?.[1] ??
    (isObj(no.attributes)
      ? str(no.attributes["data-dom-id"])?.match(/content-([\w-]+)$/)?.[1]
      : undefined) ??
    inheritedPanelTab;
  const rasterChart =
    (recognized === "grafico" || recognized === "grafo") && isObj(no.image);
  return {
    id: str(no.id) ?? idPrefix,
    figName: componentName ?? selectorOf(no),
    selector: selectorOf(no),
    tag: str(no.tag),
    // Valor de controle nativo não é text: o slider desenha
    // trilho/thumb, não o número como span fantasma.
    text: nativeValueControl ? null : str(no.text),
    width: rect.width === null ? null : rect.width * (transform?.scale ?? 1),
    height: rect.height === null ? null : rect.height * (transform?.scale ?? 1),
    x: rect.x === null ? null : applyTransformX(transform, rect.x),
    y: rect.y === null ? null : applyTransformY(transform, rect.y),
    overflow:
      (styles
        ? [styles.overflow, styles["overflow-x"], styles["overflow-y"]]
            .filter((v): v is string => typeof v === "string")
            .join(" ")
        : null) || null,
    hidden,
    clone:
      isObj(no.attributes) &&
      no.attributes["data-briefingjs-clone"] !== undefined,
    componentName,
    children: rasterChart
      ? []
      : children.map((filho, i) =>
          expectedFromTree(
            filho,
            componentNames,
            `${idPrefix}/${i}`,
            hidden,
            insideSvg || str(no.tag) === "svg",
            childTransform(no, filho, children, transform, frameWidth),
            frameWidth,
            panelTab,
          ),
        ),
    collapses: componentName !== null,
    insideSvg,
    panelTab,
    explicitZ,
    paintZ: explicitZ ?? 0,
    position: styles ? str(styles.position) : null,
    inputType,
    recognized,
    effectTypes: expectedEffectTypes(styles),
    dashPattern: expectedDashPattern(styles, no.attributes),
    patternDots: expectedPatternDots(
      styles,
      rect.width === null ? null : rect.width * (transform?.scale ?? 1),
      rect.height === null ? null : rect.height * (transform?.scale ?? 1),
    ),
    patternMaskFade: expectedPatternMaskFade(styles),
    borderSides: SVG_SHAPE_TAGS.has(str(no.tag) ?? "")
      ? []
      : expectedBorder(styles).sides,
    borderUniform: SVG_SHAPE_TAGS.has(str(no.tag) ?? "")
      ? false
      : expectedBorder(styles).uniform,
    cornerRadii: (() => {
      const promised = expectedCornerRadii(styles, rect.width, rect.height);
      const scale = transform?.scale ?? 1;
      return promised === null
        ? null
        : {
            radii: promised.radii.map((corner) => corner * scale) as [
              number,
              number,
              number,
              number,
            ],
            clampToFig: promised.clampToFig,
          };
    })(),
  };
}

const IMAGE_KINDS: ReadonlySet<string> = new Set(["png", "jpeg", "gif", "svg"]);

function stringRecord(value: unknown): Record<string, string> {
  if (!isObj(value)) return {};
  const record: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value))
    if (typeof entry === "string") record[key] = entry;
  return record;
}

/**
 * Reference tree node as the CaptureNode the lib handlers consume.
 * Extra reference fields (domId, component object, payload) ride
 * along in the spread so identity survives the handler rewrite,
 * exactly as they survive in the emitter's bundle tree.
 */
function captureView(no: FigNodeChange): CaptureNode {
  const rect = rectOf(no);
  const image = isObj(no.image) ? no.image : null;
  const imageKind = str(image?.kind);
  return {
    ...no,
    tag: str(no.tag) ?? "div",
    classes: Array.isArray(no.classes)
      ? no.classes.filter((c): c is string => typeof c === "string")
      : [],
    styles: stringRecord(stylesOf(no)),
    attributes: stringRecord(no.attributes),
    ...(rect.x !== null &&
    rect.y !== null &&
    rect.width !== null &&
    rect.height !== null
      ? {
          rect: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
        }
      : {}),
    ...(Array.isArray(no.constantColors)
      ? {
          constantColors: no.constantColors.filter(
            (c): c is string => typeof c === "string",
          ),
        }
      : {}),
    ...(image && str(image.src) && str(image.data) && imageKind
      ? {
          image: {
            src: str(image.src) as string,
            kind: (IMAGE_KINDS.has(imageKind) ? imageKind : "png") as ImageKind,
            data: str(image.data) as string,
            ...(num(image.width) !== null
              ? { width: num(image.width) as number }
              : {}),
            ...(num(image.height) !== null
              ? { height: num(image.height) as number }
              : {}),
          },
        }
      : {}),
    children: childrenOfObj(no).map(captureView),
  };
}

/**
 * The emitter rewrites collapsed lib nodes (Monaco/xterm/PDF/graph/
 * canvas/carousel) through applyLibHandlers before emitting: the
 * synthetic children ARE the shipped frame. The expected tree must
 * run the same rewrite, or every handler child lands unmatched
 * (350 nodes on the html lab) and the nodeMap limitation hides real
 * mismatches behind handler structure.
 */
function handledTree(no: FigNodeChange): FigNodeChange {
  return asFigNodeChange(toJsonObject(applyLibHandlers(captureView(no)))) ?? no;
}

interface ExpectedRoots {
  screens: ExpectedNode[];
  components: ExpectedNode[];
  tokens: Map<string, string>;
}

function expectedRoots(graph: unknown, reference: unknown): ExpectedRoots {
  const g = isObj(graph) ? graph : {};
  const entities = Array.isArray(g.entities) ? g.entities.filter(isObj) : [];
  const componentNames = new Map<string, string>();
  for (const e of entities) {
    if (e.kind === "component" && str(e.id))
      componentNames.set(e.id as string, str(e.name) ?? (e.id as string));
    // Nó instância do grafo: id do nó -> nome do componente. É a
    // identidade que a emissão usou pra gerar o INSTANCE; a tela
    // do gabarito referencia o id antigo do bundle (componente-2),
    // que não existe como entidade.
    if (
      e.kind === "no" &&
      str(e.id) &&
      isObj(e.component) &&
      e.component.isMaster !== true &&
      str(e.component.name)
    )
      componentNames.set(`node:${e.id}`, e.component.name as string);
  }
  // Gabarito: componentes[].id é o id do grafo (componente:hash),
  // mas telas/modelo referenciam o id do bundle guardado em
  // modelo.componente (componente-1). Mapear os dois pro nome.
  const gabComp = isObj(reference) ? reference : {};
  if (Array.isArray(gabComp.components))
    for (const comp of gabComp.components.filter(isObj)) {
      const name = str(comp.name) ?? str(comp.name);
      if (!name) continue;
      if (str(comp.id)) componentNames.set(comp.id as string, name);
      const model = isObj(comp.model) ? comp.model : null;
      const refAntiga = model ? str(model.component) : null;
      if (refAntiga) componentNames.set(refAntiga, name);
    }
  const tokens = new Map<string, string>();
  for (const e of entities)
    if (e.kind === "token" && str(e.name) && str(e.id))
      tokens.set((e.name as string).replace(/^--/, ""), e.id as string);

  const gab = isObj(reference) ? reference : {};
  const screens: ExpectedNode[] = [];
  const rawScreens = Array.isArray(gab.captureScreens)
    ? gab.captureScreens
    : gab.screens;
  if (Array.isArray(rawScreens)) {
    for (const screen of rawScreens.filter(isObj)) {
      const size = isObj(screen.size) ? screen.size : {};
      const route = str(screen.route) ?? "/";
      const nomeTamanho = str(size.name) ?? "";
      const root = isObj(screen.root) ? screen.root : null;
      screens.push({
        id: `frame:${route}@${nomeTamanho}`,
        figName: `${route} · ${nomeTamanho}`,
        selector: `${route} · ${nomeTamanho}`,
        tag: null,
        text: null,
        width: num(size.width),
        // Altura do frame = altura da página capturada (raiz), nunca
        // só o viewport: rodapé cortado reprova aqui.
        height: root ? rectOf(root).height : null,
        x: 0,
        y: 0,
        overflow: null,
        hidden: false,
        componentName: null,
        children: root
          ? [
              expectedFromTree(
                handledTree(root),
                componentNames,
                `frame:${route}@${nomeTamanho}/root`,
                false,
                false,
                null,
                num(size.width),
              ),
            ]
          : [],
        collapses: false,
        insideSvg: false,
        panelTab: null,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
        effectTypes: [],
        dashPattern: [],
        patternDots: 0,
        patternMaskFade: false,
        borderSides: [],
        borderUniform: false,
        cornerRadii: { radii: [0, 0, 0, 0], clampToFig: false },
      });
    }
  } else if (entities.length) {
    const byParent = new Map<string, FigNodeChange[]>();
    for (const e of entities) {
      const pai = str(e.parentId);
      if (!pai) continue;
      const lista = byParent.get(pai) ?? [];
      lista.push(e);
      byParent.set(pai, lista);
    }
    const montar = (
      e: FigNodeChange,
      inheritedHidden = false,
      insideSvg = false,
      transform: ExpectedTransform | null = null,
      frameWidth: number | null = null,
      inheritedPanelTab: string | null = null,
    ): ExpectedNode => {
      const children = (byParent.get(e.id as string) ?? []).filter(
        (f) => f.kind === "no",
      );
      const base = expectedFromTree(
        { ...e, children: [] },
        componentNames,
        e.id as string,
        inheritedHidden,
        insideSvg,
        transform,
        frameWidth,
        inheritedPanelTab,
      );
      return {
        ...base,
        children: children.map((filho) =>
          montar(
            filho,
            base.hidden,
            insideSvg || base.tag === "svg",
            childTransform(e, filho, children, transform, frameWidth),
            frameWidth,
            base.panelTab,
          ),
        ),
      };
    };
    for (const e of entities.filter((x) => x.kind === "screen")) {
      const route = str(e.route) ?? "/";
      const bp = str(e.breakpoint) ?? "";
      screens.push({
        id: e.id as string,
        figName: `${route} · ${bp}`,
        selector: `${route} · ${bp}`,
        tag: null,
        text: null,
        width: rectOf(e).width,
        height: null,
        x: 0,
        y: 0,
        overflow: null,
        hidden: false,
        componentName: null,
        children: (byParent.get(e.id as string) ?? [])
          .filter((f) => f.kind === "no")
          .map((child) => montar(child, false, false, null, rectOf(e).width)),
        collapses: false,
        insideSvg: false,
        panelTab: null,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
        effectTypes: [],
        dashPattern: [],
        patternDots: 0,
        patternMaskFade: false,
        borderSides: [],
        borderUniform: false,
        cornerRadii: { radii: [0, 0, 0, 0], clampToFig: false },
      });
    }
  }

  const components: ExpectedNode[] = [];
  const gabComponentes = Array.isArray(gab.components)
    ? gab.components.filter(isObj)
    : [];
  if (gabComponentes.length) {
    for (const comp of gabComponentes) {
      const id = str(comp.id) ?? `component:${str(comp.name) ?? "?"}`;
      const name = str(comp.name) ?? str(comp.name) ?? id;
      const model = isObj(comp.model) ? comp.model : null;
      components.push({
        id,
        figName: name,
        selector: name,
        tag: model ? str(model.tag) : null,
        text: model ? (str(model.text) ?? str(model.text)) : null,
        width: null, // símbolo nasce na mediana das instâncias
        height: model ? rectOf(model).height : null,
        x: model ? rectOf(model).x : null,
        y: model ? rectOf(model).y : null,
        overflow: null,
        // Modelo oculto (dialog fechado, aria fora da tela): quem
        // governa a visibilidade do símbolo é a instância.
        hidden: model?.hidden === true,
        componentName: name,
        children: model
          ? childrenOfObj(handledTree(model)).map((filho, i, children) =>
              expectedFromTree(
                filho,
                componentNames,
                `${id}#model/${i}`,
                model.hidden === true,
                str(model.tag) === "svg",
                // Modelo mede no viewport largo fixo do emissor.
                childTransform(model, filho, children, null, 1366),
                1366,
              ),
            )
          : [],
        collapses: false,
        insideSvg: false,
        panelTab: null,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
        // Raiz do modelo vira o SYMBOL: effects dela moram nele.
        effectTypes: model ? expectedEffectTypes(stylesOf(model)) : [],
        dashPattern: model
          ? expectedDashPattern(stylesOf(model), model.attributes)
          : [],
        patternDots: model
          ? expectedPatternDots(
              stylesOf(model),
              rectOf(model).width,
              rectOf(model).height,
            )
          : 0,
        patternMaskFade: model
          ? expectedPatternMaskFade(stylesOf(model))
          : false,
        borderSides: model ? expectedBorder(stylesOf(model)).sides : [],
        borderUniform: model ? expectedBorder(stylesOf(model)).uniform : false,
        cornerRadii: model
          ? expectedCornerRadii(
              stylesOf(model),
              rectOf(model).width,
              rectOf(model).height,
            )
          : {
              radii: [0, 0, 0, 0] as [number, number, number, number],
              clampToFig: false,
            },
      });
    }
  } else {
    for (const e of entities.filter((x) => x.kind === "component")) {
      const model =
        isObj(e.payload) && isObj(e.payload.model) ? e.payload.model : null;
      components.push({
        id: e.id as string,
        figName: str(e.name) ?? (e.id as string),
        selector: str(e.name) ?? (e.id as string),
        tag: model ? str(model.tag) : null,
        text: model ? (str(model.text) ?? str(model.text)) : null,
        width: null,
        height: model ? rectOf(model).height : null,
        x: model ? rectOf(model).x : null,
        y: model ? rectOf(model).y : null,
        overflow: null,
        // Modelo oculto (dialog fechado, aria fora da tela): quem
        // governa a visibilidade do símbolo é a instância.
        hidden: model?.hidden === true,
        componentName: str(e.name),
        children: model
          ? childrenOfObj(model).map((filho, i, children) =>
              expectedFromTree(
                filho,
                componentNames,
                `${e.id}#model/${i}`,
                model.hidden === true,
                str(model.tag) === "svg",
                childTransform(model, filho, children, null, 1366),
                1366,
              ),
            )
          : [],
        collapses: false,
        insideSvg: false,
        panelTab: null,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
        // Raiz do modelo vira o SYMBOL: effects dela moram nele.
        effectTypes: model ? expectedEffectTypes(stylesOf(model)) : [],
        dashPattern: model
          ? expectedDashPattern(stylesOf(model), model.attributes)
          : [],
        patternDots: model
          ? expectedPatternDots(
              stylesOf(model),
              rectOf(model).width,
              rectOf(model).height,
            )
          : 0,
        patternMaskFade: model
          ? expectedPatternMaskFade(stylesOf(model))
          : false,
        borderSides: model ? expectedBorder(stylesOf(model)).sides : [],
        borderUniform: model ? expectedBorder(stylesOf(model)).uniform : false,
        cornerRadii: model
          ? expectedCornerRadii(
              stylesOf(model),
              rectOf(model).width,
              rectOf(model).height,
            )
          : {
              radii: [0, 0, 0, 0] as [number, number, number, number],
              clampToFig: false,
            },
      });
    }
  }
  return { screens, components, tokens };
}

// --- casamento estrutural -------------------------------------------

export interface FigNodeMap {
  version: 1;
  /** guid ("sessionID:localID") -> graphId */
  map: Record<string, string>;
  unmatchedFig: { guid: string; type: string; name: string; reason: string }[];
  unmatchedExpected: { id: string; name: string; reason: string }[];
  containers: { guid: string; type: string; name: string }[];
  counts: {
    figNodes: number;
    matched: number;
    unmatchedFig: number;
    unmatchedExpected: number;
  };
}

export interface FigStructuralFinding {
  severity: "fail" | "limitation";
  field: string;
  expected: string;
  obtained: string;
  message: string;
  nodeId: string | null;
  nodeName: string | null;
}

const normText = (t: string) => t.replace(/\s+/g, " ").trim();

// Mirror of the emitter's INLINE_RUN_TAGS (collectTextRuns): these
// children ship fused into the parent's single TEXT as styled runs,
// never as fig nodes of their own.
const INLINE_RUN_TAGS: ReadonlySet<string> = new Set(
  "span a strong em code small b i u s mark sub sup time abbr cite label".split(
    " ",
  ),
);

function isInlineRunTree(exp: ExpectedNode): boolean {
  return (
    exp.tag !== null &&
    INLINE_RUN_TAGS.has(exp.tag) &&
    exp.children.every(isInlineRunTree)
  );
}

function isRecognizedEditor(exp: ExpectedNode): boolean {
  return (
    exp.recognized === "monaco" ||
    exp.recognized === "xterm" ||
    exp.figName.includes("monaco-editor") ||
    exp.figName.includes(".xterm")
  );
}

/** Editor/terminal reconhecido desenha só o viewport: cada linha
 * emitida é prefixo da linha correspondente do modelo. */
function recognizedViewportText(exp: ExpectedNode, figText: string): boolean {
  if (!isRecognizedEditor(exp) || !exp.text) return false;
  const modelLines = exp.text.split("\n");
  const figLines = figText.split("\n");
  return figLines.every((line, index) =>
    (modelLines[index] ?? "").startsWith(line),
  );
}

function score(fig: FigNode, exp: ExpectedNode, composedName?: string): number {
  // Id diferente e identidade diferente (painel radix
  // content-editor x content-markdown): prefixo de tag nao casa
  // um painel com o outro, cada um fica nao-casado nomeado.
  const figId = fig.name.match(/#([\w-]+)/)?.[1];
  const expId = exp.figName.match(/#([\w-]+)/)?.[1];
  if (figId && expId && figId !== expId) return 0;
  // Componente expandido inline casa pelo seletor (ou nome do
  // componente); prefixo de tag + largura nao casa irmao errado.
  if (
    exp.componentName &&
    fig.type !== "INSTANCE" &&
    fig.type !== "SYMBOL" &&
    fig.name !== exp.selector &&
    fig.name !== exp.componentName
  )
    return 0;
  let pontos = 0;
  if (fig.name === exp.figName) pontos += 4;
  else if (composedName && fig.name === composedName) pontos += 4;
  else if (exp.componentName && fig.name === exp.componentName) pontos += 4;
  else if (exp.tag && fig.name.startsWith(exp.tag)) pontos += 1;
  if (fig.text && exp.text && normText(fig.text) === normText(exp.text))
    pontos += 3;
  if (fig.type === "INSTANCE" && exp.componentName) pontos += 2;
  // SVG shape ships as a VECTOR glyph: the type itself is the
  // match signal, so a selector name the emitter shortened still
  // pairs (fig.iconGlyph then judges geometry/paint). A FRAME in
  // its place keeps matching by name so the gate can fail it
  // instead of the pair dissolving into unmatched.
  if (fig.type === "VECTOR" && isSvgShape(exp)) pontos += 2;
  if (fig.type === "TEXT" && exp.text && exp.children.length === 0) pontos += 1;
  // Width is a tie-break bonus only on top of an identity signal
  // (name/tag/text/type). Width alone paired a synthetic "span"
  // TEXT with an expected svg "path" and cascaded fig.name +
  // fig.iconGlyph + fig.size findings instead of unmatched both
  // sides, which is the honest failure.
  if (
    pontos > 0 &&
    fig.width !== null &&
    exp.width !== null &&
    Math.abs(fig.width - exp.width) <= Math.max(8, exp.width * 0.1)
  )
    pontos += 1;
  return pontos;
}

export function buildFigNodeMap(
  nodes: FigNode[],
  graph: unknown,
  reference: unknown,
  /** .fig zip image entries: hash hex -> byte format (png/svg/...). */
  imageFormats?: Map<string, string>,
  opts: {
    /** Abas cujo painel o emissor substituiu pelo painel
     * inicializado da tela de estado, dado tipado da emissao:
     * texto/nome dentro do painel diverge da casca do DOM base
     * por construção — limitação nomeada, não falha. Sem o nome,
     * a mesma divergência reprova. */
    substitutedPanels?: string[];
    /** Deltas geometricos intencionais declarados pela emissao
     * (altura uniforme de variante empurrando a pagina), dado
     * tipado: a cascata estrutural confere contra
     * reference+delta exato. Sem o delta, ou com delta errado,
     * a mesma geometria reprova — tolerancia nao afrouxa. */
    intentionalDeltas?: IntentionalGeometryDelta[];
  } = {},
): { nodeMap: FigNodeMap; findings: FigStructuralFinding[] } {
  const roots = expectedRoots(graph, reference);
  const byGuid = new Map(nodes.map((n) => [n.guid, n]));
  const childrenOf = new Map<string, FigNode[]>();
  for (const node of nodes) {
    if (!node.parentGuid) continue;
    const lista = childrenOf.get(node.parentGuid) ?? [];
    lista.push(node);
    childrenOf.set(node.parentGuid, lista);
  }
  // position é base-94 de largura fixa (posicao() do emissor):
  // ordem é a lexicográfica por code unit. localeCompare ordena
  // pontuação por regra de locale e embaralha os irmãos
  // (seções/carrossel fora de ordem -> DP casa vizinho errado).
  for (const lista of childrenOf.values())
    lista.sort((a, b) =>
      a.position < b.position ? -1 : a.position > b.position ? 1 : 0,
    );

  const map: Record<string, string> = {};
  const unmatchedFig: FigNodeMap["unmatchedFig"] = [];
  const unmatchedExpected: FigNodeMap["unmatchedExpected"] = [];
  const containers: FigNodeMap["containers"] = [];
  const findings: FigStructuralFinding[] = [];
  const casados = new Set<string>();
  const matchedPairs: { fig: FigNode; exp: ExpectedNode }[] = [];

  const substitutedPanels = opts.substitutedPanels ?? [];
  // Painel substituido casa pela aba nomeada (data-painel do
  // expected), nunca pela classe generica tab-painel: qualquer
  // painel divergente viraria passe livre. A variante que contem
  // o clone conferido nao veta: so a variante inicial
  // (tab=editor) confere contra o modelo, e ela contem TODOS os
  // paineis (ocultos exceto o dela) — o miolo substituido do
  // grafo/pdf mora dentro do clone tab=editor. Vetar por
  // tab=<outra> reprovava os 9 texto/nome do lab html mesmo com
  // a substituicao nomeada. Identidade e o painel nomeado +
  // ancestral tab-painel no .fig; aba errada nomeada reprova.
  const insideSubstitutedPanel = (fig: FigNode, exp: ExpectedNode): boolean => {
    if (!exp.panelTab || !substitutedPanels.includes(exp.panelTab))
      return false;
    let current: FigNode | undefined = fig;
    const seen = new Set<string>();
    while (current && !seen.has(current.guid)) {
      if (current.name.includes("tab-painel")) return true;
      seen.add(current.guid);
      current = current.parentGuid ? byGuid.get(current.parentGuid) : undefined;
    }
    return false;
  };

  // Cascata do delta intencional, derivada da arvore expected
  // (reference), nunca da geometria emitida: instancia do
  // componente nomeado no frame do breakpoint e seus ancestrais
  // ganham altura; irmaos abaixo dela/de cada ancestral (y do
  // reference maior, mesma regra do emissor) e descendentes
  // ganham y. Fora da cascata, expected e o reference puro.
  // Delta duplicado identico conta uma vez; conflitante, o
  // primeiro manda e a geometria que seguir o outro reprova.
  const heightDeltaOf = new Map<ExpectedNode, number>();
  const yDeltaOf = new Map<ExpectedNode, number>();
  const composedNameOf = new Map<ExpectedNode, string>();
  const consumedByComposed = new Set<ExpectedNode>();
  {
    const declared = new Map<string, IntentionalGeometryDelta>();
    for (const delta of opts.intentionalDeltas ?? []) {
      if (!(delta.deltaPx > 0)) continue;
      const key = `${delta.kind}:${delta.componentName}:${delta.breakpoint}`;
      if (!declared.has(key)) declared.set(key, delta);
    }
    for (const delta of declared.values()) {
      if (delta.kind === "composed-state") {
        // Composto: so o no do painel ganha nome/altura/y do
        // estado; ancestrais e irmaos ficam no reference puro,
        // porque a caixa barra+painel nao muda.
        for (const screen of roots.screens) {
          const sizeName = screen.figName.match(
            /· (mobile|tablet|wide|pc)(?:·|$)/,
          )?.[1];
          const breakpoint = sizeName === "wide" ? "pc" : sizeName;
          if (breakpoint !== delta.breakpoint) continue;
          const walk = (node: ExpectedNode): void => {
            if (
              delta.barComponentName &&
              node.componentName === delta.barComponentName
            )
              consumedByComposed.add(node);
            if (node.componentName === delta.componentName) {
              heightDeltaOf.set(
                node,
                (heightDeltaOf.get(node) ?? 0) + delta.deltaPx,
              );
              yDeltaOf.set(node, (yDeltaOf.get(node) ?? 0) + delta.yDeltaPx);
              composedNameOf.set(node, delta.stateName);
            }
            for (const child of node.children) walk(child);
          };
          walk(screen);
        }
        continue;
      }
      for (const screen of roots.screens) {
        const sizeName = screen.figName.match(
          /· (mobile|tablet|wide|pc)(?:·|$)/,
        )?.[1];
        const breakpoint = sizeName === "wide" ? "pc" : sizeName;
        if (breakpoint !== delta.breakpoint) continue;
        const parentOf = new Map<ExpectedNode, ExpectedNode>();
        const instances: ExpectedNode[] = [];
        const walk = (node: ExpectedNode): void => {
          if (node.componentName === delta.componentName) instances.push(node);
          for (const child of node.children) {
            parentOf.set(child, node);
            walk(child);
          }
        };
        walk(screen);
        for (const instance of instances) {
          const chain: ExpectedNode[] = [];
          let current: ExpectedNode | undefined = instance;
          while (current) {
            chain.push(current);
            heightDeltaOf.set(
              current,
              (heightDeltaOf.get(current) ?? 0) + delta.deltaPx,
            );
            current = parentOf.get(current);
          }
          for (const node of chain) {
            const parent = parentOf.get(node);
            if (!parent) continue;
            for (const sibling of parent.children) {
              if (sibling === node) continue;
              const below =
                sibling.y !== null && node.y !== null
                  ? sibling.y > node.y
                  : parent.children.indexOf(sibling) >
                    parent.children.indexOf(node);
              if (!below) continue;
              const mark = (entry: ExpectedNode): void => {
                yDeltaOf.set(entry, (yDeltaOf.get(entry) ?? 0) + delta.deltaPx);
                for (const child of entry.children) mark(child);
              };
              mark(sibling);
            }
          }
        }
      }
    }
  }
  const divergencia = (
    exp: ExpectedNode,
    fig: FigNode,
    field: string,
    expected: string,
    obtained: string,
    message: string,
  ) => {
    // Painel substituido pelo inicializado da tela de estado
    // (nomeado no manifesto): texto/nome do miolo diverge da
    // casca oculta do DOM base que o expected carrega — e o
    // conteudo real, nao divergencia de emissao. So texto/nome;
    // geometria/paint/estrutura dentro do painel seguem falha.
    const namedSubstitution =
      (field === "fig.text" || field === "fig.name") &&
      insideSubstitutedPanel(fig, exp);
    findings.push({
      severity: namedSubstitution ? "limitation" : "fail",
      field,
      expected,
      obtained,
      message: namedSubstitution
        ? `${message} — painel substituido pelo inicializado da tela de estado (${substitutedPanels.join(", ")}), expected e a casca do DOM base`
        : message,
      nodeId: exp.id,
      nodeName: exp.figName,
    });
  };

  const conferirPar = (fig: FigNode, exp: ExpectedNode): void => {
    matchedPairs.push({ fig, exp });
    // Instância expandida por fidelidade (tamanho capturado difere
    // do símbolo, ex. mobile × wide): FRAME com nome seletor é o
    // componente na geometria daquela tela, não divergência.
    const expandedInstance =
      exp.componentName !== null &&
      (fig.type === "FRAME" || fig.type === "TEXT" || fig.type === "VECTOR") &&
      (fig.name === exp.selector || fig.name === exp.componentName);
    // Frame da pagina unica ("/ mobile") casa com a tela
    // dark/pt-BR do breakpoint: nome e o modelo novo, nao
    // divergencia. Classe de tema de lib (vs x vs-dark) e mode,
    // nao identidade do no.
    const breakpointFrame = / (mobile|tablet|pc)$/.test(fig.name);
    const sameName =
      fig.name === exp.figName ||
      fig.name === composedNameOf.get(exp) ||
      fig.name.replace(/\.vs-dark$/, ".vs") ===
        exp.figName.replace(/\.vs-dark$/, ".vs");
    if (!sameName && !expandedInstance && !breakpointFrame)
      divergencia(
        exp,
        fig,
        "fig.name",
        exp.figName,
        fig.name,
        `nó do .fig com name divergente do grafo: expected "${exp.figName}", obtido "${fig.name}" (${fig.guid})`,
      );
    if (fig.type === "INSTANCE" && !exp.componentName)
      divergencia(
        exp,
        fig,
        "fig.type",
        "nó comum (FRAME/TEXT)",
        "INSTANCE",
        `instância no .fig sem component correspondente no grafo: ${exp.figName}`,
      );
    if (
      exp.componentName &&
      fig.type !== "INSTANCE" &&
      fig.type !== "SYMBOL" &&
      fig.type !== "FRAME" &&
      !expandedInstance &&
      !exp.id.includes("#model")
    )
      divergencia(
        exp,
        fig,
        "fig.type",
        `INSTANCE de ${exp.componentName}`,
        fig.type,
        `component ${exp.componentName} não virou instância/símbolo no .fig`,
      );
    // Effects: sombra/blur capturados têm que existir no .fig.
    // INSTANCE herda do símbolo (modelo conferido à parte).
    if (fig.type !== "INSTANCE") {
      const emitted = (
        Array.isArray(fig.raw.effects) ? fig.raw.effects.filter(isObj) : []
      )
        .map((effect) => str(effect.type) ?? "?")
        .sort();
      const promised = [...exp.effectTypes].sort();
      if (emitted.join(",") !== promised.join(","))
        divergencia(
          exp,
          fig,
          "fig.effects",
          promised.join(",") || "(nenhum)",
          emitted.join(",") || "(nenhum)",
          `effects do .fig divergem do estilo capturado em ${exp.figName}: sombra/blur some ou sobra no Figma`,
        );
    }

    // Dash: tracejado capturado tem que existir no .fig (aresta
    // do grafo sólida é divergência, não detalhe). INSTANCE
    // herda do símbolo, como nos effects.
    if (fig.type !== "INSTANCE") {
      const emitted = (
        Array.isArray(fig.raw.dashPattern) ? fig.raw.dashPattern : []
      ).filter((value): value is number => typeof value === "number");
      const promised = exp.dashPattern;
      const ratio = (pattern: number[]): number =>
        pattern.length >= 2 && (pattern[1] as number) > 0
          ? (pattern[0] as number) / (pattern[1] as number)
          : 0;
      const matches =
        emitted.length === promised.length &&
        (promised.length === 0 ||
          Math.abs(ratio(emitted) - ratio(promised)) <=
            Math.max(0.05, ratio(promised) * 0.05));
      if (!matches)
        divergencia(
          exp,
          fig,
          "fig.dash",
          promised.join(",") || "(sólido)",
          emitted.map((value) => value.toFixed(2)).join(",") || "(sólido)",
          `dashPattern do .fig diverge do estilo capturado em ${exp.figName}: tracejado some ou sobra no Figma`,
        );
    }
    // Pattern: grade de pontinhos capturada (radial-gradient
    // repetido com background-size) tem que existir como filho
    // background-pattern com a contagem prometida, e o pai não
    // pode carregar o GRADIENT_RADIAL esticado que a grade virava
    // antes. INSTANCE herda do símbolo, como nos effects.
    if (fig.type !== "INSTANCE") {
      const patternChildren = (childrenOf.get(fig.guid) ?? []).filter(
        (child) =>
          child.type === "VECTOR" && child.name === "background-pattern",
      );
      const emittedDots = patternChildren.reduce(
        (sum, child) =>
          sum +
          child.fillGeometry.reduce(
            (inner, geometry) => inner + geometry.subpaths,
            0,
          ),
        0,
      );
      const promised = exp.patternDots;
      const tolerance = Math.max(2, Math.ceil(promised * 0.1));
      const stretched = (
        Array.isArray(fig.raw.fillPaints)
          ? fig.raw.fillPaints.filter(isObj)
          : []
      ).some(
        (paint) => paint.type === "GRADIENT_RADIAL" && paint.visible !== false,
      );
      const fadePromised = promised > 0 && exp.patternMaskFade;
      const fadeEmitted = patternChildren.some((child) =>
        (Array.isArray(child.raw.fillPaints)
          ? child.raw.fillPaints.filter(isObj)
          : []
        ).some((paint) => {
          if (paint.type !== "GRADIENT_LINEAR" || paint.visible === false)
            return false;
          const alphas = (
            Array.isArray(paint.stops) ? paint.stops.filter(isObj) : []
          ).map((stop) => (isObj(stop.color) ? (num(stop.color.a) ?? 1) : 1));
          // Fade de verdade varia o alfa entre as paradas; alfa
          // baixo constante e so a cor do ponto, nao mascara.
          return (
            alphas.length >= 2 &&
            Math.max(...alphas) > 0 &&
            Math.min(...alphas) <= Math.max(...alphas) * 0.9
          );
        }),
      );
      if (
        Math.abs(emittedDots - promised) > tolerance ||
        (promised > 0 && stretched) ||
        (fadePromised && !fadeEmitted)
      )
        divergencia(
          exp,
          fig,
          "fig.pattern",
          promised > 0
            ? `background-pattern com ~${promised} pontos, pai sem GRADIENT_RADIAL`
            : "(sem grade de pontinhos)",
          `${emittedDots} ponto(s) em ${patternChildren.length} background-pattern${stretched ? ", pai com GRADIENT_RADIAL esticado" : ""}${fadePromised && !fadeEmitted ? ", sem o fade do mask-image" : ""}`,
          `grade de pontinhos do .fig diverge do estilo capturado em ${exp.figName}: pontinhos somem ou viram borrão no Figma`,
        );
    }
    // Border: borda uniforme promete stroke visível no frame;
    // parcial/diferente promete faixa border-<lado> por lado e
    // nenhum stroke nos 4 lados (border-bottom do header sumia
    // lendo o 1º token da lista computada, border-top virava 4
    // lados). INSTANCE herda do símbolo, como nos effects.
    // Caixa colapsada 0×0 (painel inativo oculto na tela) não tem
    // comprimento pra faixa: o emissor pula o lado de comprimento
    // zero e cobrar aqui reprovava 490 nós ocultos do lab html.
    // O símbolo/modelo mantém o tamanho real e segue conferido.
    // Texto casado dentro do wrapper colapsado de mesmo nome idem.
    const parentFig = fig.parentGuid ? byGuid.get(fig.parentGuid) : undefined;
    const collapsedBox =
      (fig.width ?? 0) <= 0 ||
      (fig.height ?? 0) <= 0 ||
      (fig.type === "TEXT" &&
        parentFig?.name === fig.name &&
        ((parentFig.width ?? 0) <= 0 || (parentFig.height ?? 0) <= 0));
    if (fig.type !== "INSTANCE" && !collapsedBox) {
      const stripChildren = (childrenOf.get(fig.guid) ?? []).filter(
        (child) =>
          child.type === "VECTOR" &&
          /^border-(top|right|bottom|left)$/.test(child.name),
      );
      const emittedSides = stripChildren
        .map((child) => child.name.replace("border-", ""))
        .sort();
      const promisedSides = [...exp.borderSides].sort();
      const strokePaints = (
        Array.isArray(fig.raw.strokePaints)
          ? fig.raw.strokePaints.filter(isObj)
          : []
      ).filter((paint) => paint.visible !== false);
      const hasStroke =
        strokePaints.length > 0 && (num(fig.raw.strokeWeight) ?? 0) > 0;
      if (
        emittedSides.join(",") !== promisedSides.join(",") ||
        (exp.borderUniform && !hasStroke) ||
        (promisedSides.length > 0 && hasStroke)
      )
        divergencia(
          exp,
          fig,
          "fig.border",
          exp.borderUniform
            ? "stroke uniforme no frame"
            : promisedSides.length
              ? `faixas ${promisedSides.map((side) => `border-${side}`).join(", ")}, sem stroke nos 4 lados`
              : "(sem borda)",
          `${emittedSides.length ? `faixas ${emittedSides.map((side) => `border-${side}`).join(", ")}` : "sem faixas"}${hasStroke ? ", com stroke no frame" : ""}`,
          `borda do .fig diverge do estilo capturado em ${exp.figName}: lado some ou sobra no Figma`,
        );
    }
    // Radius: raio por canto capturado tem que sair por canto no
    // .fig (aba 7px 7px 0 0 arredondava embaixo lendo o 1º token;
    // blockquote 0 8px 8px 0 arredondava à esquerda). INSTANCE
    // herda do símbolo, como nos effects. Rect esperado colapsado
    // (modelo 0×0) promete sem clamp: clampa pela caixa emitida,
    // que é o tamanho real do símbolo; os dois colapsados (painel
    // inativo) não têm caixa pra conferir.
    const figCollapsed = (fig.width ?? 0) <= 0 || (fig.height ?? 0) <= 0;
    if (
      fig.type !== "INSTANCE" &&
      exp.cornerRadii !== null &&
      !(exp.cornerRadii.clampToFig && figCollapsed)
    ) {
      const emitted: [number, number, number, number] = [
        num(fig.raw.rectangleTopLeftCornerRadius) ??
          num(fig.raw.cornerRadius) ??
          0,
        num(fig.raw.rectangleTopRightCornerRadius) ??
          num(fig.raw.cornerRadius) ??
          0,
        num(fig.raw.rectangleBottomRightCornerRadius) ??
          num(fig.raw.cornerRadius) ??
          0,
        num(fig.raw.rectangleBottomLeftCornerRadius) ??
          num(fig.raw.cornerRadius) ??
          0,
      ];
      const figLimit = exp.cornerRadii.clampToFig
        ? Math.min(fig.width ?? 0, fig.height ?? 0) / 2
        : Number.POSITIVE_INFINITY;
      const promised = exp.cornerRadii.radii.map((corner) =>
        Math.min(corner, figLimit),
      );
      if (
        emitted.some(
          (corner, index) => Math.abs(corner - (promised[index] ?? 0)) > 0.6,
        )
      )
        divergencia(
          exp,
          fig,
          "fig.radius",
          `cantos TL/TR/BR/BL ${promised.map((c) => c.toFixed(1)).join("/")}`,
          `cantos TL/TR/BR/BL ${emitted.map((c) => c.toFixed(1)).join("/")}`,
          `raio por canto do .fig diverge do estilo capturado em ${exp.figName}: canto arredonda ou achata no Figma`,
        );
    }
    // Icon glyph: a visible SVG shape must be a VECTOR with real
    // decoded geometry and a visible paint. A FRAME with a border
    // stroke rendered as an empty square in real Figma while every
    // structural check passed; a full-bounds rectangle outline is
    // the emitter fallback, not the glyph (rect/line shapes are
    // rectangles by nature and exempt from that one clause).
    if (isSvgShape(exp) && !exp.hidden && fig.visible) {
      const geometries = [...fig.fillGeometry, ...fig.strokeGeometry];
      const usable = geometries.filter(
        (geometry) =>
          geometry.valid &&
          geometry.bounds !== null &&
          (geometry.bounds.width > 0 || geometry.bounds.height > 0),
      );
      const hasVisiblePaint = ["fillPaints", "strokePaints"].some((field) => {
        const paints = Array.isArray(fig.raw[field])
          ? fig.raw[field].filter(isObj)
          : [];
        return paints.some((paint) => {
          if (paint.visible === false) return false;
          if ((num(paint.opacity) ?? 1) <= 0) return false;
          const color = isObj(paint.color) ? paint.color : null;
          return (num(color?.a) ?? 1) > 0;
        });
      });
      const rectangleFallback =
        usable.length > 0 &&
        exp.tag !== "rect" &&
        exp.tag !== "line" &&
        // A straight-line path (M2 12h20) expands to a rectangle
        // the height of its stroke: that IS the glyph. The
        // fallback signature needs a substantial box both ways.
        (fig.width === null || fig.width > 4) &&
        (fig.height === null || fig.height > 4) &&
        usable.every(
          (geometry) =>
            geometry.rectangle &&
            geometry.bounds !== null &&
            (fig.width === null || geometry.bounds.width >= fig.width - 1) &&
            (fig.height === null || geometry.bounds.height >= fig.height - 1),
        );
      const problems: string[] = [];
      if (fig.type !== "VECTOR")
        problems.push(`kind ${fig.type} em vez de VECTOR`);
      if (usable.length === 0)
        problems.push(
          geometries.length === 0
            ? "sem fillGeometry/strokeGeometry"
            : "geometria vazia/inválida (commandsBlob sem desenho)",
        );
      else if (rectangleFallback)
        problems.push("geometria é o retângulo fallback da caixa inteira");
      if (!hasVisiblePaint) problems.push("sem paint visível");
      // Stroke-only glyph shipped as expanded outline in
      // strokeGeometry + stroke paint rendered empty in real
      // Figma (theme button): the outline must be fillGeometry
      // painted with the stroke color.
      const hasFillGeometry = fig.fillGeometry.some(
        (geometry) => geometry.valid && geometry.bounds !== null,
      );
      const hasStrokeGeometry = fig.strokeGeometry.some(
        (geometry) => geometry.valid && geometry.bounds !== null,
      );
      const fillPaints = Array.isArray(fig.raw.fillPaints)
        ? fig.raw.fillPaints.filter(isObj)
        : [];
      if (
        hasStrokeGeometry &&
        !hasFillGeometry &&
        !fillPaints.some((paint) => paint.visible !== false)
      )
        problems.push(
          "outline do stroke em strokeGeometry sem fillGeometry (quadrado vazio no Figma)",
        );
      if (problems.length)
        divergencia(
          exp,
          fig,
          "fig.iconGlyph",
          `VECTOR com geometria real e paint visível para <${exp.tag}> do svg`,
          `${fig.type} "${fig.name}": ${problems.join("; ")}`,
          `ícone SVG sem glifo no .fig: ${exp.figName} renderiza como quadradinho vazio (${problems.join("; ")})`,
        );
    }
    if (
      fig.type === "TEXT" &&
      exp.text !== null &&
      normText(fig.text ?? "") !== normText(exp.text) &&
      !recognizedViewportText(exp, fig.text ?? "")
    )
      divergencia(
        exp,
        fig,
        "fig.text",
        JSON.stringify(exp.text),
        JSON.stringify(fig.text),
        `text do .fig divergente do reference em ${exp.figName}`,
      );
    // Nó rotacionado (ou dentro de rotacionado): gabarito é AABB,
    // .fig é caixa sem rotação — tamanho/posição não comparáveis
    // campo a campo; overlap/clip conferem o resultado.
    const rotatedChainSize = (node: FigNode): boolean => {
      let current: FigNode | undefined = node;
      const seen = new Set<string>();
      while (current && !seen.has(current.guid)) {
        if (current.rotated) return true;
        seen.add(current.guid);
        current = current.parentGuid
          ? byGuid.get(current.parentGuid)
          : undefined;
      }
      return false;
    };
    const sizeComparable = !rotatedChainSize(fig);
    for (const [field, figValor, expValor] of [
      ["width", fig.width, exp.width],
      ["height", fig.height, exp.height],
    ] as const) {
      if (!sizeComparable) continue;
      if (figValor === null || expValor === null || expValor === 0) continue;
      const tolerancia = 2;
      // TEXT WIDTH_AND_HEIGHT: initial box is widened to the
      // conservative glyph estimate so import does not wrap it;
      // wider than captured is the fix, narrower still fails.
      if (
        field === "width" &&
        fig.type === "TEXT" &&
        fig.textAutoResize === "WIDTH_AND_HEIGHT" &&
        figValor >= expValor
      )
        continue;
      // Altura na cascata do delta intencional confere contra
      // reference+delta exato (instancia/ancestrais); largura e
      // altura fora da cascata, reference puro.
      const deltaPx = field === "height" ? (heightDeltaOf.get(exp) ?? 0) : 0;
      const expectedValor = expValor + deltaPx;
      if (Math.abs(figValor - expectedValor) > tolerancia)
        divergencia(
          exp,
          fig,
          `fig.size.${field}`,
          `${Math.round(expectedValor)}px`,
          `${Math.round(figValor)}px`,
          `size do .fig divergente em ${exp.figName}: ${field} expected ${Math.round(expectedValor)}px${deltaPx ? ` (reference ${Math.round(expValor)}px + delta intencional ${Math.round(deltaPx)}px)` : ""}, obtido ${Math.round(figValor)}px (tolerância ${tolerancia}px)`,
        );
    }
  };

  const casarFilhos = (fig: FigNode, exp: ExpectedNode): void => {
    const figFilhos = childrenOf.get(fig.guid) ?? [];
    if (exp.collapses && fig.type === "INSTANCE") {
      // Instância: subárvore DOM vira override, não nó filho.
      for (const filho of figFilhos) {
        unmatchedFig.push({
          guid: filho.guid,
          type: filho.type,
          name: filho.name,
          reason: `filho de instância ${exp.figName}: estrutura interna não é nó do grafo`,
        });
        casados.add(filho.guid);
      }
      return;
    }
    // Fundo da tela mora no fill do frame (Bruno, 2026-12-29):
    // retangulo screen-background separado nao casa e reprova.
    const expandMargin = (children: FigNode[]): FigNode[] =>
      children.flatMap((child) => {
        if (child.type === "FRAME" && child.name === "margin") {
          map[child.guid] = exp.id;
          casados.add(child.guid);
          return expandMargin(childrenOf.get(child.guid) ?? []);
        }
        return [child];
      });
    const restantes = expandMargin(figFilhos).filter((child) => {
      if (
        exp.tag === "input" &&
        exp.inputType === "range" &&
        ["range-track", "range-fill", "range-thumb"].includes(child.name)
      ) {
        map[child.guid] = exp.id;
        casados.add(child.guid);
        return false;
      }
      // Dot-grid layer: synthetic VECTOR behind the real children,
      // part of the parent's background, not a graph node. The
      // fig.pattern gate counts its dots against the promise.
      if (child.type === "VECTOR" && child.name === "background-pattern") {
        map[child.guid] = exp.id;
        casados.add(child.guid);
        return false;
      }
      // Border strip: synthetic VECTOR on one edge of the parent
      // box, part of the parent's border, not a graph node. The
      // fig.border gate checks the promised sides.
      if (
        child.type === "VECTOR" &&
        /^border-(top|right|bottom|left)$/.test(child.name)
      ) {
        map[child.guid] = exp.id;
        casados.add(child.guid);
        return false;
      }
      return true;
    });
    if (
      fig.type === "FRAME" &&
      exp.text &&
      exp.children.length === 0 &&
      restantes.length === 1 &&
      restantes[0]?.type === "TEXT" &&
      restantes[0].name === exp.figName
    ) {
      const text = restantes[0];
      map[text.guid] = exp.id;
      casados.add(text.guid);
      if (
        normText(text.text ?? "") !== normText(exp.text) &&
        !recognizedViewportText(exp, text.text ?? "")
      )
        divergencia(
          exp,
          text,
          "fig.text",
          JSON.stringify(exp.text),
          JSON.stringify(text.text),
          `text do .fig divergente do reference em ${exp.figName}`,
        );
      return;
    }
    // Runs inline fundidos: título/parágrafo com span/strong vira
    // um TEXT só com characterStyleIDs (collectTextRuns do
    // emissor) — os filhos inline não são nós do .fig. Contá-los
    // como expected ausente (428 no lab html) escondia ausência
    // real atrás da fusão; aqui cada texto inline tem que estar
    // dentro do TEXT embarcado, senão reprova fig.text.
    const fusedTextNode =
      fig.type === "TEXT"
        ? fig
        : fig.type === "FRAME" &&
            restantes.length === 1 &&
            restantes[0]?.type === "TEXT" &&
            restantes[0].name === exp.figName
          ? restantes[0]
          : null;
    if (
      fusedTextNode &&
      exp.children.length > 0 &&
      exp.children.every(isInlineRunTree)
    ) {
      if (fusedTextNode !== fig) {
        map[fusedTextNode.guid] = exp.id;
        casados.add(fusedTextNode.guid);
      }
      const shipped = normText(fusedTextNode.text ?? "");
      const inlineTexts: { node: ExpectedNode; text: string }[] = [];
      const collectInline = (node: ExpectedNode): void => {
        if (node.hidden) return;
        if (node.text?.trim()) inlineTexts.push({ node, text: node.text });
        for (const child of node.children) collectInline(child);
      };
      for (const child of exp.children) collectInline(child);
      if (fusedTextNode !== fig && exp.text?.trim())
        inlineTexts.push({ node: exp, text: exp.text });
      for (const { node, text } of inlineTexts)
        if (!shipped.includes(normText(text)))
          divergencia(
            node,
            fusedTextNode,
            "fig.text",
            JSON.stringify(text),
            JSON.stringify(fusedTextNode.text),
            `run inline ${node.figName} ausente do TEXT fundido de ${exp.figName} no .fig`,
          );
      return;
    }
    // Texto direto de nó que não é TEXT (input/textarea com
    // placeholder/valor, label/botão com texto misto, pseudo): a
    // emissão sintetiza um span TEXT filho (filhosDe), depois do
    // ::before em fluxo quando há um (▶ do botão Rodar). Ele é o
    // texto do próprio nó expected — casa com o mesmo id e o texto
    // é conferido; divergente reprova, não vira "não casado".
    // Sem o span, o texto sumiu da emissão.
    if (fig.type === "FRAME" && exp.text) {
      const sinteticoIndex = restantes.findIndex(
        (child) => child.type === "TEXT" && child.name === "span",
      );
      const sintetico =
        sinteticoIndex >= 0 ? restantes[sinteticoIndex] : undefined;
      if (sintetico?.type === "TEXT" && sintetico.name === "span") {
        map[sintetico.guid] = exp.id;
        casados.add(sintetico.guid);
        if (
          normText(sintetico.text ?? "") !== normText(exp.text) &&
          !recognizedViewportText(exp, sintetico.text ?? "")
        )
          divergencia(
            exp,
            sintetico,
            "fig.text",
            JSON.stringify(exp.text),
            JSON.stringify(sintetico.text),
            `text do .fig divergente do reference em ${exp.figName}`,
          );
        restantes.splice(sinteticoIndex, 1);
      } else if (
        exp.children.length > 0 ||
        (exp.tag !== null &&
          ["input", "textarea", "select", "::before", "::after"].includes(
            exp.tag,
          ))
      ) {
        divergencia(
          exp,
          fig,
          "fig.text",
          JSON.stringify(exp.text),
          "(sem nó de text no .fig)",
          `text do reference ausente no .fig em ${exp.figName}`,
        );
      }
    }
    // Paint order: expected siblings sorted by the emitter rule
    // (stable, numeric z-index of a positioned element, auto=0)
    // so the sequence DP pairs against parentIndex.position,
    // which ships in paint order, not DOM order.
    const expFilhos = exp.children
      .filter((child) => !consumedByComposed.has(child))
      .map((child, index) => ({ child, index }))
      .sort((a, b) => a.child.paintZ - b.child.paintZ || a.index - b.index)
      .map(({ child }) => child);
    // Paint-order gate: an explicit negative/positive z-index
    // sibling must sit on its side of the stack in the .fig. The
    // decorative z-index:-1 circle painted over the terminal in
    // real Figma because position followed DOM order. Checked on
    // unique-name pairs independently of the DP, which would
    // dissolve an inverted pair into unmatched instead of failing.
    if (
      exp.children.some(
        (child) => child.explicitZ !== null && child.explicitZ !== 0,
      )
    ) {
      const countByName = (names: string[]): Map<string, number> => {
        const counts = new Map<string, number>();
        for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
        return counts;
      };
      const expNameCounts = countByName(exp.children.map((c) => c.figName));
      const figNameCounts = countByName(restantes.map((c) => c.name));
      const figIndexByGuid = new Map(
        restantes.map((child, index) => [child.guid, index]),
      );
      const pairs = expFilhos.flatMap((child) => {
        if (expNameCounts.get(child.figName) !== 1) return [];
        if (figNameCounts.get(child.figName) !== 1) return [];
        const figChild = restantes.find((c) => c.name === child.figName);
        return figChild ? [{ exp: child, fig: figChild }] : [];
      });
      let reported = false;
      for (let a = 0; a < pairs.length && !reported; a++)
        for (let b = a + 1; b < pairs.length && !reported; b++) {
          const first = pairs[a] as (typeof pairs)[number];
          const second = pairs[b] as (typeof pairs)[number];
          const explicit = [first.exp, second.exp].some(
            (child) => child.explicitZ !== null && child.explicitZ !== 0,
          );
          if (!explicit) continue;
          const firstIndex = figIndexByGuid.get(first.fig.guid) ?? 0;
          const secondIndex = figIndexByGuid.get(second.fig.guid) ?? 0;
          if (firstIndex < secondIndex) continue;
          reported = true;
          divergencia(
            first.exp,
            first.fig,
            "fig.paintOrder",
            `${first.exp.figName} (z-index ${first.exp.explicitZ ?? "auto"}) pintado antes de ${second.exp.figName} (z-index ${second.exp.explicitZ ?? "auto"}) em ${exp.figName}`,
            `position de ${first.fig.name} ("${first.fig.position}") depois de ${second.fig.name} ("${second.fig.position}") no .fig`,
            `ordem de pintura divergente no .fig: ${first.exp.figName} devia ficar atrás de ${second.exp.figName} pelo z-index, mas a position o põe por cima`,
          );
        }
    }
    // Alinhamento por sequência com pontuação (extra/ausente não
    // desloca o resto da árvore).
    const dp: number[][] = Array.from({ length: restantes.length + 1 }, () =>
      new Array<number>(expFilhos.length + 1).fill(0),
    );
    for (let i = restantes.length - 1; i >= 0; i--)
      for (let j = expFilhos.length - 1; j >= 0; j--) {
        const figFilho = restantes[i] as FigNode;
        const expFilho = expFilhos[j] as ExpectedNode;
        const casar =
          score(figFilho, expFilho, composedNameOf.get(expFilho)) > 0
            ? score(figFilho, expFilho, composedNameOf.get(expFilho)) +
              (dp[i + 1]?.[j + 1] ?? 0)
            : -Infinity;
        (dp[i] as number[])[j] = Math.max(
          casar,
          dp[i + 1]?.[j] ?? 0,
          dp[i]?.[j + 1] ?? 0,
        );
      }
    let i = 0;
    let j = 0;
    while (i < restantes.length || j < expFilhos.length) {
      const figFilho = restantes[i];
      const expFilho = expFilhos[j];
      if (
        figFilho &&
        expFilho &&
        score(figFilho, expFilho, composedNameOf.get(expFilho)) > 0 &&
        (dp[i]?.[j] ?? 0) ===
          score(figFilho, expFilho, composedNameOf.get(expFilho)) +
            (dp[i + 1]?.[j + 1] ?? 0)
      ) {
        map[figFilho.guid] = expFilho.id;
        casados.add(figFilho.guid);
        conferirPar(figFilho, expFilho);
        casarFilhos(figFilho, expFilho);
        i++;
        j++;
      } else if (figFilho && (dp[i]?.[j] ?? 0) === (dp[i + 1]?.[j] ?? 0)) {
        unmatchedFig.push({
          guid: figFilho.guid,
          type: figFilho.type,
          name: figFilho.name,
          reason: `sem correspondente entre os children de ${exp.figName} no grafo/reference`,
        });
        casados.add(figFilho.guid);
        // Descendentes do não-casado também não casam.
        const pilha = [...(childrenOf.get(figFilho.guid) ?? [])];
        while (pilha.length) {
          const neto = pilha.pop() as FigNode;
          if (casados.has(neto.guid)) continue;
          casados.add(neto.guid);
          unmatchedFig.push({
            guid: neto.guid,
            type: neto.type,
            name: neto.name,
            reason: `descendente de nó não casado (${figFilho.name})`,
          });
          pilha.push(...(childrenOf.get(neto.guid) ?? []));
        }
        i++;
      } else if (expFilho) {
        unmatchedExpected.push({
          id: expFilho.id,
          name: expFilho.figName,
          reason: `nó do grafo/reference sem correspondente no .fig (filho de ${exp.figName})`,
        });
        j++;
      } else break;
    }
  };

  // Raízes: símbolos e frames de tela na página; variáveis na
  // página interna; documento/canvas/coleção são contêineres.
  const telasPorNome = new Map(roots.screens.map((t) => [t.figName, t]));
  const componentesPorNome = new Map(
    roots.components.map((c) => [c.figName, c]),
  );
  const telasUsadas = new Set<string>();
  const componentesUsados = new Set<string>();
  for (const node of nodes) {
    if (
      node.type === "DOCUMENT" ||
      node.type === "CANVAS" ||
      node.type === "VARIABLE_SET"
    ) {
      containers.push({ guid: node.guid, type: node.type, name: node.name });
      casados.add(node.guid);
      continue;
    }
    if (node.type === "VARIABLE") {
      const tokenId = roots.tokens.get(node.name);
      if (tokenId) map[node.guid] = tokenId;
      else
        unmatchedFig.push({
          guid: node.guid,
          type: node.type,
          name: node.name,
          reason: "variável do .fig sem token correspondente no grafo",
        });
      casados.add(node.guid);
      continue;
    }
    const pai = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (pai?.type !== "CANVAS") continue; // filho: casa pela recursão
    if (node.type === "SYMBOL") {
      const exp = componentesPorNome.get(node.name);
      if (exp && !componentesUsados.has(exp.id)) {
        componentesUsados.add(exp.id);
        map[node.guid] = exp.id;
        casados.add(node.guid);
        conferirPar(node, exp);
        casarFilhos(node, exp);
      }
      continue;
    }
    if (node.type === "FRAME") {
      // Component set da pagina unica: o grupo casa com o
      // componente do grafo e a variante inicial confere os
      // filhos contra o modelo; as outras variantes sao
      // definicoes do mesmo componente (painel por aba), nao
      // conteudo de tela duplicado.
      if (node.raw.isStateGroup === true) {
        const exp = componentesPorNome.get(node.name);
        if (exp && !componentesUsados.has(exp.id)) {
          componentesUsados.add(exp.id);
          map[node.guid] = exp.id;
          casados.add(node.guid);
          containers.push({
            guid: node.guid,
            type: node.type,
            name: node.name,
          });
          const variantes = (childrenOf.get(node.guid) ?? []).filter(
            (child) => child.type === "SYMBOL",
          );
          variantes.forEach((variante, index) => {
            map[variante.guid] = exp.id;
            casados.add(variante.guid);
            if (index === 0) {
              casarFilhos(variante, exp);
            } else {
              containers.push({
                guid: variante.guid,
                type: variante.type,
                name: variante.name,
              });
              const marcar = (atual: FigNode): void => {
                map[atual.guid] = exp.id;
                casados.add(atual.guid);
                for (const filho of childrenOf.get(atual.guid) ?? [])
                  marcar(filho);
              };
              for (const filho of childrenOf.get(variante.guid) ?? [])
                marcar(filho);
            }
          });
        }
        continue;
      }
      // Pagina unica: frame por breakpoint casa com a tela
      // capturada dark/pt-BR daquele breakpoint (tema/idioma sao
      // mode, nao frame). As outras combinacoes ficam como
      // expected sem frame: limitacao nomeada do modelo novo.
      const breakpoint = node.name.match(/ (mobile|tablet|pc)$/)?.[1];
      const exp =
        telasPorNome.get(node.name) ??
        (breakpoint
          ? roots.screens.find((tela) =>
              tela.figName.includes(
                `· ${breakpoint === "pc" ? "wide" : breakpoint}·dark·pt-BR`,
              ),
            )
          : undefined);
      if (exp && !telasUsadas.has(exp.id)) {
        telasUsadas.add(exp.id);
        map[node.guid] = exp.id;
        casados.add(node.guid);
        conferirPar(node, exp);
        casarFilhos(node, exp);
      }
    }
  }
  for (const node of nodes) {
    if (casados.has(node.guid)) continue;
    unmatchedFig.push({
      guid: node.guid,
      type: node.type,
      name: node.name,
      reason: "nó do .fig sem correspondente estrutural no grafo/reference",
    });
  }
  for (const screen of roots.screens)
    if (!telasUsadas.has(screen.id))
      unmatchedExpected.push({
        id: screen.id,
        name: screen.figName,
        reason: "screen do reference sem frame correspondente no .fig",
      });
  for (const comp of roots.components)
    if (!componentesUsados.has(comp.id))
      unmatchedExpected.push({
        id: comp.id,
        name: comp.figName,
        reason: "component do grafo sem símbolo correspondente no .fig",
      });

  // --- geometria renderizada -------------------------------------
  // O olho do Bruno pegou o que o comparador não via: posição no
  // .fig nunca era conferida. Rect absoluto (transform acumulado
  // até o frame) × rect do gabarito, tolerância de 2px; sobrepo-
  // sição de texts, contenção no frame, ocupação e Auto Layout
  // (relayout no import) viram falha de erro.
  const figAbs = (node: FigNode): { x: number; y: number } => {
    let x = 0;
    let y = 0;
    let atual: FigNode | undefined = node;
    const vistos = new Set<string>();
    while (atual && !vistos.has(atual.guid)) {
      vistos.add(atual.guid);
      const pai: FigNode | undefined = atual.parentGuid
        ? byGuid.get(atual.parentGuid)
        : undefined;
      if (!pai || pai.type === "CANVAS") break;
      x += atual.x;
      y += atual.y;
      atual = pai;
    }
    return { x, y };
  };
  const frameOf = (node: FigNode): FigNode | null => {
    let atual: FigNode | undefined = node;
    const vistos = new Set<string>();
    while (atual && !vistos.has(atual.guid)) {
      vistos.add(atual.guid);
      const pai: FigNode | undefined = atual.parentGuid
        ? byGuid.get(atual.parentGuid)
        : undefined;
      if (!pai || pai.type === "CANVAS") return atual;
      atual = pai;
    }
    return null;
  };
  const expById = new Map<string, ExpectedNode>();
  const indexExp = (exp: ExpectedNode): void => {
    if (!expById.has(exp.id)) expById.set(exp.id, exp);
    for (const filho of exp.children) indexExp(filho);
  };
  for (const root of [...roots.screens, ...roots.components]) indexExp(root);
  const rootExpOf = (exp: ExpectedNode): ExpectedNode | null => {
    for (const root of roots.screens) {
      let achou = false;
      const walk = (n: ExpectedNode): void => {
        if (n === exp) achou = true;
        for (const f of n.children) walk(f);
      };
      walk(root);
      if (achou) return root;
    }
    return null;
  };
  const textRects: {
    fig: FigNode;
    exp: ExpectedNode;
    x: number;
    y: number;
    w: number;
    h: number;
    frame: string;
  }[] = [];
  for (const { fig, exp } of matchedPairs) {
    // Auto Layout sempre onde puder (Bruno, 2026-12-29), mas
    // configurado certinho: stackMode sem padding/spacing/
    // alinhamento/sizing declarados relayouta errado no import.
    if (fig.stackMode && fig.stackMode !== "NONE") {
      const raw = fig.raw;
      const configured =
        typeof raw.stackSpacing === "number" &&
        typeof raw.stackHorizontalPadding === "number" &&
        typeof raw.stackVerticalPadding === "number" &&
        typeof raw.stackPaddingRight === "number" &&
        typeof raw.stackPaddingBottom === "number" &&
        typeof raw.stackPrimaryAlignItems === "string" &&
        typeof raw.stackCounterAlignItems === "string" &&
        typeof raw.stackPrimarySizing === "string" &&
        typeof raw.stackCounterSizing === "string";
      if (!configured)
        divergencia(
          exp,
          fig,
          "fig.autoLayout",
          "Auto Layout configurado (padding, spacing, alinhamento, sizing)",
          `stackMode ${fig.stackMode} sem configuracao completa`,
          `Auto Layout incompleto no .fig relayouta errado no import em ${exp.figName}`,
        );
    }
    const root = rootExpOf(exp);
    if (!root || exp === root) continue;
    // Rotacionado: posição absoluta do .fig é canto sem rotação,
    // gabarito é AABB — não comparável (ver fig.size).
    {
      let current: FigNode | undefined = fig;
      const seen = new Set<string>();
      let rotated = false;
      while (current && !seen.has(current.guid)) {
        if (current.rotated) {
          rotated = true;
          break;
        }
        seen.add(current.guid);
        current = current.parentGuid
          ? byGuid.get(current.parentGuid)
          : undefined;
      }
      if (rotated) continue;
    }
    if (exp.x === null || exp.y === null) continue;
    const abs = figAbs(fig);
    // Gabarito: rect absoluto da página. Raiz da tela nasce em 0,0.
    for (const [field, figValor, expValor] of [
      ["x", abs.x, exp.x],
      ["y", abs.y, exp.y],
    ] as const) {
      // Y na cascata do delta intencional (conteudo empurrado
      // pela altura uniforme) confere contra reference+delta
      // exato; x e y fora da cascata, reference puro.
      const deltaPx = field === "y" ? (yDeltaOf.get(exp) ?? 0) : 0;
      const expectedValor = expValor + deltaPx;
      if (Math.abs(figValor - expectedValor) > 2)
        divergencia(
          exp,
          fig,
          `fig.rect.${field}`,
          `${Math.round(expectedValor)}px`,
          `${Math.round(figValor)}px`,
          `posição do .fig divergente em ${exp.figName}: ${field} expected ${Math.round(expectedValor)}px${deltaPx ? ` (reference ${Math.round(expValor)}px + delta intencional ${Math.round(deltaPx)}px)` : ""}, obtido ${Math.round(figValor)}px`,
        );
    }
    const frame = frameOf(fig);
    if (
      frame &&
      fig.visible &&
      fig.width !== null &&
      fig.height !== null &&
      frame.width !== null &&
      frame.height !== null
    ) {
      const leakRight = abs.x + fig.width - frame.width;
      const leakBottom = abs.y + fig.height - frame.height;
      const expLeakRight =
        exp.x + (exp.width ?? 0) - (root.width ?? frame.width);
      const expLeakBottom =
        exp.y + (exp.height ?? 0) - (root.height ?? frame.height);
      if (
        leakRight - Math.max(0, expLeakRight) > 2 ||
        -abs.x - Math.max(0, -(exp.x ?? 0)) > 2
      )
        divergencia(
          exp,
          fig,
          "fig.containment.x",
          `dentro do frame ${frame.name}`,
          `x ${Math.round(abs.x)}..${Math.round(abs.x + fig.width)} em frame de ${Math.round(frame.width)}px`,
          `nó vazando do frame no .fig: ${exp.figName}`,
        );
      if (
        leakBottom - Math.max(0, expLeakBottom) > 2 ||
        -abs.y - Math.max(0, -(exp.y ?? 0)) > 2
      )
        divergencia(
          exp,
          fig,
          "fig.containment.y",
          `dentro do frame ${frame.name} (rodapé visível)`,
          `y ${Math.round(abs.y)}..${Math.round(abs.y + fig.height)} em frame de ${Math.round(frame.height)}px`,
          `nó cortado pelo frame no .fig: ${exp.figName}`,
        );
    }
    if (
      exp.overflow &&
      /hidden|clip|auto|scroll/.test(exp.overflow) &&
      !fig.clipsContent &&
      fig.type === "FRAME"
    )
      divergencia(
        exp,
        fig,
        "fig.clip",
        `clip do overflow (${exp.overflow})`,
        "frameMaskDisabled (sem clip)",
        `overflow do reference sem clip no .fig: ${exp.figName} vaza no Figma`,
      );
    if (fig.type === "TEXT" && fig.visible && fig.width && fig.height)
      textRects.push({
        fig,
        exp,
        x: abs.x,
        y: abs.y,
        w: fig.width,
        h: fig.height,
        frame: frame?.guid ?? "",
      });
  }
  for (let a = 0; a < textRects.length; a++)
    for (let b = a + 1; b < textRects.length; b++) {
      const A = textRects[a] as (typeof textRects)[number];
      const B = textRects[b] as (typeof textRects)[number];
      if (A.frame !== B.frame) continue;
      const overlapX = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      const overlapY = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (overlapX <= 2 || overlapY <= 2) continue;
      const area = overlapX * overlapY;
      const menor = Math.min(A.w * A.h, B.w * B.h);
      if (area <= menor * 0.04) continue;
      // Isenção só pelo delta, e só entre não-irmãos: sobreposição
      // que já existia no gabarito, na mesma magnitude, não é erro
      // novo — exceto entre TEXTs irmãos, onde rects de span inline
      // sobrepostos no gabarito são fragmentos de um texto só e a
      // emissão devia ter fundido em um TEXT com runs (fig.mergedRuns).
      const siblings =
        A.fig.parentGuid !== null && A.fig.parentGuid === B.fig.parentGuid;
      const expOverlapX =
        Math.min(
          (A.exp.x ?? 0) + (A.exp.width ?? 0),
          (B.exp.x ?? 0) + (B.exp.width ?? 0),
        ) - Math.max(A.exp.x ?? 0, B.exp.x ?? 0);
      const expOverlapY =
        Math.min(
          (A.exp.y ?? 0) + (A.exp.height ?? 0),
          (B.exp.y ?? 0) + (B.exp.height ?? 0),
        ) - Math.max(A.exp.y ?? 0, B.exp.y ?? 0);
      const expArea = Math.max(0, expOverlapX) * Math.max(0, expOverlapY);
      if (!siblings && area <= expArea * 1.1 + 4) continue;
      // Rotated ancestor (hero terminal): captured rects are
      // axis-aligned bounding boxes of rotated lines, so sibling
      // AABBs overlap in the gabarito without glyphs colliding.
      const rotatedChain = (node: FigNode): boolean => {
        let current: FigNode | undefined = node;
        const seen = new Set<string>();
        while (current && !seen.has(current.guid)) {
          if (current.rotated) return true;
          seen.add(current.guid);
          current = current.parentGuid
            ? byGuid.get(current.parentGuid)
            : undefined;
        }
        return false;
      };
      if (
        area <= expArea * 1.1 + 4 &&
        (rotatedChain(A.fig) || rotatedChain(B.fig))
      )
        continue;
      divergencia(
        A.exp,
        A.fig,
        "fig.textOverlap",
        "texts sem sobreposição nova",
        `"${A.exp.figName}" sobre "${B.exp.figName}" (${Math.round(overlapX)}×${Math.round(overlapY)}px)`,
        `texts sobrepostos no .fig: ${A.exp.figName} × ${B.exp.figName}`,
      );
    }

  // --- layout checks the eye caught in real Figma -----------------
  // Run overlap in titles, text wrapping inside button/pill/tag,
  // carousel spilling past its edge, truncated footer, hidden
  // layer leaving an empty frame, menu open in the base frame and
  // missing fonts all passed the structural comparison above
  // because it only checked matched size/position. These checks
  // read the decoded .fig itself. Repeated defects across screens
  // aggregate by signature (count + example) so the report stays
  // actionable instead of listing the same badge 35 times.
  interface AggregatedFinding {
    finding: FigStructuralFinding;
    count: number;
    frames: Set<string>;
  }
  const aggregated = new Map<string, AggregatedFinding>();
  const addAggregated = (
    key: string,
    finding: FigStructuralFinding,
    frameName?: string,
  ): void => {
    const existing = aggregated.get(key);
    if (existing) {
      existing.count++;
      if (frameName) existing.frames.add(frameName);
      return;
    }
    aggregated.set(key, {
      finding,
      count: 1,
      frames: new Set(frameName ? [frameName] : []),
    });
  };
  const ownVisible = (node: FigNode): boolean => node.visible !== false;
  const ancestorsOf = (node: FigNode): FigNode[] => {
    const ancestors: FigNode[] = [];
    const seen = new Set<string>([node.guid]);
    let current = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    while (current && !seen.has(current.guid)) {
      if (current.type === "CANVAS" || current.type === "DOCUMENT") break;
      ancestors.push(current);
      seen.add(current.guid);
      current = current.parentGuid ? byGuid.get(current.parentGuid) : undefined;
    }
    return ancestors;
  };
  const effectivelyVisible = (node: FigNode): boolean =>
    ownVisible(node) && ancestorsOf(node).every(ownVisible);
  const expectedOf = (node: FigNode): ExpectedNode | null => {
    const graphId = map[node.guid];
    return graphId ? (expById.get(graphId) ?? null) : null;
  };
  const layoutFinding = (
    node: FigNode,
    field: string,
    expected: string,
    obtained: string,
    message: string,
  ): FigStructuralFinding => ({
    severity: "fail",
    field,
    expected,
    obtained,
    message,
    nodeId: map[node.guid] ?? null,
    nodeName: node.name,
  });

  // Merged runs: sibling TEXTs whose captured (gabarito) rects
  // overlap substantially are inline fragments of one text block;
  // emitting them as separate TEXT boxes makes Figma stack the
  // runs on top of each other. They must be one TEXT with runs,
  // regardless of whether the emitted rects still overlap.
  const textsByParent = new Map<string, typeof textRects>();
  for (const entry of textRects) {
    if (!entry.fig.parentGuid || !effectivelyVisible(entry.fig)) continue;
    const group = textsByParent.get(entry.fig.parentGuid) ?? [];
    group.push(entry);
    textsByParent.set(entry.fig.parentGuid, group);
  }
  for (const siblings of textsByParent.values())
    for (let a = 0; a < siblings.length; a++)
      for (let b = a + 1; b < siblings.length; b++) {
        const A = siblings[a] as (typeof textRects)[number];
        const B = siblings[b] as (typeof textRects)[number];
        if (
          A.exp.x === null ||
          A.exp.y === null ||
          B.exp.x === null ||
          B.exp.y === null ||
          !A.exp.width ||
          !A.exp.height ||
          !B.exp.width ||
          !B.exp.height
        )
          continue;
        const overlapX =
          Math.min(A.exp.x + A.exp.width, B.exp.x + B.exp.width) -
          Math.max(A.exp.x, B.exp.x);
        const overlapY =
          Math.min(A.exp.y + A.exp.height, B.exp.y + B.exp.height) -
          Math.max(A.exp.y, B.exp.y);
        if (overlapX <= 2 || overlapY <= 2) continue;
        const smallerArea = Math.min(
          A.exp.width * A.exp.height,
          B.exp.width * B.exp.height,
        );
        if (overlapX * overlapY <= smallerArea * 0.04) continue;
        const rotatedChain = (node: FigNode): boolean => {
          let current: FigNode | undefined = node;
          const seen = new Set<string>();
          while (current && !seen.has(current.guid)) {
            if (current.rotated) return true;
            seen.add(current.guid);
            current = current.parentGuid
              ? byGuid.get(current.parentGuid)
              : undefined;
          }
          return false;
        };
        if (rotatedChain(A.fig) || rotatedChain(B.fig)) continue;
        const parent = A.fig.parentGuid
          ? byGuid.get(A.fig.parentGuid)
          : undefined;
        addAggregated(
          `mergedRuns|${parent?.name ?? ""}|${A.fig.text ?? ""}|${B.fig.text ?? ""}`,
          layoutFinding(
            A.fig,
            "fig.mergedRuns",
            "um único TEXT com runs para fragmentos inline do mesmo block",
            `TEXTs irmãos "${A.fig.text ?? A.fig.name}" e "${B.fig.text ?? B.fig.name}" com rects do reference sobrepostos ${Math.round(overlapX)}×${Math.round(overlapY)}px em ${parent?.name ?? "?"}`,
            `runs de título sobrepostos no .fig: fragmentos inline viraram TEXTs separados em ${parent?.name ?? A.fig.name}`,
          ),
          frameOf(A.fig)?.name,
        );
      }

  // Visibility: effectively visible in the .fig must match the
  // capture. Menu open in the base frame (expected hidden, fig
  // visible) and hidden layer (expected visible, fig invisible)
  // both fail here; descendants of a reported node are suppressed.
  const depthOf = new Map(
    nodes.map((node) => [node.guid, ancestorsOf(node).length]),
  );
  const byDepth = [...nodes].sort(
    (a, b) => (depthOf.get(a.guid) ?? 0) - (depthOf.get(b.guid) ?? 0),
  );
  const visibilityReported = new Set<string>();
  const matchedByDepth = [...matchedPairs].sort(
    (a, b) => (depthOf.get(a.fig.guid) ?? 0) - (depthOf.get(b.fig.guid) ?? 0),
  );
  // Symbol whose modelo is hidden as a whole (closed dialog, aria
  // container): instance visibility governs the whole subtree, so
  // visible symbol content is correct modeling, not a menu open.
  // A visible modelo with hidden children (menu, tab panel) is
  // the opposite: no visible override exists on instances, so a
  // visible symbol child renders in every instance.
  const hiddenComponentNodes = new Set<ExpectedNode>();
  for (const root of roots.components) {
    if (!root.hidden) continue;
    const walk = (node: ExpectedNode): void => {
      hiddenComponentNodes.add(node);
      for (const child of node.children) walk(child);
    };
    walk(root);
  }
  const insideHiddenComponent = (exp: ExpectedNode): boolean =>
    hiddenComponentNodes.has(exp);
  for (const { fig, exp } of matchedByDepth) {
    if (insideHiddenComponent(exp)) continue;
    if (
      ancestorsOf(fig).some((ancestor) => visibilityReported.has(ancestor.guid))
    )
      continue;
    const figVisible = effectivelyVisible(fig);
    if (figVisible === !exp.hidden) continue;
    visibilityReported.add(fig.guid);
    addAggregated(
      `visibility|${fig.name}|${exp.hidden ? "open" : "hidden"}`,
      layoutFinding(
        fig,
        "fig.visibility",
        exp.hidden
          ? "hidden nesta screen/state (reference)"
          : "visível nesta screen/state (reference)",
        figVisible
          ? `visível no .fig em ${frameOf(fig)?.name ?? "?"}`
          : `invisível no .fig em ${frameOf(fig)?.name ?? "?"}`,
        exp.hidden
          ? `layer oculta aberta no frame base: ${exp.figName} aparece no .fig sem o state que a mostra`
          : `layer visível escondida no .fig: ${exp.figName} some da screen`,
      ),
      frameOf(fig)?.name,
    );
  }

  // Screen visibility: no screen frame (canvas FRAME) and no
  // root layer covering the whole frame may ship hidden — the
  // base screen is the visible state, in every breakpoint,
  // theme, locale and declared state. The empty-frame check
  // below skips hidden frames, so a hidden tablet frame passed
  // green and only the eye in real Figma caught it.
  for (const node of nodes) {
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (
      node.type !== "FRAME" ||
      parent?.type !== "CANVAS" ||
      !node.width ||
      !node.height
    )
      continue;
    if (!ownVisible(node))
      addAggregated(
        `screenVisibility|${node.name}`,
        layoutFinding(
          node,
          "fig.screenVisibility",
          `frame de screen visível (${node.name})`,
          `frame ${node.name} (${Math.round(node.width)}×${Math.round(node.height)}px) com visible=false no .fig`,
          `frame de screen hidden no .fig: ${node.name} não aparece no canvas do Figma`,
        ),
        node.name,
      );
    for (const child of childrenOf.get(node.guid) ?? []) {
      if (
        ownVisible(child) ||
        !child.width ||
        !child.height ||
        child.width < node.width * 0.9 ||
        child.height < node.height * 0.9
      )
        continue;
      addAggregated(
        `screenVisibility|${node.name}|${child.name}`,
        layoutFinding(
          child,
          "fig.screenVisibility",
          `root da screen visível dentro de ${node.name}`,
          `layer ${child.name} (${Math.round(child.width)}×${Math.round(child.height)}px) oculta cobrindo o frame ${node.name}`,
          `root da screen oculta no .fig: ${child.name} esconde ${node.name} inteiro`,
        ),
        node.name,
      );
    }
  }

  // Auto-width multiline text: WIDTH_AND_HEIGHT makes Figma
  // unwrap the text to a single line at glyph width. Captured
  // height beyond ~1.6 line-heights means the site wrapped it
  // (mobile h2 "Frentes em paralelo, desde 2020." in 420px);
  // unwrapping cuts it at the frame's right edge. A label is
  // one captured line; wrapped text must keep HEIGHT resize.
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      node.textAutoResize !== "WIDTH_AND_HEIGHT" ||
      !effectivelyVisible(node) ||
      !node.text?.trim().includes(" ") ||
      !node.height ||
      /monaco|xterm/.test(node.name) ||
      ancestorsOf(node).some((ancestor) => /monaco|xterm/.test(ancestor.name))
    )
      continue;
    const lineHeight =
      node.lineHeightPx ?? (node.fontSize ? node.fontSize * 1.4 : null);
    if (!lineHeight || node.height <= lineHeight * 1.6) continue;
    // Padded single-line label (table cell, button): height is
    // padding, not wrapping, and the glyphs fit the captured
    // box — unwrapping changes nothing. The defect is glyphs
    // wider than the box the site wrapped them into.
    if (
      node.width &&
      node.fontSize &&
      estimateTextWidthPx(
        node.text.trim(),
        node.fontSize,
        node.letterSpacingPx ?? 0,
        node.fontFamily,
        node.fontStyle,
      ) <=
        node.width * 1.02
    )
      continue;
    addAggregated(
      `autoWidthMultiline|${node.name}|${node.text.trim()}`,
      layoutFinding(
        node,
        "fig.autoWidthMultiline",
        "text quebrado em linhas com textAutoResize HEIGHT, cabendo na caixa capturada",
        `${node.name} "${node.text.trim().slice(0, 60)}" com WIDTH_AND_HEIGHT e height capturada de ${Math.round(node.height)}px (${(node.height / lineHeight).toFixed(1)} linhas) em ${frameOf(node)?.name ?? "?"}`,
        `título multilinha com auto-width no .fig: ${node.name} desenrola numa linha só e corta na borda do frame`,
      ),
      frameOf(node)?.name,
    );
  }

  // Pseudo-element placement: an in-flow ::before/::after marker
  // (small, painted) must not sit on top of sibling text — the
  // centered-estimate capture put the monogram dot over the
  // terminal, the window dots over the title, the cursor mid-text
  // and ▶ over "Rodar". Decorative absolute rings are large and
  // overlap siblings by design; markers are small.
  for (const node of nodes) {
    if (
      (node.name !== "::before" && node.name !== "::after") ||
      !effectivelyVisible(node) ||
      !node.width ||
      !node.height ||
      node.width > 80 ||
      node.height > 80 ||
      !node.parentGuid
    )
      continue;
    const abs = figAbs(node);
    const frame = frameOf(node);
    // Marker entirely outside its screen frame (hidden-panel dots
    // at -22,-5 leaking into the mobile frame).
    if (
      frame?.width &&
      frame.height &&
      (abs.x + node.width <= 0 || abs.x >= frame.width)
    )
      addAggregated(
        `pseudoOutside|${node.name}|${frame.name}`,
        layoutFinding(
          node,
          "fig.pseudoOutside",
          `pseudo-elemento dentro do frame ${frame.name}`,
          `${node.name} em x ${Math.round(abs.x)}..${Math.round(abs.x + node.width)} fora do frame de ${Math.round(frame.width)}px`,
          `elemento de terminal fora do frame no .fig: ${node.name} vazando de ${frame.name}`,
        ),
        frame.name,
      );
    for (const sibling of childrenOf.get(node.parentGuid) ?? []) {
      if (
        sibling.guid === node.guid ||
        sibling.type !== "TEXT" ||
        !effectivelyVisible(sibling) ||
        !sibling.width ||
        !sibling.height
      )
        continue;
      const siblingAbs = figAbs(sibling);
      const overlapX =
        Math.min(abs.x + node.width, siblingAbs.x + sibling.width) -
        Math.max(abs.x, siblingAbs.x);
      const overlapY =
        Math.min(abs.y + node.height, siblingAbs.y + sibling.height) -
        Math.max(abs.y, siblingAbs.y);
      if (overlapX <= 2 || overlapY <= 2) continue;
      if (overlapX * overlapY <= node.width * node.height * 0.3) continue;
      addAggregated(
        `pseudoOverlap|${node.name}|${sibling.name}|${sibling.text ?? ""}`,
        layoutFinding(
          node,
          "fig.pseudoOverlap",
          "pseudo-elemento em fluxo ao lado do text, sem cobrir o irmão",
          `${node.name} (${Math.round(node.width)}×${Math.round(node.height)}px) sobre "${(sibling.text ?? sibling.name).slice(0, 40)}" em ${frameOf(node)?.name ?? "?"}`,
          `pseudo-elemento cobrindo text no .fig: ${node.name} sobre "${(sibling.text ?? "").slice(0, 40)}" (posição estimada no centro do pai)`,
        ),
        frameOf(node)?.name,
      );
    }
  }

  // Scroll clip: a clipping frame whose content is wider than
  // the frame cuts the right side in a static frame (Topics
  // column at 420px, last Playground tab). The emitter scales a
  // single child or a single row of children to fit with
  // breathing room; a long track (carousel, below the row's
  // minimum scale) clips by design and stays exempt.
  for (const node of nodes) {
    if (
      /^(textarea|pre|code)/.test(node.name) ||
      !node.clipsContent ||
      !effectivelyVisible(node) ||
      !node.width ||
      !node.height
    )
      continue;
    const visibleChildren = (childrenOf.get(node.guid) ?? []).filter(
      (child) => effectivelyVisible(child) && child.width && child.height,
    );
    if (!visibleChildren.length) continue;
    if (visibleChildren.length === 1) {
      const child = visibleChildren[0] as FigNode;
      if ((child.width ?? 0) <= node.width + 8) continue;
      addAggregated(
        `scrollClip|${node.name}|${child.name}`,
        layoutFinding(
          child,
          "fig.scrollClip",
          `conteúdo cabendo nos ${Math.round(node.width)}px de ${node.name} (escalado pra caber)`,
          `${child.name} com ${Math.round(child.width ?? 0)}px dentro de ${node.name} (${Math.round(node.width)}px, clipsContent) em ${frameOf(node)?.name ?? "?"}`,
          `coluna cortada no .fig: ${child.name} mais largo que ${node.name} sem scroll no frame estático`,
        ),
        frameOf(node)?.name,
      );
      continue;
    }
    const singleRow =
      Math.max(...visibleChildren.map((child) => child.y)) <
      Math.min(
        ...visibleChildren.map((child) => child.y + (child.height ?? 0)),
      );
    if (!singleRow) continue;
    const contentLeft = Math.min(...visibleChildren.map((child) => child.x));
    const contentRight = Math.max(
      ...visibleChildren.map((child) => child.x + (child.width ?? 0)),
    );
    const extent = contentRight - contentLeft;
    // Padding não viaja no .fig: a borda esquerda do conteúdo
    // aproxima o inset interno (padding simétrico).
    const innerWidth = node.width - 2 * Math.max(0, contentLeft);
    if (innerWidth <= 0 || extent <= innerWidth + 8) continue;
    const fitScale = (innerWidth * (1 - SCROLL_FIT_BREATHING)) / extent;
    if (fitScale < SCROLL_FIT_MIN_ROW) continue;
    const cutChild = visibleChildren.reduce((rightmost, child) =>
      child.x + (child.width ?? 0) > rightmost.x + (rightmost.width ?? 0)
        ? child
        : rightmost,
    );
    addAggregated(
      `scrollClip|${node.name}|${cutChild.name}`,
      layoutFinding(
        cutChild,
        "fig.scrollClip",
        `linha cabendo nos ${Math.round(node.width)}px de ${node.name} (escalada pra caber com respiro)`,
        `linha de ${visibleChildren.length} filhos com ${Math.round(extent)}px dentro de ${node.name} (${Math.round(node.width)}px, clipsContent) em ${frameOf(node)?.name ?? "?"}`,
        `último item da linha cortado no .fig: ${cutChild.name} fora de ${node.name} sem scroll no frame estático`,
      ),
      frameOf(node)?.name,
    );
  }

  // Letter-spaced short label: HEIGHT resize at the captured
  // width clipped 01/02/03 in real Figma (tracking after the last
  // glyph). One-line letter-spaced labels ship WIDTH_AND_HEIGHT.
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      !effectivelyVisible(node) ||
      !node.text?.trim() ||
      node.text.trim().length > 12 ||
      node.text.includes("\n") ||
      !node.height ||
      node.textAutoResize === "WIDTH_AND_HEIGHT" ||
      (node.letterSpacingPx ?? 0) <= 0
    )
      continue;
    const lineHeight =
      node.lineHeightPx ?? (node.fontSize ? node.fontSize * 1.4 : null);
    if (!lineHeight || node.height > lineHeight * 1.6) continue;
    addAggregated(
      `labelAutoWidth|${node.name}|${node.text.trim()}`,
      layoutFinding(
        node,
        "fig.labelAutoWidth",
        "label curto com letter-spacing em WIDTH_AND_HEIGHT",
        `${node.name} "${node.text.trim()}" com textAutoResize ${node.textAutoResize ?? "?"} em ${frameOf(node)?.name ?? "?"}`,
        `número/label cortado no .fig: "${node.text.trim()}" em caixa HEIGHT com letter-spacing`,
      ),
      frameOf(node)?.name,
    );
  }

  // Label inset: a short letter-spaced label glued to its
  // parent's left edge (01/02/03) loses the glyph's left
  // breathing under Figma metrics; the emitter shifts it 2px.
  // The wrapper frame of a padded/painted text shares the TEXT
  // name and is exempt: its own placement carries the inset.
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      !effectivelyVisible(node) ||
      node.rotated ||
      !node.text?.trim() ||
      node.text.trim().length > 12 ||
      node.text.includes("\n") ||
      (node.letterSpacingPx ?? 0) <= 0 ||
      node.x < -0.5 ||
      node.x >= EDGE_BREATHING_PX - 0.01
    )
      continue;
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (!parent || parent.type === "CANVAS" || parent.name === node.name)
      continue;
    const align = str(node.raw.textAlignHorizontal);
    if (align === "CENTER" || align === "RIGHT") continue;
    addAggregated(
      `labelInset|${node.name}|${node.text.trim()}`,
      layoutFinding(
        node,
        "fig.labelInset",
        `label curto com letter-spacing com respiro de ${EDGE_BREATHING_PX}px da borda esquerda do pai`,
        `${node.name} "${node.text.trim()}" em x ${Math.round(node.x)}px dentro de ${parent.name} em ${frameOf(node)?.name ?? "?"}`,
        `número/label colado na borda no .fig: "${node.text.trim()}" sem respiro à esquerda em ${parent.name}`,
      ),
      frameOf(node)?.name,
    );
  }

  // Recognized chart/graph geometry: bars and labels must ship
  // as a bitmap or real shapes, never as the sorted label text
  // compressed into the empty chart box.
  for (const { fig, exp } of matchedPairs) {
    if (
      (exp.recognized !== "grafico" && exp.recognized !== "grafo") ||
      exp.hidden ||
      !effectivelyVisible(fig) ||
      !fig.width ||
      !fig.height
    )
      continue;
    const paints = Array.isArray(fig.raw.fillPaints)
      ? fig.raw.fillPaints.filter(isObj)
      : [];
    const hasImagePaint = paints.some(
      (paint) => paint.type === "IMAGE" && paint.visible !== false,
    );
    const shapeChildren = (childrenOf.get(fig.guid) ?? []).filter(
      (child) =>
        effectivelyVisible(child) &&
        child.width &&
        child.height &&
        child.type !== "TEXT",
    );
    if (hasImagePaint || shapeChildren.length >= 3) continue;
    addAggregated(
      `chartGeometry|${exp.figName}`,
      layoutFinding(
        fig,
        "fig.chartGeometry",
        "gráfico reconhecido com bitmap ou geometria das barras/rótulos",
        `${exp.figName} sem paint IMAGE e com ${shapeChildren.length} forma(s) filha(s) em ${frameOf(fig)?.name ?? "?"}`,
        `gráfico comprimido no .fig: ${exp.figName} só com o text dos rótulos na caixa vazia`,
      ),
      frameOf(fig)?.name,
    );
  }

  // Sticky/fixed position: scroll de mira na captura somava
  // scrollY ao rect do sticky grudado e o cabeçalho flutuava no
  // meio do frame longo — gabarito e .fig casavam no erro, então
  // o gate confere a posição absoluta, não o casamento. Sticky
  // de topo (header) nasce no topo do frame; fixed também vive
  // na viewport, nunca a milhares de px do documento.
  for (const { fig, exp } of matchedPairs) {
    if (
      (exp.position !== "sticky" && exp.position !== "fixed") ||
      exp.hidden ||
      !effectivelyVisible(fig) ||
      !fig.width ||
      !fig.height
    )
      continue;
    const abs = figAbs(fig);
    const frame = frameOf(fig);
    const frameHeight = frame?.height ?? 0;
    // Só o sticky/fixed ancorado no topo da página: y absoluto
    // além de uma viewport é scroll vazado, não desenho.
    if (abs.y <= 1024) continue;
    addAggregated(
      `stickyPosition|${exp.figName}`,
      layoutFinding(
        fig,
        "fig.stickyPosition",
        "sticky/fixed na posição natural (topo do frame)",
        `${exp.figName} (${exp.position}) em y ${Math.round(abs.y)}px dentro de ${frame?.name ?? "?"} (${Math.round(frameHeight)}px)`,
        `cabeçalho flutuando no .fig: ${exp.figName} sticky/fixed longe do topo por scroll residual da captura`,
      ),
      frame?.name,
    );
  }

  // Range track: slider nativo sem trilho/thumb desenhados vira
  // barra vazia com o valor como texto fantasma.
  for (const { fig, exp } of matchedPairs) {
    if (
      exp.tag !== "input" ||
      exp.inputType !== "range" ||
      exp.hidden ||
      !effectivelyVisible(fig) ||
      !fig.width ||
      !fig.height
    )
      continue;
    const children = (childrenOf.get(fig.guid) ?? []).filter((child) =>
      effectivelyVisible(child),
    );
    const parts = children.filter((child) =>
      ["range-track", "range-fill", "range-thumb"].includes(child.name),
    );
    const valueText = children.some(
      (child) => child.type === "TEXT" && child.text?.trim(),
    );
    if (parts.length >= 3 && !valueText) continue;
    addAggregated(
      `rangeTrack|${exp.figName}`,
      layoutFinding(
        fig,
        "fig.rangeTrack",
        "slider com trilho, preenchimento e thumb, sem texto de valor",
        `${exp.figName} com ${parts.length} parte(s) de slider e texto de valor ${valueText ? "presente" : "ausente"} em ${frameOf(fig)?.name ?? "?"}`,
        `slider sem trilho no .fig: ${exp.figName} como barra vazia`,
      ),
      frameOf(fig)?.name,
    );
  }

  // Recognized editor/terminal viewport: modelo inteiro em
  // HEIGHT quebra linha e cresce sobre o painel seguinte. O
  // desenho é o viewport: linhas × lineHeight dentro da caixa,
  // fonte mono do editor.
  for (const { fig, exp } of matchedPairs) {
    if (
      !isRecognizedEditor(exp) ||
      exp.hidden ||
      !effectivelyVisible(fig) ||
      !fig.width ||
      !fig.height
    )
      continue;
    const textNode =
      fig.type === "TEXT"
        ? fig
        : (childrenOf.get(fig.guid) ?? []).find(
            (child) => child.type === "TEXT" && effectivelyVisible(child),
          );
    if (!textNode?.text) continue;
    const lineHeight = textNode.lineHeightPx ?? 21;
    const lines = textNode.text.split("\n").length;
    const mono = /mono/i.test(textNode.fontFamily ?? "");
    // Largura também: linha colada na borda quebra no fallback de
    // glifo do Figma e cresce sobre o painel seguinte.
    const widestLine = Math.max(
      ...textNode.text
        .split("\n")
        .map((line) =>
          estimateTextWidthPx(
            line,
            textNode.fontSize ?? 13,
            textNode.letterSpacingPx ?? 0,
            textNode.fontFamily,
            textNode.fontStyle,
          ),
        ),
    );
    if (
      lines * lineHeight <= fig.height + lineHeight &&
      widestLine <= fig.width - 8 &&
      mono
    )
      continue;
    addAggregated(
      `recognizedViewport|${exp.figName}`,
      layoutFinding(
        fig,
        "fig.recognizedViewport",
        "editor/terminal reconhecido só com o viewport visível em mono",
        `${exp.figName} com ${lines} linha(s) × ${Math.round(lineHeight)}px numa caixa de ${Math.round(fig.height)}px, fonte ${textNode.fontFamily ?? "?"} em ${frameOf(fig)?.name ?? "?"}`,
        `código sobrepondo o painel no .fig: ${exp.figName} com o modelo inteiro fora da caixa`,
      ),
      frameOf(fig)?.name,
    );
  }

  // Text growth bounds: WIDTH_AND_HEIGHT grows right from x;
  // estimated glyph right edge must stay inside the painted
  // parent box (pill/badge) and the frame.
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      !effectivelyVisible(node) ||
      node.rotated ||
      node.textAutoResize !== "WIDTH_AND_HEIGHT" ||
      !node.text?.trim() ||
      node.text.includes("\n") ||
      !node.width ||
      !node.fontSize
    )
      continue;
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (!parent || parent.type === "CANVAS" || !parent.width) continue;
    const glyph = estimateTextWidthPx(
      node.text.trim(),
      node.fontSize,
      node.letterSpacingPx ?? 0,
      node.fontFamily,
      node.fontStyle,
    );
    const right = node.x + glyph;
    // WIDTH_AND_HEIGHT does not rescue a too-narrow initial box on
    // import: badge/logo wrapped at the hyphen/word inside the
    // shipped width. Initial box must already fit the glyph.
    if (node.width + 4 < glyph) {
      addAggregated(
        `textInitialWidth|${node.name}|${node.text.trim().slice(0, 24)}`,
        layoutFinding(
          node,
          "fig.textGrowthBounds",
          "caixa inicial do TEXT cabendo o glifo estimado",
          `${node.name} "${node.text.trim().slice(0, 40)}" caixa de ${Math.round(node.width)}px para glifo estimado de ${Math.round(glyph)}px em ${frameOf(node)?.name ?? "?"}`,
          `rótulo quebrando no .fig: "${node.text.trim().slice(0, 40)}" não cabe na caixa inicial`,
        ),
        frameOf(node)?.name,
      );
      continue;
    }
    if (right <= parent.width + 2) continue;
    // Pai sem paint próprio pode ser só agrupamento: só reprova
    // quando o pai pinta caixa (badge/pílula/botão) ou o glifo
    // vaza do frame.
    const parentPaints = Array.isArray(parent.raw.fillPaints)
      ? parent.raw.fillPaints.filter(isObj)
      : [];
    const frame = frameOf(node);
    const abs = figAbs(node);
    const leaksFrame = frame?.width ? abs.x + glyph > frame.width + 2 : false;
    if (parentPaints.length === 0 && !leaksFrame) continue;
    addAggregated(
      `textGrowthBounds|${parent.name}|${node.text.trim().slice(0, 24)}`,
      layoutFinding(
        node,
        "fig.textGrowthBounds",
        "glifo estimado dentro da caixa pintada do pai e do frame",
        `${node.name} "${node.text.trim().slice(0, 40)}" com glifo estimado de ${Math.round(glyph)}px terminando em ${Math.round(right)}px dentro de ${parent.name} (${Math.round(parent.width)}px) em ${frame?.name ?? "?"}`,
        `badge/rótulo cortado no .fig: "${node.text.trim().slice(0, 40)}" atravessa a caixa de ${parent.name}`,
      ),
      frame?.name,
    );
  }

  // Image paint bytes: Figma only renders PNG/JPEG/GIF as IMAGE
  // paint; raw SVG/WebP bytes ship as an empty square. Formats
  // come from the .fig zip entries when the caller decoded them.
  if (imageFormats) {
    for (const node of nodes) {
      if (!effectivelyVisible(node)) continue;
      const paints = Array.isArray(node.raw.fillPaints)
        ? node.raw.fillPaints.filter(isObj)
        : [];
      for (const paint of paints) {
        if (paint.type !== "IMAGE" || paint.visible === false) continue;
        const image = isObj(paint.image) ? paint.image : null;
        const hash = image?.hash;
        const hashHex =
          hash instanceof Uint8Array
            ? [...hash]
                .map((byte) => byte.toString(16).padStart(2, "0"))
                .join("")
            : isObj(hash)
              ? Object.keys(hash)
                  .sort((a, b) => Number(a) - Number(b))
                  .map((key) => Number(hash[key]).toString(16).padStart(2, "0"))
                  .join("")
              : null;
        if (!hashHex) continue;
        const format = imageFormats.get(hashHex);
        if (
          !format ||
          format === "png" ||
          format === "jpeg" ||
          format === "gif"
        )
          continue;
        addAggregated(
          `imagePaint|${node.name}|${format}`,
          layoutFinding(
            node,
            "fig.imagePaint",
            "paint IMAGE com bytes PNG/JPEG/GIF (rasterizado na captureMode)",
            `${node.name} com bytes ${format} no .fig em ${frameOf(node)?.name ?? "?"}`,
            `ícone de image vazio no .fig: ${node.name} shippa ${format} cru como paint IMAGE`,
          ),
          frameOf(node)?.name,
        );
      }
    }
  }

  // Clip bounds: a visible node spilling substantially beyond an
  // ancestor (carousel track/viewport, frame) that does not clip
  // its content renders spilled in Figma. Decorative bleed
  // (carousel arrow half over the edge, badge, pseudo-elements)
  // is design, not spill: substantial means >8px and more than
  // half the node outside the ancestor on that axis.
  // Descendants of a reported spill are suppressed.
  const clipReported = new Set<string>();
  for (const node of byDepth) {
    if (
      (node.type !== "FRAME" &&
        node.type !== "TEXT" &&
        node.type !== "INSTANCE") ||
      !effectivelyVisible(node) ||
      !node.width ||
      !node.height ||
      !Number.isFinite(node.x) ||
      !Number.isFinite(node.y) ||
      node.name === "::before" ||
      node.name === "::after" ||
      // Overlay aberto (menu mobile, dropdown, tooltip) vaza do
      // pai por design; carrossel/tabela é que não podem vazar.
      /aberta|aberto|dropdown|popover|tooltip|labs-menu|^datalist([#.[]|$)/.test(
        node.name,
      ) ||
      ancestorsOf(node).some((ancestor) =>
        /aberta|aberto|dropdown|popover|tooltip|labs-menu|^datalist([#.[]|$)/.test(
          ancestor.name,
        ),
      ) ||
      ancestorsOf(node).some((ancestor) => clipReported.has(ancestor.guid))
    )
      continue;
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (!parent || parent.type === "CANVAS") continue;
    const abs = figAbs(node);
    if (!Number.isFinite(abs.x) || !Number.isFinite(abs.y)) continue;
    for (const ancestor of ancestorsOf(node)) {
      if (!ancestor.width || !ancestor.height) continue;
      const ancestorAbs = figAbs(ancestor);
      const overflow = {
        left: ancestorAbs.x - abs.x,
        right: abs.x + node.width - (ancestorAbs.x + ancestor.width),
        top: ancestorAbs.y - abs.y,
        bottom: abs.y + node.height - (ancestorAbs.y + ancestor.height),
      };
      const maxOverflow = Math.max(...Object.values(overflow));
      if (maxOverflow <= 2) continue;
      // Ancestor que recorta (trilho do carrossel) já contém o
      // vazamento: ancestrais externos não veem o conteúdo.
      if (ancestor.clipsContent) break;
      const maxRatio = Math.max(
        overflow.left / node.width,
        overflow.right / node.width,
        overflow.top / node.height,
        overflow.bottom / node.height,
      );
      if (maxOverflow <= 8 || maxRatio <= 0.5) continue;
      clipReported.add(node.guid);
      addAggregated(
        `clipBounds|${node.name}|${ancestor.name}`,
        layoutFinding(
          node,
          "fig.clipBounds",
          `dentro de ${ancestor.name} ou ancestral com clipsContent recortando`,
          `${node.name} vaza ${Math.round(maxOverflow)}px de ${ancestor.name} (${Math.round(ancestor.width)}×${Math.round(ancestor.height)}px) sem clip no path`,
          `conteúdo vazando da borda sem clip no .fig: ${node.name} fora de ${ancestor.name} (carrossel/trilho sem recorte)`,
        ),
        frameOf(node)?.name,
      );
      break;
    }
  }

  // Text overflow/wrap: estimated rendered height (wrapped lines
  // × lineHeight) against the box and the captured line count.
  // Text inside an already-reported visibility/clip offender
  // (datalist options, open menu) is secondary: root cause first.
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      !effectivelyVisible(node) ||
      ancestorsOf(node).some(
        (ancestor) =>
          visibilityReported.has(ancestor.guid) ||
          clipReported.has(ancestor.guid),
      ) ||
      // Monaco/xterm are approximated editors (named limitation):
      // their text is a code buffer, not a wrapped paragraph.
      // WIDTH_AND_HEIGHT: Figma dimensiona pelo glifo, não quebra.
      node.textAutoResize === "WIDTH_AND_HEIGHT" ||
      /monaco|xterm/.test(node.name) ||
      ancestorsOf(node).some((ancestor) =>
        /monaco|xterm|textarea/.test(ancestor.name),
      ) ||
      !node.text?.trim() ||
      !node.width ||
      !node.height ||
      !node.fontSize ||
      !Number.isFinite(node.width) ||
      !Number.isFinite(node.height)
    )
      continue;
    const lineHeight = node.lineHeightPx ?? node.fontSize * 1.4;
    if (lineHeight <= 0) continue;
    const capturedLines = Math.max(1, Math.round(node.height / lineHeight));
    // 2% width slack covers rounding; beyond that Figma wraps.
    const neededLines = estimateWrappedLines(
      node.text.trim(),
      node.width,
      node.fontSize,
      node.letterSpacingPx ?? 0,
      node.fontFamily,
      node.fontStyle,
    );
    const estimatedHeight = neededLines * lineHeight;
    const heightTolerance = Math.max(2, lineHeight * 0.35);
    const wrapsBeyondCapture = neededLines > capturedLines;
    const tallerThanBox = lineHeight > node.height + 2;
    if (
      (!wrapsBeyondCapture && !tallerThanBox) ||
      estimatedHeight <= node.height + heightTolerance
    )
      continue;
    addAggregated(
      `textOverflow|${node.name}|${node.text}|${Math.round(node.fontSize)}|${Math.round(node.width)}|${Math.round(node.height)}`,
      layoutFinding(
        node,
        "fig.textOverflow",
        `text cabendo em ${capturedLines} linha(s) capturada(s) numa caixa de ${Math.round(node.width)}×${Math.round(node.height)}px`,
        `estimativa de ${neededLines} linha(s) × ${Math.round(lineHeight)}px = ${Math.round(estimatedHeight)}px renderizados (fonte ${node.fontFamily ?? "?"} ${Math.round(node.fontSize)}px, "${node.text.trim().slice(0, 60)}")`,
        `text maior que a caixa/quebrando no .fig: ${node.name} renderiza mais linhas que o capturado (botão/pill/tag estoura no Figma)`,
      ),
      frameOf(node)?.name,
    );
  }

  // Zero-box visible text: hidden Monaco/xterm panels shipped the
  // whole model in a 0px box; HEIGHT grew it over the page in
  // real Figma (raw code over the contact section).
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      !effectivelyVisible(node) ||
      !node.text?.trim() ||
      (node.width !== null &&
        node.width >= 2 &&
        node.height !== null &&
        node.height >= 2)
    )
      continue;
    addAggregated(
      `zeroBoxText|${node.name}`,
      layoutFinding(
        node,
        "fig.zeroBoxText",
        "TEXT visível com caixa real ou texto vazio/oculto",
        `${node.name} caixa ${Math.round(node.width ?? 0)}x${Math.round(node.height ?? 0)}px com ${node.text.trim().length} chars em ${frameOf(node)?.name ?? "?"}`,
        `texto vazando de caixa zero no .fig: ${node.name} cresce sobre a página`,
      ),
      frameOf(node)?.name,
    );
  }

  // Missing fonts: families Figma does not have render with a
  // fallback metric (and a missing-font dialog) on import.
  const missingFamilies = new Map(
    MISSING_FONT_FAMILIES.map((family) => [family.toLowerCase(), family]),
  );
  const missingStyles = new Map(
    MISSING_FONT_STYLES.map((pair) => [pair.toLowerCase(), pair]),
  );
  for (const node of nodes) {
    if (node.type !== "TEXT") continue;
    const fonts = [
      ...(node.fontFamily
        ? [{ family: node.fontFamily, style: node.fontStyle }]
        : []),
      ...(node.runFonts ?? []),
    ];
    const seen = new Set<string>();
    for (const font of fonts) {
      const pair = font.style ? `${font.family} / ${font.style}` : null;
      const canonical =
        missingFamilies.get(font.family.toLowerCase()) ??
        (pair ? missingStyles.get(pair.toLowerCase()) : undefined);
      if (!canonical || seen.has(canonical)) continue;
      seen.add(canonical);
      addAggregated(
        `missingFont|${canonical}`,
        layoutFinding(
          node,
          "fig.missingFont",
          "família/estilo de fonte que o Figma tem (mapeado na emissão)",
          `fontName "${canonical}" em ${node.name} ("${(node.text ?? "").trim().slice(0, 60)}")`,
          `fonte ausente no Figma real: "${canonical}" shipped no .fig renderiza com fallback e métrica errada`,
        ),
        frameOf(node)?.name,
      );
    }
  }

  // Theme resolution: a light tablet frame rendered black in
  // real Figma with Theme=Claro in the panel and a light literal
  // fill. Resolve every screen frame through its variable mode:
  // mode name must match the frame theme, the resolved
  // background must be light/dark accordingly, and visible text
  // must contrast with its nearest solid ancestor background.
  interface Rgb {
    r: number;
    g: number;
    b: number;
    a: number;
  }
  const rgbOf = (value: unknown): Rgb | null => {
    if (!isObj(value)) return null;
    const r = num(value.r);
    const g = num(value.g);
    const b = num(value.b);
    return r === null || g === null || b === null
      ? null
      : { r, g, b, a: num(value.a) ?? 1 };
  };
  const composite = (top: Rgb, bottom: Rgb): Rgb => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: top.a + bottom.a * (1 - top.a),
  });
  const luminance = (c: Rgb): number =>
    0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const modeNames = new Map<string, string>();
  const variableValues = new Map<string, Map<string, Rgb>>();
  for (const node of nodes) {
    if (
      node.type === "VARIABLE_SET" &&
      Array.isArray(node.raw.variableSetModes)
    )
      for (const mode of node.raw.variableSetModes.filter(isObj)) {
        const name = str(mode.name);
        if (name) modeNames.set(guidKey(mode.id), name);
      }
    if (node.type === "VARIABLE") {
      const values = new Map<string, Rgb>();
      const data = isObj(node.raw.variableDataValues)
        ? node.raw.variableDataValues
        : null;
      const entries = Array.isArray(data?.entries) ? data.entries : [];
      for (const entry of entries.filter(isObj)) {
        const variableData = isObj(entry.variableData)
          ? entry.variableData
          : null;
        const value = isObj(variableData?.value) ? variableData.value : null;
        const color = rgbOf(value?.colorValue);
        if (color) values.set(guidKey(entry.modeID), color);
      }
      if (values.size) variableValues.set(node.guid, values);
    }
  }
  const ownModeOf = (node: FigNode): string | null => {
    const map = isObj(node.raw.variableModeBySetMap)
      ? node.raw.variableModeBySetMap
      : null;
    const entries = Array.isArray(map?.entries) ? map.entries : [];
    const first = entries.filter(isObj)[0];
    return first ? guidKey(first.variableModeID) : null;
  };
  const modeOf = (node: FigNode): string | null => {
    for (const candidate of [node, ...ancestorsOf(node)]) {
      const mode = ownModeOf(candidate);
      if (mode) return mode;
    }
    return null;
  };
  const resolvedFill = (
    node: FigNode,
    modeOverride?: string | null,
  ): Rgb | null => {
    const paints = Array.isArray(node.raw.fillPaints)
      ? node.raw.fillPaints.filter(isObj)
      : [];
    const paint = paints.find((p) => p.type === "SOLID" && p.visible !== false);
    if (!paint) return null;
    const colorVar = isObj(paint.colorVar) ? paint.colorVar : null;
    const varValue = isObj(colorVar?.value) ? colorVar.value : null;
    const alias = isObj(varValue?.alias) ? varValue.alias : null;
    const opacity = num(paint.opacity) ?? 1;
    if (alias?.guid) {
      const values = variableValues.get(guidKey(alias.guid));
      const mode = modeOverride ?? modeOf(node);
      const resolved =
        (mode ? values?.get(mode) : undefined) ?? values?.values().next().value;
      if (resolved) return { ...resolved, a: resolved.a * opacity };
    }
    const literal = rgbOf(paint.color);
    return literal ? { ...literal, a: literal.a * opacity } : null;
  };
  for (const node of nodes) {
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (node.type !== "FRAME" || parent?.type !== "CANVAS") continue;
    const theme = /light/.test(node.name)
      ? "Claro"
      : /dark/.test(node.name)
        ? "Escuro"
        : null;
    if (!theme) continue;
    const mode = modeOf(node);
    const modeName = mode ? modeNames.get(mode) : undefined;
    if (modeNames.size && modeName !== theme)
      addAggregated(
        `themeMode|${node.name}`,
        layoutFinding(
          node,
          "fig.themeMode",
          `mode ${theme} no frame ${node.name}`,
          `variableModeBySetMap resolve para ${modeName ?? "nenhum mode"}`,
          `frame ${theme.toLowerCase()} com mode de themeName errado no .fig: ${node.name} renderiza no themeName oposto`,
        ),
        node.name,
      );
    // Screen background stack: the frame fill plus EVERY node
    // covering the whole frame at any depth — root/body, an
    // explicit background rectangle, a full-cover instance and
    // the covering layers inside its symbol. The defect
    // migrated between frames in real Figma (tablet light,
    // then wide light, each with Theme Claro and a light
    // literal frame fill), so auditing only frame+direct child
    // is not enough: any covering layer whose solid fill is
    // bound to a variable or diverges from the screen theme
    // fails, in every themed screen.
    const coversFrame = (candidate: FigNode): boolean => {
      // Dot grid spans the box but paints only the dots: it is not
      // a covering background layer for theme purposes.
      if (candidate.name === "background-pattern") return false;
      // Border strip spans one edge only: not a covering layer.
      if (/^border-(top|right|bottom|left)$/.test(candidate.name)) return false;
      if (
        !effectivelyVisible(candidate) ||
        node.width === null ||
        node.height === null ||
        candidate.width === null ||
        candidate.height === null ||
        candidate.width < node.width * 0.99 ||
        candidate.height < node.height * 0.99
      )
        return false;
      const abs = figAbs(candidate);
      return Math.abs(abs.x) <= 2 && Math.abs(abs.y) <= 2;
    };
    const descendantsOf = (root: FigNode): FigNode[] => {
      const out: FigNode[] = [];
      const stack = [...(childrenOf.get(root.guid) ?? [])];
      while (stack.length) {
        const current = stack.pop() as FigNode;
        out.push(current);
        stack.push(...(childrenOf.get(current.guid) ?? []));
      }
      return out;
    };
    const backgroundStack: FigNode[] = [node];
    for (const candidate of descendantsOf(node)) {
      if (!coversFrame(candidate)) continue;
      backgroundStack.push(candidate);
      if (candidate.type !== "INSTANCE") continue;
      const symbolData = isObj(candidate.raw.symbolData)
        ? candidate.raw.symbolData
        : null;
      const symbol = symbolData?.symbolID
        ? byGuid.get(guidKey(symbolData.symbolID))
        : undefined;
      if (!symbol?.width || !symbol.height) continue;
      // Covering layers inside the symbol paint over the frame
      // through the instance, scaled to the instance size.
      for (const inner of [symbol, ...descendantsOf(symbol)]) {
        if (
          !ownVisible(inner) ||
          inner.width === null ||
          inner.height === null ||
          inner.width < symbol.width * 0.99 ||
          inner.height < symbol.height * 0.99
        )
          continue;
        const abs = figAbs(inner);
        if (Math.abs(abs.x) <= 2 && Math.abs(abs.y) <= 2)
          backgroundStack.push(inner);
      }
    }
    // Fundo da pagina sempre #1d1d1d (Bruno, 2026-12-29), nunca
    // o branco E5E5E5 padrao do Figma: canvas fora disso reprova.
    const canvas = parent?.type === "CANVAS" ? parent : null;
    const canvasColor = canvas ? rgbOf(canvas.raw.backgroundColor) : null;
    const pageChannel = 0x1d / 255;
    if (
      canvas &&
      canvas.raw.backgroundEnabled !== false &&
      canvasColor &&
      (Math.abs(canvasColor.r - pageChannel) > 0.01 ||
        Math.abs(canvasColor.g - pageChannel) > 0.01 ||
        Math.abs(canvasColor.b - pageChannel) > 0.01)
    )
      addAggregated(
        `themeBackground|canvas|${canvas.name}`,
        layoutFinding(
          canvas,
          "fig.themeBackground",
          "fundo da pagina #1d1d1d",
          `canvas ${canvas.name} com background rgb(${Math.round(canvasColor.r * 255)},${Math.round(canvasColor.g * 255)},${Math.round(canvasColor.b * 255)})`,
          `fundo da pagina fora de #1d1d1d no .fig: ${canvas.name}`,
        ),
        node.name,
      );
    for (const layer of backgroundStack) {
      const paints = Array.isArray(layer.raw.fillPaints)
        ? layer.raw.fillPaints.filter(isObj)
        : [];
      const paint = paints.find(
        (candidate) =>
          candidate.type === "SOLID" && candidate.visible !== false,
      );
      // A covering child without a solid fill lets the frame
      // literal show; the frame itself must always carry one.
      if (!paint && layer.guid !== node.guid) continue;
      const literal = paint ? rgbOf(paint.color) : null;
      const bound = Boolean(paint && isObj(paint.colorVar));
      const divergent =
        !paint ||
        bound ||
        !literal ||
        (theme === "Claro" && luminance(literal) < 0.5) ||
        (theme === "Escuro" && luminance(literal) > 0.5);
      if (!divergent) continue;
      addAggregated(
        `themeBackground|${node.name}|${layer.name}`,
        layoutFinding(
          layer,
          "fig.themeBackground",
          `background literal ${theme.toLowerCase()} sem colorVar em ${layer.name} de ${node.name}`,
          !paint
            ? `${layer.name} sem fill sólido visível`
            : bound
              ? `${layer.name} com fill ligado a variável (colorVar), literal rgb(${Math.round((literal?.r ?? 0) * 255)},${Math.round((literal?.g ?? 0) * 255)},${Math.round((literal?.b ?? 0) * 255)})`
              : `${layer.name} com background literal rgb(${Math.round((literal?.r ?? 0) * 255)},${Math.round((literal?.g ?? 0) * 255)},${Math.round((literal?.b ?? 0) * 255)})`,
          `frame ${theme.toLowerCase()} com background divergente do themeName no .fig: ${layer.name} em ${node.name} pode renderizar no themeName oposto no Figma real`,
        ),
        node.name,
      );
    }
  }
  for (const node of nodes) {
    if (node.type !== "TEXT" || !effectivelyVisible(node) || !node.text?.trim())
      continue;
    // Symbols carry no theme mode (the instance governs), so
    // contrast is only judged inside themed screen frames.
    const screen = frameOf(node);
    if (!screen || !/light|dark/.test(screen.name)) continue;
    const foregroundPaint = resolvedFill(node);
    // Translucent text is a decorative watermark by design
    // (hero monogram at 20% opacity), not invisible body text.
    if (!foregroundPaint || foregroundPaint.a < 0.5) continue;
    // Composite translucent ancestor fills (badge blue at 10%
    // over the card) instead of treating them as opaque.
    let background: Rgb | null = null;
    for (const ancestor of ancestorsOf(node)) {
      const fill = resolvedFill(ancestor);
      if (!fill) continue;
      background = background ? composite(background, fill) : fill;
      if (background.a >= 0.99) break;
    }
    if (!background) continue;
    const foreground = composite(foregroundPaint, background);
    const ratio =
      (Math.max(luminance(foreground), luminance(background)) + 0.05) /
      (Math.min(luminance(foreground), luminance(background)) + 0.05);
    // Invisible means near-identical colors (black on black
    // ~1.02); accent text at 1.3 is low contrast by design,
    // not a theme-mode failure.
    if (ratio >= 1.25) continue;
    addAggregated(
      `themeContrast|${node.name}|${node.text.trim().slice(0, 40)}`,
      layoutFinding(
        node,
        "fig.themeContrast",
        "text visível sobre o background resolvido pelo mode de themeName",
        `contraste ${ratio.toFixed(2)} em ${frameOf(node)?.name ?? "?"} ("${node.text.trim().slice(0, 60)}")`,
        `text invisível por mode de themeName no .fig: ${node.name} some sobre o background em ${frameOf(node)?.name ?? "?"}`,
      ),
      frameOf(node)?.name,
    );
  }

  // Own-mode anchor: real Figma does not honor mode inheritance
  // from the frame/root on import — the wide dark frame rendered
  // light-theme content (black title on black, light cards)
  // with the map only on frame+root. Every node inside a themed
  // screen that paints through a variable, and every instance
  // (its mode governs the symbol content), must carry its own
  // explicit mode matching the screen theme.
  const hasBoundPaint = (node: FigNode): boolean =>
    ["fillPaints", "strokePaints"].some((field) => {
      const paints = Array.isArray(node.raw[field])
        ? node.raw[field].filter(isObj)
        : [];
      return paints.some(
        (paint) =>
          isObj(paint.colorVar) ||
          (Array.isArray(paint.stopsVar) &&
            paint.stopsVar.filter(isObj).some((stop) => isObj(stop.colorVar))),
      );
    });
  const themeOfScreen = (screen: FigNode | null): string | null =>
    screen && /light/.test(screen.name)
      ? "Claro"
      : screen && /dark/.test(screen.name)
        ? "Escuro"
        : null;
  if (modeNames.size)
    for (const node of nodes) {
      if (!effectivelyVisible(node)) continue;
      const screen = frameOf(node);
      const theme = themeOfScreen(screen);
      if (!screen || !theme || node.guid === screen.guid) continue;
      if (node.type !== "INSTANCE" && !hasBoundPaint(node)) continue;
      const own = ownModeOf(node);
      const ownName = own ? modeNames.get(own) : undefined;
      if (ownName === theme) continue;
      addAggregated(
        `themeAnchor|${screen.name}|${node.name}`,
        layoutFinding(
          node,
          "fig.themeMode",
          `mode explícito ${theme} no próprio nó dentro de ${screen.name}`,
          ownName
            ? `nó ${node.name} com mode próprio ${ownName}`
            : `nó ${node.name} sem mode próprio (só herança do frame)`,
          `nó sem âncora de mode ${theme.toLowerCase()} no .fig: ${node.name} em ${screen.name} renderiza no themeName oposto no Figma real`,
        ),
        screen.name,
      );
    }
  // Instance content contrast: symbol text is judged under each
  // instance's mode in every themed screen (header/footer in a
  // dark frame must not stay light-theme), with the background
  // composited from symbol ancestors, then instance ancestors.
  for (const instance of nodes) {
    if (instance.type !== "INSTANCE" || !effectivelyVisible(instance)) continue;
    const screen = frameOf(instance);
    if (!themeOfScreen(screen)) continue;
    const symbolData = isObj(instance.raw.symbolData)
      ? instance.raw.symbolData
      : null;
    const symbol = symbolData?.symbolID
      ? byGuid.get(guidKey(symbolData.symbolID))
      : undefined;
    if (!symbol) continue;
    const mode = ownModeOf(instance) ?? modeOf(instance);
    const stack = [...(childrenOf.get(symbol.guid) ?? [])];
    while (stack.length) {
      const node = stack.pop() as FigNode;
      stack.push(...(childrenOf.get(node.guid) ?? []));
      if (node.type !== "TEXT" || !node.text?.trim()) continue;
      const overrides = Array.isArray(symbolData?.symbolOverrides)
        ? symbolData.symbolOverrides.filter(isObj)
        : [];
      const hidden = overrides.some(
        (override) =>
          guidKey(override.guid) === node.guid && override.visible === false,
      );
      if (hidden || !ownVisible(node)) continue;
      const foregroundPaint = resolvedFill(node, mode);
      if (!foregroundPaint || foregroundPaint.a < 0.5) continue;
      let background: Rgb | null = null;
      const chain = [
        ...ancestorsOf(node).filter(
          (ancestor) => ancestor.guid !== symbol.guid,
        ),
        instance,
        ...ancestorsOf(instance),
      ];
      for (const ancestor of chain) {
        const fill = resolvedFill(ancestor, mode);
        if (!fill) continue;
        background = background ? composite(background, fill) : fill;
        if (background.a >= 0.99) break;
      }
      if (!background) continue;
      const foreground = composite(foregroundPaint, background);
      const ratio =
        (Math.max(luminance(foreground), luminance(background)) + 0.05) /
        (Math.min(luminance(foreground), luminance(background)) + 0.05);
      if (ratio >= 1.25) continue;
      addAggregated(
        `themeContrastInstance|${instance.name}|${node.name}|${node.text.trim().slice(0, 40)}`,
        layoutFinding(
          node,
          "fig.themeContrast",
          "text de instância visível sobre o background resolvido pelo mode da instância",
          `contraste ${ratio.toFixed(2)} em ${screen?.name ?? "?"} via instância ${instance.name} ("${node.text.trim().slice(0, 60)}")`,
          `text invisível por mode de themeName no .fig: ${node.name} da instância ${instance.name} some sobre o background em ${screen?.name ?? "?"}`,
        ),
        screen?.name,
      );
    }
  }

  // Declared clone visible: cópia do carrossel triplicado
  // visível duplica o card no frame (scroll inicial não
  // assentado na primeira tela capturada).
  for (const { fig, exp } of matchedPairs) {
    if (!exp.clone || !effectivelyVisible(fig)) continue;
    addAggregated(
      `cloneVisible|${exp.figName}`,
      layoutFinding(
        fig,
        "fig.cloneVisible",
        "clone declarado sempre oculto no .fig",
        `${exp.figName} clone visível em ${frameOf(fig)?.name ?? "?"}`,
        `card duplicado no .fig: clone ${exp.figName} visível em ${frameOf(fig)?.name ?? "?"}`,
      ),
      frameOf(fig)?.name,
    );
  }

  // Canvas bitmap: canvas visível exige paint IMAGE com bitmap
  // de verdade (dimensão e proporção da caixa). O default
  // 300x150 transparente de canvas nunca desenhado passava como
  // tabuleiro vazio com borda.
  for (const { fig, exp } of matchedPairs) {
    if (
      exp.tag !== "canvas" ||
      exp.hidden ||
      !effectivelyVisible(fig) ||
      !fig.width ||
      !fig.height
    )
      continue;
    // O bitmap pode morar no próprio nó ou num filho <img> que
    // cobre a caixa (handler de canvas: frame sem image pra não
    // pintar o desenho duas vezes, filho com o bitmap real).
    const holders: FigNode[] = [fig];
    for (let index = 0; index < holders.length; index++) {
      const holder = holders[index];
      if (holder) holders.push(...(childrenOf.get(holder.guid) ?? []));
    }
    let originalWidth: number | null = null;
    let originalHeight: number | null = null;
    let bitmapOk = false;
    for (const holder of holders) {
      if (!effectivelyVisible(holder)) continue;
      const paints = Array.isArray(holder.raw.fillPaints)
        ? holder.raw.fillPaints.filter(isObj)
        : [];
      const image = paints.find(
        (paint) => paint.type === "IMAGE" && paint.visible !== false,
      );
      if (!image) continue;
      const width = num(image.originalImageWidth);
      const height = num(image.originalImageHeight);
      if (originalWidth === null) {
        originalWidth = width;
        originalHeight = height;
      }
      const aspectOk =
        width !== null &&
        height !== null &&
        height > 0 &&
        Math.abs(width / height - fig.width / fig.height) < 0.05;
      const sizeOk =
        width !== null &&
        height !== null &&
        width >= fig.width - 4 &&
        height >= fig.height - 4;
      const coversBox =
        holder === fig ||
        ((holder.width ?? 0) >= fig.width - 4 &&
          (holder.height ?? 0) >= fig.height - 4);
      if (aspectOk && sizeOk && coversBox) {
        bitmapOk = true;
        originalWidth = width;
        originalHeight = height;
        break;
      }
    }
    if (bitmapOk) continue;
    addAggregated(
      `canvasBitmap|${exp.figName}`,
      layoutFinding(
        fig,
        "fig.canvasBitmap",
        "canvas visível com bitmap da caixa (dimensão e proporção)",
        `${exp.figName} com bitmap ${originalWidth ?? "?"}x${originalHeight ?? "?"} numa caixa de ${Math.round(fig.width)}x${Math.round(fig.height)} em ${frameOf(fig)?.name ?? "?"}`,
        `tabuleiro/canvas vazio no .fig: ${exp.figName} sem bitmap real da caixa`,
      ),
      frameOf(fig)?.name,
    );
  }

  // Pill contrast: texto pequeno dentro de pílula com fundo
  // próprio exige contraste AA de verdade (luminância WCAG),
  // não o limiar de invisível do tema. Badge claro sobre fundo
  // claro passava a 1,35:1.
  const wcagLuminance = (color: Rgb): number => {
    const channel = (value: number): number =>
      value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return (
      0.2126 * channel(color.r) +
      0.7152 * channel(color.g) +
      0.0722 * channel(color.b)
    );
  };
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      !effectivelyVisible(node) ||
      !node.text?.trim() ||
      (node.fontSize ?? 16) >= 18
    )
      continue;
    const screen = frameOf(node);
    if (!screen || !/claro|escuro/.test(screen.name)) continue;
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    // Escopo badge/pílula: botão primário azul com texto branco
    // é desenho do site (2,94:1), não o defeito do badge.
    if (!parent || parent.type === "CANVAS" || !/badge/.test(parent.name))
      continue;
    const pillFill = resolvedFill(parent);
    const foregroundPaint = resolvedFill(node);
    if (!pillFill || pillFill.a < 0.99 || !foregroundPaint) continue;
    const foreground = composite(foregroundPaint, pillFill);
    const ratio =
      (Math.max(wcagLuminance(foreground), wcagLuminance(pillFill)) + 0.05) /
      (Math.min(wcagLuminance(foreground), wcagLuminance(pillFill)) + 0.05);
    if (ratio >= 4.5) continue;
    addAggregated(
      `pillContrast|${parent.name}|${node.text.trim().slice(0, 40)}`,
      layoutFinding(
        node,
        "fig.pillContrast",
        "texto pequeno em pílula com contraste AA (>= 4,5:1)",
        `contraste ${ratio.toFixed(2)} de "${node.text.trim().slice(0, 60)}" em ${parent.name} (${frameOf(node)?.name ?? "?"})`,
        `badge/pílula ilegível no .fig: "${node.text.trim().slice(0, 60)}" com baixo contraste em ${parent.name}`,
      ),
      frameOf(node)?.name,
    );
  }

  // Horizontal frame leak: visible content crossing the screen
  // frame's right/left edge is cut by the frame clip in Figma
  // (mobile sections wider than 420). Scroll/clip regions
  // (carousel track, table wrap, tabs) clip by design and are
  // exempt through their clipping ancestor; decorative bleed
  // up to 8px is design too (an absolute control further out is
  // clamped inside by the emitter, so it never reaches here).
  // WIDTH_AND_HEIGHT text is measured by estimated glyph width,
  // since Figma expands the box to the real glyphs on import.
  const frameLeakReported = new Set<string>();
  for (const node of byDepth) {
    if (
      !effectivelyVisible(node) ||
      !node.width ||
      node.name === "::before" ||
      node.name === "::after" ||
      /aberta|aberto|dropdown|popover|tooltip|labs-menu|^datalist([#.[]|$)/.test(
        node.name,
      ) ||
      ancestorsOf(node).some((ancestor) =>
        /aberta|aberto|dropdown|popover|tooltip|labs-menu|^datalist([#.[]|$)/.test(
          ancestor.name,
        ),
      ) ||
      ancestorsOf(node).some((ancestor) => frameLeakReported.has(ancestor.guid))
    )
      continue;
    const frame = frameOf(node);
    if (
      !frame?.width ||
      frame.type !== "FRAME" ||
      frame.guid === node.guid ||
      !Number.isFinite(node.x)
    )
      continue;
    const ancestors = ancestorsOf(node);
    const intermediateClip = ancestors.some(
      (ancestor) =>
        ancestor.guid !== frame.guid &&
        ancestor.parentGuid !== frame.guid &&
        ancestor.clipsContent,
    );
    if (intermediateClip) continue;
    const abs = figAbs(node);
    let right = abs.x + node.width;
    if (
      node.type === "TEXT" &&
      node.textAutoResize === "WIDTH_AND_HEIGHT" &&
      node.text?.trim() &&
      node.fontSize
    )
      right = Math.max(
        right,
        abs.x +
          estimateTextWidthPx(
            node.text.trim(),
            node.fontSize,
            node.letterSpacingPx ?? 0,
            node.fontFamily,
            node.fontStyle,
          ),
      );
    const overRight = right - frame.width;
    const overLeft = -abs.x;
    if (!Number.isFinite(right) || !Number.isFinite(abs.x)) continue;
    const leakTolerance = /^button([.#\s]|$)/.test(node.name) ? 2 : 8;
    if (overRight <= leakTolerance && overLeft <= leakTolerance) continue;
    frameLeakReported.add(node.guid);
    addAggregated(
      `frameLeakX|${node.name}|${frame.name}`,
      layoutFinding(
        node,
        "fig.frameLeakX",
        `conteúdo cabendo nos ${Math.round(frame.width)}px do frame ${frame.name}`,
        `${node.name} termina em ${Math.round(right)}px (${Math.round(Math.max(overRight, overLeft))}px fora do frame, recortado pelo clip)`,
        `conteúdo cortado na borda do frame no .fig: ${node.name} mais largo que ${frame.name}`,
      ),
      frame.name,
    );
  }

  // Footer/frame-bottom truncation: footer bottom past the frame
  // bottom is cut on import even when the frame clips (clip is
  // exactly what truncates it), so clipsContent does not exempt.
  for (const node of nodes) {
    const exp = expectedOf(node);
    const isFooter =
      /^footer([.#\s]|$)/.test(node.name) || exp?.tag === "footer";
    if (
      !isFooter ||
      !effectivelyVisible(node) ||
      !node.height ||
      !Number.isFinite(node.y)
    )
      continue;
    const frame = frameOf(node);
    if (!frame?.height || frame.guid === node.guid) continue;
    const abs = figAbs(node);
    const bottom = abs.y + node.height;
    if (bottom <= frame.height + 2) continue;
    addAggregated(
      `footerTruncation|${node.name}`,
      layoutFinding(
        node,
        "fig.footerTruncation",
        `rodapé inteiro dentro do frame ${frame.name} (${Math.round(frame.height)}px)`,
        `rodapé termina em ${Math.round(bottom)}px, ${Math.round(bottom - frame.height)}px abaixo do background do frame`,
        `rodapé truncado pelo background do frame no .fig: ${node.name} em ${frame.name}`,
      ),
      frame.name,
    );
  }

  // Empty frame: a visible screen frame with no visible text,
  // image or instance content renders as a black/empty frame
  // (hidden layer in the pure mobile frame). Instances count
  // through their symbol's content.
  const symbolsByGuid = new Map(
    nodes
      .filter((node) => node.type === "SYMBOL")
      .map((node) => [node.guid, node]),
  );
  const symbolsByName = new Map(
    nodes
      .filter((node) => node.type === "SYMBOL")
      .map((node) => [node.name, node]),
  );
  const hasImagePaint = (node: FigNode): boolean =>
    Array.isArray(node.raw?.fillPaints) &&
    node.raw.fillPaints.some(
      (paint) =>
        isObj(paint) && paint.type === "IMAGE" && paint.visible !== false,
    );
  const subtreeHasContent = (root: FigNode, seen: Set<string>): boolean => {
    const stack = [...(childrenOf.get(root.guid) ?? [])];
    while (stack.length) {
      const node = stack.pop() as FigNode;
      if (!ownVisible(node)) continue;
      if (node.type === "TEXT" && node.text?.trim()) return true;
      if (hasImagePaint(node)) return true;
      if (node.type === "INSTANCE") {
        const symbolData = isObj(node.raw?.symbolData)
          ? node.raw.symbolData
          : null;
        const symbol =
          (symbolData?.symbolID
            ? symbolsByGuid.get(guidKey(symbolData.symbolID))
            : undefined) ?? symbolsByName.get(node.name);
        if (!symbol) return true;
        if (!seen.has(symbol.guid)) {
          seen.add(symbol.guid);
          if (subtreeHasContent(symbol, seen)) return true;
        }
        continue;
      }
      stack.push(...(childrenOf.get(node.guid) ?? []));
    }
    return false;
  };
  for (const node of nodes) {
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (
      node.type !== "FRAME" ||
      parent?.type !== "CANVAS" ||
      !ownVisible(node) ||
      !node.width ||
      !node.height
    )
      continue;
    if (subtreeHasContent(node, new Set())) continue;
    addAggregated(
      `emptyFrame|${node.name}`,
      layoutFinding(
        node,
        "fig.emptyFrame",
        "frame de screen com text/conteúdo visível",
        `frame ${node.name} (${Math.round(node.width)}×${Math.round(node.height)}px) sem nenhum text/image/instância visível`,
        `frame vazio no .fig: ${node.name} renderiza preto/vazio (layer de conteúdo escondida)`,
      ),
      node.name,
    );
  }

  for (const { finding, count, frames } of aggregated.values()) {
    if (count > 1)
      finding.obtained +=
        ` (${count} ocorrências` +
        (frames.size > 1 ? ` em ${frames.size} frames` : "") +
        ")";
    findings.push(finding);
  }

  if (unmatchedFig.length || unmatchedExpected.length)
    findings.push({
      severity: "limitation",
      field: "fig.nodeMap",
      expected:
        "todo nó do .fig casado com o grafo/reference (fig-node-map.json)",
      obtained:
        `${Object.keys(map).length} casados, ${unmatchedFig.length} nó(s) do .fig sem par, ` +
        `${unmatchedExpected.length} nó(s) expected(s) ausente(s)`,
      message:
        "casamento estrutural .fig × grafo incompleto: " +
        [
          ...unmatchedFig
            .slice(0, 5)
            .map((u) => `.fig ${u.type} "${u.name}" (${u.guid})`),
          ...unmatchedExpected
            .slice(0, 5)
            .map((u) => `expected "${u.name}" (${u.id})`),
        ].join("; ") +
        (unmatchedFig.length + unmatchedExpected.length > 5 ? "; ..." : ""),
      nodeId: null,
      nodeName: null,
    });

  return {
    nodeMap: {
      version: 1,
      map,
      unmatchedFig,
      unmatchedExpected,
      containers,
      counts: {
        figNodes: nodes.length,
        matched: Object.keys(map).length,
        unmatchedFig: unmatchedFig.length,
        unmatchedExpected: unmatchedExpected.length,
      },
    },
    findings,
  };
}
