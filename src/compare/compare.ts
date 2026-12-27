// Comparador com gabarito (issue #4): o gabarito é a captura do
// site BUILDADO de verdade (build normal do motor — vanilla ou
// Vite+TanStack+Nitro — servido e capturado), artefato separado,
// nunca o bundle validando a si mesmo. Comparamos gabarito × grafo
// emitido × .fig decodificado; divergência vira achado acionável
// (nó, rota, breakpoint, esperado, obtido, onde corrigir).
// Tipos estruturais locais: contracts.ts nasce em paralelo.

import { buildTheme, normalizeColor, type ThemeEntity } from "../core/theme.js";
import { decodePng } from "../core/png.js";
import { redactSecrets } from "../core/security.js";
import {
  FIGMA_REAL_EVIDENCE,
  type ScreenshotPair,
  type ScreenshotRegion,
  type ScreenshotRender,
} from "../core/contracts.js";
import {
  buildFigNodeMap,
  figNodesOf,
  type FigNodeMap,
  type FigStructuralFinding,
} from "../emit/fig-nodes.js";
import { checkProva } from "./prova.js";

export { checkProva, parseProva } from "./prova.js";
export type { FigNodeMap } from "../emit/fig-nodes.js";

export type { ScreenshotPair, ScreenshotRegion, ScreenshotRender };

export const FIGMA_REAL_NOT_PROVED = "Figma real: não provado nesta rodada";
export { FIGMA_REAL_EVIDENCE };
export const GENERIC_COMPONENT_NAMES = [
  "Li",
  "Div",
  "Link",
  "Campo",
  "Svg",
  "H2",
  "H1",
  "H3",
  "Span",
  "P",
  "A",
  "Ul",
  "Ol",
  "Section",
  "Header",
  "Footer",
  "Main",
  "Nav",
  "Img",
  "Button",
  "Input",
  "Form",
  "Table",
  "Tr",
  "Td",
] as const;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphNode {
  id: string;
  name: string;
  kind: string;
  route: string | null;
  breakpoint: string | null;
  /** Estado declarado da tela (aba/painel/menu...), null = padrão. */
  state: string | null;
  section: string | null;
  parentId: string | null;
  /** Identidade preservada da captura (não só id/texto): tag,
   * classes, atributos data/aria e oculto mandam no casamento
   * semântico entre stacks; order é a ordem do documento. */
  tag: string;
  classes: string[];
  attributes: Record<string, string>;
  hidden: boolean;
  order: number;
  text: string | null;
  rect: Rect | null;
  style: Record<string, string>;
  token: string | null;
  image: {
    hash: string | null;
    width: number | null;
    height: number | null;
    src: string | null;
  } | null;
  component: {
    name: string;
    masterId: string | null;
    isMaster: boolean;
    fixedSize: boolean;
    variant: string | null;
  } | null;
}

/** Tela capturada: rota × variante (breakpoint·tema·idioma·estado). */
export interface NormalizedScreen {
  route: string;
  breakpoint: string | null;
  state: string | null;
  theme: string | null;
  locale: string | null;
}

export interface NormalizedGraph {
  nodes: GraphNode[];
  byId: Map<string, GraphNode>;
  theme: ThemeEntity | null;
  counts: Record<string, number>;
  /** Telas/estados capturados — equivalência é por tela/estado. */
  screens: NormalizedScreen[];
  /** Procedência declarada do gabarito (ex.: "build-output"). */
  provenance: string | null;
}

export type ComparatorId =
  | "geometria"
  | "texto"
  | "estilo"
  | "cor-token-theme"
  | "imagem-svg"
  | "componente"
  | "contagens"
  | "screenshot"
  | "equivalencia-stacks"
  | "fig-decodificado"
  | "figma-real"
  | "prova-txt"
  | "captura-limitacoes";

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
  /** Evidência histórica (lab html provado em 2026-12-26), separada
   * da reimportação desta emissão, que não rodou. */
  figmaRealEvidence: typeof FIGMA_REAL_EVIDENCE;
  thisEmissionReimported: false;
  gates: Gate[];
  findings: Finding[];
  summary: {
    nodesExpected: number;
    nodesObtained: number;
    failures: number;
    limitations: number;
  };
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
  /**
   * Conteúdo da prova.txt emitida (lido do artefato, nunca
   * regenerado): o gate prova-txt parseia as declarações e confere
   * contra gabarito/grafo. Ausente = limitação declarada.
   */
  provaTxt?: string | null;
  /** fig-node-map.json lido do artefato, conferido contra o recálculo. */
  figNodeMap?: FigNodeMap | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const s = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;
const n = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

function rectOf(v: unknown): Rect | null {
  if (!isObj(v)) return null;
  const width = n(v.width) ?? n(v.largura) ?? n(v.w);
  const height = n(v.height) ?? n(v.altura) ?? n(v.h);
  if (width === null || height === null) return null;
  return { x: n(v.x) ?? 0, y: n(v.y) ?? 0, width, height };
}

function styleOf(v: Obj): Record<string, string> {
  const raw = isObj(v.estilos)
    ? v.estilos
    : isObj(v.style)
      ? v.style
      : isObj(v.styles)
        ? v.styles
        : {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(raw))
    if (typeof val === "string" || typeof val === "number")
      out[k] = String(val);
  return out;
}

/** Token comparável: var(--blue) ≡ --blue; cor literal passa por
 * normalizeColor (#3399ff ≡ #39f ≡ rgb(51,153,255)). */
export function normalizeTokenValue(token: string | null): string | null {
  if (!token) return null;
  const bruto = token.trim();
  const variavel = bruto.match(/var\(\s*(--[\w-]+)/)?.[1] ?? bruto;
  return normalizeColor(variavel) ?? variavel.toLowerCase();
}

function tokenOf(v: Obj, style: Record<string, string>): string | null {
  const direct =
    s(v.token) ??
    s(v.tokenName) ??
    (isObj(v.tokens) ? (s(v.tokens.color) ?? s(v.tokens.background)) : null);
  if (direct) return normalizeTokenValue(direct);
  for (const prop of ["background-color", "background", "color"])
    if (style[prop]) {
      const m = style[prop].match(/var\(\s*(--[\w-]+)/);
      if (m?.[1]) return normalizeTokenValue(m[1]);
    }
  return null;
}

const payloadOf = (v: Obj): Obj => (isObj(v.payload) ? v.payload : {});

function classesOf(v: Obj): string[] {
  const payload = payloadOf(v);
  const bruto = v.classes ?? v.className ?? v.class ?? payload.classes;
  const lista = Array.isArray(bruto)
    ? bruto.filter((c): c is string => typeof c === "string")
    : typeof bruto === "string"
      ? bruto.split(/\s+/)
      : [];
  return [...new Set(lista.map((c) => c.trim()).filter(Boolean))];
}

function attributesOf(v: Obj): Record<string, string> {
  const payload = payloadOf(v);
  const out: Record<string, string> = {};
  for (const fonte of [
    payload.atributos,
    payload.attributes,
    v.atributos,
    v.attributes,
    v.attrs,
  ])
    if (isObj(fonte))
      for (const [k, val] of Object.entries(fonte))
        if (
          typeof val === "string" ||
          typeof val === "number" ||
          typeof val === "boolean"
        )
          out[k.toLowerCase()] = String(val);
  for (const [k, val] of Object.entries(v))
    if (
      (k.startsWith("data-") || k.startsWith("aria-")) &&
      typeof val === "string"
    )
      out[k.toLowerCase()] = val;
  const domId = s(v.domId) ?? s(payload.domId) ?? s(out["data-dom-id"]);
  if (domId && !out.id) out.id = domId;
  const role = s(v.role) ?? s(payload.role);
  if (role && !out.role) out.role = role;
  return out;
}

function tagOf(v: Obj): string {
  const tag = (s(v.tag) ?? "").toLowerCase();
  if (tag) return tag;
  const kind = (s(v.kind) ?? s(v.type) ?? "").toLowerCase();
  if (kind === "image") return "img";
  return /^[a-z][a-z0-9-]*$/.test(kind) &&
    !["node", "text", "instance", "component-master", "frame", "tela"].includes(
      kind,
    )
    ? kind
    : "";
}

function hiddenOf(
  v: Obj,
  attributes: Record<string, string>,
  style: Record<string, string>,
  classes: string[] = [],
): boolean {
  const payload = payloadOf(v);
  return (
    v.oculto === true ||
    v.hidden === true ||
    v.isHidden === true ||
    classes.includes("hidden") ||
    payload.oculto === true ||
    payload.hidden === true ||
    "hidden" in attributes ||
    // aria-hidden pintado continua front visível (decorativo); oculto
    // é display/visibility/hidden, clone declarado ou fora da tela.
    "data-briefing-clone" in attributes ||
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.visibility === "collapse"
  );
}

const LANDMARK_TAGS = new Set([
  "section",
  "header",
  "footer",
  "nav",
  "main",
  "aside",
  "form",
  "dialog",
]);
const LANDMARK_ROLES = new Set([
  "region",
  "banner",
  "navigation",
  "main",
  "contentinfo",
  "complementary",
  "form",
  "dialog",
]);

/** Seção do nó: explícita, painel (data-painel) ou landmark com
 * identidade; filho herda a do ancestral. */
function sectionOf(
  v: Obj,
  tag: string,
  classes: string[],
  attributes: Record<string, string>,
  inherited: string | null,
): string | null {
  const explicita =
    s(v.section) ??
    s(v.secao) ??
    s(attributes["data-section"]) ??
    s(attributes["data-secao"]) ??
    s(attributes["data-painel"]);
  if (explicita) return explicita;
  if (LANDMARK_TAGS.has(tag) || LANDMARK_ROLES.has(attributes.role ?? ""))
    return (
      s(attributes.id) ??
      s(attributes["aria-label"]) ??
      semanticClasses(classes)[0] ??
      tag
    );
  return inherited;
}

function imageOf(v: Obj): GraphNode["image"] {
  const img = isObj(v.imagem)
    ? v.imagem
    : isObj(v.image)
      ? v.image
      : isObj(v.asset)
        ? v.asset
        : null;
  const src = img ? (s(img.src) ?? s(img.path)) : s(v.src);
  const kind = s(v.kind) ?? s(v.type) ?? s(v.tag);
  if (
    !img &&
    kind !== "img" &&
    kind !== "image" &&
    kind !== "svg" &&
    kind !== "canvas"
  )
    return null;
  return {
    hash: img ? (s(img.hash) ?? s(img.sha256)) : s(v.hash),
    width: img ? (n(img.width) ?? n(img.largura)) : null,
    height: img ? (n(img.height) ?? n(img.altura)) : null,
    // Canvas capturado vira src "canvas:<caminho DOM>": caminho não
    // é identidade (muda entre frameworks) — quem casa canvas é
    // seção/papel/ordem no semanticKey. Hash/dimensão ficam.
    src: src?.startsWith("canvas:") ? null : src,
  };
}

function componentOf(v: Obj): GraphNode["component"] {
  const comp = isObj(v.component) ? v.component : null;
  const name = comp
    ? (s(comp.name) ?? s(comp.nome))
    : (s(v.componente) ?? s(v.componentName));
  if (!name && !comp) return null;
  return {
    name: name ?? s(v.name) ?? s(v.nome) ?? "(sem nome)",
    masterId: comp
      ? (s(comp.masterId) ?? s(comp.master) ?? s(comp.instanceOf))
      : (s(v.masterId) ?? s(v.instanceOf)),
    isMaster: comp
      ? comp.isMaster === true || comp.master === true
      : v.isMaster === true,
    fixedSize: comp
      ? comp.fixedSize === true || comp.sizing === "fixed"
      : v.fixedSize === true,
    variant: comp
      ? (s(comp.variant) ?? s(comp.variante))
      : (s(v.variant) ?? s(v.variante)),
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

  interface Contexto {
    route: string | null;
    breakpoint: string | null;
    state: string | null;
    section: string | null;
    hidden: boolean;
  }
  const walkTree = (
    v: Obj,
    parentId: string | null,
    ctx: Contexto,
    path: string,
  ) => {
    const id = s(v.id) ?? path;
    const style = styleOf(v);
    const tag = tagOf(v);
    const classes = classesOf(v);
    const attributes = attributesOf(v);
    const hidden = ctx.hidden || hiddenOf(v, attributes, style, classes);
    const section = sectionOf(v, tag, classes, attributes, ctx.section);
    const route = s(v.route) ?? s(v.rota) ?? ctx.route;
    const breakpoint = s(v.breakpoint) ?? ctx.breakpoint;
    const payload = payloadOf(v);
    const state =
      s(v.estado) ?? s(v.state) ?? s(payload.estado) ?? s(payload.state) ?? ctx.state;
    push({
      id,
      name: s(v.name) ?? s(v.nome) ?? s(v.tag) ?? s(v.kind) ?? id,
      kind: s(v.kind) ?? s(v.type) ?? s(v.tag) ?? "node",
      route,
      breakpoint,
      state,
      section,
      parentId: s(v.parentId) ?? parentId,
      tag,
      classes,
      attributes,
      hidden,
      order: nodes.length,
      text: s(v.text) ?? s(v.texto) ?? s(v.characters),
      rect: rectOf(v.rect ?? v.retangulo ?? v.bounds ?? v),
      style,
      token: tokenOf(v, style),
      image: imageOf(v),
      component: componentOf(v),
    });
    const children = Array.isArray(v.children)
      ? v.children
      : Array.isArray(v.filhos)
        ? v.filhos
        : [];
    children.forEach((child, i) => {
      if (isObj(child))
        walkTree(
          child,
          id,
          { route, breakpoint, state, section, hidden },
          `${id}/${i}`,
        );
    });
  };

  const screens: NormalizedScreen[] = [];
  if (Array.isArray(root.telas)) {
    for (const tela of root.telas) {
      if (!isObj(tela) || !isObj(tela.raiz)) continue;
      const tamanho = isObj(tela.tamanho) ? tela.tamanho : {};
      const route = s(tela.rota) ?? "/";
      const breakpoint =
        s(tamanho.nome) ??
        (n(tamanho.largura) ? `${n(tamanho.largura)}px` : null);
      const frameId = `frame:${route}@${breakpoint ?? "?"}`;
      const estado = s(tela.estado) ?? s(tela.state);
      screens.push({
        route,
        breakpoint,
        state: estado,
        theme: s(tela.tema) ?? s(tela.theme),
        locale: s(tela.idioma) ?? s(tela.locale),
      });
      push({
        id: frameId,
        name: `${route} · ${breakpoint ?? ""}`,
        kind: "frame",
        route,
        breakpoint,
        state: estado,
        section: null,
        parentId: null,
        tag: "",
        classes: [],
        attributes: {},
        hidden: false,
        order: nodes.length,
        text: null,
        rect: {
          x: 0,
          y: 0,
          width: n(tamanho.largura) ?? 0,
          height:
            n(
              tela.raiz.retangulo && isObj(tela.raiz.retangulo)
                ? tela.raiz.retangulo.altura
                : null,
            ) ??
            n(tamanho.altura) ??
            0,
        },
        style: {},
        token: null,
        image: null,
        component: null,
      });
      walkTree(
        tela.raiz,
        frameId,
        { route, breakpoint, state: estado, section: null, hidden: false },
        `${frameId}/raiz`,
      );
    }
    if (Array.isArray(root.componentes))
      for (const comp of root.componentes) {
        if (!isObj(comp)) continue;
        const id = s(comp.id) ?? `componente:${s(comp.nome) ?? nodes.length}`;
        const style = styleOf(comp);
        const attributes = attributesOf(comp);
        push({
          id,
          name: s(comp.nome) ?? s(comp.name) ?? id,
          kind: "component-master",
          route: null,
          breakpoint: null,
          state: null,
          section: null,
          parentId: null,
          tag: tagOf(comp),
          classes: classesOf(comp),
          attributes,
          hidden: hiddenOf(comp, attributes, style, classesOf(comp)),
          order: nodes.length,
          text: null,
          rect: isObj(comp.modelo) ? rectOf(comp.modelo.retangulo) : null,
          style,
          token: tokenOf(comp, style),
          image: null,
          component: {
            name: s(comp.nome) ?? s(comp.name) ?? id,
            masterId: null,
            isMaster: true,
            fixedSize: false,
            variant: s(comp.variant) ?? s(comp.variante),
          },
        });
      }
  } else {
    const list = Array.isArray(root.nodes)
      ? root.nodes
      : Array.isArray(root.entities)
        ? root.entities
        : Array.isArray(input)
          ? input
          : [];
    list.forEach((item, i) => {
      if (isObj(item))
        walkTree(
          item,
          null,
          {
            route: s(root.route),
            breakpoint: s(root.breakpoint),
            state: s(root.estado) ?? s(root.state),
            section: null,
            hidden: false,
          },
          `node:${i}`,
        );
    });
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  // Lista plana (parentId sem nesting): seção/rota/oculto vêm do
  // ancestral, igual ao nesting — identidade não depende do formato.
  for (const node of nodes) {
    const vistos = new Set<string>([node.id]);
    let pai = node.parentId ? byId.get(node.parentId) : undefined;
    while (pai && !vistos.has(pai.id)) {
      vistos.add(pai.id);
      node.section ??= pai.section;
      node.route ??= pai.route;
      node.breakpoint ??= pai.breakpoint;
      node.state ??= pai.state;
      if (pai.hidden) node.hidden = true;
      pai = pai.parentId ? byId.get(pai.parentId) : undefined;
    }
  }

  const counts: Record<string, number> = {
    nodes: nodes.length,
    components: nodes.filter((x) => x.component?.isMaster).length,
    instances: nodes.filter((x) => x.component && !x.component.isMaster).length,
    // images = nós <img> (presença no front), não bytes coletados:
    // webp sem conversor na máquina (CI sem ffmpeg) não pode
    // reprovar contagem — bytes/hash é gate próprio com limitação.
    images: nodes.filter((x) => x.tag === "img").length,
    svgs: nodes.filter((x) => x.kind === "svg" || x.tag === "svg").length,
    texts: nodes.filter((x) => x.text).length,
    hidden: nodes.filter((x) => x.hidden).length,
    canvas: nodes.filter((x) => x.tag === "canvas" || x.kind === "canvas")
      .length,
  };
  // Contagem declarada não sobrescreve a calculada dos nós: era
  // assim que images=128 (canvas incluso, definição do grafo)
  // reprovava contra 96 calculado do gabarito, e um grafo que
  // declarasse o número certo passaria com os nós errados.
  // Declarado só preenche chave que os nós não calculam (ou
  // entrada sem nós, resumo declarado).
  if (isObj(root.counts))
    for (const [k, v] of Object.entries(root.counts))
      if (typeof v === "number" && (!(k in counts) || nodes.length === 0))
        counts[k] = v;

  if (screens.length === 0) {
    const vistas = new Set<string>();
    for (const node of nodes) {
      if (!node.route) continue;
      const chave = `${node.route}@${node.breakpoint ?? "-"}@${node.state ?? "-"}`;
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      screens.push({
        route: node.route,
        breakpoint: node.breakpoint,
        state: node.state,
        theme: null,
        locale: null,
      });
    }
  }
  const hasTheme = isObj(root.theme) || Array.isArray(root.tokens);
  return {
    nodes,
    byId,
    counts,
    screens,
    theme: hasTheme ? buildTheme(input) : null,
    provenance:
      s(root.provenance) ?? (isObj(root.source) ? s(root.source.kind) : null),
  };
}

const normText = (t: string) => t.replace(/\s+/g, " ").trim();

export function normalizeStyleValue(prop: string, value: string): string {
  let v = value.trim().toLowerCase().replace(/\s+/g, " ");
  const cor = normalizeColor(v);
  if (cor) return cor;
  v = v.replace(
    /(-?[\d.]+)px\b/g,
    (_, num: string) => `${Math.round(Number(num) * 10) / 10}px`,
  );
  v = v.replace(/\b0px\b/g, "0");
  if (prop === "font-family")
    v = v.split(",")[0]?.replace(/["']/g, "").trim() ?? v;
  if (prop === "font-weight")
    v = v === "bold" ? "700" : v === "normal" ? "400" : v;
  return v;
}

const STYLE_SUBSET = [
  "display",
  "flex-direction",
  "gap",
  "padding",
  "margin",
  "border-radius",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "color",
  "background-color",
  "text-align",
  "letter-spacing",
  "text-transform",
  "opacity",
  "visibility",
];

function finding(
  comparator: ComparatorId,
  severity: Finding["severity"],
  node: GraphNode | null,
  field: string,
  expected: string,
  obtained: string,
  message: string,
  whereToFix: string,
): Finding {
  return {
    comparator,
    severity,
    nodeId: node?.id ?? null,
    nodeName: node?.name ?? null,
    route: node?.route ?? null,
    breakpoint: node?.breakpoint ?? null,
    section: node?.section ?? null,
    state: node?.state ?? null,
    field,
    expected,
    obtained,
    difference: null,
    message,
    whereToFix,
  };
}

/** Núcleo síncrono: gabarito × grafo. compareAll soma o .fig. */
export function compareGraphs(
  gabaritoInput: unknown,
  graphInput: unknown,
  opts: CompareOptions = {},
): {
  findings: Finding[];
  expected: NormalizedGraph;
  obtained: NormalizedGraph;
} {
  const tol = opts.geometryTolerancePx ?? 2;
  const expected = normalizeGraph(gabaritoInput);
  const obtained = normalizeGraph(graphInput);
  const findings: Finding[] = [];

  if (
    expected.provenance &&
    !/build|built|output|dist|produ/i.test(expected.provenance)
  )
    findings.push(
      finding(
        "contagens",
        "limitation",
        null,
        "provenance",
        "gabarito capturado do site buildado (artefato do motor servido)",
        expected.provenance,
        "gabarito sem proveniência de build real: comparar contra dev server/fetch não prova o artefato de produção",
        "captura do gabarito (rodar o build normal e servir a saída)",
      ),
    );

  // Casamento por id estável; sobra/falta é achado, não chute.
  for (const exp of expected.nodes) {
    const got = obtained.byId.get(exp.id);
    if (!got) {
      findings.push(
        finding(
          "contagens",
          "fail",
          exp,
          "existência",
          `nó ${exp.id} presente`,
          "ausente no grafo emitido",
          `nó do gabarito não foi emitido: ${exp.name} (${exp.id})`,
          "emissor/captura: identidade estável do nó",
        ),
      );
      continue;
    }
    compareNode(exp, got, tol, findings, expected, obtained);
  }
  for (const got of obtained.nodes)
    if (!expected.byId.has(got.id) && got.kind !== "frame")
      findings.push(
        finding(
          "contagens",
          "warning",
          got,
          "existência",
          "ausente no gabarito",
          `nó ${got.id} emitido`,
          `nó emitido sem correspondente no gabarito: ${got.name} (${got.id})`,
          "emissor: nó inventado ou identidade instável",
        ),
      );

  compareTheme(expected, obtained, findings);
  compareComponents(obtained, tol, findings);
  compareCounts(expected, obtained, findings);
  compareSiblingOverlap(expected, obtained, tol, findings);
  return { findings, expected, obtained };
}

function compareNode(
  exp: GraphNode,
  got: GraphNode,
  tol: number,
  findings: Finding[],
  expected: NormalizedGraph,
  obtained: NormalizedGraph,
  opts: { papelReconhecido?: boolean } = {},
) {
  // Canvas/recognizer (monaco/xterm/pdf/grafico) casa por papel,
  // caixa e texto: estilo interno, token e hash do bitmap são da
  // biblioteca/instante, não do front — comparar isso reprovaria
  // fallback sem CDN contra o editor real com o mesmo conteúdo.
  const papel = opts.papelReconhecido === true;
  // Geometria: tamanho/posição + contenção no pai + vazamento do frame.
  if (exp.rect && got.rect) {
    for (const field of ["x", "y", "width", "height"] as const) {
      const diff = got.rect[field] - exp.rect[field];
      if (Math.abs(diff) > tol)
        findings.push(
          finding(
            "geometria",
            "fail",
            got,
            `rect.${field}`,
            `${exp.rect[field]}px`,
            `${got.rect[field]}px`,
            `${got.name} saiu ${diff > 0 ? "+" : ""}${Math.round(diff)}px em ${field} (tolerância ${tol}px)`,
            "layout do emissor/captura deste nó",
          ),
        );
      const last = findings[findings.length - 1];
      if (last)
        last.difference = `${diff > 0 ? "+" : ""}${Math.round(diff * 10) / 10}px`;
    }
  } else if (exp.rect && !got.rect) {
    findings.push(
      finding(
        "geometria",
        "fail",
        got,
        "rect",
        `${exp.rect.width}×${exp.rect.height}px`,
        "sem retângulo",
        `${got.name} sem geometria emitida`,
        "captura: retângulo real do nó",
      ),
    );
  }
  if (got.rect && got.parentId) {
    const parent = obtained.byId.get(got.parentId);
    const expParent = exp.parentId ? expected.byId.get(exp.parentId) : null;
    if (parent?.rect && expParent?.rect && exp.rect) {
      const vazou =
        got.rect.y + got.rect.height - (parent.rect.y + parent.rect.height);
      const expVazou =
        exp.rect.y +
        exp.rect.height -
        (expParent.rect.y + expParent.rect.height);
      if (vazou > tol && expVazou <= tol)
        findings.push(
          finding(
            "geometria",
            "fail",
            got,
            "contenção",
            `dentro de ${expParent.name} (folga ${Math.round(-expVazou)}px)`,
            `vazando ${Math.round(vazou)}px abaixo de ${parent.name}`,
            `${got.name} transborda o contêiner/frame`,
            "altura do frame/contêiner no emissor",
          ),
        );
      const vazouX =
        got.rect.x + got.rect.width - (parent.rect.x + parent.rect.width);
      const expVazouX =
        exp.rect.x + exp.rect.width - (expParent.rect.x + expParent.rect.width);
      if (vazouX > tol && expVazouX <= tol)
        findings.push(
          finding(
            "geometria",
            "fail",
            got,
            "contenção-x",
            `dentro de ${expParent.name}`,
            `vazando ${Math.round(vazouX)}px à direita de ${parent.name}`,
            `${got.name} transborda horizontalmente`,
            "largura do contêiner no emissor",
          ),
        );
    }
  }

  // Texto.
  if (exp.text !== null || got.text !== null) {
    if (normText(exp.text ?? "") !== normText(got.text ?? ""))
      findings.push(
        finding(
          "texto",
          "fail",
          got,
          "text",
          JSON.stringify(exp.text),
          JSON.stringify(got.text),
          `texto trocado em ${got.name}`,
          "captura/emissor de texto deste nó",
        ),
      );
  }

  // Item atual intencional por stack (menu Labs: HTML marca HTML,
  // TanStack marca TanStack): cor/fundo do indicador difere porque
  // o item atual é outro — equivalência declarada com evidência,
  // não tolerância cega. Evidência exigida: exatamente um lado do
  // par com aria-current, exatamente um atual por tela/seção em
  // cada grafo, textos dos atuais diferentes entre os grafos e o
  // par é um dos atuais. Sem isso, cor divergente reprova igual.
  const atualDe = (g: NormalizedGraph, ref: GraphNode) =>
    g.nodes.filter(
      (n) =>
        !n.hidden &&
        n.attributes["aria-current"] &&
        n.route === ref.route &&
        n.breakpoint === ref.breakpoint &&
        n.state === ref.state &&
        n.section === ref.section,
    );
  const expAtual = Boolean(exp.attributes["aria-current"]);
  const gotAtual = Boolean(got.attributes["aria-current"]);
  let evidenciaAtual: string | null = null;
  if (expAtual !== gotAtual && exp.text && normText(exp.text) === normText(got.text ?? "")) {
    const atuaisExp = atualDe(expected, exp);
    const atuaisGot = atualDe(obtained, got);
    const textoExp = atuaisExp[0]?.text ? normText(atuaisExp[0].text) : "";
    const textoGot = atuaisGot[0]?.text ? normText(atuaisGot[0].text) : "";
    if (
      atuaisExp.length === 1 &&
      atuaisGot.length === 1 &&
      textoExp &&
      textoGot &&
      textoExp !== textoGot &&
      (normText(exp.text) === textoExp || normText(exp.text) === textoGot)
    )
      evidenciaAtual =
        `aria-current único por tela/seção: "${textoExp}" × "${textoGot}" ` +
        `(item atual intencional de cada stack)`;
  }

  // Estilo normalizado (subconjunto que a emissão promete).
  for (const prop of papel ? [] : STYLE_SUBSET) {
    const e = exp.style[prop],
      g = got.style[prop];
    if (e !== undefined && g === undefined)
      findings.push(
        finding(
          "estilo",
          "fail",
          got,
          `style.${prop}`,
          e,
          "(ausente)",
          `${prop} prometido pela emissão sumiu em ${got.name}`,
          "mapeamento de estilo do emissor",
        ),
      );
    if (e === undefined || g === undefined) continue;
    if (normalizeStyleValue(prop, e) !== normalizeStyleValue(prop, g)) {
      const indicadorAtual =
        evidenciaAtual !== null &&
        (prop === "color" || prop === "background-color");
      findings.push(
        finding(
          "estilo",
          indicadorAtual ? "limitation" : "fail",
          got,
          `style.${prop}`,
          e,
          g,
          indicadorAtual
            ? `${prop} do item atual divergente em ${got.name}: equivalência intencional declarada — ${evidenciaAtual}`
            : `${prop} divergente em ${got.name}`,
          indicadorAtual
            ? "nenhuma: indicador do item atual de cada stack (aria-current)"
            : "mapeamento de estilo do emissor",
        ),
      );
    }
  }

  // Cor/token do nó.
  if (!papel && exp.token !== got.token && (exp.token || got.token))
    findings.push(
      finding(
        "cor-token-theme",
        "fail",
        got,
        "token",
        exp.token ?? "(cor literal)",
        got.token ?? "(cor literal)",
        `token trocado em ${got.name}: esperado ${exp.token}, obtido ${got.token}`,
        "vínculo paint↔variável deste nó",
      ),
    );

  // Imagem/SVG.
  if (!papel && (exp.image || got.image)) {
    if (exp.image?.hash && got.image?.hash && exp.image.hash !== got.image.hash)
      findings.push(
        finding(
          "imagem-svg",
          "fail",
          got,
          "image.hash",
          exp.image.hash,
          got.image.hash,
          `imagem trocada em ${got.name} (hash diverge)`,
          "asset servido pelo build × asset emitido",
        ),
      );
    else if (exp.image?.hash && !got.image?.hash)
      findings.push(
        finding(
          "imagem-svg",
          "limitation",
          got,
          "image.hash",
          exp.image.hash,
          "(sem hash)",
          `imagem sem hash emitido em ${got.name}: troca não é detectável`,
          "emissor: registrar hash do asset",
        ),
      );
    const base = (src: string | null) =>
      src?.split(/[?#]/)[0]?.split("/").pop() ?? null;
    if (
      exp.image?.src &&
      got.image?.src &&
      base(exp.image.src) !== base(got.image.src)
    )
      findings.push(
        finding(
          "imagem-svg",
          "fail",
          got,
          "image.src",
          exp.image.src,
          got.image.src,
          `asset trocado em ${got.name} (src diverge)`,
          "asset servido pelo build × asset emitido",
        ),
      );
    for (const dim of ["width", "height"] as const) {
      const e = exp.image?.[dim],
        g = got.image?.[dim];
      if (e != null && g != null && Math.abs(e - g) > tol)
        findings.push(
          finding(
            "imagem-svg",
            "fail",
            got,
            `image.${dim}`,
            `${e}px`,
            `${g}px`,
            `dimensão de imagem divergente em ${got.name}`,
            "asset emitido (variante servida pelo build)",
          ),
        );
    }
  }

  if (
    exp.component?.variant !== got.component?.variant &&
    (exp.component?.variant || got.component?.variant)
  )
    findings.push(
      finding(
        "componente",
        "fail",
        got,
        "component.variant",
        exp.component?.variant ?? "(sem variante)",
        got.component?.variant ?? "(sem variante)",
        `variante trocada em ${got.name}`,
        "variante do componente na fonte/emissão",
      ),
    );

  // Componente: nome genérico reprova mesmo se o resto bate.
  const compName = got.component?.name;
  if (
    compName &&
    (GENERIC_COMPONENT_NAMES as readonly string[]).includes(compName)
  )
    findings.push(
      finding(
        "componente",
        "fail",
        got,
        "component.name",
        "nome semântico do componente no código",
        compName,
        `componente com nome genérico "${compName}" em ${got.id}: nome de tag/classe repetida não é componente`,
        "identidade de componente na fonte (build)",
      ),
    );
}

function compareTheme(
  expected: NormalizedGraph,
  obtained: NormalizedGraph,
  findings: Finding[],
) {
  const theme = obtained.theme ?? expected.theme;
  if (theme && !theme.sanity.ok)
    for (const problem of theme.sanity.problems)
      findings.push(
        finding(
          "cor-token-theme",
          "fail",
          null,
          "theme.sanity",
          "contagem batendo com declarados/dedupe/uso e origem separada",
          `${theme.counts.light} claras / ${theme.counts.dark} escuras (project=${theme.counts.project}, library=${theme.counts.library}, untokenized=${theme.counts.untokenized})`,
          problem,
          "coleta de theme: separar projeto/biblioteca/sem-token na fonte",
        ),
      );
  if (expected.theme && obtained.theme) {
    for (const field of ["project", "library", "light", "dark"] as const)
      if (expected.theme.counts[field] !== obtained.theme.counts[field])
        findings.push(
          finding(
            "cor-token-theme",
            "fail",
            null,
            `theme.counts.${field}`,
            String(expected.theme.counts[field]),
            String(obtained.theme.counts[field]),
            `contagem de theme divergente em ${field}`,
            "coleta de theme",
          ),
        );
    const expByName = new Map(expected.theme.tokens.map((t) => [t.name, t]));
    for (const token of obtained.theme.tokens) {
      const exp = expByName.get(token.name);
      if (
        exp &&
        (exp.valueLight !== token.valueLight ||
          exp.valueDark !== token.valueDark)
      )
        findings.push(
          finding(
            "cor-token-theme",
            "fail",
            null,
            `theme.token.${token.name}`,
            `${exp.valueLight} / ${exp.valueDark}`,
            `${token.valueLight} / ${token.valueDark}`,
            `valor do token ${token.name} trocado`,
            "theme emitido",
          ),
        );
    }
  }
}

function compareComponents(
  obtained: NormalizedGraph,
  tol: number,
  findings: Finding[],
) {
  const masters = obtained.nodes.filter((x) => x.component?.isMaster);
  const masterIds = new Set(masters.map((x) => x.id));
  for (const node of obtained.nodes) {
    if (!node.component || node.component.isMaster) continue;
    if (node.component.masterId && !masterIds.has(node.component.masterId))
      findings.push(
        finding(
          "componente",
          "fail",
          node,
          "component.masterId",
          `mestre ${node.component.masterId} presente`,
          "mestre ausente",
          `instância ${node.name} aponta pra mestre inexistente`,
          "emissão de componentes",
        ),
      );
  }
  for (const master of masters) {
    const instances = obtained.nodes.filter(
      (x) =>
        x.component &&
        !x.component.isMaster &&
        (x.component.masterId === master.id ||
          x.component.name === master.component?.name),
    );
    const widths = instances
      .map((x) => x.rect?.width)
      .filter((w): w is number => w != null && w > 0);
    if (!master.rect || widths.length < 2) continue;
    const sorted = [...widths].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const varia = sorted[sorted.length - 1]! - sorted[0]! > tol * 4;
    if (
      varia &&
      (master.component?.fixedSize ||
        Math.abs(master.rect.width - median) > Math.max(tol * 4, median * 0.1))
    )
      findings.push(
        finding(
          "componente",
          "fail",
          master,
          "component.masterSize",
          `mestre na mediana das instâncias (~${Math.round(median)}px, instâncias ${Math.round(sorted[0]!)}–${Math.round(sorted[sorted.length - 1]!)}px)`,
          `mestre fixo em ${master.rect.width}px`,
          `mestre ${master.name} em tamanho fixo fingindo sistema: instância estica o conteúdo`,
          "emissão do símbolo: largura pela mediana das instâncias reais",
        ),
      );
  }
}

function compareCounts(
  expected: NormalizedGraph,
  obtained: NormalizedGraph,
  findings: Finding[],
) {
  const ids = new Map<string, number>();
  for (const node of obtained.nodes)
    ids.set(node.id, (ids.get(node.id) ?? 0) + 1);
  for (const [id, count] of ids)
    if (count > 1)
      findings.push(
        finding(
          "contagens",
          "fail",
          obtained.byId.get(id) ?? null,
          "id",
          "id único",
          `${count} nós com id ${id}`,
          `identidade estável duplicada: ${id}`,
          "identidade de nó na captura/build",
        ),
      );
  for (const key of ["components", "images", "svgs", "texts"] as const) {
    const e = expected.counts[key],
      g = obtained.counts[key];
    if (e !== undefined && g !== undefined && e !== g)
      findings.push(
        finding(
          "contagens",
          "fail",
          null,
          `counts.${key}`,
          String(e),
          String(g),
          `contagem de ${key} não bate com o gabarito (${e} esperado, ${g} obtido)`,
          "captura/emissão: dedupe declarado ou divergência explicada",
        ),
      );
  }
}

/** Sobreposição indevida: irmãos que se sobrepõem no emitido sem se
 * sobrepor no gabarito (sobreposição desenhada no site não é achado). */
function compareSiblingOverlap(
  expected: NormalizedGraph,
  obtained: NormalizedGraph,
  tol: number,
  findings: Finding[],
) {
  const overlaps = (a: GraphNode, b: GraphNode) =>
    a.rect !== null &&
    b.rect !== null &&
    Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width) -
      Math.max(a.rect.x, b.rect.x) >
      tol &&
    Math.min(a.rect.y + a.rect.height, b.rect.y + b.rect.height) -
      Math.max(a.rect.y, b.rect.y) >
      tol;
  const byParent = new Map<string, GraphNode[]>();
  for (const node of obtained.nodes) {
    if (
      !node.parentId ||
      !node.rect ||
      node.rect.width <= 0 ||
      node.rect.height <= 0
    )
      continue;
    const group = byParent.get(node.parentId) ?? [];
    group.push(node);
    byParent.set(node.parentId, group);
  }
  for (const siblings of byParent.values()) {
    const sorted = [...siblings].sort(
      (a, b) => (a.rect?.x ?? 0) - (b.rect?.x ?? 0),
    );
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j]!;
        if ((b.rect?.x ?? 0) >= (a.rect?.x ?? 0) + (a.rect?.width ?? 0)) break;
        if (!overlaps(a, b)) continue;
        const expA = expected.byId.get(a.id);
        const expB = expected.byId.get(b.id);
        if (expA && expB && overlaps(expA, expB)) continue;
        findings.push(
          finding(
            "geometria",
            "fail",
            b,
            "sobreposição",
            `${a.name} e ${b.name} sem sobreposição no gabarito`,
            `${b.name} sobrepõe ${a.name} no emitido`,
            `sobreposição indevida entre irmãos: ${a.name} × ${b.name}`,
            "layout do emissor (posição dos irmãos)",
          ),
        );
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
    tolerance:
      "±2px por campo; contenção sem vazamento novo; sem sobreposição nova entre irmãos",
    justification:
      "2px cobre arredondamento de layout/fonte; card esticado e frame vazando são dezenas de px",
  },
  texto: {
    tolerance:
      "igual após normalizar espaços; fonte/tamanho/peso/entrelinha no gate estilo",
    justification:
      "texto é conteúdo do site: trocar palavra não é tolerância, é divergência",
  },
  estilo: {
    tolerance:
      "igual após normalizar cor/unidade/shorthand, no subconjunto que a emissão promete; propriedade prometida ausente reprova",
    justification:
      "não fingimos comparar o que não emitimos; o que prometemos tem que bater",
  },
  "cor-token-theme": {
    tolerance:
      "token e valor por modo iguais; contagem bate com declarados/dedupe/uso e origem separada",
    justification:
      "1269/1269 não falha por teto mágico: falha por não bater com fonte, dedupe e uso",
  },
  "imagem-svg": {
    tolerance: "hash e src iguais; dimensões ±2px",
    justification: "asset trocado muda o desenho mesmo com a caixa igual",
  },
  componente: {
    tolerance:
      "nome semântico, variante igual; mestre na mediana das instâncias",
    justification:
      "nome de tag/classe repetida não é componente; mestre fixo estica instância",
  },
  contagens: {
    tolerance:
      "igual ao gabarito (componentes/imagens/SVGs/textos), dedupe declarado, id único",
    justification:
      "contagem é comparada com fonte/captura, nunca com número mágico",
  },
  screenshot: {
    tolerance:
      "canal RGBA ±8/255; até 0,1% dos pixels divergentes por seção/breakpoint",
    justification:
      "antialiasing/compressão mexem canal; região divergente de verdade passa disso e aponta o nó",
  },
  "equivalencia-stacks": {
    tolerance:
      "conteúdo visível/semântico por tela/estado igual (texto/imagem/token de projeto); geometria de nó semântico ±2px e estilo no subconjunto prometido, sem afrouxar; contagens visíveis/semânticas dentro de 5%; oculto fora da equivalência visual e declarado à parte; canvas/recognizer casado por papel+caixa+texto",
    justification:
      "mesmo site em outra stack tem que gerar bundle equivalente: divergência é bug do briefingjs; painel oculto só entra quando o estado declarado o mostra visível nas duas stacks",
  },
  "fig-decodificado": {
    tolerance:
      "nó a nó estrutural (frame/símbolo/filhos/nome/texto/tamanho ±2px, posição ±2px); layout renderizado: texto estimado (métrica conservadora por caractere) cabendo nas linhas capturadas, runs inline fundidos num TEXT, sem vazamento substancial sem clip, rodapé dentro do frame, frame com conteúdo visível, visibilidade igual ao gabarito, sem fonte ausente (JetBrains Mono/Segoe WPC); casado divergente reprova, não-casado é limitação; paint literal com theme vira limitação",
    justification:
      "round-trip com casamento estrutural prova consistência interna, não importação fiel; os checks de layout pegam o que o olho viu no Figma real (run sobreposto, pill quebrando, carrossel vazando, rodapé cortado, frame vazio, menu aberto, fonte ausente) sem provar a reimportação",
  },
  "prova-txt": {
    tolerance:
      "declarações parseadas (contagens, variáveis, @tela/@component/@instance, content) iguais ao gabarito/grafo; prova ausente é limitação",
    justification:
      "prova é declaração auditável: conferir o texto emitido, nunca regenerar pra comparar consigo mesmo",
  },
  "captura-limitacoes": {
    tolerance:
      "toda limitação por nó da captura conta e é nomeada; truncamento declarado com total",
    justification:
      "pseudo/shadow/iframe/canvas/clip/mask/filter/blend aproximados não somem em silêncio",
  },
  "figma-real": {
    tolerance:
      "só prova com importação real declarada e artefato salvo; evidência histórica do lab html (2026-12-26) não reimporta esta emissão",
    justification:
      "sem reimportação desta emissão, o relatório diz isso — nunca vende round-trip nem histórico como prova da rodada",
  },
};

function buildReport(
  findings: Finding[],
  expected: NormalizedGraph,
  obtained: NormalizedGraph,
): CompareReport {
  const comparators = Object.keys(COMPARE_TOLERANCES) as ComparatorId[];
  const gates: Gate[] = comparators.map((comparator) => {
    const mine = findings.filter((f) => f.comparator === comparator);
    return {
      comparator,
      status: mine.some((f) => f.severity === "fail")
        ? "fail"
        : mine.some((f) => f.severity === "limitation") ||
            comparator === "figma-real"
          ? "limitation"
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
    figmaRealEvidence: FIGMA_REAL_EVIDENCE,
    thisEmissionReimported: false,
    gates,
    // Ordenado por gravidade: falha primeiro, limitação, aviso.
    findings: [...findings].sort(
      (a, b) =>
        ({ fail: 0, limitation: 1, warning: 2 })[a.severity] -
        { fail: 0, limitation: 1, warning: 2 }[b.severity],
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
  gabarito: unknown,
  graph: unknown,
  figBytes?: Uint8Array,
  opts: CompareOptions = {},
): Promise<CompareReport> {
  const { findings, expected, obtained } = compareGraphs(gabarito, graph, opts);
  // Gate prova-txt: declarações parseadas do artefato emitido
  // contra gabarito/grafo — nunca regenerar a prova aqui.
  for (const achado of checkProva(opts.provaTxt, gabarito, graph))
    findings.push(
      finding(
        "prova-txt",
        achado.severity,
        null,
        achado.field,
        achado.expected,
        achado.obtained,
        achado.message,
        "emissor da prova.txt (declaração divergente do gabarito)",
      ),
    );
  if (figBytes) {
    try {
      const { inspectFigPaints, decodeFigNodes, decodeFigImageFormats } =
        await import("../emit/emit.js");
      const paints = await inspectFigPaints(figBytes);
      if (paints.error)
        findings.push(
          finding(
            "fig-decodificado",
            "fail",
            null,
            "fig.decode",
            ".fig decodificável pelo codec",
            paints.error,
            ".fig não relê: round-trip quebrado",
            "emissor .fig",
          ),
        );
      else {
        if (
          paints.literal > 0 &&
          paints.boundToVariable === 0 &&
          (obtained.theme?.counts.project ?? 0) > 0
        )
          findings.push(
            finding(
              "fig-decodificado",
              "limitation",
              null,
              "fig.paints",
              "paints ligados a variáveis do theme",
              `${paints.literal} paint(s) com cor literal, 0 ligados a variável`,
              "paleta catalogada, não ligada: trocar o modo não recolore o desenho",
              "emissor .fig: boundVariables nos paints",
            ),
          );
        // Texto invisível no modo: contraste texto × fundo do pai
        // resolvido por modo no .fig decodificado. É o flagra do
        // título branco no claro / preto no escuro — divergência
        // de erro, não limitação.
        for (const falha of paints.contrastFailures ?? [])
          findings.push(
            finding(
              "cor-token-theme",
              "fail",
              null,
              "contraste-texto-fundo",
              `texto legível no modo ${falha.mode} (contraste >= 1,5 contra o fundo do pai)`,
              `${falha.textColor}${falha.textVariable ? ` (variável ${falha.textVariable})` : " (literal)"} sobre ${falha.background}, contraste ${falha.ratio}`,
              `texto invisível no modo ${falha.mode}: "${redactSecrets(falha.text)}" (${redactSecrets(falha.nodeName)})`,
              "emissor .fig: casamento cor->token por papel/origem, nunca texto em token de fundo",
            ),
          );
        // Nó a nó estrutural: casado divergente reprova; não-casado
        // é limitação (gate só passa com tudo casado e igual).
        const figNodes = await decodeFigNodes(figBytes);
        const imageFormats = await decodeFigImageFormats(figBytes).catch(
          () => undefined,
        );
        const { nodeMap, findings: estruturais } = buildFigNodeMap(
          figNodes,
          graph,
          gabarito,
          imageFormats,
        );
        for (const achado of estruturais) {
          const f = finding(
            "fig-decodificado",
            achado.severity,
            null,
            achado.field,
            achado.expected,
            achado.obtained,
            achado.message,
            "emissor .fig: estrutura/nome/texto do nó",
          );
          f.nodeId = achado.nodeId;
          f.nodeName = achado.nodeName;
          findings.push(f);
        }
        if (opts.figNodeMap) {
          const divergentes = Object.entries(opts.figNodeMap.map).filter(
            ([guid, graphId]) => nodeMap.map[guid] !== graphId,
          );
          if (divergentes.length)
            findings.push(
              finding(
                "fig-decodificado",
                "fail",
                null,
                "fig.nodeMap",
                "fig-node-map.json batendo com o .fig relido",
                `${divergentes.length} guid(s) apontando pra outro nó (ex.: ${divergentes[0]?.[0]} -> ${divergentes[0]?.[1]})`,
                "fig-node-map.json desatualizado em relação ao .fig emitido",
                "reemitir (mapa nasce junto do .fig na mesma emissão)",
              ),
            );
        }
      }
    } catch (err) {
      findings.push(
        finding(
          "fig-decodificado",
          "limitation",
          null,
          "fig.decode",
          ".fig decodificável",
          String(err),
          "não foi possível decodificar o .fig nesta rodada",
          "codec .fig",
        ),
      );
    }
  }
  if (opts.screenshots?.length) {
    for (const pair of opts.screenshots)
      findings.push(...diffScreenshots(pair, opts, obtained).findings);
  } else {
    findings.push(
      finding(
        "screenshot",
        "limitation",
        null,
        "screenshot",
        "diff de screenshot por seção/breakpoint com render reproduzível",
        "nenhum render fornecido nesta rodada",
        "screenshot/diff visual não rodou: sem render reproduzível, geometria/texto/estilo são a prova — screenshot bonito com nó errado continuaria errado",
        "captura: fornecer renders site × export por seção/breakpoint",
      ),
    );
  }
  // Gate captura-limitacoes: mapa por nó do gabarito vira achado
  // nomeado (limitação), com truncamento declarado.
  {
    // O gabarito guarda o mapa em telas[].limitacoes; screens[]
    // espelha em inglês (limitations). Ler screens procurando
    // limitacoes dava pass indevido com 432 limitações nomeadas.
    // telas manda; screens só quando não há telas (sem contar o
    // espelho duas vezes).
    const temTelas =
      isObj(gabarito) && Array.isArray(gabarito.telas) && gabarito.telas.length > 0;
    const telas = isObj(gabarito)
      ? temTelas
        ? (gabarito.telas as unknown[])
        : Array.isArray(gabarito.screens)
          ? gabarito.screens
          : []
      : [];
    let total = 0; let truncadas = 0; const porTipo = new Map<string, number>();
    for (const tela of telas) {
      if (!isObj(tela)) continue;
      const lims = Array.isArray(tela.limitacoes)
        ? tela.limitacoes
        : Array.isArray(tela.limitations)
          ? tela.limitations
          : [];
      const totalTela =
        typeof tela.limitacoesTotal === "number"
          ? tela.limitacoesTotal
          : typeof tela.limitationsTotal === "number"
            ? tela.limitationsTotal
            : lims.length;
      total += totalTela;
      truncadas +=
        typeof tela.limitacoesTruncadas === "number"
          ? tela.limitacoesTruncadas
          : typeof tela.limitationsTruncadas === "number"
            ? tela.limitationsTruncadas
            : 0;
      for (const lim of lims) if (isObj(lim)) {
        const chave = `${String(lim.feature ?? "?")}:${String(lim.status ?? "?")}`;
        porTipo.set(chave, (porTipo.get(chave) ?? 0) + 1);
      }
    }
    if (total > 0)
      findings.push(finding("captura-limitacoes", "limitation", null, "capture.limitations",
        "captura sem aproximação por nó, ou aproximação nomeada",
        `${total} limitação(ões) por nó${truncadas ? ` (${truncadas} truncada(s) declarada(s))` : ""}: ${[...porTipo.entries()].map(([k, v]) => `${k}=${v}`).join(", ")}`,
        "mapa de limitação por nó da captura (detalhe em limitacoes[] por tela do gabarito)",
        "captura: feature aproximada/limitação nomeada por nó"));
  }
  findings.push(
    finding(
      "figma-real",
      "limitation",
      null,
      "figmaReal",
      "reimportação desta emissão no Figma real com artefato salvo",
      "não rodou nesta rodada",
      `${FIGMA_REAL_NOT_PROVED} — ${FIGMA_REAL_EVIDENCE.note} (${FIGMA_REAL_EVIDENCE.url})`,
      "abrir no Figma real / plugin e registrar",
    ),
  );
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
    ...report.gates.map(
      (g) =>
        `| ${g.comparator} | ${g.status} | ${g.findings} | ${g.tolerance} (${g.justification}) |`,
    ),
    "",
    "## Achados (acionáveis)",
    "",
  ];
  if (!report.findings.length) lines.push("Nenhum achado.");
  for (const f of report.findings) {
    lines.push(`### [${f.severity}] ${f.comparator} — ${f.message}`);
    lines.push(
      `- Nó: ${f.nodeId ?? "(geral)"}${f.nodeName ? ` (${f.nodeName})` : ""} · rota: ${f.route ?? "-"} · breakpoint: ${f.breakpoint ?? "-"} · seção: ${f.section ?? "-"} · estado: ${f.state ?? "-"}`,
    );
    lines.push(
      `- Campo: ${f.field} · esperado: ${f.expected} · obtido: ${f.obtained}${f.difference ? ` · diferença: ${f.difference}` : ""}`,
    );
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
      name: `--token-${i}`,
      valueLight: "#ffffff",
      valueDark: "#000000",
      origin: "project",
      uses: 3,
      originKnown: true,
    })),
  };
  const nodes = (): Obj[] => [
    {
      id: "frame:/@wide",
      name: "/ · wide",
      kind: "frame",
      route: "/",
      breakpoint: "wide",
      rect: { x: 0, y: 0, width: 1366, height: 1200 },
    },
    {
      id: "card-master",
      name: "ProductCard",
      kind: "component-master",
      route: "/",
      breakpoint: "wide",
      parentId: "frame:/@wide",
      rect: { x: 0, y: 0, width: 340, height: 200 },
      component: { name: "ProductCard", isMaster: true },
    },
    {
      id: "card-1",
      name: "ProductCard",
      kind: "instance",
      route: "/",
      breakpoint: "wide",
      parentId: "frame:/@wide",
      rect: { x: 40, y: 40, width: 320, height: 200 },
      token: "--token-0",
      style: { "background-color": "var(--token-0)", display: "flex" },
      component: { name: "ProductCard", masterId: "card-master" },
    },
    {
      id: "card-2",
      name: "ProductCard",
      kind: "instance",
      route: "/",
      breakpoint: "wide",
      parentId: "frame:/@wide",
      rect: { x: 400, y: 40, width: 340, height: 200 },
      token: "--token-0",
      style: { display: "flex" },
      component: { name: "ProductCard", masterId: "card-master" },
    },
    {
      id: "card-3",
      name: "ProductCard",
      kind: "instance",
      route: "/",
      breakpoint: "wide",
      parentId: "frame:/@wide",
      rect: { x: 780, y: 40, width: 360, height: 200 },
      token: "--token-0",
      style: { display: "flex" },
      component: { name: "ProductCard", masterId: "card-master" },
    },
    {
      id: "titulo",
      name: "Titulo",
      kind: "text",
      route: "/",
      breakpoint: "wide",
      parentId: "card-1",
      text: "Produto em destaque",
      rect: { x: 56, y: 56, width: 280, height: 28 },
      style: { "font-size": "20px", "font-weight": "700", color: "#111111" },
    },
    {
      id: "foto",
      name: "FotoProduto",
      kind: "img",
      route: "/",
      breakpoint: "wide",
      parentId: "card-1",
      rect: { x: 56, y: 100, width: 280, height: 120 },
      image: {
        hash: "sha256:aaa",
        width: 560,
        height: 240,
        src: "/assets/foto.png",
      },
    },
  ];
  return {
    gabarito: { provenance: "build-output", nodes: nodes(), theme },
    graph: { nodes: nodes(), theme: JSON.parse(JSON.stringify(theme)) as Obj },
  };
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function nodeOf(graph: Obj, id: string): Obj {
  const list = graph.nodes as Obj[];
  const found = list.find((x) => x.id === id);
  if (!found) throw new Error(`fixture sem nó ${id}`);
  return found;
}

export function mutations(): MutationFixture[] {
  const make = (
    id: string,
    description: string,
    nodeId: string | null,
    mutate: (graph: Obj) => void,
  ): MutationFixture => {
    const { gabarito, graph } = golden();
    mutate(graph);
    return { id, description, nodeId, gabarito, graph };
  };
  return [
    make(
      "card-esticado",
      "card 200px mais largo que o gabarito",
      "card-1",
      (g) => {
        (nodeOf(g, "card-1").rect as Obj).width = 520;
      },
    ),
    make("texto-trocado", "texto do título trocado", "titulo", (g) => {
      nodeOf(g, "titulo").text = "Produto esgotado";
    }),
    make("token-trocado", "token do card trocado", "card-1", (g) => {
      nodeOf(g, "card-1").token = "--destructive";
    }),
    make(
      "contagem-absurda-1269",
      "theme 1269/1269 sem origem nem uso",
      null,
      (g) => {
        g.theme = {
          claro: Object.fromEntries(
            Array.from({ length: 1269 }, (_, i) => [`--var-${i}`, "#ffffff"]),
          ),
          escuro: Object.fromEntries(
            Array.from({ length: 1269 }, (_, i) => [`--var-${i}`, "#000000"]),
          ),
        };
      },
    ),
    make("nome-generico", "componente chamado Li", "card-1", (g) => {
      (nodeOf(g, "card-1").component as Obj).name = "Li";
    }),
    make("imagem-trocada", "hash da imagem trocado", "foto", (g) => {
      (nodeOf(g, "foto").image as Obj).hash = "sha256:bbb";
    }),
    make("frame-vazando", "card vazando abaixo do frame", "card-3", (g) => {
      (nodeOf(g, "card-3").rect as Obj).y = 1150;
    }),
    make(
      "mestre-fixo",
      "mestre fixo em 480px com instâncias variando",
      "card-master",
      (g) => {
        const master = nodeOf(g, "card-master");
        (master.rect as Obj).width = 480;
        (master.component as Obj).fixedSize = true;
      },
    ),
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
// RGBA cru ou PNG (decoder próprio em core/png.ts); sem render,
// gate fica limitation declarada em compareAll. Par de
// determinismo (mesma tela capturada duas vezes) é rotulado como
// determinismo — não prova fidelidade ao export.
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
  const rotulo =
    pair.label ??
    (pair.expected.origin === "determinism" ||
    pair.obtained.origin === "determinism"
      ? "determinismo da captura (mesma tela, duas capturas — não é site × export)"
      : pair.expected.origin === "external" ||
          pair.obtained.origin === "external"
        ? "render externo declarado"
        : "site × export");
  const decodificar = (render: ScreenshotRender): ScreenshotRender => {
    if (render.pixels || !render.png) return render;
    const png = decodePng(render.png);
    return {
      ...render,
      width: png.width,
      height: png.height,
      pixels: png.pixels,
    };
  };
  let expected: ScreenshotRender;
  let obtained: ScreenshotRender;
  try {
    expected = decodificar(pair.expected);
    obtained = decodificar(pair.obtained);
  } catch (erro) {
    const baseErro = {
      route: pair.obtained.route,
      breakpoint: pair.obtained.breakpoint,
      section: pair.obtained.section ?? pair.expected.section ?? null,
      totalPixels: pair.expected.width * pair.expected.height,
    };
    return {
      ...baseErro,
      ok: false,
      diffPixels: 0,
      diffRatio: 1,
      regions: [],
      findings: [
        {
          comparator: "screenshot",
          severity: "limitation",
          nodeId: null,
          nodeName: null,
          route: baseErro.route,
          breakpoint: baseErro.breakpoint,
          section: baseErro.section,
          state: null,
          field: "screenshot.decode",
          expected: "PNG decodificável pelo decoder próprio",
          obtained: erro instanceof Error ? erro.message : String(erro),
          difference: null,
          message: `render de screenshot não decodificou (${rotulo}): diff não rodou`,
          whereToFix: "render PNG sem entrelaçamento, bit depth 8",
        },
      ],
    };
  }
  const channelTol = opts.screenshotChannelTolerance ?? 8;
  const maxRatio = opts.screenshotMaxDiffRatio ?? 0.001;
  const section = obtained.section ?? expected.section ?? null;
  const state =
    [obtained.theme, obtained.locale, obtained.state]
      .filter(Boolean)
      .join("/") || null;
  const findings: Finding[] = [];
  const base = {
    route: obtained.route,
    breakpoint: obtained.breakpoint,
    section,
    totalPixels: expected.width * expected.height,
  };
  const mk = (
    severity: Finding["severity"],
    field: string,
    exp: string,
    got: string,
    message: string,
    difference: string | null = null,
    nodeId: string | null = null,
    nodeName: string | null = null,
  ): Finding => ({
    comparator: "screenshot",
    severity,
    nodeId,
    nodeName,
    route: base.route,
    breakpoint: base.breakpoint,
    section,
    state,
    field,
    expected: exp,
    obtained: got,
    difference,
    message,
    whereToFix:
      "render/export desta seção neste breakpoint (nó ligado à região)",
  });

  if (
    expected.width !== obtained.width ||
    expected.height !== obtained.height
  ) {
    findings.push(
      mk(
        "fail",
        "screenshot.dimensions",
        `${expected.width}×${expected.height}px`,
        `${obtained.width}×${obtained.height}px`,
        `screenshot com dimensão divergente em ${base.route} @ ${base.breakpoint}${section ? ` · ${section}` : ""}`,
      ),
    );
    return {
      ...base,
      ok: false,
      diffPixels: 0,
      diffRatio: 1,
      regions: [],
      findings,
    };
  }
  const need = expected.width * expected.height * 4;
  if (
    !expected.pixels ||
    !obtained.pixels ||
    expected.pixels.length < need ||
    obtained.pixels.length < need
  ) {
    findings.push(
      mk(
        "fail",
        "screenshot.pixels",
        `${need} bytes RGBA`,
        `esperado ${expected.pixels?.length ?? 0} / obtido ${obtained.pixels?.length ?? 0} bytes`,
        "render truncado: diff de screenshot não é confiável",
      ),
    );
    return {
      ...base,
      ok: false,
      diffPixels: 0,
      diffRatio: 1,
      regions: [],
      findings,
    };
  }

  const { width, height } = expected;
  const pixelsEsperado = expected.pixels;
  const pixelsObtido = obtained.pixels;
  const cols = Math.ceil(width / SCREENSHOT_CELL_PX);
  const rows = Math.ceil(height / SCREENSHOT_CELL_PX);
  const cellDiff = new Uint32Array(cols * rows);
  let diffPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const diverged =
        Math.abs((pixelsEsperado[i] ?? 0) - (pixelsObtido[i] ?? 0)) >
          channelTol ||
        Math.abs((pixelsEsperado[i + 1] ?? 0) - (pixelsObtido[i + 1] ?? 0)) >
          channelTol ||
        Math.abs((pixelsEsperado[i + 2] ?? 0) - (pixelsObtido[i + 2] ?? 0)) >
          channelTol ||
        Math.abs((pixelsEsperado[i + 3] ?? 0) - (pixelsObtido[i + 3] ?? 0)) >
          channelTol;
      if (diverged) {
        diffPixels++;
        const cell =
          Math.floor(y / SCREENSHOT_CELL_PX) * cols +
          Math.floor(x / SCREENSHOT_CELL_PX);
        cellDiff[cell] = (cellDiff[cell] ?? 0) + 1;
      }
    }
  }
  const diffRatio = base.totalPixels ? diffPixels / base.totalPixels : 0;

  // Regiões: células divergentes vizinhas viram uma região só.
  const seen = new Uint8Array(cols * rows);
  const candidates =
    obtained.nodes ??
    expected.nodes ??
    (graph?.nodes ?? [])
      .filter(
        (node) =>
          node.rect &&
          node.route === base.route &&
          (node.breakpoint === base.breakpoint || node.breakpoint === null),
      )
      .map((node) => ({
        id: node.id,
        name: node.name,
        rect: node.rect as Rect,
      }));
  const regions: ScreenshotRegion[] = [];
  for (let start = 0; start < cellDiff.length; start++) {
    if (!cellDiff[start] || seen[start]) continue;
    const queue = [start];
    seen[start] = 1;
    let minX = Infinity,
      minY = Infinity,
      maxX = -1,
      maxY = -1,
      pixels = 0;
    while (queue.length) {
      const cell = queue.pop() as number;
      const cx = cell % cols,
        cy = Math.floor(cell / cols);
      pixels += cellDiff[cell] ?? 0;
      minX = Math.min(minX, cx);
      maxX = Math.max(maxX, cx);
      minY = Math.min(minY, cy);
      maxY = Math.max(maxY, cy);
      for (const next of [cell - 1, cell + 1, cell - cols, cell + cols]) {
        if (
          next < 0 ||
          next >= cellDiff.length ||
          seen[next] ||
          !cellDiff[next]
        )
          continue;
        if (Math.abs((next % cols) - cx) > 1) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    const rect: Rect = {
      x: minX * SCREENSHOT_CELL_PX,
      y: minY * SCREENSHOT_CELL_PX,
      width:
        Math.min(width, (maxX + 1) * SCREENSHOT_CELL_PX) -
        minX * SCREENSHOT_CELL_PX,
      height:
        Math.min(height, (maxY + 1) * SCREENSHOT_CELL_PX) -
        minY * SCREENSHOT_CELL_PX,
    };
    const linked = candidates
      .filter(
        (node) =>
          node.rect.x < rect.x + rect.width &&
          node.rect.x + node.rect.width > rect.x &&
          node.rect.y < rect.y + rect.height &&
          node.rect.y + node.rect.height > rect.y,
      )
      .sort(
        (a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height,
      )
      .slice(0, 5);
    regions.push({
      rect,
      diffPixels: pixels,
      nodeIds: linked.map((node) => node.id),
      nodeNames: linked.map((node) => node.name),
    });
  }
  regions.sort((a, b) => b.diffPixels - a.diffPixels);

  const pct = `${(diffRatio * 100).toFixed(3)}%`;
  if (diffRatio > maxRatio) {
    findings.push(
      mk(
        "fail",
        "screenshot.diffRatio",
        `≤ ${(maxRatio * 100).toFixed(3)}% dos pixels (canal ±${channelTol}/255)`,
        `${pct} (${diffPixels}/${base.totalPixels} pixels, ${regions.length} região(ões))`,
        `screenshot divergente (${rotulo}) em ${base.route} @ ${base.breakpoint}${section ? ` · seção ${section}` : ""}`,
        pct,
      ),
    );
    for (const region of regions.slice(0, 50))
      findings.push(
        mk(
          "fail",
          "screenshot.region",
          "região igual ao render do site",
          `região ${region.rect.x},${region.rect.y} ${region.rect.width}×${region.rect.height}px com ${region.diffPixels} pixels divergentes`,
          region.nodeIds.length
            ? `região divergente ligada a ${region.nodeNames.join(", ")} (${region.nodeIds.join(", ")})`
            : "região divergente sem nó conhecido: identidade/captura não ligou a região a um nó",
          `${region.diffPixels}px`,
          region.nodeIds[0] ?? null,
          region.nodeNames[0] ?? null,
        ),
      );
  } else if (diffPixels > 0) {
    findings.push(
      mk(
        "warning",
        "screenshot.diffRatio",
        `≤ ${(maxRatio * 100).toFixed(3)}% dos pixels`,
        `${pct} (${diffPixels} pixels em ${regions.length} região(ões))`,
        `screenshot dentro da tolerância declarada (${rotulo}) em ${base.route} @ ${base.breakpoint}`,
        pct,
      ),
    );
  }
  return {
    ...base,
    ok: diffRatio <= maxRatio,
    diffPixels,
    diffRatio,
    regions,
    findings,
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
  /** Pares semânticos visíveis casados (oculto fora, declarado à parte). */
  matchedNodes: number;
  unmatchedLeft: number;
  unmatchedRight: number;
  /** Telas/estados capturados de cada lado e quantas casaram. */
  screens: { left: number; right: number; matched: number };
  /** Contagens do conteúdo visível/semântico comparadas. */
  visibleCounts: {
    left: Record<string, number>;
    right: Record<string, number>;
  };
  /**
   * Oculto fora da equivalência visual, contado e declarado à
   * parte: total e por seção de cada stack. Conteúdo de aba/painel
   * tem que aparecer visível na tela do estado declarado dele —
   * oculto aqui é o que sobra escondido em cada tela capturada.
   */
  hiddenDeclared: {
    left: number;
    right: number;
    leftBySection: Record<string, number>;
    rightBySection: Record<string, number>;
    leftTexts: number;
    rightTexts: number;
    leftCanvas: number;
    rightCanvas: number;
  };
}

function normalizeBreakpoint(bp: string | null): string {
  if (!bp) return "-";
  const width = Number(bp.replace(/px$/, ""));
  if (Number.isFinite(width) && width > 0) {
    if (width <= 480) return "mobile";
    if (width <= 900) return "tablet";
    return "wide";
  }
  return bp.toLowerCase();
}

const UTILITY_CLASS =
  /^(?:-?(?:p[xytrbl]?|m[xytrbl]?|w|h|min-w|max-w|min-h|max-h|gap|space-[xy]|text-(?:xs|sm|base|lg|xl|\d)|bg|border(?:-\d|-[xytrbl](?:-\d)?)?|rounded|shadow|opacity|z|order|col|row|basis|flex-\d|grow|shrink|leading|tracking|font-(?:sans|serif|mono|thin|light|normal|medium|semibold|bold|extrabold)|items|justify|content|self|place|overflow|cursor|select|pointer-events|inset|top|right|bottom|left|translate|scale|rotate|transition|duration|ease|animate|sr-only|not-sr-only|container|mx-auto|my-auto|ml-auto|mr-auto|mt-auto|mb-auto|w-full|h-full|w-auto|h-auto|block|inline|inline-block|inline-flex|inline-grid|flex|grid|hidden|absolute|relative|fixed|sticky|static|visible|invisible|uppercase|lowercase|capitalize|normal-case|underline|no-underline|truncate|whitespace|break|object|aspect|list|align|float|clear|box|outline|ring|divide|stroke|fill)(?:-.*)?)$/;
const GENERATED_CLASS =
  /^(?:css|sc|emotion|jsx)-[a-z0-9]{5,}$|^_[a-z0-9]{6,}$/i;

/** Classes que identificam o nó (semânticas próprias). Utility do
 * Tailwind e classe gerada com hash mudam entre stacks sem mudar o
 * site — fora da identidade, mas a classe crua fica preservada no nó. */
const LIBRARY_CLASS =
  /^(?:lucide|recharts|monaco|xterm|radix)(?:-|$)|^(?:vs|vs-dark|hc-black|no-user-select|showUnused|showDeprecated)$/;

export function semanticClasses(classes: string[]): string[] {
  return [
    ...new Set(
      classes.filter(
        (c) =>
          !c.includes(":") &&
          !c.includes("[") &&
          !UTILITY_CLASS.test(c) &&
          !GENERATED_CLASS.test(c) &&
          !LIBRARY_CLASS.test(c),
      ),
    ),
  ].sort();
}

const IDENTITY_ATTRS = [
  "id",
  "role",
  "aria-label",
  "data-component",
  "data-testid",
  "data-slot",
  "data-painel",
  "data-section",
  "data-secao",
  "type",
  "href",
  "alt",
  "placeholder",
];

/** Atributos de identidade: data/aria/id/papel. Estado (aria-selected,
 * data-state), caminho DOM e limitação da captura não identificam. */
const LIBRARY_DATA_ATTR = new Set([
  "data-dom-id",
  "data-state",
  "data-orientation",
  "data-keybinding-context",
  "data-mode-id",
  "data-uri",
  "data-scroll-locked",
  "data-aria-hidden",
]);
const GENERATED_ID = /^(?:radix-|recharts)|_R_[a-z0-9]+_/i;

export function identityAttributes(node: GraphNode): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of IDENTITY_ATTRS)
    if (node.attributes[key]) out[key] = node.attributes[key] as string;
  // Id gerado por biblioteca (radix-_R_…-content-grafo) muda entre
  // stacks e rodadas: não é identidade. Id do site fica.
  if (out.id && GENERATED_ID.test(out.id)) delete out.id;
  for (const [key, value] of Object.entries(node.attributes))
    if (
      key.startsWith("data-") &&
      !(key in out) &&
      !key.startsWith("data-briefing") &&
      !key.startsWith("data-radix") &&
      !LIBRARY_DATA_ATTR.has(key)
    )
      out[key] = value;
  return out;
}

/** Papel reconhecido na captura (monaco/xterm/pdf/grafico/...). */
export function recognizerRole(node: GraphNode): string | null {
  return node.attributes["data-briefing-reconhecido"] ?? null;
}

const isCanvas = (node: GraphNode) =>
  node.tag === "canvas" || node.kind === "canvas";
const canvasRole = (node: GraphNode): string => {
  const attrs = identityAttributes(node);
  return (
    attrs.id ??
    attrs["data-testid"] ??
    attrs["data-component"] ??
    attrs["data-slot"] ??
    attrs["aria-label"] ??
    (semanticClasses(node.classes).join(".") || "canvas")
  );
};

function imageIdentity(node: GraphNode): string {
  if (node.image?.hash) return `hash:${node.image.hash}`;
  const base = node.image?.src?.split(/[?#]/)[0]?.split("/").pop() ?? "";
  // Asset com hash no nome (foto-a1b2c3d4.png) é o mesmo asset.
  return base.replace(/[-.][a-f0-9]{8,}(?=\.)/i, "");
}

const INTERACTIVE_TAGS = new Set([
  "a",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "summary",
  "details",
  "dialog",
]);
const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "tab",
  "menuitem",
  "checkbox",
  "radio",
  "textbox",
  "combobox",
  "switch",
  "slider",
]);

function nodeCategory(node: GraphNode): string {
  if (node.kind === "frame" || node.kind === "tela") return "frame";
  if (node.component?.isMaster || node.kind === "component-master")
    return "master";
  if (recognizerRole(node)) return "recognizer";
  if (isCanvas(node)) return "canvas";
  if (node.tag === "img" || node.kind === "img" || node.kind === "image")
    return "image";
  if (node.tag === "svg" || node.kind === "svg") return "svg";
  if (node.text && normText(node.text)) return "text";
  if (
    INTERACTIVE_TAGS.has(node.tag) ||
    INTERACTIVE_ROLES.has(node.attributes.role ?? "")
  )
    return "interactive";
  if (
    LANDMARK_TAGS.has(node.tag) ||
    LANDMARK_ROLES.has(node.attributes.role ?? "")
  )
    return "landmark";
  return "semantic";
}

/**
 * Identidade semântica do nó visível entre stacks, por tela/estado:
 * categoria + rota/variante + tag + classes semânticas + atributos
 * data/aria/id + seção + texto. Nó oculto não é front visível: a
 * chave marca "oculto" pra identidade, mas compareStacks tira o
 * oculto da equivalência visual e conta/declara à parte — conteúdo
 * de aba/painel entra visível na tela do estado declarado dele.
 * Canvas/recognizer casa por papel+seção+ordem (texto e caixa são
 * conferidos no par, não na chave: texto trocado vira achado de
 * texto, não nó ausente+extra). Wrapper genérico sem
 * classe/atributo/texto não tem identidade (null): é o wrapper que
 * muda entre frameworks. `canvasOrder` é a ordem entre os de mesma
 * seção/papel (compareStacks calcula).
 */
export function semanticKey(node: GraphNode, canvasOrder = 0): string | null {
  const where = `${node.route ?? "-"}@${normalizeBreakpoint(node.breakpoint)}`;
  const category = nodeCategory(node);
  const classes = semanticClasses(node.classes);
  const attrs = identityAttributes(node);
  // Instância de componente é front visível mesmo sem tag/classe/
  // texto próprios (fixture card-1): sem isso ela caía fora da
  // equivalência e geometria/token divergentes passavam batido.
  const meaningful =
    category !== "semantic" ||
    classes.length > 0 ||
    Object.keys(attrs).length > 0 ||
    node.component !== null;
  if (!meaningful) return null;
  const base: unknown[] = [
    category,
    where,
    node.hidden ? "oculto" : "visivel",
    node.tag || category,
    classes,
    attrs,
    node.section ?? "-",
    node.text ? normText(node.text) : "",
  ];
  if (category === "frame") return JSON.stringify(["frame", where]);
  // Nome de componente gerado por índice (componente-6 ×
  // componente-4) muda entre stacks conforme a descoberta: não é
  // identidade. Nome real (Card, CarrosselItem) fica na chave.
  const nomeComponente = (nome: string | undefined) =>
    nome && !/^componente-\d+$/.test(nome) ? nome : "";
  if (category === "master")
    return JSON.stringify([...base, nomeComponente(node.component?.name ?? node.name)]);
  if (category === "canvas" || category === "recognizer")
    return JSON.stringify([
      category,
      where,
      node.hidden ? "oculto" : "visivel",
      category === "canvas" ? canvasRole(node) : recognizerRole(node),
      node.section ?? "-",
      canvasOrder,
    ]);
  if (category === "image" || category === "svg")
    return JSON.stringify([...base, imageIdentity(node)]);
  if (node.component)
    return JSON.stringify([
      ...base,
      nomeComponente(node.component.name),
      node.component.variant ?? "",
    ]);
  return JSON.stringify(base);
}

/** Ordem de cada canvas/recognizer entre os de mesma rota/seção/papel. */
function canvasOrders(nodes: GraphNode[]): Map<string, number> {
  const counters = new Map<string, number>();
  const orders = new Map<string, number>();
  for (const node of [...nodes].sort((a, b) => a.order - b.order)) {
    const papel = recognizerRole(node);
    if (!papel && !isCanvas(node)) continue;
    const bucket = [
      node.route ?? "-",
      normalizeBreakpoint(node.breakpoint),
      node.section ?? "-",
      papel ?? canvasRole(node),
      node.hidden ? "oculto" : "visivel",
    ].join("|");
    const order = counters.get(bucket) ?? 0;
    counters.set(bucket, order + 1);
    orders.set(node.id, order);
  }
  return orders;
}

const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (!a.size && !b.size) return 1;
  const union = new Set([...a, ...b]).size;
  return union ? [...a].filter((x) => b.has(x)).length / union : 0;
};

/**
 * Similaridade pra desempatar duplicados e casar quem mudou só de
 * classe/atributo entre stacks: identidade (texto/imagem/componente/
 * papel) pesa mais, proximidade geométrica e ordem desempatam.
 * Não afrouxa tolerância: par casado ainda passa por compareNode
 * com a mesma geometria/estilo de sempre.
 */
function similarity(a: GraphNode, b: GraphNode): number {
  let score = 0;
  const textA = a.text ? normText(a.text) : "";
  const textB = b.text ? normText(b.text) : "";
  if (textA && textA === textB) score += 40;
  else if (textA && textB)
    score +=
      25 *
      jaccard(
        new Set(textA.toLowerCase().split(/\W+/).filter(Boolean)),
        new Set(textB.toLowerCase().split(/\W+/).filter(Boolean)),
      );
  if (a.image?.hash && a.image.hash === b.image?.hash) score += 40;
  else if (imageIdentity(a) && imageIdentity(a) === imageIdentity(b))
    score += 25;
  if (a.component && b.component) {
    if (a.component.name === b.component.name) score += 35;
    if ((a.component.variant ?? "") === (b.component.variant ?? "")) score += 5;
  }
  if (isCanvas(a) && isCanvas(b) && canvasRole(a) === canvasRole(b))
    score += 25;
  if (recognizerRole(a) && recognizerRole(a) === recognizerRole(b))
    score += 25;
  if (a.tag && a.tag === b.tag) score += 10;
  if (a.section && a.section === b.section) score += 15;
  else if (!a.section && !b.section) score += 5;
  score +=
    20 *
    jaccard(
      new Set(semanticClasses(a.classes)),
      new Set(semanticClasses(b.classes)),
    );
  const attrsA = identityAttributes(a),
    attrsB = identityAttributes(b);
  score +=
    20 *
    jaccard(
      new Set(Object.entries(attrsA).map(([k, v]) => `${k}=${v}`)),
      new Set(Object.entries(attrsB).map(([k, v]) => `${k}=${v}`)),
    );
  const styleKeys = new Set(
    [...Object.keys(a.style), ...Object.keys(b.style)].filter((k) =>
      (STYLE_SUBSET as string[]).includes(k),
    ),
  );
  if (styleKeys.size) {
    const iguais = [...styleKeys].filter(
      (k) =>
        a.style[k] !== undefined &&
        b.style[k] !== undefined &&
        normalizeStyleValue(k, a.style[k] as string) ===
          normalizeStyleValue(k, b.style[k] as string),
    ).length;
    score += 10 * (iguais / styleKeys.size);
  }
  if (a.rect && b.rect) {
    const dx = a.rect.x + a.rect.width / 2 - (b.rect.x + b.rect.width / 2);
    const dy = a.rect.y + a.rect.height / 2 - (b.rect.y + b.rect.height / 2);
    const sizeDiff =
      Math.abs(a.rect.width - b.rect.width) +
      Math.abs(a.rect.height - b.rect.height);
    score += Math.max(0, 20 - Math.hypot(dx, dy) / 25 - sizeDiff / 25);
  }
  score += Math.max(0, 5 - Math.abs(a.order - b.order) / 10);
  return score;
}

function strongSignal(a: GraphNode, b: GraphNode): boolean {
  const textA = a.text ? normText(a.text) : "";
  const textB = b.text ? normText(b.text) : "";
  if (
    textA &&
    textB &&
    (textA === textB ||
      jaccard(
        new Set(textA.toLowerCase().split(/\W+/).filter(Boolean)),
        new Set(textB.toLowerCase().split(/\W+/).filter(Boolean)),
      ) > 0)
  )
    return true;
  if (a.image?.hash && a.image.hash === b.image?.hash) return true;
  if (imageIdentity(a) && imageIdentity(a) === imageIdentity(b)) return true;
  if (a.component && b.component && a.component.name === b.component.name)
    return true;
  if (isCanvas(a) && isCanvas(b) && (a.section ?? "-") === (b.section ?? "-"))
    return true;
  if (recognizerRole(a) && recognizerRole(a) === recognizerRole(b))
    return true;
  // Ícone SVG sem classe do site (lucide × svg manual): mesma seção
  // é o sinal; geometria/ordem na similaridade escolhem o par e o
  // compareNode reprova se a caixa divergir.
  if (
    nodeCategory(a) === "svg" &&
    nodeCategory(b) === "svg" &&
    (a.section ?? "-") === (b.section ?? "-")
  )
    return true;
  const classesB = new Set(semanticClasses(b.classes));
  if (semanticClasses(a.classes).some((c) => classesB.has(c))) return true;
  const attrsB = identityAttributes(b);
  return Object.entries(identityAttributes(a)).some(
    ([k, v]) => attrsB[k] === v,
  );
}

export function compareStacks(
  leftInput: unknown,
  rightInput: unknown,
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
    severity: Finding["severity"],
    node: GraphNode | null,
    field: string,
    expected: string,
    obtained: string,
    message: string,
    whereToFix: string,
  ) =>
    findings.push(
      finding(
        "equivalencia-stacks",
        severity,
        node,
        field,
        expected,
        obtained,
        message,
        whereToFix,
      ),
    );

  const routesOf = (g: NormalizedGraph) =>
    new Set(g.nodes.map((x) => x.route).filter((r): r is string => r !== null));
  const bpsOf = (g: NormalizedGraph) =>
    new Set(g.nodes.map((x) => normalizeBreakpoint(x.breakpoint)));
  for (const route of routesOf(left))
    if (!routesOf(right).has(route))
      eq(
        "fail",
        null,
        "routes",
        `rota ${route} em ${leftLabel}`,
        `ausente em ${rightLabel}`,
        `rota ${route} existe em ${leftLabel} e não em ${rightLabel}: mesmo site, bundle não equivalente`,
        "descoberta de rotas/captura da stack divergente",
      );
  for (const bp of bpsOf(left))
    if (!bpsOf(right).has(bp))
      eq(
        "fail",
        null,
        "breakpoints",
        `breakpoint ${bp} em ${leftLabel}`,
        `ausente em ${rightLabel}`,
        `breakpoint ${bp} capturado em ${leftLabel} e não em ${rightLabel}`,
        "captura por breakpoint das duas stacks",
      );
  // Equivalência é por tela/estado: a mesma combinação
  // rota×variante (breakpoint·tema·idioma·estado) tem que existir
  // capturada nos dois lados — estado declarado só numa stack é
  // painel que a outra nunca mostrou visível.
  const screenKey = (s: NormalizedScreen) =>
    `${s.route}@${normalizeBreakpoint(s.breakpoint)}·${s.theme ?? "-"}·${s.locale ?? "-"}·${s.state ?? "-"}`;
  const leftScreens = new Map(left.screens.map((s) => [screenKey(s), s]));
  const rightScreens = new Map(right.screens.map((s) => [screenKey(s), s]));
  let matchedScreens = 0;
  for (const [chave, tela] of leftScreens) {
    if (rightScreens.has(chave)) matchedScreens++;
    else
      eq(
        "fail",
        null,
        "equivalencia.tela",
        `tela ${chave} em ${leftLabel}`,
        `ausente em ${rightLabel}`,
        `tela/estado ${chave}${tela.state ? ` (estado ${tela.state})` : ""} capturado em ${leftLabel} e não em ${rightLabel}: declare o mesmo capture.states nas duas stacks`,
        "briefingjs.json capture.states das duas stacks (seletores estáveis iguais)",
      );
  }
  for (const chave of rightScreens.keys())
    if (!leftScreens.has(chave))
      eq(
        "fail",
        null,
        "equivalencia.tela",
        `ausente em ${leftLabel}`,
        `tela ${chave} em ${rightLabel}`,
        `tela/estado ${chave} capturado em ${rightLabel} e não em ${leftLabel}: declare o mesmo capture.states nas duas stacks`,
        "briefingjs.json capture.states das duas stacks (seletores estáveis iguais)",
      );

  interface Entry {
    node: GraphNode;
    key: string;
  }
  // Equivalência sobre o conteúdo visível/semântico de cada
  // tela/estado: nó oculto não é front visível e sai do casamento;
  // ele é contado/declarado à parte (hiddenDeclared) e o conteúdo
  // dele tem que estar visível na tela do estado declarado.
  const entriesOf = (g: NormalizedGraph): Entry[] => {
    const orders = canvasOrders(g.nodes);
    const out: Entry[] = [];
    for (const node of g.nodes) {
      if (node.hidden) continue;
      // Master de componente é artefato da descoberta (nome e
      // quantidade mudam com painéis ocultos de cada stack), não
      // front visível: instâncias é que são comparadas.
      if (nodeCategory(node) === "master") continue;
      const key = semanticKey(node, orders.get(node.id) ?? 0);
      if (key) out.push({ node, key });
    }
    return out;
  };
  const hiddenOf = (g: NormalizedGraph) => {
    const bySection: Record<string, number> = {};
    let total = 0,
      texts = 0,
      canvas = 0;
    for (const node of g.nodes) {
      if (!node.hidden) continue;
      total++;
      if (node.text) texts++;
      if (isCanvas(node)) canvas++;
      const secao = node.section ?? "-";
      bySection[secao] = (bySection[secao] ?? 0) + 1;
    }
    return { total, texts, canvas, bySection };
  };
  const hiddenLeft = hiddenOf(left),
    hiddenRight = hiddenOf(right);
  if (
    hiddenLeft.total !== hiddenRight.total ||
    hiddenLeft.texts !== hiddenRight.texts ||
    hiddenLeft.canvas !== hiddenRight.canvas
  )
    eq(
      "limitation",
      null,
      "equivalencia.oculto-declarado",
      `oculto declarado em ${leftLabel}: ${hiddenLeft.total} nó(s), ${hiddenLeft.texts} texto(s), ${hiddenLeft.canvas} canvas`,
      `oculto declarado em ${rightLabel}: ${hiddenRight.total} nó(s), ${hiddenRight.texts} texto(s), ${hiddenRight.canvas} canvas`,
      "nó oculto fora da equivalência visual, contado e declarado à parte por seção no relatório; conteúdo de aba/painel precisa estar visível na tela do estado declarado dele (capture.states), senão é conteúdo que nenhuma tela mostrou",
      "capture.states das duas stacks pros painéis ocultos relevantes",
    );
  const leftEntries = entriesOf(left),
    rightEntries = entriesOf(right);
  let matched = 0,
    unmatchedLeft = 0,
    unmatchedRight = 0;
  const pairedLeft = new Set<string>(),
    pairedRight = new Set<string>();

  const pair = (a: Entry, b: Entry) => {
    matched++;
    pairedLeft.add(a.node.id);
    pairedRight.add(b.node.id);
    // Geometria/texto/estilo/token/imagem/variante do par semântico,
    // com a tolerância de sempre — similaridade só escolhe o par.
    // Canvas/recognizer casa por papel: caixa+texto conferem, tag/
    // estilo interno/hash do bitmap são da biblioteca/instante.
    const papel =
      (recognizerRole(a.node) !== null &&
        recognizerRole(a.node) === recognizerRole(b.node)) ||
      (isCanvas(a.node) && isCanvas(b.node));
    compareNode(a.node, b.node, tol, findings, left, right, {
      papelReconhecido: papel,
    });
    if (!papel && a.node.tag && b.node.tag && a.node.tag !== b.node.tag)
      eq(
        "fail",
        b.node,
        "equivalencia.tag",
        `<${a.node.tag}> em ${leftLabel}`,
        `<${b.node.tag}> em ${rightLabel}`,
        `tag divergente no nó equivalente ${b.node.name}: identidade mudou entre stacks`,
        "markup da stack divergente",
      );
    if (a.node.section && b.node.section && a.node.section !== b.node.section)
      eq(
        "fail",
        b.node,
        "equivalencia.secao",
        `seção ${a.node.section} em ${leftLabel}`,
        `seção ${b.node.section} em ${rightLabel}`,
        `nó equivalente mudou de seção entre stacks: ${b.node.name}`,
        "estrutura da stack divergente",
      );
  };

  // 1) Chave exata; duplicados desempatam por similaridade/proximidade
  //    (não pela ordem de varredura nem pelo caminho DOM).
  const groupByKey = (entries: Entry[]) => {
    const map = new Map<string, Entry[]>();
    for (const entry of entries) {
      const list = map.get(entry.key) ?? [];
      list.push(entry);
      map.set(entry.key, list);
    }
    return map;
  };
  const leftGroups = groupByKey(leftEntries);
  const rightGroups = groupByKey(rightEntries);
  for (const [key, aList] of leftGroups) {
    const bList = rightGroups.get(key) ?? [];
    const candidates = aList
      .flatMap((a) =>
        bList.map((b) => ({ a, b, score: similarity(a.node, b.node) })),
      )
      .sort(
        (x, y) =>
          y.score - x.score ||
          Math.abs(x.a.node.order - x.b.node.order) -
            Math.abs(y.a.node.order - y.b.node.order),
      );
    for (const { a, b } of candidates) {
      if (pairedLeft.has(a.node.id) || pairedRight.has(b.node.id)) continue;
      pair(a, b);
    }
  }

  // 2) Sobra: mudou só classe/atributo/nome de papel entre stacks.
  //    Casa por similaridade com sinal forte de identidade, mesma
  //    rota/breakpoint/categoria e mesma visibilidade — o resto é
  //    divergência de verdade e vira achado abaixo.
  const compatible = (a: GraphNode, b: GraphNode): boolean => {
    if ((a.route ?? "-") !== (b.route ?? "-")) return false;
    if (normalizeBreakpoint(a.breakpoint) !== normalizeBreakpoint(b.breakpoint))
      return false;
    const catA = nodeCategory(a),
      catB = nodeCategory(b);
    if (catA === catB) return true;
    const flexiveis = new Set(["text", "interactive", "semantic", "landmark"]);
    return flexiveis.has(catA) && flexiveis.has(catB);
  };
  const restLeft = leftEntries.filter((e) => !pairedLeft.has(e.node.id));
  const restRight = rightEntries.filter((e) => !pairedRight.has(e.node.id));
  // Índice por sinal forte: captura grande com sobra grande não vira
  // O(n²) — candidato só entra compartilhando texto/imagem/
  // componente/classe/atributo (ou seção, no canvas).
  const signalTokens = (node: GraphNode): string[] => {
    const tokens: string[] = [];
    const text = node.text ? normText(node.text).toLowerCase() : "";
    if (text) {
      tokens.push(`text:${text}`);
      for (const word of text.split(/\W+/).filter(Boolean))
        tokens.push(`word:${word}`);
    }
    if (node.image?.hash) tokens.push(`hash:${node.image.hash}`);
    if (imageIdentity(node)) tokens.push(`image:${imageIdentity(node)}`);
    if (node.component) tokens.push(`component:${node.component.name}`);
    if (isCanvas(node)) tokens.push(`canvas:${node.section ?? "-"}`);
    if (recognizerRole(node)) tokens.push(`recognizer:${recognizerRole(node)}`);
    if (nodeCategory(node) === "svg") tokens.push(`svg:${node.section ?? "-"}`);
    for (const c of semanticClasses(node.classes)) tokens.push(`class:${c}`);
    for (const [k, v] of Object.entries(identityAttributes(node)))
      tokens.push(`attr:${k}=${v}`);
    return tokens;
  };
  const rightBySignal = new Map<string, Entry[]>();
  for (const entry of restRight)
    for (const token of signalTokens(entry.node)) {
      const list = rightBySignal.get(token) ?? [];
      list.push(entry);
      rightBySignal.set(token, list);
    }
  const cross = restLeft
    .flatMap((a) => {
      const candidates = new Map<string, Entry>();
      for (const token of signalTokens(a.node))
        for (const b of rightBySignal.get(token) ?? [])
          candidates.set(b.node.id, b);
      return [...candidates.values()]
        .filter(
          (b) => compatible(a.node, b.node) && strongSignal(a.node, b.node),
        )
        .map((b) => ({ a, b, score: similarity(a.node, b.node) }));
    })
    .filter((c) => c.score >= 45)
    .sort(
      (x, y) =>
        y.score - x.score ||
        Math.abs(x.a.node.order - x.b.node.order) -
          Math.abs(y.a.node.order - y.b.node.order),
    );
  for (const { a, b } of cross) {
    if (pairedLeft.has(a.node.id) || pairedRight.has(b.node.id)) continue;
    pair(a, b);
  }

  for (const entry of leftEntries) {
    if (pairedLeft.has(entry.node.id)) continue;
    unmatchedLeft++;
    eq(
      "fail",
      entry.node,
      "equivalencia.ausente",
      `${entry.key} presente em ${leftLabel} (${entry.node.id})`,
      `ausente em ${rightLabel}`,
      `nó semântico de ${leftLabel} sem equivalente em ${rightLabel}: ${entry.node.name} (${entry.key}) — divergência entre stacks é bug`,
      "captura/emissão da stack que perdeu o nó",
    );
  }
  for (const entry of rightEntries) {
    if (pairedRight.has(entry.node.id)) continue;
    unmatchedRight++;
    eq(
      "fail",
      entry.node,
      "equivalencia.extra",
      `ausente em ${leftLabel}`,
      `${entry.key} presente em ${rightLabel} (${entry.node.id})`,
      `nó semântico extra em ${rightLabel} sem equivalente em ${leftLabel}: ${entry.node.name} (${entry.key}) — divergência entre stacks é bug`,
      "captura/emissão da stack que inventou o nó",
    );
  }

  // Contagem do visível/semântico (wrapper de framework e oculto
  // fora): nós semânticos casáveis, textos/imagens/SVGs/canvas
  // visíveis, componentes/instâncias. Oculto é declarado à parte,
  // nunca entra na conta como se fosse front.
  const visibleCountsOf = (g: NormalizedGraph, entries: Entry[]) => {
    const visiveis = g.nodes.filter((x) => !x.hidden);
    return {
      semanticNodes: entries.length,
      texts: visiveis.filter((x) => x.text).length,
      // Bitmap de gráfico/grafo reconhecido conta em recognizers,
      // não como imagem de conteúdo — senão o div do recharts
      // (tanstack) infla a conta contra o svg do html.
      images: visiveis.filter(
        (x) =>
          x.image &&
          x.tag !== "svg" &&
          x.tag !== "canvas" &&
          !recognizerRole(x),
      ).length,
      svgs: visiveis.filter((x) => x.tag === "svg" && !recognizerRole(x)).length,
      instances: visiveis.filter((x) => x.component && !x.component.isMaster)
        .length,
      canvas: visiveis.filter((x) => isCanvas(x)).length,
      recognizers: visiveis.filter((x) => recognizerRole(x)).length,
    } as Record<string, number>;
  };
  const visibleLeft = visibleCountsOf(left, leftEntries),
    visibleRight = visibleCountsOf(right, rightEntries);
  for (const key of Object.keys(visibleLeft)) {
    const a = visibleLeft[key] ?? 0,
      b = visibleRight[key] ?? 0;
    const ratio = Math.max(a, b) ? Math.abs(a - b) / Math.max(a, b) : 0;
    if (ratio > countTol)
      eq(
        "fail",
        null,
        `counts.${key}`,
        `${a} em ${leftLabel}`,
        `${b} em ${rightLabel}`,
        `contagem visível/semântica de ${key} divergente entre stacks (${leftLabel}=${a}, ${rightLabel}=${b}, ${(ratio * 100).toFixed(1)}% > tolerância declarada de ${(countTol * 100).toFixed(1)}%): bundle não equivalente`,
        "captura das duas stacks: conteúdo visível/semântico por tela/estado",
      );
  }

  // Theme: token de projeto tem que ser o mesmo; biblioteca a mais numa
  // stack é contaminação divergente, não "jeito do Tailwind".
  const projectTokens = (g: NormalizedGraph) =>
    new Map(
      (g.theme?.tokens ?? [])
        .filter((t) => t.origin === "project")
        .map((t) => [t.name, t]),
    );
  const leftTokens = projectTokens(left),
    rightTokens = projectTokens(right);
  for (const [name, token] of leftTokens) {
    const other = rightTokens.get(name);
    if (!other)
      eq(
        "fail",
        null,
        `theme.token.${name}`,
        `${name} em ${leftLabel}`,
        `ausente em ${rightLabel}`,
        `token de projeto ${name} só existe em ${leftLabel}`,
        "theme das duas stacks",
      );
    else if (
      normalizeTokenValue(token.valueLight) !==
        normalizeTokenValue(other.valueLight) ||
      normalizeTokenValue(token.valueDark) !==
        normalizeTokenValue(other.valueDark)
    )
      eq(
        "fail",
        null,
        `theme.token.${name}`,
        `${token.valueLight} / ${token.valueDark} (${leftLabel})`,
        `${other.valueLight} / ${other.valueDark} (${rightLabel})`,
        `valor do token ${name} divergente entre stacks`,
        "theme das duas stacks",
      );
  }
  for (const name of rightTokens.keys())
    if (!leftTokens.has(name))
      eq(
        "fail",
        null,
        `theme.token.${name}`,
        `ausente em ${leftLabel}`,
        `${name} em ${rightLabel}`,
        `token de projeto ${name} só existe em ${rightLabel}`,
        "theme das duas stacks",
      );
  const libLeft = left.theme?.counts.library ?? 0;
  const libRight = right.theme?.counts.library ?? 0;
  if (libLeft !== libRight)
    eq(
      "fail",
      null,
      "theme.library",
      `${libLeft} token(s) de biblioteca em ${leftLabel}`,
      `${libRight} token(s) de biblioteca em ${rightLabel}`,
      "contaminação de theme divergente entre stacks: bundle não equivalente",
      "coleta de theme: separar projeto/biblioteca antes de emitir",
    );

  if (opts.screenshots?.length) {
    for (const pair of opts.screenshots)
      findings.push(...diffScreenshots(pair, opts, right).findings);
  } else {
    findings.push(
      finding(
        "screenshot",
        "limitation",
        null,
        "screenshot",
        "diff de screenshot entre stacks por seção/breakpoint",
        "nenhum render fornecido nesta rodada",
        "equivalência visual entre stacks não provada por screenshot nesta rodada",
        "captura: renders das duas stacks por seção/breakpoint",
      ),
    );
  }
  findings.push(
    finding(
      "figma-real",
      "limitation",
      null,
      "figmaReal",
      "importação no Figma real com artefato salvo",
      "não rodou nesta rodada",
      FIGMA_REAL_NOT_PROVED,
      "abrir no Figma real / plugin e registrar",
    ),
  );

  const report = buildReport(findings, left, right);
  const failures = report.findings.filter((f) => f.severity === "fail").length;
  const gate = report.gates.find((g) => g.comparator === "equivalencia-stacks");
  if (gate && failures > 0) {
    gate.status = "fail";
    gate.findings = Math.max(gate.findings, failures);
  }
  return {
    ...report,
    leftLabel,
    rightLabel,
    matchedNodes: matched,
    unmatchedLeft,
    unmatchedRight,
    screens: {
      left: left.screens.length,
      right: right.screens.length,
      matched: matchedScreens,
    },
    visibleCounts: { left: visibleLeft, right: visibleRight },
    hiddenDeclared: {
      left: hiddenLeft.total,
      right: hiddenRight.total,
      leftBySection: hiddenLeft.bySection,
      rightBySection: hiddenRight.bySection,
      leftTexts: hiddenLeft.texts,
      rightTexts: hiddenRight.texts,
      leftCanvas: hiddenLeft.canvas,
      rightCanvas: hiddenRight.canvas,
    },
  };
}

export function renderStackEquivalenceMarkdown(
  report: StackEquivalenceReport,
): string {
  return [
    `# Equivalência entre stacks — ${report.leftLabel} × ${report.rightLabel}`,
    "",
    `Pares semânticos visíveis casados: ${report.matchedNodes} · sem equivalente em ${report.rightLabel}: ${report.unmatchedLeft} · sem equivalente em ${report.leftLabel}: ${report.unmatchedRight}`,
    `Telas/estados: ${report.screens.left} em ${report.leftLabel} × ${report.screens.right} em ${report.rightLabel} · casadas: ${report.screens.matched}`,
    `Visível/semântico ${report.leftLabel}: ${JSON.stringify(report.visibleCounts.left)} · ${report.rightLabel}: ${JSON.stringify(report.visibleCounts.right)}`,
    `Oculto declarado à parte (fora da equivalência visual): ${report.leftLabel} ${report.hiddenDeclared.left} nó(s)/${report.hiddenDeclared.leftTexts} texto(s)/${report.hiddenDeclared.leftCanvas} canvas por seção ${JSON.stringify(report.hiddenDeclared.leftBySection)} · ${report.rightLabel} ${report.hiddenDeclared.right} nó(s)/${report.hiddenDeclared.rightTexts} texto(s)/${report.hiddenDeclared.rightCanvas} canvas por seção ${JSON.stringify(report.hiddenDeclared.rightBySection)}`,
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
    id: string,
    description: string,
    nodeId: string | null,
    mutate: (graph: Obj) => void,
  ): MutationFixture => {
    const { gabarito, graph } = golden();
    mutate(graph);
    return { id, description, nodeId, gabarito, graph };
  };
  return [
    make(
      "texto-transbordando",
      "caixa do texto estoura o card",
      "titulo",
      (g) => {
        (nodeOf(g, "titulo").rect as Obj).width = 600;
      },
    ),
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
    make("secao-inflada", "frame com altura inflada", "frame:/@wide", (g) => {
      (nodeOf(g, "frame:/@wide").rect as Obj).height = 2400;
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

// ------------------------------------------------------------------
// Fig layout mutations: decoded-.fig defects the eye caught in
// real Figma (run overlap, pill wrap, carousel spill, truncated
// footer, empty frame, menu open in the base frame, collapsed
// stats, missing font). Each fixture plants one defect in an
// otherwise faithful decoded .fig; if it passes, the comparator
// failed. field=null means the fixture must pass with no failure.
// ------------------------------------------------------------------

export interface FigLayoutMutation {
  id: string;
  description: string;
  /** Finding field that must fire, or null for a faithful fixture. */
  field: string | null;
  nodeChanges: Obj[];
  /** mensagem.blobs (Blob{bytes}[]) for commandsBlob geometry. */
  blobs: Obj[];
  gabarito: unknown;
  graph: unknown;
  /** .fig zip image formats by hash hex, when the fixture has paints. */
  imageFormats?: Map<string, string>;
}

export interface FigLayoutMutationResult {
  id: string;
  caught: boolean;
  field: string | null;
  findings: FigStructuralFinding[];
}

/** Encode a path command stream as a Blob{bytes} (f32 LE points). */
function pathBlob(commands: [number, ...number[]][]): Obj {
  const bytes: number[] = [];
  const scratch = new DataView(new ArrayBuffer(4));
  for (const [command, ...coords] of commands) {
    bytes.push(command);
    for (const coord of coords) {
      scratch.setFloat32(0, coord, true);
      bytes.push(
        scratch.getUint8(0),
        scratch.getUint8(1),
        scratch.getUint8(2),
        scratch.getUint8(3),
      );
    }
  }
  return { bytes: Uint8Array.from(bytes) };
}

function figLayoutGolden(): { nodeChanges: Obj[]; blobs: Obj[]; gabarito: Obj } {
  const guid = (localID: number) => ({ sessionID: 1, localID });
  const node = (
    localID: number,
    type: string,
    name: string,
    parent: number,
    x: number,
    y: number,
    width: number,
    height: number,
    extra: Obj = {},
  ): Obj => ({
    guid: guid(localID),
    type,
    name,
    parentIndex: {
      guid: guid(parent),
      position: String(localID).padStart(4, "0"),
    },
    transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
    size: { x: width, y: height },
    visible: true,
    ...extra,
  });
  const text = (
    characters: string,
    fontSize: number,
    lineHeight: number,
    family = "Inter",
  ): Obj => ({
    textData: { characters },
    fontName: { family, style: "Regular", postscript: "" },
    fontSize,
    lineHeight: { value: lineHeight, units: "PIXELS" },
    letterSpacing: { value: 0, units: "PIXELS" },
  });
  const nodeChanges: Obj[] = [
    node(0, "DOCUMENT", "Document", 0, 0, 0, 0, 0),
    node(1, "CANVAS", "Page 1", 0, 0, 0, 0, 0),
    node(2, "FRAME", "/ · wide", 1, 0, 0, 1000, 800, {
      frameMaskDisabled: false,
      // Literal screen background: a themed variant carries its
      // theme in the file, never a page-variable binding.
      fillPaints: [
        {
          type: "SOLID",
          color: { r: 0.98, g: 0.98, b: 0.98, a: 1 },
          visible: true,
        },
      ],
      variableModeBySetMap: {
        entries: [
          {
            variableSetID: { guid: guid(100) },
            variableModeID: { sessionID: 2, localID: 1 },
          },
        ],
      },
    }),
    node(3, "FRAME", "body", 2, 0, 0, 1000, 800, {
      fillPaints: [
        {
          type: "SOLID",
          color: { r: 0.98, g: 0.98, b: 0.98, a: 1 },
          visible: true,
        },
      ],
    }),
    node(4, "TEXT", "h1", 3, 40, 40, 600, 48, {
      ...text("Title", 40, 48),
      fillPaints: [
        {
          type: "SOLID",
          color: { r: 0.09, g: 0.09, b: 0.1, a: 1 },
          visible: true,
          colorVar: {
            value: { alias: { guid: guid(102) } },
            dataType: "ALIAS",
            resolvedDataType: "COLOR",
          },
        },
      ],
    }),
    node(5, "TEXT", "p", 3, 40, 110, 600, 24, text("Subtitle text", 16, 24)),
    node(6, "TEXT", "button.pill", 3, 40, 160, 90, 24, text("Open", 14, 20)),
    node(7, "FRAME", "div.carousel", 3, 40, 220, 600, 200),
    node(8, "FRAME", "article.card", 7, 20, 10, 200, 180),
    node(9, "TEXT", "h3", 8, 20, 20, 160, 24, text("Card", 16, 24)),
    node(10, "FRAME", "nav.menu", 3, 700, 40, 200, 120, { visible: false }),
    node(11, "TEXT", "a", 10, 16, 16, 160, 24, {
      ...text("Menu item", 16, 24),
      visible: false,
    }),
    node(12, "FRAME", "div.stats", 3, 40, 460, 600, 80),
    node(13, "TEXT", "dd", 12, 16, 16, 120, 24, text("42 items", 16, 24)),
    node(14, "FRAME", "footer", 3, 40, 700, 920, 60),
    node(15, "TEXT", "p", 14, 16, 16, 300, 24, text("Footer text", 16, 24)),
    // Hero: terminal first in DOM, decorative circle second with
    // z-index:-1 — paint order (position) puts the circle behind.
    node(20, "FRAME", "div.hero", 3, 40, 590, 600, 100),
    node(21, "FRAME", "div.terminal", 20, 0, 40, 600, 40, {
      parentIndex: { guid: guid(20), position: "0022" },
    }),
    node(22, "FRAME", "div.decor", 20, 520, 0, 80, 80, {
      parentIndex: { guid: guid(20), position: "0021" },
    }),
    // Icon: svg frame with the path shipped as a VECTOR glyph
    // (real geometry in blobs[0], visible fill paint).
    node(23, "FRAME", "svg.icon", 3, 700, 590, 24, 24),
    node(24, "VECTOR", "path", 23, 0, 0, 24, 24, {
      fillGeometry: [{ windingRule: "NONZERO", commandsBlob: 0 }],
      fillPaints: [
        {
          type: "SOLID",
          color: { r: 0.09, g: 0.09, b: 0.1, a: 1 },
          visible: true,
        },
      ],
    }),
    node(100, "VARIABLE_SET", "Theme", 1, 0, 0, 0, 0, {
      variableSetModes: [
        { id: { sessionID: 2, localID: 1 }, name: "Claro" },
        { id: { sessionID: 2, localID: 2 }, name: "Escuro" },
      ],
    }),
    node(101, "VARIABLE", "page", 1, 0, 0, 0, 0, {
      variableDataValues: {
        entries: [
          {
            modeID: { sessionID: 2, localID: 1 },
            variableData: {
              value: { colorValue: { r: 0.98, g: 0.98, b: 0.98, a: 1 } },
            },
          },
          {
            modeID: { sessionID: 2, localID: 2 },
            variableData: {
              value: { colorValue: { r: 0.07, g: 0.07, b: 0.08, a: 1 } },
            },
          },
        ],
      },
    }),
    node(102, "VARIABLE", "text", 1, 0, 0, 0, 0, {
      variableDataValues: {
        entries: [
          {
            modeID: { sessionID: 2, localID: 1 },
            variableData: {
              value: { colorValue: { r: 0.09, g: 0.09, b: 0.1, a: 1 } },
            },
          },
          {
            modeID: { sessionID: 2, localID: 2 },
            variableData: {
              value: { colorValue: { r: 0.98, g: 0.98, b: 0.98, a: 1 } },
            },
          },
        ],
      },
    }),
  ];
  const leaf = (
    tag: string,
    classes: string[],
    texto: string | null,
    x: number,
    y: number,
    largura: number,
    altura: number,
    extra: Obj = {},
  ): Obj => ({
    id: `no:${tag}.${classes.join(".")}`,
    tag,
    classes,
    ...(texto ? { texto } : {}),
    retangulo: { x, y, largura, altura },
    filhos: [],
    ...extra,
  });
  const gabarito: Obj = {
    telas: [
      {
        rota: "/",
        tamanho: { nome: "wide", largura: 1000, altura: 600 },
        raiz: {
          id: "no:body",
          tag: "body",
          classes: [],
          retangulo: { x: 0, y: 0, largura: 1000, altura: 800 },
          filhos: [
            leaf("h1", [], "Title", 40, 40, 600, 48),
            leaf("p", [], "Subtitle text", 40, 110, 600, 24),
            leaf("button", ["pill"], "Open", 40, 160, 90, 24),
            leaf("div", ["carousel"], null, 40, 220, 600, 200, {
              filhos: [
                leaf("article", ["card"], null, 60, 230, 200, 180, {
                  filhos: [leaf("h3", [], "Card", 80, 250, 160, 24)],
                }),
              ],
            }),
            leaf("nav", ["menu"], null, 700, 40, 200, 120, {
              oculto: true,
              filhos: [leaf("a", [], "Menu item", 716, 56, 160, 24)],
            }),
            leaf("div", ["stats"], null, 40, 460, 600, 80, {
              filhos: [leaf("dd", [], "42 items", 56, 476, 120, 24)],
            }),
            leaf("footer", [], null, 40, 700, 920, 60, {
              filhos: [leaf("p", [], "Footer text", 56, 716, 300, 24)],
            }),
            leaf("div", ["hero"], null, 40, 590, 600, 100, {
              filhos: [
                leaf("div", ["terminal"], null, 40, 630, 600, 40, {
                  estilos: { position: "relative", "z-index": "auto" },
                }),
                leaf("div", ["decor"], null, 560, 590, 80, 80, {
                  estilos: { position: "absolute", "z-index": "-1" },
                }),
              ],
            }),
            leaf("svg", ["icon"], null, 700, 590, 24, 24, {
              filhos: [leaf("path", [], null, 700, 590, 24, 24)],
            }),
          ],
        },
      },
    ],
    componentes: [],
  };
  // blobs[0]: the icon glyph (triangle outline inside the 24 box).
  const blobs: Obj[] = [
    pathBlob([
      [1, 4, 20],
      [2, 12, 4],
      [2, 20, 20],
      [0],
    ]),
  ];
  return { nodeChanges, blobs, gabarito };
}

export function figLayoutMutations(): FigLayoutMutation[] {
  const make = (
    id: string,
    description: string,
    field: string | null,
    mutate: (nodeChanges: Obj[], gabarito: Obj, blobs: Obj[]) => void,
    imageFormats?: Map<string, string>,
  ): FigLayoutMutation => {
    const { nodeChanges, blobs, gabarito } = figLayoutGolden();
    mutate(nodeChanges, gabarito, blobs);
    return {
      id,
      description,
      field,
      nodeChanges,
      blobs,
      gabarito,
      graph: null,
      ...(imageFormats ? { imageFormats } : {}),
    };
  };
  const at = (nodes: Obj[], localID: number): Obj => {
    const found = nodes[localID];
    if (!found) throw new Error(`fig fixture without node ${localID}`);
    return found;
  };
  const byId = (nodes: Obj[], localID: number): Obj => {
    const found = nodes.find(
      (candidate) => (candidate.guid as Obj).localID === localID,
    );
    if (!found) throw new Error(`fig fixture without node ${localID}`);
    return found;
  };
  const gabaritoFilhos = (gabarito: Obj): Obj[] =>
    (((gabarito.telas as Obj[])[0] as Obj).raiz as Obj).filhos as Obj[];
  // Dark-screen fixtures carry the dark literal background
  // stack, so only the planted anchor defect is under test.
  const darkBackground = (nodes: Obj[]): void => {
    for (const localID of [2, 3]) {
      const paint = (at(nodes, localID).fillPaints as Obj[])[0] as Obj;
      paint.color = { r: 0.07, g: 0.07, b: 0.08, a: 1 };
    }
  };
  return [
    make("faithful-passes", "decoded .fig fiel ao gabarito", null, () => {}),
    make(
      "text-overflow-pill-wrap",
      "fonte maior que a caixa do pill: texto quebra em 2 linhas",
      "fig.textOverflow",
      (nodes) => {
        at(nodes, 6).fontSize = 48;
      },
    ),
    make(
      "text-overflow-collapsed-stats",
      "caixa de stats colapsada abaixo do lineHeight",
      "fig.textOverflow",
      (nodes) => {
        (at(nodes, 13).size as Obj).y = 8;
      },
    ),
    make(
      "merged-runs-title-overlap",
      "spans inline do título como TEXTs irmãos sobrepostos no gabarito",
      "fig.mergedRuns",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        const title = at(nodes, 4);
        title.type = "FRAME";
        (title.size as Obj).y = 96;
        delete title.textData;
        delete title.fontName;
        const span = (
          localID: number,
          y: number,
          width: number,
          height: number,
          characters: string,
        ): Obj => ({
          guid: guid(localID),
          type: "TEXT",
          name: "span",
          parentIndex: {
            guid: guid(4),
            position: String(localID).padStart(4, "0"),
          },
          transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: y },
          size: { x: width, y: height },
          visible: true,
          textData: { characters },
          fontName: { family: "Inter", style: "Regular", postscript: "" },
          fontSize: 40,
          lineHeight: { value: 48, units: "PIXELS" },
          letterSpacing: { value: 0, units: "PIXELS" },
        });
        nodes.push(
          span(16, 0, 500, 70, "Transformo ideias"),
          span(17, 40, 420, 48, "software util."),
        );
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        const raiz = tela.raiz as Obj;
        const filhos = raiz.filhos as Obj[];
        filhos[0] = {
          id: "no:h1",
          tag: "h1",
          classes: [],
          retangulo: { x: 40, y: 40, largura: 600, altura: 96 },
          filhos: [
            {
              id: "no:span-a",
              tag: "span",
              classes: [],
              texto: "Transformo ideias",
              retangulo: { x: 40, y: 40, largura: 500, altura: 70 },
              filhos: [],
            },
            {
              id: "no:span-b",
              tag: "span",
              classes: [],
              texto: "software util.",
              retangulo: { x: 40, y: 80, largura: 420, altura: 48 },
              filhos: [],
            },
          ],
        };
      },
    ),
    make(
      "clip-bounds-carousel-spill",
      "card vazando da borda do carrossel sem clipsContent",
      "fig.clipBounds",
      (nodes) => {
        (at(nodes, 8).transform as Obj).m02 = 520;
      },
    ),
    make(
      "clip-bounds-ancestor-clips-passes",
      "mesmo vazamento com clipsContent no carrossel recorta",
      null,
      (nodes, gabarito) => {
        (at(nodes, 8).transform as Obj).m02 = 520;
        at(nodes, 7).frameMaskDisabled = false;
        // Expected geometry follows the planted position so only
        // the clip question is under test.
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        const filhos = (tela.raiz as Obj).filhos as Obj[];
        const carousel = filhos[3] as Obj;
        const card = (carousel.filhos as Obj[])[0] as Obj;
        (card.retangulo as Obj).x = 560;
        const heading = (card.filhos as Obj[])[0] as Obj;
        (heading.retangulo as Obj).x = 580;
      },
    ),
    make(
      "footer-truncation",
      "rodapé abaixo do fundo do frame",
      "fig.footerTruncation",
      (nodes) => {
        (at(nodes, 14).transform as Obj).m12 = 770;
      },
    ),
    make(
      "empty-frame-hidden-layer",
      "camada de conteúdo escondida: frame sem texto visível",
      "fig.emptyFrame",
      (nodes) => {
        at(nodes, 3).visible = false;
      },
    ),
    make(
      "missing-font-jetbrains-mono",
      "JetBrains Mono shipped no .fig",
      "fig.missingFont",
      (nodes) => {
        (at(nodes, 5).fontName as Obj).family = "JetBrains Mono";
      },
    ),
    make(
      "missing-font-segoe-wpc",
      "Segoe WPC shipped no .fig",
      "fig.missingFont",
      (nodes) => {
        (at(nodes, 5).fontName as Obj).family = "Segoe WPC";
      },
    ),
    make(
      "missing-font-roboto-mono-semi-bold",
      "Roboto Mono Semi Bold shipped no .fig (estilo inexistente)",
      "fig.missingFont",
      (nodes) => {
        (at(nodes, 5).fontName as Obj).family = "Roboto Mono";
        (at(nodes, 5).fontName as Obj).style = "Semi Bold";
      },
    ),
    make(
      "theme-mode-flipped-light-frame",
      "frame claro com modo Escuro: fundo preto, título invisível",
      "fig.themeMode",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · wide·claro·pt-BR";
        const map = at(nodes, 2).variableModeBySetMap as Obj;
        const entry = (map.entries as Obj[])[0] as Obj;
        (entry.variableModeID as Obj).localID = 2;
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "wide·claro·pt-BR";
      },
    ),
    make(
      "theme-background-bound-light-frame",
      "frame claro com fundo ligado em page e modo Claro: tablet renderizou preto no Figma real",
      "fig.themeBackground",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · tablet·claro·pt-BR";
        const paint = (at(nodes, 2).fillPaints as Obj[])[0] as Obj;
        paint.colorVar = {
          value: { alias: { guid: { sessionID: 1, localID: 101 } } },
          dataType: "ALIAS",
          resolvedDataType: "COLOR",
        };
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "tablet·claro·pt-BR";
      },
    ),
    make(
      "theme-background-bound-root-light-frame",
      "root cobrindo o frame claro com fundo ligado em page: fundo preto sobre o frame literal",
      "fig.themeBackground",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · tablet·claro·pt-BR";
        const paint = (at(nodes, 3).fillPaints as Obj[])[0] as Obj;
        paint.colorVar = {
          value: { alias: { guid: { sessionID: 1, localID: 101 } } },
          dataType: "ALIAS",
          resolvedDataType: "COLOR",
        };
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "tablet·claro·pt-BR";
      },
    ),
    make(
      "theme-background-dark-literal-light-frame",
      "frame claro com fundo literal escuro",
      "fig.themeBackground",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · tablet·claro·pt-BR";
        const paint = (at(nodes, 2).fillPaints as Obj[])[0] as Obj;
        paint.color = { r: 0.07, g: 0.07, b: 0.08, a: 1 };
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "tablet·claro·pt-BR";
      },
    ),
    make(
      "theme-background-deep-cover-dark-light-frame",
      "camada profunda cobrindo o frame claro com fundo escuro: defeito migrou de frame no Figma real",
      "fig.themeBackground",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · wide·claro·pt-BR";
        nodes.push({
          guid: { sessionID: 1, localID: 50 },
          type: "RECTANGLE",
          name: "screen-background",
          parentIndex: {
            guid: { sessionID: 1, localID: 3 },
            position: "0050",
          },
          transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
          size: { x: 1000, y: 800 },
          visible: true,
          fillPaints: [
            {
              type: "SOLID",
              color: { r: 0.07, g: 0.07, b: 0.08, a: 1 },
              visible: true,
            },
          ],
        });
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "wide·claro·pt-BR";
      },
    ),
    make(
      "theme-background-dark-canvas-light-frame",
      "canvas escuro atrás do frame claro: vaza e apaga o título",
      "fig.themeBackground",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · wide·claro·pt-BR";
        at(nodes, 1).backgroundColor = { r: 0.07, g: 0.07, b: 0.08, a: 1 };
        at(nodes, 1).backgroundEnabled = true;
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "wide·claro·pt-BR";
      },
    ),
    make(
      "theme-background-cover-instance-bound-light-frame",
      "instância cobrindo o frame claro com fundo ligado em page",
      "fig.themeBackground",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · wide·claro·pt-BR";
        nodes.push({
          guid: { sessionID: 1, localID: 51 },
          type: "INSTANCE",
          name: "Inicio",
          parentIndex: {
            guid: { sessionID: 1, localID: 3 },
            position: "0051",
          },
          transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
          size: { x: 1000, y: 800 },
          visible: true,
          fillPaints: [
            {
              type: "SOLID",
              color: { r: 0.98, g: 0.98, b: 0.98, a: 1 },
              visible: true,
              colorVar: {
                value: { alias: { guid: { sessionID: 1, localID: 101 } } },
                dataType: "ALIAS",
                resolvedDataType: "COLOR",
              },
            },
          ],
        });
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "wide·claro·pt-BR";
      },
    ),
    make(
      "theme-anchor-missing-dark-frame",
      "frame escuro com modo só no frame/raiz: título sem âncora própria renderiza claro no Figma real",
      "fig.themeMode",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · wide·escuro·pt-BR";
        darkBackground(nodes);
        const map = at(nodes, 2).variableModeBySetMap as Obj;
        const entry = (map.entries as Obj[])[0] as Obj;
        (entry.variableModeID as Obj).localID = 2;
        // Root anchored, title not: inheritance alone is the defect.
        at(nodes, 3).variableModeBySetMap = {
          entries: [
            {
              variableSetID: { guid: { sessionID: 1, localID: 100 } },
              variableModeID: { sessionID: 2, localID: 2 },
            },
          ],
        };
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "wide·escuro·pt-BR";
      },
    ),
    make(
      "theme-anchor-flipped-dark-title",
      "título com âncora Claro dentro do frame escuro: preto sobre preto",
      "fig.themeContrast",
      (nodes, gabarito) => {
        at(nodes, 2).name = "/ · wide·escuro·pt-BR";
        darkBackground(nodes);
        const map = at(nodes, 2).variableModeBySetMap as Obj;
        const entry = (map.entries as Obj[])[0] as Obj;
        (entry.variableModeID as Obj).localID = 2;
        const anchor = (localID: number): Obj => ({
          entries: [
            {
              variableSetID: { guid: { sessionID: 1, localID: 100 } },
              variableModeID: { sessionID: 2, localID },
            },
          ],
        });
        at(nodes, 3).variableModeBySetMap = anchor(2);
        at(nodes, 4).variableModeBySetMap = anchor(1);
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        (tela.tamanho as Obj).nome = "wide·escuro·pt-BR";
      },
    ),
    make(
      "frame-leak-x-mobile-content",
      "conteúdo mais largo que o frame, cortado na borda direita",
      "fig.frameLeakX",
      (nodes, gabarito) => {
        (at(nodes, 12).size as Obj).x = 1100;
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        const filhos = (tela.raiz as Obj).filhos as Obj[];
        ((filhos[5] as Obj).retangulo as Obj).largura = 1100;
      },
    ),
    make(
      "visibility-menu-open-in-base-frame",
      "menu aberto no frame base (oculto no gabarito)",
      "fig.visibility",
      (nodes) => {
        at(nodes, 10).visible = true;
        at(nodes, 11).visible = true;
      },
    ),
    make(
      "visibility-hidden-layer",
      "título visível no gabarito escondido no .fig",
      "fig.visibility",
      (nodes) => {
        at(nodes, 4).visible = false;
      },
    ),
    make(
      "screen-visibility-hidden-frame",
      "frame de tela oculto (tablet claro com olho riscado no Figma)",
      "fig.screenVisibility",
      (nodes) => {
        at(nodes, 2).visible = false;
      },
    ),
    make(
      "screen-visibility-hidden-root",
      "raiz cobrindo o frame inteiro oculta",
      "fig.screenVisibility",
      (nodes) => {
        at(nodes, 3).visible = false;
      },
    ),
    make(
      "auto-width-multiline-title",
      "título de duas linhas com WIDTH_AND_HEIGHT desenrola e corta na borda",
      "fig.autoWidthMultiline",
      (nodes, gabarito) => {
        const title = at(nodes, 4);
        title.textAutoResize = "WIDTH_AND_HEIGHT";
        (title.size as Obj).x = 386;
        (title.size as Obj).y = 96;
        (title.textData as Obj).characters =
          "Frentes em paralelo, desde 2020.";
        const tela = (gabarito.telas as Obj[])[0] as Obj;
        const filhos = (tela.raiz as Obj).filhos as Obj[];
        ((filhos[0] as Obj).retangulo as Obj).largura = 386;
        ((filhos[0] as Obj).retangulo as Obj).altura = 96;
        (filhos[0] as Obj).texto = "Frentes em paralelo, desde 2020.";
      },
    ),
    make(
      "icon-glyph-frame-fallback",
      "path do svg como FRAME com stroke de borda: quadradinho vazio no Figma real",
      "fig.iconGlyph",
      (nodes) => {
        const glyph = byId(nodes, 24);
        glyph.type = "FRAME";
        delete glyph.fillGeometry;
        glyph.strokePaints = [
          {
            type: "SOLID",
            color: { r: 0.09, g: 0.09, b: 0.1, a: 1 },
            visible: true,
          },
        ];
      },
    ),
    make(
      "icon-glyph-empty-geometry",
      "VECTOR com commandsBlob vazio: glifo sem desenho",
      "fig.iconGlyph",
      (nodes, _gabarito, blobs) => {
        blobs[0] = { bytes: new Uint8Array(0) };
      },
    ),
    make(
      "icon-glyph-rectangle-fallback",
      "VECTOR com geometria retângulo da caixa inteira em vez do path",
      "fig.iconGlyph",
      (nodes, _gabarito, blobs) => {
        blobs[0] = pathBlob([
          [1, 0, 0],
          [2, 24, 0],
          [2, 24, 24],
          [2, 0, 24],
          [0],
        ]);
      },
    ),
    make(
      "icon-glyph-no-paint",
      "VECTOR com geometria real mas sem paint visível",
      "fig.iconGlyph",
      (nodes) => {
        byId(nodes, 24).fillPaints = [];
      },
    ),
    make(
      "icon-glyph-rect-shape-passes",
      "rect do svg com geometria retângulo é o glifo certo, não fallback",
      null,
      (nodes, gabarito, blobs) => {
        byId(nodes, 24).name = "rect";
        blobs[0] = pathBlob([
          [1, 0, 0],
          [2, 24, 0],
          [2, 24, 24],
          [2, 0, 24],
          [0],
        ]);
        const svg = gabaritoFilhos(gabarito).at(-1) as Obj;
        const shape = (svg.filhos as Obj[])[0] as Obj;
        shape.tag = "rect";
        shape.id = "no:rect";
      },
    ),
    make(
      "icon-glyph-hidden-shape-passes",
      "forma oculta do svg não precisa de glifo visível",
      null,
      (nodes, gabarito) => {
        const glyph = byId(nodes, 24);
        glyph.type = "FRAME";
        glyph.visible = false;
        delete glyph.fillGeometry;
        const svg = gabaritoFilhos(gabarito).at(-1) as Obj;
        ((svg.filhos as Obj[])[0] as Obj).oculto = true;
      },
    ),
    make(
      "icon-glyph-oversized",
      "VECTOR do ícone maior que o gabarito: fig.size reprova",
      "fig.size.width",
      (nodes) => {
        (byId(nodes, 24).size as Obj).x = 40;
      },
    ),
    make(
      "paint-order-negative-z-on-top",
      "círculo decorativo z-index:-1 com position depois do terminal: pinta por cima",
      "fig.paintOrder",
      (nodes) => {
        (byId(nodes, 22).parentIndex as Obj).position = "0023";
      },
    ),
    make(
      "paint-order-positive-z-behind",
      "decorativo z-index:2 com position antes do terminal: fica atrás devendo ficar por cima",
      "fig.paintOrder",
      (nodes, gabarito) => {
        const hero = gabaritoFilhos(gabarito).at(-2) as Obj;
        const decor = (hero.filhos as Obj[])[1] as Obj;
        (decor.estilos as Obj)["z-index"] = "2";
      },
    ),
    make(
      "icon-glyph-stroke-outline-only",
      "ícone stroke com outline em strokeGeometry e sem fillGeometry: botão de tema vazio",
      "fig.iconGlyph",
      (nodes) => {
        const glyph = byId(nodes, 24);
        glyph.strokeGeometry = glyph.fillGeometry;
        delete glyph.fillGeometry;
        glyph.strokePaints = glyph.fillPaints;
        glyph.fillPaints = [];
      },
    ),
    make(
      "pseudo-overlap-run-button",
      "::before centrado sobre o texto Rodar do botão",
      "fig.pseudoOverlap",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(60), type: "FRAME", name: "button.pg-acao",
            parentIndex: { guid: guid(3), position: "0060" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 75, y: 28 }, visible: true,
          },
          {
            guid: guid(61), type: "FRAME", name: "::before",
            parentIndex: { guid: guid(60), position: "0061" },
            transform: { m00: 1, m01: 0, m02: 34, m10: 0, m11: 1, m12: 8 },
            size: { x: 6, y: 11 }, visible: true,
            fillPaints: [{ type: "SOLID", color: { r: 0, g: 0.44, b: 0.95, a: 1 }, visible: true }],
          },
          {
            guid: guid(62), type: "TEXT", name: "span",
            parentIndex: { guid: guid(60), position: "0062" },
            transform: { m00: 1, m01: 0, m02: 12, m10: 0, m11: 1, m12: 6 },
            size: { x: 51, y: 16 }, visible: true,
            textData: { characters: "Rodar" },
            fontName: { family: "Inter", style: "Regular", postscript: "" },
            fontSize: 12,
            lineHeight: { value: 16, units: "PIXELS" },
            letterSpacing: { value: 0, units: "PIXELS" },
          },
        );
        gabaritoFilhos(gabarito).push({
          id: "no:button.pg-acao", tag: "button", classes: ["pg-acao"],
          texto: "Rodar",
          retangulo: { x: 40, y: 540, largura: 75, altura: 28 },
          filhos: [{
            id: "no:::before", tag: "::before", classes: [], texto: "▶",
            retangulo: { x: 74, y: 548, largura: 6, altura: 11 }, filhos: [],
          }],
        });
      },
    ),
    make(
      "pseudo-outside-frame",
      "bolinhas de painel oculto vazando pra fora do frame mobile",
      "fig.pseudoOutside",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(63), type: "FRAME", name: "::before",
          parentIndex: { guid: guid(3), position: "0063" },
          transform: { m00: 1, m01: 0, m02: -60, m10: 0, m11: 1, m12: 540 },
          size: { x: 44, y: 10 }, visible: true,
          fillPaints: [{ type: "SOLID", color: { r: 1, g: 0.4, b: 0.4, a: 1 }, visible: true }],
        });
        gabaritoFilhos(gabarito).push({
          id: "no:::before-fora", tag: "::before", classes: [],
          retangulo: { x: -60, y: 540, largura: 44, altura: 10 }, filhos: [],
        });
      },
    ),
    make(
      "scroll-clip-table-topics",
      "tabela mais larga que o wrap com clip: coluna Topics cortada no mobile",
      "fig.scrollClip",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(64), type: "FRAME", name: "div.tabela-wrap",
            parentIndex: { guid: guid(3), position: "0064" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 386, y: 200 }, visible: true, frameMaskDisabled: false,
          },
          {
            guid: guid(65), type: "FRAME", name: "table#tabela-repos",
            parentIndex: { guid: guid(64), position: "0065" },
            transform: { m00: 1, m01: 0, m02: 1, m10: 0, m11: 1, m12: 1 },
            size: { x: 594, y: 198 }, visible: true,
          },
        );
        gabaritoFilhos(gabarito).push({
          id: "no:div.tabela-wrap", tag: "div", classes: ["tabela-wrap"],
          estilos: { "overflow-x": "auto" },
          retangulo: { x: 40, y: 540, largura: 386, altura: 200 },
          filhos: [{
            id: "no:table", tag: "table", classes: [],
            atributos: { "data-dom-id": "tabela-repos" },
            retangulo: { x: 41, y: 541, largura: 594, altura: 198 }, filhos: [],
          }],
        });
      },
    ),
    make(
      "label-auto-width-contato-numero",
      "01 com letter-spacing em caixa HEIGHT: número cortado",
      "fig.labelAutoWidth",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(66), type: "TEXT", name: "span.contato-marca",
          parentIndex: { guid: guid(3), position: "0066" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 24, y: 14 }, visible: true,
          textData: { characters: "01" },
          fontName: { family: "Roboto Mono", style: "Regular", postscript: "" },
          fontSize: 9,
          lineHeight: { value: 14, units: "PIXELS" },
          letterSpacing: { value: 0.9, units: "PIXELS" },
          textAutoResize: "HEIGHT",
        });
        gabaritoFilhos(gabarito).push({
          id: "no:span.contato-marca", tag: "span", classes: ["contato-marca"],
          texto: "01",
          retangulo: { x: 40, y: 540, largura: 24, altura: 14 }, filhos: [],
        });
      },
    ),
    make(
      "chart-geometry-compressed-labels",
      "gráfico reconhecido só com rótulos ordenados comprimidos na caixa",
      "fig.chartGeometry",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(67), type: "FRAME", name: "svg#grafico-svg",
            parentIndex: { guid: guid(3), position: "0067" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 344, y: 215 }, visible: true, frameMaskDisabled: false,
          },
          {
            guid: guid(68), type: "TEXT", name: "span",
            parentIndex: { guid: guid(67), position: "0068" },
            transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
            size: { x: 344, y: 51 }, visible: true,
            textData: { characters: "1 2 2 3 6 8 C++ GDScript HTML Python Rust TypeScript" },
            fontName: { family: "Inter", style: "Regular", postscript: "" },
            fontSize: 16,
            lineHeight: { value: 24, units: "PIXELS" },
            letterSpacing: { value: 0, units: "PIXELS" },
          },
        );
        gabaritoFilhos(gabarito).push({
          id: "no:svg#grafico-svg", tag: "svg", classes: [],
          atributos: {
            "data-dom-id": "grafico-svg",
            "data-briefing-reconhecido": "grafico",
          },
          texto: "1 2 2 3 6 8 C++ GDScript HTML Python Rust TypeScript",
          retangulo: { x: 40, y: 540, largura: 344, altura: 215 }, filhos: [],
        });
      },
    ),
    make(
      "image-paint-raw-svg",
      "ícone de projeto com SVG cru como paint IMAGE: quadrado vazio",
      "fig.imagePaint",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(69), type: "FRAME", name: "img",
          parentIndex: { guid: guid(3), position: "0069" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 56, y: 56 }, visible: true,
          fillPaints: [{
            type: "IMAGE", visible: true,
            image: { hash: { 0: 0xab, 1: 0xcd }, name: "vectora" },
          }],
        });
        gabaritoFilhos(gabarito).push({
          id: "no:img", tag: "img", classes: [], texto: "Logo do Vectora",
          retangulo: { x: 40, y: 540, largura: 56, altura: 56 }, filhos: [],
        });
      },
      new Map([["abcd", "svg"]]),
    ),
    make(
      "scroll-clip-tabs-jogo",
      "linha de abas mais larga que o wrap com clip: aba Jogo cortada no mobile",
      "fig.scrollClip",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        const tab = (localID: number, x: number, width: number): Obj => ({
          guid: guid(localID), type: "FRAME", name: "button",
          parentIndex: { guid: guid(70), position: String(localID).padStart(4, "0") },
          transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: 5 },
          size: { x: width, y: 34 }, visible: true,
        });
        nodes.push(
          {
            guid: guid(70), type: "FRAME", name: "div.tabs",
            parentIndex: { guid: guid(3), position: "0070" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 386, y: 44 }, visible: true, frameMaskDisabled: false,
          },
          tab(71, 5, 70), tab(72, 77, 85), tab(73, 164, 63),
          tab(74, 229, 85), tab(75, 316, 48), tab(76, 366, 56),
        );
        gabaritoFilhos(gabarito).push({
          id: "no:div.tabs", tag: "div", classes: ["tabs"],
          estilos: { "overflow-x": "auto", padding: "4px" },
          retangulo: { x: 40, y: 540, largura: 386, altura: 44 },
          filhos: [70, 85, 63, 85, 48, 56].map((largura, i) => ({
            id: `no:button-aba-${i}`, tag: "button", classes: [],
            retangulo: {
              x: 45 + ([0, 72, 159, 224, 311, 361][i] ?? 0),
              y: 545, largura, altura: 34,
            },
            filhos: [],
          })),
        });
      },
    ),
    make(
      "frame-leak-carousel-arrow",
      "seta do carrossel 7px fora do frame: cortada na borda",
      "fig.frameLeakX",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(77), type: "FRAME", name: "button.carrossel-seta.esq",
          parentIndex: { guid: guid(3), position: "0077" },
          transform: { m00: 1, m01: 0, m02: -7, m10: 0, m11: 1, m12: 540 },
          size: { x: 48, y: 48 }, visible: true,
        });
        gabaritoFilhos(gabarito).push({
          id: "no:button.carrossel-seta.esq", tag: "button",
          classes: ["carrossel-seta", "esq"],
          estilos: { position: "absolute" },
          retangulo: { x: -7, y: 540, largura: 48, altura: 48 },
          filhos: [],
        });
      },
    ),
    make(
      "label-inset-contato-numero",
      "01 com letter-spacing colado na margem do pai",
      "fig.labelInset",
      (nodes, gabarito) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(78), type: "FRAME", name: "div.contato-item",
            parentIndex: { guid: guid(3), position: "0078" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 386, y: 60 }, visible: true,
          },
          {
            guid: guid(79), type: "TEXT", name: "span.contato-marca",
            parentIndex: { guid: guid(78), position: "0079" },
            transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 20 },
            size: { x: 24, y: 14 }, visible: true,
            textData: { characters: "01" },
            fontName: { family: "Roboto Mono", style: "Regular", postscript: "" },
            fontSize: 9,
            lineHeight: { value: 14, units: "PIXELS" },
            letterSpacing: { value: 0.9, units: "PIXELS" },
            textAutoResize: "WIDTH_AND_HEIGHT",
          },
        );
        gabaritoFilhos(gabarito).push({
          id: "no:div.contato-item", tag: "div", classes: ["contato-item"],
          retangulo: { x: 40, y: 540, largura: 386, altura: 60 },
          filhos: [{
            id: "no:span.contato-marca", tag: "span",
            classes: ["contato-marca"], texto: "01",
            estilos: { "letter-spacing": "0.9px" },
            retangulo: { x: 40, y: 560, largura: 24, altura: 14 },
            filhos: [],
          }],
        });
      },
    ),
  ];
}

export function runFigLayoutMutations(): FigLayoutMutationResult[] {
  return figLayoutMutations().map((fixture) => {
    const { findings } = buildFigNodeMap(
      figNodesOf({ nodeChanges: fixture.nodeChanges, blobs: fixture.blobs }),
      fixture.graph,
      fixture.gabarito,
      fixture.imageFormats,
    );
    const failures = findings.filter((finding) => finding.severity === "fail");
    return {
      id: fixture.id,
      caught: fixture.field
        ? failures.some((finding) => finding.field === fixture.field)
        : failures.length === 0,
      field: fixture.field,
      findings,
    };
  });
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
    if (typeof node.parentId === "string")
      node.parentId = rename(node.parentId);
    const comp = node.component as Obj | undefined;
    if (comp && typeof comp.masterId === "string")
      comp.masterId = rename(comp.masterId);
  }
  return graph;
}

function solidRender(
  width: number,
  height: number,
  paint?: (px: Uint8Array) => void,
): ScreenshotRender {
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 255;
    pixels[i + 1] = 255;
    pixels[i + 2] = 255;
    pixels[i + 3] = 255;
  }
  paint?.(pixels);
  return {
    route: "/",
    breakpoint: "wide",
    section: "projetos",
    width,
    height,
    pixels,
    nodes: [
      {
        id: "card-1",
        name: "ProductCard",
        rect: { x: 40, y: 40, width: 320, height: 200 },
      },
    ],
  };
}

export function equivalenceMutations(): EquivalenceMutation[] {
  const make = (
    id: string,
    description: string,
    expectOk: boolean,
    mutate: (right: Obj) => void,
    screenshots?: ScreenshotPair[],
  ): EquivalenceMutation => {
    const { graph } = golden();
    const right = goldenOtherStack();
    mutate(right);
    return {
      id,
      description,
      expectOk,
      left: graph,
      right,
      ...(screenshots ? { screenshots } : {}),
    };
  };
  const nodeRight = (g: Obj, id: string) => nodeOf(g, `tanstack:${id}`);
  return [
    make(
      "equivalente-passa",
      "mesmo site, ids diferentes: equivalente",
      true,
      () => {},
    ),
    make("texto-divergente-stacks", "texto só numa stack", false, (g) => {
      nodeRight(g, "titulo").text = "Produto esgotado";
    }),
    make(
      "geometria-divergente-stacks",
      "card mais largo na outra stack",
      false,
      (g) => {
        (nodeRight(g, "card-1").rect as Obj).width = 520;
      },
    ),
    make(
      "token-divergente-stacks",
      "token trocado na outra stack",
      false,
      (g) => {
        nodeRight(g, "card-1").token = "--destructive";
      },
    ),
    make("no-faltando-stacks", "título some na outra stack", false, (g) => {
      g.nodes = (g.nodes as Obj[]).filter((x) => x.id !== "tanstack:titulo");
    }),
    make(
      "theme-biblioteca-stacks",
      "biblioteca contamina uma stack",
      false,
      (g) => {
        const theme = g.theme as Obj;
        const tokens = theme.tokens as Obj[];
        for (let i = 0; i < 40; i++)
          tokens.push({
            name: `--tw-${i}`,
            valueLight: "#fff",
            valueDark: "#000",
            origin: "library",
            uses: 0,
            originKnown: true,
          });
      },
    ),
    make(
      "screenshot-regiao-divergente",
      "região do card muda no render",
      false,
      () => {},
      [
        {
          label: "projetos@wide",
          expected: solidRender(400, 300),
          obtained: solidRender(400, 300, (px) => {
            for (let y = 40; y < 240; y++)
              for (let x = 40; x < 360; x++) {
                const i = (y * 400 + x) * 4;
                px[i] = 0;
                px[i + 1] = 0;
                px[i + 2] = 0;
              }
          }),
        },
      ],
    ),
    make(
      "screenshot-igual-passa",
      "render igual dentro da tolerância",
      true,
      () => {},
      [
        {
          label: "projetos@wide",
          expected: solidRender(400, 300),
          obtained: solidRender(400, 300),
        },
      ],
    ),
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
