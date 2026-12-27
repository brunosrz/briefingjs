// Captura renderizada com navegador de verdade: Playwright
// (Chromium) primeiro, Chromium/Chrome da máquina via CDP depois.
// Retângulos e computed styles reais — é o que fecha o abismo para
// o Export to Figma. Sem navegador, quem chama cai para o
// fetch+parse (capture.ts), mas nunca em silêncio: a prova exige
// navegador e falha se não houver.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { CSS_PROPERTIES } from "../core/css.js";
import type { CaptureNode } from "../core/model.js";
import { freePort } from "../core/server.js";
import type { RouteCapture } from "./capture.js";

const BROWSER_CANDIDATES = [
  process.env.BRIEFING_CHROME,
  process.env.CHROME_PATH,
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export function findBrowser(): string | null {
  for (const candidate of BROWSER_CANDIDATES) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

// Extrator avaliado na página: árvore com retângulo, computed
// style (sem os defaults, para o bundle não explodir), texto misto
// na ordem, pseudo-elementos com conteúdo/fundo e theme
// classificado pelo marcador, igual ao caminho fetch. Os campos
// do nó são os do modelo serializado (português); o código, inglês.
const EXTRACTOR = `(() => {
  const props = ${JSON.stringify([
    ...CSS_PROPERTIES,
    "justify-items",
    "align-content",
    "grid-auto-flow",
    "grid-auto-columns",
    "grid-auto-rows",
    "overflow-wrap",
    "word-break",
    "text-overflow",
    "object-position",
  ])};
  const ignored = new Set(["script", "style", "link", "meta", "noscript", "head", "title"]);
  const useful = ["src", "alt", "href", "placeholder", "type", "value", "rows", "viewBox", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points", "width", "height", "fill-rule", "role", "aria-label", "title", "name"];
  const defaults = new Set(["", "none", "normal", "auto", "static", "visible", "0px", "1"]);
  // Valor com cara de default mas semântico (overflow-x:auto do
  // trilho era descartado como "auto"): nunca sai do bundle.
  const keepAlways = new Set([
    "display", "position", "overflow", "overflow-x", "overflow-y",
    "white-space", "visibility", "opacity", "z-index",
    "min-width", "min-height", "max-width", "max-height",
    "flex-basis", "flex-shrink", "width", "height",
    "top", "right", "bottom", "left",
    "grid-template-columns", "grid-template-rows",
    "grid-auto-columns", "grid-auto-rows",
    "align-items", "align-self", "align-content",
    "justify-content", "justify-self", "justify-items", "place-items",
    "text-transform", "letter-spacing", "line-height", "transform",
    "overflow-wrap", "word-break", "text-overflow",
  ]);
  function stylesOf(computed) {
    const styles = {};
    for (const property of props) {
      const value = computed.getPropertyValue(property).trim();
      if (!value) continue;
      if (defaults.has(value) && !keepAlways.has(property)) continue;
      styles[property] = value;
    }
    return styles;
  }
  function pseudoNode(element, which, parentRect) {
    let computed;
    try { computed = getComputedStyle(element, "::" + which); } catch { return null; }
    const content = computed.content;
    const hasContent = content && content !== "none" && content !== "normal";
    const hasBackground = computed.backgroundImage !== "none" ||
      (computed.backgroundColor !== "rgba(0, 0, 0, 0)" &&
        computed.backgroundColor !== "transparent");
    const width = parseFloat(computed.width) || 0;
    const height = parseFloat(computed.height) || 0;
    if ((!hasContent && !hasBackground) || (width === 0 && height === 0)) return null;
    if (computed.display === "none") return null;
    const text = hasContent ? content.replace(/^["']|["']$/g, "") : "";
    const left = parseFloat(computed.left);
    const top = parseFloat(computed.top);
    const node = {
      tag: "::" + which,
      classes: [],
      estilos: stylesOf(computed),
      retangulo: {
        x: parentRect.x + (Number.isFinite(left) ? left : (parentRect.largura - width) / 2),
        y: parentRect.y + (Number.isFinite(top) ? top : (parentRect.altura - height) / 2),
        largura: width,
        altura: height,
      },
      filhos: [],
      atributos: { "data-pseudo": which },
    };
    if (text && text !== '""') node.texto = text;
    return node;
  }
  // Pseudo-elemento não tem getBoundingClientRect: a posição sai
  // do layout do pai. Centralizar no pai punha o ponto do
  // monograma no centro do terminal, o cursor no meio do texto, as
  // bolinhas da janela sobre o título e o ▶ sobre "Rodar" no Figma
  // real. Absoluto usa left/right/top/bottom; em fluxo, ::before é
  // o primeiro item e ::after o último (flex linha/coluna, bloco,
  // inline), com margem, gap, padding e alinhamento do pai.
  function placePseudo(node, which, element, parentStyle, parentRect, siblings) {
    if (!node) return;
    let style;
    try { style = getComputedStyle(element, "::" + which); } catch { return; }
    const width = node.retangulo.largura;
    const height = node.retangulo.altura;
    if (parentRect.largura === 0 && parentRect.altura === 0) {
      node.retangulo = { x: 0, y: 0, largura: width, altura: height };
      return;
    }
    const px = (value) => {
      const parsed = parseFloat(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const margin = {
      left: px(style.marginLeft), right: px(style.marginRight),
      top: px(style.marginTop), bottom: px(style.marginBottom),
    };
    const padding = {
      left: px(parentStyle.paddingLeft), right: px(parentStyle.paddingRight),
      top: px(parentStyle.paddingTop), bottom: px(parentStyle.paddingBottom),
    };
    const border = {
      left: px(parentStyle.borderLeftWidth), right: px(parentStyle.borderRightWidth),
      top: px(parentStyle.borderTopWidth), bottom: px(parentStyle.borderBottomWidth),
    };
    const content = {
      x: parentRect.x + border.left + padding.left,
      y: parentRect.y + border.top + padding.top,
      width: Math.max(0, parentRect.largura - border.left - border.right - padding.left - padding.right),
      height: Math.max(0, parentRect.altura - border.top - border.bottom - padding.top - padding.bottom),
    };
    const display = parentStyle.display;
    const isFlex = display === "flex" || display === "inline-flex";
    const isGrid = display === "grid" || display === "inline-grid";
    const rowDirection = parentStyle.flexDirection !== "column" &&
      parentStyle.flexDirection !== "column-reverse";
    const align = parentStyle.alignItems;
    const justify = parentStyle.justifyContent;
    const placeItems = parentStyle.placeItems || "";
    const centeredCross = align === "center" || placeItems.includes("center");
    const endCross = align === "flex-end" || align === "end";
    // Texto direto do pai (botão "Rodar" sem elemento filho): o
    // Range dá o retângulo real do glifo.
    let textRect = null;
    for (const child of element.childNodes) {
      if (child.nodeType !== 3 || !child.textContent.trim()) continue;
      try {
        const range = document.createRange();
        range.selectNodeContents(child);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0) {
          textRect = {
            x: rect.x + window.scrollX, y: rect.y + window.scrollY,
            largura: rect.width, altura: rect.height,
          };
        }
      } catch {}
      break;
    }
    const siblingRects = siblings
      .filter((sibling) => !sibling.oculto && sibling.retangulo &&
        (sibling.retangulo.largura > 0 || sibling.retangulo.altura > 0))
      .map((sibling) => sibling.retangulo);
    if (textRect && siblingRects.length === 0) siblingRects.push(textRect);
    const rightEdge = siblingRects.length
      ? Math.max(...siblingRects.map((rect) => rect.x + rect.largura)) : null;
    const bottomEdge = siblingRects.length
      ? Math.max(...siblingRects.map((rect) => rect.y + rect.altura)) : null;
    const gapX = px(parentStyle.columnGap);
    const gapY = px(parentStyle.rowGap);
    let x = null;
    let y = null;
    if (style.position === "absolute" || style.position === "fixed") {
      const left = parseFloat(style.left);
      const right = parseFloat(style.right);
      const top = parseFloat(style.top);
      const bottom = parseFloat(style.bottom);
      if (Number.isFinite(left)) x = parentRect.x + border.left + left + margin.left;
      else if (Number.isFinite(right))
        x = parentRect.x + parentRect.largura - border.right - right - width - margin.right;
      if (Number.isFinite(top)) y = parentRect.y + border.top + top + margin.top;
      else if (Number.isFinite(bottom))
        y = parentRect.y + parentRect.altura - border.bottom - bottom - height - margin.bottom;
      // Sem left/right (anel do hero): o grid/flex do pai centra.
      if (x === null)
        x = justify === "center" || placeItems.includes("center") || isGrid
          ? parentRect.x + (parentRect.largura - width) / 2
          : content.x + margin.left;
      if (y === null)
        y = centeredCross || isGrid
          ? parentRect.y + (parentRect.altura - height) / 2
          : content.y + margin.top;
    } else if (isFlex && rowDirection) {
      if (which === "before") {
        x = content.x + margin.left;
        if (justify === "center" && rightEdge !== null) {
          const total = rightEdge - content.x + gapX + width + margin.left + margin.right;
          x = content.x + Math.max(0, (content.width - total) / 2) + margin.left;
        } else if ((justify === "flex-end" || justify === "end") && rightEdge !== null) {
          x = content.x + content.width - (rightEdge - content.x) - gapX - width - margin.right;
        }
      } else {
        x = rightEdge !== null
          ? rightEdge + gapX + margin.left
          : content.x + margin.left;
        if (justify === "center" && rightEdge === null)
          x = content.x + (content.width - width) / 2;
      }
      y = centeredCross
        ? content.y + (content.height - height) / 2
        : endCross
          ? content.y + content.height - height - margin.bottom
          : content.y + margin.top;
    } else if (isFlex) {
      y = which === "before"
        ? content.y + margin.top
        : bottomEdge !== null
          ? bottomEdge + gapY + margin.top
          : content.y + margin.top;
      x = centeredCross
        ? content.x + (content.width - width) / 2
        : endCross
          ? content.x + content.width - width - margin.right
          : content.x + margin.left;
    } else if (isGrid) {
      x = placeItems.includes("center") || justify === "center"
        ? content.x + (content.width - width) / 2
        : content.x + margin.left;
      y = centeredCross
        ? content.y + (content.height - height) / 2
        : content.y + margin.top;
    } else if (style.display === "block" || style.display === "list-item") {
      // Bloco em fluxo (cursor do terminal): depois do conteúdo.
      x = content.x + margin.left;
      y = which === "before"
        ? content.y + margin.top
        : bottomEdge !== null
          ? bottomEdge + margin.top
          : content.y + margin.top;
    } else {
      // Inline: ::before antes do texto, ::after depois dele.
      if (which === "before") {
        x = content.x + margin.left;
        y = siblingRects.length
          ? siblingRects[0].y + Math.max(0, (siblingRects[0].altura - height) / 2)
          : content.y + margin.top;
      } else {
        x = rightEdge !== null ? rightEdge + margin.left : content.x + margin.left;
        y = siblingRects.length
          ? siblingRects[0].y + Math.max(0, (siblingRects[0].altura - height) / 2)
          : content.y + margin.top;
      }
    }
    node.retangulo = { x, y, largura: width, altura: height };
  }
  // context.hidden: ancestral display:none/clone propaga oculto;
  // context.clip: recorte de overflow do ancestral, marcado no nó.
  function convert(element, context) {
    const ctx = context ?? { hidden: false, clip: null };
    const tag = element.tagName.toLowerCase();
    if (ignored.has(tag)) return null;
    const computed = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const displayNone = computed.display === "none";
    // display:none não tem caixa: 0,0,0,0 sempre, sem somar scroll.
    const retangulo = displayNone || (ctx.hidden && rect.width === 0 && rect.height === 0)
      ? { x: 0, y: 0, largura: 0, altura: 0 }
      : {
          x: rect.x + window.scrollX,
          y: rect.y + window.scrollY,
          largura: rect.width,
          altura: rect.height,
        };
    const isClone = Boolean(element.hasAttribute?.("data-briefing-clone"));
    const hardHidden = ctx.hidden || displayNone || isClone ||
      (tag === "dialog" && !element.open);
    const offDocument = !hardHidden &&
      (retangulo.x + retangulo.largura <= 0 || retangulo.y + retangulo.altura <= 0);
    const clipsAxis = (value) =>
      value === "hidden" || value === "clip" || value === "auto" || value === "scroll";
    let clip = ctx.clip;
    if (!hardHidden && (clipsAxis(computed.overflowX) || clipsAxis(computed.overflowY))) {
      clip = {
        x1: clipsAxis(computed.overflowX) ? Math.max(ctx.clip?.x1 ?? -Infinity, retangulo.x) : (ctx.clip?.x1 ?? -Infinity),
        x2: clipsAxis(computed.overflowX) ? Math.min(ctx.clip?.x2 ?? Infinity, retangulo.x + retangulo.largura) : (ctx.clip?.x2 ?? Infinity),
        y1: clipsAxis(computed.overflowY) ? Math.max(ctx.clip?.y1 ?? -Infinity, retangulo.y) : (ctx.clip?.y1 ?? -Infinity),
        y2: clipsAxis(computed.overflowY) ? Math.min(ctx.clip?.y2 ?? Infinity, retangulo.y + retangulo.altura) : (ctx.clip?.y2 ?? Infinity),
      };
    }
    const childContext = { hidden: hardHidden, clip };
    const filhos = [];
    const before = pseudoNode(element, "before", retangulo);
    if (before) {
      if (hardHidden) before.oculto = true;
      filhos.push(before);
    }
    const hasElementChild = element.children.length > 0;
    // Shadow sem <slot>: light DOM não renderiza (texto de reserva
    // sobrepunha o shadow). Com slot, entra como filho achatado.
    const shadow = element.shadowRoot ?? null;
    const shadowHasSlot = shadow ? Boolean(shadow.querySelector("slot")) : false;
    const convertChildren = (root, textAsSpan) => {
      for (const child of root.childNodes) {
        if (child.nodeType === 3) {
          const text = child.textContent.replace(/\\s+/g, " ").trim();
          if (text && (hasElementChild || textAsSpan)) {
            const range = document.createRange();
            range.selectNodeContents(child);
            const textRect = range.getBoundingClientRect();
            const span = {
              tag: "span",
              classes: [],
              estilos: {
                color: computed.color,
                "font-family": computed.fontFamily,
                "font-size": computed.fontSize,
                "font-weight": computed.fontWeight,
                "line-height": computed.lineHeight,
                "letter-spacing": computed.letterSpacing,
                "white-space": computed.whiteSpace,
                visibility: computed.visibility,
                "text-transform": computed.textTransform,
                "overflow-wrap": computed.overflowWrap,
                "word-break": computed.wordBreak,
                display: "inline",
              },
              retangulo: hardHidden || (textRect.width === 0 && textRect.height === 0)
                ? { x: 0, y: 0, largura: 0, altura: 0 }
                : {
                    x: textRect.x + window.scrollX,
                    y: textRect.y + window.scrollY,
                    largura: textRect.width,
                    altura: textRect.height,
                  },
              texto: text,
              filhos: [],
            };
            if (hardHidden || computed.visibility === "hidden" || computed.visibility === "collapse")
              span.oculto = true;
            filhos.push(span);
          }
          continue;
        }
        if (child.nodeType !== 1) continue;
        const converted = convert(child, childContext);
        if (converted) filhos.push(converted);
      }
    };
    if (tag !== "canvas") {
      if (!shadow || shadowHasSlot) convertChildren(element, Boolean(shadow));
      if (shadow) convertChildren(shadow, false);
    }
    const after = pseudoNode(element, "after", retangulo);
    if (after) {
      if (hardHidden) after.oculto = true;
      filhos.push(after);
    }
    const realSiblings = filhos.filter((child) => child !== before && child !== after);
    placePseudo(before, "before", element, computed, retangulo, realSiblings);
    placePseudo(after, "after", element, computed, retangulo, realSiblings);
    const directText = [...element.childNodes]
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent)
      .join(" ").replace(/\\s+/g, " ").trim();
    const node = {
      tag,
      classes: [...element.classList],
      estilos: stylesOf(computed),
      retangulo,
      filhos,
    };
    if (element.id) node.id = element.id;
    // [hidden] com display forçado está visível: manda o computed.
    if (hardHidden || computed.visibility === "hidden" || computed.visibility === "collapse")
      node.oculto = true;
    if (offDocument) node.oculto = true;
    if (directText && !hasElementChild && !shadow) node.texto = directText;
    if (tag === "img") node.texto = element.alt || element.getAttribute("src") || "";
    if (tag === "input" || tag === "textarea") {
      const value = element.value || element.placeholder;
      if (value) node.texto = value;
    }
    const atributos = {};
    for (const attribute of element.attributes) {
      if (attribute.name.startsWith("data-") || useful.includes(attribute.name))
        atributos[attribute.name] = attribute.value;
    }
    if (!hardHidden && ctx.clip && retangulo.largura > 0 && retangulo.altura > 0) {
      // Tolerância de 1px: scroll fracionário do trilho marcava
      // partial o item inteiro visível por 0,4px.
      const eps = 1;
      const fullyOut = retangulo.x + retangulo.largura <= ctx.clip.x1 + eps ||
        retangulo.x >= ctx.clip.x2 - eps ||
        retangulo.y + retangulo.altura <= ctx.clip.y1 + eps ||
        retangulo.y >= ctx.clip.y2 - eps;
      const crosses = retangulo.x < ctx.clip.x1 - eps ||
        retangulo.x + retangulo.largura > ctx.clip.x2 + eps ||
        retangulo.y < ctx.clip.y1 - eps ||
        retangulo.y + retangulo.altura > ctx.clip.y2 + eps;
      if (fullyOut) atributos["data-briefing-clipped"] = "true";
      else if (crosses) atributos["data-briefing-clipped"] = "partial";
    }
    if (Object.keys(atributos).length) node.atributos = atributos;
    return node;
  }
  // Theme só do projeto: variável de biblioteca (@layer
  // theme/properties do Tailwind, --tw-*, Monaco, Radix) é
  // separada e contada, nunca varrida como theme. Override sem
  // layer do projeto promove a variável.
  const declarations = new Map();
  const lightMarker = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:claro|light)["']?\\]|\\.(?:light|claro)\\b/i;
  const darkMarker = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:escuro|dark)["']?\\]|\\.(?:dark|escuro)\\b/i;
  const libraryPrefix = /^--(tw|vscode|monaco|radix)-/;
  const libraryLayer = /^(theme|properties)(\\.|$)/;
  const walkRules = (rules, scheme, layer) => {
    for (const rule of rules) {
      // Regra de estilo também tem cssRules (nesting, vazio): só
      // desce em regra de grupo, sem selectorText.
      if (rule.cssRules && !rule.selectorText) {
        const media = /prefers-color-scheme\\s*:\\s*(dark|light)/i.exec(rule.conditionText || "");
        const layerName = rule.name
          ? (layer ? layer + "." + rule.name : rule.name)
          : layer;
        walkRules(rule.cssRules, media ? (media[1] === "dark" ? "escuro" : "claro") : scheme, layerName);
        continue;
      }
      if (!rule.selectorText || !rule.style) continue;
      const vars = {};
      for (const name of rule.style)
        if (name.startsWith("--")) vars[name] = rule.style.getPropertyValue(name).trim();
      if (!Object.keys(vars).length) continue;
      for (const selector of rule.selectorText.split(",")) {
        const single = selector.trim();
        const target = scheme === "claro" || lightMarker.test(single) ? "claro"
          : scheme === "escuro" || darkMarker.test(single) ? "escuro"
          : single === ":root" || single === "html" || single === ":host" ? "base"
          // @layer properties declara --tw-* em *: conta como
          // biblioteca separada, fora do theme.
          : layer && libraryLayer.test(layer) ? "base" : null;
        if (!target) continue;
        for (const [name, value] of Object.entries(vars)) {
          const isLibrary = libraryPrefix.test(name) || (layer && libraryLayer.test(layer));
          const list = declarations.get(name) || [];
          list.push({
            alvo: target, valor: value,
            origem: isLibrary ? "biblioteca" : "projeto",
            evidencia: libraryPrefix.test(name)
              ? "namespace de biblioteca"
              : layer && libraryLayer.test(layer)
                ? "@layer " + layer + " (gerada por biblioteca no CSS buildado)"
                : layer ? "@layer " + layer + " do CSS capturado" : ":root sem layer no CSS capturado",
            camada: layer || null,
          });
          declarations.set(name, list);
        }
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try { walkRules(sheet.cssRules); } catch { /* folha cross-origin */ }
  }
  const base = {}, claro = {}, escuro = {}, origens = {}, bibliotecaVars = [];
  let hasLight = false, hasDark = false;
  for (const [name, list] of declarations) {
    // Cascata: declaração sem layer vence declaração em layer,
    // independente da ordem das folhas.
    const ordered = [...list].sort((a, b) => (a.camada ? 0 : 1) - (b.camada ? 0 : 1));
    const fromProject = ordered.filter((entry) => entry.origem === "projeto");
    if (!fromProject.length) { bibliotecaVars.push(name); continue; }
    for (const entry of fromProject) {
      if (entry.alvo === "claro") { claro[name] = entry.valor; hasLight = true; }
      else if (entry.alvo === "escuro") { escuro[name] = entry.valor; hasDark = true; }
      else base[name] = entry.valor;
    }
    const last = fromProject[fromProject.length - 1];
    origens[name] = list.some((entry) => entry.origem === "biblioteca")
      ? last.evidencia + "; sobrescreve default de biblioteca"
      : last.evidencia;
  }
  bibliotecaVars.sort();
  const themeExtras = {};
  if (Object.keys(origens).length) themeExtras.origens = origens;
  if (bibliotecaVars.length) themeExtras.bibliotecaVars = bibliotecaVars;
  const theme = hasLight && !hasDark
    ? { claro: { ...base, ...claro }, escuro: { ...base }, padrao: "escuro", ...themeExtras }
    : hasDark && !hasLight
      ? { claro: { ...base }, escuro: { ...base, ...escuro }, padrao: "claro", ...themeExtras }
      : hasLight && hasDark
        ? { claro: { ...base, ...claro }, escuro: { ...base, ...escuro }, padrao: "claro", ...themeExtras }
        : { claro: { ...base }, escuro: {}, padrao: "claro", ...themeExtras };
  // Análise crua para o relatório: meta social, peso dos recursos
  // e estatísticas do CSS (hover, reduced-motion, breakpoints).
  const meta = {};
  for (const element of document.querySelectorAll("meta")) {
    const key = element.getAttribute("property") || element.getAttribute("name");
    const content = element.getAttribute("content");
    if (key && content) meta[key] = content;
  }
  const recursos = performance
    .getEntriesByType("resource")
    .map((entry) => ({
      nome: entry.name,
      tipo: entry.initiatorType || "outro",
      bytes: entry.transferSize || entry.encodedBodySize || 0,
    }));
  let totalRules = 0, hoverRules = 0, reducedMotion = false;
  const breakpoints = new Set();
  const animations = new Set();
  const countRules = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules && !rule.selectorText) {
        const condition = rule.conditionText || "";
        if (condition.includes("prefers-reduced-motion")) reducedMotion = true;
        for (const match of condition.matchAll(/(?:min|max)-width:\\s*([\\d.]+)px/g))
          breakpoints.add(Number(match[1]));
        if (rule.name && rule.type === 7) animations.add(rule.name);
        countRules(rule.cssRules);
        continue;
      }
      totalRules += 1;
      if (rule.selectorText && rule.selectorText.includes(":hover"))
        hoverRules += 1;
    }
  };
  for (const sheet of document.styleSheets) {
    try { countRules(sheet.cssRules); } catch { /* cross-origin */ }
  }
  const raiz = convert(document.body, { hidden: false, clip: null });
  // Fundo só no <html>: body transparente não vira frame preto.
  if (raiz) {
    const bodyBackground = raiz.estilos?.["background-color"];
    if (!bodyBackground || bodyBackground === "transparent" || bodyBackground === "rgba(0, 0, 0, 0)") {
      const htmlBackground = getComputedStyle(document.documentElement).backgroundColor;
      if (htmlBackground && htmlBackground !== "transparent" && htmlBackground !== "rgba(0, 0, 0, 0)")
        raiz.estilos["background-color"] = htmlBackground;
    }
  }
  return {
    titulo: document.title,
    raiz,
    theme,
    analise: {
      meta,
      recursos,
      css: {
        folhas: document.styleSheets.length,
        regras: totalRules,
        regrasHover: hoverRules,
        reduzMovimento: reducedMotion,
        breakpoints: [...breakpoints].sort((a, b) => a - b),
        animacoes: [...animations],
      },
    },
  };
})()`;

// Assenta a página antes de extrair: fontes prontas, rolagem até o
// fim (dispara IntersectionObserver/.revela e lazy-load) e volta
// para o topo. Sem isso o que está abaixo da dobra sai opacity 0.
const SETTLE_PAGE = `(async () => {
  try { await document.fonts.ready; } catch {}
  const height = document.documentElement.scrollHeight;
  const step = Math.max(300, window.innerHeight * 0.8);
  for (let y = 0; y < height; y += step) {
    window.scrollTo(0, y);
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  window.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 350));
})()`;

// Captura da base nasce fechada: menu/popover aberto (persistido
// ou foco/hover residual) não vaza para o frame sem estado. Escape
// pelo handler do site, popover pela API, gatilho aria-haspopup
// ainda expandido recebe o clique de fechar. Dialog/details ficam.
const RESET_BASE_STATE = `(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (const target of [document.activeElement, document.body, document.documentElement]) {
    if (!target) continue;
    for (const type of ["keydown", "keyup"])
      target.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", bubbles: true }));
  }
  document.documentElement.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
  await wait(60);
  for (const element of document.querySelectorAll("[popover]")) {
    try { if (element.matches(":popover-open")) element.hidePopover(); } catch {}
  }
  for (const trigger of document.querySelectorAll('[aria-haspopup][aria-expanded="true"]')) {
    try { trigger.click(); } catch {}
  }
  await wait(60);
  try { document.activeElement?.blur?.(); } catch {}
  window.scrollTo(0, 0);
  await wait(60);
})()`;

export interface Capturer {
  type: "playwright" | "cdp";
  capture(
    url: string,
    size: { largura: number; altura: number },
  ): Promise<RouteCapture>;
  close(): Promise<void> | void;
}

// --- Playwright (dependência resolvida em runtime) ---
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

export class PlaywrightCapturer implements Capturer {
  type = "playwright" as const;
  private browser: PlaywrightBrowser;
  private page: PlaywrightPage;

  private constructor(browser: PlaywrightBrowser, page: PlaywrightPage) {
    this.browser = browser;
    this.page = page;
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
    return new PlaywrightCapturer(browser, page);
  }

  async capture(
    url: string,
    size: { largura: number; altura: number },
  ): Promise<RouteCapture> {
    await this.page.setViewportSize({
      width: size.largura,
      height: size.altura,
    });
    await this.page.goto(url, { waitUntil: "load", timeout: 30000 });
    await this.page.evaluate(SETTLE_PAGE);
    await this.page.evaluate(RESET_BASE_STATE);
    const result = (await this.page.evaluate(EXTRACTOR)) as RouteCapture;
    if (!result?.raiz) throw new Error(`captura vazia em ${url}`);
    return result as RouteCapture & { raiz: CaptureNode };
  }

  async close(): Promise<void> {
    await this.page.close().catch(() => undefined);
    await this.browser.close().catch(() => undefined);
  }
}

// --- CDP direto no Chromium/Chrome da máquina ---
interface CdpMessage {
  id?: number;
  result?: Record<string, unknown>;
  error?: { message: string };
}

export class CdpCapturer implements Capturer {
  type = "cdp" as const;
  private process: ChildProcess;
  private socket: WebSocket;
  private nextId = 1;
  private pending = new Map<number, (message: CdpMessage) => void>();

  private constructor(process: ChildProcess, socket: WebSocket) {
    this.process = process;
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as CdpMessage;
      if (message.id && this.pending.has(message.id)) {
        this.pending.get(message.id)?.(message);
        this.pending.delete(message.id);
      }
    });
  }

  static async open(binary: string): Promise<CdpCapturer> {
    const port = await freePort();
    const process = spawn(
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
    let socketUrl: string | null = null;
    while (Date.now() < deadline && !socketUrl) {
      try {
        const targets = (await (
          await fetch(`http://127.0.0.1:${port}/json/list`)
        ).json()) as { webSocketDebuggerUrl?: string }[];
        socketUrl = targets[0]?.webSocketDebuggerUrl ?? null;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
    if (!socketUrl) {
      process.kill();
      throw new Error("navegador não abriu a porta de depuração");
    }
    const socket = new WebSocket(socketUrl);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener(
        "error",
        () => reject(new Error("CDP não conectou")),
        { once: true },
      );
    });
    const capturer = new CdpCapturer(process, socket);
    await capturer.send("Page.enable");
    return capturer;
  }

  private send(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<CdpMessage> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  private async evaluate<T>(expression: string): Promise<T> {
    const response = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    const result = response.result?.result as { value?: T } | undefined;
    return result?.value as T;
  }

  async capture(
    url: string,
    size: { largura: number; altura: number },
  ): Promise<RouteCapture> {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width: size.largura,
      height: size.altura,
      deviceScaleFactor: 1,
      mobile: size.largura < 600,
    });
    await this.send("Page.navigate", { url });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await this.evaluate(SETTLE_PAGE);
    await this.evaluate(RESET_BASE_STATE);
    const result = await this.evaluate<RouteCapture>(EXTRACTOR);
    if (!result?.raiz) {
      throw new Error(`captura vazia em ${url}`);
    }
    return result as RouteCapture & { raiz: CaptureNode };
  }

  close(): void {
    this.socket.close();
    this.process.kill();
  }
}
