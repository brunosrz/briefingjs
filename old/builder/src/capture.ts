import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  casa,
  computarEstilos,
  type ElementoSimples,
  extrairTheme,
  parseCss,
  type Regra,
  type Viewport,
  variaveisDoElemento,
} from "./css.js";
import { achar, type Elemento, parseHtml, textoDe } from "./html.js";
import {
  achatarEstilos,
  type TipoEstilo,
  tipoDoEstilo,
} from "./preprocessar.js";
import type { AnaliseCaptura, Estilos, No, Theme } from "./types.js";

export interface CapturaRota {
  titulo: string;
  raiz: No;
  theme: Theme;
  analise?: AnaliseCaptura;
}

const IGNORAR = new Set([
  "script",
  "style",
  "link",
  "meta",
  "noscript",
  "head",
  "title",
]);

// Atributos que descrevem o nó no Figma/prova além de data-*.
const ATRIBUTOS_UTEIS = [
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
];

function inlineEstilos(atributo: string | undefined): Estilos {
  const estilos: Estilos = {};
  if (!atributo) return estilos;
  // ; dentro de url(data:...) ou string não separa declaração.
  let atual = "";
  let parenteses = 0;
  let aspas: string | null = null;
  const partes: string[] = [];
  for (const c of atributo) {
    if (aspas) {
      atual += c;
      if (c === aspas) aspas = null;
      continue;
    }
    if (c === '"' || c === "'") aspas = c;
    else if (c === "(") parenteses++;
    else if (c === ")") parenteses--;
    if (c === ";" && parenteses === 0) {
      partes.push(atual);
      atual = "";
    } else atual += c;
  }
  if (atual.trim()) partes.push(atual);
  for (const parte of partes) {
    const sep = parte.indexOf(":");
    if (sep === -1) continue;
    const bruto = parte.slice(0, sep).trim();
    estilos[bruto.startsWith("--") ? bruto : bruto.toLowerCase()] = parte
      .slice(sep + 1)
      .trim();
  }
  return estilos;
}

// Árvore simples completa (ancestrais, irmãos, posição) pra
// cascata casar seletor de verdade, não só tag.classe.
function simplesDe(
  elemento: Elemento,
  cache: Map<Elemento, ElementoSimples>,
): ElementoSimples {
  const pronto = cache.get(elemento);
  if (pronto) return pronto;
  const simples: ElementoSimples = {
    tag: elemento.tag,
    classes: (elemento.atributos.class ?? "").split(/\s+/).filter(Boolean),
    atributos: elemento.atributos,
    ...(elemento.atributos.id ? { id: elemento.atributos.id } : {}),
    vazio:
      elemento.filhos.length === 0 ||
      elemento.filhos.every((f) => typeof f === "string" && f.trim() === ""),
  };
  cache.set(elemento, simples);
  if (elemento.pai && elemento.pai.tag !== "#documento") {
    simples.pai = simplesDe(elemento.pai, cache);
    const irmaos = elemento.pai.filhos.filter(
      (f): f is Elemento => typeof f !== "string",
    );
    const indice = irmaos.indexOf(elemento);
    simples.indice = indice;
    simples.totalIrmaos = irmaos.length;
    const mesmoTipo = irmaos.filter((f) => f.tag === elemento.tag);
    simples.indiceTipo = mesmoTipo.indexOf(elemento);
    simples.totalTipo = mesmoTipo.length;
    const anterior = irmaos[indice - 1];
    if (anterior) simples.anterior = simplesDe(anterior, cache);
  }
  simples.filhos = elemento.filhos
    .filter((f): f is Elemento => typeof f !== "string")
    .map((f) => simplesDe(f, cache));
  return simples;
}

interface ContextoCaptura {
  regras: Regra[];
  varsTheme: Record<string, string>;
  viewport: Viewport;
  cache: Map<Elemento, ElementoSimples>;
}

function noPseudo(
  elemento: Elemento,
  simples: ElementoSimples,
  qual: "before" | "after",
  ctx: ContextoCaptura,
  vars: Record<string, string>,
  estilosElemento: Estilos,
): No | null {
  const estilos = computarEstilos(
    simples,
    ctx.regras,
    vars,
    {},
    estilosElemento,
    { viewport: ctx.viewport, varsPai: vars },
    qual,
  );
  const conteudo = estilos.content;
  delete estilos.content;
  if (conteudo === "none" || conteudo === "normal") return null;
  // Só nasce se alguma regra ::before/::after casa com ESTE
  // elemento — senão todo nó ganharia pseudo vazio herdado.
  const temRegra = ctx.regras.some((r) => {
    const m = r.seletor.match(new RegExp(`::?${qual}\\s*$`, "i"));
    if (!m) return false;
    const base = r.seletor.slice(0, m.index).trim() || "*";
    return casa(base, simples);
  });
  if (!temRegra) return null;
  const proprios = Object.entries(estilos).filter(
    ([k, v]) => estilosElemento[k] !== v,
  );
  if (proprios.length === 0 && !conteudo) return null;
  const no: No = {
    tag: `::${qual}`,
    classes: [],
    estilos,
    filhos: [],
    atributos: { "data-pseudo": qual },
  };
  // content: "texto" | attr(data-x) | counter(...) (contador não
  // resolve sem render; fica o marcador pra auditoria).
  const texto = conteudo?.match(/^"([^"]*)"$|^'([^']*)'$/);
  const attr = conteudo?.match(/^attr\(\s*([\w-]+)\s*\)$/);
  if (texto) {
    const valor = texto[1] ?? texto[2] ?? "";
    if (valor) no.texto = valor;
  } else if (attr?.[1]) {
    const valor = elemento.atributos[attr[1]];
    if (valor) no.texto = valor;
  } else if (conteudo && conteudo !== '""' && conteudo !== "''") {
    no.texto = conteudo;
  }
  if (estilos.display === "none") no.oculto = true;
  return no;
}

function converter(
  elemento: Elemento,
  ctx: ContextoCaptura,
  paiEstilos: Estilos,
  varsPai: Record<string, string>,
): No | null {
  if (IGNORAR.has(elemento.tag)) return null;
  const simples = simplesDe(elemento, ctx.cache);
  const inline = inlineEstilos(elemento.atributos.style);
  const vars = variaveisDoElemento(simples, ctx.regras, ctx.varsTheme, inline, {
    viewport: ctx.viewport,
    varsPai,
  });
  const estilos = computarEstilos(
    simples,
    ctx.regras,
    vars,
    inline,
    paiEstilos,
    {
      viewport: ctx.viewport,
      varsPai: vars,
    },
  );
  // Atributos de apresentação SVG e dimensão viram estilo quando
  // o CSS não declarou (fill/stroke/width/height no atributo).
  for (const nome of ["fill", "stroke", "stroke-width", "opacity"]) {
    const valor = elemento.atributos[nome];
    if (valor && !estilos[nome]) estilos[nome] = valor;
  }
  for (const nome of ["width", "height"] as const) {
    const valor = elemento.atributos[nome];
    if (valor && /^\d+(\.\d+)?$/.test(valor) && !estilos[nome])
      estilos[nome] = `${valor}px`;
  }

  const textoDireto = elemento.filhos
    .filter((f): f is string => typeof f === "string")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const filhos: No[] = [];
  const antes = noPseudo(elemento, simples, "before", ctx, vars, estilos);
  if (antes) filhos.push(antes);
  const temElemento = elemento.filhos.some((f) => typeof f !== "string");
  for (const filho of elemento.filhos) {
    if (typeof filho === "string") {
      // Texto misto na posição real (ícone antes do texto no
      // eyebrow/badge): vira span filho, não texto solto no pai.
      const texto = filho.replace(/\s+/g, " ").trim();
      if (texto && temElemento) {
        const herdados: Estilos = {};
        for (const prop of [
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
        ])
          if (estilos[prop]) herdados[prop] = estilos[prop];
        filhos.push({
          tag: "span",
          classes: [],
          estilos: { ...herdados, display: "inline" },
          texto,
          filhos: [],
        });
      }
      continue;
    }
    const convertido = converter(filho, ctx, estilos, vars);
    if (convertido) filhos.push(convertido);
  }
  const depois = noPseudo(elemento, simples, "after", ctx, vars, estilos);
  if (depois) filhos.push(depois);

  const no: No = {
    tag: elemento.tag,
    classes: simples.classes,
    estilos,
    filhos,
  };
  if (elemento.atributos.id) no.id = elemento.atributos.id;
  if (
    estilos.display === "none" ||
    "hidden" in elemento.atributos ||
    // Semântica do navegador: dialog fechado, template e
    // input hidden não aparecem; details fechado esconde tudo
    // menos o summary.
    (elemento.tag === "dialog" && !("open" in elemento.atributos)) ||
    elemento.tag === "template" ||
    (elemento.tag === "input" && elemento.atributos.type === "hidden") ||
    (elemento.pai?.tag === "details" &&
      !("open" in elemento.pai.atributos) &&
      elemento.tag !== "summary")
  )
    no.oculto = true;
  const atributos: Record<string, string> = {};
  for (const [k, v] of Object.entries(elemento.atributos)) {
    if (k.startsWith("data-") || ATRIBUTOS_UTEIS.includes(k)) atributos[k] = v;
  }
  if (Object.keys(atributos).length) no.atributos = atributos;
  if (textoDireto && !temElemento) no.texto = textoDireto;
  if (elemento.tag === "img") {
    no.texto = elemento.atributos.alt || elemento.atributos.src || "";
    if (!no.texto) delete no.texto;
  }
  if (elemento.tag === "input") {
    const valor = elemento.atributos.value || elemento.atributos.placeholder;
    if (valor) no.texto = valor;
  }
  if (elemento.tag === "br") no.texto = "\n";
  return no;
}

// CSS do código-fonte: tokens e classes customizadas que o dev
// server injeta via JS (Vite) e não aparecem no HTML servido.
// Less/SCSS do fonte também entram, já achatados.
export function cssDoFonte(pasta: string): string {
  const partes: string[] = [];
  const vistos = new Set<string>();
  const lerArquivo = (caminho: string, profundidade: number) => {
    const absoluto = resolve(caminho);
    if (profundidade > 5 || vistos.has(absoluto) || !existsSync(absoluto))
      return;
    vistos.add(absoluto);
    const tipo: TipoEstilo = absoluto.endsWith(".less")
      ? "less"
      : absoluto.endsWith(".scss") || absoluto.endsWith(".sass")
        ? "scss"
        : "css";
    let texto = achatarEstilos(readFileSync(absoluto, "utf8"), tipo);
    // @import relativo do fonte resolve no disco.
    texto = texto.replace(
      /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?[^;]*;/g,
      (inteiro, alvo: string) => {
        if (/^(https?:)?\/\//.test(alvo)) return inteiro;
        const base = join(dirname(absoluto), alvo);
        for (const candidato of [
          base,
          `${base}.css`,
          `${base}.less`,
          `${base}.scss`,
          join(base, "index.css"),
        ]) {
          if (existsSync(candidato) && statSync(candidato).isFile()) {
            const antes = partes.length;
            lerArquivo(candidato, profundidade + 1);
            return partes.splice(antes).join("\n");
          }
        }
        return "";
      },
    );
    partes.push(texto);
  };
  const andar = (atual: string, profundidade: number) => {
    if (profundidade > 4 || !existsSync(atual)) return;
    for (const nome of readdirSync(atual)) {
      if (nome === "node_modules" || nome.startsWith(".")) continue;
      const caminho = join(atual, nome);
      if (statSync(caminho).isDirectory()) andar(caminho, profundidade + 1);
      else if (/\.(css|less|scss|sass)$/.test(nome)) lerArquivo(caminho, 0);
    }
  };
  andar(join(pasta, "src"), 0);
  andar(join(pasta, "app"), 0);
  andar(join(pasta, "styles"), 0);
  return partes.join("\n");
}

// Expande @import de folha servida (relativo resolve contra a
// URL da folha; externo inacessível fica de fora, sem quebrar).
async function expandirImports(
  css: string,
  urlBase: string,
  profundidade = 0,
): Promise<string> {
  if (profundidade > 5 || !css.includes("@import")) return css;
  const padrao = /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?\s*([^;]*);/g;
  let saida = "";
  let ultimo = 0;
  for (const m of css.matchAll(padrao)) {
    saida += css.slice(ultimo, m.index);
    ultimo = m.index + m[0].length;
    const alvo = m[1] ?? "";
    const media = (m[2] ?? "").trim();
    try {
      const url = new URL(alvo, urlBase);
      const resposta = await fetch(url, {
        signal: AbortSignal.timeout(10000),
      });
      if (!resposta.ok) continue;
      const tipo = tipoDoEstilo("stylesheet", url.pathname) ?? "css";
      const dentro = await expandirImports(
        achatarEstilos(await resposta.text(), tipo),
        url.href,
        profundidade + 1,
      );
      saida += media ? `@media ${media} { ${dentro} }` : dentro;
    } catch {
      // Import inacessível: segue sem ele.
    }
  }
  saida += css.slice(ultimo);
  return saida;
}

// Bytes das imagens da página (img): sem isso o .fig mostra só o
// alt e o logo some. Limite por imagem pra bundle não explodir.
const LIMITE_IMAGEM = 2 * 1024 * 1024;

// WebP/AVIF o Figma não aceita como paint IMAGE — e é justamente
// o formato dos cards do lab (hotel.webp, bau-de-berries.webp
// sumiam do .fig). Converte pra PNG com o ffmpeg da máquina,
// integração opcional detectada em runtime: sem ffmpeg, a
// imagem fica só no src, como antes. BRIEFING_FFMPEG aponta outro
// binário (ou "nenhum" pra desligar).
export function converterParaPng(bytes: Uint8Array): Uint8Array | null {
  const binario = process.env.BRIEFING_FFMPEG ?? "ffmpeg";
  if (binario === "nenhum") return null;
  try {
    const resultado = spawnSync(
      binario,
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
        maxBuffer: LIMITE_IMAGEM,
        timeout: 15000,
      },
    );
    if (resultado.status !== 0 || !resultado.stdout?.length) return null;
    const png = new Uint8Array(resultado.stdout);
    // Assinatura PNG: conversão que não gerou PNG não entra.
    const assinatura = [0x89, 0x50, 0x4e, 0x47];
    return assinatura.every((byte, i) => png[i] === byte) ? png : null;
  } catch {
    return null;
  }
}

function dimensoesImagem(
  bytes: Uint8Array,
  tipo: "png" | "jpeg" | "gif" | "svg",
): { largura?: number; altura?: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tipo === "png" && bytes.length > 24)
    return { largura: view.getUint32(16), altura: view.getUint32(20) };
  if (tipo === "gif" && bytes.length > 10)
    return {
      largura: view.getUint16(6, true),
      altura: view.getUint16(8, true),
    };
  if (tipo === "jpeg") {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) break;
      const marcador = bytes[i + 1] ?? 0;
      const tamanho = view.getUint16(i + 2);
      if (marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4)
        return {
          altura: view.getUint16(i + 5),
          largura: view.getUint16(i + 7),
        };
      i += 2 + tamanho;
    }
  }
  if (tipo === "svg") {
    const texto = new TextDecoder().decode(bytes.slice(0, 4096));
    const viewBox = texto
      .match(/viewBox\s*=\s*"([\d.\s-]+)"/)?.[1]
      ?.trim()
      .split(/\s+/)
      .map(Number);
    if (viewBox?.length === 4 && viewBox[2] && viewBox[3])
      return { largura: viewBox[2], altura: viewBox[3] };
    const largura = texto.match(/\bwidth\s*=\s*"([\d.]+)/)?.[1];
    const altura = texto.match(/\bheight\s*=\s*"([\d.]+)/)?.[1];
    return {
      ...(largura ? { largura: Number(largura) } : {}),
      ...(altura ? { altura: Number(altura) } : {}),
    };
  }
  return {};
}

async function coletarImagens(
  documento: Elemento,
  urlRota: URL,
): Promise<Map<string, NonNullable<No["imagem"]>>> {
  const fontes = new Set<string>();
  const andar = (elemento: Elemento) => {
    if (elemento.tag === "img" && elemento.atributos.src)
      fontes.add(elemento.atributos.src);
    for (const filho of elemento.filhos)
      if (typeof filho !== "string") andar(filho);
  };
  andar(documento);
  return coletarImagensDeFontes(fontes, urlRota);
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

// Mesma coleta pra captura renderizada (Playwright/CDP): os img
// vêm com src nos atributos, os bytes buscamos aqui.
export async function aplicarImagensDaArvore(
  raiz: No,
  urlRota: URL,
  rasterizer?: ImageRasterizer,
): Promise<void> {
  const fontes = new Set<string>();
  const andar = (no: No) => {
    if (no.tag === "img" && no.atributos?.src) fontes.add(no.atributos.src);
    for (const filho of no.filhos) andar(filho);
  };
  andar(raiz);
  aplicarImagens(
    raiz,
    await coletarImagensDeFontes(fontes, urlRota, rasterizer),
  );
}

async function coletarImagensDeFontes(
  fontes: Set<string>,
  urlRota: URL,
  rasterizer?: ImageRasterizer,
): Promise<Map<string, NonNullable<No["imagem"]>>> {
  const imagens = new Map<string, NonNullable<No["imagem"]>>();
  for (const src of fontes) {
    try {
      let bytes: Uint8Array;
      let tipoConteudo = "";
      if (src.startsWith("data:")) {
        const m = src.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
        if (!m) continue;
        tipoConteudo = m[1] ?? "";
        bytes = m[2]
          ? Uint8Array.from(atob(m[3] ?? ""), (c) => c.charCodeAt(0))
          : new TextEncoder().encode(decodeURIComponent(m[3] ?? ""));
      } else {
        const resposta = await fetch(new URL(src, urlRota), {
          signal: AbortSignal.timeout(10000),
        });
        if (!resposta.ok) continue;
        tipoConteudo = resposta.headers.get("content-type") ?? "";
        bytes = new Uint8Array(await resposta.arrayBuffer());
      }
      if (bytes.length === 0 || bytes.length > LIMITE_IMAGEM) continue;
      const tipo = tipoConteudo.includes("png")
        ? "png"
        : tipoConteudo.includes("jpeg") || tipoConteudo.includes("jpg")
          ? "jpeg"
          : tipoConteudo.includes("gif")
            ? "gif"
            : tipoConteudo.includes("svg")
              ? "svg"
              : /\.png($|\?)/i.test(src)
                ? "png"
                : /\.jpe?g($|\?)/i.test(src)
                  ? "jpeg"
                  : /\.gif($|\?)/i.test(src)
                    ? "gif"
                    : /\.svg($|\?)/i.test(src)
                      ? "svg"
                      : null;
      // Formato que o Figma não aceita como paint IMAGE (svg cru
      // virava quadrado vazio nos ícones de projeto, webp/avif
      // sumiam): rasteriza pra PNG na página da captura, ou via
      // ffmpeg; sem nenhum dos dois, fica só o alt/src e o gate
      // do comparador reprova o paint.
      const needsRaster =
        tipo === "svg" ||
        (!tipo &&
          (tipoConteudo.includes("webp") ||
            tipoConteudo.includes("avif") ||
            /\.(webp|avif)($|\?)/i.test(src)));
      if (needsRaster || !tipo) {
        const convertido =
          (rasterizer
            ? await rasterizer({ src, bytes, contentType: tipoConteudo })
            : null) ?? converterParaPng(bytes);
        if (!convertido) continue;
        imagens.set(src, {
          src,
          tipo: "png",
          ...dimensoesImagem(convertido, "png"),
          dados: Buffer.from(convertido).toString("base64"),
        });
        continue;
      }
      imagens.set(src, {
        src,
        tipo,
        ...dimensoesImagem(bytes, tipo),
        dados: Buffer.from(bytes).toString("base64"),
      });
    } catch {
      // Imagem inacessível: fica só o alt/src no nó.
    }
  }
  return imagens;
}

function aplicarImagens(
  no: No,
  imagens: Map<string, NonNullable<No["imagem"]>>,
) {
  if (no.tag === "img" && no.atributos?.src) {
    const imagem = imagens.get(no.atributos.src);
    if (imagem) no.imagem = imagem;
  }
  for (const filho of no.filhos) aplicarImagens(filho, imagens);
}

export async function capturarViaFetch(
  urlBase: string,
  rota: string,
  cssFonte: string,
  tamanhos: { largura: number; altura: number }[] = [
    { largura: 1440, altura: 900 },
  ],
): Promise<CapturaRota[]> {
  const urlRota = new URL(rota, urlBase);
  const resposta = await fetch(urlRota, {
    signal: AbortSignal.timeout(15000),
  });
  if (!resposta.ok)
    throw new Error(`rota ${rota} respondeu HTTP ${resposta.status}`);
  const html = await resposta.text();
  const documento = parseHtml(html);
  const titulo = textoDe(achar(documento, "title") ?? documento) || rota;

  // CSS: fonte do projeto primeiro, depois o da página (style + link,
  // incluindo stylesheet/less e .scss — o playground do lab é Less).
  // O registro de @layer é compartilhado: a ordem de declaração das
  // layers é global no documento, não por folha.
  const camadas = new Map<string, number>();
  let regras = parseCss(cssFonte, 0, camadas);
  const coletar = async (elemento: Elemento): Promise<void> => {
    if (elemento.tag === "style") {
      const tipo = tipoDoEstilo(
        (elemento.atributos.type ?? "").replace("text/", ""),
        "inline.css",
      );
      const css = await expandirImports(
        achatarEstilos(
          elemento.filhos
            .filter((f): f is string => typeof f === "string")
            .join(""),
          tipo ?? "css",
        ),
        urlRota.href,
      );
      regras = regras.concat(parseCss(css, regras.length, camadas));
    }
    if (elemento.tag === "link" && elemento.atributos.href) {
      const tipo = tipoDoEstilo(
        elemento.atributos.rel ?? "",
        elemento.atributos.href,
      );
      if (tipo) {
        try {
          const url = new URL(elemento.atributos.href, urlRota);
          const respostaCss = await fetch(url, {
            signal: AbortSignal.timeout(10000),
          });
          if (respostaCss.ok) {
            const css = await expandirImports(
              achatarEstilos(await respostaCss.text(), tipo),
              url.href,
            );
            regras = regras.concat(parseCss(css, regras.length, camadas));
          }
        } catch {
          // CSS externo inacessível: segue sem ele.
        }
      }
    }
    for (const filho of elemento.filhos) {
      if (typeof filho !== "string") await coletar(filho);
    }
  };
  await coletar(documento);

  const imagens = await coletarImagens(documento, urlRota);
  const theme = extrairTheme(regras);
  // Análise via fetch é parcial: meta e CSS do fonte, sem peso de
  // recursos (isso só o navegador mede). O relatório diz a origem.
  const meta: Record<string, string> = {};
  const coletarMeta = (elemento: Elemento): void => {
    if (elemento.tag === "meta") {
      const chave =
        elemento.atributos.property ?? elemento.atributos.name ?? "";
      if (chave && elemento.atributos.content)
        meta[chave] = elemento.atributos.content;
    }
    for (const filho of elemento.filhos)
      if (typeof filho !== "string") coletarMeta(filho);
  };
  coletarMeta(documento);
  const analise: AnaliseCaptura = {
    meta,
    recursos: [],
    css: {
      folhas: 0,
      regras: regras.length,
      regrasHover: regras.filter((r) => r.seletor.includes(":hover")).length,
      reduzMovimento: cssFonte.includes("prefers-reduced-motion"),
      breakpoints: [
        ...new Set(
          [...cssFonte.matchAll(/(?:min|max)-width:\s*([\d.]+)px/g)].map((m) =>
            Number(m[1]),
          ),
        ),
      ].sort((a, b) => a - b),
      animacoes: [
        ...new Set(
          [...cssFonte.matchAll(/@keyframes\s+([\w-]+)/g)].map(
            (m) => m[1] ?? "",
          ),
        ),
      ].filter(Boolean),
    },
  };
  const varsTheme = { ...theme[theme.padrao ?? "claro"] };
  const corpo = achar(documento, "body") ?? documento;
  // Uma árvore por tamanho: @media de largura muda o layout de
  // verdade entre mobile e widescreen, não é a mesma tela clonada.
  return tamanhos.map((tamanho) => {
    const ctx: ContextoCaptura = {
      regras,
      varsTheme,
      viewport: {
        largura: tamanho.largura,
        altura: tamanho.altura,
        esquema: theme.padrao ?? "claro",
      },
      cache: new Map(),
    };
    const raiz = converter(corpo, ctx, {}, varsTheme) ?? {
      tag: "body",
      classes: [],
      estilos: {},
      filhos: [],
    };
    aplicarImagens(raiz, imagens);
    return { titulo, raiz, theme, analise };
  });
}
