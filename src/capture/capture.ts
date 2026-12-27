// Captura sem navegador: busca a rota, parseia o HTML, aplica a
// cascata (core/css.ts) sobre o CSS da página + o CSS do fonte e
// devolve a árvore de nós do modelo. Também concentra a coleta de
// imagens (bytes para o paint IMAGE do .fig), reusada pela captura
// renderizada (browser.ts).

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  type CssRule,
  computeStyles,
  elementVariables,
  extractTheme,
  matchesSelector,
  parseCss,
  type SimpleElement,
  type Viewport,
} from "../core/css.js";
import type {
  CaptureAnalysis,
  CaptureNode,
  StyleMap,
  ThemeTokens,
} from "../core/model.js";
import { findElement, type HtmlElement, parseHtml, textOf } from "./html.js";
import { flattenStyles, type StyleKind, styleKindOf } from "./preprocess.js";

export interface RouteCapture {
  titulo: string;
  raiz: CaptureNode;
  theme: ThemeTokens;
  analise?: CaptureAnalysis;
}

const SKIPPED_TAGS = new Set([
  "script",
  "style",
  "link",
  "meta",
  "noscript",
  "head",
  "title",
]);

// Atributos que descrevem o nó no Figma/prova além de data-*.
const USEFUL_ATTRIBUTES = new Set([
  "src",
  "href",
  "alt",
  "placeholder",
  "type",
  "value",
  "name",
  "role",
  "aria-label",
  "aria-selected",
  "aria-pressed",
  "title",
  "viewBox",
  "viewbox",
  "fill-rule",
  "stroke-linecap",
  "stroke-linejoin",
  "d",
  "cx",
  "cy",
  "r",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "width",
  "height",
  "rows",
  "cols",
  "for",
  "open",
  "checked",
  "selected",
  "disabled",
  "hidden",
]);

function parseInlineStyles(attribute: string | undefined): StyleMap {
  const styles: StyleMap = {};
  if (!attribute) return styles;
  // ";" dentro de url(data:...) ou string não separa declaração.
  const parts: string[] = [];
  let current = "";
  let parens = 0;
  let quote: string | null = null;
  for (const char of attribute) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") parens++;
    else if (char === ")") parens--;
    if (char === ";" && parens === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current);
  for (const part of parts) {
    const colon = part.indexOf(":");
    if (colon === -1) continue;
    const rawName = part.slice(0, colon).trim();
    styles[rawName.startsWith("--") ? rawName : rawName.toLowerCase()] = part
      .slice(colon + 1)
      .trim();
  }
  return styles;
}

// Árvore simples completa (ancestrais, irmãos, posição) para a
// cascata casar seletor de verdade, não só tag.classe.
function toSimpleElement(
  element: HtmlElement,
  cache: Map<HtmlElement, SimpleElement>,
): SimpleElement {
  const cached = cache.get(element);
  if (cached) return cached;
  const simple: SimpleElement = {
    tag: element.tag,
    classes: (element.attributes.class ?? "").split(/\s+/).filter(Boolean),
    attributes: element.attributes,
    ...(element.attributes.id ? { id: element.attributes.id } : {}),
    empty:
      element.children.length === 0 ||
      element.children.every(
        (child) => typeof child === "string" && child.trim() === "",
      ),
  };
  cache.set(element, simple);
  if (element.parent && element.parent.tag !== "#document") {
    simple.parent = toSimpleElement(element.parent, cache);
    const siblings = element.parent.children.filter(
      (child): child is HtmlElement => typeof child !== "string",
    );
    const index = siblings.indexOf(element);
    simple.index = index;
    simple.siblingCount = siblings.length;
    const sameTag = siblings.filter((sibling) => sibling.tag === element.tag);
    simple.typeIndex = sameTag.indexOf(element);
    simple.typeCount = sameTag.length;
    const previous = siblings[index - 1];
    if (previous) simple.previous = toSimpleElement(previous, cache);
  }
  simple.children = element.children
    .filter((child): child is HtmlElement => typeof child !== "string")
    .map((child) => toSimpleElement(child, cache));
  return simple;
}

interface CaptureContext {
  rules: CssRule[];
  themeVars: Record<string, string>;
  viewport: Viewport;
  cache: Map<HtmlElement, SimpleElement>;
}

function pseudoNode(
  element: HtmlElement,
  simple: SimpleElement,
  which: "before" | "after",
  context: CaptureContext,
  vars: Record<string, string>,
  elementStyles: StyleMap,
): CaptureNode | null {
  const styles = computeStyles(
    simple,
    context.rules,
    vars,
    {},
    elementStyles,
    { viewport: context.viewport, parentVars: vars },
    which,
  );
  const content = styles.content;
  delete styles.content;
  if (content === "none" || content === "normal") return null;
  // Só nasce se alguma regra ::before/::after casa com ESTE
  // elemento — senão todo nó ganharia pseudo vazio herdado.
  const hasRule = context.rules.some((rule) => {
    const match = rule.selector.match(new RegExp(`::?${which}\\s*$`, "i"));
    if (!match) return false;
    const base = rule.selector.slice(0, match.index).trim() || "*";
    return matchesSelector(base, simple);
  });
  if (!hasRule) return null;
  const own = Object.entries(styles).filter(
    ([property, value]) => elementStyles[property] !== value,
  );
  if (own.length === 0 && !content) return null;

  const node: CaptureNode = {
    tag: `::${which}`,
    classes: [],
    estilos: styles,
    filhos: [],
    atributos: { "data-pseudo": which },
  };
  // content: "texto" | attr(data-x) | counter(...) (contador não
  // resolve sem render; fica o marcador para auditoria).
  const quoted = content?.match(/^"([^"]*)"$|^'([^']*)'$/);
  const attr = content?.match(/^attr\(\s*([\w-]+)\s*\)$/);
  if (quoted) {
    const text = quoted[1] ?? quoted[2] ?? "";
    if (text) node.texto = text;
  } else if (attr?.[1]) {
    const text = element.attributes[attr[1]];
    if (text) node.texto = text;
  } else if (content && content !== '""' && content !== "''") {
    node.texto = content;
  }
  if (styles.display === "none") node.oculto = true;
  return node;
}

const TEXT_INHERITED = [
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "white-space",
];

function convertElement(
  element: HtmlElement,
  context: CaptureContext,
  parentStyles: StyleMap,
  parentVars: Record<string, string>,
): CaptureNode | null {
  if (SKIPPED_TAGS.has(element.tag)) return null;
  const simple = toSimpleElement(element, context.cache);
  const inline = parseInlineStyles(element.attributes.style);
  const vars = elementVariables(
    simple,
    context.rules,
    context.themeVars,
    inline,
    {
      viewport: context.viewport,
      parentVars,
    },
  );
  const styles = computeStyles(
    simple,
    context.rules,
    vars,
    inline,
    parentStyles,
    {
      viewport: context.viewport,
      parentVars: vars,
    },
  );
  // Atributos de apresentação SVG e dimensão viram estilo quando o
  // CSS não declarou (fill/stroke/width/height no atributo).
  for (const name of ["fill", "stroke", "stroke-width", "opacity"]) {
    const value = element.attributes[name];
    if (value && !styles[name]) styles[name] = value;
  }
  for (const name of ["width", "height"] as const) {
    const value = element.attributes[name];
    if (value && /^\d+(\.\d+)?$/.test(value) && !styles[name]) {
      styles[name] = `${value}px`;
    }
  }

  const directText = element.children
    .filter((child): child is string => typeof child === "string")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const hasElementChild = element.children.some(
    (child) => typeof child !== "string",
  );
  const children: CaptureNode[] = [];
  const before = pseudoNode(element, simple, "before", context, vars, styles);
  if (before) children.push(before);
  for (const child of element.children) {
    if (typeof child === "string") {
      // Texto misto na posição real (ícone antes do texto no
      // eyebrow/badge): vira span filho, não texto solto no pai.
      const text = child.replace(/\s+/g, " ").trim();
      if (text && hasElementChild) {
        const inherited: StyleMap = {};
        for (const property of TEXT_INHERITED) {
          const value = styles[property];
          if (value) inherited[property] = value;
        }
        children.push({
          tag: "span",
          classes: [],
          estilos: { ...inherited, display: "inline" },
          texto: text,
          filhos: [],
        });
      }
      continue;
    }
    const converted = convertElement(child, context, styles, vars);
    if (converted) children.push(converted);
  }
  const after = pseudoNode(element, simple, "after", context, vars, styles);
  if (after) children.push(after);

  const node: CaptureNode = {
    tag: element.tag,
    classes: simple.classes,
    estilos: styles,
    filhos: children,
  };
  if (element.attributes.id) node.id = element.attributes.id;
  if (
    styles.display === "none" ||
    "hidden" in element.attributes ||
    // Semântica do navegador: dialog fechado, template e input
    // hidden não aparecem; details fechado esconde tudo menos o
    // summary.
    (element.tag === "dialog" && !("open" in element.attributes)) ||
    element.tag === "template" ||
    (element.tag === "input" && element.attributes.type === "hidden") ||
    (element.parent?.tag === "details" &&
      !("open" in element.parent.attributes) &&
      element.tag !== "summary")
  ) {
    node.oculto = true;
  }
  const attributes: Record<string, string> = {};
  for (const [name, value] of Object.entries(element.attributes)) {
    if (name.startsWith("data-") || USEFUL_ATTRIBUTES.has(name)) {
      attributes[name] = value;
    }
  }
  if (Object.keys(attributes).length) node.atributos = attributes;
  if (directText && !hasElementChild) node.texto = directText;
  if (element.tag === "img") {
    node.texto = element.attributes.alt || element.attributes.src || "";
    if (!node.texto) delete node.texto;
  }
  if (element.tag === "input") {
    const value = element.attributes.value || element.attributes.placeholder;
    if (value) node.texto = value;
  }
  if (element.tag === "br") node.texto = "\n";
  return node;
}

// CSS do código-fonte: tokens e classes customizadas que o dev
// server injeta via JS (Vite) e não aparecem no HTML servido.
// Less/SCSS do fonte também entram, já achatados.
export function cssFromSource(folder: string): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const readStyleFile = (path: string, depth: number) => {
    const absolute = resolve(path);
    if (depth > 5 || seen.has(absolute) || !existsSync(absolute)) return;
    seen.add(absolute);
    const kind: StyleKind = absolute.endsWith(".less")
      ? "less"
      : absolute.endsWith(".scss") || absolute.endsWith(".sass")
        ? "scss"
        : "css";
    let text = flattenStyles(readFileSync(absolute, "utf8"), kind);
    // @import relativo do fonte resolve no disco, no lugar dele.
    text = text.replace(
      /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?[^;]*;/g,
      (whole, target: string) => {
        if (/^(https?:)?\/\//.test(target)) return whole;
        const base = join(dirname(absolute), target);
        for (const candidate of [
          base,
          `${base}.css`,
          `${base}.less`,
          `${base}.scss`,
          join(base, "index.css"),
        ]) {
          if (existsSync(candidate) && statSync(candidate).isFile()) {
            const before = parts.length;
            readStyleFile(candidate, depth + 1);
            return parts.splice(before).join("\n");
          }
        }
        return "";
      },
    );
    parts.push(text);
  };
  const walkFolder = (current: string, depth: number) => {
    if (depth > 4 || !existsSync(current)) return;
    for (const name of readdirSync(current)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const path = join(current, name);
      if (statSync(path).isDirectory()) walkFolder(path, depth + 1);
      else if (/\.(css|less|scss|sass)$/.test(name)) readStyleFile(path, 0);
    }
  };
  walkFolder(join(folder, "src"), 0);
  walkFolder(join(folder, "app"), 0);
  walkFolder(join(folder, "styles"), 0);
  return parts.join("\n");
}

// Expande @import de folha servida (relativo resolve contra a URL
// da folha; externo inacessível fica de fora, sem quebrar).
async function expandImports(
  css: string,
  baseUrl: string,
  depth = 0,
): Promise<string> {
  if (depth > 5 || !css.includes("@import")) return css;
  const pattern = /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?\s*([^;]*);/g;
  let output = "";
  let lastIndex = 0;
  for (const match of css.matchAll(pattern)) {
    output += css.slice(lastIndex, match.index);
    lastIndex = match.index + match[0].length;
    const target = match[1] ?? "";
    const media = (match[2] ?? "").trim();
    try {
      const url = new URL(target, baseUrl);
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) continue;
      const kind = styleKindOf("stylesheet", url.pathname) ?? "css";
      const inner = await expandImports(
        flattenStyles(await response.text(), kind),
        url.href,
        depth + 1,
      );
      output += media ? `@media ${media} { ${inner} }` : inner;
    } catch {
      // Import inacessível: segue sem ele.
    }
  }
  output += css.slice(lastIndex);
  return output;
}

// Limite por imagem para o bundle não explodir.
const IMAGE_LIMIT = 2 * 1024 * 1024;

// WebP/AVIF o Figma não aceita como paint IMAGE — e é justamente o
// formato dos cards de foto. Converte para PNG com o ffmpeg da
// máquina, integração opcional detectada em runtime: sem ffmpeg, a
// imagem fica só no src, como antes. BRIEFING_FFMPEG aponta outro
// binário (ou "nenhum" para desligar).
export function convertToPng(bytes: Uint8Array): Uint8Array | null {
  const binary = process.env.BRIEFING_FFMPEG ?? "ffmpeg";
  if (binary === "nenhum") return null;
  try {
    const result = spawnSync(
      binary,
      [
        "-v",
        "error",
        "-i",
        "pipe:0",
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "pipe:1",
      ],
      {
        input: Buffer.from(bytes),
        maxBuffer: IMAGE_LIMIT,
        timeout: 15000,
      },
    );
    if (result.status !== 0 || !result.stdout?.length) return null;
    const png = new Uint8Array(result.stdout);
    // Assinatura PNG: conversão que não gerou PNG não entra.
    const signature = [0x89, 0x50, 0x4e, 0x47];
    return signature.every((byte, index) => png[index] === byte) ? png : null;
  } catch {
    return null;
  }
}

type ImageKind = "png" | "jpeg" | "gif" | "svg";

function imageDimensions(
  bytes: Uint8Array,
  kind: ImageKind,
): { largura?: number; altura?: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === "png" && bytes.length > 24) {
    return { largura: view.getUint32(16), altura: view.getUint32(20) };
  }
  if (kind === "gif" && bytes.length > 10) {
    return {
      largura: view.getUint16(6, true),
      altura: view.getUint16(8, true),
    };
  }
  if (kind === "jpeg") {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1] ?? 0;
      const segmentSize = view.getUint16(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4) {
        return {
          altura: view.getUint16(offset + 5),
          largura: view.getUint16(offset + 7),
        };
      }
      offset += 2 + segmentSize;
    }
  }
  if (kind === "svg") {
    const text = new TextDecoder().decode(bytes.slice(0, 4096));
    const viewBox = text
      .match(/viewBox\s*=\s*"([\d.\s-]+)"/)?.[1]
      ?.trim()
      .split(/\s+/)
      .map(Number);
    if (viewBox?.length === 4 && viewBox[2] && viewBox[3]) {
      return { largura: viewBox[2], altura: viewBox[3] };
    }
    const width = text.match(/\bwidth\s*=\s*"([\d.]+)/)?.[1];
    const height = text.match(/\bheight\s*=\s*"([\d.]+)/)?.[1];
    return {
      ...(width ? { largura: Number(width) } : {}),
      ...(height ? { altura: Number(height) } : {}),
    };
  }
  return {};
}

/**
 * Rasterizer for formats Figma rejects as IMAGE paint (SVG, WebP,
 * AVIF): the capture page draws the image to a canvas and returns
 * PNG bytes. Without it, ffmpeg is the fallback; with neither,
 * the image stays src-only and the comparator fails the paint.
 */
export type ImageRasterizer = (input: {
  src: string;
  bytes: Uint8Array;
  contentType: string;
}) => Promise<Uint8Array | null>;

type CapturedImage = NonNullable<CaptureNode["imagem"]>;

function imageKindOf(contentType: string, src: string): ImageKind | null {
  if (contentType.includes("png")) return "png";
  if (contentType.includes("jpeg") || contentType.includes("jpg"))
    return "jpeg";
  if (contentType.includes("gif")) return "gif";
  if (contentType.includes("svg")) return "svg";
  if (/\.png($|\?)/i.test(src)) return "png";
  if (/\.jpe?g($|\?)/i.test(src)) return "jpeg";
  if (/\.gif($|\?)/i.test(src)) return "gif";
  if (/\.svg($|\?)/i.test(src)) return "svg";
  return null;
}

async function fetchImageBytes(
  src: string,
  routeUrl: URL,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (src.startsWith("data:")) {
    const match = src.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
    if (!match) return null;
    return {
      contentType: match[1] ?? "",
      bytes: match[2]
        ? Uint8Array.from(atob(match[3] ?? ""), (char) => char.charCodeAt(0))
        : new TextEncoder().encode(decodeURIComponent(match[3] ?? "")),
    };
  }
  const response = await fetch(new URL(src, routeUrl), {
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  return {
    contentType: response.headers.get("content-type") ?? "",
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

async function collectImages(
  sources: Set<string>,
  routeUrl: URL,
  rasterizer?: ImageRasterizer,
): Promise<Map<string, CapturedImage>> {
  const images = new Map<string, CapturedImage>();
  for (const src of sources) {
    try {
      const fetched = await fetchImageBytes(src, routeUrl);
      if (!fetched) continue;
      const { bytes, contentType } = fetched;
      if (bytes.length === 0 || bytes.length > IMAGE_LIMIT) continue;
      const kind = imageKindOf(contentType, src);
      // Formato que o Figma não aceita como paint IMAGE (svg cru
      // virava quadrado vazio, webp/avif sumiam): rasteriza para
      // PNG na página da captura, ou via ffmpeg; sem nenhum dos
      // dois, fica só o alt/src e o gate do comparador reprova.
      const needsRaster =
        kind === "svg" ||
        (!kind &&
          (contentType.includes("webp") ||
            contentType.includes("avif") ||
            /\.(webp|avif)($|\?)/i.test(src)));
      if (needsRaster || !kind) {
        const converted =
          (rasterizer ? await rasterizer({ src, bytes, contentType }) : null) ??
          convertToPng(bytes);
        if (!converted) continue;
        images.set(src, {
          src,
          tipo: "png",
          ...imageDimensions(converted, "png"),
          dados: Buffer.from(converted).toString("base64"),
        });
        continue;
      }
      images.set(src, {
        src,
        tipo: kind,
        ...imageDimensions(bytes, kind),
        dados: Buffer.from(bytes).toString("base64"),
      });
    } catch {
      // Imagem inacessível: fica só o alt/src no nó.
    }
  }
  return images;
}

function applyImages(node: CaptureNode, images: Map<string, CapturedImage>) {
  if (node.tag === "img" && node.atributos?.src) {
    const image = images.get(node.atributos.src);
    if (image) node.imagem = image;
  }
  for (const child of node.filhos) applyImages(child, images);
}

// Mesma coleta para a captura renderizada (Playwright/CDP): os img
// vêm com src nos atributos, os bytes buscamos aqui.
export async function applyTreeImages(
  root: CaptureNode,
  routeUrl: URL,
  rasterizer?: ImageRasterizer,
): Promise<void> {
  const sources = new Set<string>();
  const walk = (node: CaptureNode) => {
    if (node.tag === "img" && node.atributos?.src) {
      sources.add(node.atributos.src);
    }
    for (const child of node.filhos) walk(child);
  };
  walk(root);
  applyImages(root, await collectImages(sources, routeUrl, rasterizer));
}

export async function captureViaFetch(
  baseUrl: string,
  route: string,
  sourceCss: string,
  sizes: { largura: number; altura: number }[] = [
    { largura: 1440, altura: 900 },
  ],
): Promise<RouteCapture[]> {
  const routeUrl = new URL(route, baseUrl);
  const response = await fetch(routeUrl, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`rota ${route} respondeu HTTP ${response.status}`);
  }
  const document = parseHtml(await response.text());
  const titulo = textOf(findElement(document, "title") ?? document) || route;

  // CSS: fonte do projeto primeiro, depois o da página (style +
  // link, incluindo stylesheet/less e .scss). O registro de @layer
  // é compartilhado: a ordem de declaração das layers é global no
  // documento, não por folha.
  const layers = new Map<string, number>();
  let rules = parseCss(sourceCss, 0, layers);
  const collectStyles = async (element: HtmlElement): Promise<void> => {
    if (element.tag === "style") {
      const kind = styleKindOf(
        (element.attributes.type ?? "").replace("text/", ""),
        "inline.css",
      );
      const css = await expandImports(
        flattenStyles(
          element.children
            .filter((child): child is string => typeof child === "string")
            .join(""),
          kind ?? "css",
        ),
        routeUrl.href,
      );
      rules = rules.concat(parseCss(css, rules.length, layers));
    }
    if (element.tag === "link" && element.attributes.href) {
      const kind = styleKindOf(
        element.attributes.rel ?? "",
        element.attributes.href,
      );
      if (kind) {
        try {
          const url = new URL(element.attributes.href, routeUrl);
          const cssResponse = await fetch(url, {
            signal: AbortSignal.timeout(10000),
          });
          if (cssResponse.ok) {
            const css = await expandImports(
              flattenStyles(await cssResponse.text(), kind),
              url.href,
            );
            rules = rules.concat(parseCss(css, rules.length, layers));
          }
        } catch {
          // CSS externo inacessível: segue sem ele.
        }
      }
    }
    for (const child of element.children) {
      if (typeof child !== "string") await collectStyles(child);
    }
  };
  await collectStyles(document);

  const imageSources = new Set<string>();
  const collectImageSources = (element: HtmlElement) => {
    if (element.tag === "img" && element.attributes.src) {
      imageSources.add(element.attributes.src);
    }
    for (const child of element.children) {
      if (typeof child !== "string") collectImageSources(child);
    }
  };
  collectImageSources(document);
  const images = await collectImages(imageSources, routeUrl);

  const theme = extractTheme(rules);
  // Análise via fetch é parcial: meta e CSS do fonte, sem peso de
  // recursos (isso só o navegador mede). O relatório diz a origem.
  const meta: Record<string, string> = {};
  const collectMeta = (element: HtmlElement) => {
    if (element.tag === "meta") {
      const key = element.attributes.property ?? element.attributes.name ?? "";
      if (key && element.attributes.content) {
        meta[key] = element.attributes.content;
      }
    }
    for (const child of element.children) {
      if (typeof child !== "string") collectMeta(child);
    }
  };
  collectMeta(document);
  const analise: CaptureAnalysis = {
    meta,
    recursos: [],
    css: {
      folhas: 0,
      regras: rules.length,
      regrasHover: rules.filter((rule) => rule.selector.includes(":hover"))
        .length,
      reduzMovimento: sourceCss.includes("prefers-reduced-motion"),
      breakpoints: [
        ...new Set(
          [...sourceCss.matchAll(/(?:min|max)-width:\s*([\d.]+)px/g)].map(
            (match) => Number(match[1]),
          ),
        ),
      ].sort((a, b) => a - b),
      animacoes: [
        ...new Set(
          [...sourceCss.matchAll(/@keyframes\s+([\w-]+)/g)].map(
            (match) => match[1] ?? "",
          ),
        ),
      ].filter(Boolean),
    },
  };

  const themeVars = { ...theme[theme.padrao ?? "claro"] };
  const body = findElement(document, "body") ?? document;
  // Uma árvore por tamanho: @media de largura muda o layout de
  // verdade entre mobile e widescreen, não é a mesma tela clonada.
  return sizes.map((size) => {
    const context: CaptureContext = {
      rules,
      themeVars,
      viewport: {
        width: size.largura,
        height: size.altura,
        scheme: theme.padrao ?? "claro",
      },
      cache: new Map(),
    };
    const raiz = convertElement(body, context, {}, themeVars) ?? {
      tag: "body",
      classes: [],
      estilos: {},
      filhos: [],
    };
    applyImages(raiz, images);
    return { titulo, raiz, theme, analise };
  });
}
