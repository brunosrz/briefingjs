// Captura renderizada num navegador de verdade.
//
// Dois motores possíveis — Playwright (dependência opcional,
// resolvida em runtime) e CDP direto num Chromium/Chrome já
// instalado — mas um único pipeline de captura: navegar, assentar
// a página, fechar o estado residual, extrair. O que muda entre
// os motores é só o transporte (como navegar e como avaliar
// código na página); a extração em si é a mesma função, escrita
// como função de verdade e serializada para dentro da página.
//
// Sem navegador, quem chama cai para o fetch+parse (capture.ts),
// mas nunca em silêncio: a prova exige navegador e falha se não
// houver.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { CSS_PROPERTIES } from "../core/css.js";
import type { CaptureNode } from "../core/model.js";
import { freePort } from "../core/server.js";
import type { CdpMessage, CdpParams } from "../vtypes/index.js";
import type { RouteCapture } from "./capture.js";

// ---------------------------------------------------------------------------
// Descoberta do navegador instalado
// ---------------------------------------------------------------------------

// Variáveis de ambiente têm prioridade sobre os caminhos padrão do
// sistema; a primeira que existir no disco vence.
const BROWSER_ENV_VARS = ["BRIEFING_CHROME", "CHROME_PATH"] as const;

const SYSTEM_BROWSER_PATHS = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export function findBrowser(): string | null {
  const fromEnvironment = BROWSER_ENV_VARS.map((name) => process.env[name]);
  const candidates = [...fromEnvironment, ...SYSTEM_BROWSER_PATHS];
  return candidates.find((path) => path && existsSync(path)) ?? null;
}

// ---------------------------------------------------------------------------
// Código que roda dentro da página
// ---------------------------------------------------------------------------
//
// As três funções abaixo são autossuficientes de propósito: nada de
// fora do escopo delas pode ser referenciado, porque o corpo é
// serializado com Function.prototype.toString e avaliado na página.
// Tudo de que precisam chega por argumento (JSON) ou vem do DOM.

interface PageConfig {
  // Propriedades de computed style que entram no bundle.
  properties: string[];
}

// Extrai a rota inteira: árvore de nós com retângulo e computed
// styles, theme só do projeto e análise crua (meta, recursos, CSS).
function extractPage(config: PageConfig): RouteCapture {
  type Box = { x: number; y: number; width: number; height: number };
  type Edges = { top: number; right: number; bottom: number; left: number };
  // Recorte acumulado dos ancestrais com overflow que corta.
  type ClipBounds = { x1: number; x2: number; y1: number; y2: number };
  type WalkState = { ancestorHidden: boolean; clip: ClipBounds | null };
  type PseudoKind = "before" | "after";

  const SKIPPED_TAGS = new Set([
    "script",
    "style",
    "link",
    "meta",
    "noscript",
    "head",
    "title",
  ]);
  // Além de data-*, estes atributos descrevem o nó no destino.
  const KEPT_ATTRIBUTES = new Set([
    "src",
    "alt",
    "href",
    "placeholder",
    "type",
    "value",
    "rows",
    "viewBox",
    "d",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "x",
    "y",
    "x1",
    "y1",
    "x2",
    "y2",
    "points",
    "width",
    "height",
    "fill-rule",
    "role",
    "aria-label",
    "aria-current",
    "aria-selected",
    "aria-expanded",
    "aria-pressed",
    "aria-controls",
    "title",
    "name",
  ]);
  // Valores com cara de default saem do bundle para ele não
  // explodir — exceto nas propriedades em que o "default" é
  // semântico (overflow-x:auto do trilho, por exemplo).
  const DROPPABLE_VALUES = new Set([
    "",
    "none",
    "normal",
    "auto",
    "static",
    "visible",
    "0px",
    "1",
  ]);
  const ALWAYS_KEPT = new Set([
    "display",
    "position",
    "overflow",
    "overflow-x",
    "overflow-y",
    "white-space",
    "visibility",
    "opacity",
    "z-index",
    "min-width",
    "min-height",
    "max-width",
    "max-height",
    "flex-basis",
    "flex-shrink",
    "width",
    "height",
    "top",
    "right",
    "bottom",
    "left",
    "grid-template-columns",
    "grid-template-rows",
    "grid-auto-columns",
    "grid-auto-rows",
    "align-items",
    "align-self",
    "align-content",
    "justify-content",
    "justify-self",
    "justify-items",
    "place-items",
    "text-transform",
    "letter-spacing",
    "line-height",
    "transform",
    "overflow-wrap",
    "word-break",
    "text-overflow",
  ]);
  const CLIPPING_OVERFLOWS = new Set(["hidden", "clip", "auto", "scroll"]);
  const ZERO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };

  const parsePx = (value: string): number => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const isTransparent = (color: string | undefined): boolean =>
    !color || color === "transparent" || color === "rgba(0, 0, 0, 0)";
  const collapseWhitespace = (text: string): string =>
    text.replace(/\s+/g, " ").trim();
  // Quebra de linha real do navegador, palavra a palavra via Range:
  // sem ela a emissão entrega o parágrafo corrido e o Figma requebra
  // com a métrica da fonte dele (Inter) dentro da caixa medida com a
  // fonte do ambiente de captura — linha extra no título invadia o
  // bloco seguinte, porque o resto é posição absoluta sem reflow.
  // Com \n explícito nas linhas capturadas, a altura volta a ser
  // linhas × line-height mesmo com métrica um pouco diferente.
  const lineBrokenText = (
    textNode: Node,
    whiteSpace: string,
    parentLineHeight: string,
  ): string => {
    const raw = textNode.textContent ?? "";
    const collapsed = collapseWhitespace(raw);
    if (!collapsed || /^(pre|pre-wrap|pre-line|break-spaces)$/.test(whiteSpace))
      return collapsed;
    const words = [...raw.matchAll(/\S+/g)];
    if (words.length < 2) return collapsed;
    const whole = document.createRange();
    whole.selectNodeContents(textNode);
    const height = whole.getBoundingClientRect().height;
    const lh = Number.parseFloat(parentLineHeight);
    if (Number.isFinite(lh) && lh > 0 && height <= lh * 1.6) return collapsed;
    const range = document.createRange();
    const lines: string[] = [];
    let currentTop: number | null = null;
    for (const word of words) {
      const start = word.index ?? 0;
      range.setStart(textNode, start);
      range.setEnd(textNode, start + word[0].length);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        // Palavra sem caixa (oculta): mantém no fluxo da linha atual.
        if (!lines.length) lines.push(word[0]);
        else lines[lines.length - 1] += ` ${word[0]}`;
        continue;
      }
      const tolerance = Math.max(2, rect.height * 0.4);
      if (currentTop === null || rect.top > currentTop + tolerance) {
        lines.push(word[0]);
        currentTop = rect.top;
      } else {
        lines[lines.length - 1] += ` ${word[0]}`;
      }
    }
    return lines.length > 1 ? lines.join("\n") : collapsed;
  };
  // Retângulo em coordenadas do documento (scroll somado).
  const documentBox = (rect: DOMRect): Box => ({
    x: rect.x + window.scrollX,
    y: rect.y + window.scrollY,
    width: rect.width,
    height: rect.height,
  });
  const edgesOf = (read: (side: string) => string): Edges => ({
    top: parsePx(read("Top")),
    right: parsePx(read("Right")),
    bottom: parsePx(read("Bottom")),
    left: parsePx(read("Left")),
  });

  function filteredStyles(
    computed: CSSStyleDeclaration,
  ): Record<string, string> {
    const styles: Record<string, string> = {};
    for (const property of config.properties) {
      const value = computed.getPropertyValue(property).trim();
      if (!value) continue;
      if (DROPPABLE_VALUES.has(value) && !ALWAYS_KEPT.has(property)) continue;
      styles[property] = value;
    }
    return styles;
  }

  // --- Pseudo-elementos -----------------------------------------------------
  //
  // ::before/::after não têm getBoundingClientRect: a posição é
  // deduzida do layout do pai. Centralizar no pai punha o ponto do
  // monograma no centro do terminal, o cursor no meio do texto, as
  // bolinhas da janela sobre o título e o ▶ sobre "Rodar" no Figma
  // real. Cada modo de layout do pai é uma estratégia na tabela
  // PLACEMENT_STRATEGIES; a primeira que casar posiciona o pseudo.

  interface PlacementContext {
    kind: PseudoKind;
    pseudoStyle: CSSStyleDeclaration;
    parentStyle: CSSStyleDeclaration;
    parentBox: Box;
    contentBox: Box;
    border: Edges;
    margin: Edges;
    size: { width: number; height: number };
    // Bordas direita/inferior do conteúdo real (irmãos visíveis ou,
    // sem irmãos, o texto direto do pai); null sem conteúdo.
    contentRight: number | null;
    contentBottom: number | null;
    firstSibling: Box | null;
    gapX: number;
    gapY: number;
    crossCentered: boolean;
    crossAtEnd: boolean;
  }

  type PlacementStrategy = {
    applies: (ctx: PlacementContext) => boolean;
    place: (ctx: PlacementContext) => { x: number; y: number };
  };

  const parentDisplay = (ctx: PlacementContext): string =>
    ctx.parentStyle.display;
  const isFlexParent = (ctx: PlacementContext): boolean =>
    parentDisplay(ctx) === "flex" || parentDisplay(ctx) === "inline-flex";
  const isGridParent = (ctx: PlacementContext): boolean =>
    parentDisplay(ctx) === "grid" || parentDisplay(ctx) === "inline-grid";
  const isRowParent = (ctx: PlacementContext): boolean =>
    ctx.parentStyle.flexDirection !== "column" &&
    ctx.parentStyle.flexDirection !== "column-reverse";
  const mainCentered = (ctx: PlacementContext): boolean =>
    ctx.parentStyle.justifyContent === "center" ||
    (ctx.parentStyle.placeItems || "").includes("center");
  // Chromium serializa align-items:flex-end como "flow-end" no
  // computed style (provado no monograma do hero): aceitar so
  // flex-end/end punha o ponto azul no topo do pai. self-end e
  // o align-self equivalente.
  const isEndAlign = (value: string): boolean =>
    ["flex-end", "end", "flow-end", "self-end"].includes(value.trim());

  // Eixo transversal (vertical em linha, horizontal em coluna):
  // alinhamento do pai decide entre centro, fim e início.
  const crossOffset = (
    ctx: PlacementContext,
    start: number,
    span: number,
    size: number,
    marginStart: number,
    marginEnd: number,
  ): number =>
    ctx.crossCentered
      ? start + (span - size) / 2
      : ctx.crossAtEnd
        ? start + span - size - marginEnd
        : start + marginStart;

  const PLACEMENT_STRATEGIES: PlacementStrategy[] = [
    {
      // Absoluto/fixo: left/right/top/bottom mandam. Sem
      // left/right (anel do hero), o grid/flex do pai centra.
      applies: (ctx) =>
        ctx.pseudoStyle.position === "absolute" ||
        ctx.pseudoStyle.position === "fixed",
      place: (ctx) => {
        const { parentBox, border, margin, size } = ctx;
        const left = Number.parseFloat(ctx.pseudoStyle.left);
        const right = Number.parseFloat(ctx.pseudoStyle.right);
        const top = Number.parseFloat(ctx.pseudoStyle.top);
        const bottom = Number.parseFloat(ctx.pseudoStyle.bottom);
        const x = Number.isFinite(left)
          ? parentBox.x + border.left + left + margin.left
          : Number.isFinite(right)
            ? parentBox.x +
              parentBox.width -
              border.right -
              right -
              size.width -
              margin.right
            : mainCentered(ctx) || isGridParent(ctx)
              ? parentBox.x + (parentBox.width - size.width) / 2
              : ctx.contentBox.x + margin.left;
        const y = Number.isFinite(top)
          ? parentBox.y + border.top + top + margin.top
          : Number.isFinite(bottom)
            ? parentBox.y +
              parentBox.height -
              border.bottom -
              bottom -
              size.height -
              margin.bottom
            : ctx.crossCentered || isGridParent(ctx)
              ? parentBox.y + (parentBox.height - size.height) / 2
              : ctx.contentBox.y + margin.top;
        return { x, y };
      },
    },
    {
      // Flex em linha: ::before é o primeiro item, ::after o
      // último, respeitando gap e justify-content do pai.
      applies: (ctx) => isFlexParent(ctx) && isRowParent(ctx),
      place: (ctx) => {
        const { contentBox, margin, size, contentRight } = ctx;
        const justify = ctx.parentStyle.justifyContent;
        let x: number;
        if (ctx.kind === "before") {
          x = contentBox.x + margin.left;
          if (contentRight !== null && justify === "center") {
            const total =
              contentRight -
              contentBox.x +
              ctx.gapX +
              size.width +
              margin.left +
              margin.right;
            x =
              contentBox.x +
              Math.max(0, (contentBox.width - total) / 2) +
              margin.left;
          } else if (contentRight !== null && isEndAlign(justify)) {
            x =
              contentBox.x +
              contentBox.width -
              (contentRight - contentBox.x) -
              ctx.gapX -
              size.width -
              margin.right;
          }
        } else if (contentRight !== null) {
          x = contentRight + ctx.gapX + margin.left;
        } else {
          x =
            justify === "center"
              ? contentBox.x + (contentBox.width - size.width) / 2
              : contentBox.x + margin.left;
        }
        const y = crossOffset(
          ctx,
          contentBox.y,
          contentBox.height,
          size.height,
          margin.top,
          margin.bottom,
        );
        return { x, y };
      },
    },
    {
      // Flex em coluna: ::before no topo, ::after depois do
      // último irmão; o eixo transversal é o horizontal.
      applies: (ctx) => isFlexParent(ctx),
      place: (ctx) => {
        const { contentBox, margin, size, contentBottom } = ctx;
        const y =
          ctx.kind === "before" || contentBottom === null
            ? contentBox.y + margin.top
            : contentBottom + ctx.gapY + margin.top;
        const x = crossOffset(
          ctx,
          contentBox.x,
          contentBox.width,
          size.width,
          margin.left,
          margin.right,
        );
        return { x, y };
      },
    },
    {
      // Grid: place-items/justify/align do pai centram ou não.
      applies: (ctx) => isGridParent(ctx),
      place: (ctx) => {
        const { contentBox, margin, size } = ctx;
        return {
          x: mainCentered(ctx)
            ? contentBox.x + (contentBox.width - size.width) / 2
            : contentBox.x + margin.left,
          y: ctx.crossCentered
            ? contentBox.y + (contentBox.height - size.height) / 2
            : contentBox.y + margin.top,
        };
      },
    },
    {
      // Bloco em fluxo (cursor do terminal): ::after vai depois
      // do conteúdo, ::before antes dele.
      applies: (ctx) =>
        ctx.pseudoStyle.display === "block" ||
        ctx.pseudoStyle.display === "list-item",
      place: (ctx) => ({
        x: ctx.contentBox.x + ctx.margin.left,
        y:
          ctx.kind === "after" && ctx.contentBottom !== null
            ? ctx.contentBottom + ctx.margin.top
            : ctx.contentBox.y + ctx.margin.top,
      }),
    },
    {
      // Inline (fallback): ::before antes do texto/irmãos,
      // ::after depois, centrado na altura do primeiro irmão.
      applies: () => true,
      place: (ctx) => {
        const { contentBox, margin, size, contentRight, firstSibling } = ctx;
        const x =
          ctx.kind === "after" && contentRight !== null
            ? contentRight + margin.left
            : contentBox.x + margin.left;
        const y = firstSibling
          ? firstSibling.y +
            Math.max(0, (firstSibling.height - size.height) / 2)
          : contentBox.y + margin.top;
        return { x, y };
      },
    },
  ];

  // Cria o nó do pseudo se ele pinta algo (conteúdo ou fundo, com
  // tamanho); a posição inicial é provisória até placePseudo.
  function buildPseudo(
    element: Element,
    kind: PseudoKind,
    parentBox: Box,
  ): CaptureNode | null {
    let computed: CSSStyleDeclaration;
    try {
      computed = getComputedStyle(element, `::${kind}`);
    } catch {
      return null;
    }
    const content = computed.content;
    const hasContent =
      Boolean(content) && content !== "none" && content !== "normal";
    const hasBackground =
      computed.backgroundImage !== "none" ||
      !isTransparent(computed.backgroundColor);
    const width = parsePx(computed.width);
    const height = parsePx(computed.height);
    if ((!hasContent && !hasBackground) || (width === 0 && height === 0))
      return null;
    if (computed.display === "none") return null;

    const left = Number.parseFloat(computed.left);
    const top = Number.parseFloat(computed.top);
    const node: CaptureNode = {
      tag: `::${kind}`,
      classes: [],
      styles: filteredStyles(computed),
      rect: {
        x:
          parentBox.x +
          (Number.isFinite(left) ? left : (parentBox.width - width) / 2),
        y:
          parentBox.y +
          (Number.isFinite(top) ? top : (parentBox.height - height) / 2),
        width,
        height,
      },
      attributes: { "data-pseudo": kind },
      children: [],
    };
    const text = hasContent ? content.replace(/^["']|["']$/g, "") : "";
    if (text && text !== '""') node.text = text;
    return node;
  }

  function placePseudo(
    node: CaptureNode | null,
    kind: PseudoKind,
    element: Element,
    parentStyle: CSSStyleDeclaration,
    parentBox: Box,
    siblings: CaptureNode[],
  ): void {
    if (!node?.rect) return;
    let pseudoStyle: CSSStyleDeclaration;
    try {
      pseudoStyle = getComputedStyle(element, `::${kind}`);
    } catch {
      return;
    }
    const size = { width: node.rect.width, height: node.rect.height };
    if (parentBox.width === 0 && parentBox.height === 0) {
      node.rect = { x: 0, y: 0, ...size };
      return;
    }

    const margin = edgesOf((side) =>
      pseudoStyle.getPropertyValue(`margin-${side.toLowerCase()}`),
    );
    const padding = edgesOf((side) =>
      parentStyle.getPropertyValue(`padding-${side.toLowerCase()}`),
    );
    const border = edgesOf((side) =>
      parentStyle.getPropertyValue(`border-${side.toLowerCase()}-width`),
    );
    const contentBox: Box = {
      x: parentBox.x + border.left + padding.left,
      y: parentBox.y + border.top + padding.top,
      width: Math.max(
        0,
        parentBox.width -
          border.left -
          border.right -
          padding.left -
          padding.right,
      ),
      height: Math.max(
        0,
        parentBox.height -
          border.top -
          border.bottom -
          padding.top -
          padding.bottom,
      ),
    };

    // Conteúdo real contra o qual o pseudo se encosta: irmãos
    // visíveis com tamanho; sem irmãos, o texto direto do pai
    // (botão "Rodar" sem elemento filho) via Range.
    const siblingBoxes = siblings
      .filter(
        (sibling) =>
          !sibling.hidden &&
          sibling.rect &&
          (sibling.rect.width > 0 || sibling.rect.height > 0),
      )
      .map((sibling) => sibling.rect as Box);
    if (siblingBoxes.length === 0) {
      const textBox = directTextBox(element);
      if (textBox) siblingBoxes.push(textBox);
    }
    const edge = (pick: (box: Box) => number): number | null =>
      siblingBoxes.length ? Math.max(...siblingBoxes.map(pick)) : null;

    // align-self do pseudo vence o align-items do pai.
    const alignSelf = pseudoStyle.alignSelf;
    const align =
      alignSelf && alignSelf !== "auto" ? alignSelf : parentStyle.alignItems;
    const ctx: PlacementContext = {
      kind,
      pseudoStyle,
      parentStyle,
      parentBox,
      contentBox,
      border,
      margin,
      size,
      contentRight: edge((box) => box.x + box.width),
      contentBottom: edge((box) => box.y + box.height),
      firstSibling: siblingBoxes[0] ?? null,
      gapX: parsePx(parentStyle.columnGap),
      gapY: parsePx(parentStyle.rowGap),
      crossCentered:
        align === "center" ||
        align === "self-center" ||
        (parentStyle.placeItems || "").includes("center"),
      crossAtEnd: isEndAlign(align),
    };
    const strategy = PLACEMENT_STRATEGIES.find((candidate) =>
      candidate.applies(ctx),
    );
    if (strategy) node.rect = { ...strategy.place(ctx), ...size };
  }

  // Retângulo real do primeiro texto direto não vazio do elemento.
  function directTextBox(element: Element): Box | null {
    for (const child of element.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim())
        continue;
      try {
        const range = document.createRange();
        range.selectNodeContents(child);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0) return documentBox(rect);
      } catch {
        // Range inválido: sem retângulo de texto, segue sem ele.
      }
      return null;
    }
    return null;
  }

  // --- Árvore de nós --------------------------------------------------------

  // Recorte que este elemento impõe aos filhos, intersectado com o
  // dos ancestrais; eixo sem overflow que corta herda o limite.
  function clipForChildren(
    computed: CSSStyleDeclaration,
    box: Box,
    inherited: ClipBounds | null,
    hidden: boolean,
  ): ClipBounds | null {
    const cutsX = CLIPPING_OVERFLOWS.has(computed.overflowX);
    const cutsY = CLIPPING_OVERFLOWS.has(computed.overflowY);
    if (hidden || (!cutsX && !cutsY)) return inherited;
    return {
      x1: cutsX
        ? Math.max(inherited?.x1 ?? -Infinity, box.x)
        : (inherited?.x1 ?? -Infinity),
      x2: cutsX
        ? Math.min(inherited?.x2 ?? Infinity, box.x + box.width)
        : (inherited?.x2 ?? Infinity),
      y1: cutsY
        ? Math.max(inherited?.y1 ?? -Infinity, box.y)
        : (inherited?.y1 ?? -Infinity),
      y2: cutsY
        ? Math.min(inherited?.y2 ?? Infinity, box.y + box.height)
        : (inherited?.y2 ?? Infinity),
    };
  }

  // Marca o nó cortado pelo overflow de algum ancestral.
  // Tolerância de 1px: scroll fracionário do trilho marcava
  // partial o item inteiro visível por 0,4px.
  function clippedMark(box: Box, clip: ClipBounds | null): string | null {
    if (!clip || box.width === 0 || box.height === 0) return null;
    const tolerance = 1;
    const fullyOut =
      box.x + box.width <= clip.x1 + tolerance ||
      box.x >= clip.x2 - tolerance ||
      box.y + box.height <= clip.y1 + tolerance ||
      box.y >= clip.y2 - tolerance;
    if (fullyOut) return "true";
    const crosses =
      box.x < clip.x1 - tolerance ||
      box.x + box.width > clip.x2 + tolerance ||
      box.y < clip.y1 - tolerance ||
      box.y + box.height > clip.y2 + tolerance;
    return crosses ? "partial" : null;
  }

  // Texto misto (ao lado de elementos) vira span com o retângulo
  // real do glifo e a tipografia herdada do pai.
  function buildTextSpan(
    textNode: Node,
    parentStyle: CSSStyleDeclaration,
    parentHidden: boolean,
  ): CaptureNode {
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const rect = range.getBoundingClientRect();
    const span: CaptureNode = {
      tag: "span",
      classes: [],
      styles: {
        color: parentStyle.color,
        "font-family": parentStyle.fontFamily,
        "font-size": parentStyle.fontSize,
        "font-weight": parentStyle.fontWeight,
        "line-height": parentStyle.lineHeight,
        "letter-spacing": parentStyle.letterSpacing,
        "white-space": parentStyle.whiteSpace,
        visibility: parentStyle.visibility,
        "text-transform": parentStyle.textTransform,
        "overflow-wrap": parentStyle.overflowWrap,
        "word-break": parentStyle.wordBreak,
        display: "inline",
      },
      rect:
        parentHidden || (rect.width === 0 && rect.height === 0)
          ? { ...ZERO_BOX }
          : documentBox(rect),
      text: lineBrokenText(
        textNode,
        parentStyle.whiteSpace,
        parentStyle.lineHeight,
      ),
      children: [],
    };
    if (parentHidden || isVisibilityHidden(parentStyle)) span.hidden = true;
    return span;
  }

  const isVisibilityHidden = (style: CSSStyleDeclaration): boolean =>
    style.visibility === "hidden" || style.visibility === "collapse";

  function buildNode(element: Element, state: WalkState): CaptureNode | null {
    const tag = element.tagName.toLowerCase();
    if (SKIPPED_TAGS.has(tag)) return null;

    const computed = getComputedStyle(element);
    const measured = element.getBoundingClientRect();
    const displayNone = computed.display === "none";
    // display:none não tem caixa: 0,0,0,0 sempre, sem somar scroll.
    // O mesmo vale para descendente oculto já sem tamanho.
    const box: Box =
      displayNone ||
      (state.ancestorHidden && measured.width === 0 && measured.height === 0)
        ? { ...ZERO_BOX }
        : documentBox(measured);

    // Oculto "duro" propaga para os filhos: ancestral oculto,
    // display:none, clone de captura, dialog fechado. [hidden] com
    // display forçado está visível — manda o computed.
    const hidden =
      state.ancestorHidden ||
      displayNone ||
      element.hasAttribute("data-briefingjs-clone") ||
      (tag === "dialog" && !(element as HTMLDialogElement).open);
    // Fora do documento (inteiro acima/à esquerda da origem):
    // oculto, mas sem propagar — filho pode voltar para dentro.
    const offDocument =
      !hidden && (box.x + box.width <= 0 || box.y + box.height <= 0);

    const childState: WalkState = {
      ancestorHidden: hidden,
      clip: clipForChildren(computed, box, state.clip, hidden),
    };

    const children: CaptureNode[] = [];
    const before = buildPseudo(element, "before", box);
    if (before) {
      if (hidden) before.hidden = true;
      children.push(before);
    }

    const hasElementChild = element.children.length > 0;
    const shadow = element.shadowRoot;
    // Shadow sem <slot>: o light DOM não renderiza (texto de
    // reserva sobrepunha o shadow). Com slot, o light DOM entra
    // como filho achatado, texto incluído.
    const shadowHasSlot = shadow
      ? Boolean(shadow.querySelector("slot"))
      : false;

    const appendChildren = (root: Node, textAsSpan: boolean): void => {
      for (const child of root.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = collapseWhitespace(child.textContent ?? "");
          if (text && (hasElementChild || textAsSpan)) {
            children.push(buildTextSpan(child, computed, hidden));
          }
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const converted = buildNode(child as Element, childState);
          if (converted) children.push(converted);
        }
      }
    };
    if (tag !== "canvas") {
      if (!shadow || shadowHasSlot) appendChildren(element, Boolean(shadow));
      if (shadow) appendChildren(shadow, false);
    }

    const after = buildPseudo(element, "after", box);
    if (after) {
      if (hidden) after.hidden = true;
      children.push(after);
    }

    const realSiblings = children.filter(
      (child) => child !== before && child !== after,
    );
    placePseudo(before, "before", element, computed, box, realSiblings);
    placePseudo(after, "after", element, computed, box, realSiblings);

    const node: CaptureNode = {
      tag,
      classes: [...element.classList],
      styles: filteredStyles(computed),
      rect: box,
      children,
    };
    if (element.id) node.id = element.id;
    if (hidden || offDocument || isVisibilityHidden(computed))
      node.hidden = true;

    // Texto direto só quando ele é o conteúdo inteiro; misto já
    // virou span acima.
    const directText = [...element.childNodes]
      .filter((child) => child.nodeType === Node.TEXT_NODE)
      .map((child) =>
        lineBrokenText(child, computed.whiteSpace, computed.lineHeight),
      )
      .filter(Boolean)
      .join(" ");
    if (directText && !hasElementChild && !shadow) node.text = directText;
    if (tag === "img") {
      const image = element as HTMLImageElement;
      node.text = image.alt || image.getAttribute("src") || "";
    }
    if (tag === "input" || tag === "textarea") {
      const field = element as HTMLInputElement | HTMLTextAreaElement;
      const value = field.value || field.placeholder;
      if (value) node.text = value;
    }

    const attributes: Record<string, string> = {};
    for (const attribute of element.attributes) {
      if (
        attribute.name.startsWith("data-") ||
        KEPT_ATTRIBUTES.has(attribute.name)
      ) {
        attributes[attribute.name] = attribute.value;
      }
    }
    if (!hidden) {
      const mark = clippedMark(box, state.clip);
      if (mark) attributes["data-briefingjs-clipped"] = mark;
    }
    if (Object.keys(attributes).length) node.attributes = attributes;
    return node;
  }

  // --- Theme só do projeto --------------------------------------------------
  //
  // Variável de biblioteca (@layer theme/properties do Tailwind,
  // --tw-*, Monaco, Radix) é separada e contada, nunca varrida
  // como theme. Override sem layer do projeto promove a variável.

  type ThemeTarget = "base" | "light" | "dark";
  interface VarDeclaration {
    name: string;
    value: string;
    target: ThemeTarget;
    fromLibrary: boolean;
    evidence: string;
    layer: string | null;
  }

  const LIGHT_MARKER =
    /\[data-(?:tema|theme|mode|color-scheme)\s*=\s*["']?(?:claro|light)["']?\]|\.(?:light|claro)\b/i;
  const DARK_MARKER =
    /\[data-(?:tema|theme|mode|color-scheme)\s*=\s*["']?(?:escuro|dark)["']?\]|\.(?:dark|escuro)\b/i;
  const LIBRARY_PREFIX = /^--(tw|vscode|monaco|radix)-/;
  const LIBRARY_LAYER = /^(theme|properties)(\.|$)/;
  const BASE_SELECTORS = new Set([":root", "html", ":host"]);

  // Para onde uma declaração conta: marcador de tema no seletor ou
  // @media prefers-color-scheme envolvente; :root/html/:host é a
  // base; o resto só entra se for layer de biblioteca (para ser
  // contado como separado).
  function classifyTarget(
    selector: string,
    scheme: "light" | "dark" | null,
    layer: string | null,
  ): ThemeTarget | null {
    if (scheme === "light" || LIGHT_MARKER.test(selector)) return "light";
    if (scheme === "dark" || DARK_MARKER.test(selector)) return "dark";
    if (BASE_SELECTORS.has(selector)) return "base";
    if (layer && LIBRARY_LAYER.test(layer)) return "base";
    return null;
  }

  // Percorre as folhas coletando toda declaração de custom
  // property relevante, com a evidência de origem de cada uma.
  function collectDeclarations(): VarDeclaration[] {
    const declarations: VarDeclaration[] = [];

    const visitRules = (
      rules: CSSRuleList,
      scheme: "light" | "dark" | null,
      layer: string | null,
    ): void => {
      for (const rule of rules) {
        // Regra de estilo também tem cssRules (nesting, vazio): só
        // desce em regra de grupo, sem selectorText.
        const group = rule as CSSGroupingRule & { name?: string };
        const styleRule = rule as CSSStyleRule;
        if (group.cssRules && !styleRule.selectorText) {
          const media = /prefers-color-scheme\s*:\s*(dark|light)/i.exec(
            (rule as CSSMediaRule).conditionText || "",
          );
          const nestedLayer = group.name
            ? layer
              ? `${layer}.${group.name}`
              : group.name
            : layer;
          visitRules(
            group.cssRules,
            media ? (media[1] === "dark" ? "dark" : "light") : scheme,
            nestedLayer,
          );
          continue;
        }
        if (!styleRule.selectorText || !styleRule.style) continue;

        const variables = [...styleRule.style].filter((name) =>
          name.startsWith("--"),
        );
        if (!variables.length) continue;

        for (const rawSelector of styleRule.selectorText.split(",")) {
          const selector = rawSelector.trim();
          const target = classifyTarget(selector, scheme, layer);
          if (!target) continue;
          for (const name of variables) {
            const libraryByPrefix = LIBRARY_PREFIX.test(name);
            const libraryByLayer = Boolean(layer && LIBRARY_LAYER.test(layer));
            declarations.push({
              name,
              value: styleRule.style.getPropertyValue(name).trim(),
              target,
              fromLibrary: libraryByPrefix || libraryByLayer,
              evidence: libraryByPrefix
                ? "namespace de library"
                : libraryByLayer
                  ? `@layer ${layer} (gerada por library no CSS buildado)`
                  : layer
                    ? `@layer ${layer} do CSS capturado`
                    : ":root sem layer no CSS capturado",
              layer,
            });
          }
        }
      }
    };

    for (const sheet of document.styleSheets) {
      try {
        visitRules(sheet.cssRules, null, null);
      } catch {
        // Folha cross-origin: ilegível, fica de fora.
      }
    }
    return declarations;
  }

  function buildTheme(declarations: VarDeclaration[]): RouteCapture["theme"] {
    const byName = new Map<string, VarDeclaration[]>();
    for (const declaration of declarations) {
      const list = byName.get(declaration.name) ?? [];
      list.push(declaration);
      byName.set(declaration.name, list);
    }

    const buckets: Record<ThemeTarget, Record<string, string>> = {
      base: {},
      light: {},
      dark: {},
    };
    const origins: Record<string, string> = {};
    const libraryVars: string[] = [];
    let hasLight = false;
    let hasDark = false;

    for (const [name, list] of byName) {
      // Cascata: declaração sem layer vence declaração em layer,
      // independente da ordem das folhas (ordenação estável).
      const cascaded = [...list].sort(
        (a, b) => (a.layer ? 0 : 1) - (b.layer ? 0 : 1),
      );
      const fromProject = cascaded.filter((entry) => !entry.fromLibrary);
      if (!fromProject.length) {
        libraryVars.push(name);
        continue;
      }
      for (const entry of fromProject) {
        buckets[entry.target][name] = entry.value;
        if (entry.target === "light") hasLight = true;
        if (entry.target === "dark") hasDark = true;
      }
      const winner = fromProject[fromProject.length - 1] as VarDeclaration;
      origins[name] = list.some((entry) => entry.fromLibrary)
        ? `${winner.evidence}; sobrescreve default de library`
        : winner.evidence;
    }
    libraryVars.sort();

    const extras: Partial<RouteCapture["theme"]> = {};
    if (Object.keys(origins).length) extras.origins = origins;
    if (libraryVars.length) extras.libraryVars = libraryVars;

    // Só um lado declarado: o outro é a base pura e o padrão é o
    // lado sem marcador. Nenhum lado: dark vazio.
    if (hasLight && !hasDark) {
      return {
        light: { ...buckets.base, ...buckets.light },
        dark: { ...buckets.base },
        defaultMode: "dark",
        ...extras,
      };
    }
    if (hasDark && !hasLight) {
      return {
        light: { ...buckets.base },
        dark: { ...buckets.base, ...buckets.dark },
        defaultMode: "light",
        ...extras,
      };
    }
    if (hasLight && hasDark) {
      return {
        light: { ...buckets.base, ...buckets.light },
        dark: { ...buckets.base, ...buckets.dark },
        defaultMode: "light",
        ...extras,
      };
    }
    return {
      light: { ...buckets.base },
      dark: {},
      defaultMode: "light",
      ...extras,
    };
  }

  // --- Análise crua para o relatório -----------------------------------------

  function buildAnalysis(): NonNullable<RouteCapture["analysis"]> {
    const meta: Record<string, string> = {};
    for (const element of document.querySelectorAll("meta")) {
      const key =
        element.getAttribute("property") || element.getAttribute("name");
      const content = element.getAttribute("content");
      if (key && content) meta[key] = content;
    }

    const resources = performance.getEntriesByType("resource").map((entry) => {
      const resource = entry as PerformanceResourceTiming;
      return {
        name: resource.name,
        kind: resource.initiatorType || "outro",
        bytes: resource.transferSize || resource.encodedBodySize || 0,
      };
    });

    let rules = 0;
    let hoverRules = 0;
    let reducedMotion = false;
    const breakpoints = new Set<number>();
    const animations = new Set<string>();

    const visitRules = (ruleList: CSSRuleList): void => {
      for (const rule of ruleList) {
        const group = rule as CSSGroupingRule & { name?: string };
        const styleRule = rule as CSSStyleRule;
        if (group.cssRules && !styleRule.selectorText) {
          const condition = (rule as CSSMediaRule).conditionText || "";
          if (condition.includes("prefers-reduced-motion"))
            reducedMotion = true;
          for (const match of condition.matchAll(
            /(?:min|max)-width:\s*([\d.]+)px/g,
          )) {
            breakpoints.add(Number(match[1]));
          }
          // CSSRule.KEYFRAMES_RULE === 7.
          if (group.name && rule.type === 7) animations.add(group.name);
          visitRules(group.cssRules);
          continue;
        }
        rules += 1;
        if (styleRule.selectorText?.includes(":hover")) hoverRules += 1;
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        visitRules(sheet.cssRules);
      } catch {
        // Folha cross-origin: ilegível, fica de fora.
      }
    }

    return {
      meta,
      resources,
      css: {
        sheets: document.styleSheets.length,
        rules,
        hoverRules,
        reducedMotion,
        breakpoints: [...breakpoints].sort((a, b) => a - b),
        animations: [...animations],
      },
    };
  }

  // --- Montagem --------------------------------------------------------------

  const root = buildNode(document.body, { ancestorHidden: false, clip: null });
  // Fundo só no <html>: body transparente não vira frame preto.
  if (root && isTransparent(root.styles["background-color"])) {
    const htmlBackground = getComputedStyle(
      document.documentElement,
    ).backgroundColor;
    if (!isTransparent(htmlBackground)) {
      root.styles["background-color"] = htmlBackground;
    }
  }

  return {
    title: document.title,
    root: root as CaptureNode,
    theme: buildTheme(collectDeclarations()),
    analysis: buildAnalysis(),
  };
}

// Assenta a página antes de extrair: fontes prontas, rolagem até o
// fim (dispara IntersectionObserver/.revela e lazy-load) e volta
// para o topo. Sem isso o que está abaixo da dobra sai opacity 0.
async function settlePage(): Promise<void> {
  try {
    // Teto de 5s: fonte travada na rede mantém fonts.ready
    // pendente pra sempre e pendurava a captura (CI do PR #34).
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  } catch {
    // Sem Font Loading API: segue sem esperar fonte.
  }
  const height = document.documentElement.scrollHeight;
  const step = Math.max(300, window.innerHeight * 0.8);
  for (let y = 0; y < height; y += step) {
    window.scrollTo(0, y);
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  window.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 350));
}

// Captura da base nasce fechada: menu/popover aberto (persistido
// ou foco/hover residual) não vaza para o frame sem estado. Escape
// pelo handler do site, popover pela API, gatilho aria-haspopup
// ainda expandido recebe o clique de fechar. Dialog/details ficam.
async function resetBaseState(): Promise<void> {
  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms));

  const escapeTargets = [
    document.activeElement,
    document.body,
    document.documentElement,
  ];
  for (const target of escapeTargets) {
    if (!target) continue;
    for (const type of ["keydown", "keyup"]) {
      target.dispatchEvent(
        new KeyboardEvent(type, {
          key: "Escape",
          code: "Escape",
          bubbles: true,
        }),
      );
    }
  }
  document.documentElement.dispatchEvent(
    new MouseEvent("mouseout", { bubbles: true }),
  );
  await wait(60);

  for (const element of document.querySelectorAll("[popover]")) {
    try {
      if (element.matches(":popover-open")) {
        (element as HTMLElement & { hidePopover(): void }).hidePopover();
      }
    } catch {
      // Popover já fechado ou sem suporte: nada a fazer.
    }
  }
  const expandedTriggers = document.querySelectorAll(
    '[aria-haspopup][aria-expanded="true"]',
  );
  for (const trigger of expandedTriggers) {
    try {
      (trigger as HTMLElement).click();
    } catch {
      // Gatilho que não aceita clique programático: segue.
    }
  }
  await wait(60);

  try {
    (document.activeElement as HTMLElement | null)?.blur?.();
  } catch {
    // Sem foco para tirar.
  }
  window.scrollTo(0, 0);
  await wait(60);
}

// Serializa uma função autossuficiente (com argumento opcional em
// JSON) para avaliação na página, igual nos dois transportes.
function pageExpression<Arg>(fn: (arg: Arg) => unknown, arg?: Arg): string {
  return arg === undefined
    ? `(${fn.toString()})()`
    : `(${fn.toString()})(${JSON.stringify(arg)})`;
}

// Lista única (CSS_PROPERTIES): extrator daqui, do nitro e a
// cascata sem navegador capturam exatamente as mesmas props.
const EXTRACT_EXPRESSION = pageExpression(extractPage, {
  properties: [...CSS_PROPERTIES],
});
const SETTLE_EXPRESSION = pageExpression(settlePage);
const RESET_EXPRESSION = pageExpression(resetBaseState);

// ---------------------------------------------------------------------------
// Transporte: o que muda entre Playwright e CDP
// ---------------------------------------------------------------------------

export interface Capturer {
  type: "playwright" | "cdp";
  capture(
    url: string,
    size: { width: number; height: number },
  ): Promise<RouteCapture>;
  close(): Promise<void> | void;
}

// Superfície mínima que o pipeline exige de um motor de navegador:
// navegar já no tamanho certo, avaliar expressão na página e
// encerrar. Cada motor implementa isto do seu jeito.
interface PageTransport {
  navigate(url: string, size: { width: number; height: number }): Promise<void>;
  evaluate<T>(expression: string): Promise<T>;
  dispose(): Promise<void> | void;
}

// Pipeline único de captura, independente do motor.
async function runCapture(
  transport: PageTransport,
  url: string,
  size: { width: number; height: number },
): Promise<RouteCapture> {
  await transport.navigate(url, size);
  await transport.evaluate(SETTLE_EXPRESSION);
  await transport.evaluate(RESET_EXPRESSION);
  const result = await transport.evaluate<RouteCapture>(EXTRACT_EXPRESSION);
  if (!result?.root) throw new Error(`captureMode vazia em ${url}`);
  return result;
}

// Base comum dos dois capturadores: só delega para o transporte.
abstract class TransportCapturer implements Capturer {
  abstract type: "playwright" | "cdp";
  protected constructor(private readonly transport: PageTransport) {}

  capture(
    url: string,
    size: { width: number; height: number },
  ): Promise<RouteCapture> {
    return runCapture(this.transport, url, size);
  }

  close(): Promise<void> | void {
    return this.transport.dispose();
  }
}

// ---------------------------------------------------------------------------
// Playwright (dependência opcional, resolvida em runtime)
// ---------------------------------------------------------------------------

interface PlaywrightPage {
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  goto(
    url: string,
    options: { waitUntil: string; timeout: number },
  ): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
  close(): Promise<void>;
}

interface PlaywrightBrowser {
  newPage(): Promise<PlaywrightPage>;
  close(): Promise<void>;
}

interface PlaywrightModule {
  chromium: {
    launch(options: {
      args: string[];
      executablePath?: string;
    }): Promise<PlaywrightBrowser>;
    executablePath(): string;
  };
}

class PlaywrightTransport implements PageTransport {
  constructor(
    private readonly browser: PlaywrightBrowser,
    private readonly page: PlaywrightPage,
  ) {}

  async navigate(
    url: string,
    size: { width: number; height: number },
  ): Promise<void> {
    await this.page.setViewportSize({ width: size.width, height: size.height });
    await this.page.goto(url, { waitUntil: "load", timeout: 30000 });
  }

  async evaluate<T>(expression: string): Promise<T> {
    return (await this.page.evaluate(expression)) as T;
  }

  async dispose(): Promise<void> {
    await this.page.close().catch(() => undefined);
    await this.browser.close().catch(() => undefined);
  }
}

export class PlaywrightCapturer extends TransportCapturer {
  type = "playwright" as const;

  private constructor(transport: PlaywrightTransport) {
    super(transport);
  }

  static async open(): Promise<PlaywrightCapturer> {
    const specifier = "playwright";
    let module: PlaywrightModule;
    try {
      module = (await import(specifier)) as PlaywrightModule;
    } catch {
      throw new Error(
        "playwright não instalado (bun add -d playwright && playwright install chromium)",
      );
    }

    let browser: PlaywrightBrowser;
    try {
      const executable = process.env.BRIEFING_CHROME ?? process.env.CHROME_PATH;
      browser = await module.chromium.launch({
        args: ["--no-sandbox", "--disable-gpu"],
        ...(executable && existsSync(executable)
          ? { executablePath: executable }
          : {}),
      });
    } catch (error) {
      throw new Error(
        `Chromium do Playwright não abriu (${String(error).slice(0, 200)}); ` +
          "rode: playwright install chromium",
      );
    }

    const page = await browser.newPage();
    return new PlaywrightCapturer(new PlaywrightTransport(browser, page));
  }
}

// ---------------------------------------------------------------------------
// CDP direto no Chromium/Chrome da máquina
// ---------------------------------------------------------------------------

// Conexão CDP mínima: requisição/resposta por id sobre WebSocket.
// Eventos do protocolo (sem id) são ignorados — o pipeline espera
// por tempo, não por evento.
class CdpConnection {
  private nextId = 1;
  private readonly waiting = new Map<number, (response: CdpMessage) => void>();

  constructor(private readonly socket: WebSocket) {
    socket.addEventListener("message", (event) => {
      const response = JSON.parse(String(event.data)) as CdpMessage;
      if (response.id === undefined) return;
      this.waiting.get(response.id)?.(response);
      this.waiting.delete(response.id);
    });
  }

  request(method: string, params: CdpParams = {}): Promise<CdpMessage> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate<T>(expression: string): Promise<T> {
    const response = await this.request("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    const result = response.result?.result as { value?: T } | undefined;
    return result?.value as T;
  }

  close(): void {
    this.socket.close();
  }
}

class CdpTransport implements PageTransport {
  constructor(
    private readonly browserProcess: ChildProcess,
    private readonly connection: CdpConnection,
  ) {}

  async navigate(
    url: string,
    size: { width: number; height: number },
  ): Promise<void> {
    await this.connection.request("Emulation.setDeviceMetricsOverride", {
      width: size.width,
      height: size.height,
      deviceScaleFactor: 1,
      mobile: size.width < 600,
    });
    await this.connection.request("Page.navigate", { url });
    // Sem evento de load assinado: espera fixa pela navegação.
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }

  evaluate<T>(expression: string): Promise<T> {
    return this.connection.evaluate<T>(expression);
  }

  dispose(): void {
    this.connection.close();
    this.browserProcess.kill();
  }
}

// Sobe o navegador headless e espera a porta de depuração responder
// com o alvo da aba inicial.
async function launchHeadlessBrowser(
  binary: string,
): Promise<{ browserProcess: ChildProcess; socketUrl: string }> {
  const port = await freePort();
  const browserProcess = spawn(
    binary,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      `--remote-debugging-port=${port}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const targets = (await (
        await fetch(`http://127.0.0.1:${port}/json/list`)
      ).json()) as { webSocketDebuggerUrl?: string }[];
      const socketUrl = targets[0]?.webSocketDebuggerUrl;
      if (socketUrl) return { browserProcess, socketUrl };
    } catch {
      // Porta ainda não abriu: tenta de novo até o prazo.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  browserProcess.kill();
  throw new Error("browser não abriu a porta de depuração");
}

function connectSocket(socketUrl: string): Promise<WebSocket> {
  const socket = new WebSocket(socketUrl);
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener(
      "error",
      () => reject(new Error("CDP não conectou")),
      { once: true },
    );
  });
}

export class CdpCapturer extends TransportCapturer {
  type = "cdp" as const;

  private constructor(transport: CdpTransport) {
    super(transport);
  }

  static async open(binary: string): Promise<CdpCapturer> {
    const { browserProcess, socketUrl } = await launchHeadlessBrowser(binary);
    const socket = await connectSocket(socketUrl);
    const connection = new CdpConnection(socket);
    await connection.request("Page.enable");
    return new CdpCapturer(new CdpTransport(browserProcess, connection));
  }
}
