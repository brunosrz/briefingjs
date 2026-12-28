// Comparador com gabarito (issue #4): o gabarito é a captura do
// site BUILDADO de verdade (build normal do motor — vanilla ou
// Vite+TanStack+Nitro — servido e capturado), artefato separado,
// nunca o bundle validando a si mesmo. Comparamos gabarito × grafo
// emitido × .fig decodificado; divergência vira achado acionável
// (nó, rota, breakpoint, expected, obtido, onde corrigir).
// Tipos estruturais locais: contracts.ts nasce em paralelo.

import {
  FIGMA_REAL_EVIDENCE,
  type ScreenshotPair,
  type ScreenshotRegion,
  type ScreenshotRender,
} from "../core/contracts.js";
import { decodePng } from "../core/png.js";
import { redactSecrets } from "../core/security.js";
import { buildTheme, normalizeColor, type ThemeEntity } from "../core/theme.js";
import {
  buildFigNodeMap,
  type FigNodeMap,
  type FigStructuralFinding,
  figNodesOf,
} from "../emit/fig-nodes.js";
import type { IntentionalGeometryDelta } from "../vtypes/components-first.js";
import {
  type FigBlob,
  type GraphRawNode,
  isJsonObject,
  type JsonValue,
} from "../vtypes/index.js";
import { checkProof } from "./proof-check.js";

export type { FigNodeMap } from "../emit/fig-nodes.js";
export { checkProof, parseProof } from "./proof-check.js";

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
  /** Estado declared da tela (aba/painel/menu...), null = padrão. */
  state: string | null;
  /** Tema/idioma da tela capturada: identidade da variante. */
  theme: string | null;
  locale: string | null;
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
    /** Proveniência do nome (ex.: "landmark <header>"): landmark
     * com proveniência é identidade, não nome genérico. */
    nameProvenance: string | null;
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
  /** Procedência declared do reference (ex.: "build-output"). */
  provenance: string | null;
}

export type ComparatorId =
  | "geometria"
  | "text"
  | "estilo"
  | "color-token-theme"
  | "image-svg"
  | "component"
  | "contagens"
  | "screenshot"
  | "equivalencia-stacks"
  | "fig-decodificado"
  | "figma-real"
  | "proof-txt"
  | "captureMode-limitations";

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
  /** Tolerância declared do gate. */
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
   * declared — nunca passe disfarçado.
   */
  screenshots?: ScreenshotPair[];
  /** Diferença por canal RGBA ainda considerada igual (padrão 8/255). */
  screenshotChannelTolerance?: number;
  /** Fração máxima de pixels divergentes (padrão 0,1%). */
  screenshotMaxDiffRatio?: number;
  /** Equivalência entre stacks: razão máxima de count divergente (padrão 5%). */
  stackCountToleranceRatio?: number;
  /**
   * Conteúdo da proof.txt emitida (lido do artefato, nunca
   * regenerado): o gate proof-txt parseia as declarações e confere
   * contra gabarito/grafo. Ausente = limitação declared.
   */
  provaTxt?: string | null;
  /** fig-node-map.json lido do artefato, conferido contra o recálculo. */
  figNodeMap?: FigNodeMap | null;
  /** Abas com painel substituído pelo inicializado da tela de
   * estado, dado tipado da emissão/manifesto: texto/nome da aba
   * nomeada diverge da casca como limitação. Nunca regex sobre
   * texto livre de limitação. */
  substitutedPanels?: string[];
  /** Deltas geométricos intencionais da emissão/manifesto
   * (altura uniforme de variante empurrando a página): a
   * cascata estrutural confere contra reference+delta exato.
   * Sem o delta, ou com delta errado, reprova igual. */
  intentionalDeltas?: IntentionalGeometryDelta[];
}

const isObj = isJsonObject;
const s = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;
const n = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

function rectOf(v: unknown): Rect | null {
  if (!isObj(v)) return null;
  const width = n(v.width) ?? n(v.width) ?? n(v.w);
  const height = n(v.height) ?? n(v.height) ?? n(v.h);
  if (width === null || height === null) return null;
  return { x: n(v.x) ?? 0, y: n(v.y) ?? 0, width, height };
}

function styleOf(v: GraphRawNode): Record<string, string> {
  const raw = isObj(v.styles)
    ? v.styles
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

function tokenOf(
  v: GraphRawNode,
  style: Record<string, string>,
): string | null {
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

const payloadOf = (v: GraphRawNode): GraphRawNode =>
  isObj(v.payload) ? v.payload : {};

function classesOf(v: GraphRawNode): string[] {
  const payload = payloadOf(v);
  const bruto = v.classes ?? v.className ?? v.class ?? payload.classes;
  const lista = Array.isArray(bruto)
    ? bruto.filter((c): c is string => typeof c === "string")
    : typeof bruto === "string"
      ? bruto.split(/\s+/)
      : [];
  return [...new Set(lista.map((c) => c.trim()).filter(Boolean))];
}

function attributesOf(v: GraphRawNode): Record<string, string> {
  const payload = payloadOf(v);
  const out: Record<string, string> = {};
  for (const fonte of [
    payload.attributes,
    payload.attributes,
    v.attributes,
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

function tagOf(v: GraphRawNode): string {
  const tag = (s(v.tag) ?? "").toLowerCase();
  if (tag) return tag;
  const kind = (s(v.kind) ?? s(v.type) ?? "").toLowerCase();
  if (kind === "image") return "img";
  return /^[a-z][a-z0-9-]*$/.test(kind) &&
    ![
      "node",
      "text",
      "instance",
      "component-master",
      "frame",
      "screen",
    ].includes(kind)
    ? kind
    : "";
}

function hiddenOf(
  v: GraphRawNode,
  attributes: Record<string, string>,
  style: Record<string, string>,
  classes: string[] = [],
): boolean {
  const payload = payloadOf(v);
  return (
    v.hidden === true ||
    v.isHidden === true ||
    classes.includes("hidden") ||
    payload.hidden === true ||
    "hidden" in attributes ||
    // aria-hidden pintado continua front visível (decorativo); oculto
    // é display/visibility/hidden, clone declared ou fora da tela.
    "data-briefingjs-clone" in attributes ||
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
  v: GraphRawNode,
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

function imageOf(v: GraphRawNode): GraphNode["image"] {
  const img = isObj(v.image)
    ? v.image
    : isObj(v.image)
      ? v.image
      : isObj(v.asset)
        ? v.asset
        : null;
  const kind = s(v.kind) ?? s(v.type) ?? s(v.tag);
  // Entidade asset do grafo guarda o src no payload (índice do
  // image do nó, sem campo image próprio): sem ler daqui, o
  // comparador não tem como casar a entidade com o reference.
  const src = img
    ? (s(img.src) ?? s(img.path))
    : (s(v.src) ?? (kind === "asset" ? s(payloadOf(v).src) : null));
  if (
    !img &&
    kind !== "img" &&
    kind !== "image" &&
    kind !== "svg" &&
    kind !== "canvas" &&
    kind !== "asset"
  )
    return null;
  return {
    hash: img ? (s(img.hash) ?? s(img.sha256)) : s(v.hash),
    width: img ? (n(img.width) ?? n(img.width)) : null,
    height: img ? (n(img.height) ?? n(img.height)) : null,
    // Canvas capturado vira src "canvas:<caminho DOM>": caminho não
    // é identidade (muda entre frameworks) — quem casa canvas é
    // seção/papel/ordem no semanticKey. Hash/dimensão ficam. Na
    // entidade asset o src é o índice dentro do mesmo bundle, não
    // identidade entre stacks: fica, pra casar com o reference.
    src: kind !== "asset" && src?.startsWith("canvas:") ? null : src,
  };
}

function componentOf(v: GraphRawNode): GraphNode["component"] {
  const comp = isObj(v.component) ? v.component : null;
  const name = comp
    ? (s(comp.name) ?? s(comp.name))
    : (s(v.component) ?? s(v.componentName));
  if (!name && !comp) return null;
  return {
    name: name ?? s(v.name) ?? s(v.name) ?? "(sem name)",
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
      ? (s(comp.variant) ?? s(comp.variant))
      : (s(v.variant) ?? s(v.variant)),
    nameProvenance:
      (comp ? s(comp.nameProvenance) : null) ??
      s(v.nameProvenance) ??
      s(payloadOf(v).nameProvenance),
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
    theme: string | null;
    locale: string | null;
    section: string | null;
    hidden: boolean;
  }
  const walkTree = (
    v: GraphRawNode,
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
    const route = s(v.route) ?? s(v.route) ?? ctx.route;
    const breakpoint = s(v.breakpoint) ?? ctx.breakpoint;
    const payload = payloadOf(v);
    const state =
      s(v.state) ??
      s(v.state) ??
      s(payload.state) ??
      s(payload.state) ??
      ctx.state;
    push({
      id,
      name: s(v.name) ?? s(v.name) ?? s(v.tag) ?? s(v.kind) ?? id,
      kind: s(v.kind) ?? s(v.type) ?? s(v.tag) ?? "node",
      route,
      breakpoint,
      state,
      theme: ctx.theme,
      locale: ctx.locale,
      section,
      parentId: s(v.parentId) ?? parentId,
      tag,
      classes,
      attributes,
      hidden,
      order: nodes.length,
      text: s(v.text) ?? s(v.text) ?? s(v.characters),
      rect: rectOf(v.rect ?? v.rect ?? v.bounds ?? v),
      style,
      token: tokenOf(v, style),
      image: imageOf(v),
      component: componentOf(v),
    });
    const children = Array.isArray(v.children)
      ? v.children
      : Array.isArray(v.children)
        ? v.children
        : [];
    children.forEach((child, i) => {
      if (isObj(child))
        walkTree(
          child,
          id,
          {
            route,
            breakpoint,
            state,
            theme: ctx.theme,
            locale: ctx.locale,
            section,
            hidden,
          },
          `${id}/${i}`,
        );
    });
  };

  const screens: NormalizedScreen[] = [];
  const rawScreens = Array.isArray(root.captureScreens)
    ? root.captureScreens
    : root.screens;
  if (Array.isArray(rawScreens)) {
    for (const screen of rawScreens) {
      if (!isObj(screen) || !isObj(screen.root)) continue;
      const size = isObj(screen.size) ? screen.size : {};
      const route = s(screen.route) ?? "/";
      const breakpoint =
        s(size.name) ?? (n(size.width) ? `${n(size.width)}px` : null);
      const frameId = `frame:${route}@${breakpoint ?? "?"}`;
      const state = s(screen.state) ?? s(screen.state);
      screens.push({
        route,
        breakpoint,
        state: state,
        theme: s(screen.themeName) ?? s(screen.theme),
        locale: s(screen.language) ?? s(screen.locale),
      });
      push({
        id: frameId,
        name: `${route} · ${breakpoint ?? ""}`,
        kind: "frame",
        route,
        breakpoint,
        state: state,
        theme: s(screen.themeName) ?? s(screen.theme),
        locale: s(screen.language) ?? s(screen.locale),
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
          width: n(size.width) ?? 0,
          height:
            n(
              screen.root.rect && isObj(screen.root.rect)
                ? screen.root.rect.height
                : null,
            ) ??
            n(size.height) ??
            0,
        },
        style: {},
        token: null,
        image: null,
        component: null,
      });
      walkTree(
        screen.root,
        frameId,
        {
          route,
          breakpoint,
          state: state,
          theme: s(screen.themeName) ?? s(screen.theme),
          locale: s(screen.language) ?? s(screen.locale),
          section: null,
          hidden: false,
        },
        `${frameId}/root`,
      );
    }
    if (Array.isArray(root.components))
      for (const comp of root.components) {
        if (!isObj(comp)) continue;
        const id = s(comp.id) ?? `component:${s(comp.name) ?? nodes.length}`;
        const style = styleOf(comp);
        const attributes = attributesOf(comp);
        push({
          id,
          name: s(comp.name) ?? s(comp.name) ?? id,
          kind: "component-master",
          route: null,
          breakpoint: null,
          state: null,
          theme: null,
          locale: null,
          section: null,
          parentId: null,
          tag: tagOf(comp),
          classes: classesOf(comp),
          attributes,
          hidden: hiddenOf(comp, attributes, style, classesOf(comp)),
          order: nodes.length,
          text: null,
          rect: isObj(comp.model) ? rectOf(comp.model.rect) : null,
          style,
          token: tokenOf(comp, style),
          image: null,
          component: {
            name: s(comp.name) ?? s(comp.name) ?? id,
            masterId: null,
            isMaster: true,
            fixedSize: false,
            variant: s(comp.variant) ?? s(comp.variant),
            nameProvenance: s(comp.nameProvenance),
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
            state: s(root.state) ?? s(root.state),
            theme: null,
            locale: null,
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
      node.theme ??= pai.theme;
      node.locale ??= pai.locale;
      if (pai.hidden) node.hidden = true;
      pai = pai.parentId ? byId.get(pai.parentId) : undefined;
    }
  }

  // Instância emitida não carrega proveniência; herda do mestre
  // pelo masterId — sem isso o gate de nome genérico reprova
  // Header/Footer landmark legítimos (Bruno, 2026-12-28).
  const provenanceByMaster = new Map<string, string>();
  for (const node of nodes)
    if (node.component?.isMaster && node.component.nameProvenance)
      provenanceByMaster.set(node.id, node.component.nameProvenance);
  for (const node of nodes)
    if (
      node.component &&
      !node.component.nameProvenance &&
      node.component.masterId
    )
      node.component.nameProvenance =
        provenanceByMaster.get(node.component.masterId) ?? null;

  const counts: Record<string, number> = {
    nodes: nodes.length,
    components: nodes.filter((x) => x.component?.isMaster).length,
    instances: nodes.filter((x) => x.component && !x.component.isMaster).length,
    // images = nós <img> (presença no front), não bytes coletados:
    // webp sem conversor na máquina (CI sem ffmpeg) não pode
    // reprovar count — bytes/hash é gate próprio com limitação.
    images: nodes.filter((x) => x.tag === "img").length,
    svgs: nodes.filter((x) => x.kind === "svg" || x.tag === "svg").length,
    texts: nodes.filter((x) => x.text).length,
    hidden: nodes.filter((x) => x.hidden).length,
    canvas: nodes.filter((x) => x.tag === "canvas" || x.kind === "canvas")
      .length,
  };
  // Contagem declared não sobrescreve a calculada dos nós: era
  // assim que images=128 (canvas incluso, definição do grafo)
  // reprovava contra 96 calculado do gabarito, e um grafo que
  // declarasse o número certo passaria com os nós errados.
  // Declarado só preenche chave que os nós não calculam (ou
  // entrada sem nós, resumo declared).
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
  const color = normalizeColor(v);
  if (color) return color;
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

/** Núcleo síncrono: reference × grafo. compareAll soma o .fig. */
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
        "reference capturado do site buildado (artefato do motor servido)",
        expected.provenance,
        "reference sem proveniência de build real: comparar contra dev server/fetch não prova o artefato de produção",
        "captureMode do reference (rodar o build normal e servir a saída)",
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
          `nó do reference não foi emitido: ${exp.name} (${exp.id})`,
          "emissor/captureMode: identidade estável do nó",
        ),
      );
      continue;
    }
    compareNode(exp, got, tol, findings, expected, obtained);
  }
  // Token/asset são entidades-índice do grafo emitido: o reference
  // guarda token no theme e asset no image do nó, sem entidade
  // própria — casar por id flagrava cada uma como inventada (22
  // warnings falsos no lab html real). Casa pelo par real: token
  // pelo nome no theme do reference, asset pelo src das imagens
  // do reference (canvas pelo papel: o src "canvas:<caminho>" não
  // é identidade, quem prova é o nó canvas no reference). Sem par,
  // continua warning: token/asset inventado não passa calado.
  const expectedTokenNames = new Set(
    expected.theme?.tokens.map((token) => token.name) ?? [],
  );
  const expectedImageSrcs = new Set(
    expected.nodes
      .map((node) => node.image?.src)
      .filter((src): src is string => src !== null && src !== undefined),
  );
  const expectedHasCanvas = expected.nodes.some(
    (node) => node.tag === "canvas" || node.kind === "canvas",
  );
  const indexedInReference = (got: GraphNode): boolean => {
    if (got.kind === "token") return expectedTokenNames.has(got.name);
    if (got.kind !== "asset") return false;
    const src = got.image?.src;
    if (!src) return false;
    return (
      expectedImageSrcs.has(src) ||
      (src.startsWith("canvas:") && expectedHasCanvas)
    );
  };
  for (const got of obtained.nodes)
    if (
      !expected.byId.has(got.id) &&
      got.kind !== "frame" &&
      !indexedInReference(got)
    )
      findings.push(
        finding(
          "contagens",
          "warning",
          got,
          "existência",
          "ausente no reference",
          `nó ${got.id} emitido`,
          `nó emitido sem correspondente no reference: ${got.name} (${got.id})`,
          "emissor: nó inventado ou identidade instável",
        ),
      );

  compareTheme(expected, obtained, findings);
  compareComponents(obtained, tol, findings);
  compareCounts(expected, obtained, findings);
  compareSiblingOverlap(expected, obtained, tol, findings);
  return { findings, expected, obtained };
}

function isGenericComponentName(
  name: string,
  nameProvenance: string | null,
): boolean {
  if (!(GENERIC_COMPONENT_NAMES as readonly string[]).includes(name))
    return false;
  if (name === "Header" && nameProvenance === "landmark <header>") return false;
  if (name === "Footer" && nameProvenance === "landmark <footer>") return false;
  return true;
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
            "layout do emissor/captureMode deste nó",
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
        "captureMode: retângulo real do nó",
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
            "height do frame/contêiner no emissor",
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
            "width do contêiner no emissor",
          ),
        );
    }
  }

  // Texto.
  if (exp.text !== null || got.text !== null) {
    if (normText(exp.text ?? "") !== normText(got.text ?? ""))
      findings.push(
        finding(
          "text",
          "fail",
          got,
          "text",
          JSON.stringify(exp.text),
          JSON.stringify(got.text),
          `text trocado em ${got.name}`,
          "captureMode/emissor de text deste nó",
        ),
      );
  }

  // Item atual intencional por stack (menu Labs: HTML marca HTML,
  // TanStack marca TanStack): cor/fundo do indicador difere porque
  // o item atual é outro — equivalência declared com evidência,
  // não tolerância cega. Evidência exigida: exatamente um lado do
  // par com aria-current, exatamente um atual por tela/seção em
  // cada grafo, texts dos atuais diferentes entre os grafos e o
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
  if (
    expAtual !== gotAtual &&
    exp.text &&
    normText(exp.text) === normText(got.text ?? "")
  ) {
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
        `aria-current único por screen/seção: "${textoExp}" × "${textoGot}" ` +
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
            ? `${prop} do item atual divergente em ${got.name}: equivalência intencional declared — ${evidenciaAtual}`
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
        "color-token-theme",
        "fail",
        got,
        "token",
        exp.token ?? "(color literal)",
        got.token ?? "(color literal)",
        `token trocado em ${got.name}: expected ${exp.token}, obtido ${got.token}`,
        "vínculo paint↔variável deste nó",
      ),
    );

  // Imagem/SVG.
  if (!papel && (exp.image || got.image)) {
    if (exp.image?.hash && got.image?.hash && exp.image.hash !== got.image.hash)
      findings.push(
        finding(
          "image-svg",
          "fail",
          got,
          "image.hash",
          exp.image.hash,
          got.image.hash,
          `image trocada em ${got.name} (hash diverge)`,
          "asset servido pelo build × asset emitido",
        ),
      );
    else if (exp.image?.hash && !got.image?.hash)
      findings.push(
        finding(
          "image-svg",
          "limitation",
          got,
          "image.hash",
          exp.image.hash,
          "(sem hash)",
          `image sem hash emitido em ${got.name}: troca não é detectável`,
          "emissor: register hash do asset",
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
          "image-svg",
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
            "image-svg",
            "fail",
            got,
            `image.${dim}`,
            `${e}px`,
            `${g}px`,
            `dimensão de image divergente em ${got.name}`,
            "asset emitido (variant servida pelo build)",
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
        "component",
        "fail",
        got,
        "component.variant",
        exp.component?.variant ?? "(sem variant)",
        got.component?.variant ?? "(sem variant)",
        `variant trocada em ${got.name}`,
        "variant do component na fonte/emissão",
      ),
    );

  // Componente: nome genérico reprova mesmo se o resto bate.
  // Landmark com proveniência exata é identidade (header.topo é
  // o Header do site), não nome genérico; sem ela, reprova.
  const compName = got.component?.name;
  if (
    compName &&
    isGenericComponentName(compName, got.component?.nameProvenance ?? null)
  )
    findings.push(
      finding(
        "component",
        "fail",
        got,
        "component.name",
        "name semântico do component no código",
        compName,
        `component com name genérico "${compName}" em ${got.id}: name de tag/classe repetida não é component`,
        "identidade de component na fonte (build)",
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
          "color-token-theme",
          "fail",
          null,
          "theme.sanity",
          "count batendo com declareds/dedupe/uso e origin separada",
          `${theme.counts.light} claras / ${theme.counts.dark} escuras (project=${theme.counts.project}, library=${theme.counts.library}, untokenized=${theme.counts.untokenized})`,
          problem,
          "coleta de theme: separar project/library/sem-token na fonte",
        ),
      );
  if (expected.theme && obtained.theme) {
    for (const field of ["project", "library", "light", "dark"] as const)
      if (expected.theme.counts[field] !== obtained.theme.counts[field])
        findings.push(
          finding(
            "color-token-theme",
            "fail",
            null,
            `theme.counts.${field}`,
            String(expected.theme.counts[field]),
            String(obtained.theme.counts[field]),
            `count de theme divergente em ${field}`,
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
            "color-token-theme",
            "fail",
            null,
            `theme.token.${token.name}`,
            `${exp.valueLight} / ${exp.valueDark}`,
            `${token.valueLight} / ${token.valueDark}`,
            `value do token ${token.name} trocado`,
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
          "component",
          "fail",
          node,
          "component.masterId",
          `mestre ${node.component.masterId} presente`,
          "mestre ausente",
          `instância ${node.name} aponta pra mestre inexistente`,
          "emissão de components",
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
    const varia = (sorted[sorted.length - 1] ?? 0) - (sorted[0] ?? 0) > tol * 4;
    if (
      varia &&
      (master.component?.fixedSize ||
        Math.abs(master.rect.width - median) > Math.max(tol * 4, median * 0.1))
    )
      findings.push(
        finding(
          "component",
          "fail",
          master,
          "component.masterSize",
          `mestre na mediana das instâncias (~${Math.round(median)}px, instâncias ${Math.round(sorted[0] ?? 0)}–${Math.round(sorted[sorted.length - 1] ?? 0)}px)`,
          `mestre fixo em ${master.rect.width}px`,
          `mestre ${master.name} em size fixo fingindo sistema: instância estica o conteúdo`,
          "emissão do símbolo: width pela mediana das instâncias reais",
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
          "identidade de nó na captureMode/build",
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
          `count de ${key} não bate com o reference (${e} expected, ${g} obtido)`,
          "captureMode/emissão: dedupe declared ou divergência explicada",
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
      const a = sorted[i] as (typeof sorted)[number];
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j] as (typeof sorted)[number];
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
            `${a.name} e ${b.name} sem sobreposição no reference`,
            `${b.name} sobrepõe ${a.name} no emitido`,
            `sobreposição indevida entre irmãos: ${a.name} × ${b.name}`,
            "layout do emissor (posição dos irmãos)",
          ),
        );
      }
    }
  }
}

/** Tolerância declared por gate, com justificativa (issue #4 §5). */
export const COMPARE_TOLERANCES: Record<
  ComparatorId,
  { tolerance: string; justification: string }
> = {
  geometria: {
    tolerance:
      "±2px por field; contenção sem vazamento novo; sem sobreposição nova entre irmãos",
    justification:
      "2px cobre arredondamento de layout/fonte; card esticado e frame vazando são dezenas de px",
  },
  text: {
    tolerance:
      "igual após normalizar espaços; fonte/size/peso/entrelinha no gate estilo",
    justification:
      "text é conteúdo do site: trocar palavra não é tolerância, é divergência",
  },
  estilo: {
    tolerance:
      "igual após normalizar color/unidade/shorthand, no subconjunto que a emissão promete; propriedade prometida ausente reprova",
    justification:
      "não fingimos comparar o que não emitimos; o que prometemos tem que bater",
  },
  "color-token-theme": {
    tolerance:
      "token e value por mode iguais; count bate com declareds/dedupe/uso e origin separada",
    justification:
      "1269/1269 não falha por teto mágico: falha por não bater com fonte, dedupe e uso",
  },
  "image-svg": {
    tolerance: "hash e src iguais; dimensões ±2px",
    justification: "asset trocado muda o desenho mesmo com a caixa igual",
  },
  component: {
    tolerance:
      "name semântico, variant igual; mestre na mediana das instâncias",
    justification:
      "name de tag/classe repetida não é component; mestre fixo estica instância",
  },
  contagens: {
    tolerance:
      "igual ao reference (components/imagens/SVGs/texts), dedupe declared, id único",
    justification:
      "count é comparada com fonte/captureMode, nunca com número mágico",
  },
  screenshot: {
    tolerance:
      "canal RGBA ±8/255; até 0,1% dos pixels divergentes por seção/breakpoint",
    justification:
      "antialiasing/compressão mexem canal; região divergente de verdade passa disso e aponta o nó",
  },
  "equivalencia-stacks": {
    tolerance:
      "conteúdo visível/semântico por screen/state igual (text/image/token de project); geometria de nó semântico ±2px e estilo no subconjunto prometido, sem afrouxar; contagens visíveis/semânticas dentro de 5%; hidden fora da equivalência visual e declared à part; canvas/recognizer casado por papel+caixa+text",
    justification:
      "mesmo site em outra stack tem que gerar bundle equivalente: divergência é bug do briefingjs; painel hidden só entra quando o state declared o mostra visível nas duas stacks",
  },
  "fig-decodificado": {
    tolerance:
      "nó a nó estrutural (frame/símbolo/children/name/text/size ±2px, posição ±2px); delta geométrico intencional declarado tipado (altura uniforme de variante) confere a cascata contra reference+delta exato, fora dela reference puro; layout renderizado: text estimado (métrica conservadora por caractere) cabendo nas linhas capturadas, runs inline fundidos num TEXT, sem vazamento substancial sem clip, rodapé dentro do frame, frame com conteúdo visível, visibilidade igual ao reference, sem fonte ausente (JetBrains Mono/Segoe WPC); casado divergente reprova, não-casado é limitação; paint literal com theme vira limitação",
    justification:
      "round-trip com casamento estrutural prova consistência interna, não importação fiel; os checks de layout pegam o que o olho viu no Figma real (run sobreposto, pill quebrando, carrossel vazando, rodapé cortado, frame vazio, menu aberto, fonte ausente) sem provar a reimportação",
  },
  "proof-txt": {
    tolerance:
      "declarações parseadas (contagens, variáveis, @screen/@component/@instance, content) iguais ao reference/grafo; prova ausente é limitação",
    justification:
      "prova é declaração auditável: conferir o text emitido, nunca regenerar pra comparar consigo mesmo",
  },
  "captureMode-limitations": {
    tolerance:
      "toda limitação por nó da captureMode conta e é nomeada; truncamento declared com total",
    justification:
      "pseudo/shadow/iframe/canvas/clip/mask/filter/blend aproximados não somem em silêncio",
  },
  "figma-real": {
    tolerance:
      "só prova com importação real declared e artefato salvo; evidência histórica do lab html (2026-12-26) não reimporta esta emissão",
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
  reference: unknown,
  graph: unknown,
  figBytes?: Uint8Array,
  opts: CompareOptions = {},
): Promise<CompareReport> {
  const { findings, expected, obtained } = compareGraphs(
    reference,
    graph,
    opts,
  );
  // Gate proof-txt: declarações parseadas do artefato emitido
  // contra gabarito/grafo — nunca regenerar a prova aqui.
  for (const achado of checkProof(opts.provaTxt, reference, graph))
    findings.push(
      finding(
        "proof-txt",
        achado.severity,
        null,
        achado.field,
        achado.expected,
        achado.obtained,
        achado.message,
        "emissor da proof.txt (declaração divergente do reference)",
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
              `${paints.literal} paint(s) com color literal, 0 ligados a variável`,
              "paleta catalogada, não ligada: trocar o mode não recolore o desenho",
              "emissor .fig: boundVariables nos paints",
            ),
          );
        // Texto invisível no mode: contraste texto × fundo do pai
        // resolvido por mode no .fig decodificado. É o flagra do
        // título branco no claro / preto no escuro — divergência
        // de erro, não limitação.
        for (const falha of paints.contrastFailures ?? [])
          findings.push(
            finding(
              "color-token-theme",
              "fail",
              null,
              "contraste-text-background",
              `text legível no mode ${falha.mode} (contraste >= 1,5 contra o background do pai)`,
              `${falha.textColor}${falha.textVariable ? ` (variável ${falha.textVariable})` : " (literal)"} sobre ${falha.background}, contraste ${falha.ratio}`,
              `text invisível no mode ${falha.mode}: "${redactSecrets(falha.text)}" (${redactSecrets(falha.nodeName)})`,
              "emissor .fig: casamento color->token por papel/origin, nunca text em token de background",
            ),
          );
        // Nó a nó estrutural: casado divergente reprova; não-casado
        // é limitação (gate só passa com tudo casado e igual).
        const figNodes = await decodeFigNodes(figBytes);
        const imageFormats = await decodeFigImageFormats(figBytes).catch(
          () => undefined,
        );
        const substitutedPanels = opts.substitutedPanels ?? [];
        const { nodeMap, findings: estruturais } = buildFigNodeMap(
          figNodes,
          graph,
          reference,
          imageFormats,
          {
            substitutedPanels,
            intentionalDeltas: opts.intentionalDeltas ?? [],
          },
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
            "emissor .fig: estrutura/name/text do nó",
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
        "screenshot/diff visual não rodou: sem render reproduzível, geometria/text/estilo são a prova — screenshot bonito com nó errado continuaria errado",
        "captureMode: fornecer renders site × export por seção/breakpoint",
      ),
    );
  }
  // Gate captura-limitacoes: mapa por nó do gabarito vira achado
  // nomeado (limitação), com truncamento declared.
  {
    // O gabarito guarda o mapa em telas[].limitacoes; screens[]
    // espelha em inglês (limitations). Ler screens procurando
    // limitacoes dava pass indevido com 432 limitações nomeadas.
    // telas manda; screens só quando não há telas (sem contar o
    // espelho duas vezes).
    const captureScreens: JsonValue[] =
      isObj(reference) && Array.isArray(reference.captureScreens)
        ? reference.captureScreens
        : [];
    const screens: JsonValue[] = captureScreens.length
      ? captureScreens
      : isObj(reference) && Array.isArray(reference.screens)
        ? reference.screens
        : [];
    let total = 0;
    let truncadas = 0;
    const porTipo = new Map<string, number>();
    for (const screen of screens) {
      if (!isObj(screen)) continue;
      const lims = Array.isArray(screen.limitations)
        ? screen.limitations
        : Array.isArray(screen.limitations)
          ? screen.limitations
          : [];
      const totalTela =
        typeof screen.limitationsTotal === "number"
          ? screen.limitationsTotal
          : typeof screen.limitationsTotal === "number"
            ? screen.limitationsTotal
            : lims.length;
      total += totalTela;
      truncadas +=
        typeof screen.limitationsTruncated === "number"
          ? screen.limitationsTruncated
          : typeof screen.limitationsTruncadas === "number"
            ? screen.limitationsTruncadas
            : 0;
      for (const lim of lims)
        if (isObj(lim)) {
          const chave = `${String(lim.feature ?? "?")}:${String(lim.status ?? "?")}`;
          porTipo.set(chave, (porTipo.get(chave) ?? 0) + 1);
        }
    }
    if (total > 0)
      findings.push(
        finding(
          "captureMode-limitations",
          "limitation",
          null,
          "capture.limitations",
          "captureMode sem aproximação por nó, ou aproximação nomeada",
          `${total} limitação(ões) por nó${truncadas ? ` (${truncadas} truncada(s) declared(s))` : ""}: ${[...porTipo.entries()].map(([k, v]) => `${k}=${v}`).join(", ")}`,
          "mapa de limitação por nó da captureMode (detalhe em limitations[] por screen do reference)",
          "captureMode: feature aproximada/limitação nomeada por nó",
        ),
      );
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
      "abrir no Figma real / plugin e register",
    ),
  );
  return buildReport(findings, expected, obtained);
}

export function renderCompareMarkdown(report: CompareReport): string {
  const lines = [
    "# Comparação com reference — briefingjs",
    "",
    `Gerado em ${report.generatedAt} · nós expecteds ${report.summary.nodesExpected} · obtidos ${report.summary.nodesObtained} · falhas ${report.summary.failures} · limitações ${report.summary.limitations}`,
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
      `- Nó: ${f.nodeId ?? "(geral)"}${f.nodeName ? ` (${f.nodeName})` : ""} · route: ${f.route ?? "-"} · breakpoint: ${f.breakpoint ?? "-"} · seção: ${f.section ?? "-"} · state: ${f.state ?? "-"}`,
    );
    lines.push(
      `- Campo: ${f.field} · expected: ${f.expected} · obtido: ${f.obtained}${f.difference ? ` · diferença: ${f.difference}` : ""}`,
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
    if (isGenericComponentName(name, node.component?.nameProvenance ?? null))
      errors.push(`name generico: ${node.id}`);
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
  reference: unknown;
  graph: unknown;
}

function golden(): { reference: GraphRawNode; graph: GraphRawNode } {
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
  const nodes = (): GraphRawNode[] => [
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
      id: "title",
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
    reference: { provenance: "build-output", nodes: nodes(), theme },
    graph: {
      nodes: nodes(),
      theme: JSON.parse(JSON.stringify(theme)) as GraphRawNode,
    },
  };
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function nodeOf(graph: GraphRawNode, id: string): GraphRawNode {
  const list = graph.nodes as GraphRawNode[];
  const found = list.find((x) => x.id === id);
  if (!found) throw new Error(`fixture sem nó ${id}`);
  return found;
}

export function mutations(): MutationFixture[] {
  const make = (
    id: string,
    description: string,
    nodeId: string | null,
    mutate: (graph: GraphRawNode) => void,
  ): MutationFixture => {
    const { reference, graph } = golden();
    mutate(graph);
    return { id, description, nodeId, reference, graph };
  };
  return [
    make(
      "card-esticado",
      "card 200px mais largo que o reference",
      "card-1",
      (g) => {
        (nodeOf(g, "card-1").rect as GraphRawNode).width = 520;
      },
    ),
    make("text-trocado", "text do título trocado", "title", (g) => {
      nodeOf(g, "title").text = "Produto esgotado";
    }),
    make("token-trocado", "token do card trocado", "card-1", (g) => {
      nodeOf(g, "card-1").token = "--destructive";
    }),
    make(
      "count-absurda-1269",
      "theme 1269/1269 sem origin nem uso",
      null,
      (g) => {
        g.theme = {
          light: Object.fromEntries(
            Array.from({ length: 1269 }, (_, i) => [`--var-${i}`, "#ffffff"]),
          ),
          dark: Object.fromEntries(
            Array.from({ length: 1269 }, (_, i) => [`--var-${i}`, "#000000"]),
          ),
        };
      },
    ),
    make("name-generico", "component chamado Li", "card-1", (g) => {
      (nodeOf(g, "card-1").component as GraphRawNode).name = "Li";
    }),
    make("image-trocada", "hash da image trocado", "foto", (g) => {
      (nodeOf(g, "foto").image as GraphRawNode).hash = "sha256:bbb";
    }),
    make("frame-vazando", "card vazando abaixo do frame", "card-3", (g) => {
      (nodeOf(g, "card-3").rect as GraphRawNode).y = 1150;
    }),
    make(
      "mestre-fixo",
      "mestre fixo em 480px com instâncias variando",
      "card-master",
      (g) => {
        const master = nodeOf(g, "card-master");
        (master.rect as GraphRawNode).width = 480;
        (master.component as GraphRawNode).fixedSize = true;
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
    const report = await compareAll(fixture.reference, fixture.graph);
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
// gate fica limitation declared em compareAll. Par de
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
  const label =
    pair.label ??
    (pair.expected.origin === "determinism" ||
    pair.obtained.origin === "determinism"
      ? "determinismo da captureMode (mesma screen, duas capturas — não é site × export)"
      : pair.expected.origin === "external" ||
          pair.obtained.origin === "external"
        ? "render externo declared"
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
          message: `render de screenshot não decodificou (${label}): diff não rodou`,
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
        `expected ${expected.pixels?.length ?? 0} / obtido ${obtained.pixels?.length ?? 0} bytes`,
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
        `screenshot divergente (${label}) em ${base.route} @ ${base.breakpoint}${section ? ` · seção ${section}` : ""}`,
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
            : "região divergente sem nó conhecido: identidade/captureMode não ligou a região a um nó",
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
        `screenshot dentro da tolerância declared (${label}) em ${base.route} @ ${base.breakpoint}`,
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
  /** Pares semânticos visíveis casados (oculto fora, declared à parte). */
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
   * Oculto fora da equivalência visual, contado e declared à
   * parte: total e por seção de cada stack. Conteúdo de aba/painel
   * tem que aparecer visível na tela do estado declared dele —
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
      !key.startsWith("data-briefingjs") &&
      !key.startsWith("data-radix") &&
      !LIBRARY_DATA_ATTR.has(key)
    )
      out[key] = value;
  return out;
}

/** Papel reconhecido na captura (monaco/xterm/pdf/grafico/...). */
export function recognizerRole(node: GraphNode): string | null {
  return node.attributes["data-briefingjs-reconhecido"] ?? null;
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
  if (node.kind === "frame" || node.kind === "screen") return "frame";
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
 * de aba/painel entra visível na tela do estado declared dele.
 * Canvas/recognizer casa por papel+seção+ordem (texto e caixa são
 * conferidos no par, não na chave: texto trocado vira achado de
 * texto, não nó ausente+extra). Wrapper genérico sem
 * classe/atributo/texto não tem identidade (null): é o wrapper que
 * muda entre frameworks. `canvasOrder` é a ordem entre os de mesma
 * seção/papel (compareStacks calcula).
 */
export function semanticKey(node: GraphNode, canvasOrder = 0): string | null {
  // Variante inteira na identidade: sem tema/idioma/estado, o nó
  // da tela playground-grafo casava com o da playground-editor da
  // outra stack e o y abaixo do painel virava divergência falsa.
  const where =
    `${node.route ?? "-"}@${normalizeBreakpoint(node.breakpoint)}` +
    `·${node.theme ?? "-"}·${node.locale ?? "-"}·${node.state ?? "-"}`;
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
    node.hidden ? "hidden" : "visivel",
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
  const nomeComponente = (name: string | undefined) =>
    name && !/^component-\d+$/.test(name) ? name : "";
  if (category === "master")
    return JSON.stringify([
      ...base,
      nomeComponente(node.component?.name ?? node.name),
    ]);
  if (category === "canvas" || category === "recognizer")
    return JSON.stringify([
      category,
      where,
      node.hidden ? "hidden" : "visivel",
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
      node.theme ?? "-",
      node.locale ?? "-",
      node.state ?? "-",
      node.section ?? "-",
      papel ?? canvasRole(node),
      node.hidden ? "hidden" : "visivel",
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
  if (recognizerRole(a) && recognizerRole(a) === recognizerRole(b)) score += 25;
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
  if (recognizerRole(a) && recognizerRole(a) === recognizerRole(b)) return true;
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
        `route ${route} em ${leftLabel}`,
        `ausente em ${rightLabel}`,
        `route ${route} existe em ${leftLabel} e não em ${rightLabel}: mesmo site, bundle não equivalente`,
        "descoberta de routes/captureMode da stack divergente",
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
        "captureMode por breakpoint das duas stacks",
      );
  // Equivalência é por tela/estado: a mesma combinação
  // rota×variante (breakpoint·tema·idioma·estado) tem que existir
  // capturada nos dois lados — estado declared só numa stack é
  // painel que a outra nunca mostrou visível.
  const screenKey = (s: NormalizedScreen) =>
    `${s.route}@${normalizeBreakpoint(s.breakpoint)}·${s.theme ?? "-"}·${s.locale ?? "-"}·${s.state ?? "-"}`;
  const leftScreens = new Map(left.screens.map((s) => [screenKey(s), s]));
  const rightScreens = new Map(right.screens.map((s) => [screenKey(s), s]));
  let matchedScreens = 0;
  for (const [chave, screen] of leftScreens) {
    if (rightScreens.has(chave)) matchedScreens++;
    else
      eq(
        "fail",
        null,
        "equivalencia.screen",
        `screen ${chave} em ${leftLabel}`,
        `ausente em ${rightLabel}`,
        `screen/state ${chave}${screen.state ? ` (state ${screen.state})` : ""} capturado em ${leftLabel} e não em ${rightLabel}: declare o mesmo capture.states nas duas stacks`,
        "briefingjs.json capture.states das duas stacks (seletores estáveis iguais)",
      );
  }
  for (const chave of rightScreens.keys())
    if (!leftScreens.has(chave))
      eq(
        "fail",
        null,
        "equivalencia.screen",
        `ausente em ${leftLabel}`,
        `screen ${chave} em ${rightLabel}`,
        `screen/state ${chave} capturado em ${rightLabel} e não em ${leftLabel}: declare o mesmo capture.states nas duas stacks`,
        "briefingjs.json capture.states das duas stacks (seletores estáveis iguais)",
      );

  interface Entry {
    node: GraphNode;
    key: string;
  }
  // Equivalência sobre o conteúdo visível/semântico de cada
  // tela/estado: nó oculto não é front visível e sai do casamento;
  // ele é contado/declared à parte (hiddenDeclared) e o conteúdo
  // dele tem que estar visível na tela do estado declared.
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
      "equivalencia.hidden-declared",
      `hidden declared em ${leftLabel}: ${hiddenLeft.total} nó(s), ${hiddenLeft.texts} text(s), ${hiddenLeft.canvas} canvas`,
      `hidden declared em ${rightLabel}: ${hiddenRight.total} nó(s), ${hiddenRight.texts} text(s), ${hiddenRight.canvas} canvas`,
      "nó hidden fora da equivalência visual, contado e declared à part por seção no relatório; conteúdo de aba/painel precisa estar visível na screen do state declared dele (capture.states), senão é conteúdo que nenhuma screen mostrou",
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

  // 1) Chave exata; duplicados casam pela ordem dentro do grupo
  //    (o n-ésimo repetido de um lado é o n-ésimo do outro:
  //    paradas, badges, cards). Proximidade absoluta não decide:
  //    conteúdo mais alto numa stack desloca a seção inteira mais
  //    que o espaçamento entre repetidos, e parear pelo vizinho
  //    mais perto cruzava os pares inventando falha de cor/x.
  //    Similaridade só desempata quando a ordem empata.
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
      .flatMap((a, ai) =>
        bList.map((b, bi) => ({
          a,
          b,
          ordem: Math.abs(ai - bi),
          score: similarity(a.node, b.node),
        })),
      )
      .sort((x, y) => x.ordem - y.ordem || y.score - x.score);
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
    if ((a.theme ?? "-") !== (b.theme ?? "-")) return false;
    if ((a.locale ?? "-") !== (b.locale ?? "-")) return false;
    if ((a.state ?? "-") !== (b.state ?? "-")) return false;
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
      "captureMode/emissão da stack que perdeu o nó",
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
      "captureMode/emissão da stack que inventou o nó",
    );
  }

  // Contagem do visível/semântico (wrapper de framework e oculto
  // fora): nós semânticos casáveis, texts/imagens/SVGs/canvas
  // visíveis, componentes/instâncias. Oculto é declared à parte,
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
      svgs: visiveis.filter((x) => x.tag === "svg" && !recognizerRole(x))
        .length,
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
        `count visível/semântica de ${key} divergente entre stacks (${leftLabel}=${a}, ${rightLabel}=${b}, ${(ratio * 100).toFixed(1)}% > tolerância declared de ${(countTol * 100).toFixed(1)}%): bundle não equivalente`,
        "captureMode das duas stacks: conteúdo visível/semântico por screen/state",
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
        `token de project ${name} só existe em ${leftLabel}`,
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
        `value do token ${name} divergente entre stacks`,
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
        `token de project ${name} só existe em ${rightLabel}`,
        "theme das duas stacks",
      );
  const libLeft = left.theme?.counts.library ?? 0;
  const libRight = right.theme?.counts.library ?? 0;
  if (libLeft !== libRight)
    eq(
      "fail",
      null,
      "theme.library",
      `${libLeft} token(s) de library em ${leftLabel}`,
      `${libRight} token(s) de library em ${rightLabel}`,
      "contaminação de theme divergente entre stacks: bundle não equivalente",
      "coleta de theme: separar project/library antes de emitir",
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
        "captureMode: renders das duas stacks por seção/breakpoint",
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
      "abrir no Figma real / plugin e register",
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
    `Telas/states: ${report.screens.left} em ${report.leftLabel} × ${report.screens.right} em ${report.rightLabel} · casadas: ${report.screens.matched}`,
    `Visível/semântico ${report.leftLabel}: ${JSON.stringify(report.visibleCounts.left)} · ${report.rightLabel}: ${JSON.stringify(report.visibleCounts.right)}`,
    `Oculto declared à part (fora da equivalência visual): ${report.leftLabel} ${report.hiddenDeclared.left} nó(s)/${report.hiddenDeclared.leftTexts} text(s)/${report.hiddenDeclared.leftCanvas} canvas por seção ${JSON.stringify(report.hiddenDeclared.leftBySection)} · ${report.rightLabel} ${report.hiddenDeclared.right} nó(s)/${report.hiddenDeclared.rightTexts} text(s)/${report.hiddenDeclared.rightCanvas} canvas por seção ${JSON.stringify(report.hiddenDeclared.rightBySection)}`,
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
    mutate: (graph: GraphRawNode) => void,
  ): MutationFixture => {
    const { reference, graph } = golden();
    mutate(graph);
    return { id, description, nodeId, reference, graph };
  };
  return [
    make("text-transbordando", "caixa do text estoura o card", "title", (g) => {
      (nodeOf(g, "title").rect as GraphRawNode).width = 600;
    }),
    make("estilo-divergente", "font-size trocado", "title", (g) => {
      (nodeOf(g, "title").style as GraphRawNode)["font-size"] = "32px";
    }),
    make("estilo-ausente", "font-size prometido sumiu", "title", (g) => {
      delete (nodeOf(g, "title").style as GraphRawNode)["font-size"];
    }),
    make("image-src-trocada", "src da image trocado", "foto", (g) => {
      (nodeOf(g, "foto").image as GraphRawNode).src = "/assets/outra.png";
    }),
    make("no-faltando", "título não emitido", "title", (g) => {
      g.nodes = (g.nodes as GraphRawNode[]).filter((x) => x.id !== "title");
    }),
    make("id-duplicado", "identidade estável duplicada", "title", (g) => {
      (g.nodes as GraphRawNode[]).push(clone(nodeOf(g, "title")));
    }),
    make("sobreposicao-indevida", "card sobrepõe o irmão", "card-2", (g) => {
      (nodeOf(g, "card-2").rect as GraphRawNode).x = 100;
    }),
    make("secao-inflada", "frame com height inflada", "frame:/@wide", (g) => {
      (nodeOf(g, "frame:/@wide").rect as GraphRawNode).height = 2400;
    }),
  ];
}

export async function runExtraMutations(): Promise<MutationResult[]> {
  const results: MutationResult[] = [];
  for (const fixture of extraMutations()) {
    const report = await compareAll(fixture.reference, fixture.graph);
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
  nodeChanges: GraphRawNode[];
  /** mensagem.blobs (Blob{bytes}[]) for commandsBlob geometry. */
  blobs: FigBlob[];
  reference: unknown;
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
function pathBlob(commands: [number, ...number[]][]): FigBlob {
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

function figLayoutGolden(): {
  nodeChanges: GraphRawNode[];
  blobs: FigBlob[];
  reference: GraphRawNode;
} {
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
    extra: GraphRawNode = {},
  ): GraphRawNode => ({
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
  ): GraphRawNode => ({
    textData: { characters },
    fontName: { family, style: "Regular", postscript: "" },
    fontSize,
    lineHeight: { value: lineHeight, units: "PIXELS" },
    letterSpacing: { value: 0, units: "PIXELS" },
  });
  const nodeChanges: GraphRawNode[] = [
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
    text: string | null,
    x: number,
    y: number,
    width: number,
    height: number,
    extra: GraphRawNode = {},
  ): GraphRawNode => ({
    id: `no:${tag}.${classes.join(".")}`,
    tag,
    classes,
    ...(text ? { text } : {}),
    rect: { x, y, width, height },
    children: [],
    ...extra,
  });
  const reference: GraphRawNode = {
    captureScreens: [
      {
        route: "/",
        size: { name: "wide", width: 1000, height: 600 },
        root: {
          id: "no:body",
          tag: "body",
          classes: [],
          rect: { x: 0, y: 0, width: 1000, height: 800 },
          children: [
            leaf("h1", [], "Title", 40, 40, 600, 48),
            leaf("p", [], "Subtitle text", 40, 110, 600, 24),
            leaf("button", ["pill"], "Open", 40, 160, 90, 24),
            leaf("div", ["carousel"], null, 40, 220, 600, 200, {
              children: [
                leaf("article", ["card"], null, 60, 230, 200, 180, {
                  children: [leaf("h3", [], "Card", 80, 250, 160, 24)],
                }),
              ],
            }),
            leaf("nav", ["menu"], null, 700, 40, 200, 120, {
              hidden: true,
              children: [leaf("a", [], "Menu item", 716, 56, 160, 24)],
            }),
            leaf("div", ["stats"], null, 40, 460, 600, 80, {
              children: [leaf("dd", [], "42 items", 56, 476, 120, 24)],
            }),
            leaf("footer", [], null, 40, 700, 920, 60, {
              children: [leaf("p", [], "Footer text", 56, 716, 300, 24)],
            }),
            leaf("div", ["hero"], null, 40, 590, 600, 100, {
              children: [
                leaf("div", ["terminal"], null, 40, 630, 600, 40, {
                  styles: { position: "relative", "z-index": "auto" },
                }),
                leaf("div", ["decor"], null, 560, 590, 80, 80, {
                  styles: { position: "absolute", "z-index": "-1" },
                }),
              ],
            }),
            leaf("svg", ["icon"], null, 700, 590, 24, 24, {
              children: [leaf("path", [], null, 700, 590, 24, 24)],
            }),
          ],
        },
      },
    ],
    components: [],
  };
  // blobs[0]: the icon glyph (triangle outline inside the 24 box).
  const blobs: FigBlob[] = [
    pathBlob([[1, 4, 20], [2, 12, 4], [2, 20, 20], [0]]),
  ];
  return { nodeChanges, blobs, reference };
}

export function figLayoutMutations(): FigLayoutMutation[] {
  const make = (
    id: string,
    description: string,
    field: string | null,
    mutate: (
      nodeChanges: GraphRawNode[],
      reference: GraphRawNode,
      blobs: FigBlob[],
    ) => void,
    imageFormats?: Map<string, string>,
  ): FigLayoutMutation => {
    const { nodeChanges, blobs, reference } = figLayoutGolden();
    mutate(nodeChanges, reference, blobs);
    return {
      id,
      description,
      field,
      nodeChanges,
      blobs,
      reference,
      graph: null,
      ...(imageFormats ? { imageFormats } : {}),
    };
  };
  const at = (nodes: GraphRawNode[], localID: number): GraphRawNode => {
    const found = nodes[localID];
    if (!found) throw new Error(`fig fixture without node ${localID}`);
    return found;
  };
  const byId = (nodes: GraphRawNode[], localID: number): GraphRawNode => {
    const found = nodes.find(
      (candidate) => (candidate.guid as GraphRawNode).localID === localID,
    );
    if (!found) throw new Error(`fig fixture without node ${localID}`);
    return found;
  };
  const referenceChildren = (reference: GraphRawNode): GraphRawNode[] =>
    (
      ((reference.captureScreens as GraphRawNode[])[0] as GraphRawNode)
        .root as GraphRawNode
    ).children as GraphRawNode[];
  // Dark-screen fixtures carry the dark literal background
  // stack, so only the planted anchor defect is under test.
  const darkBackground = (nodes: GraphRawNode[]): void => {
    for (const localID of [2, 3]) {
      const paint = (
        at(nodes, localID).fillPaints as GraphRawNode[]
      )[0] as GraphRawNode;
      paint.color = { r: 0.07, g: 0.07, b: 0.08, a: 1 };
    }
  };
  return [
    make("faithful-passes", "decoded .fig fiel ao reference", null, () => {}),
    make(
      "text-overflow-pill-wrap",
      "fonte maior que a caixa do pill: text quebra em 2 linhas",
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
        (at(nodes, 13).size as GraphRawNode).y = 8;
      },
    ),
    make(
      "merged-runs-title-overlap",
      "spans inline do título como TEXTs irmãos sobrepostos no reference",
      "fig.mergedRuns",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        const title = at(nodes, 4);
        title.type = "FRAME";
        (title.size as GraphRawNode).y = 96;
        delete title.textData;
        delete title.fontName;
        const span = (
          localID: number,
          y: number,
          width: number,
          height: number,
          characters: string,
        ): GraphRawNode => ({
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
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        const root = screen.root as GraphRawNode;
        const children = root.children as GraphRawNode[];
        children[0] = {
          id: "no:h1",
          tag: "h1",
          classes: [],
          rect: { x: 40, y: 40, width: 600, height: 96 },
          children: [
            {
              id: "no:span-a",
              tag: "span",
              classes: [],
              text: "Transformo ideias",
              rect: { x: 40, y: 40, width: 500, height: 70 },
              children: [],
            },
            {
              id: "no:span-b",
              tag: "span",
              classes: [],
              text: "software util.",
              rect: { x: 40, y: 80, width: 420, height: 48 },
              children: [],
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
        (at(nodes, 8).transform as GraphRawNode).m02 = 520;
      },
    ),
    make(
      "clip-bounds-ancestor-clips-passes",
      "mesmo vazamento com clipsContent no carrossel recorta",
      null,
      (nodes, reference) => {
        (at(nodes, 8).transform as GraphRawNode).m02 = 520;
        at(nodes, 7).frameMaskDisabled = false;
        // Expected geometry follows the planted position so only
        // the clip question is under test.
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        const children = (screen.root as GraphRawNode)
          .children as GraphRawNode[];
        const carousel = children[3] as GraphRawNode;
        const card = (carousel.children as GraphRawNode[])[0] as GraphRawNode;
        (card.rect as GraphRawNode).x = 560;
        const heading = (card.children as GraphRawNode[])[0] as GraphRawNode;
        (heading.rect as GraphRawNode).x = 580;
      },
    ),
    make(
      "footer-truncation",
      "rodapé abaixo do background do frame",
      "fig.footerTruncation",
      (nodes) => {
        (at(nodes, 14).transform as GraphRawNode).m12 = 770;
      },
    ),
    make(
      "empty-frame-hidden-layer",
      "layer de conteúdo escondida: frame sem text visível",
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
        (at(nodes, 5).fontName as GraphRawNode).family = "JetBrains Mono";
      },
    ),
    make(
      "missing-font-segoe-wpc",
      "Segoe WPC shipped no .fig",
      "fig.missingFont",
      (nodes) => {
        (at(nodes, 5).fontName as GraphRawNode).family = "Segoe WPC";
      },
    ),
    make(
      "missing-font-roboto-mono-semi-bold",
      "Roboto Mono Semi Bold shipped no .fig (estilo inexistente)",
      "fig.missingFont",
      (nodes) => {
        (at(nodes, 5).fontName as GraphRawNode).family = "Roboto Mono";
        (at(nodes, 5).fontName as GraphRawNode).style = "Semi Bold";
      },
    ),
    make(
      "theme-mode-flipped-light-frame",
      "frame light com mode Escuro: background preto, título invisível",
      "fig.themeMode",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · wide·light·pt-BR";
        const map = at(nodes, 2).variableModeBySetMap as GraphRawNode;
        const entry = (map.entries as GraphRawNode[])[0] as GraphRawNode;
        (entry.variableModeID as GraphRawNode).localID = 2;
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "wide·light·pt-BR";
      },
    ),
    make(
      "theme-background-bound-light-frame",
      "frame light com background ligado em page e mode Claro: tablet renderizou preto no Figma real",
      "fig.themeBackground",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · tablet·light·pt-BR";
        const paint = (
          at(nodes, 2).fillPaints as GraphRawNode[]
        )[0] as GraphRawNode;
        paint.colorVar = {
          value: { alias: { guid: { sessionID: 1, localID: 101 } } },
          dataType: "ALIAS",
          resolvedDataType: "COLOR",
        };
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "tablet·light·pt-BR";
      },
    ),
    make(
      "theme-background-bound-root-light-frame",
      "root cobrindo o frame light com background ligado em page: background preto sobre o frame literal",
      "fig.themeBackground",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · tablet·light·pt-BR";
        const paint = (
          at(nodes, 3).fillPaints as GraphRawNode[]
        )[0] as GraphRawNode;
        paint.colorVar = {
          value: { alias: { guid: { sessionID: 1, localID: 101 } } },
          dataType: "ALIAS",
          resolvedDataType: "COLOR",
        };
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "tablet·light·pt-BR";
      },
    ),
    make(
      "theme-background-dark-literal-light-frame",
      "frame light com background literal dark",
      "fig.themeBackground",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · tablet·light·pt-BR";
        const paint = (
          at(nodes, 2).fillPaints as GraphRawNode[]
        )[0] as GraphRawNode;
        paint.color = { r: 0.07, g: 0.07, b: 0.08, a: 1 };
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "tablet·light·pt-BR";
      },
    ),
    make(
      "theme-background-deep-cover-dark-light-frame",
      "layer profunda cobrindo o frame light com background dark: defeito migrou de frame no Figma real",
      "fig.themeBackground",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · wide·light·pt-BR";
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
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "wide·light·pt-BR";
      },
    ),
    make(
      "theme-background-dark-canvas-light-frame",
      "canvas dark atrás do frame light: vaza e apaga o título",
      "fig.themeBackground",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · wide·light·pt-BR";
        at(nodes, 1).backgroundColor = { r: 0.07, g: 0.07, b: 0.08, a: 1 };
        at(nodes, 1).backgroundEnabled = true;
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "wide·light·pt-BR";
      },
    ),
    make(
      "theme-background-cover-instance-bound-light-frame",
      "instância cobrindo o frame light com background ligado em page",
      "fig.themeBackground",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · wide·light·pt-BR";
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
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "wide·light·pt-BR";
      },
    ),
    make(
      "theme-anchor-missing-dark-frame",
      "frame dark com mode só no frame/root: título sem âncora própria renderiza light no Figma real",
      "fig.themeMode",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · wide·dark·pt-BR";
        darkBackground(nodes);
        const map = at(nodes, 2).variableModeBySetMap as GraphRawNode;
        const entry = (map.entries as GraphRawNode[])[0] as GraphRawNode;
        (entry.variableModeID as GraphRawNode).localID = 2;
        // Root anchored, title not: inheritance alone is the defect.
        at(nodes, 3).variableModeBySetMap = {
          entries: [
            {
              variableSetID: { guid: { sessionID: 1, localID: 100 } },
              variableModeID: { sessionID: 2, localID: 2 },
            },
          ],
        };
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "wide·dark·pt-BR";
      },
    ),
    make(
      "theme-anchor-flipped-dark-title",
      "título com âncora Claro dentro do frame dark: preto sobre preto",
      "fig.themeContrast",
      (nodes, reference) => {
        at(nodes, 2).name = "/ · wide·dark·pt-BR";
        darkBackground(nodes);
        const map = at(nodes, 2).variableModeBySetMap as GraphRawNode;
        const entry = (map.entries as GraphRawNode[])[0] as GraphRawNode;
        (entry.variableModeID as GraphRawNode).localID = 2;
        const anchor = (localID: number): GraphRawNode => ({
          entries: [
            {
              variableSetID: { guid: { sessionID: 1, localID: 100 } },
              variableModeID: { sessionID: 2, localID },
            },
          ],
        });
        at(nodes, 3).variableModeBySetMap = anchor(2);
        at(nodes, 4).variableModeBySetMap = anchor(1);
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        (screen.size as GraphRawNode).name = "wide·dark·pt-BR";
      },
    ),
    make(
      "frame-leak-x-mobile-content",
      "conteúdo mais largo que o frame, cortado na borda direita",
      "fig.frameLeakX",
      (nodes, reference) => {
        (at(nodes, 12).size as GraphRawNode).x = 1100;
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        const children = (screen.root as GraphRawNode)
          .children as GraphRawNode[];
        ((children[5] as GraphRawNode).rect as GraphRawNode).width = 1100;
      },
    ),
    make(
      "visibility-menu-open-in-base-frame",
      "menu aberto no frame base (hidden no reference)",
      "fig.visibility",
      (nodes) => {
        at(nodes, 10).visible = true;
        at(nodes, 11).visible = true;
      },
    ),
    make(
      "visibility-hidden-layer",
      "título visível no reference escondido no .fig",
      "fig.visibility",
      (nodes) => {
        at(nodes, 4).visible = false;
      },
    ),
    make(
      "screen-visibility-hidden-frame",
      "frame de screen hidden (tablet light com olho riscado no Figma)",
      "fig.screenVisibility",
      (nodes) => {
        at(nodes, 2).visible = false;
      },
    ),
    make(
      "screen-visibility-hidden-root",
      "root cobrindo o frame inteiro oculta",
      "fig.screenVisibility",
      (nodes) => {
        at(nodes, 3).visible = false;
      },
    ),
    make(
      "auto-width-multiline-title",
      "título de duas linhas com WIDTH_AND_HEIGHT desenrola e corta na borda",
      "fig.autoWidthMultiline",
      (nodes, reference) => {
        const title = at(nodes, 4);
        title.textAutoResize = "WIDTH_AND_HEIGHT";
        (title.size as GraphRawNode).x = 386;
        (title.size as GraphRawNode).y = 96;
        (title.textData as GraphRawNode).characters =
          "Frentes em paralelo, desde 2020.";
        const screen = (
          reference.captureScreens as GraphRawNode[]
        )[0] as GraphRawNode;
        const children = (screen.root as GraphRawNode)
          .children as GraphRawNode[];
        ((children[0] as GraphRawNode).rect as GraphRawNode).width = 386;
        ((children[0] as GraphRawNode).rect as GraphRawNode).height = 96;
        (children[0] as GraphRawNode).text = "Frentes em paralelo, desde 2020.";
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
      (_nodes, _gabarito, blobs) => {
        blobs[0] = { bytes: new Uint8Array(0) };
      },
    ),
    make(
      "icon-glyph-rectangle-fallback",
      "VECTOR com geometria retângulo da caixa inteira em vez do path",
      "fig.iconGlyph",
      (_nodes, _gabarito, blobs) => {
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
      (nodes, reference, blobs) => {
        byId(nodes, 24).name = "rect";
        blobs[0] = pathBlob([
          [1, 0, 0],
          [2, 24, 0],
          [2, 24, 24],
          [2, 0, 24],
          [0],
        ]);
        const svg = referenceChildren(reference).at(-1) as GraphRawNode;
        const shape = (svg.children as GraphRawNode[])[0] as GraphRawNode;
        shape.tag = "rect";
        shape.id = "no:rect";
      },
    ),
    make(
      "icon-glyph-hidden-shape-passes",
      "forma oculta do svg não precisa de glifo visível",
      null,
      (nodes, reference) => {
        const glyph = byId(nodes, 24);
        glyph.type = "FRAME";
        glyph.visible = false;
        delete glyph.fillGeometry;
        const svg = referenceChildren(reference).at(-1) as GraphRawNode;
        ((svg.children as GraphRawNode[])[0] as GraphRawNode).hidden = true;
      },
    ),
    make(
      "icon-glyph-oversized",
      "VECTOR do ícone maior que o reference: fig.size reprova",
      "fig.size.width",
      (nodes) => {
        (byId(nodes, 24).size as GraphRawNode).x = 40;
      },
    ),
    make(
      "paint-order-negative-z-on-top",
      "círculo decorativo z-index:-1 com position depois do terminal: pinta por cima",
      "fig.paintOrder",
      (nodes) => {
        (byId(nodes, 22).parentIndex as GraphRawNode).position = "0023";
      },
    ),
    make(
      "paint-order-positive-z-behind",
      "decorativo z-index:2 com position antes do terminal: fica atrás devendo ficar por cima",
      "fig.paintOrder",
      (_nodes, reference) => {
        const hero = referenceChildren(reference).at(-2) as GraphRawNode;
        const decor = (hero.children as GraphRawNode[])[1] as GraphRawNode;
        (decor.styles as GraphRawNode)["z-index"] = "2";
      },
    ),
    make(
      "icon-glyph-stroke-outline-only",
      "ícone stroke com outline em strokeGeometry e sem fillGeometry: botão de themeName vazio",
      "fig.iconGlyph",
      (nodes) => {
        const glyph = byId(nodes, 24);
        if (glyph.fillGeometry !== undefined)
          glyph.strokeGeometry = glyph.fillGeometry;
        delete glyph.fillGeometry;
        if (glyph.fillPaints !== undefined)
          glyph.strokePaints = glyph.fillPaints;
        glyph.fillPaints = [];
      },
    ),
    make(
      "pseudo-overlap-run-button",
      "::before centrado sobre o text Rodar do botão",
      "fig.pseudoOverlap",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(60),
            type: "FRAME",
            name: "button.pg-acao",
            parentIndex: { guid: guid(3), position: "0060" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 75, y: 28 },
            visible: true,
          },
          {
            guid: guid(61),
            type: "FRAME",
            name: "::before",
            parentIndex: { guid: guid(60), position: "0061" },
            transform: { m00: 1, m01: 0, m02: 34, m10: 0, m11: 1, m12: 8 },
            size: { x: 6, y: 11 },
            visible: true,
            fillPaints: [
              {
                type: "SOLID",
                color: { r: 0, g: 0.44, b: 0.95, a: 1 },
                visible: true,
              },
            ],
          },
          {
            guid: guid(62),
            type: "TEXT",
            name: "span",
            parentIndex: { guid: guid(60), position: "0062" },
            transform: { m00: 1, m01: 0, m02: 12, m10: 0, m11: 1, m12: 6 },
            size: { x: 51, y: 16 },
            visible: true,
            textData: { characters: "Rodar" },
            fontName: { family: "Inter", style: "Regular", postscript: "" },
            fontSize: 12,
            lineHeight: { value: 16, units: "PIXELS" },
            letterSpacing: { value: 0, units: "PIXELS" },
          },
        );
        referenceChildren(reference).push({
          id: "no:button.pg-acao",
          tag: "button",
          classes: ["pg-acao"],
          text: "Rodar",
          rect: { x: 40, y: 540, width: 75, height: 28 },
          children: [
            {
              id: "no:::before",
              tag: "::before",
              classes: [],
              text: "▶",
              rect: { x: 74, y: 548, width: 6, height: 11 },
              children: [],
            },
          ],
        });
      },
    ),
    make(
      "pseudo-outside-frame",
      "bolinhas de painel hidden vazando pra fora do frame mobile",
      "fig.pseudoOutside",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(63),
          type: "FRAME",
          name: "::before",
          parentIndex: { guid: guid(3), position: "0063" },
          transform: { m00: 1, m01: 0, m02: -60, m10: 0, m11: 1, m12: 540 },
          size: { x: 44, y: 10 },
          visible: true,
          fillPaints: [
            {
              type: "SOLID",
              color: { r: 1, g: 0.4, b: 0.4, a: 1 },
              visible: true,
            },
          ],
        });
        referenceChildren(reference).push({
          id: "no:::before-fora",
          tag: "::before",
          classes: [],
          rect: { x: -60, y: 540, width: 44, height: 10 },
          children: [],
        });
      },
    ),
    make(
      "scroll-clip-table-topics",
      "tabela mais larga que o wrap com clip: coluna Topics cortada no mobile",
      "fig.scrollClip",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(64),
            type: "FRAME",
            name: "div.tabela-wrap",
            parentIndex: { guid: guid(3), position: "0064" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 386, y: 200 },
            visible: true,
            frameMaskDisabled: false,
          },
          {
            guid: guid(65),
            type: "FRAME",
            name: "table#tabela-repos",
            parentIndex: { guid: guid(64), position: "0065" },
            transform: { m00: 1, m01: 0, m02: 1, m10: 0, m11: 1, m12: 1 },
            size: { x: 594, y: 198 },
            visible: true,
          },
        );
        referenceChildren(reference).push({
          id: "no:div.tabela-wrap",
          tag: "div",
          classes: ["tabela-wrap"],
          styles: { "overflow-x": "auto" },
          rect: { x: 40, y: 540, width: 386, height: 200 },
          children: [
            {
              id: "no:table",
              tag: "table",
              classes: [],
              attributes: { "data-dom-id": "tabela-repos" },
              rect: { x: 41, y: 541, width: 594, height: 198 },
              children: [],
            },
          ],
        });
      },
    ),
    make(
      "label-auto-width-contato-numero",
      "01 com letter-spacing em caixa HEIGHT: número cortado",
      "fig.labelAutoWidth",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(66),
          type: "TEXT",
          name: "span.contato-marca",
          parentIndex: { guid: guid(3), position: "0066" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 24, y: 14 },
          visible: true,
          textData: { characters: "01" },
          fontName: { family: "Roboto Mono", style: "Regular", postscript: "" },
          fontSize: 9,
          lineHeight: { value: 14, units: "PIXELS" },
          letterSpacing: { value: 0.9, units: "PIXELS" },
          textAutoResize: "HEIGHT",
        });
        referenceChildren(reference).push({
          id: "no:span.contato-marca",
          tag: "span",
          classes: ["contato-marca"],
          text: "01",
          rect: { x: 40, y: 540, width: 24, height: 14 },
          children: [],
        });
      },
    ),
    make(
      "scroll-clip-tabs-row",
      "linha de abas mais larga que o wrap com clip: última aba cortada no mobile",
      "fig.scrollClip",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(70),
          type: "FRAME",
          name: "div.pg-abas",
          parentIndex: { guid: guid(3), position: "0070" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 386, y: 48 },
          visible: true,
          frameMaskDisabled: false,
        });
        const tabNames = ["HTML", "CSS", "JS", "Jogo"];
        tabNames.forEach((_tabName, index) => {
          nodes.push({
            guid: guid(71 + index),
            type: "FRAME",
            name: "button.pg-aba",
            parentIndex: {
              guid: guid(70),
              position: String(71 + index).padStart(4, "0"),
            },
            transform: {
              m00: 1,
              m01: 0,
              m02: index * 118,
              m10: 0,
              m11: 1,
              m12: 4,
            },
            size: { x: 110, y: 40 },
            visible: true,
          });
        });
        referenceChildren(reference).push({
          id: "no:div.pg-abas",
          tag: "div",
          classes: ["pg-abas"],
          styles: { "overflow-x": "auto" },
          rect: { x: 40, y: 540, width: 386, height: 48 },
          children: tabNames.map((tabName, index) => ({
            id: `no:button.pg-aba-${tabName}`,
            tag: "button",
            classes: ["pg-aba"],
            text: tabName,
            rect: {
              x: 40 + index * 118,
              y: 544,
              width: 110,
              height: 40,
            },
            children: [],
          })),
        });
      },
    ),
    make(
      "frame-leak-carousel-arrow",
      "seta absoluta do carrossel meio fora do frame: cortada na borda",
      "fig.frameLeakX",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(75),
          type: "FRAME",
          name: "button.carrossel-seta",
          parentIndex: { guid: guid(3), position: "0075" },
          transform: { m00: 1, m01: 0, m02: -20, m10: 0, m11: 1, m12: 540 },
          size: { x: 48, y: 48 },
          visible: true,
        });
        referenceChildren(reference).push({
          id: "no:button.carrossel-seta",
          tag: "button",
          classes: ["carrossel-seta"],
          styles: { position: "absolute" },
          rect: { x: -20, y: 540, width: 48, height: 48 },
          children: [],
        });
      },
    ),
    make(
      "label-inset-contato-numero",
      "01 com letter-spacing colado na borda esquerda do pai: sem respiro",
      "fig.labelInset",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(76),
            type: "FRAME",
            name: "div.contato-item",
            parentIndex: { guid: guid(3), position: "0076" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 300, y: 60 },
            visible: true,
          },
          {
            guid: guid(77),
            type: "TEXT",
            name: "span.contato-marca",
            parentIndex: { guid: guid(76), position: "0077" },
            transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
            size: { x: 24, y: 14 },
            visible: true,
            textData: { characters: "01" },
            fontName: {
              family: "Roboto Mono",
              style: "Regular",
              postscript: "",
            },
            fontSize: 9,
            lineHeight: { value: 14, units: "PIXELS" },
            letterSpacing: { value: 0.9, units: "PIXELS" },
            textAutoResize: "WIDTH_AND_HEIGHT",
          },
        );
        referenceChildren(reference).push({
          id: "no:div.contato-item",
          tag: "div",
          classes: ["contato-item"],
          rect: { x: 40, y: 540, width: 300, height: 60 },
          children: [
            {
              id: "no:span.contato-marca",
              tag: "span",
              classes: ["contato-marca"],
              text: "01",
              styles: { "font-size": "9px", "letter-spacing": "0.9px" },
              rect: { x: 40, y: 540, width: 24, height: 14 },
              children: [],
            },
          ],
        });
      },
    ),
    make(
      "chart-geometry-compressed-labels",
      "gráfico reconhecido só com rótulos ordenados comprimidos na caixa",
      "fig.chartGeometry",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(67),
            type: "FRAME",
            name: "svg#grafico-svg",
            parentIndex: { guid: guid(3), position: "0067" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 344, y: 215 },
            visible: true,
            frameMaskDisabled: false,
          },
          {
            guid: guid(68),
            type: "TEXT",
            name: "span",
            parentIndex: { guid: guid(67), position: "0068" },
            transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
            size: { x: 344, y: 51 },
            visible: true,
            textData: {
              characters:
                "1 2 2 3 6 8 C++ GDScript HTML Python Rust TypeScript",
            },
            fontName: { family: "Inter", style: "Regular", postscript: "" },
            fontSize: 16,
            lineHeight: { value: 24, units: "PIXELS" },
            letterSpacing: { value: 0, units: "PIXELS" },
          },
        );
        referenceChildren(reference).push({
          id: "no:svg#grafico-svg",
          tag: "svg",
          classes: [],
          attributes: {
            "data-dom-id": "grafico-svg",
            "data-briefingjs-reconhecido": "grafico",
          },
          text: "1 2 2 3 6 8 C++ GDScript HTML Python Rust TypeScript",
          rect: { x: 40, y: 540, width: 344, height: 215 },
          children: [],
        });
      },
    ),
    make(
      "image-paint-raw-svg",
      "ícone de project com SVG cru como paint IMAGE: quadrado vazio",
      "fig.imagePaint",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(69),
          type: "FRAME",
          name: "img",
          parentIndex: { guid: guid(3), position: "0069" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 56, y: 56 },
          visible: true,
          fillPaints: [
            {
              type: "IMAGE",
              visible: true,
              image: { hash: { 0: 0xab, 1: 0xcd }, name: "vectora" },
            },
          ],
        });
        referenceChildren(reference).push({
          id: "no:img",
          tag: "img",
          classes: [],
          text: "Logo do Vectora",
          rect: { x: 40, y: 540, width: 56, height: 56 },
          children: [],
        });
      },
      new Map([["abcd", "svg"]]),
    ),
    make(
      "sticky-header-floating",
      "cabeçalho sticky com y=scrollY no meio do frame (fig e gabarito)",
      "fig.stickyPosition",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(70),
          type: "FRAME",
          name: "header.topo",
          parentIndex: { guid: guid(3), position: "0070" },
          transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 2400 },
          size: { x: 420, y: 65 },
          visible: true,
        });
        referenceChildren(reference).push({
          id: "no:header.topo",
          tag: "header",
          classes: ["topo"],
          styles: { position: "sticky", top: "0px" },
          rect: { x: 0, y: 2400, width: 420, height: 65 },
          children: [],
        });
      },
    ),
    make(
      "range-without-track",
      "slider nativo como barra vazia com valor em texto",
      "fig.rangeTrack",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(71),
            type: "FRAME",
            name: "input",
            parentIndex: { guid: guid(3), position: "0071" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 200, y: 24 },
            visible: true,
          },
          {
            guid: guid(72),
            type: "TEXT",
            name: "span",
            parentIndex: { guid: guid(71), position: "0072" },
            transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
            size: { x: 20, y: 20 },
            visible: true,
            textData: { characters: "2" },
            fontName: { family: "Inter", style: "Regular", postscript: "" },
            fontSize: 16,
            lineHeight: { value: 20, units: "PIXELS" },
            letterSpacing: { value: 0, units: "PIXELS" },
          },
        );
        referenceChildren(reference).push({
          id: "no:input",
          tag: "input",
          classes: [],
          attributes: { type: "range", min: "1", max: "8", value: "2" },
          text: "2",
          rect: { x: 40, y: 540, width: 200, height: 24 },
          children: [],
        });
      },
    ),
    make(
      "monaco-model-overflow",
      "editor reconhecido com o modelo inteiro fora da caixa",
      "fig.recognizedViewport",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        const model = Array.from(
          { length: 60 },
          (_, i) => `linha ${i} do modelo`,
        ).join("\n");
        nodes.push({
          guid: guid(73),
          type: "TEXT",
          name: "div.monaco-editor",
          parentIndex: { guid: guid(3), position: "0073" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 384, y: 320 },
          visible: true,
          textData: { characters: model },
          fontName: { family: "Inter", style: "Regular", postscript: "" },
          fontSize: 16,
          lineHeight: { value: 24, units: "PIXELS" },
          letterSpacing: { value: 0, units: "PIXELS" },
        });
        referenceChildren(reference).push({
          id: "no:div.monaco-editor",
          tag: "div",
          classes: ["monaco-editor"],
          attributes: { "data-briefingjs-reconhecido": "monaco" },
          text: model,
          rect: { x: 40, y: 540, width: 384, height: 320 },
          children: [],
        });
      },
    ),
    make(
      "monaco-long-line-unicode",
      "linha do editor colada na borda quebra no fallback de glifo",
      "fig.recognizedViewport",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        const line = `const troca = a ⇄ b; // ${"x".repeat(30)}`;
        nodes.push({
          guid: guid(80),
          type: "TEXT",
          name: "div.monaco-editor",
          parentIndex: { guid: guid(3), position: "0080" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 384, y: 320 },
          visible: true,
          textData: { characters: line },
          fontName: { family: "Roboto Mono", style: "Regular", postscript: "" },
          fontSize: 13,
          lineHeight: { value: 21, units: "PIXELS" },
          letterSpacing: { value: 0, units: "PIXELS" },
        });
        referenceChildren(reference).push({
          id: "no:div.monaco-editor",
          tag: "div",
          classes: ["monaco-editor"],
          attributes: { "data-briefingjs-reconhecido": "monaco" },
          text: line,
          rect: { x: 40, y: 540, width: 384, height: 320 },
          children: [],
        });
      },
    ),
    make(
      "canvas-blank-bitmap",
      "canvas visível com bitmap default 300x150 numa caixa quadrada",
      "fig.canvasBitmap",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(81),
          type: "FRAME",
          name: "canvas#jogo-canvas",
          parentIndex: { guid: guid(3), position: "0081" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 340, y: 340 },
          visible: true,
          fillPaints: [
            {
              type: "IMAGE",
              visible: true,
              originalImageWidth: 300,
              originalImageHeight: 150,
            },
          ],
        });
        referenceChildren(reference).push({
          id: "no:canvas#jogo-canvas",
          tag: "canvas",
          classes: [],
          attributes: { id: "jogo-canvas" },
          text: "",
          rect: { x: 40, y: 540, width: 340, height: 340 },
          children: [],
        });
      },
    ),
    make(
      "pill-low-contrast",
      "badge claro sobre fundo claro dentro da pílula",
      "fig.pillContrast",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        at(nodes, 2).name = "/ · wide·claro·pt-BR";
        nodes.push(
          {
            guid: guid(82),
            type: "FRAME",
            name: "p.hero-badge",
            parentIndex: { guid: guid(3), position: "0082" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 180, y: 36 },
            visible: true,
            fillPaints: [
              {
                type: "SOLID",
                color: { r: 0.98, g: 0.98, b: 0.98, a: 1 },
                visible: true,
              },
            ],
          },
          {
            guid: guid(83),
            type: "TEXT",
            name: "span",
            parentIndex: { guid: guid(82), position: "0083" },
            transform: { m00: 1, m01: 0, m02: 12, m10: 0, m11: 1, m12: 10 },
            size: { x: 150, y: 16 },
            visible: true,
            textData: { characters: "Aberto a novos desafios" },
            fontName: { family: "Inter", style: "Regular", postscript: "" },
            fontSize: 10.4,
            lineHeight: { value: 16, units: "PIXELS" },
            letterSpacing: { value: 0, units: "PIXELS" },
            fillPaints: [
              {
                type: "SOLID",
                color: { r: 0.83, g: 0.83, b: 0.85, a: 1 },
                visible: true,
              },
            ],
          },
        );
        referenceChildren(reference).push({
          id: "no:p.hero-badge",
          tag: "p",
          classes: ["hero-badge"],
          text: "Aberto a novos desafios",
          rect: { x: 40, y: 540, width: 180, height: 36 },
          children: [],
        });
      },
    ),
    make(
      "clone-card-visible",
      "clone declarado do carrossel visível duplica o card",
      "fig.cloneVisible",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(84),
          type: "FRAME",
          name: "article.carrossel-item",
          parentIndex: { guid: guid(3), position: "0084" },
          transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
          size: { x: 328, y: 200 },
          visible: true,
        });
        referenceChildren(reference).push({
          id: "no:article.carrossel-item",
          tag: "article",
          classes: ["carrossel-item"],
          attributes: { "data-briefingjs-clone": "carrossel" },
          text: "Vectora",
          rect: { x: 40, y: 540, width: 328, height: 200 },
          children: [],
        });
      },
    ),
    make(
      "carousel-arrow-half-out",
      "seta do carrossel metade fora do frame mobile",
      "fig.frameLeakX",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(85),
          type: "FRAME",
          name: "button.carrossel-seta.esq",
          parentIndex: { guid: guid(3), position: "0085" },
          transform: { m00: 1, m01: 0, m02: -7, m10: 0, m11: 1, m12: 540 },
          size: { x: 48, y: 48 },
          visible: true,
        });
        referenceChildren(reference).push({
          id: "no:button.carrossel-seta.esq",
          tag: "button",
          classes: ["carrossel-seta", "esq"],
          text: "<",
          rect: { x: -7, y: 540, width: 48, height: 48 },
          children: [],
        });
      },
    ),
    make(
      "badge-text-growth-overflow",
      "texto WIDTH_AND_HEIGHT atravessando a pílula pintada",
      "fig.textGrowthBounds",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push(
          {
            guid: guid(74),
            type: "FRAME",
            name: "span.badge",
            parentIndex: { guid: guid(3), position: "0074" },
            transform: { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 540 },
            size: { x: 80, y: 24 },
            visible: true,
            fillPaints: [
              {
                type: "SOLID",
                color: { r: 0.9, g: 0.9, b: 0.95, a: 1 },
                visible: true,
              },
            ],
          },
          {
            guid: guid(75),
            type: "TEXT",
            name: "span",
            parentIndex: { guid: guid(74), position: "0075" },
            transform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 3 },
            size: { x: 60, y: 18 },
            visible: true,
            textData: { characters: "game-development" },
            textAutoResize: "WIDTH_AND_HEIGHT",
            fontName: { family: "Inter", style: "Regular", postscript: "" },
            fontSize: 12,
            lineHeight: { value: 18, units: "PIXELS" },
            letterSpacing: { value: 0, units: "PIXELS" },
          },
        );
        referenceChildren(reference).push({
          id: "no:span.badge",
          tag: "span",
          classes: ["badge"],
          text: "game-development",
          rect: { x: 40, y: 540, width: 80, height: 24 },
          children: [],
        });
      },
    ),
    make(
      "zero-box-editor-text",
      "modelo Monaco inteiro em caixa zero vazando sobre a página",
      "fig.zeroBoxText",
      (nodes, reference) => {
        const guid = (localID: number) => ({ sessionID: 1, localID });
        nodes.push({
          guid: guid(86),
          type: "TEXT",
          name: "pre.language-typescript",
          parentIndex: { guid: guid(3), position: "0086" },
          transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 560 },
          size: { x: 0, y: 5382 },
          visible: true,
          textData: { characters: "resultado.variaveis.claro" },
          textAutoResize: "HEIGHT",
          fontName: { family: "Roboto Mono", style: "Regular", postscript: "" },
          fontSize: 13,
          lineHeight: { value: 18, units: "PIXELS" },
          letterSpacing: { value: 0, units: "PIXELS" },
        });
        referenceChildren(reference).push({
          id: "no:pre.language-typescript",
          tag: "pre",
          classes: ["language-typescript"],
          text: "resultado.variaveis.claro",
          rect: { x: 0, y: 560, width: 0, height: 0 },
          children: [],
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
      fixture.reference,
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
function goldenOtherStack(): GraphRawNode {
  const { graph } = golden();
  const rename = (id: string) => `tanstack:${id}`;
  for (const node of graph.nodes as GraphRawNode[]) {
    node.id = rename(String(node.id));
    if (typeof node.parentId === "string")
      node.parentId = rename(node.parentId);
    const comp = node.component as GraphRawNode | undefined;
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
    mutate: (right: GraphRawNode) => void,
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
  const nodeRight = (g: GraphRawNode, id: string) =>
    nodeOf(g, `tanstack:${id}`);
  return [
    make(
      "equivalente-passa",
      "mesmo site, ids diferentes: equivalente",
      true,
      () => {},
    ),
    make("text-divergente-stacks", "text só numa stack", false, (g) => {
      nodeRight(g, "title").text = "Produto esgotado";
    }),
    make(
      "geometria-divergente-stacks",
      "card mais largo na outra stack",
      false,
      (g) => {
        (nodeRight(g, "card-1").rect as GraphRawNode).width = 520;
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
      g.nodes = (g.nodes as GraphRawNode[]).filter(
        (x) => x.id !== "tanstack:title",
      );
    }),
    make("theme-library-stacks", "library contamina uma stack", false, (g) => {
      const theme = g.theme as GraphRawNode;
      const tokens = theme.tokens as GraphRawNode[];
      for (let i = 0; i < 40; i++)
        tokens.push({
          name: `--tw-${i}`,
          valueLight: "#fff",
          valueDark: "#000",
          origin: "library",
          uses: 0,
          originKnown: true,
        });
    }),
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
