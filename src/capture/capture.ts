// Captura por HTTP, sem navegador, organizada como um pipeline de
// estágios com estado próprio: carregar a página, reunir as folhas
// de estilo (fonte do projeto + página), coletar as imagens,
// montar a análise parcial e, por fim, converter a árvore uma vez
// para cada tamanho pedido. Cada estágio é uma classe separada —
// disco, rede, imagens e conversão não se misturam — e a coleta de
// imagens também serve à captura renderizada (browser.ts).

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
  title: string;
  root: CaptureNode;
  theme: ThemeTokens;
  analysis?: CaptureAnalysis;
}

/**
 * Rasteriza formatos que o Figma recusa como paint IMAGE (SVG,
 * WebP, AVIF): a página da captura desenha a imagem num canvas e
 * devolve bytes PNG. Sem rasterizer, o ffmpeg é o plano B; sem
 * nenhum dos dois, a imagem fica só no src.
 */
export type ImageRasterizer = (input: {
  src: string;
  bytes: Uint8Array;
  contentType: string;
}) => Promise<Uint8Array | null>;

// ------------------------------------------------------------------
// Utilidades de travessia e texto
// ------------------------------------------------------------------

// Percorre os elementos em ordem de documento com pilha explícita,
// sem recursão: a ordem de visita é a mesma em que aparecem no HTML.
function walkElements(root: HtmlElement): HtmlElement[] {
  const visited: HtmlElement[] = [];
  const pending: HtmlElement[] = [root];
  while (pending.length > 0) {
    const current = pending.pop() as HtmlElement;
    visited.push(current);
    const elementChildren = current.children.filter(
      (child): child is HtmlElement => typeof child !== "string",
    );
    for (let index = elementChildren.length - 1; index >= 0; index--) {
      const child = elementChildren[index];
      if (child) pending.push(child);
    }
  }
  return visited;
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// Scanner do atributo style: ";" só separa declaração fora de
// parênteses e de strings (url(data:...) carrega ";" dentro).
class InlineStyleScanner {
  private quote: string | null = null;
  private depth = 0;
  private buffer = "";
  private readonly declarations: string[] = [];

  constructor(private readonly attribute: string | undefined) {}

  scan(): StyleMap {
    if (!this.attribute) return {};
    for (const char of this.attribute) this.consume(char);
    if (this.buffer.trim()) this.declarations.push(this.buffer);
    const styles: StyleMap = {};
    for (const declaration of this.declarations) {
      const separator = declaration.indexOf(":");
      if (separator === -1) continue;
      const name = declaration.slice(0, separator).trim();
      // Custom property preserva a caixa; o resto normaliza.
      styles[name.startsWith("--") ? name : name.toLowerCase()] = declaration
        .slice(separator + 1)
        .trim();
    }
    return styles;
  }

  private consume(char: string): void {
    if (this.quote !== null) {
      this.buffer += char;
      if (char === this.quote) this.quote = null;
      return;
    }
    if (char === '"' || char === "'") this.quote = char;
    else if (char === "(") this.depth++;
    else if (char === ")") this.depth--;
    if (char === ";" && this.depth === 0) {
      this.declarations.push(this.buffer);
      this.buffer = "";
    } else {
      this.buffer += char;
    }
  }
}

// ------------------------------------------------------------------
// Estágio 1 — CSS do código-fonte, lido do disco
// ------------------------------------------------------------------

// Tokens e classes customizadas que o dev server injeta via JS
// (Vite) não aparecem no HTML servido; vêm dos arquivos do projeto.
// Cada arquivo devolve seu texto já com os @import relativos
// expandidos no lugar, e um registro de visitados impede ciclo e
// duplicação entre import e varredura de pasta.
class DiskStylesheetLoader {
  private readonly visited = new Set<string>();

  constructor(private readonly projectFolder: string) {}

  load(): string {
    const chunks: string[] = [];
    for (const rootName of ["src", "app", "styles"]) {
      this.scanFolder(join(this.projectFolder, rootName), 0, chunks);
    }
    return chunks.join("\n");
  }

  private scanFolder(folder: string, depth: number, chunks: string[]): void {
    if (depth > 4 || !existsSync(folder)) return;
    for (const entry of readdirSync(folder)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const path = join(folder, entry);
      if (statSync(path).isDirectory()) {
        this.scanFolder(path, depth + 1, chunks);
      } else if (/\.(css|less|scss|sass)$/.test(entry)) {
        const text = this.readFile(path, 0);
        if (text !== null) chunks.push(text);
      }
    }
  }

  private readFile(path: string, depth: number): string | null {
    const absolute = resolve(path);
    if (depth > 5 || this.visited.has(absolute) || !existsSync(absolute)) {
      return null;
    }
    this.visited.add(absolute);
    const kind: StyleKind = absolute.endsWith(".less")
      ? "less"
      : absolute.endsWith(".scss") || absolute.endsWith(".sass")
        ? "scss"
        : "css";
    const flattened = flattenStyles(readFileSync(absolute, "utf8"), kind);
    return flattened.replace(
      /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?[^;]*;/g,
      (whole, target: string) =>
        this.inlineImport(whole, target, absolute, depth),
    );
  }

  private inlineImport(
    whole: string,
    target: string,
    fromFile: string,
    depth: number,
  ): string {
    // Import externo fica como está para a etapa seguinte resolver.
    if (/^(https?:)?\/\//.test(target)) return whole;
    const base = join(dirname(fromFile), target);
    const candidates = [
      base,
      `${base}.css`,
      `${base}.less`,
      `${base}.scss`,
      join(base, "index.css"),
    ];
    const found = candidates.find(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    );
    return found ? (this.readFile(found, depth + 1) ?? "") : "";
  }
}

export function cssFromSource(folder: string): string {
  return new DiskStylesheetLoader(folder).load();
}

// ------------------------------------------------------------------
// Estágio 2 — folhas servidas junto da página
// ------------------------------------------------------------------

type SheetReference =
  | { origin: "inline"; kind: StyleKind; text: string }
  | { origin: "linked"; kind: StyleKind; href: string };

// Reúne style/link em ordem de documento e parseia tudo sobre um
// único registro de @layer: a ordem de declaração das layers é
// global no documento, não por folha. O CSS do fonte entra antes,
// então as regras da página vencem em empate de ordem.
class PageStylesheetCollector {
  private readonly layers = new Map<string, number>();
  private rules: CssRule[];

  constructor(
    private readonly routeUrl: URL,
    sourceCss: string,
  ) {
    this.rules = parseCss(sourceCss, 0, this.layers);
  }

  async collect(document: HtmlElement): Promise<CssRule[]> {
    for (const sheet of this.referencesIn(document)) {
      const css = await this.loadSheet(sheet);
      if (css !== null) {
        this.rules = this.rules.concat(
          parseCss(css, this.rules.length, this.layers),
        );
      }
    }
    return this.rules;
  }

  private referencesIn(document: HtmlElement): SheetReference[] {
    const references: SheetReference[] = [];
    for (const element of walkElements(document)) {
      if (element.tag === "style") {
        const declared = (element.attributes.type ?? "").replace("text/", "");
        references.push({
          origin: "inline",
          kind: styleKindOf(declared, "inline.css") ?? "css",
          text: element.children
            .filter((child): child is string => typeof child === "string")
            .join(""),
        });
      } else if (element.tag === "link" && element.attributes.href) {
        const kind = styleKindOf(
          element.attributes.rel ?? "",
          element.attributes.href,
        );
        if (kind) {
          references.push({
            origin: "linked",
            kind,
            href: element.attributes.href,
          });
        }
      }
    }
    return references;
  }

  private async loadSheet(sheet: SheetReference): Promise<string | null> {
    if (sheet.origin === "inline") {
      return this.expandImports(
        flattenStyles(sheet.text, sheet.kind),
        this.routeUrl.href,
        0,
      );
    }
    try {
      const url = new URL(sheet.href, this.routeUrl);
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return null;
      return await this.expandImports(
        flattenStyles(await response.text(), sheet.kind),
        url.href,
        0,
      );
    } catch {
      // Folha externa inacessível: a captura segue sem ela.
      return null;
    }
  }

  // Tokeniza a folha em trechos de texto e @import, resolve cada
  // import contra a URL da folha que o declarou (media vira
  // @media envolvendo o conteúdo) e remonta na ordem original.
  private async expandImports(
    css: string,
    baseUrl: string,
    depth: number,
  ): Promise<string> {
    if (depth > 5 || !css.includes("@import")) return css;
    const pattern = /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?\s*([^;]*);/g;
    const segments: ({ text: string } | { target: string; media: string })[] =
      [];
    let cursor = 0;
    for (const match of css.matchAll(pattern)) {
      const at = match.index ?? 0;
      segments.push({ text: css.slice(cursor, at) });
      segments.push({
        target: match[1] ?? "",
        media: (match[2] ?? "").trim(),
      });
      cursor = at + match[0].length;
    }
    segments.push({ text: css.slice(cursor) });

    const resolved: string[] = [];
    for (const segment of segments) {
      if ("text" in segment) {
        resolved.push(segment.text);
        continue;
      }
      resolved.push(await this.resolveImport(segment, baseUrl, depth));
    }
    return resolved.join("");
  }

  private async resolveImport(
    segment: { target: string; media: string },
    baseUrl: string,
    depth: number,
  ): Promise<string> {
    try {
      const url = new URL(segment.target, baseUrl);
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return "";
      const kind = styleKindOf("stylesheet", url.pathname) ?? "css";
      const inner = await this.expandImports(
        flattenStyles(await response.text(), kind),
        url.href,
        depth + 1,
      );
      return segment.media ? `@media ${segment.media} { ${inner} }` : inner;
    } catch {
      // Import inacessível fica de fora, sem quebrar a folha.
      return "";
    }
  }
}

// ------------------------------------------------------------------
// Estágio 3 — imagens: bytes, dimensões e rasterização
// ------------------------------------------------------------------

// Teto por imagem para o bundle não explodir.
const IMAGE_BYTE_LIMIT = 2 * 1024 * 1024;

type ImageKind = "png" | "jpeg" | "gif" | "svg";
type CapturedImage = NonNullable<CaptureNode["image"]>;
type Dimensions = { width?: number; height?: number };

// WebP/AVIF (e SVG cru) o Figma não aceita como paint IMAGE — e é
// justamente o formato dos cards de foto. A conversão usa o ffmpeg
// da máquina, integração opcional detectada em runtime: sem ele, a
// imagem fica só no src. BRIEFING_FFMPEG aponta outro binário, ou
// "nenhum"/"none" desliga a conversão.
export function convertToPng(bytes: Uint8Array): Uint8Array | null {
  const binary = process.env.BRIEFING_FFMPEG ?? "ffmpeg";
  const disabled = binary.trim().toLowerCase();
  if (disabled === "nenhum" || disabled === "none") return null;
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
        maxBuffer: IMAGE_BYTE_LIMIT,
        timeout: 15000,
      },
    );
    if (result.status !== 0 || !result.stdout?.length) return null;
    const png = new Uint8Array(result.stdout);
    // Só entra o que de fato saiu com assinatura PNG.
    const signature = [0x89, 0x50, 0x4e, 0x47];
    return signature.every((byte, index) => png[index] === byte) ? png : null;
  } catch {
    return null;
  }
}

// Leitura de dimensões por formato, direto do cabeçalho dos bytes.
const DIMENSION_READERS: Record<ImageKind, (bytes: Uint8Array) => Dimensions> =
  {
    png(bytes) {
      if (bytes.length <= 24) return {};
      const buffer = Buffer.from(bytes);
      return {
        width: buffer.readUInt32BE(16),
        height: buffer.readUInt32BE(20),
      };
    },
    gif(bytes) {
      if (bytes.length <= 10) return {};
      const buffer = Buffer.from(bytes);
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    },
    jpeg(bytes) {
      const buffer = Buffer.from(bytes);
      let offset = 2;
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) break;
        const marker = bytes[offset + 1] ?? 0;
        // Segmento SOF carrega altura e largura.
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4) {
          return {
            height: buffer.readUInt16BE(offset + 5),
            width: buffer.readUInt16BE(offset + 7),
          };
        }
        offset += 2 + buffer.readUInt16BE(offset + 2);
      }
      return {};
    },
    svg(bytes) {
      const head = new TextDecoder().decode(bytes.slice(0, 4096));
      const viewBox = head
        .match(/viewBox\s*=\s*"([\d.\s-]+)"/)?.[1]
        ?.trim()
        .split(/\s+/)
        .map(Number);
      if (viewBox?.length === 4 && viewBox[2] && viewBox[3]) {
        return { width: viewBox[2], height: viewBox[3] };
      }
      const width = head.match(/\bwidth\s*=\s*"([\d.]+)/)?.[1];
      const height = head.match(/\bheight\s*=\s*"([\d.]+)/)?.[1];
      return {
        ...(width ? { width: Number(width) } : {}),
        ...(height ? { height: Number(height) } : {}),
      };
    },
  };

// Coletor com cache por src: busca (ou decodifica data: URI),
// classifica o formato, rasteriza o que o Figma recusa e aplica o
// resultado nos nós img da árvore.
class ImageCollector {
  constructor(
    private readonly routeUrl: URL,
    private readonly rasterizer?: ImageRasterizer,
  ) {}

  async collect(
    sources: Iterable<string>,
  ): Promise<Map<string, CapturedImage>> {
    const collected = new Map<string, CapturedImage>();
    for (const src of new Set(sources)) {
      const image = await this.resolveOne(src).catch(() => null);
      if (image) collected.set(src, image);
    }
    return collected;
  }

  // Mesma coleta para a captura renderizada (Playwright/CDP): os
  // img vêm com src nos atributos, os bytes buscamos aqui.
  async attachTo(root: CaptureNode): Promise<void> {
    const sources: string[] = [];
    ImageCollector.eachNode(root, (node) => {
      if (node.tag === "img" && node.attributes?.src) {
        sources.push(node.attributes.src);
      }
    });
    ImageCollector.apply(root, await this.collect(sources));
  }

  static apply(root: CaptureNode, images: Map<string, CapturedImage>): void {
    ImageCollector.eachNode(root, (node) => {
      if (node.tag !== "img" || !node.attributes?.src) return;
      const image = images.get(node.attributes.src);
      if (image) node.image = image;
    });
  }

  private static eachNode(
    root: CaptureNode,
    visit: (node: CaptureNode) => void,
  ): void {
    const pending: CaptureNode[] = [root];
    while (pending.length > 0) {
      const node = pending.pop() as CaptureNode;
      visit(node);
      for (let index = node.children.length - 1; index >= 0; index--) {
        const child = node.children[index];
        if (child) pending.push(child);
      }
    }
  }

  private async resolveOne(src: string): Promise<CapturedImage | null> {
    const loaded = await this.loadBytes(src);
    if (!loaded) return null;
    const { bytes, contentType } = loaded;
    if (bytes.length === 0 || bytes.length > IMAGE_BYTE_LIMIT) return null;

    const kind = ImageCollector.classify(contentType, src);
    if (kind !== null && kind !== "svg") {
      return ImageCollector.package(src, kind, bytes);
    }
    // SVG cru virava quadrado vazio e webp/avif sumiam do paint:
    // rasteriza na página da captura ou via ffmpeg. Formato
    // desconhecido segue o mesmo caminho; sem conversão, o nó fica
    // só com alt/src e o gate do comparador reprova.
    const converted =
      (this.rasterizer
        ? await this.rasterizer({ src, bytes, contentType })
        : null) ?? convertToPng(bytes);
    return converted ? ImageCollector.package(src, "png", converted) : null;
  }

  private static package(
    src: string,
    kind: ImageKind,
    bytes: Uint8Array,
  ): CapturedImage {
    return {
      src,
      kind,
      ...DIMENSION_READERS[kind](bytes),
      data: Buffer.from(bytes).toString("base64"),
    };
  }

  private static classify(contentType: string, src: string): ImageKind | null {
    const byContentType: [string, ImageKind][] = [
      ["png", "png"],
      ["jpeg", "jpeg"],
      ["jpg", "jpeg"],
      ["gif", "gif"],
      ["svg", "svg"],
    ];
    for (const [marker, kind] of byContentType) {
      if (contentType.includes(marker)) return kind;
    }
    const byExtension: [RegExp, ImageKind][] = [
      [/\.png($|\?)/i, "png"],
      [/\.jpe?g($|\?)/i, "jpeg"],
      [/\.gif($|\?)/i, "gif"],
      [/\.svg($|\?)/i, "svg"],
    ];
    for (const [pattern, kind] of byExtension) {
      if (pattern.test(src)) return kind;
    }
    return null;
  }

  private async loadBytes(
    src: string,
  ): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    if (src.startsWith("data:")) {
      const match = src.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
      if (!match) return null;
      const payload = match[3] ?? "";
      return {
        contentType: match[1] ?? "",
        bytes: match[2]
          ? Uint8Array.from(atob(payload), (char) => char.charCodeAt(0))
          : new TextEncoder().encode(decodeURIComponent(payload)),
      };
    }
    const response = await fetch(new URL(src, this.routeUrl), {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    return {
      contentType: response.headers.get("content-type") ?? "",
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  }
}

export async function applyTreeImages(
  root: CaptureNode,
  routeUrl: URL,
  rasterizer?: ImageRasterizer,
): Promise<void> {
  await new ImageCollector(routeUrl, rasterizer).attachTo(root);
}

// ------------------------------------------------------------------
// Estágio 4 — espelho do DOM para a cascata
// ------------------------------------------------------------------

// A cascata casa seletor de verdade (ancestrais, irmãos, posição),
// então cada elemento ganha um SimpleElement espelhado. A montagem
// é em duas passadas iterativas: primeiro cria todos os espelhos,
// depois liga pai/filhos e calcula as posições entre irmãos.
class DomMirror {
  private readonly mirrors = new Map<HtmlElement, SimpleElement>();

  constructor(document: HtmlElement) {
    const elements = walkElements(document);
    for (const element of elements) {
      this.mirrors.set(element, {
        tag: element.tag,
        classes: (element.attributes.class ?? "").split(/\s+/).filter(Boolean),
        attributes: element.attributes,
        ...(element.attributes.id ? { id: element.attributes.id } : {}),
        empty:
          element.children.length === 0 ||
          element.children.every(
            (child) => typeof child === "string" && child.trim() === "",
          ),
      });
    }
    for (const element of elements) this.link(element);
  }

  of(element: HtmlElement): SimpleElement {
    return this.mirrors.get(element) as SimpleElement;
  }

  private link(element: HtmlElement): void {
    const mirror = this.of(element);
    const elementChildren = element.children.filter(
      (child): child is HtmlElement => typeof child !== "string",
    );
    mirror.children = elementChildren.map((child) => this.of(child));

    const parent = element.parent;
    if (!parent || parent.tag === "#document") return;
    mirror.parent = this.of(parent);
    const siblings = parent.children.filter(
      (child): child is HtmlElement => typeof child !== "string",
    );
    const position = siblings.indexOf(element);
    mirror.index = position;
    mirror.siblingCount = siblings.length;
    const sameTag = siblings.filter((sibling) => sibling.tag === element.tag);
    mirror.typeIndex = sameTag.indexOf(element);
    mirror.typeCount = sameTag.length;
    const previous = siblings[position - 1];
    if (previous) mirror.previous = this.of(previous);
  }
}

// ------------------------------------------------------------------
// Estágio 5 — conversão da árvore para o modelo
// ------------------------------------------------------------------

const IGNORED_TAGS = new Set([
  "script",
  "style",
  "link",
  "meta",
  "noscript",
  "head",
  "title",
]);

// Atributos que descrevem o nó no Figma/prova além de data-*,
// agrupados por papel: referência, estado, geometria SVG e formulário.
const KEPT_ATTRIBUTES = new Set([
  "src",
  "href",
  "alt",
  "placeholder",
  "title",
  "role",
  "aria-label",
  "aria-selected",
  "aria-pressed",
  "viewBox",
  "viewbox",
  "fill-rule",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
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
  "type",
  "value",
  "name",
  "rows",
  "cols",
  "for",
  "open",
  "checked",
  "selected",
  "disabled",
  "hidden",
]);

// Tipografia que o span de texto misto herda do pai.
const TEXT_TYPOGRAPHY = [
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

// Atributos de apresentação SVG e dimensão numérica viram estilo
// quando o CSS não declarou a propriedade.
const PRESENTATION_ATTRIBUTES: {
  name: string;
  toStyleValue: (value: string) => string | null;
}[] = [
  { name: "fill", toStyleValue: (value) => value },
  { name: "stroke", toStyleValue: (value) => value },
  { name: "stroke-width", toStyleValue: (value) => value },
  { name: "stroke-dasharray", toStyleValue: (value) => value },
  { name: "stroke-dashoffset", toStyleValue: (value) => value },
  { name: "opacity", toStyleValue: (value) => value },
  {
    name: "width",
    toStyleValue: (value) =>
      /^\d+(\.\d+)?$/.test(value) ? `${value}px` : null,
  },
  {
    name: "height",
    toStyleValue: (value) =>
      /^\d+(\.\d+)?$/.test(value) ? `${value}px` : null,
  },
];

// Semântica de visibilidade do navegador, como tabela de predicados:
// display none, atributo hidden, dialog/template fechados, input
// hidden e filho de details fechado (menos o summary) não aparecem.
const HIDDEN_RULES: ((element: HtmlElement, styles: StyleMap) => boolean)[] = [
  (_element, styles) => styles.display === "none",
  (element) => "hidden" in element.attributes,
  (element) => element.tag === "dialog" && !("open" in element.attributes),
  (element) => element.tag === "template",
  (element) => element.tag === "input" && element.attributes.type === "hidden",
  (element) =>
    element.parent?.tag === "details" &&
    !("open" in element.parent.attributes) &&
    element.tag !== "summary",
];

interface PseudoRuleIndex {
  before: string[];
  after: string[];
}

// Conversor com estado por tamanho de tela: regras, variáveis do
// tema, viewport e o espelho do DOM. As regras ::before/::after são
// indexadas uma vez na construção, já sem o sufixo do pseudo.
class TreeConverter {
  private readonly pseudoBases: PseudoRuleIndex = { before: [], after: [] };

  constructor(
    private readonly rules: CssRule[],
    private readonly themeVars: Record<string, string>,
    private readonly viewport: Viewport,
    private readonly mirror: DomMirror,
  ) {
    for (const rule of rules) {
      const suffix = rule.selector.match(/::?(before|after)\s*$/i);
      if (!suffix) continue;
      const which = (suffix[1] ?? "").toLowerCase() as "before" | "after";
      const base = rule.selector.slice(0, suffix.index).trim() || "*";
      this.pseudoBases[which].push(base);
    }
  }

  convert(
    element: HtmlElement,
    parentStyles: StyleMap,
    parentVars: Record<string, string>,
  ): CaptureNode | null {
    if (IGNORED_TAGS.has(element.tag)) return null;
    const simple = this.mirror.of(element);
    const inline = new InlineStyleScanner(element.attributes.style).scan();
    const vars = elementVariables(simple, this.rules, this.themeVars, inline, {
      viewport: this.viewport,
      parentVars,
    });
    const styles = computeStyles(
      simple,
      this.rules,
      vars,
      inline,
      parentStyles,
      {
        viewport: this.viewport,
        parentVars: vars,
      },
    );
    this.applyPresentationAttributes(element, styles);

    const hasElementChild = element.children.some(
      (child) => typeof child !== "string",
    );
    const node: CaptureNode = {
      tag: element.tag,
      classes: simple.classes,
      styles,
      children: this.buildChildren(
        element,
        simple,
        styles,
        vars,
        hasElementChild,
      ),
    };
    if (element.attributes.id) node.id = element.attributes.id;
    if (HIDDEN_RULES.some((rule) => rule(element, styles))) node.hidden = true;
    const attributes = TreeConverter.pickAttributes(element);
    if (Object.keys(attributes).length > 0) node.attributes = attributes;
    TreeConverter.assignText(node, element, hasElementChild);
    return node;
  }

  private buildChildren(
    element: HtmlElement,
    simple: SimpleElement,
    styles: StyleMap,
    vars: Record<string, string>,
    hasElementChild: boolean,
  ): CaptureNode[] {
    const children: CaptureNode[] = [];
    const before = this.pseudoNode(element, simple, "before", vars, styles);
    if (before) children.push(before);
    for (const child of element.children) {
      if (typeof child === "string") {
        // Texto misto fica na posição real (ícone antes do texto no
        // eyebrow/badge): vira span filho herdando a tipografia,
        // não texto solto no pai.
        const text = collapseWhitespace(child);
        if (text && hasElementChild) {
          children.push({
            tag: "span",
            classes: [],
            styles: {
              ...TreeConverter.typographyOf(styles),
              display: "inline",
            },
            text,
            children: [],
          });
        }
        continue;
      }
      const converted = this.convert(child, styles, vars);
      if (converted) children.push(converted);
    }
    const after = this.pseudoNode(element, simple, "after", vars, styles);
    if (after) children.push(after);
    return children;
  }

  private pseudoNode(
    element: HtmlElement,
    simple: SimpleElement,
    which: "before" | "after",
    vars: Record<string, string>,
    elementStyles: StyleMap,
  ): CaptureNode | null {
    const styles = computeStyles(
      simple,
      this.rules,
      vars,
      {},
      elementStyles,
      {
        viewport: this.viewport,
        parentVars: vars,
      },
      which,
    );
    const content = styles.content;
    delete styles.content;
    if (content === "none" || content === "normal") return null;
    // Só nasce se alguma regra ::before/::after casa com ESTE
    // elemento — senão todo nó ganharia pseudo vazio herdado.
    const hasMatchingRule = this.pseudoBases[which].some((base) =>
      matchesSelector(base, simple),
    );
    if (!hasMatchingRule) return null;
    const differsFromElement = Object.entries(styles).some(
      ([property, value]) => elementStyles[property] !== value,
    );
    if (!differsFromElement && !content) return null;

    const node: CaptureNode = {
      tag: `::${which}`,
      classes: [],
      styles,
      children: [],
      attributes: { "data-pseudo": which },
    };
    const text = TreeConverter.pseudoContentText(content, element);
    if (text) node.text = text;
    if (styles.display === "none") node.hidden = true;
    return node;
  }

  // content: "texto" | attr(data-x) | counter(...) — contador não
  // resolve sem render, então fica o marcador para auditoria.
  private static pseudoContentText(
    content: string | undefined,
    element: HtmlElement,
  ): string | undefined {
    if (!content || content === '""' || content === "''") return undefined;
    const quoted = content.match(/^"([^"]*)"$|^'([^']*)'$/);
    if (quoted) return quoted[1] ?? quoted[2] ?? "";
    const attribute = content.match(/^attr\(\s*([\w-]+)\s*\)$/);
    if (attribute?.[1]) return element.attributes[attribute[1]];
    return content;
  }

  private applyPresentationAttributes(
    element: HtmlElement,
    styles: StyleMap,
  ): void {
    for (const { name, toStyleValue } of PRESENTATION_ATTRIBUTES) {
      const raw = element.attributes[name];
      if (!raw || styles[name]) continue;
      const value = toStyleValue(raw);
      if (value !== null) styles[name] = value;
    }
  }

  private static typographyOf(styles: StyleMap): StyleMap {
    const inherited: StyleMap = {};
    for (const property of TEXT_TYPOGRAPHY) {
      const value = styles[property];
      if (value) inherited[property] = value;
    }
    return inherited;
  }

  private static pickAttributes(element: HtmlElement): Record<string, string> {
    const picked: Record<string, string> = {};
    for (const [name, value] of Object.entries(element.attributes)) {
      if (name.startsWith("data-") || KEPT_ATTRIBUTES.has(name)) {
        picked[name] = value;
      }
    }
    return picked;
  }

  private static assignText(
    node: CaptureNode,
    element: HtmlElement,
    hasElementChild: boolean,
  ): void {
    if (!hasElementChild) {
      const directText = collapseWhitespace(
        element.children
          .filter((child): child is string => typeof child === "string")
          .join(" "),
      );
      if (directText) node.text = directText;
    }
    switch (element.tag) {
      case "img": {
        const label = element.attributes.alt || element.attributes.src || "";
        if (label) node.text = label;
        else delete node.text;
        break;
      }
      case "input": {
        const value =
          element.attributes.value || element.attributes.placeholder;
        if (value) node.text = value;
        break;
      }
      case "br":
        node.text = "\n";
        break;
    }
  }
}

// ------------------------------------------------------------------
// Análise parcial e pipeline da rota
// ------------------------------------------------------------------

// Via fetch a análise é parcial: meta da página e números do CSS do
// fonte, sem peso de recursos (isso só o navegador mede). O
// relatório diz a origem.
function buildAnalysis(
  document: HtmlElement,
  rules: CssRule[],
  sourceCss: string,
): CaptureAnalysis {
  const meta: Record<string, string> = {};
  for (const element of walkElements(document)) {
    if (element.tag !== "meta") continue;
    const key = element.attributes.property ?? element.attributes.name ?? "";
    if (key && element.attributes.content)
      meta[key] = element.attributes.content;
  }
  const breakpoints = new Set<number>();
  for (const match of sourceCss.matchAll(/(?:min|max)-width:\s*([\d.]+)px/g)) {
    breakpoints.add(Number(match[1]));
  }
  const animations = new Set<string>();
  for (const match of sourceCss.matchAll(/@keyframes\s+([\w-]+)/g)) {
    if (match[1]) animations.add(match[1]);
  }
  return {
    meta,
    resources: [],
    css: {
      sheets: 0,
      rules: rules.length,
      hoverRules: rules.filter((rule) => rule.selector.includes(":hover"))
        .length,
      reducedMotion: sourceCss.includes("prefers-reduced-motion"),
      breakpoints: [...breakpoints].sort((a, b) => a - b),
      animations: [...animations],
    },
  };
}

// Um trabalho de captura por rota: cada método é um estágio e o
// estado intermediário (documento, regras, imagens, tema) vive na
// instância, não em variáveis soltas da função.
class FetchCaptureJob {
  private readonly routeUrl: URL;
  private document!: HtmlElement;
  private title = "";
  private rules: CssRule[] = [];
  private images = new Map<string, CapturedImage>();
  private theme!: ThemeTokens;
  private analysis!: CaptureAnalysis;

  constructor(
    baseUrl: string,
    private readonly route: string,
    private readonly sourceCss: string,
    private readonly sizes: { width: number; height: number }[],
  ) {
    this.routeUrl = new URL(route, baseUrl);
  }

  async run(): Promise<RouteCapture[]> {
    await this.loadPage();
    await this.loadStyles();
    await this.loadImages();
    this.summarize();
    return this.sizes.map((size) => this.captureAtSize(size));
  }

  private async loadPage(): Promise<void> {
    const response = await fetch(this.routeUrl, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`route ${this.route} respondeu HTTP ${response.status}`);
    }
    this.document = parseHtml(await response.text());
    this.title =
      textOf(findElement(this.document, "title") ?? this.document) ||
      this.route;
  }

  private async loadStyles(): Promise<void> {
    const collector = new PageStylesheetCollector(
      this.routeUrl,
      this.sourceCss,
    );
    this.rules = await collector.collect(this.document);
  }

  private async loadImages(): Promise<void> {
    const sources = walkElements(this.document)
      .filter((element) => element.tag === "img" && element.attributes.src)
      .map((element) => element.attributes.src as string);
    this.images = await new ImageCollector(this.routeUrl).collect(sources);
  }

  private summarize(): void {
    this.theme = extractTheme(this.rules);
    this.analysis = buildAnalysis(this.document, this.rules, this.sourceCss);
  }

  // Uma árvore por tamanho: @media de largura muda o layout de
  // verdade entre mobile e widescreen, não é a mesma tela clonada.
  private captureAtSize(size: { width: number; height: number }): RouteCapture {
    const mode = this.theme.defaultMode ?? "light";
    const themeVars = { ...this.theme[mode] };
    const converter = new TreeConverter(
      this.rules,
      themeVars,
      { width: size.width, height: size.height, scheme: mode },
      new DomMirror(this.document),
    );
    const body = findElement(this.document, "body") ?? this.document;
    const root = converter.convert(body, {}, themeVars) ?? {
      tag: "body",
      classes: [],
      styles: {},
      children: [],
    };
    ImageCollector.apply(root, this.images);
    return {
      title: this.title,
      root,
      theme: this.theme,
      analysis: this.analysis,
    };
  }
}

export async function captureViaFetch(
  baseUrl: string,
  route: string,
  sourceCss: string,
  sizes: { width: number; height: number }[] = [{ width: 1440, height: 900 }],
): Promise<RouteCapture[]> {
  return new FetchCaptureJob(baseUrl, route, sourceCss, sizes).run();
}
