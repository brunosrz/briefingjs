import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { computarEstilos, extrairTheme, parseCss, type Regra } from "./css.js";
import { achar, type Elemento, parseHtml, textoDe } from "./html.js";
import type { Estilos, No, Theme } from "./types.js";

export interface CapturaRota {
  titulo: string;
  raiz: No;
  theme: Theme;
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

function inlineEstilos(atributo: string | undefined): Estilos {
  const estilos: Estilos = {};
  if (!atributo) return estilos;
  for (const parte of atributo.split(";")) {
    const sep = parte.indexOf(":");
    if (sep === -1) continue;
    estilos[parte.slice(0, sep).trim()] = parte.slice(sep + 1).trim();
  }
  return estilos;
}

function converter(
  elemento: Elemento,
  regras: Regra[],
  vars: Record<string, string>,
  paiEstilos: Estilos,
): No | null {
  if (IGNORAR.has(elemento.tag)) return null;
  const classes = (elemento.atributos.class ?? "").split(/\s+/).filter(Boolean);
  const simples = {
    tag: elemento.tag,
    classes,
    ...(elemento.atributos.id ? { id: elemento.atributos.id } : {}),
    ...(elemento.pai
      ? {
          pai: {
            tag: elemento.pai.tag,
            classes: (elemento.pai.atributos.class ?? "")
              .split(/\s+/)
              .filter(Boolean),
            ...(elemento.pai.atributos.id
              ? { id: elemento.pai.atributos.id }
              : {}),
          },
        }
      : {}),
  };
  const estilos = computarEstilos(
    simples,
    regras,
    vars,
    inlineEstilos(elemento.atributos.style),
    paiEstilos,
  );

  const textoDireto = elemento.filhos
    .filter((f): f is string => typeof f === "string")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const filhos: No[] = [];
  for (const filho of elemento.filhos) {
    if (typeof filho === "string") continue;
    const convertido = converter(filho, regras, vars, estilos);
    if (convertido) filhos.push(convertido);
  }
  const no: No = { tag: elemento.tag, classes, estilos, filhos };
  if (elemento.atributos.id) no.id = elemento.atributos.id;
  if (estilos.display === "none" || "hidden" in elemento.atributos)
    no.oculto = true;
  const data = Object.fromEntries(
    Object.entries(elemento.atributos).filter(([k]) => k.startsWith("data-")),
  );
  if (Object.keys(data).length) no.atributos = data;
  if (textoDireto) no.texto = textoDireto;
  if (elemento.tag === "img" && elemento.atributos.src) {
    no.texto = elemento.atributos.alt || elemento.atributos.src;
  }
  return no;
}

// CSS do código-fonte: tokens e classes customizadas que o dev
// server injeta via JS (Vite) e não aparecem no HTML servido.
export function cssDoFonte(pasta: string): string {
  const partes: string[] = [];
  const andar = (atual: string, profundidade: number) => {
    if (profundidade > 4 || !existsSync(atual)) return;
    for (const nome of readdirSync(atual)) {
      if (nome === "node_modules" || nome.startsWith(".")) continue;
      const caminho = join(atual, nome);
      if (statSync(caminho).isDirectory()) andar(caminho, profundidade + 1);
      else if (nome.endsWith(".css"))
        partes.push(readFileSync(caminho, "utf8"));
    }
  };
  andar(join(pasta, "src"), 0);
  andar(join(pasta, "app"), 0);
  andar(join(pasta, "styles"), 0);
  return partes.join("\n");
}

export async function capturarViaFetch(
  urlBase: string,
  rota: string,
  cssFonte: string,
): Promise<CapturaRota> {
  const resposta = await fetch(new URL(rota, urlBase), {
    signal: AbortSignal.timeout(15000),
  });
  if (!resposta.ok)
    throw new Error(`rota ${rota} respondeu HTTP ${resposta.status}`);
  const html = await resposta.text();
  const documento = parseHtml(html);
  const titulo = textoDe(achar(documento, "title") ?? documento) || rota;

  // CSS: fonte do projeto primeiro, depois o da página (style + link).
  let regras = parseCss(cssFonte);
  const coletar = async (elemento: Elemento): Promise<void> => {
    if (elemento.tag === "style") {
      regras = regras.concat(parseCss(textoDe(elemento), regras.length));
    }
    if (
      elemento.tag === "link" &&
      elemento.atributos.rel === "stylesheet" &&
      elemento.atributos.href
    ) {
      try {
        const css = await (
          await fetch(new URL(elemento.atributos.href, urlBase))
        ).text();
        regras = regras.concat(parseCss(css, regras.length));
      } catch {
        // CSS externo inacessível: segue sem ele.
      }
    }
    for (const filho of elemento.filhos) {
      if (typeof filho !== "string") await coletar(filho);
    }
  };
  await coletar(documento);

  const theme = extrairTheme(regras);
  const vars = { ...theme[theme.padrao ?? "claro"] };
  const corpo = achar(documento, "body") ?? documento;
  const raiz = converter(corpo, regras, vars, {}) ?? {
    tag: "body",
    classes: [],
    estilos: {},
    filhos: [],
  };
  return { titulo, raiz, theme };
}
