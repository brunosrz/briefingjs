// Comparador com gabarito (issue #4): o gabarito é a captura do
// site BUILDADO de verdade (build normal do motor — vanilla ou
// Vite+TanStack+Nitro — servido e capturado), artefato separado,
// nunca o bundle validando a si mesmo. Comparamos gabarito × grafo
// emitido × .fig decodificado; divergência vira achado acionável
// (nó, rota, breakpoint, esperado, obtido, onde corrigir).
// Tipos estruturais locais: contracts.ts nasce em paralelo.

import { buildTheme, normalizeColor, type ThemeEntity } from "../core/theme.js";
import type {
  ScreenshotPair,
  ScreenshotRegion,
  ScreenshotRender,
} from "../core/contracts.js";

export type { ScreenshotPair, ScreenshotRegion, ScreenshotRender };

export const FIGMA_REAL_NOT_PROVED = "Figma real: não provado nesta rodada";
export const GENERIC_COMPONENT_NAMES = [
  "Li", "Div", "Link", "Campo", "Svg", "H2", "H1", "H3", "Span", "P",
  "A", "Ul", "Ol", "Section", "Header", "Footer", "Main", "Nav",
  "Img", "Button", "Input", "Form", "Table", "Tr", "Td",
] as const;

export interface Rect { x: number; y: number; width: number; height: number }

export interface GraphNode {
  id: string;
  name: string;
  kind: string;
  route: string | null;
  breakpoint: string | null;
  section: string | null;
  parentId: string | null;
  text: string | null;
  rect: Rect | null;
  style: Record<string, string>;
  token: string | null;
  image: { hash: string | null; width: number | null; height: number | null; src: string | null } | null;
  component: {
    name: string;
    masterId: string | null;
    isMaster: boolean;
    fixedSize: boolean;
    variant: string | null;
  } | null;
}

export interface NormalizedGraph {
  nodes: GraphNode[];
  byId: Map<string, GraphNode>;
  theme: ThemeEntity | null;
  counts: Record<string, number>;
  /** Procedência declarada do gabarito (ex.: "build-output"). */
  provenance: string | null;
}

export type ComparatorId =
  | "geometria" | "texto" | "estilo" | "cor-token-theme"
  | "imagem-svg" | "componente" | "contagens" | "screenshot"
  | "equivalencia-stacks" | "fig-decodificado" | "figma-real";

export interface Finding {
  comparator: ComparatorId;
  severity: "fail" | "limitation" | "warning";
  nodeId: string | null;
  nodeName: string | null;
  route: string | null;
  breakpoint: string | null;
  section: string | null;
  state: string | null;
  field: string;
  expected: string;
  obtained: string;
  difference: string | null;
  message: string;
  whereToFix: string;
}

export interface Gate {
  comparator: ComparatorId;
  status: "pass" | "fail" | "limitation";
  findings: number;
  /** Tolerância declarada do gate. */
  tolerance: string;
  /** Por que essa tolerância — e o que ela não prova. */
  justification: string;
}

export interface CompareReport {
  ok: boolean;
  generatedAt: string;
  figmaReal: "not-proved";
  figmaRealNote: string;
  gates: Gate[];
  findings: Finding[];
  summary: { nodesExpected: number; nodesObtained: number; failures: number; limitations: number };
}

export interface CompareOptions {
  /** Tolerância geométrica em px (padrão 2: arredondamento de layout). */
  geometryTolerancePx?: number;
  styleTolerancePx?: number;
  /**
   * Renders reproduzíveis (site × export) pra diff de screenshot por
   * seção/breakpoint. Sem render, o gate screenshot fica limitation
   * declarada — nunca passe disfarçado.
   */
  screenshots?: ScreenshotPair[];
  /** Diferença por canal RGBA ainda considerada igual (padrão 8/255). */
  screenshotChannelTolerance?: number;
  /** Fração máxima de pixels divergentes (padrão 0,1%). */
  screenshotMaxDiffRatio?: number;
  /** Equivalência entre stacks: razão máxima de contagem divergente (padrão 5%). */
  stackCountToleranceRatio?: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const s = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function rectOf(v: unknown): Rect | null {
  if (!isObj(v)) return null;
  const width = n(v.width) ?? n(v.largura) ?? n(v.w);
  const height = n(v.height) ?? n(v.altura) ?? n(v.h);
  if (width === null || height === null) return null;
  return { x: n(v.x) ?? 0, y: n(v.y) ?? 0, width, height };
}

function styleOf(v: Obj): Record<string, string> {
  const raw = isObj(v.estilos) ? v.estilos : isObj(v.style) ? v.style : isObj(v.styles) ? v.styles : {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(raw))
    if (typeof val === "string" || typeof val === "number") out[k] = String(val);
  return out;
}

function tokenOf(v: Obj, style: Record<string, string>): string | null {
  const direct = s(v.token) ?? s(v.tokenName) ?? (isObj(v.tokens) ? s(v.tokens.color) ?? s(v.tokens.background) : null);
  if (direct) return direct;
  for (const prop of ["background-color", "background", "color"])
    if (style[prop]) {
      const m = style[prop].match(/var\(\s*(--[\w-]+)/);
      if (m?.[1]) return m[1];
    }
  return null;
}

function imageOf(v: Obj): GraphNode["image"] {
  const img = isObj(v.imagem) ? v.imagem : isObj(v.image) ? v.image : isObj(v.asset) ? v.asset : null;
  const src = img ? s(img.src) ?? s(img.path) : s(v.src);
  const kind = s(v.kind) ?? s(v.type) ?? s(v.tag);
  if (!img && kind !== "img" && kind !== "image" && kind !== "svg") return null;
  return {
    hash: img ? s(img.hash) ?? s(img.sha256) : s(v.hash),
    width: img ? n(img.width) ?? n(img.largura) : null,
    height: img ? n(img.height) ?? n(img.altura) : null,
    src,
  };
}

function componentOf(v: Obj): GraphNode["component"] {
  const comp = isObj(v.component) ? v.component : null;
  const name = comp ? s(comp.name) ?? s(comp.nome) : s(v.componente) ?? s(v.componentName);
  if (!name && !comp) return null;
  return {
    name: name ?? s(v.name) ?? s(v.nome) ?? "(sem nome)",
    masterId: comp ? s(comp.masterId) ?? s(comp.master) ?? s(comp.instanceOf) : s(v.masterId) ?? s(v.instanceOf),
    isMaster: comp ? comp.isMaster === true || comp.master === true : v.isMaster === true,
    fixedSize: comp ? comp.fixedSize === true || comp.sizing === "fixed" : v.fixedSize === true,
    variant: comp ? s(comp.variant) ?? s(comp.variante) : s(v.variant) ?? s(v.variante),
  };
}

/**
 * Normaliza qualquer entrada conhecida pra lista plana de nós:
 * - grafo novo: { nodes: [...] } (children ou parentId)
 * - entidades: { entities: [...] }
 * - bundle antigo: { telas: [{rota,tamanho,raiz}], componentes }
 * - gabarito: qualquer um acima + { theme, counts, provenance }
 */
export function normalizeGraph(input: unknown): NormalizedGraph {
  const root = isObj(input) ? input : {};
  const nodes: GraphNode[] = [];
  const push = (node: GraphNode) => nodes.push(node);

  const walkTree = (
    v: Obj, parentId: string | null, route: string | null,
    breakpoint: string | null, path: string,
  ) => {
    const id = s(v.id) ?? path;
    const style = styleOf(v);
    push({
      id,
      name: s(v.name) ?? s(v.nome) ?? s(v.tag) ?? s(v.kind) ?? id,
      kind: s(v.kind) ?? s(v.type) ?? s(v.tag) ?? "node",
      route: s(v.route) ?? s(v.rota) ?? route,
      breakpoint: s(v.breakpoint) ?? breakpoint,
      section: s(v.section) ?? s(v.secao) ?? s(v["data-section"]),
      parentId: s(v.parentId) ?? parentId,
      text: s(v.text) ?? s(v.texto) ?? s(v.characters),
      rect: rectOf(v.rect ?? v.retangulo ?? v.bounds ?? v),
      style,
      token: tokenOf(v, style),
      image: imageOf(v),
      component: componentOf(v),
    });
    const children = Array.isArray(v.children) ? v.children : Array.isArray(v.filhos) ? v.filhos : [];
    children.forEach((child, i) => {
      if (isObj(child)) walkTree(child, id, route, breakpoint, `${id}/${i}`);
    });
  };

  if (Array.isArray(root.telas)) {
    for (const tela of root.telas) {
      if (!isObj(tela) || !isObj(tela.raiz)) continue;
      const tamanho = isObj(tela.tamanho) ? tela.tamanho : {};
      const route = s(tela.rota) ?? "/";
      const breakpoint = s(tamanho.nome) ?? (n(tamanho.largura) ? `${n(tamanho.largura)}px` : null);
      const frameId = `frame:${route}@${breakpoint ?? "?"}`;
      push({
        id: frameId, name: `${route} · ${breakpoint ?? ""}`, kind: "frame",
        route, breakpoint, section: null, parentId: null, text: null,
        rect: { x: 0, y: 0, width: n(tamanho.largura) ?? 0, height: n(tela.raiz.retangulo && isObj(tela.raiz.retangulo) ? tela.raiz.retangulo.altura : null) ?? n(tamanho.altura) ?? 0 },
        style: {}, token: null, image: null, component: null,
      });
      walkTree(tela.raiz, frameId, route, breakpoint, `${frameId}/raiz`);
    }
    if (Array.isArray(root.componentes))
      for (const comp of root.componentes) {
        if (!isObj(comp)) continue;
        const id = s(comp.id) ?? `componente:${s(comp.nome) ?? nodes.length}`;
        push({
          id, name: s(comp.nome) ?? s(comp.name) ?? id, kind: "component-master",
          route: null, breakpoint: null, section: null, parentId: null, text: null,
          rect: isObj(comp.modelo) ? rectOf(comp.modelo.retangulo) : null,
          style: {}, token: null, image: null,
          component: { name: s(comp.nome) ?? s(comp.name) ?? id, masterId: null, isMaster: true, fixedSize: false, variant: s(comp.variant) ?? s(comp.variante) },
        });
      }
  } else {
    const list = Array.isArray(root.nodes) ? root.nodes
      : Array.isArray(root.entities) ? root.entities
      : Array.isArray(input) ? input : [];
    list.forEach((item, i) => {
      if (isObj(item))
        walkTree(item, null, s(root.route), s(root.breakpoint), `node:${i}`);
    });
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const counts: Record<string, number> = {
    nodes: nodes.length,
    components: nodes.filter((x) => x.component?.isMaster).length,
    instances: nodes.filter((x) => x.component && !x.component.isMaster).length,
    images: nodes.filter((x) => x.image && x.kind !== "svg").length,
    svgs: nodes.filter((x) => x.kind === "svg").length,
    texts: nodes.filter((x) => x.text).length,
  };
  if (isObj(root.counts))
    for (const [k, v] of Object.entries(root.counts))
      if (typeof v === "number") counts[k] = v;

  const hasTheme = isObj(root.theme) || Array.isArray(root.tokens);
  return {
    nodes, byId, counts,
    theme: hasTheme ? buildTheme(input) : null,
    provenance: s(root.provenance) ?? (isObj(root.source) ? s(root.source.kind) : null),
  };
}

const normText = (t: string) => t.replace(/\s+/g, " ").trim();

export function normalizeStyleValue(prop: string, value: string): string {
  let v = value.trim().toLowerCase().replace(/\s+/g, " ");
  const cor = normalizeColor(v);
  if (cor) return cor;
  v = v.replace(/(-?[\d.]+)px\b/g, (_, num: string) => `${Math.round(Number(num) * 10) / 10}px`);
  v = v.replace(/\b0px\b/g, "0");
  if (prop === "font-family") v = v.split(",")[0]?.replace(/["']/g, "").trim() ?? v;
  if (prop === "font-weight") v = v === "bold" ? "700" : v === "normal" ? "400" : v;
  return v;
}

const STYLE_SUBSET = [
  "display", "flex-direction", "gap", "padding", "margin",
  "border-radius", "font-family", "font-size", "font-weight",
  "line-height", "color", "background-color", "text-align",
  "letter-spacing", "text-transform", "opacity", "visibility",
];

function finding(
  comparator: ComparatorId, severity: Finding["severity"],
  node: GraphNode | null, field: string, expected: string,
  obtained: string, message: string, whereToFix: string,
): Finding {
  return {
    comparator, severity,
    nodeId: node?.id ?? null, nodeName: node?.name ?? null,
    route: node?.route ?? null, breakpoint: node?.breakpoint ?? null,
    section: node?.section ?? null, state: null,
    field, expected, obtained, difference: null, message, whereToFix,
  };
}

/** Núcleo síncrono: gabarito × grafo. compareAll soma o .fig. */
export function compareGraphs(
  gabaritoInput: unknown, graphInput: unknown, opts: CompareOptions = {},
): { findings: Finding[]; expected: NormalizedGraph; obtained: NormalizedGraph } {
  const tol = opts.geometryTolerancePx ?? 2;
  const expected = normalizeGraph(gabaritoInput);
  const obtained = normalizeGraph(graphInput);
  const findings: Finding[] = [];

  if (expected.provenance && !/build|built|output|dist|produ/i.test(expected.provenance))
    findings.push(finding("contagens", "limitation", null, "provenance",
      "gabarito capturado do site buildado (artefato do motor servido)",
      expected.provenance,
      "gabarito sem proveniência de build real: comparar contra dev server/fetch não prova o artefato de produção",
      "captura do gabarito (rodar o build normal e servir a saída)"));

  // Casamento por id estável; sobra/falta é achado, não chute.
  for (const exp of expected.nodes) {
    const got = obtained.byId.get(exp.id);
    if (!got) {
      findings.push(finding("contagens", "fail", exp, "existência",
        `nó ${exp.id} presente`, "ausente no grafo emitido",
        `nó do gabarito não foi emitido: ${exp.name} (${exp.id})`,
        "emissor/captura: identidade estável do nó"));
      continue;
    }
    compareNode(exp, got, tol, findings, expected, obtained);
  }
  for (const got of obtained.nodes)
    if (!expected.byId.has(got.id) && got.kind !== "frame")
      findings.push(finding("contagens", "warning", got, "existência",
        "ausente no gabarito", `nó ${got.id} emitido`,
        `nó emitido sem correspondente no gabarito: ${got.name} (${got.id})`,
        "emissor: nó inventado ou identidade instável"));

  compareTheme(expected, obtained, findings);
  compareComponents(obtained, tol, findings);
  compareCounts(expected, obtained, findings);
  compareSiblingOverlap(expected, obtained, tol, findings);
  return { findings, expected, obtained };
}

function compareNode(
  exp: GraphNode, got: GraphNode, tol: number, findings: Finding[],
  expected: NormalizedGraph, obtained: NormalizedGraph,
) {
  // Geometria: tamanho/posição + contenção no pai + vazamento do frame.
  if (exp.rect && got.rect) {
    for (const field of ["x", "y", "width", "height"] as const) {
      const diff = got.rect[field] - exp.rect[field];
      if (Math.abs(diff) > tol)
        findings.push(finding("geometria", "fail", got, `rect.${field}`,
          `${exp.rect[field]}px`, `${got.rect[field]}px`,
          `${got.name} saiu ${diff > 0 ? "+" : ""}${Math.round(diff)}px em ${field} (tolerância ${tol}px)`,
          "layout do emissor/captura deste nó"));
        const last = findings[findings.length - 1];
        if (last) last.difference = `${diff > 0 ? "+" : ""}${Math.round(diff * 10) / 10}px`;
    }
  } else if (exp.rect && !got.rect) {
    findings.push(finding("geometria", "fail", got, "rect",
      `${exp.rect.width}×${exp.rect.height}px`, "sem retângulo",
      `${got.name} sem geometria emitida`, "captura: retângulo real do nó"));
  }
  if (got.rect && got.parentId) {
    const parent = obtained.byId.get(got.parentId);
    const expParent = exp.parentId ? expected.byId.get(exp.parentId) : null;
    if (parent?.rect && expParent?.rect && exp.rect) {
      const vazou = got.rect.y + got.rect.height - (parent.rect.y + parent.rect.height);
      const expVazou = exp.rect.y + exp.rect.height - (expParent.rect.y + expParent.rect.height);
      if (vazou > tol && expVazou <= tol)
        findings.push(finding("geometria", "fail", got, "contenção",
          `dentro de ${expParent.name} (folga ${Math.round(-expVazou)}px)`,
          `vazando ${Math.round(vazou)}px abaixo de ${parent.name}`,
          `${got.name} transborda o contêiner/frame`, "altura do frame/contêiner no emissor"));
      const vazouX = got.rect.x + got.rect.width - (parent.rect.x + parent.rect.width);
      const expVazouX = exp.rect.x + exp.rect.width - (expParent.rect.x + expParent.rect.width);
      if (vazouX > tol && expVazouX <= tol)
        findings.push(finding("geometria", "fail", got, "contenção-x",
          `dentro de ${expParent.name}`, `vazando ${Math.round(vazouX)}px à direita de ${parent.name}`,
          `${got.name} transborda horizontalmente`, "largura do contêiner no emissor"));
    }
  }

  // Texto.
  if (exp.text !== null || got.text !== null) {
    if (normText(exp.text ?? "") !== normText(got.text ?? ""))
      findings.push(finding("texto", "fail", got, "text",
        JSON.stringify(exp.text), JSON.stringify(got.text),
        `texto trocado em ${got.name}`, "captura/emissor de texto deste nó"));
  }

  // Estilo normalizado (subconjunto que a emissão promete).
  for (const prop of STYLE_SUBSET) {
    const e = exp.style[prop], g = got.style[prop];
    if (e !== undefined && g === undefined)
      findings.push(finding("estilo", "fail", got, `style.${prop}`,
        e, "(ausente)",
        `${prop} prometido pela emissão sumiu em ${got.name}`,
        "mapeamento de estilo do emissor"));
    if (e === undefined || g === undefined) continue;
    if (normalizeStyleValue(prop, e) !== normalizeStyleValue(prop, g))
      findings.push(finding("estilo", "fail", got, `style.${prop}`,
        e, g, `${prop} divergente em ${got.name}`, "mapeamento de estilo do emissor"));
  }

  // Cor/token do nó.
  if (exp.token !== got.token && (exp.token || got.token))
    findings.push(finding("cor-token-theme", "fail", got, "token",
      exp.token ?? "(cor literal)", got.token ?? "(cor literal)",
      `token trocado em ${got.name}: esperado ${exp.token}, obtido ${got.token}`,
      "vínculo paint↔variável deste nó"));

  // Imagem/SVG.
  if (exp.image || got.image) {
    if (exp.image?.hash && got.image?.hash && exp.image.hash !== got.image.hash)
      findings.push(finding("imagem-svg", "fail", got, "image.hash",
        exp.image.hash, got.image.hash,
        `imagem trocada em ${got.name} (hash diverge)`, "asset servido pelo build × asset emitido"));
    else if (exp.image?.hash && !got.image?.hash)
      findings.push(finding("imagem-svg", "limitation", got, "image.hash",
        exp.image.hash, "(sem hash)",
        `imagem sem hash emitido em ${got.name}: troca não é detectável`,
        "emissor: registrar hash do asset"));
    const base = (src: string | null) => src?.split(/[?#]/)[0]?.split("/").pop() ?? null;
    if (exp.image?.src && got.image?.src && base(exp.image.src) !== base(got.image.src))
      findings.push(finding("imagem-svg", "fail", got, "image.src",
        exp.image.src, got.image.src,
        `asset trocado em ${got.name} (src diverge)`, "asset servido pelo build × asset emitido"));
    for (const dim of ["width", "height"] as const) {
      const e = exp.image?.[dim], g = got.image?.[dim];
      if (e != null && g != null && Math.abs(e - g) > tol)
        findings.push(finding("imagem-svg", "fail", got, `image.${dim}`,
          `${e}px`, `${g}px`, `dimensão de imagem divergente em ${got.name}`,
          "asset emitido (variante servida pelo build)"));
    }
  }

  if (exp.component?.variant !== got.component?.variant &&
      (exp.component?.variant || got.component?.variant))
    findings.push(finding("componente", "fail", got, "component.variant",
      exp.component?.variant ?? "(sem variante)", got.component?.variant ?? "(sem variante)",
      `variante trocada em ${got.name}`, "variante do componente na fonte/emissão"));

  // Componente: nome genérico reprova mesmo se o resto bate.
  const compName = got.component?.name;
  if (compName && (GENERIC_COMPONENT_NAMES as readonly string[]).includes(compName))
    findings.push(finding("componente", "fail", got, "component.name",
      "nome semântico do componente no código", compName,
      `componente com nome genérico "${compName}" em ${got.id}: nome de tag/classe repetida não é componente`,
      "identidade de componente na fonte (build)"));
}

function compareTheme(expected: NormalizedGraph, obtained: NormalizedGraph, findings: Finding[]) {
  const theme = obtained.theme ?? expected.theme;
  if (theme && !theme.sanity.ok)
    for (const problem of theme.sanity.problems)
      findings.push(finding("cor-token-theme", "fail", null, "theme.sanity",
        "contagem batendo com declarados/dedupe/uso e origem separada",
        `${theme.counts.light} claras / ${theme.counts.dark} escuras (project=${theme.counts.project}, library=${theme.counts.library}, untokenized=${theme.counts.untokenized})`,
        problem, "coleta de theme: separar projeto/biblioteca/sem-token na fonte"));
  if (expected.theme && obtained.theme) {
    for (const field of ["project", "library", "light", "dark"] as const)
      if (expected.theme.counts[field] !== obtained.theme.counts[field])
        findings.push(finding("cor-token-theme", "fail", null, `theme.counts.${field}`,
          String(expected.theme.counts[field]), String(obtained.theme.counts[field]),
          `contagem de theme divergente em ${field}`, "coleta de theme"));
    const expByName = new Map(expected.theme.tokens.map((t) => [t.name, t]));
    for (const token of obtained.theme.tokens) {
      const exp = expByName.get(token.name);
      if (exp && (exp.valueLight !== token.valueLight || exp.valueDark !== token.valueDark))
        findings.push(finding("cor-token-theme", "fail", null, `theme.token.${token.name}`,
          `${exp.valueLight} / ${exp.valueDark}`, `${token.valueLight} / ${token.valueDark}`,
          `valor do token ${token.name} trocado`, "theme emitido"));
    }
  }
}

function compareComponents(obtained: NormalizedGraph, tol: number, findings: Finding[]) {
  const masters = obtained.nodes.filter((x) => x.component?.isMaster);
  const masterIds = new Set(masters.map((x) => x.id));
  for (const node of obtained.nodes) {
    if (!node.component || node.component.isMaster) continue;
    if (node.component.masterId && !masterIds.has(node.component.masterId))
      findings.push(finding("componente", "fail", node, "component.masterId",
        `mestre ${node.component.masterId} presente`, "mestre ausente",
        `instância ${node.name} aponta pra mestre inexistente`, "emissão de componentes"));
  }
  for (const master of masters) {
    const instances = obtained.nodes.filter(
      (x) => x.component && !x.component.isMaster &&
        (x.component.masterId === master.id || x.component.name === master.component?.name),
    );
    const widths = instances.map((x) => x.rect?.width).filter((w): w is number => w != null && w > 0);
    if (!master.rect || widths.length < 2) continue;
    const sorted = [...widths].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const varia = sorted[sorted.length - 1]! - sorted[0]! > tol * 4;
    if (varia && (master.component?.fixedSize || Math.abs(master.rect.width - median) > Math.max(tol * 4, median * 0.1)))
      findings.push(finding("componente", "fail", master, "component.masterSize",
        `mestre na mediana das instâncias (~${Math.round(median)}px, instâncias ${Math.round(sorted[0]!)}–${Math.round(sorted[sorted.length - 1]!)}px)`,
        `mestre fixo em ${master.rect.width}px`,
        `mestre ${master.name} em tamanho fixo fingindo sistema: instância estica o conteúdo`,
        "emissão do símbolo: largura pela mediana das instâncias reais"));
  }
}

function compareCounts(expected: NormalizedGraph, obtained: NormalizedGraph, findings: Finding[]) {
  const ids = new Map<string, number>();
  for (const node of obtained.nodes) ids.set(node.id, (ids.get(node.id) ?? 0) + 1);
  for (const [id, count] of ids)
    if (count > 1)
      findings.push(finding("contagens", "fail", obtained.byId.get(id) ?? null, "id",
        "id único", `${count} nós com id ${id}`,
        `identidade estável duplicada: ${id}`, "identidade de nó na captura/build"));
  for (const key of ["components", "images", "svgs", "texts"] as const) {
    const e = expected.counts[key], g = obtained.counts[key];
    if (e !== undefined && g !== undefined && e !== g)
      findings.push(finding("contagens", "fail", null, `counts.${key}`,
        String(e), String(g),
        `contagem de ${key} não bate com o gabarito (${e} esperado, ${g} obtido)`,
        "captura/emissão: dedupe declarado ou divergência explicada"));
  }
}


/** Sobreposição indevida: irmãos que se sobrepõem no emitido sem se
 * sobrepor no gabarito (sobreposição desenhada no site não é achado). */
function compareSiblingOverlap(
  expected: NormalizedGraph, obtained: NormalizedGraph,
  tol: number, findings: Finding[],
) {
  const overlaps = (a: GraphNode, b: GraphNode) =>
    a.rect !== null && b.rect !== null &&
    Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width) -
      Math.max(a.rect.x, b.rect.x) > tol &&
    Math.min(a.rect.y + a.rect.height, b.rect.y + b.rect.height) -
      Math.max(a.rect.y, b.rect.y) > tol;
  const byParent = new Map<string, GraphNode[]>();
  for (const node of obtained.nodes) {
    if (!node.parentId || !node.rect || node.rect.width <= 0 || node.rect.height <= 0)
      continue;
    const group = byParent.get(node.parentId) ?? [];
    group.push(node);
    byParent.set(node.parentId, group);
  }
  for (const siblings of byParent.values()) {
    const sorted = [...siblings].sort((a, b) => (a.rect?.x ?? 0) - (b.rect?.x ?? 0));
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j]!;
        if ((b.rect?.x ?? 0) >= (a.rect?.x ?? 0) + (a.rect?.width ?? 0)) break;
        if (!overlaps(a, b)) continue;
        const expA = expected.byId.get(a.id);
        const expB = expected.byId.get(b.id);
        if (expA && expB && overlaps(expA, expB)) continue;
        findings.push(finding("geometria", "fail", b, "sobreposição",
          `${a.name} e ${b.name} sem sobreposição no gabarito`,
          `${b.name} sobrepõe ${a.name} no emitido`,
          `sobreposição indevida entre irmãos: ${a.name} × ${b.name}`,
          "layout do emissor (posição dos irmãos)"));
      }
    }
  }
}

/** Tolerância declarada por gate, com justificativa (issue #4 §5). */
export const COMPARE_TOLERANCES: Record<
  ComparatorId,
  { tolerance: string; justification: string }
> = {
  geometria: {
    tolerance: "±2px por campo; contenção sem vazamento novo; sem sobreposição nova entre irmãos",
    justification: "2px cobre arredondamento de layout/fonte; card esticado e frame vazando são dezenas de px",
  },
  texto: {
    tolerance: "igual após normalizar espaços; fonte/tamanho/peso/entrelinha no gate estilo",
    justification: "texto é conteúdo do site: trocar palavra não é tolerância, é divergência",
  },
  estilo: {
    tolerance: "igual após normalizar cor/unidade/shorthand, no subconjunto que a emissão promete; propriedade prometida ausente reprova",
    justification: "não fingimos comparar o que não emitimos; o que prometemos tem que bater",
  },
  "cor-token-theme": {
    tolerance: "token e valor por modo iguais; contagem bate com declarados/dedupe/uso e origem separada",
    justification: "1269/1269 não falha por teto mágico: falha por não bater com fonte, dedupe e uso",
  },
  "imagem-svg": {
    tolerance: "hash e src iguais; dimensões ±2px",
    justification: "asset trocado muda o desenho mesmo com a caixa igual",
  },
  componente: {
    tolerance: "nome semântico, variante igual; mestre na mediana das instâncias",
    justification: "nome de tag/classe repetida não é componente; mestre fixo estica instância",
  },
  contagens: {
    tolerance: "igual ao gabarito (componentes/imagens/SVGs/textos), dedupe declarado, id único",
    justification: "contagem é comparada com fonte/captura, nunca com número mágico",
  },
  screenshot: {
    tolerance: "canal RGBA ±8/255; até 0,1% dos pixels divergentes por seção/breakpoint",
    justification: "antialiasing/compressão mexem canal; região divergente de verdade passa disso e aponta o nó",
  },
  "equivalencia-stacks": {
    tolerance: "textos/imagens/tokens de projeto iguais; geometria de nó semântico ±2px; contagens dentro de 5%",
    justification: "mesmo site em outra stack tem que gerar bundle equivalente: divergência é bug do briefingjs",
  },
  "fig-decodificado": {
    tolerance: "nós/paints do .fig relido batem com o grafo; paint literal com theme vira limitação",
    justification: "round-trip prova consistência interna, não importação fiel",
  },
  "figma-real": {
    tolerance: "só prova com importação real declarada e artefato salvo",
    justification: "sem essa camada, o relatório diz que não foi provado — nunca vende round-trip como Figma",
  },
};

function buildReport(
  findings: Finding[], expected: NormalizedGraph, obtained: NormalizedGraph,
): CompareReport {
  const comparators = Object.keys(COMPARE_TOLERANCES) as ComparatorId[];
  const gates: Gate[] = comparators.map((comparator) => {
    const mine = findings.filter((f) => f.comparator === comparator);
    return {
      comparator,
      status: mine.some((f) => f.severity === "fail") ? "fail"
        : mine.some((f) => f.severity === "limitation") || comparator === "figma-real" ? "limitation"
        : "pass",
      findings: mine.length,
      tolerance: COMPARE_TOLERANCES[comparator].tolerance,
      justification: COMPARE_TOLERANCES[comparator].justification,
    };
  });
  return {
    ok: !findings.some((f) => f.severity === "fail"),
    generatedAt: new Date().toISOString(),
    figmaReal: "not-proved",
    figmaRealNote: FIGMA_REAL_NOT_PROVED,
    gates,
    // Ordenado por gravidade: falha primeiro, limitação, aviso.
    findings: [...findings].sort(
      (a, b) =>
        ({ fail: 0, limitation: 1, warning: 2 })[a.severity] -
        ({ fail: 0, limitation: 1, warning: 2 })[b.severity],
    ),
    summary: {
      nodesExpected: expected.nodes.length,
      nodesObtained: obtained.nodes.length,
      failures: findings.filter((f) => f.severity === "fail").length,
      limitations: findings.filter((f) => f.severity === "limitation").length,
    },
  };
}

/**
 * Comparação completa: gabarito (site buildado) × grafo × .fig
 * decodificado quando os bytes são fornecidos. Figma real nunca é
 * provado aqui — gate fica limitation com a frase obrigatória.
 */
export async function compareAll(
  gabarito: unknown, graph: unknown, figBytes?: Uint8Array, opts: CompareOptions = {},
): Promise<CompareReport> {
  const { findings, expected, obtained } = compareGraphs(gabarito, graph, opts);
  if (figBytes) {
    try {
      const { inspectFigPaints } = await import("../emit/emit.js");
      const paints = await inspectFigPaints(figBytes);
      if (paints.error)
        findings.push(finding("fig-decodificado", "fail", null, "fig.decode",
          ".fig decodificável pelo codec", paints.error,
          ".fig não relê: round-trip quebrado", "emissor .fig"));
      else {
        if (paints.literal > 0 && paints.boundToVariable === 0 && (obtained.theme?.counts.project ?? 0) > 0)
          findings.push(finding("fig-decodificado", "limitation", null, "fig.paints",
            "paints ligados a variáveis do theme",
            `${paints.literal} paint(s) com cor literal, 0 ligados a variável`,
            "paleta catalogada, não ligada: trocar o modo não recolore o desenho",
            "emissor .fig: boundVariables nos paints"));
        // Texto invisível no modo: contraste texto × fundo do pai
        // resolvido por modo no .fig decodificado. É o flagra do
        // título branco no claro / preto no escuro — divergência
        // de erro, não limitação.
        for (const falha of paints.contrastFailures ?? [])
          findings.push(finding("cor-token-theme", "fail", null, "contraste-texto-fundo",
            `texto legível no modo ${falha.mode} (contraste >= 1,5 contra o fundo do pai)`,
            `${falha.textColor}${falha.textVariable ? ` (variável ${falha.textVariable})` : " (literal)"} sobre ${falha.background}, contraste ${falha.ratio}`,
            `texto invisível no modo ${falha.mode}: "${falha.text}" (${falha.nodeName})`,
            "emissor .fig: casamento cor->token por papel/origem, nunca texto em token de fundo"));
        findings.push(finding("fig-decodificado", "limitation", null, "fig.roundtrip",
          "consistência interna .fig × grafo",
          `${paints.nodes} nós, ${paints.total} paints (${paints.boundToVariable} ligados, ${paints.literal} literais)`,
          "round-trip prova consistência interna, não importação fiel no Figma",
          "camada Figma real (plugin/API/manual declarado)"));
      }
    } catch (err) {
      findings.push(finding("fig-decodificado", "limitation", null, "fig.decode",
        ".fig decodificável", String(err),
        "não foi possível decodificar o .fig nesta rodada", "codec .fig"));
    }
  }
  if (opts.screenshots?.length) {
    for (const pair of opts.screenshots)
      findings.push(...diffScreenshots(pair, opts, obtained).findings);
  } else {
    findings.push(finding("screenshot", "limitation", null, "screenshot",
      "diff de screenshot por seção/breakpoint com render reproduzível",
      "nenhum render fornecido nesta rodada",
      "screenshot/diff visual não rodou: sem render reproduzível, geometria/texto/estilo são a prova — screenshot bonito com nó errado continuaria errado",
      "captura: fornecer renders site × export por seção/breakpoint"));
  }
  findings.push(finding("figma-real", "limitation", null, "figmaReal",
    "importação no Figma real com artefato salvo", "não rodou nesta rodada",
    FIGMA_REAL_NOT_PROVED, "abrir no Figma real / plugin e registrar"));
  return buildReport(findings, expected, obtained);
}

export function renderCompareMarkdown(report: CompareReport): string {
  const lines = [
    "# Comparação com gabarito — briefingjs",
    "",
    `Gerado em ${report.generatedAt} · nós esperados ${report.summary.nodesExpected} · obtidos ${report.summary.nodesObtained} · falhas ${report.summary.failures} · limitações ${report.summary.limitations}`,
    "",
    `**${report.figmaRealNote}**`,
    "",
    "## Gates",
    "",
    "| Comparador | Gate | Achados | Tolerância |",
    "| --- | --- | --- | --- |",
    ...report.gates.map((g) => `| ${g.comparator} | ${g.status} | ${g.findings} | ${g.tolerance} (${g.justification}) |`),
    "",
    "## Achados (acionáveis)",
    "",
  ];
  if (!report.findings.length) lines.push("Nenhum achado.");
  for (const f of report.findings) {
    lines.push(`### [${f.severity}] ${f.comparator} — ${f.message}`);
    lines.push(`- Nó: ${f.nodeId ?? "(geral)"}${f.nodeName ? ` (${f.nodeName})` : ""} · rota: ${f.route ?? "-"} · breakpoint: ${f.breakpoint ?? "-"} · seção: ${f.section ?? "-"} · estado: ${f.state ?? "-"}`);
    lines.push(`- Campo: ${f.field} · esperado: ${f.expected} · obtido: ${f.obtained}${f.difference ? ` · diferença: ${f.difference}` : ""}`);
    lines.push(`- Onde corrigir: ${f.whereToFix}`);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

/** Compat com o stub anterior de validate.ts. */
export function validate(bundle: unknown): string[] {
  const { nodes } = normalizeGraph(bundle);
  const errors: string[] = [];
  for (const node of nodes) {
    const name = node.component?.name ?? node.name;
    if ((GENERIC_COMPONENT_NAMES as readonly string[]).includes(name))
      errors.push(`nome generico: ${node.id}`);
  }
  const root = isObj(bundle) ? bundle : {};
  const manifest = isObj(root.manifest) ? root.manifest : {};
  if (manifest.figmaReal !== "proved") errors.push(FIGMA_REAL_NOT_PROVED);
  return errors;
}

// ------------------------------------------------------------------
// Mutação obrigatória: fixture dourada com erro plantado. Se a
// mutação passa, quem falhou foi o validador.
// ------------------------------------------------------------------

export interface MutationFixture {
  id: string;
  description: string;
  /** Nó que o achado precisa apontar (null = achado geral/theme). */
  nodeId: string | null;
  gabarito: unknown;
  graph: unknown;
}

function golden(): { gabarito: Obj; graph: Obj } {
  const theme = {
    tokens: Array.from({ length: 13 }, (_, i) => ({
      name: `--token-${i}`, valueLight: "#ffffff", valueDark: "#000000",
      origin: "project", uses: 3, originKnown: true,
    })),
  };
  const nodes = (): Obj[] => [
    { id: "frame:/@laptop", name: "/ · laptop", kind: "frame", route: "/", breakpoint: "laptop", rect: { x: 0, y: 0, width: 1440, height: 1200 } },
    { id: "card-master", name: "ProductCard", kind: "component-master", route: "/", breakpoint: "laptop", parentId: "frame:/@laptop", rect: { x: 0, y: 0, width: 340, height: 200 }, component: { name: "ProductCard", isMaster: true } },
    { id: "card-1", name: "ProductCard", kind: "instance", route: "/", breakpoint: "laptop", parentId: "frame:/@laptop", rect: { x: 40, y: 40, width: 320, height: 200 }, token: "--token-0", style: { "background-color": "var(--token-0)", display: "flex" }, component: { name: "ProductCard", masterId: "card-master" } },
    { id: "card-2", name: "ProductCard", kind: "instance", route: "/", breakpoint: "laptop", parentId: "frame:/@laptop", rect: { x: 400, y: 40, width: 340, height: 200 }, token: "--token-0", style: { display: "flex" }, component: { name: "ProductCard", masterId: "card-master" } },
    { id: "card-3", name: "ProductCard", kind: "instance", route: "/", breakpoint: "laptop", parentId: "frame:/@laptop", rect: { x: 780, y: 40, width: 360, height: 200 }, token: "--token-0", style: { display: "flex" }, component: { name: "ProductCard", masterId: "card-master" } },
    { id: "titulo", name: "Titulo", kind: "text", route: "/", breakpoint: "laptop", parentId: "card-1", text: "Produto em destaque", rect: { x: 56, y: 56, width: 280, height: 28 }, style: { "font-size": "20px", "font-weight": "700", color: "#111111" } },
    { id: "foto", name: "FotoProduto", kind: "img", route: "/", breakpoint: "laptop", parentId: "card-1", rect: { x: 56, y: 100, width: 280, height: 120 }, image: { hash: "sha256:aaa", width: 560, height: 240, src: "/assets/foto.png" } },
  ];
  return {
    gabarito: { provenance: "build-output", nodes: nodes(), theme },
    graph: { nodes: nodes(), theme: JSON.parse(JSON.stringify(theme)) as Obj },
  };
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function nodeOf(graph: Obj, id: string): Obj {
  const list = graph.nodes as Obj[];
  const found = list.find((x) => x.id === id);
  if (!found) throw new Error(`fixture sem nó ${id}`);
  return found;
}

export function mutations(): MutationFixture[] {
  const make = (
    id: string, description: string, nodeId: string | null,
    mutate: (graph: Obj) => void,
  ): MutationFixture => {
    const { gabarito, graph } = golden();
    mutate(graph);
    return { id, description, nodeId, gabarito, graph };
  };
  return [
    make("card-esticado", "card 200px mais largo que o gabarito", "card-1", (g) => {
      (nodeOf(g, "card-1").rect as Obj).width = 520;
    }),
    make("texto-trocado", "texto do título trocado", "titulo", (g) => {
      nodeOf(g, "titulo").text = "Produto esgotado";
    }),
    make("token-trocado", "token do card trocado", "card-1", (g) => {
      nodeOf(g, "card-1").token = "--destructive";
    }),
    make("contagem-absurda-1269", "theme 1269/1269 sem origem nem uso", null, (g) => {
      g.theme = {
        claro: Object.fromEntries(Array.from({ length: 1269 }, (_, i) => [`--var-${i}`, "#ffffff"])),
        escuro: Object.fromEntries(Array.from({ length: 1269 }, (_, i) => [`--var-${i}`, "#000000"])),
      };
    }),
    make("nome-generico", "componente chamado Li", "card-1", (g) => {
      (nodeOf(g, "card-1").component as Obj).name = "Li";
    }),
    make("imagem-trocada", "hash da imagem trocado", "foto", (g) => {
      (nodeOf(g, "foto").image as Obj).hash = "sha256:bbb";
    }),
    make("frame-vazando", "card vazando abaixo do frame", "card-3", (g) => {
      (nodeOf(g, "card-3").rect as Obj).y = 1150;
    }),
    make("mestre-fixo", "mestre fixo em 480px com instâncias variando", "card-master", (g) => {
      const master = nodeOf(g, "card-master");
      (master.rect as Obj).width = 480;
      (master.component as Obj).fixedSize = true;
    }),
  ];
}

export interface MutationResult {
  id: string;
  caught: boolean;
  nodeId: string | null;
  failures: Finding[];
}

export async function runMutations(): Promise<MutationResult[]> {
  const results: MutationResult[] = [];
  for (const fixture of mutations()) {
    const report = await compareAll(fixture.gabarito, fixture.graph);
    const failures = report.findings.filter((f) => f.severity === "fail");
    const caught = fixture.nodeId
      ? failures.some((f) => f.nodeId === fixture.nodeId)
      : failures.length > 0;
    results.push({ id: fixture.id, caught, nodeId: fixture.nodeId, failures });
  }
  return results;
}

// ------------------------------------------------------------------
// Screenshot/diff visual por seção e breakpoint (issue #4 §5):
// print do site ao lado do print do export/render, regiões
// divergentes ligadas aos nós responsáveis. Screenshot é referência
// visual, não gabarito sozinho. Entrada é render reproduzível em
// RGBA cru (quem captura decodifica PNG); sem render, gate fica
// limitation declarada em compareAll.
// ------------------------------------------------------------------

export interface ScreenshotDiff {
  ok: boolean;
  route: string;
  breakpoint: string;
  section: string | null;
  totalPixels: number;
  diffPixels: number;
  diffRatio: number;
  regions: ScreenshotRegion[];
  findings: Finding[];
}

const SCREENSHOT_CELL_PX = 16;

export function diffScreenshots(
  pair: ScreenshotPair,
  opts: CompareOptions = {},
  graph?: NormalizedGraph,
): ScreenshotDiff {
  const { expected, obtained } = pair;
  const channelTol = opts.screenshotChannelTolerance ?? 8;
  const maxRatio = opts.screenshotMaxDiffRatio ?? 0.001;
  const section = obtained.section ?? expected.section ?? null;
  const state =
    [obtained.theme, obtained.locale, obtained.state].filter(Boolean).join("/") || null;
  const findings: Finding[] = [];
  const base = {
    route: obtained.route,
    breakpoint: obtained.breakpoint,
    section,
    totalPixels: expected.width * expected.height,
  };
  const mk = (
    severity: Finding["severity"], field: string, exp: string, got: string,
    message: string, difference: string | null = null,
    nodeId: string | null = null, nodeName: string | null = null,
  ): Finding => ({
    comparator: "screenshot", severity, nodeId, nodeName,
    route: base.route, breakpoint: base.breakpoint, section, state,
    field, expected: exp, obtained: got, difference, message,
    whereToFix: "render/export desta seção neste breakpoint (nó ligado à região)",
  });

  if (expected.width !== obtained.width || expected.height !== obtained.height) {
    findings.push(mk("fail", "screenshot.dimensions",
      `${expected.width}×${expected.height}px`, `${obtained.width}×${obtained.height}px`,
      `screenshot com dimensão divergente em ${base.route} @ ${base.breakpoint}${section ? ` · ${section}` : ""}`));
    return { ...base, ok: false, diffPixels: 0, diffRatio: 1, regions: [], findings };
  }
  const need = expected.width * expected.height * 4;
  if (expected.pixels.length < need || obtained.pixels.length < need) {
    findings.push(mk("fail", "screenshot.pixels",
      `${need} bytes RGBA`, `esperado ${expected.pixels.length} / obtido ${obtained.pixels.length} bytes`,
      "render truncado: diff de screenshot não é confiável"));
    return { ...base, ok: false, diffPixels: 0, diffRatio: 1, regions: [], findings };
  }

  const { width, height } = expected;
  const cols = Math.ceil(width / SCREENSHOT_CELL_PX);
  const rows = Math.ceil(height / SCREENSHOT_CELL_PX);
  const cellDiff = new Uint32Array(cols * rows);
  let diffPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const diverged =
        Math.abs((expected.pixels[i] ?? 0) - (obtained.pixels[i] ?? 0)) > channelTol ||
        Math.abs((expected.pixels[i + 1] ?? 0) - (obtained.pixels[i + 1] ?? 0)) > channelTol ||
        Math.abs((expected.pixels[i + 2] ?? 0) - (obtained.pixels[i + 2] ?? 0)) > channelTol ||
        Math.abs((expected.pixels[i + 3] ?? 0) - (obtained.pixels[i + 3] ?? 0)) > channelTol;
      if (diverged) {
        diffPixels++;
        const cell = Math.floor(y / SCREENSHOT_CELL_PX) * cols + Math.floor(x / SCREENSHOT_CELL_PX);
        cellDiff[cell] = (cellDiff[cell] ?? 0) + 1;
      }
    }
  }
  const diffRatio = base.totalPixels ? diffPixels / base.totalPixels : 0;

  // Regiões: células divergentes vizinhas viram uma região só.
  const seen = new Uint8Array(cols * rows);
  const candidates =
    obtained.nodes ?? expected.nodes ??
    (graph?.nodes ?? [])
      .filter((node) => node.rect && node.route === base.route &&
        (node.breakpoint === base.breakpoint || node.breakpoint === null))
      .map((node) => ({ id: node.id, name: node.name, rect: node.rect as Rect }));
  const regions: ScreenshotRegion[] = [];
  for (let start = 0; start < cellDiff.length; start++) {
    if (!cellDiff[start] || seen[start]) continue;
    const queue = [start];
    seen[start] = 1;
    let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1, pixels = 0;
    while (queue.length) {
      const cell = queue.pop() as number;
      const cx = cell % cols, cy = Math.floor(cell / cols);
      pixels += cellDiff[cell] ?? 0;
      minX = Math.min(minX, cx); maxX = Math.max(maxX, cx);
      minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
      for (const next of [cell - 1, cell + 1, cell - cols, cell + cols]) {
        if (next < 0 || next >= cellDiff.length || seen[next] || !cellDiff[next]) continue;
        if (Math.abs((next % cols) - cx) > 1) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    const rect: Rect = {
      x: minX * SCREENSHOT_CELL_PX,
      y: minY * SCREENSHOT_CELL_PX,
      width: Math.min(width, (maxX + 1) * SCREENSHOT_CELL_PX) - minX * SCREENSHOT_CELL_PX,
      height: Math.min(height, (maxY + 1) * SCREENSHOT_CELL_PX) - minY * SCREENSHOT_CELL_PX,
    };
    const linked = candidates
      .filter((node) =>
        node.rect.x < rect.x + rect.width && node.rect.x + node.rect.width > rect.x &&
        node.rect.y < rect.y + rect.height && node.rect.y + node.rect.height > rect.y)
      .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)
      .slice(0, 5);
    regions.push({
      rect, diffPixels: pixels,
      nodeIds: linked.map((node) => node.id),
      nodeNames: linked.map((node) => node.name),
    });
  }
  regions.sort((a, b) => b.diffPixels - a.diffPixels);

  const pct = `${(diffRatio * 100).toFixed(3)}%`;
  if (diffRatio > maxRatio) {
    findings.push(mk("fail", "screenshot.diffRatio",
      `≤ ${(maxRatio * 100).toFixed(3)}% dos pixels (canal ±${channelTol}/255)`,
      `${pct} (${diffPixels}/${base.totalPixels} pixels, ${regions.length} região(ões))`,
      `screenshot divergente em ${base.route} @ ${base.breakpoint}${section ? ` · seção ${section}` : ""}`,
      pct));
    for (const region of regions.slice(0, 50))
      findings.push(mk("fail", "screenshot.region",
        "região igual ao render do site",
        `região ${region.rect.x},${region.rect.y} ${region.rect.width}×${region.rect.height}px com ${region.diffPixels} pixels divergentes`,
        region.nodeIds.length
          ? `região divergente ligada a ${region.nodeNames.join(", ")} (${region.nodeIds.join(", ")})`
          : "região divergente sem nó conhecido: identidade/captura não ligou a região a um nó",
        `${region.diffPixels}px`,
        region.nodeIds[0] ?? null, region.nodeNames[0] ?? null));
  } else if (diffPixels > 0) {
    findings.push(mk("warning", "screenshot.diffRatio",
      `≤ ${(maxRatio * 100).toFixed(3)}% dos pixels`,
      `${pct} (${diffPixels} pixels em ${regions.length} região(ões))`,
      `screenshot dentro da tolerância declarada em ${base.route} @ ${base.breakpoint}`,
      pct));
  }
  return {
    ...base, ok: diffRatio <= maxRatio, diffPixels, diffRatio, regions, findings,
  };
}

// ------------------------------------------------------------------
// Equivalência semântica entre stacks (labs html × tanstack): mesmo
// site, bundle equivalente, divergência = bug. Casamento é semântico
// (rota/breakpoint + texto/imagem/componente/seção), não por id —
// id de caminho DOM muda entre frameworks e casar por ele fingiria
// divergência onde só mudou o wrapper, ou esconderia a de verdade.
// ------------------------------------------------------------------

export interface StackEquivalenceReport extends CompareReport {
  leftLabel: string;
  rightLabel: string;
  matchedNodes: number;
  unmatchedLeft: number;
  unmatchedRight: number;
}

function normalizeBreakpoint(bp: string | null): string {
  if (!bp) return "-";
  const width = Number(bp.replace(/px$/, ""));
  if (Number.isFinite(width) && width > 0) {
    if (width <= 480) return "mobile";
    if (width <= 900) return "tablet";
    if (width <= 1600) return "laptop";
    return "widescreen";
  }
  return bp.toLowerCase();
}

function semanticKey(node: GraphNode): string | null {
  const where = `${node.route ?? "-"}@${normalizeBreakpoint(node.breakpoint)}`;
  if (node.kind === "frame" || node.kind === "tela") return `frame|${where}`;
  if (node.component?.isMaster || node.kind === "component-master")
    return `master|${node.component?.name ?? node.name}`;
  if (node.text && normText(node.text)) return `text|${where}|${normText(node.text)}`;
  if (node.image?.src || node.image?.hash)
    return `image|${where}|${node.image.src?.split(/[?#]/)[0]?.split("/").pop() ?? node.image.hash}`;
  if (node.component)
    return `instance|${where}|${node.component.name}|${node.component.variant ?? ""}`;
  if (node.section) return `section|${where}|${node.section}`;
  return null;
}

export function compareStacks(
  leftInput: unknown, rightInput: unknown,
  opts: CompareOptions & { leftLabel?: string; rightLabel?: string } = {},
): StackEquivalenceReport {
  const leftLabel = opts.leftLabel ?? "html";
  const rightLabel = opts.rightLabel ?? "tanstack";
  const tol = opts.geometryTolerancePx ?? 2;
  const countTol = opts.stackCountToleranceRatio ?? 0.05;
  const left = normalizeGraph(leftInput);
  const right = normalizeGraph(rightInput);
  const findings: Finding[] = [];
  const eq = (
    severity: Finding["severity"], node: GraphNode | null, field: string,
    expected: string, obtained: string, message: string, whereToFix: string,
  ) => findings.push(finding("equivalencia-stacks", severity, node, field, expected, obtained, message, whereToFix));

  const routesOf = (g: NormalizedGraph) =>
    new Set(g.nodes.map((x) => x.route).filter((r): r is string => r !== null));
  const bpsOf = (g: NormalizedGraph) =>
    new Set(g.nodes.map((x) => normalizeBreakpoint(x.breakpoint)));
  for (const route of routesOf(left))
    if (!routesOf(right).has(route))
      eq("fail", null, "routes", `rota ${route} em ${leftLabel}`, `ausente em ${rightLabel}`,
        `rota ${route} existe em ${leftLabel} e não em ${rightLabel}: mesmo site, bundle não equivalente`,
        "descoberta de rotas/captura da stack divergente");
  for (const bp of bpsOf(left))
    if (!bpsOf(right).has(bp))
      eq("fail", null, "breakpoints", `breakpoint ${bp} em ${leftLabel}`, `ausente em ${rightLabel}`,
        `breakpoint ${bp} capturado em ${leftLabel} e não em ${rightLabel}`,
        "captura por breakpoint das duas stacks");

  const group = (g: NormalizedGraph) => {
    const map = new Map<string, GraphNode[]>();
    for (const node of g.nodes) {
      const key = semanticKey(node);
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(node);
      map.set(key, list);
    }
    for (const list of map.values())
      list.sort((a, b) =>
        (a.rect?.y ?? 0) - (b.rect?.y ?? 0) ||
        (a.rect?.x ?? 0) - (b.rect?.x ?? 0) || a.id.localeCompare(b.id));
    return map;
  };
  const leftGroups = group(left), rightGroups = group(right);
  let matched = 0, unmatchedLeft = 0, unmatchedRight = 0;
  const keys = new Set([...leftGroups.keys(), ...rightGroups.keys()]);
  for (const key of [...keys].sort()) {
    const a = leftGroups.get(key) ?? [], b = rightGroups.get(key) ?? [];
    const pairs = Math.min(a.length, b.length);
    for (let i = 0; i < pairs; i++) {
      matched++;
      // Geometria/texto/estilo/token/imagem/variante do par semântico.
      compareNode(a[i] as GraphNode, b[i] as GraphNode, tol, findings, left, right);
    }
    for (const node of a.slice(pairs)) {
      unmatchedLeft++;
      eq("fail", node, "equivalencia.ausente",
        `${key} presente em ${leftLabel} (${node.id})`, `ausente em ${rightLabel}`,
        `nó semântico de ${leftLabel} sem equivalente em ${rightLabel}: ${node.name} (${key}) — divergência entre stacks é bug`,
        "captura/emissão da stack que perdeu o nó");
    }
    for (const node of b.slice(pairs)) {
      unmatchedRight++;
      eq("fail", node, "equivalencia.extra",
        `ausente em ${leftLabel}`, `${key} presente em ${rightLabel} (${node.id})`,
        `nó semântico extra em ${rightLabel} sem equivalente em ${leftLabel}: ${node.name} (${key}) — divergência entre stacks é bug`,
        "captura/emissão da stack que inventou o nó");
    }
  }

  for (const key of ["nodes", "texts", "images", "svgs", "components", "instances"] as const) {
    const a = left.counts[key] ?? 0, b = right.counts[key] ?? 0;
    const ratio = Math.max(a, b) ? Math.abs(a - b) / Math.max(a, b) : 0;
    if (ratio > countTol)
      eq("fail", null, `counts.${key}`,
        `${a} em ${leftLabel}`, `${b} em ${rightLabel}`,
        `contagem de ${key} divergente entre stacks (${leftLabel}=${a}, ${rightLabel}=${b}, ${(ratio * 100).toFixed(1)}% > tolerância declarada de ${(countTol * 100).toFixed(1)}%): bundle não equivalente`,
        "captura das duas stacks: wrapper de framework não pode virar nó a mais em silêncio");
  }

  // Theme: token de projeto tem que ser o mesmo; biblioteca a mais numa
  // stack é contaminação divergente, não "jeito do Tailwind".
  const projectTokens = (g: NormalizedGraph) =>
    new Map((g.theme?.tokens ?? []).filter((t) => t.origin === "project").map((t) => [t.name, t]));
  const leftTokens = projectTokens(left), rightTokens = projectTokens(right);
  for (const [name, token] of leftTokens) {
    const other = rightTokens.get(name);
    if (!other)
      eq("fail", null, `theme.token.${name}`,
        `${name} em ${leftLabel}`, `ausente em ${rightLabel}`,
        `token de projeto ${name} só existe em ${leftLabel}`, "theme das duas stacks");
    else if (token.valueLight !== other.valueLight || token.valueDark !== other.valueDark)
      eq("fail", null, `theme.token.${name}`,
        `${token.valueLight} / ${token.valueDark} (${leftLabel})`,
        `${other.valueLight} / ${other.valueDark} (${rightLabel})`,
        `valor do token ${name} divergente entre stacks`, "theme das duas stacks");
  }
  for (const name of rightTokens.keys())
    if (!leftTokens.has(name))
      eq("fail", null, `theme.token.${name}`,
        `ausente em ${leftLabel}`, `${name} em ${rightLabel}`,
        `token de projeto ${name} só existe em ${rightLabel}`, "theme das duas stacks");
  const libLeft = left.theme?.counts.library ?? 0;
  const libRight = right.theme?.counts.library ?? 0;
  if (libLeft !== libRight)
    eq("fail", null, "theme.library",
      `${libLeft} token(s) de biblioteca em ${leftLabel}`,
      `${libRight} token(s) de biblioteca em ${rightLabel}`,
      "contaminação de theme divergente entre stacks: bundle não equivalente",
      "coleta de theme: separar projeto/biblioteca antes de emitir");

  if (opts.screenshots?.length) {
    for (const pair of opts.screenshots)
      findings.push(...diffScreenshots(pair, opts, right).findings);
  } else {
    findings.push(finding("screenshot", "limitation", null, "screenshot",
      "diff de screenshot entre stacks por seção/breakpoint",
      "nenhum render fornecido nesta rodada",
      "equivalência visual entre stacks não provada por screenshot nesta rodada",
      "captura: renders das duas stacks por seção/breakpoint"));
  }
  findings.push(finding("figma-real", "limitation", null, "figmaReal",
    "importação no Figma real com artefato salvo", "não rodou nesta rodada",
    FIGMA_REAL_NOT_PROVED, "abrir no Figma real / plugin e registrar"));

  const report = buildReport(findings, left, right);
  const failures = report.findings.filter((f) => f.severity === "fail").length;
  const gate = report.gates.find((g) => g.comparator === "equivalencia-stacks");
  if (gate && failures > 0) {
    gate.status = "fail";
    gate.findings = Math.max(gate.findings, failures);
  }
  return {
    ...report, leftLabel, rightLabel,
    matchedNodes: matched, unmatchedLeft, unmatchedRight,
  };
}

export function renderStackEquivalenceMarkdown(report: StackEquivalenceReport): string {
  return [
    `# Equivalência entre stacks — ${report.leftLabel} × ${report.rightLabel}`,
    "",
    `Pares semânticos casados: ${report.matchedNodes} · sem equivalente em ${report.rightLabel}: ${report.unmatchedLeft} · sem equivalente em ${report.leftLabel}: ${report.unmatchedRight}`,
    "",
    renderCompareMarkdown(report),
  ].join("\n");
}

// ------------------------------------------------------------------
// Mutações extras: as 8 obrigatórias da issue vivem em mutations();
// estas cobrem o resto do desenho (texto transbordando, estilo,
// variante, sobreposição, equivalência entre stacks, screenshot).
// ------------------------------------------------------------------

export function extraMutations(): MutationFixture[] {
  const make = (
    id: string, description: string, nodeId: string | null,
    mutate: (graph: Obj) => void,
  ): MutationFixture => {
    const { gabarito, graph } = golden();
    mutate(graph);
    return { id, description, nodeId, gabarito, graph };
  };
  return [
    make("texto-transbordando", "caixa do texto estoura o card", "titulo", (g) => {
      (nodeOf(g, "titulo").rect as Obj).width = 600;
    }),
    make("estilo-divergente", "font-size trocado", "titulo", (g) => {
      (nodeOf(g, "titulo").style as Obj)["font-size"] = "32px";
    }),
    make("estilo-ausente", "font-size prometido sumiu", "titulo", (g) => {
      delete (nodeOf(g, "titulo").style as Obj)["font-size"];
    }),
    make("imagem-src-trocada", "src da imagem trocado", "foto", (g) => {
      (nodeOf(g, "foto").image as Obj).src = "/assets/outra.png";
    }),
    make("no-faltando", "título não emitido", "titulo", (g) => {
      g.nodes = (g.nodes as Obj[]).filter((x) => x.id !== "titulo");
    }),
    make("id-duplicado", "identidade estável duplicada", "titulo", (g) => {
      (g.nodes as Obj[]).push(clone(nodeOf(g, "titulo")));
    }),
    make("sobreposicao-indevida", "card sobrepõe o irmão", "card-2", (g) => {
      (nodeOf(g, "card-2").rect as Obj).x = 100;
    }),
    make("secao-inflada", "frame com altura inflada", "frame:/@laptop", (g) => {
      (nodeOf(g, "frame:/@laptop").rect as Obj).height = 2400;
    }),
  ];
}

export async function runExtraMutations(): Promise<MutationResult[]> {
  const results: MutationResult[] = [];
  for (const fixture of extraMutations()) {
    const report = await compareAll(fixture.gabarito, fixture.graph);
    const failures = report.findings.filter((f) => f.severity === "fail");
    const caught = fixture.nodeId
      ? failures.some((f) => f.nodeId === fixture.nodeId)
      : failures.length > 0;
    results.push({ id: fixture.id, caught, nodeId: fixture.nodeId, failures });
  }
  return results;
}

export interface EquivalenceMutation {
  id: string;
  description: string;
  expectOk: boolean;
  left: unknown;
  right: unknown;
  screenshots?: ScreenshotPair[];
}

/** Golden da outra stack: mesmos nós semânticos, ids de outro framework. */
function goldenOtherStack(): Obj {
  const { graph } = golden();
  const rename = (id: string) => `tanstack:${id}`;
  for (const node of graph.nodes as Obj[]) {
    node.id = rename(String(node.id));
    if (typeof node.parentId === "string") node.parentId = rename(node.parentId);
    const comp = node.component as Obj | undefined;
    if (comp && typeof comp.masterId === "string") comp.masterId = rename(comp.masterId);
  }
  return graph;
}

function solidRender(
  width: number, height: number, paint?: (px: Uint8Array) => void,
): ScreenshotRender {
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 255; pixels[i + 1] = 255; pixels[i + 2] = 255; pixels[i + 3] = 255;
  }
  paint?.(pixels);
  return {
    route: "/", breakpoint: "laptop", section: "projetos",
    width, height, pixels,
    nodes: [{ id: "card-1", name: "ProductCard", rect: { x: 40, y: 40, width: 320, height: 200 } }],
  };
}

export function equivalenceMutations(): EquivalenceMutation[] {
  const make = (
    id: string, description: string, expectOk: boolean,
    mutate: (right: Obj) => void, screenshots?: ScreenshotPair[],
  ): EquivalenceMutation => {
    const { graph } = golden();
    const right = goldenOtherStack();
    mutate(right);
    return { id, description, expectOk, left: graph, right, ...(screenshots ? { screenshots } : {}) };
  };
  const nodeRight = (g: Obj, id: string) => nodeOf(g, `tanstack:${id}`);
  return [
    make("equivalente-passa", "mesmo site, ids diferentes: equivalente", true, () => {}),
    make("texto-divergente-stacks", "texto só numa stack", false, (g) => {
      nodeRight(g, "titulo").text = "Produto esgotado";
    }),
    make("geometria-divergente-stacks", "card mais largo na outra stack", false, (g) => {
      (nodeRight(g, "card-1").rect as Obj).width = 520;
    }),
    make("token-divergente-stacks", "token trocado na outra stack", false, (g) => {
      nodeRight(g, "card-1").token = "--destructive";
    }),
    make("no-faltando-stacks", "título some na outra stack", false, (g) => {
      g.nodes = (g.nodes as Obj[]).filter((x) => x.id !== "tanstack:titulo");
    }),
    make("theme-biblioteca-stacks", "biblioteca contamina uma stack", false, (g) => {
      const theme = g.theme as Obj;
      const tokens = theme.tokens as Obj[];
      for (let i = 0; i < 40; i++)
        tokens.push({
          name: `--tw-${i}`, valueLight: "#fff", valueDark: "#000",
          origin: "library", uses: 0, originKnown: true,
        });
    }),
    make("screenshot-regiao-divergente", "região do card muda no render", false, () => {}, [{
      label: "projetos@laptop",
      expected: solidRender(400, 300),
      obtained: solidRender(400, 300, (px) => {
        for (let y = 40; y < 240; y++)
          for (let x = 40; x < 360; x++) {
            const i = (y * 400 + x) * 4;
            px[i] = 0; px[i + 1] = 0; px[i + 2] = 0;
          }
      }),
    }]),
    make("screenshot-igual-passa", "render igual dentro da tolerância", true, () => {}, [{
      label: "projetos@laptop",
      expected: solidRender(400, 300),
      obtained: solidRender(400, 300),
    }]),
  ];
}

export interface EquivalenceMutationResult {
  id: string;
  caught: boolean;
  report: StackEquivalenceReport;
}

export function runEquivalenceMutations(): EquivalenceMutationResult[] {
  return equivalenceMutations().map((fixture) => {
    const report = compareStacks(fixture.left, fixture.right, {
      ...(fixture.screenshots ? { screenshots: fixture.screenshots } : {}),
    });
    return { id: fixture.id, caught: report.ok === fixture.expectOk, report };
  });
}
