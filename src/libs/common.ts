// Shared typed helpers for lib handlers: attribute parsing and
// text collection over the captured tree. No raw bags: JSON state
// written by capture is parsed field by field.

import type { CaptureNode } from "../core/model.js";

export function attr(node: CaptureNode, name: string): string | null {
  return node.attributes?.[name] ?? null;
}

export function intAttr(node: CaptureNode, name: string): number | null {
  const raw = attr(node, name);
  if (raw === null) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isNaN(value) ? null : value;
}

export function floatAttr(node: CaptureNode, name: string): number | null {
  const raw = attr(node, name);
  if (raw === null) return null;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : null;
}

/** Retangulo "x,y,width,height" gravado pela captura; invalido = null. */
export function rectAttr(
  node: CaptureNode,
  name: string,
): { x: number; y: number; width: number; height: number } | null {
  const raw = attr(node, name);
  if (raw === null) return null;
  const parts = raw.split(",").map((part) => Number.parseFloat(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part)))
    return null;
  const [x, y, width, height] = parts as [number, number, number, number];
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

export function titleOf(node: CaptureNode): string | null {
  return attr(node, "aria-label") ?? attr(node, "data-briefingjs-lib-title");
}

/** All visible text under a node, depth-first, space-joined. */
export function collectText(node: CaptureNode): string {
  const parts: string[] = [];
  const walk = (current: CaptureNode): void => {
    if (current.text?.trim()) parts.push(current.text.trim());
    for (const child of current.children) walk(child);
  };
  walk(node);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function findAll(
  node: CaptureNode,
  predicate: (candidate: CaptureNode) => boolean,
): CaptureNode[] {
  const found: CaptureNode[] = [];
  const walk = (current: CaptureNode): void => {
    if (predicate(current)) found.push(current);
    for (const child of current.children) walk(child);
  };
  walk(node);
  return found;
}

/** Frame wrapper every lib emit shares: marks the node as emitted. */
export function libFrame(
  node: CaptureNode,
  kind: string,
  extraClasses: string[],
  children: CaptureNode[],
  extraAttributes: Record<string, string> = {},
): CaptureNode {
  const { text: _collapsedText, image: _frameImage, ...rest } = node;
  // Bitmap duplicado: filho <img> com a mesma imagem + image no
  // frame pintava o desenho duas vezes desalinhado (cobrinha,
  // gráfico fantasma). Com filho img, o frame não carrega image;
  // sem filho img, o raster do frame é o desenho (gráfico/grafo).
  const childHasImage = children.some((child) => child.image);
  return {
    ...rest,
    ...(childHasImage ? {} : { image: _frameImage }),
    classes: [...node.classes, "lib-frame", `lib-${kind}`, ...extraClasses],
    styles: { ...node.styles, overflow: "hidden" },
    attributes: {
      ...node.attributes,
      "data-briefingjs-lib": kind,
      ...extraAttributes,
    },
    children,
  };
}

export function textNode(
  tag: string,
  className: string,
  text: string,
  styles: Record<string, string> = {},
): CaptureNode {
  return { tag, classes: [className], styles, text, children: [] };
}

// Category extract/emit helpers for the full planned inventory:
// each lib file declares its detect prefixes and kind; the state
// shape per category lives in src/vtypes/libs.ts.

import type {
  AnimationLibStateBase,
  Canvas3dLibStateBase,
  ChartDatum,
  ChartLibStateBase,
  ComponentLibStateBase,
  DataLibStateBase,
  DesignLibStateBase,
  DragLibStateBase,
  EditorLibStateBase,
  FormLibStateBase,
  I18nLibStateBase,
  IconLibStateBase,
  MapLibStateBase,
  StoreLibStateBase,
  StyleLibStateBase,
  UtilLibStateBase,
} from "../vtypes/libs.js";

export function detectedAs(node: CaptureNode, kind: string): boolean {
  return attr(node, "data-briefingjs-reconhecido") === kind;
}
export function hasClassPrefix(
  node: CaptureNode,
  prefixes: readonly string[],
): boolean {
  // Boundary required: "rive" must not steal "river", "slate"
  // must not steal the Tailwind color "slate-gray" (exact or
  // slate-editor only, declared by the handler), "d3" must not
  // steal "d3x". Continuation allowed: - _ or an uppercase/digit
  // camel hump (MuiButton, BaseUI, maplibregl is declared whole).
  return node.classes.some((name) =>
    prefixes.some((prefix) => {
      if (name === prefix) return true;
      if (!name.startsWith(prefix)) return false;
      if (prefix.endsWith("-") || prefix.endsWith("_")) return true;
      const next = name.charAt(prefix.length);
      return next === "-" || next === "_" || /[A-Z0-9]/.test(next);
    }),
  );
}
function listAttr(node: CaptureNode, name: string): string[] {
  return (attr(node, name) ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
export function componentLibState(node: CaptureNode): ComponentLibStateBase {
  return {
    component:
      attr(node, "data-briefingjs-lib-component") ??
      node.classes[0] ??
      node.tag,
    label: titleOf(node),
    expanded:
      attr(node, "aria-expanded") === null
        ? attr(node, "data-state") === null
          ? null
          : attr(node, "data-state") === "open"
        : attr(node, "aria-expanded") === "true",
    text: collectText(node),
  };
}
export function iconLibState(
  node: CaptureNode,
  kind: string,
): IconLibStateBase {
  return {
    icon:
      attr(node, "data-icon") ??
      attr(node, "data-briefingjs-lib-icon") ??
      node.classes.find((name) => name.includes("-")) ??
      kind,
    label: titleOf(node),
  };
}
export function animationLibState(node: CaptureNode): AnimationLibStateBase {
  return {
    label: titleOf(node),
    progress: floatAttr(node, "data-briefingjs-lib-progress"),
    durationSeconds: floatAttr(node, "data-briefingjs-lib-duration"),
    text: collectText(node),
  };
}
export function editorLibState(node: CaptureNode): EditorLibStateBase {
  return {
    title: titleOf(node),
    language: attr(node, "data-briefingjs-lib-language"),
    text: node.text ?? collectText(node),
  };
}
export function chartLibState(node: CaptureNode): ChartLibStateBase {
  const raw = attr(node, "data-briefingjs-lib-series");
  let series: ChartDatum[] = [];
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed))
        series = parsed.filter(
          (d): d is ChartDatum =>
            typeof d === "object" &&
            d !== null &&
            typeof Reflect.get(d, "label") === "string" &&
            typeof Reflect.get(d, "value") === "number",
        );
    } catch {
      series = [];
    }
  }
  return {
    title: titleOf(node),
    series,
    maxValue: series.reduce((max, d) => Math.max(max, d.value), 0),
  };
}
export function mapLibState(node: CaptureNode): MapLibStateBase {
  return {
    center: attr(node, "data-briefingjs-lib-center"),
    zoom: floatAttr(node, "data-briefingjs-lib-zoom"),
    markers: listAttr(node, "data-briefingjs-lib-markers"),
    text: collectText(node),
  };
}
export function canvas3dLibState(node: CaptureNode): Canvas3dLibStateBase {
  return {
    label: titleOf(node),
    objects: listAttr(node, "data-briefingjs-lib-objects"),
    text: collectText(node),
  };
}
export function dragLibState(node: CaptureNode): DragLibStateBase {
  return {
    activeId: attr(node, "data-briefingjs-lib-active-id"),
    items: listAttr(node, "data-briefingjs-lib-items"),
    text: collectText(node),
  };
}
export function styleLibState(node: CaptureNode): StyleLibStateBase {
  const utilities = listAttr(node, "data-briefingjs-lib-utilities");
  const classes = utilities.length ? utilities : node.classes;
  return {
    utilities: classes,
    variants: [
      ...new Set(
        classes
          .filter((name) => name.includes(":"))
          .map((name) => name.split(":")[0] ?? "")
          .filter(Boolean),
      ),
    ],
    text: collectText(node),
  };
}
export function storeLibState(node: CaptureNode): StoreLibStateBase {
  return {
    store: attr(node, "data-briefingjs-lib-store"),
    keys: listAttr(node, "data-briefingjs-lib-keys"),
    text: collectText(node),
  };
}
export function dataLibState(node: CaptureNode): DataLibStateBase {
  return {
    status:
      attr(node, "data-briefingjs-lib-status") ?? attr(node, "data-state"),
    columns: listAttr(node, "data-briefingjs-lib-columns"),
    rowCount: intAttr(node, "data-briefingjs-lib-row-count"),
    text: collectText(node),
  };
}
export function formLibState(node: CaptureNode): FormLibStateBase {
  return {
    fields: listAttr(node, "data-briefingjs-lib-fields"),
    errors: listAttr(node, "data-briefingjs-lib-errors"),
    text: collectText(node),
  };
}
export function i18nLibState(node: CaptureNode): I18nLibStateBase {
  return {
    locale: attr(node, "lang") ?? attr(node, "data-briefingjs-lib-locale"),
    keys: listAttr(node, "data-briefingjs-lib-keys"),
    text: collectText(node),
  };
}
export function utilLibState(node: CaptureNode): UtilLibStateBase {
  return {
    detail: attr(node, "data-briefingjs-lib-detail"),
    text: collectText(node),
  };
}
export function designLibState(node: CaptureNode): DesignLibStateBase {
  return {
    source: attr(node, "data-briefingjs-lib-source"),
    tokens: listAttr(node, "data-briefingjs-lib-tokens"),
    text: collectText(node),
  };
}

/**
 * Emit shared by category handlers. Structured DOM (captured
 * children) ships as captured — hierarchy and geometry faithful,
 * only the lib frame marks it. Flattening it into synthetic
 * meta/text paragraphs loses structure and rects, and the
 * decoded-.fig comparator rightly fails it (markdown/radix, CI
 * #13). Synthetic meta + selectable text is only for collapsed
 * nodes, where capture kept no children.
 */
export function categoryFrame(
  node: CaptureNode,
  kind: string,
  meta: readonly (string | null)[],
  text: string,
): CaptureNode {
  if (node.children.length) return libFrame(node, kind, [], node.children);
  const line = meta.filter((part): part is string => Boolean(part)).join(" · ");
  return libFrame(
    node,
    kind,
    [],
    [
      ...(line
        ? [textNode("p", `lib-${kind}-meta`, line, { "font-size": "12px" })]
        : []),
      ...(text
        ? [textNode("p", `lib-${kind}-text`, text, { "font-size": "12px" })]
        : []),
    ],
  );
}
