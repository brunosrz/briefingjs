// .fig nó a nó estrutural: decodifica (lerFig, em emit.ts), casa
// cada nó do .fig com o nó do grafo/gabarito pela estrutura —
// frame da tela, símbolo do componente, filhos na ordem, nome
// seletor, texto, tipo e tamanho — e grava fig-node-map.json
// (guid -> graphId). Nó casado divergente é falha; nó que não casa
// (extra no .fig ou esperado ausente) é limitação declarada, nunca
// passe disfarçado: o gate só passa com tudo casado e igual.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

export interface FigNode {
  guid: string;
  type: string;
  name: string;
  parentGuid: string | null;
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
  raw: Obj;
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

function decodePathGeometry(path: Obj, blobs: unknown[]): FigPathGeometry {
  const commandsBlob =
    typeof path.commandsBlob === "number" &&
    Number.isInteger(path.commandsBlob)
      ? path.commandsBlob
      : null;
  const base: FigPathGeometry = {
    windingRule: str(path.windingRule),
    commandsBlob,
    valid: false,
    commandCount: 0,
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

export function guidKey(guid: unknown): string {
  if (isObj(guid)) return `${guid.sessionID ?? "?"}:${guid.localID ?? "?"}`;
  return String(guid ?? "?");
}

/** Nós planos do .fig decodificado (mensagem.nodeChanges do lerFig). */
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
  const andar = (v: unknown): void => {
    if (typeof v === "string") {
      if (v.length >= 4) strings.push(v);
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) andar(item);
      return;
    }
    if (isObj(v)) for (const valor of Object.values(v)) andar(valor);
  };
  andar(mensagem);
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
  if (/bold/i.test(fontStyle ?? "")) width *= 1.06;
  return width;
}

/** Lines the text needs at boxWidth under greedy word wrap. */
export function estimateWrappedLines(
  text: string,
  boxWidth: number,
  fontSize: number,
  letterSpacingPx = 0,
  fontFamily: string | null = null,
): number {
  if (boxWidth <= 0) return Number.POSITIVE_INFINITY;
  const widthOf = (value: string) =>
    estimateTextWidthPx(value, fontSize, letterSpacingPx, fontFamily);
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
  /** Nome esperado no .fig (seletor, componente ou frame). */
  figName: string;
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
  /** Numeric z-index of a positioned element, else null. */
  explicitZ: number | null;
  /** Paint-order key: explicitZ, with auto/non-positioned as 0. */
  paintZ: number;
  /** Recognizer role (grafico/grafo/monaco/xterm/pdf), if any. */
  recognized: string | null;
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

function selectorOf(no: Obj): string {
  const tag = str(no.tag) ?? "div";
  // O emissor nomeia pelo id do DOM (nomeDoNo: tag#id.classes). No
  // modelo do componente esse id mora em `id`; na tela do gabarito
  // `id` é a identidade do grafo (no:...) e o id do DOM vai em
  // atributos["data-dom-id"]. Sem isso o esperado sai sem #id e
  // todo nó com id reprova fig.name mesmo casado certo.
  const idBruto = str(no.id);
  const domId =
    str(no.domId) ??
    (isObj(no.atributos) ? str(no.atributos["data-dom-id"]) : null) ??
    (isObj(no.payload) ? str(no.payload.domId) : null) ??
    (idBruto && !/^(no|componente|frame|tela|token|asset):/.test(idBruto)
      ? idBruto
      : null);
  const classes = Array.isArray(no.classes)
    ? no.classes.filter((c): c is string => typeof c === "string")
    : [];
  return `${tag}${domId ? `#${domId}` : ""}${classes.length ? `.${classes.join(".")}` : ""}`;
}

function rectOf(no: Obj): {
  width: number | null;
  height: number | null;
  x: number | null;
  y: number | null;
} {
  const rect = isObj(no.rect)
    ? no.rect
    : isObj(no.retangulo)
      ? no.retangulo
      : null;
  return {
    width: num(rect?.width) ?? num(rect?.largura),
    height: num(rect?.height) ?? num(rect?.altura),
    x: num(rect?.x),
    y: num(rect?.y),
  };
}

interface ScrollFit {
  scale: number;
  originX: number;
  originY: number;
  offsetX: number;
  offsetY: number;
}

function expectedFromTree(
  no: Obj,
  componentNames: Map<string, string>,
  idPrefix: string,
  inheritedHidden = false,
  insideSvg = false,
  scrollFit: ScrollFit | null = null,
  frameWidth: number | null = null,
  xShift = 0,
): ExpectedNode {
  const filhos = Array.isArray(no.filhos)
    ? no.filhos.filter(isObj)
    : Array.isArray(no.children)
      ? no.children.filter(isObj)
      : [];
  const componenteId = str(no.componente) ?? str(no.componentId);
  const componentName =
    (isObj(no.component) ? str(no.component.name) : null) ??
    (componenteId ? (componentNames.get(componenteId) ?? null) : null) ??
    // Identidade real do grafo: a entidade do nó instância carrega
    // component.name/masterId mesmo quando a referência no
    // gabarito é o id antigo do bundle (componente-2).
    (str(no.id) ? (componentNames.get(`node:${no.id}`) ?? null) : null);
  const rect = rectOf(no);
  // Gabarito carries estilos, graph entities carry styles.
  const styles = isObj(no.estilos)
    ? no.estilos
    : isObj(no.styles)
      ? no.styles
      : isObj(no.style)
        ? no.style
        : null;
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
    no.oculto === true ||
    no.hidden === true ||
    styles?.display === "none" ||
    styles?.visibility === "hidden" ||
    styles?.visibility === "collapse";
  // Scroll-fit mirror of the emitter: content wider than its
  // overflow-x:auto wrap (single table child, or a single row
  // of tabs) ships scaled to the inner width minus a 3% inset,
  // so expected geometry scales with it. Long tracks scale
  // below 0.4 and keep clipping by design (carousel).
  const overflowX = `${str(styles?.overflow) ?? ""} ${str(styles?.["overflow-x"]) ?? ""}`;
  const visibleChildren = filhos.filter(
    (filho) => filho.oculto !== true && filho.hidden !== true,
  );
  const paddingPx = (side: "left" | "right" | "top"): number => {
    const direct = str(styles?.[`padding-${side}`]);
    const shorthand = str(styles?.padding)?.trim().split(/\s+/) ?? [];
    const raw =
      direct ??
      (shorthand.length === 1
        ? shorthand[0]
        : shorthand.length >= 2
          ? side === "top"
            ? shorthand[0]
            : shorthand[1]
          : undefined);
    const value = raw ? Number.parseFloat(raw) : 0;
    return Number.isFinite(value) ? value : 0;
  };
  const fit: ScrollFit | null = (() => {
    if (!/auto|scroll/.test(overflowX) || !rect.width || rect.x === null)
      return null;
    const rects = visibleChildren.map((filho) => rectOf(filho));
    if (
      !rects.length ||
      rects.some((childRect) => !childRect.width || childRect.x === null)
    )
      return null;
    const singleRow =
      Math.max(...rects.map((childRect) => childRect.y ?? 0)) -
        Math.min(...rects.map((childRect) => childRect.y ?? 0)) <=
      4;
    if (visibleChildren.length > 1 && !singleRow) return null;
    const contentLeft = Math.min(
      ...rects.map((childRect) => childRect.x ?? 0),
    );
    const contentRight = Math.max(
      ...rects.map(
        (childRect) => (childRect.x ?? 0) + (childRect.width ?? 0),
      ),
    );
    const contentWidth = contentRight - contentLeft;
    const innerWidth = rect.width - paddingPx("left") - paddingPx("right");
    if (!contentWidth || !innerWidth || contentWidth <= innerWidth + 2)
      return null;
    const scale = (innerWidth / contentWidth) * 0.97;
    if (scale < (visibleChildren.length > 1 ? 0.75 : 0.4)) return null;
    const inset = (innerWidth - contentWidth * scale) / 2;
    return {
      scale: (scrollFit?.scale ?? 1) * scale,
      originX: contentLeft,
      originY: (rect.y ?? 0) + paddingPx("top"),
      offsetX: rect.x + paddingPx("left") + inset - contentLeft,
      offsetY: 0,
    };
  })();
  const childFit = (filho: Obj): ScrollFit | null =>
    fit && visibleChildren.includes(filho) ? fit : scrollFit;
  // Frame-edge clamp / edge-label inset mirror of the emitter:
  // an absolutely positioned control half outside the frame
  // (carousel arrows at 420px) shifts just inside; a short
  // letter-spaced label flush with the parent's left edge
  // (contato 01/02/03) gains a 2px inset.
  const childShift = (filho: Obj): number => {
    if (fit || filho.oculto === true || filho.hidden === true) return xShift;
    const childRect = rectOf(filho);
    if (childRect.x === null || !childRect.width || rect.x === null)
      return xShift;
    const childStyles = isObj(filho.estilos)
      ? filho.estilos
      : isObj(filho.styles)
        ? filho.styles
        : null;
    const childPosition = str(childStyles?.position);
    if (
      (childPosition === "absolute" || childPosition === "fixed") &&
      !/hidden|clip|auto|scroll/.test(overflowX) &&
      frameWidth
    ) {
      if (childRect.x < 0 && childRect.x > -childRect.width / 2)
        return xShift - childRect.x + 2;
      const right = childRect.x + childRect.width;
      if (right > frameWidth && right - frameWidth < childRect.width / 2)
        return xShift - (right - frameWidth) - 2;
    }
    const labelText = (str(filho.texto) ?? str(filho.text) ?? "").trim();
    const letterSpacingRaw = str(childStyles?.["letter-spacing"]);
    const letterSpacing = letterSpacingRaw
      ? Number.parseFloat(letterSpacingRaw)
      : 0;
    if (
      labelText &&
      labelText.length <= 12 &&
      letterSpacing > 0 &&
      childRect.x - rect.x <= 0.5
    )
      return xShift + 2;
    return xShift;
  };
  return {
    id: str(no.id) ?? idPrefix,
    figName: componentName ?? selectorOf(no),
    tag: str(no.tag),
    text: str(no.texto) ?? str(no.text),
    width:
      rect.width === null ? null : rect.width * (scrollFit?.scale ?? 1),
    height:
      rect.height === null ? null : rect.height * (scrollFit?.scale ?? 1),
    x:
      rect.x === null
        ? rect.x
        : !scrollFit
          ? rect.x + xShift
          : scrollFit.offsetX +
            scrollFit.originX +
            (rect.x - scrollFit.originX) * scrollFit.scale,
    y:
      rect.y === null || !scrollFit
        ? rect.y
        : scrollFit.offsetY +
          scrollFit.originY +
          (rect.y - scrollFit.originY) * scrollFit.scale,
    overflow:
      (styles
        ? [styles.overflow, styles["overflow-x"], styles["overflow-y"]]
            .filter((v): v is string => typeof v === "string")
            .join(" ")
        : null) || null,
    hidden,
    componentName,
    children: filhos.map((filho, i) =>
      expectedFromTree(
        filho,
        componentNames,
        `${idPrefix}/${i}`,
        hidden,
        insideSvg || str(no.tag) === "svg",
        childFit(filho),
        frameWidth,
        childShift(filho),
      ),
    ),
    collapses: componentName !== null,
    insideSvg,
    explicitZ,
    paintZ: explicitZ ?? 0,
    recognized:
      (isObj(no.atributos)
        ? str(no.atributos["data-briefing-reconhecido"])
        : null) ??
      (isObj(no.payload) && isObj(no.payload.atributos)
        ? str(no.payload.atributos["data-briefing-reconhecido"])
        : null),
  };
}

interface ExpectedRoots {
  telas: ExpectedNode[];
  componentes: ExpectedNode[];
  tokens: Map<string, string>;
}

function expectedRoots(graph: unknown, gabarito: unknown): ExpectedRoots {
  const g = isObj(graph) ? graph : {};
  const entities = Array.isArray(g.entities) ? g.entities.filter(isObj) : [];
  const componentNames = new Map<string, string>();
  for (const e of entities) {
    if (e.kind === "componente" && str(e.id))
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
  const gabComp = isObj(gabarito) ? gabarito : {};
  if (Array.isArray(gabComp.componentes))
    for (const comp of gabComp.componentes.filter(isObj)) {
      const nome = str(comp.nome) ?? str(comp.name);
      if (!nome) continue;
      if (str(comp.id)) componentNames.set(comp.id as string, nome);
      const modelo = isObj(comp.modelo) ? comp.modelo : null;
      const refAntiga = modelo ? str(modelo.componente) : null;
      if (refAntiga) componentNames.set(refAntiga, nome);
    }
  const tokens = new Map<string, string>();
  for (const e of entities)
    if (e.kind === "token" && str(e.name) && str(e.id))
      tokens.set((e.name as string).replace(/^--/, ""), e.id as string);

  const gab = isObj(gabarito) ? gabarito : {};
  const telas: ExpectedNode[] = [];
  if (Array.isArray(gab.telas)) {
    for (const tela of gab.telas.filter(isObj)) {
      const tamanho = isObj(tela.tamanho) ? tela.tamanho : {};
      const rota = str(tela.rota) ?? "/";
      const nomeTamanho = str(tamanho.nome) ?? "";
      const raiz = isObj(tela.raiz) ? tela.raiz : null;
      telas.push({
        id: `frame:${rota}@${nomeTamanho}`,
        figName: `${rota} · ${nomeTamanho}`,
        tag: null,
        text: null,
        width: num(tamanho.largura),
        // Altura do frame = altura da página capturada (raiz), nunca
        // só o viewport: rodapé cortado reprova aqui.
        height: raiz ? rectOf(raiz).height : null,
        x: 0,
        y: 0,
        overflow: null,
        hidden: false,
        componentName: null,
        children: raiz
          ? [
              expectedFromTree(
                raiz,
                componentNames,
                `frame:${rota}@${nomeTamanho}/raiz`,
                false,
                false,
                null,
                num(tamanho.largura),
              ),
            ]
          : [],
        collapses: false,
        insideSvg: false,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
      });
    }
  } else if (entities.length) {
    const byParent = new Map<string, Obj[]>();
    for (const e of entities) {
      const pai = str(e.parentId);
      if (!pai) continue;
      const lista = byParent.get(pai) ?? [];
      lista.push(e);
      byParent.set(pai, lista);
    }
    const montar = (
      e: Obj,
      inheritedHidden = false,
      insideSvg = false,
    ): ExpectedNode => {
      const filhos = (byParent.get(e.id as string) ?? []).filter(
        (f) => f.kind === "no",
      );
      const base = expectedFromTree(
        { ...e, filhos: [] },
        componentNames,
        e.id as string,
        inheritedHidden,
        insideSvg,
      );
      return {
        ...base,
        children: filhos.map((filho) =>
          montar(filho, base.hidden, insideSvg || base.tag === "svg"),
        ),
      };
    };
    for (const e of entities.filter((x) => x.kind === "tela")) {
      const rota = str(e.route) ?? "/";
      const bp = str(e.breakpoint) ?? "";
      telas.push({
        id: e.id as string,
        figName: `${rota} · ${bp}`,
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
          .map((child) => montar(child)),
        collapses: false,
        insideSvg: false,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
      });
    }
  }

  const componentes: ExpectedNode[] = [];
  const gabComponentes = Array.isArray(gab.componentes)
    ? gab.componentes.filter(isObj)
    : [];
  if (gabComponentes.length) {
    for (const comp of gabComponentes) {
      const id = str(comp.id) ?? `componente:${str(comp.nome) ?? "?"}`;
      const nome = str(comp.nome) ?? str(comp.name) ?? id;
      const modelo = isObj(comp.modelo) ? comp.modelo : null;
      componentes.push({
        id,
        figName: nome,
        tag: modelo ? str(modelo.tag) : null,
        text: modelo ? (str(modelo.texto) ?? str(modelo.text)) : null,
        width: null, // símbolo nasce na mediana das instâncias
        height: modelo ? rectOf(modelo).height : null,
        x: modelo ? rectOf(modelo).x : null,
        y: modelo ? rectOf(modelo).y : null,
        overflow: null,
        // Modelo oculto (dialog fechado, aria fora da tela): quem
        // governa a visibilidade do símbolo é a instância.
        hidden: modelo?.oculto === true || modelo?.hidden === true,
        componentName: nome,
        children: modelo
          ? (Array.isArray(modelo.filhos)
              ? modelo.filhos.filter(isObj)
              : []
            ).map((filho, i) =>
              expectedFromTree(
                filho,
                componentNames,
                `${id}#modelo/${i}`,
                modelo.oculto === true || modelo.hidden === true,
                str(modelo.tag) === "svg",
              ),
            )
          : [],
        collapses: false,
        insideSvg: false,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
      });
    }
  } else {
    for (const e of entities.filter((x) => x.kind === "componente")) {
      const modelo =
        isObj(e.payload) && isObj(e.payload.modelo) ? e.payload.modelo : null;
      componentes.push({
        id: e.id as string,
        figName: str(e.name) ?? (e.id as string),
        tag: modelo ? str(modelo.tag) : null,
        text: modelo ? (str(modelo.texto) ?? str(modelo.text)) : null,
        width: null,
        height: modelo ? rectOf(modelo).height : null,
        x: modelo ? rectOf(modelo).x : null,
        y: modelo ? rectOf(modelo).y : null,
        overflow: null,
        // Modelo oculto (dialog fechado, aria fora da tela): quem
        // governa a visibilidade do símbolo é a instância.
        hidden: modelo?.oculto === true || modelo?.hidden === true,
        componentName: str(e.name),
        children: modelo
          ? (Array.isArray(modelo.filhos)
              ? modelo.filhos.filter(isObj)
              : []
            ).map((filho, i) =>
              expectedFromTree(
                filho,
                componentNames,
                `${e.id}#modelo/${i}`,
                modelo.oculto === true || modelo.hidden === true,
                str(modelo.tag) === "svg",
              ),
            )
          : [],
        collapses: false,
        insideSvg: false,
        explicitZ: null,
        paintZ: 0,
        recognized: null,
      });
    }
  }
  return { telas, componentes, tokens };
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

function score(fig: FigNode, exp: ExpectedNode): number {
  let pontos = 0;
  if (fig.name === exp.figName) pontos += 4;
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
  if (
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
  gabarito: unknown,
  /** .fig zip image entries: hash hex -> byte format (png/svg/...). */
  imageFormats?: Map<string, string>,
): { nodeMap: FigNodeMap; findings: FigStructuralFinding[] } {
  const roots = expectedRoots(graph, gabarito);
  const byGuid = new Map(nodes.map((n) => [n.guid, n]));
  const childrenOf = new Map<string, FigNode[]>();
  for (const node of nodes) {
    if (!node.parentGuid) continue;
    const lista = childrenOf.get(node.parentGuid) ?? [];
    lista.push(node);
    childrenOf.set(node.parentGuid, lista);
  }
  for (const lista of childrenOf.values())
    // position é base-94 de largura fixa (posicao() do emissor):
    // ordem é a lexicográfica por code unit. localeCompare ordena
    // pontuação por regra de locale e embaralha os irmãos
    // (seções/carrossel fora de ordem -> DP casa vizinho errado).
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

  const divergencia = (
    exp: ExpectedNode,
    fig: FigNode,
    field: string,
    expected: string,
    obtained: string,
    message: string,
  ) =>
    findings.push({
      severity: "fail",
      field,
      expected,
      obtained,
      message,
      nodeId: exp.id,
      nodeName: exp.figName,
    });

  const conferirPar = (fig: FigNode, exp: ExpectedNode): void => {
    matchedPairs.push({ fig, exp });
    // Instância expandida por fidelidade (tamanho capturado difere
    // do símbolo, ex. mobile × wide): FRAME com nome seletor é o
    // componente na geometria daquela tela, não divergência.
    const expandedInstance =
      exp.componentName !== null && fig.type === "FRAME";
    if (fig.name !== exp.figName && !expandedInstance)
      divergencia(
        exp,
        fig,
        "fig.name",
        exp.figName,
        fig.name,
        `nó do .fig com nome divergente do grafo: esperado "${exp.figName}", obtido "${fig.name}" (${fig.guid})`,
      );
    if (fig.type === "INSTANCE" && !exp.componentName)
      divergencia(
        exp,
        fig,
        "fig.type",
        "nó comum (FRAME/TEXT)",
        "INSTANCE",
        `instância no .fig sem componente correspondente no grafo: ${exp.figName}`,
      );
    if (
      exp.componentName &&
      fig.type !== "INSTANCE" &&
      fig.type !== "SYMBOL" &&
      fig.type !== "FRAME" &&
      !exp.id.includes("#modelo")
    )
      divergencia(
        exp,
        fig,
        "fig.type",
        `INSTANCE de ${exp.componentName}`,
        fig.type,
        `componente ${exp.componentName} não virou instância/símbolo no .fig`,
      );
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
      const hasVisiblePaint = ["fillPaints", "strokePaints"].some(
        (field) => {
          const paints = Array.isArray(fig.raw[field])
            ? fig.raw[field].filter(isObj)
            : [];
          return paints.some((paint) => {
            if (paint.visible === false) return false;
            if ((num(paint.opacity) ?? 1) <= 0) return false;
            const color = isObj(paint.color) ? paint.color : null;
            return (num(color?.a) ?? 1) > 0;
          });
        },
      );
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
            (fig.width === null ||
              geometry.bounds.width >= fig.width - 1) &&
            (fig.height === null ||
              geometry.bounds.height >= fig.height - 1),
        );
      const problems: string[] = [];
      if (fig.type !== "VECTOR")
        problems.push(`tipo ${fig.type} em vez de VECTOR`);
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
      normText(fig.text ?? "") !== normText(exp.text)
    )
      divergencia(
        exp,
        fig,
        "fig.text",
        JSON.stringify(exp.text),
        JSON.stringify(fig.text),
        `texto do .fig divergente do gabarito em ${exp.figName}`,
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
        current = current.parentGuid ? byGuid.get(current.parentGuid) : undefined;
      }
      return false;
    };
    const sizeComparable = !rotatedChainSize(fig);
    for (const [campo, figValor, expValor] of [
      ["width", fig.width, exp.width],
      ["height", fig.height, exp.height],
    ] as const) {
      if (!sizeComparable) continue;
      if (figValor === null || expValor === null || expValor === 0) continue;
      const tolerancia = 2;
      if (Math.abs(figValor - expValor) > tolerancia)
        divergencia(
          exp,
          fig,
          `fig.size.${campo}`,
          `${Math.round(expValor)}px`,
          `${Math.round(figValor)}px`,
          `tamanho do .fig divergente em ${exp.figName}: ${campo} esperado ${Math.round(expValor)}px, obtido ${Math.round(figValor)}px (tolerância ${tolerancia}px)`,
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
    // Explicit screen-background rectangle: synthetic literal
    // layer behind the root, part of the screen frame itself,
    // not a graph node.
    const restantes = figFilhos.filter((child) => {
      if (child.type === "RECTANGLE" && child.name === "screen-background") {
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
      const texto = restantes[0];
      map[texto.guid] = exp.id;
      casados.add(texto.guid);
      if (normText(texto.text ?? "") !== normText(exp.text))
        divergencia(
          exp,
          texto,
          "fig.text",
          JSON.stringify(exp.text),
          JSON.stringify(texto.text),
          `texto do .fig divergente do gabarito em ${exp.figName}`,
        );
      return;
    }
    // Texto direto de nó que não é TEXT (input/textarea com
    // placeholder/valor, label/botão com texto misto, pseudo): a
    // emissão sintetiza um span TEXT filho (filhosDe), depois do
    // ::before em fluxo quando há um (▶ do botão Rodar). Ele é o
    // texto do próprio nó esperado — casa com o mesmo id e o texto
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
        if (normText(sintetico.text ?? "") !== normText(exp.text))
          divergencia(
            exp,
            sintetico,
            "fig.text",
            JSON.stringify(exp.text),
            JSON.stringify(sintetico.text),
            `texto do .fig divergente do gabarito em ${exp.figName}`,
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
          "(sem nó de texto no .fig)",
          `texto do gabarito ausente no .fig em ${exp.figName}`,
        );
      }
    }
    // Paint order: expected siblings sorted by the emitter rule
    // (stable, numeric z-index of a positioned element, auto=0)
    // so the sequence DP pairs against parentIndex.position,
    // which ships in paint order, not DOM order.
    const expFilhos = exp.children
      .map((child, index) => ({ child, index }))
      .sort(
        (a, b) => a.child.paintZ - b.child.paintZ || a.index - b.index,
      )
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
          score(figFilho, expFilho) > 0
            ? score(figFilho, expFilho) + (dp[i + 1]?.[j + 1] ?? 0)
            : -Infinity;
        dp[i]![j] = Math.max(casar, dp[i + 1]?.[j] ?? 0, dp[i]?.[j + 1] ?? 0);
      }
    let i = 0;
    let j = 0;
    while (i < restantes.length || j < expFilhos.length) {
      const figFilho = restantes[i];
      const expFilho = expFilhos[j];
      if (
        figFilho &&
        expFilho &&
        score(figFilho, expFilho) > 0 &&
        (dp[i]?.[j] ?? 0) ===
          score(figFilho, expFilho) + (dp[i + 1]?.[j + 1] ?? 0)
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
          reason: `sem correspondente entre os filhos de ${exp.figName} no grafo/gabarito`,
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
          reason: `nó do grafo/gabarito sem correspondente no .fig (filho de ${exp.figName})`,
        });
        j++;
      } else break;
    }
  };

  // Raízes: símbolos e frames de tela na página; variáveis na
  // página interna; documento/canvas/coleção são contêineres.
  const telasPorNome = new Map(roots.telas.map((t) => [t.figName, t]));
  const componentesPorNome = new Map(
    roots.componentes.map((c) => [c.figName, c]),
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
      const exp = telasPorNome.get(node.name);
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
      reason: "nó do .fig sem correspondente estrutural no grafo/gabarito",
    });
  }
  for (const tela of roots.telas)
    if (!telasUsadas.has(tela.id))
      unmatchedExpected.push({
        id: tela.id,
        name: tela.figName,
        reason: "tela do gabarito sem frame correspondente no .fig",
      });
  for (const comp of roots.componentes)
    if (!componentesUsados.has(comp.id))
      unmatchedExpected.push({
        id: comp.id,
        name: comp.figName,
        reason: "componente do grafo sem símbolo correspondente no .fig",
      });


  // --- geometria renderizada -------------------------------------
  // O olho do Bruno pegou o que o comparador não via: posição no
  // .fig nunca era conferida. Rect absoluto (transform acumulado
  // até o frame) × rect do gabarito, tolerância de 2px; sobrepo-
  // sição de textos, contenção no frame, ocupação e Auto Layout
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
  for (const root of [...roots.telas, ...roots.componentes]) indexExp(root);
  const rootExpOf = (exp: ExpectedNode): ExpectedNode | null => {
    for (const root of roots.telas) {
      let achou = false;
      const andar = (n: ExpectedNode): void => {
        if (n === exp) achou = true;
        for (const f of n.children) andar(f);
      };
      andar(root);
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
    if (fig.stackMode && fig.stackMode !== "NONE")
      divergencia(
        exp,
        fig,
        "fig.autoLayout",
        "geometria absoluta capturada, sem Auto Layout",
        `stackMode ${fig.stackMode}`,
        `Auto Layout no .fig relayouta no import e descarta a geometria capturada em ${exp.figName}`,
      );
    const root = rootExpOf(exp);
    if (!root || exp === root) continue;
    // Rotacionado: posição absoluta do .fig é canto sem rotação,
    // gabarito é AABB — não comparável (ver fig.size).
    {
      let current: FigNode | undefined = fig;
      const seen = new Set<string>();
      let rotated = false;
      while (current && !seen.has(current.guid)) {
        if (current.rotated) { rotated = true; break; }
        seen.add(current.guid);
        current = current.parentGuid ? byGuid.get(current.parentGuid) : undefined;
      }
      if (rotated) continue;
    }
    if (exp.x === null || exp.y === null) continue;
    const abs = figAbs(fig);
    // Gabarito: rect absoluto da página. Raiz da tela nasce em 0,0.
    for (const [campo, figValor, expValor] of [
      ["x", abs.x, exp.x],
      ["y", abs.y, exp.y],
    ] as const) {
      if (Math.abs(figValor - expValor) > 2)
        divergencia(
          exp,
          fig,
          `fig.rect.${campo}`,
          `${Math.round(expValor)}px`,
          `${Math.round(figValor)}px`,
          `posição do .fig divergente em ${exp.figName}: ${campo} esperado ${Math.round(expValor)}px, obtido ${Math.round(figValor)}px`,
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
      if (leakRight - Math.max(0, expLeakRight) > 2 || -abs.x - Math.max(0, -(exp.x ?? 0)) > 2)
        divergencia(
          exp,
          fig,
          "fig.containment.x",
          `dentro do frame ${frame.name}`,
          `x ${Math.round(abs.x)}..${Math.round(abs.x + fig.width)} em frame de ${Math.round(frame.width)}px`,
          `nó vazando do frame no .fig: ${exp.figName}`,
        );
      if (leakBottom - Math.max(0, expLeakBottom) > 2 || -abs.y - Math.max(0, -(exp.y ?? 0)) > 2)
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
        `overflow do gabarito sem clip no .fig: ${exp.figName} vaza no Figma`,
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
          current = current.parentGuid ? byGuid.get(current.parentGuid) : undefined;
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
        "textos sem sobreposição nova",
        `"${A.exp.figName}" sobre "${B.exp.figName}" (${Math.round(overlapX)}×${Math.round(overlapY)}px)`,
        `textos sobrepostos no .fig: ${A.exp.figName} × ${B.exp.figName}`,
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
            "um único TEXT com runs para fragmentos inline do mesmo bloco",
            `TEXTs irmãos "${A.fig.text ?? A.fig.name}" e "${B.fig.text ?? B.fig.name}" com rects do gabarito sobrepostos ${Math.round(overlapX)}×${Math.round(overlapY)}px em ${parent?.name ?? "?"}`,
            `runs de título sobrepostos no .fig: fragmentos inline viraram TEXTs separados em ${parent?.name ?? A.fig.name}`,
          ),
          frameOf(A.fig)?.name,
        );
      }

  // Visibility: effectively visible in the .fig must match the
  // capture. Menu open in the base frame (expected hidden, fig
  // visible) and hidden layer (expected visible, fig invisible)
  // both fail here; descendants of a reported node are suppressed.
  const depthOf = new Map(nodes.map((node) => [node.guid, ancestorsOf(node).length]));
  const byDepth = [...nodes].sort(
    (a, b) => (depthOf.get(a.guid) ?? 0) - (depthOf.get(b.guid) ?? 0),
  );
  const visibilityReported = new Set<string>();
  const matchedByDepth = [...matchedPairs].sort(
    (a, b) =>
      (depthOf.get(a.fig.guid) ?? 0) - (depthOf.get(b.fig.guid) ?? 0),
  );
  // Symbol whose modelo is hidden as a whole (closed dialog, aria
  // container): instance visibility governs the whole subtree, so
  // visible symbol content is correct modeling, not a menu open.
  // A visible modelo with hidden children (menu, tab panel) is
  // the opposite: no visible override exists on instances, so a
  // visible symbol child renders in every instance.
  const hiddenComponentNodes = new Set<ExpectedNode>();
  for (const root of roots.componentes) {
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
    if (ancestorsOf(fig).some((ancestor) => visibilityReported.has(ancestor.guid)))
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
          ? "oculto nesta tela/estado (gabarito)"
          : "visível nesta tela/estado (gabarito)",
        figVisible
          ? `visível no .fig em ${frameOf(fig)?.name ?? "?"}`
          : `invisível no .fig em ${frameOf(fig)?.name ?? "?"}`,
        exp.hidden
          ? `camada oculta aberta no frame base: ${exp.figName} aparece no .fig sem o estado que a mostra`
          : `camada visível escondida no .fig: ${exp.figName} some da tela`,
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
          `frame de tela visível (${node.name})`,
          `frame ${node.name} (${Math.round(node.width)}×${Math.round(node.height)}px) com visible=false no .fig`,
          `frame de tela oculto no .fig: ${node.name} não aparece no canvas do Figma`,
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
          `raiz da tela visível dentro de ${node.name}`,
          `camada ${child.name} (${Math.round(child.width)}×${Math.round(child.height)}px) oculta cobrindo o frame ${node.name}`,
          `raiz da tela oculta no .fig: ${child.name} esconde ${node.name} inteiro`,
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
        "texto quebrado em linhas com textAutoResize HEIGHT, cabendo na caixa capturada",
        `${node.name} "${node.text.trim().slice(0, 60)}" com WIDTH_AND_HEIGHT e altura capturada de ${Math.round(node.height)}px (${(node.height / lineHeight).toFixed(1)} linhas) em ${frameOf(node)?.name ?? "?"}`,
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
          "pseudo-elemento em fluxo ao lado do texto, sem cobrir o irmão",
          `${node.name} (${Math.round(node.width)}×${Math.round(node.height)}px) sobre "${(sibling.text ?? sibling.name).slice(0, 40)}" em ${frameOf(node)?.name ?? "?"}`,
          `pseudo-elemento cobrindo texto no .fig: ${node.name} sobre "${(sibling.text ?? "").slice(0, 40)}" (posição estimada no centro do pai)`,
        ),
        frameOf(node)?.name,
      );
    }
  }

  // Scroll clip: a clipping frame whose content is wider than
  // the frame cuts the right end in a static frame (Topics
  // column, Jogo tab at 420px). The emitter scales a single
  // wide child or a single row to fit with an inset; a long
  // track that would scale below 0.4 (carousel) clips by
  // design. Content touching the clip border (inset < 2px on
  // the right) also fails: it reads glued to the edge.
  for (const node of nodes) {
    if (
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
    const expected = expectedOf(node);
    if (expected && !/auto|scroll/.test(expected.overflow ?? "")) continue;
    const singleRow =
      Math.max(...visibleChildren.map((child) => child.y)) -
        Math.min(...visibleChildren.map((child) => child.y)) <=
      4;
    if (visibleChildren.length > 1 && !singleRow) continue;
    const contentLeft = Math.min(
      ...visibleChildren.map((child) => child.x),
    );
    const contentRight = Math.max(
      ...visibleChildren.map((child) => child.x + (child.width ?? 0)),
    );
    const contentWidth = contentRight - contentLeft;
    const wouldScale = node.width / contentWidth;
    if (wouldScale < (visibleChildren.length > 1 ? 0.75 : 0.4)) continue;
    const cut = contentRight > node.width + 2;
    const frame = frameOf(node);
    const touching =
      !cut &&
      visibleChildren.length === 1 &&
      (frame?.width ?? Infinity) <= 480 &&
      contentRight > node.width - 2 &&
      contentWidth > node.width * 0.9;
    if (!cut && !touching) continue;
    const child = visibleChildren[visibleChildren.length - 1] as FigNode;
    addAggregated(
      `scrollClip|${node.name}|${child.name}`,
      layoutFinding(
        child,
        "fig.scrollClip",
        `conteúdo cabendo nos ${Math.round(node.width)}px de ${node.name} com respiro (escalado pra caber)`,
        `${child.name} terminando em ${Math.round(contentRight)}px dentro de ${node.name} (${Math.round(node.width)}px, clipsContent) em ${frameOf(node)?.name ?? "?"}`,
        `conteúdo cortado/encostado na borda no .fig: ${child.name} sem scroll no frame estático`,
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

  // Edge label inset: a short letter-spaced label flush with
  // its parent's left edge (contato 01/02/03 at 420px) reads
  // glued to the margin; the emitter gives it a 2px inset.
  for (const node of nodes) {
    if (
      node.type !== "TEXT" ||
      !effectivelyVisible(node) ||
      !node.text?.trim() ||
      node.text.trim().length > 12 ||
      (node.letterSpacingPx ?? 0) <= 0 ||
      node.x > 0.5 ||
      !node.parentGuid
    )
      continue;
    const parent = byGuid.get(node.parentGuid);
    if (!parent || parent.type === "CANVAS" || !parent.width) continue;
    if (node.width && node.width > parent.width * 0.5) continue;
    addAggregated(
      `labelInset|${node.name}|${node.text.trim()}`,
      layoutFinding(
        node,
        "fig.labelInset",
        "label curto com letter-spacing com respiro da margem do pai",
        `${node.name} "${node.text.trim()}" em x ${Math.round(node.x)} dentro de ${parent.name} em ${frameOf(node)?.name ?? "?"}`,
        `número/label colado na margem no .fig: "${node.text.trim()}" sem respiro`,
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
        `gráfico comprimido no .fig: ${exp.figName} só com o texto dos rótulos na caixa vazia`,
      ),
      frameOf(fig)?.name,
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
            ? [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("")
            : isObj(hash)
              ? Object.keys(hash)
                  .sort((a, b) => Number(a) - Number(b))
                  .map((key) =>
                    Number(hash[key]).toString(16).padStart(2, "0"),
                  )
                  .join("")
              : null;
        if (!hashHex) continue;
        const format = imageFormats.get(hashHex);
        if (!format || format === "png" || format === "jpeg" || format === "gif")
          continue;
        addAggregated(
          `imagePaint|${node.name}|${format}`,
          layoutFinding(
            node,
            "fig.imagePaint",
            "paint IMAGE com bytes PNG/JPEG/GIF (rasterizado na captura)",
            `${node.name} com bytes ${format} no .fig em ${frameOf(node)?.name ?? "?"}`,
            `ícone de imagem vazio no .fig: ${node.name} shippa ${format} cru como paint IMAGE`,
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
      (node.type !== "FRAME" && node.type !== "TEXT" && node.type !== "INSTANCE") ||
      !effectivelyVisible(node) ||
      !node.width ||
      !node.height ||
      !Number.isFinite(node.x) ||
      !Number.isFinite(node.y) ||
      node.name === "::before" ||
      node.name === "::after" ||
      // Overlay aberto (menu mobile, dropdown, tooltip) vaza do
      // pai por design; carrossel/tabela é que não podem vazar.
      /aberta|aberto|dropdown|popover|tooltip|labs-menu/.test(node.name) ||
      ancestorsOf(node).some((ancestor) =>
        /aberta|aberto|dropdown|popover|tooltip|labs-menu/.test(ancestor.name),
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
          `${node.name} vaza ${Math.round(maxOverflow)}px de ${ancestor.name} (${Math.round(ancestor.width)}×${Math.round(ancestor.height)}px) sem clip no caminho`,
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
      ancestorsOf(node).some((ancestor) => /monaco|xterm/.test(ancestor.name)) ||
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
      node.width * 1.02,
      node.fontSize,
      node.letterSpacingPx ?? 0,
      node.fontFamily,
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
        `texto cabendo em ${capturedLines} linha(s) capturada(s) numa caixa de ${Math.round(node.width)}×${Math.round(node.height)}px`,
        `estimativa de ${neededLines} linha(s) × ${Math.round(lineHeight)}px = ${Math.round(estimatedHeight)}px renderizados (fonte ${node.fontFamily ?? "?"} ${Math.round(node.fontSize)}px, "${node.text.trim().slice(0, 60)}")`,
        `texto maior que a caixa/quebrando no .fig: ${node.name} renderiza mais linhas que o capturado (botão/pill/tag estoura no Figma)`,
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
  interface Rgb { r: number; g: number; b: number; a: number }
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
    if (node.type === "VARIABLE_SET" && Array.isArray(node.raw.variableSetModes))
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
    const paint = paints.find(
      (p) => p.type === "SOLID" && p.visible !== false,
    );
    if (!paint) return null;
    const colorVar = isObj(paint.colorVar) ? paint.colorVar : null;
    const varValue = isObj(colorVar?.value) ? colorVar.value : null;
    const alias = isObj(varValue?.alias) ? varValue.alias : null;
    const opacity = num(paint.opacity) ?? 1;
    if (alias?.guid) {
      const values = variableValues.get(guidKey(alias.guid));
      const mode = modeOverride ?? modeOf(node);
      const resolved =
        (mode ? values?.get(mode) : undefined) ??
        values?.values().next().value;
      if (resolved) return { ...resolved, a: resolved.a * opacity };
    }
    const literal = rgbOf(paint.color);
    return literal ? { ...literal, a: literal.a * opacity } : null;
  };
  for (const node of nodes) {
    const parent = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (node.type !== "FRAME" || parent?.type !== "CANVAS") continue;
    const theme = /claro/.test(node.name)
      ? "Claro"
      : /escuro/.test(node.name)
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
          `modo ${theme} no frame ${node.name}`,
          `variableModeBySetMap resolve para ${modeName ?? "nenhum modo"}`,
          `frame ${theme.toLowerCase()} com modo de tema errado no .fig: ${node.name} renderiza no tema oposto`,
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
    // The canvas behind the screens is part of the stack: a
    // dark canvas shows through any frame whose fill import
    // fails to paint, turning a light screen black-on-black.
    // The canvas ships neutral light, like Figma's own.
    const canvas = parent?.type === "CANVAS" ? parent : null;
    const canvasColor = canvas ? rgbOf(canvas.raw.backgroundColor) : null;
    if (
      canvas &&
      canvas.raw.backgroundEnabled !== false &&
      canvasColor &&
      luminance(canvasColor) < 0.5
    )
      addAggregated(
        `themeBackground|canvas|${canvas.name}`,
        layoutFinding(
          canvas,
          "fig.themeBackground",
          "canvas neutro claro atrás das telas",
          `canvas ${canvas.name} com fundo rgb(${Math.round(canvasColor.r * 255)},${Math.round(canvasColor.g * 255)},${Math.round(canvasColor.b * 255)})`,
          `canvas escuro no .fig: ${canvas.name} vaza por trás de frame claro e apaga o título`,
        ),
        node.name,
      );
    for (const layer of backgroundStack) {
      const paints = Array.isArray(layer.raw.fillPaints)
        ? layer.raw.fillPaints.filter(isObj)
        : [];
      const paint = paints.find(
        (candidate) => candidate.type === "SOLID" && candidate.visible !== false,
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
          `fundo literal ${theme.toLowerCase()} sem colorVar em ${layer.name} de ${node.name}`,
          !paint
            ? `${layer.name} sem fill sólido visível`
            : bound
              ? `${layer.name} com fill ligado a variável (colorVar), literal rgb(${Math.round((literal?.r ?? 0) * 255)},${Math.round((literal?.g ?? 0) * 255)},${Math.round((literal?.b ?? 0) * 255)})`
              : `${layer.name} com fundo literal rgb(${Math.round((literal?.r ?? 0) * 255)},${Math.round((literal?.g ?? 0) * 255)},${Math.round((literal?.b ?? 0) * 255)})`,
          `frame ${theme.toLowerCase()} com fundo divergente do tema no .fig: ${layer.name} em ${node.name} pode renderizar no tema oposto no Figma real`,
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
    if (!screen || !/claro|escuro/.test(screen.name)) continue;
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
        "texto visível sobre o fundo resolvido pelo modo de tema",
        `contraste ${ratio.toFixed(2)} em ${frameOf(node)?.name ?? "?"} ("${node.text.trim().slice(0, 60)}")`,
        `texto invisível por modo de tema no .fig: ${node.name} some sobre o fundo em ${frameOf(node)?.name ?? "?"}`,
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
    screen && /claro/.test(screen.name)
      ? "Claro"
      : screen && /escuro/.test(screen.name)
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
          `modo explícito ${theme} no próprio nó dentro de ${screen.name}`,
          ownName
            ? `nó ${node.name} com modo próprio ${ownName}`
            : `nó ${node.name} sem modo próprio (só herança do frame)`,
          `nó sem âncora de modo ${theme.toLowerCase()} no .fig: ${node.name} em ${screen.name} renderiza no tema oposto no Figma real`,
        ),
        screen.name,
      );
    }
  // Instance content contrast: symbol text is judged under each
  // instance's mode in every themed screen (header/footer in a
  // dark frame must not stay light-theme), with the background
  // composited from symbol ancestors, then instance ancestors.
  for (const instance of nodes) {
    if (instance.type !== "INSTANCE" || !effectivelyVisible(instance))
      continue;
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
          "texto de instância visível sobre o fundo resolvido pelo modo da instância",
          `contraste ${ratio.toFixed(2)} em ${screen?.name ?? "?"} via instância ${instance.name} ("${node.text.trim().slice(0, 60)}")`,
          `texto invisível por modo de tema no .fig: ${node.name} da instância ${instance.name} some sobre o fundo em ${screen?.name ?? "?"}`,
        ),
        screen?.name,
      );
    }
  }

  // Horizontal frame leak: visible content crossing the screen
  // frame's right/left edge is cut by the frame clip in Figma
  // (mobile sections wider than 420). Scroll/clip regions
  // (carousel track, table wrap, tabs) clip by design and are
  // exempt through their clipping ancestor. No bleed allowance:
  // a control 7px past the edge (carousel arrow at 420px) is
  // visibly cut in real Figma; the emitter clamps it inside.
  // WIDTH_AND_HEIGHT text is measured by estimated glyph width,
  // since Figma expands the box to the real glyphs on import.
  const frameLeakReported = new Set<string>();
  for (const node of byDepth) {
    if (
      !effectivelyVisible(node) ||
      !node.width ||
      node.name === "::before" ||
      node.name === "::after" ||
      /aberta|aberto|dropdown|popover|tooltip|labs-menu/.test(node.name) ||
      ancestorsOf(node).some((ancestor) =>
        /aberta|aberto|dropdown|popover|tooltip|labs-menu/.test(ancestor.name),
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
    if (overRight <= 2 && overLeft <= 2) continue;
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
        `rodapé termina em ${Math.round(bottom)}px, ${Math.round(bottom - frame.height)}px abaixo do fundo do frame`,
        `rodapé truncado pelo fundo do frame no .fig: ${node.name} em ${frame.name}`,
      ),
      frame.name,
    );
  }

  // Empty frame: a visible screen frame with no visible text,
  // image or instance content renders as a black/empty frame
  // (hidden layer in the pure mobile frame). Instances count
  // through their symbol's content.
  const symbolsByGuid = new Map(
    nodes.filter((node) => node.type === "SYMBOL").map((node) => [node.guid, node]),
  );
  const symbolsByName = new Map(
    nodes.filter((node) => node.type === "SYMBOL").map((node) => [node.name, node]),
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
        "frame de tela com texto/conteúdo visível",
        `frame ${node.name} (${Math.round(node.width)}×${Math.round(node.height)}px) sem nenhum texto/imagem/instância visível`,
        `frame vazio no .fig: ${node.name} renderiza preto/vazio (camada de conteúdo escondida)`,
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
        "todo nó do .fig casado com o grafo/gabarito (fig-node-map.json)",
      obtained:
        `${Object.keys(map).length} casados, ${unmatchedFig.length} nó(s) do .fig sem par, ` +
        `${unmatchedExpected.length} nó(s) esperado(s) ausente(s)`,
      message:
        "casamento estrutural .fig × grafo incompleto: " +
        [
          ...unmatchedFig
            .slice(0, 5)
            .map((u) => `.fig ${u.type} "${u.name}" (${u.guid})`),
          ...unmatchedExpected
            .slice(0, 5)
            .map((u) => `esperado "${u.name}" (${u.id})`),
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
