// Emissão: buildar código JUNTO do Figma. O build normal do site
// (HTML/CSS/JS vanilla, Vite+TanStack+Nitro, qualquer motor)
// acontece de fato e o artefato dele é saída preservada — o
// briefingjs não substitui, desvia nem quebra esse build; ele
// emite, ao lado, os artifacts Figma (.fig, bundle-graph, gabarito
// separado, prova, paleta, relatório) e um manifesto que registra
// os dois lados: artefato do motor + artifacts Figma.
// A emissão mora no próprio src (fig-bundle, fig-file, proof,
// colors, report), refazendo o comportamento da base antiga.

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
import {
  type CompareReport,
  compareAll,
  FIGMA_REAL_NOT_PROVED,
  renderCompareMarkdown,
} from "../compare/compare.js";
import { exportPalette } from "../core/colors.js";
import {
  type AssetDeclaration,
  FIGMA_REAL_EVIDENCE,
  type ScreenshotPair,
} from "../core/contracts.js";
import {
  asJsonStreamValue,
  type JsonStreamValue,
  writeJsonFileSync,
} from "../core/json-stream.js";
import type { CaptureBundle } from "../core/model.js";
import {
  type ArtifactInput,
  type AssetInput,
  assertScannedPaths,
  decodedTextsOf,
  redactSecrets,
  type SecurityOptions,
  type SecurityReport,
  scanArtifacts,
} from "../core/security.js";
import { buildTheme, type CssSource, type ThemeEntity } from "../core/theme.js";
import type { IntentionalGeometryDelta } from "../vtypes/components-first.js";
import {
  type FigNodeChange,
  type GraphRaw,
  type GraphRawNode,
  isJsonObject,
  type ManifestExtra,
  type RawCaptureBundle,
  type RawCaptureNode,
  type RunMetadata,
} from "../vtypes/index.js";
import { collectAssets } from "./assets.js";
import { readFig } from "./fig-file.js";
import {
  buildFigNodeMap,
  extractFigStrings,
  type FigNode,
  type FigNodeMap,
  figNodesOf,
} from "./fig-nodes.js";
import { generateBundleFig } from "./plan-fig.js";
import { generateProof } from "./proof.js";
import { generateReport, generateReportPdf } from "./report.js";

export type { FigNode, FigNodeMap };
export { FIGMA_REAL_EVIDENCE, FIGMA_REAL_NOT_PROVED };

const isObj = isJsonObject;

/** Narrow a raw bundle object into CaptureBundle, failing loudly. */
function assertCaptureBundle(value: RawCaptureBundle): CaptureBundle {
  if (!Array.isArray(value.screens) || !isJsonObject(value.project))
    throw new Error("bundle sem screens/project: forma CaptureBundle inválida");
  return value as RawCaptureBundle & CaptureBundle;
}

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
  /** URL base servida (src same-origin vira path do artefato). */
  baseUrl?: string;
  fonte?: string;
  /**
   * Achado bloqueante (segredo ou licença) falha a emissão e nada
   * é promovido da quarantine pro destino. Padrão: true — desligar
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
   * emitidos e varridos junto, na mesma quarantine. */
  extraArtifacts?: (
    | { path: string; content: string | Uint8Array }
    | { path: string; json: JsonStreamValue }
  )[];
  /** Avisos/limitações da rodada, propagados pro manifesto (redigidos). */
  limitations?: string[];
  /** Rodar o comparador dentro da emissão (padrão: com reference). */
  compare?: boolean;
  /**
   * Registro extra da rodada (run: site/captura/hash...) mesclado
   * no manifesto ANTES da varredura — manifesto reescrito depois
   * da emissão ficaria fora do conjunto varrido.
   */
  manifestExtra?: ManifestExtra;
}

/** Emissão bloqueada por segurança: destino não recebeu artefato. */
export class SecurityBlockedError extends Error {
  readonly security: SecurityReport;
  constructor(security: SecurityReport) {
    super(
      "emissão bloqueada por segurança (quarantine descartada, destination intacto): " +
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
  /** Nós VARIABLE e modes da coleção relidos do .fig. */
  variables: number;
  modes: string[];
  /** Texto invisível por mode (contraste < 1,5 contra o fundo do pai). */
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
  /** Abas com painel da tela de estado, dado tipado pro
   * comparador reler sem regex sobre limitacao. */
  substitutedPanels: string[];
  /** Deltas geometricos intencionais por frame (altura uniforme
   * de variante), dado tipado pro comparador conferir a cascata
   * contra reference+delta exato sem regex sobre limitacao. */
  intentionalDeltas: IntentionalGeometryDelta[];
  warnings: string[];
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
  run?: RunMetadata;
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
  reference: { present: boolean; note: string };
  counts: { screens: number; components: number };
}

export interface EmitResult {
  outDir: string;
  manifest: EmitManifest;
  files: string[];
  report: CompareReport | null;
  figNodeMap: FigNodeMap;
  limitations: string[];
  warnings: string[];
}

/**
 * Decodifica o .fig (readFig) e conta paints ligados a variável
 * (Paint.colorVar/stopsVar com alias pro nó VARIABLE) vs cor
 * literal sem vínculo. Relê também variáveis e modes da coleção:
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
    note: "paint ligado via colorVar recolore ao trocar o mode; literal sem vínculo é color sem token ou casamento ambíguo",
    error: null,
  };
  try {
    const { mensagem } = readFig(figBytes, "Message");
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
    // ligado resolve no valor da variável naquele mode, literal é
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
    const porGuid = new Map<string, FigNodeChange>();
    for (const node of nodes)
      if (isObj(node) && node.guid)
        porGuid.set(JSON.stringify(node.guid), node);
    const modesPorId = new Map<string, string>();
    for (const node of nodes)
      if (
        isObj(node) &&
        node.type === "VARIABLE_SET" &&
        Array.isArray(node.variableSetModes)
      )
        for (const mode of node.variableSetModes)
          if (isObj(mode) && mode.id && typeof mode.name === "string")
            modesPorId.set(JSON.stringify(mode.id), mode.name);
    const valorVariavel = (
      variavel: FigNodeChange,
      mode: string,
      seen: Set<string> = new Set(),
    ): Cor | null => {
      const valores =
        isObj(variavel.variableDataValues) &&
        Array.isArray(variavel.variableDataValues.entries)
          ? variavel.variableDataValues.entries
          : [];
      // Entrada do mode pedido; variavel de outro eixo (locale)
      // resolve pela entrada inicial e o alias segue no mode.
      const ordered = [
        ...valores.filter(
          (input) =>
            isObj(input) &&
            modesPorId.get(JSON.stringify(input.modeID)) === mode,
        ),
        ...valores.filter(
          (input) =>
            !isObj(input) ||
            modesPorId.get(JSON.stringify(input.modeID)) !== mode,
        ),
      ];
      for (const input of ordered) {
        if (!isObj(input)) continue;
        const value =
          isObj(input.variableData) && isObj(input.variableData.value)
            ? input.variableData.value
            : null;
        if (ehCor(value?.colorValue)) return value.colorValue;
        const aliasGuid =
          isObj(value?.alias) && value.alias.guid ? value.alias.guid : null;
        if (aliasGuid) {
          const key = JSON.stringify(aliasGuid);
          if (seen.has(key)) continue;
          seen.add(key);
          const target = porGuid.get(key);
          if (target) {
            const resolved = valorVariavel(target, mode, seen);
            if (resolved) return resolved;
          }
        }
        // So a entrada inicial de outro eixo vale como fallback.
        if (modesPorId.get(JSON.stringify(input.modeID)) !== mode) break;
      }
      return null;
    };
    const variavelDoPaint = (paint: FigNodeChange): FigNodeChange | null => {
      const alias =
        isObj(paint.colorVar) &&
        isObj(paint.colorVar.value) &&
        isObj(paint.colorVar.value.alias)
          ? paint.colorVar.value.alias.guid
          : null;
      return alias ? (porGuid.get(JSON.stringify(alias)) ?? null) : null;
    };
    const corDoPaint = (paint: FigNodeChange, mode: string): Cor | null => {
      const variavel = variavelDoPaint(paint);
      const base = variavel
        ? (valorVariavel(variavel, mode) ??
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
    const fundoDoPai = (node: FigNodeChange, mode: string): Cor | null => {
      let atual: FigNodeChange | undefined = node;
      for (let i = 0; i < 40 && atual; i++) {
        const pai: FigNodeChange | undefined = isObj(atual.parentIndex)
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
          const color = corDoPaint(solido, mode);
          if (color && (color.a ?? 1) > 0.5) return color;
        }
        atual = pai;
      }
      return isObj(pagina) ? valorVariavel(pagina, mode) : null;
    };
    const modes = base.modes.length ? base.modes : ["(sem mode)"];
    // A themed screen is a theme variant with a literal
    // background stack: its text is judged in that screen's
    // mode only (judging a light variant in Escuro against its
    // literal light background invents invisible text). Symbol
    // model text has no themed screen ancestor — the instance
    // mode governs it — so it is still judged in every mode,
    // which is what catches text bound to a background token.
    const screenModeOf = (node: FigNodeChange): string | null => {
      let atual: FigNodeChange | undefined = node;
      for (let i = 0; i < 40 && atual; i++) {
        const pai: FigNodeChange | undefined = isObj(atual.parentIndex)
          ? porGuid.get(JSON.stringify(atual.parentIndex.guid))
          : undefined;
        if (!pai) break;
        if (pai.type === "SYMBOL") return null;
        if (pai.type === "FRAME" && typeof pai.name === "string") {
          if (/light/.test(pai.name)) return "Claro";
          if (/dark/.test(pai.name)) return "Escuro";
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
      for (const mode of screenMode ? [screenMode] : modes) {
        const corTexto = corDoPaint(solido, mode);
        const background = fundoDoPai(node, mode);
        if (!corTexto || !background || (corTexto.a ?? 1) <= 0.5) continue;
        const ratio = contraste(corTexto, background);
        const chaveFalha = `${caracteres}|${mode}|${hex(corTexto)}|${hex(background)}`;
        if (ratio < 1.5 && !falhasVistas.has(chaveFalha)) {
          falhasVistas.add(chaveFalha);
          base.contrastFailures.push({
            // Texto do nó pode ser o próprio segredo: relatório
            // aponta o nó sem republicar o valor.
            nodeName: redactSecrets(
              typeof node.name === "string" ? node.name : "(text)",
            ),
            text: redactSecrets(caracteres.slice(0, 60)),
            mode: mode,
            ratio: Math.round(ratio * 100) / 100,
            textColor: hex(corTexto),
            background: hex(background),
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

/** Nós do .fig decodificado via readFig (casamento estrutural). */
export async function decodeFigNodes(figBytes: Uint8Array): Promise<FigNode[]> {
  const { mensagem } = readFig(figBytes, "Message");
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
  const { entries } = readFig(figBytes, "Message");
  const formats = new Map<string, string>();
  for (const [name, bytes] of entries ?? []) {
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

/**
 * Strings do .fig decodificado via readFig (varredura de segredo):
 * mensagem do canvas + entradas do contêiner. Imagem embutida
 * (`images/<sha1>`, sem extensão) carrega os bytes verbatim: PNG
 * com zTXt/iTXt comprimido, JPG/GIF/WebP/AVIF/ICO/fonte com metadado
 * ou SVG textual não existe nos bytes crus do .fig nem nas strings da
 * mensagem — sem decodificar pelo conteúdo (não há extensão),
 * a entrada, a varredura chamava o .fig de limpo com token dentro
 * da imagem. Entrada textual (meta.json) entra como texto.
 */
export async function decodeFigStrings(
  figBytes: Uint8Array,
): Promise<string[]> {
  const { mensagem, entries } = readFig(figBytes, "Message");
  const texts = extractFigStrings(mensagem);
  for (const [name, bytes] of entries ?? []) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 16));
    const imageExtension =
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e
        ? ".png"
        : bytes[0] === 0xff && bytes[1] === 0xd8
          ? ".jpg"
          : head.startsWith("GIF8")
            ? ".gif"
            : head.startsWith("RIFF") && head.slice(8, 12) === "WEBP"
              ? ".webp"
              : bytes[0] === 0 &&
                  bytes[1] === 0 &&
                  (bytes[2] === 1 || bytes[2] === 2) &&
                  bytes[3] === 0
                ? ".ico"
                : head.slice(4, 8) === "ftyp" &&
                    /(?:avif|avis|heic|heix|mif1|mif2)/.test(head.slice(8, 16))
                  ? ".avif"
                  : head.startsWith("wOFF")
                    ? ".woff"
                    : head.startsWith("wOF2")
                      ? ".woff2"
                      : head.startsWith("ttcf") ||
                          head.startsWith("OTTO") ||
                          (bytes[0] === 0 &&
                            bytes[1] === 1 &&
                            bytes[2] === 0 &&
                            bytes[3] === 0)
                        ? ".ttf"
                        : null;
    if (imageExtension) {
      texts.push(
        ...decodedTextsOf({ path: `${name}${imageExtension}`, content: bytes }),
      );
    } else if (
      /\.(json|svg|txt)$/i.test(name) ||
      head.trimStart().startsWith("<svg") ||
      head.trimStart().startsWith("<?xml")
    ) {
      // Entrada de imagem não tem extensão (images/<sha1>): SVG
      // embutido só é reconhecido pelo conteúdo.
      texts.push(new TextDecoder().decode(bytes));
    }
  }
  return texts;
}

// --- adaptação grafo -> bundle antigo (quando não vem bundle) ------

function isOldBundle(v: unknown): v is RawCaptureBundle {
  return isObj(v) && Array.isArray(v.screens) && isObj(v.theme);
}

/** Bundle antigo mínimo a partir do grafo, pra emissão não travar
 * quando o builder novo entrega só o grafo. Geometria/texto/estilo
 * vêm dos nós; o que não existe não é inventado. */
export function graphToOldBundle(
  graph: unknown,
  name = "briefingjs",
): RawCaptureBundle {
  const root = isObj(graph) ? graph : {};
  const list = Array.isArray(root.nodes)
    ? root.nodes
    : Array.isArray(root.entities)
      ? root.entities
      : [];
  const byId = new Map<string, GraphRawNode>();
  for (const item of list)
    if (isObj(item) && typeof item.id === "string") byId.set(item.id, item);
  const childrenOf = new Map<string, GraphRawNode[]>();
  const roots: GraphRawNode[] = [];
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
  const toNo = (v: GraphRawNode): RawCaptureNode => {
    const rect = isObj(v.rect) ? v.rect : isObj(v.rect) ? v.rect : null;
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
        ? { text: v.text }
        : typeof v.text === "string"
          ? { text: v.text }
          : {}),
      styles: Object.fromEntries(
        Object.entries(
          isObj(v.styles) ? v.styles : isObj(v.style) ? v.style : {},
        ).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      ),
      ...(isObj(payload.attributes)
        ? {
            attributes: Object.fromEntries(
              Object.entries(payload.attributes).filter(
                (entry): entry is [string, string] =>
                  typeof entry[1] === "string",
              ),
            ),
          }
        : {}),
      ...(rect
        ? {
            rect: {
              x: Number(rect.x ?? 0),
              y: Number(rect.y ?? 0),
              width: Number(rect.width ?? rect.width ?? 0),
              height: Number(rect.height ?? rect.height ?? 0),
            },
          }
        : {}),
      children: kids.map(toNo),
    };
  };
  const theme = isObj(root.theme) ? root.theme : {};
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  if (Array.isArray(theme.tokens))
    for (const t of theme.tokens)
      if (isObj(t) && typeof t.name === "string") {
        if (typeof t.valueLight === "string") light[t.name] = t.valueLight;
        if (typeof t.valueDark === "string") dark[t.name] = t.valueDark;
      }
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      folder: ".",
      name,
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    captureMode: "browser",
    theme: {
      light: isObj(theme.light) ? theme.light : light,
      dark: isObj(theme.dark) ? theme.dark : dark,
      ...(typeof theme.defaultMode === "string"
        ? { defaultMode: theme.defaultMode }
        : {}),
      ...(isObj(theme.origins) ? { origins: theme.origins } : {}),
      ...(Array.isArray(theme.libraryVars)
        ? { libraryVars: theme.libraryVars }
        : {}),
    },
    components: [],
    library: [],
    screens: [
      {
        route: typeof root.route === "string" ? root.route : "/",
        title: name,
        size: { name: "wide", width: 1366, height: 768 },
        root:
          roots.length === 1 && roots[0]
            ? toNo(roots[0])
            : {
                tag: "body",
                classes: [],
                styles: {},
                rect: { x: 0, y: 0, width: 1366, height: 768 },
                children: roots.map(toNo),
              },
      },
    ],
    warnings: [
      "bundle adaptado do grafo para emissão (sem captureMode antiga)",
    ],
  };
}

// --- manifesto / artifacts ------------------------------------------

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
          path: relative(engine.outputDir ?? "", full),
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
 * o opt-in estava ligado) sem tocar em arquivo alheio do destino.
 * Export só com nomes em inglês: os nomes legados em português
 * (paleta/, prova.txt, relatorio.*, briefing.fig) entram na
 * limpeza pra não duplicar pasta ao lado da atual (palette/). */
const KNOWN_ARTIFACTS = [
  "bundle-graph.json",
  "bundle.json",
  "reference.json",
  "theme.json",
  "proof.txt",
  "briefingjs.fig",
  "fig-node-map.json",
  "compare-report.json",
  "compare-report.md",
  "report.md",
  "report.pdf",
  "briefingjs-manifest.json",
  "palette",
  "screenshots",
  "paleta",
  "prova.txt",
  "relatorio.md",
  "relatorio.pdf",
  "briefing.fig",
];

/**
 * Emite tudo, lado a lado com o build normal, em QUARENTENA:
 * bundle-graph.json, reference.json (separado, quando fornecido),
 * theme.json, proof.txt, briefingjs.fig, fig-node-map.json, palette/,
 * screenshots/, report.md/pdf, compare-report.json/md (com
 * gabarito) e briefingjs-manifest.json. A varredura de segurança
 * cobre o conjunto completo emitido — manifesto, bundle, gabarito
 * e compare-report inclusos, binário decodificado (.fig via
 * readFig, .aco UTF-16BE, PDF Tj, JPG fonte+metadado) — e achado
 * bloqueante (padrão) descarta a quarantine sem deixar artefato
 * novo no destino. Nunca escreve dentro da saída do motor.
 */
export async function emitAll(
  bundle: JsonStreamValue,
  graph: JsonStreamValue,
  reference: JsonStreamValue,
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
  const destination = resolve(outDir);
  mkdirSync(dirname(destination), { recursive: true });
  const quarantine = mkdtempSync(
    join(dirname(destination), ".briefingjs-quarantine-"),
  );
  try {
    const captureBundle = assertCaptureBundle(
      isOldBundle(bundle) ? bundle : graphToOldBundle(graph ?? bundle),
    );
    const fonte = opts.fonte ?? "build normal + briefingjs";
    const theme = buildTheme(bundle ?? graph, opts.cssSources);
    const failOnSecret = opts.failOnSecret ?? true;
    const paletteJpg = opts.paletteJpg ?? false;

    // written guarda caminho/bytes/hash, nunca o conteúdo: bundle,
    // graph e reference somam centenas de MB e reter as strings
    // todas pra varredura estourava o heap local após a captura.
    // A varredura lê do disco um artefato por vez.
    type WrittenArtifact = ArtifactInput & { bytes: number; sha256: string };
    const written: WrittenArtifact[] = [];
    const register = (
      name: string,
      full: string,
      bytes: number,
      hash: string,
      extra?: Partial<ArtifactInput>,
    ) => {
      const existing = written.findIndex((w) => w.path === name);
      const entry: WrittenArtifact = {
        path: name,
        filePath: full,
        bytes,
        sha256: hash,
        ...extra,
      };
      if (existing >= 0) written[existing] = entry;
      else written.push(entry);
    };
    const write = (
      name: string,
      data: string | Uint8Array,
      extra?: Partial<ArtifactInput>,
    ) => {
      const full = join(quarantine, name);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, data);
      register(
        name,
        full,
        typeof data === "string" ? Buffer.byteLength(data) : data.length,
        sha256(data),
        extra,
      );
    };
    const writeJson = (name: string, value: JsonStreamValue) => {
      const full = join(quarantine, name);
      mkdirSync(dirname(full), { recursive: true });
      const result = writeJsonFileSync(full, value);
      register(name, full, result.bytes, result.sha256);
    };

    for (const extra of opts.extraArtifacts ?? []) {
      if ("json" in extra) writeJson(extra.path, extra.json);
      else write(extra.path, extra.content);
    }
    writeJson("bundle-graph.json", graph ?? bundle);
    if (reference != null) writeJson("reference.json", reference);
    writeJson("theme.json", asJsonStreamValue(theme));
    const prova = generateProof(captureBundle);
    write("proof.txt", prova);
    // Emissor unificado ponta a ponta: producao emite o mesmo
    // caminho fiel componentes-primeiro (pagina unica, variantes,
    // locale, reactions). Gate reprovado nao emite byte nem cai
    // pro emissor antigo de telas por combinacao.
    const unified = generateBundleFig(captureBundle, undefined, {
      cssSources:
        typeof opts.cssSources === "string"
          ? [{ css: opts.cssSources }]
          : (opts.cssSources ?? []),
    });
    if (!unified.ok || !unified.bytes) {
      throw new Error(
        `emissao briefingjs recusada pelos gates do plano: ${unified.failures
          .map((failure) => `${failure.gate} (${failure.message})`)
          .join("; ")}`,
      );
    }
    const figBytes = unified.bytes;
    const figStrings = await decodeFigStrings(figBytes).catch(
      () => [] as string[],
    );
    write("briefingjs.fig", figBytes, { decodedTexts: figStrings });
    const figNodes = await decodeFigNodes(figBytes).catch(
      () => [] as FigNode[],
    );
    const { nodeMap: figNodeMap } = buildFigNodeMap(
      figNodes,
      graph,
      reference,
      undefined,
      {
        substitutedPanels: unified.substitutedPanels,
        intentionalDeltas: unified.intentionalDeltas,
      },
    );
    writeJson("fig-node-map.json", asJsonStreamValue(figNodeMap));

    const paletteResult = await exportPalette(
      captureBundle,
      join(quarantine, "palette"),
      fonte,
      { jpg: paletteJpg },
    );
    const warnings: string[] = [...paletteResult.warnings];
    if (!paletteJpg)
      warnings.push(
        "palette.jpg fora da emissão (opt-in fora do núcleo: paletteJpg/--palette-jpg pra gerar)",
      );
    const paletteSvg = existsSync(join(quarantine, "palette", "palette.svg"))
      ? readFileSync(join(quarantine, "palette", "palette.svg"), "utf8")
      : null;
    for (const name of paletteResult.files) {
      const full = join(quarantine, "palette", name);
      if (!existsSync(full)) continue;
      const paletteBytes = readFileSync(full);
      register(
        `palette/${name}`,
        full,
        paletteBytes.length,
        sha256(paletteBytes),
        {
          // JPG: varre a fonte (SVG) antes da rasterização junto —
          // metadado do JPG a varredura decodifica sozinha.
          ...(name.endsWith(".jpg") && paletteSvg
            ? { sourceText: paletteSvg }
            : {}),
        },
      );
    }
    for (const shot of opts.screenshotArtifacts ?? [])
      write(shot.path, shot.png);
    write("report.md", generateReport(captureBundle, fonte));
    write("report.pdf", generateReportPdf(captureBundle, fonte));

    const paints = await inspectFigPaints(figBytes);
    const report =
      reference != null && opts.compare !== false
        ? await compareAll(reference, graph, figBytes, {
            provaTxt: prova,
            figNodeMap,
            substitutedPanels: unified.substitutedPanels,
            intentionalDeltas: unified.intentionalDeltas,
            ...(opts.screenshots?.length
              ? { screenshots: opts.screenshots }
              : {}),
          })
        : null;
    if (report) {
      writeJson("compare-report.json", asJsonStreamValue(report));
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
      ...unified.limitations,
      ...(opts.limitations ?? []),
      ...(Array.isArray(captureBundle.warnings)
        ? captureBundle.warnings.filter(
            (a): a is string => typeof a === "string",
          )
        : []),
      ...(report
        ? report.findings
            .filter((f) => f.severity === "limitation")
            .map((f) => `${f.comparator}: ${f.message}`)
        : [
            "comparador não rodou nesta emissão (sem reference ou compare: false)",
          ]),
    ].map(redactSecrets);
    const avisosRedigidos = warnings.map(redactSecrets);

    const montarManifest = (security: SecurityReport): EmitManifest => ({
      version: 1,
      generatedAt: new Date().toISOString(),
      figmaReal: "not-proved",
      figmaRealNote: FIGMA_REAL_NOT_PROVED,
      figmaRealEvidence: FIGMA_REAL_EVIDENCE,
      thisEmissionReimported: false,
      limitations,
      substitutedPanels: unified.substitutedPanels,
      intentionalDeltas: unified.intentionalDeltas,
      warnings: avisosRedigidos,
      palette: {
        jpgOptIn: paletteJpg,
        jpgGenerated: paletteResult.files.includes("palette.jpg"),
      },
      screenshots: {
        pairs: (opts.screenshots ?? []).map((pair) => ({
          label:
            pair.label ??
            (pair.expected.origin === "determinism"
              ? "determinismo da captureMode (mesma screen, duas capturas — não é site × export)"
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
            note: "artefato do build normal preservado como saída; artifacts Figma emitidos ao lado, sem substituir/desviar/quebrar o build original",
          }
        : null,
      // O próprio manifesto fica fora da lista (hash de si mesmo
      // seria do provisório); ele está em security.scannedPaths.
      artifacts: written
        .filter((w) => w.path !== "briefingjs-manifest.json")
        .map((w) => ({
          path: w.path,
          bytes: w.bytes,
          sha256: w.sha256,
          kind: "figma" as const,
        })),
      paints,
      theme: { counts: theme.counts, sanity: theme.sanity },
      security,
      reference: {
        present: reference != null,
        note:
          reference != null
            ? "reference.json separado: captureMode do site buildado de verdade, nunca o bundle validando a si mesmo"
            : "reference ausente nesta emissão: comparação fica sem verdade renderizada do build",
      },
      counts: {
        screens: Array.isArray(captureBundle.screens)
          ? captureBundle.screens.length
          : 0,
        components: Array.isArray(captureBundle.components)
          ? captureBundle.components.length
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
    writeJson(
      "briefingjs-manifest.json",
      asJsonStreamValue(manifestoProvisorio),
    );
    let security = scanArtifacts(written, assets, securityOpts);
    assertScannedPaths(
      security,
      written.map((w) => w.path),
    );
    const manifest = montarManifest(security);
    const manifestoFinal = `${JSON.stringify(manifest, null, 2)}\n`;
    writeFileSync(join(quarantine, "briefingjs-manifest.json"), manifestoFinal);
    const entradaManifesto = written.find(
      (w) => w.path === "briefingjs-manifest.json",
    );
    if (entradaManifesto) {
      entradaManifesto.bytes = Buffer.byteLength(manifestoFinal);
      entradaManifesto.sha256 = sha256(manifestoFinal);
    }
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
    mkdirSync(destination, { recursive: true });
    for (const known of KNOWN_ARTIFACTS)
      rmSync(join(destination, known), { recursive: true, force: true });
    for (const input of readdirSync(quarantine))
      cpSync(join(quarantine, input), join(destination, input), {
        recursive: true,
      });
    return {
      outDir,
      manifest,
      files: written.map((w) => w.path),
      report,
      figNodeMap,
      limitations: manifest.limitations,
      warnings: avisosRedigidos,
    };
  } finally {
    rmSync(quarantine, { recursive: true, force: true });
  }
}

/** Compat com os stubs anteriores (bundle.ts/report.ts re-exportam). */
export function emptyBundle(builder: string): GraphRaw {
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
