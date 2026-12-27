// Coleta de assets pra o gate de licença: imagem capturada,
// background-image e fontes (família usada + @font-face). A
// classificação é por evidência observada — arquivo dentro do
// projeto/output servido, canvas renderizado, data: embutido no
// fonte — ou por declaração do dono em sites[].assets[]. URL
// remota sem declaração NÃO vira "origem: remote" conhecida:
// baixar não é ter licença, e o gate bloqueia.

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { AssetDeclaration } from "../core/contracts.js";
import {
  classifyAsset,
  type AssetInput,
  type ClassifiedAsset,
} from "../core/security.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface CollectAssetsOptions {
  declarations?: AssetDeclaration[];
  /** Raiz do site: arquivo local existente aqui é evidência project-file. */
  siteRoot?: string;
  /** Pasta do artefato do motor: idem, é o que foi servido/capturado. */
  engineOutputDir?: string;
  /** CSS fonte do projeto (@font-face e background-image declarados). */
  cssSources?: { path: string; css: string }[] | string;
  /** URL base servida: src same-origin vira caminho do artefato. */
  baseUrl?: string;
}

function globCasa(padrao: string, valor: string): boolean {
  if (!padrao.includes("*")) return padrao === valor;
  const escapado = padrao
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escapado}$`).test(valor);
}

function declaracaoDe(
  asset: AssetInput,
  declarations: AssetDeclaration[],
): AssetDeclaration | undefined {
  const candidatos = [asset.src, asset.path, asset.name, asset.id].filter(
    (v): v is string => typeof v === "string" && v !== "",
  );
  return declarations.find((d) => candidatos.some((c) => globCasa(d.match, c)));
}

/** Caminho local do src, se ele aponta pra dentro do projeto/output. */
function arquivoLocal(src: string, opts: CollectAssetsOptions): string | null {
  let caminho = src.split(/[?#]/)[0] ?? src;
  if (/^https?:\/\//i.test(caminho)) {
    if (!opts.baseUrl) return null;
    try {
      const url = new URL(caminho);
      const base = new URL(opts.baseUrl);
      if (url.origin !== base.origin) return null;
      caminho = decodeURIComponent(url.pathname);
    } catch {
      return null;
    }
  }
  if (/^(data|canvas|blob):/i.test(caminho)) return null;
  const relativo = caminho.replace(/^\.?\//, "");
  for (const raiz of [opts.siteRoot, opts.engineOutputDir]) {
    if (!raiz) continue;
    for (const candidato of [
      join(raiz, relativo),
      join(raiz, "public", relativo),
    ]) {
      const absoluto = resolve(candidato);
      if (absoluto.startsWith(resolve(raiz)) && existsSync(absoluto))
        return absoluto;
    }
  }
  return null;
}

function comEvidencia(
  asset: AssetInput,
  opts: CollectAssetsOptions,
): ClassifiedAsset {
  const declaracao = declaracaoDe(asset, opts.declarations ?? []);
  if (declaracao) {
    return classifyAsset({
      ...asset,
      ...(declaracao.origin ? { origin: declaracao.origin } : {}),
      ...(declaracao.license ? { license: declaracao.license } : {}),
      ...(declaracao.source ? { source: declaracao.source } : {}),
      ...(declaracao.redistributable !== undefined
        ? { redistributable: declaracao.redistributable }
        : {}),
      classification: "declared",
      evidence: `declarado em sites[].assets[] (match: ${declaracao.match})`,
    });
  }
  const src = asset.src ?? asset.path ?? "";
  if (src && !asset.classification) {
    const local = arquivoLocal(src, opts);
    if (local)
      return classifyAsset({
        ...asset,
        classification: "project-file",
        evidence: `arquivo dentro do projeto/artefato servido: ${local}`,
      });
    // Caminho relativo servido pelo próprio artefato (same-origin
    // na captura) sem arquivo achado no disco: evidência fraca —
    // continua unknown, não inventa project-file.
  }
  return classifyAsset(asset);
}

const URL_CSS = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"']+))\s*\)/g;

function urlsCss(valor: string): string[] {
  const urls: string[] = [];
  for (const m of valor.matchAll(URL_CSS)) {
    const url = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (url) urls.push(url);
  }
  return urls;
}

/**
 * Assets do bundle/grafo + CSS fonte, classificados. Fontes:
 * família usada nos estilos (referência pelo nome, sem arquivo
 * embutido) e @font-face do CSS (arquivo local = project-file,
 * remoto sem declaração = aviso de referência, bloqueio só se
 * declarado não-redistribuível).
 */
export function collectAssets(
  bundle: unknown,
  graph: unknown,
  opts: CollectAssetsOptions = {},
): ClassifiedAsset[] {
  const porChave = new Map<string, AssetInput>();
  const adicionar = (asset: AssetInput) => {
    const chave = `${asset.kind ?? "imagem"}|${asset.src ?? asset.path ?? asset.name ?? ""}`;
    if (!porChave.has(chave)) porChave.set(chave, asset);
  };

  const andar = (v: unknown): void => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) andar(item);
      return;
    }
    const o = v as Obj;
    const img = isObj(o.imagem) ? o.imagem : isObj(o.image) ? o.image : null;
    if (img && typeof img.src === "string" && img.src)
      adicionar({ src: img.src, path: img.src, kind: "imagem" });
    if (
      o.kind === "asset" &&
      isObj(o.payload) &&
      typeof o.payload.src === "string"
    )
      adicionar({ src: o.payload.src, path: o.payload.src, kind: "imagem" });
    const estilos = isObj(o.estilos)
      ? o.estilos
      : isObj(o.styles)
        ? o.styles
        : isObj(o.style)
          ? o.style
          : null;
    if (estilos) {
      for (const campo of [
        "background-image",
        "backgroundImage",
        "background",
      ]) {
        const valor = estilos[campo];
        if (typeof valor === "string")
          for (const url of urlsCss(valor))
            adicionar({ src: url, path: url, kind: "background" });
      }
      const familia = estilos["font-family"] ?? estilos.fontFamily;
      if (typeof familia === "string") {
        const primeira = familia.split(",")[0]?.replace(/["']/g, "").trim();
        if (primeira && !primeira.startsWith("var("))
          adicionar({
            name: primeira,
            kind: "fonte",
            embedded: false,
          });
      }
    }
    for (const valor of Object.values(o)) andar(valor);
  };
  andar(bundle);
  andar(graph);

  // @font-face e background-image do CSS fonte do projeto.
  const fontesCss =
    typeof opts.cssSources === "string"
      ? [{ path: "(css)", css: opts.cssSources }]
      : (opts.cssSources ?? []);
  for (const fonte of fontesCss) {
    for (const bloco of fonte.css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const corpo = bloco[1] ?? "";
      const familia = corpo
        .match(/font-family\s*:\s*([^;]+)/)?.[1]
        ?.replace(/["']/g, "")
        .trim();
      for (const url of urlsCss(corpo)) {
        const localCss =
          !/^(https?:|data:)/i.test(url) && fonte.path.startsWith("/")
            ? resolve(dirname(fonte.path), url.split(/[?#]/)[0] ?? url)
            : null;
        adicionar({
          src: url,
          path: url,
          ...(familia ? { name: familia } : {}),
          kind: "fonte",
          embedded: false,
          ...(localCss && existsSync(localCss)
            ? {
                classification: "project-file" as const,
                evidence: `@font-face em ${fonte.path} -> arquivo no projeto: ${localCss}`,
              }
            : { evidence: `@font-face em ${fonte.path}` }),
        });
      }
    }
    for (const m of fonte.css.matchAll(/background(?:-image)?\s*:\s*([^;]+)/g))
      for (const url of urlsCss(m[1] ?? "")) {
        const localCss =
          !/^(https?:|data:)/i.test(url) && fonte.path.startsWith("/")
            ? resolve(dirname(fonte.path), url.split(/[?#]/)[0] ?? url)
            : null;
        adicionar({
          src: url,
          path: url,
          kind: "background",
          ...(localCss && existsSync(localCss)
            ? {
                classification: "project-file" as const,
                evidence: `background-image em ${fonte.path} -> arquivo no projeto: ${localCss}`,
              }
            : {}),
        });
      }
  }

  return [...porChave.values()]
    .map((asset) => comEvidencia(asset, opts))
    .sort((a, b) =>
      `${a.kind}|${a.src ?? a.name}`.localeCompare(
        `${b.kind}|${b.src ?? b.name}`,
      ),
    );
}
