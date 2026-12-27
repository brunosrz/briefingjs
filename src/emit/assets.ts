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
  type AssetInput,
  type ClassifiedAsset,
  classifyAsset,
} from "../core/security.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface CollectAssetsOptions {
  declarations?: AssetDeclaration[];
  /** Raiz do site: arquivo local existing aqui é evidência project-file. */
  siteRoot?: string;
  /** Pasta do artefato do motor: idem, é o que foi servido/capturado. */
  engineOutputDir?: string;
  /** CSS fonte do projeto (@font-face e background-image declareds). */
  cssSources?: { path: string; css: string }[] | string;
  /** URL base servida: src same-origin vira path do artefato. */
  baseUrl?: string;
}

function globMatches(pattern: string, value: string): boolean {
  if (!pattern.includes("*")) return pattern === value;
  const escaped = pattern
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}$`).test(value);
}

function declarationOf(
  asset: AssetInput,
  declarations: AssetDeclaration[],
): AssetDeclaration | undefined {
  const candidates = [asset.src, asset.path, asset.name, asset.id].filter(
    (v): v is string => typeof v === "string" && v !== "",
  );
  return declarations.find((d) =>
    candidates.some((c) => globMatches(d.match, c)),
  );
}

/** Caminho local do src, se ele aponta pra dentro do projeto/output. */
function arquivoLocal(src: string, opts: CollectAssetsOptions): string | null {
  let path = src.split(/[?#]/)[0] ?? src;
  if (/^https?:\/\//i.test(path)) {
    if (!opts.baseUrl) return null;
    try {
      const url = new URL(path);
      const base = new URL(opts.baseUrl);
      if (url.origin !== base.origin) return null;
      path = decodeURIComponent(url.pathname);
    } catch {
      return null;
    }
  }
  if (/^(data|canvas|blob):/i.test(path)) return null;
  const relativo = path.replace(/^\.?\//, "");
  for (const root of [opts.siteRoot, opts.engineOutputDir]) {
    if (!root) continue;
    for (const candidate of [
      join(root, relativo),
      join(root, "public", relativo),
    ]) {
      const absoluto = resolve(candidate);
      if (absoluto.startsWith(resolve(root)) && existsSync(absoluto))
        return absoluto;
    }
  }
  return null;
}

function comEvidencia(
  asset: AssetInput,
  opts: CollectAssetsOptions,
): ClassifiedAsset {
  const declaracao = declarationOf(asset, opts.declarations ?? []);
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
      evidence: `declared em sites[].assets[] (match: ${declaracao.match})`,
    });
  }
  const src = asset.src ?? asset.path ?? "";
  if (src && !asset.classification) {
    const local = arquivoLocal(src, opts);
    if (local)
      return classifyAsset({
        ...asset,
        classification: "project-file",
        evidence: `file dentro do project/artefato servido: ${local}`,
      });
    // Caminho relativo servido pelo próprio artefato (same-origin
    // na captura) sem arquivo achado no disco: evidência fraca —
    // continua unknown, não inventa project-file.
  }
  return classifyAsset(asset);
}

const URL_CSS = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"']+))\s*\)/g;

function urlsCss(value: string): string[] {
  const urls: string[] = [];
  for (const m of value.matchAll(URL_CSS)) {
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
 * declared não-redistribuível).
 */
export function collectAssets(
  bundle: unknown,
  graph: unknown,
  opts: CollectAssetsOptions = {},
): ClassifiedAsset[] {
  const porChave = new Map<string, AssetInput>();
  const adicionar = (asset: AssetInput) => {
    const chave = `${asset.kind ?? "image"}|${asset.src ?? asset.path ?? asset.name ?? ""}`;
    if (!porChave.has(chave)) porChave.set(chave, asset);
  };

  const walk = (v: unknown): void => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
      return;
    }
    const o = v as Obj;
    const img = isObj(o.image) ? o.image : isObj(o.image) ? o.image : null;
    if (img && typeof img.src === "string" && img.src)
      adicionar({ src: img.src, path: img.src, kind: "image" });
    if (
      o.kind === "asset" &&
      isObj(o.payload) &&
      typeof o.payload.src === "string"
    )
      adicionar({ src: o.payload.src, path: o.payload.src, kind: "image" });
    const styles = isObj(o.styles)
      ? o.styles
      : isObj(o.styles)
        ? o.styles
        : isObj(o.style)
          ? o.style
          : null;
    if (styles) {
      for (const field of [
        "background-image",
        "backgroundImage",
        "background",
      ]) {
        const value = styles[field];
        if (typeof value === "string")
          for (const url of urlsCss(value))
            adicionar({ src: url, path: url, kind: "background" });
      }
      const familia = styles["font-family"] ?? styles.fontFamily;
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
    for (const value of Object.values(o)) walk(value);
  };
  walk(bundle);
  walk(graph);

  // @font-face e background-image do CSS fonte do projeto.
  const fontesCss =
    typeof opts.cssSources === "string"
      ? [{ path: "(css)", css: opts.cssSources }]
      : (opts.cssSources ?? []);
  for (const fonte of fontesCss) {
    for (const block of fonte.css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const corpo = block[1] ?? "";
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
                evidence: `@font-face em ${fonte.path} -> file no project: ${localCss}`,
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
                evidence: `background-image em ${fonte.path} -> file no project: ${localCss}`,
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
