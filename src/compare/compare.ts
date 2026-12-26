// Comparador com gabarito (issue #4): o gabarito é a captura do
// site BUILDADO de verdade (build normal do motor — vanilla ou
// Vite+TanStack+Nitro — servido e capturado), artefato separado,
// nunca o bundle validando a si mesmo. Comparamos gabarito × grafo
// emitido × .fig decodificado; divergência vira achado acionável
// (nó, rota, breakpoint, esperado, obtido, onde corrigir).
// Tipos estruturais locais: contracts.ts nasce em paralelo.

import { buildTheme, normalizeColor, type ThemeEntity } from "../core/theme.ts";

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
  | "imagem-svg" | "componente" | "contagens" | "fig-decodificado"
  | "figma-real";

export interface Finding {
  comparator: ComparatorId;
  severity: "fail" | "limitation" | "warning";
  nodeId: string | null;
  nodeName: string | null;
  route: string | null;
  breakpoint: string | null;
  field: string;
  expected: string;
  obtained: string;
  message: string;
  whereToFix: string;
}

export interface Gate {
  comparator: ComparatorId;
  status: "pass" | "fail" | "limitation";
  findings: number;
  tolerance: string;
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
  /** Tolerância geométrica em px (padrão 2). */
  geometryTolerancePx?: number;
  styleTolerancePx?: number;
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
        route, breakpoint, parentId: null, text: null,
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
          route: null, breakpoint: null, parentId: null, text: null,
          rect: isObj(comp.modelo) ? rectOf(comp.modelo.retangulo) : null,
          style: {}, token: null, image: null,
          component: { name: s(comp.nome) ?? s(comp.name) ?? id, masterId: null, isMaster: true, fixedSize: false },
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
    field, expected, obtained, message, whereToFix,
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
    for (const dim of ["width", "height"] as const) {
      const e = exp.image?.[dim], g = got.image?.[dim];
      if (e != null && g != null && Math.abs(e - g) > tol)
        findings.push(finding("imagem-svg", "fail", got, `image.${dim}`,
          `${e}px`, `${g}px`, `dimensão de imagem divergente em ${got.name}`,
          "asset emitido (variante servida pelo build)"));
    }
  }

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
  for (const key of ["components", "images", "svgs"] as const) {
    const e = expected.counts[key], g = obtained.counts[key];
    if (e !== undefined && g !== undefined && e !== g)
      findings.push(finding("contagens", "fail", null, `counts.${key}`,
        String(e), String(g),
        `contagem de ${key} não bate com o gabarito (${e} esperado, ${g} obtido)`,
        "captura/emissão: dedupe declarado ou divergência explicada"));
  }
}

const TOLERANCES: Record<ComparatorId, string> = {
  geometria: "±2px por campo; contenção sem vazamento novo",
  texto: "igual após normalizar espaços",
  estilo: "igual após normalizar cor/unidade/shorthand (subconjunto emitido)",
  "cor-token-theme": "token e valor por modo iguais; contagem bate com declarados/dedupe/uso",
  "imagem-svg": "hash igual; dimensões ±2px",
  componente: "nome semântico; mestre na mediana das instâncias",
  contagens: "igual ao gabarito, dedupe declarado",
  "fig-decodificado": "nós/paints do .fig relido batem com o grafo",
  "figma-real": "só prova com importação real declarada",
};

function buildReport(
  findings: Finding[], expected: NormalizedGraph, obtained: NormalizedGraph,
): CompareReport {
  const comparators = Object.keys(TOLERANCES) as ComparatorId[];
  const gates: Gate[] = comparators.map((comparator) => {
    const mine = findings.filter((f) => f.comparator === comparator);
    return {
      comparator,
      status: mine.some((f) => f.severity === "fail") ? "fail"
        : mine.some((f) => f.severity === "limitation") || comparator === "figma-real" ? "limitation"
        : "pass",
      findings: mine.length,
      tolerance: TOLERANCES[comparator],
    };
  });
  return {
    ok: !findings.some((f) => f.severity === "fail"),
    generatedAt: new Date().toISOString(),
    figmaReal: "not-proved",
    figmaRealNote: FIGMA_REAL_NOT_PROVED,
    gates,
    findings,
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
      const { inspectFigPaints } = await import("../emit/emit.ts");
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
    ...report.gates.map((g) => `| ${g.comparator} | ${g.status} | ${g.findings} | ${g.tolerance} |`),
    "",
    "## Achados (acionáveis)",
    "",
  ];
  if (!report.findings.length) lines.push("Nenhum achado.");
  for (const f of report.findings) {
    lines.push(`### [${f.severity}] ${f.comparator} — ${f.message}`);
    lines.push(`- Nó: ${f.nodeId ?? "(geral)"}${f.nodeName ? ` (${f.nodeName})` : ""} · rota: ${f.route ?? "-"} · breakpoint: ${f.breakpoint ?? "-"}`);
    lines.push(`- Campo: ${f.field} · esperado: ${f.expected} · obtido: ${f.obtained}`);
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
