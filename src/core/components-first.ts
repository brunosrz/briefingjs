// Plano de geracao componentes-primeiro: variaveis/modes da paleta e
// do idioma, componentes com variantes, interacoes do codigo e uma
// pagina unica por rota com componentes e os 3 frames nela (Bruno,
// 2026-12-28). O validador reprova o modelo antigo replantado (cor
// solta, pagina/frame por tema/idioma/estado, camada renomeada).

import { applyLibHandlers } from "../libs/index.js";
import type {
  BundleSiteInput,
  CaptureComparison,
  CapturePlan,
  GenerationPlan,
  Interaction,
  NodeFill,
  PageBreakpoint,
  PlanComponent,
  PlanFailure,
  PlanNode,
  PlanVerdict,
  SiteComponent,
  SiteInput,
  SiteString,
  SiteToken,
  ThemeMode,
  VariableCollection,
} from "../vtypes/components-first.js";
import { isJsonObject, type JsonValue } from "../vtypes/json.js";
import { parseColor } from "./colors.js";
import { semanticComponentName } from "./components.js";
import type { CaptureBundle, CaptureNode, Screen } from "./model.js";
import { detectStateComponents } from "./state-diff.js";

const PAGE_BREAKPOINTS: PageBreakpoint[] = ["mobile", "tablet", "pc"];
// Teto declarado de tolerancia geometrica do comparador (2px, o
// mesmo do gate fig-decodificado historico): acima disso e afrouxar.
const MAX_GEOMETRY_TOLERANCE_PX = 2;
const GENERIC_COMPONENT_NAMES = new Set([
  "Div",
  "Span",
  "Li",
  "Link",
  "Campo",
  "Svg",
  "H2",
  "P",
  "A",
]);
// Aba do Playground que hospeda lib pesada: componente aninhado
// instanciado na variante, nunca duplicado por variante.
const NESTED_BY_VARIANT: { [variant: string]: string } = {
  editor: "monaco",
  terminal: "xterm",
};

function paletteCollection(site: SiteInput): VariableCollection {
  return {
    name: "palette",
    modes: [...site.themes],
    variables: site.tokens
      .filter((token) => token.origin !== "library")
      .map((token) => {
        const values: { [mode: string]: string } = {};
        if (token.light !== undefined) values.light = token.light;
        if (token.dark !== undefined) values.dark = token.dark;
        return { name: token.name, values };
      }),
  };
}

function localeCollection(site: SiteInput): VariableCollection {
  return {
    name: "locale",
    modes: [...site.locales],
    variables: site.strings.map((entry) => ({
      name: entry.key,
      values: { ...entry.values },
      ...(entry.preserveLineBreaks ? { preserveLineBreaks: true } : {}),
      ...(entry.lineBreakBefore ? { lineBreakBefore: true } : {}),
    })),
  };
}

function planComponents(site: SiteInput): PlanComponent[] {
  const components: PlanComponent[] = site.components.map((component) => ({
    name: component.name,
    ...(component.kind ? { kind: component.kind } : {}),
    ...(component.axis ? { axis: component.axis } : {}),
    properties:
      component.variants.length > 1
        ? [
            {
              name: component.axis ? "tab" : "variant",
              type: "variant" as const,
            },
          ]
        : [],
    variants: component.variants.map((variant) => ({
      name: variant.name,
      ...(variant.label ? { label: variant.label } : {}),
      layers: [...variant.layers],
      ...(variant.height !== undefined ? { height: variant.height } : {}),
    })),
  }));
  const nestedKinds = new Set<string>();
  for (const component of site.components) {
    for (const variant of component.variants) {
      const kind = NESTED_BY_VARIANT[variant.name];
      if (kind !== undefined) nestedKinds.add(kind);
    }
  }
  for (const kind of nestedKinds) {
    components.push({
      name: kind,
      kind,
      nested: true,
      properties: [],
      variants: [{ name: "default", layers: [`${kind}/root`] }],
    });
  }
  return components;
}

function planInteractions(site: SiteInput): Interaction[] {
  // A animacao do codigo descreve a transicao do componente (ex.:
  // troca de aba do Playground), nao um unico par de variantes:
  // ela vale pra toda troca entre variantes dele. Emitir so o par
  // capturado (editor->terminal) deixava as outras variantes sem
  // reaction — a partir da terminal, graph/game nao trocavam
  // (segunda prova Figma real, 2026-12-28). O plano expande pro
  // grafo completo de pares ordenados com o mesmo timing do codigo.
  const interactions: Interaction[] = [];
  const seen = new Set<string>();
  for (const animation of site.animations) {
    const component = site.components.find(
      (entry) =>
        (animation.component === undefined ||
          entry.name === animation.component) &&
        entry.variants.some((variant) => variant.name === animation.from) &&
        entry.variants.some((variant) => variant.name === animation.to),
    );
    const pairs: [string, string][] = component
      ? component.variants.flatMap((from) =>
          component.variants
            .filter((to) => to.name !== from.name)
            .map((to): [string, string] => [from.name, to.name]),
        )
      : [[animation.from, animation.to]];
    for (const [from, to] of pairs) {
      const key = `${component?.name ?? ""}:${from}->${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      interactions.push({
        type: "change-variant",
        ...(component ? { component: component.name } : {}),
        ...(component?.axis ? { axis: component.axis } : {}),
        name:
          from === animation.from && to === animation.to
            ? animation.name
            : `${animation.name}:${from}->${to}`,
        trigger: animation.trigger,
        from,
        to,
        animation:
          animation.durationMs !== undefined ? "smart-animate" : "none",
        ...(animation.durationMs !== undefined
          ? { durationMs: animation.durationMs }
          : {}),
        ...(animation.easing !== undefined ? { easing: animation.easing } : {}),
        ...(animation.easing === "spring"
          ? {
              limitation:
                "spring do codigo aproximado por curva no Smart Animate; " +
                "fisica da mola nao existe no Figma",
            }
          : {}),
      });
    }
  }
  interactions.push(
    {
      type: "set-variable-mode",
      name: "theme-switch",
      collection: "palette",
      modes: [...site.themes],
    },
    {
      type: "set-variable-mode",
      name: "locale-switch",
      collection: "locale",
      modes: [...site.locales],
    },
  );
  return interactions;
}

export function planGeneration(site: SiteInput): GenerationPlan {
  const components = planComponents(site);
  return {
    order: ["detect", "variables", "components", "interactions", "page"],
    route: site.route,
    variables: [paletteCollection(site), localeCollection(site)],
    components,
    interactions: planInteractions(site),
    page: {
      name: "briefingjs",
      frames: PAGE_BREAKPOINTS.map((breakpoint) => ({
        breakpoint,
        instances: site.components.map((component) => ({
          component: component.name,
        })),
      })),
    },
    nodes: site.nodes.map((node) => ({ ...node })),
    surfaces: (site.surfaces ?? []).map((surface) => ({ ...surface })),
  };
}

function sameLayers(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((layer, i) => layer === b[i]);
}

export function validateGenerationPlan(plan: GenerationPlan): PlanVerdict {
  const failures: PlanFailure[] = [];
  const fail = (
    gate: string,
    message: string,
    detail?: { node: string; expected: string; actual: string; fix: string },
  ): void => {
    failures.push({
      gate,
      message,
      node: detail?.node ?? gate,
      expected: detail?.expected ?? "plano fiel ao modelo componentes-primeiro",
      actual: detail?.actual ?? message,
      fix:
        detail?.fix ??
        "corrigir a geracao na origem (variaveis/componentes/interacoes), nao afrouxar o gate",
    });
  };

  if (
    plan.tolerances !== undefined &&
    plan.tolerances.geometryPx > MAX_GEOMETRY_TOLERANCE_PX
  ) {
    fail(
      "gate.tolerance",
      `tolerancia geometrica ${plan.tolerances.geometryPx}px acima do teto declarado ${MAX_GEOMETRY_TOLERANCE_PX}px`,
      {
        node: "tolerances",
        expected: `<= ${MAX_GEOMETRY_TOLERANCE_PX}px`,
        actual: `${plan.tolerances.geometryPx}px`,
        fix: "corrigir a geometria gerada; tolerancia nao afrouxa pra passar",
      },
    );
  }

  for (const collection of plan.variables ?? []) {
    for (const variable of collection.variables) {
      for (const mode of collection.modes) {
        if (variable.values[mode] === undefined) {
          fail(
            collection.name === "palette" ? "variable.mode" : "variable.locale",
            `${variable.name} sem valor no mode ${mode}`,
          );
        }
      }
    }
  }

  const layerIdentityBroken = new Set<string>();
  for (const component of plan.components ?? []) {
    if (GENERIC_COMPONENT_NAMES.has(component.name)) {
      fail(
        "component.name",
        `${component.name} e nome generico, nao identidade de componente`,
      );
    }
    if (component.variants.length === 0) {
      fail("component.variant", `${component.name} sem variante default`);
      continue;
    }
    const first = component.variants[0];
    if (first === undefined) continue;
    for (const variant of component.variants.slice(1)) {
      // Painel de aba: conteudo e altura proprios por variante
      // sao o desenho (issue #55), nao quebra de identidade.
      // Identidade de camada vale pra barra (Smart Animate
      // casa rotulo com rotulo) e componentes comuns.
      if (component.kind === "tab-panels") continue;
      if (!sameLayers(first.layers, variant.layers)) {
        layerIdentityBroken.add(component.name);
        fail(
          "variant.layer-identity",
          `${component.name}/${variant.name} renomeia camada da variante ${first.name}`,
        );
      }
      if (
        first.height !== undefined &&
        variant.height !== undefined &&
        variant.height !== first.height
      ) {
        fail(
          "layout.section-height",
          `${component.name}/${variant.name} muda a altura da secao (${first.height} -> ${variant.height}) e empurra a pagina`,
        );
      }
    }
  }

  for (const interaction of plan.interactions ?? []) {
    if (interaction.type !== "change-variant") continue;
    if (
      interaction.animation === "smart-animate" &&
      (interaction.durationMs === undefined || !interaction.easing)
    ) {
      fail(
        "animation.timing",
        `${interaction.name} promete Smart Animate sem duracao/easing capturados do codigo`,
      );
    }
    if (
      interaction.animation === "smart-animate" &&
      interaction.component !== undefined &&
      layerIdentityBroken.has(interaction.component)
    ) {
      fail(
        "animation.smart-animate",
        `${interaction.name} promete Smart Animate sem identidade de camada entre variantes`,
      );
    }
  }

  // Pagina unica (Bruno, 2026-12-28): plano com lista de paginas
  // (components/mobile/tablet/pc) e o modelo reprovado replantado.
  const legacyPages = (plan as { pages?: unknown }).pages;
  if (legacyPages !== undefined || !plan.page?.name) {
    fail(
      "page.single",
      "plano com mais de uma pagina; o export e uma pagina so com componentes e frames nela",
    );
  }
  const frames = plan.page?.frames ?? [];
  if (
    frames.length !== PAGE_BREAKPOINTS.length ||
    PAGE_BREAKPOINTS.some(
      (breakpoint) =>
        frames.filter((frame) => frame.breakpoint === breakpoint).length !== 1,
    )
  ) {
    fail(
      "page.single-frames",
      `${frames.length} frames na pagina; o modelo gera so 3 (mobile, tablet, pc)`,
    );
  }
  for (const frame of frames) {
    if (
      frame.axis !== undefined ||
      !PAGE_BREAKPOINTS.includes(frame.breakpoint)
    ) {
      fail(
        "page.single-frames",
        `frame gerado por ${frame.axis ?? frame.breakpoint}; so breakpoint separa frame, tema/idioma/estado sao mode/variante`,
      );
    }
    for (const entry of frame.overflow ?? []) {
      if (entry.clipped) {
        fail(
          "frame.overflow",
          `${entry.node} cortado no frame ${frame.breakpoint}`,
        );
      }
    }
  }

  for (const node of plan.nodes ?? []) {
    for (const fill of node.fills ?? []) {
      if (
        fill.constant !== true &&
        (fill.color !== undefined || !fill.variable)
      ) {
        fail(
          "variable.color",
          `${node.name} tem cor literal fora de variavel da paleta`,
          {
            node: node.id,
            expected: "fill ligado a variavel da paleta (ou constante)",
            actual: `${fill.property ?? "fill"}: ${fill.color ?? "(sem variavel)"}`,
            fix: "declarar o token no tema do projeto ou ligar o fill na variavel existente",
          },
        );
      }
    }
    if (
      node.text?.stringKey !== undefined &&
      node.layout?.mode === "fixed" &&
      node.layout.overflow === "hidden"
    ) {
      fail(
        "locale.overflow",
        `${node.name} em caixa fixa com overflow hidden estoura no outro idioma`,
      );
    }
    if (
      node.text !== undefined &&
      (node.text.overlap === true ||
        ((node.text.lines?.length ?? 0) > 1 && (node.text.lineHeight ?? 1) < 1))
    ) {
      fail("text.overlap", `${node.name} tem linhas de texto sobrepostas`);
    }
    if (node.overlay?.openByDefault === true) {
      fail(
        "node.overlay",
        `${node.name} aberto por padrao sobrepoe ${node.overlay.covers}`,
      );
    }
    if ((node.flattenedFrom?.length ?? 0) > 1) {
      fail(
        "node.flattened",
        `${node.name} achata subarvore estruturada em texto`,
      );
    }
  }

  for (const surface of plan.surfaces ?? []) {
    const other = surface.kind === "graph" ? "chart" : "graph";
    if (
      (surface.kind === "graph" || surface.kind === "chart") &&
      surface.raster.includes(other)
    ) {
      fail(
        "surface.raster",
        `${surface.kind} recebeu raster de ${other} (${surface.raster})`,
      );
    }
  }

  const variantComponents = (plan.components ?? []).filter(
    (component) => component.variants.length > 1,
  );
  if (
    variantComponents.length > 0 &&
    !(plan.interactions ?? []).some(
      (interaction) => interaction.type === "change-variant",
    )
  ) {
    fail(
      "interaction.missing",
      "componente com variantes sem interacao de troca de variante (tab nao anima)",
      {
        node: variantComponents[0]?.name ?? "components",
        expected: "interacao change-variant com Smart Animate",
        actual: "nenhuma interacao change-variant no plano",
        fix: "gerar a interacao a partir da animacao do codigo (duracao/easing capturados)",
      },
    );
  }
  // Grafo completo de troca: componente com variantes e alguma
  // interacao de troca precisa de par ordenado pra toda variante
  // alvo diferente da ativa; grafo parcial e aba morta na variante
  // sem reaction de saida (segunda prova Figma real, 2026-12-28).
  for (const component of variantComponents) {
    const changes = (plan.interactions ?? []).filter(
      (interaction) =>
        interaction.type === "change-variant" &&
        component.variants.some((variant) => variant.name === interaction.from),
    );
    if (changes.length === 0) continue;
    const pairs = new Set(
      changes.map((interaction) =>
        interaction.type === "change-variant"
          ? `${interaction.from}->${interaction.to}`
          : "",
      ),
    );
    const missing: string[] = [];
    for (const from of component.variants)
      for (const to of component.variants)
        if (from.name !== to.name && !pairs.has(`${from.name}->${to.name}`))
          missing.push(`${from.name}->${to.name}`);
    if (missing.length > 0) {
      fail(
        "interaction.graph",
        `${component.name} sem troca de variante pra ${missing.join(", ")}`,
        {
          node: component.name,
          expected: "grafo completo de pares ordenados entre variantes",
          actual: `faltam ${missing.length} pares: ${missing.join(", ")}`,
          fix: "expandir a animacao do codigo pra toda troca entre variantes do componente",
        },
      );
    }
  }
  for (const frame of plan.page?.frames ?? []) {
    for (const component of plan.components ?? []) {
      if (component.nested === true) continue;
      if (
        !frame.instances.some(
          (instance) => instance.component === component.name,
        )
      ) {
        fail(
          "component.instance",
          `frame ${frame.breakpoint} sem instancia de ${component.name}`,
          {
            node: component.name,
            expected: `instancia de ${component.name} no frame ${frame.breakpoint} da pagina unica`,
            actual: "instancia ausente",
            fix: "montar o frame com instancias dos componentes gerados, nao copia solta",
          },
        );
      }
    }
  }

  return { ok: failures.length === 0, failures };
}

// ---------------------------------------------------------------------------
// Captura pro modelo novo: uma captura por breakpoint (nunca por
// combinacao tema x idioma x estado); estado de componente reativo e
// variante capturada do componente, nao tela. Determinismo: contexto
// fresco e reset de estado persistido antes das acoes, espera de
// fonte com teto.
// ---------------------------------------------------------------------------

export function capturePlan(site: SiteInput): CapturePlan {
  // "wide" e o nome historico do breakpoint pc nos labs.
  const declared = new Set(
    site.breakpoints.map((entry) =>
      entry.name === "wide" ? "pc" : entry.name,
    ),
  );
  const componentStates: { [component: string]: string[] } = {};
  for (const component of site.components) {
    componentStates[component.name] = component.variants.map(
      (variant) => variant.name,
    );
  }
  return {
    captures: PAGE_BREAKPOINTS.filter((breakpoint) =>
      declared.has(breakpoint),
    ).map((breakpoint) => ({ breakpoint, route: site.route })),
    componentStates,
    fontWaitTimeoutMs: 5000,
    resetStateBeforeActions: true,
    freshContextPerCapture: true,
  };
}

function firstDivergence(
  expected: JsonValue,
  actual: JsonValue,
  path: string,
): string | null {
  if (expected === actual) return null;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      const found = firstDivergence(
        expected[index] ?? null,
        actual[index] ?? null,
        `${path}[${index}]`,
      );
      if (found !== null) return found;
    }
    return null;
  }
  if (isJsonObject(expected) && isJsonObject(actual)) {
    const keys = [
      ...new Set([...Object.keys(expected), ...Object.keys(actual)]),
    ].sort();
    for (const key of keys) {
      const found = firstDivergence(
        expected[key] ?? null,
        actual[key] ?? null,
        path === "" ? key : `${path}.${key}`,
      );
      if (found !== null) return found;
    }
    return null;
  }
  return `${path === "" ? "(raiz)" : path}: esperado ${JSON.stringify(expected)}, obtido ${JSON.stringify(actual)}`;
}

export function compareCaptures(
  expected: JsonValue,
  actual: JsonValue,
): CaptureComparison {
  const divergence = firstDivergence(expected, actual, "");
  return divergence === null ? { ok: true } : { ok: false, divergence };
}

// ---------------------------------------------------------------------------
// Ponte bundle real -> plano: a captura antiga entrega tela por
// combinacao (breakpoint x tema x idioma x estado); o plano novo
// consome os eixos separados. O que o bundle nao prova (estado como
// tela, animacao sem duracao/easing) vira limitacao nomeada, nunca
// variante/interacao inventada.
// ---------------------------------------------------------------------------

function breakpointNameOf(screen: Screen): string {
  const base = screen.size.name.split("·")[0] ?? screen.size.name;
  return base === "wide" ? "pc" : base;
}

function layerNameOf(node: CaptureNode): string {
  return node.component ?? node.id ?? node.classes[0] ?? node.tag;
}

function modelLayers(root: CaptureNode): string[] {
  const layers: string[] = [];
  const seen = new Set<string>();
  const stack: CaptureNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    const name = layerNameOf(node);
    if (!seen.has(name)) {
      seen.add(name);
      layers.push(name);
    }
    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      const child = node.children[index];
      if (child !== undefined) stack.push(child);
    }
  }
  return layers;
}

function bundleTokens(bundle: CaptureBundle): SiteToken[] {
  const libraryVars = new Set(bundle.theme.libraryVars ?? []);
  const names = [
    ...new Set([
      ...Object.keys(bundle.theme.light),
      ...Object.keys(bundle.theme.dark),
    ]),
  ].sort();
  return names.map((name) => ({
    name,
    ...(bundle.theme.light[name] !== undefined
      ? { light: bundle.theme.light[name] }
      : {}),
    ...(bundle.theme.dark[name] !== undefined
      ? { dark: bundle.theme.dark[name] }
      : {}),
    origin: libraryVars.has(name) ? ("library" as const) : ("project" as const),
  }));
}

function bundleComponents(
  bundle: CaptureBundle,
  screens: Screen[],
): SiteComponent[] {
  const byName = new Map<string, { width: number; component: SiteComponent }>();
  for (const component of bundle.components) {
    const semantic = semanticComponentName(component.model);
    // Secao/main do bundle antigo nao e componente (issue #55):
    // componente nasce do menor pro maior, secao e frame.
    if (
      !semantic &&
      !component.componentKind &&
      ["section", "main"].includes(component.model.tag)
    )
      continue;
    const name = semantic ?? component.name;
    if (/aria-container/.test(component.model.classes.join(" "))) continue;
    const layers = modelLayers(component.model);
    const variantNames =
      component.variantModels && component.variantModels.length > 1
        ? component.variantModels.map((variant) => variant.name)
        : ["default"];
    const width = component.model.rect?.width ?? 0;
    const existing = byName.get(name);
    if (!existing || width > existing.width) {
      byName.set(name, {
        width,
        component: {
          name,
          ...(component.componentKind ? { kind: component.componentKind } : {}),
          ...(component.stateAxis ? { axis: component.stateAxis } : {}),
          variants: variantNames.map((variant) => ({
            name: variant,
            layers: [...layers],
          })),
        },
      });
    }
  }
  // Eixo de estado derivado das telas (diff generico, issue #55):
  // barra e painel separados, mesmo eixo, sem nome de site.
  for (const draft of detectStateComponents(screens)) {
    byName.set(draft.name, {
      width: draft.model.rect?.width ?? 0,
      component: {
        name: draft.name,
        kind: draft.componentKind,
        axis: draft.stateAxis,
        variants: draft.variantModels.map((variant) => ({
          name: variant.name,
          ...(variant.label ? { label: variant.label } : {}),
          layers: modelLayers(variant.model),
          ...(variant.model.rect ? { height: variant.model.rect.height } : {}),
        })),
      },
    });
  }
  return [...byName.values()].map((entry) => entry.component);
}

export interface BundleCssSource {
  path?: string;
  css: string;
}

interface TabContext {
  tab: CaptureNode;
  ancestors: CaptureNode[];
}

function firstTabContext(screens: Screen[]): TabContext | null {
  for (const screen of screens) {
    let found: TabContext | null = null;
    const walk = (node: CaptureNode, ancestors: CaptureNode[]): void => {
      if (found) return;
      if (node.attributes?.role === "tab") {
        found = { tab: node, ancestors };
        return;
      }
      for (const child of node.children) walk(child, [...ancestors, node]);
    };
    walk(screen.root, []);
    if (found) return found;
  }
  return null;
}

/** Seletor CSS casa o caminho capturado da aba (tag/classe/role). */
function selectorMatchesTab(selector: string, context: TabContext): boolean {
  const compounds = selector
    .split(/\s*>\s*|\s+/)
    .filter((part) => part !== "" && part !== "*");
  if (compounds.length === 0) return false;
  const chain = [...context.ancestors, context.tab];
  let index = 0;
  for (const compound of compounds) {
    const classes = [...compound.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    const tag = compound.match(/^[a-zA-Z][\w-]*/)?.[0]?.toLowerCase();
    const role = compound.match(/\[role=["']?([\w-]+)["']?\]/)?.[1];
    let matched = false;
    while (index < chain.length) {
      const node = chain[index] as CaptureNode;
      index++;
      if (
        (!tag || node.tag === tag) &&
        classes.every((name) => node.classes.includes(name as string)) &&
        (!role || node.attributes?.role === role)
      ) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

function tabTimingFromCss(
  cssSources: BundleCssSource[],
  context: TabContext,
): { durationMs: number; easing?: string; selector: string } | null {
  for (const source of cssSources) {
    const withoutReduced = source.css.replace(
      /@media[^{]*prefers-reduced-motion[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/g,
      "",
    );
    for (const rule of withoutReduced.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = (rule[1] ?? "").split(",").map((part) => part.trim());
      const selector = selectors.find((candidate) =>
        selectorMatchesTab(candidate, context),
      );
      if (!selector) continue;
      const transition = (rule[2] ?? "").match(/transition\s*:\s*([^;]+);/);
      if (!transition) continue;
      const first = (transition[1] ?? "").split(",")[0] ?? "";
      const duration = first.match(/(\d+(?:\.\d+)?)(ms|s)\b/);
      if (!duration) continue;
      const value = Number.parseFloat(duration[1] ?? "0");
      const durationMs = Math.round(duration[2] === "s" ? value * 1000 : value);
      if (!(durationMs > 0)) continue;
      const easing = first.match(
        /cubic-bezier\([^)]*\)|ease-in-out|ease-out|ease-in|ease|linear/,
      )?.[0];
      return { durationMs, ...(easing ? { easing } : {}), selector };
    }
  }
  return null;
}

function bundleAnimations(
  screens: Screen[],
  limitations: string[],
  cssSources: BundleCssSource[] = [],
): SiteInput["animations"] {
  const drafts = detectStateComponents(screens).filter(
    (draft) => draft.componentKind === "tab-bar",
  );
  const context = firstTabContext(screens);
  const animations: SiteInput["animations"] = [];
  for (const draft of drafts) {
    const values = draft.variantModels.map((variant) => variant.name);
    if (values.length < 2) continue;
    let durationMs: number | undefined;
    let easing: string | undefined;
    const raw = context?.tab.styles["transition-duration"]
      ?.split(",")[0]
      ?.trim();
    if (raw) {
      const parsed = raw.endsWith("ms")
        ? Number.parseFloat(raw)
        : raw.endsWith("s")
          ? Number.parseFloat(raw) * 1000
          : Number.NaN;
      if (Number.isFinite(parsed) && parsed > 0) {
        durationMs = Math.round(parsed);
        easing = context?.tab.styles["transition-timing-function"]
          ?.split(",")[0]
          ?.trim();
      }
    }
    let source = "transition capturada do elemento da aba";
    if (durationMs === undefined && context) {
      const fromCss = tabTimingFromCss(cssSources, context);
      if (fromCss) {
        durationMs = fromCss.durationMs;
        easing = fromCss.easing;
        source = `transition da regra ${fromCss.selector} no CSS do codigo`;
      }
    }
    if (durationMs === undefined) {
      limitations.push(
        `troca de aba ${draft.stateAxis} sem duracao/easing capturados (reduced-motion zera transition na captura): Smart Animate nao inventado; a troca nasce plain pra aba nao morrer sem timing`,
      );
    }
    animations.push({
      name: `${draft.stateAxis}-tab`,
      component: draft.name,
      axis: draft.stateAxis,
      trigger: "click",
      from: values[0] as string,
      to: values[1] as string,
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(easing ? { easing } : {}),
      source:
        durationMs !== undefined
          ? source
          : "troca de aba capturada sem timing provado",
    });
  }
  return animations;
}

// Texto que muda entre idiomas na mesma posicao da arvore (mesmo
// breakpoint/tema) e string traduzivel: vira variavel da colecao
// locale. Texto igual nos idiomas e literal invariante. Alem da
// tela base, cada estado capturado nos dois idiomas entra pareado:
// texto interno de painel preguicoso (terminal/grafo/jogo) so
// inicializa — e so traduz — na tela de estado da aba; derivar so
// da base deixava o miolo em pt no EN. Atributo que vira texto
// fiel (aria-label do grafo/canvas, placeholder da busca) tambem
// e string: o handler emite esse rotulo como TEXT selecionavel.
interface BundleStrings {
  strings: SiteString[];
  // Chaves por caminho de camada, na ordem da caminhada: o no do
  // payload liga no stringKey da mesma posicao, sem casar por texto.
  keysByPath: Map<string, string[]>;
}

function bundleStrings(
  screens: Screen[],
  locales: string[],
  limitations: string[],
): BundleStrings {
  const empty: BundleStrings = { strings: [], keysByPath: new Map() };
  if (locales.length < 2) return empty;
  const baseLocale = locales[0];
  if (baseLocale === undefined) return empty;
  const plain = screens.filter((screen) => screen.state === undefined);
  const base = plain.find((screen) => screen.language === baseLocale);
  if (base === undefined) return empty;
  const peers = new Map<string, Screen>();
  for (const locale of locales.slice(1)) {
    const peer = plain.find(
      (screen) =>
        screen.language === locale &&
        breakpointNameOf(screen) === breakpointNameOf(base) &&
        screen.themeName === base.themeName,
    );
    if (peer === undefined) {
      limitations.push(
        `sem tela ${locale} pareada com ${baseLocale} em ${breakpointNameOf(base)}: strings desse idioma nao derivadas`,
      );
    } else {
      peers.set(locale, peer);
    }
  }
  const strings: SiteString[] = [];
  const keysByPath = new Map<string, string[]>();
  const usedKeys = new Map<string, number>();
  const seenValues = new Set<string>();
  // Identidade do no e o caminho indexado por irmao: paineis irmaos
  // com o mesmo nome de camada (tab-painel/pg-titulo) sao nos
  // distintos; sem o indice, a string de um painel oculto ligava no
  // titulo visivel do outro. bundleNodes usa a mesma construcao.
  const walk = (
    node: CaptureNode,
    peerNodes: Map<string, CaptureNode>,
    here: string,
    collectKeys: boolean,
    inheritedLineBreaks = false,
    lineBreakBefore = false,
  ): void => {
    // Quebra e conteudo em codigo/terminal/pre (white-space pre*,
    // editor reconhecido): fica no valor. Em prosa a quebra
    // capturada e wrap da geometria daquele idioma; viajar no
    // valor requebrava na caixa base e a linha extra sobrepunha
    // o bloco seguinte (Graph inside/languages, Figma real
    // 2026-12-28). Quem decide e o fato tipado da captura,
    // herdado do ancestral editor/terminal. Markdown: a fonte e
    // textarea (preserva), a previa sao blocos separados
    // (h1/p/li/blockquote, quebra semantica e fronteira de no) e
    // hard break dentro do paragrafo vira <br> — lineBreakBefore
    // no trecho seguinte, nao colapso silencioso. Os 12 valores
    // com \n do fig de 2026-12-28 eram monaco, textarea da fonte
    // markdown, xterm e 3 viewports derivados do monaco.
    const recognized = node.attributes?.["data-briefingjs-reconhecido"];
    const preserveLineBreaks =
      inheritedLineBreaks ||
      node.tag === "pre" ||
      node.tag === "code" ||
      node.tag === "textarea" ||
      recognized === "monaco" ||
      recognized === "xterm" ||
      /^(pre|pre-wrap|pre-line|break-spaces)$/.test(
        node.styles["white-space"] ?? "",
      );
    const sources: {
      suffix: string;
      read: (n: CaptureNode) => string | undefined;
    }[] = [
      { suffix: "", read: (n) => n.text },
      { suffix: "@aria-label", read: (n) => n.attributes?.["aria-label"] },
      { suffix: "@placeholder", read: (n) => n.attributes?.placeholder },
    ];
    for (const source of sources) {
      const text = source.read(node)?.trim();
      if (text === undefined || text === "") continue;
      // Placeholder ja e o text do input capturado: nao duplicar.
      if (source.suffix === "@placeholder" && node.text?.trim() === text)
        continue;
      const values: { [locale: string]: string } = { [baseLocale]: text };
      let differs = false;
      for (const [locale, peer] of peerNodes) {
        const peerText = source.read(peer)?.trim();
        if (peerText !== undefined && peerText !== "") {
          values[locale] = peerText;
          if (peerText !== text) differs = true;
        }
      }
      if (!differs || Object.keys(values).length !== locales.length) continue;
      // Fatos de quebra fazem parte da identidade: mesmo texto
      // com e sem <br> antes sao strings distintas, senao a
      // deduplicacao fundia e a quebra sumia.
      const signature = [
        preserveLineBreaks && source.suffix === "" ? "pre" : "",
        lineBreakBefore && source.suffix === "" ? "br" : "",
        ...locales.map((locale) => values[locale]),
      ].join("\0");
      const isDuplicate = seenValues.has(signature);
      if (!isDuplicate) {
        seenValues.add(signature);
        const count = (usedKeys.get(here) ?? 0) + 1;
        usedKeys.set(here, count);
        const key =
          count === 1 && source.suffix === ""
            ? here
            : `${here}${source.suffix}#${count}`;
        strings.push({
          key,
          values,
          ...(preserveLineBreaks && source.suffix === ""
            ? { preserveLineBreaks: true }
            : {}),
          ...(lineBreakBefore && source.suffix === ""
            ? { lineBreakBefore: true }
            : {}),
        });
        if (collectKeys && source.suffix === "") {
          const queue = keysByPath.get(here) ?? [];
          queue.push(key);
          keysByPath.set(here, queue);
        }
      } else if (collectKeys && source.suffix === "") {
        // Mesma string ja derivada (estado/base): o payload ainda
        // precisa da chave na fila, apontando pra existente.
        const existing = strings.find(
          (entry) =>
            [
              entry.preserveLineBreaks ? "pre" : "",
              entry.lineBreakBefore ? "br" : "",
              ...locales.map((locale) => entry.values[locale]),
            ].join("\0") === signature,
        );
        if (existing) {
          const queue = keysByPath.get(here) ?? [];
          queue.push(existing.key);
          keysByPath.set(here, queue);
        }
      }
    }
    // <br> entre trechos: o proximo trecho carrega o fato
    // lineBreakBefore. O primeiro filho herda o fato do pai
    // (br antes do elemento que contem o texto).
    let pendingBreak = lineBreakBefore && !node.text?.trim();
    node.children.forEach((child, index) => {
      const childPeers = new Map<string, CaptureNode>();
      for (const [locale, peer] of peerNodes) {
        const peerChild = peer.children[index];
        if (peerChild !== undefined) childPeers.set(locale, peerChild);
      }
      if (child.tag === "br") {
        pendingBreak = true;
        return;
      }
      walk(
        child,
        childPeers,
        `${here}/${layerNameOf(child)}[${index}]`,
        collectKeys,
        preserveLineBreaks,
        pendingBreak,
      );
      pendingBreak = false;
    });
  };
  walk(
    base.root,
    new Map([...peers].map(([locale, peer]) => [locale, peer.root])),
    layerNameOf(base.root),
    true,
  );
  // Pares de estado: mesmo estado/breakpoint/tema nos idiomas.
  // Prefere pc/wide escuro, onde o painel inicializado mora.
  const stateNames = [
    ...new Set(
      screens
        .map((screen) => screen.state)
        .filter((state): state is string => state !== undefined),
    ),
  ];
  for (const state of stateNames) {
    const bases = screens
      .filter(
        (screen) => screen.state === state && screen.language === baseLocale,
      )
      .sort((a, b) => {
        const rank = (screen: Screen) =>
          (breakpointNameOf(screen) === "pc" ? 0 : 2) +
          (screen.themeName === "dark" ? 0 : 1);
        return rank(a) - rank(b);
      });
    for (const stateBase of bases) {
      const statePeers = new Map<string, Screen>();
      for (const locale of locales.slice(1)) {
        const peer = screens.find(
          (screen) =>
            screen.state === state &&
            screen.language === locale &&
            breakpointNameOf(screen) === breakpointNameOf(stateBase) &&
            screen.themeName === stateBase.themeName,
        );
        if (peer) statePeers.set(locale, peer);
      }
      if (statePeers.size !== locales.length - 1) continue;
      walk(
        stateBase.root,
        new Map([...statePeers].map(([locale, peer]) => [locale, peer.root])),
        `${state}/${layerNameOf(stateBase.root)}`,
        false,
      );
      break;
    }
  }
  return { strings, keysByPath };
}

// Payload dos nos a partir da tela base (pc, idioma base, sem
// estado) caminhada em paralelo com a mesma tela no tema escuro:
// cor que muda entre temas e casa com o par light/dark de um token
// do projeto vira fill ligado a variavel; cor igual nos dois temas
// e constante do elemento; cor de tema sem token (ou token ambiguo)
// fica literal com limitacao nomeada e o gate variable.color morde.
// Cor herdada nao vira paint proprio: so entra se o no tem texto ou
// a cor difere do pai.
const FILL_PROPERTIES = ["color", "background-color"] as const;

type ParsedColor = { r: number; g: number; b: number; a: number };

function sameColor(a: ParsedColor | null, b: ParsedColor | null): boolean {
  return (
    a !== null &&
    b !== null &&
    a.r === b.r &&
    a.g === b.g &&
    a.b === b.b &&
    a.a === b.a
  );
}

function bundleNodes(
  screens: Screen[],
  tokens: SiteToken[],
  keysByPath: Map<string, string[]>,
  limitations: string[],
): PlanNode[] {
  const plain = screens.filter((screen) => screen.state === undefined);
  const base =
    plain.find(
      (screen) =>
        breakpointNameOf(screen) === "pc" && screen.themeName === "light",
    ) ??
    plain.find((screen) => screen.themeName === "light") ??
    plain[0];
  if (base === undefined) return [];
  const peer = plain.find(
    (screen) =>
      screen !== base &&
      screen.themeName === "dark" &&
      breakpointNameOf(screen) === breakpointNameOf(base) &&
      screen.language === base.language,
  );
  if (peer === undefined && base.themeName === "light") {
    limitations.push(
      "sem tela dark pareada com a base: constante de cor nao provada, fill sem token fica literal",
    );
  }
  const projectTokens = tokens
    .filter((token) => token.origin !== "library")
    .map((token) => ({
      name: token.name,
      light: parseColor(token.light),
      dark: parseColor(token.dark),
    }))
    .filter((token) => token.light !== null || token.dark !== null);

  const nodes: PlanNode[] = [];
  const unmatched: string[] = [];
  let hiddenSkipped = 0;
  let libraryColors = 0;
  const walk = (
    node: CaptureNode,
    peerNode: CaptureNode | undefined,
    here: string,
    parentColor: string | undefined,
    inLibrary = false,
  ): void => {
    // Tema de biblioteca (Monaco vs/vs-dark, xterm) nao e token do
    // projeto: cor literal dele e constante da biblioteca, nomeada
    // como limitacao, e nao bloqueia a emissao fiel do site.
    const library =
      inLibrary ||
      node.classes.some((name) => /^(monaco|xterm|vscode)-/.test(name)) ||
      node.classes.includes("vs") ||
      node.classes.includes("vs-dark");
    if (node.hidden === true) {
      hiddenSkipped += 1;
      return;
    }
    const segment = layerNameOf(node);
    const fills: NodeFill[] = [];
    for (const property of FILL_PROPERTIES) {
      const lightValue = node.styles[property];
      if (lightValue === undefined) continue;
      const light = parseColor(lightValue);
      if (light !== null && light.a === 0) continue;
      if (
        property === "color" &&
        parentColor === lightValue &&
        (node.text === undefined || node.text.trim() === "")
      ) {
        continue;
      }
      const darkValue = peerNode?.styles[property];
      const dark = parseColor(darkValue);
      const changes =
        peer !== undefined &&
        !sameColor(light, dark) &&
        lightValue !== darkValue;
      if (!changes && peer !== undefined) {
        fills.push({ property, color: lightValue, constant: true });
        continue;
      }
      // Token com alfa aplicado (color-mix/opacity): RGB casa nos
      // dois temas e a razao de alfa e a mesma; o fill liga na
      // variavel e a razao vira opacity do paint. Razao diferente
      // entre temas nao e o mesmo token aplicado: nao casa. A
      // tolerancia cobre a quantizacao do alfa pra byte quando o
      // tema extraido grava o token em hex de 8 digitos (rgba
      // 0,10 vira #..1a = 0,102; 0,12 vira #..1f = 0,122): a razao
      // difere ~0,004 entre temas sem ser outro token. Token
      // opaco escalado pelo alfa do no difere na ordem do proprio
      // alfa (0,10 x 0,12), bem acima da tolerancia.
      const alphaRatio = (
        color: ParsedColor | null,
        tokenColor: ParsedColor | null,
      ): number | null => {
        if (color === null || tokenColor === null || tokenColor.a === 0) {
          return null;
        }
        if (
          color.r !== tokenColor.r ||
          color.g !== tokenColor.g ||
          color.b !== tokenColor.b
        ) {
          return null;
        }
        const ratio = color.a / tokenColor.a;
        return ratio <= 1.001 ? Math.round(ratio * 1000) / 1000 : null;
      };
      // Casamento pelo NOME primeiro: a classe utilitaria do no
      // (bg-background, text-foreground, com ou sem /alfa) nomeia
      // a variavel — e pra isso que variavel existe. O valor so
      // confere (RGB e razao de alfa nos dois temas); token com
      // mesmo valor nao compete. Valor so casa quando nenhuma
      // classe nomeia token da paleta (cor herdada, estilo inline).
      const prefixes =
        property === "background-color"
          ? ["bg-", "from-", "to-", "via-"]
          : ["text-", "fill-", "stroke-", "caret-", "decoration-"];
      const named = projectTokens.flatMap((token) => {
        const bare = token.name.replace(/^--/, "");
        const declared = node.classes.some((name) =>
          prefixes.some(
            (prefix) =>
              name === `${prefix}${bare}` ||
              name.startsWith(`${prefix}${bare}/`),
          ),
        );
        if (!declared) return [];
        const lightRatio = alphaRatio(light, token.light);
        if (lightRatio === null) return [];
        if (peer !== undefined) {
          const darkRatio = alphaRatio(dark, token.dark);
          if (darkRatio === null || Math.abs(darkRatio - lightRatio) > 0.01) {
            return [];
          }
        }
        return [{ name: token.name, opacity: lightRatio }];
      });
      const matches =
        named.length > 0
          ? named
          : projectTokens.flatMap((token) => {
              const lightRatio = alphaRatio(light, token.light);
              if (lightRatio === null) return [];
              if (peer !== undefined) {
                const darkRatio = alphaRatio(dark, token.dark);
                if (
                  darkRatio === null ||
                  Math.abs(darkRatio - lightRatio) > 0.01
                ) {
                  return [];
                }
              }
              return [{ name: token.name, opacity: lightRatio }];
            });
      // Token exato (razao 1, alfa ja declarado nele) vence token
      // opaco escalado pelo alfa do no; ambiguidade so entre
      // candidatos da mesma razao vencedora.
      const bestRatio = Math.max(...matches.map((entry) => entry.opacity), 0);
      const winners = matches.filter(
        (entry) => Math.abs(entry.opacity - bestRatio) <= 0.001,
      );
      // Sem nome e com empate de valor: semantica do tema —
      // texto herdado e foreground, fundo e background.
      const semantic =
        named.length === 0 && winners.length > 1
          ? winners.filter(
              (entry) =>
                entry.name.replace(/^--/, "") ===
                (property === "background-color" ? "background" : "foreground"),
            )
          : [];
      const match =
        winners.length === 1
          ? winners[0]
          : semantic.length === 1
            ? semantic[0]
            : undefined;
      if (match !== undefined) {
        fills.push({
          property,
          variable: match.name,
          ...(match.opacity < 1 ? { opacity: match.opacity } : {}),
        });
      } else if (library) {
        fills.push({ property, color: lightValue, constant: true });
        libraryColors += 1;
      } else {
        fills.push({ property, color: lightValue });
        unmatched.push(
          `${here} ${property}: ${lightValue} -> ${darkValue ?? "(sem dark)"}${
            winners.length > 1
              ? ` (token ambiguo: ${winners.map((token) => token.name).join(", ")})`
              : ""
          }`,
        );
      }
    }
    const text = node.text?.trim();
    const stringKey =
      text !== undefined && text !== ""
        ? keysByPath.get(here)?.shift()
        : undefined;
    const display = node.styles.display ?? "";
    nodes.push({
      id: here,
      name: segment,
      ...(fills.length > 0 ? { fills } : {}),
      ...(text !== undefined && text !== ""
        ? {
            text: stringKey !== undefined ? { stringKey } : { value: text },
          }
        : {}),
      layout: {
        mode:
          display === "flex" ||
          display === "inline-flex" ||
          display === "grid" ||
          display === "inline-grid"
            ? "auto"
            : "fixed",
        ...(node.styles["flex-direction"] !== undefined
          ? { direction: node.styles["flex-direction"] }
          : {}),
        ...(node.rect !== undefined
          ? { width: node.rect.width, height: node.rect.height }
          : {}),
        ...(node.styles.overflow !== undefined
          ? { overflow: node.styles.overflow }
          : {}),
      },
    });
    node.children.forEach((child, index) => {
      walk(
        child,
        peerNode?.children[index],
        `${here}/${layerNameOf(child)}[${index}]`,
        node.styles.color,
        library,
      );
    });
  };
  walk(base.root, peer?.root, layerNameOf(base.root), undefined);
  if (libraryColors > 0) {
    limitations.push(
      `${libraryColors} cor(es) de tema de biblioteca (Monaco/xterm) como constante literal: fora da paleta do projeto, sem bloquear a emissao`,
    );
  }
  if (unmatched.length > 0) {
    limitations.push(
      `${unmatched.length} cor(es) de tema sem token do projeto (fill literal, gate variable.color reprova): ${unmatched.slice(0, 5).join("; ")}${unmatched.length > 5 ? "; ..." : ""}`,
    );
  }
  if (hiddenSkipped > 0) {
    limitations.push(
      `${hiddenSkipped} subarvore(s) oculta(s) fora do payload: estado fechado vira variante, nao no da pagina`,
    );
  }
  return nodes;
}

export function siteInputFromBundle(
  bundle: CaptureBundle,
  route?: string,
  cssSources: BundleCssSource[] = [],
): BundleSiteInput {
  const targetRoute = route ?? bundle.screens[0]?.route;
  const screens = bundle.screens.filter(
    (screen) => screen.route === targetRoute,
  );
  if (targetRoute === undefined || screens.length === 0) {
    throw new Error(
      `bundle sem tela da rota ${targetRoute ?? "(nenhuma)"}: plano nao deriva de bundle vazio`,
    );
  }
  const limitations: string[] = [];

  const breakpointWidths = new Map<string, number>();
  for (const screen of screens) {
    const name = breakpointNameOf(screen);
    if (!breakpointWidths.has(name)) {
      breakpointWidths.set(name, screen.size.width);
    }
  }
  const breakpoints = [...PAGE_BREAKPOINTS, ...breakpointWidths.keys()]
    .filter(
      (name, index, all) =>
        breakpointWidths.has(name) && all.indexOf(name) === index,
    )
    .map((name) => ({ name, width: breakpointWidths.get(name) ?? 0 }));

  const themes = (["light", "dark"] as ThemeMode[]).filter((theme) =>
    screens.some((screen) => screen.themeName === theme),
  );
  const locales = [
    ...new Set(
      screens
        .map((screen) => screen.language)
        .filter((language): language is string => language !== undefined),
    ),
  ];

  const states = [
    ...new Set(
      screens
        .map((screen) => screen.state)
        .filter((state): state is string => state !== undefined),
    ),
  ];
  for (const state of states) {
    limitations.push(
      `estado ${state} capturado como tela: variante de componente ainda nao derivada do bundle (captura por componente pendente)`,
    );
  }
  for (const animation of bundle.analysis?.css.animations ?? []) {
    limitations.push(
      `animacao ${animation} sem duracao/easing no bundle: interacao Smart Animate nao inventada (timing vem do codigo)`,
    );
  }

  const tokens = bundleTokens(bundle);
  const { strings, keysByPath } = bundleStrings(screens, locales, limitations);
  // Handler de lib fragmenta/sintetiza texto depois da derivacao
  // (controles do PDF, meta do canvas): derivar tambem da arvore
  // ja tratada, senao fragmento nasce sem variavel e fica no
  // idioma base. Identidade de caminho segue a da captura crua.
  const handledScreens = screens.map((screen) => ({
    ...screen,
    root: applyLibHandlers(screen.root),
  }));
  const handled = bundleStrings(handledScreens, locales, []);
  const known = new Set(
    strings.map((entry) =>
      locales.map((locale) => entry.values[locale] ?? "").join("\0"),
    ),
  );
  for (const entry of handled.strings) {
    const signature = locales
      .map((locale) => entry.values[locale] ?? "")
      .join("\0");
    if (!known.has(signature)) {
      known.add(signature);
      strings.push(entry);
    }
  }
  return {
    site: {
      route: targetRoute,
      breakpoints,
      themes,
      locales,
      tokens,
      strings,
      components: bundleComponents(bundle, screens),
      animations: bundleAnimations(screens, limitations, cssSources),
      nodes: bundleNodes(screens, tokens, keysByPath, limitations),
    },
    limitations,
  };
}
