// Emissão: buildar código JUNTO do Figma. O build normal do site
// (HTML/CSS/JS vanilla, Vite+TanStack+Nitro, qualquer motor)
// acontece de fato e o artefato dele é saída preservada — o
// briefingjs não substitui, desvia nem quebra esse build; ele
// emite, ao lado, os artefatos Figma (.fig, bundle-grafo, gabarito
// separado, prova, paleta, relatório) e um manifesto que registra
// os dois lados: artefato do motor + artefatos Figma.
// A base de emissão é a real de old/builder/src (gerarFig, lerFig,
// gerarProva, exportarPaleta, gerarRelatorio/Pdf), carregada por
// import dinâmico pra não acoplar tipos com contracts.ts (paralelo).

import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  assertScannedPaths,
  redactSecrets,
  scanArtifacts,
  type ArtifactInput,
  type AssetInput,
  type SecurityOptions,
  type SecurityReport,
} from "../core/security.js";
import { buildTheme, type CssSource, type ThemeEntity } from "../core/theme.js";
import {
  FIGMA_REAL_EVIDENCE,
  type AssetDeclaration,
  type ScreenshotPair,
} from "../core/contracts.js";
import {
  compareAll,
  renderCompareMarkdown,
  FIGMA_REAL_NOT_PROVED,
  type CompareReport,
} from "../compare/compare.js";
import { collectAssets } from "./assets.js";
import {
  buildFigNodeMap,
  extractFigStrings,
  figNodesOf,
  type FigNode,
  type FigNodeMap,
} from "./fig-nodes.js";

export { FIGMA_REAL_NOT_PROVED, FIGMA_REAL_EVIDENCE };
export type { FigNode, FigNodeMap };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface EngineArtifact {
  /** Motor do build normal: "vanilla" | "vite" | "nitro" | ... */
  builder: string;
  /** Pasta de saída do build normal (dist/, .output/, ...). */
  outputDir?: string;
  /** Arquivos do artefato do motor, se já enumerados pelo builder. */
  files?: { path: string; bytes?: number; sha256?: string }[];
  /** Comando do build normal que rodou (registro, não execução). */
  command?: string;
}

export interface EmitOptions {
  /** Artefato do build normal, preservado e registrado no manifesto. */
  engine?: EngineArtifact;
  cssSources?: CssSource[] | string;
  assets?: AssetInput[];
  /** Declarações sites[].assets[] do briefingjs.json. */
  assetDeclarations?: AssetDeclaration[];
  /** Raiz do site (evidência project-file de asset local). */
  siteRoot?: string;
  /** URL base servida (src same-origin vira caminho do artefato). */
  baseUrl?: string;
  fonte?: string;
  /**
   * Achado bloqueante (segredo ou licença) falha a emissão e nada
   * é promovido da quarentena pro destino. Padrão: true — desligar
   * é decisão explícita de quem chama, registrada no manifesto.
   */
  failOnSecret?: boolean;
  unknownAsset?: SecurityOptions["unknownAsset"];
  /** palette.jpg opt-in fora do núcleo. Padrão: false. */
  paletteJpg?: boolean;
  /** Pares de screenshot (determinismo rotulado + externos opcionais). */
  screenshots?: ScreenshotPair[];
  /** PNGs de screenshot pra gravar como artefato (screenshots/...). */
  screenshotArtifacts?: { path: string; png: Uint8Array }[];
  /** Artefatos extras da rodada (bundle.json, bundle-graph.json...),
   * emitidos e varridos junto, na mesma quarentena. */
  extraArtifacts?: { path: string; content: string | Uint8Array }[];
  /** Avisos/limitações da rodada, propagados pro manifesto (redigidos). */
  limitations?: string[];
  /** Rodar o comparador dentro da emissão (padrão: com gabarito). */
  compare?: boolean;
  /**
   * Registro extra da rodada (run: site/captura/hash...) mesclado
   * no manifesto ANTES da varredura — manifesto reescrito depois
   * da emissão ficaria fora do conjunto varrido.
   */
  manifestExtra?: Record<string, unknown>;
}

/** Emissão bloqueada por segurança: destino não recebeu artefato. */
export class SecurityBlockedError extends Error {
  readonly security: SecurityReport;
  constructor(security: SecurityReport) {
    super(
      "emissão bloqueada por segurança (quarentena descartada, destino intacto): " +
        security.findings
          .filter((f) => f.severity === "blocking")
          .map((f) => f.message)
          .join("; "),
    );
    this.name = "SecurityBlockedError";
    this.security = security;
  }
}

export interface ArtifactRecord {
  path: string;
  bytes: number;
  sha256: string;
  kind: "figma" | "engine";
}

export interface ContrastFailure {
  nodeName: string;
  text: string;
  mode: string;
  ratio: number;
  textColor: string;
  background: string;
  /** Variável do texto quando ligado (ex.: "surface" = casamento errado). */
  textVariable: string | null;
}

export interface PaintInspection {
  nodes: number;
  total: number;
  solid: number;
  image: number;
  gradient: number;
  boundToVariable: number;
  literal: number;
  /** Nós VARIABLE e modos da coleção relidos do .fig. */
  variables: number;
  modes: string[];
  /** Texto invisível por modo (contraste < 1,5 contra o fundo do pai). */
  contrastFailures: ContrastFailure[];
  note: string;
  error: string | null;
}

export interface EmitManifest {
  version: 1;
  generatedAt: string;
  figmaReal: "not-proved";
  figmaRealNote: string;
  /** Lab html provado no Figma real em 2026-12-26 (histórico). */
  figmaRealEvidence: typeof FIGMA_REAL_EVIDENCE;
  /** Esta emissão, especificamente, não foi reimportada. */
  thisEmissionReimported: false;
  limitations: string[];
  avisos: string[];
  palette: { jpgOptIn: boolean; jpgGenerated: boolean };
  screenshots: {
    pairs: {
      label: string;
      route: string;
      breakpoint: string;
      origin: string;
    }[];
    artifacts: string[];
  };
  figNodeMap: FigNodeMap["counts"] | null;
  run?: Record<string, unknown>;
  compare: {
    ok: boolean;
    failures: number;
    limitations: number;
    gates: { comparator: string; status: string }[];
  } | null;
  /** Build normal preservado: o briefingjs builda junto, não no lugar. */
  engine: {
    builder: string;
    command: string | null;
    outputDir: string | null;
    preserved: true;
    artifacts: ArtifactRecord[];
    note: string;
  } | null;
  artifacts: ArtifactRecord[];
  paints: PaintInspection;
  theme: { counts: ThemeEntity["counts"]; sanity: ThemeEntity["sanity"] };
  security: SecurityReport;
  gabarito: { present: boolean; note: string };
  counts: { telas: number; componentes: number };
}

export interface EmitResult {
  outDir: string;
  manifest: EmitManifest;
  files: string[];
  report: CompareReport | null;
  figNodeMap: FigNodeMap;
  limitations: string[];
  avisos: string[];
}

// --- base antiga (old/builder/src), import dinâmico ----------------

interface OldBuilder {
  gerarFig: (bundle: never) => Uint8Array;
  lerFig: (
    dados: Uint8Array,
    tipoRaiz?: string,
  ) => { mensagem: unknown; entradas?: Map<string, Uint8Array> };
  gerarProva: (bundle: never) => string;
  exportarPaleta: (
    bundle: never,
    pasta: string,
    fonte: string,
    opcoes?: { jpg?: boolean },
  ) => Promise<{ arquivos: string[]; avisos: string[] }>;
  gerarRelatorio: (bundle: never, fonte: string) => string;
  gerarRelatorioPdf: (bundle: never, fonte: string) => Uint8Array;
}

let oldCache: OldBuilder | null = null;

async function loadOldBuilder(): Promise<OldBuilder> {
  if (oldCache) return oldCache;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../../old/builder/src"),
    resolve(here, "../old/builder/src"),
    resolve(here, "../../old/builder/src"),
    resolve(process.cwd(), "old/builder/src"),
    resolve(process.cwd(), "dist/old/builder/src"),
  ];
  const found = candidates
    .map((c) => ({
      dir: c,
      ext: existsSync(join(c, "fig-bundle.js"))
        ? "js"
        : existsSync(join(c, "fig-bundle.ts"))
          ? "ts"
          : null,
    }))
    .find((c) => c.ext);
  if (!found?.ext)
    throw new Error(
      "base antiga não encontrada (old/builder/src): emissão .fig/prova/paleta depende dela nesta rodada",
    );
  const imp = async (name: string) =>
    (await import(
      pathToFileURL(join(found.dir, `${name}.${found.ext}`)).href
    )) as Record<string, unknown>;
  const [figBundle, fig, prova, cores, relatorio] = await Promise.all([
    imp("fig-bundle"),
    imp("fig"),
    imp("prova"),
    imp("cores"),
    imp("relatorio"),
  ]);
  oldCache = {
    gerarFig: figBundle.gerarFig as OldBuilder["gerarFig"],
    lerFig: fig.lerFig as OldBuilder["lerFig"],
    gerarProva: prova.gerarProva as OldBuilder["gerarProva"],
    exportarPaleta: cores.exportarPaleta as OldBuilder["exportarPaleta"],
    gerarRelatorio: relatorio.gerarRelatorio as OldBuilder["gerarRelatorio"],
    gerarRelatorioPdf:
      relatorio.gerarRelatorioPdf as OldBuilder["gerarRelatorioPdf"],
  };
  return oldCache;
}

/**
 * Decodifica o .fig (lerFig) e conta paints ligados a variável
 * (Paint.colorVar/stopsVar com alias pro nó VARIABLE) vs cor
 * literal sem vínculo. Relê também variáveis e modos da coleção:
 * a prova é o .fig emitido, não a intenção do emissor.
 */
export async function inspectFigPaints(
  figBytes: Uint8Array,
): Promise<PaintInspection> {
  const base: PaintInspection = {
    nodes: 0,
    total: 0,
    solid: 0,
    image: 0,
    gradient: 0,
    boundToVariable: 0,
    literal: 0,
    variables: 0,
    modes: [],
    contrastFailures: [],
    note: "paint ligado via colorVar recolore ao trocar o modo; literal sem vínculo é cor sem token ou casamento ambíguo",
    error: null,
  };
  try {
    const { lerFig } = await loadOldBuilder();
    const { mensagem } = lerFig(figBytes, "Message");
    const nodes =
      isObj(mensagem) && Array.isArray(mensagem.nodeChanges)
        ? mensagem.nodeChanges
        : [];
    base.nodes = nodes.length;
    const hasVariableRef = (v: unknown): boolean => {
      if (!isObj(v) && !Array.isArray(v)) return false;
      if (Array.isArray(v)) return v.some(hasVariableRef);
      return Object.entries(v).some(([k, val]) =>
        /boundVariable|variableAlias|alias/i.test(k)
          ? val != null
          : hasVariableRef(val),
      );
    };
    for (const node of nodes) {
      if (!isObj(node)) continue;
      if (node.type === "VARIABLE") base.variables++;
      if (node.type === "VARIABLE_SET" && Array.isArray(node.variableSetModes))
        for (const mode of node.variableSetModes)
          if (isObj(mode) && typeof mode.name === "string")
            base.modes.push(mode.name);
      for (const field of ["fillPaints", "strokePaints"]) {
        const paints = Array.isArray(node[field]) ? node[field] : [];
        for (const paint of paints) {
          if (!isObj(paint)) continue;
          base.total++;
          const type = typeof paint.type === "string" ? paint.type : "";
          if (type === "SOLID") base.solid++;
          else if (type === "IMAGE") base.image++;
          else if (type.startsWith("GRADIENT")) base.gradient++;
          if (hasVariableRef(paint)) base.boundToVariable++;
          else if (paint.color) base.literal++;
        }
      }
    }
    // Contraste texto × fundo do pai, resolvido POR MODO: paint
    // ligado resolve no valor da variável naquele modo, literal é
    // o mesmo nos dois. Título ligado em token de fundo passa no
    // round-trip e some na tela (branco no claro, preto no
    // escuro — Figma real 2026-12-26); aqui vira falha nomeada.
    type Cor = { r: number; g: number; b: number; a?: number };
    const ehCor = (v: unknown): v is Cor =>
      isObj(v) &&
      typeof v.r === "number" &&
      typeof v.g === "number" &&
      typeof v.b === "number";
    const hex = (c: Cor) =>
      `#${[c.r, c.g, c.b]
        .map((v) =>
          Math.round(Math.max(0, Math.min(1, v)) * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
    const luminancia = (c: Cor) => {
      const canal = (v: number) =>
        v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      return 0.2126 * canal(c.r) + 0.7152 * canal(c.g) + 0.0722 * canal(c.b);
    };
    const contraste = (a: Cor, b: Cor) => {
      const [maior, menor] = [luminancia(a), luminancia(b)].sort(
        (x, y) => y - x,
      );
      return ((maior ?? 0) + 0.05) / ((menor ?? 0) + 0.05);
    };
    const porGuid = new Map<string, Obj>();
    for (const node of nodes)
      if (isObj(node) && node.guid)
        porGuid.set(JSON.stringify(node.guid), node);
    const modosPorId = new Map<string, string>();
    for (const node of nodes)
      if (
        isObj(node) &&
        node.type === "VARIABLE_SET" &&
        Array.isArray(node.variableSetModes)
      )
        for (const modo of node.variableSetModes)
          if (isObj(modo) && modo.id && typeof modo.name === "string")
            modosPorId.set(JSON.stringify(modo.id), modo.name);
    const valorVariavel = (variavel: Obj, modo: string): Cor | null => {
      const valores =
        isObj(variavel.variableDataValues) &&
        Array.isArray(variavel.variableDataValues.entries)
          ? variavel.variableDataValues.entries
          : [];
      for (const entrada of valores) {
        if (
          !isObj(entrada) ||
          modosPorId.get(JSON.stringify(entrada.modeID)) !== modo
        )
          continue;
        const dado =
          isObj(entrada.variableData) && isObj(entrada.variableData.value)
            ? entrada.variableData.value.colorValue
            : null;
        if (ehCor(dado)) return dado;
      }
      return null;
    };
    const variavelDoPaint = (paint: Obj): Obj | null => {
      const alias =
        isObj(paint.colorVar) &&
        isObj(paint.colorVar.value) &&
        isObj(paint.colorVar.value.alias)
          ? paint.colorVar.value.alias.guid
          : null;
      return alias ? (porGuid.get(JSON.stringify(alias)) ?? null) : null;
    };
    const corDoPaint = (paint: Obj, modo: string): Cor | null => {
      const variavel = variavelDoPaint(paint);
      const base = variavel
        ? (valorVariavel(variavel, modo) ??
          (ehCor(paint.color) ? paint.color : null))
        : ehCor(paint.color)
          ? paint.color
          : null;
      if (!base) return null;
      // Alfa mora no opacity do paint (color.a sai 1): texto
      // desabilitado rgba(...,0.3) não é texto invisível de tema.
      const alfa =
        (base.a ?? 1) * (typeof paint.opacity === "number" ? paint.opacity : 1);
      return { ...base, a: alfa };
    };
    const pagina = nodes.find(
      (n) => isObj(n) && n.type === "VARIABLE" && n.name === "page",
    );
    const fundoDoPai = (node: Obj, modo: string): Cor | null => {
      let atual: Obj | undefined = node;
      for (let i = 0; i < 40 && atual; i++) {
        const pai: Obj | undefined = isObj(atual.parentIndex)
          ? porGuid.get(JSON.stringify(atual.parentIndex.guid))
          : undefined;
        if (!pai) break;
        const paints = Array.isArray(pai.fillPaints)
          ? pai.fillPaints.filter(isObj)
          : [];
        const visiveis = paints.filter(
          (p) =>
            p.visible !== false &&
            (typeof p.opacity !== "number" || p.opacity > 0.5),
        );
        if (visiveis.length) {
          const solido = visiveis.find((p) => p.type === "SOLID");
          // Fundo imagem/gradiente: contraste não é decidível aqui.
          if (!solido) return null;
          const cor = corDoPaint(solido, modo);
          if (cor && (cor.a ?? 1) > 0.5) return cor;
        }
        atual = pai;
      }
      return isObj(pagina) ? valorVariavel(pagina, modo) : null;
    };
    const modos = base.modes.length ? base.modes : ["(sem modo)"];
    // A themed screen is a theme variant with a literal
    // background stack: its text is judged in that screen's
    // mode only (judging a light variant in Escuro against its
    // literal light background invents invisible text). Symbol
    // model text has no themed screen ancestor — the instance
    // mode governs it — so it is still judged in every mode,
    // which is what catches text bound to a background token.
    const screenModeOf = (node: Obj): string | null => {
      let atual: Obj | undefined = node;
      for (let i = 0; i < 40 && atual; i++) {
        const pai: Obj | undefined = isObj(atual.parentIndex)
          ? porGuid.get(JSON.stringify(atual.parentIndex.guid))
          : undefined;
        if (!pai) break;
        if (pai.type === "SYMBOL") return null;
        if (pai.type === "FRAME" && typeof pai.name === "string") {
          if (/claro/.test(pai.name)) return "Claro";
          if (/escuro/.test(pai.name)) return "Escuro";
        }
        atual = pai;
      }
      return null;
    };
    const falhasVistas = new Set<string>();
    for (const node of nodes) {
      if (!isObj(node) || node.type !== "TEXT" || node.visible === false)
        continue;
      // Nó de medição/helper (xterm-char-measure, sr-only): invisível
      // por construção, não é texto do design.
      if (
        typeof node.name === "string" &&
        /measure|helper|sr-only|visually-hidden/i.test(node.name)
      )
        continue;
      const caracteres =
        isObj(node.textData) && typeof node.textData.characters === "string"
          ? node.textData.characters.trim()
          : "";
      if (!caracteres) continue;
      const paints = Array.isArray(node.fillPaints)
        ? node.fillPaints.filter(isObj)
        : [];
      const solido = paints.find(
        (p) => p.type === "SOLID" && p.visible !== false,
      );
      if (!solido) continue;
      const screenMode = screenModeOf(node);
      for (const modo of screenMode ? [screenMode] : modos) {
        const corTexto = corDoPaint(solido, modo);
        const fundo = fundoDoPai(node, modo);
        if (!corTexto || !fundo || (corTexto.a ?? 1) <= 0.5) continue;
        const ratio = contraste(corTexto, fundo);
        const chaveFalha = `${caracteres}|${modo}|${hex(corTexto)}|${hex(fundo)}`;
        if (ratio < 1.5 && !falhasVistas.has(chaveFalha)) {
          falhasVistas.add(chaveFalha);
          base.contrastFailures.push({
            // Texto do nó pode ser o próprio segredo: relatório
            // aponta o nó sem republicar o valor.
            nodeName: redactSecrets(
              typeof node.name === "string" ? node.name : "(texto)",
            ),
            text: redactSecrets(caracteres.slice(0, 60)),
            mode: modo,
            ratio: Math.round(ratio * 100) / 100,
            textColor: hex(corTexto),
            background: hex(fundo),
            textVariable: (() => {
              const v = variavelDoPaint(solido);
              return v && typeof v.name === "string" ? v.name : null;
            })(),
          });
        }
      }
    }
    return base;
  } catch (err) {
    return { ...base, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Nós do .fig decodificado via lerFig (casamento estrutural). */
export async function decodeFigNodes(figBytes: Uint8Array): Promise<FigNode[]> {
  const { lerFig } = await loadOldBuilder();
  const { mensagem } = lerFig(figBytes, "Message");
  return figNodesOf(mensagem);
}

/**
 * Image entry formats from the .fig zip (hash -> png/jpeg/gif/
 * svg/webp/...): raw SVG/WebP as IMAGE paint renders empty in
 * Figma, so the comparator gates on the actual bytes.
 */
export async function decodeFigImageFormats(
  figBytes: Uint8Array,
): Promise<Map<string, string>> {
  const { lerFig } = await loadOldBuilder();
  const { entradas } = lerFig(figBytes, "Message");
  const formats = new Map<string, string>();
  for (const [name, bytes] of entradas ?? []) {
    if (!name.startsWith("images/")) continue;
    const hash = name.slice("images/".length);
    const head = bytes.subarray(0, 16);
    const text = new TextDecoder().decode(head).trimStart();
    const format =
      head[0] === 0x89 && head[1] === 0x50
        ? "png"
        : head[0] === 0xff && head[1] === 0xd8
          ? "jpeg"
          : text.startsWith("GIF8")
            ? "gif"
            : text.startsWith("<svg") || text.startsWith("<?xml")
              ? "svg"
              : text.startsWith("RIFF")
                ? "webp"
                : "unknown";
    formats.set(hash, format);
  }
  return formats;
}

/** Strings do .fig decodificado via lerFig (varredura de segredo). */
export async function decodeFigStrings(
  figBytes: Uint8Array,
): Promise<string[]> {
  const { lerFig } = await loadOldBuilder();
  const { mensagem } = lerFig(figBytes, "Message");
  return extractFigStrings(mensagem);
}

// --- adaptação grafo -> bundle antigo (quando não vem bundle) ------

function isOldBundle(v: unknown): v is Obj {
  return isObj(v) && Array.isArray(v.telas) && isObj(v.theme);
}

/** Bundle antigo mínimo a partir do grafo, pra emissão não travar
 * quando o builder novo entrega só o grafo. Geometria/texto/estilo
 * vêm dos nós; o que não existe não é inventado. */
export function graphToOldBundle(graph: unknown, nome = "briefing"): Obj {
  const root = isObj(graph) ? graph : {};
  const list = Array.isArray(root.nodes)
    ? root.nodes
    : Array.isArray(root.entities)
      ? root.entities
      : [];
  const byId = new Map<string, Obj>();
  for (const item of list)
    if (isObj(item) && typeof item.id === "string") byId.set(item.id, item);
  const childrenOf = new Map<string, Obj[]>();
  const roots: Obj[] = [];
  for (const item of list) {
    if (!isObj(item)) continue;
    if (Array.isArray(item.children) && item.children.length) {
      roots.push(item);
      continue;
    }
    const parent = typeof item.parentId === "string" ? item.parentId : null;
    if (parent && byId.has(parent)) {
      const arr = childrenOf.get(parent) ?? [];
      arr.push(item);
      childrenOf.set(parent, arr);
    } else roots.push(item);
  }
  const toNo = (v: Obj): Obj => {
    const rect = isObj(v.rect)
      ? v.rect
      : isObj(v.retangulo)
        ? v.retangulo
        : null;
    const kids = [
      ...(Array.isArray(v.children) ? v.children.filter(isObj) : []),
      ...(childrenOf.get(String(v.id)) ?? []),
    ];
    const payload = isObj(v.payload) ? v.payload : {};
    return {
      tag:
        typeof v.tag === "string"
          ? v.tag
          : typeof v.kind === "string"
            ? v.kind
            : "div",
      classes: Array.isArray(v.classes)
        ? v.classes.filter((c) => typeof c === "string")
        : [],
      ...(typeof v.text === "string"
        ? { texto: v.text }
        : typeof v.texto === "string"
          ? { texto: v.texto }
          : {}),
      estilos: isObj(v.styles)
        ? v.styles
        : isObj(v.style)
          ? v.style
          : isObj(v.estilos)
            ? v.estilos
            : {},
      ...(isObj(payload.atributos) ? { atributos: payload.atributos } : {}),
      ...(rect
        ? {
            retangulo: {
              x: Number(rect.x ?? 0),
              y: Number(rect.y ?? 0),
              largura: Number(rect.width ?? rect.largura ?? 0),
              altura: Number(rect.height ?? rect.altura ?? 0),
            },
          }
        : {}),
      filhos: kids.map(toNo),
    };
  };
  const theme = isObj(root.theme) ? root.theme : {};
  const claro: Record<string, string> = {};
  const escuro: Record<string, string> = {};
  if (Array.isArray(theme.tokens))
    for (const t of theme.tokens)
      if (isObj(t) && typeof t.name === "string") {
        if (typeof t.valueLight === "string") claro[t.name] = t.valueLight;
        if (typeof t.valueDark === "string") escuro[t.name] = t.valueDark;
      }
  return {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto: {
      pasta: ".",
      nome,
      framework: "html",
      gerenciador: null,
      scriptDev: null,
    },
    captura: "navegador",
    theme: {
      claro: isObj(theme.claro) ? theme.claro : claro,
      escuro: isObj(theme.escuro) ? theme.escuro : escuro,
      ...(typeof theme.padrao === "string" ? { padrao: theme.padrao } : {}),
      ...(isObj(theme.origens) ? { origens: theme.origens } : {}),
      ...(Array.isArray(theme.bibliotecaVars)
        ? { bibliotecaVars: theme.bibliotecaVars }
        : {}),
    },
    componentes: [],
    biblioteca: [],
    telas: [
      {
        rota: typeof root.route === "string" ? root.route : "/",
        titulo: nome,
        tamanho: { nome: "wide", largura: 1366, altura: 768 },
        raiz:
          roots.length === 1 && roots[0]
            ? toNo(roots[0])
            : {
                tag: "body",
                classes: [],
                estilos: {},
                retangulo: { x: 0, y: 0, largura: 1366, altura: 768 },
                filhos: roots.map(toNo),
              },
      },
    ],
    avisos: ["bundle adaptado do grafo para emissão (sem captura antiga)"],
  };
}

// --- manifesto / artefatos ------------------------------------------

const sha256 = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

function recordEngineArtifacts(engine: EngineArtifact): ArtifactRecord[] {
  if (engine.files?.length)
    return engine.files.map((f) => ({
      path: f.path,
      bytes: f.bytes ?? 0,
      sha256: f.sha256 ?? "",
      kind: "engine" as const,
    }));
  if (!engine.outputDir || !existsSync(engine.outputDir)) return [];
  const records: ArtifactRecord[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const data = readFileSync(full);
        records.push({
          path: relative(engine.outputDir!, full),
          bytes: data.length,
          sha256: sha256(data),
          kind: "engine",
        });
      }
    }
  };
  walk(engine.outputDir);
  return records.sort((a, b) => a.path.localeCompare(b.path));
}

/** Artefatos conhecidos da emissão: promoção substitui estes e
 * remove resíduo de emissão anterior (ex.: palette.jpg de quando
 * o opt-in estava ligado) sem tocar em arquivo alheio do destino. */
const KNOWN_ARTIFACTS = [
  "bundle-grafo.json",
  "bundle-graph.json",
  "bundle.json",
  "gabarito.json",
  "theme.json",
  "prova.txt",
  "briefing.fig",
  "fig-node-map.json",
  "compare-report.json",
  "compare-report.md",
  "relatorio.md",
  "relatorio.pdf",
  "briefingjs-manifest.json",
  "paleta",
  "screenshots",
];

/**
 * Emite tudo, lado a lado com o build normal, em QUARENTENA:
 * bundle-grafo.json, gabarito.json (separado, quando fornecido),
 * theme.json, prova.txt, briefing.fig, fig-node-map.json, paleta/,
 * screenshots/, relatorio.md/pdf, compare-report.json/md (com
 * gabarito) e briefingjs-manifest.json. A varredura de segurança
 * cobre o conjunto completo emitido — manifesto, bundle, gabarito
 * e compare-report inclusos, binário decodificado (.fig via
 * lerFig, .aco UTF-16BE, PDF Tj, JPG fonte+metadado) — e achado
 * bloqueante (padrão) descarta a quarentena sem deixar artefato
 * novo no destino. Nunca escreve dentro da saída do motor.
 */
export async function emitAll(
  bundle: unknown,
  graph: unknown,
  gabarito: unknown,
  outDir: string,
  opts: EmitOptions = {},
): Promise<EmitResult> {
  if (opts.engine?.outputDir) {
    const engineDir = resolve(opts.engine.outputDir);
    const target = resolve(outDir);
    if (target === engineDir || target.startsWith(`${engineDir}/`))
      throw new Error(
        `outDir (${target}) dentro da saída do build normal (${engineDir}): briefingjs builda junto, sem substituir/desviar o artefato do motor`,
      );
  }
  const destino = resolve(outDir);
  mkdirSync(dirname(destino), { recursive: true });
  const quarentena = mkdtempSync(
    join(dirname(destino), ".briefingjs-quarentena-"),
  );
  try {
    const old = await loadOldBuilder();
    const oldBundle = isOldBundle(bundle)
      ? bundle
      : graphToOldBundle(graph ?? bundle);
    const fonte = opts.fonte ?? "build normal + briefingjs";
    const theme = buildTheme(bundle ?? graph, opts.cssSources);
    const failOnSecret = opts.failOnSecret ?? true;
    const paletteJpg = opts.paletteJpg ?? false;

    const written: ArtifactInput[] = [];
    const write = (
      name: string,
      data: string | Uint8Array,
      extra?: Partial<ArtifactInput>,
    ) => {
      const full = join(quarentena, name);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, data);
      written.push({ path: name, content: data, ...extra });
    };

    for (const extra of opts.extraArtifacts ?? [])
      write(extra.path, extra.content);
    write("bundle-grafo.json", `${JSON.stringify(graph ?? bundle, null, 2)}\n`);
    if (gabarito != null)
      write("gabarito.json", `${JSON.stringify(gabarito, null, 2)}\n`);
    write("theme.json", `${JSON.stringify(theme, null, 2)}\n`);
    const prova = old.gerarProva(oldBundle as never);
    write("prova.txt", prova);
    const figBytes = old.gerarFig(oldBundle as never);
    const figStrings = await decodeFigStrings(figBytes).catch(
      () => [] as string[],
    );
    write("briefing.fig", figBytes, { decodedTexts: figStrings });
    const figNodes = await decodeFigNodes(figBytes).catch(
      () => [] as FigNode[],
    );
    const { nodeMap: figNodeMap } = buildFigNodeMap(figNodes, graph, gabarito);
    write("fig-node-map.json", `${JSON.stringify(figNodeMap, null, 2)}\n`);

    const paleta = await old.exportarPaleta(
      oldBundle as never,
      join(quarentena, "paleta"),
      fonte,
      { jpg: paletteJpg },
    );
    const avisos: string[] = [...paleta.avisos];
    if (!paletteJpg)
      avisos.push(
        "palette.jpg fora da emissão (opt-in fora do núcleo: paletteJpg/--paleta-jpg pra gerar)",
      );
    const svgPaleta = existsSync(join(quarentena, "paleta", "palette.svg"))
      ? readFileSync(join(quarentena, "paleta", "palette.svg"), "utf8")
      : null;
    for (const nome of paleta.arquivos) {
      const full = join(quarentena, "paleta", nome);
      if (!existsSync(full)) continue;
      written.push({
        path: `paleta/${nome}`,
        content: readFileSync(full),
        // JPG: varre a fonte (SVG) antes da rasterização junto —
        // metadado do JPG a varredura decodifica sozinha.
        ...(nome.endsWith(".jpg") && svgPaleta
          ? { sourceText: svgPaleta }
          : {}),
      });
    }
    for (const shot of opts.screenshotArtifacts ?? [])
      write(shot.path, shot.png);
    write("relatorio.md", old.gerarRelatorio(oldBundle as never, fonte));
    write("relatorio.pdf", old.gerarRelatorioPdf(oldBundle as never, fonte));

    const paints = await inspectFigPaints(figBytes);
    const report =
      gabarito != null && opts.compare !== false
        ? await compareAll(gabarito, graph, figBytes, {
            provaTxt: prova,
            figNodeMap,
            ...(opts.screenshots?.length
              ? { screenshots: opts.screenshots }
              : {}),
          })
        : null;
    if (report) {
      write("compare-report.json", `${JSON.stringify(report, null, 2)}\n`);
      write("compare-report.md", renderCompareMarkdown(report));
    }

    const cssSources =
      typeof opts.cssSources === "string"
        ? [{ path: "(css)", css: opts.cssSources }]
        : (opts.cssSources ?? []).map((f) => ({
            path: f.path ?? "(css)",
            css: f.css,
          }));
    const assets = [
      ...collectAssets(bundle, graph, {
        declarations: opts.assetDeclarations ?? [],
        ...(opts.siteRoot ? { siteRoot: opts.siteRoot } : {}),
        ...(opts.engine?.outputDir
          ? { engineOutputDir: opts.engine.outputDir }
          : {}),
        cssSources,
        ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}),
      }),
      ...(opts.assets ?? []),
    ];
    const limitations = [
      ...(opts.limitations ?? []),
      ...(Array.isArray(oldBundle.avisos)
        ? (oldBundle.avisos as unknown[]).filter(
            (a): a is string => typeof a === "string",
          )
        : []),
      ...(report
        ? report.findings
            .filter((f) => f.severity === "limitation")
            .map((f) => `${f.comparator}: ${f.message}`)
        : [
            "comparador não rodou nesta emissão (sem gabarito ou compare: false)",
          ]),
    ].map(redactSecrets);
    const avisosRedigidos = avisos.map(redactSecrets);

    const montarManifest = (security: SecurityReport): EmitManifest => ({
      version: 1,
      generatedAt: new Date().toISOString(),
      figmaReal: "not-proved",
      figmaRealNote: FIGMA_REAL_NOT_PROVED,
      figmaRealEvidence: FIGMA_REAL_EVIDENCE,
      thisEmissionReimported: false,
      limitations,
      avisos: avisosRedigidos,
      palette: {
        jpgOptIn: paletteJpg,
        jpgGenerated: paleta.arquivos.includes("palette.jpg"),
      },
      screenshots: {
        pairs: (opts.screenshots ?? []).map((pair) => ({
          label:
            pair.label ??
            (pair.expected.origin === "determinism"
              ? "determinismo da captura (mesma tela, duas capturas — não é site × export)"
              : "site × export"),
          route: pair.obtained.route,
          breakpoint: pair.obtained.breakpoint,
          origin: pair.obtained.origin ?? pair.expected.origin ?? "site-export",
        })),
        artifacts: (opts.screenshotArtifacts ?? []).map((s) => s.path),
      },
      figNodeMap: figNodeMap.counts,
      ...(opts.manifestExtra ? { run: opts.manifestExtra } : {}),
      compare: report
        ? {
            ok: report.ok,
            failures: report.summary.failures,
            limitations: report.summary.limitations,
            gates: report.gates.map((g) => ({
              comparator: g.comparator,
              status: g.status,
            })),
          }
        : null,
      engine: opts.engine
        ? {
            builder: opts.engine.builder,
            command: opts.engine.command ?? null,
            outputDir: opts.engine.outputDir ?? null,
            preserved: true,
            artifacts: recordEngineArtifacts(opts.engine),
            note: "artefato do build normal preservado como saída; artefatos Figma emitidos ao lado, sem substituir/desviar/quebrar o build original",
          }
        : null,
      // O próprio manifesto fica fora da lista (hash de si mesmo
      // seria do provisório); ele está em security.scannedPaths.
      artifacts: written
        .filter((w) => w.path !== "briefingjs-manifest.json")
        .map((w) => ({
          path: w.path,
          bytes:
            typeof w.content === "string"
              ? Buffer.byteLength(w.content)
              : w.content.length,
          sha256: sha256(w.content),
          kind: "figma" as const,
        })),
      paints,
      theme: { counts: theme.counts, sanity: theme.sanity },
      security,
      gabarito: {
        present: gabarito != null,
        note:
          gabarito != null
            ? "gabarito.json separado: captura do site buildado de verdade, nunca o bundle validando a si mesmo"
            : "gabarito ausente nesta emissão: comparação fica sem verdade renderizada do build",
      },
      counts: {
        telas: Array.isArray(oldBundle.telas) ? oldBundle.telas.length : 0,
        componentes: Array.isArray(oldBundle.componentes)
          ? oldBundle.componentes.length
          : 0,
      },
    });

    // Manifesto entra no conjunto varrido: primeiro com segurança
    // provisória, depois a varredura completa regrava o manifesto
    // final e ele é revarrido (achado nele também bloqueia).
    const securityOpts: SecurityOptions = {
      ...(opts.unknownAsset ? { unknownAsset: opts.unknownAsset } : {}),
    };
    const manifestoProvisorio = montarManifest(
      scanArtifacts([], assets, securityOpts),
    );
    write(
      "briefingjs-manifest.json",
      `${JSON.stringify(manifestoProvisorio, null, 2)}\n`,
    );
    let security = scanArtifacts(written, assets, securityOpts);
    assertScannedPaths(
      security,
      written.map((w) => w.path),
    );
    const manifest = montarManifest(security);
    const manifestoFinal = `${JSON.stringify(manifest, null, 2)}\n`;
    writeFileSync(join(quarentena, "briefingjs-manifest.json"), manifestoFinal);
    const entradaManifesto = written.find(
      (w) => w.path === "briefingjs-manifest.json",
    );
    if (entradaManifesto) entradaManifesto.content = manifestoFinal;
    const revarredura = scanArtifacts(
      [{ path: "briefingjs-manifest.json", content: manifestoFinal }],
      [],
      securityOpts,
    );
    if (!revarredura.ok) {
      security = {
        ...security,
        ok: false,
        findings: [...security.findings, ...revarredura.findings],
        blocking: security.blocking + revarredura.blocking,
        redistributionBlocked: true,
      };
      manifest.security = security;
    }
    if (failOnSecret && !security.ok) throw new SecurityBlockedError(security);
    if (!security.ok)
      manifest.limitations = [
        ...manifest.limitations,
        "segurança: achado bloqueante presente e failOnSecret desligado explicitamente — artefato promovido sob responsabilidade de quem chamou",
      ];

    // Promoção: destino só recebe o conjunto varrido e aprovado.
    mkdirSync(destino, { recursive: true });
    for (const conhecido of KNOWN_ARTIFACTS)
      rmSync(join(destino, conhecido), { recursive: true, force: true });
    for (const entrada of readdirSync(quarentena))
      cpSync(join(quarentena, entrada), join(destino, entrada), {
        recursive: true,
      });
    return {
      outDir,
      manifest,
      files: written.map((w) => w.path),
      report,
      figNodeMap,
      limitations: manifest.limitations,
      avisos: avisosRedigidos,
    };
  } finally {
    rmSync(quarentena, { recursive: true, force: true });
  }
}

/** Compat com os stubs anteriores (bundle.ts/report.ts re-exportam). */
export function emptyBundle(builder: string): Obj {
  return {
    version: 1,
    entities: [],
    edges: [],
    manifest: { builder, figmaReal: "not-proved" },
  };
}

export function report(bundle: unknown): string {
  const root = isObj(bundle) ? bundle : {};
  const manifest = isObj(root.manifest) ? root.manifest : {};
  const entities = Array.isArray(root.entities) ? root.entities.length : 0;
  return `# Briefing\n\nBuilder: ${String(manifest.builder ?? "?")}\nEntidades: ${entities}\n${FIGMA_REAL_NOT_PROVED}\n`;
}

export function statDir(dir: string): boolean {
  return existsSync(dir) && statSync(dir).isDirectory();
}
