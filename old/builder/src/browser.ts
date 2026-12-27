// Captura renderizada com navegador de verdade: Playwright
// (Chromium) primeiro, Chromium/Chrome da máquina via CDP depois.
// Retângulos e computed styles reais — é o que fecha o abismo pro
// Export to Figma. Sem navegador, quem chama cai pro fetch+parse
// (capture.ts), mas nunca em silêncio: a prova exige navegador
// (--exigir-navegador) e falha se não houver.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { CapturaRota } from "./capture.js";
import { PROPRIEDADES } from "./css.js";
import { portaLivre } from "./server.js";
import type { No } from "./types.js";

const CANDIDATOS = [
  process.env.BRIEFING_CHROME,
  process.env.CHROME_PATH,
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export function acharNavegador(): string | null {
  for (const candidato of CANDIDATOS) {
    if (candidato && existsSync(candidato)) return candidato;
  }
  return null;
}

// Extrator avaliado na página: árvore com retângulo, computed
// style (sem os defaults, pra bundle não explodir), texto misto na
// ordem, pseudo-elementos com conteúdo/fundo e theme classificado
// pelo marcador, igual ao caminho fetch.
const EXTRATOR = `(() => {
  const props = ${JSON.stringify([
    ...PROPRIEDADES,
    "justify-items", "align-content", "grid-auto-flow",
    "grid-auto-columns", "grid-auto-rows", "overflow-wrap",
    "word-break", "text-overflow", "object-position",
  ])};
  const ignorar = new Set(["script","style","link","meta","noscript","head","title"]);
  const uteis = ["src","alt","href","placeholder","type","value","rows","viewBox","d","cx","cy","r","rx","ry","x","y","x1","y1","x2","y2","points","width","height","fill-rule","role","aria-label","title","name"];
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
  function estilosDe(cs) {
    const estilos = {};
    for (const p of props) {
      const v = cs.getPropertyValue(p).trim();
      if (!v) continue;
      if (defaults.has(v) && !keepAlways.has(p)) continue;
      estilos[p] = v;
    }
    return estilos;
  }
  function pseudo(el, qual, retPai) {
    let cs;
    try { cs = getComputedStyle(el, "::" + qual); } catch { return null; }
    const conteudo = cs.content;
    const temConteudo = conteudo && conteudo !== "none" && conteudo !== "normal";
    const temFundo = cs.backgroundImage !== "none" || (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent");
    const largura = parseFloat(cs.width) || 0;
    const altura = parseFloat(cs.height) || 0;
    if ((!temConteudo && !temFundo) || (largura === 0 && altura === 0)) return null;
    if (cs.display === "none") return null;
    const texto = temConteudo ? conteudo.replace(/^["']|["']$/g, "") : "";
    const esquerda = parseFloat(cs.left);
    const topo = parseFloat(cs.top);
    const no = {
      tag: "::" + qual,
      classes: [],
      estilos: estilosDe(cs),
      retangulo: {
        x: retPai.x + (Number.isFinite(esquerda) ? esquerda : (retPai.largura - largura) / 2),
        y: retPai.y + (Number.isFinite(topo) ? topo : (retPai.altura - altura) / 2),
        largura,
        altura,
      },
      filhos: [],
      atributos: { "data-pseudo": qual },
    };
    if (texto && texto !== '""') no.texto = texto;
    return no;
  }
  // Pseudo-elemento não tem getBoundingClientRect: a posição sai
  // do layout do pai. Centralizar no pai (estimativa antiga)
  // punha o ponto do monograma no centro do terminal, o cursor
  // no meio do texto, as bolinhas da janela sobre o título e o
  // ▶ sobre "Rodar" no Figma real. Absoluto usa left/right/
  // top/bottom; em fluxo, ::before é o primeiro item e ::after
  // o último (flex linha/coluna, bloco, inline), com margem,
  // gap, padding e alinhamento do pai.
  function placePseudo(node, which, el, parentStyle, parentRect, siblings) {
    if (!node) return;
    let style;
    try { style = getComputedStyle(el, "::" + which); } catch { return; }
    const width = node.retangulo.largura;
    const height = node.retangulo.altura;
    if (parentRect.largura === 0 && parentRect.altura === 0) {
      node.retangulo = { x: 0, y: 0, largura: width, altura: height };
      return;
    }
    const pxOf = (value) => {
      const parsed = parseFloat(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const margin = {
      left: pxOf(style.marginLeft), right: pxOf(style.marginRight),
      top: pxOf(style.marginTop), bottom: pxOf(style.marginBottom),
    };
    const pad = {
      left: pxOf(parentStyle.paddingLeft), right: pxOf(parentStyle.paddingRight),
      top: pxOf(parentStyle.paddingTop), bottom: pxOf(parentStyle.paddingBottom),
    };
    const border = {
      left: pxOf(parentStyle.borderLeftWidth), right: pxOf(parentStyle.borderRightWidth),
      top: pxOf(parentStyle.borderTopWidth), bottom: pxOf(parentStyle.borderBottomWidth),
    };
    const content = {
      x: parentRect.x + border.left + pad.left,
      y: parentRect.y + border.top + pad.top,
      width: Math.max(0, parentRect.largura - border.left - border.right - pad.left - pad.right),
      height: Math.max(0, parentRect.altura - border.top - border.bottom - pad.top - pad.bottom),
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
    // Texto direto do pai (botão "Rodar" sem elemento filho):
    // o Range dá o retângulo real do glifo.
    let textRect = null;
    for (const child of el.childNodes) {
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
    const visibleSiblings = siblings.filter((sibling) =>
      !sibling.oculto && sibling.retangulo &&
      (sibling.retangulo.largura > 0 || sibling.retangulo.altura > 0));
    const siblingRects = visibleSiblings.map((sibling) => sibling.retangulo);
    if (textRect && siblingRects.length === 0) siblingRects.push(textRect);
    const rightEdge = siblingRects.length
      ? Math.max(...siblingRects.map((rect) => rect.x + rect.largura)) : null;
    const bottomEdge = siblingRects.length
      ? Math.max(...siblingRects.map((rect) => rect.y + rect.altura)) : null;
    const gapX = pxOf(parentStyle.columnGap);
    const gapY = pxOf(parentStyle.rowGap);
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
    } else if (isFlex && !rowDirection) {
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
  function converter(el, context) {
    const ctx = context ?? { hidden: false, clip: null };
    const tag = el.tagName.toLowerCase();
    if (ignorar.has(tag)) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const displayNone = cs.display === "none";
    // display:none não tem caixa: 0,0,0,0 sempre, sem somar scroll.
    const retangulo = displayNone || (ctx.hidden && r.width === 0 && r.height === 0)
      ? { x: 0, y: 0, largura: 0, altura: 0 }
      : {
          x: r.x + window.scrollX,
          y: r.y + window.scrollY,
          largura: r.width,
          altura: r.height,
        };
    const isClone = Boolean(el.hasAttribute?.("data-briefing-clone"));
    const hardHidden = ctx.hidden || displayNone || isClone ||
      (tag === "dialog" && !el.open);
    const offDocument = !hardHidden &&
      (retangulo.x + retangulo.largura <= 0 || retangulo.y + retangulo.altura <= 0);
    const clipsAxis = (v) => v === "hidden" || v === "clip" || v === "auto" || v === "scroll";
    let clip = ctx.clip;
    if (!hardHidden && (clipsAxis(cs.overflowX) || clipsAxis(cs.overflowY))) {
      clip = {
        x1: clipsAxis(cs.overflowX) ? Math.max(ctx.clip?.x1 ?? -Infinity, retangulo.x) : (ctx.clip?.x1 ?? -Infinity),
        x2: clipsAxis(cs.overflowX) ? Math.min(ctx.clip?.x2 ?? Infinity, retangulo.x + retangulo.largura) : (ctx.clip?.x2 ?? Infinity),
        y1: clipsAxis(cs.overflowY) ? Math.max(ctx.clip?.y1 ?? -Infinity, retangulo.y) : (ctx.clip?.y1 ?? -Infinity),
        y2: clipsAxis(cs.overflowY) ? Math.min(ctx.clip?.y2 ?? Infinity, retangulo.y + retangulo.altura) : (ctx.clip?.y2 ?? Infinity),
      };
    }
    const childCtx = { hidden: hardHidden, clip };
    const filhos = [];
    const antes = pseudo(el, "before", retangulo);
    if (antes) {
      if (hardHidden) antes.oculto = true;
      filhos.push(antes);
    }
    const temElemento = el.children.length > 0;
    // Shadow sem <slot>: light DOM não renderiza (texto de reserva
    // sobrepunha o shadow). Com slot, entra como filho achatado.
    const shadow = el.shadowRoot ?? null;
    const shadowHasSlot = shadow ? Boolean(shadow.querySelector("slot")) : false;
    const converterFilhos = (raiz, textAsSpan) => {
      for (const filho of raiz.childNodes) {
        if (filho.nodeType === 3) {
          const texto = filho.textContent.replace(/\\s+/g, " ").trim();
          if (texto && (temElemento || textAsSpan)) {
            const faixa = document.createRange();
            faixa.selectNodeContents(filho);
            const fr = faixa.getBoundingClientRect();
            const spanTexto = {
              tag: "span",
              classes: [],
              estilos: {
                color: cs.color,
                "font-family": cs.fontFamily,
                "font-size": cs.fontSize,
                "font-weight": cs.fontWeight,
                "line-height": cs.lineHeight,
                "letter-spacing": cs.letterSpacing,
                "white-space": cs.whiteSpace,
                visibility: cs.visibility,
                "text-transform": cs.textTransform,
                "overflow-wrap": cs.overflowWrap,
                "word-break": cs.wordBreak,
                display: "inline",
              },
              retangulo: hardHidden || (fr.width === 0 && fr.height === 0)
                ? { x: 0, y: 0, largura: 0, altura: 0 }
                : {
                    x: fr.x + window.scrollX,
                    y: fr.y + window.scrollY,
                    largura: fr.width,
                    altura: fr.height,
                  },
              texto,
              filhos: [],
            };
            if (hardHidden || cs.visibility === "hidden" || cs.visibility === "collapse")
              spanTexto.oculto = true;
            filhos.push(spanTexto);
          }
          continue;
        }
        if (filho.nodeType !== 1) continue;
        const convertido = converter(filho, childCtx);
        if (convertido) filhos.push(convertido);
      }
    };
    if (tag !== "canvas") {
      if (!shadow || shadowHasSlot) converterFilhos(el, Boolean(shadow));
      if (shadow) converterFilhos(shadow, false);
    }
    const depois = pseudo(el, "after", retangulo);
    if (depois) {
      if (hardHidden) depois.oculto = true;
      filhos.push(depois);
    }
    const irmaosReais = filhos.filter((filho) => filho !== antes && filho !== depois);
    placePseudo(antes, "before", el, cs, retangulo, irmaosReais);
    placePseudo(depois, "after", el, cs, retangulo, irmaosReais);
    const textoDireto = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join(" ").replace(/\\s+/g, " ").trim();
    const no = {
      tag,
      classes: [...el.classList],
      estilos: estilosDe(cs),
      retangulo,
      filhos,
    };
    if (el.id) no.id = el.id;
    // [hidden] com display forçado está visível: manda o computed.
    if (hardHidden || cs.visibility === "hidden" || cs.visibility === "collapse")
      no.oculto = true;
    if (offDocument) no.oculto = true;
    if (textoDireto && !temElemento && !shadow) no.texto = textoDireto;
    if (tag === "img") no.texto = el.alt || el.getAttribute("src") || "";
    if (tag === "input" || tag === "textarea") {
      const valor = el.value || el.placeholder;
      if (valor) no.texto = valor;
    }
    const atributos = {};
    for (const a of el.attributes) {
      if (a.name.startsWith("data-") || uteis.includes(a.name)) atributos[a.name] = a.value;
    }
    if (!hardHidden && ctx.clip && retangulo.largura > 0 && retangulo.altura > 0) {
      // Tolerancia de 1px: scroll fracionario do trilho
      // marcava partial o item inteiro visivel por 0,4px.
      const eps = 1;
      const fora = retangulo.x + retangulo.largura <= ctx.clip.x1 + eps ||
        retangulo.x >= ctx.clip.x2 - eps ||
        retangulo.y + retangulo.altura <= ctx.clip.y1 + eps ||
        retangulo.y >= ctx.clip.y2 - eps;
      const cruza = retangulo.x < ctx.clip.x1 - eps ||
        retangulo.x + retangulo.largura > ctx.clip.x2 + eps ||
        retangulo.y < ctx.clip.y1 - eps ||
        retangulo.y + retangulo.altura > ctx.clip.y2 + eps;
      if (fora) atributos["data-briefing-clipped"] = "true";
      else if (cruza) atributos["data-briefing-clipped"] = "partial";
    }
    if (Object.keys(atributos).length) no.atributos = atributos;
    return no;
  }
  // Theme só do projeto (issue #4): variável de biblioteca
  // (@layer theme/properties do Tailwind, --tw-*, Monaco, Radix)
  // é separada e contada, nunca varrida como theme — era a
  // contaminação dos 1670 tokens. Override sem layer do projeto
  // promove a variável (o --font-sans do labs/tanstack).
  const declaracoes = new Map();
  const marcadorClaro = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:claro|light)["']?\\]|\\.(?:light|claro)\\b/i;
  const marcadorEscuro = /\\[data-(?:tema|theme|mode|color-scheme)\\s*=\\s*["']?(?:escuro|dark)["']?\\]|\\.(?:dark|escuro)\\b/i;
  const prefixoBiblioteca = /^--(tw|vscode|monaco|radix)-/;
  const camadaBiblioteca = /^(theme|properties)(\\.|$)/;
  const andarRegras = (regras, esquema, camada) => {
    for (const regra of regras) {
      // Regra de estilo também tem cssRules (nesting, vazio):
      // só desce em regra de grupo, sem selectorText.
      if (regra.cssRules && !regra.selectorText) {
        const media = /prefers-color-scheme\\s*:\\s*(dark|light)/i.exec(regra.conditionText || "");
        const nomeCamada = regra.name
          ? (camada ? camada + "." + regra.name : regra.name)
          : camada;
        andarRegras(regra.cssRules, media ? (media[1] === "dark" ? "escuro" : "claro") : esquema, nomeCamada);
        continue;
      }
      if (!regra.selectorText || !regra.style) continue;
      const vars = {};
      for (const nome of regra.style) if (nome.startsWith("--")) vars[nome] = regra.style.getPropertyValue(nome).trim();
      if (!Object.keys(vars).length) continue;
      for (const seletor of regra.selectorText.split(",")) {
        const s = seletor.trim();
        const alvo = esquema === "claro" || marcadorClaro.test(s) ? "claro"
          : esquema === "escuro" || marcadorEscuro.test(s) ? "escuro"
          : s === ":root" || s === "html" || s === ":host" ? "base"
          // @layer properties declara --tw-* em *: conta como
          // biblioteca separada, fora do theme.
          : camada && camadaBiblioteca.test(camada) ? "base" : null;
        if (!alvo) continue;
        for (const [nome, valor] of Object.entries(vars)) {
          const biblioteca = prefixoBiblioteca.test(nome) || (camada && camadaBiblioteca.test(camada));
          const lista = declaracoes.get(nome) || [];
          lista.push({
            alvo, valor,
            origem: biblioteca ? "biblioteca" : "projeto",
            evidencia: prefixoBiblioteca.test(nome)
              ? "namespace de biblioteca"
              : camada && camadaBiblioteca.test(camada)
                ? "@layer " + camada + " (gerada por biblioteca no CSS buildado)"
                : camada ? "@layer " + camada + " do CSS capturado" : ":root sem layer no CSS capturado",
            camada: camada || null,
          });
          declaracoes.set(nome, lista);
        }
      }
    }
  };
  for (const folha of document.styleSheets) {
    try { andarRegras(folha.cssRules); } catch { /* folha cross-origin */ }
  }
  const base = {}, claro = {}, escuro = {}, origens = {}, bibliotecaVars = [];
  let temClaro = false, temEscuro = false;
  for (const [nome, lista] of declaracoes) {
    // Cascata: declaração sem layer vence declaração em layer,
    // independente da ordem das folhas.
    const ordenadas = [...lista].sort((a, b) => (a.camada ? 0 : 1) - (b.camada ? 0 : 1));
    const doProjeto = ordenadas.filter((d) => d.origem === "projeto");
    if (!doProjeto.length) { bibliotecaVars.push(nome); continue; }
    for (const d of doProjeto) {
      if (d.alvo === "claro") { claro[nome] = d.valor; temClaro = true; }
      else if (d.alvo === "escuro") { escuro[nome] = d.valor; temEscuro = true; }
      else base[nome] = d.valor;
    }
    const ultima = doProjeto[doProjeto.length - 1];
    origens[nome] = lista.some((d) => d.origem === "biblioteca")
      ? ultima.evidencia + "; sobrescreve default de biblioteca"
      : ultima.evidencia;
  }
  bibliotecaVars.sort();
  const extrasTheme = {};
  if (Object.keys(origens).length) extrasTheme.origens = origens;
  if (bibliotecaVars.length) extrasTheme.bibliotecaVars = bibliotecaVars;
  const theme = temClaro && !temEscuro
    ? { claro: { ...base, ...claro }, escuro: { ...base }, padrao: "escuro", ...extrasTheme }
    : temEscuro && !temClaro
      ? { claro: { ...base }, escuro: { ...base, ...escuro }, padrao: "claro", ...extrasTheme }
      : temClaro && temEscuro
        ? { claro: { ...base, ...claro }, escuro: { ...base, ...escuro }, padrao: "claro", ...extrasTheme }
        : { claro: { ...base }, escuro: {}, padrao: "claro", ...extrasTheme };
  // Análise crua pro relatório: meta social, peso dos recursos e
  // estatísticas do CSS (hover, reduced-motion, breakpoints).
  const meta = {};
  for (const el of document.querySelectorAll("meta")) {
    const chave = el.getAttribute("property") || el.getAttribute("name");
    const conteudo = el.getAttribute("content");
    if (chave && conteudo) meta[chave] = conteudo;
  }
  const recursos = performance
    .getEntriesByType("resource")
    .map((entrada) => ({
      nome: entrada.name,
      tipo: entrada.initiatorType || "outro",
      bytes: entrada.transferSize || entrada.encodedBodySize || 0,
    }));
  let totalRegras = 0, regrasHover = 0, reduzMovimento = false;
  const breakpoints = new Set();
  const animacoes = new Set();
  const contarRegras = (regras) => {
    for (const regra of regras) {
      if (regra.cssRules && !regra.selectorText) {
        const condicao = regra.conditionText || "";
        if (condicao.includes("prefers-reduced-motion")) reduzMovimento = true;
        for (const m of condicao.matchAll(/(?:min|max)-width:\\s*([\\d.]+)px/g))
          breakpoints.add(Number(m[1]));
        if (regra.name && regra.type === 7) animacoes.add(regra.name);
        contarRegras(regra.cssRules);
        continue;
      }
      totalRegras += 1;
      if (regra.selectorText && regra.selectorText.includes(":hover"))
        regrasHover += 1;
    }
  };
  for (const folha of document.styleSheets) {
    try { contarRegras(folha.cssRules); } catch { /* cross-origin */ }
  }
  const raiz = converter(document.body, { hidden: false, clip: null });
  // Fundo só no <html>: body transparente não vira frame preto.
  if (raiz) {
    const fundoBody = raiz.estilos?.["background-color"];
    if (!fundoBody || fundoBody === "transparent" || fundoBody === "rgba(0, 0, 0, 0)") {
      const fundoHtml = getComputedStyle(document.documentElement).backgroundColor;
      if (fundoHtml && fundoHtml !== "transparent" && fundoHtml !== "rgba(0, 0, 0, 0)")
        raiz.estilos["background-color"] = fundoHtml;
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
        regras: totalRegras,
        regrasHover,
        reduzMovimento,
        breakpoints: [...breakpoints].sort((a, b) => a - b),
        animacoes: [...animacoes],
      },
    },
  };
})()`;

// Assenta a página antes de extrair: fontes prontas, rolagem até o
// fim (dispara IntersectionObserver/.revela e lazy-load) e volta
// pro topo. Sem isso o que está abaixo da dobra sai opacity 0.
const ASSENTAR = `(async () => {
  try { await document.fonts.ready; } catch {}
  const altura = document.documentElement.scrollHeight;
  const passo = Math.max(300, window.innerHeight * 0.8);
  for (let y = 0; y < altura; y += passo) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 120));
  }
  window.scrollTo(0, 0);
  await new Promise((r) => setTimeout(r, 350));
})()`;

// Captura da base nasce fechada: menu/popover aberto (persistido
// ou foco/hover residual) não vaza pro frame sem estado. Escape
// pelo handler do site, popover pela API, gatilho aria-haspopup
// ainda expandido recebe o clique de fechar. Dialog/details ficam.
const RESET_BASE_STATE = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const target of [document.activeElement, document.body, document.documentElement]) {
    if (!target) continue;
    for (const type of ["keydown", "keyup"])
      target.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", bubbles: true }));
  }
  document.documentElement.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
  await wait(60);
  for (const el of document.querySelectorAll("[popover]")) {
    try { if (el.matches(":popover-open")) el.hidePopover(); } catch {}
  }
  for (const trigger of document.querySelectorAll('[aria-haspopup][aria-expanded="true"]')) {
    try { trigger.click(); } catch {}
  }
  await wait(60);
  try { document.activeElement?.blur?.(); } catch {}
  window.scrollTo(0, 0);
  await wait(60);
})()`;

export interface Capturador {
  tipo: "playwright" | "cdp";
  capturar(
    url: string,
    tamanho: { largura: number; altura: number },
  ): Promise<CapturaRota>;
  fechar(): Promise<void> | void;
}

// --- Playwright (dependência opcional resolvida em runtime) ---
interface PaginaPlaywright {
  setViewportSize(tamanho: { width: number; height: number }): Promise<void>;
  goto(
    url: string,
    opcoes: { waitUntil: string; timeout: number },
  ): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
  close(): Promise<void>;
}
interface NavegadorPlaywright {
  newPage(): Promise<PaginaPlaywright>;
  close(): Promise<void>;
}
interface ModuloPlaywright {
  chromium: {
    launch(opcoes: {
      args: string[];
      executablePath?: string;
    }): Promise<NavegadorPlaywright>;
    executablePath(): string;
  };
}

export class Playwright implements Capturador {
  tipo = "playwright" as const;
  private navegador: NavegadorPlaywright;
  private pagina: PaginaPlaywright;

  private constructor(
    navegador: NavegadorPlaywright,
    pagina: PaginaPlaywright,
  ) {
    this.navegador = navegador;
    this.pagina = pagina;
  }

  static async abrir(): Promise<Playwright> {
    const especificador = "playwright";
    let modulo: ModuloPlaywright;
    try {
      modulo = (await import(especificador)) as ModuloPlaywright;
    } catch {
      throw new Error(
        "playwright não instalado (bun add -d playwright && playwright install chromium)",
      );
    }
    let navegador: NavegadorPlaywright;
    try {
      const executavel = process.env.BRIEFING_CHROME ?? process.env.CHROME_PATH;
      navegador = await modulo.chromium.launch({
        args: ["--no-sandbox", "--disable-gpu"],
        ...(executavel && existsSync(executavel)
          ? { executablePath: executavel }
          : {}),
      });
    } catch (erro) {
      throw new Error(
        `Chromium do Playwright não abriu (${String(erro).slice(0, 200)}); ` +
          "rode: playwright install chromium",
      );
    }
    const pagina = await navegador.newPage();
    return new Playwright(navegador, pagina);
  }

  async capturar(
    url: string,
    tamanho: { largura: number; altura: number },
  ): Promise<CapturaRota> {
    await this.pagina.setViewportSize({
      width: tamanho.largura,
      height: tamanho.altura,
    });
    await this.pagina.goto(url, { waitUntil: "load", timeout: 30000 });
    await this.pagina.evaluate(ASSENTAR);
    await this.pagina.evaluate(RESET_BASE_STATE);
    const resultado = (await this.pagina.evaluate(EXTRATOR)) as CapturaRota;
    if (!resultado?.raiz) throw new Error(`captura vazia em ${url}`);
    return resultado as CapturaRota & { raiz: No };
  }

  async fechar(): Promise<void> {
    await this.pagina.close().catch(() => undefined);
    await this.navegador.close().catch(() => undefined);
  }
}

// --- CDP direto no Chromium/Chrome da máquina ---
interface MensagemCdp {
  id?: number;
  result?: Record<string, unknown>;
  error?: { message: string };
}

export class Navegador implements Capturador {
  tipo = "cdp" as const;
  private processo: ChildProcess;
  private ws: WebSocket;
  private proximoId = 1;
  private pendentes = new Map<number, (m: MensagemCdp) => void>();

  private constructor(processo: ChildProcess, ws: WebSocket) {
    this.processo = processo;
    this.ws = ws;
    ws.addEventListener("message", (evento) => {
      const mensagem = JSON.parse(String(evento.data)) as MensagemCdp;
      if (mensagem.id && this.pendentes.has(mensagem.id)) {
        this.pendentes.get(mensagem.id)?.(mensagem);
        this.pendentes.delete(mensagem.id);
      }
    });
  }

  static async abrir(binario: string): Promise<Navegador> {
    const porta = await portaLivre();
    const processo = spawn(
      binario,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        `--remote-debugging-port=${porta}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    const fim = Date.now() + 15000;
    let wsUrl: string | null = null;
    while (Date.now() < fim && !wsUrl) {
      try {
        const lista = (await (
          await fetch(`http://127.0.0.1:${porta}/json/list`)
        ).json()) as { webSocketDebuggerUrl?: string }[];
        wsUrl = lista[0]?.webSocketDebuggerUrl ?? null;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (!wsUrl) {
      processo.kill();
      throw new Error("navegador não abriu a porta de depuração");
    }
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener(
        "error",
        () => reject(new Error("CDP não conectou")),
        { once: true },
      );
    });
    const navegador = new Navegador(processo, ws);
    await navegador.enviar("Page.enable");
    return navegador;
  }

  private enviar(
    metodo: string,
    params: Record<string, unknown> = {},
  ): Promise<MensagemCdp> {
    const id = this.proximoId++;
    return new Promise((resolve) => {
      this.pendentes.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method: metodo, params }));
    });
  }

  private async avaliar<T>(expressao: string): Promise<T> {
    const resposta = await this.enviar("Runtime.evaluate", {
      expression: expressao,
      returnByValue: true,
      awaitPromise: true,
    });
    const resultado = resposta.result?.result as { value?: T } | undefined;
    return resultado?.value as T;
  }

  async capturar(
    url: string,
    tamanho: { largura: number; altura: number },
  ): Promise<CapturaRota> {
    await this.enviar("Emulation.setDeviceMetricsOverride", {
      width: tamanho.largura,
      height: tamanho.altura,
      deviceScaleFactor: 1,
      mobile: tamanho.largura < 600,
    });
    await this.enviar("Page.navigate", { url });
    await new Promise((r) => setTimeout(r, 1200));
    await this.avaliar(ASSENTAR);
    await this.avaliar(RESET_BASE_STATE);
    const resultado = await this.avaliar<CapturaRota>(EXTRATOR);
    if (!resultado?.raiz) {
      throw new Error(`captura vazia em ${url}`);
    }
    return resultado as CapturaRota & { raiz: No };
  }

  fechar(): void {
    this.ws.close();
    this.processo.kill();
  }
}
