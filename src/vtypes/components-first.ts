// Modelo componentes-primeiro (issue #4, ordem nova): variaveis/modes,
// componentes/variantes, interacoes e uma pagina unica por rota com
// os componentes e os 3 frames (mobile/tablet/pc) organizados nela
// (Bruno, 2026-12-28). Tema, idioma e opcao de componente sao
// mode/variante, nunca pagina nem frame.

import type { Brand } from "./ids.js";

export type ComponentId = Brand<string, "ComponentId">;
export type VariableId = Brand<string, "VariableId">;
export type VariantName = Brand<string, "VariantName">;

export type PageBreakpoint = "mobile" | "tablet" | "pc";
export type ThemeMode = "light" | "dark";
export type GenerationStep =
  "detect" | "variables" | "components" | "interactions" | "page";

export interface SiteToken {
  name: string;
  light?: string;
  dark?: string;
  origin?: "project" | "library";
}

export interface SiteString {
  key: string;
  values: { [locale: string]: string };
  // Quebra de linha e conteudo (codigo, terminal, pre): fica no
  // valor da variavel. Ausente = prosa: a quebra capturada e wrap
  // da geometria daquele idioma e nao viaja no valor, senao o
  // Figma requebra na caixa base e a linha extra sobrepoe o
  // bloco seguinte (painel Graph, Figma real 2026-12-28).
  preserveLineBreaks?: boolean;
  // Quebra intencional antes deste trecho (<br> em prosa, hard
  // break de markdown na previa): conteudo, nao wrap. Na
  // combinada de spans fundidos o trecho entra precedido de \n;
  // sem o fato, a combinada unia com espaco e a quebra sumia em
  // silencio na troca de idioma (revisao Akane, 2026-12-28).
  lineBreakBefore?: boolean;
}

export interface SiteVariant {
  name: string;
  /** Rotulo visivel da aba (casa hotspot por valor, nao indice). */
  label?: string;
  layers: string[];
  height?: number;
}

export interface SiteComponent {
  name: string;
  kind?: string;
  axis?: string;
  variants: SiteVariant[];
}

export interface SiteAnimation {
  name: string;
  component?: string;
  axis?: string;
  trigger: string;
  from: string;
  to: string;
  durationMs?: number;
  easing?: string;
  source?: string;
}

export interface NodeFill {
  property?: "color" | "background-color";
  variable?: string;
  color?: string;
  // Alfa aplicado sobre o token (color-mix/opacity do CSS): o fill
  // continua ligado a variavel e o alfa vira opacity do paint.
  // Ausente = alfa integral do token.
  opacity?: number;
  // Cor igual nos dois temas: constante do elemento, nao token de
  // tema solto. So cor que muda entre temas exige variavel.
  constant?: boolean;
}

export interface NodeText {
  stringKey?: string;
  value?: string;
  lines?: string[];
  lineHeight?: number;
  overlap?: boolean;
}

export interface NodeLayout {
  mode: "auto" | "fixed";
  direction?: string;
  width?: number;
  height?: number;
  overflow?: string;
}

export interface PlanNode {
  id: string;
  name: string;
  fills?: NodeFill[];
  text?: NodeText;
  layout?: NodeLayout;
  overlay?: { covers: string; openByDefault: boolean };
  flattenedFrom?: string[];
}

export interface SiteSurface {
  kind: string;
  raster: string;
}

export interface SiteInput {
  route: string;
  breakpoints: { name: string; width: number }[];
  themes: ThemeMode[];
  locales: string[];
  tokens: SiteToken[];
  strings: SiteString[];
  components: SiteComponent[];
  animations: SiteAnimation[];
  nodes: PlanNode[];
  surfaces?: SiteSurface[];
}

export interface PlanVariable {
  name: string;
  values: { [mode: string]: string };
  preserveLineBreaks?: boolean;
  lineBreakBefore?: boolean;
}

export interface VariableCollection {
  name: "palette" | "locale";
  modes: string[];
  variables: PlanVariable[];
}

export interface PlanVariant {
  name: string;
  label?: string;
  layers: string[];
  height?: number;
}

export interface PlanComponent {
  name: string;
  kind?: string;
  axis?: string;
  nested?: boolean;
  properties: { name: string; type: "variant" }[];
  variants: PlanVariant[];
}

export type Interaction =
  | {
      type: "change-variant";
      name: string;
      component?: string;
      axis?: string;
      trigger: string;
      from: string;
      to: string;
      // Troca de variante existe sem timing provado (plain);
      // Smart Animate so com duracao/easing do codigo.
      animation: "smart-animate" | "none";
      durationMs?: number;
      easing?: string;
      limitation?: string;
    }
  | {
      type: "set-variable-mode";
      name: string;
      collection: "palette" | "locale";
      modes: string[];
    };

export interface PlanFrame {
  breakpoint: PageBreakpoint;
  axis?: string;
  instances: { component: string }[];
  overflow?: { node: string; clipped: boolean }[];
}

/** A pagina unica do export: componentes e frames vivem nela. */
export interface PlanPage {
  name: string;
  frames: PlanFrame[];
}

export interface GenerationPlan {
  order: GenerationStep[];
  route: string;
  variables: VariableCollection[];
  components: PlanComponent[];
  interactions: Interaction[];
  page: PlanPage;
  nodes: PlanNode[];
  surfaces: SiteSurface[];
  tolerances?: { geometryPx: number };
}

export interface PlanFailure {
  gate: string;
  message: string;
  node?: string;
  expected?: string;
  actual?: string;
  fix?: string;
}

export interface PlanVerdict {
  ok: boolean;
  failures: PlanFailure[];
}

export interface DetectedLib {
  kind: string;
  packageName: string;
  visual: boolean;
}

export interface ProjectDetection {
  framework: string;
  builder: string;
  libs: DetectedLib[];
  limitations: string[];
}

export type ContractStatus =
  | { status: "proven" }
  | { status: "placeholder"; limitation: string }
  | { status: "unknown"; limitation: string };

export interface CapturePlan {
  captures: { breakpoint: PageBreakpoint; route: string }[];
  componentStates: { [component: string]: string[] };
  fontWaitTimeoutMs: number;
  resetStateBeforeActions: boolean;
  freshContextPerCapture: boolean;
}

export interface CaptureComparison {
  ok: boolean;
  divergence?: string;
}

export interface EmitArtifact {
  path: string;
  content: string;
}

export interface EmitOptions {
  failAt?: string;
  outputDir?: string;
  existingArtifacts?: string[];
  artifacts?: EmitArtifact[];
}

export interface EmitResult {
  ok: boolean;
  figFileName: string;
  figWritten: boolean;
  artifacts: string[];
  failures: string[];
}

export interface LicenseAsset {
  path: string;
  origin: string;
}

export interface LicenseVerdict {
  ok: boolean;
  failures: string[];
}

export interface BuildResult {
  exitCode: number;
  message: string;
}

/** Ponte bundle real -> entrada do plano, com o que o bundle nao prova. */
export interface BundleSiteInput {
  site: SiteInput;
  limitations: string[];
}

/**
 * Emissao ponta a ponta bundle -> .fig: gate reprovado nao emite
 * byte nenhum e devolve as falhas nomeadas com as limitacoes da
 * ponte; verde devolve os bytes do briefingjs.fig.
 */
/**
 * Delta geometrico intencional da emissao contra o reference,
 * dado tipado pro comparador (como substitutedPanels): a altura
 * uniforme das variantes faz a instancia assumir a altura da
 * variante mais alta e empurrar a pagina do frame; o comparador
 * confere a cascata contra reference+delta exato, nunca afrouxa
 * a tolerancia. Delta errado/ausente reprova igual.
 */
export interface UniformVariantHeightDelta {
  kind: "uniform-variant-height";
  componentName: string;
  breakpoint: PageBreakpoint;
  deltaPx: number;
}

/**
 * Delta do estado composto barra+painel: a instancia do composto
 * substitui o par na pagina, entao contra o expected do painel
 * ela tem o nome do estado, altura maior (barra+gap) e y menor
 * no mesmo tanto. So o no do painel ganha o delta; secao e
 * irmaos ficam no reference puro. Delta errado reprova igual.
 */
export interface ComposedStateDelta {
  kind: "composed-state";
  componentName: string;
  /** Barra consumida pelo composto: expected dela nao casa solto. */
  barComponentName?: string;
  stateName: string;
  breakpoint: PageBreakpoint;
  deltaPx: number;
  yDeltaPx: number;
}

export type IntentionalGeometryDelta =
  UniformVariantHeightDelta | ComposedStateDelta;

export interface BundleFigResult {
  ok: boolean;
  bytes?: Uint8Array;
  limitations: string[];
  /** Abas com painel da tela de estado: dado tipado, sem regex. */
  substitutedPanels: string[];
  /** Deltas geometricos intencionais por frame: dado tipado. */
  intentionalDeltas: IntentionalGeometryDelta[];
  failures: PlanFailure[];
}
